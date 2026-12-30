//! Live download updates over WebSocket (`/api/v1/live`).
//!
//! One producer asks the application for the download list at a pace set by whether anything is
//! downloading; every open page compares the newest snapshot with what it was last sent and gets
//! either a full snapshot or a compact diff. All pages share the one producer, so the application
//! is asked once per tick for all of them, and a page whose socket is hidden stops counting as
//! visible.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::ConnectInfo;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::http::HeaderMap;
use axum::response::Response;
use serde_json::{Value, json};
use tokio::sync::OwnedSemaphorePermit;

use super::{Peer, S, State, ask_raw, error};

const BUSY_TICK: Duration = Duration::from_millis(250);
const IDLE_TICK: Duration = Duration::from_secs(1);
const DETAILS_TICK: Duration = Duration::from_millis(500);
const TORRENT_DETAILS_TICK: Duration = Duration::from_secs(1);
const SESSION_CHECK: Duration = Duration::from_secs(2);
const BEAT: Duration = Duration::from_secs(10);
const PING: Duration = Duration::from_secs(20);
const SILENT: Duration = Duration::from_secs(60);
const SEND_WAIT: Duration = Duration::from_secs(10);
const MOST_PAGES: usize = 32;
const MAX_MESSAGE: usize = 4096;
const SYNC_GAP: Duration = Duration::from_millis(100);

#[derive(Clone)]
pub(crate) struct Snapshot {
    taken: Instant,
    order: Vec<u64>,
    rows: HashMap<u64, Value>,
    rest: serde_json::Map<String, Value>,
}

impl Snapshot {
    fn parse(answer: &str, taken: Instant) -> Option<Snapshot> {
        let value: Value = serde_json::from_str(answer).ok()?;
        let mut object = value.as_object()?.clone();
        for key in ["downloads", "queues", "categories"] {
            if !object.get(key).is_some_and(Value::is_array) {
                return None;
            }
        }
        let downloads = object.remove("downloads")?;
        let mut order = Vec::new();
        let mut rows = HashMap::new();
        for row in downloads.as_array()? {
            let id = row.get("id")?.as_u64()?;
            order.push(id);
            rows.insert(id, row.clone());
        }
        Some(Snapshot {
            taken,
            order,
            rows,
            rest: object,
        })
    }

    fn hold_speeds(&mut self, before: &Snapshot) {
        for row in self.rows.values_mut() {
            let id = row.get("id").and_then(Value::as_u64);
            let downloading = row.get("status").and_then(Value::as_str) == Some("Downloading");
            let Some(old) = id
                .and_then(|id| before.rows.get(&id))
                .filter(|old| old.get("status").and_then(Value::as_str) == Some("Downloading"))
            else {
                continue;
            };
            if !downloading {
                continue;
            }
            if let (Some(row), Some(speed)) = (row.as_object_mut(), old.get("speed").cloned()) {
                row.insert("speed".into(), speed);
            }
        }
        if let Some(speed) = before.rest.get("speed") {
            self.rest.insert("speed".into(), speed.clone());
        }
    }

    fn full(&self) -> Value {
        let mut object = serde_json::Map::new();
        object.insert("type".into(), Value::String("full".into()));
        let downloads: Vec<Value> = self
            .order
            .iter()
            .filter_map(|id| self.rows.get(id).cloned())
            .collect();
        object.insert("downloads".into(), Value::Array(downloads));
        for (key, value) in &self.rest {
            object.insert(key.clone(), value.clone());
        }
        Value::Object(object)
    }

    fn diff(&self, before: &Snapshot) -> Option<Value> {
        let mut changes = serde_json::Map::new();
        let mut set = Vec::new();
        for id in &self.order {
            let (Some(new), Some(old)) = (self.rows.get(id), before.rows.get(id)) else {
                continue;
            };
            let new_obj = new.as_object();
            let old_obj = old.as_object();
            let mut patch = serde_json::Map::new();
            if let (Some(new_obj), Some(old_obj)) = (new_obj, old_obj) {
                for (key, value) in new_obj {
                    if key == "id" {
                        continue;
                    }
                    if old_obj.get(key) != Some(value) {
                        patch.insert(key.clone(), value.clone());
                    }
                }
                for key in old_obj.keys() {
                    if key != "id" && !new_obj.contains_key(key) {
                        patch.insert(key.clone(), Value::Null);
                    }
                }
            }
            if !patch.is_empty() {
                let mut entry = serde_json::Map::new();
                entry.insert("id".into(), json!(id));
                entry.extend(patch);
                set.push(Value::Object(entry));
            }
        }
        if !set.is_empty() {
            changes.insert("set".into(), Value::Array(set));
        }
        let new_rows: Vec<Value> = self
            .order
            .iter()
            .filter(|id| !before.rows.contains_key(id))
            .filter_map(|id| self.rows.get(id).cloned())
            .collect();
        if !new_rows.is_empty() {
            changes.insert("new".into(), Value::Array(new_rows));
        }
        let gone: Vec<Value> = before
            .order
            .iter()
            .filter(|id| !self.rows.contains_key(id))
            .map(|id| json!(id))
            .collect();
        if !gone.is_empty() {
            changes.insert("gone".into(), Value::Array(gone));
        }
        if self.order != before.order {
            changes.insert("order".into(), json!(self.order));
        }
        let mut rest = serde_json::Map::new();
        for (key, value) in &self.rest {
            if before.rest.get(key) != Some(value) {
                rest.insert(key.clone(), value.clone());
            }
        }
        for key in before.rest.keys() {
            if !self.rest.contains_key(key) {
                rest.insert(key.clone(), Value::Null);
            }
        }
        if !rest.is_empty() {
            changes.insert("rest".into(), Value::Object(rest));
        }
        if changes.is_empty() {
            None
        } else {
            changes.insert("type".into(), Value::String("changes".into()));
            Some(Value::Object(changes))
        }
    }
}

pub(crate) struct Hub {
    latest: tokio::sync::watch::Sender<Option<Arc<Snapshot>>>,
    visible: AtomicUsize,
    running: Mutex<bool>,
    poke: tokio::sync::Notify,
    pages: Arc<tokio::sync::Semaphore>,
}

impl Hub {
    pub(crate) fn new() -> Self {
        Hub {
            latest: tokio::sync::watch::channel(None).0,
            visible: AtomicUsize::new(0),
            running: Mutex::new(false),
            poke: tokio::sync::Notify::new(),
            pages: Arc::new(tokio::sync::Semaphore::new(MOST_PAGES)),
        }
    }

    fn ensure_running(&self, state: &Arc<State>) {
        let mut running = self.running.lock().unwrap();
        if *running || self.visible.load(Ordering::SeqCst) == 0 {
            return;
        }
        *running = true;
        let state = state.clone();
        tokio::spawn(async move { produce(state).await });
    }
}

impl Default for Hub {
    fn default() -> Self {
        Self::new()
    }
}

async fn produce(state: Arc<State>) {
    let hub = &state.inner.live;
    let mut before: Option<Arc<Snapshot>> = None;
    let mut busy_ticks = 0u64;
    loop {
        {
            let mut running = hub.running.lock().unwrap();
            if hub.visible.load(Ordering::SeqCst) == 0
                || state.inner.state.lock().unwrap().generation != state.generation
            {
                *running = false;
                return;
            }
        }
        let taken = Instant::now();
        let answer = ask_raw(
            &state,
            mdm_ipc::Command {
                query: Some("list".into()),
                ..Default::default()
            },
        )
        .await;
        let elapsed = taken.elapsed();
        let Some(mut snap) = answer.as_deref().and_then(|a| Snapshot::parse(a, taken)) else {
            tokio::time::sleep(Duration::from_secs(1)).await;
            continue;
        };
        let busy = snap
            .rows
            .values()
            .any(|row| row.get("status").and_then(Value::as_str) == Some("Downloading"));
        if busy {
            busy_ticks += 1;
            if busy_ticks % 2 == 1
                && let Some(previous) = before.as_deref()
            {
                snap.hold_speeds(previous);
            }
        } else {
            busy_ticks = 0;
        }
        let snap = Arc::new(snap);
        hub.latest.send_replace(Some(snap.clone()));
        before = Some(snap);
        let wait = if busy { BUSY_TICK } else { IDLE_TICK }.max(elapsed * 4);
        tokio::select! {
            _ = tokio::time::sleep(wait) => {},
            _ = hub.poke.notified() => {},
        }
    }
}

struct Visible {
    state: Arc<State>,
    on: bool,
}

impl Visible {
    fn new(state: Arc<State>) -> Self {
        state.inner.live.visible.fetch_add(1, Ordering::SeqCst);
        Visible { state, on: true }
    }

    fn set(&mut self, on: bool) {
        if on != self.on {
            if on {
                self.state.inner.live.visible.fetch_add(1, Ordering::SeqCst);
            } else {
                self.state.inner.live.visible.fetch_sub(1, Ordering::SeqCst);
            }
            self.on = on;
        }
    }
}

impl Drop for Visible {
    fn drop(&mut self) {
        if self.on {
            self.state.inner.live.visible.fetch_sub(1, Ordering::SeqCst);
        }
    }
}

pub(super) async fn live(
    s: S,
    crate::web_auth::Browser(id): crate::web_auth::Browser,
    ConnectInfo(peer): ConnectInfo<Peer>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let state = s.0.clone();
    if !headers.contains_key(axum::http::header::ORIGIN) {
        return error(axum::http::StatusCode::FORBIDDEN, "other-origin");
    }
    let Ok(permit) = state.inner.live.pages.clone().try_acquire_owned() else {
        return error(axum::http::StatusCode::SERVICE_UNAVAILABLE, "busy");
    };
    ws.max_message_size(MAX_MESSAGE)
        .max_frame_size(MAX_MESSAGE)
        .on_upgrade(move |socket| async move {
            connection(state, id, peer, headers, socket, permit).await;
        })
}

async fn connection(
    state: Arc<State>,
    id: crate::auth::Identity,
    peer: Peer,
    headers: HeaderMap,
    mut socket: WebSocket,
    _permit: OwnedSemaphorePermit,
) {
    let mut watch = state.inner.live.latest.subscribe();
    let mut visible_guard = Visible::new(state.clone());
    let mut visible = true;
    state.inner.live.ensure_running(&state);
    let mut sent: Option<Arc<Snapshot>> = None;
    let mut watched: Option<u64> = None;
    let mut last_details: Option<Value> = None;
    let mut heard = Instant::now();
    let mut said = Instant::now();
    let mut published = Instant::now();
    let mut last_sync: Option<Instant> = None;
    let mut details_due = Instant::now() + Duration::from_secs(3600);
    let far = Duration::from_secs(3600);
    let mut ping = tokio::time::interval_at(tokio::time::Instant::now() + PING, PING);
    ping.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut session =
        tokio::time::interval_at(tokio::time::Instant::now() + SESSION_CHECK, SESSION_CHECK);
    session.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);

    enum Event {
        Watch(bool),
        Frame(Option<Result<Message, axum::Error>>),
        Details,
        Beat,
        Session,
        Ping,
        Silent,
        Stale,
    }

    loop {
        let beat_due = if visible {
            said + BEAT
        } else {
            Instant::now() + far
        };
        let detail_due = if visible && watched.is_some() && id.password {
            details_due
        } else {
            Instant::now() + far
        };
        let silent_due = heard + SILENT;
        let stale_due = if visible {
            published + Duration::from_secs(15)
        } else {
            Instant::now() + far
        };
        let event = tokio::select! {
            r = watch.changed() => Event::Watch(r.is_ok()),
            frame = socket.recv() => Event::Frame(frame),
            _ = tokio::time::sleep_until(tokio::time::Instant::from_std(detail_due)) => Event::Details,
            _ = tokio::time::sleep_until(tokio::time::Instant::from_std(beat_due)) => Event::Beat,
            _ = session.tick() => Event::Session,
            _ = ping.tick() => Event::Ping,
            _ = tokio::time::sleep_until(tokio::time::Instant::from_std(silent_due)) => Event::Silent,
            _ = tokio::time::sleep_until(tokio::time::Instant::from_std(stale_due)) => Event::Stale,
        };

        match event {
            Event::Watch(ok) => {
                if !ok {
                    break;
                }
                let snapshot = watch.borrow_and_update().clone();
                let Some(snapshot) = snapshot else { continue };
                published = Instant::now();
                if !visible {
                    continue;
                }
                if sent.as_ref().is_some_and(|s| snapshot.taken <= s.taken) {
                    continue;
                }
                let sent_full = sent.is_none();
                let message = if sent_full {
                    Some(snapshot.full())
                } else {
                    sent.as_deref().and_then(|previous| snapshot.diff(previous))
                };
                if let Some(message) = message
                    && !send_json(&mut socket, &mut said, &message).await
                {
                    break;
                }
                sent = Some(snapshot);
            }
            Event::Frame(frame) => {
                let Some(frame) = frame else { break };
                let Ok(message) = frame else { break };
                heard = Instant::now();
                match message {
                    Message::Close(_) => break,
                    Message::Ping(bytes) => {
                        if !send_message(&mut socket, Message::Pong(bytes)).await {
                            break;
                        }
                    }
                    Message::Pong(_) => {}
                    Message::Binary(_) => {
                        close(&mut socket, 1008, "").await;
                        break;
                    }
                    Message::Text(text) => {
                        let Ok(value) = serde_json::from_str::<Value>(text.as_str()) else {
                            close(&mut socket, 1008, "").await;
                            break;
                        };
                        let kind = value.get("type").and_then(Value::as_str);
                        match kind {
                            Some("visible") => {
                                let Some(on) = value.get("value").and_then(Value::as_bool) else {
                                    close(&mut socket, 1008, "").await;
                                    break;
                                };
                                visible_guard.set(on);
                                visible = on;
                                if on {
                                    sent = None;
                                    published = Instant::now();
                                    if watched.is_some() {
                                        details_due = Instant::now();
                                    }
                                    state.inner.live.ensure_running(&state);
                                    state.inner.live.poke.notify_one();
                                    let latest = state.inner.live.latest.borrow().clone();
                                    if let Some(snapshot) = latest
                                        && snapshot.taken.elapsed() <= Duration::from_secs(2)
                                    {
                                        if !send_json(&mut socket, &mut said, &snapshot.full())
                                            .await
                                        {
                                            break;
                                        }
                                        sent = Some(snapshot);
                                    }
                                }
                            }
                            Some("watch") => {
                                let target = match value.get("id") {
                                    Some(Value::Null) => Some(None),
                                    Some(v) => v.as_u64().map(Some),
                                    None => None,
                                };
                                let Some(target) = target else {
                                    close(&mut socket, 1008, "").await;
                                    break;
                                };
                                watched = target;
                                last_details = None;
                                details_due = Instant::now() + far;
                                if let Some(n) = watched.filter(|_| visible && id.password)
                                    && !send_details(
                                        &state,
                                        &mut socket,
                                        &mut said,
                                        &mut watched,
                                        &mut last_details,
                                        &mut details_due,
                                        n,
                                    )
                                    .await
                                {
                                    break;
                                }
                            }
                            Some("sync") => {
                                let Some(n) = value.get("n").and_then(Value::as_u64) else {
                                    close(&mut socket, 1008, "").await;
                                    break;
                                };
                                if let Some(at) = last_sync {
                                    let since = at.elapsed();
                                    if since < SYNC_GAP {
                                        tokio::time::sleep(SYNC_GAP - since).await;
                                    }
                                }
                                last_sync = Some(Instant::now());
                                let taken = Instant::now();
                                let answer = ask_raw(
                                    &state,
                                    mdm_ipc::Command {
                                        query: Some("list".into()),
                                        ..Default::default()
                                    },
                                )
                                .await;
                                let Some(snapshot) =
                                    answer.as_deref().and_then(|a| Snapshot::parse(a, taken))
                                else {
                                    continue;
                                };
                                let mut full = snapshot.full();
                                if let Value::Object(ref mut map) = full {
                                    map.insert("sync".into(), json!(n));
                                }
                                if !send_json(&mut socket, &mut said, &full).await {
                                    break;
                                }
                                sent = Some(Arc::new(snapshot));
                            }
                            _ => {
                                close(&mut socket, 1008, "").await;
                                break;
                            }
                        }
                    }
                }
            }
            Event::Details => {
                if let Some(n) = watched.filter(|_| visible && id.password)
                    && !send_details(
                        &state,
                        &mut socket,
                        &mut said,
                        &mut watched,
                        &mut last_details,
                        &mut details_due,
                        n,
                    )
                    .await
                {
                    break;
                }
            }
            Event::Beat => {
                if visible
                    && said.elapsed() >= BEAT
                    && !send_json(&mut socket, &mut said, &json!({"type": "beat"})).await
                {
                    break;
                }
            }
            Event::Session => {
                if state.inner.state.lock().unwrap().generation != state.generation {
                    close(&mut socket, 1001, "").await;
                    break;
                }
                if crate::web_auth::recheck(&state, headers.clone(), peer)
                    .await
                    .is_err()
                {
                    close(&mut socket, 4401, "login-required").await;
                    break;
                }
            }
            Event::Ping => {
                if !send_message(&mut socket, Message::Ping(Default::default())).await {
                    break;
                }
            }
            Event::Silent => break,
            Event::Stale => {
                close(&mut socket, 1011, "").await;
                break;
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn send_details(
    state: &Arc<State>,
    socket: &mut WebSocket,
    said: &mut Instant,
    watched: &mut Option<u64>,
    last_details: &mut Option<Value>,
    details_due: &mut Instant,
    n: u64,
) -> bool {
    let answer = ask_raw(
        state,
        mdm_ipc::Command {
            web_owner: true,
            web_request: Some(json!({ "op": "details", "id": n })),
            ..Default::default()
        },
    )
    .await;
    let Some(answer) = answer else {
        *details_due = Instant::now() + DETAILS_TICK;
        return true;
    };
    let Ok(value) = serde_json::from_str::<Value>(&answer) else {
        *details_due = Instant::now() + DETAILS_TICK;
        return true;
    };
    if value.get("error").is_some() {
        let code = value
            .get("code")
            .and_then(Value::as_str)
            .or_else(|| value.get("error").and_then(Value::as_str))
            .unwrap_or("error");
        let message = json!({"type": "details", "id": n, "error": code});
        if !send_json(socket, said, &message).await {
            return false;
        }
        *watched = None;
        *details_due = Instant::now() + Duration::from_secs(3600);
        return true;
    }
    let torrent = value.get("torrent").is_some_and(|t| !t.is_null());
    if last_details.as_ref() != Some(&value) {
        let message = json!({"type": "details", "id": n, "details": value});
        if !send_json(socket, said, &message).await {
            return false;
        }
        *last_details = Some(value);
    }
    *details_due = Instant::now()
        + if torrent {
            TORRENT_DETAILS_TICK
        } else {
            DETAILS_TICK
        };
    true
}

async fn send_json(socket: &mut WebSocket, said: &mut Instant, value: &Value) -> bool {
    let text: axum::extract::ws::Utf8Bytes = value.to_string().into();
    let sent = send_message(socket, Message::Text(text)).await;
    if sent {
        *said = Instant::now();
    }
    sent
}

async fn send_message(socket: &mut WebSocket, message: Message) -> bool {
    matches!(
        tokio::time::timeout(SEND_WAIT, socket.send(message)).await,
        Ok(Ok(()))
    )
}

async fn close(socket: &mut WebSocket, code: u16, reason: &'static str) {
    let frame = CloseFrame {
        code,
        reason: axum::extract::ws::Utf8Bytes::from_static(reason),
    };
    let _ = send_message(socket, Message::Close(Some(frame))).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snapshot(json: Value) -> Option<Snapshot> {
        Snapshot::parse(&json.to_string(), Instant::now())
    }

    fn list(downloads: Value) -> Value {
        json!({
            "downloads": downloads,
            "queues": [],
            "categories": [],
            "speed": 10,
            "free": 100
        })
    }

    #[test]
    fn parse_refuses_wrong_shape() {
        assert!(Snapshot::parse("not json", Instant::now()).is_none());
        assert!(Snapshot::parse("[]", Instant::now()).is_none());
        for key in ["downloads", "queues", "categories"] {
            let mut value = list(json!([]));
            value.as_object_mut().unwrap().remove(key);
            assert!(snapshot(value).is_none(), "missing {key}");
            let mut wrong = list(json!([]));
            wrong[key] = json!("no");
            assert!(snapshot(wrong).is_none(), "wrong {key}");
        }
    }

    #[test]
    fn diff_reports_only_changes() {
        let before = snapshot(list(json!([
            {"id": 1, "status": "Downloading", "downloaded": 10, "speed": 5, "extra": "x"},
            {"id": 2, "status": "Queued", "downloaded": 0}
        ])))
        .unwrap();
        assert!(before.diff(&before).is_none());

        let after = snapshot(json!({
            "downloads": [
                {"id": 1, "status": "Downloading", "downloaded": 20, "speed": 5},
                {"id": 3, "status": "Queued", "downloaded": 0},
                {"id": 2, "status": "Queued", "downloaded": 0}
            ],
            "queues": [],
            "categories": [],
            "speed": 11,
            "free": 90
        }))
        .unwrap();
        let diff = after.diff(&before).unwrap();
        assert_eq!(diff["type"], "changes");
        assert_eq!(
            diff["set"],
            json!([
                {"id": 1, "downloaded": 20, "extra": null}
            ])
        );
        assert_eq!(
            diff["new"],
            json!([{"id": 3, "status": "Queued", "downloaded": 0}])
        );
        assert!(diff.get("gone").is_none());
        assert_eq!(diff["order"], json!([1, 3, 2]));
        assert_eq!(diff["rest"], json!({"speed": 11, "free": 90}));

        let removed = snapshot(json!({
            "downloads": [{"id": 1, "status": "Queued", "downloaded": 0}],
            "queues": [],
            "categories": [],
            "speed": 0,
            "free": 100
        }))
        .unwrap();
        let diff = removed.diff(&before).unwrap();
        assert_eq!(diff["gone"], json!([2]));
        assert_eq!(diff["set"][0]["speed"], Value::Null);
        assert_eq!(diff["set"][0]["extra"], Value::Null);
    }

    #[test]
    fn diff_only_downloaded_is_changes_without_order() {
        let before = snapshot(list(json!([
            {"id": 1, "status": "Downloading", "downloaded": 10, "speed": 5}
        ])))
        .unwrap();
        let after = snapshot(list(json!([
            {"id": 1, "status": "Downloading", "downloaded": 25, "speed": 5}
        ])))
        .unwrap();
        let diff = after.diff(&before).unwrap();
        assert_eq!(diff["set"], json!([{"id": 1, "downloaded": 25}]));
        assert!(diff.get("new").is_none());
        assert!(diff.get("gone").is_none());
        assert!(diff.get("order").is_none());
        assert!(diff.get("rest").is_none());
    }

    #[test]
    fn hold_speeds_keeps_old_speed_while_downloading() {
        let mut before = snapshot(list(json!([
            {"id": 1, "status": "Downloading", "downloaded": 10, "speed": 100},
            {"id": 2, "status": "Queued", "downloaded": 0, "speed": 7}
        ])))
        .unwrap();
        before.rest.insert("speed".into(), json!(100));
        let mut after = snapshot(list(json!([
            {"id": 1, "status": "Downloading", "downloaded": 20, "speed": 55},
            {"id": 2, "status": "Queued", "downloaded": 0, "speed": 9}
        ])))
        .unwrap();
        after.rest.insert("speed".into(), json!(55));
        after.hold_speeds(&before);
        assert_eq!(after.rows[&1]["speed"], 100);
        assert_eq!(after.rows[&1]["downloaded"], 20);
        assert_eq!(after.rows[&2]["speed"], 9);
        assert_eq!(after.rest["speed"], 100);
    }
}
