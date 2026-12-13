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

#[tauri::command]
pub async fn default_apps() -> Value {
    #[cfg(target_os = "windows")]
    return json!({"mode":"windows"});
    #[cfg(not(target_os = "windows"))]
    {
        if !platform::available() {
            return json!({"mode":"manual"});
        }
        let list = formats()
            .into_iter()
            .filter_map(|(mime, extensions)| {
                let (current, active) = platform::current(&mime, &extensions[0])?;
                Some(json!({"extensions":extensions,"current":current,"active":active}))
            })
            .collect::<Vec<_>>();
        json!({"mode":"types","list":list})
    }
}

#[tauri::command]
pub async fn make_default(extension: String) -> Result<(), ()> {
    let (mime, _) = formats()
        .into_iter()
        .find(|(_, exts)| exts.first() == Some(&extension))
        .ok_or(())?;
    platform::set(&mime, &extension).await
}

#[cfg(target_os = "macos")]
mod platform {
    use block2::RcBlock;
    use objc2::available;
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSBundle, NSError, NSString};
    use objc2_uniform_type_identifiers::UTType;

    pub fn available() -> bool {
        available!(macos = 12.0)
            && NSBundle::mainBundle()
                .bundleURL()
                .to_file_path()
                .is_some_and(|p| p.extension().is_some_and(|e| e == "app"))
    }
    fn content_type(ext: &str) -> Option<objc2::rc::Retained<UTType>> {
        UTType::typeWithFilenameExtension(&NSString::from_str(ext)).filter(|t| !t.isDynamic())
    }
    pub fn current(_: &str, ext: &str) -> Option<(String, bool)> {
        let ty = content_type(ext)?;
        let url = NSWorkspace::sharedWorkspace().URLForApplicationToOpenContentType(&ty);
        let Some(url) = url else {
            return Some((String::new(), false));
        };
        let name = url.lastPathComponent()?.to_string();
        Some((
            name.trim_end_matches(".app").to_owned(),
            url.to_file_path() == NSBundle::mainBundle().bundleURL().to_file_path(),
        ))
    }
    pub async fn set(_: &str, ext: &str) -> Result<(), ()> {
        if !available() {
            return Err(());
        }
        let (send, mut receive) = tauri::async_runtime::channel(1);
        {
            let ty = content_type(ext).ok_or(())?;
            let done = RcBlock::new(move |error: *mut NSError| {
                let _ = send.try_send(error.is_null());
            });
            NSWorkspace::sharedWorkspace()
                .setDefaultApplicationAtURL_toOpenContentType_completionHandler(
                    &NSBundle::mainBundle().bundleURL(),
                    &ty,
                    Some(&done),
                );
        }
        // Some types require an asynchronous user confirmation from macOS.
        if receive.recv().await == Some(true) {
            Ok(())
        } else {
            Err(())
        }
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use gio::{AppInfo, DesktopAppInfo, prelude::AppInfoExt};
    const ID: &str = "Lupia.desktop";
    pub fn available() -> bool {
        DesktopAppInfo::new(ID).is_some()
    }
    pub fn current(mime: &str, _: &str) -> Option<(String, bool)> {
        Some(
            AppInfo::default_for_type(mime, false)
                .map(|app| {
                    (
                        app.display_name().to_string(),
                        app.id().as_deref() == Some(ID),
                    )
                })
                .unwrap_or_default(),
        )
    }
    pub async fn set(mime: &str, _: &str) -> Result<(), ()> {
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
    pub fn current(_: &str, _: &str) -> Option<(String, bool)> {
        None
    }
    pub async fn set(_: &str, _: &str) -> Result<(), ()> {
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
            assert!(platform::current("application/pdf", "pdf").is_some());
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
            assert!(tauri::async_runtime::block_on(make_default(ext.into())).is_err());
        }
    }
}
