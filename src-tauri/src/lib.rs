mod archive;
#[cfg(any(target_os = "macos", target_os = "linux"))]
mod cups;
mod default_apps;
mod eidas;
#[cfg(target_os = "macos")]
mod finder_preview;
mod formats;
#[cfg(target_os = "macos")]
mod magnify;
#[cfg(target_os = "macos")]
mod menu;
mod package_check;
mod payto;
#[cfg(target_os = "macos")]
mod picker;
mod preview_integration;
#[cfg(target_os = "macos")]
mod printing;
mod recent;
mod revocation;
mod save;
mod updates;
mod video;

use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_fs::FsExt;

// The webview resolves the saved preference or the system locale on startup.
static GERMAN: AtomicBool = AtomicBool::new(false);

fn ui(de: &'static str, en: &'static str) -> &'static str {
    if GERMAN.load(Ordering::Relaxed) {
        de
    } else {
        en
    }
}

#[tauri::command]
async fn set_interface(app: AppHandle, german: bool, theme: String) -> tauri::Result<()> {
    app.set_theme(match theme.as_str() {
        "light" => Some(tauri::Theme::Light),
        "dark" => Some(tauri::Theme::Dark),
        _ => None,
    });
    let _previous = GERMAN.swap(german, Ordering::Relaxed);
    #[cfg(target_os = "macos")]
    if _previous != german {
        app.set_menu(menu::build(&app)?)?;
    }
    Ok(())
}

/// Files the OS asked us to open ("Open with", double-click) that the web app has not picked up yet.
#[derive(Default)]
struct OpenedFiles(Mutex<Vec<String>>);

#[tauri::command]
fn take_opened_files(
    app: AppHandle,
    state: tauri::State<OpenedFiles>,
) -> Result<Vec<String>, String> {
    let paths = {
        let mut pending = state.0.lock().unwrap();
        // Finder sends a selection snapshot, not an import queue. The initial
        // read can race with the first notification and must be idempotent.
        #[cfg(target_os = "macos")]
        if finder_preview::standby() {
            pending.clone()
        } else {
            std::mem::take(&mut *pending)
        }
        #[cfg(not(target_os = "macos"))]
        std::mem::take(&mut *pending)
    };
    let scope = app.fs_scope();
    for path in &paths {
        #[cfg(target_os = "macos")]
        if finder_preview::standby() && path.ends_with('/') {
            continue; // Folder summaries need no filesystem grant in the WebView.
        }
        allow_selection(&scope, Path::new(path), false)?;
    }
    Ok(paths)
}

// NSOpenPanel and OS file-open events bypass tauri-plugin-dialog's grants.
// Register the exact selection, including literal dot-prefixed parent names.
fn allow_selection(scope: &tauri::fs::Scope, path: &Path, directory: bool) -> Result<(), String> {
    if directory {
        scope.allow_directory(path, false)
    } else {
        scope.allow_file(path)
    }
    .map_err(|e| e.to_string())
}

fn extensions() -> impl Iterator<Item = &'static str> {
    env!("PREVIEW_EXTENSIONS").split(',')
}

/// Enumerate siblings, never their contents. Ignore directories, links and hidden files.
fn folder_files(dir: &Path, explicit: bool) -> std::io::Result<Vec<String>> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        let ext = path
            .extension()
            .and_then(|ext| ext.to_str())
            .or_else(|| (path.file_name()?.to_str()? == ".env").then_some("env"))
            .unwrap_or_default();
        let env = entry
            .file_name()
            .to_string_lossy()
            .eq_ignore_ascii_case(".env");
        if (!explicit
            && !extensions().any(|e| ext.eq_ignore_ascii_case(e))
            && !matches!(ext.to_ascii_lowercase().as_str(), "dmg" | "exe" | "apk"))
            || (!env && entry.file_name().to_string_lossy().starts_with('.'))
            || !(entry.file_type()?.is_file() || formats::rtfd(&path))
        {
            continue;
        }
        if let Some(path) = path.to_str() {
            files.push(path.to_owned());
        }
    }
    Ok(files)
}

#[tauri::command]
async fn list_folder(app: AppHandle, path: PathBuf) -> Result<Vec<String>, String> {
    let scope = app.fs_scope();
    tauri::async_runtime::spawn_blocking(move || {
        if !scope.is_allowed(&path) {
            return Err(ui("Ordner nicht freigegeben", "Folder access not granted").to_owned());
        }
        let selected = path.is_file() || formats::rtfd(&path);
        let dir = if selected {
            path.parent().unwrap_or(&path)
        } else {
            &path
        };
        let files = folder_files(dir, !selected).map_err(|e| e.to_string())?;
        // A selected file grants browsing supported siblings, never subtrees.
        if selected {
            for file in &files {
                scope.allow_file(file).map_err(|e| e.to_string())?;
            }
        }
        Ok(files)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Read one extra byte so the frontend can tell when a preview was clipped.
#[tauri::command]
async fn read_text_preview(
    app: AppHandle,
    path: PathBuf,
    offset: Option<u64>,
    length: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    if !app.fs_scope().is_allowed(&path) {
        return Err("File access not granted".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Read, Seek, SeekFrom};
        let mut bytes = Vec::new();
        let sql = path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("sql"));
        let limit = if sql { 16 } else { 2 };
        let mut file = std::fs::File::open(&path).map_err(|e| e.to_string())?;
        let count = match (offset, length) {
            (None, None) => limit * 1024 * 1024 + 1,
            (Some(start), Some(count)) if count <= 2 * 1024 * 1024 && path.is_file() => {
                file.seek(SeekFrom::Start(start))
                    .map_err(|e| e.to_string())?;
                count
            }
            _ => return Err("Invalid file range".into()),
        };
        file.take(count)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Let the WebView seek in the selected media file using byte ranges.
#[tauri::command]
fn allow_media(app: AppHandle, path: PathBuf) -> Result<u64, String> {
    if !app.fs_scope().is_allowed(&path) {
        return Err("File outside scope".into());
    }
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    if !path.is_file()
        || !env!("PREVIEW_MEDIA_EXTENSIONS")
            .split(',')
            .any(|allowed| ext.eq_ignore_ascii_case(allowed))
    {
        return Err("Unsupported media file".into());
    }
    let size = path.metadata().map_err(|e| e.to_string())?.len();
    app.asset_protocol_scope()
        .allow_file(path)
        .map_err(|e| e.to_string())?;
    Ok(size)
}

/// Random access for embedded artwork, including tags after a large audio stream.
#[tauri::command]
async fn read_media_range(
    app: AppHandle,
    path: PathBuf,
    offset: u64,
    length: u64,
) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Read, Seek, SeekFrom};
        if length > 1024 * 1024 || !app.asset_protocol_scope().is_allowed(&path) {
            return Err("Invalid media range".to_string());
        }
        let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
        file.seek(SeekFrom::Start(offset))
            .map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.take(length)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Do not load large neighbouring documents just to generate a tiny preview.
#[tauri::command]
async fn thumbnail_bytes(path: PathBuf) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        const LIMIT: u64 = 24 * 1024 * 1024;
        let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
        let meta = file.metadata().map_err(|e| e.to_string())?;
        if !meta.is_file() || meta.len() > LIMIT {
            return Err("Thumbnail unavailable".to_string());
        }
        let mut bytes = Vec::new();
        file.take(LIMIT)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Always confirm the actual path in a native dialog. Never fall back to unlink.
#[tauri::command]
async fn trash_file(app: AppHandle, path: PathBuf) -> Result<bool, String> {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    if !path.is_absolute()
        || !path.symlink_metadata().is_ok_and(|m| m.is_file())
        || !path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|ext| extensions().any(|e| ext.eq_ignore_ascii_case(e)))
    {
        return Err("Unsupported file".into());
    }
    let confirmed = app
        .dialog()
        .message(format!(
            "{}\n\n{}",
            ui(
                "Diese Datei in den Papierkorb verschieben?",
                "Move this file to the trash?"
            ),
            path.display()
        ))
        .title(ui("Datei entfernen", "Remove file"))
        .buttons(MessageDialogButtons::OkCancelCustom(
            ui("In den Papierkorb", "Move to Trash").into(),
            ui("Abbrechen", "Cancel").into(),
        ))
        .blocking_show();
    if confirmed {
        trash::delete(path).map_err(|e| e.to_string())?;
    }
    Ok(confirmed)
}

#[tauri::command]
fn quick_preview() -> serde_json::Value {
    #[cfg(target_os = "macos")]
    if finder_preview::standby() {
        return serde_json::json!("finder");
    }
    serde_json::json!(is_quick_preview())
}

fn is_quick_preview() -> bool {
    #[cfg(target_os = "macos")]
    if finder_preview::standby() {
        return true;
    }
    std::env::args().nth(1).as_deref() == Some("--preview")
}

#[tauri::command]
fn dismiss_preview(window: tauri::WebviewWindow) -> tauri::Result<()> {
    if is_quick_preview() {
        window.close()?;
    }
    Ok(())
}

/// Turns command-line arguments into absolute paths of existing files.
/// Linux file managers may pass `file://` URIs, and paths can be relative to the caller's directory.
fn file_args(args: impl IntoIterator<Item = String>, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .filter(|a| !a.starts_with('-'))
        .filter_map(|a| {
            let path = if a.starts_with("file://") {
                tauri::Url::parse(&a).ok()?.to_file_path().ok()?
            } else {
                PathBuf::from(a)
            };
            let path = if path.is_absolute() {
                path
            } else {
                cwd.join(path)
            };
            (path.is_file() || formats::rtfd(&path)).then(|| path.to_string_lossy().into_owned())
        })
        .collect()
}

fn hand_over(app: &AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    app.state::<OpenedFiles>().0.lock().unwrap().extend(paths);
    let _ = app.emit("files-opened", ());
}

// A WebKit copy command can arrive via the Edit menu without a web user
// activation. Send the actual PNG bytes to the system pasteboard in that case too.
#[cfg(target_os = "macos")]
#[tauri::command]
fn copy_png(request: tauri::ipc::Request<'_>) -> Result<(), &'static str> {
    use objc2_app_kit::NSPasteboard;
    use objc2_foundation::{NSData, ns_string};
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Missing PNG");
    };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("Invalid PNG");
    }
    let data = NSData::with_bytes(bytes);
    let board = NSPasteboard::generalPasteboard();
    board.clearContents();
    board
        .setData_forType(Some(&data), ns_string!("public.png"))
        .then_some(())
        .ok_or("Could not copy PNG")
}

static UNSAVED: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_unsaved(dirty: bool) {
    UNSAVED.store(dirty, Ordering::SeqCst);
}

#[tauri::command]
fn exit_after_flush(app: AppHandle) {
    set_unsaved(false);
    app.exit(0);
}

fn app_context<R: tauri::Runtime>() -> tauri::Context<R> {
    let context = tauri::generate_context!();
    #[cfg(target_os = "macos")]
    let context = finder_preview::prepare(context);
    context
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--preview-service")) {
        if let Err(e) = preview_integration::serve() {
            eprintln!("{e}");
        }
        return;
    }
    let mut builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    if finder_preview::standby() {
        // Starting the next hidden viewer must not take focus from Finder
        // or from the preview the user is currently reading.
        builder = builder.activate_ignoring_other_apps(false);
    }
    #[cfg(desktop)]
    if !is_quick_preview() {
        // Must come first: a second launch ("Open with" on Windows/Linux, several selected files)
        // forwards its files to the running window instead of opening another one.
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            hand_over(app, file_args(args.into_iter().skip(1), Path::new(&cwd)));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }));
    }
    builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(|app, event| {
        if let Some(command) = event.id().as_ref().strip_prefix("pdf-") {
            let _ = app.emit("document-command", command);
        }
    });
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(OpenedFiles::default())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            if let Some(window) = app.get_webview_window("main") {
                magnify::install(window);
            }
            #[cfg(target_os = "macos")]
            if finder_preview::standby() {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                finder_preview::wait_for_file(app.handle().clone());
                return Ok(());
            }
            // Windows and Linux pass files to open as arguments; macOS uses RunEvent::Opened below.
            let cwd = std::env::current_dir().unwrap_or_default();
            hand_over(app.handle(), file_args(std::env::args().skip(1), &cwd));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_interface,
            default_apps::default_apps,
            default_apps::make_default,
            default_apps::open_default_apps,
            set_unsaved,
            exit_after_flush,
            take_opened_files,
            save::replace_document,
            payto::payto_handler,
            payto::open_payto,
            recent::pinned_items,
            recent::recent_items,
            recent::remember_recent,
            recent::forget_recent,
            recent::reopen_recent,
            list_folder,
            #[cfg(target_os = "macos")]
            picker::pick_items,
            #[cfg(target_os = "macos")]
            finder_preview::open_in_lupia,
            #[cfg(target_os = "macos")]
            finder_preview::preview_keyboard,
            #[cfg(target_os = "macos")]
            finder_preview::finder_folder,
            #[cfg(target_os = "macos")]
            copy_png,
            #[cfg(target_os = "macos")]
            printing::print_pdf,
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            cups::print_queues,
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            cups::printer_options,
            #[cfg(any(target_os = "macos", target_os = "linux"))]
            cups::print_direct,
            formats::read_rtfd,
            formats::rtfd_attachments,
            formats::read_rtfd_attachment,
            package_check::verify_package,
            formats::media_fallback,
            formats::package_contents,
            archive::archive_list,
            archive::archive_entry,
            archive::unpack_archive,
            archive::cancel_unpacking,
            allow_media,
            read_media_range,
            thumbnail_bytes,
            trash_file,
            updates::signed_update,
            eidas::eidas,
            eidas::eidas_update,
            revocation::system_roots,
            revocation::revocation_evidence,
            video::export_video,
            video::video_rate,
            read_text_preview,
            quick_preview,
            preview_integration::preview_integration,
            dismiss_preview
        ])
        .build(app_context())
        .expect("error while building the app")
        .run(|_app, _event| {
            if UNSAVED.load(Ordering::SeqCst) {
                match &_event {
                    tauri::RunEvent::ExitRequested { api, .. } => {
                        api.prevent_exit();
                        let _ = _app.emit("document-command", "request-exit");
                    }
                    tauri::RunEvent::WindowEvent {
                        event: tauri::WindowEvent::CloseRequested { api, .. },
                        ..
                    } => {
                        api.prevent_close();
                        let _ = _app.emit("document-command", "request-exit");
                    }
                    _ => {}
                }
            }
            if matches!(_event, tauri::RunEvent::Exit) {
                updates::finish(_app);
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let paths = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                hand_over(_app, paths);
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{app_context, file_args, folder_files};
    use std::path::Path;

    #[test]
    fn native_picker_grants_selected_files_under_hidden_parents() {
        use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder};
        use tauri_plugin_fs::FsExt;
        let app = mock_builder()
            .plugin(tauri_plugin_fs::init())
            .build(app_context())
            .unwrap();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let read = |file: &Path| {
            get_ipc_response(
                &window,
                tauri::webview::InvokeRequest {
                    cmd: "plugin:fs|read_file".into(),
                    callback: tauri::ipc::CallbackFn(0),
                    error: tauri::ipc::CallbackFn(1),
                    url: if cfg!(windows) {
                        "http://tauri.localhost"
                    } else {
                        "tauri://localhost"
                    }
                    .parse()
                    .unwrap(),
                    body: tauri::ipc::InvokeBody::Json(serde_json::json!({"path":file})),
                    headers: Default::default(),
                    invoke_key: INVOKE_KEY.into(),
                },
            )
        };
        let scope = app.fs_scope();
        let root = tempfile::tempdir().unwrap();
        let dir = root.path().join(".t3/examples");
        fs::create_dir_all(dir.join("more")).unwrap();
        let nested = dir.join("more/test.pdf");
        fs::write(&nested, b"example").unwrap();
        let file = dir.join("01 Mondsee Querformat.pdf");
        fs::write(&file, b"example").unwrap();
        assert!(read(&file).is_err());
        super::allow_selection(&scope, &dir, true).unwrap();
        assert!(scope.is_allowed(&dir));
        assert!(read(&file).is_ok());
        assert!(read(&nested).is_err());
        super::allow_selection(&scope, &nested, false).unwrap();
        assert!(read(&nested).is_ok());

        // Exercise the real binary examples as well as a synthetic hidden path.
        let samples = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../examples")
            .canonicalize()
            .unwrap();
        super::allow_selection(&scope, &samples, true).unwrap();
        let paths = folder_files(&samples, true).unwrap();
        for n in 1..=9 {
            let prefix = format!("{n:02} ");
            let file = paths
                .iter()
                .map(Path::new)
                .find(|path| {
                    path.file_name()
                        .unwrap()
                        .to_string_lossy()
                        .starts_with(&prefix)
                })
                .unwrap();
            let tauri::ipc::InvokeResponseBody::Raw(bytes) = read(file).unwrap() else {
                panic!("expected binary file")
            };
            assert_eq!(bytes, fs::read(file).unwrap());
        }
    }

    #[test]
    fn lists_only_supported_sibling_files() {
        let dir = std::env::temp_dir().join(format!("pdf-preview-folder-{}", std::process::id()));
        fs::create_dir_all(dir.join("nested.png")).unwrap();
        for file in [
            "Photo.AVIF",
            "02.pdf",
            ".hidden.png",
            "note.txt",
            "movie.MP4",
            "skip.xyz",
            "nested.png/inner.jpg",
        ] {
            fs::write(dir.join(file), b"").unwrap();
        }
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join("Photo.AVIF"), dir.join("link.avif")).unwrap();
        let explicit = folder_files(&dir, true).unwrap();
        assert_eq!(explicit.len(), 5);
        assert!(explicit.iter().any(|file| file.ends_with("skip.xyz")));
        let mut files = folder_files(&dir, false).unwrap();
        files.sort();
        assert_eq!(
            files,
            ["02.pdf", "Photo.AVIF", "movie.MP4", "note.txt"]
                .map(|file| dir.join(file).to_string_lossy().into_owned())
        );
        fs::remove_dir_all(dir).unwrap();
    }

    use std::fs;

    #[test]
    fn resolves_relative_paths_and_file_uris_and_skips_the_rest() {
        let dir = std::env::temp_dir().join("pdf-preview-args-test");
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("a.pdf"), b"%PDF").unwrap();
        fs::write(dir.join("sub/b c.pdf"), b"%PDF").unwrap();
        let uri = tauri::Url::from_file_path(dir.join("sub/b c.pdf"))
            .unwrap()
            .to_string();

        let found = file_args(
            [
                "a.pdf".into(),
                uri,
                "--flag".into(),
                "missing.pdf".into(),
                "sub".into(),
            ],
            &dir,
        );

        assert_eq!(
            found,
            vec![
                dir.join("a.pdf").to_string_lossy().into_owned(),
                dir.join("sub/b c.pdf").to_string_lossy().into_owned(),
            ]
        );
    }
}
