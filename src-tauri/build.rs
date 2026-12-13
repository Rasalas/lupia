fn main() {
    println!(
        "cargo:rustc-env=LUPIA_TARGET={}",
        std::env::var("TARGET").unwrap()
    );
    // Tauri omits bundle.fileAssociations from AppHandle::config() at runtime.
    // Keep the picker and the folder browser on the same list as the installer.
    println!("cargo:rerun-if-changed=tauri.conf.json");
    let config: serde_json::Value = serde_json::from_str(include_str!("tauri.conf.json")).unwrap();
    let extensions: Vec<_> = config["bundle"]["fileAssociations"]
        .as_array()
        .expect("file associations")
        .iter()
        .flat_map(|group| group["ext"].as_array().expect("file extensions"))
        .map(|value| value.as_str().expect("extension"))
        .collect();
    assert!(!extensions.is_empty(), "missing supported file extensions");
    println!(
        "cargo:rustc-env=PREVIEW_EXTENSIONS={}",
        extensions.join(",")
    );
    tauri_build::build()
}
