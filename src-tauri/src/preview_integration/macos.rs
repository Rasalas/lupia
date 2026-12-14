use objc2::AnyThread;
use objc2_app_kit::NSRunningApplication;
use objc2_foundation::{NSUserDefaults, ns_string};
use objc2_service_management::{SMAppService, SMAppServiceStatus as Status};
use serde_json::{Value, json};
use std::path::Path;
use std::process::Command;

fn running(helper: &Path) -> Option<objc2::rc::Retained<NSRunningApplication>> {
    NSRunningApplication::runningApplicationsWithBundleIdentifier(ns_string!(
        "de.tbuck.lupia.finderpreview"
    ))
    .iter()
    .find(|app| {
        app.bundleURL()
            .and_then(|u| u.path())
            .is_some_and(|p| Path::new(&p.to_string()) == helper)
    })
}

fn launch(helper: &Path) -> Result<(), String> {
    if Command::new("/usr/bin/open")
        .arg("-g")
        .arg(helper)
        .status()
        .is_ok_and(|s| s.success())
    {
        Ok(())
    } else {
        Err("Could not start Finder helper".into())
    }
}

pub fn configure(action: &str) -> Result<Value, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let helper = exe
        .parent()
        .and_then(Path::parent)
        .ok_or("Missing bundle")?
        .join("Library/LoginItems/Lupia im Finder.app");
    if !helper.join("Contents/MacOS/LupiaFinder").is_file() {
        return Ok(json!({"mode":"mac","state":"missing","login":"unavailable"}));
    }
    // SAFETY: SMAppService is available from macOS 13. Only the login item
    // inside this signed bundle may be managed, never an arbitrary application.
    let service = if objc2::available!(macos = 13.0) {
        Some(unsafe {
            SMAppService::loginItemServiceWithIdentifier(ns_string!("de.tbuck.lupia.finderpreview"))
        })
    } else {
        None
    };
    let current = running(&helper);
    match action {
        "status" => {}
        "zoom-window" | "zoom-content" => {
            crate::finder_preview::set_window_zoom(action == "zoom-window")
        }
        "start" if current.is_none() => launch(&helper)?,
        "start" => {}
        "stop" => {
            if current.is_some_and(|app| !app.terminate()) {
                return Err("Could not stop Finder helper".into());
            }
        }
        "accessibility" => {
            if !Command::new("/usr/bin/open")
                .arg(
                    "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility",
                )
                .status()
                .is_ok_and(|s| s.success())
            {
                return Err("Cannot open Accessibility settings".into());
            }
        }
        "login" | "unlogin" | "approval" => {
            let item = service.as_ref().ok_or("Requires macOS 13")?;
            // SAFETY: the item was created above after the availability check.
            unsafe {
                match action {
                    "approval" => SMAppService::openSystemSettingsLoginItems(),
                    "login" if item.status() != Status::Enabled => {
                        if let Err(e) = item.registerAndReturnError()
                            && item.status() != Status::RequiresApproval
                        {
                            return Err(e.localizedDescription().to_string());
                        }
                    }
                    "unlogin" if item.status() != Status::NotRegistered => {
                        item.unregisterAndReturnError().map_err(|e| e.to_string())?;
                        // Unregistering terminates a managed login item. Keep
                        // this session active if only auto-start was switched off.
                        if current.is_some() {
                            for _ in 0..30 {
                                if running(&helper).is_none() {
                                    break;
                                }
                                std::thread::sleep(std::time::Duration::from_millis(50));
                            }
                            if running(&helper).is_none() {
                                launch(&helper)?;
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        _ => return Err("Unknown action".into()),
    }
    let login = match service.map(|s| unsafe { s.status() }) {
        Some(Status::Enabled) => "on",
        Some(Status::RequiresApproval) => "approval",
        // A freshly installed helper can be absent from the service database
        // until its first registration. Its bundle was checked above.
        Some(Status::NotRegistered | Status::NotFound) => "off",
        _ => "unavailable",
    };
    let state = match running(&helper) {
        None => "off".to_string(),
        Some(app) => {
            // Accessibility is granted to the helper, not the editor.
            let prefix = format!("{}:", app.processIdentifier());
            NSUserDefaults::initWithSuiteName(
                NSUserDefaults::alloc(),
                Some(ns_string!("de.tbuck.lupia.finderpreview")),
            )
            .and_then(|d| d.stringForKey(ns_string!("previewStatus")))
            .and_then(|v| v.to_string().strip_prefix(&prefix).map(str::to_owned))
            .unwrap_or_else(|| "starting".into())
        }
    };
    Ok(
        json!({"mode":"mac","state":state,"login":login,"zoomWindow":crate::finder_preview::window_zoom()}),
    )
}
