//! One window per Space session. The inherited pipe is the only selection
//! channel. JSON lines preserve newlines in Finder filenames.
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

fn place_window(native: &objc2_app_kit::NSWindow, [x, y, width, height]: [f64; 4]) {
    if width <= 0.0 || height <= 0.0 {
        return;
    }
    let mut frame = native.frame();
    frame.size.width = frame.size.width.min(width);
    frame.size.height = frame.size.height.min(height);
    frame.origin.x = x + ((width - frame.size.width) / 2.0).round();
    frame.origin.y = y + ((height - frame.size.height) / 2.0).round();
    native.setFrame_display(frame, false);
}

pub fn wait_for_file(app: AppHandle) {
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
        app.exit(0);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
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
