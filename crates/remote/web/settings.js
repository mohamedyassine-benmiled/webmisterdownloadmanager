/* Settings: one full view with real server sections, drafts and search. */
'use strict';

var settingsShellBuilt = false;
var settingsSection = 'settings';
var settingsQuery = '';
var settingsDraft = {};
var settingsLoadedGeneration = 0;

var SECTIONS = [
  { id: 'settings', area: 'Downloading', name: 'Application settings', intro: 'Validated server settings. Existing transfers keep their current connection options until restarted.' },
  { id: 'queues', area: 'Downloading', name: 'Queues and scheduler', intro: 'Order, schedule, concurrent downloads and membership.' },
  { id: 'categories', area: 'Downloading', name: 'Categories', intro: 'Custom folders stay inside the server downloads directory. Deleting a category keeps its files.' },
  { id: 'security', area: 'Server', name: 'Security', intro: 'Control who can access this server and how long sessions remain active.' },
  { id: 'devices', area: 'Server', name: 'Devices', intro: 'Pair your extension with this server URL. Device tokens cannot change owner authentication settings.' }
];
function settingsSec(id) { return SECTIONS.filter(function (s) { return s.id === id; })[0] || SECTIONS[0]; }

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
    W.el('button', { type: 'button', class: 'btn', text: T('Discard'), onclick: discardSettingsDraft }),
    W.el('button', { type: 'submit', form: 'settings-form', class: 'btn btn-primary', id: 'settings-save', text: T('Save changes') }));
  view.appendChild(bar);
}

W.settingsSidebar = function (nav) {
  nav.appendChild(W.el('button', { type: 'button', class: 'side-item side-back', onclick: function () { W.backToList(); } }, W.icon('back', 'ic-16'), W.el('span', { class: 'label', text: W.t('back') })));
  ['Downloading', 'Server'].forEach(function (area) {
    nav.appendChild(W.el('div', { class: 'side-group' }, W.el('div', { class: 'side-head' }, W.el('h2', { text: T(area) })),
      SECTIONS.filter(function (s) { return s.area === area; }).map(function (s) {
        return W.el('button', { type: 'button', class: 'side-item', 'data-section': s.id, 'aria-current': String(s.id === settingsSection && !settingsQuery), onclick: function () { openSection(s.id); } },
          W.el('span', { class: 'label', text: T(s.name) }),
          s.id === 'settings' && Object.keys(settingsDraft).length ? W.el('span', { class: 'draft-dot', title: T('Unsaved changes') }) : null);
      })));
  });
};

function markSettingsDraft() {
  var n = Object.keys(settingsDraft).length;
  var bar = $('savebar'); if (bar) bar.hidden = n === 0 || settingsSection !== 'settings' || !!settingsQuery;
  W.setText($('savebar-text'), n === 1 ? T('1 unsaved change') : F('{n} unsaved changes', { n: n }));
  var dot = W.$('#sidebar [data-section="settings"] .draft-dot');
  if (n && !dot) { var b = W.$('#sidebar [data-section="settings"]'); if (b) b.appendChild(W.el('span', { class: 'draft-dot', title: T('Unsaved changes') })); }
  if (!n && dot) dot.remove();
}
function discardSettingsDraft() { settingsDraft = {}; renderSettingsBody(); W.toast(T('Draft discarded')); }

async function openSection(id) {
  if (!owner) { showLogin(); return; }
  ensureSettingsShell();
  settingsSection = SECTIONS.some(function (s) { return s.id === id; }) ? id : 'settings';
  settingsQuery = ''; var s = $('set-search'); if (s) { s.value = ''; }
  W.state.page = 'settings';
  W.showPage('settings');
  W.buildSidebar();
  W.closeDrawer();
  W.setText($('pb-view-name'), T(settingsSec(id).name));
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
    renderSettingsBody();
    var sc = $('set-scroll'); if (sc) sc.scrollTop = 0;
  } catch (e) {
    if (generation !== settingsLoadedGeneration) return;
    W.clear(wrap); wrap.appendChild(W.el('p', { class: 'error', role: 'alert', text: message(e) }));
    W.toast(message(e), true);
  }
}

function fieldRow(label, control, help, labelled) {
  var id = control.id || ('set-' + Math.random().toString(36).slice(2));
  if (control.tagName !== 'BUTTON' && !control.id) control.id = id;
  return W.el('div', { class: 'set-row' },
    W.el('div', { class: 'set-label' },
      labelled !== false && control.tagName !== 'BUTTON' ? W.el('label', { for: control.id, text: label }) : W.el('span', { class: 't', text: label }),
      help ? W.el('span', { class: 'set-help', text: help }) : null),
    W.el('div', { class: 'set-ctl' }, control));
}
function checkRow(label, input, help) {
  var lab = W.el('label', { class: 'check' }, input, W.el('span', { text: label }));
  if (input.id) lab.setAttribute('for', input.id);
  var control = W.el('div', null, lab, help ? W.el('span', { class: 'set-help', text: help }) : null);
  return W.el('div', { class: 'set-row' }, W.el('div', { class: 'set-label' }, W.el('span', { class: 't', text: T('Option') })), W.el('div', { class: 'set-ctl' }, control));
}

/* ---------- application settings from the real server schema ---------- */
function renderSettingsSection(wrap) {
  var form = W.el('form', { id: 'settings-form' });
  var groups = new Map();
  for (const f of config.fields) {
    var key = T(f.section || 'General');
    var group = groups.get(key);
    if (!group) { group = W.el('div', { class: 'set-group' }); group.appendChild(W.el('h3', { text: key })); form.appendChild(group); groups.set(key, group); }
    const input = W.el('input', { type: f.kind === 'boolean' ? 'checkbox' : f.kind === 'number' ? 'number' : 'text', name: f.key, 'data-setting': f.key, id: 'set-' + f.key });
    input.dataset.kind = f.kind;
    var draft = settingsDraft[f.key];
    if (f.kind === 'boolean') input.checked = draft !== undefined ? !!draft : !!config.values[f.key];
    else input.value = draft !== undefined ? draft : (config.values[f.key] ?? '');
    if (f.kind === 'number') { input.min = f.min; input.max = f.max; input.required = true; }
    else if (f.kind !== 'boolean') input.maxLength = f.max;
    input.addEventListener('input', function () { setSettingsDraft(f.key, input.type === 'checkbox' ? input.checked : input.value); });
    input.addEventListener('change', function () { setSettingsDraft(f.key, input.type === 'checkbox' ? input.checked : input.value); });
    if (f.kind === 'boolean') {
      var lab = W.el('label', { class: 'check', for: input.id }, input, W.el('span', { text: T(f.label) }));
      group.appendChild(W.el('div', { class: 'set-row' }, W.el('div', { class: 'set-label' }, W.el('span', { class: 't', text: T(f.label) })), W.el('div', { class: 'set-ctl' }, lab)));
    } else {
      var row = fieldRow(T(f.label), input);
      row.dataset.settingRow = f.key;
      group.appendChild(row);
    }
  }
  /* form element is detached until added, so attach submit listener directly */
  form.addEventListener('submit', function (e) { e.preventDefault(); saveSettings(form); });
  wrap.appendChild(form);
  wrap.appendChild(W.el('p', { id: 'settings-result', role: 'status', class: 'muted' }));
}
function setSettingsDraft(key, value) {
  var field = config.fields.filter(function (f) { return f.key === key; })[0];
  var base = config.values[key];
  var same = field && field.kind === 'boolean' ? !!value === !!base : String(value) === String(base ?? '');
  if (same) delete settingsDraft[key]; else settingsDraft[key] = value;
  markSettingsDraft();
}
function saveSettings(form) {
  var values = {};
  for (const input of form.querySelectorAll('[data-setting]')) values[input.name] = input.type === 'checkbox' ? input.checked : input.type === 'number' ? Number(input.value) : input.value;
  submit(form, async function () {
    config = await manage({ op: 'settings.save', revision: config.revision, values: values });
    settingsDraft = {};
    W.setText($('settings-result'), T('Changes saved.'));
    W.toast(T('Changes saved.'));
    markSettingsDraft(); await refresh();
  });
}

/* ---------- queues ---------- */
function dataRow(title, subtitle, buttons) {
  var row = W.el('div', { class: 'item' });
  row.appendChild(W.el('div', { class: 'info' }, W.el('b', { text: title }), W.el('span', { class: 'set-help', text: subtitle })));
  if (buttons && buttons.length) row.appendChild(W.el('span', { class: 'row-buttons' }, buttons));
  return row;
}
function realButton(label, action, cls) { return actionButton(label, action, cls); }
function renderQueues(wrap) {
  $('queue-form') && $('queue-form').remove();
  var list = W.el('div', { id: 'queue-list', class: 'items' });
  config.queues.forEach(function (q, index) {
    list.appendChild(dataRow(T(q.name), F('{n} downloads · {concurrency} concurrent', { n: q.ids.length, concurrency: q.files_at_once }),
      [realButton(q.running ? T('Stop') : T('Start'), async function () { await queueAction(q.name, !q.running); config = await api('v1/manage'); renderSettingsBody(); }),
        realButton(T('Edit'), function () { editQueue(q); }),
        ...(index > 1 ? [realButton(T('Delete queue'), async function () { if (!confirm(T('Delete this queue? Its downloads and files will be kept.'))) return; config = await manage({ op: 'queue.delete', name: q.name, revision: config.revision }); renderSettingsBody(); })] : [])]));
  });
  wrap.appendChild(list);
  wrap.appendChild(W.el('button', { type: 'button', id: 'new-queue', class: 'btn', style: 'margin-top:10px;align-self:flex-start', onclick: function () { editQueue(); } }, W.icon('add', 'ic-16'), W.el('span', { text: T('New queue') })));
  wrap.appendChild(W.el('p', { id: 'scheduler-timezone', class: 'muted', text: F('Scheduler timezone: {timezone}. Times use the server clock.', { timezone: config.server?.timezone || 'UTC' }) }));
  wrap.appendChild(queuesForm());
}
function queuesForm() {
  var form = W.el('form', { id: 'queue-form', class: 'editor', hidden: true });
  form.innerHTML = '';
  form.append(
    W.el('h4', { text: T('Edit queue') }),
    W.el('input', { id: 'queue-old-name', type: 'hidden' }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-name', text: T('Name') }), W.el('input', { id: 'queue-name', maxlength: '100', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-concurrency', text: T('Concurrent downloads') }), W.el('input', { id: 'queue-concurrency', type: 'number', min: '1', max: '128', value: '4', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-start', text: T('Start time') }), W.el('input', { id: 'queue-start', type: 'time', step: '1' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-stop', text: T('Stop time') }), W.el('input', { id: 'queue-stop', type: 'time', step: '1' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-retries', text: T('Retry limit (blank: unlimited)') }), W.el('input', { id: 'queue-retries', type: 'number', min: '0', max: '100000' })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'queue-once', text: T('Run once on date (blank: recurring)') }), W.el('input', { id: 'queue-once', type: 'date' }))),
    W.el('fieldset', { id: 'queue-days', class: 'days' }, W.el('legend', { text: T('Days') })),
    W.el('label', { class: 'check' }, W.el('input', { id: 'queue-startup', type: 'checkbox' }), W.el('span', { text: T('Start with the server') })),
    W.el('div', { class: 'field wide' }, W.el('span', { class: 'flabel', text: T('Downloads in this queue') }), W.el('div', { id: 'queue-members', class: 'items' })),
    W.el('div', { class: 'foot' },
      W.el('button', { type: 'button', id: 'queue-cancel', class: 'btn', text: T('Cancel') }),
      W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Save changes') })));
  form.querySelector('#queue-cancel').addEventListener('click', function () { form.hidden = true; dirty.delete('queue-form'); });
  form.addEventListener('input', function () { markDirty(form); });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    submit(form, async function () {
      var clock = function (id) { return $(id).value ? [...$(id).value.split(':').map(Number), 0].slice(0, 3) : null; };
      config = await manage({ op: 'queue.save', revision: config.revision, old_name: $('queue-old-name').value || null, name: $('queue-name').value, files_at_once: Number($('queue-concurrency').value),
        ids: [...$('queue-members').children].filter(function (row) { return row.querySelector('input').checked; }).map(function (row) { return Number(row.dataset.id); }),
        schedule: { start_at: clock('queue-start'), stop_at: clock('queue-stop'), days: [...$('queue-days').querySelectorAll('input')].map(function (el) { return el.checked; }), start_on_startup: $('queue-startup').checked, retries: $('queue-retries').value === '' ? null : Number($('queue-retries').value), once: $('queue-once').value ? $('queue-once').value.split('-').map(Number) : null } });
      renderQueuesRefresh(); W.toast(T('Changes saved.')); await refresh();
    });
  });
  return form;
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
  $('queue-old-name').value = q?.name || ''; $('queue-name').value = q?.name || ''; $('queue-name').readOnly = !!q && config.queues.indexOf(q) < 2;
  $('queue-concurrency').value = q?.files_at_once || 4;
  var s = q?.schedule || {}; var clock = function (t) { return t ? t.map(function (n) { return String(n).padStart(2, '0'); }).join(':') : ''; };
  $('queue-start').value = clock(s.start_at); $('queue-stop').value = clock(s.stop_at); $('queue-retries').value = s.retries ?? ''; $('queue-startup').checked = !!s.start_on_startup;
  $('queue-once').value = s.once ? `${s.once[0]}-${String(s.once[1]).padStart(2, '0')}-${String(s.once[2]).padStart(2, '0')}` : '';
  $('queue-days').replaceChildren(W.el('legend', { text: T('Days') }));
  for (let i = 0; i < 7; i++) {
    var input = W.el('input', { type: 'checkbox' }); input.dataset.day = i; input.checked = s.days ? s.days[i] : true;
    $('queue-days').append(W.el('label', { class: 'check' }, input, W.el('span', { text: new Intl.DateTimeFormat(LANG, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + i))) })));
  }
  var ids = q?.ids || [];
  var downloads = [...ids.map(byId).filter(Boolean), ...(data?.downloads || []).filter(function (x) { return !ids.includes(x.id); })];
  $('queue-members').replaceChildren(...downloads.map(function (x) {
    var row = W.el('div', { class: 'item member-row' }); row.dataset.id = x.id;
    var check = W.el('input', { type: 'checkbox' }); check.checked = ids.includes(x.id);
    row.append(W.el('label', { class: 'check grow' }, check, W.el('span', { dir: 'auto', text: x.file })),
      W.iconBtn('up', T('Up'), function () { if (row.previousElementSibling) { row.parentElement.insertBefore(row, row.previousElementSibling); markDirty(form); } }),
      W.iconBtn('down', T('Down'), function () { if (row.nextElementSibling) { row.parentElement.insertBefore(row.nextElementSibling, row); markDirty(form); } }));
    return row;
  }));
  if ($('set-scroll')) form.scrollIntoView({ block: 'nearest' });
  var name = $('queue-name'); if (name) name.focus();
}

/* ---------- categories ---------- */
function renderCategories(wrap) {
  var list = W.el('div', { id: 'category-list', class: 'items' });
  config.categories.forEach(function (c) {
    list.appendChild(dataRow(T(c.name), c.folder ?? T('Folder managed by the desktop configuration'),
      c.custom_id ? [realButton(T('Edit'), function () { editCategory(c); }), realButton(T('Delete category'), async function () { if (!confirm(T('Delete this category? Its files will be kept.'))) return; config = await manage({ op: 'category.delete', revision: config.revision, id: c.custom_id }); renderCategoriesRefresh(); await refresh(); })] : []));
  });
  wrap.appendChild(list);
  wrap.appendChild(W.el('button', { type: 'button', id: 'new-category', class: 'btn', style: 'margin-top:10px;align-self:flex-start', onclick: function () { editCategory(); } }, W.icon('add', 'ic-16'), W.el('span', { text: T('New category') })));
  var form = W.el('form', { id: 'category-form', class: 'editor', hidden: true },
    W.el('h4', { text: T('Edit category') }),
    W.el('input', { id: 'category-id', type: 'hidden' }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'category-name', text: T('Name') }), W.el('input', { id: 'category-name', maxlength: '100', required: true })),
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
function renderSecurity(wrap) {
  var p = authConfig.policy;
  /* auth settings form */
  var form = W.el('form', { id: 'auth-settings-form' });
  form.appendChild(W.el('p', { class: 'set-intro' }, T('Username') + ': ', W.el('strong', { id: 'current-username', text: authConfig.username })));
  var g1 = W.el('div', { class: 'set-group' }, W.el('h3', { text: T('Sign-in') }));
  var bypassLocal = W.el('input', { id: 'bypass-localhost', type: 'checkbox' }); bypassLocal.checked = p.bypass_localhost;
  g1.appendChild(checkRow(T('Bypass authentication for clients on localhost'), bypassLocal, T('Off by default. Other local users and programs will also be trusted. Reverse-proxy traffic is not direct localhost traffic.')));
  form.appendChild(g1);

  var g2 = W.el('div', { class: 'set-group' }, W.el('h3', { text: T('Trusted networks') }));
  var bypassSub = W.el('input', { id: 'bypass-subnets', type: 'checkbox' }); bypassSub.checked = p.bypass_subnets;
  g2.appendChild(checkRow(T('Bypass authentication for clients in whitelisted IP subnets'), bypassSub));
  var subnets = W.el('textarea', { id: 'auth-subnets', dir: 'ltr', rows: '4', placeholder: '192.168.1.0/24\nfd00::/64' }); subnets.value = p.subnets.join('\n');
  g2.appendChild(fieldRow(T('IP/subnet whitelist'), subnets, T('One IPv4/IPv6 address or CIDR per line. An empty list trusts nobody.')));
  var unsafe = W.el('input', { id: 'confirm-unsafe', type: 'checkbox' });
  g2.appendChild(checkRow(T('I understand that a /0 rule trusts every address in that address family.'), unsafe));
  form.appendChild(g2);

  var g3 = W.el('div', { class: 'set-group' }, W.el('h3', { text: T('Failed sign-ins and sessions') }));
  var mf = W.el('input', { id: 'max-failures', type: 'number', min: '1', max: '100', required: true }); mf.value = p.max_failures;
  var bs = W.el('input', { id: 'ban-seconds', type: 'number', min: '1', max: '604800', required: true }); bs.value = p.ban_seconds;
  var st = W.el('input', { id: 'session-timeout', type: 'number', min: '60', max: '86400', required: true }); st.value = p.session_timeout;
  g3.append(fieldRow(T('Ban client after consecutive failures'), mf), fieldRow(T('Ban duration (seconds)'), bs),
    fieldRow(T('Session inactivity timeout (seconds)'), st, T('Background progress updates do not extend the session. Sessions also expire after 24 hours.')));
  var proxies = W.el('textarea', { id: 'trusted-proxies', dir: 'ltr', rows: '3' }); proxies.value = p.trusted_proxies.join('\n');
  g3.appendChild(fieldRow(T('Trusted proxy IPs/CIDRs'), proxies, T('Only these proxies may supply X-Forwarded-For. They must overwrite incoming client headers. Leave empty when connecting directly.')));
  var cp = W.el('input', { id: 'auth-current-password', type: 'password', autocomplete: 'current-password', required: true });
  g3.appendChild(fieldRow(T('Current password to confirm changes'), cp));
  form.appendChild(g3);
  form.appendChild(W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Save authentication settings') }), W.el('span', { id: 'auth-result', role: 'status' })));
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
  cred.append(W.el('h2', { text: T('Change username or password') }), W.el('p', { class: 'muted', text: T('Saving signs out all browser sessions. Extension tokens are managed separately.') }),
    W.el('div', { class: 'grid2' },
      W.el('div', { class: 'field' }, W.el('label', { for: 'new-username', text: T('Username') }), W.el('input', { id: 'new-username', autocomplete: 'username', maxlength: '64', required: true, value: authConfig.username })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'credentials-current', text: T('Current password') }), W.el('input', { id: 'credentials-current', type: 'password', autocomplete: 'current-password', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'new-password', text: T('New password') }), W.el('input', { id: 'new-password', type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '1024', required: true })),
      W.el('div', { class: 'field' }, W.el('label', { for: 'confirm-password', text: T('Confirm new password') }), W.el('input', { id: 'confirm-password', type: 'password', autocomplete: 'new-password', minlength: '12', maxlength: '1024', required: true }))),
    W.el('div', { class: 'save-row' }, W.el('button', { type: 'submit', class: 'btn btn-primary', text: T('Update credentials and sign out') })));
  cred.querySelector('#confirm-password').addEventListener('input', function () { $('confirm-password').setCustomValidity(''); });
  cred.addEventListener('submit', function (e) {
    e.preventDefault();
    if ($('new-password').value !== $('confirm-password').value) { $('confirm-password').setCustomValidity(T('Passwords do not match.')); $('confirm-password').reportValidity(); return; }
    submit(cred, async function () { await api('v1/auth/credentials', { json: { username: $('new-username').value, password: $('new-password').value, current_password: $('credentials-current').value } }); cred.reset(); signedOut(); W.toast(T('Credentials changed. Sign in again.')); });
  });
  wrap.appendChild(cred);

  var bans = W.el('div', { class: 'editor' }, W.el('h2', { text: T('Temporary login bans') }));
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
      if (authed() && W.state.page === 'settings' && settingsSection === 'devices') { $('pair-code').textContent = r.code.slice(0, 4) + ' ' + r.code.slice(4); W.toast(T('Pairing code created. It is single-use and expires in 10 minutes.')); }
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
function authed() { return authenticated; }
$('password-dialog').addEventListener('close', async () => {
  const id = revoking; revoking = null; const password = $('revoke-password').value; $('revoke-password').value = '';
  if ($('password-dialog').returnValue !== 'revoke') return;
  try { await api('v1/devices/revoke', { json: { id, current_password: password } }); if (authed() && W.state.page === 'settings' && settingsSection === 'devices') { await loadDevices(); } }
  catch (e) { W.toast(message(e), true); }
});

/* ---------- shell and search ---------- */
function renderSettingsBody() {
  ensureSettingsShell();
  var wrap = $('set-wrap'); if (!wrap) return;
  W.$$('#sidebar [data-section]').forEach(function (b) { b.setAttribute('aria-current', String(!settingsQuery && b.getAttribute('data-section') === settingsSection)); });
  if (!config && ['settings', 'queues', 'categories'].indexOf(settingsSection) >= 0) return;
  W.clear(wrap);
  if (settingsQuery) {
    $('savebar').hidden = true;
    var res = W.el('div', { class: 'results' });
    var count = 0;
    var q = settingsQuery.toLocaleLowerCase(LANG);
    searchEntries().forEach(function (entry) {
      if (!entry.text.toLocaleLowerCase(LANG).includes(q)) return;
      count++;
      res.appendChild(W.el('button', { type: 'button', onclick: function () { goToEntry(entry); } }, W.el('span', { text: entry.label }), entry.help ? W.el('span', { class: 'set-help', text: entry.help }) : null));
    });
    wrap.appendChild(W.el('h2', { class: 'set-title', text: T('Search results') }));
    wrap.appendChild(W.el('p', { class: 'set-intro', role: 'status', text: count ? (count === 1 ? T('1 setting matches.') : F('{n} settings match.', { n: count })) : F('No setting matches "{query}".', { query: settingsQuery }) }));
    wrap.appendChild(res);
    return;
  }
  var sec = settingsSec(settingsSection);
  wrap.appendChild(W.el('h2', { class: 'set-title', text: T(sec.name) }));
  wrap.appendChild(W.el('p', { class: 'set-intro', text: T(sec.intro) }));
  if (settingsSection === 'settings') { renderSettingsSection(wrap); markSettingsDraft(); }
  else if (settingsSection === 'queues') { renderQueues(wrap); $('savebar').hidden = true; }
  else if (settingsSection === 'categories') { renderCategories(wrap); $('savebar').hidden = true; }
  else if (settingsSection === 'security') { renderSecurity(wrap); $('savebar').hidden = true; }
  else if (settingsSection === 'devices') { renderDevices(lastDevices); $('savebar').hidden = true; }
}
var lastDevices = null;
function searchEntries() {
  var out = [];
  if (config) {
    if (settingsSection === 'settings' || true) {
      (config.fields || []).forEach(function (f) {
        out.push({ section: 'settings', label: T(f.label), help: T(f.section || 'General'), selector: '[data-setting="' + f.key + '"]', text: T(f.label) + ' ' + T(f.section || '') });
      });
    }
    (config.queues || []).forEach(function (q) { out.push({ section: 'queues', label: T('Queues and scheduler'), help: T(q.name), selector: '#new-queue', text: T('Queues and scheduler') + ' ' + T(q.name) + ' schedule concurrency members' }); });
    (config.categories || []).forEach(function (c) { out.push({ section: 'categories', label: T('Categories'), help: T(c.name), selector: '#new-category', text: T('Categories') + ' ' + T(c.name) + ' folder extensions' }); });
  }
  ['Bypass authentication for clients on localhost', 'IP/subnet whitelist', 'Ban duration (seconds)', 'Session inactivity timeout (seconds)', 'Trusted reverse proxies', 'Change username or password', 'Temporary login bans'].forEach(function (key) {
    out.push({ section: 'security', label: T(key), help: T('Security'), selector: '#auth-settings-form', text: T(key) + ' security' });
  });
  out.push({ section: 'devices', label: T('Browser extensions and devices'), help: T('Devices'), selector: '#device-pair-form', text: T('Devices') + ' pairing revoke extension' });
  return out;
}
async function goToEntry(entry) {
  var q = settingsQuery;
  await openSection(entry.section);
  if (entry.selector) {
    var el = W.$(entry.selector);
    if (el && el.scrollIntoView) { el.scrollIntoView({ block: 'center' }); }
    if (el && el.focus) el.focus({ preventScroll: true });
  }
}

W.openSettings = async function (id) {
  if (!authenticated) return;
  if (!owner) { showLogin(); return; }
  if (detailForms.some(function (f) { return dirty.has(f); })) {
    if (!confirm(T('Discard unsaved changes?'))) return;
    closeDetails();
  }
  await openSection(id || settingsSection || 'settings');
};
W.settingsSearch = function (q) { settingsQuery = q; var s = $('set-search'); if (s) s.value = q; renderSettingsBody(); };
W.clearSettingsDrafts = function () { settingsDraft = {}; settingsQuery = ''; settingsSection = 'settings'; };
