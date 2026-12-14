// GNOME Files sends Space to a session-bus previewer. Never grab a global
// key or replace an existing previewer. Dolphin and Nautilus menu entries
// work independently of the D-Bus service.
use gio::{
    DBusConnection,
    glib::{self, ToVariant, Variant},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    io::Write,
    os::unix::fs::OpenOptionsExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};

const NAME: &str = "org.gnome.NautilusPreviewer";
const IFACE: &str = "org.gnome.NautilusPreviewer2";
const OBJECT: &str = "/org/gnome/NautilusPreviewer";
const OWN: &str = "de.tbuck.Lupia.Preview";
const XML: &str = r#"<node>
<interface name="org.gnome.NautilusPreviewer2">
  <method name="ShowFile"><arg type="s"/><arg type="s"/><arg type="b"/><arg type="s"/></method>
  <method name="Close"/>
  <property name="Visible" type="b" access="read"/>
</interface>
<interface name="de.tbuck.Lupia.Preview"><method name="Quit"/></interface>
</node>"#;

fn executable() -> Result<PathBuf, String> {
    let path = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file())
        .or_else(|| std::env::current_exe().ok())
        .ok_or("Missing executable")?;
    Ok(path)
}

fn bus() -> Result<DBusConnection, String> {
    gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE).map_err(|e| e.to_string())
}

fn dbus(conn: &DBusConnection, method: &str, params: Variant) -> Option<Variant> {
    conn.call_sync(
        Some("org.freedesktop.DBus"),
        "/org/freedesktop/DBus",
        "org.freedesktop.DBus",
        method,
        Some(&params),
        None,
        gio::DBusCallFlags::NO_AUTO_START,
        1000,
        gio::Cancellable::NONE,
    )
    .ok()
}

fn state(conn: &DBusConnection) -> &'static str {
    let owner = |name: &str| {
        dbus(conn, "GetNameOwner", (name,).to_variant()).and_then(|v| v.get::<(String,)>())
    };
    match owner(NAME) {
        None => "off",
        Some(id) if owner(OWN).as_ref() == Some(&id) => "on",
        _ => "conflict",
    }
}

fn entries(exe: &Path) -> Result<[(PathBuf, String); 3], String> {
    let s = exe
        .to_str()
        .filter(|s| !s.contains(['\n', '\r']))
        .ok_or("Invalid path")?;
    let quoted = s
        .replace('\\', "\\\\\\\\")
        .replace('%', "%%")
        .replace(['"'], "\\\\\"")
        .replace('`', "\\\\`")
        .replace('$', "\\\\$");
    let script = s.replace('\'', "'\\''");
    let data = glib::user_data_dir();
    Ok([
        (
            glib::user_config_dir().join("autostart/de.tbuck.Lupia.Preview.desktop"),
            format!(
                "[Desktop Entry]\nType=Application\nName=Lupia Preview\nExec=\"{quoted}\" --preview-service\nTerminal=false\n"
            ),
        ),
        (
            data.join("nautilus/scripts/Lupia"),
            format!(
                "#!/bin/sh\n[ \"$#\" -eq 1 ] && [ -f \"$1\" ] || exit 1\nexec '{script}' --preview \"$1\"\n"
            ),
        ),
        (
            data.join("kio/servicemenus/lupia-preview.desktop"),
            format!(
                "[Desktop Entry]\nType=Service\nMimeType=application/octet-stream;\nActions=preview;\nX-KDE-RequiredNumberOfUrls=1\n\n[Desktop Action preview]\nName=Preview with Lupia\nName[de]=Schnellansicht mit Lupia\nIcon=lupia\nExec=\"{quoted}\" --preview %f\n"
            ),
        ),
    ])
}

type Entry = (PathBuf, String);
fn installed((path, content): &Entry) -> bool {
    path.symlink_metadata().is_ok_and(|m| m.is_file())
        && fs::read(path).is_ok_and(|data| data == content.as_bytes())
}

fn set_entries(entries: &[Entry], enable: bool) -> Result<(), String> {
    // Don't overwrite a custom script or follow a symlink.
    let mut created: Vec<&Entry> = Vec::new();
    for entry @ (path, content) in entries {
        if installed(entry) {
            if !enable {
                fs::remove_file(path).map_err(|e| e.to_string())?;
            }
        } else if enable {
            let create = || -> std::io::Result<()> {
                fs::create_dir_all(path.parent().unwrap())?;
                let mut file = fs::OpenOptions::new()
                    .create_new(true)
                    .write(true)
                    .mode(0o700)
                    .open(path)?;
                file.write_all(content.as_bytes()).inspect_err(|_| {
                    let _ = fs::remove_file(path);
                })
            };
            if let Err(e) = create() {
                for e in created {
                    if installed(e) {
                        let _ = fs::remove_file(&e.0);
                    }
                }
                return Err(e.to_string());
            }
            created.push(entry);
        }
    }
    Ok(())
}

pub fn configure(action: &str) -> Result<Value, String> {
    let exe = executable()?;
    let files = entries(&exe)?;
    let conn = bus()?;
    match action {
        "start" | "login" => {
            match state(&conn) {
                "off" => {
                    let mut child = Command::new(&exe)
                        .arg("--preview-service")
                        .stdin(Stdio::null())
                        .stdout(Stdio::null())
                        .stderr(Stdio::null())
                        .spawn()
                        .map_err(|e| e.to_string())?;
                    std::thread::spawn(move || {
                        let _ = child.wait();
                    });
                    for _ in 0..40 {
                        if state(&conn) == "on" {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(50));
                    }
                    if state(&conn) != "on" {
                        return Err("Service unavailable".into());
                    }
                }
                "on" => {}
                _ => return Err("Another preview service is running".into()),
            }
            if action == "login" {
                set_entries(&files[..1], true)?;
            }
        }
        "stop" if state(&conn) == "on" => {
            conn.call_sync(
                Some(OWN),
                OBJECT,
                OWN,
                "Quit",
                None,
                None,
                gio::DBusCallFlags::NO_AUTO_START,
                1500,
                gio::Cancellable::NONE,
            )
            .map_err(|e| e.to_string())?;
            for _ in 0..20 {
                if state(&conn) != "on" {
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
        }
        "unlogin" => set_entries(&files[..1], false)?,
        "menu" | "unmenu" => set_entries(&files[1..], action == "menu")?,
        "status" | "stop" => {}
        _ => return Err("Unknown action".into()),
    }
    Ok(
        json!({"mode":"linux","state":state(&conn),"login":if installed(&files[0]){"on"}else{"off"},"menu":files[1..].iter().all(installed)}),
    )
}

#[derive(Default)]
struct Preview {
    child: Option<(PathBuf, Child)>,
}
impl Preview {
    fn close(&mut self) {
        if let Some((_, mut child)) = self.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    fn show(&mut self, uri: &str, toggle: bool, token: &str) {
        let Some(path) = glib::filename_from_uri(uri)
            .ok()
            .filter(|(_, host)| matches!(host.as_deref(), None | Some("localhost")))
            .map(|(path, _)| path)
            .filter(|p| {
                p.is_absolute()
                    && p.is_file()
                    && p.extension()
                        .and_then(|x| x.to_str())
                        .is_some_and(|x| crate::extensions().any(|e| x.eq_ignore_ascii_case(e)))
            })
        else {
            self.close();
            return;
        };
        if self.child.as_ref().is_some_and(|(p, _)| p == &path) {
            if toggle {
                self.close();
            }
            return;
        }
        self.close();
        if let Ok(exe) = executable() {
            let mut cmd = Command::new(exe);
            if !token.is_empty() {
                cmd.env("XDG_ACTIVATION_TOKEN", token);
            }
            if let Ok(child) = cmd.arg("--preview").arg(&path).spawn() {
                self.child = Some((path, child));
            }
        }
    }
}

pub fn serve() -> Result<(), String> {
    let conn = bus()?;
    let main = glib::MainLoop::new(None, false);
    let node = gio::DBusNodeInfo::for_xml(XML).map_err(|e| e.to_string())?;
    // GNOME 48 and earlier omit the activation token.
    conn.add_filter(|_, msg, incoming| {
        if incoming
            && msg.interface().as_deref() == Some(IFACE)
            && msg.member().as_deref() == Some("ShowFile")
            && let Some((uri, handle, toggle)) =
                msg.body().and_then(|v| v.get::<(String, String, bool)>())
            && let Ok(copy) = msg.copy()
        {
            copy.set_body(&(uri, handle, toggle, "").to_variant());
            return Some(copy);
        }
        Some(msg.clone())
    });
    let preview = Arc::new(Mutex::new(Preview::default()));
    let visible = preview.clone();
    let handler = preview.clone();
    conn.register_object(
        OBJECT,
        &node.lookup_interface(IFACE).unwrap(),
        move |_, _, _, _, method, params, call| {
            let mut p = handler.lock().unwrap();
            if method == "Close" {
                p.close();
            } else if let Some((uri, _, toggle, token)) =
                params.get::<(String, String, bool, String)>()
            {
                p.show(&uri, toggle, &token);
            }
            call.return_value(None);
        },
        move |_, _, _, _, _| visible.lock().unwrap().child.is_some().to_variant(),
        |_, _, _, _, _, _| false,
    )
    .map_err(|e| e.to_string())?;
    let quit = main.clone();
    conn.register_object(
        OBJECT,
        &node.lookup_interface(OWN).unwrap(),
        move |_, _, _, _, _, _, call| {
            call.return_value(None);
            quit.quit();
        },
        |_, _, _, _, _| false.to_variant(),
        |_, _, _, _, _, _| false,
    )
    .map_err(|e| e.to_string())?;
    for name in [OWN, NAME] {
        // DO_NOT_QUEUE. Leave a running Sushi or another provider alone.
        if dbus(&conn, "RequestName", (name, 4u32).to_variant()).and_then(|v| v.get::<(u32,)>())
            != Some((1,))
        {
            return Err("Previewer busy".into());
        }
    }
    let notify = conn.clone();
    let poll = preview.clone();
    let mut last = false;
    glib::timeout_add_local(Duration::from_millis(150), move || {
        let mut p = poll.lock().unwrap();
        if p.child
            .as_mut()
            .is_some_and(|(_, child)| child.try_wait().ok().flatten().is_some())
        {
            p.child = None;
        }
        let shown = p.child.is_some();
        if last != shown {
            last = shown;
            let fields = HashMap::from([("Visible", shown.to_variant())]);
            let _ = notify.emit_signal(
                None,
                OBJECT,
                "org.freedesktop.DBus.Properties",
                "PropertiesChanged",
                Some(&(IFACE, fields, Vec::<String>::new()).to_variant()),
            );
        }
        glib::ControlFlow::Continue
    });
    main.run();
    preview.lock().unwrap().close();
    let _ = conn.flush_sync(gio::Cancellable::NONE);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn install_is_reversible_and_never_takes_over_custom_scripts() {
        let dir = tempfile::tempdir().unwrap();
        let files = [
            (dir.path().join("script"), "ours".into()),
            (dir.path().join("menu"), "ours".into()),
        ];
        fs::write(&files[1].0, "custom").unwrap();
        assert!(set_entries(&files, true).is_err());
        assert!(!files[0].0.exists());
        set_entries(&files, false).unwrap();
        assert_eq!(fs::read_to_string(&files[1].0).unwrap(), "custom");
        fs::remove_file(&files[1].0).unwrap();
        set_entries(&files, true).unwrap();
        assert!(files.iter().all(installed));
        set_entries(&files, false).unwrap();
        assert!(!files.iter().any(|e| e.0.exists()));
    }
}
