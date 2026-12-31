/* Shared helpers, state, formatting and view words. Classic deferred script; lexical W is shared. */
'use strict';
const W = window.WM = {};
const KB = 1024, MB = 1048576, GB = 1073741824;
const $ = (id) => document.getElementById(id);
W.units = { KB: KB, MB: MB, GB: GB };

W.state = {
  view: { type: 'status', id: 'all' },
  page: 'list',
  tool: '',
  source: 'all',
  search: '',
  sort: { key: 'added', dir: -1 },
  selected: {},
  anchor: null,
  active: null,
  selecting: false,
  offline: false,
  loading: false,
  failed: false,
  lang: 'en',
  theme: 'system',
  globalLimit: { on: false, value: 2048 },
  speedSamples: [],
  columns: { category: false, queue: false, site: false, folder: false, description: false, status: true, progress: true, size: true, speed: true, up: false, ratio: false, eta: true, added: true },
  widths: {}
};

W.store = {
  get: function (k) { try { return window.localStorage.getItem('mdm-ui-' + k); } catch (e) { return null; } },
  set: function (k, v) { try { window.localStorage.setItem('mdm-ui-' + k, v); } catch (e) { /* private mode */ } },
  del: function (k) { try { window.localStorage.removeItem('mdm-ui-' + k); } catch (e) { /* private mode */ } }
};

W.$ = function (sel, root) { return (root || document).querySelector(sel); };
W.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

/* Build an element. User data only ever enters through text/textContent or attributes. */
W.el = function (tag, props) {
  var node = document.createElement(tag);
  if (props) {
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else if (k === 'value') node.value = v;
      else if (k === 'style') node.style.cssText = v;
      else if (k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') node[k] = !!v;
      else node.setAttribute(k, v === true ? '' : v);
    });
  }
  for (var i = 2; i < arguments.length; i++) W.append(node, arguments[i]);
  return node;
};
W.append = function (node, child) {
  if (child === null || child === undefined || child === false) return node;
  if (Array.isArray(child)) child.forEach(function (c) { W.append(node, c); });
  else node.appendChild(typeof child === 'object' ? child : document.createTextNode(String(child)));
  return node;
};
W.clear = function (node) { while (node.firstChild) node.removeChild(node.firstChild); return node; };
W.icon = function (name, cls) {
  var ns = 'http://www.w3.org/2000/svg';
  var svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
  svg.setAttribute('aria-hidden', 'true');
  var use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#' + (name.charAt(0) === 'i' || name.charAt(0) === 'g' ? name : 'i-' + name));
  svg.appendChild(use);
  return svg;
};
W.setText = function (node, text) { if (node && node.textContent !== text) node.textContent = text; };
W.iconBtn = function (name, label, onclick) {
  return W.el('button', { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, onclick: onclick }, W.icon(name, 'ic-16'));
};

/* ---------- formatting: mock-up formatters; other languages use Intl ---------- */
function trimCount(value, digits) { return String(parseFloat(value.toFixed(digits))); }
function fmtCount(value, minDigits, maxDigits) {
  if (LANG === 'en' || !LANG) {
    if (minDigits === maxDigits) return value.toFixed(maxDigits);
    return trimCount(value, maxDigits);
  }
  return new Intl.NumberFormat(LANG, { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits }).format(value);
}
function unitValue(key, numberText) { return (TX['unit:' + key] || key).replace('{n}', numberText); }
W.fmtSize = function (b) {
  if (b === null || b === undefined) return T('Unknown');
  if (b >= GB) return unitValue('{n} GB', fmtCount(b / GB, 2, 2));
  if (b >= MB) return unitValue('{n} MB', fmtCount(b / MB, 0, 1));
  if (b >= KB) return unitValue('{n} KB', fmtCount(b / KB, 0, 0));
  return unitValue('{n} B', LANG === 'en' || !LANG ? String(Math.round(b)) : new Intl.NumberFormat(LANG, { maximumFractionDigits: 0 }).format(b));
};
W.fmtSpeed = function (b) {
  if (!b) return '—';
  if (TX.speed_bits === '1') return speed(b);
  if (b >= MB) return unitValue('{n} MB/s', fmtCount(b / MB, 1, 1));
  return unitValue('{n} KB/s', fmtCount(b / KB, 0, 0));
};
W.fmtEta = function (sec) {
  if (sec === null || sec === undefined || !isFinite(sec)) return '—';
  sec = Math.max(0, Math.round(sec));
  var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  function p(n) { return (n < 10 ? '0' : '') + n; }
  return (h ? h + ':' : '') + p(m) + ':' + p(s);
};
W.fmtDate = function (t) {
  if (t === null || t === undefined || t === '') return '—';
  var d = new Date(typeof t === 'number' && t < 1e12 ? t * 1000 : t);
  if (isNaN(d.getTime())) return '—';
  var now = new Date();
  var time = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  if (d.toDateString() === now.toDateString()) return T('Today') + ' ' + time;
  var locale = LANG === 'de' ? 'de-DE' : (!LANG || LANG === 'en' ? 'en-GB' : LANG);
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
};

/* ---------- item facts ---------- */
W.item = function (id) {
  var mapped = W.itemById && W.itemById.get(String(id));
  if (mapped) return mapped;
  return (W.items || []).filter(function (i) { return String(i.id) === String(id); })[0] || null;
};
W.pct = function (it) {
  if (it.state === 'finished' || it.status === 'Complete') return 100;
  return it.size ? Math.min(100, it.done / it.size * 100) : null;
};
W.pctText = function (it) {
  var p = W.pct(it);
  return p === null ? '' : Math.floor(p + 1e-6) + '%';
};
W.eta = function (it) { return it.state === 'downloading' && it.size && it.speed ? (it.size - it.done) / it.speed : null; };
W.kindOf = function (it) {
  var n = (it.name || '').toLowerCase();
  if (/\.(zip|7z|rar|gz|xz|tar|bz2)$/.test(n)) return 'archive';
  if (/\.(mp4|mkv|webm|avi|mov)$/.test(n)) return 'video';
  if (/\.(mp3|flac|ogg|wav|m4a)$/.test(n)) return 'music';
  if (/\.(pdf|txt|csv|md|epub|sql|tmx|sha256)$/.test(n)) return 'document';
  if (/\.(exe|msi|deb|rpm|appimage|apk)$/.test(n)) return 'program';
  if (/\.(png|jpe?g|gif|tiff?|webp)$/.test(n)) return 'image';
  if (/\.(iso|img|qcow2)$/.test(n)) return 'disc';
  if (it.folderItem) return it.category === 'video' ? 'video' : 'other';
  return 'other';
};
W.tile = function (kind, small) {
  return W.el('span', { class: 'ft ft-' + kind + (small ? ' ft-sm' : '') }, W.icon('g-' + kind));
};
W.statusKey = function (it) { return it.state === 'finished' && it.seeding ? 'seeding' : it.state; };
W.statusWord = function (it) {
  return W.t('st_' + W.statusKey(it));
};
W.site = function (it) {
  var m = /^[a-z]+:\/\/([^/?#]+)/i.exec(it.url || '');
  return m ? m[1] : '—';
};
W.hasRtl = function (s) { return /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(s); };
W.nameNode = function (name) {
  var box = W.el('span', { class: 'name' });
  W.setName(box, name);
  return box;
};
W.setName = function (box, name) {
  name = name || '';
  if (box.getAttribute('data-name') === name) return;
  box.setAttribute('data-name', name);
  box.title = name;
  W.clear(box);
  if (W.hasRtl(name)) {
    box.classList.add('rtl-name');
    box.setAttribute('dir', 'auto');
    box.textContent = name;
    return;
  }
  box.classList.remove('rtl-name');
  box.setAttribute('dir', 'ltr');
  var ext = /(\.tar)?\.[A-Za-z0-9]{1,8}$/.exec(name);
  var extLen = ext ? ext[0].length : 0;
  var cut = Math.max(0, name.length - extLen - 6);
  if (name.length < 24) cut = name.length;
  box.appendChild(W.el('span', { class: 'head', text: name.slice(0, cut) }));
  if (cut < name.length) box.appendChild(W.el('span', { class: 'tail', text: name.slice(cut) }));
};

/* ---------- view words (each English source goes through T/F) ---------- */
var WORDS = {
  add: function () { return T('Add'); },
  tools: function () { return T('Tools'); },
  settings: function () { return T('Settings'); },
  account: function () { return T('Account'); },
  list: function () { return T('List'); },
  columns: function () { return T('Columns'); },
  searchPlaceholder: function () { return T('Search name or address'); },
  searchLabel: function () { return T('Search downloads'); },
  all: function () { return T('All'); },
  web: function () { return T('Web'); },
  torrents: function () { return T('Torrents'); },
  status: function () { return T('Status'); },
  categories: function () { return T('Categories'); },
  queues: function () { return T('Queues'); },
  edit: function () { return T('Edit'); },
  v_all: function () { return T('All downloads'); },
  v_downloading: function () { return T('Downloading'); },
  v_queued: function () { return T('Queued'); },
  v_stopped: function () { return T('Stopped'); },
  v_finished: function () { return T('Finished'); },
  v_error: function () { return T('Error'); },
  v_unfinished: function () { return T('Unfinished'); },
  side_all: function () { return T('All'); },
  st_downloading: function () { return T('Downloading'); },
  st_queued: function () { return T('Queued'); },
  st_stopped: function () { return T('Stopped'); },
  st_finished: function () { return T('Finished'); },
  st_error: function () { return T('Error'); },
  st_seeding: function () { return T('Seeding'); },
  c_name: function () { return T('Name'); },
  c_status: function () { return T('Status'); },
  c_progress: function () { return T('Progress'); },
  c_size: function () { return T('Size'); },
  c_speed: function () { return T('Speed'); },
  c_eta: function () { return T('Time left'); },
  c_added: function () { return T('Added'); },
  c_category: function () { return T('Category'); },
  c_queue: function () { return T('Queue'); },
  c_site: function () { return T('Site'); },
  c_folder: function () { return T('Folder'); },
  c_description: function () { return T('Description'); },
  c_up: function () { return T('Upload speed'); },
  c_ratio: function () { return T('Ratio'); },
  c_actions: function () { return T('Actions'); },
  today: function () { return T('Today'); },
  free: function () { return T('free'); },
  unknown: function () { return T('Unknown'); },
  selected: function () { return T('selected'); },
  resume: function () { return T('Resume'); },
  pause: function () { return T('Pause'); },
  queue: function () { return T('Queue'); },
  category: function () { return T('Category'); },
  move: function () { return T('Move'); },
  remove: function () { return T('Remove'); },
  more: function () { return T('More'); },
  clear: function () { return T('Clear'); },
  selectAll: function () { return T('All'); },
  of: function () { return T('of'); },
  resumeAll: function () { return T('Resume all'); },
  stopAll: function () { return T('Stop all'); },
  deleteCompleted: function () { return T('Delete completed'); },
  sortBy: function () { return T('Sort by'); },
  select: function () { return T('Select'); },
  startQueue: function () { return T('Start queue'); },
  stopQueue: function () { return T('Stop queue'); },
  open: function () { return T('Open'); },
  replaceLink: function () { return T('Replace link'); },
  copyLink: function () { return T('Copy link'); },
  copyMagnet: function () { return T('Copy magnet'); },
  verify: function () { return T('Verify checksum'); },
  recheck: function () { return T('Recheck'); },
  reannounce: function () { return T('Reannounce'); },
  moveRename: function () { return T('Move or rename'); },
  empty: function () { return T('No downloads here.'); },
  emptyView_downloading: function () { return T('Nothing is downloading.'); },
  emptyView_queued: function () { return T('Nothing is queued.'); },
  emptyView_stopped: function () { return T('Nothing is stopped.'); },
  emptyView_finished: function () { return T('Nothing has finished yet.'); },
  emptyView_error: function () { return T('No errors.'); },
  emptyView_other: function () { return T('Nothing in this view.'); },
  emptyView_all: function () { return T('No downloads here.'); },
  emptyView_unfinished: function () { return T('Nothing in this view.'); },
  noMatch: function () { return T('No download here matches that search.'); },
  searchAll: function () { return T('Search all downloads'); },
  offline: function () { return T('Waiting for the server. Retrying automatically...'); },
  lost: function () { return T('Connection lost. Showing the last snapshot; changes may not have reached the server.'); },
  tryAgain: function () { return T('Try again'); },
  downloads: function () { return T('Downloads'); },
  back: function () { return T('Back to downloads'); },
  w_status: function () { return T('Download status'); },
  w_limiter: function () { return T('Speed Limiter'); },
  w_properties: function () { return T('Properties'); },
  w_filetools: function () { return T('File tools'); },
  w_connections: function () { return T('Connections'); },
  w_activity: function () { return T('Activity'); },
  w_files: function () { return T('Files'); },
  w_peers: function () { return T('Peers'); },
  w_trackers: function () { return T('Trackers'); },
  w_general: function () { return T('General'); },
  f_status: function () { return T('Status'); },
  f_size: function () { return T('File size'); },
  f_downloaded: function () { return T('Downloaded'); },
  f_rate: function () { return T('Transfer rate'); },
  f_left: function () { return T('Time left'); },
  f_resume: function () { return T('Resume capability'); },
  f_server: function () { return T('Server'); },
  f_peers: function () { return T('Peers'); },
  f_ratio: function () { return T('Ratio'); },
  yes: function () { return T('Yes'); },
  no: function () { return T('No'); },
  hideDetails: function () { return T('Hide details'); },
  showDetails: function () { return T('Show details'); },
  close: function () { return T('Close'); },
  mapCaption: function () { return T('Start positions and download progress by connections'); },
  noConn: function () { return T('No active connection details.'); },
  receiving: function () { return T('Receiving data...'); },
  done_: function () { return T('Done'); },
  info: function () { return T('Info'); }
};
W.t = function (key) {
  var entry = WORDS[key];
  if (typeof entry === 'function') return entry();
  var fallback = {
    'Link expired': 'Link expired', 'Disk full': 'Disk full', 'Connection lost': 'Connection lost',
    'Downloading': 'Downloading', 'Queued': 'Queued', 'Stopped': 'Stopped', 'Complete': 'Complete', 'Error': 'Error'
  };
  return T(fallback[key] !== undefined ? fallback[key] : key);
};
W.applyStaticText = function () {
  W.$$('[data-t]').forEach(function (n) { n.textContent = W.t(n.getAttribute('data-t')); });
  W.$$('[data-t-placeholder]').forEach(function (n) { n.placeholder = W.t(n.getAttribute('data-t-placeholder')); });
  W.$$('[data-t-label]').forEach(function (n) { n.setAttribute('aria-label', W.t(n.getAttribute('data-t-label'))); });
  W.$$('[data-t-title]').forEach(function (n) { n.title = W.t(n.getAttribute('data-t-title')); });
};
W.toast = function (text, bad) {
  var host = W.$('#toasts');
  var open = W.$$('dialog[open]:not(.menu)');
  var t = W.el('div', { class: 'toast' + (bad ? ' bad' : ''), text: text });
  if (open.length) {
    var box = W.el('div', { class: 'toasts', role: 'status' }, t);
    open[open.length - 1].appendChild(box);
    setTimeout(function () { box.remove(); }, bad ? 5000 : 2600);
  } else {
    host.appendChild(t);
    setTimeout(function () { t.remove(); }, bad ? 5000 : 2600);
  }
};
W.isPhone = function () { return window.matchMedia('(max-width: 640px)').matches; };
