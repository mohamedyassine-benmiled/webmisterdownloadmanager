/* The download window: same structure as the desktop one. Built once per opening, updated in place. */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state;
  var current = null;           // {id, close, update}
  var swallowPop = false;
  var fromPop = false;

  W.winDrafts = {};             // id -> in-memory edits (never passwords)

  function draftOf(it) {
    return W.winDrafts[it.id] || (W.winDrafts[it.id] = { tab: "status", ltab: it.torrent ? "files" : "connections", props: null, limit: null, files: null, collapsed: {} });
  }
  function ltr(text) { return el("bdi", { dir: "ltr", text: text }); }

  function tabStrip(label, tabs, selected, onPick, panelId) {
    var strip = el("div", { class: "tabs", role: "tablist", "aria-label": label });
    var buttons = tabs.map(function (t) {
      return el("button", { type: "button", role: "tab", class: "tab", id: panelId + "-" + t[0], "data-tab": t[0], "aria-controls": panelId, text: W.t(t[1]), onclick: function () { pick(t[0]); } });
    });
    function paint(id) {
      buttons.forEach(function (b) {
        var on = b.getAttribute("data-tab") === id;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
    }
    function pick(id) { paint(id); onPick(id); }
    strip.addEventListener("keydown", function (e) {
      var i = buttons.indexOf(document.activeElement);
      if (i < 0) return;
      var rtl = document.documentElement.dir === "rtl";
      var n = null;
      if (e.key === (rtl ? "ArrowLeft" : "ArrowRight") || e.key === "ArrowDown") n = (i + 1) % buttons.length;
      else if (e.key === (rtl ? "ArrowRight" : "ArrowLeft") || e.key === "ArrowUp") n = (i - 1 + buttons.length) % buttons.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = buttons.length - 1;
      if (n === null) return;
      e.preventDefault();
      pick(tabs[n][0]); buttons[n].focus();
    });
    buttons.forEach(function (b) { strip.appendChild(b); });
    paint(selected);
    return { node: strip, pick: pick };
  }

  /* ---------- upper panels ---------- */
  function statusPanel(it) {
    var address = el("div", { class: "dl-address", text: it.url, title: it.url });
    var facts = el("dl", { class: "facts" });
    var v = {};
    function row(key, label) {
      var dd = el("dd");
      facts.appendChild(el("dt", { text: W.t(label) }));
      facts.appendChild(dd);
      v[key] = dd;
      return dd;
    }
    var stWord = el("span");
    var replace = el("button", { type: "button", class: "win-btn inline", text: W.t("replaceLink"), onclick: function () { W.replaceLink(it); } });
    var errText = el("div", { class: "st-error", dir: "auto" });
    row("status", "f_status").appendChild(stWord);
    v.status.appendChild(replace);
    v.status.appendChild(errText);
    ["size", "downloaded", "rate", "left", "resume"].forEach(function (k) { row(k, "f_" + k).appendChild(el("bdi")); });
    if (it.torrent) { row("peers", "f_peers").appendChild(el("bdi")); row("ratio", "f_ratio").appendChild(el("bdi")); }
    else row("server", "f_server").appendChild(el("bdi"));

    function set(k, text) { W.setText(v[k].firstChild, text); }
    return {
      node: [address, facts],
      update: function () {
        W.setText(address, it.url);
        stWord.className = "st-" + W.statusKey(it);
        W.setText(stWord, W.statusWord(it));
        replace.hidden = !(it.state === "error" && !it.torrent);
        replace.disabled = st.offline;
        errText.hidden = it.state !== "error";
        W.setText(errText, it.error);
        set("size", it.size ? W.fmtSize(it.size) : W.t("unknown"));
        var p = W.pct(it);
        set("downloaded", W.fmtSize(it.done) + (p === null ? "" : " (" + parseFloat((Math.floor(p * 10 + 1e-6) / 10).toFixed(1)) + "%)"));
        set("rate", st.offline ? "—" : W.fmtSpeed(it.speed).replace("/s", "/sec"));
        set("left", st.offline ? "—" : W.fmtEta(W.eta(it)));
        set("resume", W.t(it.resume ? "yes" : "no"));
        if (it.torrent) {
          set("peers", it.peers || it.seeds ? it.peers + " (" + it.seeds + " seeds)" : "—");
          set("ratio", it.ratio === null ? "—" : it.ratio.toFixed(2));
        } else set("server", W.site(it));
      }
    };
  }

  function limiterPanel(it) {
    var d = draftOf(it);
    var saved = it.limit || { on: false, value: 1024 };
    var on = el("input", { type: "checkbox", checked: (d.limit || saved).on });
    var val = el("input", { type: "number", min: "1", value: (d.limit || saved).value, "aria-label": "Speed limit in KB per second" });
    var apply = el("button", { type: "button", class: "win-btn", text: "Apply" });
    var discard = el("button", { type: "button", class: "btn-link", text: "Discard draft" });
    var err = el("div", { class: "full st-error", text: "Enter a number of 1 or more.", hidden: true });
    function sync() {
      var cur = it.limit || { on: false, value: 1024 };
      val.disabled = !on.checked;
      var dirty = on.checked !== cur.on || String(val.value) !== String(cur.value);
      d.limit = dirty ? { on: on.checked, value: val.value } : null;
      apply.disabled = !dirty || st.offline;
      discard.hidden = !dirty;
    }
    on.addEventListener("change", sync);
    val.addEventListener("input", sync);
    apply.addEventListener("click", function () {
      var n = parseInt(val.value, 10);
      if (on.checked && !(n > 0)) { err.hidden = false; val.setAttribute("aria-invalid", "true"); return; }
      err.hidden = true; val.removeAttribute("aria-invalid");
      it.limit = { on: on.checked, value: n || 1024 };
      sync(); W.toast("Speed limit saved");
    });
    discard.addEventListener("click", function () {
      var cur = it.limit || { on: false, value: 1024 };
      on.checked = cur.on; val.value = cur.value; sync(); on.focus();
    });
    sync();
    return { node: el("div", { class: "win-form" },
      el("label", { class: "full check" }, on, el("span", { text: "Use a speed limit for this download" })),
      el("div", { class: "full" }, val, el("span", { text: "KB/sec" })), err,
      el("div", { class: "full" }, apply, discard)), update: function () {} };
  }

  function propertiesPanel(it) {
    var d = draftOf(it);
    function saved() { return { folder: it.folder, category: it.category, description: it.description, user: it.user || "" }; }
    var folder = el("input", { type: "text", id: "p-folder", dir: "ltr" });
    var cat = el("select", { id: "p-cat" }, W.categories.map(function (c) { return el("option", { value: c.id, text: c.name }); }));
    var desc = el("input", { type: "text", id: "p-desc", dir: "auto" });
    var user = el("input", { type: "text", id: "p-user", autocomplete: "off" });
    var pass = el("input", { type: "password", id: "p-pass", autocomplete: "new-password", placeholder: it.hasPassword ? "Saved" : "" });
    var save = el("button", { type: "button", class: "win-btn", text: "Save" });
    var discard = el("button", { type: "button", class: "btn-link", text: "Discard draft" });
    function fill(v) { folder.value = v.folder; cat.value = v.category; desc.value = v.description; user.value = v.user; }
    fill(d.props || saved());
    function sync() {
      var s = saved(), now = { folder: folder.value, category: cat.value, description: desc.value, user: user.value };
      var dirty = Object.keys(s).some(function (k) { return s[k] !== now[k]; });
      d.props = dirty ? now : null;
      var any = dirty || !!pass.value;
      save.disabled = !any || st.offline;
      discard.hidden = !any;
    }
    [folder, cat, desc, user, pass].forEach(function (n) { n.addEventListener("input", sync); n.addEventListener("change", sync); });
    save.addEventListener("click", function () {
      it.folder = folder.value; it.category = cat.value; it.description = desc.value; it.user = user.value;
      if (pass.value) { it.hasPassword = true; pass.value = ""; pass.placeholder = "Saved"; }
      sync(); W.afterAction(); W.toast("Properties saved");
    });
    discard.addEventListener("click", function () { pass.value = ""; fill(saved()); sync(); folder.focus(); });
    sync();
    var f = el("div", { class: "win-form" },
      el("label", { for: "p-folder", text: "Save to" }), folder,
      el("label", { for: "p-cat", text: "Category" }), cat,
      el("label", { for: "p-desc", text: "Description" }), desc,
      it.torrent ? null : [el("label", { for: "p-user", text: "Username" }), user, el("label", { for: "p-pass", text: "Password" }), pass],
      el("span", { text: "Added" }), el("bdi", { dir: "ltr", text: new Date(it.added).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) }),
      el("div", { class: "full" }, save, discard));
    return { node: f, update: function () {} };
  }

  function toolsPanel(it) {
    var buttons = [];
    function b(label, needsDone, fn, danger) {
      var btn = el("button", { type: "button", class: "win-btn" + (danger ? " st-error" : ""), text: W.t(label), onclick: fn });
      buttons.push({ b: btn, needsDone: needsDone, label: label });
      return btn;
    }
    var hint = el("p", { class: "muted", text: "Some tools are available when the download is finished.", style: "margin-top:8px" });
    var grid = el("div", { class: "tool-buttons" },
      b("toDevice", true, W.notBuilt), b("preview", true, W.notBuilt),
      b("moveRename", false, function () {
        W.prompt({ title: "Move or rename", label: "File name", value: it.name, then: function (v) { it.name = v; W.afterAction(); W.toast("Renamed"); } });
      }),
      b("verify", true, W.notBuilt),
      W.kindOf(it) === "archive" ? b("extract", true, W.notBuilt) : null,
      b("remove", false, function () { W.removeAsk([it], function () { current.close(); }); }, true));
    return { node: [grid, hint], update: function () {
      var done = it.state === "finished";
      hint.hidden = done;
      buttons.forEach(function (x) {
        var why = st.offline ? "The server is unreachable" : x.needsDone && !done ? "Available when finished" : x.label === "moveRename" && it.state === "downloading" ? "Pause it first" : "";
        x.b.disabled = !!why; x.b.title = why;
      });
    } };
  }

  /* ---------- lower panels ---------- */
  function table(cols, cls) {
    var tbody = el("tbody");
    var t = el("table", { class: "wtable" },
      el("colgroup", null, cols.map(function (c) { return el("col", c[1] ? { style: "width:" + c[1] } : null); })),
      el("thead", null, el("tr", null, cols.map(function (c) { return el("th", { scope: "col", class: c[2] ? "num" : null, text: c[0] }); }))),
      tbody);
    return { node: el("div", { class: "table-wrap" + (cls ? " " + cls : ""), tabindex: "0", role: "group", "aria-label": cols[0][0] + " table" }, t), tbody: tbody };
  }

  var OFFSETS = [0, 0.004, -0.006, 0.008, -0.003, 0.002, -0.009, 0.005];
  function connectionsPanel(it) {
    var n = it.connections || 6;
    var map = el("div", { class: "map" });
    var fills = [];
    var t = table([["N", "38px"], [W.t("f_downloaded"), "140px"], [W.t("info")]]);
    var trs = [];
    for (var i = 0; i < n; i++) {
      var fill = el("span", { class: "seg-fill" });
      fill.style.insetInlineStart = (i / n * 100) + "%";
      var mark = el("span", { class: "seg-mark" });
      mark.style.insetInlineStart = (i / n * 100) + "%";
      fills.push({ fill: fill, mark: mark });
      var got = el("bdi", { dir: "ltr" }), info = el("bdi", { dir: "auto" });
      var tr = el("tr", null, el("td", { text: String(i + 1) }), el("td", null, got), el("td", { class: "wrap" }, info));
      trs.push({ tr: tr, got: got, info: info });
      t.tbody.appendChild(tr);
    }
    var empty = el("span", { text: W.t("noConn") });
    fills.forEach(function (f) { map.appendChild(f.fill); map.appendChild(f.mark); });
    map.appendChild(empty);
    return {
      node: [el("p", { class: "map-caption", text: W.t("mapCaption") }), map, t.node],
      update: function () {
        var live = it.state === "downloading" && !st.offline && it.size > 0;
        map.classList.toggle("empty", !live);
        map.setAttribute("role", "img");
        map.setAttribute("aria-label", live ? W.t("mapCaption") + ", " + W.pctText(it) : W.t("noConn"));
        empty.hidden = live;
        var p = (W.pct(it) || 0) / 100;
        var anyLive = it.state === "downloading" && !st.offline;
        fills.forEach(function (f, i) {
          f.fill.hidden = f.mark.hidden = !live;
          f.fill.style.width = Math.max(0, Math.min(1, p + OFFSETS[i % 8])) / n * 100 + "%";
        });
        if (!anyLive) { empty.textContent = W.t("noConn"); if (!it.size) map.classList.add("empty"); }
        if (anyLive && !it.size) empty.textContent = "Size unknown: one connection";
        trs.forEach(function (r, i) {
          r.tr.hidden = !anyLive || (!it.size && i > 0);
          W.setText(r.got, W.fmtSize(it.done / (it.size ? n : 1)));
          W.setText(r.info, W.t("receiving"));
        });
      }
    };
  }

  function activityPanel(it) {
    var list = el("ul", { class: "activity" });
    var count = -1;
    return {
      node: el("div", { class: "table-wrap", tabindex: "0", role: "group", "aria-label": W.t("w_activity") }, list),
      update: function () {
        var log = it.log || [["14:10", "Added"], ["14:10", "Connected to the server"],
          it.state === "finished" ? ["14:12", "Download complete"] : it.state === "error" ? ["14:11", it.error] : it.state === "stopped" ? ["14:11", "Paused"] : it.state === "queued" ? ["14:10", "Waiting in the queue"] : ["14:11", "Receiving data"]];
        if (log.length === count) return;
        count = log.length;
        W.clear(list);
        log.slice().reverse().forEach(function (l) { list.appendChild(el("li", null, el("time", { text: l[0] }), el("span", { text: l[1] }))); });
      }
    };
  }

  function sampleFiles(it) {
    var MB = W.units.MB;
    if (it.name === "sample-open-data") {
      return [
        { path: "open-data", dir: true },
        { path: "open-data/readme.txt", size: 1024, done: 1, depth: 1 },
        { path: "open-data/a-long-filename-for-an-international-dataset-ملف-البيانات.csv", size: 8 * MB, done: 0.125, depth: 1 },
        { path: "open-data/tables", dir: true, depth: 1 },
        { path: "open-data/tables/observations-2025.csv", size: 2140 * MB, done: 0.71, depth: 2 },
        { path: "open-data/tables/observations-2026.csv", size: 1490 * MB, done: 0.43, depth: 2 },
        { path: "open-data/maps", dir: true, depth: 1 },
        { path: "open-data/maps/region-north.geojson", size: 48 * MB, done: 1, depth: 2 },
        { path: "open-data/schema.pdf", size: 1.2 * MB, done: 1, depth: 1 }
      ];
    }
    return [
      { path: it.name, dir: true },
      { path: it.name + "/readme.txt", size: 4096, done: 1, depth: 1 },
      { path: it.name + "/part-01.bin", size: it.size * 0.55, done: it.done / it.size, depth: 1 },
      { path: it.name + "/part-02.bin", size: it.size * 0.45, done: it.done / it.size, depth: 1 }
    ];
  }

  function filesPanel(it) {
    var d = draftOf(it);
    var files = sampleFiles(it);
    var saved = it.fileChoice || {};
    function savedOf(f) { return saved[f.path] || { on: true, pri: "Normal" }; }
    if (!d.files) {
      d.files = {};
      files.forEach(function (f) { if (!f.dir) d.files[f.path] = { on: savedOf(f).on, pri: savedOf(f).pri }; });
    }
    var t = table([["File"], ["Size", "68px", true], [W.t("done_"), "52px", true], ["Priority", "78px"]]);
    var rowsOut = [];
    function childFiles(dir) { return files.filter(function (f) { return !f.dir && f.path.indexOf(dir.path + "/") === 0; }); }
    var save = el("button", { type: "button", class: "win-btn", text: "Save torrent changes" });
    var discard = el("button", { type: "button", class: "btn-link", text: "Discard draft" });
    function dirty() {
      return files.some(function (f) { if (f.dir) return false; var a = d.files[f.path], b = savedOf(f); return a.on !== b.on || a.pri !== b.pri; });
    }
    function paint() {
      rowsOut.forEach(function (r) {
        var f = r.file;
        r.tr.hidden = Object.keys(d.collapsed).some(function (p) { return d.collapsed[p] && f.path.indexOf(p + "/") === 0; });
        if (f.dir) {
          var kids = childFiles(f), on = kids.filter(function (k) { return d.files[k.path].on; }).length;
          r.check.checked = on === kids.length;
          r.check.indeterminate = on > 0 && on < kids.length;
          var size = kids.reduce(function (s, k) { return s + k.size; }, 0);
          var done = kids.reduce(function (s, k) { return s + k.size * k.done; }, 0);
          W.setText(r.size, W.fmtSize(size));
          W.setText(r.done, size ? Math.floor(done / size * 100) + "%" : "—");
          r.chev.setAttribute("aria-expanded", String(!d.collapsed[f.path]));
          r.chev.replaceChild(W.icon(d.collapsed[f.path] ? "chevron" : "chevron-down"), r.chev.firstChild);
        } else {
          r.check.checked = d.files[f.path].on;
          r.pri.value = d.files[f.path].pri;
          r.pri.disabled = !d.files[f.path].on;
          W.setText(r.size, W.fmtSize(f.size));
          W.setText(r.done, parseFloat((f.done * 100).toFixed(1)) + "%");
        }
      });
      var isDirty = dirty();
      save.disabled = !isDirty || st.offline;
      discard.hidden = !isDirty;
    }
    files.forEach(function (f) {
      var base = f.path.split("/").pop();
      var check = el("input", { type: "checkbox", "aria-label": "Download " + base });
      var chev = f.dir ? el("button", { type: "button", class: "icon-btn", style: "width:16px;height:16px", "aria-label": "Show or hide " + base }, W.icon("chevron-down")) : null;
      var size = el("bdi", { dir: "ltr" }), done = el("bdi", { dir: "ltr" });
      var pri = f.dir ? null : el("select", { "aria-label": "Priority of " + base }, ["High", "Normal", "Low"].map(function (p) { return el("option", { value: p, text: p }); }));
      var tr = el("tr", null,
        el("td", null, el("div", { class: "tree-name", style: "padding-inline-start:" + ((f.depth || 0) * 16) + "px" },
          chev || el("span", { style: "width:16px;flex:none" }), check, f.dir ? W.icon("folder") : null,
          el("span", { class: "label", dir: "auto", text: base, title: f.path }))),
        el("td", { class: "num" }, size), el("td", { class: "num" }, done), el("td", null, pri));
      check.addEventListener("change", function () {
        (f.dir ? childFiles(f) : [f]).forEach(function (k) { d.files[k.path].on = check.checked; });
        paint();
      });
      if (pri) pri.addEventListener("change", function () { d.files[f.path].pri = pri.value; paint(); });
      if (chev) chev.addEventListener("click", function () { d.collapsed[f.path] = !d.collapsed[f.path]; paint(); });
      rowsOut.push({ file: f, tr: tr, check: check, chev: chev, size: size, done: done, pri: pri });
      t.tbody.appendChild(tr);
    });
    save.addEventListener("click", function () {
      it.fileChoice = {};
      Object.keys(d.files).forEach(function (k) { it.fileChoice[k] = { on: d.files[k].on, pri: d.files[k].pri }; });
      saved = it.fileChoice; paint(); W.toast("Torrent changes saved");
    });
    discard.addEventListener("click", function () {
      files.forEach(function (f) { if (!f.dir) d.files[f.path] = { on: savedOf(f).on, pri: savedOf(f).pri }; });
      paint();
    });
    paint();
    return { node: [t.node, el("div", { class: "save-row" }, save, discard)], update: function () { save.disabled = !dirty() || st.offline; }, framed: true };
  }

  function peersPanel(it) {
    var t = table([["Address"], ["Client", "120px"], [W.t("done_"), "52px", true], ["Down", "82px", true], ["Up", "76px", true]]);
    var list = [];
    var n = it.state === "downloading" || it.seeding ? Math.min(it.peers || 6, 12) : 0;
    for (var i = 0; i < n; i++) {
      var down = el("bdi", { dir: "ltr" }), up = el("bdi", { dir: "ltr" });
      var addr = i % 2 ? "198.51.100." + (14 + i * 7) : "192.0.2." + (21 + i * 9);
      t.tbody.appendChild(el("tr", null, el("td", null, ltr(addr + ":" + (50000 + i * 137))), el("td", { text: "Sample client " + (3 + i % 3) + "." + i % 7 }),
        el("td", { class: "num", text: (it.seeding ? (i * 13 + 20) % 100 : 100 - i * 6) + "%" }), el("td", { class: "num" }, down), el("td", { class: "num" }, up)));
      list.push({ down: down, up: up });
    }
    if (!n) t.tbody.appendChild(el("tr", null, el("td", { colspan: "5", class: "muted", text: "No peers connected." })));
    return { node: t.node, framed: true, update: function () {
      list.forEach(function (p, i) {
        W.setText(p.down, W.fmtSpeed(it.speed ? it.speed / list.length * (1 + OFFSETS[i % 8] * 20) : 0));
        W.setText(p.up, W.fmtSpeed(it.up ? it.up / list.length : 0));
      });
    } };
  }

  function trackersPanel(it) {
    var t = table([["Tracker"], ["Status", "110px"], ["Peers", "60px", true]]);
    var live = it.state === "downloading" || it.seeding;
    [["udp://tracker.example.test:6969/announce", live ? "Working" : "Not contacted", live ? it.peers || 6 : 0],
     ["https://backup-tracker.example.test/announce", live ? "Working" : "Not contacted", live ? 4 : 0],
     ["udp://old.example.test:1337/announce", "Timed out", 0]].forEach(function (r) {
      t.tbody.appendChild(el("tr", null, el("td", { title: r[0] }, ltr(r[0])), el("td", { text: r[1] }), el("td", { class: "num", text: String(r[2]) })));
    });
    return { node: t.node, framed: true, update: function () {} };
  }

  function generalPanel(it) {
    var pieces = Math.max(1, Math.ceil(it.size / (4 * W.units.MB)));
    var have = el("bdi", { dir: "ltr" });
    var facts = el("dl", { class: "facts" });
    function row(k, v) { facts.appendChild(el("dt", { text: k })); facts.appendChild(el("dd", null, v)); }
    row("Info hash", ltr("0123456789012345678901234567890123456789"));
    row("Save to", ltr(it.folder));
    row("Pieces", have);
    row("Piece size", ltr("4 MB"));
    row("Private", "No");
    row("Comment", "Sample torrent for demonstration");
    return { node: el("div", { class: "table-wrap", tabindex: "0", role: "group", "aria-label": "General", style: "padding:4px 8px" }, facts), framed: true,
      update: function () { W.setText(have, Math.floor(pieces * (W.pct(it) || 0) / 100) + " of " + pieces); } };
  }

  var UPPER = { status: statusPanel, limiter: limiterPanel, properties: propertiesPanel, filetools: toolsPanel };
  var LOWER = { connections: connectionsPanel, activity: activityPanel, files: filesPanel, peers: peersPanel, trackers: trackersPanel, general: generalPanel };

  /* ---------- the window ---------- */
  W.openWindow = function (id, opener) {
    var it = W.item(id);
    if (!it) return;
    if (current) current.close();
    var d = draftOf(it);
    var upperTabs = [["status", "w_status"], ["limiter", "w_limiter"], ["properties", "w_properties"]];
    if (!it.torrent) upperTabs.push(["filetools", "w_filetools"]);
    var lowerTabs = it.torrent ? [["files", "w_files"], ["peers", "w_peers"], ["trackers", "w_trackers"], ["general", "w_general"], ["activity", "w_activity"]]
      : [["connections", "w_connections"], ["activity", "w_activity"]];

    var pct = el("bdi", { class: "win-pct", dir: "ltr" });
    var name = W.nameNode(it.name);
    var xBtn = el("button", { type: "button", class: "win-x", "aria-label": W.t("close"), title: W.t("close") }, W.icon("close"));
    var title = el("h2", { id: "win-title" }, pct, name);
    var upperPanel = el("div", { class: "panel-sheet", role: "tabpanel", id: "win-upper" });
    var lowerPanel = el("div", { class: "lower-panel", role: "tabpanel", id: "win-lower" });
    var fill = el("i");
    var bar = el("span", { class: "win-bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100", "aria-label": W.t("c_progress") }, fill);
    var hideBtn = el("button", { type: "button", class: "win-btn hide-btn" });
    var mainBtn = el("button", { type: "button", class: "win-btn" });
    var closeBtn = el("button", { type: "button", class: "win-btn", text: W.t("close") });
    var up = null, low = null;

    function showUpper(tab) {
      d.tab = tab;
      up = UPPER[tab](it);
      W.clear(upperPanel); W.append(upperPanel, up.node);
      upperPanel.setAttribute("aria-labelledby", "win-upper-" + tab);
      up.update();
    }
    function showLower(tab) {
      d.ltab = tab;
      low = LOWER[tab](it);
      W.clear(lowerPanel); W.append(lowerPanel, low.node);
      lowerPanel.classList.toggle("framed", !!low.framed);
      lowerPanel.setAttribute("aria-labelledby", "win-lower-" + tab);
      low.update();
    }
    var upperStrip = tabStrip("Download", upperTabs, d.tab, showUpper, "win-upper");
    var lowerStrip = tabStrip("Details", lowerTabs, d.ltab, showLower, "win-lower");
    var lower = el("div", { class: "win-lower" }, lowerStrip.node, lowerPanel);

    var dlg = el("dialog", { class: "dlwin" + (it.torrent ? " is-torrent" : ""), "aria-labelledby": "win-title", tabindex: "-1" },
      el("div", { class: "win-title" }, el("img", { src: "webmister.svg", alt: "", width: "16", height: "16" }), title, xBtn),
      el("div", { class: "win-body" }, upperStrip.node, upperPanel, bar,
        el("div", { class: "win-actions" }, hideBtn, mainBtn, closeBtn), lower));

    var phone = W.isPhone();
    var hidden = phone ? true : W.store.get("details-hidden") === "1";
    function paintHide() {
      lower.hidden = hidden;
      hideBtn.textContent = W.t(hidden ? "showDetails" : "hideDetails");
      hideBtn.setAttribute("aria-expanded", String(!hidden));
    }
    hideBtn.addEventListener("click", function () {
      hidden = !hidden;
      if (!phone) W.store.set("details-hidden", hidden ? "1" : "0");
      paintHide();
      if (phone && !hidden) lower.scrollIntoView({ block: "start" });
    });
    mainBtn.addEventListener("click", function () {
      if (it.state === "finished") W.notBuilt();
      else if (it.state === "downloading" || it.state === "queued") W.pause([it]);
      else W.resume([it]);
    });

    function update() {
      if (!W.item(it.id)) { close(); return; }
      var p = W.pct(it);
      W.setText(pct, p === null ? "" : W.pctText(it));
      pct.hidden = p === null;
      W.setName(name, it.name);
      fill.style.width = (p || 0) + "%";
      bar.classList.toggle("idle", it.state === "stopped" || it.state === "queued" || it.state === "error");
      if (p === null) bar.removeAttribute("aria-valuenow"); else bar.setAttribute("aria-valuenow", Math.floor(p));
      var label = it.state === "finished" ? "toDevice" : it.state === "downloading" || it.state === "queued" ? "pause" : "resume";
      W.setText(mainBtn, W.t(label));
      mainBtn.disabled = st.offline;
      up.update();
      low.update();
    }

    showUpper(d.tab);
    showLower(d.ltab);
    paintHide();

    var closeModal = W.modal(dlg, {
      opener: opener, remove: true, fallback: W.listFallbackFocus,
      onClose: function () {
        current = null;
        W.$$("input[type=password]", dlg).forEach(function (i) { i.value = ""; });
        if (!fromPop && history.state && history.state.wmWindow) { swallowPop = true; history.back(); }
        fromPop = false;
        W.afterAction();
      }
    });
    function close() { closeModal(); }
    xBtn.addEventListener("click", close);
    closeBtn.addEventListener("click", close);
    current = { id: it.id, close: close, update: update, dlg: dlg, upper: upperStrip, lower: lowerStrip,
      showDetails: function (v) { hidden = !v; paintHide(); } };
    try { if (!(history.state && history.state.wmWindow)) history.pushState({ wmWindow: true }, ""); } catch (e) { /* file:// restrictions */ }
    update();
    dlg.focus({ preventScroll: true });   // no ring on open; Tab goes on into the window
  };

  W.updateWindow = function () { if (current) current.update(); };
  W.closeWindow = function () { if (current) current.close(); };
  W.currentWindow = function () { return current; };

  window.addEventListener("popstate", function () {
    if (swallowPop) { swallowPop = false; return; }
    if (current) { fromPop = true; current.close(); }
  });
})();
