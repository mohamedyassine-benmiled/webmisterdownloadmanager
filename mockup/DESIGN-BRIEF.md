# Webmister web UI: design brief

I opened all eight screenshots. I did not read `index.html` or `app.js`, so items marked **[check]** need server support confirmed. Contrast ratios are hand-calculated; re-measure them in the mock-up.

## 1. Design idea

The classic window supplies the materials for the whole app: its greys, white table, blue status text and green bar. The navy rail, blue-tinted greys and large rounded cards go, and every list row carries a small version of the window's square-edged green bar. Opening a download then feels like magnifying its row: the workspace is flat and borderless, and only the window keeps the framed title bar, raised tabs and sheet.

## 2. Tokens

These replace the workspace values in `app.css`. The window uses the same tokens, so the separate `--dialog-*` set can go.

| Role | Light | Dark | Used for |
|---|---|---|---|
| `--chrome` | `#F0F0F0` | `#252525` | Header, sidebar, window body |
| `--surface` | `#FFFFFF` | `#1B1B1B` | List, inputs, window title and table |
| `--sheet` | `#F8F8F8` | `#303030` | Status sheet, table header, menus |
| `--hover` | `#F5F5F5` | `#242424` | Row hover |
| `--selected` | `#DCE8F8` | `#26384F` | Selected row, current view |
| `--text` | `#171717` | `#F0F0F0` | Main text |
| `--muted` | `#525252` | `#B0B0B0` | Secondary text |
| `--line` | `#D9D9D9` | `#3F3F3F` | Row dividers |
| `--frame` | `#C8C8C8` | `#555555` | Window and tab frames |
| `--control-line` | `#858585` | `#8A8A8A` | Input and button borders |
| `--accent` | `#155CC4` | `#86B5FF` | Primary button, links, focus, "Downloading" |
| `--on-accent` | `#FFFFFF` | `#102443` | Text on accent |
| `--progress` | `#098609` | `#2EA52E` | Progress fill only |
| `--good` | `#167041` | `#79D9A5` | "Complete" text |
| `--bad` | `#B82735` | `#FFABB2` | Errors, destructive actions |
| `--warning` | `#86550D` | `#EFCA88` | Warnings |
| `--segment` | `#C4DAF5` | `#3E5F8A` | Connection map fill |
| `--segment-start` | `#DD7777` | `#E08585` | Connection start mark |

| Contrast pair | Light | Dark |
|---|---|---|
| Text on surface / chrome | 17.9 / 15.7 | 15.1 / 13.5 |
| Muted on surface / chrome | 7.8 / 6.9 | 7.9 / 7.1 |
| Text / muted on selected | 14.5 / 6.3 | 10.5 / 5.5 |
| Accent on surface | 6.3 | 8.3 |
| Text on accent button | 6.3 | 7.4 |
| Error on surface | 6.2 | 9.6 |
| Progress on sheet (needs 3) | 4.5 | 4.1 |

| Other tokens | Value |
|---|---|
| Font | `"Segoe UI", system-ui, -apple-system, "Noto Sans", "Noto Sans Arabic", sans-serif` |
| Sizes / line height | 12/16 window and metadata, 13/18 list and controls, 14/20 forms, 16/22 dialog titles, 20/26 settings titles |
| Weights | 400 and 600 only; `tabular-nums` on all figures |
| Spacing | 4, 8, 12, 16, 24, 32 |
| Radii | 2 bars and window buttons, 3 window and controls, 6 menus and dialogs |
| Shadows | Menu `0 4px 16px #0003`; dialog `0 16px 48px #0005`; none elsewhere |
| Focus | 2px `--accent`, 2px offset; inset inside rows |
| Motion | Menus and dialogs 120ms fade; progress width 400ms linear; none with reduced motion |

## 3. Main workspace

| Region | 1440px | 1024px |
|---|---|---|
| Header | 48 high | 48 high |
| Sidebar | 216 wide | 184 wide |
| List bar | 40 high | 40 high |
| Column header | 28 high | 28 high |
| Rows | 36 high | 36 high |

The first row starts at 116px, so a 900px-high view shows about 21 downloads. Only the list scrolls. Below 900px wide, the sidebar becomes a drawer.

**Header, from the start edge:** mark and "Webmister", primary **Add** button (32px), search (360px, or 240px at 1024), flexible space, speed button, free space, Tools, Settings, account menu. The account menu holds theme, language, shortcuts and sign out. At 1024, Tools and Settings are icon-only, and free space moves into the speed panel.

**Speed button:** download arrow and total in a fixed 96px width, so digits never shift the layout. Upload appears only when torrents are uploading. It opens a 280px panel with the global limit switch and value, free space, and a 60-second line drawn only from samples this page received. It is not announced live to screen readers.

**Sidebar:** three groups with 28px rows and counts at the end edge.
- Status: All, Downloading, Queued, Stopped, Finished, Error, Unfinished.
- Categories.
- Queues, with a small running mark.

One item is current at a time. Category and queue headings have an "Edit" button on hover and focus that opens the matching settings section.

**List bar:** view name and count, a segmented All / Web / Torrents filter, then **List** and **Columns** at the end.
- **List** holds Resume all, Stop all, Delete completed, Delete missing, Import and Export.
- In a queue view, Start queue or Stop queue also appears.

| Column | 1440 | 1024 |
|---|---|---|
| Checkbox | 36 | 36 |
| Icon and name | about 448, flexible | about 268, flexible |
| Status | 132 | 112 |
| Progress | 160 | 120 |
| Size | 88 | 80 |
| Speed | 96 | 88 |
| Time left | 80 | 72 |
| Added | 112 | hidden |
| Actions | 72 | 64 |

Optional columns are Category, Queue, Site, Folder, Description, Upload speed and Ratio **[check]**. Headers sort, resize by drag, and offer "Resize column" from the keyboard.

**Row anatomy:** everything sits on one line.
- 20px file icon, then the name. It is semibold only while downloading, so active rows stand out.
- Status is always a word. Errors show an icon and a short reason, with the full text in the window. The row never grows.
- An 8px bordered bar with the percentage beside it. Fill is green while running or complete, and `--muted` when stopped, queued or failed.
- For unknown size, show received bytes and no bar or percentage.
- One quick action: Pause, Resume, or Download to this device. Then "More".

**Selection:** a click on the row opens the window, as today. Checkbox, Ctrl-click and Shift-click select. Selection replaces the list bar in place, at the same height: "3 selected", Resume, Pause, Queue, Category, Move, Remove, More, Clear. Row quick actions hide meanwhile. Mixed selections name their effect, such as "Pause 2 of 3".

**Keyboard:** arrows move, Space selects, Enter opens, Shift+F10 opens the menu, Delete asks to remove, `/` focuses search, Ctrl+A selects the view.

**Right-click menu** (identical to More):
1. Open; Resume or Pause; Download again
2. Download to this device; Preview
3. Move or rename; Category; Queue; Replace link
4. Copy link or magnet; Verify checksum
5. Torrent: Recheck, Reannounce, Save .torrent. Archive: Test, Extract
6. Remove

Hide actions that don't fit the file type. Disable those that don't fit its state, and say why. Remove confirms first, with an unchecked "Also delete the file from the server".

**Search** filters name and address within the current view. With no match, it offers "Search all downloads".

**States**
- **Loading:** after 300ms, eight static placeholder rows.
- **Empty:** "No downloads yet. Paste a link, or drop a torrent file here." with Add.
- **Empty view:** "Nothing is queued."
- **Offline:** 32px strip under the header: "Can't reach the server. Showing the list from 14:32." with Try again. Speeds become "—" and actions are disabled.
- **Request failed:** keep the list and show what failed, why, and Retry.
- **Session expired:** sign-in dialog; clear drafts.

## 4. Add flow

Use one 640px dialog with a field that grows from one to eight lines, plus "Choose torrent file". Pasting outside an input, or dropping anywhere, opens it filled in.

Links, magnets and files are recognised instantly. Pages and feeds need a server check: show "Checking address…" and leave Add usable as a plain link. A "Treat as" menu corrects a wrong guess.

| Detected | Shown | Main button |
|---|---|---|
| Link | Name, size, resume support, once known | Add download |
| Many links | Checklist with name and size; invalid lines and duplicates marked | Add 12 downloads |
| Numbered pattern | From, to, digits, and first and last address | Add 50 downloads |
| Magnet | Name if present; "Getting file list…" | Add torrent |
| Torrent file | File tree with checkboxes, selected size, free space | Add torrent |
| Video page | Title, quality list; playlist items as a checklist | Add video |
| Gallery | Item checklist | Add 24 items |
| Feed | Title, recent entries, check interval | Follow feed |
| Ordinary page | "This is a web page" with Find links or Save page | Find links |

If a media helper is missing, say which one and link to its settings.

**Simple state:** address, detection result, category, folder, and Start (now, paused, or a queue).

**More options** expands in place: name, description, username and password, referrer, user agent, headers, connections, speed limit, checksum **[check each]**. Remember whether it was open, but never remember its secrets.

A duplicate link shows inline with "Open existing" and "Add a copy". Keep the existing-data consent step for torrents. Say "Added" only once the server confirms.

## 5. Download window

**Stays exactly:**
- 546px width, 32px title bar with mark, percentage and name.
- Raised square tabs joined to the bordered sheet, and the same field order.
- 16px green bar.
- Hide details at the start edge; Pause and Close at the end.
- Centred map caption, map strip with red start marks, plain connection table.

**Refined:**
- 11px text becomes 12px, with 18px sheet lines.
- Tabs are 24px and buttons 26px high. Table rows are 24px, with five visible.
- Round the title percentage down, so 59.5% reads 59% and never reaches 100% early.
- All inner controls use the window style. "Save torrent changes" currently does not.
- The backdrop is 32% black, keeping the list visible.

**By state:** Pause becomes Resume when stopped. Finished shows Download to this device. Errors wrap in full beside Status, with Replace link. Without connection data, the map area reads "No active connections".

**Dark:** use the token table. The bar stays green, and the map becomes slate blue with the same red marks.

**Torrent:** the lower tabs are Files, Peers, Trackers, General and Activity. Files is a checkbox tree with size, done and priority **[check]**. The sheet replaces Server with peers and ratio, where reported.

**Phone:** see section 8.

**Behaviour:** keep the shared modal contract in full: backdrop and Escape close, drag-out doesn't, drafts survive, secrets clear, focus returns, and late replies never overwrite edits. Browser Back also closes the window.

## 6. Settings

A full view under the same header. The sidebar becomes the section list, with "Back to downloads" on top, which restores scroll, filters and selection. Content is at most 760px wide: label and help at the start, control at the end.

| Group | Sections |
|---|---|
| Downloading | Downloads, Connection, Categories, Queues and scheduler, Torrents |
| Sources | Media helpers, Accounts, Feeds, Archives |
| Server | Security, Devices, Connected apps, Backup, About |

- **Search** covers labels and help in every section. Results are grouped by section, and choosing one scrolls to it and highlights it briefly.
- **Save:** a 52px bar appears after an edit: "3 unsaved changes", Discard, Save changes. Drafts are kept per section, marked by a dot. Errors sit beside their field.
- **Lists** (categories, queues, accounts, devices) open an editor in place with its own Save. Queues get drag handles plus Move up and Move down.
- **Limits** put the checkbox, value and unit on one line.
- **Secrets** show "Saved" with Replace and Remove, never the value.
- **Theme** applies at once, for this browser. Revoking a device confirms first.

## 7. Other features

| Feature | Location |
|---|---|
| Batch links | Add |
| Link grabber | Tools, and "Find links" in Add. Address and depth, then a filterable checklist |
| Feeds | Tools. Feeds at the start (280px), entries and rules at the end, with match preview and history. Defaults stay in Settings |
| Statistics | Tools. Only totals and periods the server records, as tables with simple bars |
| Server files | Tools. Allowed download folders only, with preview and Download to this device **[check]** |

Tools views replace the list area; the sidebar stays.

## 8. Phone, 390px

- **Top bar, 48px:** current view name (opens a full-height view list), total speed, search.
- **Filter row, 40px:** All / Web / Torrents, then the List menu, which includes Sort and Select.
- **Cards, 68px:** 24px icon, one-line name, 4px bar, then "59% of 3.73 GB" and speed or status. One 44px action button. About ten fit on an 844px screen.
- **Tap** opens the window; long press selects. Select in the List menu does the same without a long press.
- **Bottom bar, 56px plus safe area:** Downloads, Add, Tools, Settings. During selection it becomes Resume, Pause, Remove, More.
- **Menus** are bottom sheets with 44px rows; submenus replace the sheet's content.
- **Add** is full screen, with its main button fixed at the bottom.
- **Download window** is full screen with a 48px title bar. Tabs wrap into a fixed two-column grid, 40px each, and never scroll or reorder. Details start hidden. The three buttons are 44px high and fixed at the bottom. The connection table keeps its three columns, and Info wraps.
- Inputs use 16px text to prevent zooming on iPhones.

## 9. Icons

Use one outline set: 20px grid, 1.6px stroke, round joins, `currentColor`, in one local SVG sprite. Draw them, or vendor an openly licensed general set with its licence recorded.

**Needed:** add, search, settings, tools, account, menu, more, close, back, chevron, pause, resume, stop, remove, download to device, preview, folder, move, edit, copy, link, magnet, queue, schedule, category, columns, sort, filter, feed, statistics, lock, device, key, archive, checksum, refresh, warning, error, complete, offline, download arrow, upload arrow.

**Colour means file kind, and nothing else.** Coloured icons appear in rows, cards, file trees and sidebar categories. They are flat tiles with a white glyph:

| Kind | Colour | Kind | Colour |
|---|---|---|---|
| Archive | `#A85A17` | Program | `#4B6B7C` |
| Video | `#7A4FC2` | Image | `#1B7D65` |
| Music | `#B83A77` | Disc image | `#5B6470` |
| Document | `#2F6FCB` | Other | `#707070` |

This departs from `DESIGN.md`, which requires the Aero artwork. Its glossy style is a main reason the page looks dated. Mirror directional icons in right-to-left, but not Resume or the checkmark.

## 10. Build list

1. Workspace at 1440, light and dark, with all row states
2. Download window: running, stopped, error, finished; light and dark
3. Phone list, selection, view list and download window
4. Add: link, many links, torrent file, video page, More options
5. Selection bar and right-click menu
6. Torrent window with Files, Peers and Trackers
7. Settings: Connection, Queues and scheduler, search results, unsaved changes
8. Workspace at 1024, in German and in Arabic
9. Empty, loading, offline and expired session
10. Feeds, link grabber, statistics, server files

Label sample data as demonstration data.

**Most likely to be built wrong**
1. **Rows that grow.** Errors, long names and German labels must not change the 36px height.
2. **Long names.** Keep the ending visible by splitting the name into a shrinking part and a fixed tail with the extension. Isolate text direction, and use plain end truncation for names containing right-to-left text.
3. **A list that moves under the pointer.** Hold the order while the pointer or focus is inside, and update cells in place so focus, selection and open menus survive polling.
4. **A modernised download window.** No large radii, pill tabs, accent-blue bar or extra padding.
5. **Progress direction.** In right-to-left, the row bar, main bar and connection map must all fill from the right. Position segments with `inset-inline-start`.

**To confirm:** the **[check]** items, and whether the owner accepts replacing the Aero icons. Build the mock-up with the new icons so the owner can judge them.
