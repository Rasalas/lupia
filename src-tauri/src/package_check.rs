// Verify the selected file on demand. Never open, mount or execute package contents.
use std::{
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

type Report = (&'static str, &'static str);

#[tauri::command]
pub async fn verify_package(app: AppHandle, path: PathBuf) -> Result<Report, String> {
    if !path.is_absolute() || !app.fs_scope().is_allowed(&path) {
        return Err("Invalid path".into());
    }
    tauri::async_runtime::spawn_blocking(move || verify(&path))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

fn verify(path: &Path) -> std::io::Result<Report> {
    let before = path.symlink_metadata()?;
    if !before.is_file() {
        return Err(std::io::ErrorKind::InvalidInput.into());
    }
    let mut file = std::fs::File::open(path)?;
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if ext == "dmg" {
        file.seek(SeekFrom::End(-512))?;
    }
    let mut magic = [0; 4];
    file.read_exact(&mut magic)?;
    let result = match ext.as_str() {
        "apk" if magic == *b"PK\x03\x04" => {
            let mut cmd = android_verifier();
            cmd.arg("verify").arg(path);
            check("apksigner", cmd)
        }
        "dmg" if magic == *b"koly" => {
            #[cfg(target_os = "macos")]
            {
                let mut cmd = Command::new("/usr/bin/codesign");
                // An ad-hoc code directory alone does not authenticate a signature.
                cmd.args(["--verify", "--strict", "-R=anchor apple generic"])
                    .arg(path);
                check("codesign", cmd)
            }
            #[cfg(not(target_os = "macos"))]
            {
                ("macOS · codesign", "unavailable")
            }
        }
        "exe" if magic.starts_with(b"MZ") => authenticode(path),
        _ => return Err(std::io::ErrorKind::InvalidData.into()),
    };
    let after = path.symlink_metadata()?;
    if !after.is_file() || before.len() != after.len() || before.modified()? != after.modified()? {
        return Err(std::io::ErrorKind::InvalidData.into());
    }
    Ok(result)
}

fn check(tool: &'static str, mut cmd: Command) -> Report {
    cmd.stdout(Stdio::null());
    let status = match crate::formats::run_status(cmd, 30) {
        Ok(true) => "verified",
        Ok(false) => "failed",
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => "unavailable",
        Err(_) => "error",
    };
    (tool, status)
}

fn android_verifier() -> Command {
    let roots =
        ["ANDROID_SDK_ROOT", "ANDROID_HOME"].map(|v| std::env::var_os(v).map(PathBuf::from));
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let locations = [
        home.as_ref().map(|p| p.join("Library/Android/sdk")),
        home.map(|p| p.join("Android/Sdk")),
        std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Android/Sdk")),
    ];
    for root in roots
        .into_iter()
        .chain(locations)
        .flatten()
        .filter(|p| p.is_absolute())
    {
        let Ok(dirs) = root.join("build-tools").read_dir() else {
            continue;
        };
        if let Some(jar) = dirs
            .flatten()
            .map(|d| d.path().join("lib/apksigner.jar"))
            .filter(|p| p.is_file())
            .max()
        {
            let mut java = std::env::var_os("JAVA_HOME")
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .map_or_else(
                    || Command::new("java"),
                    |p| Command::new(p.join("bin/java")),
                );
            java.arg("-jar").arg(jar);
            return java;
        }
    }
    Command::new("apksigner")
}

#[cfg(not(windows))]
fn authenticode(path: &Path) -> Report {
    let mut cmd = crate::video::tool("osslsigncode");
    cmd.args(["verify", "-ignore-cdp", "-in"]).arg(path);
    check("osslsigncode", cmd)
}

#[cfg(windows)]
fn authenticode(path: &Path) -> Report {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Security::WinTrust::*;
    let path: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: path.as_ptr(),
        ..Default::default()
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL,
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: path, file and data all live through this synchronous, non-interactive call.
    let result = unsafe {
        WinVerifyTrust(
            std::ptr::null_mut(),
            &mut action,
            std::ptr::from_mut(&mut data).cast(),
        )
    };
    (
        "WinVerifyTrust",
        if result == 0 { "verified" } else { "failed" },
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_disguised_files() {
        let d = tempfile::tempdir().unwrap();
        for name in ["file.apk", "file.exe", "file.dmg", "file.txt"] {
            let path = d.path().join(name);
            std::fs::write(&path, [0; 512]).unwrap();
            assert!(verify(&path).is_err());
        }
    }

    #[test]
    #[ignore = "requires local verifier and signed/modified fixtures"]
    fn check_signed_and_modified() {
        let d = PathBuf::from(std::env::var_os("LUPIA_FIXTURES").unwrap());
        for ext in std::env::var("LUPIA_EXTENSIONS").unwrap().split(',') {
            for (file, expected) in [("signed", "verified"), ("modified", "failed")] {
                assert_eq!(
                    verify(&d.join(format!("{file}.{ext}"))).unwrap().1,
                    expected,
                    "{file}.{ext}"
                );
            }
        }
    }
}
