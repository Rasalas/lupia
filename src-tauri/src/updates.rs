// Packages are kept outside the document store. Only the built-in public key
// authenticates them, never a URL, a release tag, or cached metadata.
use semver::Version;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, Updater, UpdaterBuilder, UpdaterExt};

const RELEASES: &str = "https://github.com/Rasalas/lupia/releases";
static BUSY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static PLAN: std::sync::Mutex<Option<Plan>> = std::sync::Mutex::new(None);

/// The one version the user approved for installation when Lupia quits.
struct Plan {
    version: String,
    beta: bool,
    restart: bool,
}
type Result<T> = std::result::Result<T, &'static str>;

fn endpoint(tag: Option<&str>) -> Result<String> {
    match tag {
        None => Ok(format!("{RELEASES}/latest/download/latest.json")),
        Some(tag) => {
            let version = tag
                .strip_prefix('v')
                .and_then(|v| v.parse::<Version>().ok())
                .ok_or("tag")?;
            Ok(format!("{RELEASES}/download/v{version}/latest.json"))
        }
    }
}

fn accept(current: &Version, next: &Version, beta: bool) -> bool {
    next.cmp_precedence(current).is_gt() && (next.pre.is_empty() || beta)
}

fn store(path: &Path, update: &Update, bytes: &[u8]) -> Result<()> {
    let dir = path.parent().ok_or("cache")?;
    fs::create_dir_all(dir).map_err(|_| "cache")?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|_| "cache")?;
    serde_json::to_writer(&mut tmp, &update.raw_json).map_err(|_| "cache")?;
    tmp.write_all(b"\n")
        .and_then(|_| tmp.write_all(bytes))
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|_| "cache")?;
    tmp.persist(path).map_err(|_| "cache")?;
    Ok(())
}

fn cached(updater: &Updater, path: &Path) -> Result<Option<(Update, Vec<u8>)>> {
    let file = match fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("cache"),
    };
    if file.metadata().map_err(|_| "cache")?.len() > 512 * 1024 * 1024 {
        return Err("size");
    }
    let mut reader = BufReader::new(file);
    let mut line = String::new();
    reader
        .by_ref()
        .take(1024 * 1024)
        .read_line(&mut line)
        .map_err(|_| "cache")?;
    let json = serde_json::from_str(&line).map_err(|_| "cache")?;
    let Some(update) = updater.restore_update(json).map_err(|_| "cache")? else {
        return Ok(None);
    };
    let mut bytes = vec![];
    reader.read_to_end(&mut bytes).map_err(|_| "cache")?;
    update.verify(&bytes).map_err(|_| "signature")?;
    Ok(Some((update, bytes)))
}

fn builder(app: &AppHandle, beta: bool, tag: Option<&str>) -> Result<UpdaterBuilder> {
    Ok(app
        .updater_builder()
        .endpoints(vec![endpoint(tag)?.parse().map_err(|_| "url")?])
        .map_err(|_| "url")?
        .version_comparator(move |current, remote| accept(&current, &remote.version, beta))
        .timeout(Duration::from_secs(25)))
}

fn cache_path(app: &AppHandle) -> Result<PathBuf> {
    let dir = app.path().app_cache_dir().map_err(|_| "cache")?;
    Ok(dir.join("signed-update-v1"))
}

fn install(app: &AppHandle, plan: &Plan) -> Result<()> {
    let builder = builder(app, plan.beta, None)?.restart_after_install(plan.restart);
    // Nobody waits for the new version, so its installer needs no window.
    // The MSI keeps one, since Windows asks for administrator rights.
    #[cfg(windows)]
    let builder = match tauri::utils::platform::bundle_type() {
        Some(tauri::utils::config::BundleType::Nsis) if !plan.restart => {
            builder.installer_arg("/S")
        }
        _ => builder,
    };
    let path = cache_path(app)?;
    let updater = builder.build().map_err(|_| "configuration")?;
    let (update, bytes) = cached(&updater, &path)?.ok_or("cache")?;
    if update.version != plan.version {
        return Err("changed");
    }
    // Consume permission once, even if a Windows installer is cancelled.
    fs::remove_file(&path).map_err(|_| "cache")?;
    update.install(bytes).map_err(|_| "install")
}

/// Runs on the main thread after the last window has closed. On Windows the
/// installer takes over and this call does not return.
pub fn finish(app: &AppHandle) {
    let Some(plan) = PLAN.lock().ok().and_then(|mut plan| plan.take()) else {
        return;
    };
    if let Err(error) = install(app, &plan) {
        // The next start finds the plan unfulfilled and says so.
        eprintln!("Could not install the update: {error}");
    }
    if plan.restart {
        app.restart();
    }
}

#[tauri::command]
pub async fn signed_update(
    app: AppHandle,
    action: String,
    beta: bool,
    tag: Option<String>,
    version: Option<String>,
) -> Result<Option<String>> {
    if super::is_quick_preview() {
        return Ok(None);
    }
    let _guard = BUSY.lock().await;
    let path = cache_path(&app)?;
    let updater = builder(&app, beta, tag.as_deref())?
        .build()
        .map_err(|_| "configuration")?;
    // "startup" reports the downloaded version and renews its plan, "plan"
    // sets or clears it, "restart" also quits to install it right away.
    if ["startup", "plan", "restart"].contains(&action.as_str()) {
        *PLAN.lock().map_err(|_| "plan")? = None;
        if action == "plan" && version.is_none() {
            return Ok(None);
        }
        let staged = cached(&updater, &path);
        if !matches!(staged, Ok(Some(_))) {
            let _ = fs::remove_file(&path);
        }
        let ready = staged?.map(|(update, _)| update.version);
        if ready.is_some() && ready == version {
            let restart = action == "restart";
            *PLAN.lock().map_err(|_| "plan")? = version.map(|version| Plan {
                version,
                beta,
                restart,
            });
            if restart {
                // Takes the usual way out, which asks about unsaved changes.
                app.exit(0);
            }
        } else if action != "startup" {
            return Err("changed");
        }
        return Ok(ready);
    }
    if action != "check" && action != "download" {
        return Err("action");
    }
    let Some(mut update) = updater.check().await.map_err(|_| "check")? else {
        return Ok(None);
    };
    let prefix = format!("{RELEASES}/download/v{}/", update.version);
    if !update.download_url.as_str().starts_with(&prefix) {
        return Err("url");
    }
    if action == "download" {
        if version.as_ref() != Some(&update.version) {
            return Err("changed");
        }
        update.timeout = Some(Duration::from_secs(600));
        let bytes = update
            .download(|_, _| {}, || {})
            .await
            .map_err(|_| "download")?;
        store(&path, &update, &bytes)?;
    }
    Ok(Some(update.version))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn channels_never_downgrade_or_accept_arbitrary_paths() {
        let current = Version::parse("1.2.0").unwrap();
        let beta = Version::parse("1.3.0-beta.1").unwrap();
        assert!(!accept(&current, &beta, false));
        assert!(accept(&current, &beta, true));
        assert!(!accept(&beta, &current, true));
        assert!(!accept(
            &current,
            &Version::parse("1.2.0+build").unwrap(),
            true
        ));
        assert!(accept(&beta, &Version::parse("1.3.0").unwrap(), false));
        assert!(endpoint(Some("v1.0.0/../../bad")).is_err());
        assert_eq!(
            endpoint(Some("v1.3.0-beta.1")).unwrap(),
            format!("{RELEASES}/download/v1.3.0-beta.1/latest.json")
        );
    }
}

// Run with LUPIA_UPDATE_FIXTURE pointing to an unpacked draft. The installation
// target is always a disposable app inside a fresh temporary directory.
#[cfg(all(test, target_os = "macos"))]
#[test]
#[ignore = "requires a signed release and an isolated macOS bundle"]
fn install_signed_fixture() {
    let Some(dir) = std::env::var_os("LUPIA_UPDATE_FIXTURE") else {
        return;
    };
    let dir = std::path::PathBuf::from(dir);
    let json: serde_json::Value =
        serde_json::from_slice(&fs::read(dir.join("latest.json")).unwrap()).unwrap();
    let mut context = super::app_context();
    context.package_info_mut().version = "0.5.6".parse().unwrap();
    let mut plugin = tauri_plugin_updater::Builder::new();
    if let Ok(key) = std::env::var("LUPIA_UPDATE_TEST_PUBLIC_KEY") {
        plugin = plugin.pubkey(key);
    }
    let app = tauri::test::mock_builder()
        .plugin(plugin.build())
        .build(context)
        .unwrap();
    let tmp = tempfile::tempdir().unwrap();
    let exe = tmp.path().join("Lupia.app/Contents/MacOS/lupia");
    fs::create_dir_all(exe.parent().unwrap()).unwrap();
    fs::write(&exe, b"old").unwrap();
    let updater = app
        .updater_builder()
        .executable_path(exe.clone())
        .endpoints(vec![endpoint(None).unwrap().parse().unwrap()])
        .unwrap()
        .build()
        .unwrap();
    let update = updater.restore_update(json.clone()).unwrap().unwrap();
    let name = update
        .download_url
        .path_segments()
        .unwrap()
        .next_back()
        .unwrap();
    let mut bytes = fs::read(dir.join(name)).unwrap();
    let mut forged = json;
    forged["version"] = serde_json::json!("99.0.0");
    assert!(
        updater
            .restore_update(forged)
            .unwrap()
            .unwrap()
            .verify(&bytes)
            .is_err()
    );
    let path = tmp.path().join("update");
    bytes[0] ^= 1;
    store(&path, &update, &bytes).unwrap();
    assert!(matches!(cached(&updater, &path), Err("signature")));
    bytes[0] ^= 1;
    store(&path, &update, &bytes).unwrap();
    let (restored, package) = cached(&updater, &path).unwrap().unwrap();
    assert_eq!(restored.current_version, "0.5.6");
    assert_eq!(restored.version, update.version);
    restored.install(&package).unwrap();
    assert_ne!(fs::read(&exe).unwrap(), b"old");
    assert!(exe.is_file());
}
