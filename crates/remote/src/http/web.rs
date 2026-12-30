//! Fork routes and authorization policy. Upstream HTTP parsing, transport and TLS stay shared.
use super::*;

pub(super) fn routes() -> Router<Arc<State>> {
    Router::new()
        .merge(crate::web_auth::routes())
        .route("/desktop-icons/{name}", get(desktop_icon))
        .route("/api/status", get(capture_status))
        .route("/api/v1/downloads", get(list).post(add))
        .route("/api/v1/live", get(super::live::live))
        .route("/api/v1/actions", post(act))
        .route("/api/v1/queues/action", post(queue))
        .route(
            "/api/v1/torrent",
            post(owner_torrent).layer(DefaultBodyLimit::max(MAX_TORRENT)),
        )
        .route(
            "/api/v1/torrent/inspect",
            post(inspect_torrent).layer(DefaultBodyLimit::max(MAX_TORRENT)),
        )
}

#[derive(Deserialize)]
struct OwnerTorrentQuery {
    #[serde(default)]
    category: Option<String>,
    #[serde(default)]
    queue: Option<String>,
    #[serde(default)]
    start: bool,
    /// Selected file indexes as ascending ranges: `0-2,5`.
    #[serde(default)]
    files: Option<String>,
}

/// Ascending, non-overlapping file indexes from `a-b,c` ranges. None: malformed or over the cap.
pub(super) fn parse_file_ranges(raw: &str) -> Option<Vec<usize>> {
    if raw.is_empty() || raw.len() > 4096 {
        return None;
    }
    let mut out: Vec<usize> = Vec::new();
    for part in raw.split(',') {
        if part.is_empty() {
            return None;
        }
        let (a, b) = match part.split_once('-') {
            Some((a, b)) => (a, b),
            None => (part, part),
        };
        let digits = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_digit());
        if !digits(a) || !digits(b) {
            return None;
        }
        let a: usize = a.parse().ok()?;
        let b: usize = b.parse().ok()?;
        if a > b || b >= 100_000 || out.last().is_some_and(|&prev| a <= prev) {
            return None;
        }
        if out.len() + (b - a + 1) > 100_000 {
            return None;
        }
        out.extend(a..=b);
    }
    Some(out)
}

/// Owner-only v1 torrent upload; the optional `files` ranges pick the files to download.
async fn owner_torrent(
    s: S,
    _: crate::web_auth::Owner,
    Query(q): Query<OwnerTorrentQuery>,
    body: Bytes,
) -> Response {
    if body.first() != Some(&b'd') {
        return error(StatusCode::BAD_REQUEST, "not-a-torrent");
    }
    let files = match q.files.as_deref() {
        None => None,
        Some(raw) => match parse_file_ranges(raw) {
            Some(files) => Some(files),
            None => return error(StatusCode::BAD_REQUEST, "bad-files"),
        },
    };
    ask(
        &s,
        mdm_ipc::Command {
            torrent_file: Some(body.to_vec()),
            web_files: files,
            web_owner: true,
            category: q.category.filter(|c| !c.is_empty()),
            queue: q.queue.filter(|q| !q.is_empty()),
            later: !q.start,
            silent: true,
            ..Default::default()
        },
    )
    .await
}

/// Owner-only inspection of an uploaded .torrent file for the Add dialog's checklist.
async fn inspect_torrent(s: S, _: crate::web_auth::Owner, body: Bytes) -> Response {
    if body.first() != Some(&b'd') {
        return error(StatusCode::BAD_REQUEST, "not-a-torrent");
    }
    ask(
        &s,
        mdm_ipc::Command {
            torrent_file: Some(body.to_vec()),
            web_owner: true,
            web_request: Some(serde_json::json!({ "op": "torrent.inspect" })),
            ..Default::default()
        },
    )
    .await
}

pub(super) fn browser_origin_allowed(
    path: &str,
    headers: &HeaderMap,
    host: &str,
    secure: bool,
) -> bool {
    // Extension origins may capture through the legacy API, never administer browser sessions.
    !((path.starts_with("/api/v1/") || path.starts_with("/api/v2/"))
        && headers
            .get(header::ORIGIN)
            .and_then(|o| o.to_str().ok())
            .is_some_and(|o| {
                !o.eq_ignore_ascii_case(&format!(
                    "{}://{host}",
                    if secure { "https" } else { "http" }
                ))
            }))
}

pub(super) async fn paired(parts: &mut Parts, state: &Arc<State>) -> Result<Paired, Box<Response>> {
    let token = parts
        .headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|t| !t.is_empty() && t.len() <= 128);
    let device = token.and_then(|t| state.inner.devices.lock().unwrap().check(t));
    match device {
        Some(d) => {
            // Another MDM's token: only while Send to device's receiving side is on. What it may
            // then call, its kind decides (`Browser` and `PeerMdm` in http.rs).
            let peer = d.kind == crate::devices::Kind::Peer;
            if peer && !state.inner.state.lock().unwrap().config.send_to_device {
                return Err(Box::new(error(StatusCode::UNAUTHORIZED, "not-paired")));
            }
            if !peer
                && d.scope == crate::devices::Scope::Capture
                && !matches!(
                    parts.uri.path(),
                    "/api/status" | "/api/add" | "/api/torrent" | "/api/forget"
                )
            {
                return Err(Box::new(error(StatusCode::FORBIDDEN, "insufficient-scope")));
            }
            Ok(Paired {
                id: d.id,
                kind: d.kind,
            })
        }
        None if token.is_some() => Err(Box::new(error(StatusCode::UNAUTHORIZED, "not-paired"))),
        None => {
            crate::web_auth::identity(parts, state, false)
                .await
                .map_err(|e| Box::new(crate::web_auth::failure(e)))?;
            Ok(Paired {
                id: String::new(),
                kind: crate::devices::Kind::Browser,
            })
        }
    }
}

pub(super) fn capture_scope() -> crate::devices::Scope {
    crate::devices::Scope::Capture
}

async fn capture_status(s: S, _: Browser) -> Response {
    ask(
        &s,
        mdm_ipc::Command {
            query: Some("capture".into()),
            ..Default::default()
        },
    )
    .await
}

// Exact artwork allowlist, never a server filesystem path supplied by the browser.
async fn desktop_icon(axum::extract::Path(name): axum::extract::Path<String>) -> Response {
    macro_rules! icons {
        ($($name:literal),+ $(,)?) => {
            match name.as_str() {
                $(concat!($name, ".png") => Some(include_bytes!(concat!("../../../app/assets/themes/aero/icons/24/", $name, ".png")).as_slice()),)+
                _ => None,
            }
        };
    }
    match icons!(
        "cat-all",
        "cat-folder",
        "cat-compressed",
        "cat-documents",
        "cat-music",
        "cat-programs",
        "cat-video",
        "cat-torrents",
        "cat-unfinished",
        "cat-finished",
        "cat-queues",
        "st-downloading",
        "st-queued",
        "st-paused",
        "st-error",
        "tb-options",
        "tb-scheduler",
        "tb-add-url",
        "tb-add-torrent",
        "tb-resume",
        "tb-stop",
        "tb-delete",
        "tb-delete-completed",
        "tb-start-queue",
        "tb-stop-queue",
    ) {
        Some(bytes) => ([(header::CONTENT_TYPE, "image/png")], bytes).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}
