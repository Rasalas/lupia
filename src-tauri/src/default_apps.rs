// Treat extensions as untrusted input. Only offer types the installer registers,
// and never associate a general text or executable handler with this viewer.
use serde_json::{Value, json};

fn formats() -> Vec<(String, Vec<String>)> {
    let conf: Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    conf["bundle"]["fileAssociations"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|entry| {
            let mime = entry["mimeType"].as_str()?;
            if mime == "text/plain" {
                return None;
            }
            let extensions = entry["ext"]
                .as_array()?
                .iter()
                .filter_map(|ext| ext.as_str().map(String::from))
                .collect();
            Some((mime.to_owned(), extensions))
        })
        .collect()
}

// A MIME group can contain distinct macOS content types (e.g. MP4 and M4V).
// Ask once per OS association, including when several suffixes are aliases.
#[cfg(target_os = "macos")]
fn associations() -> Vec<(String, Vec<String>)> {
    let mut groups: Vec<(String, Vec<String>)> = Vec::new();
    for (_, extensions) in formats() {
        for ext in extensions {
            let Some(id) = platform::identifier(&ext) else {
                continue;
            };
            if let Some((_, suffixes)) = groups.iter_mut().find(|(key, _)| *key == id) {
                suffixes.push(ext);
            } else {
                groups.push((id, vec![ext]));
            }
        }
    }
    groups
}

#[cfg(not(target_os = "macos"))]
use formats as associations;

#[tauri::command]
pub async fn default_apps() -> Value {
    #[cfg(target_os = "windows")]
    return json!({"mode":"windows"});
    #[cfg(not(target_os = "windows"))]
    {
        if !platform::available() {
            return json!({"mode":"manual"});
        }
        let visual: Vec<_> = formats()
            .into_iter()
            .filter(|(mime, _)| mime == "application/pdf" || mime.starts_with("image/"))
            .flat_map(|(_, extensions)| extensions)
            .collect();
        let list = associations()
            .into_iter()
            .filter_map(|(key, extensions)| {
                let (current, active, preview, previous) = platform::current(&key, &extensions[0])?;
                let image_or_pdf = visual.contains(&extensions[0]);
                Some(
                    json!({"imageOrPdf":image_or_pdf, "extensions":extensions,"current":current,"active":active,
                    "preview":preview,"previous":previous}),
                )
            })
            .collect::<Vec<_>>();
        json!({"mode":"types","list":list})
    }
}

#[tauri::command]
pub async fn make_default(
    extension: String,
    restore: Option<bool>,
    expected: String,
) -> Result<(), ()> {
    let (key, _) = associations()
        .into_iter()
        .find(|(_, exts)| exts.first() == Some(&extension))
        .ok_or(())?;
    // A group review can stay open while other apps change the defaults.
    #[cfg(not(target_os = "windows"))]
    if !platform::available() || platform::current(&key, &extension).ok_or(())?.0 != expected {
        return Err(());
    }
    #[cfg(target_os = "windows")]
    let _ = expected;
    platform::set(&key, &extension, restore.unwrap_or(false)).await
}

#[cfg(target_os = "macos")]
mod platform {
    use block2::RcBlock;
    use objc2::{available, rc::Retained};
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSBundle, NSError, NSString, NSURL, NSUserDefaults};
    use objc2_uniform_type_identifiers::UTType;

    pub fn available() -> bool {
        available!(macos = 12.0)
            && NSBundle::mainBundle()
                .bundleURL()
                .to_file_path()
                .is_some_and(|p| p.extension().is_some_and(|e| e == "app"))
    }
    fn content_type(ext: &str) -> Option<Retained<UTType>> {
        UTType::typeWithFilenameExtension(&NSString::from_str(ext)).filter(|t| !t.isDynamic())
    }
    pub fn identifier(ext: &str) -> Option<String> {
        if !available!(macos = 12.0) {
            return None;
        }
        Some(content_type(ext)?.identifier().to_string())
    }
    fn name(url: &NSURL) -> Option<String> {
        Some(
            url.lastPathComponent()?
                .to_string()
                .trim_end_matches(".app")
                .to_owned(),
        )
    }
    fn previous_key(key: &str) -> Retained<NSString> {
        NSString::from_str(&format!("LupiaPreviousHandler.{key}"))
    }
    fn previous(key: &str) -> Option<Retained<NSURL>> {
        let id = NSUserDefaults::standardUserDefaults().stringForKey(&previous_key(key))?;
        NSWorkspace::sharedWorkspace().URLForApplicationWithBundleIdentifier(&id)
    }
    pub fn current(key: &str, ext: &str) -> Option<(String, bool, bool, Option<String>)> {
        let ty = content_type(ext)?;
        let Some(url) = NSWorkspace::sharedWorkspace().URLForApplicationToOpenContentType(&ty)
        else {
            return Some(Default::default());
        };
        let active = url.to_file_path() == NSBundle::mainBundle().bundleURL().to_file_path();
        let preview = NSBundle::bundleWithURL(&url)
            .and_then(|b| b.bundleIdentifier())
            .is_some_and(|id| id.to_string() == "com.apple.Preview");
        let prior = if active {
            previous(key).and_then(|url| name(&url))
        } else {
            None
        };
        Some((name(&url)?, active, preview, prior))
    }
    pub async fn set(key: &str, ext: &str, restore: bool) -> Result<(), ()> {
        if !available() {
            return Err(());
        }
        let (send, mut receive) = tauri::async_runtime::channel(1);
        let prior_id;
        {
            let ty = content_type(ext).ok_or(())?;
            let workspace = NSWorkspace::sharedWorkspace();
            let app = NSBundle::mainBundle();
            let current = workspace.URLForApplicationToOpenContentType(&ty);
            let active = current
                .as_ref()
                .is_some_and(|url| url.to_file_path() == app.bundleURL().to_file_path());
            // Never undo a choice made outside Lupia, or replace a saved handler with Lupia.
            if active != restore {
                return Err(());
            }
            prior_id = current
                .as_ref()
                .and_then(|url| NSBundle::bundleWithURL(url))
                .and_then(|bundle| bundle.bundleIdentifier())
                .filter(|id| Some(id) != app.bundleIdentifier().as_ref())
                .map(|id| id.to_string());
            let target = if restore {
                previous(key).ok_or(())?
            } else {
                app.bundleURL()
            };
            let done = RcBlock::new(move |error: *mut NSError| {
                let _ = send.try_send(error.is_null());
            });
            workspace.setDefaultApplicationAtURL_toOpenContentType_completionHandler(
                &target,
                &ty,
                Some(&done),
            );
        }
        if receive.recv().await != Some(true) {
            return Err(());
        }
        let defaults = NSUserDefaults::standardUserDefaults();
        let pref = previous_key(key);
        if let Some(id) = prior_id.filter(|_| !restore) {
            // SAFETY: NSString is a property-list value accepted by NSUserDefaults.
            unsafe { defaults.setObject_forKey(Some(&NSString::from_str(&id)), &pref) };
        } else {
            defaults.removeObjectForKey(&pref);
        }
        Ok(())
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use gio::{AppInfo, DesktopAppInfo, prelude::AppInfoExt};
    const ID: &str = "Lupia.desktop";
    pub fn available() -> bool {
        DesktopAppInfo::new(ID).is_some()
    }
    pub fn current(mime: &str, _: &str) -> Option<(String, bool, bool, Option<String>)> {
        Some(
            AppInfo::default_for_type(mime, false)
                .map(|app| {
                    (
                        app.display_name().to_string(),
                        app.id().as_deref() == Some(ID),
                        false,
                        None,
                    )
                })
                .unwrap_or_default(),
        )
    }
    pub async fn set(mime: &str, _: &str, restore: bool) -> Result<(), ()> {
        if restore {
            return Err(());
        }
        DesktopAppInfo::new(ID)
            .ok_or(())?
            .set_as_default_for_type(mime)
            .map_err(|_| ())
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos")))]
mod platform {
    #[cfg(not(target_os = "windows"))]
    pub fn available() -> bool {
        false
    }
    #[cfg(not(target_os = "windows"))]
    pub fn current(_: &str, _: &str) -> Option<(String, bool, bool, Option<String>)> {
        None
    }
    pub async fn set(_: &str, _: &str, _: bool) -> Result<(), ()> {
        Err(())
    }
}

#[tauri::command]
pub fn open_default_apps() -> Result<(), ()> {
    #[cfg(target_os = "windows")]
    {
        use std::ptr::{null, null_mut};
        use windows_sys::{
            Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
            core::w,
        };
        // SAFETY: Fixed NUL-terminated strings. Windows owns the actual selection.
        let result = unsafe {
            ShellExecuteW(
                null_mut(),
                w!("open"),
                w!("ms-settings:defaultapps"),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        if (result as isize) > 32 {
            return Ok(());
        }
    }
    Err(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(target_os = "macos")]
    #[test]
    fn read_pdf_association_without_changing_it() {
        if objc2::available!(macos = 12.0) {
            let groups = associations();
            assert!(
                groups
                    .iter()
                    .any(|(id, exts)| id == "com.adobe.pdf" && exts == &["pdf"])
            );
            assert_eq!(
                groups
                    .iter()
                    .filter(|(_, exts)| exts.iter().any(|e| e == "jpg" || e == "jpeg"))
                    .count(),
                1
            );
            for (id, exts) in groups {
                let (_, active, preview, previous) = platform::current(&id, &exts[0]).unwrap();
                assert!(!active || !preview);
                assert!(active || previous.is_none());
            }
        }
    }

    #[test]
    fn only_registered_types_and_no_generic_text_handler() {
        let list = formats();
        assert!(
            list.iter()
                .all(|(mime, exts)| !exts.is_empty() && mime != "text/plain")
        );
        assert!(
            list.iter()
                .any(|(mime, exts)| mime == "application/pdf" && exts == &["pdf"])
        );
        assert!(
            list.iter()
                .any(|(mime, exts)| mime == "image/jpeg" && exts.contains(&"jpeg".into()))
        );
        for ext in ["sh", "exe", "", "../pdf", "txt"] {
            assert!(
                tauri::async_runtime::block_on(make_default(ext.into(), None, String::new()))
                    .is_err()
            );
        }
    }
}
