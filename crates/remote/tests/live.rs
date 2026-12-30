//! Live download updates over WebSocket: authorization, pacing, diffs, details and closing.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use mdm_remote::{Config, Remote, Status};
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::header::{HeaderName, HeaderValue};

fn start_live(
    rt: &tokio::runtime::Runtime,
) -> (Remote, String, u16, Arc<AtomicU64>, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let (tx, rx) = std::sync::mpsc::channel::<mdm_ipc::Incoming>();
    let asks = Arc::new(AtomicU64::new(0));
    let counter = asks.clone();
    std::thread::spawn(move || {
        let mut listed = 0u64;
        while let Ok(inc) = rx.recv() {
            let answer = if inc.cmd.query.as_deref() == Some("list") {
                listed += 1;
                counter.fetch_add(1, Ordering::SeqCst);
                json!({
                    "downloads": [{
                        "id": 1,
                        "file": "sample.bin",
                        "url": "https://downloads.example.test/sample.bin",
                        "status": "Downloading",
                        "size": 1000000,
                        "downloaded": listed * 1000,
                        "speed": 10,
                        "category": "General"
                    }],
                    "queues": [],
                    "categories": [],
                    "speed": 10,
                    "free": 1000000
                })
            } else if inc
                .cmd
                .web_request
                .as_ref()
                .is_some_and(|v| v["op"] == "details")
            {
                json!({
                    "id": inc.cmd.web_request.as_ref().unwrap()["id"],
                    "file": "sample.bin",
                    "url": "https://downloads.example.test/sample.bin",
                    "path": "/downloads/sample.bin",
                    "torrent": null
                })
            } else {
                json!({"ok": true})
            };
            if let Some(reply) = inc.reply {
                let _ = reply.send(answer.to_string());
            }
        }
    });
    let sink = mdm_ipc::Sink::new(tx, Arc::new(|| {}));
    let texts: mdm_remote::Texts = Arc::new(|lang: &str| mdm_remote::PageTexts {
        lang: if lang.starts_with("de") {
            "de".into()
        } else {
            "en".into()
        },
        rtl: false,
        texts: Default::default(),
    });
    mdm_remote::loopback_only(true);
    let remote = Remote::new(rt.handle().clone(), dir.path().join("remote"), sink, texts);
    remote.apply(Config {
        on: true,
        tls: false,
        port: 0,
        listen: "127.0.0.1".into(),
        hosts: vec!["mdm.example".into()],
        ..Default::default()
    });
    let Status::Listening(addrs) = remote.status() else {
        panic!("not listening: {:?}", remote.status());
    };
    let port = addrs[0].port();
    let base = format!("http://127.0.0.1:{port}/");
    (remote, base, port, asks, dir)
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()
        .unwrap()
}

struct Owner {
    cookie: String,
    csrf: String,
}

async fn setup_owner(remote: &Remote, base: &str) -> Owner {
    let code = remote.start_pairing();
    let r = client()
        .post(format!("{base}api/v1/auth/setup"))
        .json(
            &json!({"code": code, "username": "owner", "password": "correct horse battery staple"}),
        )
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
    let set = r.headers()["set-cookie"].to_str().unwrap().to_owned();
    let cookie = set.split(';').next().unwrap().to_owned();
    let body: Value = r.json().await.unwrap();
    Owner {
        cookie,
        csrf: body["csrf"].as_str().unwrap().to_owned(),
    }
}

async fn pair(base: &str, remote: &Remote, scope: &str) -> String {
    tokio::time::sleep(mdm_remote::pairing::PACE).await;
    let code = remote.start_pairing();
    let r = client()
        .post(format!("{base}api/pair"))
        .json(&json!({"code": code, "name": "Device", "scope": scope}))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
    let body: Value = r.json().await.unwrap();
    body["token"].as_str().unwrap().to_owned()
}

type Socket =
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn try_connect(port: u16, headers: &[(&str, &str)]) -> Result<Socket, u16> {
    let url = format!("ws://127.0.0.1:{port}/api/v1/live");
    let mut req = url.into_client_request().map_err(|_| 0u16)?;
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| 0u16)?;
        let value = HeaderValue::from_str(value).map_err(|_| 0u16)?;
        req.headers_mut().insert(name, value);
    }
    match tokio_tungstenite::connect_async(req).await {
        Ok((ws, _)) => Ok(ws),
        Err(tokio_tungstenite::tungstenite::Error::Http(response)) => {
            Err(response.status().as_u16())
        }
        Err(_) => Err(0),
    }
}

async fn connect(port: u16, cookie: &str) -> Socket {
    let host = format!("127.0.0.1:{port}");
    let origin = format!("http://{host}");
    try_connect(
        port,
        &[("cookie", cookie), ("origin", &origin), ("host", &host)],
    )
    .await
    .expect("live socket")
}

async fn next_json(ws: &mut Socket, wait: Duration) -> Option<Value> {
    let deadline = tokio::time::Instant::now() + wait;
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        let msg = tokio::time::timeout(left, ws.next()).await.ok()??;
        let Ok(msg) = msg else { return None };
        match msg {
            Message::Text(text) => return serde_json::from_str(text.as_str()).ok(),
            Message::Close(_) => return None,
            _ => {}
        }
    }
}

async fn next_close(ws: &mut Socket, wait: Duration) -> Option<(u16, String)> {
    let deadline = tokio::time::Instant::now() + wait;
    loop {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        let msg = tokio::time::timeout(left, ws.next()).await.ok()??;
        let Ok(msg) = msg else { return None };
        match msg {
            Message::Close(frame) => {
                let frame = frame?;
                return Some((frame.code.into(), frame.reason.to_string()));
            }
            Message::Text(text) => {
                let _: Value = serde_json::from_str(text.as_str()).ok()?;
            }
            _ => {}
        }
    }
}

fn host_headers(port: u16) -> (String, String) {
    let host = format!("127.0.0.1:{port}");
    let origin = format!("http://{host}");
    (host, origin)
}

#[test]
fn live_refuses_missing_cookie_devices_and_bad_origin() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let (remote, base, port, _asks, _dir) = start_live(&rt);
    rt.block_on(async {
        let owner = setup_owner(&remote, &base).await;
        let (host, origin) = host_headers(port);
        assert_eq!(
            try_connect(port, &[("origin", &origin), ("host", &host)])
                .await
                .err(),
            Some(401),
            "no cookie"
        );
        let capture = pair(&base, &remote, "capture").await;
        let control = pair(&base, &remote, "control").await;
        for token in [&capture, &control] {
            let bearer = format!("Bearer {token}");
            let status = try_connect(
                port,
                &[
                    ("authorization", &bearer),
                    ("origin", &origin),
                    ("host", &host),
                ],
            )
            .await
            .err();
            assert!(
                matches!(status, Some(401) | Some(403)),
                "device token refused: {status:?}"
            );
        }
        assert_eq!(
            try_connect(
                port,
                &[
                    ("cookie", &owner.cookie),
                    ("origin", "http://evil.example"),
                    ("host", &host),
                ],
            )
            .await
            .err(),
            Some(403),
            "foreign origin"
        );
        assert_eq!(
            try_connect(port, &[("cookie", &owner.cookie), ("host", &host)])
                .await
                .err(),
            Some(403),
            "no origin"
        );
    });
    remote.stop();
}

#[test]
fn live_sends_full_then_changes_and_stops_when_hidden() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let (remote, base, port, asks, _dir) = start_live(&rt);
    rt.block_on(async {
        let owner = setup_owner(&remote, &base).await;
        let mut ws = connect(port, &owner.cookie).await;
        let first = next_json(&mut ws, Duration::from_secs(2)).await.unwrap();
        assert_eq!(first["type"], "full");
        assert_eq!(first["downloads"][0]["id"], 1);
        let started = std::time::Instant::now();
        let mut changes = 0;
        while changes < 6 && started.elapsed() < Duration::from_secs(2) {
            if let Some(message) = next_json(&mut ws, Duration::from_secs(2)).await
                && message["type"] == "changes"
            {
                changes += 1;
                assert_eq!(message["set"][0]["id"], 1);
                assert!(message["set"][0].get("downloaded").is_some());
            }
        }
        assert!(changes >= 6, "only {changes} changes in 2 s");

        ws.send(Message::Text(
            json!({"type": "visible", "value": false})
                .to_string()
                .into(),
        ))
        .await
        .unwrap();
        tokio::time::sleep(Duration::from_millis(600)).await;
        let at = asks.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert_eq!(
            asks.load(Ordering::SeqCst),
            at,
            "asks must stop when all pages are hidden"
        );
        ws.send(Message::Text(
            json!({"type": "visible", "value": true}).to_string().into(),
        ))
        .await
        .unwrap();
        let mut full = false;
        for _ in 0..6 {
            if let Some(message) = next_json(&mut ws, Duration::from_secs(2)).await
                && message["type"] == "full"
            {
                full = true;
                break;
            }
        }
        assert!(full, "full snapshot after becoming visible");
        drop(ws);
        tokio::time::sleep(Duration::from_millis(600)).await;
        let at = asks.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_secs(1)).await;
        assert_eq!(
            asks.load(Ordering::SeqCst),
            at,
            "asks must stop when all pages close"
        );
    });
    remote.stop();
}

#[test]
fn live_three_pages_share_one_producer_and_answer_sync() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let (remote, base, port, asks, _dir) = start_live(&rt);
    rt.block_on(async {
        let owner = setup_owner(&remote, &base).await;
        let mut one = connect(port, &owner.cookie).await;
        let first = next_json(&mut one, Duration::from_secs(2)).await.unwrap();
        assert_eq!(first["type"], "full");
        let at = asks.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let single = asks.load(Ordering::SeqCst) - at;

        let mut two = connect(port, &owner.cookie).await;
        let mut three = connect(port, &owner.cookie).await;
        for ws in [&mut two, &mut three] {
            let first = next_json(ws, Duration::from_secs(2)).await.unwrap();
            assert_eq!(first["type"], "full");
        }
        let at = asks.load(Ordering::SeqCst);
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let triple = asks.load(Ordering::SeqCst) - at;
        assert!(
            triple <= single * 3 / 2 + 2,
            "three pages asked {triple} times, one page {single} times"
        );

        one.send(Message::Text(
            json!({"type": "sync", "n": 42}).to_string().into(),
        ))
        .await
        .unwrap();
        let deadline = std::time::Instant::now() + Duration::from_secs(2);
        let mut synced = false;
        while std::time::Instant::now() < deadline {
            if let Some(message) = next_json(&mut one, Duration::from_secs(2)).await
                && message["type"] == "full"
                && message["sync"] == 42
            {
                assert!(message["downloads"].is_array());
                synced = true;
                break;
            }
        }
        assert!(synced, "sync full with its number");
    });
    remote.stop();
}

#[test]
fn live_restart_serves_full_then_changes_for_the_new_generation() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let (remote, base, port, _asks, _dir) = start_live(&rt);
    rt.block_on(async {
        let owner = setup_owner(&remote, &base).await;
        let mut old = connect(port, &owner.cookie).await;
        let first = next_json(&mut old, Duration::from_secs(2)).await.unwrap();
        assert_eq!(first["type"], "full");

        // Changing a setting restarts the listener and creates a new server generation.
        remote.apply(Config {
            on: true,
            tls: false,
            port: 0,
            listen: "127.0.0.1".into(),
            hosts: vec!["mdm.example".into()],
            name: "restarted".into(),
            ..Default::default()
        });
        let Status::Listening(addrs) = remote.status() else {
            panic!("not listening after restart: {:?}", remote.status());
        };
        let new_port = addrs[0].port();

        // Reconnect at once, while the previous generation's producer may still be marked running.
        let mut ws = connect(new_port, &owner.cookie).await;
        let full = next_json(&mut ws, Duration::from_secs(2))
            .await
            .expect("full snapshot after restart");
        assert_eq!(full["type"], "full");

        let started = std::time::Instant::now();
        let mut changes = 0;
        while changes < 2 && started.elapsed() < Duration::from_secs(2) {
            if let Some(message) = next_json(&mut ws, Duration::from_secs(2)).await
                && message["type"] == "changes"
            {
                changes += 1;
            }
        }
        assert!(
            changes >= 2,
            "only {changes} changes within 2 s after restart"
        );
    });
    remote.stop();
}

#[test]
fn live_details_logout_and_unknown_message() {
    let rt = tokio::runtime::Runtime::new().unwrap();
    let (remote, base, port, _asks, _dir) = start_live(&rt);
    rt.block_on(async {
        let owner = setup_owner(&remote, &base).await;
        let mut ws = connect(port, &owner.cookie).await;
        let first = next_json(&mut ws, Duration::from_secs(2)).await.unwrap();
        assert_eq!(first["type"], "full");
        ws.send(Message::Text(
            json!({"type": "watch", "id": 1}).to_string().into(),
        ))
        .await
        .unwrap();
        let mut got_details = None;
        for _ in 0..20 {
            if let Some(message) = next_json(&mut ws, Duration::from_secs(2)).await
                && message["type"] == "details"
                && message["id"] == 1
            {
                got_details = Some(message);
                break;
            }
        }
        let details = got_details.expect("details for owner");
        assert_eq!(details["details"]["id"], 1);

        let mut other = connect(port, &owner.cookie).await;
        let _ = next_json(&mut other, Duration::from_secs(2)).await;
        other
            .send(Message::Text(json!({"type": "unknown"}).to_string().into()))
            .await
            .unwrap();
        let close = next_close(&mut other, Duration::from_secs(2)).await;
        assert_eq!(close.map(|(code, _)| code), Some(1008));

        let response = client()
            .post(format!("{base}api/v1/auth/logout"))
            .header("cookie", &owner.cookie)
            .header("x-csrf-token", &owner.csrf)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 204);
        let close = next_close(&mut ws, Duration::from_secs(5)).await;
        assert_eq!(close, Some((4401, "login-required".into())));
    });
    remote.stop();
}
