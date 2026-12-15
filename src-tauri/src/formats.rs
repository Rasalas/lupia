// Helpers only accept explicitly granted files. Never launch, mount, or unpack a package.
use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

pub fn rtfd(path: &Path) -> bool {
    path.extension()
        .is_some_and(|s| s.eq_ignore_ascii_case("rtfd"))
        && path.is_dir()
        && !path.is_symlink()
}

#[tauri::command]
pub async fn read_rtfd(app: AppHandle, path: PathBuf) -> Result<tauri::ipc::Response, String> {
    if !app.fs_scope().is_allowed(&path) || !rtfd(&path) {
        return Err("Invalid package".into());
    }
    tauri::async_runtime::spawn_blocking(move || package_text(&path).map(tauri::ipc::Response::new))
        .await
        .map_err(|e| e.to_string())?
}

fn package_text(path: &Path) -> Result<Vec<u8>, String> {
    package_file(&path.join("TXT.rtf"), 24 * 1024 * 1024)
}

fn package_file(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    if !path
        .symlink_metadata()
        .is_ok_and(|m| m.is_file() && m.len() <= limit)
    {
        return Err("Invalid package file".into());
    }
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(path).map_err(|e| e.to_string())?;
    if !file.metadata().is_ok_and(|m| m.is_file()) {
        return Err("Invalid package file".into());
    }
    let mut bytes = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| e.to_string())?;
    if bytes.len() as u64 > limit {
        return Err("File too large".into());
    }
    Ok(bytes)
}

fn attachments(path: &Path) -> Result<Vec<(String, u64)>, String> {
    let mut files = Vec::new();
    for entry in path
        .read_dir()
        .map_err(|e| e.to_string())?
        .take(4096)
        .flatten()
    {
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if name.starts_with('.')
            || name.contains(['/', '\\', ':'])
            || name.eq_ignore_ascii_case("TXT.rtf")
        {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.is_file() {
                files.push((name, meta.len()));
            }
        }
        if files.len() == 256 {
            break;
        }
    }
    files.sort();
    Ok(files)
}

fn attachment(path: &Path, name: &str) -> Result<Vec<u8>, String> {
    if !attachments(path)?.iter().any(|(file, _)| file == name) {
        return Err("Invalid attachment".into());
    }
    package_file(&path.join(name), 64 * 1024 * 1024)
}

#[tauri::command]
pub async fn rtfd_attachments(app: AppHandle, path: PathBuf) -> Result<Vec<(String, u64)>, String> {
    if !app.fs_scope().is_allowed(&path) || !rtfd(&path) {
        return Err("Invalid package".into());
    }
    tauri::async_runtime::spawn_blocking(move || attachments(&path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_rtfd_attachment(
    app: AppHandle,
    path: PathBuf,
    name: String,
) -> Result<tauri::ipc::Response, String> {
    if !app.fs_scope().is_allowed(&path) || !rtfd(&path) {
        return Err("Invalid package".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        attachment(&path, &name).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn run(command: Command, seconds: u64) -> Result<(), String> {
    if run_status(command, seconds).map_err(|e| e.to_string())? {
        Ok(())
    } else {
        Err("Decoder failed".into())
    }
}

pub(crate) fn run_status(mut command: Command, seconds: u64) -> std::io::Result<bool> {
    let mut child = command.stdin(Stdio::null()).stderr(Stdio::null()).spawn()?;
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            return Ok(status.success());
        }
        if start.elapsed() > Duration::from_secs(seconds) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::ErrorKind::TimedOut.into());
        }
        std::thread::sleep(Duration::from_millis(80));
    }
}

#[tauri::command]
pub async fn package_contents(app: AppHandle, path: PathBuf) -> Result<Vec<String>, String> {
    if !app.fs_scope().is_allowed(&path)
        || !path.is_file()
        || !path.extension().is_some_and(|ext| {
            ["dmg", "exe", "apk"]
                .iter()
                .any(|e| ext.eq_ignore_ascii_case(e))
        })
    {
        return Err("Invalid package".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Read;
        let mut out = tempfile::tempfile().map_err(|e| e.to_string())?;
        let mut command = crate::video::tool("7z");
        command
            .args(["l", "-slt", "-ba", "-bsp0", "-sccUTF-8", "-p-", "--"])
            .arg(path)
            .stdout(out.try_clone().map_err(|e| e.to_string())?);
        run(command, 12)?;
        use std::io::Seek;
        out.rewind().map_err(|e| e.to_string())?;
        let mut list = Vec::new();
        out.take(2 * 1024 * 1024)
            .read_to_end(&mut list)
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&list)
            .lines()
            .filter_map(|line| line.strip_prefix("Path = "))
            .take(3000)
            .map(|name| name.chars().take(500).collect())
            .collect())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn media_fallback(app: AppHandle, path: PathBuf) -> Result<tauri::ipc::Response, String> {
    if !app.fs_scope().is_allowed(&path) || !path.is_file() {
        return Err("Invalid media".into());
    }
    tauri::async_runtime::spawn_blocking(move || transcode(&path).map(tauri::ipc::Response::new))
        .await
        .map_err(|e| e.to_string())?
}

fn transcode(path: &Path) -> Result<Vec<u8>, String> {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    // Force the container, so disguised playlists cannot refer to other files.
    let format = match ext.as_str() {
        "avi" => "avi",
        "wmv" => "asf",
        "3gp" | "3gpp" | "3g2" => "mov",
        "mpg" | "mpeg" | "mpe" => "mpeg",
        "aif" | "aiff" => "aiff",
        "opus" => "ogg",
        "aac" => "aac",
        _ => return Err("Unsupported container".into()),
    };
    let video = matches!(format, "avi" | "asf" | "mov" | "mpeg");
    let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
    let out = dir.path().join("preview.mp4");
    let mut cmd = crate::video::tool("ffmpeg");
    cmd.args([
        "-nostdin",
        "-loglevel",
        "error",
        "-protocol_whitelist",
        "file",
        "-f",
        format,
        "-i",
    ])
    .arg(path)
    .args(["-sn", "-dn", "-map_metadata", "-1", "-threads", "3"]);
    if video {
        let stream = if format == "mov" { "0:v:0?" } else { "0:v:0" };
        cmd.args(["-map",stream,"-map","0:a:0?","-vf",
            "scale=w='min(iw,1600)':h='min(ih,1000)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-c:v","libx264","-preset","veryfast","-pix_fmt","yuv420p"]);
    } else {
        cmd.args(["-vn", "-map", "0:a:0"]);
    }
    cmd.args([
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-fs",
        "134217728",
        "-movflags",
        "+faststart",
    ])
    .arg(&out)
    .stdout(Stdio::null());
    run(cmd, 90)?;
    if out.metadata().map_err(|e| e.to_string())?.len() >= 134000000 {
        return Err("Media preview too large".into());
    }
    std::fs::read(out).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_real_rtfd_directories_are_packages() {
        let dir = tempfile::tempdir().unwrap();
        let package = dir.path().join("Test.RTFD");
        assert!(!rtfd(dir.path()));
        std::fs::create_dir(&package).unwrap();
        assert!(rtfd(&package));
        assert!(package_text(&package).is_err());
        let document = package.join("TXT.rtf");
        let text = br"{\rtf1 example}";
        std::fs::write(&document, text).unwrap();
        assert_eq!(package_text(&package).unwrap(), text);
        std::fs::write(package.join("photo.png"), b"image").unwrap();
        assert_eq!(
            attachments(&package).unwrap(),
            vec![("photo.png".into(), 5)]
        );
        assert_eq!(attachment(&package, "photo.png").unwrap(), b"image");
        for name in [
            "../outside.rtf",
            "/etc/passwd",
            "TXT.rtf",
            "..",
            "./photo.png",
        ] {
            assert!(attachment(&package, name).is_err());
        }

        #[cfg(unix)]
        {
            let link = dir.path().join("link.rtfd");
            std::os::unix::fs::symlink(&package, &link).unwrap();
            assert!(!rtfd(&link));
            std::fs::remove_file(&document).unwrap();
            let outside = dir.path().join("outside.rtf");
            std::fs::write(&outside, text).unwrap();
            std::os::unix::fs::symlink(&outside, &document).unwrap();
            std::os::unix::fs::symlink(&outside, package.join("link.png")).unwrap();
            assert!(attachment(&package, "link.png").is_err());
            assert!(package_text(&package).is_err());
        }
    }

    #[test]
    fn rejects_other_inputs_before_running_a_decoder() {
        assert_eq!(
            transcode(Path::new("example.m3u8")).unwrap_err(),
            "Unsupported container"
        );
    }

    #[test]
    #[ignore = "requires local FFmpeg with encoders"]
    fn preview_media_containers() {
        let dir = tempfile::tempdir().unwrap();
        for ext in ["avi", "wmv", "3GP", "mpg", "mpeg", "opus", "aac", "aiff"] {
            let file = dir.path().join(format!("sample.{ext}"));
            let input = if matches!(ext, "avi" | "wmv" | "3GP" | "mpg" | "mpeg") {
                "color=blue:size=176x144"
            } else {
                "sine=frequency=300"
            };
            let mut cmd = crate::video::tool("ffmpeg");
            cmd.args([
                "-loglevel",
                "error",
                "-f",
                "lavfi",
                "-i",
                input,
                "-t",
                "0.2",
            ]);
            let codec = match ext {
                "3GP" => Some("h263"),
                "mpg" => Some("mpeg1video"),
                "mpeg" => Some("mpeg2video"),
                _ => None,
            };
            if let Some(codec) = codec {
                cmd.args(["-c:v", codec]);
            }
            cmd.arg(&file);
            run(cmd, 10).unwrap();
            let output = transcode(&file).unwrap_or_else(|e| panic!("{ext} failed: {e}"));
            assert_eq!(&output[4..8], b"ftyp");
        }
    }
}
