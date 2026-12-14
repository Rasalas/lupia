use serde_json::{Value, json};
use std::os::windows::process::CommandExt;
use std::process::Command;

pub fn configure(action: &str) -> Result<Value, String> {
    let helper = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .with_file_name("LupiaExplorer.exe");
    if !helper.is_file() {
        return Ok(json!({"mode":"windows","state":"missing","login":"unavailable"}));
    }
    let command = match action {
        "status" | "start" | "stop" | "login" | "unlogin" => action,
        "approval" => {
            Command::new("explorer.exe")
                .arg("ms-settings:startupapps")
                .spawn()
                .map_err(|e| e.to_string())?;
            "status"
        }
        _ => return Err("Unknown action".into()),
    };
    let flags = Command::new(helper)
        .arg(command)
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .status()
        .map_err(|e| e.to_string())?
        .code()
        .filter(|v| (0..16).contains(v))
        .ok_or("Explorer helper failed")?;
    let state = if flags & 1 == 0 {
        "off"
    } else if flags & 4 != 0 {
        "blocked"
    } else {
        "on"
    };
    let login = if flags & 8 != 0 {
        "approval"
    } else if flags & 2 != 0 {
        "on"
    } else {
        "off"
    };
    Ok(json!({"mode":"windows","state":state,"login":login}))
}
