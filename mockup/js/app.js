/* Wiring: pages, header, theme, drawer, mock-up menu, simulated progress, URL hash states. */
(function () {
  "use strict";
  var W = window.WM, el = W.el, st = W.state, MB = W.units.MB;
  var root = document.documentElement;
  var dark = window.matchMedia("(prefers-color-scheme: dark)");

  /* ---------- theme ---------- */
  W.setTheme = function (theme, noStore) {
    st.theme = theme;
    root.setAttribute("data-theme", theme === "system" ? (dark.matches ? "dark" : "light") : theme);
    if (!noStore) W.store.set("theme", theme);
  };
  if (dark.addEventListener) dark.addEventListener("change", function () { if (st.theme === "system") W.setTheme("system", true); });

  /* ---------- pages ---------- */
  var listScroll = 0;
  W.showPage = function (page) {
    var was = st.page;
    if (was === "list" && page !== "list") listScroll = W.$("#list-scroll").scrollTop;
    st.page = page;
    W.$("#view-list").hidden = page !== "list";
    W.$("#view-settings").hidden = page !== "settings";
    W.$("#view-tool").hidden = page !== "tool";
    W.$("#app").classList.remove("search-open");
    if (was !== page || page === "tool") {
      W.buildSidebar();
      if (page !== "list") { st.selected = {}; st.selecting = false; W.$("#app").classList.remove("selecting", "has-selection"); }
      W.renderBottomBar();
    }
  };
  W.backToList = function () {
    W.showPage("list");
    W.closeDrawer();
    W.refresh();
    W.$("#list-scroll").scrollTop = listScroll;
    W.updateSidebar();
  };

  /* ---------- drawer ---------- */
  var drawerOpener = null;
  W.openDrawer = function () {
    drawerOpener = document.activeElement;
    W.$("#app").classList.add("drawer-open");
    W.$("#drawer-scrim").hidden = false;
    W.$("#content").inert = true;
    W.$("#topbar").inert = true;
    W.$("#phonebar").inert = true;
    W.$("#bottombar").inert = true;
    var f = W.$('#sidebar [aria-current="true"]') || W.$("#sidebar .side-item");
    if (f) f.focus();
  };
  W.closeDrawer = function () {
    if (!W.$("#app").classList.contains("drawer-open")) return;
    W.$("#app").classList.remove("drawer-open");
    W.$("#drawer-scrim").hidden = true;
    ["#content", "#topbar", "#phonebar", "#bottombar"].forEach(function (s) { W.$(s).inert = false; });
    if (drawerOpener && drawerOpener.isConnected) drawerOpener.focus();
  };

  /* ---------- phone bottom bar ---------- */
  var bottomSig = "";
  W.renderBottomBar = function () {
    var bar = W.$("#bottombar");
    var sel = W.selectedItems ? W.selectedItems() : [];
    var selecting = st.page === "list" && (sel.length > 0 || st.selecting);
    var sig = [selecting, st.page, st.lang, st.offline, sel.length, sel.map(function (i) { return i.state; }).join()].join("|");
    if (sig === bottomSig) return;
    bottomSig = sig;
    var focused = bar.contains(document.activeElement) ? document.activeElement.getAttribute("data-k") : null;
    W.clear(bar);
    function b(k, icon, label, fn, disabled, current) {
      bar.appendChild(el("button", { type: "button", "data-k": k, disabled: disabled, "aria-current": current ? "true" : null, onclick: function () { fn(this); } }, W.icon(icon), el("span", { text: label })));
    }
    if (selecting) {
      var canR = sel.some(function (i) { return i.state === "stopped" || i.state === "error"; });
      var canP = sel.some(function (i) { return i.state === "downloading" || i.state === "queued"; });
      b("resume", "resume", W.t("resume"), function () { W.resume(sel); }, st.offline || !canR);
      b("pause", "pause", W.t("pause"), function () { W.pause(sel); }, st.offline || !canP);
      b("remove", "remove", W.t("remove"), function () { W.removeAsk(sel); }, st.offline || !sel.length);
      b("more", "more", W.t("more"), function (btn) { W.selectionMenu(btn); }, !sel.length);
    } else {
      b("downloads", "down", W.t("downloads"), function () { W.backToList(); }, false, st.page === "list");
      b("add", "add", W.t("add"), function () { W.openAdd(); }, st.offline);
      b("tools", "tools", W.t("tools"), toolsMenu, false, st.page === "tool");
      b("settings", "settings", W.t("settings"), function () { W.openSettings(); }, false, st.page === "settings");
    }
    if (focused) { var f = bar.querySelector('[data-k="' + focused + '"]'); if (f && !f.disabled) f.focus(); }
  };

  /* ---------- header ---------- */
  function totals() {
    var down = 0, up = 0;
    W.items.forEach(function (i) { down += i.speed; up += i.up; });
    if (st.mock === "empty") return { down: 0, up: 0 };
    return { down: down, up: up };
  }
  W.updateHeader = function () {
    var t = totals();
    var off = st.offline || st.mock === "loading";
    var down = off ? "—" : t.down ? W.fmtSpeed(t.down) : "0 KB/s";
    W.setText(W.$("#speed-down"), down);
    W.$("#speed-up-wrap").hidden = off || !t.up;
    W.setText(W.$("#speed-up"), W.fmtSpeed(t.up));
    W.setText(W.$("#pb-speed-fig"), down);
    W.setText(W.$("#free-space"), off ? "" : "305 GB " + W.t("free"));
    W.$("#btn-speed").setAttribute("aria-label", "Speed: download " + down + (t.up && !off ? ", upload " + W.fmtSpeed(t.up) : ""));
    W.$("#btn-add").disabled = st.offline;
  };

  function toolsMenu(anchor) {
    W.menu(W.toolList.map(function (t) { return { label: t.name, icon: t.icon, action: function () { W.openTool(t.id); } }; }), { anchor: anchor, label: W.t("tools") });
  }
  function themeItems() {
    return [["system", "System"], ["light", "Light"], ["dark", "Dark"]].map(function (t) {
      return { label: t[1], radio: true, check: st.theme === t[0], action: function () { W.setTheme(t[0]); } };
    });
  }
  function accountMenu(anchor) {
    W.menu([
      { label: "Theme", submenu: themeItems() },
      { label: "Language", submenu: [["en", "English"], ["de", "Deutsch"]].map(function (l) { return { label: l[1], radio: true, check: st.lang === l[0], action: function () { setLang(l[0]); } }; }) },
      { label: "Keyboard shortcuts", action: shortcuts },
      { sep: true },
      { label: "Sign out", icon: "lock", action: function () { W.setMock("expired", true); } }
    ], { anchor: anchor, label: W.t("account") });
  }
  function shortcuts() {
    var rows = [["Arrows", "Move between downloads"], ["Space", "Select"], ["Enter", "Open the download window"], ["Shift+F10", "Open the menu"], ["Delete", "Remove (asks first)"], ["/", "Search"], ["Ctrl+A", "Select everything in the view"], ["Esc", "Close or clear the selection"]];
    W.box("Keyboard shortcuts", el("dl", { class: "facts", style: "display:grid;grid-template-columns:96px 1fr;gap:4px 12px;margin:0" },
      rows.map(function (r) { return [el("dt", null, el("strong", { text: r[0] })), el("dd", { style: "margin:0", text: r[1] })]; })), null, {});
  }

  /* ---------- language and direction ---------- */
  function setLang(lang) {
    st.lang = lang;
    W.applyStaticText();
    bottomSig = "";
    W.buildSidebar();
    W.rebuildList();
    W.updateHeader();
  }
  function setDir(dir) { root.dir = dir; W.refresh(); }

  /* ---------- mock-up states ---------- */
  var signin = null;
  function showSignIn() {
    var pass = el("input", { type: "password", id: "signin-pass", autocomplete: "current-password" });
    var go = el("button", { type: "submit", class: "btn btn-primary", text: "Sign in" });
    var form = el("form", { style: "display:flex;flex-direction:column;gap:12px" },
      el("p", { text: "Your session expired. Sign in again. Unsaved drafts were cleared." }),
      el("div", { class: "field" }, el("label", { for: "signin-user", text: "Username" }), el("input", { type: "text", id: "signin-user", value: "owner", autocomplete: "username" })),
      el("div", { class: "field" }, el("label", { for: "signin-pass", text: "Password" }), pass),
      el("p", { class: "muted", text: "Any password works in this mock-up." }),
      go);
    var dlg = el("dialog", { class: "box", "aria-labelledby": "signin-title" },
      el("div", { class: "dlg-head" }, el("h2", { id: "signin-title", text: "Sign in to Webmister" })),
      el("div", { class: "dlg-body" }, form));
    form.addEventListener("submit", function (e) { e.preventDefault(); pass.value = ""; signin = null; dlg.close(); dlg.remove(); st.mock = "normal"; apply(); W.$("#btn-add").focus(); });
    // signing in is the only way out
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); });
    dlg.addEventListener("close", function () { if (signin === dlg) { dlg.showModal(); pass.focus(); } });
    signin = dlg;
    document.body.appendChild(dlg);
    dlg.showModal();
    pass.focus();
  }

  function apply() {
    var mode = st.mock;
    st.offline = mode === "offline";
    W.$("#offline-strip").hidden = !st.offline;
    W.$("#failbar").hidden = mode !== "failed";
    bottomSig = "";
    W.rebuildList();
    W.updateSidebar();
    W.updateHeader();
    W.updateWindow();
  }
  W.setMock = function (mode) {
    if (signin) { var d = signin; signin = null; d.close(); d.remove(); }
    st.mock = mode;
    st.selected = {}; st.selecting = false;
    if (mode !== "normal") { W.closeMenu(); W.closeWindow(); if (st.page !== "list") W.backToList(); }
    if (mode === "expired") {
      W.$$("dialog[open]").forEach(function (x) { x.close(); });
      W.resetAddDraft();
      W.winDrafts = {};
      W.clearSettingsDrafts();
      st.search = ""; W.$("#search").value = "";
      st.offline = false;
      apply();
      showSignIn();
      return;
    }
    apply();
  };

  function mockMenu(anchor) {
    var states = [["normal", "Normal"], ["loading", "Loading"], ["empty", "Empty list"], ["offline", "Offline"], ["failed", "Request failed"], ["expired", "Expired session"]];
    W.menu([{ heading: "State" }].concat(states.map(function (s) {
      return { label: s[1], radio: true, check: st.mock === s[0], action: function () { W.setMock(s[0]); } };
    }), [
      { sep: true },
      { label: "German labels", check: st.lang === "de", action: function () { setLang(st.lang === "de" ? "en" : "de"); } },
      { label: "Right-to-left layout", check: root.dir === "rtl", action: function () { setDir(root.dir === "rtl" ? "ltr" : "rtl"); } },
      { label: "Theme", submenu: themeItems() },
      { sep: true },
      { label: "Freeze simulated progress", check: st.frozen, action: function () { st.frozen = !st.frozen; } },
      { label: "Reset the mock-up", action: function () { location.hash = ""; location.reload(); } }
    ]), { anchor: anchor, label: "Mock-up" });
  }

  /* ---------- simulated progress ---------- */
  function tick() {
    if (st.frozen || st.offline || st.mock !== "normal") return;
    var running = W.items.filter(function (i) { return i.state === "downloading"; });
    var changed = false;
    running.forEach(function (i) { i.speed = i.baseSpeed * (0.88 + Math.random() * 0.24); if (i.limit && i.limit.on) i.speed = Math.min(i.speed, i.limit.value * 1024); });
    var total = running.reduce(function (s, i) { return s + i.speed; }, 0);
    if (st.globalLimit.on && total > st.globalLimit.value * 1024) {
      var k = st.globalLimit.value * 1024 / total;
      running.forEach(function (i) { i.speed *= k; });
    }
    running.forEach(function (i) {
      i.done += i.speed;
      if (i.size && i.done >= i.size) {
        i.done = i.size; i.speed = 0; i.state = "finished"; changed = true; W.log(i, "Download complete");
      }
    });
    W.items.forEach(function (i) { if (i.up) i.up = Math.max(0.1 * MB, i.up * (0.9 + Math.random() * 0.2)); if (i.up > 3 * MB) i.up = 1.2 * MB; });
    sample();
    W.refresh({ soft: true });
    W.updateHeader();
    W.updateWindow();
    W.speedPanelTick();
    if (changed) W.updateSidebar();
  }
  function sample() {
    st.speedSamples.push(totals().down);
    if (st.speedSamples.length > 60) st.speedSamples.shift();
  }

  /* ---------- wiring ---------- */
  function init() {
    W.setTheme(W.store.get("theme") || "system", true);
    W.applyStaticText();
    W.initList();
    W.buildSidebar();

    W.$("#btn-add").addEventListener("click", function () { W.openAdd(); });
    W.$("#btn-tools").addEventListener("click", function () { toolsMenu(this); });
    W.$("#btn-settings").addEventListener("click", function () { if (st.page === "settings") W.backToList(); else W.openSettings(); });
    W.$("#btn-account").addEventListener("click", function () { accountMenu(this); });
    W.$("#btn-speed").addEventListener("click", function () { W.openSpeedPanel(this); });
    W.$("#pb-speed").addEventListener("click", function () { W.openSpeedPanel(this); });
    W.$("#pb-view").addEventListener("click", function () { W.openDrawer(); });
    W.$("#btn-drawer").addEventListener("click", function () { W.openDrawer(); });
    W.$("#drawer-scrim").addEventListener("click", W.closeDrawer);
    W.$("#btn-mock").addEventListener("click", function () { mockMenu(this); });
    W.$("#demo-close").addEventListener("click", function () { W.$("#demo-note").hidden = true; W.$("#btn-mock").focus(); });
    W.$("#btn-retry-offline").addEventListener("click", function () { W.setMock("normal"); });

    var search = W.$("#search");
    search.addEventListener("input", function () {
      st.search = search.value;
      if (st.page !== "list") W.backToList(); else W.refresh();
      search.focus();
    });
    search.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (search.value) { e.preventDefault(); search.value = ""; st.search = ""; W.refresh(); }
        else if (W.$("#app").classList.contains("search-open")) closeSearch();
      }
    });
    function closeSearch() {
      W.$("#app").classList.remove("search-open");
      W.$("#pb-search").setAttribute("aria-expanded", "false");
      W.$("#pb-search").focus();
    }
    W.$("#pb-search").addEventListener("click", function () {
      if (st.page !== "list") W.backToList();
      W.$("#app").classList.add("search-open");
      this.setAttribute("aria-expanded", "true");
      search.focus();
    });
    search.addEventListener("blur", function () { if (!search.value) { W.$("#app").classList.remove("search-open"); W.$("#pb-search").setAttribute("aria-expanded", "false"); } });

    document.addEventListener("keydown", function (e) {
      if (W.$("dialog[open]")) return;
      var tag = e.target.tagName;
      var typing = /INPUT|TEXTAREA|SELECT/.test(tag) && e.target.type !== "checkbox";
      if (e.key === "Escape" && W.$("#app").classList.contains("drawer-open")) { e.preventDefault(); W.closeDrawer(); }
      else if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        if (W.isPhone()) W.$("#pb-search").click(); else search.focus();
      }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && !typing && st.page === "list" && !e.defaultPrevented) {
        e.preventDefault();
        W.selectIds(W.$$("#tbody tr[data-id]").map(function (tr) { return tr.getAttribute("data-id"); }));
      }
    });

    // pasting outside a field, or dropping anywhere, opens Add filled in
    document.addEventListener("paste", function (e) {
      if (/INPUT|TEXTAREA/.test(e.target.tagName) || W.$("dialog[open]")) return;
      var text = e.clipboardData && e.clipboardData.getData("text");
      if (text && text.trim()) { e.preventDefault(); W.openAdd(text.trim()); }
    });
    var hint = W.$("#drop-hint"), depth = 0;
    function wanted(e) { var t = e.dataTransfer && e.dataTransfer.types; return t && (t.indexOf("Files") >= 0 || t.indexOf("text/uri-list") >= 0 || t.indexOf("text/plain") >= 0) && t.indexOf("text/x-queue") < 0; }
    document.addEventListener("dragenter", function (e) { if (wanted(e)) { depth++; hint.hidden = false; } });
    document.addEventListener("dragleave", function () { if (depth && !--depth) hint.hidden = true; });
    document.addEventListener("dragover", function (e) { if (wanted(e)) e.preventDefault(); });
    document.addEventListener("drop", function (e) {
      depth = 0; hint.hidden = true;
      if (!wanted(e)) return;
      e.preventDefault();
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) {
        if (/\.torrent$/i.test(f.name)) W.openAdd("", { file: f.name });
        else W.toast("Only torrent files can be dropped");
        return;
      }
      var text = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
      if (text) W.openAdd(text.trim());
    });
    document.addEventListener("dragend", function () { depth = 0; hint.hidden = true; });

    var lastBand = band();
    function band() { var w = window.innerWidth; return w <= 640 ? 0 : w < 900 ? 1 : w < 980 ? 2 : w <= 1100 ? 3 : 4; }
    window.addEventListener("resize", function () {
      var b = band();
      if (b === lastBand) return;
      lastBand = b;
      W.closeMenu(); W.closeDrawer();
      W.rebuildList();
    });

    // a short history so the speed line isn't empty
    var base = totals().down;
    [0.82, 0.9, 0.86, 0.95, 1.02, 0.97, 1.05, 1.0, 0.93, 0.99, 1.04, 1.0].forEach(function (k) { st.speedSamples.push(base * k); });

    W.rebuildList();
    W.updateHeader();
    fromHash();
    setInterval(tick, 1000);
    window.addEventListener("hashchange", function () { fromHash(); });
  }

  /* #theme=dark&open=1&view=settings&section=connection&lang=de&dir=rtl&state=offline&add=…&freeze=1 */
  function fromHash() {
    var p = new URLSearchParams(location.hash.slice(1));
    if (p.get("freeze") === "1") { st.frozen = true; st.speedSamples.push(totals().down); }
    if (p.get("note") === "0") W.$("#demo-note").hidden = true;
    if (p.get("theme")) W.setTheme(p.get("theme"), true);
    if (p.get("dir")) setDir(p.get("dir") === "rtl" ? "rtl" : "ltr");
    if (p.get("lang")) setLang(p.get("lang") === "de" ? "de" : "en");
    if (p.get("source")) { var b = W.$('#source-filter [data-source="' + p.get("source").replace(/[^a-z]/g, "") + '"]'); if (b) b.click(); }
    if (p.get("show")) { var v = p.get("show").split(":"); W.setView(v[1] ? v[0] : "status", v[1] || v[0]); }
    if (p.get("search")) { st.search = p.get("search"); W.$("#search").value = st.search; W.refresh(); }
    if (p.get("cols")) { p.get("cols").split(",").forEach(function (c) { if (c in st.columns) st.columns[c] = true; }); W.rebuildList(); }
    if (p.get("state")) W.setMock(p.get("state"));
    var view = p.get("view");
    if (view === "settings") {
      W.openSettings(p.get("section") || "downloads");
      if (p.get("dirty") === "1") W.settingsDemoDirty();
      if (p.get("q")) W.settingsSearch(p.get("q"));
      if (p.get("edit")) W.editQueue(+p.get("edit") - 1);
    } else if (view && view !== "list") W.openTool(view);
    else if (view === "list") W.backToList();

    var ids = W.items.map(function (i) { return i.id; });
    if (p.get("sel")) W.selectIds(ids.slice(0, +p.get("sel")));
    if (p.get("open")) {
      var o = p.get("open");
      W.openWindow(/^\d+$/.test(o) ? ids[+o - 1] : o);
      var cur = W.currentWindow();
      if (cur) {
        if (p.get("tab")) cur.upper.pick(p.get("tab"));
        if (p.get("ltab")) cur.lower.pick(p.get("ltab"));
        if (p.get("details")) cur.showDetails(p.get("details") === "1");
      }
    }
    if (p.has("add")) {
      var a = p.get("add");
      if (a === "torrent") W.openAdd("", { file: "sample-dataset.torrent" });
      else W.openAdd(a.replace(/\|/g, "\n"));
      if (p.get("more")) W.setAddMore(p.get("more") === "1");
    }
    if (p.get("menu")) {
      var tr = W.$$("#tbody tr[data-id]")[+p.get("menu") - 1];
      if (tr) { var r = tr.getBoundingClientRect(); tr.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: r.left + 240, clientY: r.bottom })); }
    }
    if (p.get("drawer") === "1") W.openDrawer();
  }

  init();
})();
