# Webmister feature list: desktop MDM 0.6.1 against the Web UI

Written 2026-12-30. Desktop: upstream `d891c222` (0.6.1). Web: fork `b073b0ed` (based on 0.5.2).
Stage 2 of [webui-rework-plan.md](webui-rework-plan.md).

**How sure is this?** Made by reading code, not by running features. "Yes" means the page has a
control and the server has the operation; it does not mean tested. Each row still needs a test in a
running server before it counts as done.

**Status:** Yes · Partly · No. **Stage** is where the plan adds the missing part.

## 1. Commands

| Desktop commands | Web | What is missing | Stage |
|---|---|---|---|
| AddUrl, AddMagnet, OpenTorrentFile | Partly | Name, folder, description, login, request options, torrent file choice before starting | 5 |
| Stop, Resume, Remove, RemoveWithFiles, DeleteCompleted | Yes | | 4 |
| StopAll, ResumeAll, DeleteMissing, Redownload | No | Today only by selecting rows; the last two not at all | 5 |
| StartQueue, StopQueue, NewQueue, DeleteQueue | Yes | | 4 |
| EditQueue, ScheduleQueue, Scheduler | Partly | See dialogs below | 5 |
| AddToQueue, RemoveFromQueue | Partly | Only in the queue editor, not from the list | 5 |
| AddCategory, DeleteCategory, CategoryProps | Partly | Built-in categories; limiting a category to certain sites | 5 |
| MoveRename, VerifyChecksum, RefreshAddress | Yes | Moving several files at once | 5 |
| Properties | Partly | Referrer, login, debrid route, connection settings | 5 |
| LimiterOn, LimiterOff, LimiterSettings | Partly | In settings today; needs quick access from the header | 4 |
| Open, OpenWith, OpenFolder, Browse, DoubleClickOpen, Preview | No | Web version: download to this device, safe preview, server file view | 5 |
| Export, ExportClipboard, Import, ImportClipboard | No | All | 6 |
| ExportList, ImportList, ExportUnfinished, ImportUnfinished | No | All | 6 |
| Batch, BatchClipboard, LinkGrabber | No | All | 6 |
| RssFeeds, Statistics | No | All | 6 |
| VideoPage (also playlists and galleries) | No | All | 7 |
| Extract, TestArchive | No | Only automatic extraction settings exist | 7 |
| TorrentRecheck, TorrentReannounce, TorrentInOrder, TorrentEndsFirst, TorrentAddTrackers, TorrentFiles, TorrentWindow | Yes | | 4 |
| TorrentShareLimits | Partly | Reachable through the qBittorrent API only | 5 |
| TorrentSettings | Partly | 14 settings exist, 19 missing | 5 |
| TorrentCopyMagnet, TorrentSaveFile | No | All | 5 |
| Options | Partly | See settings below | 5 |
| Find, FindNext, Arrange, ClearFilters | Partly | Column sorting; clearing filters | 4 |
| SelectAll, ShowAll | Yes | | 4 |
| ToggleColumn, ColumnsDialog, ResetColumns | No | Column choice and saved layout | 4 |
| ToggleCategories, TogglePreview | Partly | Hiding the sidebar; no preview pane | 4 |
| ToggleDarkMode, ToggleAlwaysDark | Yes | Light, dark and system | 4 |
| Language, ChooseLanguage, LayoutDirection | Partly | Follows the browser, including right to left; no choice | 4 |
| Shortcuts, HelpPage, About, ReportProblem | No | Shortcut list, help and version | 4 |
| CheckUpdates | No | Show that a new Webmister release exists; never self-update a container | 8 |
| SendTo, SendToDevices | No | Decide after the update: new in 0.6.1 | open |
| Exit | No | Stopping the server from the page locks the owner out | open |

**Left out, approved by the owner:** ToggleTrayIcon, ToggleDropTarget, ToggleMiniMode, DrawWith,
DrawSoftware, SoftwareRenderer, InterfaceFontFile.

**Suggested to leave out too, not yet approved:** Window, ShowMain, WindowSystem, InterfaceFont,
InterfaceFontSystem, InterfaceTextSize, InterfaceSize, SmoothText (the browser does these), Theme,
OpenThemesFolder, AddThemeFile, ToggleToolbar, ToolbarSmall, ToolbarText, CustomizeToolbar (desktop
artwork and toolbar), ShareFile (Android only), TellFriend, Support.

`None` is an empty placeholder.

## 2. Options missing inside existing dialogs

| Dialog | Missing on the web |
|---|---|
| Add | Login, folder and name, description, size check before adding, "the page's files instead of the page" |
| Queues and scheduler | Total download limit in a period. Desktop completion actions (open a file, hang up, exit, wake) need a decision; shutdown is excluded |
| Categories | Sites a category takes files from |
| Batch | Number and letter patterns, digits, login, shared folder, preview |
| Link grabber | Depth, file types, hide pages and images, per-link check, packages |
| Import and export | Links with their details; whole-list backup with a summary before importing |
| Statistics | Today, 7 days, 30 days, year, all time; top sites; files, bytes, speed; reset |

## 3. Settings: 222 in MDM 0.6.1

| Group | Count |
|---|---|
| On the web today | 50 |
| Useful on a server, missing | 76 |
| Desktop window or session only | 70 |
| Internal state, not settings | 18 |
| Needs a decision | 8 |

**The 76 missing**

| Section | Settings |
|---|---|
| Connection (5) | global_only_active, retry_failed, conn_exceptions, site_rules, allowed_certs |
| Downloads and folders (10) | delete_unfinished_files, delete_for_good, only_add_to_queue, start_immediately, one_folder, change_folder_on_last, category_dirs, category_change_folder, custom_categories, builtin_categories |
| Privacy (2) | keep_private_downloads, stats_record |
| Browser capture (3) | excluded_addresses, cnl_on, cnl_sites |
| Proxy and DNS (5) | proxy_script, proxy_pass, proxy_kind, proxy_remote_dns, dns_nextdns_id |
| Accounts (4) | site_logins, debrid_accounts, debrid_on, debrid_torrents |
| Archives (4) | archive_passwords, seven_zip_path, test_archives, test_archives_gb |
| Link grabber (5) | grabber_check, grabber_hide_pages, add_url_page_files, grabber_depth, grabber_types |
| Remote (3) | remote_on, remote_port, remote_listen |
| aria2 API (5) | aria2_on, aria2_port, aria2_token, aria2_network, aria2_pages |
| Torrents (19) | torrent_upload_auto, torrent_save_file, torrent_no_magnets, torrent_utp, torrent_blocklist, torrent_public_trackers, torrent_public_trackers_url, torrent_extra_trackers, torrent_watch_dir, torrent_watch_quiet, torrent_watch_save, torrent_watch_later, torrent_watch_after, torrent_banned, torrent_excluded, torrent_create_folder, torrent_stop_seeds_on, torrent_stop_seeds, torrent_encryption |
| Video (11) | video_subs, video_chapters, video_split_chapters, video_cover, video_container, playlist_name_template, video_sound_language, video_cookies, video_cookies_profile, video_cookies_file, ytdlp_config |

**Needs a decision (8):** limits_warn, language, exit_when_all_done, proxy_from_browser,
automation_api, torrent_metered_pause, update_check, extract_in_place.

### Settings that need protection

- **Password asked again:** `ytdlp_config`, `seven_zip_path`, `proxy_script` (affect programs or
  scripts the server runs), `video_cookies*` (reads browser cookies), `delete_for_good`, and
  everything that opens a port: `aria2_*`, `remote_*`, `cnl_on`, `automation_api`.
- **Folders limited to places the server allows:** `category_dirs`, `torrent_watch_dir`,
  `torrent_watch_save`, `torrent_blocklist`, `video_cookies_file`.
- **Never sent back to the page:** `proxy_pass`, `archive_passwords`, `site_logins`, debrid
  secrets, `aria2_token`, and proxy passwords in `site_rules`. Show only "saved" or "not set".
- The aria2 API and Click'n'Load stay **off** by default.
- Without a system keychain, as in Docker, MDM keeps these secrets in its settings file in the
  owner-only data folder. The page must say so.

## 4. Content features: how much can be reused

| Feature | Logic outside the desktop window | Work for the web |
|---|---|---|
| RSS | Feeds, rules, episodes and preview; refreshed by the main app code | Medium: screens and operations |
| Video | Lookup, quality choice and adding; 0.6.1's API can do it without a window | Medium |
| Playlists, galleries | Listing, naming and jobs | Medium: live progress |
| Helper programs | Install and version checks | Medium: status and safe install |
| Archives | Extract and test are a separate crate | Medium: password prompt |
| Torrents | File lists, trackers and limits | Small to medium |
| Site logins, debrid | Services yes; sign-in partly tied to the window | Large |

## 5. To test during the update

- All 50 web settings still exist in 0.6.1. "No proxy" changed meaning (#2730) and old settings are
  converted once: check that the server's current choice survives.
- `duplicate_action` 0 and 1 are described the same way on the web; compare with 0.6.1.
- Confirm RSS refresh and archive jobs run in headless mode.
