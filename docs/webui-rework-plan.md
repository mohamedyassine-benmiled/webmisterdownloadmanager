# Webmister: update to MDM 0.6.1 and rework the Web UI

Status: **stage 2 is done ([web-feature-list.md](web-feature-list.md)). Stage 3 is done: the owner
approved the mock-up (`mockup/index.html`, brief in `mockup/DESIGN-BRIEF.md`) on 2026-12-30,
including the new flat icons in place of the Aero artwork. No product code has changed yet.**

Builds on [web-functional-parity-plan.md](web-functional-parity-plan.md) and
[upstream-merge-plan.md](upstream-merge-plan.md). If approved, its look and layout replace
[ui-redesign-plan.md](ui-redesign-plan.md); the behaviour rules there (drafts, focus, late
replies, secrets) still apply.

## 1. What the owner asked for

- Webmister runs headless and is controlled **only** from the browser, so every feature must be
  reachable there.
- The current look is outdated and needs a modern rework.
- The download window's familiar MDM look is liked and **stays**.
- Bring the fork up to the latest Mister Download Manager.

## 2. Review of the fork (by reading; nothing was built or tested)

Fork base `b35b42d4` (0.5.2). The fork has 14 commits: 107 files outside images and
translations, +14,850 / -1,364 lines.

| Part | What was added | Assessment |
|---|---|---|
| `crates/app/src/app/web.rs`, `app/web/` | Web operations run inside MDM's own app loop | Right design: one engine, no second downloader. Keep |
| `crates/remote/src/auth.rs`, `web_auth.rs`, `http/web.rs` | Owner login, scoped extension devices, origin checks | Good separation. Needs a focused security review after the merge |
| `crates/remote/src/qbittorrent.rs` | qBittorrent-compatible API for Sonarr/Radarr | 1,505 lines in one file, marked experimental. Keep; must not regress |
| `crates/remote/web/` | The page: `index.html`, `app.css`, `app.js` | Main weakness. One 70 KB script holds everything; hard to extend with the missing features |
| `extension/remote.js` | Sends browser downloads to the server | Separate file, but `background.js` is a major merge conflict |
| `tools/upstream`, `tools/web`, `tools/web-release` | Merge audit, browser tests, releases | Useful safety net. Reuse |

Findings to fix along the way:

1. **Settings coverage is small.** The web page exposes 50 settings. MDM's settings structure had
   119 fields at the fork's base and has 222 in 0.6.1. Some only concern desktop windows.
2. **Webmister serves plain HTTP by default**, so the owner's password is readable on the network
   unless HTTPS is turned on.
3. **The README is out of date**: it says no build is published, but `web-v0.5.2` is.
4. Existing plans mark feature parity as incomplete and have no finished feature-by-feature list.

## 3. Updating to 0.6.1

Upstream is **1,180 commits** ahead (target `d891c222`, 2026-12-26). A trial merge gave
**29 conflicting files**. No files were changed by it.

| Group | Files | Approach |
|---|---|---|
| Regenerate | `i18n/en.tsv` (169 conflicts), `Cargo.lock` | Rebuild with the project's tools |
| Careful, by hand | `app.rs` (8), `torrents.rs`, `ipc/lib.rs`, `cli/lib.rs`, `remote/` (`lib.rs` 6, `http.rs`, `devices.rs`, `app.js`), app's `remote.rs` | Take upstream's version, then reconnect the fork's small hooks |
| Careful, by hand | `extension/background.js` (10), popup, manifests, extension tests | Same; upstream changed `background.js` heavily |
| Keep the fork's intent | README, docs, docker, CI, `.gitignore`, `.gitattributes` | Fork text, plus relevant upstream changes |

The conflict count understates the risk: upstream changed about 41,000 lines in `app.rs` and
reworked the torrent crate, so code that merges cleanly can still behave wrongly. The Web
operations, qBittorrent API and stopped/seeding states need real tests.

Rules: a branch and worktree of its own, a normal merge commit, no blanket "ours" or "theirs", and
a copy of `config/` for migration tests, never live data.

Useful arrivals in 0.6.1: an aria2-compatible API, sending downloads to another device,
stronger pairing, `--categories`, torrent sharing limits, archive testing, statistics, and list
import/export. New network entry points must sit behind Webmister's login or stay off.

## 4. Feature coverage

The desktop's command list has 115 entries in 0.6.1 (80 at the fork's base). "Web today" is from
reading the fork's code and docs. Stage 2 turns this into a checked list with one row per command
and setting.

| Area | Web today | To add |
|---|---|---|
| Add links, magnets, torrents | Yes | Name, folder, login, request options; choose torrent files **before** starting |
| Start, pause, remove, delete completed | Yes | Stop all, resume all, delete missing, download again |
| Download window | Yes | Remaining desktop data and actions |
| Move, rename, checksum, replace link | Yes | Several files at once |
| Queues and scheduler | Yes | Remaining options, compared one by one |
| Categories | Partly | Edit built-in ones, site limits |
| Torrents | Partly | Sharing limits, add trackers, copy magnet, save `.torrent` |
| Settings | Partly (50) | Every setting that matters on a server |
| Batch links, clipboard batch, link grabber | No | Full flow with preview and selection |
| RSS feeds and rules | No | Feeds, rules, match preview, history |
| Video pages, playlists, galleries | No full flow | Quality choice, item selection, helper install and status |
| Site logins, debrid accounts | No | Secure management; secrets are never sent back to the page |
| Archives | Settings only | Extract, test, passwords |
| Import, export, statistics | No | Same formats as the desktop |
| Open, preview, open folder | No | Download to this device and safe preview from the server's folder |
| Columns, sorting, shortcuts, language | Partly | Column choice, saved layout, shortcuts |

**Exceptions, approved by the owner on 2026-12-30**, because they only concern a desktop window: tray icon, drop target, mini
mode, drawing engine, window system, interface font files, and starting with Windows. Shutdown
after downloads was already excluded. Everything else is in scope.

## 5. The new interface

**Direction:** a calm, dense, modern workspace, with the MDM download window as its signature.

- **List first.** Compact rows (about 36-40 px instead of about 80), so roughly twice as many
  downloads fit. Sortable, resizable, optional columns. Stays fast with thousands of entries.
- **One place per control.** Categories only in the sidebar, not also in a dropdown. Bulk actions
  appear when something is selected. Right-click and a "more" button offer every action.
- **Quieter sidebar.** Status, categories and queues only. The five "Manage" entries move into one
  **Settings** screen with sections and search.
- **One Add button** that recognises what is pasted or dropped: link, many links, magnet, torrent,
  video page or feed. Simple by default, with **More options** for everything else.
- **One icon style** for actions, keeping coloured file-type icons where they help recognition.
- **The download window stays**: title with percentage, status sheet, green bar, connection map,
  connection table, and the same tabs and buttons. Only spacing, text sharpness, dark mode and
  phone layout are refined.
- **Phone:** a card list, a bottom action bar and full-screen dialogs, with no sideways scrolling.
- Light, dark and system themes; keyboard use; screen-reader labels; right-to-left languages.
  All texts go through the existing translation system.

**The real page must look identical to the approved mock-up** (owner, 2026-12-30). The reference is
`mockup/index.html` and its pictures in `mockup/reference/`.

- Reuse the mock-up's markup, styles, sizes, colours and icons; don't redraw them.
- Take the same views at the same sizes with the same sample data, compare each with its reference
  picture, and correct every visible difference.
- Allowed differences: the demonstration note and Mock-up button are removed, placeholder settings
  become MDM's real ones, and the mock-up's known faults are fixed (the reason shown on failed
  phone cards, complete German and right-to-left texts, no zero counts while loading).
- Anything else that must differ is shown to the owner first.

**Technology:** keep plain HTML, CSS and JavaScript built into the program, with no framework or
build step. Split `app.js` into modules (API, state, list, download window, add, settings, one per
feature). Every operation stays an explicitly allowed, validated server request; the page never
sends raw commands.

## 6. Stages

Each stage ends with something usable, a review, and a stop for approval.

| Stage | Result | Relative cost |
|---|---|---|
| 0. Tools | Rust, CMake, LLVM and NASM available for building (missing on this PC), or builds on GitHub | Low |
| 1. Update | Webmister on 0.6.1 with the current page and qBittorrent API working | High |
| 2. Feature list | Checked list of every command and setting, with exceptions agreed | Low |
| 3. Design | Clickable mock-up of list, add, download window, settings and phone, to approve first | Medium |
| 4. New interface | New layout with everything the page can do today | High |
| 5. Everyday features | Full add options, torrent file choice, bulk actions, all server settings, file access | High |
| 6. Batch and feeds | Batch links, link grabber, RSS, import/export, statistics | High |
| 7. Media and accounts | Video, playlists, galleries, site logins, debrid, archives | High |
| 8. Release | Security review, full tests, README, new screenshots, `web-v0.6.x` | Medium |

Stages 2 and 3 can run beside stage 1, because they don't change the same files.

**Order set by the owner on 2026-12-30:**

1. Test the 0.6.1 update on the owner's PC.
2. Make the interface changes.
3. Test again on the PC.
4. Only then test the Docker image on the owner's local server, starting with a copy of its
   `config/` folder. The merged image has not been built or tested before that point.

### Live updates (approved 2026-12-30, before stage 4)

**Today:** the page asks for the whole list, waits 1.5 s after the answer and asks again; an open
download window reloads its details about every 5 s. The desktop shows bytes and % 4 times a
second and speeds twice a second.

**Design:** one WebSocket, `GET /api/v1/live`, on the existing server and port.

- **Access:** the same owner sign-in as the list. Capture-only devices are refused. The browser's
  `Origin` must be this server's own. The connection closes when its session ends, is signed out or
  is revoked. An open connection does not renew the idle deadline, as polling doesn't today.
- **Server to page:** a full list on connect, then only what changed: changed fields per download,
  removed ones, order, totals and free space. Changes are worked out against what that page was
  last sent, so a page never misses one.
- **Page to server:** only which download window is open and whether the tab is visible. Actions
  stay ordinary requests with their CSRF check.
- **Pace:** MDM's own clocks, bytes and % every 250 ms, speed and time left every 500 ms.
  Connections and torrent details are sent only for the open window.
- **Cost:** the app is asked once per tick for all pages. A slow page gets the latest state,
  never a growing backlog. The headless loop runs at this pace only while a visible page is
  connected and something is changing; otherwise as before.
- **Limits:** number of connections, message size, and a regular ping to find dead ones.
- **Page:** a separate `live.js`, reused by the new interface. Bars glide between updates unless
  reduced motion is set; numbers are never made up. It reconnects with growing pauses, falls back
  to today's asking when WebSocket is blocked, and catches up when the tab is shown again.

**Done means:** measured update rate and server load with none, one and several pages open; tests
for access, revoked sessions, slow pages, gaps, reconnecting and the fallback; the current page
uses it, and Sonarr/Radarr and the extension behave as before.

## 7. Done means

- Every row in the feature list is checked in a running server, or is an approved exception.
- Sonarr/Radarr, the browser extension and existing `config/` data still work after the update.
- Login, permissions, folder limits and secret handling are tested for each new operation.
- List, dialogs and download window are checked in light, dark, phone, German and Arabic.
- Nothing is pushed, released or run on live data without the owner's approval.
