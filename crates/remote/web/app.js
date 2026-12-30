/* Wiring: pages, header, theme, drawer, phone bars, keyboard and real snapshot mapping. */
'use strict';

var root = document.documentElement;
var dark = window.matchMedia('(prefers-color-scheme: dark)');

/* ---------- theme ---------- */
W.setTheme = function (theme, noStore) {
  W.state.theme = theme;
  root.setAttribute('data-theme', theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme);
  if (!noStore) W.store.set('theme', theme);
};
if (dark.addEventListener) dark.addEventListener('change', function () { if (W.state.theme === 'system') W.setTheme('system', true); });

/* ---------- snapshot mapping ---------- */
var lastSidebarSig = '';
W.mapDownload = function (x) {
  var state = { Downloading: 'downloading', Queued: 'queued', Stopped: 'stopped', Complete: 'finished', Error: 'error' }[x.status] || 'stopped';
  var torrent = x.source === 'torrent' || /^magnet:/i.test(x.url || '') || !!x.torrent;
  var queue = '';
  for (const q of (W.queues || [])) if (q.ids && q.ids.indexOf(x.id) >= 0) { queue = q.id; break; }
  return {
    id: x.id, name: x.file, size: x.size, done: x.downloaded ?? 0, url: x.url || '', category: x.category || '',
    folder: x.relative_folder || '', state: state, queue: queue, speed: x.speed || 0, up: 0, torrent: torrent,
    error: x.error || '', short: x.short || '', resume: x.resumable, ratio: null, added: x.added_at == null ? null : x.added_at, seeding: !!x.seeding,
    description: x.description || '', peers: x.torrent?.peers?.length || 0, seeds: 0, _order: x._order
  };
};
function categoryKind(c) {
  var t = ((c.types || '') + ' ' + (c.name || '')).toLowerCase();
  if (/zip|rar|7z|compress|archive/.test(t)) return 'archive';
  if (/mp4|mkv|video|film/.test(t)) return 'video';
  if (/mp3|flac|music|audio/.test(t)) return 'music';
  if (/pdf|doc|txt|document/.test(t)) return 'document';
  if (/exe|msi|program|app/.test(t)) return 'program';
  if (/jpg|png|image|photo/.test(t)) return 'image';
  if (/iso|disc/.test(t)) return 'disc';
  if (/torrent/.test(t)) return 'other';
  return 'other';
}
W.applySnapshot = function (next, info) {
  if (!next) return;
  var wasLoading = W.state.loading;
  var partial = info && info.structure === false && Array.isArray(info.ids);
  if (partial) {
    for (const id of info.ids) {
      var raw = null;
      for (const candidate of next.downloads || []) if (String(candidate.id) === String(id)) { raw = candidate; break; }
      var existing = W.itemById && W.itemById.get(String(id));
      if (!raw || !existing) { partial = false; break; }
      var mapped = W.mapDownload(raw);
      mapped._order = existing._order;
      Object.assign(existing, mapped);
    }
    if (partial) {
      W.state.loading = false;
      W.state.lastGoodAt = Date.now();
      W.state.lastSnapshot = { speed: next.speed || 0, free: next.free };
      W.state.speedSamples.push(next.speed || 0);
      if (W.state.speedSamples.length > 60) W.state.speedSamples.shift();
      if (W.state.page === 'list') {
        W.updateLiveRows(info.ids);
        var sortKey = W.state.sort.key;
        if (sortKey === 'progress' || sortKey === 'size' || sortKey === 'eta') {
          var now = Date.now();
          if (now - lastLiveRender >= 1000) { lastLiveRender = now; W.refresh(); }
        }
      }
      W.updateHeader();
      if (detailId && byId(detailId) && info.ids.some(function (id) { return String(id) === String(detailId); })) {
        renderDetailProgress(byId(detailId));
        var partialWindow = W.currentWindow && W.currentWindow(); if (partialWindow) partialWindow.update();
      }
      return;
    }
  }
  W.state.loading = false;
  W.state.lastGoodAt = Date.now();
  W.categories = (next.categories || []).map(function (c) { return { id: c.key, name: T(c.name), folder: c.folder || '', types: c.types || '', kind: categoryKind(c), custom_id: c.custom_id }; });
  W.queues = (next.queues || []).map(function (q) { return { id: q.name, name: T(q.name), running: !!q.running, concurrent: q.files_at_once || 1, ids: q.ids || [], schedule: q.schedule || {} }; });
  var itemById = new Map();
  W.items = (next.downloads || []).map(function (x, index) { var m = W.mapDownload(x); if (m._order === undefined) m._order = index; itemById.set(String(m.id), m); return m; });
  W.itemById = itemById;
  W.state.lastSnapshot = { speed: next.speed || 0, free: next.free };
  var sidebarSig = JSON.stringify(W.categories) + JSON.stringify(W.queues.map(function (q) { return [q.id, q.name, q.running]; }));
  var sidebarChanged = sidebarSig !== lastSidebarSig;
  lastSidebarSig = sidebarSig;
  W.state.speedSamples.push(next.speed || 0);
  if (W.state.speedSamples.length > 60) W.state.speedSamples.shift();
  for (const id of Object.keys(W.state.selected)) if (!W.item(id)) delete W.state.selected[id];
  if (W.state.page === 'list') {
    var hold = !info || !info.structure ? (W.state.sort.key !== 'progress' && W.state.sort.key !== 'size' && W.state.sort.key !== 'eta') && !wasLoading : false;
    if (hold && !wasLoading) W.refresh({ soft: true });
    else W.refresh();
    if (sidebarChanged) W.buildSidebar(); else W.updateSidebar();
  }
  W.updateHeader();
  if (detailId && byId(detailId)) {
    var raw = byId(detailId);
    if (info && Array.isArray(info.ids) && !info.ids.some(function (id) { return String(id) === String(detailId); })) { /* untouched download */ }
    else { renderDetailProgress(raw); var win = W.currentWindow && W.currentWindow(); if (win) win.update(); }
  }
  if (W.syncAdd) W.syncAdd();
};

/* ---------- header ---------- */
W.freeText = function () {
  var snap = W.state.lastSnapshot;
  if (!snap || snap.free == null) return '';
  var shown = snap.free >= GB ? num(Math.floor(snap.free / GB)) + ' GB' : W.fmtSize(snap.free);
  return F('{size} free', { size: shown });
};
W.updateHeader = function () {
  var snap = W.state.lastSnapshot || { speed: 0, free: null };
  var off = W.state.offline || W.state.loading || !snap.speed && data === null;
  var down = off ? '—' : (snap.speed ? W.fmtSpeed(snap.speed) : '0 KB/s');
  W.setText($('speed-down'), down);
  $('speed-up-wrap').hidden = true;
  W.setText($('pb-speed-fig'), down);
  W.setText($('free-space'), off ? '' : W.freeText());
  $('btn-speed').setAttribute('aria-label', T('Speed: download ') + down);
  $('btn-add').disabled = W.state.offline;
};
W.setSpeedSamples = function () {};

/* ---------- pages ---------- */
var listScroll = 0;
function hasSettingsDraft() { return typeof settingsDraft !== 'undefined' && settingsDraft && Object.keys(settingsDraft).length > 0; }
function confirmDiscardDetails() {
  if (!detailForms.some(function (f) { return dirty.has(f); }) && !hasSettingsDraft()) return true;
  if (!confirm(T('Discard unsaved changes?'))) return false;
  return true;
}
W.showPage = function (page) {
  var was = W.state.page;
  if (was === 'list' && page !== 'list') listScroll = W.$('#list-scroll') ? W.$('#list-scroll').scrollTop : 0;
  W.state.page = page;
  W.$('#view-list').hidden = page !== 'list';
  W.$('#view-settings').hidden = page !== 'settings';
  W.$('#view-tool').hidden = page !== 'tool';
  W.$('#app').classList.remove('search-open');
  if (was !== page || page === 'tool') {
    W.buildSidebar();
    if (page !== 'list') { W.state.selected = {}; W.state.selecting = false; W.$('#app').classList.remove('selecting', 'has-selection'); }
    W.renderBottomBar();
  }
};
W.backToList = function () {
  if (!confirmDiscardDetails()) return;
  if (detailForms.some(function (f) { return dirty.has(f); })) closeDetails();
  if (hasSettingsDraft()) W.clearSettingsDrafts();
  W.showPage('list');
  W.closeDrawer();
  refresh();
  if (W.$('#list-scroll')) W.$('#list-scroll').scrollTop = listScroll;
  W.updateSidebar();
};

/* ---------- drawer ---------- */
var drawerOpener = null;
W.openDrawer = function () {
  drawerOpener = document.activeElement;
  W.$('#app').classList.add('drawer-open');
  W.$('#drawer-scrim').hidden = false;
  ['#content', '#topbar', '#phonebar', '#bottombar'].forEach(function (s) { if (W.$(s)) W.$(s).inert = true; });
  var f = W.$('#sidebar [aria-current="true"]') || W.$('#sidebar .side-item');
  if (f) f.focus();
};
W.closeDrawer = function () {
  if (!W.$('#app').classList.contains('drawer-open')) return;
  W.$('#app').classList.remove('drawer-open');
  W.$('#drawer-scrim').hidden = true;
  ['#content', '#topbar', '#phonebar', '#bottombar'].forEach(function (s) { if (W.$(s)) W.$(s).inert = false; });
  if (drawerOpener && drawerOpener.isConnected) drawerOpener.focus();
};

/* ---------- phone bottom bar ---------- */
var bottomSig = '';
W.renderBottomBar = function () {
  var bar = $('bottombar'); if (!bar) return;
  var sel = W.selectedItems ? W.selectedItems() : [];
  var selecting = W.state.page === 'list' && (sel.length > 0 || W.state.selecting);
  var sig = [selecting, W.state.page, LANG, W.state.offline, sel.length, sel.map(function (i) { return i.state; }).join()].join('|');
  if (sig === bottomSig) return;
  bottomSig = sig;
  var focused = bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
  W.clear(bar);
  function b(k, icon, label, fn, disabled, current) {
    bar.appendChild(W.el('button', { type: 'button', 'data-k': k, disabled: disabled, 'aria-current': current ? 'true' : null, onclick: function () { fn(this); } }, W.icon(icon), W.el('span', { text: label })));
  }
  if (selecting) {
    var canR = sel.some(function (i) { return i.state === 'stopped' || i.state === 'error'; });
    var canP = sel.some(function (i) { return i.state === 'downloading' || i.state === 'queued'; });
    b('resume', 'resume', W.t('resume'), function () { W.resume(sel); }, W.state.offline || !canR);
    b('pause', 'pause', W.t('pause'), function () { W.pause(sel); }, W.state.offline || !canP);
    b('remove', 'remove', W.t('remove'), function () { W.removeAsk(sel); }, W.state.offline || !sel.length);
    b('more', 'more', W.t('more'), function (btn) { W.selectionMenu(btn); }, !sel.length);
  } else {
    b('downloads', 'down', W.t('downloads'), function () { W.backToList(); }, false, W.state.page === 'list');
    b('add', 'add', W.t('add'), function () { W.openAdd(); }, W.state.offline);
    b('settings', 'settings', W.t('settings'), function () { if (W.state.page === 'settings') W.backToList(); else W.openSettings(); }, false, W.state.page === 'settings');
  }
  if (focused) { var f = bar.querySelector('[data-k="' + focused + '"]'); if (f && !f.disabled) f.focus(); }
};

/* ---------- account menu / shortcuts ---------- */
function themeItems() {
  return [['system', T('System')], ['light', T('Light')], ['dark', T('Dark')]].map(function (t) {
    return { label: t[1], radio: true, check: W.state.theme === t[0], action: function () { W.setTheme(t[0]); } };
  });
}
function shortcuts() {
  var rows = [['Arrows', 'Move between downloads'], ['Space', 'Select'], ['Enter', 'Open the download window'], ['Shift+F10', 'Open the menu'], ['Delete', 'Remove (asks first)'], ['/', 'Search'], ['Ctrl+A', 'Select everything in the view'], ['Esc', 'Close or clear the selection']];
  W.box(T('Keyboard shortcuts'), W.el('dl', { class: 'facts', style: 'display:grid;grid-template-columns:96px 1fr;gap:4px 12px;margin:0' },
    rows.map(function (r) { return [W.el('dt', null, W.el('strong', { text: r[0] })), W.el('dd', { style: 'margin:0', text: T(r[1]) })]; })), null, {});
}
function accountMenu(anchor) {
  W.menu([
    { label: T('Theme'), submenu: themeItems() },
    { label: T('Keyboard shortcuts'), action: shortcuts },
    { sep: true },
    { label: T('Sign out'), icon: 'lock', action: function () { $('logout').click(); } }
  ], { anchor: anchor, label: W.t('account') });
}

/* ---------- language refresh ---------- */
W.rebuildForLanguage = function () {
  if (!W.state.page) return;
  W.buildSidebar();
  if (W.state.page === 'list') W.rebuildList();
  if (W.state.page === 'settings' && W.openSettings) { var q = settingsQuery; settingsQuery = ''; if (settingsSection) openSection(settingsSection).then(function () { if (q) W.settingsSearch(q); }); }
  W.updateHeader();
  W.renderBottomBar();
  if (W.state.page === 'list' && W.$('#search')) W.$('#search').placeholder = W.t('searchPlaceholder');
};

W.onSignedOut = function () {
  if (W.$('#tbody')) W.clear(W.$('#tbody'));
  if (W.$('#addition-results')) W.$('#addition-results').replaceChildren();
  if (W.clearSettingsDrafts) W.clearSettingsDrafts();
  if (W.resetAddDraft) W.resetAddDraft();
  if (W.closeWindow) W.closeWindow();
  if (W.$('#search')) W.$('#search').value = '';
  W.state.search = ''; W.state.loading = true; W.state.lastSnapshot = null; W.state.speedSamples = [];
  W.state.view = { type: 'status', id: 'all' };
  [detailsHidden].forEach(function () {});
};

/* ---------- wiring ---------- */
function init() {
  W.setTheme(W.store.get('theme') || 'system', true);
  W.state.loading = true;
  W.items = []; W.categories = []; W.queues = []; W.state.lastSnapshot = null;
  W.applyStaticText();
  W.initList();
  W.buildSidebar();
  W.$('#search').placeholder = W.t('searchPlaceholder');
  W.$('#search').setAttribute('aria-label', W.t('searchLabel'));

  W.$('#btn-add').addEventListener('click', function () { W.openAdd(); });
  W.$('#btn-settings').addEventListener('click', function () { if (W.state.page === 'settings') W.backToList(); else W.openSettings(); });
  W.$('#btn-account').addEventListener('click', function () { accountMenu(this); });
  W.$('#btn-speed').addEventListener('click', function () { W.openSpeedPanel(this); });
  W.$('#pb-speed').addEventListener('click', function () { W.openSpeedPanel(this); });
  W.$('#pb-view').addEventListener('click', function () { W.openDrawer(); });
  W.$('#btn-drawer').addEventListener('click', function () { W.openDrawer(); });
  W.$('#drawer-scrim').addEventListener('click', W.closeDrawer);

  var search = W.$('#search');
  search.addEventListener('input', function () {
    W.state.search = search.value;
    if (W.state.page !== 'list') { W.state.page = 'list'; W.showPage('list'); }
    W.refresh();
  });
  search.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (search.value) { e.preventDefault(); search.value = ''; W.state.search = ''; W.refresh(); }
      else if (W.$('#app').classList.contains('search-open')) closeSearch();
    }
  });
  function closeSearch() {
    W.$('#app').classList.remove('search-open');
    W.$('#pb-search').setAttribute('aria-expanded', 'false');
    W.$('#pb-search').focus();
  }
  W.$('#pb-search').addEventListener('click', function () {
    if (W.state.page !== 'list') W.showPage('list');
    W.$('#app').classList.add('search-open');
    this.setAttribute('aria-expanded', 'true');
    search.focus();
  });
  search.addEventListener('blur', function () { if (!search.value) { W.$('#app').classList.remove('search-open'); W.$('#pb-search').setAttribute('aria-expanded', 'false'); } });

  document.addEventListener('keydown', function (e) {
    if (W.$('dialog[open]')) return;
    var tag = e.target.tagName;
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag) && e.target.type !== 'checkbox';
    if (e.key === 'Escape' && W.$('#app').classList.contains('drawer-open')) { e.preventDefault(); W.closeDrawer(); }
    else if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (W.isPhone()) W.$('#pb-search').click(); else search.focus();
    }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !typing && W.state.page === 'list' && !e.defaultPrevented) {
      e.preventDefault();
      W.selectIds(W.$$('#tbody tr[data-id]').map(function (tr) { return tr.getAttribute('data-id'); }));
    }
  });

  document.addEventListener('paste', function (e) {
    if (/INPUT|TEXTAREA/.test(e.target.tagName) || W.$('dialog[open]')) return;
    if (!authenticated) return;
    var text = e.clipboardData && e.clipboardData.getData('text');
    if (text && text.trim()) { e.preventDefault(); W.openAdd(text.trim()); }
  });
  var hint = W.$('#drop-hint'), depth = 0;
  function wanted(e) { var t = e.dataTransfer && e.dataTransfer.types; return t && (t.indexOf('Files') >= 0 || t.indexOf('text/uri-list') >= 0 || t.indexOf('text/plain') >= 0) && t.indexOf('text/x-queue') < 0; }
  document.addEventListener('dragenter', function (e) { if (authenticated && wanted(e)) { depth++; hint.hidden = false; } });
  document.addEventListener('dragleave', function () { if (depth && !--depth) hint.hidden = true; });
  document.addEventListener('dragover', function (e) { if (wanted(e)) e.preventDefault(); });
  document.addEventListener('drop', function (e) {
    depth = 0; hint.hidden = true;
    if (!wanted(e) || !authenticated) return;
    e.preventDefault();
    var f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) {
      if (/\.torrent$/i.test(f.name)) W.openAdd('', { file: f });
      else W.toast(T('Only torrent files can be dropped'), true);
      return;
    }
    var text = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
    if (text) W.openAdd(text.trim());
  });
  document.addEventListener('dragend', function () { depth = 0; hint.hidden = true; });

  var lastBand = band();
  function band() { var w = window.innerWidth; return w <= 640 ? 0 : w < 900 ? 1 : w < 980 ? 2 : w <= 1100 ? 3 : 4; }
  window.addEventListener('resize', function () {
    var b = band();
    if (b === lastBand) return;
    lastBand = b;
    W.closeMenu(); W.closeDrawer();
    if (W.state.page === 'list') W.rebuildList();
  });
  window.addEventListener('beforeunload', function (e) { if (dirty.size || hasSettingsDraft()) { e.preventDefault(); e.returnValue = ''; } });

  /* register every real form for dirty tracking */
  for (const form of document.querySelectorAll('form')) {
    if (['login-form', 'add-form', 'device-pair-form', 'reuse-form'].includes(form.id)) continue;
    form.addEventListener('input', function () { if (form.id) { dirty.add(form.id); edits.set(form, (edits.get(form) || 0) + 1); } });
  }
}

init();
loadTexts().then(restoreSession).catch(function (e) { showLogin(); $('login-error').textContent = message(e); });
