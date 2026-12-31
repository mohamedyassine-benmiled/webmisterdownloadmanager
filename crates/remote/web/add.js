/* The one Add dialog. Kept in memory so the draft survives closing. */
'use strict';

var addUi = null;
var addSeq = 0;
var addBusy = false;
var chosenFile = null;
var addText = '';
var addGeneration = 0;
var torrentLookup = null;

function addLines(text) { return text.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean); }
function addFileName(url) {
  var path = url.split(/[?#]/)[0].replace(/\/+$/, '');
  var part = path.split('/').pop() || 'download';
  try { return decodeURIComponent(part); } catch (e) { return part; }
}
function addValid(u) { return /^(https?|ftps?):\/\/[^\s/]+/i.test(u) || /^magnet:\?/i.test(u); }

function torrentSelected(tl) {
  if (!tl || !tl.info) return [];
  return (tl.info.files || []).filter(function (f) { return !!tl.checks[f.index]; })
    .map(function (f) { return f.index; }).sort(function (a, b) { return a - b; });
}
function torrentRanges(indexes) {
  var parts = [], start = null, prev = null;
  indexes.forEach(function (i) {
    if (start === null) { start = prev = i; }
    else if (i === prev + 1) { prev = i; }
    else { parts.push(start === prev ? String(start) : start + '-' + prev); start = prev = i; }
  });
  if (start !== null) parts.push(start === prev ? String(start) : start + '-' + prev);
  return parts.join(',');
}
function torrentRetryable(tl) {
  return !!(tl && !tl.loading && tl.error && tl.error.code !== 'not-a-torrent');
}
function torrentCanAdd(tl) {
  if (!tl || tl.loading) return false;
  if (tl.error) return tl.error.code !== 'not-a-torrent';
  if (!tl.info) return false;
  if (tl.info.duplicate != null) return false;
  if (tl.info.files_truncated) return true;
  return torrentSelected(tl).length > 0;
}
function torrentPathDepth(info, path) {
  var p = String(path || '').replace(/\\/g, '/');
  var prefix = info && info.name ? String(info.name).replace(/\\/g, '/') + '/' : '';
  if (prefix && p.indexOf(prefix) === 0) p = p.slice(prefix.length);
  var parts = p.split('/').filter(Boolean);
  return Math.max(0, parts.length - 1);
}

function detectAdd(text, file) {
  if (file) return { type: 'torrent', name: file.name };
  var list = addLines(text);
  if (!list.length) return { type: 'none' };
  if (list.length > 1) return { type: 'many' };
  var u = list[0];
  if (/^magnet:\?/i.test(u)) {
    var dn = /[?&]dn=([^&]+)/.exec(u), name = '';
    if (dn) { try { name = decodeURIComponent(dn[1].replace(/\+/g, ' ')); } catch (e) { name = dn[1]; } }
    return { type: 'magnet', name: name || T('Magnet link'), url: u };
  }
  if (/\.torrent($|\?)/i.test(u)) return { type: 'torrent', name: addFileName(u), url: u };
  if (!addValid(u)) return { type: 'invalid' };
  return { type: 'link', name: addFileName(u), url: u };
}

function buildAdd() {
  var area = W.el('textarea', { id: 'add-text', rows: '1', spellcheck: 'false', dir: 'ltr', placeholder: T('https://..., magnet:..., or a torrent file') });
  var detectBox = W.el('div', { class: 'detect', 'aria-live': 'polite', hidden: true });
  var fileInput = W.el('input', { id: 'torrent-file', type: 'file', accept: '.torrent,application/x-bittorrent', hidden: true });
  var choose = W.el('button', { type: 'button', id: 'torrent-picker', class: 'btn btn-small' }, W.icon('folder', 'ic-16'), W.el('span', { text: T('Choose torrent file') }));
  var discard = W.el('button', { type: 'button', id: 'discard-add', class: 'btn-link', text: T('Discard draft'), hidden: true });
  var cat = W.el('select', { id: 'add-category' });
  var start = W.el('select', { id: 'add-when' });
  var main = W.el('button', { type: 'submit', class: 'btn btn-primary', id: 'add-submit', text: T('Add download') });
  var cancel = W.el('button', { type: 'button', class: 'btn', text: T('Cancel') });
  var form = W.el('form', { id: 'add-form' },
    W.el('div', { class: 'dlg-body' },
      W.el('div', { class: 'field add-field' }, W.el('label', { for: 'add-text', text: T('Address') }), area),
      W.el('div', { class: 'add-row' }, choose, W.el('span', { class: 'grow' }), discard),
      detectBox,
      W.el('div', { class: 'grid2' }, W.el('div', { class: 'field' }, W.el('label', { for: 'add-category', text: T('Category') }), cat),
        W.el('div', { class: 'field' }, W.el('label', { for: 'add-when', text: T('Start') }), start))),
    W.el('div', { class: 'dlg-foot' }, cancel, main), fileInput);
  var dlg = W.el('dialog', { class: 'add', id: 'add-panel', 'aria-labelledby': 'add-title' },
    W.el('div', { class: 'dlg-head' }, W.el('h2', { id: 'add-title', text: T('Add download') }), W.iconBtn('close', T('Close'), function () { closeAdd(); })),
    form);

  function grow() {
    var max = 8 * 20 + 14;
    area.style.height = 'auto';
    var h = Math.max(W.isPhone() ? 40 : 32, Math.min(area.scrollHeight + 2, max));
    area.style.height = h + 'px';
  }
  function syncOptions() {
    var cats = (W.categories || []).map(function (c) { return [c.id, c.name]; });
    selectOptions(cat, [['', T('Automatic (by file type)')]].concat(cats));
    selectOptions(start, [['', T('Now')]].concat((W.queues || []).map(function (q) { return [q.id, F('Wait in {queue}', { queue: q.name })]; })));
  }
  var on = false, lastDet = null;
  function paintButton() {
    var torrentKind = lastDet && (lastDet.type === 'torrent' || lastDet.type === 'magnet');
    var label = T(torrentKind ? 'Add torrent' : 'Add download'), enabled = on;
    if (addBusy) { label = T('Adding...'); enabled = false; }
    main.textContent = label;
    main.disabled = !enabled || W.state.offline;
  }
  function startLookup(file) {
    var tl = { id: ++addSeq, file: file, loading: true, info: null, error: null, checks: {}, boxes: null, view: null, version: 0, defaultsAll: false };
    torrentLookup = tl;
    (async function () {
      try {
        var info = await api('v1/torrent/inspect', { body: await file.arrayBuffer(), headers: { 'Content-Type': 'application/x-bittorrent' } });
        if (torrentLookup !== tl) return;
        tl.loading = false; tl.info = info; tl.version++;
        tl.defaultsAll = !!(info.files && info.files.length && info.files.every(function (f) { return !!f.selected; }));
        (info.files || []).forEach(function (f) { tl.checks[f.index] = !!f.selected; });
      } catch (e) {
        if (torrentLookup !== tl) return;
        tl.loading = false; tl.error = e; tl.version++;
      }
      if (dlg.open) render();
    })();
    return tl;
  }
  function paintTorrentSummary(tl) {
    var out = tl && tl.view && tl.view.summary;
    if (!out || !tl || !tl.info) return;
    var files = tl.info.files || [];
    var picked = 0, sum = 0;
    for (var i = 0; i < files.length; i++) {
      var f = files[i];
      if (tl.checks[f.index]) { picked++; sum += f.size || 0; }
    }
    out.textContent = F('{selected} of {total} files selected · {size}', { selected: picked, total: files.length, size: W.fmtSize(sum) });
  }
  function paintTorrentButton(tl) {
    on = torrentCanAdd(tl);
    if (addUi) addUi.ready = on;
    paintButton();
  }
  function setAllTorrent(tl, value) {
    tl.boxes.forEach(function (box, index) { box.checked = value; tl.checks[index] = value; });
    paintTorrentSummary(tl);
    paintTorrentButton(tl);
  }
  function buildTorrentView(tl, removeBtn) {
    var box = W.el('div', { class: 'checklist', id: 'add-torrent-files', role: 'group', 'aria-label': T('Files') });
    tl.boxes = new Map();
    (tl.info.files || []).forEach(function (f) {
      var cb = W.el('input', { type: 'checkbox', 'data-file-index': String(f.index), checked: !!tl.checks[f.index] });
      tl.boxes.set(f.index, cb);
      cb.addEventListener('change', function () {
        tl.checks[f.index] = cb.checked;
        paintTorrentSummary(tl);
        paintTorrentButton(tl);
      });
      var depth = torrentPathDepth(tl.info, f.path);
      var label = W.el('label', depth ? { style: 'padding-inline-start:' + (8 + depth * 20) + 'px' } : null, cb,
        W.el('span', { class: 'cl-name', dir: 'auto', text: f.path, title: f.path }),
        W.el('bdi', { class: 'cl-size', dir: 'ltr', text: W.fmtSize(f.size) }));
      box.appendChild(label);
    });
    var summary = W.el('span', { class: 'detect-sub', id: 'add-sel-summary' });
    var row = W.el('div', { class: 'add-row' },
      W.el('button', { type: 'button', class: 'btn-link', id: 'add-select-all', text: T('Select all'), onclick: function () { setAllTorrent(tl, true); } }),
      W.el('button', { type: 'button', class: 'btn-link', id: 'add-select-none', text: T('Select none'), onclick: function () { setAllTorrent(tl, false); } }),
      summary, W.el('span', { class: 'grow' }), removeBtn);
    tl.view = { nodes: [box, row], box: box, summary: summary };
    paintTorrentSummary(tl);
    return tl.view.nodes;
  }
  function torrentDetectKey(d, chosenFile, tl) {
    return [owner ? 'o' : 'v', d.type, d.name || '', d.url || '',
      chosenFile ? (chosenFile.name + ':' + chosenFile.size + ':' + chosenFile.lastModified) : '', tl ? tl.id + ':' + tl.version : ''].join('\n');
  }
  var renderedSig = null;
  function render() {
    var d = detectAdd(area.value, chosenFile);
    var torrentOwner = d.type === 'torrent' && chosenFile && owner;
    var tl = torrentOwner ? (torrentLookup && torrentLookup.file === chosenFile ? torrentLookup : startLookup(chosenFile)) : null;
    lastDet = d;
    discard.hidden = !(area.value || chosenFile);
    syncOptions();
    var sig = torrentDetectKey(d, chosenFile, tl);
    if (sig === renderedSig && detectBox.childNodes.length > 0) {
      on = d.type === 'invalid' || d.type === 'many' || d.type === 'none' ? false : torrentOwner ? torrentCanAdd(tl) : true;
      paintButton();
      if (addUi) addUi.ready = on;
      return;
    }
    renderedSig = sig;
    W.clear(detectBox);
    detectBox.hidden = d.type === 'none';
    if (d.type === 'invalid') {
      detectBox.appendChild(W.el('div', { class: 'detect-head' }, W.icon('warning'),
        W.el('div', { class: 'grow' }, W.el('div', { class: 'detect-title', text: T('Not an address yet') }), W.el('div', { class: 'detect-sub', text: T('Enter a link that starts with http, https, ftp or magnet.') }))));
      on = false;
    } else if (d.type === 'many') {
      detectBox.appendChild(W.el('div', { class: 'detect-head' }, W.icon('link'),
        W.el('div', { class: 'grow' }, W.el('div', { class: 'detect-title', text: T('One address at a time') }), W.el('div', { class: 'detect-sub', text: T('Add one link, magnet or torrent file at a time.') }))));
      on = false;
    } else if (d.type === 'magnet' || d.type === 'link' || d.type === 'torrent') {
      var kind = d.type === 'torrent' ? 'magnet' : d.type === 'magnet' ? 'magnet' : W.kindOf({ name: d.name });
      var sub = d.type === 'magnet' ? T('Magnet link') : d.type === 'link' ? T('Download link') : T('Torrent file');
      if (d.type === 'torrent' && W.state.lastSnapshot && W.state.lastSnapshot.free != null) {
        sub = F('Torrent file · {size} free on the server', { size: W.fmtSize(W.state.lastSnapshot.free) });
      }
      detectBox.appendChild(W.el('div', { class: 'detect-head' }, d.type === 'magnet' || d.type === 'torrent' ? W.icon('magnet') : W.tile(kind),
        W.el('div', { class: 'grow' },
          W.el('div', { class: 'detect-title', dir: 'auto', text: d.name, title: d.name }),
          W.el('div', { class: 'detect-sub', text: sub }))));
      if (d.type === 'magnet') {
        detectBox.appendChild(W.el('div', { class: 'detect-sub', id: 'add-magnet-note', text: T('A magnet link gets its file list from peers after it is added; choose the files to download in the download window.') }));
      }
      var removeBtn = d.type === 'torrent' && chosenFile
        ? W.el('button', { type: 'button', class: 'btn-link', text: T('Remove file'), onclick: function () { chosenFile = null; torrentLookup = null; fileInput.value = ''; render(); area.focus(); } })
        : null;
      if (d.type === 'torrent' && chosenFile && owner) {
        if (tl.loading) {
          detectBox.appendChild(W.el('div', { class: 'detect-sub', text: T('Reading the torrent...') }));
        } else if (tl.error) {
          if (torrentRetryable(tl)) {
            detectBox.appendChild(W.el('div', { class: 'add-row' },
              W.el('span', { class: 'detect-sub add-error', text: message(tl.error) }),
              W.el('button', { type: 'button', class: 'btn-link', id: 'add-inspect-retry', text: T('Try again'), onclick: function () { startLookup(chosenFile); render(); } })));
          } else {
            detectBox.appendChild(W.el('div', { class: 'detect-sub add-error', text: message(tl.error) }));
          }
        } else if (tl.info) {
          if (tl.info.duplicate != null) {
            detectBox.appendChild(W.el('div', { class: 'add-row' },
              W.el('span', { class: 'detect-sub', text: T('This torrent is already in the list') }),
              W.el('button', { type: 'button', class: 'btn btn-small', id: 'add-open-duplicate', text: T('Open download'), onclick: function () { var id = tl.info.duplicate; closeAdd(); W.openWindow(id); } })));
          } else if (tl.info.files_truncated) {
            detectBox.appendChild(W.el('div', { class: 'detect-sub', text: T('This torrent has too many files to choose here; it will be added with its default file selection.') }));
          } else {
            var nodes = tl.view ? tl.view.nodes : buildTorrentView(tl, removeBtn);
            nodes.forEach(function (n) { detectBox.appendChild(n); });
          }
        }
        on = torrentCanAdd(tl);
      } else {
        if (removeBtn) detectBox.appendChild(W.el('div', { class: 'add-row' }, W.el('span', { class: 'grow' }), removeBtn));
        on = true;
      }
    } else { on = false; }
    paintButton();
    if (addUi) addUi.ready = on;
  }
  function reset() {
    addText = ''; chosenFile = null; torrentLookup = null; area.value = ''; fileInput.value = '';
    cat.value = ''; start.value = ''; addBusy = false;
    render(); grow();
  }
  function closeAdd() { if (addUi && addUi.close) addUi.close(); }

  area.addEventListener('input', function () { addText = area.value; chosenFile = null; torrentLookup = null; fileInput.value = ''; render(); grow(); });
  area.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (addUi && addUi.ready) submitAdd(); }
    else if (e.key === 'Enter' && !e.shiftKey && addLines(area.value).length === 1 && detectAdd(area.value, chosenFile).type === 'link') { e.preventDefault(); if (addUi && addUi.ready) submitAdd(); }
  });
  choose.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var file = fileInput.files[0]; chosenFile = null; torrentLookup = null;
    if (!file) { render(); return; }
    if (file.size > 10 * 1024 * 1024) { W.toast(T('This file is too large to be a torrent.'), true); fileInput.value = ''; render(); return; }
    chosenFile = file; area.value = ''; addText = ''; render(); grow();
  });
  discard.addEventListener('click', function () { reset(); area.focus(); });
  cancel.addEventListener('click', closeAdd);

  async function submitAdd() {
    if (addBusy || !addUi || !addUi.ready) return;
    var generation = addGeneration;
    var category = cat.value, queue = start.value, startNow = queue === '';
    var url = area.value.trim();
    var file = chosenFile;
    if (!url && !file) { area.focus(); return; }
    if (url && addLines(url).length > 1) { render(); return; }
    var sentText = area.value, sentFile = chosenFile, sentModeCat = category, sentQueue = queue;
    submit(form, async function () {
      addBusy = true; render();
      try {
        var result;
        if (file) {
          var query = new URLSearchParams({ category: category, queue: queue, start: String(startNow) });
          var tl = owner && torrentLookup && torrentLookup.file === file ? torrentLookup : null;
          if (tl && tl.info && !tl.info.files_truncated && tl.info.duplicate == null) {
            var picked = torrentSelected(tl);
            var allPicked = picked.length === (tl.info.files || []).length;
            if (!(allPicked && tl.defaultsAll)) query.set('files', torrentRanges(picked));
          }
          result = await api('v1/torrent?' + query, { body: await file.arrayBuffer(), headers: { 'Content-Type': 'application/x-bittorrent' } });
        } else if (owner) {
          result = await manage({ op: 'download.add', url: url, category: category, queue: queue, start: startNow });
        } else {
          result = await api('v1/downloads', { json: { url: url, category: category, queue: queue, start: startNow } });
        }
        while (result.confirmation === 'duplicate') {
          var choice = await askDuplicate(result); if (!['new', 'existing'].includes(choice)) return;
          result = await manage({ op: 'download.add', url: url, category: category, queue: queue, start: startNow, existing_id: result.id, duplicate_choice: choice });
        }
        if (!Number.isSafeInteger(result.id) && result.pending !== true) throw new Error('No acceptance');
        if (result.pending && result.request_id) { pendingAdditions.set(result.request_id, { name: file?.name || T('Torrent'), state: 'pending' }); renderAdditionResults(); }
        if (area.value === sentText && chosenFile === sentFile && cat.value === sentModeCat && start.value === sentQueue) {
          addText = ''; area.value = ''; chosenFile = null; torrentLookup = null; fileInput.value = '';
          syncedClean = true;
        }
        if (generation === addGeneration && dlg.open) closeAdd();
        var notice;
        if (!result.pending) notice = result.duplicate ? T('Using the existing download.') : T('Added.');
        else if (!owner) notice = T('Torrent submitted. Sign in as the owner to check whether it was added.');
        else if (result.request_id) notice = T('Torrent submitted for validation. Check Torrent additions for the result.');
        else notice = T('Torrent submitted, but this server cannot report its admission result. Check the download list and server logs before retrying.');
        W.toast(notice);
        await refresh();
        if (result.duplicate && Number.isSafeInteger(result.id) && authenticated && !document.querySelector('dialog[open]')) W.openWindow(result.id);
      } finally {
        addBusy = false;
        if (dlg.open) render();
      }
    });
  }
  var syncedClean = false;
  form.addEventListener('submit', function (e) { e.preventDefault(); syncedClean = false; submitAdd(); });

  addUi = {
    dlg: dlg, area: area, form: form, render: render, grow: grow, reset: reset, ready: false,
    close: null,
    fill: function (text, file) {
      torrentLookup = null;
      if (file) { chosenFile = file; area.value = ''; addText = ''; }
      else { chosenFile = null; fileInput.value = ''; area.value = text || ''; addText = area.value; }
      render(); grow();
    },
    open: function () {
      syncOptions();
      if (dlg.open) { area.focus(); return; }
      var opener = document.activeElement && document.activeElement !== document.body ? document.activeElement : W.$(W.isPhone() ? '#bottombar button' : '#btn-add');
      addUi.close = W.modal(dlg, { opener: opener, fallback: W.listFallbackFocus, onClose: function () { addGeneration++; } });
      render(); grow();
      area.focus();
    },
    resetDraft: function () { if (dlg.open && addUi.close) addUi.close(); reset(); }
  };
  document.body.appendChild(dlg);
  reset();
}

W.openAdd = function (text, opts) {
  opts = opts || {};
  if (W.state.offline) { W.toast(T('Can\'t add while the server is unreachable'), true); return; }
  if (!addUi) buildAdd();
  if (text || opts.file) addUi.fill(text || '', opts.file);
  addUi.open();
};
W.resetAddDraft = function () { if (addUi) addUi.resetDraft(); };
W.syncAdd = function () { if (addUi) addUi.render(); };
