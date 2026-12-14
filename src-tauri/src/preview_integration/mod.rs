// Configuration is read from the operating system every time the page opens.
// Neither a document nor the settings UI supplies a command or a destination.
#[cfg(target_os = "linux")]
#[path = "linux.rs"]
mod platform;
#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;
#[cfg(target_os = "windows")]
#[path = "windows.rs"]
mod platform;

#[tauri::command]
pub async fn preview_integration(action: String) -> Result<serde_json::Value, String> {
    if super::is_quick_preview() {
        return Err("Unavailable in preview".into());
    }
    tauri::async_runtime::spawn_blocking(move || platform::configure(&action))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(target_os = "linux")]
pub use platform::serve;
