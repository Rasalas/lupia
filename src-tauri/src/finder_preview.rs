//! One window per Space session. The inherited pipe is the only selection
//! channel. JSON lines preserve newlines in Finder filenames.
use objc2::MainThreadMarker;
use objc2_app_kit::{NSScreen, NSWindow, NSWindowStyleMask};
use objc2_foundation::{NSNumber, NSString, NSUserDefaults, ns_string};
use std::io::{BufRead, Read, Write};
use std::path::Path;
use tauri::{AppHandle, Context, Emitter, Listener, Manager, Runtime};

pub fn standby() -> bool {
    std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--finder-preview"))
}

pub fn prepare<R: Runtime>(mut context: Context<R>) -> Context<R> {
    if standby() {
        for window in &mut context.config_mut().app.windows {
            window.visible = false;
            window.focus = false;
            window.min_width = Some(380.);
            window.min_height = Some(280.);
            if let Some(position) = &mut window.traffic_light_position {
                position.x = 12.0;
                position.y = 14.0;
            }
        }
    }
    context
}

#[derive(Debug, serde::Deserialize, PartialEq)]
struct Selection {
    path: String,
    // AppKit visible frame in global points, supplied only on first open.
    screen: Option<[f64; 4]>,
}

fn read_selection(pipe: &mut impl BufRead) -> Option<Selection> {
    let mut bytes = vec![];
    pipe.take(32 * 1024).read_until(b'\n', &mut bytes).ok()?;
    if bytes.pop()? != b'\n' {
        return None;
    }
    let mut message: Selection = serde_json::from_slice(&bytes).ok()?;
    if !message.path.is_empty() {
        let path = Path::new(&message.path);
        if !path.is_absolute() {
            return None;
        }
        if !path.is_file() {
            message.path.clear();
        }
    }
    Some(message)
}

// Save only geometry. Offsets from the visible top left survive rearranging
// displays and moving the Dock. A different monitor has its own preference.
fn display_key(screen: &NSScreen) -> Option<objc2::rc::Retained<NSString>> {
    let number = screen
        .deviceDescription()
        .objectForKey(ns_string!("NSScreenNumber"))?
        .downcast::<NSNumber>()
        .ok()?
        .unsignedIntValue();
    Some(NSString::from_str(&format!("FinderPreviewFrame-{number}")))
}

fn remember(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(raw) = window.ns_window() else { return };
    // SAFETY: called only on the main thread while the window is alive.
    let native = unsafe { &*raw.cast::<NSWindow>() };
    if !native.isVisible()
        || native.isMiniaturized()
        || native.styleMask().contains(NSWindowStyleMask::FullScreen)
    {
        return;
    }
    let Some(screen) = native.screen() else {
        return;
    };
    let Some(key) = display_key(&screen) else {
        return;
    };
    let bounds = screen.visibleFrame();
    let frame = native.frame();
    let offsets = [
        frame.origin.x - bounds.origin.x,
        bounds.origin.y + bounds.size.height - frame.origin.y - frame.size.height,
        frame.size.width,
        frame.size.height,
    ];
    if let Ok(value) = serde_json::to_string(&offsets) {
        // SAFETY: NSString is a property-list value accepted by NSUserDefaults.
        unsafe {
            NSUserDefaults::standardUserDefaults()
                .setObject_forKey(Some(&NSString::from_str(&value)), &key)
        };
    }
}

fn placement([x, y, w, h]: [f64; 4], saved: Option<[f64; 4]>) -> [f64; 4] {
    let [left, top, width, height] = saved.unwrap_or_else(|| {
        let width = (w * 0.88).min(1280.).round();
        let height = (h * 0.90).min(860.).round();
        [
            ((w - width) / 2.).round(),
            ((h - height) / 2.).round(),
            width,
            height,
        ]
    });
    let width = width.max(380.).min(w);
    let height = height.max(280.).min(h);
    [
        x + left.clamp(0., w - width),
        y + h - height - top.clamp(0., h - height),
        width,
        height,
    ]
}

fn place_window(native: &NSWindow, area: [f64; 4]) {
    if area[2] <= 0. || area[3] <= 0. {
        return;
    }
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    // Finder and the accessory app can reserve different amounts of space
    // for the menu bar. Use the center to identify the physical display.
    let center = (area[0] + area[2] / 2., area[1] + area[3] / 2.);
    let screen = NSScreen::screens(mtm).iter().find(|screen| {
        let r = screen.frame();
        (r.origin.x..r.origin.x + r.size.width).contains(&center.0)
            && (r.origin.y..r.origin.y + r.size.height).contains(&center.1)
    });
    // Use this process's work area for both saving and restoring. Otherwise
    // the height of the menu bar is subtracted again on each reopen.
    let area = screen
        .as_ref()
        .map(|screen| {
            let r = screen.visibleFrame();
            [r.origin.x, r.origin.y, r.size.width, r.size.height]
        })
        .unwrap_or(area);
    let saved = screen
        .and_then(|screen| display_key(&screen))
        .and_then(|key| NSUserDefaults::standardUserDefaults().stringForKey(&key))
        .and_then(|value| serde_json::from_str(&value.to_string()).ok());
    let mut frame = native.frame();
    [
        frame.origin.x,
        frame.origin.y,
        frame.size.width,
        frame.size.height,
    ] = placement(area, saved);
    native.setFrame_display(frame, false);
}

pub fn wait_for_file(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let handle = app.clone();
        window.on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
                remember(&handle);
            }
        });
    }
    app.listen("preview-painted", |_| {
        let _ = writeln!(std::io::stdout(), "painted");
    });
    std::thread::spawn(move || {
        let mut input = std::io::stdin().lock();
        while let Some(Selection { path, screen }) = read_selection(&mut input) {
            let Some(window) = app.get_webview_window("main") else {
                break;
            };
            // Replace pending work during fast keyboard navigation. Multiple
            // selections must never turn into a combined document.
            *app.state::<super::OpenedFiles>().0.lock().unwrap() =
                (!path.is_empty()).then_some(path).into_iter().collect();
            let _ = app.emit("files-opened", ());
            if app
                .run_on_main_thread(move || {
                    let Ok(raw) = window.ns_window() else { return };
                    // SAFETY: the live Tauri window owns this NSWindow, accessed
                    // only on AppKit's main thread. Keep Finder as key application.
                    let native = unsafe { &*raw.cast::<objc2_app_kit::NSWindow>() };
                    if let Some(screen) = screen {
                        place_window(native, screen);
                    }
                    native.orderFrontRegardless();
                    let _ = writeln!(std::io::stdout(), "shown");
                })
                .is_err()
            {
                break;
            }
        }
        // Closing via Space in Finder closes stdin instead of sending CloseRequested.
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            remember(&handle);
            handle.exit(0);
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keeps_title_visible_on_rearranged_and_smaller_displays() {
        assert_eq!(
            placement([-1920., -180., 1920., 1050.], Some([100., 90., 720., 480.])),
            [-1820., 300., 720., 480.]
        );
        assert_eq!(
            placement([80., 10., 900., 640.], Some([-200., 400., 1800., 500.])),
            [80., 10., 900., 500.]
        );
        assert_eq!(
            placement([0., 0., 1000., 800.], None),
            [60., 40., 880., 720.]
        );
    }

    #[test]
    fn streams_paths_and_clears_selection_until_eof() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("A\nB – 1.pdf");
        std::fs::write(&file, b"example").unwrap();
        let path = file.to_str().unwrap();
        let first = serde_json::json!({"path": path, "screen": [-1920, -180, 1920, 1050]});
        let clear = serde_json::json!({"path": ""});
        let next = serde_json::json!({"path": path});
        let bytes = format!("{first}\n{clear}\n{next}\n");
        let mut pipe = std::io::BufReader::with_capacity(2, bytes.as_bytes());
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: path.into(),
                screen: Some([-1920., -180., 1920., 1050.])
            })
        );
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: String::new(),
                screen: None
            })
        );
        assert_eq!(
            read_selection(&mut pipe),
            Some(Selection {
                path: path.into(),
                screen: None
            })
        );
        assert_eq!(read_selection(&mut pipe), None);
        assert!(read_selection(&mut first.to_string().as_bytes()).is_none());
        assert!(read_selection(&mut &b"{\"path\":\"Cargo.toml\"}\n"[..]).is_none());
        assert!(read_selection(&mut &[0xff, 10][..]).is_none());
        assert!(read_selection(&mut vec![b'/'; 32769].as_slice()).is_none());
    }
}
