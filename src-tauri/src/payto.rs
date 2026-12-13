// Look up the OS association without passing any invoice data. Recheck the
// application identity on click, since the user's default may have changed.
type Handler = (String, String);

#[tauri::command]
pub fn payto_handler() -> Option<Handler> {
    platform::handler().filter(|(id, name)| !id.is_empty() && !name.trim().is_empty())
}

#[tauri::command]
pub fn open_payto(url: String, handler: Handler) -> Result<(), ()> {
    if !valid_link(&url) || payto_handler().as_ref() != Some(&handler) {
        return Err(());
    }
    platform::open(&url).then_some(()).ok_or(())
}

// Only accept the narrow IBAN form produced by paymentCode(). Do not grant
// the webview a general capability to launch arbitrary URL schemes.
fn valid_link(value: &str) -> bool {
    if value.len() > 2048
        || !value.starts_with("payto://iban/")
        || !value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b":/?=-_.!~*'()&%".contains(&c))
    {
        return false;
    }
    let Ok(url) = tauri::Url::parse(value) else {
        return false;
    };
    if url.as_str() != value {
        return false;
    }
    let path = url.path().trim_start_matches('/');
    let account = |s: &str| {
        s.bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    };
    let iban = match path.split_once('/') {
        Some((bic, iban)) if matches!(bic.len(), 8 | 11) && account(bic) => iban,
        Some(_) => return false,
        None => path,
    };
    if url.path().starts_with("//") || !(15..=34).contains(&iban.len()) || !account(iban) {
        return false;
    }
    let mut fields = url.query_pairs();
    let Some((name, amount)) = fields.next() else {
        return false;
    };
    let Some((units, cents)) = amount.strip_prefix("EUR:").and_then(|s| s.split_once('.')) else {
        return false;
    };
    if name != "amount"
        || !(1..=9).contains(&units.len())
        || cents.len() != 2
        || !units
            .bytes()
            .chain(cents.bytes())
            .all(|b| b.is_ascii_digit())
        || units.bytes().chain(cents.bytes()).all(|b| b == b'0')
    {
        return false;
    }
    for (key, limit) in [("receiver-name", 70), ("message", 140)] {
        let Some((name, text)) = fields.next() else {
            return false;
        };
        if name != key
            || text.trim().is_empty()
            || text.chars().count() > limit
            || text.chars().any(char::is_control)
        {
            return false;
        }
    }
    fields.next().is_none()
}

#[cfg(target_os = "macos")]
mod platform {
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSString, NSURL, ns_string};

    pub fn handler() -> Option<super::Handler> {
        let probe = NSURL::URLWithString(ns_string!("payto://iban/"))?;
        let app = NSWorkspace::sharedWorkspace().URLForApplicationToOpenURL(&probe)?;
        let name = app.lastPathComponent()?.to_string();
        Some((
            app.absoluteString()?.to_string(),
            name.trim_end_matches(".app").to_string(),
        ))
    }

    pub fn open(url: &str) -> bool {
        NSURL::URLWithString(&NSString::from_str(url))
            .is_some_and(|target| NSWorkspace::sharedWorkspace().openURL(&target))
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use gio::{AppInfo, prelude::AppInfoExt};
    pub fn handler() -> Option<super::Handler> {
        let app = AppInfo::default_for_uri_scheme("payto")?;
        Some((app.id()?.to_string(), app.display_name().to_string()))
    }
    pub fn open(url: &str) -> bool {
        AppInfo::default_for_uri_scheme("payto").is_some_and(|app| {
            app.launch_uris(&[url], None::<&gio::AppLaunchContext>)
                .is_ok()
        })
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use std::ptr::{null, null_mut};
    use windows_sys::{
        Win32::UI::{
            Shell::{
                ASSOCF_IS_PROTOCOL, ASSOCSTR, ASSOCSTR_FRIENDLYAPPNAME, ASSOCSTR_PROGID,
                AssocQueryStringW, ShellExecuteW,
            },
            WindowsAndMessaging::SW_SHOWNORMAL,
        },
        core::w,
    };

    fn association(field: ASSOCSTR) -> Option<String> {
        let mut buf = [0u16; 512];
        let mut size = buf.len() as u32;
        // SAFETY: size is in UTF-16 code units, including the terminating NUL.
        let result = unsafe {
            AssocQueryStringW(
                ASSOCF_IS_PROTOCOL,
                field,
                w!("payto"),
                null(),
                buf.as_mut_ptr(),
                &mut size,
            )
        };
        if result != 0 {
            return None;
        }
        String::from_utf16(&buf[..buf.iter().position(|&c| c == 0)?]).ok()
    }
    pub fn handler() -> Option<super::Handler> {
        Some((
            association(ASSOCSTR_PROGID)?,
            association(ASSOCSTR_FRIENDLYAPPNAME)?,
        ))
    }
    pub fn open(url: &str) -> bool {
        let value: Vec<u16> = url.encode_utf16().chain([0]).collect();
        // SAFETY: Both strings are NUL-terminated and valid through the call.
        let result = unsafe {
            ShellExecuteW(
                null_mut(),
                w!("open"),
                value.as_ptr(),
                null(),
                null(),
                SW_SHOWNORMAL,
            )
        };
        (result as isize) > 32
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
mod platform {
    pub fn handler() -> Option<super::Handler> {
        None
    }
    pub fn open(_: &str) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn restricts_opening_to_generated_sepa_links() {
        let link = "payto://iban/DE36000000000000000000?amount=EUR:0.01&receiver-name=M%C3%BCller%20%26%20Sohn&message=TEST%20-%20NICHT%20BEZAHLEN";
        assert!(super::valid_link(link));
        assert!(super::valid_link(
            &link.replace("/DE36", "/MARKDEF1100/DE36")
        ));
        for bad in [
            link.replace("iban/", "iban/../"),
            link.replace("payto", "https"),
            link.replace("iban", "other"),
            link.replace("0.01", "0.00"),
            link.replace("TEST", "%0a"),
            format!("{link}&amount=EUR:3"),
            format!("{link}#x"),
        ] {
            assert!(!super::valid_link(&bad));
        }
    }
}
