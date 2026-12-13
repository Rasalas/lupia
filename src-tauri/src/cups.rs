// Use the local CUPS client. Pass the approved PDF on stdin, never through a
// shell, a file association, or a persistent copy of the user's document.
use std::io::Write;
use std::process::{Command, Stdio};

type Result<T> = std::result::Result<T, &'static str>;

fn output(program: &str, args: &[&str]) -> Result<String> {
    let result = Command::new(program)
        .args(args)
        .output()
        .map_err(|_| "unavailable")?;
    if !result.status.success() {
        return Err("unavailable");
    }
    Ok(String::from_utf8_lossy(&result.stdout).into_owned())
}

fn queues() -> Result<Vec<String>> {
    let list = output("/usr/bin/lpstat", &["-a"])?;
    let mut names: Vec<_> = list
        .lines()
        .filter_map(|line| line.split_whitespace().next())
        .filter(|s| !s.starts_with('-') && !s.contains(['/', '#', ':']))
        .map(str::to_owned)
        .collect();
    if let Ok(default) = output("/usr/bin/lpstat", &["-d"]) {
        if let Some((_, name)) = default.rsplit_once(':') {
            names.sort_by_key(|s| s != name.trim());
        }
    }
    Ok(names)
}

#[tauri::command]
pub async fn print_queues() -> Result<Vec<String>> {
    tauri::async_runtime::spawn_blocking(queues)
        .await
        .map_err(|_| "unavailable")?
}

fn capabilities(options: &str) -> serde_json::Value {
    let mut result = serde_json::Map::new();
    for line in options.lines() {
        let Some((label, choices)) = line.split_once(':') else {
            continue;
        };
        let name = label.split('/').next().unwrap_or("");
        if matches!(
            name,
            "PageSize" | "ColorModel" | "Duplex" | "cupsPrintQuality" | "InputSlot" | "MediaType"
        ) {
            result.insert(
                name.to_string(),
                serde_json::json!(choices.split_whitespace().collect::<Vec<_>>()),
            );
        }
    }
    result.into()
}

#[tauri::command]
pub async fn printer_options(printer: String) -> Result<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if !queues()?.contains(&printer) {
            return Err("printer");
        }
        let text = output("/usr/bin/lpoptions", &["-p", &printer, "-l"])?;
        Ok(capabilities(&text))
    })
    .await
    .map_err(|_| "unavailable")?
}

fn arguments(printer: &str, copies: u8, options: &serde_json::Value) -> Result<Vec<String>> {
    if !(1..=99).contains(&copies) {
        return Err("copies");
    }
    let mut args = vec![
        "-d".to_string(),
        printer.into(),
        "-n".into(),
        copies.to_string(),
        "-t".into(),
        "Vorschau".into(),
        "-o".into(),
        "print-scaling=none".into(),
    ];
    for (key, value) in options.as_object().ok_or("options")? {
        let value = value.as_str().ok_or("value")?;
        if !matches!(
            key.as_str(),
            "media"
                | "sides"
                | "ColorModel"
                | "cupsPrintQuality"
                | "InputSlot"
                | "MediaType"
                | "Collate"
        ) || value.is_empty()
            || value.len() > 100
            || !value
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        {
            return Err("option");
        }
        args.extend(["-o".to_string(), format!("{key}={value}")]);
    }
    Ok(args)
}

#[tauri::command]
pub async fn print_direct(request: tauri::ipc::Request<'_>) -> Result<()> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err("data");
    };
    if !data.starts_with(b"%PDF-") {
        return Err("document");
    }
    let header = |key| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .ok_or("header")
    };
    let printer = percent_encoding::percent_decode_str(header("printer")?)
        .decode_utf8()
        .map_err(|_| "printer")?
        .into_owned();
    let args = arguments(
        &printer,
        header("copies")?.parse().map_err(|_| "copies")?,
        &serde_json::from_str(header("options")?).map_err(|_| "options")?,
    )?;
    let data = data.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if !queues()?.contains(&printer) {
            return Err("printer");
        }
        let mut job = Command::new("/usr/bin/lp")
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| "unavailable")?;
        let written = job.stdin.take().ok_or("input")?.write_all(&data);
        let status = job.wait().map_err(|_| "spool")?;
        if written.is_err() || !status.success() {
            return Err("spool");
        }
        Ok(())
    })
    .await
    .map_err(|_| "unavailable")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn reads_localized_options_and_preserves_defaults() {
        let info = capabilities(
            "PageSize/Format: Letter *A4\nDuplex/Beidseitig: *None DuplexTumble\nUnknown/Foo: Bar",
        );
        assert_eq!(
            info,
            json!({"PageSize":["Letter","*A4"],"Duplex":["*None","DuplexTumble"]})
        );
    }
    #[test]
    fn builds_a_single_job_without_printing() {
        let args = arguments(
            "Office",
            2,
            &json!({"media":"A5","sides":"two-sided-long-edge"}),
        )
        .unwrap();
        assert_eq!(&args[..4], ["-d", "Office", "-n", "2"]);
        assert!(args.contains(&"media=A5".to_string()));
        assert!(args.contains(&"sides=two-sided-long-edge".to_string()));
        assert!(arguments("Office", 0, &json!({})).is_err());
        assert!(arguments("Office", 1, &json!({"media":"A4 -o x"})).is_err());
        assert!(arguments("Office", 1, &json!({"other":"foo"})).is_err());
    }
}
