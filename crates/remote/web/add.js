/* The one Add dialog. Kept in memory so the draft survives closing. */
'use strict';

var addUi = null;
var addSeq = 0;
var addBusy = false;
var chosenFile = null;
var addText = '';
var addGeneration = 0;

function addLines(text) { return text.split(/\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean); }
function addFileName(url) {
  var path = url.split(/[?#]/)[0].replace(/\/+$/, '');
  var part = path.split('/').pop() || 'download';
  try { return decodeURIComponent(part); } catch (e) { return part; }
}
function addValid(u) { return /^(https?|ftps?):\/\/[^\s/]+/i.test(u) || /^magnet:\?/i.test(u); }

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
  function render() {
    var d = detectAdd(area.value, chosenFile);
    lastDet = d;
    W.clear(detectBox);
    detectBox.hidden = d.type === 'none';
    discard.hidden = !(area.value || chosenFile);
    syncOptions();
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
      if (d.type === 'torrent' && chosenFile) {
        detectBox.appendChild(W.el('div', { class: 'add-row' }, W.el('span', { class: 'grow' }),
          W.el('button', { type: 'button', class: 'btn-link', text: T('Remove file'), onclick: function () { chosenFile = null; fileInput.value = ''; render(); area.focus(); } })));
      }
      on = true;
    } else { on = false; }
    paintButton();
    if (addUi) addUi.ready = on;
  }
  function reset() {
    addText = ''; chosenFile = null; area.value = ''; fileInput.value = '';
    cat.value = ''; start.value = ''; addBusy = false;
    render(); grow();
  }
  function closeAdd() { if (addUi && addUi.close) addUi.close(); }

  area.addEventListener('input', function () { addText = area.value; chosenFile = null; fileInput.value = ''; render(); grow(); });
  area.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (addUi && addUi.ready) submitAdd(); }
    else if (e.key === 'Enter' && !e.shiftKey && addLines(area.value).length === 1 && detectAdd(area.value, chosenFile).type === 'link') { e.preventDefault(); if (addUi && addUi.ready) submitAdd(); }
  });
  choose.addEventListener('click', function () { fileInput.click(); });
  fileInput.addEventListener('change', function () {
    var file = fileInput.files[0]; chosenFile = null;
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
          result = await api('v1/torrent?' + new URLSearchParams({ category: category, queue: queue, start: String(startNow) }), { body: await file.arrayBuffer(), headers: { 'Content-Type': 'application/x-bittorrent' } });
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
          addText = ''; area.value = ''; chosenFile = null; fileInput.value = '';
          syncedClean = true;
        }
        if (generation === addGeneration && dlg.open) closeAdd();
        W.toast(result.pending ? T(!owner ? 'Torrent submitted. Sign in as the owner to check whether it was added.' : result.request_id ? 'Torrent submitted for validation. Check Torrent additions for the result.' : 'Torrent submitted, but this server cannot report its admission result. Check the download list and server logs before retrying.') : T(result.duplicate ? 'Using the existing download.' : 'Added.'));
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
