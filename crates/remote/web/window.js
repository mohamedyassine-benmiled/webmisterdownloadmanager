/* The download window: same structure as the desktop one. Built once per opening, updated in place. */
'use strict';

var current = null;
var realBuilt = false;
var real = {};
var detailSnapshot = null;
const detailForms = ['detail-form', 'move-form', 'source-form', 'checksum-form', 'torrent-form', 'trackers-form'];
var activeUpper = 'status', activeLower = 'connections', detailsHidden = false;

function ltr(text) { return W.el('bdi', { dir: 'ltr', text: text }); }
function fld(labelText, control, wide) {
  var id = control.id || ('f' + Math.random().toString(36).slice(2));
  control.id = id;
  return W.el('div', { class: 'field' + (wide ? ' wide' : '') }, W.el('label', { for: id, text: labelText }), control);
}

function tabStrip(label, tabs, selected, onPick, panelId, idPrefix) {
  var strip = W.el('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  var buttons = tabs.map(function (t) {
    return W.el('button', { type: 'button', role: 'tab', class: 'tab', id: t[2] || (idPrefix + '-' + t[0]), 'data-tab': t[0], 'aria-controls': panelId, text: W.t(t[1]), onclick: function () { pick(t[0]); } });
  });
  function paint(id) {
    buttons.forEach(function (b) {
      var on = b.getAttribute('data-tab') === id;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function pick(id) { paint(id); onPick(id); }
  strip.addEventListener('keydown', function (e) {
    var i = buttons.indexOf(document.activeElement);
    if (i < 0) return;
    var rtl = document.documentElement.dir === 'rtl';
    var n = null;
    if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') || e.key === 'ArrowDown') n = (i + 1) % buttons.length;
    else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') || e.key === 'ArrowUp') n = (i - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = buttons.length - 1;
    if (n === null) return;
    e.preventDefault();
    pick(tabs[n][0]); buttons[n].focus();
  });
  buttons.forEach(function (b) { strip.appendChild(b); });
  paint(selected);
  return { node: strip, pick: pick, buttons: buttons };
}

/* ---------- one-time real controls, shared across openings to preserve drafts ---------- */
function markDirty(form) { if (form && form.id) { dirty.add(form.id); edits.set(form, (edits.get(form) || 0) + 1); } }

function buildReal() {
  if (realBuilt) return;
  realBuilt = true;

  /* detail form (limiter + properties) */
  real.detailForm = W.el('form', { id: 'detail-form' });
  real.limit = W.el('input', { id: 'detail-limit', type: 'number', min: '0', max: '1073741824', required: true });
  real.category = W.el('select', { id: 'detail-category', form: 'detail-form' });
  real.description = W.el('textarea', { id: 'detail-description', maxlength: '4096', rows: '2', form: 'detail-form' });
  real.destination = W.el('p', { id: 'detail-destination', class: 'field-help full' });
  real.saveProperties = W.el('button', { type: 'submit', form: 'detail-form', class: 'win-btn', id: 'detail-save-properties', text: T('Save changes') });
  real.torrentSpeed = W.el('div', { id: 'torrent-speed', class: 'field' });
  real.upload = W.el('input', { id: 'torrent-upload', type: 'number', min: '0', max: '1073741824', required: true, form: 'torrent-form' });
  real.torrentSpeed.append(
    W.el('label', { for: 'torrent-upload', text: T('Upload limit (KB/sec, 0: unlimited)') }), real.upload,
    W.el('button', { type: 'submit', form: 'torrent-form', class: 'win-btn', text: T('Save torrent changes') }));
  real.detailForm.append(
    W.el('div', { class: 'field' }, W.el('label', { for: 'detail-limit', text: T('Speed limit (KB/sec, 0: unlimited)') }), real.limit),
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'win-btn', id: 'detail-save-limit', text: T('Save changes') })),
    real.torrentSpeed);
  real.detailForm.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(e.target, async function () {
      await manage({ op: 'download.update', id: detailId, category: real.category.value, limit_kb: Number(real.limit.value), description: real.description.value });
      W.toast(T('Changes saved.')); await refresh();
    });
  });

  /* file tools */
  real.fileTools = W.el('div', { id: 'file-tools' });
  real.moveForm = W.el('form', { id: 'move-form' });
  real.moveName = W.el('input', { id: 'move-name', maxlength: '255', required: true, dir: 'auto' });
  real.moveFolder = W.el('input', { id: 'move-folder', dir: 'ltr', maxlength: '2048' });
  real.moveResult = W.el('p', { id: 'move-result', role: 'status', class: 'field-help' });
  real.moveForm.append(
    W.el('p', { class: 'field-help', text: T('Move a completed file or change a destination before downloading starts. Existing files are never replaced.') }),
    fld(T('File name'), real.moveName), fld(T('Folder relative to downloads directory'), real.moveFolder),
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'win-btn', text: T('Move or rename') })), real.moveResult);
  real.sourceForm = W.el('form', { id: 'source-form' });
  real.sourceUrl = W.el('input', { id: 'source-url', type: 'url', dir: 'ltr', maxlength: '8192', required: true });
  real.sourceResult = W.el('p', { id: 'source-result', role: 'status', class: 'field-help' });
  real.sourceForm.append(
    W.el('p', { class: 'field-help', text: T('Pause an unfinished download first. Existing data is kept and checked when it resumes. Stored request credentials are cleared.') }),
    fld(T('New download address'), real.sourceUrl),
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'win-btn', text: T('Replace address') })), real.sourceResult);
  real.checksumForm = W.el('form', { id: 'checksum-form' });
  real.checksumExpected = W.el('input', { id: 'checksum-expected', dir: 'ltr', maxlength: '256' });
  real.checksumResult = W.el('p', { id: 'checksum-result', role: 'status', class: 'field-help' });
  real.checksumActual = W.el('code', { id: 'checksum-actual', class: 'checksum-value', hidden: true });
  real.checksumForm.append(
    W.el('p', { class: 'field-help', text: T('Completed files are checked now. Pause unfinished downloads to set the checksum for their next run. Leave blank to clear it.') }),
    fld(T('Expected checksum (MD5, SHA-1, SHA-256, SHA-512 or CRC32):'), real.checksumExpected),
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'win-btn', text: T('Save and verify') })), real.checksumResult, real.checksumActual);
  real.fileToolsGrid = W.el('div', { class: 'tool-buttons' });
  real.fileToolHost = W.el('div', { class: 'tool-view', hidden: true });
  real.fileForms = { move: real.moveForm, source: real.sourceForm, checksum: real.checksumForm };
  real.fileToolLabels = { move: 'Move or rename', source: 'Replace link', checksum: 'Verify checksum' };
  ['move', 'source', 'checksum'].forEach(function (key) {
    real.fileToolsGrid.appendChild(W.el('button', { type: 'button', class: 'win-btn', text: T(real.fileToolLabels[key]), onclick: function () { openFileTool(key); } }));
  });
  real.fileToolsGrid.appendChild(W.el('button', { type: 'button', class: 'win-btn st-error', text: W.t('remove'), onclick: function () {
    var item = W.item(detailId); if (item) W.removeAsk([item]);
  } }));
  real.fileTools.append(real.fileToolsGrid, real.fileToolHost);

  for (const [form, payload, feedback] of [
    ['move-form', function () { return { op: 'download.move', name: real.moveName.value, folder: real.moveFolder.value }; }, function () { return T('Move requested. The destination updates when the file operation finishes.'); }],
    ['source-form', function () { return { op: 'download.source', url: real.sourceUrl.value }; }, function () { return T('Address replaced. Start the download to resume.'); }],
    ['checksum-form', function () { return { op: 'download.checksum', expected: real.checksumExpected.value }; }, function () { return T('Checksum saved.'); }]
  ]) {
    var formEl = real[{ 'move-form': 'moveForm', 'source-form': 'sourceForm', 'checksum-form': 'checksumForm' }[form]];
    formEl.addEventListener('submit', function (e) {
      e.preventDefault(); var id = detailId;
      submit(e.target, async function () {
        await manage(Object.assign(payload(), { id: id })); W.toast(feedback());
        await refresh(); if (detailId === id && current && current.dlg.open) await loadDetails(id, false);
      });
    });
  }

  /* torrent files form */
  real.torrentForm = W.el('form', { id: 'torrent-form' });
  real.torrentFiles = W.el('div', { id: 'torrent-files', class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': T('Files') });
  real.torrentSave = W.el('button', { type: 'submit', class: 'win-btn', text: T('Save torrent changes') });
  real.torrentForm.append(real.torrentFiles, W.el('div', { class: 'save-row' }, real.torrentSave));
  real.order = W.el('input', { id: 'torrent-order', type: 'checkbox', form: 'torrent-form' });
  real.ends = W.el('input', { id: 'torrent-ends', type: 'checkbox', form: 'torrent-form' });
  real.torrentHealth = W.el('p', { id: 'torrent-health', class: 'field-help', role: 'status' });
  real.torrentInfo = W.el('dl', { id: 'torrent-info', class: 'facts' });
  real.torrentPeers = W.el('tbody', { id: 'torrent-peers' });
  real.torrentTrackers = W.el('tbody', { id: 'torrent-trackers' });
  real.trackerAddresses = W.el('textarea', { id: 'tracker-addresses', dir: 'ltr', rows: '3', maxlength: '16384', required: true });
  real.trackersForm = W.el('form', { id: 'trackers-form' });
  real.trackersForm.append(fld(T('Add tracker addresses (one per line)'), real.trackerAddresses), W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'win-btn', text: T('Add trackers') })));
  real.torrentForm.addEventListener('submit', function (e) {
    e.preventDefault(); var id = detailId;
    submit(e.target, async function () {
      var files = [...real.torrentFiles.querySelectorAll('input[data-file-index]:checked')].map(function (i) { return Number(i.dataset.fileIndex); });
      await manage({ op: 'torrent.update', id: id, files: files, in_order: real.order.checked, ends_first: real.ends.checked, upload_limit_kb: Number(real.upload.value) });
      real.torrentBaseline = new Set(files.map(String));
      real.torrentOtherBaseline = { order: real.order.checked, ends: real.ends.checked, upload: String(real.upload.value) };
      W.toast(T('Torrent changes requested. Results appear in Activity.'));
      await refresh(); if (detailId === id && current && current.dlg.open) await loadDetails(id, false);
      setTimeout(function () { paintTorrentSave(); }, 0);
    });
  });
  real.trackersForm.addEventListener('submit', function (e) {
    e.preventDefault(); var id = detailId, revision = edits.get(e.target) || 0;
    submit(e.target, async function () {
      await manage({ op: 'torrent.action', id: id, action: 'add-trackers', trackers: real.trackerAddresses.value });
      W.toast(T('Tracker update requested. Results appear in Activity.'));
      if (detailId === id && (edits.get(e.target) || 0) === revision) real.trackerAddresses.value = '';
      await refresh(); if (detailId === id && current && current.dlg.open) await loadDetails(id, false);
    });
  });

  for (const input of [real.limit, real.category, real.description, real.order, real.ends, real.upload, real.moveName, real.moveFolder, real.sourceUrl, real.checksumExpected, real.trackerAddresses]) {
    input.addEventListener('input', function () { markDirty(input.form); if (input === real.order || input === real.ends || input === real.upload) paintTorrentSave(); });
    input.addEventListener('change', function () { markDirty(input.form); if (input === real.order || input === real.ends || input === real.upload) paintTorrentSave(); });
  }
}

function openFileTool(key) {
  if (!real.fileToolsGrid || (key && !real.fileForms[key])) return;
  if (!key) {
    real.fileToolsGrid.hidden = false;
    W.clear(real.fileToolHost); real.fileToolHost.hidden = true;
    var first = real.fileToolsGrid.querySelector('button'); if (first) first.focus();
    return;
  }
  real.fileToolsGrid.hidden = true;
  real.fileToolHost.hidden = false;
  W.clear(real.fileToolHost);
  var back = W.el('button', { type: 'button', class: 'win-btn', text: T('Back'), onclick: function () { openFileTool(null); } });
  real.fileToolHost.append(W.el('div', { class: 'save-row' }, back), real.fileForms[key]);
  var input = real.fileForms[key].querySelector('input, textarea'); if (input) input.focus();
}

function torrentChanged() {
  if (!real.torrentNodes) return false;
  var baseline = real.torrentBaseline || new Set();
  for (const node of real.torrentNodes) {
    if (node.dir || !node.file || !node.checkbox) continue;
    if (!!node.checkbox.checked !== baseline.has(String(node.file.index))) return true;
  }
  var other = real.torrentOtherBaseline || { order: false, ends: false, upload: '0' };
  return real.order.checked !== !!other.order || real.ends.checked !== !!other.ends || String(real.upload.value) !== String(other.upload);
}
function paintTorrentSave() {
  if (!real.torrentSave) return;
  var blocked = !!real.torrentBlocked || !torrentChanged();
  for (const b of document.querySelectorAll('#torrent-form button[type="submit"], button[form="torrent-form"][type="submit"]')) {
    b.dataset.blocked = String(blocked); b.disabled = blocked || b.dataset.submitting === 'true';
  }
}

function blockSubmit(form, blocked) {
  if (!form) return;
  for (const b of [...form.elements].filter(function (el) { return el.type === 'submit'; })) {
    b.dataset.blocked = String(!!blocked); b.disabled = !!blocked || b.dataset.submitting === 'true';
  }
}

/* ---------- upper panels ---------- */
function statusPanel() {
  real.address = W.el('div', { class: 'dl-address', id: 'detail-address', dir: 'ltr' });
  real.facts = W.el('dl', { class: 'facts', id: 'detail-info' });
  real.statusWord = W.el('span');
  real.statusError = W.el('div', { class: 'st-error', dir: 'auto' });
  real.replaceInline = W.el('button', { type: 'button', class: 'win-btn inline', text: W.t('replaceLink'), onclick: function () { if (current) { current.upper.pick('filetools'); openFileTool('source'); } } });
  var row = W.el('dd', null, real.statusWord, real.replaceInline, real.statusError);
  real.facts.append(W.el('dt', { text: W.t('f_status') }), row);
  real.fact = { status: real.statusWord };
  ['size', 'downloaded', 'rate', 'left', 'resume'].forEach(function (k) {
    var dd = W.el('dd', null, W.el('bdi'));
    real.facts.append(W.el('dt', { text: W.t('f_' + k) }), dd);
    real.fact[k] = dd.firstChild;
  });
  function extraFact(key, valueKey) {
    var dt = W.el('dt', { text: W.t(valueKey) }), dd = W.el('dd', null, W.el('bdi'));
    real.facts.append(dt, dd);
    real.fact[key] = dd.firstChild;
    return [dt, dd];
  }
  real.serverFact = extraFact('server', 'f_server');
  real.peersFact = extraFact('peers', 'f_peers');
  real.ratioFact = extraFact('ratio', 'f_ratio');
  return { node: [real.address, real.facts], update: function () {} };
}

function limiterPanel(owner) {
  var node = W.el('div', { class: 'win-form' });
  real.torrentSpeed.hidden = !owner || !detailSnapshot || !detailSnapshot.torrent;
  node.append(real.detailForm);
  return { node: node, update: function () {} };
}

function propertiesPanel(owner) {
  if (!owner) return { node: W.el('p', { class: 'muted', text: T('Owner login required') }), update: function () {} };
  var node = W.el('div', { class: 'win-form properties-form' },
    W.el('div', { class: 'field wide' }, W.el('label', { for: 'detail-category', text: T('Category') }), real.category),
    W.el('div', { class: 'field wide' }, W.el('label', { for: 'detail-description', text: T('Description') }), real.description),
    real.destination,
    W.el('div', { class: 'save-row full' }, real.saveProperties));
  return { node: node, update: function () {} };
}

function fileToolsPanel() {
  return { node: real.fileTools, update: function () {} };
}

/* ---------- lower panels ---------- */
function connectionsPanel() {
  var map = W.el('div', { class: 'map', id: 'detail-segments' });
  real.segEmpty = W.el('span', { text: T('No active connections') });
  map.appendChild(real.segEmpty);
  var tbody = W.el('tbody', { id: 'detail-connections' });
  var table = W.el('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': T('Connections') },
    W.el('table', { class: 'wtable' },
      W.el('colgroup', null, W.el('col', { style: 'width:38px' }), W.el('col', { style: 'width:140px' }), W.el('col')),
      W.el('thead', null, W.el('tr', null, W.el('th', { scope: 'col', text: T('N') }), W.el('th', { scope: 'col', text: W.t('f_downloaded') }), W.el('th', { scope: 'col', text: W.t('info') }))),
      tbody));
  return { node: [W.el('p', { class: 'map-caption', text: W.t('mapCaption') }), map, table], update: function () {} };
}

function updateActivityNode(list, log) {
  var entries = (log || []).slice().reverse();
  for (var i = 0; i < entries.length; i++) {
    var li = list.children[i];
    if (!li) { li = W.el('li', null, W.el('time'), W.el('span')); list.appendChild(li); }
    W.setText(li.children[0], new Date(entries[i][0] * 1000).toLocaleTimeString(LANG));
    W.setText(li.children[1], entries[i][1] || '');
  }
  while (list.children.length > entries.length) list.lastElementChild.remove();
}
function updateConnectionsNode(tbody, conns) {
  var list = conns.map(function (c) { return { kind: 'conn', c: c }; });
  for (var i = 0; i < list.length; i++) {
    var item = list[i];
    var tr = tbody.children[i];
    if (!tr) { tr = W.el('tr'); tbody.appendChild(tr); }
    if (tr.dataset.kind !== item.kind) {
      W.clear(tr); tr.dataset.kind = item.kind;
      tr.append(W.el('td'), W.el('td', null, W.el('bdi', { dir: 'ltr' })), W.el('td', { class: 'wrap' }, W.el('bdi', { dir: 'ltr' })));
    }
    W.setText(tr.children[0], num(item.c.id));
    W.setText(tr.children[1].firstChild, W.fmtSize(item.c.downloaded));
    W.setText(tr.children[2].firstChild, T(item.c.status));
  }
  while (tbody.children.length > list.length) tbody.lastElementChild.remove();
}
function activityPanel() {
  var list = W.el('ul', { class: 'activity', id: 'detail-log' });
  return { node: W.el('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': W.t('w_activity') }, list),
    update: function () { updateActivityNode(list, detailSnapshot && detailSnapshot.log); } };
}

function torrentFilesPanel() {
  return { node: real.torrentForm, update: function () {}, framed: true };
}

function peersPanel() {
  var table = W.el('table', { class: 'wtable' },
    W.el('colgroup', null, W.el('col'), W.el('col', { style: 'width:120px' }), W.el('col', { style: 'width:52px' }), W.el('col', { style: 'width:82px' }), W.el('col', { style: 'width:76px' })),
    W.el('thead', null, W.el('tr', null, W.el('th', { scope: 'col', text: T('Address') }), W.el('th', { scope: 'col', text: T('Client') }), W.el('th', { scope: 'col', class: 'num', text: W.t('done_') }), W.el('th', { scope: 'col', class: 'num', text: T('Down') }), W.el('th', { scope: 'col', class: 'num', text: T('Up') }))),
    real.torrentPeers);
  return { node: W.el('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': W.t('w_peers') }, table), update: function () {}, framed: true };
}

function trackersPanel() {
  var table = W.el('table', { class: 'wtable' },
    W.el('colgroup', null, W.el('col'), W.el('col', { style: 'width:110px' }), W.el('col', { style: 'width:60px' })),
    W.el('thead', null, W.el('tr', null, W.el('th', { scope: 'col', text: T('Tracker') }), W.el('th', { scope: 'col', text: T('Status') }), W.el('th', { scope: 'col', class: 'num', text: T('Peers') }))),
    real.torrentTrackers);
  return { node: W.el('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': T('Trackers') }, table, real.trackersForm), update: function () {}, framed: true };
}

function generalPanel() {
  var actions = W.el('div', { class: 'actions torrent-actions' },
    W.el('button', { type: 'button', class: 'win-btn', 'data-torrent-action': 'recheck', text: W.t('recheck') }),
    W.el('button', { type: 'button', class: 'win-btn', 'data-torrent-action': 'reannounce', text: W.t('reannounce') }));
  for (const b of actions.querySelectorAll('[data-torrent-action]')) {
    b.addEventListener('click', async function () {
      b.disabled = true; var id = detailId;
      try { await manage({ op: 'torrent.action', id: id, action: b.dataset.torrentAction }); W.toast(T('Torrent operation requested. Results appear in Activity.')); if (detailId === id && current && current.dlg.open) await loadDetails(id, false); }
      catch (e) { W.toast(message(e), true); } finally { b.disabled = b.dataset.blocked === 'true'; }
    });
  }
  var infoBox = W.el('div', { class: 'table-wrap', tabindex: '0', role: 'group', 'aria-label': T('General'), style: 'padding:4px 8px' },
    real.torrentInfo,
    real.torrentHealth,
    W.el('label', { class: 'check' }, real.order, W.el('span', { text: T('Download in order') })),
    W.el('label', { class: 'check' }, real.ends, W.el('span', { text: T('First and last pieces first') })),
    actions);
  var node = W.el('div', null,
    infoBox,
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', form: 'torrent-form', class: 'win-btn', text: T('Save torrent changes') })));
  return { node: node, update: function () {}, framed: true };
}

/* ---------- open / update / close ---------- */
W.openWindow = function (id, opener, tab, ltab) {
  id = Number(id);
  var x = byId(id); if (!x) return;
  if (current && Number(current.id) !== id) {
    if (detailForms.some(function (f) { return dirty.has(f); }) && !confirm(T('Discard unsaved changes?'))) return;
    if (detailForms.some(function (f) { return dirty.has(f); })) { current.close(); resetDetailDrafts(); detailId = null; }
    else current.close();
  } else if (current) current.close();
  buildReal();
  var upperTabs = [['status', 'w_status', 'detail-tab-status']];
  upperTabs.push(['limiter', 'w_limiter', 'detail-tab-speed']);
  upperTabs.push(['properties', 'w_properties', 'detail-tab-properties']);
  upperTabs.push(['filetools', 'w_filetools', 'detail-tab-files']);
  var isTorrent = x.source === 'torrent' || /^magnet:/i.test(x.url || '');
  var lowerTabs = isTorrent
    ? [['files', 'w_files', 'detail-tab-torrent'], ['peers', 'w_peers', 'detail-tab-peers'], ['trackers', 'w_trackers', 'detail-tab-trackers'], ['general', 'w_general', 'detail-tab-general'], ['activity', 'w_activity', 'detail-tab-activity']]
    : [['connections', 'w_connections', 'detail-tab-connections'], ['activity', 'w_activity', 'detail-tab-activity']];

  activeUpper = tab || 'status'; activeLower = ltab || (isTorrent ? 'files' : 'connections');
  if (!owner && activeUpper !== 'status') activeUpper = 'status';
  if ((activeUpper === 'properties') && !owner) activeUpper = 'status';

  var pct = W.el('bdi', { class: 'win-pct', dir: 'ltr' });
  var name = W.nameNode(x.file); name.id = 'detail-name';
  var xBtn = W.el('button', { type: 'button', class: 'win-x', id: 'window-x', 'aria-label': W.t('close'), title: W.t('close') }, W.icon('close'));
  var title = W.el('h2', { id: 'win-title' }, pct, name);
  var upperPanel = W.el('div', { class: 'panel-sheet', role: 'tabpanel', id: 'win-upper' });
  var lowerPanel = W.el('div', { class: 'lower-panel', role: 'tabpanel', id: 'win-lower' });
  var fill = W.el('i');
  var bar = W.el('span', { class: 'win-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': W.t('c_progress'), id: 'detail-progress' }, fill);
  var progressText = W.el('span', { id: 'detail-progress-text', class: 'sr-only' });
  var hideBtn = W.el('button', { type: 'button', class: 'win-btn hide-btn', id: 'toggle-inspector', 'aria-controls': 'detail-inspector' });
  var mainBtn = W.el('button', { type: 'button', class: 'win-btn', id: 'detail-toggle' });
  var closeBtn = W.el('button', { type: 'button', class: 'win-btn', id: 'close-details', text: W.t('close') });
  var lower = W.el('div', { class: 'win-lower', id: 'detail-inspector' }, null, lowerPanel);

  var UPPER = {
    status: function () { return statusPanel(); },
    limiter: function () { return limiterPanel(owner); },
    properties: function () { return propertiesPanel(owner); },
    filetools: function () { return fileToolsPanel(); }
  };
  var LOWER = {
    connections: connectionsPanel, activity: activityPanel, files: torrentFilesPanel,
    peers: peersPanel, trackers: trackersPanel, general: generalPanel
  };
  var up = null, low = null;
  var dlg = W.el('dialog', { class: 'dlwin' + (isTorrent ? ' is-torrent' : ''), id: 'details', 'aria-labelledby': 'win-title', tabindex: '-1' },
    W.el('div', { class: 'win-title' }, W.el('img', { src: 'webmister.svg', alt: '', width: '16', height: '16' }), title, xBtn),
    W.el('div', { class: 'win-body' }, null, upperPanel, bar, progressText,
      W.el('div', { class: 'win-actions' }, hideBtn, mainBtn, closeBtn), lower));

  function currentUpper() { return upperTabs.filter(function (t) { return t[0] === activeUpper; })[0] || upperTabs[0]; }
  function currentLower() { return lowerTabs.filter(function (t) { return t[0] === activeLower; })[0] || lowerTabs[0]; }

  function visibleUpper() { return upperTabs.filter(function (t) { return t[0] === 'status' || (t[0] !== 'properties' && t[0] !== 'limiter' || owner) && (t[0] !== 'filetools' || (owner && detailSnapshot && detailSnapshot.plain_file)); }); }
  function visibleLower() { return lowerTabs.filter(function (t) { return !t[0] || ['connections', 'activity'].indexOf(t[0]) >= 0 || (owner && detailSnapshot && detailSnapshot.torrent); }); }

  var upperStrip = tabStrip(T('Download status'), upperTabs, activeUpper, function (id) { showUpper(id); }, 'win-upper', 'win-upper');
  var lowerStrip = tabStrip(T('Connections'), lowerTabs, activeLower, function (id) { showLower(id); }, 'win-lower', 'win-lower');
  dlg.querySelector('.win-body').insertBefore(upperStrip.node, upperPanel);
  lower.insertBefore(lowerStrip.node, lowerPanel);

  /* Panels stay in the DOM and only toggle hidden, so shared real forms keep their form association. */
  var upperCache = {}, lowerCache = {};
  function panelWrapper(container, view, tab) {
    var wrapper = W.el('div', { class: 'panel-content', 'data-panel': tab });
    (Array.isArray(view.node) ? view.node : [view.node]).filter(Boolean).forEach(function (node) { wrapper.appendChild(node); });
    container.appendChild(wrapper);
    return wrapper;
  }
  function showUpper(tab) {
    activeUpper = tab;
    if (!upperCache[tab]) {
      var view = (UPPER[tab] || UPPER.status)();
      upperCache[tab] = { wrapper: panelWrapper(upperPanel, view, tab), view: view };
    }
    Object.keys(upperCache).forEach(function (k) { upperCache[k].wrapper.hidden = k !== tab; });
    up = upperCache[tab].view;
    upperPanel.setAttribute('aria-labelledby', 'win-upper-' + tab);
    if (up.update) up.update();
  }
  function showLower(tab) {
    activeLower = tab;
    if (!lowerCache[tab]) {
      var view = (LOWER[tab] || LOWER.connections)();
      lowerCache[tab] = { wrapper: panelWrapper(lowerPanel, view, tab), view: view };
    }
    Object.keys(lowerCache).forEach(function (k) { lowerCache[k].wrapper.hidden = k !== tab; });
    low = lowerCache[tab].view;
    lowerPanel.classList.toggle('framed', !!low.framed);
    lowerPanel.setAttribute('aria-labelledby', 'win-lower-' + tab);
    if (low.update) low.update();
  }
  function paintTabs() {
    var visU = visibleUpper().map(function (t) { return t[0]; });
    var visL = visibleLower().map(function (t) { return t[0]; });
    for (const t of upperTabs) {
      var b = upperStrip.node.querySelector('[data-tab="' + t[0] + '"]');
      if (b) b.hidden = visU.indexOf(t[0]) < 0;
    }
    for (const t of lowerTabs) {
      var b2 = lowerStrip.node.querySelector('[data-tab="' + t[0] + '"]');
      if (b2) b2.hidden = visL.indexOf(t[0]) < 0;
    }
    if (visU.indexOf(activeUpper) < 0) showUpper('status');
    if (visL.indexOf(activeLower) < 0) showLower(visL[0]);
    upperStrip.pick(activeUpper);
    lowerStrip.pick(activeLower);
  }

  var savedHidden = detailsHidden;
  detailsHidden = W.isPhone() ? true : W.store.get('details-hidden') === '1';
  function paintHide() {
    lower.hidden = detailsHidden;
    hideBtn.textContent = W.t(detailsHidden ? 'showDetails' : 'hideDetails');
    hideBtn.setAttribute('aria-expanded', String(!detailsHidden));
  }
  hideBtn.addEventListener('click', function () {
    detailsHidden = !detailsHidden;
    if (!W.isPhone()) W.store.set('details-hidden', detailsHidden ? '1' : '0');
    paintHide();
    if (W.isPhone() && !detailsHidden) lower.scrollIntoView({ block: 'start' });
  });
  mainBtn.addEventListener('click', function () {
    var it = byId(detailId); if (!it) return;
    if (it.status === 'Downloading' || it.status === 'Queued') runAction('pause', [it.id]);
    else if (it.status !== 'Complete') runAction('start', [it.id]);
  });
  function close() { closeModal(); }
  xBtn.addEventListener('click', close);
  closeBtn.addEventListener('click', close);

  showUpper(activeUpper);
  showLower(activeLower);
  paintHide();
  paintTabs();

  /* draft protection: switching download while dirty asks first */
  var changing = current && current.id !== id;
  var closeModal = W.modal(dlg, {
    opener: opener || document.activeElement, remove: true, fallback: W.listFallbackFocus,
    onClose: function () {
      current = null;
      MDMLive.watch(null);
      detailRequestSequence++; detailLoading = false;
      for (const input of dlg.querySelectorAll('input[type=password]')) input.value = '';
      detailsHidden = savedHidden;
    }
  });
  current = { id: id, close: close, update: updateWindow, dlg: dlg, upper: { pick: function (t) { showUpper(t); upperStrip.pick(t); } }, lower: { pick: function (t) { showLower(t); lowerStrip.pick(t); } },
    showDetails: function (v) { detailsHidden = !v; paintHide(); }, isTorrent: isTorrent };
  dlg.focus({ preventScroll: true });
  loadDetails(id, true);
  return current;

  function updateWindow() {
    var it = byId(id); if (!it) { close(); return; }
    var mapped = W.mapDownload ? W.mapDownload(it) : null;
    var p = mapped ? W.pct(mapped) : (it.status === 'Complete' ? 100 : it.size ? Math.min(100, 100 * it.downloaded / it.size) : null);
    W.setText(pct, p === null ? '' : Math.floor(p + 1e-6) + '%');
    pct.hidden = p === null;
    W.setName(name, it.file);
    fill.style.width = (p || 0) + '%';
    bar.classList.toggle('idle', it.status === 'Stopped' || it.status === 'Queued' || it.status === 'Error');
    if (p === null) bar.removeAttribute('aria-valuenow'); else bar.setAttribute('aria-valuenow', String(Math.floor(p)));
    var done = it.status === 'Complete';
    var label = it.status === 'Downloading' || it.status === 'Queued' ? W.t('pause') : W.t('resume');
    mainBtn.hidden = done;
    W.setText(mainBtn, done ? T('Finished') : label);
    mainBtn.disabled = done || W.state.offline;
    renderDetailProgress(it);
    if (up && up.update) up.update();
    if (low && low.update) low.update();
  }
};

W.updateWindow = function () { if (current) current.update(); };
W.closeWindow = function () { if (current) current.close(); };
W.currentWindow = function () { return current; };

/* ---------- real detail loading and rendering ---------- */
function resetDetailDrafts() {
  for (const id of detailForms) {
    var node = document.getElementById(id); if (!node) continue;
    node.reset(); edits.set(node, (edits.get(node) || 0) + 1); dirty.delete(id);
  }
}

async function loadDetails(id, full) {
  if (full === undefined) full = true;
  var changing = detailId !== id;
  if (!changing && detailLoading) return;
  if (!changing && loadedDetailId === id && detailForms.some(function (f) { return dirty.has(f); })) full = false;
  if (changing && detailId !== null && detailForms.some(function (f) { return dirty.has(f); }) && !confirm(T('Discard unsaved changes?'))) return;
  var x = byId(id); if (!x) return;
  detailId = Number(id); lastDetails = Date.now();
  if (changing) {
    resetDetailDrafts(); loadedDetailId = null; detailSnapshot = null;
    if (real.trackerAddresses) real.trackerAddresses.value = '';
    if (real.sourceResult) real.sourceResult.textContent = '';
    if (real.moveResult) real.moveResult.textContent = '';
    if (real.detailForm) real.detailForm.hidden = true;
    if (real.fileTools) real.fileTools.hidden = true;
    if (real.torrentForm) real.torrentForm.hidden = true;
    if (real.fileToolsGrid) { real.fileToolsGrid.hidden = false; W.clear(real.fileToolHost); real.fileToolHost.hidden = true; }
  }
  if (current) { W.setName(current.dlg.querySelector('.win-title .name'), x.file); renderDetailProgress(x); }
  var sequence = ++detailRequestSequence; detailLoading = true;
  var d;
  try { d = owner ? await manage({ op: 'details', id: id }) : { url: x.url, path: T('Owner login required'), connections: [], log: [] }; }
  finally { if (sequence === detailRequestSequence) detailLoading = false; }
  if (detailId !== id || sequence !== detailRequestSequence) return;
  if (!current) return;
  applyDetails(id, byId(id) || x, d, full);
  if (owner) MDMLive.watch(id);
}

function renderDetailProgress(x) {
  if (!current || !real.fact) return;
  var known = !!x.size || x.status === 'Complete';
  var p = x.status === 'Complete' ? 100 : x.size ? Math.max(0, Math.min(100, 100 * x.downloaded / x.size)) : 0;
  W.setText(current.dlg.querySelector('.win-pct'), known ? Math.floor(p + 1e-6) + '%' : '');
  if (real.address) W.setText(real.address, (detailSnapshot && detailSnapshot.url) || x.url || '');
  if (real.fact.status) {
    real.statusWord.textContent = T(x.status);
    real.statusWord.className = 'st-' + ({ Downloading: 'downloading', Queued: 'queued', Stopped: 'stopped', Complete: 'finished', Error: 'error' }[x.status] || 'stopped');
    real.statusError.hidden = x.status !== 'Error';
    W.setText(real.statusError, x.error || '');
    real.replaceInline.hidden = !(x.status === 'Error' && !x.torrent);
    real.replaceInline.disabled = W.state.offline;
  }
  W.setText(real.fact.size, x.size ? W.fmtSize(x.size) : W.t('unknown'));
  W.setText(real.fact.downloaded, W.fmtSize(x.downloaded || 0) + (known ? ' (' + fmtCount(Math.floor(p * 10 + 1e-6) / 10, 0, 1) + '%)' : ''));
  W.setText(real.fact.rate, W.state.offline ? '—' : (x.status === 'Downloading' ? W.fmtSpeed(x.speed).replace('/s', '/sec') : '—'));
  W.setText(real.fact.left, W.state.offline ? '—' : eta(x));
  W.setText(real.fact.resume, detailSnapshot && detailSnapshot.resumable != null ? T(detailSnapshot.resumable ? 'Yes' : 'No') : W.t('unknown'));
  var host = '—'; try { host = new URL((detailSnapshot && detailSnapshot.url) || x.url).hostname || '—'; } catch (e) { /* Unknown source. */ }
  W.setText(real.fact.server, host);
  var torrentInfo = detailSnapshot && detailSnapshot.torrent;
  var isTorrentRow = !!torrentInfo || /^magnet:/i.test((detailSnapshot && detailSnapshot.url) || x.url || '');
  if (real.serverFact) { real.serverFact[0].hidden = isTorrentRow; real.serverFact[1].hidden = isTorrentRow; }
  if (real.peersFact) { real.peersFact[0].hidden = !isTorrentRow; real.peersFact[1].hidden = !isTorrentRow; }
  if (real.ratioFact) { real.ratioFact[0].hidden = !isTorrentRow; real.ratioFact[1].hidden = !isTorrentRow; }
  if (isTorrentRow) {
    var peerCount = torrentInfo && Array.isArray(torrentInfo.peers) ? torrentInfo.peers.length : 0;
    W.setText(real.fact.peers, String(peerCount));
    var ratio = torrentInfo && x.downloaded > 0 && torrentInfo.uploaded != null ? (torrentInfo.uploaded / x.downloaded).toFixed(2) : '—';
    W.setText(real.fact.ratio, ratio);
  }
  var bar = $('detail-progress');
  if (bar) {
    var fill = bar.querySelector('i'); if (fill) fill.style.width = p + '%';
    if (known) bar.setAttribute('aria-valuenow', String(Math.round(p))); else bar.removeAttribute('aria-valuenow');
    bar.setAttribute('aria-label', F('Progress for {name}', { name: x.file }));
  }
  W.setText($('detail-progress-text'), known ? num(p, 1) + '% · ' + W.fmtSize(x.downloaded || 0) + ' / ' + W.fmtSize(x.size) : W.fmtSize(x.downloaded || 0));
  var toggle = $('detail-toggle');
  if (toggle) {
    var action = x.status === 'Downloading' || x.status === 'Queued' ? T('Pause') : T('Start');
    var done = x.status === 'Complete';
    toggle.hidden = done; toggle.disabled = done || W.state.offline;
    toggle.setAttribute('aria-label', done ? T('Finished') : action); toggle.title = toggle.getAttribute('aria-label');
    toggle.textContent = done ? T('Finished') : action;
  }
}

function applyDetails(id, x, d, full) {
  loadedDetailId = id;
  detailSnapshot = d;
  if (!current) return;
  /* refresh title and facts */
  renderDetailProgress(x);
  if (real.destination) W.setText(real.destination, T('Destination') + ': ' + (d.path || ''));
  if (real.detailForm) real.detailForm.hidden = !owner;
  if (real.torrentSpeed) real.torrentSpeed.hidden = !owner || !d.torrent;
  renderFileTools(d, x, full);
  renderTorrent(d.torrent, full);

  /* tabs availability for this download */
  var isTorrent = !!d.torrent || /^magnet:/i.test(x.url || '');
  for (const pair of [['detail-tab-status', true], ['detail-tab-speed', owner], ['detail-tab-properties', owner], ['detail-tab-files', owner && !!d.plain_file]]) {
    var tabBtn = $(pair[0]); if (tabBtn) tabBtn.hidden = !pair[1];
  }
  for (const pair of [['detail-tab-torrent', owner && !!d.torrent], ['detail-tab-peers', owner && !!d.torrent], ['detail-tab-trackers', owner && !!d.torrent], ['detail-tab-general', owner && !!d.torrent], ['detail-tab-connections', !d.torrent], ['detail-tab-activity', true]]) {
    var lb = $(pair[0]); if (lb) lb.hidden = !pair[1];
  }
  if (!owner && d.torrent) { current.lower.pick('activity'); }
  else if (isTorrent && activeLower === 'connections') { current.lower.pick('files'); }
  if (d.torrent && activeUpper === 'filetools') { current.upper.pick('status'); }

  /* properties fields: only reset on full load so drafts survive updates */
  if (owner && full) {
    real.category.replaceChildren(...(W.categories || []).map(function (c) { return W.el('option', { value: c.id, text: c.name }); }));
    real.description.value = d.description || '';
    real.limit.value = d.limit_kb || 0;
    real.category.value = d.category || x.category || (W.categories[0] && W.categories[0].id) || '';
    dirty.delete('detail-form');
  }

  /* connections */
  var map = $('detail-segments');
  if (map && real.segEmpty) {
    var segs = d.segments || [];
    var size = x.size || 0;
    var marks = map.querySelectorAll('.seg-mark'), fills = map.querySelectorAll('.seg-fill');
    for (var i = marks.length - 1; i >= segs.length; i--) { marks[i].remove(); fills[i].remove(); }
    for (var j = marks.length; j < segs.length; j++) {
      map.appendChild(W.el('span', { class: 'seg-fill' }));
      map.appendChild(W.el('span', { class: 'seg-mark' }));
    }
    marks = map.querySelectorAll('.seg-mark'); fills = map.querySelectorAll('.seg-fill');
    var liveMap = !!(size && segs.length);
    map.classList.toggle('empty', !liveMap);
    real.segEmpty.hidden = liveMap;
    if (!liveMap) W.setText(real.segEmpty, T('No active connections'));
    if (liveMap) {
      segs.forEach(function (seg, index) {
        var start = Math.max(0, Math.min(100, seg.start / size * 100));
        var width = Math.max(0, Math.min(100 - start, (seg.cursor - seg.start) / size * 100));
        marks[index].hidden = false; fills[index].hidden = false;
        marks[index].style.insetInlineStart = start + '%';
        fills[index].style.insetInlineStart = start + '%';
        fills[index].style.width = width + '%';
      });
    }
  }
  var connBody = $('detail-connections');
  if (connBody) updateConnectionsNode(connBody, d.connections || []);
  var logList = $('detail-log');
  if (logList) updateActivityNode(logList, d.log || []);
}

function renderFileTools(d, x, full) {
  if (!real.fileTools) return;
  real.fileTools.hidden = !owner || !d.plain_file;
  if (full) {
    real.moveName.value = d.file || x.file; real.moveFolder.value = d.relative_folder || '';
    real.sourceUrl.value = d.url || x.url; real.checksumExpected.value = d.expected_checksum || '';
    for (const id of detailForms.filter(function (f) { return f !== 'detail-form' && f !== 'trackers-form'; })) dirty.delete(id);
    W.setText(real.sourceResult, '');
  }
  var running = x.status === 'Downloading';
  blockSubmit(real.moveForm, !!d.moving || running || (x.status !== 'Complete' && x.downloaded > 0));
  W.setText(real.moveResult, d.moving ? T('Moving the file...') : T('Completed moves appear above. Failures are recorded in Activity.'));
  blockSubmit(real.sourceForm, running || x.status === 'Complete' || !!d.moving);
  blockSubmit(real.checksumForm, running || !!d.moving || d.checksum_result?.state === 'checking');
  var state = d.checksum_result?.state;
  W.setText(real.checksumResult, state === 'checking' ? T('Checking...') : state === 'match' ? T('The file matches the expected checksum.') : state === 'mismatch' ? T('The file does NOT match the expected checksum.') : state === 'error' ? T('The file could not be read. Check its location and server permissions.') : d.expected_checksum ? T('Expected checksum saved; checked when the download finishes.') : '');
  real.checksumResult.classList.toggle('error', state === 'mismatch' || state === 'error');
  real.checksumActual.hidden = !d.checksum_result?.actual; W.setText(real.checksumActual, d.checksum_result?.actual || '');
}

function buildTorrentNodes(files) {
  var root = { children: [], map: {}, dir: true, depth: -1, path: '', parent: null };
  (files || []).forEach(function (file) {
    var parts = String(file.path || '').split('/').filter(Boolean);
    if (!parts.length) parts = [String(file.index)];
    var node = root, acc = '';
    parts.forEach(function (part, index) {
      var isFile = index === parts.length - 1;
      acc = acc ? acc + '/' + part : part;
      var child = node.map[part];
      if (!child) {
        child = { name: part, path: acc, dir: !isFile, file: isFile ? file : null, children: [], map: {}, depth: index, parent: node, collapsed: false };
        node.map[part] = child; node.children.push(child);
      }
      if (isFile) child.file = file;
      node = child;
    });
  });
  var nodes = [];
  (function walk(parent) { parent.children.forEach(function (child) { nodes.push(child); if (child.dir) walk(child); }); })(root);
  return nodes;
}
function torrentLeaves(node) {
  if (!node.dir) return node.file ? [node] : [];
  var out = []; (function walk(n) { n.children.forEach(function (c) { if (c.dir) walk(c); else if (c.file) out.push(c); }); })(node); return out;
}
function applyTorrentFolders() {
  var nodes = real.torrentNodes || [];
  nodes.forEach(function (node) {
    var hidden = false;
    for (var p = node.parent; p && p.dir; p = p.parent) if (p.collapsed) { hidden = true; break; }
    if (node.tr) node.tr.hidden = hidden;
    if (!node.dir) return;
    var leaves = torrentLeaves(node);
    var on = leaves.filter(function (leaf) { return leaf.checkbox.checked; }).length;
    node.checkbox.checked = leaves.length > 0 && on === leaves.length;
    node.checkbox.indeterminate = on > 0 && on < leaves.length;
    var size = leaves.reduce(function (sum, leaf) { return sum + (leaf.file.size || 0); }, 0);
    var done = leaves.reduce(function (sum, leaf) { return sum + (leaf.file.size ? (leaf.file.downloaded || 0) : 0); }, 0);
    if (node.sizeCell) W.setText(node.sizeCell, W.fmtSize(size));
    if (node.doneCell) W.setText(node.doneCell, size ? Math.floor(done / size * 100) + '%' : '—');
    if (node.chev) {
      node.chev.setAttribute('aria-expanded', String(!node.collapsed));
      node.chev.replaceChildren(W.icon(node.collapsed ? 'chevron' : 'chevron-down', 'ic-16'));
    }
  });
}
function renderTorrentTree(t) {
  var files = t.files || [];
  real.torrentBaseline = new Set(files.filter(function (f) { return f.selected; }).map(function (f) { return String(f.index); }));
  real.torrentOtherBaseline = { order: !!t.in_order, ends: !!t.ends_first, upload: String(t.upload_limit_kb || 0) };
  real.torrentNodes = buildTorrentNodes(files);
  var table = W.el('table', { class: 'wtable torrent-file-table' });
  var cols = W.el('colgroup', null, W.el('col'), W.el('col', { style: 'width:68px' }), W.el('col', { style: 'width:52px' }));
  var head = W.el('thead', null, W.el('tr', null, W.el('th', { scope: 'col', text: T('File') }), W.el('th', { scope: 'col', class: 'num', text: T('Size') }), W.el('th', { scope: 'col', class: 'num', text: W.t('done_') })));
  var body = W.el('tbody');
  real.torrentNodes.forEach(function (node) {
    var tree = W.el('div', { class: 'tree-name', style: 'padding-inline-start:' + (node.depth * 16) + 'px' });
    var check = W.el('input', { type: 'checkbox', 'aria-label': F('Select {name}', { name: node.name }) });
    node.checkbox = check;
    if (node.dir) {
      var chev = W.el('button', { type: 'button', class: 'icon-btn', style: 'width:16px;height:16px', 'aria-label': F('Show or hide {name}', { name: node.name }), 'aria-expanded': 'true' }, W.icon('chevron-down'));
      node.chev = chev;
      chev.addEventListener('click', function () { node.collapsed = !node.collapsed; applyTorrentFolders(); });
      tree.append(chev, check, W.icon('folder'), W.el('span', { class: 'label', dir: 'auto', text: node.name, title: node.path }));
    } else {
      check.checked = !!node.file.selected;
      check.dataset.fileIndex = String(node.file.index);
      tree.append(W.el('span', { style: 'width:16px;flex:none' }), check, W.el('span', { class: 'label', dir: 'auto', text: node.name, title: node.path }));
    }
    check.addEventListener('change', function () {
      if (node.dir) torrentLeaves(node).forEach(function (leaf) { leaf.checkbox.checked = check.checked; });
      applyTorrentFolders();
      markDirty(real.torrentForm);
      paintTorrentSave();
    });
    var nameTd = W.el('td'); nameTd.append(tree);
    var sizeCell = W.el('bdi', { dir: 'ltr' }), doneCell = W.el('bdi', { dir: 'ltr' });
    if (node.dir) { node.sizeCell = sizeCell; node.doneCell = doneCell; }
    else {
      W.setText(sizeCell, W.fmtSize(node.file.size));
      W.setText(doneCell, node.file.downloaded == null ? '—' : node.file.size ? fmtCount(Math.min(100, Math.max(0, 100 * node.file.downloaded / node.file.size)), 0, 1) + '%' : '—');
    }
    node.tr = W.el('tr', null, nameTd, W.el('td', { class: 'num' }, sizeCell), W.el('td', { class: 'num' }, doneCell));
    body.appendChild(node.tr);
  });
  table.append(cols, head, body);
  real.torrentFiles.replaceChildren(table);
  applyTorrentFolders();
}

function renderTorrent(t, full) {
  if (!real.torrentForm) return;
  real.torrentForm.hidden = !owner || !t;
  if (!owner || !t) return;
  W.setText(real.torrentHealth, !t.metadata_available ? T('Torrent metadata is unavailable. Wait for discovery or restore the saved torrent file.') : t.files_truncated ? T('This torrent has too many files to edit here. File selection is read-only.') : t.busy ? T('A torrent operation is running. Wait for its result in Activity.') : t.pieces_total == null ? T('Peer and piece information appears while the torrent session is available.') : F('{complete} of {total} pieces verified', { complete: num(t.pieces_complete), total: num(t.pieces_total) }));
  real.torrentInfo.replaceChildren(...[[T('Torrent info hash'), t.hash], [T('Uploaded'), W.fmtSize(t.uploaded || 0)]].flatMap(function (pair) { return [W.el('dt', { text: pair[0] }), W.el('dd', null, ltr(pair[1] == null ? '—' : pair[1]))]; }));
  var canRebuild = full || (!dirty.has('torrent-form') && !real.torrentForm.contains(document.activeElement));
  if (canRebuild) {
    real.order.checked = !!t.in_order; real.ends.checked = !!t.ends_first; real.upload.value = t.upload_limit_kb || 0;
    renderTorrentTree(t);
  }
  real.torrentBlocked = t.busy || !t.metadata_available || t.files_truncated;
  blockSubmit(real.torrentForm, real.torrentBlocked);
  paintTorrentSave();
  for (const action of document.querySelectorAll('[data-torrent-action]')) { action.dataset.blocked = String(!!t.busy); action.disabled = !!t.busy; }
  blockSubmit(real.trackersForm, !!t.busy);
  real.torrentTrackers.replaceChildren(...(t.trackers?.length ? t.trackers.map(function (url) {
    return W.el('tr', null, W.el('td', { dir: 'ltr', title: url }, W.el('bdi', { text: url })), W.el('td', { text: '—' }), W.el('td', { class: 'num', text: '—' }));
  }) : [W.el('tr', null, W.el('td', { colspan: '3', class: 'muted', text: T('No trackers listed.') }))]));
  real.torrentPeers.replaceChildren(...(t.peers?.length ? t.peers.map(function (peer) {
    return W.el('tr', null,
      W.el('td', null, W.el('bdi', { dir: 'ltr', text: peer.address })),
      W.el('td', { text: peer.client || T('Unknown') }),
      W.el('td', { class: 'num', text: '—' }),
      W.el('td', { class: 'num' }, W.el('bdi', { dir: 'ltr', text: W.fmtSize(peer.downloaded || 0) })),
      W.el('td', { class: 'num' }, W.el('bdi', { dir: 'ltr', text: W.fmtSize(peer.uploaded || 0) })));
  }) : [W.el('tr', null, W.el('td', { colspan: '5', class: 'muted', text: T('No connected peers.') }))]));
}

function closeDetails() {
  MDMLive.watch(null); detailId = loadedDetailId = null; detailLoading = false; detailRequestSequence++;
  if (current) current.close();
  resetDetailDrafts();
  detailSnapshot = null;
}
