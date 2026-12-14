fn main() {
    println!(
        "cargo:rustc-env=LUPIA_TARGET={}",
        std::env::var("TARGET").unwrap()
    );
    // Tauri omits bundle.fileAssociations from AppHandle::config() at runtime.
    // Keep the picker and the folder browser on the same list as the installer.
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let config: serde_json::Value = serde_json::from_str(include_str!("tauri.conf.json")).unwrap();
    let associations = config["bundle"]["fileAssociations"]
        .as_array()
        .expect("file associations");
    let extensions: Vec<_> = associations
        .iter()
        .flat_map(|group| group["ext"].as_array().expect("file extensions"))
        .map(|value| value.as_str().expect("extension"))
        .collect();
    assert!(!extensions.is_empty(), "missing supported file extensions");
    println!(
        "cargo:rustc-env=PREVIEW_EXTENSIONS={}",
        extensions.join(",")
    );
    let text_extensions: Vec<_> = associations
        .iter()
        .filter(|group| group["mimeType"] == "text/plain")
        .flat_map(|group| group["ext"].as_array().expect("text extensions"))
        .map(|value| value.as_str().expect("extension"))
        .collect();
    println!(
        "cargo:rustc-env=PREVIEW_TEXT_EXTENSIONS={}",
        text_extensions.join(",")
    );
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        explorer_helper(&extensions.join(","));
    }
    tauri_build::build()
}

// The Windows installer ships a native .NET Framework helper. Generate the
// extension list from the installer manifest instead of maintaining two lists.
fn explorer_helper(extensions: &str) {
    let source = "../integrations/windows/ExplorerPreview.cs";
    println!("cargo:rerun-if-changed={source}");
    let out = std::path::Path::new("target/windows-helper");
    std::fs::create_dir_all(out).unwrap();
    let code = std::fs::read_to_string(source)
        .unwrap()
        .replace("__EXTENSIONS__", extensions);
    let input = out.join("ExplorerPreview.cs");
    std::fs::write(&input, code).unwrap();
    let compiler = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap())
        .join(r"Microsoft.NET\Framework64\v4.0.30319\csc.exe");
    let status = std::process::Command::new(compiler)
        .args([
            "/nologo",
            "/target:winexe",
            "/optimize+",
            "/out:target/windows-helper/LupiaExplorer.exe",
        ])
        .arg(input)
        .status()
        .expect("Windows C# compiler");
    assert!(status.success(), "Explorer helper did not compile");
}
