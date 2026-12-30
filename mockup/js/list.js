/* Workspace: sidebar, columns, rows, selection, menus, keyboard. Rows are updated in place. */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state;

  var rows = {};          // id -> {tr, cells...}
  var shown = [];         // ids in the order on screen
  var held = false;       // pointer inside the list
  var els = {};

  var COLS = [
    { id: "category", w: [112, 104], sort: function (i) { return W.categoryName(i.category); } },
    { id: "queue", w: [160, 140], sort: function (i) { return W.queueName(i.queue); } },
    { id: "site", w: [176, 150], sort: function (i) { return W.site(i); } },
    { id: "folder", w: [180, 150], sort: function (i) { return i.folder; } },
    { id: "description", w: [160, 140], sort: function (i) { return i.description; } },
    { id: "status", w: [132, 112], sort: function (i) { return W.statusKey(i); } },
    { id: "progress", w: [160, 120], sort: function (i) { var p = W.pct(i); return p === null ? -1 : p; } },
    { id: "size", w: [88, 80], num: true, sort: function (i) { return i.size || i.done; } },
    { id: "speed", w: [96, 88], num: true, sort: function (i) { return i.speed; } },
    { id: "up", w: [104, 96], num: true, sort: function (i) { return i.up; } },
    { id: "ratio", w: [64, 60], num: true, sort: function (i) { return i.ratio === null ? -1 : i.ratio; } },
    { id: "eta", w: [80, 72], num: true, sort: function (i) { var e = W.eta(i); return e === null ? Infinity : e; } },
    { id: "added", w: [112, 104], sort: function (i) { return i.added; } }
  ];
  var NAME_SORT = function (i) { return i.name.toLowerCase(); };

  W.categoryName = function (id) { var c = W.categories.filter(function (x) { return x.id === id; })[0]; return c ? c.name : "—"; };
  W.queueName = function (id) { var q = W.queues.filter(function (x) { return x.id === id; })[0]; return q ? q.name : "—"; };

  function compact() { return window.innerWidth <= 1100; }
  function visibleCols() {
    var w = window.innerWidth;
    return COLS.filter(function (c) {
      if (!st.columns[c.id]) return false;
      if (w <= 1100 && c.id === "added") return false;
      if (w < 980 && w >= 900 && c.id === "eta") return false;
      if (w < 900 && (c.id === "eta" || c.id === "size")) return false;
      return true;
    });
  }
  function colWidth(c) { return st.widths[c.id] || c.w[compact() ? 1 : 0]; }

  /* ---------- header ---------- */
  function buildHead() {
    var cg = W.clear(W.$("#colgroup")), thead = W.clear(W.$("#thead"));
    var tr = el("tr");
    var actionsW = compact() ? 64 : 72;
    var total = 36 + actionsW + 180;   // smallest useful name column

    cg.appendChild(el("col", { style: "width:36px" }));
    els.headCheck = el("input", { type: "checkbox", "aria-label": "Select all in this view", onchange: function () {
      if (this.checked) selectAll(); else W.clearSelection();
    } });
    tr.appendChild(el("th", { class: "c-check", scope: "col" }, els.headCheck));

    function headCell(id, label, num) {
      var active = st.sort.key === id;
      var th = el("th", { scope: "col", class: "c-" + id + (num ? " num" : ""), "aria-sort": active ? (st.sort.dir > 0 ? "ascending" : "descending") : null });
      var b = el("button", { type: "button", class: "th-sort", "data-col": id, onclick: function () {
        if (st.sort.key === id) st.sort.dir = -st.sort.dir;
        else st.sort = { key: id, dir: id === "name" || id === "status" ? 1 : -1 };
        buildHead(); W.refresh();
        var again = W.$('.th-sort[data-col="' + id + '"]');
        if (again) again.focus();
      } }, el("span", { text: label }), active ? W.icon(st.sort.dir > 0 ? "up" : "down") : null);
      th.appendChild(b);
      return th;
    }

    cg.appendChild(el("col", { class: "col-name" }));
    var nameTh = headCell("name", W.t("c_name"));
    tr.appendChild(nameTh);

    visibleCols().forEach(function (c) {
      var col = el("col", { style: "width:" + colWidth(c) + "px" });
      cg.appendChild(col);
      total += colWidth(c);
      var th = headCell(c.id, W.t("c_" + c.id), c.num);
      th.appendChild(resizer(c, col));
      tr.appendChild(th);
    });

    cg.appendChild(el("col", { style: "width:" + actionsW + "px" }));
    tr.appendChild(el("th", { scope: "col", class: "c-actions" }, el("span", { class: "sr-only", text: W.t("c_actions") })));
    thead.appendChild(tr);
    tr.addEventListener("contextmenu", function (e) { e.preventDefault(); W.menu(columnItems(), { x: e.clientX, y: e.clientY, label: W.t("columns") }); });
    W.$("#grid").style.minWidth = total + "px";
  }

  function resizer(c, col) {
    var handle = el("span", { class: "resizer", role: "separator", tabindex: "0", "aria-orientation": "vertical", "aria-label": "Resize column " + W.t("c_" + c.id), "aria-valuenow": colWidth(c), "aria-valuemin": "48", "aria-valuemax": "480", title: "Resize column (drag, or use the arrow keys)" });
    function set(w) {
      w = Math.max(48, Math.min(480, Math.round(w)));
      var diff = w - colWidth(c);
      st.widths[c.id] = w;
      col.style.width = w + "px";
      var g = W.$("#grid");
      g.style.minWidth = (parseInt(g.style.minWidth, 10) + diff) + "px";
      handle.setAttribute("aria-valuenow", w);
    }
    var dirSign = function () { return document.documentElement.dir === "rtl" ? -1 : 1; };
    handle.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight") { e.preventDefault(); set(colWidth(c) + 8 * dirSign()); }
      if (e.key === "ArrowLeft") { e.preventDefault(); set(colWidth(c) - 8 * dirSign()); }
    });
    handle.addEventListener("pointerdown", function (e) {
      e.preventDefault();
      var x0 = e.clientX, w0 = colWidth(c);
      handle.setPointerCapture(e.pointerId);
      function move(ev) { set(w0 + (ev.clientX - x0) * dirSign()); }
      function up() { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); }
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
    return handle;
  }

  function columnItems() {
    return Object.keys(st.columns).map(function (id) { return id; })
      .sort(function (a, b) { return COLS.findIndex(function (c) { return c.id === a; }) - COLS.findIndex(function (c) { return c.id === b; }); })
      .map(function (id) {
        return { label: W.t("c_" + id), check: st.columns[id], action: function () { st.columns[id] = !st.columns[id]; W.rebuildList(); } };
      });
  }

  /* ---------- rows ---------- */
  function buildRow(it) {
    var r = { id: it.id, cells: {} };
    var tr = el("tr", { "data-id": it.id, tabindex: "-1" });
    r.tr = tr;
    r.check = el("input", { type: "checkbox", tabindex: "-1" });
    tr.appendChild(el("td", { class: "c-check" }, r.check));

    r.tileKind = W.kindOf(it);
    r.tile = W.tile(r.tileKind);
    r.name = W.nameNode(it.name);
    r.pmBar = el("i");
    r.pmBarBox = el("span", { class: "bar" }, r.pmBar);
    r.pmLeft = el("span");
    r.pmRight = el("span");
    var nameCol = el("div", { class: "name-col" }, el("div", { style: "display:flex;min-width:0" }, r.name),
      el("div", { class: "phone-meta" }, r.pmBarBox, el("div", { class: "meta" }, r.pmLeft, r.pmRight)));
    tr.appendChild(el("td", { class: "c-name" }, el("div", { class: "name-cell" }, r.tile, nameCol)));

    visibleCols().forEach(function (c) {
      var td = el("td", { class: "c-" + c.id + (c.num ? " num" : "") });
      var cell = { td: td };
      if (c.id === "status") {
        cell.icon = W.icon("error"); cell.text = el("span", { class: "status-text" });
        cell.sr = el("span", { class: "sr-only" });
        cell.box = el("span", { class: "status" }, cell.icon, cell.sr, cell.text);
        td.appendChild(cell.box);
      } else if (c.id === "progress") {
        cell.fill = el("i");
        cell.bar = el("span", { class: "bar", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" }, cell.fill);
        cell.pct = el("bdi", { class: "pct", dir: "ltr" });
        cell.recv = el("span", { class: "recv" });
        td.appendChild(el("span", { class: "prog" }, cell.bar, cell.pct, cell.recv));
      } else if (c.num || c.id === "site" || c.id === "folder") {
        cell.text = el("bdi", { dir: "ltr" });
        td.appendChild(cell.text);
      } else {
        cell.text = td;
      }
      r.cells[c.id] = cell;
      tr.appendChild(td);
    });

    r.act = el("button", { type: "button", class: "icon-btn q-act", tabindex: "-1" }, W.icon("pause", "ic-16"));
    r.more = el("button", { type: "button", class: "icon-btn q-more", tabindex: "-1", "aria-haspopup": "menu" }, W.icon("more", "ic-16"));
    tr.appendChild(el("td", { class: "c-actions" }, el("span", { class: "row-actions" }, r.act, r.more)));
    rows[it.id] = r;
    return r;
  }

  function quick(it) {
    if (it.state === "finished") return { icon: "todevice", label: W.t("toDevice") };
    if (it.state === "downloading" || it.state === "queued") return { icon: "pause", label: W.t("pause") };
    return { icon: "resume", label: W.t("resume") };
  }

  function updateRow(r, it) {
    var tr = r.tr;
    var offline = st.offline;
    var sel = !!st.selected[it.id];
    if (tr.getAttribute("data-state") !== it.state) tr.setAttribute("data-state", it.state);
    tr.setAttribute("aria-selected", String(sel));
    r.check.checked = sel;
    r.check.setAttribute("aria-label", "Select " + it.name);
    var tab = st.active === it.id ? "0" : "-1";
    tr.tabIndex = +tab; r.check.tabIndex = +tab; r.act.tabIndex = +tab; r.more.tabIndex = +tab;
    W.setName(r.name, it.name);
    var kind = W.kindOf(it);
    if (kind !== r.tileKind) { var t = W.tile(kind); r.tile.replaceWith(t); r.tile = t; r.tileKind = kind; }

    var p = W.pct(it), idle = it.state === "stopped" || it.state === "queued" || it.state === "error";
    var speedText = offline ? "—" : W.fmtSpeed(it.speed);
    var c = r.cells;
    if (c.status) {
      var key = W.statusKey(it);
      var reason = it.state === "error" && it.short ? W.t(it.short) : "";
      var word = reason || W.statusWord(it);
      W.setText(c.status.sr, reason ? W.statusWord(it) + ": " : "");
      c.status.box.className = "status st-" + key;
      c.status.icon.style.display = it.state === "error" ? "" : "none";
      W.setText(c.status.text, word);
      c.status.td.title = it.state === "error" ? it.error : "";
    }
    if (c.progress) {
      var has = p !== null;
      c.progress.bar.hidden = !has; c.progress.pct.hidden = !has; c.progress.recv.hidden = has;
      if (has) {
        c.progress.fill.style.width = p + "%";
        c.progress.bar.className = "bar" + (idle ? " idle" : "");
        c.progress.bar.setAttribute("aria-valuenow", Math.floor(p));
        c.progress.bar.setAttribute("aria-label", it.name);
        W.setText(c.progress.pct, W.pctText(it));
      } else W.setText(c.progress.recv, W.fmtSize(it.done));
    }
    if (c.size) W.setText(c.size.text, it.size ? W.fmtSize(it.size) : W.t("unknown"));
    if (c.speed) W.setText(c.speed.text, speedText);
    if (c.up) W.setText(c.up.text, offline ? "—" : W.fmtSpeed(it.up));
    if (c.ratio) W.setText(c.ratio.text, it.ratio === null ? "—" : it.ratio.toFixed(2));
    if (c.eta) W.setText(c.eta.text, offline ? "—" : W.fmtEta(W.eta(it)));
    if (c.added) W.setText(c.added.text, W.fmtDate(it.added));
    if (c.category) W.setText(c.category.text, W.categoryName(it.category));
    if (c.queue) W.setText(c.queue.text, W.queueName(it.queue));
    if (c.site) W.setText(c.site.text, W.site(it));
    if (c.folder) W.setText(c.folder.text, it.folder);
    if (c.description) W.setText(c.description.text, it.description || "—");

    // phone card
    r.pmBarBox.hidden = p === null;
    r.pmBar.style.width = (p || 0) + "%";
    r.pmBarBox.className = "bar" + (idle ? " idle" : "");
    var left = p === null ? W.fmtSize(it.done) + (st.lang === "de" ? " empfangen" : " received") : W.pctText(it) + " " + W.t("of") + " " + W.fmtSize(it.size);
    W.setText(r.pmLeft, left);
    var right = it.state === "downloading" ? speedText : W.statusWord(it);
    W.setText(r.pmRight, right);
    r.pmRight.className = it.state === "downloading" ? "" : "st-" + W.statusKey(it);

    var q = quick(it);
    if (r.quick !== q.icon + q.label) {
      r.quick = q.icon + q.label;
      r.act.replaceChild(W.icon(q.icon, "ic-16"), r.act.firstChild);
      r.act.title = q.label;
    }
    r.act.setAttribute("aria-label", q.label + ": " + it.name);
    r.act.disabled = offline;
    r.more.setAttribute("aria-label", W.t("more") + ": " + it.name);
    r.more.title = W.t("more");
  }

  /* ---------- filtering ---------- */
  W.inView = function (it, view) {
    view = view || st.view;
    if (view.type === "category") return it.category === view.id;
    if (view.type === "queue") return it.queue === view.id;
    if (view.id === "all") return true;
    if (view.id === "unfinished") return it.state !== "finished";
    return it.state === view.id;
  };
  function matches(it) {
    if (st.source === "torrent" && !it.torrent) return false;
    if (st.source === "web" && it.torrent) return false;
    var q = st.search.trim().toLowerCase();
    return !q || it.name.toLowerCase().indexOf(q) >= 0 || it.url.toLowerCase().indexOf(q) >= 0;
  }
  function viewItems() {
    if (st.mock === "empty") return [];
    var list = W.items.filter(function (i) { return W.inView(i) && matches(i); });
    var col = COLS.filter(function (c) { return c.id === st.sort.key; })[0];
    var get = col ? col.sort : NAME_SORT;
    var order = {};
    W.items.forEach(function (i, n) { order[i.id] = n; });
    list.sort(function (a, b) {
      var x = get(a), y = get(b);
      if (x < y) return -st.sort.dir;
      if (x > y) return st.sort.dir;
      return order[a.id] - order[b.id];
    });
    return list;
  }

  W.viewTitle = function () {
    var v = st.view;
    if (v.type === "category") return W.categoryName(v.id);
    if (v.type === "queue") return W.queueName(v.id);
    return W.t("v_" + v.id);
  };

  /*
   * soft refresh (from polling): keep membership and order while the pointer or focus
   * is inside the list, and only update cells.
   */
  W.refresh = function (opts) {
    opts = opts || {};
    var tbody = W.$("#tbody");
    var hold = opts.soft && (held || tbody.contains(document.activeElement) || !!W.$("dialog[open]"));
    if (st.mock === "loading") { renderLoading(); renderBars(0); return; }
    if (tbody.classList.contains("placeholder")) { tbody.classList.remove("placeholder"); W.clear(tbody); }

    var list = hold ? shown.map(W.item).filter(Boolean) : viewItems();
    var ids = list.map(function (i) { return i.id; });
    if (!st.active || ids.indexOf(st.active) < 0) st.active = ids[0] || null;

    var keep = {};
    ids.forEach(function (id) { keep[id] = true; });
    W.$$("tr", tbody).forEach(function (tr) { if (!keep[tr.getAttribute("data-id")]) tr.remove(); });
    var ref = tbody.firstChild;
    list.forEach(function (it) {
      var r = rows[it.id] || buildRow(it);
      updateRow(r, it);
      if (r.tr === ref) ref = ref.nextSibling;
      else tbody.insertBefore(r.tr, ref);
    });
    shown = ids;
    renderState(list.length);
    renderBars(list.length);
  };

  function renderLoading() {
    var tbody = W.$("#tbody");
    W.$("#list-state").hidden = true;
    if (tbody.classList.contains("placeholder")) return;
    tbody.classList.add("placeholder");
    W.clear(tbody);
    shown = [];
    var cols = visibleCols().length;
    for (var i = 0; i < 8; i++) {
      var tr = el("tr", { "aria-hidden": "true" });
      tr.appendChild(el("td", { class: "c-check" }));
      tr.appendChild(el("td", { class: "c-name" }, el("span", { class: "ph", style: "width:" + (40 + (i * 17) % 45) + "%" })));
      for (var c = 0; c < cols; c++) tr.appendChild(el("td", { class: "c-ph" }, el("span", { class: "ph", style: "width:" + (45 + (i * 7 + c * 13) % 40) + "%" })));
      tr.appendChild(el("td", { class: "c-actions" }));
      tbody.appendChild(tr);
    }
  }

  function renderState(count) {
    var box = W.clear(W.$("#list-state"));
    box.hidden = count > 0;
    if (count > 0) return;
    var total = st.mock === "empty" ? 0 : W.items.length;
    if (!total) {
      box.appendChild(el("p", { text: W.t("empty") }));
      box.appendChild(el("button", { type: "button", class: "btn btn-primary", onclick: function () { W.openAdd(); } }, W.icon("add", "ic-16"), el("span", { text: W.t("add") })));
    } else if (st.search.trim()) {
      box.appendChild(el("p", { text: W.t("noMatch") }));
      if (!(st.view.type === "status" && st.view.id === "all") || st.source !== "all") {
        box.appendChild(el("button", { type: "button", class: "btn", text: W.t("searchAll"), onclick: function () {
          st.source = "all"; syncSource(); W.setView("status", "all", true);
        } }));
      }
    } else {
      var k = "emptyView_" + st.view.id;
      var known = st.view.type === "status" && st.source === "all" && W.t(k) !== k;
      box.appendChild(el("p", { text: W.t(known ? k : "emptyView_other") }));
    }
  }

  /* ---------- list bar, selection bar, sidebar ---------- */
  function selectedItems() { return W.items.filter(function (i) { return st.selected[i.id]; }); }
  function syncSource() {
    W.$$("#source-filter button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-source") === st.source)); });
  }

  function renderBars(count) {
    var title = W.viewTitle();
    W.setText(W.$("#view-title"), title);
    W.setText(W.$("#view-count"), String(count));
    W.setText(W.$("#pb-view-name"), st.page === "list" ? title : st.page === "settings" ? W.t("settings") : W.t("tools"));
    var q = W.$("#btn-queue-run");
    if (st.view.type === "queue") {
      var queue = W.queues.filter(function (x) { return x.id === st.view.id; })[0];
      q.hidden = false;
      W.setText(q, W.t(queue.running ? "stopQueue" : "startQueue"));
      q.disabled = st.offline;
    } else q.hidden = true;

    var sel = selectedItems();
    var selecting = sel.length > 0 || st.selecting;
    W.$("#listbar").hidden = selecting;
    var bar = W.$("#selbar");
    bar.hidden = !selecting;
    W.$("#app").classList.toggle("has-selection", selecting);
    W.$("#app").classList.toggle("selecting", selecting);
    if (selecting) renderSelbar(bar, sel);
    if (els.headCheck) {
      var n = shown.filter(function (id) { return st.selected[id]; }).length;
      els.headCheck.checked = n > 0 && n === shown.length;
      els.headCheck.indeterminate = n > 0 && n < shown.length;
    }
    W.renderBottomBar();
  }

  function effect(label, eligible, total) {
    return eligible && eligible < total ? label + " " + eligible + " " + W.t("of") + " " + total : label;
  }
  var canResume = function (i) { return i.state === "stopped" || i.state === "error"; };
  var canPause = function (i) { return i.state === "downloading" || i.state === "queued"; };

  var selSignature = "";
  function renderSelbar(bar, sel) {
    var sig = [st.lang, st.offline, sel.length, sel.filter(canResume).length, sel.filter(canPause).length, shown.length].join("|");
    if (sig === selSignature && bar.firstChild) return;
    selSignature = sig;
    var focused = bar.contains(document.activeElement) ? document.activeElement.getAttribute("data-k") : null;
    W.clear(bar);
    bar.appendChild(el("span", { class: "sel-count", "aria-live": "polite", text: sel.length + " " + W.t("selected") }));
    function btn(k, icon, label, enabled, fn, cls) {
      var b = el("button", { type: "button", "data-k": k, class: "btn btn-small" + (cls ? " " + cls : ""), disabled: !enabled, onclick: function () { fn(b); } },
        icon ? W.icon(icon, "ic-16") : null, el("span", { text: label }));
      bar.appendChild(b);
      return b;
    }
    var n = sel.length, on = !st.offline && n > 0;
    var r = sel.filter(canResume).length, p = sel.filter(canPause).length;
    btn("all", null, W.t("selectAll"), shown.length > 0, selectAll, "sel-all");
    btn("resume", "resume", effect(W.t("resume"), r, n), on && r, function () { W.resume(sel); });
    btn("pause", "pause", effect(W.t("pause"), p, n), on && p, function () { W.pause(sel); });
    btn("queue", "queue", W.t("queue"), on, function (b) { W.menu(queueItems(sel), { anchor: b }); });
    btn("category", "category", W.t("category"), on, function (b) { W.menu(categoryItems(sel), { anchor: b }); });
    btn("move", "move", W.t("move"), on, function () { moveMany(sel); });
    btn("remove", "remove", W.t("remove"), on, function () { W.removeAsk(sel); }, "btn-danger");
    btn("more", "more", W.t("more"), n > 0, function (b) { W.menu(W.menuItems(sel), { anchor: b }); });
    bar.appendChild(el("span", { class: "grow" }));
    btn("clear", "close", W.t("clear"), true, function () { W.clearSelection(); }, "btn-quiet sel-clear");
    if (focused) { var f = bar.querySelector('[data-k="' + focused + '"]'); if (f) f.focus(); }
  }

  var STATUS_VIEWS = [["all", "queue"], ["downloading", "down"], ["queued", "schedule"], ["stopped", "pause"], ["finished", "complete"], ["error", "error"], ["unfinished", "filter"]];

  W.buildSidebar = function () {
    var nav = W.clear(W.$("#sidebar"));
    nav.appendChild(el("div", { class: "drawer-close" }, W.iconBtn("close", W.t("close"), function () { W.closeDrawer(); })));
    if (st.page === "settings") { W.settingsSidebar(nav); return; }
    function item(type, id, lead, label, extra) {
      var b = el("button", { type: "button", class: "side-item", "data-type": type, "data-id": id, onclick: function () { W.setView(type, id); } },
        lead, el("span", { class: "label", text: label, title: label }), extra || null, el("span", { class: "count" }));
      return b;
    }
    function group(title, section, children) {
      return el("div", { class: "side-group" },
        el("div", { class: "side-head" }, el("h2", { text: title }),
          section ? el("button", { type: "button", class: "side-edit", text: W.t("edit"), "aria-label": W.t("edit") + " " + title, onclick: function () { W.openSettings(section); } }) : null),
        children);
    }
    nav.appendChild(group(W.t("status"), null, STATUS_VIEWS.map(function (v) {
      return item("status", v[0], W.icon(v[1], "ic-16"), v[0] === "all" ? W.t("side_all") : W.t("v_" + v[0]));
    })));
    nav.appendChild(group(W.t("categories"), "categories", W.categories.map(function (c) {
      return item("category", c.id, W.tile(c.kind, true), c.name);
    })));
    nav.appendChild(group(W.t("queues"), "queues", W.queues.map(function (q) {
      return item("queue", q.id, W.icon("queue", "ic-16"), q.name,
        q.running ? el("span", { class: "dot", title: "Running" }, el("span", { class: "sr-only", text: "Running" })) : null);
    })));
    if (st.page === "tool") {
      nav.appendChild(group(W.t("tools"), null, W.toolList.map(function (t) {
        return el("button", { type: "button", class: "side-item", "data-tool": t.id, onclick: function () { W.openTool(t.id); } },
          W.icon(t.icon, "ic-16"), el("span", { class: "label", text: t.name }));
      })));
      nav.insertBefore(nav.lastChild, nav.children[1]);
    }
    W.updateSidebar();
  };

  W.updateSidebar = function () {
    if (st.page === "settings") return;
    W.$$("#sidebar .side-item").forEach(function (b) {
      var type = b.getAttribute("data-type"), id = b.getAttribute("data-id");
      if (!type) { b.setAttribute("aria-current", String(st.page === "tool" && b.getAttribute("data-tool") === st.tool)); return; }
      var current = st.page === "list" && st.view.type === type && st.view.id === id;
      b.setAttribute("aria-current", String(current));
      var n = st.mock === "empty" || st.mock === "loading" ? 0 : W.items.filter(function (i) { return W.inView(i, { type: type, id: id }); }).length;
      W.setText(b.querySelector(".count"), String(n));
    });
  };

  W.setView = function (type, id, keepSearch) {
    st.view = { type: type, id: id };
    st.selected = {}; st.selecting = false; st.active = null;
    if (!keepSearch && !W.isPhone()) { /* search stays, it filters within the view */ }
    W.showPage("list");
    W.closeDrawer();
    W.$("#list-scroll").scrollTop = 0;
    W.refresh();
    W.updateSidebar();
  };

  W.rebuildList = function () {
    var tbody = W.$("#tbody");
    var hadFocus = tbody.contains(document.activeElement);
    rows = {}; W.clear(tbody); tbody.classList.remove("placeholder");
    selSignature = "";
    buildHead();
    W.refresh();
    if (hadFocus && st.active && rows[st.active]) rows[st.active].tr.focus();
  };

  W.rowFor = function (id) { return rows[id] && rows[id].tr.isConnected ? rows[id].tr : null; };
  W.listFallbackFocus = function () {
    if (st.page !== "list") return W.$("#content button");
    return (st.active && W.rowFor(st.active)) || W.$("#btn-add");
  };

  /* ---------- selection ---------- */
  function setSelected(id, on) { if (on) st.selected[id] = true; else delete st.selected[id]; }
  function selectAll() { shown.forEach(function (id) { st.selected[id] = true; }); W.refresh({ soft: true }); }
  W.clearSelection = function () { st.selected = {}; st.selecting = false; W.refresh({ soft: true }); };
  function rangeTo(id) {
    var a = shown.indexOf(st.anchor), b = shown.indexOf(id);
    if (a < 0) a = b;
    for (var i = Math.min(a, b); i <= Math.max(a, b); i++) st.selected[shown[i]] = true;
  }
  function toggle(id) { setSelected(id, !st.selected[id]); st.anchor = id; W.refresh({ soft: true }); }
  W.selectIds = function (ids) { ids.forEach(function (id) { st.selected[id] = true; }); W.refresh(); };

  /* ---------- actions ---------- */
  function after() { W.refresh({ soft: true }); W.updateSidebar(); W.updateWindow(); W.updateHeader(); }
  W.afterAction = after;
  W.resume = function (items) {
    items.filter(canResume).forEach(function (i) { i.state = "downloading"; i.error = ""; i.short = ""; i.speed = i.baseSpeed; W.log(i, "Resumed"); });
    after();
  };
  W.pause = function (items) {
    items.filter(canPause).forEach(function (i) { i.state = "stopped"; i.speed = 0; i.up = 0; W.log(i, "Paused"); });
    after();
  };
  W.log = function (it, text) {
    if (!it.log) it.log = [["14:10", "Added"], ["14:10", "Connected to the server"]];
    var d = new Date();
    it.log.push([("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2), text]);
  };
  W.removeItems = function (items) {
    var ids = items.map(function (i) { return i.id; });
    W.items = W.items.filter(function (i) { return ids.indexOf(i.id) < 0; });
    ids.forEach(function (id) { delete st.selected[id]; delete rows[id]; });
    st.selecting = false;
    shown = shown.filter(function (id) { return ids.indexOf(id) < 0; });
    W.refresh(); W.updateSidebar(); W.updateHeader();
  };
  W.removeAsk = function (items, then) {
    if (!items.length || st.offline) return;
    var one = items.length === 1;
    W.confirm({
      title: one ? "Remove this download?" : "Remove " + items.length + " downloads?",
      lines: one ? [{ strong: items[0].name }, "It is taken off the list. Files stay on the server unless you choose otherwise."] : ["They are taken off the list. Files stay on the server unless you choose otherwise."],
      check: one ? "Also delete the file from the server" : "Also delete the files from the server",
      ok: W.t("remove"), danger: true, fallback: W.listFallbackFocus,
      then: function (del) {
        if (then) then();
        W.removeItems(items);
        W.toast(del ? "Removed, and deleted from the server" : "Removed from the list");
        var f = W.listFallbackFocus(); if (f) f.focus();
      }
    });
  };
  function categoryItems(items) {
    return W.categories.map(function (c) {
      return { label: c.name, radio: true, check: items.every(function (i) { return i.category === c.id; }), action: function () {
        items.forEach(function (i) { i.category = c.id; i.folder = c.folder; });
        after(); W.toast("Moved to " + c.name);
      } };
    });
  }
  function queueItems(items) {
    return [{ id: "", name: "No queue" }].concat(W.queues).map(function (q) {
      return { label: q.name, radio: true, check: items.every(function (i) { return i.queue === q.id; }), action: function () {
        items.forEach(function (i) {
          if (i.state === "finished") return;
          i.queue = q.id;
          if (q.id && i.state === "stopped") i.state = "queued";
          if (!q.id && i.state === "queued") i.state = "stopped";
        });
        after(); W.toast(q.id ? "Added to " + q.name : "Removed from queue");
      } };
    });
  }
  function moveMany(items) {
    W.prompt({ title: "Move " + items.length + " downloads", label: "Folder on the server", value: items[0].folder, ok: "Move", then: function (v) {
      items.forEach(function (i) { i.folder = v; }); after(); W.toast("Moved");
    } });
  }
  function rename(it) {
    W.prompt({ title: "Move or rename", label: "File name", value: it.name, then: function (v) { it.name = v; after(); W.toast("Renamed"); } });
  }
  W.replaceLink = function (it) {
    W.prompt({ title: "Replace link", label: "New address", value: it.url, ok: "Replace link", then: function (v) {
      it.url = v;
      if (it.state === "error") { it.state = "stopped"; it.error = ""; it.short = ""; }
      W.log(it, "Address replaced");
      after(); W.toast("Address replaced");
    } });
  };
  W.copyText = function (text) {
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { W.toast("Copied"); }, function () { W.toast("Couldn't copy"); });
    } else W.toast("Copying needs a secure connection — not part of this mock-up");
  };
  function again(it) { it.state = "downloading"; it.done = 0; it.speed = it.baseSpeed; it.error = ""; it.short = ""; W.log(it, "Started again"); after(); }

  /* Right-click menu, identical to More. */
  W.menuItems = function (items) {
    var one = items.length === 1 ? items[0] : null;
    var off = st.offline ? "The server is unreachable" : "";
    var out = [];
    function sep() { if (out.length && !out[out.length - 1].sep) out.push({ sep: true }); }
    var r = items.filter(canResume).length, p = items.filter(canPause).length, n = items.length;

    if (one) {
      out.push({ label: W.t("open"), icon: "preview", action: function () { W.openWindow(one.id); } });
      if (canPause(one)) out.push({ label: W.t("pause"), icon: "pause", disabled: off, action: function () { W.pause([one]); } });
      else out.push({ label: W.t("resume"), icon: "resume", disabled: off || (one.state === "finished" ? "Already finished" : ""), action: function () { W.resume([one]); } });
      if (!one.torrent) out.push({ label: W.t("again"), icon: "refresh", disabled: off || (one.state === "downloading" ? "Still downloading" : ""), action: function () { again(one); } });
    } else {
      out.push({ label: effect(W.t("resume"), r, n), icon: "resume", disabled: off || (r ? "" : "Nothing selected is stopped"), action: function () { W.resume(items); } });
      out.push({ label: effect(W.t("pause"), p, n), icon: "pause", disabled: off || (p ? "" : "Nothing selected is running"), action: function () { W.pause(items); } });
    }
    sep();
    var fin = items.filter(function (i) { return i.state === "finished"; }).length;
    out.push({ label: effect(W.t("toDevice"), fin, n), icon: "todevice", disabled: off || (fin ? "" : "Available when finished"), action: W.notBuilt });
    if (one && /video|music|image|document/.test(W.kindOf(one)) && !one.folderItem) {
      out.push({ label: W.t("preview"), icon: "preview", disabled: off || (one.state === "finished" ? "" : "Available when finished"), action: W.notBuilt });
    }
    sep();
    if (one) out.push({ label: W.t("moveRename"), icon: "move", disabled: off || (one.state === "downloading" ? "Pause it first" : ""), action: function () { rename(one); } });
    else out.push({ label: W.t("move"), icon: "move", disabled: off, action: function () { moveMany(items); } });
    out.push({ label: W.t("category"), icon: "category", disabled: off, submenu: categoryItems(items) });
    out.push({ label: W.t("queue"), icon: "queue", disabled: off || (fin === n ? "Already finished" : ""), submenu: queueItems(items) });
    if (one && !one.torrent) out.push({ label: W.t("replaceLink"), icon: "link", disabled: off || (one.state === "finished" ? "Already finished" : ""), action: function () { W.replaceLink(one); } });
    if (one) {
      sep();
      out.push({ label: W.t(one.torrent ? "copyMagnet" : "copyLink"), icon: one.torrent ? "magnet" : "copy", action: function () { W.copyText(one.url); } });
      if (!one.folderItem) out.push({ label: W.t("verify"), icon: "checksum", disabled: off || (one.state === "finished" ? "" : "Available when finished"), action: W.notBuilt });
      if (one.torrent) {
        sep();
        out.push({ label: W.t("recheck"), icon: "refresh", disabled: off, action: W.notBuilt });
        out.push({ label: W.t("reannounce"), icon: "feed", disabled: off || (one.state === "downloading" || one.seeding ? "" : "Start the torrent first"), action: function () { W.log(one, "Reannounced to trackers"); W.toast("Reannounced"); } });
        out.push({ label: W.t("saveTorrent"), icon: "todevice", disabled: off, action: W.notBuilt });
      }
      if (W.kindOf(one) === "archive" && !one.torrent) {
        sep();
        out.push({ label: W.t("test"), icon: "complete", disabled: off || (one.state === "finished" ? "" : "Available when finished"), action: W.notBuilt });
        out.push({ label: W.t("extract"), icon: "archive", disabled: off || (one.state === "finished" ? "" : "Available when finished"), action: W.notBuilt });
      }
    }
    sep();
    out.push({ label: W.t("remove"), icon: "remove", danger: true, disabled: off, action: function () { W.removeAsk(items); } });
    return out;
  };

  function targetsFor(id) {
    return st.selected[id] ? selectedItems() : [W.item(id)];
  }

  function listMenu(anchor) {
    var off = st.offline ? "The server is unreachable" : "";
    var here = st.mock === "empty" ? [] : W.items.filter(function (i) { return W.inView(i) && matches(i); });
    var fin = here.filter(function (i) { return i.state === "finished"; });
    var items = [
      { label: W.t("resumeAll"), icon: "resume", disabled: off || (here.some(canResume) ? "" : "Nothing to resume"), action: function () { W.resume(here); } },
      { label: W.t("stopAll"), icon: "stop", disabled: off || (here.some(canPause) ? "" : "Nothing is running"), action: function () { W.pause(here); } },
      { sep: true },
      { label: W.t("deleteCompleted"), icon: "remove", disabled: off || (fin.length ? "" : "Nothing has finished"), action: function () {
        W.confirm({ title: "Delete " + fin.length + " completed downloads?", lines: ["They are taken off the list. The files stay on the server."], ok: W.t("deleteCompleted"), danger: true, fallback: W.listFallbackFocus, then: function () { W.removeItems(fin); W.toast("Removed " + fin.length); } });
      } },
      { label: W.t("deleteMissing"), icon: "warning", disabled: off, action: W.notBuilt },
      { sep: true },
      { label: W.t("import"), icon: "up", disabled: off, action: W.notBuilt },
      { label: W.t("export"), icon: "down", disabled: off, action: W.notBuilt }
    ];
    if (W.isPhone()) {
      var keys = [["added", W.t("c_added")], ["name", W.t("c_name")], ["size", W.t("c_size")], ["progress", W.t("c_progress")], ["status", W.t("c_status")]];
      items.unshift(
        { label: W.t("select"), icon: "complete", action: function () { st.selecting = true; W.refresh({ soft: true }); } },
        { label: W.t("sortBy"), icon: "sort", submenu: keys.map(function (k) {
          return { label: k[1], radio: true, check: st.sort.key === k[0], action: function () { st.sort = { key: k[0], dir: k[0] === "name" || k[0] === "status" ? 1 : -1 }; buildHead(); W.refresh(); } };
        }) },
        { sep: true });
    }
    W.menu(items, { anchor: anchor, label: W.t("list") });
  }
  W.selectionMenu = function (anchor) { W.menu(W.menuItems(selectedItems()), { anchor: anchor }); };
  W.selectedItems = selectedItems;

  /* ---------- events ---------- */
  function focusRow(id, extend) {
    if (!id) return;
    var prev = st.active;
    st.active = id;
    if (extend) { if (!st.anchor) st.anchor = prev; rangeTo(id); }
    W.refresh({ soft: true });
    var tr = rows[id].tr;
    tr.focus({ preventScroll: true });
    tr.scrollIntoView({ block: "nearest" });
    // keep clear of the sticky header
    var sc = W.$("#list-scroll");
    if (tr.offsetTop < sc.scrollTop + 28) sc.scrollTop = tr.offsetTop - 28;
  }

  W.initList = function () {
    var tbody = W.$("#tbody");
    var press = null, longPressed = false;

    tbody.addEventListener("click", function (e) {
      var tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      var id = tr.getAttribute("data-id"), r = rows[id], it = W.item(id);
      st.active = id;
      if (longPressed) { longPressed = false; e.preventDefault(); W.refresh({ soft: true }); return; }
      if (e.target === r.check) {
        if (e.shiftKey) rangeTo(id); else { setSelected(id, r.check.checked); st.anchor = id; }
        W.refresh({ soft: true }); return;
      }
      if (e.target.closest(".c-check")) { toggle(id); return; }
      if (r.act.contains(e.target)) {
        if (it.state === "finished") W.notBuilt();
        else if (canPause(it)) W.pause([it]); else W.resume([it]);
        return;
      }
      if (r.more.contains(e.target)) { W.menu(W.menuItems(targetsFor(id)), { anchor: r.more, fallback: W.listFallbackFocus }); return; }
      if (e.shiftKey) { rangeTo(id); W.refresh({ soft: true }); return; }
      if (e.ctrlKey || e.metaKey || st.selecting) { toggle(id); return; }
      W.refresh({ soft: true });
      W.openWindow(id, tr);
    });
    tbody.addEventListener("mousedown", function (e) { if (e.shiftKey) e.preventDefault(); });

    tbody.addEventListener("contextmenu", function (e) {
      var tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      e.preventDefault();
      var id = tr.getAttribute("data-id");
      if (longPressed || (W.isPhone() && e.pointerType !== "mouse" && e.button !== 2)) return;
      st.active = id;
      W.refresh({ soft: true });
      tr.focus({ preventScroll: true });
      var x = e.clientX, y = e.clientY;
      if (!x && !y) { var b = tr.getBoundingClientRect(); x = b.left + 80; y = b.bottom; }
      W.menu(W.menuItems(targetsFor(id)), { x: x, y: y, returnFocus: tr, fallback: W.listFallbackFocus });
    });

    // long press selects on phones
    tbody.addEventListener("pointerdown", function (e) {
      longPressed = false;
      var tr = e.target.closest("tr[data-id]");
      if (!tr || e.pointerType === "mouse" && !W.isPhone() || e.target.closest("button, input")) return;
      press = { x: e.clientX, y: e.clientY, t: setTimeout(function () {
        longPressed = true; st.selecting = true; toggle(tr.getAttribute("data-id"));
        press = null;
      }, 500) };
    });
    function cancelPress() { if (press) { clearTimeout(press.t); press = null; } }
    tbody.addEventListener("pointerup", cancelPress);
    tbody.addEventListener("pointercancel", cancelPress);
    tbody.addEventListener("pointermove", function (e) { if (press && (Math.abs(e.clientX - press.x) > 8 || Math.abs(e.clientY - press.y) > 8)) cancelPress(); });

    tbody.addEventListener("keydown", function (e) {
      var tr = e.target.closest("tr[data-id]");
      if (!tr) return;
      var id = tr.getAttribute("data-id"), i = shown.indexOf(id);
      var onRow = e.target === tr || e.target.type === "checkbox";
      if (e.key === "ArrowDown") { e.preventDefault(); focusRow(shown[Math.min(shown.length - 1, i + 1)], e.shiftKey); }
      else if (e.key === "ArrowUp") { e.preventDefault(); focusRow(shown[Math.max(0, i - 1)], e.shiftKey); }
      else if (e.key === "Home") { e.preventDefault(); focusRow(shown[0], e.shiftKey); }
      else if (e.key === "End") { e.preventDefault(); focusRow(shown[shown.length - 1], e.shiftKey); }
      else if (e.key === " " && onRow) { e.preventDefault(); toggle(id); }
      else if (e.key === "Enter" && e.target === tr) { e.preventDefault(); W.openWindow(id, tr); }
      else if (e.key === "Delete") { e.preventDefault(); W.removeAsk(targetsFor(id)); }
      else if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
        e.preventDefault();
        var b = tr.getBoundingClientRect();
        W.menu(W.menuItems(targetsFor(id)), { x: document.documentElement.dir === "rtl" ? b.right - 80 : b.left + 80, y: b.bottom, returnFocus: tr, fallback: W.listFallbackFocus });
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") { e.preventDefault(); selectAll(); }
      else if (e.key === "Escape" && (st.selecting || selectedItems().length)) { e.preventDefault(); W.clearSelection(); }
    });
    tbody.addEventListener("focusin", function (e) {
      var tr = e.target.closest("tr[data-id]");
      if (tr && st.active !== tr.getAttribute("data-id")) { st.active = tr.getAttribute("data-id"); W.refresh({ soft: true }); }
    });

    var scroller = W.$("#list-scroll");
    scroller.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") held = true; });
    scroller.addEventListener("pointerleave", function () { held = false; W.refresh({ soft: true }); });

    W.$$("#source-filter button").forEach(function (b) {
      b.addEventListener("click", function () { st.source = b.getAttribute("data-source"); syncSource(); W.refresh(); });
    });
    W.$("#btn-list").addEventListener("click", function () { listMenu(this); });
    W.$("#btn-columns").addEventListener("click", function () { W.menu(columnItems(), { anchor: this, label: W.t("columns") }); });
    W.$("#btn-queue-run").addEventListener("click", function () {
      var q = W.queues.filter(function (x) { return x.id === st.view.id; })[0];
      q.running = !q.running;
      var mine = W.items.filter(function (i) { return i.queue === q.id; });
      if (q.running) {
        mine.filter(function (i) { return i.state === "queued"; }).slice(0, q.concurrent).forEach(function (i) { i.state = "downloading"; i.speed = i.baseSpeed; });
      } else mine.filter(function (i) { return i.state === "downloading"; }).forEach(function (i) { i.state = "queued"; i.speed = 0; });
      W.buildSidebar(); after();
      W.toast(q.running ? q.name + " started" : q.name + " stopped");
    });
    W.$("#btn-retry-fail").addEventListener("click", function () { W.setMock("normal"); });
    buildHead();
  };

  W.sortKey = function (key, dir) { st.sort = { key: key, dir: dir }; buildHead(); W.refresh(); };
})();
