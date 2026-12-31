//! Small integration points called from upstream-owned app.rs.
//! Keep owner policy, recovery and admission outcomes here, not in desktop command handlers.
use super::super::*;
use super::additions::{PendingTorrent, source_hash};

/// A torrent file's path for the page: components joined with '/', invalid Unicode replaced.
pub(super) fn torrent_ui_path(path: &std::path::Path) -> String {
    path.components()
        .filter_map(|part| match part {
            std::path::Component::Normal(part) => Some(part.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/")
}

impl App {
    /// Its file is being moved, by the web's own move or the desktop's.
    pub(in crate::app) fn web_busy(&self, id: u64) -> bool {
        self.web.moves.iter().any(|(moving, _, _)| *moving == id)
            || self.mover.is_moving(id)
            || self
                .items
                .iter()
                .any(|i| i.id == id && i.move_from.is_some())
    }

    pub(in crate::app) fn web_has_moves(&self) -> bool {
        !self.web.moves.is_empty()
    }

    pub(in crate::app) fn web_moving_ids(&self) -> impl Iterator<Item = u64> + '_ {
        self.web.moves.iter().map(|(id, _, _)| *id)
    }

    /// Each frame: the web's finished-file moves that are done take their rows' new places.
    pub(in crate::app) fn web_poll_moves(&mut self) {
        let mut done = Vec::new();
        self.web
            .moves
            .retain(|(id, target, rx)| match rx.try_recv() {
                Ok(result) => {
                    done.push((*id, target.clone(), result));
                    false
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => true,
                Err(_) => false,
            });
        for (id, target, result) in done {
            match result {
                Ok(()) => {
                    if let Some(item) = self.item(id) {
                        let old = item.dest.clone();
                        take_place(item, target.clone());
                        self.missing.invalidate(&old);
                        self.missing.invalidate(&target);
                    }
                    for c in &mut self.complete {
                        if c.id == id {
                            c.path = target.clone();
                        }
                    }
                    self.dirty = true;
                }
                Err(e) => {
                    let why = crate::i18n::fmt(
                        crate::i18n::t("The file could not be moved: {error}"),
                        &[("error", &e)],
                    );
                    if let Some(item) = self.item(id) {
                        item.note(why.clone());
                    }
                    self.notice = Some((crate::i18n::mark("Move/Rename"), why));
                }
            }
        }
    }

    /// Before the legacy API gate: local recovery or internally authenticated owner commands.
    /// Returning None leaves ordinary desktop/IPC/device behavior to the existing dispatcher.
    pub(in crate::app) fn web_answer(&mut self, cmd: &ipc::Command) -> Option<String> {
        use ipc::api::{ErrorAnswer, line};
        if !cmd.remote && cmd.query.as_deref() == Some("web-health") {
            let ready = self.remote.as_ref().is_some_and(|r| {
                matches!(r.status(), mdm_remote::Status::Listening(_))
                    && r.auth_recovery("status").is_ok()
            });
            return Some(if ready {
                serde_json::json!({ "ready": true }).to_string()
            } else {
                line(&ErrorAnswer {
                    error: "web server is not ready".into(),
                    code: Some("not-ready".into()),
                })
            });
        }
        if !cmd.remote
            && let Some(operation) = cmd
                .query
                .as_deref()
                .and_then(|q| q.strip_prefix("web-auth:"))
        {
            return Some(
                match self
                    .remote
                    .as_ref()
                    .ok_or_else(|| "remote-off".to_owned())
                    .and_then(|r| r.auth_recovery(operation))
                {
                    Ok(value) => value.to_string(),
                    Err(code) => line(&ErrorAnswer {
                        error: code.clone(),
                        code: Some(code),
                    }),
                },
            );
        }
        cmd.web_request.as_ref().map(|request| {
            if cmd.remote && cmd.web_owner && self.settings.remote_on {
                if request.get("op").and_then(serde_json::Value::as_str) == Some("torrent.inspect")
                {
                    return self
                        .web_torrent_inspect(cmd.torrent_file.as_deref())
                        .to_string();
                }
                self.web_request(request)
                    .unwrap_or_else(|code| serde_json::json!({ "error": code, "code": code }))
                    .to_string()
            } else {
                line(&ErrorAnswer {
                    error: "owner required".into(),
                    code: Some("owner-required".into()),
                })
            }
        })
    }

    /// The Add dialog's torrent checklist: the uploaded .torrent's files, each with whether it
    /// starts ticked (padding and the Excluded names are not).
    pub(in crate::app) fn web_torrent_inspect(&self, bytes: Option<&[u8]>) -> serde_json::Value {
        let Some(bytes) = bytes.filter(|b| b.len() as u64 <= mdm_torrent::MAX_TORRENT_FILE) else {
            return serde_json::json!({ "error": "not-a-torrent", "code": "not-a-torrent" });
        };
        let meta = match mdm_torrent::inspect(bytes) {
            Ok(meta) => meta,
            Err(_) => {
                return serde_json::json!({ "error": "not-a-torrent", "code": "not-a-torrent" });
            }
        };
        let duplicate = self
            .items
            .iter()
            .find(|i| i.torrent.as_ref().is_some_and(|t| t.hash == meta.info_hash))
            .map(|i| i.id);
        let chosen =
            crate::filematch::Excluded::new(&self.settings.torrent_excluded).chosen(&meta.files);
        let files: Vec<serde_json::Value> = meta
            .files
            .iter()
            .enumerate()
            .filter(|(_, f)| !f.padding)
            .take(10000)
            .map(|(index, f)| {
                serde_json::json!({
                    "index": index,
                    "path": torrent_ui_path(&f.path),
                    "size": f.size,
                    "selected": chosen.get(index).copied().unwrap_or(false),
                })
            })
            .collect();
        serde_json::json!({
            "name": meta.name,
            "hash": meta.info_hash,
            "size": meta.total(),
            "files_truncated": meta.files.len() > 10000,
            "duplicate": duplicate,
            "files": files,
        })
    }

    /// Called only after the existing remote/API authorization gate, not from web_answer.
    pub(in crate::app) fn web_capture(&self) -> String {
        serde_json::json!({
            "api_version": 1, "connected": true,
            "rules": { "types": self.settings.auto_types, "capture": true,
                "excludedSites": self.settings.excluded_sites, "excludedAddresses": self.settings.excluded_addresses,
                "opened": self.settings.capture_opened, "minKb": self.settings.capture_min_kb }
        }).to_string()
    }

    /// Err is an immediate, serialized API answer (duplicate or busy), not a task failure.
    pub(in crate::app) fn web_begin_torrent(
        &mut self,
        source: &mdm_torrent::Source,
    ) -> Result<String, String> {
        if let Some(hash) = source_hash(source)
            && let Some(existing) = self
                .items
                .iter()
                .find(|i| i.torrent.as_ref().is_some_and(|t| t.hash == hash))
        {
            return Err(
                serde_json::json!({ "id": existing.id, "pending": false, "duplicate": true })
                    .to_string(),
            );
        }
        self.web.additions.begin().map_err(|code| {
            ipc::api::line(&ipc::api::ErrorAnswer {
                error: "too many torrent additions are pending".into(),
                code: Some(code.into()),
            })
        })
    }

    pub(in crate::app) fn web_finish_torrent(
        &mut self,
        result: Result<mdm_torrent::Meta, String>,
        category: Option<Category>,
        queue: Option<usize>,
        from_magnet: bool,
        request_id: &str,
        queue_name: Option<String>,
        files: Option<Vec<usize>>,
    ) {
        let meta = match result {
            Ok(meta) => meta,
            Err(e) => {
                tracing::warn!("remote control: a torrent could not be read: {e}");
                self.web.additions.finish(
                    request_id,
                    serde_json::json!({ "state": "error", "code": "torrent-read-failed" }),
                );
                return;
            }
        };
        if let Some(existing) = self
            .items
            .iter()
            .find(|i| i.torrent.as_ref().is_some_and(|t| t.hash == meta.info_hash))
        {
            self.web.additions.finish(
                request_id,
                serde_json::json!({ "state": "added", "id": existing.id, "duplicate": true }),
            );
            return;
        }
        let category = category.unwrap_or_else(|| crate::torrentdlg::category_of(&meta));
        let dir = self.settings.save_dir(category, &self.downloads);
        self.web_admit_torrent(
            request_id,
            PendingTorrent {
                meta,
                category,
                dir,
                queue,
                queue_name,
                from_magnet,
                files,
                consent: Vec::new(),
            },
            false,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn torrent_ui_paths_use_forward_slashes() {
        let path = std::path::Path::new("folder").join("sub").join("file.bin");
        assert_eq!(torrent_ui_path(&path), "folder/sub/file.bin");
    }

    #[cfg(windows)]
    #[test]
    fn torrent_ui_paths_replace_invalid_unicode() {
        use std::os::windows::ffi::OsStringExt;
        let bad = std::ffi::OsString::from_wide(&[0x66, 0x6f, 0xD800, 0x2e, 0x62, 0x69, 0x6e]);
        let path = std::path::PathBuf::from("folder").join(bad);
        assert_eq!(torrent_ui_path(&path), "folder/fo\u{FFFD}.bin");
    }
}
