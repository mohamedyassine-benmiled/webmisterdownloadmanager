//! Bounded, in-memory results for asynchronous remote torrent admission.
//! This reports validation outcomes, not durable capture jobs or retry deduplication.
use std::collections::HashMap;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use super::super::App;
use crate::model::Category;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};

pub(crate) struct PendingTorrent {
    pub meta: mdm_torrent::Meta,
    pub category: Category,
    pub dir: PathBuf,
    pub queue: Option<usize>,
    pub queue_name: Option<String>,
    pub from_magnet: bool,
    /// The files the owner selected on the web Add dialog; None: the excluded-name default.
    pub files: Option<Vec<usize>>,
    /// The files that were there when the owner was asked, to reuse once they agree.
    pub consent: Vec<crate::torrent_ownership::Consent>,
}

pub(crate) fn source_hash(source: &mdm_torrent::Source) -> Option<String> {
    match source {
        mdm_torrent::Source::File(bytes) => mdm_torrent::inspect(bytes).ok().map(|m| m.info_hash),
        mdm_torrent::Source::Magnet(text) => mdm_torrent::magnet_info_hash(text),
    }
}

#[derive(Default)]
pub(crate) struct Additions {
    entries: HashMap<String, (Instant, Value)>,
    sequence: u64,
    held: HashMap<String, PendingTorrent>,
}

impl Additions {
    pub(crate) fn begin(&mut self) -> Result<String, &'static str> {
        self.entries
            .retain(|_, (at, _)| at.elapsed() < Duration::from_secs(900));
        self.held.retain(|id, _| self.entries.contains_key(id));
        if self.entries.len() >= 128 {
            let oldest = self
                .entries
                .iter()
                .filter(|(_, (_, v))| {
                    !matches!(v["state"].as_str(), Some("pending" | "confirmation"))
                })
                .min_by_key(|(_, (at, _))| *at)
                .map(|(id, _)| id.clone());
            if let Some(id) = oldest {
                self.entries.remove(&id);
            } else {
                return Err("torrent-add-busy");
            }
        }
        self.sequence = self.sequence.wrapping_add(1);
        let epoch = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let id = format!("{epoch:x}-{:x}", self.sequence);
        self.entries
            .insert(id.clone(), (Instant::now(), json!({ "state": "pending" })));
        Ok(id)
    }

    pub(crate) fn finish(&mut self, request: &str, result: Value) {
        if let Some(entry) = self.entries.get_mut(request) {
            *entry = (Instant::now(), result);
        }
        self.held.remove(request);
    }

    pub(crate) fn status(&self, request: &str) -> Result<Value, &'static str> {
        self.entries
            .get(request)
            .filter(|(at, _)| at.elapsed() < Duration::from_secs(900))
            .map(|(_, result)| result.clone())
            .ok_or("torrent-add-result-unavailable")
    }

    fn hold(&mut self, request: &str, torrent: PendingTorrent, result: Value) {
        // Hold at most 64 MiB of uploaded metadata awaiting explicit owner consent.
        let bytes: usize = self.held.values().map(|t| t.meta.torrent.len()).sum();
        if bytes.saturating_add(torrent.meta.torrent.len()) > 64 * 1024 * 1024 {
            self.finish(
                request,
                json!({ "state": "error", "code": "torrent-add-busy" }),
            );
            return;
        }
        self.finish(request, result);
        self.held.insert(request.to_owned(), torrent);
    }
}

// Existing data may be reused only within the configured downloads root. Recheck every
// existing ancestor at confirmation time. These path-based checks do not close replacement
// races between validation and the torrent engine opening files.
fn safe_destination(root: &Path, meta: &mdm_torrent::Meta, dir: &Path) -> Result<(), &'static str> {
    let root = root
        .canonicalize()
        .map_err(|_| "downloads-folder-unavailable")?;
    let base = meta.folder_in(dir);
    for file in meta.files.iter().filter(|f| !f.padding) {
        if file
            .path
            .components()
            .any(|c| !matches!(c, std::path::Component::Normal(_)))
        {
            return Err("invalid-torrent-files");
        }
        let path = base.join(&file.path);
        for ancestor in path.ancestors() {
            match std::fs::symlink_metadata(ancestor) {
                Ok(info) => {
                    if info.file_type().is_symlink() {
                        return Err("folder-outside-downloads");
                    }
                    #[cfg(windows)]
                    {
                        use std::os::windows::fs::MetadataExt;
                        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
                        if info.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                            return Err("folder-outside-downloads");
                        }
                    }
                    let resolved = ancestor.canonicalize().map_err(|_| "file-unavailable")?;
                    if !resolved.starts_with(&root) {
                        return Err("folder-outside-downloads");
                    }
                    if resolved == root {
                        break;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(_) => return Err("file-unavailable"),
            }
        }
        if path.exists() && !path.is_file() {
            return Err("not-a-file");
        }
    }
    Ok(())
}

/// An explicit selection as `TorrentAdd::files` expects it: sorted, unique, non-padding indexes
/// inside the torrent. None when empty, duplicated, out of range or a padding file.
fn explicit_selection(
    entries: &[mdm_torrent::FileEntry],
    selected: &[usize],
) -> Option<Vec<usize>> {
    if selected.is_empty() {
        return None;
    }
    let mut files = selected.to_vec();
    files.sort_unstable();
    let mut previous = None;
    for &index in &files {
        if previous == Some(index) || entries.get(index).is_none_or(|f| f.padding) {
            return None;
        }
        previous = Some(index);
    }
    Some(files)
}

fn location_key(path: &Path) -> String {
    let resolved = path
        .ancestors()
        .find_map(|ancestor| {
            ancestor
                .canonicalize()
                .ok()
                .map(|base| base.join(path.strip_prefix(ancestor).unwrap_or(Path::new(""))))
        })
        .unwrap_or_else(|| path.to_path_buf());
    let key = resolved.to_string_lossy().into_owned();
    if cfg!(any(windows, target_os = "macos")) {
        key.to_lowercase()
    } else {
        key
    }
}

fn numbered_destination(
    dir: &Path,
    name: &str,
    occupied: &std::collections::HashSet<String>,
) -> PathBuf {
    let fitted = mdm_engine::naming::fit_name(dir, name).unwrap_or_else(|| name.to_owned());
    let extension = fitted
        .rfind('.')
        .filter(|i| *i > 0)
        .map(|i| &fitted[i..])
        .unwrap_or("");
    mdm_engine::naming::stem_destination(dir, name, |stem| {
        let dest = dir.join(format!("{stem}{extension}"));
        [
            dest.clone(),
            mdm_engine::naming::part_path(&dest),
            mdm_engine::state::state_path(&dest),
        ]
        .iter()
        .any(|p| occupied.contains(&location_key(p)))
    })
}

impl App {
    fn web_reserved_paths(&self) -> std::collections::HashSet<String> {
        let mut reserved = std::collections::HashSet::new();
        for item in &self.items {
            let paths = if let Some(spec) = &item.torrent {
                crate::torrents::torrent_file(&spec.hash)
                    .and_then(|p| std::fs::read(p).ok())
                    .and_then(|b| mdm_torrent::inspect(&b).ok())
                    .map(|meta| {
                        meta.files
                            .into_iter()
                            .filter(|f| !f.padding)
                            .map(|f| spec.folder.join(f.path))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_else(|| vec![item.dest.clone()])
            } else {
                vec![
                    item.dest.clone(),
                    mdm_engine::naming::part_path(&item.dest),
                    mdm_engine::state::state_path(&item.dest),
                ]
            };
            reserved.extend(paths.iter().map(|p| location_key(p)));
        }
        let coming = self.web.moves.iter().map(|(_, target, _)| target);
        for target in coming.chain(self.items.iter().filter_map(|i| i.move_from.as_ref())) {
            reserved.extend(
                [
                    target.clone(),
                    mdm_engine::naming::part_path(target),
                    mdm_engine::state::state_path(target),
                ]
                .iter()
                .map(|p| location_key(p)),
            );
        }
        reserved
    }

    pub(in crate::app) fn web_new_destination(&self, dir: &Path, name: &str) -> PathBuf {
        numbered_destination(dir, name, &self.web_reserved_paths())
    }
    pub(in crate::app) fn web_admit_torrent(
        &mut self,
        request: &str,
        torrent: PendingTorrent,
        approved: bool,
    ) {
        let fail = |code| json!({ "state": "error", "code": code });
        let current_dir = self.settings.save_dir(torrent.category, &self.downloads);
        if current_dir != torrent.dir
            || torrent
                .queue
                .is_some_and(|q| self.queues.get(q).map(|q| &q.name) != torrent.queue_name.as_ref())
        {
            self.web
                .additions
                .finish(request, fail("torrent-destination-changed"));
            return;
        }
        if let Some(item) = self.items.iter().find(|i| {
            i.torrent
                .as_ref()
                .is_some_and(|t| t.hash == torrent.meta.info_hash)
        }) {
            self.web.additions.finish(
                request,
                json!({ "state": "added", "id": item.id, "duplicate": true }),
            );
            return;
        }
        if let Err(code) = safe_destination(&self.downloads, &torrent.meta, &torrent.dir) {
            self.web.additions.finish(request, fail(code));
            return;
        }
        let base = torrent.meta.folder_in(&torrent.dir);
        let paths: std::collections::HashSet<_> = torrent
            .meta
            .files
            .iter()
            .filter(|f| !f.padding)
            .map(|f| location_key(&base.join(&f.path)))
            .collect();
        // Consent to reuse data is not permission for two list entries to write it.
        if self.web_reserved_paths().iter().any(|p| paths.contains(p)) {
            self.web
                .additions
                .finish(request, fail("destination-in-use"));
            return;
        }
        let found = torrent.meta.existing_in(&torrent.dir);
        if !approved && !found.is_empty() {
            let result = json!({ "state": "confirmation", "code": "torrent-files-exist", "name": torrent.meta.name,
                "destination": base, "existing_count": found.len(), "files": found.iter().take(20).map(|p| super::bridge::torrent_ui_path(p.strip_prefix(&base).unwrap_or(p))).collect::<Vec<_>>() });
            let consent = crate::torrent_ownership::consent_for(&found);
            self.web
                .additions
                .hold(request, PendingTorrent { consent, ..torrent }, result);
            return;
        }
        // An explicit selection from the Add dialog is used as given: at least one file, each
        // index once, inside the torrent, and never a padding file. Without one, nobody ticks
        // files here and the excluded names' files stay out (Torrent settings).
        let selection = match torrent.files.as_deref() {
            Some(selected) => match explicit_selection(&torrent.meta.files, selected) {
                Some(files) => Ok((Some(files), 0)),
                None => Err(()),
            },
            None => crate::excludednames::Taken::of(
                &self.settings.torrent_excluded,
                &torrent.meta.files,
            )
            .files()
            .ok_or(()),
        };
        let (files, left_out) = match selection {
            Ok(selected) => selected,
            Err(()) => {
                let code = if torrent.files.is_some() {
                    "invalid-torrent-files"
                } else {
                    "torrent-files-excluded"
                };
                self.web.additions.finish(request, fail(code));
                return;
            }
        };
        let next_id = self.next_id;
        let added = self.add_torrent(crate::torrentdlg::TorrentAdd {
            existing: torrent.consent,
            meta: torrent.meta,
            dir: torrent.dir,
            create_subfolder: true,
            files,
            category: torrent.category,
            start_now: torrent.queue.is_none(),
            from_magnet: torrent.from_magnet,
            in_order: false,
            priorities: Vec::new(),
            queue: torrent.queue,
            quiet: true,
        });
        // A debrid account's torrent joins the list without an id handed back.
        let added = added.or_else(|| {
            self.items
                .iter()
                .any(|i| i.id == next_id)
                .then_some(next_id)
        });
        if let (Some(note), Some(id)) = (crate::excludednames::note(left_out), added)
            && let Some(item) = self.item(id)
        {
            item.note(note);
        }
        let result = match added {
            Some(id) => json!({ "state": "added", "id": id, "reused": approved }),
            None => fail("torrent-save-failed"),
        };
        self.web.additions.finish(request, result);
    }

    pub(super) fn web_addition_request(&mut self, v: &Value) -> Result<Value, &'static str> {
        let op = super::text(v, "op")?;
        if op == "download.add" {
            let address = super::text(v, "url")?;
            if address.len() > 8192 {
                return Err("bad-address");
            }
            let url = url::Url::parse(address.trim()).map_err(|_| "bad-address")?;
            if !mdm_engine::supported(&url) && mdm_torrent::Source::magnet(address.trim()).is_none()
            {
                return Err("unsupported");
            }
            if !url.username().is_empty() || url.password().is_some() {
                return Err("bad-address");
            }
            let choice = v["duplicate_choice"].as_str();
            if !matches!(choice, None | Some("new" | "existing")) {
                return Err("invalid-duplicate-choice");
            }
            if let Some(existing) = self
                .items
                .iter()
                .find(|i| i.url == url && i.torrent.is_none())
            {
                if choice.is_none() || v["existing_id"].as_u64() != Some(existing.id) {
                    return Ok(
                        json!({ "confirmation": "duplicate", "id": existing.id, "file": existing.file_name, "status": format!("{:?}", existing.status) }),
                    );
                }
                if choice == Some("existing") {
                    let id = existing.id;
                    return Ok(json!({ "id": id, "pending": false, "duplicate": true }));
                }
            } else if choice == Some("existing") {
                return Err("duplicate-changed");
            }
            let cmd = mdm_ipc::Command {
                url: Some(address.to_owned()),
                category: v["category"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
                queue: v["queue"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_owned),
                later: !v["start"].as_bool().unwrap_or(true),
                silent: true,
                ..Default::default()
            };
            return serde_json::from_str(&self.remote_add_policy(cmd, Some(1)))
                .map_err(|_| "invalid-add-result");
        }
        let request = super::text(v, "request_id")?;
        let state = self.web.additions.status(request)?;
        if state["state"] != "confirmation" {
            return Ok(state);
        }
        if op == "torrent.add.cancel" {
            let result = json!({ "state": "cancelled" });
            self.web.additions.finish(request, result.clone());
            return Ok(result);
        }
        if v["approve_existing"].as_bool() != Some(true) {
            return Err("confirmation-required");
        }
        let held = self
            .web
            .additions
            .held
            .remove(request)
            .ok_or("torrent-add-result-unavailable")?;
        self.web_admit_torrent(request, held, true);
        self.web.additions.status(request)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(path: &str) -> mdm_torrent::Meta {
        mdm_torrent::Meta {
            name: "fixture".into(),
            info_hash: "0".repeat(40),
            files: vec![mdm_torrent::FileEntry {
                path: path.into(),
                size: 1,
                padding: false,
            }],
            piece_length: 16384,
            torrent: Vec::new(),
            peers: Vec::new(),
        }
    }

    #[cfg(unix)]
    #[test]
    fn torrent_destination_rejects_symlinked_ancestor_even_when_file_exists() {
        let root = tempfile::tempdir().unwrap();
        let actual = root.path().join("actual");
        std::fs::create_dir(&actual).unwrap();
        std::fs::write(actual.join("file"), b"existing").unwrap();
        let link = root.path().join("link");
        std::os::unix::fs::symlink(&actual, &link).unwrap();
        assert_eq!(
            safe_destination(root.path(), &meta("file"), &link),
            Err("folder-outside-downloads")
        );
        assert_eq!(std::fs::read(actual.join("file")).unwrap(), b"existing");
    }

    #[test]
    fn duplicate_torrents_normalize_hex_and_base32_magnets() {
        for (hash, expected) in [
            ("AB".repeat(20), "ab".repeat(20)),
            ("A".repeat(32), "00".repeat(20)),
            ("7".repeat(32), "ff".repeat(20)),
        ] {
            assert_eq!(
                source_hash(&mdm_torrent::Source::Magnet(format!(
                    "magnet:?xt=urn:btih:{hash}"
                ))),
                Some(expected)
            );
        }
        assert_eq!(
            source_hash(&mdm_torrent::Source::Magnet(
                "magnet:?xt=urn:btih:invalid".into()
            )),
            None
        );
    }

    #[test]
    fn queued_copies_and_their_sidecars_reserve_distinct_paths() {
        let root = tempfile::tempdir().unwrap();
        let first = root.path().join("archive.zip");
        let mut occupied = std::collections::HashSet::from([location_key(&first)]);
        let second = numbered_destination(root.path(), "archive.zip", &occupied);
        assert_eq!(second, root.path().join("archive (1).zip"));
        occupied.insert(location_key(&mdm_engine::state::state_path(&second)));
        let third = numbered_destination(root.path(), "archive.zip", &occupied);
        assert_eq!(third, root.path().join("archive (2).zip"));
        assert!(!first.exists());
        assert!(!second.exists());
        assert!(!third.exists());
    }

    #[test]
    fn reuse_cannot_escape_root_or_use_a_directory_as_a_file() {
        let root = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        assert_eq!(
            safe_destination(root.path(), &meta("../escape"), root.path()),
            Err("invalid-torrent-files")
        );
        assert_eq!(
            safe_destination(root.path(), &meta("file"), elsewhere.path()),
            Err("folder-outside-downloads")
        );
        std::fs::create_dir(root.path().join("folder")).unwrap();
        assert_eq!(
            safe_destination(root.path(), &meta("folder"), root.path()),
            Err("not-a-file")
        );
        assert!(safe_destination(root.path(), &meta("new/file.bin"), root.path()).is_ok());
    }

    #[test]
    fn awaiting_consent_is_not_evicted_and_expiry_drops_metadata() {
        let mut jobs = Additions::default();
        let first = jobs.begin().unwrap();
        jobs.hold(
            &first,
            PendingTorrent {
                meta: meta("file"),
                category: Category::General,
                dir: PathBuf::new(),
                queue: None,
                queue_name: None,
                from_magnet: false,
                files: None,
                consent: Vec::new(),
            },
            json!({ "state": "confirmation" }),
        );
        for _ in 1..128 {
            jobs.begin().unwrap();
        }
        assert_eq!(jobs.begin().unwrap_err(), "torrent-add-busy");
        assert!(jobs.held.contains_key(&first));
        jobs.entries.get_mut(&first).unwrap().0 = Instant::now() - Duration::from_secs(901);
        assert!(jobs.status(&first).is_err());
        jobs.begin().unwrap();
        assert!(!jobs.held.contains_key(&first));
    }

    fn torrent_bytes(files: &[(&str, u64)]) -> Vec<u8> {
        let mut t = b"d4:infod5:filesl".to_vec();
        for (name, len) in files {
            t.extend(format!("d6:lengthi{len}e4:pathl").bytes());
            for part in name.split('/') {
                t.extend(format!("{}:{part}", part.len()).bytes());
            }
            t.extend(b"ee");
        }
        t.extend(b"e4:name4:test12:piece lengthi16384e6:pieces20:");
        t.extend([0u8; 20]);
        t.extend(b"ee");
        t
    }

    fn web_app(names: &[&str], dir: &tempfile::TempDir) -> crate::app::testapp::TestApp {
        use crate::app::testapp::{TestApp, TestRuntime};
        static DIR: std::sync::Once = std::sync::Once::new();
        DIR.call_once(|| {
            let data = std::env::temp_dir()
                .join(format!("mdm-web-selection-tests-{}", std::process::id()));
            std::fs::create_dir_all(&data).unwrap();
            mdm_ipc::set_data_dir(data);
        });
        let loaded = crate::store::Loaded {
            next_id: 1,
            items: Vec::new(),
            columns: None,
            settings: crate::settings::Settings {
                torrent_excluded: names.iter().map(|n| n.to_string()).collect(),
                remote_on: true,
                ..Default::default()
            },
            queues: vec![crate::queue::Queue::new("Main download queue", false)],
        };
        let mut app = TestApp::new(TestRuntime::running(1), loaded, crate::Start::Shown);
        app.downloads = dir.path().to_path_buf();
        app
    }

    fn named_meta(hash: char) -> mdm_torrent::Meta {
        let file = |path: &str, size, padding| mdm_torrent::FileEntry {
            path: PathBuf::from(path),
            size,
            padding,
        };
        mdm_torrent::Meta {
            name: format!("Show-{hash}"),
            info_hash: hash.to_string().repeat(40),
            files: vec![
                file("video.mkv", 700, false),
                file(".pad/0", 4, true),
                file("video.mkv.lnk", 1, false),
            ],
            piece_length: 16384,
            torrent: b"d4:infodee".to_vec(),
            peers: Vec::new(),
        }
    }

    #[test]
    fn inspect_lists_files_with_excluded_names_unticked_and_rejects_garbage() {
        let dir = tempfile::tempdir().unwrap();
        let mut app = web_app(&["*.lnk"], &dir);
        let bytes = torrent_bytes(&[("video.mkv", 700), ("folder/video.mkv.lnk", 1)]);
        let inspect = |app: &mut App, bytes: Vec<u8>, owner: bool| {
            let answer = app.web_answer(&mdm_ipc::Command {
                remote: true,
                web_owner: owner,
                web_request: Some(json!({ "op": "torrent.inspect" })),
                torrent_file: Some(bytes),
                ..Default::default()
            });
            serde_json::from_str::<Value>(&answer.unwrap()).unwrap()
        };
        let body = inspect(&mut app, bytes.clone(), true);
        assert_eq!(body["name"], "test");
        assert_eq!(body["size"], 701);
        let files = body["files"].as_array().unwrap();
        assert_eq!(files.len(), 2);
        assert_eq!(files[0]["index"], 0);
        assert_eq!(files[0]["path"], "video.mkv");
        assert_eq!(files[0]["size"], 700);
        assert_eq!(files[0]["selected"], true);
        assert_eq!(files[1]["index"], 1);
        assert_eq!(files[1]["path"], "folder/video.mkv.lnk");
        assert_eq!(files[1]["selected"], false, "excluded names start unticked");
        assert_eq!(body["files_truncated"], false);
        assert!(body["duplicate"].is_null());
        // Garbage, missing bytes, and a non-owner request.
        assert_eq!(
            inspect(&mut app, b"not a torrent".to_vec(), true)["code"],
            "not-a-torrent"
        );
        let answer: Value = serde_json::from_str(
            &app.web_answer(&mdm_ipc::Command {
                remote: true,
                web_owner: true,
                web_request: Some(json!({ "op": "torrent.inspect" })),
                ..Default::default()
            })
            .unwrap(),
        )
        .unwrap();
        assert_eq!(answer["code"], "not-a-torrent");
        assert_eq!(
            inspect(&mut app, bytes.clone(), false)["code"],
            "owner-required"
        );
        // Once the same torrent is in the list, inspect names that entry.
        let request = app.web.additions.begin().unwrap();
        app.remote_torrents.push(crate::remote::Lookup {
            request_id: request.clone(),
            queue_name: Some("Main download queue".into()),
            slot: std::sync::Arc::new(std::sync::Mutex::new(Some(Ok(mdm_torrent::inspect(
                &bytes,
            )
            .unwrap())))),
            category: None,
            queue: Some(0),
            start: false,
            from_magnet: false,
            dir: None,
            files: Some(vec![0]),
            group: None,
            tell: false,
            aria2: None,
        });
        app.poll_remote_torrents();
        assert_eq!(
            app.web.additions.status(&request).unwrap()["state"],
            "added"
        );
        let again = inspect(&mut app, bytes, true);
        assert_eq!(again["duplicate"], 1);
    }

    #[test]
    fn torrent_paths_sent_to_the_page_use_forward_slashes() {
        let dir = tempfile::tempdir().unwrap();
        let mut app = web_app(&[], &dir);
        let bytes = torrent_bytes(&[("alpha/one.bin", 5), ("beta/two.bin", 7)]);
        let meta = mdm_torrent::inspect(&bytes).unwrap();
        crate::torrents::save_torrent(&meta.info_hash, &bytes).unwrap();
        let spec = crate::torrents::TorrentSpec {
            from_magnet: false,
            ownership: None,
            hash: meta.info_hash.clone(),
            files: None,
            folder: dir.path().join("f"),
            create_subfolder: true,
            uploaded: 0,
            seeded_secs: 0,
            peers: 0,
            up_speed: 0.0,
            upload_limit: None,
            ratio_override: false,
            ratio_limit: None,
            seed_time_override: false,
            seed_time_limit: None,
            in_order: false,
            ends_first: false,
            public_list: 0,
            share: None,
            idle_secs: 0,
            other_seeds: 0,
            priorities: Vec::new(),
        };
        let details = app.web_torrent(&spec);
        assert_eq!(details["files"][0]["path"], "alpha/one.bin");
        assert_eq!(details["files"][1]["path"], "beta/two.bin");

        let pending = mdm_torrent::Meta {
            name: "Show".into(),
            info_hash: "c".repeat(40),
            files: vec![mdm_torrent::FileEntry {
                path: PathBuf::from("alpha").join("one.bin"),
                size: 5,
                padding: false,
            }],
            piece_length: 16384,
            torrent: b"d4:infodee".to_vec(),
            peers: Vec::new(),
        };
        let target = app.settings.save_dir(Category::General, &app.downloads);
        let base = pending.folder_in(&target);
        std::fs::create_dir_all(base.join("alpha")).unwrap();
        std::fs::write(base.join("alpha").join("one.bin"), b"x").unwrap();
        let request = app.web.additions.begin().unwrap();
        app.web_admit_torrent(
            &request,
            PendingTorrent {
                meta: pending,
                category: Category::General,
                dir: target,
                queue: None,
                queue_name: None,
                from_magnet: false,
                files: None,
                consent: Vec::new(),
            },
            false,
        );
        let result = app.web.additions.status(&request).unwrap();
        assert_eq!(result["state"], "confirmation");
        assert_eq!(result["files"][0], "alpha/one.bin");
    }

    #[test]
    fn explicit_selection_wins_over_excluded_names_and_invalid_selections_are_refused() {
        let entries = named_meta('a').files;
        assert_eq!(explicit_selection(&entries, &[2, 0]), Some(vec![0, 2]));
        assert_eq!(
            explicit_selection(&entries, &[2, 2]),
            None,
            "each index once"
        );
        assert_eq!(explicit_selection(&entries, &[]), None, "at least one file");
        assert_eq!(
            explicit_selection(&entries, &[1]),
            None,
            "padding isn't a file"
        );
        assert_eq!(
            explicit_selection(&entries, &[9]),
            None,
            "inside the torrent"
        );

        let dir = tempfile::tempdir().unwrap();
        let mut app = web_app(&["*.lnk"], &dir);
        // Explicitly ticking the .lnk downloads it, though the excluded list leaves it out.
        let request = app.web.additions.begin().unwrap();
        app.remote_torrents.push(crate::remote::Lookup {
            request_id: request.clone(),
            queue_name: Some("Main download queue".into()),
            slot: std::sync::Arc::new(std::sync::Mutex::new(Some(Ok(named_meta('a'))))),
            category: None,
            queue: Some(0),
            start: false,
            from_magnet: false,
            dir: None,
            files: Some(vec![0, 2]),
            group: None,
            tell: false,
            aria2: None,
        });
        app.poll_remote_torrents();
        let result = app.web.additions.status(&request).unwrap();
        assert_eq!(result["state"], "added", "{result}");
        assert_eq!(app.items.len(), 1);
        assert_eq!(
            app.items[0].torrent.as_ref().unwrap().files,
            Some(vec![0, 2])
        );
        assert_eq!(app.items[0].size, Some(701), "padding isn't downloaded");

        // Without an explicit selection the excluded name stays out.
        let request = app.web.additions.begin().unwrap();
        app.remote_torrents.push(crate::remote::Lookup {
            request_id: request.clone(),
            queue_name: Some("Main download queue".into()),
            slot: std::sync::Arc::new(std::sync::Mutex::new(Some(Ok(named_meta('b'))))),
            category: None,
            queue: Some(0),
            start: false,
            from_magnet: false,
            dir: None,
            files: None,
            group: None,
            tell: false,
            aria2: None,
        });
        app.poll_remote_torrents();
        assert_eq!(
            app.web.additions.status(&request).unwrap()["state"],
            "added"
        );
        assert_eq!(app.items[1].torrent.as_ref().unwrap().files, Some(vec![0]));
        assert_eq!(app.items[1].size, Some(700));

        // Invalid selections add nothing and report invalid-torrent-files.
        for (hash, files) in [
            ('c', vec![]),
            ('d', vec![1]),
            ('e', vec![9]),
            ('f', vec![0, 0]),
        ] {
            let request = app.web.additions.begin().unwrap();
            app.remote_torrents.push(crate::remote::Lookup {
                request_id: request.clone(),
                queue_name: Some("Main download queue".into()),
                slot: std::sync::Arc::new(std::sync::Mutex::new(Some(Ok(named_meta(hash))))),
                category: None,
                queue: Some(0),
                start: false,
                from_magnet: false,
                dir: None,
                files: Some(files),
                group: None,
                tell: false,
                aria2: None,
            });
            app.poll_remote_torrents();
            let result = app.web.additions.status(&request).unwrap();
            assert_eq!(result["state"], "error", "{result}");
            assert_eq!(result["code"], "invalid-torrent-files", "{result}");
        }
        assert_eq!(app.items.len(), 2, "no invalid selection was added");
    }

    #[test]
    fn results_are_bounded_and_report_failures() {
        let mut jobs = Additions::default();
        let first = jobs.begin().unwrap();
        assert_eq!(jobs.status(&first).unwrap()["state"], "pending");
        jobs.finish(
            &first,
            json!({ "state": "error", "code": "torrent-files-exist" }),
        );
        assert_eq!(jobs.status(&first).unwrap()["code"], "torrent-files-exist");
        for _ in 0..128 {
            jobs.begin().unwrap();
        }
        assert_eq!(jobs.entries.len(), 128);
        assert!(jobs.status(&first).is_err());
        assert_eq!(jobs.begin().unwrap_err(), "torrent-add-busy");
    }
}
