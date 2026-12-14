use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri_plugin_fs::FsExt;

// Only replace an opened document with a document of the same type.
fn same_format(path: &Path, bytes: &[u8]) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    match ext.to_ascii_lowercase().as_str() {
        "pdf" => bytes.windows(5).take(1024).any(|s| s == b"%PDF-"),
        "png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "jpg" | "jpeg" | "jpe" | "jfif" => bytes.starts_with(&[255, 216, 255]),
        "webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => false,
    }
}

fn replace(path: &Path, expected: &str, data: &[u8]) -> Result<String, &'static str> {
    let meta = path.symlink_metadata().map_err(|_| "changed")?;
    if !meta.is_file() || meta.permissions().readonly() || !same_format(path, data) {
        return Err("unsupported");
    }
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().ok_or("unsupported")?)
        .map_err(|_| "write")?;
    temp.write_all(data).map_err(|_| "write")?;
    temp.as_file()
        .set_permissions(meta.permissions())
        .map_err(|_| "write")?;
    temp.as_file().sync_all().map_err(|_| "write")?;
    let next = format!("{:x}", Sha256::digest(data));

    // Check the bytes actually opened, even when size and timestamp match.
    let mut original = File::open(path).map_err(|_| "changed")?;
    let mut header = [0; 1024];
    let len = original.read(&mut header).map_err(|_| "read")?;
    if !same_format(path, &header[..len]) {
        return Err("unsupported");
    }
    let mut digest = Sha256::new();
    digest.update(&header[..len]);
    std::io::copy(&mut original, &mut digest).map_err(|_| "read")?;
    drop(original);
    if format!("{:x}", digest.finalize()) != expected {
        return Err("changed");
    }
    // Same volume, no truncation of the original on failed writes.
    temp.persist(path).map_err(|_| "write")?;
    Ok(next)
}

#[tauri::command]
pub async fn replace_document<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, &'static str> {
    let header = |name| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .ok_or("missing")
    };
    let path = PathBuf::from(
        percent_encoding::percent_decode_str(header("path")?)
            .decode_utf8()
            .map_err(|_| "path")?
            .as_ref(),
    );
    let expected = header("digest")?.to_owned();
    if !path.is_absolute() || !app.fs_scope().is_allowed(&path) || super::is_quick_preview() {
        return Err("unsupported");
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("missing");
    };
    let data = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || replace(&path, &expected, &data))
        .await
        .map_err(|_| "write")?
}

#[cfg(test)]
mod tests {
    use super::*;
    const FIRST: &[u8] = b"%PDF-1.6\nfirst";
    const SECOND: &[u8] = b"%PDF-1.6\nother";
    fn digest(bytes: &[u8]) -> String {
        format!("{:x}", Sha256::digest(bytes))
    }

    #[test]
    fn native_save_requires_a_granted_path_and_matching_bytes() {
        use tauri::test::{INVOKE_KEY, get_ipc_response, mock_builder};
        let app = mock_builder()
            .plugin(tauri_plugin_fs::init())
            .invoke_handler(tauri::generate_handler![replace_document])
            .build(crate::app_context())
            .unwrap();
        let window = tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let hidden = dir.path().join(".test");
        std::fs::create_dir(&hidden).unwrap();
        let file = hidden.join("Übung #1.pdf");
        std::fs::write(&file, FIRST).unwrap();
        let encoded = percent_encoding::utf8_percent_encode(
            file.to_str().unwrap(),
            percent_encoding::NON_ALPHANUMERIC,
        )
        .to_string();
        let save = || {
            let mut request = tauri::webview::InvokeRequest {
                cmd: "replace_document".into(),
                callback: tauri::ipc::CallbackFn(0),
                error: tauri::ipc::CallbackFn(1),
                url: if cfg!(windows) {
                    "http://tauri.localhost"
                } else {
                    "tauri://localhost"
                }
                .parse()
                .unwrap(),
                body: tauri::ipc::InvokeBody::Raw(SECOND.to_vec()),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.into(),
            };
            request.headers.insert("path", encoded.parse().unwrap());
            request
                .headers
                .insert("digest", digest(FIRST).parse().unwrap());
            get_ipc_response(&window, request)
        };
        // The app also uses a temp scope for print jobs. Use a hidden directory
        // below the test directory to exercise the exact user-selection grant.
        if !app.fs_scope().is_allowed(&file) {
            assert!(save().is_err());
            assert_eq!(std::fs::read(&file).unwrap(), FIRST);
        }
        crate::allow_selection(&app.fs_scope(), &file, false).unwrap();
        assert_eq!(
            save().unwrap().deserialize::<String>().unwrap(),
            digest(SECOND)
        );
        assert_eq!(std::fs::read(&file).unwrap(), SECOND);
        assert!(save().is_err());
    }

    #[test]
    fn saves_twice_and_refuses_a_stale_revision() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Übung #1.PDF");
        std::fs::write(&file, FIRST).unwrap();
        let hash = replace(&file, &digest(FIRST), SECOND).unwrap();
        assert_eq!(hash, digest(SECOND));
        assert_eq!(replace(&file, &digest(FIRST), FIRST), Err("changed"));
        assert_eq!(std::fs::read(&file).unwrap(), SECOND);
        replace(&file, &hash, FIRST).unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), FIRST);
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
    }

    #[test]
    fn refuses_wrong_format_missing_files_and_links() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("Test.pdf");
        assert!(replace(&file, &digest(FIRST), SECOND).is_err());
        assert!(!file.exists());
        std::fs::write(&file, FIRST).unwrap();
        assert!(replace(&file, &digest(FIRST), b"\x89PNG\r\n\x1a\n").is_err());
        #[cfg(unix)]
        {
            let link = dir.path().join("Link.pdf");
            std::os::unix::fs::symlink(&file, &link).unwrap();
            assert!(replace(&link, &digest(FIRST), SECOND).is_err());
        }
        assert_eq!(std::fs::read(&file).unwrap(), FIRST);
    }
}
