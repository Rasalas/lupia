use crate::ui;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Manager};

const VIDEO_INPUT: [&str; 4] = [
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    "mov,matroska,webm,mpeg",
];

pub(crate) fn tool(name: &str) -> Command {
    #[cfg(target_os = "macos")]
    for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
        let path = Path::new(dir).join(name);
        if path.is_file() {
            return Command::new(path);
        }
    }
    Command::new(name)
}

fn filters(segments: &[[f64; 2]], masks: &[[f64; 4]], audio: bool) -> Result<String, String> {
    let invalid = ui(
        "Ungültige Schnittmarken oder Bereiche.",
        "Invalid cuts or areas.",
    );
    if segments.is_empty() || segments.len() > 12 || masks.len() > 12 {
        return Err(invalid.into());
    }
    let mut parts = Vec::new();
    let mut inputs = String::new();
    let mut last = 0.0;
    for (i, &[start, end]) in segments.iter().enumerate() {
        if !start.is_finite() || !end.is_finite() || start < last || end <= start {
            return Err(invalid.into());
        }
        last = end;
        parts.push(format!(
            "[0:v:0]trim=start={start:.6}:end={end:.6},setpts=PTS-STARTPTS[v{i}]"
        ));
        inputs.push_str(&format!("[v{i}]"));
        if audio {
            parts.push(format!(
                "[0:a:0]atrim=start={start:.6}:end={end:.6},asetpts=PTS-STARTPTS[a{i}]"
            ));
            inputs.push_str(&format!("[a{i}]"));
        }
    }
    parts.push(format!(
        "{inputs}concat=n={}:v=1:a={}[joined]{}",
        segments.len(),
        u8::from(audio),
        if audio { "[a]" } else { "" }
    ));
    let mut video = String::from("[joined]");
    for &[x, y, w, h] in masks {
        if ![x, y, w, h].iter().all(|n| (0.0..=1.0).contains(n))
            || x + w > 1.00001
            || y + h > 1.00001
            || w == 0.0
            || h == 0.0
        {
            return Err(invalid.into());
        }
        video.push_str(&format!(
            "drawbox=x=iw*{x:.8}:y=ih*{y:.8}:w=iw*{w:.8}+2:h=ih*{h:.8}+2:color=black:t=fill,"
        ));
    }
    video.push_str("pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p[v]");
    parts.push(video);
    Ok(parts.join(";"))
}

#[tauri::command]
pub async fn video_rate(app: AppHandle, path: PathBuf) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !app.asset_protocol_scope().is_allowed(&path) || !path.is_file() {
            return Err(ui("Kein Zugriff auf das Video.", "Cannot access the video.").into());
        }
        let output = tool("ffprobe")
            .args([
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "stream=avg_frame_rate",
                "-of",
                "csv=p=0",
            ])
            .args(VIDEO_INPUT)
            .arg("-i")
            .arg(path)
            .output()
            .map_err(|e| e.to_string())?;
        let data = String::from_utf8_lossy(&output.stdout);
        let (a, b) = data
            .trim()
            .split_once('/')
            .ok_or(ui("Keine Bildrate", "No frame rate"))?;
        let fps = a.parse::<f64>().unwrap_or_default() / b.parse::<f64>().unwrap_or_default();
        if fps.is_finite() && fps > 0. {
            Ok(fps)
        } else {
            Err(ui("Keine Bildrate", "No frame rate").into())
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

fn encode(
    path: &Path,
    output: &Path,
    segments: &[[f64; 2]],
    masks: &[[f64; 4]],
    muted: bool,
    voice: Option<&Path>,
) -> Result<(), String> {
    let missing = ui(
        "Für den Videoschnitt werden FFmpeg und FFprobe benötigt.",
        "Video editing requires FFmpeg and FFprobe.",
    );
    let probe = tool("ffprobe")
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=index",
            "-of",
            "csv=p=0",
        ])
        .args(VIDEO_INPUT)
        .arg("-i")
        .arg(path)
        .output()
        .map_err(|_| missing)?;
    if !probe.status.success() {
        return Err(ui(
            "Video konnte nicht gelesen werden.",
            "Could not read the video.",
        )
        .into());
    }
    let audio = !muted && voice.is_none() && !probe.stdout.is_empty();
    let graph = filters(segments, masks, audio)?;
    let mut command = tool("ffmpeg");
    command
        .args(["-nostdin", "-n", "-loglevel", "error"])
        .args(VIDEO_INPUT)
        .arg("-i")
        .arg(path);
    if let Some(recording) = voice {
        command
            .args([
                "-protocol_whitelist",
                "file",
                "-format_whitelist",
                "mov,matroska,webm",
            ])
            .arg("-i")
            .arg(recording);
    }
    command.arg("-filter_complex").arg(graph).args([
        "-map", "[v]", "-c:v", "libx264", "-crf", "18", "-preset", "fast",
    ]);
    if voice.is_some() {
        command.args([
            "-map",
            "1:a:0",
            "-af",
            "apad",
            "-shortest",
            "-c:a",
            "aac",
            "-b:a",
            "160k",
        ]);
    } else if audio {
        command.args(["-map", "[a]", "-c:a", "aac", "-b:a", "192k"]);
    }
    let status = command
        .args([
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-movflags",
            "+faststart",
            "-f",
            "mp4",
        ])
        .arg(output)
        .status()
        .map_err(|_| missing)?;
    if !status.success() {
        return Err(ui("MP4-Export fehlgeschlagen. Prüfe den Speicherplatz und die H.264-Unterstützung von FFmpeg.", "MP4 export failed. Check free disk space and FFmpeg H.264 support.").into());
    }
    Ok(())
}

#[tauri::command]
pub async fn export_video(
    app: AppHandle,
    path: PathBuf,
    segments: Vec<[f64; 2]>,
    masks: Vec<[f64; 4]>,
    muted: bool,
    voice: Option<String>,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        if !app.asset_protocol_scope().is_allowed(&path) || !path.is_file() {
            return Err(ui("Kein Zugriff auf das Video.", "Cannot access the video.").into());
        }
        let base = path.file_stem().unwrap_or_default().to_string_lossy();
        let Some(file) = app
            .dialog()
            .file()
            .add_filter("MP4", &["mp4"])
            .set_file_name(format!("{base} – {}.mp4", ui("Schnitt", "Edited")))
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let output = file.into_path().map_err(|e| e.to_string())?;
        if output.exists()
            || !output
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("mp4"))
        {
            return Err(ui(
                "Bitte wähle einen neuen Dateinamen mit der Endung .mp4.",
                "Choose a new file name ending in .mp4.",
            )
            .into());
        }
        // Encode into a private directory on the destination volume, then publish without overwriting.
        let dir = tempfile::tempdir_in(
            output
                .parent()
                .ok_or(ui("Ungültiges Ziel", "Invalid destination"))?,
        )
        .map_err(|e| e.to_string())?;
        let temp = dir.path().join("clip.mp4");
        let sound = if let Some(data) = voice {
            use base64::Engine;
            if data.len() > 23_000_000 {
                return Err(ui("Aufnahme zu groß.", "Recording too large.").into());
            }
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data)
                .map_err(|e| e.to_string())?;
            let file = dir.path().join("voice");
            std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
            Some(file)
        } else {
            None
        };
        encode(&path, &temp, &segments, &masks, muted, sound.as_deref())?;
        std::fs::hard_link(temp, output).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_invalid_cuts() {
        assert!(filters(&[[0., 2.], [1., 4.]], &[], true).is_err());
        assert!(filters(&[[0., 2.]], &[[0., 0., 1., f64::NAN]], false).is_err());
    }
    #[test]
    #[ignore = "requires local ffmpeg and ffprobe"]
    fn exported_cut_has_audio_mask_and_duration() {
        let dir = tempfile::tempdir().unwrap();
        for audio in [true, false] {
            let input = dir.path().join(format!("source{audio}.mp4"));
            let output = dir.path().join(format!("result{audio}.mp4"));
            let mut make = tool("ffmpeg");
            make.args([
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "color=white:s=160x100:d=4",
            ]);
            if audio {
                make.args(["-f", "lavfi", "-i", "sine=frequency=440:duration=4"]);
            }
            assert!(make.arg(&input).status().unwrap().success());
            encode(
                &input,
                &output,
                &[[0.5, 1.5], [2.5, 3.5]],
                &[[0., 0., 0.5, 0.5]],
                false,
                None,
            )
            .unwrap();
            let probe = tool("ffprobe")
                .args([
                    "-v",
                    "error",
                    "-show_entries",
                    "stream=codec_type:format=duration",
                    "-of",
                    "csv=p=0",
                ])
                .arg(&output)
                .output()
                .unwrap();
            let report = String::from_utf8(probe.stdout).unwrap();
            assert_eq!(report.contains("audio"), audio);
            assert!((report.lines().last().unwrap().parse::<f64>().unwrap() - 2.).abs() < 0.1);
            if audio {
                for (name, voice) in [("muted.mp4", None), ("dub.mp4", Some(input.as_path()))] {
                    let copy = output.with_file_name(name);
                    encode(&input, &copy, &[[0.0, 1.0]], &[], true, voice).unwrap();
                    let streams = tool("ffprobe")
                        .args([
                            "-v",
                            "error",
                            "-show_entries",
                            "stream=codec_type",
                            "-of",
                            "csv=p=0",
                        ])
                        .arg(copy)
                        .output()
                        .unwrap();
                    assert_eq!(
                        String::from_utf8_lossy(&streams.stdout).contains("audio"),
                        voice.is_some()
                    );
                }
            }
            let pixels = tool("ffmpeg")
                .args(["-v", "error", "-i"])
                .arg(output)
                .args(["-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "gray", "-"])
                .output()
                .unwrap()
                .stdout;
            assert!(pixels[20 * 160 + 20] < 10 && pixels[20 * 160 + 130] > 240);
        }
    }
}
