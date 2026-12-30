/* Workspace: sidebar, columns, rows, selection, menus, keyboard. Rows are updated in place. */
'use strict';

var rows = {};          // id -> {tr, cells...}
var shown = [];         // ids in the order on screen
var held = false;       // pointer inside the list
var els = {};

var COLS = [
  { id: 'category', w: [112, 104], sort: function (i) { return W.categoryName(i.category); } },
  { id: 'queue', w: [160, 140], sort: function (i) { return W.queueName(i.queue); } },
  { id: 'site', w: [176, 150], sort: function (i) { return W.site(i); } },
  { id: 'folder', w: [180, 150], sort: function (i) { return i.folder; } },
  { id: 'description', w: [160, 140], sort: function (i) { return i.description || ''; } },
  { id: 'status', w: [132, 112], sort: function (i) { return W.statusKey(i); } },
  { id: 'progress', w: [160, 120], sort: function (i) { var p = W.pct(i); return p === null ? -1 : p; } },
  { id: 'size', w: [88, 80], rtl: [104, 104], num: true, sort: function (i) { return i.size || i.done; } },
  { id: 'speed', w: [96, 88], rtl: [128, 128], num: true, sort: function (i) { return i.speed; } },
  { id: 'eta', w: [80, 72], rtl: [108, 104], num: true, sort: function (i) { var e = W.eta(i); return e === null ? Infinity : e; } },
  { id: 'added', w: [112, 104], sort: function (i) { return i.added == null ? null : i.added; } }
];
var NAME_SORT = function (i) { return (i.name || '').toLowerCase(); };

W.categoryName = function (id) { var c = (W.categories || []).filter(function (x) { return x.id === id; })[0]; return c ? c.name : '—'; };
W.queueName = function (id) { var q = (W.queues || []).filter(function (x) { return x.id === id; })[0]; return q ? q.name : '—'; };

function compact() { return window.innerWidth <= 1100; }
function visibleCols() {
  var w = window.innerWidth;
  return COLS.filter(function (c) {
    if (!W.state.columns[c.id]) return false;
    if (c.id === 'up' || c.id === 'ratio') return false;
    if (w <= 1100 && c.id === 'added') return false;
    if (w < 980 && w >= 900 && c.id === 'eta') return false;
    if (w < 900 && (c.id === 'eta' || c.id === 'size')) return false;
    return true;
  });
}
function colWidth(c) {
  var base = document.documentElement.dir === 'rtl' && c.rtl ? c.rtl : c.w;
  return W.state.widths[c.id] || base[compact() ? 1 : 0];
}

/* ---------- header ---------- */
function buildHead() {
  var cg = W.clear(W.$('#colgroup')), thead = W.clear(W.$('#thead'));
  var tr = W.el('tr');
  var actionsW = compact() ? 64 : 72;
  var total = 36 + actionsW + 180;

  cg.appendChild(W.el('col', { style: 'width:36px' }));
  els.headCheck = W.el('input', { type: 'checkbox', 'aria-label': T('Select all in this view'), onchange: function () {
    if (this.checked) selectAll(); else W.clearSelection();
  } });
  tr.appendChild(W.el('th', { class: 'c-check', scope: 'col' }, els.headCheck));

  function headCell(id, label, num) {
    var active = W.state.sort.key === id;
    var th = W.el('th', { scope: 'col', class: 'c-' + id + (num ? ' num' : ''), 'aria-sort': active ? (W.state.sort.dir > 0 ? 'ascending' : 'descending') : null });
    var b = W.el('button', { type: 'button', class: 'th-sort', 'data-col': id, onclick: function () {
      if (W.state.sort.key === id) W.state.sort.dir = -W.state.sort.dir;
      else W.state.sort = { key: id, dir: id === 'name' || id === 'status' ? 1 : -1 };
      buildHead(); W.refresh();
      var again = W.$('.th-sort[data-col="' + id + '"]');
      if (again) again.focus();
    } }, W.el('span', { text: label }), active ? W.icon(W.state.sort.dir > 0 ? 'up' : 'down') : null);
    th.appendChild(b);
    return th;
  }

  cg.appendChild(W.el('col', { class: 'col-name' }));
  tr.appendChild(headCell('name', W.t('c_name')));

  visibleCols().forEach(function (c) {
    var col = W.el('col', { style: 'width:' + colWidth(c) + 'px' });
    cg.appendChild(col);
    total += colWidth(c);
    var th = headCell(c.id, W.t('c_' + c.id), c.num);
    th.appendChild(resizer(c, col));
    tr.appendChild(th);
  });

  cg.appendChild(W.el('col', { style: 'width:' + actionsW + 'px' }));
  tr.appendChild(W.el('th', { scope: 'col', class: 'c-actions' }, W.el('span', { class: 'sr-only', text: W.t('c_actions') })));
  thead.appendChild(tr);
  tr.addEventListener('contextmenu', function (e) { e.preventDefault(); W.menu(columnItems(), { x: e.clientX, y: e.clientY, label: W.t('columns') }); });
  W.$('#grid').style.minWidth = total + 'px';
}

function resizer(c, col) {
  var handle = W.el('span', { class: 'resizer', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': T('Resize column') + ' ' + W.t('c_' + c.id), 'aria-valuenow': colWidth(c), 'aria-valuemin': '48', 'aria-valuemax': '480', title: T('Resize column (drag, or use the arrow keys)') });
  function set(w) {
    w = Math.max(48, Math.min(480, Math.round(w)));
    var diff = w - colWidth(c);
    W.state.widths[c.id] = w;
    col.style.width = w + 'px';
    var g = W.$('#grid');
    g.style.minWidth = (parseInt(g.style.minWidth, 10) + diff) + 'px';
    handle.setAttribute('aria-valuenow', w);
  }
  var dirSign = function () { return document.documentElement.dir === 'rtl' ? -1 : 1; };
  handle.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight') { e.preventDefault(); set(colWidth(c) + 8 * dirSign()); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); set(colWidth(c) - 8 * dirSign()); }
  });
  handle.addEventListener('pointerdown', function (e) {
    e.preventDefault();
    var x0 = e.clientX, w0 = colWidth(c);
    handle.setPointerCapture(e.pointerId);
    function move(ev) { set(w0 + (ev.clientX - x0) * dirSign()); }
    function up() { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  });
  return handle;
}

function columnItems() {
  return COLS.filter(function (c) { return c.id !== 'up' && c.id !== 'ratio'; }).map(function (c) {
    return { label: W.t('c_' + c.id), check: W.state.columns[c.id], action: function () { W.state.columns[c.id] = !W.state.columns[c.id]; W.rebuildList(); } };
  });
}

/* ---------- rows ---------- */
function buildRow(it) {
  var r = { id: it.id, cells: {} };
  var tr = W.el('tr', { 'data-id': it.id, tabindex: '-1' });
  r.tr = tr;
  r.check = W.el('input', { type: 'checkbox', tabindex: '-1', class: 'select-download' });
  tr.appendChild(W.el('td', { class: 'c-check' }, r.check));

  r.tileKind = W.kindOf(it);
  r.tile = W.tile(r.tileKind);
  r.name = W.nameNode(it.name);
  r.name.classList.add('filename');
  r.pmBar = W.el('i');
  r.pmBarBox = W.el('span', { class: 'bar' }, r.pmBar);
  r.pmLeft = W.el('span');
  r.pmRight = W.el('span');
  var nameCol = W.el('div', { class: 'name-col' }, W.el('div', { style: 'display:flex;min-width:0' }, r.name),
    W.el('div', { class: 'phone-meta' }, r.pmBarBox, W.el('div', { class: 'meta' }, r.pmLeft, r.pmRight)));
  tr.appendChild(W.el('td', { class: 'c-name' }, W.el('div', { class: 'name-cell' }, r.tile, nameCol)));

  visibleCols().forEach(function (c) {
    var td = W.el('td', { class: 'c-' + c.id + (c.num ? ' num' : '') });
    var cell = { td: td };
    if (c.id === 'status') {
      cell.icon = W.icon('error'); cell.text = W.el('span', { class: 'status-text state' });
      cell.sr = W.el('span', { class: 'sr-only' });
      cell.box = W.el('span', { class: 'status' }, cell.icon, cell.sr, cell.text);
      td.appendChild(cell.box);
    } else if (c.id === 'progress') {
      cell.fill = W.el('i');
      cell.bar = W.el('span', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, cell.fill);
      cell.pct = W.el('bdi', { class: 'pct progress-text', dir: 'ltr' });
      cell.recv = W.el('span', { class: 'recv' });
      td.appendChild(W.el('span', { class: 'prog' }, cell.bar, cell.pct, cell.recv));
    } else if (c.num || c.id === 'site' || c.id === 'folder') {
      cell.text = W.el('bdi', { dir: 'ltr' });
      td.appendChild(cell.text);
    } else {
      cell.text = td;
    }
    r.cells[c.id] = cell;
    tr.appendChild(td);
  });

  r.act = W.el('button', { type: 'button', class: 'icon-btn q-act toggle', tabindex: '-1' }, W.icon('pause', 'ic-16'));
  r.more = W.el('button', { type: 'button', class: 'icon-btn q-more more', tabindex: '-1', 'aria-haspopup': 'menu' }, W.icon('more', 'ic-16'));
  tr.appendChild(W.el('td', { class: 'c-actions' }, W.el('span', { class: 'row-actions' }, r.act, r.more)));
  rows[it.id] = r;
  return r;
}

function quick(it) {
  if (it.state === 'downloading' || it.state === 'queued') return { icon: 'pause', label: W.t('pause') };
  if (it.state === 'finished') return null;
  return { icon: 'resume', label: W.t('resume') };
}

function updateRow(r, it) {
  var tr = r.tr;
  var offline = W.state.offline;
  var sel = !!W.state.selected[it.id];
  if (tr.getAttribute('data-state') !== it.state) tr.setAttribute('data-state', it.state);
  tr.setAttribute('aria-selected', String(sel));
  r.check.checked = sel;
  r.check.setAttribute('aria-label', T('Select') + ' ' + it.name);
  var tab = W.state.active === it.id ? '0' : '-1';
  tr.tabIndex = +tab; r.check.tabIndex = +tab; r.act.tabIndex = +tab; r.more.tabIndex = +tab;
  W.setName(r.name, it.name);
  var kind = W.kindOf(it);
  if (kind !== r.tileKind) { var t = W.tile(kind); r.tile.replaceWith(t); r.tile = t; r.tileKind = kind; }

  var p = W.pct(it), idle = it.state === 'stopped' || it.state === 'queued' || it.state === 'error';
  var speedText = offline ? '—' : W.fmtSpeed(it.speed);
  var c = r.cells;
  if (c.status) {
    var key = W.statusKey(it);
    var shortReason = it.state === 'error' && it.short ? W.t(it.short) : '';
    var word = shortReason || W.statusWord(it);
    W.setText(c.status.sr, it.state === 'error' ? W.statusWord(it) + ': ' : '');
    c.status.box.className = 'status st-' + key;
    c.status.icon.style.display = it.state === 'error' ? '' : 'none';
    W.setText(c.status.text, word);
    c.status.td.title = it.state === 'error' ? (it.error || '') : '';
  }
  if (c.progress) {
    var has = p !== null;
    c.progress.bar.hidden = !has; c.progress.pct.hidden = !has; c.progress.recv.hidden = has;
    if (has) {
      c.progress.fill.style.width = p + '%';
      c.progress.bar.className = 'bar' + (idle ? ' idle' : '');
      c.progress.bar.setAttribute('aria-valuenow', Math.floor(p));
      c.progress.bar.setAttribute('aria-label', F('Progress for {name}', { name: it.name }));
      W.setText(c.progress.pct, W.pctText(it));
    } else W.setText(c.progress.recv, W.fmtSize(it.done));
  }
  if (c.size) W.setText(c.size.text, it.size ? W.fmtSize(it.size) : W.t('unknown'));
  if (c.speed) W.setText(c.speed.text, speedText);
  if (c.eta) W.setText(c.eta.text, offline ? '—' : W.fmtEta(W.eta(it)));
  if (c.added) W.setText(c.added.text, W.fmtDate(it.added));
  if (c.category) W.setText(c.category.text, W.categoryName(it.category));
  if (c.queue) W.setText(c.queue.text, W.queueName(it.queue));
  if (c.site) W.setText(c.site.text, W.site(it));
  if (c.folder) W.setText(c.folder.text, it.folder);
  if (c.description) W.setText(c.description.text, it.description || '—');

  // phone card
  r.pmBarBox.hidden = p === null;
  r.pmBar.style.width = (p || 0) + '%';
  r.pmBarBox.className = 'bar' + (idle ? ' idle' : '');
  var left = p === null ? W.fmtSize(it.done) + ' ' + T('received') : W.pctText(it) + ' ' + W.t('of') + ' ' + W.fmtSize(it.size);
  W.setText(r.pmLeft, left);
  var right = it.state === 'downloading' ? speedText : it.state === 'error' && it.error ? it.error : W.statusWord(it);
  W.setText(r.pmRight, right);
  r.pmRight.className = it.state === 'downloading' ? '' : 'st-' + W.statusKey(it);
  r.pmRight.title = it.state === 'error' ? (it.error || '') : '';

  var q = quick(it);
  r.act.hidden = !q;
  if (q) {
    if (r.quick !== q.icon + q.label) {
      r.quick = q.icon + q.label;
      r.act.replaceChild(W.icon(q.icon, 'ic-16'), r.act.firstChild);
      r.act.title = q.label;
    }
    r.act.setAttribute('aria-label', q.label + ': ' + it.name);
    r.act.disabled = offline;
  }
  r.more.setAttribute('aria-label', W.t('more') + ': ' + it.name);
  r.more.title = W.t('more');
}

/* ---------- filtering ---------- */
W.inView = function (it, view) {
  view = view || W.state.view;
  if (view.type === 'category') return it.category === view.id;
  if (view.type === 'queue') return it.queue === view.id;
  if (view.id === 'all') return true;
  if (view.id === 'unfinished') return it.state !== 'finished';
  return it.state === view.id;
};
function matches(it) {
  if (W.state.source === 'torrent' && !it.torrent) return false;
  if (W.state.source === 'web' && it.torrent) return false;
  var q = W.state.search.trim().toLocaleLowerCase(LANG);
  return !q || (it.name || '').toLocaleLowerCase(LANG).indexOf(q) >= 0 || (it.url || '').toLocaleLowerCase(LANG).indexOf(q) >= 0;
}
function viewItems() {
  var list = (W.items || []).filter(function (i) { return W.inView(i) && matches(i); });
  var col = COLS.filter(function (c) { return c.id === W.state.sort.key; })[0];
  var get = col ? col.sort : NAME_SORT;
  var order = {};
  (W.items || []).forEach(function (i, n) { order[i.id] = n; });
  var collator = new Intl.Collator(LANG, { numeric: true });
  list.sort(function (a, b) {
    var x = get(a), y = get(b);
    if (x === null || x === undefined || y === null || y === undefined) {
      if (x == null && y == null) return order[a.id] - order[b.id];
      return x == null ? 1 : -1;
    }
    if (typeof x === 'string' || typeof y === 'string') {
      var cmp = collator.compare(String(x), String(y));
      if (cmp) return cmp * W.state.sort.dir;
    } else {
      if (x < y) return -W.state.sort.dir;
      if (x > y) return W.state.sort.dir;
    }
    return order[a.id] - order[b.id];
  });
  return list;
}

W.updateLiveRows = function (ids) {
  for (const id of ids) {
    var row = rows[id];
    if (!row || shown.indexOf(id) < 0) continue;
    var item = W.item(id);
    if (item) updateRow(row, item);
  }
};

W.viewTitle = function () {
  var v = W.state.view;
  if (v.type === 'category') return W.categoryName(v.id);
  if (v.type === 'queue') return W.queueName(v.id);
  return W.t('v_' + v.id);
};

/*
 * soft refresh (from live updates / polling): keep membership and order while the pointer or
 * focus is inside the list, and only update cells.
 */
W.refresh = function (opts) {
  opts = opts || {};
  var tbody = W.$('#tbody');
  if (!tbody) return;
  var hold = opts.soft && (held || tbody.contains(document.activeElement) || !!W.$('dialog[open]'));
  if (W.state.loading) { renderLoading(); renderBars(0); return; }
  if (tbody.classList.contains('placeholder')) { tbody.classList.remove('placeholder'); W.clear(tbody); }

  var list = hold ? shown.map(W.item).filter(Boolean) : viewItems();
  var ids = list.map(function (i) { return i.id; });
  if (!W.state.active || ids.indexOf(W.state.active) < 0) W.state.active = ids[0] || null;

  var keep = {};
  ids.forEach(function (id) { keep[id] = true; });
  W.$$('tr', tbody).forEach(function (tr) { if (!keep[tr.getAttribute('data-id')]) tr.remove(); });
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
  var tbody = W.$('#tbody');
  W.$('#list-state').hidden = true;
  if (tbody.classList.contains('placeholder')) return;
  tbody.classList.add('placeholder');
  W.clear(tbody);
  shown = [];
  var cols = visibleCols().length;
  for (var i = 0; i < 8; i++) {
    var tr = W.el('tr', { 'aria-hidden': 'true' });
    tr.appendChild(W.el('td', { class: 'c-check' }));
    tr.appendChild(W.el('td', { class: 'c-name' }, W.el('span', { class: 'ph', style: 'width:' + (40 + (i * 17) % 45) + '%' })));
    for (var c = 0; c < cols; c++) tr.appendChild(W.el('td', { class: 'c-ph' }, W.el('span', { class: 'ph', style: 'width:' + (45 + (i * 7 + c * 13) % 40) + '%' })));
    tr.appendChild(W.el('td', { class: 'c-actions' }));
    tbody.appendChild(tr);
  }
}

function renderState(count) {
  var box = W.clear(W.$('#list-state'));
  box.hidden = count > 0;
  if (count > 0) return;
  var total = (W.items || []).length;
  if (!total) {
    box.appendChild(W.el('p', { text: W.t('empty') }));
    box.appendChild(W.el('button', { type: 'button', class: 'btn btn-primary', onclick: function () { W.openAdd(); } }, W.icon('add', 'ic-16'), W.el('span', { text: W.t('add') })));
  } else if (W.state.search.trim()) {
    box.appendChild(W.el('p', { text: W.t('noMatch') }));
    if (!(W.state.view.type === 'status' && W.state.view.id === 'all') || W.state.source !== 'all') {
      box.appendChild(W.el('button', { type: 'button', class: 'btn', text: W.t('searchAll'), onclick: function () {
        W.state.source = 'all'; syncSource(); W.setView('status', 'all', true);
      } }));
    }
  } else {
    var k = 'emptyView_' + W.state.view.id;
    box.appendChild(W.el('p', { text: W.t(k) }));
  }
}

/* ---------- list bar, selection bar, sidebar ---------- */
function selectedItems() { return (W.items || []).filter(function (i) { return W.state.selected[i.id]; }); }
function syncSource() {
  W.$$('#source-filter button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-source') === W.state.source)); });
}

function renderBars(count) {
  var title = W.viewTitle();
  W.setText(W.$('#view-title'), title);
  W.setText(W.$('#view-count'), W.state.loading ? '' : String(count));
  W.setText(W.$('#pb-view-name'), W.state.page === 'list' ? title : W.state.page === 'settings' ? W.t('settings') : W.t('tools'));
  var q = W.$('#btn-queue-run');
  if (W.state.view.type === 'queue') {
    var queue = (W.queues || []).filter(function (x) { return x.id === W.state.view.id; })[0];
    q.hidden = false;
    W.setText(q, W.t(queue && queue.running ? 'stopQueue' : 'startQueue'));
    q.disabled = W.state.offline || !queue;
  } else q.hidden = true;
  W.$('#queue-filter-select') && (W.$('#queue-filter-select').hidden = true);

  var sel = selectedItems();
  var selecting = sel.length > 0 || W.state.selecting;
  W.$('#listbar').hidden = selecting;
  var bar = W.$('#selbar');
  bar.hidden = !selecting;
  W.$('#app').classList.toggle('has-selection', selecting);
  W.$('#app').classList.toggle('selecting', selecting);
  if (selecting) renderSelbar(bar, sel);
  if (els.headCheck) {
    var n = shown.filter(function (id) { return W.state.selected[id]; }).length;
    els.headCheck.checked = n > 0 && n === shown.length;
    els.headCheck.indeterminate = n > 0 && n < shown.length;
  }
  if (W.renderBottomBar) W.renderBottomBar();
}

function effect(label, eligible, total) {
  return eligible && eligible < total ? label + ' ' + eligible + ' ' + W.t('of') + ' ' + total : label;
}
var canResume = function (i) { return i.state === 'stopped' || i.state === 'error'; };
var canPause = function (i) { return i.state === 'downloading' || i.state === 'queued'; };

var selSignature = '';
function renderSelbar(bar, sel) {
  var sig = [LANG, W.state.offline, sel.length, sel.filter(canResume).length, sel.filter(canPause).length, shown.length].join('|');
  if (sig === selSignature && bar.firstChild) return;
  selSignature = sig;
  var focused = bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-k') : null;
  W.clear(bar);
  bar.appendChild(W.el('span', { class: 'sel-count', 'aria-live': 'polite', text: sel.length + ' ' + W.t('selected') }));
  function btn(k, icon, label, enabled, fn, cls) {
    var b = W.el('button', { type: 'button', 'data-k': k, class: 'btn btn-small' + (cls ? ' ' + cls : ''), disabled: !enabled, onclick: function () { fn(b); } },
      icon ? W.icon(icon, 'ic-16') : null, W.el('span', { text: label }));
    bar.appendChild(b);
    return b;
  }
  var n = sel.length, on = !W.state.offline && n > 0;
  var r = sel.filter(canResume).length, p = sel.filter(canPause).length;
  btn('all', null, W.t('selectAll'), shown.length > 0, selectAll, 'sel-all');
  btn('resume', 'resume', effect(W.t('resume'), r, n), on && r, function () { W.resume(sel); });
  btn('pause', 'pause', effect(W.t('pause'), p, n), on && p, function () { W.pause(sel); });
  btn('remove', 'remove', W.t('remove'), on, function () { W.removeAsk(sel); }, 'btn-danger');
  btn('more', 'more', W.t('more'), n > 0, function (b) { W.menu(W.menuItems(sel), { anchor: b }); });
  bar.appendChild(W.el('span', { class: 'grow' }));
  btn('clear', 'close', W.t('clear'), true, function () { W.clearSelection(); }, 'btn-quiet sel-clear');
  if (focused) { var f = bar.querySelector('[data-k="' + focused + '"]'); if (f) f.focus(); }
}

var STATUS_VIEWS = [['all', 'queue'], ['downloading', 'down'], ['queued', 'schedule'], ['stopped', 'pause'], ['finished', 'complete'], ['error', 'error'], ['unfinished', 'filter']];

W.buildSidebar = function () {
  var nav = W.clear(W.$('#sidebar'));
  nav.appendChild(W.el('div', { class: 'drawer-close' }, W.iconBtn('close', W.t('close'), function () { W.closeDrawer(); })));
  if (W.state.page === 'settings') { if (W.settingsSidebar) W.settingsSidebar(nav); return; }
  function item(type, id, lead, label, extra) {
    var b = W.el('button', { type: 'button', class: 'side-item', 'data-type': type, 'data-id': id, onclick: function () { W.setView(type, id); } },
      lead, W.el('span', { class: 'label', text: label, title: label }), extra || null, W.el('span', { class: 'count' }));
    return b;
  }
  function group(title, section, children) {
    return W.el('div', { class: 'side-group' },
      W.el('div', { class: 'side-head' }, W.el('h2', { text: title }),
        section ? W.el('button', { type: 'button', class: 'side-edit', text: W.t('edit'), 'aria-label': W.t('edit') + ' ' + title, onclick: function () { W.openSettings(section); } }) : null),
      children);
  }
  nav.appendChild(group(W.t('status'), null, STATUS_VIEWS.map(function (v) {
    return item('status', v[0], W.icon(v[1], 'ic-16'), v[0] === 'all' ? W.t('side_all') : W.t('v_' + v[0]));
  })));
  nav.appendChild(group(W.t('categories'), 'categories', (W.categories || []).map(function (c) {
    return item('category', c.id, W.tile(c.kind || 'other', true), c.name);
  })));
  nav.appendChild(group(W.t('queues'), 'queues', (W.queues || []).map(function (q) {
    return item('queue', q.id, W.icon('queue', 'ic-16'), q.name,
      q.running ? W.el('span', { class: 'dot', title: T('Running') }, W.el('span', { class: 'sr-only', text: T('Running') })) : null);
  })));
  W.updateSidebar();
};

W.updateSidebar = function () {
  if (W.state.page === 'settings') return;
  W.$$('#sidebar .side-item').forEach(function (b) {
    var type = b.getAttribute('data-type'), id = b.getAttribute('data-id');
    if (!type) return;
    var current = W.state.page === 'list' && W.state.view.type === type && W.state.view.id === id;
    b.setAttribute('aria-current', String(current));
    var n = (W.items || []).filter(function (i) { return W.inView(i, { type: type, id: id }); }).length;
    W.setText(b.querySelector('.count'), W.state.loading ? '' : String(n));
  });
};

W.setView = function (type, id) {
  W.state.view = { type: type, id: id };
  W.state.selected = {}; W.state.selecting = false; W.state.active = null;
  W.showPage('list');
  W.closeDrawer();
  W.$('#list-scroll').scrollTop = 0;
  W.refresh();
  W.updateSidebar();
};

W.rebuildList = function () {
  var tbody = W.$('#tbody');
  var hadFocus = tbody.contains(document.activeElement);
  rows = {}; W.clear(tbody); tbody.classList.remove('placeholder');
  selSignature = '';
  buildHead();
  W.refresh();
  if (hadFocus && W.state.active && rows[W.state.active]) rows[W.state.active].tr.focus();
};

W.rowFor = function (id) { return rows[id] && rows[id].tr.isConnected ? rows[id].tr : null; };
W.listFallbackFocus = function () {
  if (W.state.page !== 'list') return W.$('#content button');
  return (W.state.active && W.rowFor(W.state.active)) || W.$('#btn-add');
};

/* ---------- selection ---------- */
function setSelected(id, on) { if (on) W.state.selected[id] = true; else delete W.state.selected[id]; }
function selectAll() { shown.forEach(function (id) { W.state.selected[id] = true; }); W.refresh({ soft: true }); }
W.clearSelection = function () { W.state.selected = {}; W.state.selecting = false; W.refresh({ soft: true }); };
function rangeTo(id) {
  var a = shown.indexOf(W.state.anchor), b = shown.indexOf(id);
  if (a < 0) a = b;
  for (var i = Math.min(a, b); i <= Math.max(a, b); i++) W.state.selected[shown[i]] = true;
}
function toggle(id) { setSelected(id, !W.state.selected[id]); W.state.anchor = id; W.refresh({ soft: true }); }
W.selectIds = function (ids) { ids.forEach(function (id) { W.state.selected[id] = true; }); W.refresh(); };

/* ---------- real actions ---------- */
function after() { W.refresh({ soft: true }); W.updateSidebar(); W.updateWindow(); W.updateHeader(); }
W.afterAction = after;
W.resume = function (items) {
  var ids = items.map(function (i) { return i.id; });
  if (ids.length) runAction('start', ids);
};
W.pause = function (items) {
  var ids = items.map(function (i) { return i.id; });
  if (ids.length) runAction('pause', ids);
};
W.removeAsk = function (items, then) {
  if (!items.length || W.state.offline) return;
  var ids = items.map(function (i) { return i.id; });
  askRemove(ids);
  if (then) then();
};
W.copyText = function (text) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(function () { W.toast(T('Copied')); }, function () { W.toast(T('Couldn\'t copy'), true); });
  } else W.toast(T('Copying needs a secure connection.'), true);
};

/* Right-click menu, identical to More. Only actions the server actually supports appear. */
W.menuItems = function (items) {
  var one = items.length === 1 ? items[0] : null;
  var off = W.state.offline ? T('The server is unreachable') : '';
  var out = [];
  function sep() { if (out.length && !out[out.length - 1].sep) out.push({ sep: true }); }
  var r = items.filter(canResume).length, p = items.filter(canPause).length, n = items.length;

  if (one) {
    out.push({ label: W.t('open'), icon: 'preview', action: function () { W.openWindow(one.id); } });
    if (canPause(one)) out.push({ label: W.t('pause'), icon: 'pause', disabled: off, action: function () { W.pause([one]); } });
    else if (one.state === 'finished') out.push({ label: W.t('resume'), icon: 'resume', disabled: T('Already finished'), action: function () { W.resume([one]); } });
    else out.push({ label: W.t('resume'), icon: 'resume', disabled: off, action: function () { W.resume([one]); } });
  } else {
    out.push({ label: effect(W.t('resume'), r, n), icon: 'resume', disabled: off || (r ? '' : T('Nothing selected is stopped')), action: function () { W.resume(items); } });
    out.push({ label: effect(W.t('pause'), p, n), icon: 'pause', disabled: off || (p ? '' : T('Nothing selected is running')), action: function () { W.pause(items); } });
  }
  sep();
  if (one) {
    out.push({ label: W.t(one.torrent ? 'copyMagnet' : 'copyLink'), icon: one.torrent ? 'magnet' : 'copy', action: function () { W.copyText(one.url); } });
    if (one.torrent) {
      sep();
      out.push({ label: W.t('recheck'), icon: 'refresh', disabled: off, action: function () { recheck(one); } });
      out.push({ label: W.t('reannounce'), icon: 'feed', disabled: off, action: function () { reannounce(one); } });
    }
  }
  sep();
  out.push({ label: W.t('remove'), icon: 'remove', danger: true, disabled: off, action: function () { W.removeAsk(items); } });
  return out;
};
function recheck(one) { manage({ op: 'torrent.action', id: one.id, action: 'recheck' }).then(function () { W.toast(T('Torrent operation requested. Results appear in Activity.')); }, function (e) { W.toast(message(e), true); }); }
function reannounce(one) { manage({ op: 'torrent.action', id: one.id, action: 'reannounce' }).then(function () { W.toast(T('Torrent operation requested. Results appear in Activity.')); }, function (e) { W.toast(message(e), true); }); }

function targetsFor(id) {
  return W.state.selected[id] ? selectedItems() : [W.item(id)];
}

function listMenu(anchor) {
  var off = W.state.offline ? T('The server is unreachable') : '';
  var here = (W.items || []).filter(function (i) { return W.inView(i) && matches(i); });
  var fin = (W.items || []).filter(function (i) { return i.state === 'finished'; });
  var items = [
    { label: W.t('resumeAll'), icon: 'resume', disabled: off || (here.some(canResume) ? '' : T('Nothing to resume')), action: function () { W.resume(here); } },
    { label: W.t('stopAll'), icon: 'stop', disabled: off || (here.some(canPause) ? '' : T('Nothing is running')), action: function () { W.pause(here); } },
    { sep: true },
    { label: W.t('deleteCompleted'), icon: 'remove', disabled: off || (fin.length ? '' : T('Nothing has finished')), action: function () {
      if (!fin.length) return;
      askRemove(fin.map(function (i) { return i.id; }), true);
    } }
  ];
  if (W.isPhone()) {
    var keys = [['name', W.t('c_name')], ['size', W.t('c_size')], ['progress', W.t('c_progress')], ['status', W.t('c_status')], ['speed', W.t('c_speed')], ['eta', W.t('c_eta')]];
    items.unshift(
      { label: W.t('select'), icon: 'complete', action: function () { W.state.selecting = true; W.refresh({ soft: true }); } },
      { label: W.t('sortBy'), icon: 'sort', submenu: keys.map(function (k) {
        return { label: k[1], radio: true, check: W.state.sort.key === k[0], action: function () { W.state.sort = { key: k[0], dir: k[0] === 'name' || k[0] === 'status' ? 1 : -1 }; buildHead(); W.refresh(); } };
      }) },
      { sep: true });
  }
  W.menu(items, { anchor: anchor, label: W.t('list') });
}
W.selectionMenu = function (anchor) { W.menu(W.menuItems(selectedItems()), { anchor: anchor }); };
W.selectedItems = selectedItems;

/* ---------- events ---------- */
function focusRow(id, extend) {
  if (!id) return;
  var prev = W.state.active;
  W.state.active = id;
  if (extend) { if (!W.state.anchor) W.state.anchor = prev; rangeTo(id); }
  W.refresh({ soft: true });
  var tr = rows[id].tr;
  tr.focus({ preventScroll: true });
  tr.scrollIntoView({ block: 'nearest' });
  var sc = W.$('#list-scroll');
  if (tr.offsetTop < sc.scrollTop + 28) sc.scrollTop = tr.offsetTop - 28;
}

W.initList = function () {
  var tbody = W.$('#tbody');
  var press = null, longPressed = false;

  tbody.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    var id = tr.getAttribute('data-id'), r = rows[id], it = W.item(id);
    if (!it) return;
    W.state.active = id;
    if (longPressed) { longPressed = false; e.preventDefault(); W.refresh({ soft: true }); return; }
    if (e.target === r.check) {
      if (e.shiftKey) rangeTo(id); else { setSelected(id, r.check.checked); W.state.anchor = id; }
      W.refresh({ soft: true }); return;
    }
    if (e.target.closest('.c-check')) { toggle(id); return; }
    if (r.act.contains(e.target)) {
      if (canPause(it)) W.pause([it]); else if (it.state !== 'finished') W.resume([it]);
      return;
    }
    if (r.more.contains(e.target)) { W.menu(W.menuItems(targetsFor(id)), { anchor: r.more, fallback: W.listFallbackFocus }); return; }
    if (e.shiftKey) { rangeTo(id); W.refresh({ soft: true }); return; }
    if (e.ctrlKey || e.metaKey || W.state.selecting) { toggle(id); return; }
    W.refresh({ soft: true });
    W.openWindow(id, tr);
  });
  tbody.addEventListener('mousedown', function (e) { if (e.shiftKey) e.preventDefault(); });

  tbody.addEventListener('contextmenu', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    e.preventDefault();
    var id = tr.getAttribute('data-id');
    if (longPressed || (W.isPhone() && e.pointerType !== 'mouse' && e.button !== 2)) return;
    W.state.active = id;
    W.refresh({ soft: true });
    tr.focus({ preventScroll: true });
    var x = e.clientX, y = e.clientY;
    if (!x && !y) { var b = tr.getBoundingClientRect(); x = b.left + 80; y = b.bottom; }
    W.menu(W.menuItems(targetsFor(id)), { x: x, y: y, returnFocus: tr, fallback: W.listFallbackFocus });
  });

  // long press selects on phones
  tbody.addEventListener('pointerdown', function (e) {
    longPressed = false;
    var tr = e.target.closest('tr[data-id]');
    if (!tr || e.pointerType === 'mouse' && !W.isPhone() || e.target.closest('button, input')) return;
    press = { x: e.clientX, y: e.clientY, t: setTimeout(function () {
      longPressed = true; W.state.selecting = true; toggle(tr.getAttribute('data-id'));
      press = null;
    }, 500) };
  });
  function cancelPress() { if (press) { clearTimeout(press.t); press = null; } }
  tbody.addEventListener('pointerup', cancelPress);
  tbody.addEventListener('pointercancel', cancelPress);
  tbody.addEventListener('pointermove', function (e) { if (press && (Math.abs(e.clientX - press.x) > 8 || Math.abs(e.clientY - press.y) > 8)) cancelPress(); });

  tbody.addEventListener('keydown', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    var id = tr.getAttribute('data-id'), i = shown.indexOf(id);
    var onRow = e.target === tr || e.target.type === 'checkbox';
    if (e.key === 'ArrowDown') { e.preventDefault(); focusRow(shown[Math.min(shown.length - 1, i + 1)], e.shiftKey); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); focusRow(shown[Math.max(0, i - 1)], e.shiftKey); }
    else if (e.key === 'Home') { e.preventDefault(); focusRow(shown[0], e.shiftKey); }
    else if (e.key === 'End') { e.preventDefault(); focusRow(shown[shown.length - 1], e.shiftKey); }
    else if (e.key === ' ' && onRow) { e.preventDefault(); toggle(id); }
    else if (e.key === 'Enter' && e.target === tr) { e.preventDefault(); W.openWindow(id, tr); }
    else if (e.key === 'Delete') { e.preventDefault(); W.removeAsk(targetsFor(id)); }
    else if ((e.key === 'F10' && e.shiftKey) || e.key === 'ContextMenu') {
      e.preventDefault();
      var b = tr.getBoundingClientRect();
      W.menu(W.menuItems(targetsFor(id)), { x: document.documentElement.dir === 'rtl' ? b.right - 80 : b.left + 80, y: b.bottom, returnFocus: tr, fallback: W.listFallbackFocus });
    }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAll(); }
    else if (e.key === 'Escape' && (W.state.selecting || selectedItems().length)) { e.preventDefault(); W.clearSelection(); }
  });
  tbody.addEventListener('focusin', function (e) {
    var tr = e.target.closest('tr[data-id]');
    if (tr && W.state.active !== tr.getAttribute('data-id')) { W.state.active = tr.getAttribute('data-id'); W.refresh({ soft: true }); }
  });

  var scroller = W.$('#list-scroll');
  scroller.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') held = true; });
  scroller.addEventListener('pointerleave', function () { held = false; W.refresh({ soft: true }); });

  W.$$('#source-filter button').forEach(function (b) {
    b.addEventListener('click', function () { W.state.source = b.getAttribute('data-source'); syncSource(); W.refresh(); });
  });
  W.$('#btn-list').addEventListener('click', function () { listMenu(this); });
  W.$('#btn-columns').addEventListener('click', function () { W.menu(columnItems(), { anchor: this, label: W.t('columns') }); });
  W.$('#btn-queue-run').addEventListener('click', async function () {
    var q = (W.queues || []).filter(function (x) { return x.id === W.state.view.id; })[0];
    if (!q || queueSubmitting) return;
    queueSubmitting = true;
    try { await queueAction(q.id, !q.running); }
    catch (e) { W.toast(message(e), true); }
    finally { queueSubmitting = false; W.refresh({ soft: true }); }
  });
  buildHead();
};

W.sortKey = function (key, dir) { W.state.sort = { key: key, dir: dir }; buildHead(); W.refresh(); };
