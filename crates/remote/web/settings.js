/* Settings: one full view with one sidebar entry per real server section, drafts and search. */
'use strict';

var settingsShellBuilt = false;
var settingsSection = 'downloads';
var settingsQuery = '';
var settingsDraft = {};
var settingsLoadedGeneration = 0;
var lastDevices = null;
var SECTIONS = [];

var CONFIG_INTROS = {
  'Downloads': T('File dates, duplicate links and transfer limits.'),
  'Connection': T('How the server connects when it downloads.'),
  'Torrents': T('Peer connections and seeding.'),
  'Archives': T('Extracting completed archives.'),
  'Proxy and DNS': T('Proxy servers and DNS lookup settings.'),
  'Browser capture': T('What the browser extension captures.')
};

/* Rows as in the approved mock-up, mapped to real server fields. */
var ROW_SPECS = {
  'Downloads': [
    { key: 'ignore_mtime', label: T('Ignore modification time when resuming') },
    { key: 'set_creation_date', label: T('Preserve the server file date') },
    { select: 'duplicate_action', label: T('Duplicate URL policy'), options: [[0, T('Numbered copy')], [1, T('Numbered copy')], [2, T('Overwrite')], [3, T('Reuse existing')]] },
    { limit: ['limits_on', 'limits_mb'], label: T('Limit the transfer quota'), unit: T('MB') },
    { key: 'limits_hours', label: T('Quota interval'), unit: T('hours') }
  ],
  'Connection': [
    { key: 'max_connections', label: T('Maximum connections per download'), help: T('1 to 32, or up to 128 when allowed below.') },
    { key: 'many_connections', label: T('Allow more than 32 connections'), help: T('Many servers block clients that open too many.') },
    { limit: ['global_limit_on', 'global_limit_kb'], label: T('Limit the total speed'), unit: T('KB/s'), help: T('Shared by every download.') },
    { limit: ['speed_limit_on', 'speed_limit_kb'], label: T('Limit each download'), unit: T('KB/s') },
    { key: 'limiter_on_startup', label: T('Turn the speed limiter on at startup') },
    { key: 'user_agent', label: T('User agent'), help: T('Leave empty to use the default.'), placeholder: T('Webmister/1.0'), dir: 'ltr' },
    { key: 'ftp_passive', label: T('Use passive FTP'), help: T('Needed behind most routers.') }
  ],
  'Proxy and DNS': [
    { select: 'proxy_mode', label: T('Proxy mode'), options: [[0, T('None')], [1, T('System')], [2, T('PAC')], [3, T('Manual')]] },
    { key: 'proxy_host', label: T('Proxy host'), dir: 'ltr' },
    { key: 'proxy_port', label: T('Proxy port'), dir: 'ltr' },
    { key: 'proxy_user', label: T('Proxy username') },
    { key: 'proxy_http', label: T('Use proxy for HTTP') },
    { key: 'proxy_https', label: T('Use proxy for HTTPS') },
    { key: 'proxy_ftp', label: T('Use proxy for FTP') },
    { select: 'dns_mode', label: T('DNS mode'), options: [[0, T('System')], [1, T('Plain')], [2, T('TLS')], [3, T('HTTPS')]] },
    { key: 'dns_provider', label: T('DNS provider ID'), dir: 'ltr' },
    { key: 'dns_servers', label: T('Custom DNS server addresses'), dir: 'ltr' },
    { key: 'dns_tls_name', label: T('DNS TLS server name') },
    { key: 'dns_doh_url', label: T('DNS-over-HTTPS URL'), dir: 'ltr' },
    { key: 'dns_fallback', label: T('Fall back to system DNS') },
    { key: 'net_adapter', label: T('Bind to network adapter') }
  ],
  'Browser capture': [
    { key: 'auto_types', label: T('Captured file extensions') },
    { key: 'excluded_sites', label: T('Sites excluded from capture') },
    { key: 'capture_min_kb', label: T('Minimum captured file size'), unit: T('KB') },
    { key: 'capture_opened', label: T('Capture types normally opened in the browser') }
  ],
  'Torrents': [
    { key: 'torrent_keep_sharing', label: T('Keep seeding completed torrents') },
    { key: 'torrent_incoming', label: T('Allow incoming torrent connections') },
    { key: 'torrent_port', label: T('Torrent listening port'), help: T('0: automatic') },
    { key: 'torrent_upnp', label: T('Map torrent port with UPnP') },
    { key: 'torrent_dht', label: T('Enable DHT') },
    { key: 'torrent_lsd', label: T('Enable local peer discovery') },
    { key: 'torrent_proxy', label: T('Use SOCKS5 proxy for torrents') },
    { key: 'torrent_stop_idle', label: T('Stop the torrent engine when idle') },
    { limit: ['torrent_upload_on', 'torrent_upload_kb'], label: T('Limit upload speed'), unit: T('KB/s') },
    { limit: ['torrent_stop_ratio_on', 'torrent_stop_ratio'], label: T('Stop seeding at a ratio limit'), unit: T('hundredths') },
    { limit: ['torrent_stop_minutes_on', 'torrent_stop_minutes'], label: T('Stop seeding after a time limit'), unit: T('minutes') }
  ],
  'Archives': [
    { key: 'extract_auto', label: T('Extract completed archives automatically') },
    { key: 'extract_delete', label: T('Trash archives after extraction') },
    { select: 'extract_subfolder', label: T('Extraction subfolder'), options: [[0, T('Smart')], [1, T('Always')], [2, T('Never')]] }
  ]
};

var ROW_GROUPS = {
  'Downloads': [[T('Saving'), ['ignore_mtime', 'set_creation_date', 'duplicate_action']], [T('Transfer quota'), ['limits_on', 'limits_mb', 'limits_hours']]],
  'Connection': [[T('Connections'), ['max_connections', 'many_connections']], [T('Speed limits'), ['global_limit_on', 'speed_limit_on', 'limiter_on_startup']], [T('Requests'), ['user_agent', 'ftp_passive']]],
  'Proxy and DNS': [[T('Proxy'), ['proxy_mode', 'proxy_host', 'proxy_port', 'proxy_user', 'proxy_http', 'proxy_https', 'proxy_ftp']], [T('DNS'), ['dns_mode', 'dns_provider', 'dns_servers', 'dns_tls_name', 'dns_doh_url', 'dns_fallback', 'net_adapter']]],
  'Browser capture': [[T('Capture'), ['auto_types', 'excluded_sites', 'capture_min_kb', 'capture_opened']]],
  'Torrents': [[T('Network'), ['torrent_keep_sharing', 'torrent_incoming', 'torrent_port', 'torrent_upnp', 'torrent_dht', 'torrent_lsd', 'torrent_proxy', 'torrent_stop_idle']], [T('Seeding'), ['torrent_upload_on', 'torrent_upload_kb', 'torrent_stop_ratio_on', 'torrent_stop_ratio', 'torrent_stop_minutes_on', 'torrent_stop_minutes']]],
  'Archives': [[T('Extraction'), ['extract_auto', 'extract_delete', 'extract_subfolder']]]
};
function groupFor(raw, row) {
  var first = rowFields(row)[0];
  for (const pair of ROW_GROUPS[raw] || []) if (pair[1].indexOf(first) >= 0) return pair[0];
  return raw;
}

function slug(text) { return String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
function rawFieldSection(raw) { return (config && config.fields || []).filter(function (f) { return f.section === raw; }); }
function fieldDef(key) { return ((config && config.fields) || []).filter(function (f) { return f.key === key; })[0] || null; }

function buildSections() {
  var rawNames = [];
  for (const f of (config && config.fields) || []) if (rawNames.indexOf(f.section) < 0) rawNames.push(f.section);
  var out = [];
  function addConfig(raw) {
    if (rawNames.indexOf(raw) < 0) return;
    out.push({ id: slug(raw), kind: 'config', raw: raw, area: 'Downloading', name: raw, intro: CONFIG_INTROS[raw] || '' });
  }
  addConfig('Downloads');
  addConfig('Connection');
  out.push({ id: 'categories', kind: 'categories', area: 'Downloading', name: 'Categories', intro: T('Each category sorts files by extension into its own folder.') });
  out.push({ id: 'queues', kind: 'queues', area: 'Downloading', name: 'Queues and scheduler', intro: '' });
  addConfig('Torrents');
  for (const raw of rawNames) if (['Downloads', 'Connection', 'Torrents'].indexOf(raw) < 0) addConfig(raw);
  out.push({ id: 'security', kind: 'security', area: 'Server', name: 'Security', intro: T('Who can use this web interface.') });
  out.push({ id: 'devices', kind: 'devices', area: 'Server', name: 'Devices', intro: T('Browser extensions and devices paired with this server.') });
  SECTIONS = out;
}
buildSections();

function settingsSec(id) {
  var found = SECTIONS.filter(function (s) { return s.id === id; })[0];
  if (found) return found;
  if (config) { buildSections(); found = SECTIONS.filter(function (s) { return s.id === id; })[0]; if (found) return found; }
  return SECTIONS[0] || { id: 'downloads', kind: 'config', raw: 'Downloads', area: 'Downloading', name: 'Downloads', intro: '' };
}
function sectionName(sec) { return T(sec.name); }
function sectionIntro(sec) {
  if (sec.kind === 'queues') return F('Scheduler time zone: {timezone}. Times use the server clock.', { timezone: config && config.server ? config.server.timezone : 'UTC' });
  return T(sec.intro);
}

/* Rows for one config section, including any future real field not listed above. */
function sectionRows(raw) {
  var rows = (ROW_SPECS[raw] || []).slice();
  var covered = new Set();
  rows.forEach(function (row) { (row.limit || [row.key || row.select]).forEach(function (key) { covered.add(key); }); });
  for (const f of rawFieldSection(raw)) if (!covered.has(f.key)) rows.push({ key: f.key, label: f.label });
  return rows;
}
function rowFields(row) { return row.limit || [row.key || row.select]; }
function fieldSectionId(key) {
  var f = fieldDef(key); return f ? slug(f.section) : null;
}
function sectionDraftFields(sectionId) {
  var keys = new Set();
  for (const key of Object.keys(settingsDraft)) if (fieldSectionId(key) === sectionId) keys.add(key);
  return keys;
}
function draftRowCount() {
  var count = 0;
  for (const raw of Array.from(new Set(((config && config.fields) || []).map(function (f) { return f.section; })))) {
    for (const row of sectionRows(raw)) {
      if (rowFields(row).some(function (key) { return Object.prototype.hasOwnProperty.call(settingsDraft, key); })) count++;
    }
  }
  return count;
}

/* ---------- shell ---------- */
function ensureSettingsShell() {
  if (settingsShellBuilt) return;
  settingsShellBuilt = true;
  var view = $('view-settings');
  W.clear(view);
  var search = W.el('input', { type: 'search', id: 'set-search', placeholder: T('Search settings'), 'aria-label': T('Search settings'), autocomplete: 'off' });
  search.addEventListener('input', function () { settingsQuery = search.value.trim(); renderSettingsBody(); });
  view.appendChild(W.el('div', { class: 'view-head' },
    W.el('button', { type: 'button', class: 'tb-btn icon-only drawer-btn', 'aria-label': T('Settings sections'), title: T('Settings sections'), onclick: function () { W.openDrawer(); } }, W.icon('menu')),
    W.el('h1', { text: T('Settings') }), W.el('span', { class: 'grow' }),
    W.el('div', { class: 'set-search' }, search)));
  view.appendChild(W.el('div', { class: 'view-scroll', id: 'set-scroll' }, W.el('div', { class: 'set-wrap', id: 'set-wrap' })));
  var bar = W.el('div', { class: 'savebar', id: 'savebar', hidden: true },
    W.el('span', { class: 'grow', id: 'savebar-text', role: 'status' }),
    W.el('button', { type: 'button', class: 'btn', id: 'settings-discard', text: T('Discard'), onclick: discardSettingsDraft }),
    W.el('button', { type: 'submit', form: 'settings-form', class: 'btn btn-primary', id: 'settings-save', text: T('Save changes') }));
  view.appendChild(bar);
}

function sectionHasDraft(id) { return sectionDraftFields(id).size > 0; }
function paintDraftDots() {
  W.$$('#sidebar [data-section]').forEach(function (b) {
    var id = b.getAttribute('data-section');
    var dot = b.querySelector('.draft-dot');
    var dirty = sectionHasDraft(id);
    if (dirty && !dot) b.appendChild(W.el('span', { class: 'draft-dot', title: T('Unsaved changes') }));
    if (!dirty && dot) dot.remove();
  });
}
function paintSettingsBar() {
  var bar = $('savebar'); if (!bar) return;
  var sec = settingsSec(settingsSection);
  var n = draftRowCount();
  bar.hidden = n === 0 || !!settingsQuery || sec.kind !== 'config';
  W.setText($('savebar-text'), n === 1 ? T('1 unsaved change') : F('{n} unsaved changes', { n: n }));
  paintDraftDots();
}

W.settingsSidebar = function (nav) {
  nav.appendChild(W.el('button', { type: 'button', class: 'side-item side-back', onclick: function () { W.backToList(); } }, W.icon('back', 'ic-16'), W.el('span', { class: 'label', text: W.t('back') })));
  ['Downloading', 'Server'].forEach(function (area) {
    nav.appendChild(W.el('div', { class: 'side-group' }, W.el('div', { class: 'side-head' }, W.el('h2', { text: T(area) })),
      SECTIONS.filter(function (s) { return s.area === area; }).map(function (s) {
        return W.el('button', { type: 'button', class: 'side-item', 'data-section': s.id, 'aria-current': String(s.id === settingsSection && !settingsQuery), onclick: function () { openSection(s.id); } },
          W.el('span', { class: 'label', text: sectionName(s) }),
          sectionHasDraft(s.id) ? W.el('span', { class: 'draft-dot', title: T('Unsaved changes') }) : null);
      })));
  });
};

/* ---------- section loading ---------- */
async function openSection(id) {
  if (!owner) { showLogin(); return; }
  ensureSettingsShell();
  settingsSection = SECTIONS.some(function (s) { return s.id === id; }) ? id : 'downloads';
  settingsQuery = ''; var s = $('set-search'); if (s) { s.value = ''; }
  W.showPage('settings');
  W.closeDrawer();
  var generation = ++settingsLoadedGeneration;
  var wrap = $('set-wrap');
  W.clear(wrap); wrap.appendChild(W.el('p', { class: 'muted', role: 'status', text: T('Loading settings...') }));
  try {
    if (settingsSection === 'security') {
      var result = await api('v1/auth/settings'); if (generation !== settingsLoadedGeneration) return; authConfig = result;
    } else if (settingsSection === 'devices') {
      if (generation !== settingsLoadedGeneration) return; await loadDevices();
    } else {
      var conf = await api('v1/manage'); if (generation !== settingsLoadedGeneration) return; config = conf;
    }
    if (generation !== settingsLoadedGeneration) return;
    buildSections();
    if (!SECTIONS.some(function (x) { return x.id === settingsSection; })) settingsSection = SECTIONS[0] ? SECTIONS[0].id : 'downloads';
    W.buildSidebar();
    W.closeDrawer();
    W.setText($('pb-view-name'), sectionName(settingsSec(settingsSection)));
    renderSettingsBody();
    paintDraftDots();
    var sc = $('set-scroll'); if (sc) sc.scrollTop = 0;
  } catch (e) {
    if (generation !== settingsLoadedGeneration) return;
    W.clear(wrap); wrap.appendChild(W.el('p', { class: 'error', role: 'alert', text: message(e) }));
    W.toast(message(e), true);
  }
}

/* ---------- config controls ---------- */
function setSettingsDraft(key, value) {
  var field = fieldDef(key);
  var base = config ? config.values[key] : undefined;
  var same = field && field.kind === 'boolean' ? !!value === !!base : String(value) === String(base ?? '');
  if (same) delete settingsDraft[key]; else settingsDraft[key] = value;
  paintSettingsBar();
}
function makeControl(field, spec, pairKind) {
  var timestamp = settingsDraft[field.key];
  var hasDraft = Object.prototype.hasOwnProperty.call(settingsDraft, field.key);
  var id = 'set-' + field.key;
  if (spec.select) {
    var sel = W.el('select', { id: id, name: field.key, 'data-setting': field.key });
    sel.dataset.kind = 'number';
    spec.options.forEach(function (opt) { sel.appendChild(W.el('option', { value: String(opt[0]), text: T(opt[1]) })); });
    sel.value = String(hasDraft ? timestamp : (config.values[field.key] ?? 0));
    sel.addEventListener('change', function () { setSettingsDraft(field.key, sel.value); });
    return sel;
  }
  if (field.kind === 'boolean') {
    var box = W.el('input', { type: 'checkbox', id: id, name: field.key, 'data-setting': field.key });
    box.dataset.kind = 'boolean';
    box.checked = hasDraft ? !!timestamp : !!config.values[field.key];
    box.addEventListener('change', function () { setSettingsDraft(field.key, box.checked); });
    return box;
  }
  if (field.kind === 'number') {
    var numInput = W.el('input', { type: 'number', id: id, name: field.key, 'data-setting': field.key, min: String(field.min), max: String(field.max), required: true });
    numInput.dataset.kind = 'number';
    numInput.value = hasDraft ? String(timestamp) : String(config.values[field.key] ?? '');
    numInput.addEventListener('input', function () { setSettingsDraft(field.key, numInput.value); });
    numInput.addEventListener('change', function () { setSettingsDraft(field.key, numInput.value); });
    return numInput;
  }
  var text = W.el('input', { type: 'text', id: id, name: field.key, 'data-setting': field.key, maxlength: String(field.max) });
  text.dataset.kind = 'string';
  if (spec.dir) text.dir = spec.dir;
  if (spec.placeholder) text.placeholder = T(spec.placeholder);
  text.value = hasDraft ? String(timestamp) : String(config.values[field.key] ?? '');
  text.addEventListener('input', function () { setSettingsDraft(field.key, text.value); });
  text.addEventListener('change', function () { setSettingsDraft(field.key, text.value); });
  return text;
}
function rowNode(label, help, control, labelFor, extraClass, rowKey) {
  var row = W.el('div', { class: 'set-row' + (extraClass ? ' ' + extraClass : '') });
  if (rowKey) row.dataset.row = rowKey;
  var left = W.el('div', { class: 'set-label' });
  if (labelFor) left.appendChild(W.el('label', { for: labelFor, text: label })); else left.appendChild(W.el('span', { class: 't', text: label }));
  if (help) left.appendChild(W.el('span', { class: 'set-help', text: help }));
  row.append(left, W.el('div', { class: 'set-ctl' }, control));
  return row;
}
function renderConfigRow(row) {
  if (row.limit) {
    var toggle = fieldDef(row.limit[0]), valueField = fieldDef(row.limit[1]);
    if (!toggle || !valueField) return null;
    var box = makeControl(toggle, {}, true), value = makeControl(valueField, {}, true);
    value.setAttribute('aria-label', T(row.label) + (row.unit ? ' ' + T(row.unit) : ''));
    value.disabled = !box.checked;
    box.addEventListener('change', function () { value.disabled = !box.checked; });
    var line = W.el('span', { class: 'set-line' }, box, value, W.el('span', { text: row.unit ? T(row.unit) : '' }));
    return rowNode(T(row.label), row.help ? T(row.help) : null, line, box.id, 'limit-row', row.limit.join(' '));
  }
  var field = fieldDef(row.key || row.select); if (!field) return null;
  var control = makeControl(field, row);
  var label = T(row.label || field.label);
  if (row.unit) {
    control.setAttribute('aria-label', label);
    var unitLine = W.el('span', { class: 'set-line' }, control, W.el('span', { text: T(row.unit) }));
    return rowNode(label, row.help ? T(row.help) : null, unitLine, control.id, null, field.key);
  }
  if (field.kind === 'boolean') return rowNode(label, row.help ? T(row.help) : null, control, control.id, null, field.key);
  return rowNode(label, row.help ? T(row.help) : null, control, control.id, null, field.key);
}
function renderConfigSection(wrap, sec) {
  var form = W.el('form', { id: 'settings-form' });
  var groups = new Map();
  sectionRows(sec.raw).forEach(function (row) {
    var groupTitle = T(groupFor(sec.raw, row));
    var group = groups.get(groupTitle);
    if (!group) { group = W.el('div', { class: 'set-group' }); group.appendChild(W.el('h3', { text: groupTitle })); form.appendChild(group); groups.set(groupTitle, group); }
    var node = renderConfigRow(row); if (node) group.appendChild(node);
  });
  form.addEventListener('submit', function (e) { e.preventDefault(); saveSettings(); });
  wrap.appendChild(form);
  wrap.appendChild(W.el('p', { id: 'settings-result', role: 'status', class: 'muted' }));
}
function saveSettings() {
  if (!config) return;
  var values = {};
  for (const f of config.fields) {
    var raw = Object.prototype.hasOwnProperty.call(settingsDraft, f.key) ? settingsDraft[f.key] : config.values[f.key];
    values[f.key] = f.kind === 'boolean' ? !!raw : f.kind === 'number' ? Number(raw) : String(raw ?? '');
  }
  var form = $('settings-form') || W.el('form', { id: 'settings-form' });
  submit(form, async function () {
    config = await manage({ op: 'settings.save', revision: config.revision, values: values });
    settingsDraft = {};
    W.toast(T('Changes saved.'));
    var scroll = $('set-scroll') ? $('set-scroll').scrollTop : 0;
    W.buildSidebar(); renderSettingsBody();
    if ($('set-scroll')) $('set-scroll').scrollTop = scroll;
    await refresh();
  });
}
function discardSettingsDraft() { settingsDraft = {}; renderSettingsBody(); W.toast(T('Draft discarded')); }

/* ---------- queues ---------- */
function dataRow(title, subtitle, buttons) {
  var row = W.el('div', { class: 'item' });
  row.appendChild(W.el('div', { class: 'info' }, W.el('b', { text: title }), W.el('span', { class: 'set-help', text: subtitle })));
  if (buttons && buttons.length) row.append(...buttons);
  return row;
}
function realButton(label, action, cls) { return actionButton(label, action, cls); }
function queueClock(parts) { return parts ? parts.slice(0, 2).map(function (n) { return String(n).padStart(2, '0'); }).join(':') + (parts[2] ? ':' + String(parts[2]).padStart(2, '0') : '') : ''; }
function queueSubtitle(q) {
  var parts = [F('{n} downloads', { n: q.ids.length }), F('{n} at a time', { n: q.files_at_once })];
  var s = q.schedule || {};
  if (s.start_at && s.stop_at) parts.push(queueClock(s.start_at) + ' to ' + queueClock(s.stop_at));
  return parts.join(' · ');
}
var queueMembersDraft = [];
var queueEditing = null;
function renderQueues(wrap) {
  var list = W.el('div', { id: 'queue-list', class: 'items' });
  config.queues.forEach(function (q, index) {
    var row = dataRow(T(q.name), queueSubtitle(q), [
      ...(q.running ? [W.el('span', { class: 'tag on', text: T('Running') })] : []),
      realButton(q.running ? T('Stop') : T('Start'), async function () { await queueAction(q.name, !q.running); config = await api('v1/manage'); renderQueuesRefresh(); }),
      realButton(T('Edit'), function () { editQueue(q); })
    ]);
    row.classList.toggle('editing', queueEditing === q.name);
    list.appendChild(row);
  });
  wrap.appendChild(list);
  wrap.appendChild(W.el('button', { type: 'button', id: 'new-queue', class: 'btn', style: 'margin-top:8px;align-self:flex-start', onclick: function () { editQueue(); } }, W.icon('add', 'ic-16'), W.el('span', { text: T('New queue') })));
  wrap.appendChild(queuesForm());
  if (queueEditing != null) {
    var form = $('queue-form'); if (form) form.hidden = false;
  }
}
function queuesForm() {
  var form = W.el('form', { id: 'queue-form', class: 'editor', hidden: true });
  form.append(
    W.el('h4', { id: 'queue-form-title', text: T('Edit queue') }),
    W.el('input', { id: 'queue-old-name', type: 'hidden' }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-name', text: T('Name') }), W.el('input', { id: 'queue-name', type: 'text', maxlength: '100', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-concurrency', text: T('Downloads at the same time') }), W.el('input', { id: 'queue-concurrency', type: 'number', min: '1', max: '128', value: '4', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-start', text: T('Start time') }), W.el('input', { id: 'queue-start', type: 'time' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-stop', text: T('Stop time') }), W.el('input', { id: 'queue-stop', type: 'time' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-retries', text: T('Retry limit (blank: unlimited)') }), W.el('input', { id: 'queue-retries', type: 'number', min: '0', max: '100000' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-once', text: T('Run once on date (blank: repeats)') }), W.el('input', { id: 'queue-once', type: 'date' }))),
    W.el('fieldset', { id: 'queue-days', class: 'days' }, W.el('legend', { text: T('Days') })),
    W.el('label', { class: 'check' }, W.el('input', { id: 'queue-startup', type: 'checkbox' }), W.el('span', { text: T('Start with the server') })),
    W.el('div', { class: 'field wide' }, W.el('span', { class: 'flabel', text: T('Downloads in this queue') }), W.el('div', { id: 'queue-members', class: 'items' })),
    W.el('div', { class: 'field wide' }, W.el('label', { for: 'queue-member-search', text: T('Add downloads') }), W.el('input', { id: 'queue-member-search', type: 'search', autocomplete: 'off', placeholder: T('Search downloads to add') }), W.el('div', { id: 'queue-member-options', class: 'items' })),
    W.el('div', { class: 'foot' },
      W.el('button', { type: 'button', id: 'queue-delete', class: 'btn btn-danger', text: T('Delete queue'), hidden: true }),
      W.el('span', { class: 'grow' }),
      W.el('button', { type: 'button', id: 'queue-cancel', class: 'btn', text: T('Cancel') }),
      W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Save changes') })));
  form.querySelector('#queue-cancel').addEventListener('click', function () { form.hidden = true; queueEditing = null; dirty.delete('queue-form'); renderQueuesRefresh(); });
  form.querySelector('#queue-delete').addEventListener('click', async function () {
    var name = $('queue-old-name').value;
    if (!name || !confirm(T('Delete this queue? Its downloads and files will be kept.'))) return;
    try { config = await manage({ op: 'queue.delete', name: name, revision: config.revision }); queueEditing = null; renderQueuesRefresh(); }
    catch (e) { W.toast(message(e), true); }
  });
  form.querySelector('#queue-member-search').addEventListener('input', function () { paintQueueMemberOptions(form.querySelector('#queue-member-search').value); });
  form.addEventListener('input', function () { markDirty(form); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(form, async function () {
      var clock = function (id) { return $(id).value ? [...$(id).value.split(':').map(Number), 0].slice(0, 3) : null; };
      config = await manage({ op: 'queue.save', revision: config.revision, old_name: $('queue-old-name').value || null, name: $('queue-name').value, files_at_once: Number($('queue-concurrency').value),
        ids: queueMembersDraft.slice(),
        schedule: { start_at: clock('queue-start'), stop_at: clock('queue-stop'), days: [...$('queue-days').querySelectorAll('input')].map(function (el) { return el.checked; }), start_on_startup: $('queue-startup').checked, retries: $('queue-retries').value === '' ? null : Number($('queue-retries').value), once: $('queue-once').value ? $('queue-once').value.split('-').map(Number) : null } });
      queueEditing = null; W.toast(T('Changes saved.')); await refresh(); renderQueuesRefresh();
    });
  });
  return form;
}
function paintQueueMembers() {
  var host = $('queue-members'); if (!host) return;
  if (!queueMembersDraft.length) host.appendChild(W.el('div', { class: 'item' }, W.el('span', { class: 'muted', text: T('No downloads in this queue.') })));
  else {
    host.replaceChildren(...queueMembersDraft.map(function (mid, index) {
      var raw = byId(mid); if (!raw) return null;
      var mapped = W.item(mid) || { name: raw.file };
      var row = W.el('div', { class: 'item', 'data-id': mid });
      var title = W.el('div', { class: 'info', style: 'display:flex;align-items:center;gap:6px;min-width:0' }, W.tile(W.kindOf(mapped), true), W.el('b', { dir: 'auto', text: raw.file, title: raw.file }));
      var up = W.iconBtn('up', T('Up'), function () { if (index > 0) { var moved = queueMembersDraft.splice(index, 1)[0]; queueMembersDraft.splice(index - 1, 0, moved); paintQueueMembers(); markDirty($('queue-form')); } });
      up.disabled = index === 0; up.dataset.mup = mid;
      var down = W.iconBtn('down', T('Down'), function () { if (index < queueMembersDraft.length - 1) { var moved = queueMembersDraft.splice(index, 1)[0]; queueMembersDraft.splice(index + 1, 0, moved); paintQueueMembers(); markDirty($('queue-form')); } });
      down.disabled = index === queueMembersDraft.length - 1; down.dataset.mdown = mid;
      var out = W.iconBtn('close', F('Take {name} out of the queue', { name: raw.file }), function () { queueMembersDraft.splice(index, 1); paintQueueMembers(); markDirty($('queue-form')); paintQueueMemberOptions($('queue-member-search') ? $('queue-member-search').value : ''); });
      out.title = T('Take out');
      row.append(title, W.el('span', { class: 'row-buttons' }, up, down, out));
      return row;
    }).filter(Boolean));
  }
  paintQueueMemberOptions($('queue-member-search') ? $('queue-member-search').value : '');
}
function paintQueueMemberOptions(query) {
  var host = $('queue-member-options'); if (!host) return;
  var q = (query || '').trim().toLocaleLowerCase(LANG);
  if (!q) { host.hidden = true; host.replaceChildren(); return; }
  host.hidden = false;
  var options = (data?.downloads || []).filter(function (x) { return queueMembersDraft.indexOf(x.id) < 0 && (!q || String(x.file).toLocaleLowerCase(LANG).indexOf(q) >= 0); });
  if (!options.length) { host.replaceChildren(W.el('div', { class: 'item' }, W.el('span', { class: 'muted', text: T('No downloads to add.') }))); return; }
  host.replaceChildren(...options.slice(0, 50).map(function (x) {
    var mapped = W.item(x.id) || { name: x.file };
    var add = W.iconBtn('add', F('Add {name} to the queue', { name: x.file }), function () {
      queueMembersDraft.push(x.id); paintQueueMembers(); markDirty($('queue-form'));
      var search = $('queue-member-search'); if (search) search.focus();
    });
    add.title = T('Add');
    return W.el('div', { class: 'item', 'data-id': x.id }, W.tile(W.kindOf(mapped), true), W.el('div', { class: 'info' }, W.el('b', { dir: 'auto', text: x.file, title: x.file })), add);
  }));
}
function renderQueuesRefresh() {
  var wrap = $('set-wrap'); if (!wrap) return;
  var scroll = $('set-scroll') ? $('set-scroll').scrollTop : 0;
  settingsQuery = ''; renderSettingsBody();
  if ($('set-scroll')) $('set-scroll').scrollTop = scroll;
}
function editQueue(q) {
  var form = $('queue-form'); if (!form) return;
  form.reset(); form.hidden = false; dirty.delete('queue-form');
  queueEditing = q ? q.name : '__new';
  $('queue-form-title').textContent = q ? T('Edit queue') : T('New queue');
  $('queue-old-name').value = q?.name || ''; $('queue-name').value = q?.name || ''; $('queue-name').readOnly = !!q && config.queues.indexOf(q) < 2;
  $('queue-delete').hidden = !q || config.queues.indexOf(q) < 2;
  $('queue-concurrency').value = q?.files_at_once || 4;
  var s = q?.schedule || {};
  var startInput = $('queue-start'), stopInput = $('queue-stop');
  function setClock(input, parts) {
    var hasSeconds = !!(parts && parts[2]);
    input.step = hasSeconds ? '1' : '60';
    input.value = parts ? parts.slice(0, 2).map(function (n) { return String(n).padStart(2, '0'); }).join(':') + (hasSeconds ? ':' + String(parts[2]).padStart(2, '0') : '') : '';
  }
  setClock(startInput, s.start_at); setClock(stopInput, s.stop_at);
  $('queue-retries').value = s.retries ?? ''; $('queue-startup').checked = !!s.start_on_startup;
  $('queue-once').value = s.once ? `${s.once[0]}-${String(s.once[1]).padStart(2, '0')}-${String(s.once[2]).padStart(2, '0')}` : '';
  $('queue-days').replaceChildren(W.el('legend', { text: T('Days') }));
  for (let i = 0; i < 7; i++) {
    var input = W.el('input', { type: 'checkbox' }); input.dataset.day = i; input.checked = s.days ? s.days[i] : true;
    $('queue-days').append(W.el('label', { class: 'check' }, input, W.el('span', { text: new Intl.DateTimeFormat(LANG, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + i))) })));
  }
  queueMembersDraft = (q?.ids || []).slice();
  var search = $('queue-member-search'); if (search) search.value = '';
  paintQueueMembers();
  if ($('queue-list')) W.$$('#queue-list .item').forEach(function (row) { row.classList.remove('editing'); });
  W.$$('#queue-list .item').forEach(function (row) { var title = row.querySelector('.info b'); if (title && q && title.textContent === T(q.name)) row.classList.add('editing'); });
  if ($('set-scroll')) $('set-scroll').scrollTop = 0;
  var name = $('queue-name'); if (name) name.focus({ preventScroll: true });
}

/* ---------- categories ---------- */
function renderCategories(wrap) {
  var list = W.el('div', { id: 'category-list', class: 'items' });
  config.categories.forEach(function (c) {
    list.appendChild(dataRow(T(c.name), c.folder ?? T('Folder managed by the desktop configuration'),
      c.custom_id ? [realButton(T('Edit'), function () { editCategory(c); }), realButton(T('Delete category'), async function () { if (!confirm(T('Delete this category? Its files will be kept.'))) return; config = await manage({ op: 'category.delete', revision: config.revision, id: c.custom_id }); renderCategoriesRefresh(); await refresh(); })] : []));
  });
  wrap.appendChild(list);
  wrap.appendChild(W.el('button', { type: 'button', id: 'new-category', class: 'btn', style: 'margin-top:8px;align-self:flex-start', onclick: function () { editCategory(); } }, W.icon('add', 'ic-16'), W.el('span', { text: T('New category') })));
  var form = W.el('form', { id: 'category-form', class: 'editor', hidden: true },
    W.el('h4', { text: T('Edit category') }),
    W.el('input', { id: 'category-id', type: 'hidden' }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'category-name', text: T('Name') }), W.el('input', { id: 'category-name', type: 'text', maxlength: '100', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'category-types', text: T('File extensions') }), W.el('input', { id: 'category-types', placeholder: 'ZIP 7Z ISO', maxlength: '8192' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'category-folder', text: T('Folder relative to downloads directory') }), W.el('input', { id: 'category-folder', dir: 'ltr', required: true }))),
    W.el('div', { class: 'foot' },
      W.el('button', { type: 'button', id: 'category-cancel', class: 'btn', text: T('Cancel') }),
      W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Save changes') })));
  form.querySelector('#category-cancel').addEventListener('click', function () { form.hidden = true; dirty.delete('category-form'); });
  form.addEventListener('input', function () { markDirty(form); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(form, async function () {
      config = await manage({ op: 'category.save', revision: config.revision, id: $('category-id').value ? Number($('category-id').value) : null, name: $('category-name').value, types: $('category-types').value, folder: $('category-folder').value });
      renderCategoriesRefresh(); W.toast(T('Changes saved.')); await refresh();
    });
  });
  wrap.appendChild(form);
}
function renderCategoriesRefresh() {
  var scroll = $('set-scroll') ? $('set-scroll').scrollTop : 0;
  renderSettingsBody();
  if ($('set-scroll')) $('set-scroll').scrollTop = scroll;
}
function editCategory(c) {
  var form = $('category-form'); if (!form) return;
  form.reset(); form.hidden = false;
  $('category-id').value = c?.custom_id || ''; $('category-name').value = c?.name || ''; $('category-types').value = c?.types || ''; $('category-folder').value = c?.folder || '';
  dirty.delete('category-form'); $('category-name').focus();
}

/* ---------- security ---------- */
function securityRow(label, help, control, labelFor, stack, unit) {
  var ctl = control;
  if (unit) ctl = W.el('span', { class: 'set-line' }, control, W.el('span', { text: T(unit) }));
  return rowNode(T(label), help ? T(help) : null, ctl, labelFor, stack ? 'stack' : null, null);
}
function renderSecurity(wrap) {
  var p = authConfig.policy;
  var form = W.el('form', { id: 'auth-settings-form' });
  var username = W.el('input', { id: 'current-username', type: 'text', value: authConfig.username, readonly: true, dir: 'ltr' });
  var bypassLocal = W.el('input', { id: 'bypass-localhost', type: 'checkbox' }); bypassLocal.checked = p.bypass_localhost;
  form.appendChild(W.el('div', { class: 'set-group' },
    W.el('h3', { text: T('Sign-in') }),
    securityRow(T('Username'), null, username, 'current-username'),
    securityRow(T('Password'), null, W.el('span', { class: 'set-line' }, W.el('span', { class: 'muted', text: T('Saved') }),
      W.el('button', { type: 'button', class: 'btn btn-small', id: 'security-password-replace', text: T('Replace'), onclick: function () {
        var cred = $('credentials-form'); if (cred) { cred.scrollIntoView({ block: 'center' }); var field = $('new-password'); if (field) field.focus({ preventScroll: true }); }
      } })), null),
    securityRow(T('Skip sign-in for clients on this machine'), T('Other local users and programs will also be trusted. Reverse-proxy traffic is not direct local traffic.'), bypassLocal, 'bypass-localhost')));
  form.appendChild(W.el('div', { class: 'set-group' },
    W.el('h3', { text: T('Trusted networks') }),
    (function () {
      var bypassSub = W.el('input', { id: 'bypass-subnets', type: 'checkbox' }); bypassSub.checked = p.bypass_subnets;
      return securityRow(T('Skip sign-in for listed IP subnets'), null, bypassSub, 'bypass-subnets');
    })(),
    (function () {
      var subnets = W.el('textarea', { id: 'auth-subnets', dir: 'ltr', rows: '3', placeholder: '192.168.1.0/24\nfd00::/64' }); subnets.value = p.subnets.join('\n');
      return securityRow(T('IP and subnet list'), T('One IPv4 or IPv6 address or CIDR per line. An empty list trusts nobody.'), subnets, 'auth-subnets', true);
    })(),
    (function () {
      var unsafe = W.el('input', { id: 'confirm-unsafe', type: 'checkbox' });
      return securityRow(T('I understand that a /0 rule trusts every address in that family'), null, unsafe, 'confirm-unsafe');
    })()));
  var g3 = W.el('div', { class: 'set-group' }, W.el('h3', { text: T('Failed sign-ins and sessions') }));
  var mf = W.el('input', { id: 'max-failures', type: 'number', min: '1', max: '100', required: true }); mf.value = p.max_failures;
  var bs = W.el('input', { id: 'ban-seconds', type: 'number', min: '1', max: '604800', required: true }); bs.value = p.ban_seconds;
  var st = W.el('input', { id: 'session-timeout', type: 'number', min: '60', max: '86400', required: true }); st.value = p.session_timeout;
  g3.append(
    securityRow(T('Ban a client after consecutive failures'), null, mf, 'max-failures'),
    securityRow(T('Ban duration'), null, bs, 'ban-seconds', false, T('seconds')),
    securityRow(T('Sign out after inactivity'), T('Background updates do not extend the session. Sessions also end after 24 hours.'), st, 'session-timeout', false, T('seconds')));
  var proxies = W.el('textarea', { id: 'trusted-proxies', dir: 'ltr', rows: '3' }); proxies.value = p.trusted_proxies.join('\n');
  g3.appendChild(securityRow(T('Trusted reverse proxies'), T('Only these may tell the server the client\'s real address.'), proxies, 'trusted-proxies', true));
  var cp = W.el('input', { id: 'auth-current-password', type: 'password', autocomplete: 'current-password', required: true });
  g3.appendChild(securityRow(T('Current password'), T('Needed to save changes in this section.'), cp, 'auth-current-password'));
  g3.appendChild(W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Save changes') }), W.el('span', { id: 'auth-result', role: 'status', class: 'muted' })));
  form.appendChild(g3);
  form.addEventListener('input', function () { markDirty(form); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var lines = function (id) { return $(id).value.split('\n').map(function (s) { return s.trim(); }).filter(Boolean); };
    submit(form, async function () {
      authConfig = await api('v1/auth/settings', { json: { revision: authConfig.revision, current_password: $('auth-current-password').value, confirm_unsafe: $('confirm-unsafe').checked,
        policy: { bypass_localhost: $('bypass-localhost').checked, bypass_subnets: $('bypass-subnets').checked, subnets: lines('auth-subnets'), trusted_proxies: lines('trusted-proxies'), max_failures: Number($('max-failures').value), ban_seconds: Number($('ban-seconds').value), session_timeout: Number($('session-timeout').value) } } });
      $('auth-current-password').value = ''; W.setText($('auth-result'), T('Changes saved.')); W.toast(T('Changes saved.'));
    });
  });
  wrap.appendChild(form);

  var cred = W.el('form', { id: 'credentials-form', class: 'editor' });
  cred.append(W.el('h4', { text: T('Change username or password') }), W.el('p', { class: 'muted', text: T('Saving signs out all browser sessions. Extension tokens are managed separately.') }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'new-username', text: T('Username') }), W.el('input', { id: 'new-username', type: 'text', autocomplete: 'username', maxlength: '64', required: true, value: authConfig.username })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'credentials-current', text: T('Current password') }), W.el('input', { id: 'credentials-current', type: 'password', autocomplete: 'current-password', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'new-password', text: T('New password') }), W.el('input', { id: 'new-password', type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '1024', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'confirm-password', text: T('Confirm new password') }), W.el('input', { id: 'confirm-password', type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '1024', required: true }))),
    W.el('div', { class: 'foot' }, W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Update credentials and sign out') })));
  cred.querySelector('#confirm-password').addEventListener('input', function () { $('confirm-password').setCustomValidity(''); });
  cred.addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('new-password').value !== $('confirm-password').value) { $('confirm-password').setCustomValidity(T('Passwords do not match.')); $('confirm-password').reportValidity(); return; }
    submit(cred, async function () { await api('v1/auth/credentials', { json: { username: $('new-username').value, password: $('new-password').value, current_password: $('credentials-current').value } }); cred.reset(); signedOut(); W.toast(T('Credentials changed. Sign in again.')); });
  });
  wrap.appendChild(cred);

  var bans = W.el('div', { class: 'editor' }, W.el('h4', { text: T('Temporary login bans') }));
  var banList = W.el('div', { id: 'ban-list' });
  banList.replaceChildren(...Object.entries(authConfig.bans || {}).filter(function (pair) { return pair[1] * 1000 > Date.now(); }).map(function (pair) { return W.el('p', { text: pair[0] + ' · ' + new Date(pair[1] * 1000).toLocaleString(LANG) }); }));
  if (!banList.children.length) banList.append(W.el('p', { class: 'muted', text: T('No active login bans.') }));
  bans.appendChild(banList);
  bans.appendChild(W.el('p', { class: 'field-help', text: T('Local recovery: misterdownloadmanager-cli web-auth unban. Reset access with web-auth reset-owner, then request a new pair code.') }));
  wrap.appendChild(bans);
}

/* ---------- devices ---------- */
async function loadDevices() {
  var result = await api('v1/devices');
  lastDevices = result;
  renderDevices(result);
}
function renderDevices(result) {
  var wrap = $('set-wrap'); if (!wrap) return;
  W.clear(wrap);
  wrap.appendChild(W.el('section', { class: 'editor' },
    W.el('div', { class: 'field wide' }, W.el('label', { for: 'server-url', text: T('Server URL') }), W.el('input', { id: 'server-url', dir: 'ltr', readonly: true, value: new URL('.', location.href).href })),
    W.el('form', { id: 'device-pair-form', class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'device-password', text: T('Current password') }), W.el('input', { id: 'device-password', type: 'password', autocomplete: 'current-password', required: true })),
      W.el('div', { class: 'field', style: 'align-self:end' }, W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Create extension pairing code') }))),
    W.el('p', { id: 'pair-code', class: 'pair-code', role: 'status' })));
  $('device-pair-form').addEventListener('submit', function (e) {
    e.preventDefault();
    submit(e.target, async function () {
      var r = await api('v1/devices/pair', { json: { current_password: $('device-password').value } });
      $('device-password').value = '';
      if (authenticated && W.state.page === 'settings' && settingsSection === 'devices') { $('pair-code').textContent = r.code.slice(0, 4) + ' ' + r.code.slice(4); W.toast(T('Pairing code created. It is single-use and expires in 10 minutes.')); }
    });
  });
  var list = W.el('div', { id: 'device-list', class: 'items', style: 'margin-top:16px' });
  list.replaceChildren(...(result?.devices || []).map(function (d) {
    return dataRow(d.name, F('Last seen: {time}', { time: new Date(d.seen * 1000).toLocaleString(LANG) }),
      [realButton(T('Revoke device'), function () { revoking = d.id; $('revoke-password').value = ''; $('password-dialog').showModal(); })]);
  }));
  if (!result?.devices?.length) list.append(W.el('p', { class: 'muted', text: T('No paired extension devices.') }));
  wrap.appendChild(list);
}
$('password-dialog').addEventListener('close', async () => {
  const id = revoking; revoking = null; const password = $('revoke-password').value; $('revoke-password').value = '';
  if ($('password-dialog').returnValue !== 'revoke') return;
  try { await api('v1/devices/revoke', { json: { id, current_password: password } }); if (authenticated && W.state.page === 'settings' && settingsSection === 'devices') { await loadDevices(); } }
  catch (e) { W.toast(message(e), true); }
});

/* ---------- search and view ---------- */
function searchEntries() {
  var out = [];
  if (config) {
    for (const raw of Array.from(new Set(config.fields.map(function (f) { return f.section; })))) {
      var sec = SECTIONS.filter(function (s) { return s.kind === 'config' && s.raw === raw; })[0];
      if (!sec) continue;
      for (const row of sectionRows(raw)) {
        var fields = rowFields(row).map(fieldDef).filter(Boolean);
        var label = T(row.label || (fields[0] ? fields[0].label : ''));
        var help = row.help ? T(row.help) : '';
        var rawText = fields.map(function (f) { return f.label; }).join(' ');
        var selector = '#set-' + (row.limit ? row.limit[0] : (fields[0] && fields[0].key));
        out.push({ section: sec.id, sectionName: sectionName(sec), label: label, help: help, selector: selector, text: (label + ' ' + help + ' ' + rawText + ' ' + raw).toLocaleLowerCase(LANG) });
      }
    }
    for (const q of config.queues || []) out.push({ section: 'queues', sectionName: T('Queues and scheduler'), label: T('Queues and scheduler'), help: T(q.name), selector: '#new-queue', text: (T('Queues and scheduler') + ' ' + T(q.name) + ' schedule concurrency members').toLocaleLowerCase(LANG) });
    for (const c of config.categories || []) out.push({ section: 'categories', sectionName: T('Categories'), label: T('Categories'), help: T(c.name), selector: '#new-category', text: (T('Categories') + ' ' + T(c.name) + ' folder extensions').toLocaleLowerCase(LANG) });
  }
  ['Bypass authentication for clients on localhost', 'IP/subnet whitelist', 'Ban duration (seconds)', 'Session inactivity timeout (seconds)', 'Trusted reverse proxies', 'Change username or password', 'Temporary login bans'].forEach(function (key) {
    out.push({ section: 'security', sectionName: T('Security'), label: T(key), help: '', selector: '#auth-settings-form', text: (T(key) + ' security').toLocaleLowerCase(LANG) });
  });
  out.push({ section: 'devices', sectionName: T('Devices'), label: T('Devices'), help: '', selector: '#device-pair-form', text: (T('Devices') + ' pairing revoke extension').toLocaleLowerCase(LANG) });
  return out;
}
function renderSettingsBody() {
  ensureSettingsShell();
  var wrap = $('set-wrap'); if (!wrap) return;
  W.$$('#sidebar [data-section]').forEach(function (b) { b.setAttribute('aria-current', String(!settingsQuery && b.getAttribute('data-section') === settingsSection)); });
  var sec = settingsSec(settingsSection);
  if (sec.kind !== 'security' && sec.kind !== 'devices' && !config) return;
  W.clear(wrap);
  if (settingsQuery) {
    if ($('savebar')) $('savebar').hidden = true;
    var res = W.el('div', { class: 'results' });
    var count = 0, lastSection = null;
    var q = settingsQuery.toLocaleLowerCase(LANG);
    searchEntries().forEach(function (entry) {
      if (entry.text.indexOf(q) < 0) return;
      if (entry.sectionName !== lastSection) { res.appendChild(W.el('h3', { text: entry.sectionName })); lastSection = entry.sectionName; }
      count++;
      res.appendChild(W.el('button', { type: 'button', onclick: function () { goToEntry(entry); } }, W.el('span', { text: entry.label }), entry.help ? W.el('span', { class: 'set-help', text: entry.help }) : null));
    });
    wrap.appendChild(W.el('h2', { class: 'set-title', text: T('Search results') }));
    wrap.appendChild(W.el('p', { class: 'set-intro', role: 'status', text: count ? (count === 1 ? T('1 setting matches.') : F('{n} settings match.', { n: count })) : F('No setting matches "{query}".', { query: settingsQuery }) }));
    wrap.appendChild(res);
    return;
  }
  wrap.appendChild(W.el('h2', { class: 'set-title', text: sectionName(sec) }));
  wrap.appendChild(W.el('p', { class: 'set-intro', text: sectionIntro(sec) }));
  if (sec.kind === 'config') renderConfigSection(wrap, sec);
  else if (sec.kind === 'queues' || sec.kind === 'categories') {
    var group = W.el('div', { class: 'set-group' }, W.el('h3', { text: sec.kind === 'queues' ? T('Queues') : T('Categories') }));
    var row = W.el('div', { class: 'set-row stack' });
    if (sec.kind === 'queues') renderQueues(row); else renderCategories(row);
    group.appendChild(row); wrap.appendChild(group);
  }
  else if (sec.kind === 'security') renderSecurity(wrap);
  else if (sec.kind === 'devices') renderDevices(lastDevices);
  paintSettingsBar();
}
async function goToEntry(entry) {
  await openSection(entry.section);
  var el = entry.selector ? W.$(entry.selector) : null;
  if (el) {
    var row = el.closest ? el.closest('.set-row') : null;
    if (row && row.scrollIntoView) row.scrollIntoView({ block: 'center' });
    else if (el.scrollIntoView) el.scrollIntoView({ block: 'center' });
    if (row) { row.classList.add('flash'); setTimeout(function () { row.classList.remove('flash'); }, 1600); }
    if (el.focus) el.focus({ preventScroll: true });
  }
}

W.openSettings = async function (id) {
  if (!authenticated) return;
  if (!owner) { showLogin(); return; }
  if (detailForms.some(function (f) { return dirty.has(f); })) {
    if (!confirm(T('Discard unsaved changes?'))) return;
    closeDetails();
  }
  if (config) buildSections();
  var wanted = id || settingsSection || 'downloads';
  if (wanted === 'settings') wanted = 'downloads';
  await openSection(wanted);
};
W.settingsSearch = function (q) { settingsQuery = q; var s = $('set-search'); if (s) s.value = q; renderSettingsBody(); };
W.clearSettingsDrafts = function () { settingsDraft = {}; settingsQuery = ''; settingsSection = 'downloads'; };
