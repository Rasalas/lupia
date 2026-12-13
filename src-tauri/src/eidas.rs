use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tauri::{
    Manager,
    ipc::{InvokeBody, Request},
};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

type Result<T> = std::result::Result<T, &'static str>;

// Only the bundled, architecture-specific binary. No user paths, command
// strings or PATH fallback. The PDF travels through a pipe, never a temp file.
fn executable() -> Result<PathBuf> {
    let name = format!("lupia-eidas-{}", std::env::consts::ARCH);
    let sibling = std::env::current_exe()
        .map_err(|_| "missing")?
        .with_file_name(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    if sibling.is_file() {
        return Ok(sibling);
    }
    #[cfg(debug_assertions)]
    {
        let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("eidas-bin");
        for target in [env!("LUPIA_TARGET"), "universal-apple-darwin"] {
            let path = dir.join(format!("{name}-{target}{}", std::env::consts::EXE_SUFFIX));
            if path.is_file() {
                return Ok(path);
            }
        }
    }
    Err("missing")
}

async fn run(mode: &'static str, cache: PathBuf, input: Vec<u8>) -> Result<String> {
    let mut command = tokio::process::Command::new(executable()?);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let mut child = command
        .arg(mode)
        .arg(cache)
        .env_remove("PYTHONPATH")
        .env_remove("PYTHONHOME")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "missing")?;
    let mut stdin = child.stdin.take().ok_or("pipe")?;
    stdin.write_all(&input).await.map_err(|_| "pipe")?;
    drop(stdin);
    drop(input);
    let mut output = String::new();
    const MAX: u64 = 32 * 1024 * 1024;
    child
        .stdout
        .take()
        .ok_or("pipe")?
        .take(MAX)
        .read_to_string(&mut output)
        .await
        .map_err(|_| "pipe")?;
    if output.len() as u64 >= MAX || !child.wait().await.map_err(|_| "process")?.success() {
        return Err("process");
    }
    Ok(output)
}

#[tauri::command]
pub async fn eidas(app: tauri::AppHandle, request: Request<'_>) -> Result<String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("input");
    };
    if bytes.is_empty() {
        return Err("input");
    }
    if bytes.len() > 256 * 1024 * 1024 {
        return Err("size");
    }
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|_| "cache")?
        .join("eu-trust-v1");
    tokio::time::timeout(
        Duration::from_secs(150),
        run("verify", cache, bytes.clone()),
    )
    .await
    .map_err(|_| "timeout")?
}

#[tauri::command]
pub async fn eidas_update(app: tauri::AppHandle) -> Result<String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|_| "cache")?
        .join("eu-trust-v1");
    tokio::time::timeout(Duration::from_secs(150), run("update", cache, Vec::new()))
        .await
        .map_err(|_| "timeout")?
}
