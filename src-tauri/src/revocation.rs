use base64::{Engine, engine::general_purpose::STANDARD};
use reqwest::{Client, Url, redirect::Policy};
use std::net::IpAddr;
use std::time::Duration;

// Only public certificates leave the OS store. No network lookup for intermediates.
#[tauri::command]
pub async fn system_roots() -> Result<Vec<String>, ()> {
    tauri::async_runtime::spawn_blocking(|| {
        rustls_native_certs::load_native_certs()
            .certs
            .iter()
            .map(|cert| STANDARD.encode(cert.as_ref()))
            .collect()
    })
    .await
    .map_err(|_| ())
}

// Distribution points originate in files. Pin the checked DNS results for this
// one request and never follow a redirect or a proxy to an unchecked address.
fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => !matches!(
            v.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 0, 0 | 2, _]
                | [192, 88, 99, _]
                | [192, 168, ..]
                | [198, 18..=19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
        ),
        IpAddr::V6(v) => {
            matches!(v.segments(), [0x2000..=0x3fff, ..])
                && !matches!(
                    v.segments(),
                    [0x2001, 0..=0x1ff | 0xdb8, ..] | [0x2002 | 0x3fff, ..]
                )
        }
    }
}

fn endpoint(input: &str) -> Option<Url> {
    let url = Url::parse(input).ok()?;
    let domain = url.domain()?;
    (input.len() <= 2048
        && matches!(url.scheme(), "http" | "https")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.fragment().is_none()
        && domain.contains('.')
        && !domain.ends_with('.')
        && ![".local", ".localhost", ".internal", ".home.arpa"]
            .iter()
            .any(|suffix| domain.ends_with(suffix)))
    .then_some(url)
}

async fn fetch(url: Url, ocsp: Option<String>) -> Result<String, ()> {
    let host = url.domain().ok_or(())?;
    let addresses: Vec<_> = tokio::net::lookup_host((host, url.port_or_known_default().ok_or(())?))
        .await
        .map_err(|_| ())?
        .collect();
    if addresses.is_empty() || addresses.iter().any(|addr| !public_ip(addr.ip())) {
        return Err(());
    }
    request(url, &addresses, ocsp).await
}

async fn request(
    url: Url,
    addresses: &[std::net::SocketAddr],
    ocsp: Option<String>,
) -> Result<String, ()> {
    let host = url.domain().ok_or(())?;
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .resolve_to_addrs(host, addresses)
        .build()
        .map_err(|_| ())?;
    let (request, limit) = if let Some(body) = ocsp {
        if body.len() > 2048 {
            return Err(());
        }
        (
            client
                .post(url)
                .header("Content-Type", "application/ocsp-request")
                .header("Accept", "application/ocsp-response")
                .body(STANDARD.decode(body).map_err(|_| ())?),
            128 * 1024,
        )
    } else {
        (client.get(url), 4 * 1024 * 1024)
    };
    let mut response = request.send().await.map_err(|_| ())?;
    if !response.status().is_success() {
        return Err(());
    }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
        if data.len() + chunk.len() > limit {
            return Err(());
        }
        data.extend_from_slice(&chunk);
    }
    Ok(STANDARD.encode(data))
}

#[tauri::command]
pub async fn revocation_evidence(url: String, ocsp: Option<String>) -> Result<String, ()> {
    tokio::time::timeout(
        Duration::from_secs(10),
        fetch(endpoint(&url).ok_or(())?, ocsp),
    )
    .await
    .map_err(|_| ())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sends_der_to_the_pinned_host_without_redirects() {
        use std::{
            io::{Read, Write},
            net::TcpListener,
        };
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = std::thread::spawn(move || {
            for index in 0..2 {
                let (mut stream, _) = listener.accept().unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(3)))
                    .unwrap();
                let mut data = vec![];
                let mut buf = [0; 1024];
                while !data.ends_with(b"\r\n\r\nabc") {
                    let len = stream.read(&mut buf).unwrap();
                    assert!(len > 0 && data.len() < 4096);
                    data.extend_from_slice(&buf[..len]);
                }
                let text = String::from_utf8(data).unwrap().to_lowercase();
                assert!(text.starts_with("post /status http/1.1"));
                assert!(text.contains("content-type: application/ocsp-request"));
                assert!(text.contains("host: ca.example.org"));
                let response = if index == 0 {
                    "HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nxyz"
                } else {
                    "HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\n\r\n"
                };
                stream.write_all(response.as_bytes()).unwrap();
            }
        });
        let url = Url::parse(&format!("http://ca.example.org:{}/status", addr.port())).unwrap();
        tauri::async_runtime::block_on(async {
            let post = || async {
                tokio::time::timeout(
                    Duration::from_secs(3),
                    request(url.clone(), &[addr], Some(STANDARD.encode(b"abc"))),
                )
                .await
                .unwrap()
            };
            assert_eq!(post().await.unwrap(), STANDARD.encode(b"xyz"));
            assert!(post().await.is_err());
        });
        server.join().unwrap();
    }

    #[test]
    fn only_standard_public_distribution_points() {
        for url in [
            "file:///etc/hosts",
            "http://127.0.0.1/",
            "http://[::1]/",
            "http://intranet/",
            "https://a.local/",
            "https://name@ca.example/",
            "http://a.example:8080/",
        ] {
            assert!(endpoint(url).is_none());
        }
        assert!(endpoint("http://crl.example.org/issuer.crl").is_some());
        assert!(endpoint("https://ocsp.example.org").is_some());
        for ip in [
            "127.0.0.1",
            "192.168.10.1",
            "169.254.169.254",
            "10.0.0.1",
            "172.16.0.1",
            "::1",
            "fc00::1",
            "::ffff:10.0.0.1",
            "2002:7f00:1::",
        ] {
            assert!(!public_ip(ip.parse().unwrap()));
        }
        assert!(public_ip("1.1.1.1".parse().unwrap()));
        assert!(public_ip("2606:4700:4700::1111".parse().unwrap()));
    }
}
