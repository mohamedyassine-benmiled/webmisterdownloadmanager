/* Shared helpers, state, formatting and translations. */
(function () {
  "use strict";
  var W = window.WM = window.WM || {};
  var MB = W.units.MB, KB = W.units.KB, GB = W.units.GB;

  W.state = {
    view: { type: "status", id: "all" },
    page: "list",              // list | settings | tool
    tool: "feeds",
    source: "all",
    search: "",
    sort: { key: "added", dir: -1 },
    selected: {},              // id -> true
    anchor: null,
    active: null,              // row with the roving tab stop
    selecting: false,          // phone selection mode
    offline: false,
    mock: "normal",            // normal | loading | empty | offline | expired | failed
    lang: "en",
    theme: "system",
    frozen: false,
    globalLimit: { on: false, value: 2048 },
    speedSamples: [],
    columns: { category: false, queue: false, site: false, folder: false, description: false, status: true, progress: true, size: true, speed: true, up: false, ratio: false, eta: true, added: true },
    widths: {}
  };

  /* ---------- storage (may be blocked on file://) ---------- */
  W.store = {
    get: function (k) { try { return window.localStorage.getItem("wm-mock-" + k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem("wm-mock-" + k, v); } catch (e) { /* private mode */ } }
  };

  /* ---------- DOM ---------- */
  W.$ = function (sel, root) { return (root || document).querySelector(sel); };
  W.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* el("div", {class, text, attr...}, children...) — data only ever goes in through textContent. */
  W.el = function (tag, props) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (k) {
        var v = props[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") node.className = v;
        else if (k === "text") node.textContent = v;
        else if (k.slice(0, 2) === "on") node.addEventListener(k.slice(2), v);
        else if (k === "value") node.value = v;
        else if (k === "checked" || k === "disabled" || k === "hidden" || k === "selected") node[k] = !!v;
        else node.setAttribute(k, v === true ? "" : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) W.append(node, arguments[i]);
    return node;
  };
  W.append = function (node, child) {
    if (child === null || child === undefined || child === false) return node;
    if (Array.isArray(child)) child.forEach(function (c) { W.append(node, c); });
    else node.appendChild(typeof child === "object" ? child : document.createTextNode(String(child)));
    return node;
  };
  W.clear = function (node) { while (node.firstChild) node.removeChild(node.firstChild); return node; };
  W.icon = function (name, cls) {
    var ns = "http://www.w3.org/2000/svg";
    var svg = document.createElementNS(ns, "svg");
    svg.setAttribute("class", "ic" + (cls ? " " + cls : ""));
    svg.setAttribute("aria-hidden", "true");
    var use = document.createElementNS(ns, "use");
    use.setAttribute("href", "#" + (name.charAt(1) === "-" ? name : "i-" + name));
    svg.appendChild(use);
    return svg;
  };
  W.setText = function (node, text) { if (node && node.textContent !== text) node.textContent = text; };
  W.iconBtn = function (name, label, onclick) {
    return W.el("button", { type: "button", class: "icon-btn", "aria-label": label, title: label, onclick: onclick }, W.icon(name, "ic-16"));
  };

  /* ---------- formatting ---------- */
  function trim(n, d) { return String(parseFloat(n.toFixed(d))); }
  W.fmtSize = function (b) {
    if (b >= GB) return (b / GB).toFixed(2) + " GB";
    if (b >= MB) return trim(b / MB, 1) + " MB";
    if (b >= KB) return trim(b / KB, 0) + " KB";
    return Math.round(b) + " B";
  };
  W.fmtSpeed = function (b) {
    if (!b) return "—";
    if (b >= MB) return (b / MB).toFixed(1) + " MB/s";
    return Math.round(b / KB) + " KB/s";
  };
  W.fmtEta = function (sec) {
    if (sec === null || !isFinite(sec)) return "—";
    sec = Math.max(0, Math.round(sec));
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    function p(n) { return (n < 10 ? "0" : "") + n; }
    return (h ? h + ":" : "") + p(m) + ":" + p(s);
  };
  W.fmtDate = function (t) {
    var d = new Date(t), today = new Date(2026, 11, 30);
    var time = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    var loc = W.state.lang === "de" ? "de-DE" : "en-GB";
    if (d.toDateString() === today.toDateString()) return W.t("today") + " " + time;
    return d.toLocaleDateString(loc, { day: "numeric", month: "short" });
  };

  /* ---------- item facts ---------- */
  W.item = function (id) { return W.items.filter(function (i) { return i.id === id; })[0] || null; };
  W.pct = function (it) { return it.size ? Math.min(100, it.done / it.size * 100) : null; };
  W.pctText = function (it) {
    var p = W.pct(it);
    return p === null ? "" : Math.floor(p + 1e-6) + "%";   // never reads 100% early
  };
  W.eta = function (it) { return it.state === "downloading" && it.size && it.speed ? (it.size - it.done) / it.speed : null; };
  W.kindOf = function (it) {
    var n = it.name.toLowerCase();
    if (/\.(zip|7z|rar|gz|xz|tar|bz2)$/.test(n)) return "archive";
    if (/\.(mp4|mkv|webm|avi|mov)$/.test(n)) return "video";
    if (/\.(mp3|flac|ogg|wav|m4a)$/.test(n)) return "music";
    if (/\.(pdf|txt|csv|md|epub|sql|tmx|sha256)$/.test(n)) return "document";
    if (/\.(exe|msi|deb|rpm|appimage|apk)$/.test(n)) return "program";
    if (/\.(png|jpe?g|gif|tiff?|webp)$/.test(n)) return "image";
    if (/\.(iso|img|qcow2)$/.test(n)) return "disc";
    if (it.folderItem) return it.category === "video" ? "video" : "other";
    return "other";
  };
  W.tile = function (kind, small) {
    return W.el("span", { class: "ft ft-" + kind + (small ? " ft-sm" : "") }, W.icon("g-" + kind));
  };
  W.statusKey = function (it) { return it.state === "finished" && it.seeding ? "seeding" : it.state; };
  W.statusWord = function (it) {
    var map = { downloading: "downloading", queued: "queued", stopped: "stopped", finished: "finished", error: "error", seeding: "seeding" };
    return W.t("st_" + map[W.statusKey(it)]);
  };
  W.site = function (it) {
    var m = /^[a-z]+:\/\/([^/?]+)/i.exec(it.url);
    return m ? m[1] : "—";
  };
  W.hasRtl = function (s) { return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s); };

  /* Name split into a shrinking head and a fixed tail; right-to-left names use plain end truncation. */
  W.nameNode = function (name) {
    var box = W.el("span", { class: "name" });
    W.setName(box, name);
    return box;
  };
  W.setName = function (box, name) {
    if (box.getAttribute("data-name") === name) return;
    box.setAttribute("data-name", name);
    box.title = name;
    W.clear(box);
    if (W.hasRtl(name)) {
      box.classList.add("rtl-name");
      box.setAttribute("dir", "auto");
      box.textContent = name;
      return;
    }
    box.classList.remove("rtl-name");
    box.setAttribute("dir", "ltr");
    var ext = /(\.tar)?\.[A-Za-z0-9]{1,8}$/.exec(name);
    var extLen = ext ? ext[0].length : 0;
    var cut = Math.max(0, name.length - extLen - 6);
    if (name.length < 24) cut = name.length;
    box.appendChild(W.el("span", { class: "head", text: name.slice(0, cut) }));
    if (cut < name.length) box.appendChild(W.el("span", { class: "tail", text: name.slice(cut) }));
  };

  /* ---------- translations: main workspace (and window labels) ---------- */
  var en = {
    add: "Add", tools: "Tools", settings: "Settings", account: "Account", list: "List", columns: "Columns",
    searchPlaceholder: "Search name or address", searchLabel: "Search downloads",
    all: "All", web: "Web", torrents: "Torrents",
    status: "Status", categories: "Categories", queues: "Queues", edit: "Edit",
    v_all: "All downloads", v_downloading: "Downloading", v_queued: "Queued", v_stopped: "Stopped", v_finished: "Finished", v_error: "Error", v_unfinished: "Unfinished",
    side_all: "All",
    st_downloading: "Downloading", st_queued: "Queued", st_stopped: "Stopped", st_finished: "Finished", st_error: "Error", st_seeding: "Seeding",
    c_name: "Name", c_status: "Status", c_progress: "Progress", c_size: "Size", c_speed: "Speed", c_eta: "Time left", c_added: "Added", c_category: "Category", c_queue: "Queue", c_site: "Site", c_folder: "Folder", c_description: "Description", c_up: "Upload speed", c_ratio: "Ratio", c_actions: "Actions",
    today: "Today", free: "free", unknown: "Unknown",
    selected: "selected", resume: "Resume", pause: "Pause", queue: "Queue", category: "Category", move: "Move", remove: "Remove", more: "More", clear: "Clear", selectAll: "All",
    of: "of",
    resumeAll: "Resume all", stopAll: "Stop all", deleteCompleted: "Delete completed", deleteMissing: "Delete missing", import: "Import", export: "Export", sortBy: "Sort by", select: "Select",
    startQueue: "Start queue", stopQueue: "Stop queue",
    open: "Open", again: "Download again", toDevice: "Download to this device", preview: "Preview", moveRename: "Move or rename", replaceLink: "Replace link", copyLink: "Copy link", copyMagnet: "Copy magnet", verify: "Verify checksum", recheck: "Recheck", reannounce: "Reannounce", saveTorrent: "Save .torrent", test: "Test", extract: "Extract",
    empty: "No downloads yet. Paste a link, or drop a torrent file here.",
    emptyView_downloading: "Nothing is downloading.", emptyView_queued: "Nothing is queued.", emptyView_stopped: "Nothing is stopped.", emptyView_finished: "Nothing has finished yet.", emptyView_error: "No errors.", emptyView_other: "Nothing in this view.",
    noMatch: "No download here matches that search.", searchAll: "Search all downloads",
    offline: "Can't reach the server. Showing the list from 14:32.", tryAgain: "Try again",
    downloads: "Downloads", back: "Back to downloads",
    w_status: "Download status", w_limiter: "Speed Limiter", w_properties: "Properties", w_filetools: "File tools",
    w_connections: "Connections", w_activity: "Activity", w_files: "Files", w_peers: "Peers", w_trackers: "Trackers", w_general: "General",
    f_status: "Status", f_size: "File size", f_downloaded: "Downloaded", f_rate: "Transfer rate", f_left: "Time left", f_resume: "Resume capability", f_server: "Server", f_peers: "Peers", f_ratio: "Ratio",
    yes: "Yes", no: "No", hideDetails: "Hide details", showDetails: "Show details", close: "Close",
    mapCaption: "Start positions and download progress by connections", noConn: "No active connections",
    receiving: "Receiving data...", done_: "Done", info: "Info"
  };
  var de = {
    add: "Hinzufügen", tools: "Werkzeuge", settings: "Einstellungen", account: "Konto", list: "Liste", columns: "Spalten",
    searchPlaceholder: "Name oder Adresse suchen", searchLabel: "Downloads durchsuchen",
    all: "Alle", web: "Web", torrents: "Torrents",
    status: "Status", categories: "Kategorien", queues: "Warteschlangen", edit: "Bearbeiten",
    v_all: "Alle Downloads", v_downloading: "Wird heruntergeladen", v_queued: "In Warteschlange", v_stopped: "Angehalten", v_finished: "Abgeschlossen", v_error: "Fehlerhaft", v_unfinished: "Nicht abgeschlossen",
    side_all: "Alle",
    st_downloading: "Lädt herunter", st_queued: "Eingereiht", st_stopped: "Angehalten", st_finished: "Abgeschlossen", st_error: "Fehler", st_seeding: "Wird verteilt",
    c_name: "Name", c_status: "Status", c_progress: "Fortschritt", c_size: "Größe", c_speed: "Tempo", "Link expired": "Link abgelaufen", "Disk full": "Speicher voll", "Connection lost": "Abgebrochen", c_eta: "Restzeit", c_added: "Hinzugefügt", c_category: "Kategorie", c_queue: "Warteschlange", c_site: "Website", c_folder: "Ordner", c_description: "Beschreibung", c_up: "Upload-Rate", c_ratio: "Verhältnis", c_actions: "Aktionen",
    today: "Heute", free: "frei", unknown: "Unbekannt",
    selected: "ausgewählt", resume: "Fortsetzen", pause: "Anhalten", queue: "Warteschlange", category: "Kategorie", move: "Verschieben", remove: "Entfernen", more: "Mehr", clear: "Aufheben", selectAll: "Alle",
    of: "von",
    resumeAll: "Alle fortsetzen", stopAll: "Alle anhalten", deleteCompleted: "Abgeschlossene löschen", deleteMissing: "Fehlende löschen", import: "Importieren", export: "Exportieren", sortBy: "Sortieren nach", select: "Auswählen",
    startQueue: "Warteschlange starten", stopQueue: "Warteschlange anhalten",
    open: "Öffnen", again: "Erneut herunterladen", toDevice: "Auf dieses Gerät laden", preview: "Vorschau", moveRename: "Verschieben oder umbenennen", replaceLink: "Adresse ersetzen", copyLink: "Adresse kopieren", copyMagnet: "Magnet-Link kopieren", verify: "Prüfsumme prüfen", recheck: "Erneut prüfen", reannounce: "Neu anmelden", saveTorrent: ".torrent speichern", test: "Testen", extract: "Entpacken",
    empty: "Noch keine Downloads. Füge eine Adresse ein oder ziehe eine Torrent-Datei hierher.",
    emptyView_downloading: "Nichts wird heruntergeladen.", emptyView_queued: "Nichts ist eingereiht.", emptyView_stopped: "Nichts ist angehalten.", emptyView_finished: "Noch nichts abgeschlossen.", emptyView_error: "Keine Fehler.", emptyView_other: "In dieser Ansicht ist nichts.",
    noMatch: "Kein Download hier passt zur Suche.", searchAll: "Alle Downloads durchsuchen",
    offline: "Server nicht erreichbar. Liste von 14:32 wird angezeigt.", tryAgain: "Erneut versuchen",
    downloads: "Downloads", back: "Zurück zu den Downloads",
    w_status: "Downloadstatus", w_limiter: "Geschwindigkeitsbegrenzung", w_properties: "Eigenschaften", w_filetools: "Dateiwerkzeuge",
    w_connections: "Verbindungen", w_activity: "Verlauf", w_files: "Dateien", w_peers: "Peers", w_trackers: "Tracker", w_general: "Allgemein",
    f_status: "Status", f_size: "Dateigröße", f_downloaded: "Heruntergeladen", f_rate: "Übertragungsrate", f_left: "Restzeit", f_resume: "Fortsetzbar", f_server: "Server", f_peers: "Peers", f_ratio: "Verhältnis",
    yes: "Ja", no: "Nein", hideDetails: "Details ausblenden", showDetails: "Details anzeigen", close: "Schließen",
    mapCaption: "Startpositionen und Fortschritt der Verbindungen", noConn: "Keine aktiven Verbindungen",
    receiving: "Empfange Daten...", done_: "Fertig", info: "Info"
  };
  W.t = function (key) {
    var d = W.state.lang === "de" ? de : en;
    return d[key] !== undefined ? d[key] : (en[key] !== undefined ? en[key] : key);
  };
  W.applyStaticText = function () {
    W.$$("[data-t]").forEach(function (n) { n.textContent = W.t(n.getAttribute("data-t")); });
    W.$$("[data-t-placeholder]").forEach(function (n) { n.placeholder = W.t(n.getAttribute("data-t-placeholder")); });
    W.$$("[data-t-label]").forEach(function (n) { n.setAttribute("aria-label", W.t(n.getAttribute("data-t-label"))); });
    W.$$("[data-t-title]").forEach(function (n) { n.title = W.t(n.getAttribute("data-t-title")); });
    document.documentElement.lang = W.state.lang;
  };

  W.toast = function (text) {
    var host = W.$("#toasts");
    // A modal dialog sits in the top layer, so put the message inside the topmost one.
    var open = W.$$("dialog[open]:not(.menu)");
    var t = W.el("div", { class: "toast", text: text });
    if (open.length) {
      var box = W.el("div", { class: "toasts", role: "status" }, t);
      open[open.length - 1].appendChild(box);
      setTimeout(function () { box.remove(); }, 2600);
    } else {
      host.appendChild(t);
      setTimeout(function () { t.remove(); }, 2600);
    }
  };
  W.notBuilt = function () { W.toast("Not part of this mock-up"); };
  W.isPhone = function () { return window.matchMedia("(max-width: 640px)").matches; };
})();
