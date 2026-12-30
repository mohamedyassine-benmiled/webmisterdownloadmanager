/* Network, translations, session, live updates and real server operations. */
'use strict';
let TX = {}, LANG = 'en', authenticated = false, owner = false, csrf = null, setup = false;
let data = null, config = null, authConfig = null;
let addMode = 'web', queueSubmitting = false, removingCompleted = false;
let timer = null, refreshing = null, failures = 0, detailId = null, lastDetails = 0;
let removing = [], revoking = null, lastActivity = 0, navigationGeneration = 0;
const pendingAdditions = new Map();
let reviewingAddition = null;
let detailRequestSequence = 0, detailLoading = false, loadedDetailId = null;
const dirty = new Set(), edits = new WeakMap();
const managementCache = new Map();

function T(s) { return TX[s] || s; }
function F(s, args) { return T(s).replace(/\{(\w+)\}/g, (m, key) => key in args ? String(args[key]) : m); }
function num(n, digits = 0) { return new Intl.NumberFormat(LANG, { maximumFractionDigits: digits }).format(n); }
function size(n) { return W.fmtSize(n); }
function speed(n) {
  if (TX.speed_bits === '1') {
    const b = n * 8;
    const [scale, key, digits] = b < 999950 ? [1e3, '{n} Kbit/s', 1] : b < 999950000 ? [1e6, '{n} Mbit/s', 1] : [1e9, '{n} Gbit/s', 2];
    return (TX['unit:' + key] || key).replace('{n}', num(b / scale, digits));
  }
  const key = n >= 1048576 ? '{n} MB/sec' : '{n} KB/sec'; return (TX['unit:' + key] || key).replace('{n}', num(n / (n >= 1048576 ? 1048576 : 1024), 1));
}
function eta(x) { if (!x.size || !x.speed || x.status !== 'Downloading') return '—'; const s = Math.max(0, Math.ceil((x.size - x.downloaded) / x.speed)); return `${Math.floor(s / 3600) ? Math.floor(s / 3600) + ':' : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function element(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }

async function loadTexts() {
  try {
    const r = await fetch('api/texts?lang=' + encodeURIComponent((navigator.languages || [navigator.language]).join(',')), { cache: 'no-store' });
    const j = await r.json(); TX = j.texts || {}; LANG = j.lang || 'en';
    document.documentElement.lang = LANG; document.documentElement.dir = j.rtl ? 'rtl' : 'ltr';
    W.state.lang = LANG;
  } catch { /* Existing catalogs fall back to the source English. */ }
  W.applyStaticText();
  if (W.rebuildForLanguage) W.rebuildForLanguage();
}
class ApiError extends Error { constructor(code, body, retry) { super(code); this.code = code; this.body = body; this.retry = retry; } }
async function api(path, options = {}) {
  const headers = { ...options.headers };
  let body = options.body;
  if (options.json !== undefined) { body = JSON.stringify(options.json); headers['Content-Type'] = 'application/json'; }
  const method = body !== undefined || options.post ? 'POST' : 'GET';
  if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const r = await fetch('api/' + path, { method, headers, body, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal });
    let j = null; try { if (r.status !== 204) j = await r.json(); } catch { /* Never treat an HTML proxy reply as acceptance. */ }
    if (!r.ok || (j?.error && j?.code) || (r.status !== 204 && !j)) {
      const code = j?.code || String(r.status);
      if (code === 'login-required') signedOut();
      throw new ApiError(code, j, r.headers.get('Retry-After'));
    }
    return j;
  } finally { clearTimeout(timeout); controller.abort(); }
}
function message(error) {
  const problems = {
    'destination-exists': T('A file or download already uses that destination. Choose another name.'),
    'invalid-file-name': T('Use a valid file name without folder separators.'),
    'move-not-ready': T('Only completed files or downloads with no received data can be moved. Pause the download first.'),
    'pause-unfinished-first': T('Pause an unfinished download before changing its source or checksum.'),
    'file-busy': T('A file operation is already running. Wait for it to finish.'),
    'file-unavailable': T('The file could not be read. Check its location and server permissions.'),
    'resume-state-unavailable': T('Resume data could not be updated. Check server storage before trying again.'),
    'invalid-checksum': T('Enter a valid MD5, SHA-1, SHA-256, SHA-512 or CRC32 checksum.'),
    'bad-address': T('Enter an HTTP, HTTPS, FTP or FTPS address without embedded credentials.'),
    'plain-file-required': T('This operation is available for regular file downloads only.'),
    'torrent-busy': T('A torrent operation is running. Wait for its result in Activity.'),
    'torrent-metadata-unavailable': T('Torrent metadata is unavailable. Wait for discovery or restore the saved torrent file.'),
    'invalid-torrent-files': T('Select at least one torrent file. Each file must be selected only once.'),
    'invalid-trackers': T('Enter up to 100 HTTP, HTTPS or UDP tracker addresses, one per line.'),
    'torrent-files-exist': T('Torrent not added: files already exist in the destination folder. Existing files were not changed. Choose another category folder or inspect the existing files before retrying.'),
    'torrent-read-failed': T('Torrent not added: metadata could not be read. Check the magnet link, peers or torrent file and the server logs.'),
    'torrent-save-failed': T('Torrent not added: its metadata could not be saved. Check server storage permissions and the server logs.'),
    'torrent-add-busy': T('Too many torrents are being checked. Wait for them to finish before adding another.'),
    'torrent-add-result-unavailable': T('The torrent result is no longer available, possibly because the server restarted. Check the download list and logs before retrying.'),
    'confirmation-required': T('Confirm that existing torrent files may be reused before continuing.'),
    'torrent-destination-changed': T('The category folder or queue changed while confirmation was open. Add the torrent again to review the new destination.'),
    'destination-in-use': T('Another download in the list uses these files. Open that download instead, or choose another category folder.'),
    'duplicate-changed': T('The existing download was removed while the dialog was open. Review the list before adding it again.'),
  };
  if (problems[error.code]) return problems[error.code];
  if (error.code === 'temporarily-banned') return F('Too many failed logins. Try again in {seconds} seconds, or use local recovery.', { seconds: error.retry || 3600 });
  if (error.code === 'invalid-credentials') return T('The username, password or setup code is incorrect.');
  if (error.code === 'confirm-unsafe-subnet') return T('A /0 subnet trusts everyone. Confirm the warning before saving it.');
  if (error.code === 'invalid-subnet') return T('Enter valid IPv4/IPv6 addresses or CIDRs, one per line.');
  if (error.code === 'owner-login-required') return T('Sign in with the owner password to manage these settings.');
  if (error.code === 'configuration-changed-reload' || error.code === 'invalid-auth-policy') return T('The configuration changed or a value is invalid. Reload this page section and check the values.');
  if (error.code === 'auth-storage-unavailable') return T('Authentication storage is unavailable. Check server logs and directory permissions.');
  if (error.code === 'auth-busy') return T('The server is busy. Wait a moment and try again.');
  if (error.code === 'unverified-client') return T('The proxy client address could not be verified. Check trusted proxy configuration.');
  if (error.code === 'folder-outside-downloads') return T('Choose a folder inside the downloads directory.');
  if (error.code === 'unsupported') return T('MDM cannot download this address.');
  if (error.code === 'not-a-torrent') return T('This is not a torrent file.');
  return error.body?.code ? F('The server refused the operation: {reason}', { reason: error.body.code }) : T('The server did not answer. Check the connection and try again.');
}
async function submit(form, operation) {
  const revision = edits.get(form) || 0;
  const buttons = [...form.elements].filter((el) => el.type === 'submit');
  for (const button of buttons) { button.disabled = true; button.dataset.submitting = 'true'; }
  try { await operation(); if ((edits.get(form) || 0) === revision) dirty.delete(form.id); }
  catch (e) { W.toast(message(e), true); }
  finally { for (const button of buttons) { delete button.dataset.submitting; button.disabled = button.dataset.blocked === 'true'; } }
}
function selectOptions(select, options) {
  const key = JSON.stringify(options); if (select.dataset.options === key) return;
  const old = select.value; select.replaceChildren(...options.map(([value, label]) => { const o = element('option', label); o.value = value; return o; }));
  select.dataset.options = key; if (options.some(([value]) => value === old)) select.value = old;
}

/* ---------- authentication ---------- */
function showLogin(isSetup = false) {
  setup = isSetup; authenticated = false; stopPolling();
  $('app').hidden = true; $('login-panel').hidden = false;
  $('setup-help').hidden = $('setup-code-field').hidden = !setup;
  $('setup-code').required = setup;
  $('login-title').textContent = setup ? T('Create your owner account') : T('Sign in to your server');
  $('login-submit').textContent = setup ? T('Create account') : T('Sign in');
  $('login-password').autocomplete = setup ? 'new-password' : 'current-password';
  $('login-password').minLength = setup ? 12 : 1;
  if (setup) { const m = /^#pair=(\d{8})(?:&fp=[0-9a-f]{64})?$/.exec(location.hash); if (m) { $('setup-code').value = m[1]; history.replaceState(null, '', location.pathname); } }
}
function signedOut() {
  MDMLive.stop(); csrf = null; owner = false; data = null; config = null; authConfig = null;
  W.state.selected = {}; W.state.selecting = false; W.state.active = null; W.state.search = ''; W.state.view = { type: 'status', id: 'all' };
  W.items = []; W.categories = []; W.queues = []; pendingAdditions.clear(); renderAdditionResults();
  for (const input of document.querySelectorAll('input[type="password"]')) input.value = '';
  dirty.clear(); managementCache.clear();
  if (W.clearSettingsDrafts) W.clearSettingsDrafts();
  for (const dialog of document.querySelectorAll('dialog[open]')) { try { dialog.close('cancel'); } catch { /* already closed */ } }
  if (W.onSignedOut) W.onSignedOut();
  showLogin();
}
async function restoreSession() {
  const s = await api('v1/auth/session');
  if (!s.authenticated) { showLogin(!s.configured); return; }
  csrf = s.csrf; owner = s.owner; authenticated = true;
  $('login-panel').hidden = true; $('app').hidden = false;
  $('bypass-note').hidden = owner;
  W.showPage('list');
  W.state.view = { type: 'status', id: 'all' };
  if (W.buildSidebar) W.buildSidebar();
  if (W.refresh) W.refresh();
  startLive(); refresh();
}
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault(); $('login-error').textContent = ''; $('login-submit').disabled = true;
  try {
    const reply = await api(setup ? 'v1/auth/setup' : 'v1/auth/login', { json: { username: $('login-username').value, password: $('login-password').value, code: setup ? $('setup-code').value : '' } });
    csrf = reply.csrf; $('login-password').value = ''; $('setup-code').value = ''; await restoreSession();
  } catch (error) { $('login-error').textContent = message(error); }
  finally { $('login-submit').disabled = false; }
});
$('logout').addEventListener('click', async () => {
  if ((dirty.size || hasSettingsDraft()) && !confirm(T('Discard unsaved changes?'))) return;
  try { await api('v1/auth/logout', { post: true }); signedOut(); } catch (e) { W.toast(message(e), true); }
});
$('owner-login').addEventListener('click', () => showLogin());

/* ---------- live snapshot and polling ---------- */
function stopPolling() { clearTimeout(timer); timer = null; }
function schedule() { stopPolling(); if (authenticated && !MDMLive.connected && document.visibilityState === 'visible') timer = setTimeout(refresh, failures ? Math.min(15000, 1500 * (failures + 1)) : 1500); }
let lastLiveRender = 0, liveRevision = 0;
function onData(next, info) {
  if (!authenticated) return;
  liveRevision++;
  data = next; failures = 0; W.setOffline(false);
  if (W.applySnapshot) W.applySnapshot(next, info);
}
function onDetails(id, d, error) {
  if (error) return;
  if (detailId !== id || loadedDetailId !== id || !W.currentWindow || !W.currentWindow() || detailLoading) return;
  const x = byId(id); if (!x) return;
  applyDetails(id, x, d, false);
  lastDetails = Date.now();
}
function startLive() {
  MDMLive.start({
    onData,
    onDetails,
    onState(connected) { if (connected) stopPolling(); else schedule(); },
    onSignedOut() { refresh(); },
  });
}
function refresh() {
  if (!authenticated) return Promise.resolve();
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      const liveRevisionAt = liveRevision;
      let next;
      if (MDMLive.connected) {
        try { next = await MDMLive.sync(); } catch { next = await api('v1/downloads'); }
      } else {
        next = await api('v1/downloads');
      }
      if (!Array.isArray(next.downloads) || !Array.isArray(next.queues) || !Array.isArray(next.categories)) throw new Error('Invalid snapshot');
      if (!authenticated) return;
      if (liveRevision === liveRevisionAt) {
        data = next; failures = 0; W.setOffline(false);
        if (W.applySnapshot) W.applySnapshot(next, { structure: true });
        else W.refresh();
      }
      if (owner) await checkAdditionResults();
      if (!MDMLive.connected && detailId && W.currentWindow && W.currentWindow() && owner && Date.now() - lastDetails > 5000) loadDetails(detailId, false).catch(() => {});
    } catch (e) {
      if (!authenticated) return;
      failures++;
      W.setOffline(true, !!data, e && e.code ? message(e) : '');
    } finally { refreshing = null; schedule(); }
  })(); return refreshing;
}
function byId(id) { return data?.downloads.find((x) => x.id === Number(id)); }

/* ---------- shared real actions ---------- */
async function manage(payload) { return api('v1/manage', { json: payload }); }
async function runAction(action, ids) {
  try {
    const r = await api('v1/actions', { json: { action, ids } });
    if (r.skipped?.length) W.toast(F('Completed: {done}. Skipped: {skipped}.', { done: r.done.length, skipped: r.skipped.length }), true);
    await refresh();
  } catch (e) { W.toast(message(e), true); }
}
async function queueAction(name, start) { await api('v1/queues/action', { json: { name, start } }); await refresh(); }
function askRemove(ids, completedOnly = false) {
  removing = ids.filter((id) => byId(id)); if (!removing.length) return;
  if (completedOnly) { removingCompleted = true; $('remove-text').textContent = F('Remove {n} downloads from the list?', { n: num(removing.length) }) + ' ' + T('Completed files will stay on disk.'); }
  else { removingCompleted = false; $('remove-text').textContent = F('Remove {n} downloads from the list?', { n: num(removing.length) }); }
  $('remove-files').checked = false; $('remove-files').disabled = completedOnly; $('remove-files').closest('label').hidden = completedOnly;
  $('remove-dialog').returnValue = ''; $('remove-dialog').showModal();
}
$('remove-dialog').addEventListener('close', async () => {
  const ids = removing.filter((id) => !removingCompleted || byId(id)?.status === 'Complete'); removing = []; if ($('remove-dialog').returnValue !== 'remove') return;
  const running = ids.filter((id) => byId(id)?.status === 'Downloading');
  try { if (running.length) await api('v1/actions', { json: { action: 'pause', ids: running } }); await runAction($('remove-files').checked ? 'delete' : 'remove', ids); }
  catch (e) { W.toast(message(e), true); }
});

/* ---------- additions (real async torrent admission) ---------- */
function additionText(job) {
  if (job.state === 'pending') {
    return owner ? T('Checking torrent metadata and destination. It has not been added yet.')
      : T('Torrent submitted. Sign in as the owner to check whether it was added.');
  }
  if (job.state === 'confirmation') return T('Existing files found. Review them before adding this torrent.');
  if (job.state === 'cancelled') return T('Torrent not added. Existing files were left unchanged.');
  if (job.state === 'added') {
    if (job.duplicate) return T('This torrent is already in the download list.');
    if (job.reused) return T('Torrent added. Existing pieces are verified when the transfer starts.');
    return T('Torrent added to the download list.');
  }
  return message({ code: job.code });
}
function renderAdditionResults() {
  const host = $('addition-status'), list = $('addition-results');
  if (!host || !list) return;
  host.hidden = pendingAdditions.size === 0;
  list.replaceChildren(...[...pendingAdditions].map(([id, job]) => {
    const text = additionText(job);
    const row = element('li', `${job.name}: ${text}`, job.state === 'error' ? 'error' : '');
    if (job.state === 'confirmation' && owner) row.append(actionButton(T('Review existing files'), () => openReuseDialog(id)));
    if (job.state === 'added' && Number.isSafeInteger(job.id)) {
      row.append(actionButton(T('Open download'), async () => { await refresh(); if (byId(job.id)) W.openWindow(job.id); }));
      if (['Stopped', 'Queued', 'Error'].includes(byId(job.id)?.status)) row.append(actionButton(T('Resume'), () => runAction('start', [job.id])));
      if (job.duplicate && owner) row.append(actionButton(T('Recheck'), async () => { await manage({ op: 'torrent.action', id: job.id, action: 'recheck' }); W.toast(T('Torrent operation requested. Results appear in Activity.')); }));
    }
    return row;
  }));
}
function actionButton(label, action) {
  const b = element('button', label, 'btn btn-small'); b.type = 'button';
  b.addEventListener('click', async () => { b.disabled = true; try { await action(); } catch (e) { W.toast(message(e), true); } finally { b.disabled = false; } });
  return b;
}
async function checkAdditionResults() {
  await Promise.all([...pendingAdditions].filter(([, job]) => job.state === 'pending').map(async ([request_id, job]) => {
    try { const result = await manage({ op: 'torrent.add.status', request_id }); if (authenticated && pendingAdditions.get(request_id) === job) Object.assign(job, result); }
    catch (e) { if (e.code === 'torrent-add-result-unavailable' && pendingAdditions.get(request_id) === job) Object.assign(job, { state: 'error', code: e.code }); }
  }));
  renderAdditionResults();
  if (owner && !document.querySelector('dialog[open]')) {
    const waiting = [...pendingAdditions].find(([, job]) => job.state === 'confirmation' && !job.reviewed);
    if (waiting) openReuseDialog(waiting[0]);
  }
}
$('clear-addition-results').addEventListener('click', () => { for (const [id, job] of pendingAdditions) if (!['pending', 'confirmation'].includes(job.state)) pendingAdditions.delete(id); renderAdditionResults(); });
setInterval(() => { if (authenticated && owner && MDMLive.connected && document.visibilityState === 'visible' && pendingAdditions.size) checkAdditionResults().catch(() => {}); }, 1500);
function openReuseDialog(id) {
  const job = pendingAdditions.get(id); if (!owner || job?.state !== 'confirmation' || document.querySelector('dialog[open]:not(.menu)')) return;
  reviewingAddition = id; job.reviewed = true; $('reuse-form').reset(); $('reuse-error').textContent = '';
  $('reuse-summary').textContent = F('{name} — existing files at this destination: {n}.', { name: job.name, n: num(job.existing_count) });
  $('reuse-destination').textContent = job.destination || '';
  $('reuse-files').replaceChildren(...(job.files || []).map((file) => element('li', file)));
  $('reuse-more').hidden = job.existing_count <= (job.files || []).length;
  $('reuse-dialog').showModal();
}
$('reuse-close').addEventListener('click', () => $('reuse-dialog').close());
$('reuse-dialog').addEventListener('close', () => { if (!$('reuse-dialog').open) reviewingAddition = null; });
function reuseFailure(id, error) {
  if (error.code === 'torrent-add-result-unavailable') {
    const job = pendingAdditions.get(id); if (job) Object.assign(job, { state: 'error', code: error.code });
    if (reviewingAddition === id) $('reuse-dialog').close(); renderAdditionResults(); W.toast(message(error), true);
  } else if (reviewingAddition === id) $('reuse-error').textContent = message(error);
  else W.toast(message(error), true);
}
$('reuse-cancel').addEventListener('click', async () => {
  const id = reviewingAddition; if (!id) return;
  try { const result = await manage({ op: 'torrent.add.cancel', request_id: id }); const job = pendingAdditions.get(id); if (job) Object.assign(job, result); if (reviewingAddition === id) $('reuse-dialog').close(); renderAdditionResults(); }
  catch (e) { reuseFailure(id, e); }
});
$('reuse-form').addEventListener('submit', async (e) => {
  e.preventDefault(); const id = reviewingAddition; if (!id || !$('reuse-approved').checked) return;
  const control = $('reuse-form').querySelector('[type="submit"]'); control.disabled = true; $('reuse-cancel').disabled = true; $('reuse-error').textContent = '';
  try { const result = await manage({ op: 'torrent.add.confirm', request_id: id, approve_existing: true }); const job = pendingAdditions.get(id); if (job) Object.assign(job, result); if (reviewingAddition === id) $('reuse-dialog').close(); renderAdditionResults(); await refresh(); }
  catch (error) { reuseFailure(id, error); }
  finally { control.disabled = false; $('reuse-cancel').disabled = false; }
});
function askDuplicate(result) {
  $('duplicate-file').textContent = result.file; $('duplicate-dialog').returnValue = 'cancel'; $('duplicate-dialog').showModal();
  return new Promise((resolve) => $('duplicate-dialog').addEventListener('close', () => resolve($('duplicate-dialog').returnValue), { once: true }));
}

/* ---------- offline and connection state ---------- */
W.setOffline = function (offline, hasSnapshot, reason) {
  offline = !!offline;
  const failed = offline && !!hasSnapshot;
  if (W.state.offline === offline && W.state.failed === failed) return;
  W.state.offline = offline;
  W.state.failed = failed;
  const strip = $('offline-strip'), fail = $('failbar');
  if (strip) {
    strip.hidden = !offline;
    const text = $('offline-text');
    if (text) {
      if (offline && hasSnapshot) {
        const at = new Date(W.state.lastGoodAt || Date.now());
        W.setText(text, F("Can't reach the server. Showing the list from {time}.", { time: ('0' + at.getHours()).slice(-2) + ':' + ('0' + at.getMinutes()).slice(-2) }));
      } else W.setText(text, T('Waiting for the server. Retrying automatically...'));
    }
  }
  if (fail) fail.hidden = true;
  W.updateHeader && W.updateHeader();
  W.refresh && W.refresh({ soft: true });
};
$('btn-retry-offline').addEventListener('click', () => { refresh(); });
$('btn-retry-fail').addEventListener('click', () => { refresh(); });

/* ---------- activity heartbeat ---------- */
for (const name of ['pointerdown', 'keydown']) document.addEventListener(name, (e) => {
  if (!e.isTrusted || !authenticated || Date.now() - lastActivity < 30000) return;
  lastActivity = Date.now(); api('v1/auth/activity', { post: true }).catch(() => {});
}, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refresh();
  else stopPolling();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) restoreSession().catch(() => signedOut()); });
