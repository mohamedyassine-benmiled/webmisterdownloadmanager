/* Settings: full view. Drafts are kept per section; nothing is saved until "Save changes". */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state;

  function toggle(id, label, def, help, extra) { return Object.assign({ id: id, type: "toggle", label: label, def: def, help: help }, extra || {}); }
  function num(id, label, def, min, max, unit, help) { return { id: id, type: "number", label: label, def: String(def), min: min, max: max, unit: unit, help: help }; }
  function text(id, label, def, help, extra) { return Object.assign({ id: id, type: "text", label: label, def: def, help: help }, extra || {}); }
  function select(id, label, options, def, help) { return { id: id, type: "select", label: label, options: options, def: def || options[0], help: help }; }
  function limit(id, label, value, unit, help) { return { id: id, type: "limit", label: label, def: { on: false, value: String(value) }, unit: unit, help: help }; }
  function secret(id, label, saved, help) { return { id: id, type: "secret", label: label, def: saved ? "keep" : "none", help: help }; }
  function button(id, label, action, help) { return { id: id, type: "button", label: label, action: action, help: help }; }
  function list(id, label, help) { return { id: id, type: "list", label: label, help: help }; }
  function group(title, rows) { return { title: title, rows: rows }; }

  var SECTIONS = [
    { id: "downloads", area: "Downloading", name: "Downloads", intro: "Where files go and what happens when they finish.", groups: [
      group("This browser", [{ id: "theme", type: "theme", label: "Theme", help: "Applies at once, for this browser only." }]),
      group("Saving", [text("folder", "Default download folder", "/downloads", "A folder on the server."),
        select("exists", "If the file already exists", ["Add a number to the name", "Replace it", "Ask"]),
        toggle("partfiles", "Add .part to unfinished files", true),
        toggle("keepdate", "Keep the server's file date", false)]),
      group("When a download finishes", [toggle("verify", "Verify the checksum when one is given", true),
        toggle("extract", "Extract archives", false, "Settings for this are under Archives.")])] },
    { id: "connection", area: "Downloading", name: "Connection", intro: "How the server connects when it downloads.", groups: [
      group("Connections", [num("maxconn", "Maximum connections per download", 8, 1, 128, "", "1 to 32, or up to 128 when allowed below."),
        toggle("over32", "Allow more than 32 connections", false, "Many servers block clients that open too many."),
        num("active", "Downloads at the same time", 4, 1, 50, ""),
        num("retries", "Retries after a failed connection", 10, 0, 1000, ""),
        num("timeout", "Connection timeout", 30, 5, 600, "seconds")]),
      group("Speed limits", [limit("globallimit", "Limit the total speed", 2048, "KB/s", "Shared by every download."),
        limit("perlimit", "Limit each download", 1024, "KB/s"),
        toggle("limitstart", "Turn the speed limiter on at startup", false)]),
      group("Requests", [text("agent", "User agent", "", "Leave empty to use the default.", { placeholder: "Webmister/1.0" }),
        toggle("pasv", "Use passive FTP", true, "Needed behind most routers.")]),
      group("Proxy", [select("proxy", "Proxy", ["None", "HTTP", "SOCKS5"]),
        text("proxyhost", "Proxy address", "", "Host name and port.", { placeholder: "proxy.example.test:8080" }),
        text("proxyuser", "Proxy username", ""),
        secret("proxypass", "Proxy password", true)])] },
    { id: "categories", area: "Downloading", name: "Categories", intro: "Each category sorts files by extension into its own folder.", groups: [
      group("Categories", [list("categories", "Categories", "Names, file extensions and destination folders.")])] },
    { id: "queues", area: "Downloading", name: "Queues and scheduler", intro: "Scheduler time zone: Etc/UTC. Times use the server clock.", groups: [
      group("Queues", [list("queues", "Queues", "Order, schedule, concurrent downloads and membership.")])] },
    { id: "torrents", area: "Downloading", name: "Torrents", intro: "Peer connections and seeding.", groups: [
      group("Network", [num("port", "Listening port", 6881, 1024, 65535, ""), toggle("dht", "Find peers with DHT", true), toggle("encrypt", "Require encrypted connections", false)]),
      group("Seeding", [limit("ratio", "Stop seeding at a ratio of", 2, ""), limit("uplimit", "Limit upload speed", 512, "KB/s")])] },
    { id: "media", area: "Sources", name: "Media helpers", intro: "Outside programs that read video and gallery pages.", groups: [
      group("Helpers", [text("vhelper", "Video extractor", "/usr/local/bin/video-helper", "Found, version 2026.12."),
        text("ghelper", "Gallery extractor", "", "Not set up. Gallery pages can't be read.", { placeholder: "Path on the server" }),
        button("check", "Check helpers", "Check now")])] },
    { id: "accounts", area: "Sources", name: "Accounts", intro: "Sign-ins the server uses for particular sites.", groups: [
      group("Site accounts", [list("accounts", "Site accounts", "Username and password for each site.")])] },
    { id: "feeds", area: "Sources", name: "Feeds", intro: "Defaults for new feeds. Feeds themselves are under Tools.", groups: [
      group("Defaults", [select("feedevery", "Check new feeds", ["Every hour", "Every 6 hours", "Every day"]), toggle("feedauto", "Download matching entries automatically", false), num("feedkeep", "History entries to keep", 200, 10, 5000, "")])] },
    { id: "archives", area: "Sources", name: "Archives", intro: "Testing and extracting archives.", groups: [
      group("Extraction", [select("exto", "Extract to", ["A folder named after the archive", "The same folder", "A fixed folder"]), toggle("exdelete", "Delete the archive after extracting", false), secret("expass", "Default archive password", false)])] },
    { id: "security", area: "Server", name: "Security", intro: "Who can use this web interface.", groups: [
      group("Sign-in", [text("username", "Username", "owner"), secret("password", "Password", true),
        toggle("localbypass", "Skip sign-in for clients on this machine", false, "Other local users and programs will also be trusted. Reverse-proxy traffic is not direct local traffic.")]),
      group("Trusted networks", [toggle("netbypass", "Skip sign-in for listed IP subnets", false),
        { id: "subnets", type: "textarea", label: "IP and subnet list", def: "192.168.1.0/24\nfd00::/64", help: "One IPv4 or IPv6 address or CIDR per line. An empty list trusts nobody." },
        toggle("slashzero", "I understand that a /0 rule trusts every address in that family", false, "", { risk: true })]),
      group("Failed sign-ins and sessions", [num("banafter", "Ban a client after consecutive failures", 5, 1, 100, ""),
        num("banfor", "Ban duration", 3600, 60, 604800, "seconds"),
        num("session", "Sign out after inactivity", 3600, 60, 86400, "seconds", "Background updates do not extend the session. Sessions also end after 24 hours."),
        { id: "proxies", type: "textarea", label: "Trusted reverse proxies", def: "", help: "Only these may tell the server the client's real address." }]),
      group("Confirm", [{ id: "current", type: "current", label: "Current password", help: "Needed to save changes in this section." }])] },
    { id: "devices", area: "Server", name: "Devices", intro: "Browser extensions and devices paired with this server.", groups: [
      group("Paired devices", [list("devices", "Paired devices", "Pair a new one or revoke access.")])] },
    { id: "apps", area: "Server", name: "Connected apps", intro: "Programs that use the server's API.", groups: [
      group("Apps", [list("apps", "Connected apps", "Access for automation tools.")]),
      group("Compatibility", [toggle("compat", "Experimental torrent client compatibility API", false, "Off by default.")])] },
    { id: "backup", area: "Server", name: "Backup", intro: "Save the list and settings, or restore them.", groups: [
      group("Backup", [button("exportset", "Export settings and list", "Export"), button("importset", "Restore from a backup", "Choose file"), toggle("autobackup", "Back up every day", true), num("backups", "Backups to keep", 7, 1, 90, "")])] },
    { id: "about", area: "Server", name: "About", intro: "Webmister Download Manager, web interface mock-up.", groups: [
      group("Server", [{ id: "version", type: "info", label: "Version", value: "0.0 (mock-up)" }, { id: "free", type: "info", label: "Free space", value: "305.47 GB" }, { id: "uptime", type: "info", label: "Running for", value: "3 days, 4 hours" }, button("logs", "Server log", "Download")])] }
  ];

  var saved = {}, drafts = {}, errors = {}, replacing = {};
  var section = "downloads", query = "", currentPassword = "";
  var editor = {};          // list id -> {index, draft}
  var devices = [{ name: "Sample laptop browser", seen: "Today 13:58" }, { name: "Sample phone", seen: "Yesterday" }, { name: "Sample desktop extension", seen: "Dec 12" }];
  var apps = [{ name: "Sample media organiser", seen: "Today 09:10" }, { name: "Sample home automation", seen: "Dec 20" }];
  var accounts = [{ site: "files.example.test", user: "sample-user" }, { site: "ftp.example.test", user: "mirror" }];

  SECTIONS.forEach(function (s) { s.groups.forEach(function (g) { g.rows.forEach(function (r) { if (r.def !== undefined) saved[r.id] = r.def; }); }); });

  function sec(id) { return SECTIONS.filter(function (s) { return s.id === id; })[0]; }
  function rowDef(id) {
    var out = null;
    SECTIONS.forEach(function (s) { s.groups.forEach(function (g) { g.rows.forEach(function (r) { if (r.id === id) out = r; }); }); });
    return out;
  }
  function value(id) {
    var d = drafts[section];
    return d && d[id] !== undefined ? d[id] : saved[id];
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function change(id, v) {
    var d = drafts[section] || (drafts[section] = {});
    if (same(v, saved[id])) delete d[id]; else d[id] = v;
    if (errors[id]) { delete errors[id]; var e = document.getElementById("err-" + id); if (e) e.remove(); var c = document.getElementById("set-" + id); if (c) c.removeAttribute("aria-invalid"); }
    if (!Object.keys(d).length) delete drafts[section];
    paintBar();
  }

  function paintBar() {
    var bar = W.$("#savebar");
    if (!bar) return;
    var n = drafts[section] ? Object.keys(drafts[section]).length : 0;
    bar.hidden = n === 0;
    W.setText(W.$("#savebar-text"), n + (n === 1 ? " unsaved change" : " unsaved changes"));
    W.$$("#sidebar [data-section]").forEach(function (b) {
      var id = b.getAttribute("data-section");
      var dot = b.querySelector(".draft-dot");
      var dirty = !!(drafts[id] && Object.keys(drafts[id]).length);
      if (dirty && !dot) b.appendChild(el("span", { class: "draft-dot", title: "Unsaved changes" }, el("span", { class: "sr-only", text: "Unsaved changes" })));
      if (!dirty && dot) dot.remove();
    });
  }

  W.settingsSidebar = function (nav) {
    nav.appendChild(el("button", { type: "button", class: "side-item side-back", onclick: function () { W.backToList(); } }, W.icon("back", "ic-16"), el("span", { class: "label", text: W.t("back") })));
    ["Downloading", "Sources", "Server"].forEach(function (area) {
      nav.appendChild(el("div", { class: "side-group" }, el("div", { class: "side-head" }, el("h2", { text: area })),
        SECTIONS.filter(function (s) { return s.area === area; }).map(function (s) {
          return el("button", { type: "button", class: "side-item", "data-section": s.id, "aria-current": String(s.id === section && !query), onclick: function () { show(s.id); } },
            el("span", { class: "label", text: s.name }));
        })));
    });
    paintBar();
  };

  function validate() {
    var found = {};
    var s = sec(section);
    s.groups.forEach(function (g) { g.rows.forEach(function (r) {
      var v = value(r.id);
      if (r.type === "number") {
        var max = r.id === "maxconn" && !value("over32") ? 32 : r.max;
        var n = Number(v);
        if (v === "" || !Number.isInteger(n) || n < r.min || n > max) found[r.id] = "Enter a whole number from " + r.min + " to " + max + ".";
      }
      if (r.type === "limit" && v.on && !(Number(v.value) > 0)) found[r.id] = "Enter a number above 0.";
      if (r.id === "folder" && !String(v).trim()) found[r.id] = "Enter a folder.";
      if (r.id === "username" && !String(v).trim()) found[r.id] = "Enter a username.";
      if (r.id === "subnets") {
        var lines = String(v).split("\n").map(function (x) { return x.trim(); }).filter(Boolean);
        var bad = lines.filter(function (x) { return !/^(\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?|[0-9a-f:]*:[0-9a-f:]*(\/\d{1,3})?)$/i.test(x); });
        if (bad.length) found[r.id] = "Not an address or CIDR: " + bad[0];
        else if (lines.some(function (x) { return /\/0$/.test(x); }) && !value("slashzero")) found[r.id] = "Confirm the /0 warning below to save this rule.";
      }
      if (r.type === "secret" && v && v.indexOf("new:") === 0 && v.length < 5) found[r.id] = "Type the new value, or keep the old one.";
      if (r.type === "current" && !currentPassword) found[r.id] = "Enter your current password.";
    }); });
    return found;
  }

  function save() {
    errors = validate();
    var ids = Object.keys(errors);
    if (ids.length) {
      render();
      var first = document.getElementById("set-" + ids[0]);
      if (first) { first.scrollIntoView({ block: "center" }); first.focus(); }
      return;
    }
    Object.keys(drafts[section] || {}).forEach(function (id) {
      var v = drafts[section][id];
      if (rowDef(id).type === "secret") v = v === "remove" ? "none" : "keep";
      saved[id] = v;
    });
    delete drafts[section];
    replacing = {}; currentPassword = "";
    if (section === "connection") st.globalLimit = { on: saved.globallimit.on, value: Number(saved.globallimit.value) };
    render(); W.toast("Saved");
  }
  function discard() { delete drafts[section]; errors = {}; replacing = {}; currentPassword = ""; render(); }

  /* ---------- controls ---------- */
  function errorNode(id) {
    return errors[id] ? el("span", { class: "field-error", id: "err-" + id, role: "alert" }, W.icon("error"), el("span", { text: errors[id] })) : null;
  }
  function control(r) {
    var id = "set-" + r.id, v = value(r.id);
    var common = { id: id, "aria-invalid": errors[r.id] ? "true" : null, "aria-describedby": errors[r.id] ? "err-" + r.id : null };
    function make(tag, more) { return el(tag, Object.assign({}, common, more)); }
    if (r.type === "toggle") {
      var c = make("input", { type: "checkbox", checked: v });
      c.addEventListener("change", function () { change(r.id, c.checked); });
      return c;
    }
    if (r.type === "number") {
      var n = make("input", { type: "number", value: v, min: r.min, max: r.max });
      n.addEventListener("input", function () { change(r.id, n.value); });
      return el("span", { class: "set-line" }, n, r.unit ? el("span", { text: r.unit }) : null);
    }
    if (r.type === "text") {
      var t = make("input", { type: "text", value: v, placeholder: r.placeholder || "", dir: "auto" });
      t.addEventListener("input", function () { change(r.id, t.value); });
      return t;
    }
    if (r.type === "textarea") {
      var a = make("textarea", { rows: "3", dir: "ltr", spellcheck: "false" });
      a.value = v;
      a.addEventListener("input", function () { change(r.id, a.value); });
      return a;
    }
    if (r.type === "select" || r.type === "theme") {
      var opts = r.type === "theme" ? [["system", "System"], ["light", "Light"], ["dark", "Dark"]] : r.options.map(function (o) { return [o, o]; });
      var s = make("select", {});
      opts.forEach(function (o) { s.appendChild(el("option", { value: o[0], text: o[1] })); });
      s.value = r.type === "theme" ? st.theme : v;
      s.addEventListener("change", function () { if (r.type === "theme") W.setTheme(s.value); else change(r.id, s.value); });
      return s;
    }
    if (r.type === "limit") {
      var on = make("input", { type: "checkbox", checked: v.on, "aria-label": r.label });
      var val = el("input", { type: "number", min: "1", value: v.value, "aria-label": r.label + (r.unit ? " in " + r.unit : ""), disabled: !v.on });
      function sync() { val.disabled = !on.checked; change(r.id, { on: on.checked, value: val.value }); }
      on.addEventListener("change", sync); val.addEventListener("input", sync);
      return el("span", { class: "set-line" }, on, val, el("span", { text: r.unit, style: "min-width:40px" }));
    }
    if (r.type === "secret") {
      if (replacing[r.id]) {
        var p = make("input", { type: "password", autocomplete: "new-password", value: String(v).indexOf("new:") === 0 ? v.slice(4) : "", "aria-label": "New " + r.label });
        p.addEventListener("input", function () { change(r.id, p.value ? "new:" + p.value : saved[r.id]); });
        return el("span", { class: "set-line" }, p, el("button", { type: "button", class: "btn btn-small", text: "Cancel", onclick: function () { delete replacing[r.id]; change(r.id, saved[r.id]); rerenderRow(r); } }));
      }
      var isSet = v !== "none" && v !== "remove";
      return el("span", { class: "set-line" },
        el("span", { class: "muted", text: v === "remove" ? "Will be removed" : isSet ? "Saved" : "Not set" }),
        el("button", Object.assign({}, common, { type: "button", class: "btn btn-small", text: isSet ? "Replace" : "Set", onclick: function () { replacing[r.id] = true; rerenderRow(r); } })),
        isSet ? el("button", { type: "button", class: "btn btn-small btn-danger", text: "Remove", onclick: function () { change(r.id, "remove"); rerenderRow(r); } }) : null);
    }
    if (r.type === "current") {
      var cp = make("input", { type: "password", autocomplete: "current-password", value: currentPassword });
      cp.addEventListener("input", function () { currentPassword = cp.value; if (errors[r.id]) { delete errors[r.id]; var e = document.getElementById("err-" + r.id); if (e) e.remove(); cp.removeAttribute("aria-invalid"); } });
      return cp;
    }
    if (r.type === "button") return make("button", { type: "button", class: "btn", text: r.action, onclick: W.notBuilt });
    if (r.type === "info") return el("bdi", { id: id, dir: "ltr", text: r.value });
    return null;
  }

  function rowNode(r) {
    if (r.type === "list") return el("div", { class: "set-row stack", id: "row-" + r.id }, listEditor(r.id));
    var labelled = r.type !== "button" && r.type !== "info" && r.type !== "secret";
    return el("div", { class: "set-row" + (r.type === "textarea" ? " stack" : ""), id: "row-" + r.id },
      el("div", { class: "set-label" },
        labelled ? el("label", { for: "set-" + r.id, text: r.label }) : el("span", { class: "t", text: r.label }),
        r.help ? el("span", { class: "set-help" + (r.risk ? " risk" : ""), text: r.help }) : null),
      el("div", { class: "set-ctl" }, control(r), errorNode(r.id)));
  }
  function rerenderRow(r) {
    var old = document.getElementById("row-" + r.id);
    if (!old) return;
    var fresh = rowNode(r);
    old.replaceWith(fresh);
    var f = fresh.querySelector("input, select, textarea, button");
    if (f) f.focus();
  }

  /* ---------- lists with an editor in place ---------- */
  function focusIn(listId, sel) {
    var row = document.getElementById("row-" + listId);
    var t = row && row.querySelector(sel);
    if (t && !t.disabled) t.focus();
  }
  function refreshList(id) {
    var row = document.getElementById("row-" + id);
    if (row) { W.clear(row); W.append(row, listEditor(id)); }
  }
  function editorFoot(listId, key, onSave) {
    return el("div", { class: "foot" },
      el("button", { type: "button", class: "btn", text: "Cancel", onclick: function () { delete editor[listId]; refreshList(listId); focusIn(listId, '[data-edit="' + key + '"]'); } }),
      el("button", { type: "button", class: "btn btn-primary", text: "Save", onclick: onSave }));
  }
  function input(label, obj, key, type, extra) {
    var id = "ed-" + key;
    var i = el("input", Object.assign({ type: type || "text", id: id, value: obj[key] }, extra || {}));
    i.addEventListener("input", function () { obj[key] = i.value; i.removeAttribute("aria-invalid"); });
    return el("div", { class: "field" }, el("label", { for: id, text: label }), i);
  }
  function requireName(obj, key) {
    if (String(obj[key]).trim()) return true;
    var i = document.getElementById("ed-" + key);
    i.setAttribute("aria-invalid", "true"); i.focus(); W.toast("This field is required");
    return false;
  }
  function openEditor(listId, index, draft) {
    var cur = editor[listId];
    // reopening the same entry keeps its unsaved draft
    if (!cur || cur.index !== index) editor[listId] = { index: index, draft: draft };
    refreshList(listId);
    focusIn(listId, ".editor input");
  }

  function move(arr, i, d) {
    var j = i + d;
    if (j < 0 || j >= arr.length) return false;
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    return true;
  }

  function queueList() {
    var box = el("div", { class: "items" });
    W.queues.forEach(function (q, i) {
      var count = W.items.filter(function (x) { return x.queue === q.id; }).length;
      var item = el("div", { class: "item" + (editor.queues && editor.queues.index === q.id ? " editing" : ""), draggable: "true" },
        el("span", { class: "handle", title: "Drag to reorder" }, W.icon("drag")),
        el("div", { class: "info" }, el("b", { text: q.name }), el("span", { class: "set-help", text: count + " downloads · " + q.concurrent + " at a time · " + q.start + " to " + q.stop })),
        q.running ? el("span", { class: "tag on", text: "Running" }) : null,
        el("button", { type: "button", class: "icon-btn", "data-up": q.id, "aria-label": "Move " + q.name + " up", title: "Move up", disabled: i === 0, onclick: function () { move(W.queues, i, -1); refreshList("queues"); focusIn("queues", '[data-up="' + q.id + '"]:not(:disabled), [data-down="' + q.id + '"]'); } }, W.icon("up", "ic-16")),
        el("button", { type: "button", class: "icon-btn", "data-down": q.id, "aria-label": "Move " + q.name + " down", title: "Move down", disabled: i === W.queues.length - 1, onclick: function () { move(W.queues, i, 1); refreshList("queues"); focusIn("queues", '[data-down="' + q.id + '"]:not(:disabled), [data-up="' + q.id + '"]'); } }, W.icon("down", "ic-16")),
        el("button", { type: "button", class: "btn btn-small", text: q.running ? "Stop" : "Start", onclick: function () { q.running = !q.running; refreshList("queues"); W.toast(q.name + (q.running ? " started" : " stopped")); } }),
        el("button", { type: "button", class: "btn btn-small", "data-edit": q.id, text: "Edit", onclick: function () {
          openEditor("queues", q.id, Object.assign({}, q, { days: q.days.slice(), members: W.items.filter(function (x) { return x.queue === q.id; }).map(function (x) { return x.id; }) }));
        } }));
      item.addEventListener("dragstart", function (e) { e.dataTransfer.setData("text/x-queue", String(i)); e.dataTransfer.effectAllowed = "move"; });
      item.addEventListener("dragover", function (e) { if (e.dataTransfer.types.indexOf("text/x-queue") >= 0) { e.preventDefault(); item.classList.add("drag-over"); } });
      item.addEventListener("dragleave", function () { item.classList.remove("drag-over"); });
      item.addEventListener("drop", function (e) {
        var from = e.dataTransfer.getData("text/x-queue");
        if (from === "") return;
        e.preventDefault();
        var moved = W.queues.splice(+from, 1)[0];
        W.queues.splice(i, 0, moved);
        refreshList("queues");
      });
      box.appendChild(item);
    });
    var add = el("button", { type: "button", class: "btn", "data-edit": "new", style: "margin-top:8px;align-self:flex-start", onclick: function () {
      openEditor("queues", "new", { name: "", concurrent: 2, start: "00:00", stop: "06:00", retry: "", once: "", days: [1, 1, 1, 1, 1, 1, 1], atStartup: false, running: false, members: [] });
    } }, W.icon("add", "ic-16"), el("span", { text: "New queue" }));
    var out = [box, add];
    var ed = editor.queues;
    if (ed) {
      var d = ed.draft;
      var days = el("fieldset", { class: "days" }, el("legend", { text: "Days" }), ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(function (n, i) {
        var c = el("input", { type: "checkbox", checked: !!d.days[i] });
        c.addEventListener("change", function () { d.days[i] = c.checked ? 1 : 0; });
        return el("label", { class: "check" }, c, el("span", { text: n }));
      }));
      var startup = el("input", { type: "checkbox", checked: d.atStartup });
      startup.addEventListener("change", function () { d.atStartup = startup.checked; });
      var members = el("div", { class: "items" });
      var paintMembers = function (focusSel) {
        W.clear(members);
        if (!d.members.length) members.appendChild(el("div", { class: "item" }, el("span", { class: "muted", text: "No downloads in this queue." })));
        d.members.slice(0, 8).forEach(function (mid, i) {
          var it = W.item(mid);
          if (!it) return;
          members.appendChild(el("div", { class: "item" }, W.tile(W.kindOf(it), true), el("div", { class: "info" }, el("b", { dir: "auto", text: it.name, title: it.name })),
            el("button", { type: "button", class: "icon-btn", "data-mup": mid, "aria-label": "Move " + it.name + " up", title: "Move up", disabled: i === 0, onclick: function () { move(d.members, i, -1); paintMembers('[data-mup="' + mid + '"]'); } }, W.icon("up", "ic-16")),
            el("button", { type: "button", class: "icon-btn", "data-mdown": mid, "aria-label": "Move " + it.name + " down", title: "Move down", disabled: i === d.members.length - 1, onclick: function () { move(d.members, i, 1); paintMembers('[data-mdown="' + mid + '"]'); } }, W.icon("down", "ic-16")),
            el("button", { type: "button", class: "icon-btn", "aria-label": "Take " + it.name + " out of the queue", title: "Take out", onclick: function () { d.members.splice(i, 1); paintMembers(); } }, W.icon("close", "ic-16"))));
        });
        if (focusSel) { var f = members.querySelector(focusSel); if (f && !f.disabled) f.focus(); }
      };
      paintMembers();
      out.push(el("div", { class: "editor" },
        el("h4", { text: ed.index === "new" ? "New queue" : "Edit queue" }),
        el("div", { class: "grid2" }, input("Name", d, "name"), input("Downloads at the same time", d, "concurrent", "number", { min: "1" }),
          input("Start time", d, "start", "time"), input("Stop time", d, "stop", "time"),
          input("Retry limit (blank: unlimited)", d, "retry", "number", { min: "0" }), input("Run once on date (blank: repeats)", d, "once", "date")),
        days, el("label", { class: "check" }, startup, el("span", { text: "Start with the server" })),
        el("div", { class: "field" }, el("span", { class: "flabel", text: "Downloads in this queue" }), members),
        editorFoot("queues", ed.index, function () {
          if (!requireName(d, "name")) return;
          if (!(Number(d.concurrent) >= 1)) { var i = document.getElementById("ed-concurrent"); i.setAttribute("aria-invalid", "true"); i.focus(); W.toast("Enter 1 or more"); return; }
          var copy = Object.assign({}, d); delete copy.members;
          var target;
          if (ed.index === "new") { copy.id = "q" + Date.now(); W.queues.push(copy); target = copy; }
          else { target = W.queues.filter(function (x) { return x.id === ed.index; })[0]; Object.assign(target, copy); }
          W.items.forEach(function (x) { if (x.queue === target.id && d.members.indexOf(x.id) < 0) x.queue = ""; });
          delete editor.queues; refreshList("queues"); focusIn("queues", '[data-edit="' + target.id + '"]'); W.toast("Queue saved");
        })));
    }
    return out;
  }

  function simpleList(listId, arr, o) {
    var box = el("div", { class: "items" });
    arr.forEach(function (x, i) {
      box.appendChild(el("div", { class: "item" + (editor[listId] && editor[listId].index === i ? " editing" : "") }, o.lead(x),
        el("div", { class: "info" }, el("b", { text: o.title(x) }), el("span", { class: "set-help", text: o.sub(x) })),
        o.editable ? el("button", { type: "button", class: "btn btn-small", "data-edit": i, text: "Edit", onclick: function () { openEditor(listId, i, Object.assign({}, x)); } }) : null,
        o.removable ? el("button", { type: "button", class: "btn btn-small btn-danger", text: o.removable, onclick: function () {
          W.confirm({ title: o.removable + " access?", lines: [{ strong: o.title(x) }, o.removeText], ok: o.removable, danger: true, fallback: function () { return document.querySelector("#row-" + listId + " button"); },
            then: function () { arr.splice(i, 1); delete editor[listId]; refreshList(listId); focusIn(listId, "button"); W.toast("Done"); } });
        } }) : null));
    });
    if (!arr.length) box.appendChild(el("div", { class: "item" }, el("span", { class: "muted", text: "Nothing here yet." })));
    return box;
  }

  function listEditor(id) {
    if (id === "queues") return queueList();
    if (id === "devices" || id === "apps") {
      var arr = id === "devices" ? devices : apps;
      return [simpleList(id, arr, { lead: function () { return W.icon(id === "devices" ? "device" : "key"); }, title: function (x) { return x.name; }, sub: function (x) { return "Last used " + x.seen; }, removable: "Revoke", removeText: "It will have to be paired again before it can connect." }),
        el("button", { type: "button", class: "btn", style: "margin-top:8px;align-self:flex-start", onclick: W.notBuilt }, W.icon("add", "ic-16"), el("span", { text: id === "devices" ? "Pair a device" : "Add an app" }))];
    }
    var isCat = id === "categories";
    var list = isCat ? W.categories : accounts;
    var out = [simpleList(id, list, isCat
      ? { lead: function (c) { return W.tile(c.kind, true); }, title: function (c) { return c.name; }, sub: function (c) { return c.folder + (c.ext ? " · " + c.ext : ""); }, editable: true }
      : { lead: function () { return W.icon("key"); }, title: function (a) { return a.site; }, sub: function (a) { return a.user + " · password saved"; }, editable: true })];
    out.push(el("button", { type: "button", class: "btn", "data-edit": "new", style: "margin-top:8px;align-self:flex-start", onclick: function () {
      openEditor(id, "new", isCat ? { name: "", ext: "", folder: "/downloads", kind: "other" } : { site: "", user: "" });
    } }, W.icon("add", "ic-16"), el("span", { text: isCat ? "New category" : "New account" })));
    var ed = editor[id];
    if (ed) {
      var d = ed.draft;
      var fields = isCat ? [input("Name", d, "name"), input("File extensions", d, "ext"), input("Folder on the server", d, "folder")]
        : [input("Site", d, "site", "text", { placeholder: "files.example.test" }), input("Username", d, "user"),
          el("div", { class: "field" }, el("span", { class: "flabel", text: "Password" }),
            el("div", { class: "set-line" }, el("span", { class: "muted", text: ed.index === "new" ? "Not set" : "Saved" }),
              el("button", { type: "button", class: "btn btn-small", text: "Replace", onclick: function (e) {
                var p = el("input", { type: "password", autocomplete: "new-password", "aria-label": "New password" });
                e.target.parentNode.replaceChildren(p); p.focus();
              } })))];
      out.push(el("div", { class: "editor" }, el("h4", { text: (ed.index === "new" ? "New " : "Edit ") + (isCat ? "category" : "account") }),
        el("div", { class: "grid2" }, fields),
        editorFoot(id, ed.index, function () {
          if (!requireName(d, isCat ? "name" : "site")) return;
          if (ed.index === "new") { if (isCat) d.id = "c" + Date.now(); list.push(d); } else Object.assign(list[ed.index], d);
          delete editor[id]; refreshList(id); focusIn(id, "[data-edit]"); W.toast("Saved");
        })));
    }
    return out;
  }

  /* ---------- view ---------- */
  function searchable(r) { return (r.label + " " + (r.help || "")).toLowerCase(); }

  function renderBody() {
    var wrap = W.clear(W.$("#set-wrap"));
    W.$$("#sidebar [data-section]").forEach(function (b) { b.setAttribute("aria-current", String(!query && b.getAttribute("data-section") === section)); });
    var bar = W.$("#savebar");
    if (query) {
      bar.hidden = true;
      var res = el("div", { class: "results" });
      var count = 0;
      SECTIONS.forEach(function (s) {
        var hits = [];
        s.groups.forEach(function (g) { g.rows.forEach(function (r) { if (searchable(r).indexOf(query.toLowerCase()) >= 0) hits.push(r); }); });
        if (!hits.length) return;
        res.appendChild(el("h3", { text: s.name }));
        hits.forEach(function (r) {
          count++;
          res.appendChild(el("button", { type: "button", onclick: function () { goTo(s.id, r.id); } }, el("span", { text: r.label }), r.help ? el("span", { class: "set-help", text: r.help }) : null));
        });
      });
      wrap.appendChild(el("h2", { class: "set-title", text: "Search results" }));
      wrap.appendChild(el("p", { class: "set-intro", role: "status", text: count ? count + (count === 1 ? " setting matches." : " settings match.") : "No setting matches “" + query + "”." }));
      wrap.appendChild(res);
      return;
    }
    var s = sec(section);
    wrap.appendChild(el("h2", { class: "set-title", text: s.name }));
    wrap.appendChild(el("p", { class: "set-intro", text: s.intro }));
    s.groups.forEach(function (g) {
      wrap.appendChild(el("div", { class: "set-group" }, el("h3", { text: g.title }), g.rows.map(rowNode)));
    });
    paintBar();
  }

  function render() {
    var view = W.$("#view-settings");
    if (!view.firstChild) {
      var search = el("input", { type: "search", id: "set-search", placeholder: "Search settings", "aria-label": "Search settings", autocomplete: "off" });
      search.addEventListener("input", function () { query = search.value.trim(); renderBody(); });
      view.appendChild(el("div", { class: "view-head" },
        el("button", { type: "button", class: "tb-btn icon-only drawer-btn", "aria-label": "Settings sections", title: "Settings sections", onclick: function () { W.openDrawer(); } }, W.icon("menu")),
        el("h1", { text: "Settings" }), el("span", { class: "grow" }),
        el("div", { class: "set-search", style: "margin:0;width:280px;max-width:60%" }, search)));
      view.appendChild(el("div", { class: "view-scroll", id: "set-scroll" }, el("div", { class: "set-wrap", id: "set-wrap" })));
      view.appendChild(el("div", { class: "savebar", id: "savebar", hidden: true },
        el("span", { class: "grow", id: "savebar-text", role: "status" }),
        el("button", { type: "button", class: "btn", text: "Discard", onclick: discard }),
        el("button", { type: "button", class: "btn btn-primary", text: "Save changes", onclick: save })));
    }
    renderBody();
  }

  function show(id) {
    section = id; query = ""; errors = {}; replacing = {};
    var s = W.$("#set-search");
    if (s) s.value = "";
    render();
    W.$("#set-scroll").scrollTop = 0;
    W.closeDrawer();
    W.setText(W.$("#pb-view-name"), sec(id).name);
  }
  function goTo(secId, rowId) {
    show(secId);
    var row = document.getElementById("row-" + rowId);
    if (!row) return;
    row.scrollIntoView({ block: "center" });
    row.classList.add("flash");
    setTimeout(function () { row.classList.remove("flash"); }, 1600);
    var f = row.querySelector("input, select, textarea, button");
    if (f) f.focus({ preventScroll: true });
  }

  W.openSettings = function (id) {
    if (st.offline) { W.toast("Settings need the server"); return; }
    W.showPage("settings");
    show(id && sec(id) ? id : section);
  };
  W.settingsSearch = function (q) { var s = W.$("#set-search"); s.value = q; query = q; renderBody(); };
  W.settingsDemoDirty = function () {
    var ids = section === "connection" ? [["maxconn", "16"], ["over32", true], ["globallimit", { on: true, value: "4096" }]] : [];
    ids.forEach(function (p) { change(p[0], p[1]); });
    renderBody();
  };
  W.editQueue = function (i) {
    var row = document.getElementById("row-queues");
    var b = row && row.querySelectorAll("[data-edit]")[i || 0];
    if (b) b.click();
  };
  W.clearSettingsDrafts = function () {
    drafts = {}; errors = {}; replacing = {}; editor = {}; currentPassword = ""; query = "";
    W.clear(W.$("#view-settings"));
  };
})();
