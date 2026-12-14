use crate::ui;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

type Entries = Vec<(PathBuf, bool)>;

fn history(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| dir.join("recent.json"))
        .map_err(|e| e.to_string())
}

fn read(path: &Path) -> Entries {
    std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write(path: &Path, entries: &Entries) -> std::io::Result<()> {
    let dir = path.parent().unwrap();
    std::fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer(&mut tmp, entries)?;
    tmp.persist(path)?;
    Ok(())
}

#[tauri::command]
pub fn recent_items(app: AppHandle) -> Result<Entries, String> {
    Ok(read(&history(&app)?))
}

fn remember(items: &mut Entries, path: PathBuf, directory: bool, pinned: &Entries) {
    items.retain(|(old, _)| old != &path);
    items.insert(0, (path, directory));
    let mut count = 0;
    items.retain(|(p, dir)| {
        if *dir != directory || pinned.iter().any(|(path, _)| path == p) {
            return true;
        }
        count += 1;
        count <= 6
    });
}

// Never accept a new path as a grant from web storage. Only remember
// selections the picker or OS has already authorized in this process.
#[tauri::command]
pub fn remember_recent(app: AppHandle, path: PathBuf) -> Result<(), String> {
    if super::is_quick_preview() || !app.fs_scope().is_allowed(&path) {
        return Err("Keine Freigabe".into());
    }
    let path = path.canonicalize().map_err(|e| e.to_string())?;
    let package = crate::formats::rtfd(&path);
    let directory = path.is_dir() && !package;
    if !directory && !path.is_file() && !package {
        return Err(ui("Keine Datei", "Not a file").into());
    }
    let file = history(&app)?;
    let mut items = read(&file);
    remember(
        &mut items,
        path,
        directory,
        &read(&file.with_file_name("pinned.json")),
    );
    write(&file, &items).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn forget_recent(app: AppHandle, path: Option<PathBuf>) -> Result<Entries, String> {
    let file = history(&app)?;
    let mut items = read(&file);
    items.retain(|(p, _)| path.as_ref().is_some_and(|target| target != p));
    let pins = file.with_file_name("pinned.json");
    let mut pinned = read(&pins);
    pinned.retain(|item| items.contains(item));
    write(&pins, &pinned).map_err(|e| e.to_string())?;
    write(&file, &items).map_err(|e| e.to_string())?;
    Ok(items)
}

#[tauri::command]
pub fn pinned_items(app: AppHandle, toggle: Option<PathBuf>) -> Result<Entries, String> {
    let file = history(&app)?;
    let pins = file.with_file_name("pinned.json");
    let mut items = read(&pins);
    if let Some(path) = toggle {
        let entry = read(&file)
            .into_iter()
            .find(|(p, _)| *p == path)
            .ok_or("Nicht im Verlauf")?;
        if items.contains(&entry) {
            items.retain(|item| item != &entry);
        } else {
            items.push(entry);
        }
        write(&pins, &items).map_err(|e| e.to_string())?;
    }
    Ok(items)
}

fn available(items: &Entries, path: &Path, directory: bool) -> bool {
    items.iter().any(|(p, dir)| p == path && *dir == directory)
        && path.canonicalize().is_ok_and(|p| p == path)
        && if directory {
            path.is_dir()
        } else {
            path.is_file() || crate::formats::rtfd(path)
        }
}

#[tauri::command]
pub async fn reopen_recent(app: AppHandle, path: PathBuf, directory: bool) -> Result<(), String> {
    let file = history(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        if super::is_quick_preview() || !available(&read(&file), &path, directory) {
            return Err(ui("Eintrag nicht mehr verfügbar", "Item no longer available").into());
        }
        super::allow_selection(&app.fs_scope(), &path, directory)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reopens_only_saved_paths_of_the_original_kind() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().canonicalize().unwrap();
        let history = dir.join("recent.json");
        let mut items = vec![];
        remember(&mut items, dir.clone(), true, &vec![]);
        for i in 0..8 {
            remember(&mut items, dir.join(i.to_string()), false, &vec![]);
        }
        remember(&mut items, dir.clone(), true, &vec![]);
        assert_eq!(items.len(), 7);
        write(&history, &items).unwrap();
        let saved = read(&history);
        assert!(available(&saved, &dir, true));
        assert!(!available(&saved, &dir, false));
        assert!(!available(&saved, &history, false));
        assert!(!available(&saved, &dir.join("7"), false));
        assert!(!saved.iter().any(|(p, _)| *p == dir.join("0")));
    }
}
