use objc2::MainThreadMarker;
use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};
use std::path::PathBuf;
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

/// AppKit supports selecting files and directories together in one native Open panel.
#[tauri::command]
pub async fn pick_items(app: AppHandle) -> Result<Vec<(PathBuf, bool)>, String> {
    let (send, mut receive) = tauri::async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let mtm = MainThreadMarker::new().expect("AppKit main thread");
        let panel = NSOpenPanel::openPanel(mtm);
        panel.setCanChooseFiles(true);
        panel.setCanChooseDirectories(true);
        panel.setAllowsMultipleSelection(true);
        let mut items = Vec::new();
        if panel.runModal() == NSModalResponseOK {
            for url in panel.URLs().iter() {
                if let Some(path) = url.to_file_path() {
                    let directory = url.hasDirectoryPath() && !super::formats::rtfd(&path);
                    items.push((path, directory));
                }
            }
        }
        let _ = send.try_send(items);
    })
    .map_err(|e| e.to_string())?;
    let items = receive
        .recv()
        .await
        .ok_or_else(|| "Open panel unavailable".to_string())?;
    let scope = app.fs_scope();
    for (path, directory) in &items {
        super::allow_selection(&scope, path, *directory)?;
    }
    Ok(items)
}
