// Real Chromium drives the shipped assets against an explicitly synthetic API fixture.
// Authentication enforcement is tested against the Rust HTTPS server, not this simulator.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startPreview } from './preview.mjs';
const { chromium } = await import(process.env.MDM_PLAYWRIGHT_MODULE || 'playwright');
const shots = new URL('../../target/web-shots/', import.meta.url);
await mkdir(shots, { recursive: true });
const preview = await startPreview();
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
await context.addInitScript(() => {
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI));
});
const page = await context.newPage();
const errors = [];
const cspMessages = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (msg) => { const text = msg.text(); if (/content security policy|refused to .* because it violates/i.test(text)) cspMessages.push(text); });
const checkSecurityHeaders = async (response, label) => {
  const headers = response.headers();
  for (const [name, value] of Object.entries(preview.securityHeaders)) assert.equal(headers[name.toLowerCase()], value, `${label} header ${name}`);
};
let discardPrompts = 0;
page.on('dialog', (d) => { if (d.message().includes('Discard unsaved')) discardPrompts++; d.accept(); });
const password = 'correct horse battery staple';
let checks = 0;
const check = (name) => { checks++; console.log('ok - ' + name); };
const menuItem = (text) => page.locator('dialog.menu .mi').filter({ hasText: text }).first();
const nav = async (name) => {
  if (!(await page.locator('#view-settings').isVisible().catch(() => false))) await page.locator('#btn-settings').click();
  await page.locator(`#sidebar [data-section="${name === 'settings' ? 'downloads' : name}"]`).click();
  await page.locator('#view-settings').waitFor({ state: 'visible' });
  await page.locator('#set-wrap .set-title, #set-wrap #settings-form, #set-wrap form').first().waitFor({ state: 'visible' });
};
const screenshot = async (name) => {
  await page.evaluate(() => { document.activeElement?.blur(); scrollTo(0, 0); });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return page.screenshot({ path: fileURLToPath(new URL(name + '.png', shots)), fullPage: true });
};
const loaded = () => page.locator('#tbody tr').first().waitFor({ state: 'visible' });
const eventually = async (predicate) => { for (let n = 0; n < 100; n++) { if (await predicate()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error('Expected fixture state was not reached'); };
const rowFor = (name) => page.locator('#tbody tr').filter({ hasText: name });
try {
  const first = await page.goto(preview.url); await loaded();
  await checkSecurityHeaders(first, 'page');
  await checkSecurityHeaders(await page.request.get(preview.url + 'core.js'), 'asset');
  await checkSecurityHeaders(await page.request.get(preview.url + 'api/v1/auth/session'), 'api');
  assert.equal(await page.locator('#tbody tr').count(), 5);
  const runningRow = rowFor('sample-debian');
  assert.match(await runningRow.locator('.q-act').getAttribute('aria-label'), /^Pause:/);
  assert.match(await runningRow.locator('.q-more').getAttribute('aria-label'), /^More:/);
  assert.equal(await runningRow.locator('.q-act svg').count(), 1);
  assert.equal(await page.locator('#sidebar [data-section]').count(), 0);
  await page.locator('#sidebar [data-type="queue"][data-id="Synchronization queue"]').click();
  await page.locator('#btn-queue-run').waitFor({ state: 'visible' });
  await page.locator('#btn-queue-run').click(); await eventually(() => preview.state().queues[1].running);
  assert.equal(preview.state().queues[0].running, false);
  await page.locator('#btn-queue-run').click(); await eventually(() => !preview.state().queues[1].running);
  assert.equal(preview.requests.filter((r) => r.path.endsWith('/queues/action')).at(-1).body.name, 'Synchronization queue');
  assert.equal(await page.locator('#sidebar .side-item').count(), await page.locator('#sidebar .side-item').filter({ has: page.locator('svg, .ft') }).count());
  await page.locator('#sidebar [data-type="status"][data-id="all"]').click();
  check('toolbar has selected-queue start/stop controls, no settings shortcuts, and sidebar entries have icons');
  await screenshot('downloads-desktop-light');
  await page.locator('#search').fill('documentation'); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.locator('#search').fill('');
  await page.locator('#sidebar [data-type="status"][data-id="error"]').click(); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.locator('#sidebar [data-type="status"][data-id="all"]').click();
  await page.locator('#sidebar [data-type="category"][data-id="Compressed"]').click(); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.locator('#sidebar [data-type="status"][data-id="all"]').click();
  await page.locator('#sidebar [data-type="queue"][data-id="Main download queue"]').click(); assert.equal(await page.locator('#tbody tr').count(), 1);
  assert.ok((await page.locator('#tbody').textContent()).includes('sample-project-assets'));
  await page.locator('#sidebar [data-type="status"][data-id="unfinished"]').click(); assert.equal(await page.locator('#tbody tr').count(), 4);
  await page.locator('#sidebar [data-type="status"][data-id="all"]').click();
  await page.locator('#source-filter [data-source="torrent"]').click(); assert.equal(await page.locator('#tbody tr').count(), 0);
  await page.locator('#source-filter [data-source="web"]').click(); assert.equal(await page.locator('#tbody tr').count(), 5);
  await page.locator('#source-filter [data-source="all"]').click();
  check('status, text and category filters operate on the live download list');
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => (await page.locator('#detail-progress').getAttribute('aria-valuenow')) === '60');
  await eventually(async () => await page.locator('#detail-connections tr').count() === 6);
  await screenshot('desktop-progress-light');
  await page.locator('#toggle-inspector').click(); assert.equal(await page.locator('#detail-inspector').isVisible(), false);
  await page.locator('#toggle-inspector').click(); assert.equal(await page.locator('#detail-inspector').isVisible(), true);
  await page.locator('#detail-tab-status').focus(); await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#detail-tab-speed').getAttribute('aria-selected'), 'true');
  await page.locator('#detail-tab-properties').click();
  await page.locator('#detail-description').waitFor({ state: 'visible' });
  await page.locator('#detail-description').fill('Changed by the UI regression test'); await page.locator('#detail-tab-speed').click(); await page.locator('#detail-limit').fill('2048'); await page.locator('#detail-tab-properties').click();
  await page.locator('#detail-save-properties').click();
  await eventually(() => preview.state().downloads.find((d) => d.id === 1).limit_kb === 2048);
  assert.equal(preview.state().downloads.find((d) => d.id === 1).description, 'Changed by the UI regression test');
  await screenshot('download-details'); await page.locator('#close-details').click();
  await page.locator('#details').waitFor({ state: 'hidden' });
  check('download details load and per-download limits and descriptions reach the API');
  assert.equal(await page.locator('#selbar').isVisible(), false);
  await page.locator('#thead input[type="checkbox"]').check();
  await page.locator('#selbar [data-k="pause"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#selbar [data-k="pause"]').isEnabled(), true);
  await page.locator('#selbar [data-k="pause"]').click();
  await eventually(() => preview.state().downloads.every((d) => d.status === 'Stopped'));
  assert.equal(await page.locator('.sel-count').textContent(), '5 selected');
  await page.locator('#selbar .sel-clear').click();
  assert.equal(await page.locator('#selbar').isVisible(), false);
  check('bulk selection and actions send the selected IDs');
  await page.locator('#btn-add').click(); await page.locator('#add-text').fill('https://downloads.example.test/new-file.zip');
  assert.equal(await page.locator('#add-panel').evaluate((d) => d.open), true);
  await screenshot('add-download-dialog');
  await page.mouse.click(2, 2);
  assert.equal(await page.locator('#add-panel').evaluate((d) => d.open), false);
  await page.locator('#btn-add').click();
  assert.equal(await page.locator('#add-text').inputValue(), 'https://downloads.example.test/new-file.zip');
  await page.keyboard.press('Escape');
  await page.locator('#add-panel').waitFor({ state: 'hidden' });
  await page.locator('#btn-add').click();
  await page.locator('#add-form [type="submit"]').click();
  await eventually(() => preview.state().downloads.length === 6);
  await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('add dialog dismisses on backdrop and Escape, preserves drafts and submits through the versioned API');

  await nav('security'); await page.locator('#session-timeout').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#security-password-replace').isVisible(), true);
  assert.equal(await page.locator('#auth-settings-form button').filter({ hasText: 'Remove' }).count(), 0);
  assert.equal(await page.locator('label[for="confirm-unsafe"]').textContent(), 'I understand that a /0 rule trusts every address in that family');
  const secW = await page.locator('#auth-subnets').evaluate((n) => n.getBoundingClientRect().width);
  assert.ok(secW > 600, `security textareas are full width (${secW})`);
  await page.locator('#security-password-replace').click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'new-password');
  assert.equal(await page.locator('#max-failures').inputValue(), '5'); assert.equal(await page.locator('#ban-seconds').inputValue(), '3600');
  assert.equal(await page.locator('#session-timeout').inputValue(), '3600'); assert.equal(await page.locator('#bypass-localhost').isChecked(), false);
  await page.locator('#bypass-subnets').check(); await page.locator('#auth-subnets').fill('192.168.1.0/24\nfd00::/64');
  await page.locator('#max-failures').fill('7'); await page.locator('#ban-seconds').fill('120'); await page.locator('#session-timeout').fill('600');
  await page.locator('#auth-current-password').fill(password); await page.locator('#auth-settings-form [type="submit"]').click();
  await eventually(() => preview.state().policy.max_failures === 7);
  assert.deepEqual(preview.state().policy.subnets, ['192.168.1.0/24', 'fd00::/64']);
  assert.equal(preview.requests.filter((r) => r.path.endsWith('auth/settings') && r.method === 'POST').at(-1).csrf, 'synthetic-csrf');
  await screenshot('authentication-desktop');
  await page.locator('#auth-subnets').fill('0.0.0.0/0'); await page.locator('#auth-current-password').fill(password); await page.locator('#auth-settings-form [type="submit"]').click();
  await eventually(async () => (await page.locator('.toast').last().textContent()).includes('Confirm the warning'));
  assert.deepEqual(preview.state().policy.subnets, ['192.168.1.0/24', 'fd00::/64']);
  await page.locator('#confirm-unsafe').check(); await page.locator('#auth-settings-form [type="submit"]').click();
  await eventually(() => preview.state().policy.subnets[0] === '0.0.0.0/0');
  check('all requested authentication options, CSRF headers, values and unsafe-subnet confirmation are wired');

  await nav('connection');
  const definitionKeys = preview.state().definitions.map((f) => f.key).sort();
  const configSlugs = [...new Set(preview.state().definitions.map((f) => f.section.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')))];
  const seenSettingKeys = [];
  for (const slug of configSlugs) {
    await page.locator(`#sidebar [data-section="${slug}"]`).click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
    seenSettingKeys.push(...await page.locator('[data-setting]').evaluateAll((nodes) => nodes.map((n) => n.dataset.setting)));
  }
  assert.deepEqual(seenSettingKeys.sort(), definitionKeys);
  await page.locator('#sidebar [data-section="connection"]').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
  await page.locator('[data-setting="max_connections"]').fill('12');
  await page.locator('#settings-save').click();
  await eventually(() => preview.state().values.max_connections === 12);
  await screenshot('application-settings');
  await page.locator('[data-setting="max_connections"]').fill('13');
  await page.locator('#sidebar [data-section="queues"]').click(); await page.locator('#new-queue').waitFor({ state: 'visible' });
  await page.locator('#sidebar [data-section="connection"]').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-setting="max_connections"]').inputValue(), '13');
  await page.locator('#settings-save').click();
  await eventually(() => preview.state().values.max_connections === 13);
  check('allowlisted application settings are rendered from and saved through the server schema');
  await nav('queues'); await page.locator('#new-queue').click(); await page.locator('#queue-name').fill('Night downloads'); await page.locator('#queue-concurrency').fill('2');
  await page.locator('#queue-start').fill('23:30'); await page.locator('#queue-stop').fill('06:30'); await page.locator('#queue-retries').fill('4');
  await page.locator('#queue-member-search').fill('sample');
  await page.locator('#queue-member-options button').first().click();
  await page.locator('#queue-members .item').first().waitFor({ state: 'visible' });
  await page.locator('#queue-form [type="submit"]').click();
  await eventually(() => preview.state().queues.some((q) => q.name === 'Night downloads'));
  const queue = preview.state().queues.find((q) => q.name === 'Night downloads'); assert.deepEqual(queue.schedule.start_at, [23, 30, 0]); assert.equal(queue.files_at_once, 2); assert.deepEqual(queue.ids, [1]);
  check('queue membership, concurrency and daily schedules submit typed values');
  await nav('categories'); await page.locator('#new-category').click(); await page.locator('#category-name').fill('Images'); await page.locator('#category-types').fill('PNG JPG'); await page.locator('#category-folder').fill('Images'); await page.locator('#category-form [type="submit"]').click();
  await eventually(() => preview.state().categories.some((c) => c.name === 'Images'));
  check('custom categories submit relative destinations without a desktop dialog');
  await nav('devices'); await page.locator('#device-password').fill(password); await page.locator('#device-pair-form [type="submit"]').click();
  await eventually(async () => (await page.locator('#pair-code').textContent()) === '1234 5678');
  await page.locator('#device-list button').click(); await page.locator('#revoke-password').fill(password); await page.locator('#password-dialog [value="revoke"]').click();
  await eventually(() => preview.state().devices.length === 0);
  assert.equal(await page.locator('#revoke-password').inputValue(), '');
  check('extension pairing and password-confirmed device revocation work');

  await page.locator('#sidebar .side-back').click();
  await page.locator('#btn-account').click(); await menuItem('Theme').click(); await menuItem('Dark').click();
  await screenshot('downloads-desktop-dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  check('light/dark theme switching uses the shipped CSS');
  for (const [lang, mode] of [['de', 'workspace'], ['ar', 'workspace']]) {
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto(`${preview.url}?lang=${lang}&mode=${mode}`); await loaded();
    assert.equal(await page.locator('html').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no document-level mobile overflow');
    await screenshot(`downloads-mobile-${lang}`);
  }
  check('German and Arabic RTL mobile layouts render without document overflow');
  await page.goto(`${preview.url}?mode=empty`); await page.locator('#list-state').waitFor({ state: 'visible' }); await screenshot('empty-mobile');
  await page.goto(`${preview.url}?mode=offline`); await page.locator('#offline-strip').waitFor({ state: 'visible', timeout: 8000 });
  check('empty and disconnected states do not report fabricated transfers');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${preview.url}?mode=bypass`); await loaded(); assert.equal(await page.locator('#bypass-note').isVisible(), true);
  await page.locator('#btn-settings').click(); await page.locator('#login-panel').waitFor({ state: 'visible' });
  check('bypass workspace access still requires an owner login for administration');
  await page.goto(`${preview.url}?mode=setup`); await page.locator('#setup-code').waitFor({ state: 'visible' });
  await page.locator('#setup-code').fill('12345678'); await page.locator('#login-username').fill('owner'); await page.locator('#login-password').fill(password); await page.locator('#login-submit').click(); await loaded();
  await page.locator('#btn-account').click(); await menuItem('Sign out').click(); await page.locator('#login-panel').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => localStorage.getItem('mdm-token')), null);
  check('owner setup, login and logout do not put owner tokens into localStorage');
  await page.setViewportSize({ width: 1440, height: 1000 }); await page.goto(preview.url); await loaded();
  await rowFor('sample-documentation').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.locator('#detail-tab-files').click();
  await page.locator('#file-tools').waitFor({ state: 'visible' });
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  await page.locator('#move-name').fill('renamed-guide.pdf'); await page.locator('#move-folder').fill('Guides');
  await page.locator('#move-form [type="submit"]').click();
  await eventually(() => preview.state().downloads.find((d) => d.id === 3).file === 'renamed-guide.pdf');
  await page.locator('#file-tools .tool-view button').filter({ hasText: 'Back' }).click();
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Verify checksum' }).click();
  await page.locator('#checksum-expected').fill('sha256:' + 'a'.repeat(64)); await page.locator('#checksum-form [type="submit"]').click();
  await eventually(async () => (await page.locator('#checksum-result').textContent()).includes('matches the expected'));
  await page.locator('#checksum-expected').fill('md5:' + '0'.repeat(32)); await page.locator('#checksum-form [type="submit"]').click();
  await eventually(async () => (await page.locator('#checksum-result').textContent()).includes('does NOT match'));
  await screenshot('file-tools-desktop');
  check('move/rename and checksum match/mismatch forms use owner management operations');
  await page.locator('#file-tools .tool-view button').filter({ hasText: 'Back' }).click();
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  await page.locator('#move-name').fill('unsaved-draft.pdf');
  await page.mouse.click(2, 2);
  await page.locator('#details').waitFor({ state: 'hidden' });
  await rowFor('renamed-guide').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.locator('#detail-tab-files').click(); await page.locator('#file-tools').waitFor({ state: 'visible' });
  if (await page.locator('#file-tools .tool-buttons').isVisible()) await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  assert.equal(await page.locator('#move-name').inputValue(), 'unsaved-draft.pdf');
  const beforeDiscard = discardPrompts;
  await page.locator('#close-details').click();
  await nav('settings'); assert.equal(discardPrompts, beforeDiscard + 1);
  await page.locator('#sidebar .side-back').click();
  await rowFor('renamed-guide').locator('.filename').click();
  await page.locator('#detail-tab-files').click();
  await page.locator('#file-tools').waitFor({ state: 'visible' });
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  assert.equal(await page.locator('#move-name').inputValue(), 'renamed-guide.pdf');
  check('reopening a selected download preserves drafts, and confirmed discard resets them');
  await page.locator('#close-details').click();
  await rowFor('sample-recording').locator('.filename').click();
  await page.locator('#detail-tab-files').click();
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Replace link' }).click();
  await page.locator('#source-url').fill('https://downloads.example.test/replacement.mp4'); await page.locator('#source-form [type="submit"]').click();
  await eventually(() => preview.state().downloads.find((d) => d.id === 5).url.endsWith('/replacement.mp4'));
  check('expired source links can be replaced without a desktop properties dialog');
  await page.goto(preview.url + '?mode=torrent'); await loaded();
  await page.locator('#source-filter [data-source="torrent"]').click(); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.locator('#source-filter [data-source="all"]').click();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.locator('#detail-tab-torrent').click();
  await page.locator('#torrent-files').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#file-tools').isVisible(), false);
  await page.locator('#torrent-files input').last().uncheck(); await page.locator('#detail-tab-general').click(); await page.locator('#torrent-order').check(); await page.locator('#detail-tab-speed').click(); await page.locator('#torrent-upload').fill('256');
  assert.equal(await page.locator('#torrent-upload').isVisible(), true); await screenshot('torrent-speed-limiter');
  await page.locator('#detail-tab-status').click(); await page.locator('#detail-tab-torrent').click();
  await page.locator('#torrent-form [type="submit"]').click();
  await eventually(() => preview.state().downloads[0].torrent.upload_limit_kb === 256);
  assert.equal(preview.state().downloads[0].torrent.files[1].selected, false);
  await page.locator('#detail-tab-trackers').click();
  await page.locator('#tracker-addresses').fill('udp://tracker.example.test:6969/announce'); await page.locator('#trackers-form [type="submit"]').click();
  await eventually(() => preview.state().downloads[0].torrent.trackers.length === 2);
  preview.delayNextOperation('torrent.action', 400);
  await page.locator('#tracker-addresses').fill('https://submitted.example.test/announce'); await page.locator('#trackers-form [type="submit"]').click();
  await page.locator('#tracker-addresses').fill('https://new-draft.example.test/announce');
  await eventually(async () => !(await page.locator('#trackers-form [type="submit"]').isDisabled()));
  assert.equal(await page.locator('#tracker-addresses').inputValue(), 'https://new-draft.example.test/announce');
  const whileSaving = discardPrompts;
  await page.locator('#close-details').click();
  await nav('settings'); assert.equal(discardPrompts, whileSaving + 1);
  await page.locator('#sidebar .side-back').click();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#detail-tab-torrent').click(); await page.locator('#torrent-files').waitFor({ state: 'visible' });
  check('an older save response cannot clear a newer tracker draft or its discard protection');
  await page.locator('#detail-tab-peers').click();
  assert.ok((await page.locator('#torrent-peers').textContent()).includes('192.0.2.5'));
  await page.locator('#detail-tab-torrent').click();
  await page.locator('#detail-tab-general').click(); await page.locator('[data-torrent-action="recheck"]').click();
  await eventually(() => preview.requests.some((r) => r.body?.op === 'torrent.action' && r.body?.action === 'recheck'));
  await page.locator('#detail-tab-torrent').click(); await screenshot('torrent-details-desktop');
  await page.locator('#detail-tab-trackers').click();
  await page.locator('#tracker-addresses').fill('https://draft.example.test/announce');
  await page.locator('#close-details').click();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#detail-tab-trackers').click();
  assert.equal(await page.locator('#tracker-addresses').inputValue(), 'https://draft.example.test/announce');
  const trackerDiscard = discardPrompts;
  await page.locator('#close-details').click();
  await nav('settings'); assert.equal(discardPrompts, trackerDiscard + 1);
  await page.locator('#sidebar .side-back').click();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#detail-tab-torrent').click();
  await page.locator('#detail-tab-trackers').click();
  assert.equal(await page.locator('#tracker-addresses').inputValue(), '');
  check('tracker drafts retain dirty protection on same-download reopening and clear after discard');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => [e.tagName, e.id, e.className, Math.round(e.getBoundingClientRect().right)]).slice(0, 15))));
  await screenshot('torrent-details-mobile');
  check('torrent files/order/upload, tracker additions, recheck and peer details work on desktop/mobile');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(preview.url + '?mode=torrent'); await loaded();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' }); await page.waitForTimeout(150);
  await page.locator('#detail-tab-torrent').click(); await page.locator('#torrent-files').waitFor({ state: 'visible' });
  const filesHeight = await page.locator('#details').evaluate((d) => d.getBoundingClientRect().height);
  await page.locator('#detail-tab-general').click(); await page.locator('#torrent-info').waitFor({ state: 'visible' });
  const general = await page.evaluate(() => {
    const dd = document.querySelector('#torrent-info dd');
    const info = document.querySelector('#torrent-info').getBoundingClientRect();
    const health = document.querySelector('#torrent-health').getBoundingClientRect();
    return { w: dd.getBoundingClientRect().width, h: dd.getBoundingClientRect().height, line: parseFloat(getComputedStyle(dd).lineHeight) || 18, infoBottom: info.bottom, healthTop: health.top, dialog: document.querySelector('#details').getBoundingClientRect().height };
  });
  assert.ok(general.w > 200, `hash dd width ${general.w}`);
  assert.ok(general.h <= general.line * 2 + 1, `hash dd height ${general.h} vs line ${general.line}`);
  assert.ok(general.healthTop >= general.infoBottom - 1 && general.healthTop <= general.infoBottom + 16, `hint directly below facts: ${JSON.stringify(general)}`);
  assert.ok(Math.abs(general.dialog - filesHeight) <= 1, `General dialog height ${general.dialog} vs Files ${filesHeight}`);
  await page.locator('#detail-tab-peers').click();
  const peers = await page.evaluate(() => {
    const panel = [...document.querySelectorAll('#win-lower .panel-content')].find((w) => !w.hidden);
    return { table: !!panel.querySelector('.table-wrap table.wtable'), heads: [...panel.querySelectorAll('.table-wrap table.wtable thead th')].map((th) => th.textContent.trim()), dialog: document.querySelector('#details').getBoundingClientRect().height };
  });
  assert.equal(peers.table, true, 'Peers uses the mock-up table');
  assert.deepEqual(peers.heads, ['Address', 'Client', 'Done', 'Down', 'Up']);
  await page.locator('#detail-tab-trackers').click();
  const trackers = await page.evaluate(() => {
    const panel = [...document.querySelectorAll('#win-lower .panel-content')].find((w) => !w.hidden);
    return { table: !!panel.querySelector('.table-wrap table.wtable'), heads: [...panel.querySelectorAll('.table-wrap table.wtable thead th')].map((th) => th.textContent.trim()), dialog: document.querySelector('#details').getBoundingClientRect().height, form: !!panel.querySelector('#trackers-form') };
  });
  assert.equal(trackers.table, true, 'Trackers uses the mock-up table');
  assert.deepEqual(trackers.heads, ['Tracker', 'Status', 'Peers']);
  assert.equal(trackers.form, true);
  assert.ok(Math.abs(trackers.dialog - peers.dialog) <= 1, `Trackers dialog height ${trackers.dialog} vs Peers ${peers.dialog}`);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('torrent General, Peers and Trackers panels match the mock-up layout and heights');
  await page.goto(preview.url); await loaded();
  await page.locator('#btn-add').click(); await page.locator('#add-text').fill('https://downloads.example.test/web-draft.zip');
  assert.equal(await page.locator('#torrent-file').isVisible(), false);
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  await page.locator('#btn-add').click(); assert.equal(await page.locator('#add-text').inputValue(), 'https://downloads.example.test/web-draft.zip');
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789');
  await screenshot('add-magnet-dialog');
  await page.locator('#add-form [type="submit"]').click();
  await eventually(() => preview.state().downloads.length === 6);
  assert.ok(preview.requests.filter((r) => r.method === 'POST' && r.body?.op === 'download.add').at(-1).body.url.startsWith('magnet:'));
  await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('Web and Torrent add tabs preserve separate address drafts and submit magnets');
  await page.locator('#search').fill('sample-project');
  await page.locator('#btn-list').click(); await menuItem('Delete completed').click();
  await page.locator('#remove-dialog').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#remove-files').isVisible(), false);
  await page.mouse.click(2, 2); await page.locator('#remove-dialog').waitFor({ state: 'hidden' });
  assert.equal(preview.state().downloads.length, 6);
  await page.locator('#btn-list').click(); await menuItem('Delete completed').click();
  await page.locator('#remove-dialog').waitFor({ state: 'visible' });
  await page.locator('#remove-dialog [value="remove"]').click();
  await eventually(() => preview.state().downloads.length === 5);
  const removal = preview.requests.filter((r) => r.path.endsWith('/actions')).at(-1).body;
  assert.deepEqual(removal, { action: 'remove', ids: [3] });
  check('Delete completed removes all completed list entries, keeps files, ignores list filters and cancels on backdrop');
  for (const outcome of ['error', 'success']) {
    await page.goto(preview.url + '?mode=torrent-add-' + outcome); await loaded();
    await page.locator('#btn-add').click();
    await page.locator('#torrent-file').setInputFiles({ name: 'fixture.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
    await page.locator('#add-form [type="submit"]').click(); await page.locator('#add-panel').waitFor({ state: 'hidden' });
    await eventually(async () => (await page.locator('#addition-results').textContent()).includes(outcome === 'error' ? 'metadata could not be read' : 'Torrent added to the download list'));
    if (outcome === 'error') { assert.equal(preview.state().downloads.length, 5); await screenshot('torrent-admission-error'); }
  }
  check('accepted torrent uploads close the dialog and report asynchronous destination errors or confirmed success');
  const admissionRequestsBeforeBypass = preview.requests.filter((r) => r.body?.op === 'torrent.add.status').length;
  await page.goto(preview.url + '?mode=torrent-add-bypass'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789');
  await page.locator('#add-form [type="submit"]').click(); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  assert.ok((await page.locator('#addition-results').textContent()).includes('Sign in as the owner'));
  assert.equal(preview.requests.filter((r) => r.body?.op === 'torrent.add.status').length, admissionRequestsBeforeBypass);
  await screenshot('torrent-admission-bypass');
  check('bypass submissions explain that owner sign-in is needed for admission results');
  await page.goto(preview.url + '?mode=torrent-add-conflict'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'reuse.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-form [type="submit"]').click(); await page.locator('#reuse-dialog').waitFor({ state: 'visible' });
  assert.equal(preview.state().downloads.length, 5);
  await screenshot('torrent-reuse-confirmation');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await screenshot('torrent-reuse-mobile'); await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#reuse-form [type="submit"]').click();
  assert.equal(preview.requests.some((r) => r.body?.op === 'torrent.add.confirm'), false);
  await page.mouse.click(2, 2); await page.locator('#reuse-dialog').waitFor({ state: 'hidden' });
  assert.equal(preview.state().downloads.length, 5);
  await page.locator('#addition-results button').filter({ hasText: 'Review existing files' }).click();
  await page.locator('#reuse-approved').check(); await page.locator('#reuse-form [type="submit"]').click();
  await eventually(() => preview.state().downloads.length === 6);
  await page.locator('#reuse-dialog').waitFor({ state: 'hidden' });
  assert.equal(preview.requests.filter((r) => r.body?.op === 'torrent.add.confirm').length, 1);
  check('torrent file reuse requires explicit checked consent; backdrop dismissal writes nothing');
  await page.goto(preview.url + '?mode=torrent-add-conflict'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789'); await page.locator('#add-form [type="submit"]').click();
  await page.locator('#reuse-dialog').waitFor({ state: 'visible' }); await page.locator('#reuse-cancel').click();
  await eventually(async () => (await page.locator('#addition-results').textContent()).includes('left unchanged'));
  assert.equal(preview.state().downloads.length, 5);
  check('explicitly declining existing torrent files cancels admission without creating a download');
  await page.goto(preview.url + '?mode=torrent-add-expired'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789'); await page.locator('#add-form [type="submit"]').click();
  await page.locator('#reuse-dialog').waitFor({ state: 'visible' }); await page.locator('#reuse-approved').check(); await page.locator('#reuse-form [type="submit"]').click();
  await page.locator('#reuse-dialog').waitFor({ state: 'hidden' });
  assert.ok((await page.locator('#addition-results').textContent()).includes('no longer available'));
  await page.locator('#clear-addition-results').click(); assert.equal(await page.locator('#addition-status').isVisible(), false);
  check('expired file-reuse approvals become dismissible errors instead of stuck confirmations');
  await page.goto(preview.url); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789');
  assert.ok((await page.locator('#add-magnet-note').textContent()).includes('file list from peers'));
  await page.locator('#add-text').fill('');
  await page.locator('#torrent-file').setInputFiles({ name: 'fixture.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-torrent-files').waitFor({ state: 'visible' });
  const boxes = page.locator('#add-torrent-files input[type="checkbox"]');
  assert.equal(await boxes.count(), 3);
  assert.deepEqual(await Promise.all([0, 1, 2].map((i) => boxes.nth(i).isChecked())), [true, false, true]);
  assert.match(await page.locator('#add-sel-summary').textContent(), /2 of 3 files selected/);
  await boxes.nth(0).uncheck();
  assert.match(await page.locator('#add-sel-summary').textContent(), /1 of 3 files selected/);
  await page.evaluate(() => W.syncAdd());
  assert.equal(await boxes.nth(0).isChecked(), false, 'snapshot rerender keeps checks');
  assert.equal(await boxes.nth(2).isChecked(), true);
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  await page.locator('#btn-add').click();
  assert.equal(await page.locator('#add-torrent-files input').nth(0).isChecked(), false, 'reopen keeps checks');
  await page.locator('#add-select-all').click();
  assert.equal(await page.locator('#add-torrent-files input:checked').count(), 3);
  await page.locator('#add-select-none').click();
  assert.equal(await page.locator('#add-torrent-files input:checked').count(), 0);
  assert.equal(await page.locator('#add-submit').isDisabled(), true);
  await page.locator('#add-torrent-files input[data-file-index="0"]').check();
  await page.locator('#add-torrent-files input[data-file-index="2"]').check();
  await screenshot('add-torrent-checklist');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  const addRect = await page.locator('#add-torrent-files').boundingBox();
  assert.ok(addRect.x >= 0 && addRect.x + addRect.width <= 391, `checklist within phone viewport: ${JSON.stringify(addRect)}`);
  await screenshot('add-torrent-checklist-phone');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.locator('#add-form [type="submit"]').click();
  await page.locator('#add-panel').waitFor({ state: 'hidden' });
  const torrentUpload = preview.requests.filter((r) => r.path === '/api/v1/torrent').at(-1);
  assert.equal(torrentUpload.query.files, '0,2');
  check('Add torrent shows an inspected file checklist, Select all/none, preserves checks across snapshots and reopen, and fits a phone');
  await page.goto(preview.url + '?mode=torrent-inspect-error'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'broken.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await eventually(async () => (await page.locator('#add-panel').textContent()).includes('This is not a torrent file.'));
  assert.equal(await page.locator('#add-submit').isDisabled(), true);
  assert.equal(await page.locator('#add-torrent-files').count(), 0);
  check('a torrent that fails inspection says so and cannot be added');
  // Checklist DOM, focus, scroll and ticks survive snapshots; one click stays fast with 5000 rows.
  await page.goto(preview.url + '?mode=torrent-many'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'many.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-torrent-files').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#add-torrent-files input').count(), 300);
  await page.evaluate(() => {
    const box = document.querySelector('#add-torrent-files');
    box.scrollTop = 1200;
    window.__manyBox = box; window.__manyScroll = box.scrollTop;
    const a = box.querySelector('input[data-file-index="120"]'), b = box.querySelector('input[data-file-index="121"]');
    a.click(); b.click(); a.focus({ preventScroll: true });
  });
  await page.evaluate(async () => {
    const snap = await (await fetch('api/v1/downloads')).json();
    for (let i = 0; i < 5; i++) W.applySnapshot(snap, { structure: true });
  });
  const manyState = await page.evaluate(() => {
    const box = document.querySelector('#add-torrent-files');
    return {
      same: box === window.__manyBox, scroll: box.scrollTop, saved: window.__manyScroll,
      active: document.activeElement && document.activeElement.dataset.fileIndex,
      a: box.querySelector('input[data-file-index="120"]').checked, b: box.querySelector('input[data-file-index="121"]').checked,
      total: box.querySelectorAll('input').length
    };
  });
  assert.equal(manyState.same, true, 'snapshot keeps the checklist node');
  assert.equal(manyState.scroll, manyState.saved, 'snapshot keeps checklist scroll');
  assert.equal(manyState.active, '120', 'snapshot keeps checkbox focus');
  assert.equal(manyState.a, false); assert.equal(manyState.b, false); assert.equal(manyState.total, 300);
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('snapshots keep the 300-file checklist node, focus, scroll and ticks');
  await page.goto(preview.url + '?mode=torrent-huge'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'huge.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-torrent-files').waitFor({ state: 'visible', timeout: 20000 });
  assert.equal(await page.locator('#add-torrent-files input').count(), 5000);
  const clickTimes = await page.evaluate(() => {
    const cb = document.querySelector('#add-torrent-files input[data-file-index="2500"]');
    const out = [];
    for (let i = 0; i < 7; i++) { const t = performance.now(); cb.click(); out.push(performance.now() - t); }
    return out.sort((a, b) => a - b);
  });
  assert.ok(clickTimes[3] < 16, `median click is ${clickTimes[3].toFixed(2)} ms`);
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('a 5000-file checklist click updates in under 16 ms median');
  // A failed inspection other than not-a-torrent still lets the owner add with server defaults.
  await page.goto(preview.url); await loaded();
  let inspectMode = 'network';
  await page.route('**/api/v1/torrent/inspect', (route) => {
    if (inspectMode === 'network') return route.abort('failed');
    if (inspectMode === 'busy') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'busy', code: 'busy' }) });
    return route.continue();
  });
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'retry.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await eventually(async () => (await page.locator('#add-panel').textContent()).includes('Try again'));
  assert.equal(await page.locator('#add-submit').isEnabled(), true);
  inspectMode = 'busy'; await page.locator('#add-inspect-retry').click();
  await eventually(async () => (await page.locator('#add-panel').textContent()).includes('busy'));
  assert.equal(await page.locator('#add-submit').isEnabled(), true);
  inspectMode = 'ok'; await page.locator('#add-inspect-retry').click();
  await page.locator('#add-torrent-files').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#add-inspect-retry').count(), 0);
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  inspectMode = 'network'; await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'retry.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await eventually(async () => (await page.locator('#add-panel').textContent()).includes('Try again'));
  await page.locator('#add-submit').click(); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  assert.equal('files' in preview.requests.filter((r) => r.path === '/api/v1/torrent').at(-1).query, false, 'failed inspection adds without files');
  await page.unroute('**/api/v1/torrent/inspect');
  check('failed inspection (network or busy) offers Try again and still allows adding without files; not-a-torrent stays disabled');
  // Folder indentation and duplicate handling from the inspect answer.
  await page.goto(preview.url + '?mode=torrent-inspect-duplicate'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'duplicate.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await eventually(async () => (await page.locator('#add-panel').textContent()).includes('This torrent is already in the list'));
  assert.equal(await page.locator('#add-submit').isDisabled(), true);
  const openDownload = page.locator('#add-panel button').filter({ hasText: 'Open download' });
  assert.equal(await openDownload.count(), 1);
  await openDownload.click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.locator('#add-panel').waitFor({ state: 'hidden' });
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('a duplicate inspect answer disables adding and opens the existing download');
  // All files ticked when the server defaults were all ticked: no files query.
  await page.goto(preview.url + '?mode=torrent-inspect-all'); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'all.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-torrent-files').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#add-torrent-files input:checked').count(), 3);
  await page.locator('#add-submit').click(); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  assert.equal('files' in preview.requests.filter((r) => r.path === '/api/v1/torrent').at(-1).query, false, 'all defaults ticked omits files');
  check('an unchanged all-files selection omits the files query round trip');
  await page.goto(preview.url); await loaded();
  await page.locator('#btn-add').click();
  await page.locator('#torrent-file').setInputFiles({ name: 'nested.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  await page.locator('#add-torrent-files').waitFor({ state: 'visible' });
  const pads = await page.locator('#add-torrent-files label').evaluateAll((els) => els.map((e) => getComputedStyle(e).paddingInlineStart));
  assert.deepEqual(pads, ['8px', '8px', '28px'], 'folder nesting is indented like the mock-up');
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('torrent checklist folders are indented like the mock-up');
  await page.goto(preview.url); await loaded();
  await page.locator('#btn-add').click(); await page.locator('#add-text').fill('https://downloads.example.test/debian.iso'); await page.locator('#add-form [type="submit"]').click();
  await page.locator('#duplicate-dialog').waitFor({ state: 'visible' }); await screenshot('duplicate-link-confirmation');
  await page.locator('#duplicate-dialog [value="existing"]').click(); await page.locator('#details').waitFor({ state: 'visible' });
  assert.equal(preview.state().downloads.length, 5);
  await page.locator('#close-details').click();
  await page.locator('#btn-add').click(); await page.locator('#add-text').fill('https://downloads.example.test/debian.iso'); await page.locator('#add-form [type="submit"]').click();
  await page.locator('#duplicate-dialog [value="new"]').click(); await eventually(() => preview.state().downloads.length === 6);
  assert.equal(preview.requests.filter((r) => r.body?.op === 'download.add').at(-1).body.duplicate_choice, 'new');
  check('duplicate Web links offer existing-entry inspection or a separate numbered copy');

  /* ---------- Stage 4 UI regression checks ---------- */
  await page.goto(preview.url); await loaded();
  assert.equal(await page.locator('#demo-note').count(), 0);
  assert.equal(await page.locator('#btn-mock').count(), 0);
  assert.equal(await page.locator('#btn-tools').isVisible(), false);
  check('no demonstration note, mock-up button or inert tools survive in the shipped workspace');

  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('#btn-account').click(); await menuItem('Theme').click(); await menuItem('System').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.locator('#btn-account').click(); await menuItem('Theme').click(); await menuItem('Light').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.locator('#btn-account').click(); await menuItem('Theme').click(); await menuItem('Dark').click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#btn-account').click(); await menuItem('Theme').click(); await menuItem('Light').click();
  check('desktop theme menu switches between system, light and dark');

  const names = async () => page.locator('#tbody tr .filename').allTextContents();
  await page.locator('.th-sort[data-col="name"]').click();
  assert.equal((await names())[0].startsWith('sample-backup'), true);
  await page.locator('.th-sort[data-col="name"]').click();
  assert.equal((await names())[0].startsWith('sample-recording'), true);
  await page.locator('#btn-columns').click(); await page.locator('dialog.menu .mi').filter({ hasText: 'Category' }).click();
  assert.equal(await page.locator('#thead th.c-category').isVisible(), true);
  assert.equal(await rowFor('sample-project-assets').locator('td.c-category').textContent(), 'Compressed');
  await page.locator('#btn-columns').click(); await page.locator('dialog.menu .mi').filter({ hasText: 'Category' }).click();
  assert.equal(await page.locator('#thead th.c-category').count(), 0);
  const handle = page.locator('#thead .resizer').first();
  const beforeWidth = Number(await handle.getAttribute('aria-valuenow'));
  await handle.focus(); await page.keyboard.press('ArrowRight');
  assert.equal(Number(await handle.getAttribute('aria-valuenow')), beforeWidth + 8);
  check('sorting, optional columns and keyboard column resizing update the dense grid');

  await rowFor('sample-debian').click({ button: 'right' });
  await page.locator('dialog.menu').waitFor({ state: 'visible' });
  assert.equal(await page.locator('dialog.menu .mi').filter({ hasText: 'Open' }).count(), 1);
  assert.equal(await page.locator('dialog.menu .mi').filter({ hasText: 'Remove' }).count(), 1);
  await page.locator('dialog.menu .mi').filter({ hasText: 'Pause' }).click();
  await eventually(() => preview.state().downloads.find((d) => d.id === 1).status === 'Stopped');
  await rowFor('sample-debian').locator('.q-more').click();
  assert.equal(await page.locator('dialog.menu .mi').filter({ hasText: 'Resume' }).count(), 1);
  await page.keyboard.press('Escape');
  check('right-click and the more button open the same real download actions');

  await page.locator('#tbody tr').first().locator('tr, td.c-name').first().click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape'); await page.locator('#details').waitFor({ state: 'hidden' });
  await page.locator('#view-title').click();
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'search');
  await page.keyboard.type('documentation'); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.keyboard.press('Escape'); assert.equal(await page.locator('#search').inputValue(), '');
  const firstRow = page.locator('#tbody tr').first();
  await firstRow.focus(); await page.keyboard.press(' ');
  assert.equal(await firstRow.getAttribute('aria-selected'), 'true');
  assert.equal(await page.locator('#selbar').isVisible(), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#selbar').isVisible(), false);
  check('keyboard shortcuts focus search, select rows, open and close the download window');

  await page.locator('#btn-settings').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
  await page.locator('#set-search').fill('Maximum connections');
  await page.locator('#set-wrap .results button').first().waitFor({ state: 'visible' });
  assert.ok((await page.locator('#set-wrap .results').textContent()).includes('Maximum connections per download'));
  await page.locator('#set-wrap .results button').first().click();
  await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-setting')), 'max_connections');
  await page.locator('#set-search').fill('session inactivity');
  await page.locator('#set-wrap .results button').first().click();
  await page.locator('#session-timeout').waitFor({ state: 'visible' });
  check('settings search finds real fields and navigates to the matching section');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(preview.url); await loaded();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.equal(await page.locator('#bottombar').isVisible(), true);
  await page.locator('#pb-view').click();
  assert.equal(await page.locator('#app').evaluate((n) => n.classList.contains('drawer-open')), true);
  await page.locator('#sidebar .side-item').first().waitFor({ state: 'visible' });
  await page.locator('#sidebar .drawer-close button').click();
  assert.equal(await page.locator('#app').evaluate((n) => n.classList.contains('drawer-open')), false);
  await page.locator('#pb-search').click();
  await page.locator('#search').fill('documentation'); assert.equal(await page.locator('#tbody tr').count(), 1);
  await page.locator('#search').fill(''); await page.keyboard.press('Escape');
  await page.locator('#btn-list').click(); await menuItem('Select').click();
  await page.locator('#tbody tr').first().locator('td.c-name').click();
  await page.locator('#selbar').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#bottombar [data-k="remove"]').isVisible(), true);
  await page.locator('#selbar .sel-clear').click();
  await page.locator('#bottombar [data-k="add"]').click(); await page.locator('#add-panel').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  await page.locator('#bottombar [data-k="settings"]').click(); await page.locator('#view-settings').waitFor({ state: 'visible' });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await screenshot('phone-settings');
  check('phone drawer, card list, selection bar and bottom actions work without sideways overflow');
  await page.setViewportSize({ width: 1440, height: 1000 });

  const liveRoutes = [];
  const liveClientMessages = [];
  let liveAutoFull = false;
  let liveFullSent = 0;
  const fullSnapshot = () => {
    const st = preview.state();
    const downloads = st.downloads.map((d) => ({ ...d, source: d.torrent || d.url.startsWith('magnet:') ? 'torrent' : 'web' }));
    return { type: 'full', downloads, categories: st.categories, queues: st.queues, speed: downloads.reduce((n, d) => n + d.speed, 0), free: 328000000000 };
  };
  const fixtureDetails = (id, path) => {
    const d = preview.state().downloads.find((x) => x.id === id);
    const segments = d.size && d.status === 'Downloading' && !d.torrent ? Array.from({ length: 6 }, (_, index) => {
      const start = Math.floor(d.size * index / 6), end = Math.floor(d.size * (index + 1) / 6);
      return { start, end, cursor: start + Math.floor((end - start) * d.downloaded / d.size) };
    }) : [];
    return { ...d, path, resumable: true, plain_file: !d.torrent, relative_folder: d.relative_folder || '', moving: false,
      expected_checksum: d.expected_checksum || '', checksum_result: d.checksum_result || null, limit_kb: d.limit_kb || 0,
      description: d.description || '', segments,
      connections: segments.map((s, index) => ({ id: index + 1, downloaded: s.cursor - s.start, speed: Math.floor(d.speed / 6), status: 'Receiving data...' })),
      log: [[1794182400, 'Synthetic fixture: transfer started.']] };
  };
  await page.routeWebSocket(/\/api\/v1\/live$/, (ws) => {
    liveRoutes.push(ws);
    ws.onMessage((raw) => {
      let message; try { message = JSON.parse(raw); } catch { return; }
      liveClientMessages.push({ ws, message });
      if (!liveAutoFull) return;
      if (message.type === 'visible' && message.value) { liveFullSent++; ws.send(JSON.stringify(fullSnapshot())); }
    });
  });
  const listRequests = () => preview.requests.filter((r) => r.path === '/api/v1/downloads' && r.method === 'GET').length;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  liveAutoFull = true;
  await page.goto(preview.url); await loaded();
  await eventually(() => liveFullSent > 0);
  await sleep(200);
  const listBeforeLive = listRequests();
  const live = liveRoutes.at(-1);
  live.send(JSON.stringify({ type: 'changes', set: [{ id: 1, downloaded: 3500000000 }] }));
  const liveRow = rowFor('sample-debian');
  await eventually(async () => (await liveRow.locator('.pct').textContent()) === '87%');
  await sleep(3000);
  assert.equal(listRequests(), listBeforeLive, 'live data needs no list request');
  check('live data updates a row with no list request for 3 s');
  await liveRow.focus();
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('#tbody tr')].find((r) => r.textContent.includes('sample-debian'));
    const name = row.querySelector('.filename .head');
    window.__liveRow = row; window.__liveName = row.querySelector('.filename'); window.__liveSelected = name.firstChild;
    const range = document.createRange(); range.setStart(window.__liveSelected, 0); range.setEnd(window.__liveSelected, 8);
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  });
  live.send(JSON.stringify({ type: 'changes', set: [{ id: 1, downloaded: 3600000000 }] }));
  await eventually(async () => (await liveRow.locator('.pct').textContent()) !== '87%');
  const kept = await page.evaluate(() => {
    const row = window.__liveRow; const selection = getSelection();
    return row.isConnected && [...document.querySelectorAll('#tbody tr')].includes(row)
      && document.activeElement === row && row.querySelector('.filename') === window.__liveName
      && selection.rangeCount === 1 && selection.anchorNode === window.__liveSelected
      && selection.toString() === window.__liveSelected.textContent.slice(0, 8);
  });
  assert.equal(kept, true, 'progress-only change keeps row element, focus and text selection');
  check('a progress-only change keeps the row element, its focus and the text selection');
  const watchesFor = (id) => liveClientMessages.filter(({ message }) => message.type === 'watch' && message.id === id).length;
  const detailRequests = () => preview.requests.filter((r) => r.body?.op === 'details').length;
  await liveRow.locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(() => watchesFor(1) === 1);
  await page.locator('#detail-tab-properties').click();
  const descriptionField = page.locator('#detail-description');
  await descriptionField.fill('live dirty description');
  const detailsBeforeLive = detailRequests();
  liveRoutes.at(-1).send(JSON.stringify({ type: 'details', id: 1, details: fixtureDetails(1, '/downloads/live-sample.bin') }));
  await eventually(async () => (await page.locator('#detail-destination').textContent()) === 'Destination: /downloads/live-sample.bin');
  assert.equal(detailRequests(), detailsBeforeLive, 'live details use no HTTP');
  assert.equal(await descriptionField.inputValue(), 'live dirty description', 'dirty description survives live details');
  await page.locator('#close-details').click();
  await page.locator('#details').waitFor({ state: 'hidden' });
  await liveRow.locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(() => watchesFor(1) === 2);
  await page.locator('#detail-tab-properties').click();
  liveRoutes.at(-1).send(JSON.stringify({ type: 'details', id: 1, details: fixtureDetails(1, '/downloads/live-reopened.bin') }));
  await eventually(async () => (await page.locator('#detail-destination').textContent()) === 'Destination: /downloads/live-reopened.bin');
  await page.locator('#close-details').click();
  await page.locator('#details').waitFor({ state: 'hidden' });
  check('live details update an open download without HTTP and a reopened download watches again');
  liveAutoFull = false;
  const routesBeforeClose = liveRoutes.length;
  const listBeforeClose = listRequests();
  liveRoutes.at(-1).close();
  const closeStarted = Date.now();
  while (listRequests() === listBeforeClose && Date.now() - closeStarted < 3000) await sleep(50);
  assert.ok(listRequests() > listBeforeClose, 'polling returns within 3 s');
  check('closing the socket brings polling back within 3 s');
  const reconnectStarted = Date.now();
  while (liveRoutes.length <= routesBeforeClose && Date.now() - reconnectStarted < 3000) await sleep(50);
  assert.ok(liveRoutes.length > routesBeforeClose, 'socket reconnects');
  liveRoutes.at(-1).send(JSON.stringify(fullSnapshot()));
  await sleep(300);
  const listAfterReconnect = listRequests();
  await sleep(2200);
  assert.equal(listRequests(), listAfterReconnect, 'polling stops after reconnecting');
  check('reconnecting stops polling');
  preview.state().authenticated = false;
  liveRoutes.at(-1).close({ code: 4401, reason: 'login-required' });
  await page.locator('#login-panel').waitFor({ state: 'visible' });
  check('4401 signs out when the API says login-required');

  /* ---------- Review round 1: bug regression checks ---------- */
  liveAutoFull = true;
  const openLive = async (path = '') => {
    const before = liveFullSent;
    await page.goto(preview.url + path); await loaded();
    await eventually(() => liveFullSent > before);
    await sleep(120);
    return liveRoutes.at(-1);
  };

  // A1: connection map shows each segment as a start mark and a fill of only the received part.
  let liveSocket = await openLive();
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => await page.locator('#detail-connections tr').count() === 6);
  const mapStats = await page.evaluate(() => {
    const map = document.getElementById('detail-segments');
    const fills = [...map.querySelectorAll('.seg-fill')];
    const marks = [...map.querySelectorAll('.seg-mark')];
    const width = map.clientWidth || 1;
    const probe = document.createElement('span');
    probe.style.color = 'var(--segment-start)'; document.body.appendChild(probe);
    const expectedColor = getComputedStyle(probe).color; probe.remove();
    const markHits = marks.map((node) => {
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return { onTop: hit === node, colour: getComputedStyle(node).backgroundColor === expectedColor, colourValue: getComputedStyle(node).backgroundColor, expectedColor };
    });
    return {
      fills: fills.length, marks: marks.length,
      cover: fills.reduce((sum, node) => sum + node.getBoundingClientRect().width, 0) / width * 100,
      starts: marks.map((node) => parseFloat(node.style.insetInlineStart || 'NaN')),
      markHits
    };
  });
  assert.equal(mapStats.fills, 6, 'six segment fills');
  assert.equal(mapStats.marks, 6, 'six segment start marks');
  assert.ok(Math.abs(mapStats.cover - 59.5) < 2.5, `fills cover about 59% (got ${mapStats.cover.toFixed(1)}%)`);
  assert.deepEqual(mapStats.starts.map((v) => Math.round(v)), [0, 17, 33, 50, 67, 83]);
  assert.equal(mapStats.markHits.every((h) => h.onTop), true, 'every start mark is on top and not covered by its fill');
  assert.equal(mapStats.markHits.every((h) => h.colour), true, `every start mark paints --segment-start (${mapStats.markHits[0].colourValue} vs ${mapStats.markHits[0].expectedColor})`);
  await page.locator('#close-details').click();
  await page.locator('#details').waitFor({ state: 'hidden' });
  check('A1 connection map draws six start marks and fills that cover only the received 59%');

  // A2: live snapshots do not rebuild the settings sidebar or steal its focus.
  liveSocket = await openLive();
  await page.locator('#btn-settings').click();
  await page.locator('#settings-form').waitFor({ state: 'visible' });
  await page.locator('#sidebar [data-section="queues"]').click();
  await page.locator('#new-queue').waitFor({ state: 'visible' });
  await page.evaluate(() => { const b = document.querySelector('#sidebar [data-section="queues"]'); b.focus(); window.__a2Button = b; });
  for (let i = 0; i < 5; i++) {
    liveSocket.send(JSON.stringify({ type: 'changes', set: [{ id: 1, downloaded: 2380000000 + i * 1000 }] }));
    await sleep(50);
  }
  await sleep(150);
  const a2Kept = await page.evaluate(() => window.__a2Button.isConnected && document.activeElement === window.__a2Button);
  assert.equal(a2Kept, true, 'settings sidebar button keeps focus across live changes');
  check('A2 live snapshots leave the focused settings sidebar node in place');

  // A3: partial live updates only map what changed and stay under 8 ms median with 3000 rows.
  liveSocket = await openLive();
  const bulk = Array.from({ length: 3000 }, (_, i) => ({ id: i + 1, file: 'sample-' + i + '.bin', url: 'https://downloads.example.test/' + i, status: 'Downloading', size: 1000000000, downloaded: 1000000, speed: 1024, category: 'General', source: 'web' }));
  liveSocket.send(JSON.stringify({ type: 'full', downloads: bulk, categories: [], queues: [], speed: 1024, free: 1000000000 }));
  await eventually(async () => await page.locator('#tbody tr').count() === 3000);
  await page.evaluate(() => {
    window.__a3Times = [];
    window.__a3Orig = window.WM.applySnapshot;
    window.WM.applySnapshot = function (...args) {
      const started = performance.now();
      const result = window.__a3Orig.apply(this, args);
      window.__a3Times.push(performance.now() - started);
      return result;
    };
  });
  for (let i = 0; i < 20; i++) {
    liveSocket.send(JSON.stringify({ type: 'changes', set: [{ id: (i % 3000) + 1, downloaded: 1000000 + (i + 1) * 2000 }] }));
    await sleep(40);
  }
  await sleep(200);
  const a3Times = await page.evaluate(() => { const t = window.__a3Times; window.WM.applySnapshot = window.__a3Orig; return t; });
  assert.equal(a3Times.length, 20, 'twenty live handlers measured');
  const a3Sorted = a3Times.slice().sort((a, b) => a - b);
  const a3Median = a3Sorted[Math.floor(a3Sorted.length / 2)], a3Worst = Math.max(...a3Times);
  console.log(`A3 3000 rows, 20 progress changes: median ${a3Median.toFixed(2)} ms, worst ${a3Worst.toFixed(2)} ms`);
  assert.ok(a3Median < 8, `median live snapshot handler under 8 ms (got ${a3Median.toFixed(2)} ms)`);
  check('A3 a 3000-row progress change maps only changed items and stays under 8 ms median');

  // A4: activity log rows update in place so selected log text survives live details.
  liveSocket = await openLive();
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.locator('#detail-tab-activity').click();
  await page.locator('#detail-log li span').first().waitFor({ state: 'visible' });
  await page.evaluate(() => {
    const span = document.querySelector('#detail-log li span');
    window.__a4Node = span.firstChild;
    window.__a4Text = span.textContent;
    const range = document.createRange();
    range.setStart(span.firstChild, 0);
    range.setEnd(span.firstChild, Math.min(12, span.textContent.length));
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
  });
  for (let i = 0; i < 3; i++) {
    liveSocket.send(JSON.stringify({ type: 'details', id: 1, details: fixtureDetails(1, '/downloads/live-log-' + i + '.bin') }));
    await sleep(150);
  }
  const a4Kept = await page.evaluate(() => {
    const selection = getSelection();
    const span = document.querySelector('#detail-log li span');
    return !!span && span.firstChild === window.__a4Node && window.__a4Node.isConnected
      && selection.rangeCount === 1 && selection.anchorNode === window.__a4Node
      && selection.toString() === window.__a4Text.slice(0, 12);
  });
  assert.equal(a4Kept, true, 'activity log text selection survives live details');
  await page.locator('#close-details').click();
  await page.locator('#details').waitFor({ state: 'hidden' });
  check('A4 activity log rows update in place and keep their text selection');

  // A6: a Complete download is always 100%, even when the stored byte count is one short.
  liveSocket = await openLive();
  const completed = preview.state().downloads.find((d) => d.id === 3);
  completed.downloaded = completed.size - 1;
  liveSocket.send(JSON.stringify(fullSnapshot()));
  await eventually(async () => (await rowFor('sample-documentation').locator('.pct').textContent()) === '100%');
  const phoneMeta = await rowFor('sample-documentation').locator('.phone-meta').textContent();
  assert.ok(phoneMeta.includes('100%'), `phone card shows 100% (got ${phoneMeta})`);
  check('A6 a finished download reads 100% in the list and on the phone card');

  // A5: settings drafts ask before leaving and sign out, and are cleared by leaving and signedOut().
  liveSocket = await openLive();
  await page.locator('#btn-settings').click();
  await page.locator('#sidebar [data-section="connection"]').click();
  await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
  await page.locator('[data-setting="max_connections"]').fill('9');
  assert.ok(await page.evaluate(() => Object.keys(window.settingsDraft).length) > 0, 'settings draft recorded');
  const beforeLeave = discardPrompts;
  await page.locator('#sidebar .side-back').click();
  await page.locator('#view-list').waitFor({ state: 'visible' });
  assert.equal(discardPrompts, beforeLeave + 1, 'leaving settings with a draft asks first');
  assert.equal(await page.evaluate(() => Object.keys(window.settingsDraft).length), 0, 'leaving discards the settings draft');
  await page.locator('#btn-settings').click();
  await page.locator('#sidebar [data-section="connection"]').click();
  await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
  await page.locator('[data-setting="max_connections"]').fill('10');
  const beforeLogout = discardPrompts;
  await page.locator('#btn-account').click(); await menuItem('Sign out').click();
  await page.locator('#login-panel').waitFor({ state: 'visible' });
  assert.equal(discardPrompts, beforeLogout + 1, 'signing out with a settings draft asks first');
  assert.equal(await page.evaluate(() => Object.keys(window.settingsDraft || {}).length), 0, 'signedOut clears the settings draft');
  check('A5 settings drafts prompt before leaving or signing out and are cleared afterwards');

  /* ---------- Review round 1: reference-matching checks ---------- */
  liveAutoFull = true;
  await openLive();
  const formats = await page.evaluate(() => ({
    kb: WM.fmtSize(20 * 1024), gb: WM.fmtSize(4 * 1024 * 1024 * 1024), mb: WM.fmtSize(4.1 * 1024 * 1024),
    speed: WM.fmtSpeed(12.2 * 1024 * 1024), date: WM.fmtDate(new Date(2026, 11, 29, 12, 0).getTime()),
    empty: WM.fmtSpeed(0), eta: WM.fmtEta(null)
  }));
  assert.deepEqual(formats, { kb: '20 KB', gb: '4.00 GB', mb: '4.1 MB', speed: '12.2 MB/s', date: '29 Dec', empty: '—', eta: '—' });
  assert.equal(await page.locator('#free-space').textContent(), '305 GB free');
  assert.equal(await rowFor('sample-debian').locator('.ft-disc').count(), 1);
  assert.match(await rowFor('sample-debian').locator('.c-speed').textContent(), /^12\.2 MB\/s$/);
  assert.equal(await rowFor('sample-project-assets').locator('.c-speed').textContent(), '—');
  check('B1/B2 disc tiles and mock-up size, speed, date and free-space formats are exact');

  await page.goto(preview.url + '?mode=torrent'); await loaded();
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => /Peers\s*1(?!\d)/.test(await page.locator('#detail-info').textContent())); // 0 until the details arrive
  const torrentFacts = await page.locator('#detail-info').evaluate((dl) => {
    const names = [...dl.querySelectorAll('dt')].filter((dt) => !dt.hidden).map((dt) => dt.textContent);
    const values = [...dl.querySelectorAll('dd')].filter((dd) => !dd.hidden).map((dd) => dd.textContent);
    return Object.fromEntries(names.map((n, i) => [n, values[i]]));
  });
  assert.equal(torrentFacts.Server, undefined);
  assert.equal(torrentFacts.Peers, '1');
  assert.match(torrentFacts.Ratio, /^\d+\.\d{2}$/);
  await page.locator('#detail-tab-torrent').click();
  await page.locator('#torrent-files').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#torrent-files th').allTextContents().then((v) => v.some((x) => /priority/i.test(x))), false);
  const fileDone = await page.locator('#torrent-files tbody td:last-child').allTextContents();
  assert.ok(fileDone.includes('100%') && fileDone.includes('12.5%'), `torrent percentages trim .0 (${fileDone.join(', ')})`);
  assert.equal(fileDone.some((t) => /\.0%$/.test(t)), false);
  const folderBox = page.locator('#torrent-files tbody tr').first().locator('input[type="checkbox"]');
  assert.equal(await folderBox.isChecked(), true);
  assert.equal(await page.locator('#torrent-form button[type="submit"]').first().isDisabled(), true);
  await page.locator('#torrent-files input[data-file-index]').last().uncheck();
  assert.equal(await folderBox.evaluate((n) => n.indeterminate), true);
  assert.equal(await page.locator('#torrent-form button[type="submit"]').first().isEnabled(), true);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('B4 torrent facts, folder tree checkbox states and disabled-until-changed save work');

  await page.goto(preview.url); await loaded();
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#detail-tab-files').click(); await page.locator('#file-tools').waitFor({ state: 'visible' });
  const toolLabels = await page.locator('#file-tools .tool-buttons button').allTextContents();
  assert.deepEqual(toolLabels, ['Move or rename', 'Replace link', 'Verify checksum', 'Remove']);
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  await page.locator('#move-name').waitFor({ state: 'visible' });
  await page.locator('#file-tools .tool-view button').filter({ hasText: 'Back' }).click();
  assert.equal(await page.locator('#file-tools .tool-buttons').isVisible(), true);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  await rowFor('sample-documentation').locator('.filename').click();
  await page.locator('#detail-tab-files').click(); await page.locator('#file-tools').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#detail-toggle').isVisible(), false);
  assert.equal((await page.locator('#detail-segments').textContent()).trim(), 'No active connections');
  assert.equal(await page.locator('#detail-connections tr').count(), 0);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('B5 file tools are a button grid with in-place forms and finished hides its main button');

  await page.locator('#btn-add').click(); await page.locator('#add-panel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('label[for="add-when"]').textContent(), 'Start');
  assert.equal(await page.locator('#add-when option').first().textContent(), 'Now');
  await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789');
  assert.equal(await page.locator('#add-submit').textContent(), 'Add torrent');
  await page.locator('#add-text').fill('');
  await page.locator('#torrent-file').setInputFiles({ name: 'sample-dataset.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
  assert.equal(await page.locator('#add-submit').textContent(), 'Add torrent');
  const detectText = await page.locator('#add-panel .detect').textContent();
  assert.equal((detectText.match(/sample-dataset\.torrent/g) || []).length, 1);
  assert.ok(detectText.includes('free on the server'));
  await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
  check('B6 Add uses Start/Now, Add torrent labels, free space and no repeated file name');

  await page.locator('#btn-settings').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
  const sectionOrder = await page.locator('#sidebar [data-section]').evaluateAll((nodes) => nodes.map((n) => n.dataset.section));
  assert.deepEqual(sectionOrder, ['downloads', 'connection', 'categories', 'queues', 'torrents', 'proxy-and-dns', 'browser-capture', 'archives', 'security', 'devices']);
  assert.equal(await page.locator('#bottombar [data-k="settings"]').getAttribute('aria-current'), 'true');
  await page.locator('#sidebar [data-section="downloads"]').click(); await page.locator('[data-setting="duplicate_action"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-setting="duplicate_action"]').evaluate((n) => n.tagName), 'SELECT');
  assert.deepEqual(await page.locator('[data-setting="duplicate_action"] option').allTextContents(), ['Numbered copy', 'Numbered copy', 'Overwrite', 'Reuse existing']);
  await page.locator('[data-setting="duplicate_action"]').selectOption('3');
  await page.locator('#sidebar [data-section="connection"]').click(); await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
  assert.equal((await page.locator('[data-row="many_connections"] .set-ctl').textContent()).trim(), '');
  const limitRow = page.locator('[data-row="global_limit_on global_limit_kb"]');
  assert.equal(await limitRow.locator('label').textContent(), 'Limit the total speed');
  assert.ok((await limitRow.locator('.set-ctl').textContent()).includes('KB/s'));
  assert.equal(await page.locator('[data-setting="global_limit_on"]').evaluate((n) => n.type), 'checkbox');
  assert.equal(await page.locator('[data-setting="global_limit_kb"]').isDisabled(), true);
  await page.locator('[data-setting="global_limit_on"]').check();
  assert.equal(await page.locator('[data-setting="global_limit_kb"]').isEnabled(), true);
  await page.locator('[data-setting="global_limit_on"]').uncheck();
  assert.equal(await page.locator('[data-setting="global_limit_kb"]').isDisabled(), true);
  await page.locator('[data-setting="max_connections"]').fill('11');
  assert.equal(await page.locator('#sidebar [data-section="connection"] .draft-dot').count(), 1);
  assert.equal(await page.locator('#sidebar [data-section="downloads"] .draft-dot').count(), 1);
  await page.locator('#sidebar [data-section="downloads"]').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#savebar-text').textContent(), '2 unsaved changes');
  await page.locator('#settings-save').click();
  await eventually(() => preview.state().values.max_connections === 11 && preview.state().values.duplicate_action === 3);
  await eventually(async () => await page.evaluate(() => Object.keys(window.settingsDraft).length) === 0);
  check('B7 per-section settings, row controls, paired limits, select words and cross-section save work');

  await page.locator('#sidebar [data-section="queues"]').click(); await page.locator('#new-queue').waitFor({ state: 'visible' });
  const firstQueue = page.locator('#queue-list .item').first();
  assert.match(await firstQueue.textContent(), /1 downloads · 4 at a time/);
  await firstQueue.getByRole('button', { name: 'Edit' }).click();
  await page.locator('#queue-form').waitFor({ state: 'visible' });
  assert.equal(await firstQueue.evaluate((n) => n.classList.contains('editing')), true);
  assert.equal(await page.locator('#queue-members .item').count(), 1);
  assert.equal(await page.locator('#queue-members .item .ft').count(), 1);
  assert.equal(await page.locator('#queue-start').getAttribute('step'), '60');
  await page.locator('#queue-member-search').fill('sample-debian');
  await page.locator('#queue-member-options .item').first().waitFor({ state: 'visible' });
  await page.locator('#queue-member-options .item button').first().click();
  assert.equal(await page.locator('#queue-members .item').count(), 2);
  await page.locator('#queue-cancel').click();
  check('B8 queue rows, editor members with icons, add-search and minute time fields work');

  await page.goto(preview.url); await loaded();
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => await page.locator('#detail-connections tr').count() === 6);
  assert.equal(await page.locator('#details .lower-panel').evaluate((n) => n.classList.contains('framed')), false);
  await page.locator('#detail-tab-activity').click();
  assert.equal(await page.locator('#details .lower-panel').evaluate((n) => n.classList.contains('framed')), false);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  await rowFor('sample-documentation').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => (await page.locator('#detail-segments').textContent()).trim() === 'No active connections');
  assert.equal(await page.locator('#detail-connections tr').count(), 0);
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('R1 Connections and Activity panels are unframed, and a finished download shows the single short map message with an empty table');

  await page.locator('#btn-settings').click();
  await page.locator('#sidebar [data-section="connection"]').click();
  await page.locator('[data-setting="global_limit_kb"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-setting="global_limit_kb"]').isDisabled(), true);
  await page.locator('[data-setting="global_limit_on"]').check();
  assert.equal(await page.locator('[data-setting="global_limit_kb"]').isEnabled(), true);
  await page.setViewportSize({ width: 390, height: 844 });
  const limitLayout = await page.locator('[data-row="global_limit_on global_limit_kb"]').evaluate((row) => {
    const label = row.querySelector('.set-label').getBoundingClientRect();
    const ctl = row.querySelector('.set-ctl').getBoundingClientRect();
    return { stacked: ctl.top >= label.bottom - 1, appearance: getComputedStyle(row.querySelector('input[type="number"]')).appearance };
  });
  assert.equal(limitLayout.stacked, true, 'on a phone the limit control sits under its label');
  assert.equal(limitLayout.appearance, 'textfield', 'number spinners are hidden');
  await page.setViewportSize({ width: 1440, height: 1000 });
  check('R6 limit value fields disable with their checkbox, sit under the label on a phone and hide number spinners');

  await openLive();
  const addedCells = await page.locator('#tbody .c-added').allTextContents();
  assert.equal(addedCells.some((t) => /Invalid Date|undefined|NaN|null/.test(t)), false, `Added column has no invalid text (${addedCells.join(' | ')})`);
  assert.equal(await rowFor('sample-documentation').locator('.c-added').textContent(), '—');
  assert.equal(await page.evaluate(() => [WM.fmtDate(null), WM.fmtDate(NaN), WM.fmtDate('not a date')].join('|')), '—|—|—');
  await page.locator('.th-sort[data-col="added"]').click();
  assert.match(await page.locator('#tbody tr').last().locator('.filename').textContent(), /sample-(documentation|backup)/);
  await page.locator('.th-sort[data-col="added"]').click();
  assert.match(await page.locator('#tbody tr').last().locator('.filename').textContent(), /sample-(documentation|backup)/);
  check('P1 Added column formats added_at timestamps, shows an em dash without one, and sorts missing dates last both ways');

  const visiblePanelCount = (containerId) => page.evaluate((id) => Array.from(document.getElementById(id).children)
    .filter((w) => Array.from(w.querySelectorAll('*')).some((el) => el.getClientRects().length > 0)).length, containerId);
  const liveDetailsFor = async (sock, id, tag) => {
    for (let k = 0; k < 3; k++) {
      sock.send(JSON.stringify({ type: 'details', id, details: fixtureDetails(id, '/downloads/' + tag + '-' + k + '.bin') }));
      await sleep(90);
    }
  };
  let sock = await openLive('?mode=torrent');
  await rowFor('sample-open-data').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => (await page.locator('#detail-info').textContent()).includes('Peers'));
  for (const upper of ['status', 'limiter', 'properties']) {
    await page.locator('#detail-tab-' + (upper === 'limiter' ? 'speed' : upper === 'properties' ? 'properties' : 'status')).click();
    await liveDetailsFor(sock, 1, 'torrent-upper-' + upper);
    assert.equal(await visiblePanelCount('win-upper'), 1, `one upper panel visible on ${upper}`);
  }
  for (const lower of ['torrent', 'peers', 'trackers', 'general', 'activity']) {
    await page.locator('#detail-tab-' + lower).click();
    await liveDetailsFor(sock, 1, 'torrent-lower-' + lower);
    assert.equal(await visiblePanelCount('win-lower'), 1, `one lower panel visible on ${lower}`);
    assert.equal(await visiblePanelCount('win-upper'), 1, `upper stays single on lower ${lower}`);
  }
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  sock = await openLive();
  await rowFor('sample-debian').locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await eventually(async () => await page.locator('#detail-connections tr').count() === 6);
  await page.locator('#detail-tab-files').click();
  await page.locator('#file-tools .tool-buttons button').filter({ hasText: 'Move or rename' }).click();
  await page.locator('#move-name').waitFor({ state: 'visible' });
  for (const upper of ['status', 'speed', 'properties', 'files']) {
    await page.locator('#detail-tab-' + upper).click();
    await liveDetailsFor(sock, 1, 'plain-upper-' + upper);
    assert.equal(await visiblePanelCount('win-upper'), 1, `one upper panel visible on ${upper}`);
    assert.equal(await visiblePanelCount('win-lower'), 1, `one lower panel visible with ${upper}`);
    assert.equal(await page.locator('#move-form').isVisible(), upper === 'files', `move form only visible on File tools (${upper})`);
  }
  for (const lower of ['connections', 'activity']) {
    await page.locator('#detail-tab-' + lower).click();
    await liveDetailsFor(sock, 1, 'plain-lower-' + lower);
    assert.equal(await visiblePanelCount('win-lower'), 1, `one lower panel visible on ${lower}`);
    assert.equal(await visiblePanelCount('win-upper'), 1, `one upper panel visible with lower ${lower}`);
  }
  await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
  check('P2 live details keep exactly one upper and one lower panel visible on every tab for torrents and plain files');

  await openLive();
  liveAutoFull = false;
  await page.route('**/api/v1/downloads', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', code: 'unavailable' }) }));
  liveRoutes.at(-1).close();
  await page.locator('#offline-strip').waitFor({ state: 'visible', timeout: 6000 });
  assert.match(await page.locator('#offline-text').textContent(), /^Can't reach the server\. Showing the list from \d\d:\d\d\.$/);
  assert.equal(await page.locator('#tbody tr').count(), 5);
  check('B9 a loaded list stays visible under the offline strip when later requests fail');
  await page.unroute('**/api/v1/downloads');

  const visibleTexts = () => page.evaluate(() => {
    const out = new Set();
    const seen = (el) => {
      if (!el || !el.isConnected || el.closest('script, style, svg, [hidden], .sr-only')) return false;
      if (el.getAttribute('aria-hidden') === 'true') return false;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = walker.nextNode())) {
      const text = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!text || !seen(n.parentElement)) continue;
      out.add(text);
    }
    for (const sel of document.querySelectorAll('select')) {
      if (!seen(sel)) continue;
      for (const o of sel.options) { const t = o.textContent.replace(/\s+/g, ' ').trim(); if (t) out.add(t); }
    }
    for (const inp of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
      if (seen(inp) && inp.placeholder.trim()) out.add(inp.placeholder.trim());
    }
    return [...out];
  });
  const visibleForLanguage = async (lang) => {
    const all = new Set();
    const grab = async () => { for (const t of await visibleTexts()) all.add(t); };
    const base = `${preview.url}?lang=${lang}`;
    await page.setViewportSize({ width: 1440, height: 1000 });
    // List, its menus and the plain-file download window.
    await page.goto(base + '&mode=workspace'); await loaded(); await grab();
    for (const [open, close] of [
      [() => page.locator('#btn-account').click(), () => page.keyboard.press('Escape')],
      [() => page.locator('#btn-list').click(), () => page.keyboard.press('Escape')],
      [() => page.locator('#btn-columns').click(), () => page.keyboard.press('Escape')],
      [() => rowFor('sample-debian').click({ button: 'right' }), () => page.keyboard.press('Escape')],
    ]) {
      await open(); await page.locator('dialog.menu').waitFor({ state: 'visible' }); await grab();
      await close(); await page.locator('dialog.menu').waitFor({ state: 'hidden' });
    }
    await rowFor('sample-documentation').locator('.filename').click();
    await page.locator('#details').waitFor({ state: 'visible' }); await page.waitForTimeout(250);
    for (const tab of ['status', 'speed', 'properties', 'files', 'connections', 'activity']) {
      const b = page.locator('#detail-tab-' + tab);
      if (await b.count() && await b.isVisible()) { await b.click(); await page.waitForTimeout(60); await grab(); }
    }
    await page.locator('#detail-tab-files').click(); await page.locator('#file-tools').waitFor({ state: 'visible' });
    for (const label of ['Move or rename', 'Verify checksum', 'Replace link']) {
      const b = page.locator('#file-tools .tool-buttons button').filter({ hasText: label });
      if (!await b.count()) continue;
      await b.click(); await page.waitForTimeout(60); await grab();
      const back = page.locator('#file-tools .tool-view button').filter({ hasText: 'Back' });
      if (await back.count()) await back.click();
    }
    await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
    // Torrent window, every tab.
    await page.goto(base + '&mode=torrent'); await loaded();
    await rowFor('sample-open-data').locator('.filename').click();
    await page.locator('#details').waitFor({ state: 'visible' }); await page.waitForTimeout(250);
    for (const tab of ['status', 'speed', 'properties', 'torrent', 'peers', 'trackers', 'general', 'activity']) {
      const b = page.locator('#detail-tab-' + tab);
      if (await b.count() && await b.isVisible()) { await b.click(); await page.waitForTimeout(60); await grab(); }
    }
    await page.locator('#close-details').click(); await page.locator('#details').waitFor({ state: 'hidden' });
    // Add dialog: empty, invalid, magnet sentence, torrent checklist, and the reuse confirmation.
    await page.goto(base); await loaded();
    await page.locator('#btn-add').click(); await page.locator('#add-panel').waitFor({ state: 'visible' }); await grab();
    await page.locator('#add-text').fill('not an address'); await page.waitForTimeout(40); await grab();
    await page.locator('#add-text').fill('magnet:?xt=urn:btih:0123456789012345678901234567890123456789'); await page.waitForTimeout(40); await grab();
    await page.locator('#add-text').fill('');
    await page.locator('#torrent-file').setInputFiles({ name: 'fixture.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
    await page.locator('#add-torrent-files').waitFor({ state: 'visible' }); await grab();
    await page.keyboard.press('Escape'); await page.locator('#add-panel').waitFor({ state: 'hidden' });
    await page.goto(base + '&mode=torrent-add-conflict'); await loaded();
    await page.locator('#btn-add').click();
    await page.locator('#torrent-file').setInputFiles({ name: 'reuse.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('de') });
    await page.locator('#add-form [type="submit"]').click();
    await page.locator('#reuse-dialog').waitFor({ state: 'visible' }); await page.waitForTimeout(100); await grab();
    // Settings: every section, with the category and queue editors open.
    await page.goto(base); await loaded();
    await page.locator('#btn-settings').click(); await page.locator('#settings-form').waitFor({ state: 'visible' });
    const sections = await page.locator('#sidebar [data-section]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-section')));
    for (const sec of sections) {
      await page.locator(`#sidebar [data-section="${sec}"]`).click();
      await eventually(async () => !(await page.locator('#set-wrap').textContent()).includes('Loading settings'));
      await page.waitForTimeout(60); await grab();
      if (sec === 'categories' && await page.locator('#new-category').count()) { await page.locator('#new-category').click(); await page.waitForTimeout(40); await grab(); }
      if (sec === 'queues' && await page.locator('#new-queue').count()) { await page.locator('#new-queue').click(); await page.waitForTimeout(40); await grab(); }
    }
    return all;
  };
  const englishVisible = await visibleForLanguage('en');
  const sameInEnglish = (langTexts) => [...langTexts].filter((t) => englishVisible.has(t) && /[A-Za-z]/.test(t)
    && ![
      'MDM', 'Webmister', 'Webmister Download Manager', 'Mister Download Manager', 'Webmister/1.0',
      'DNS', 'DNS-over-HTTPS', 'HTTPS', 'HTTP', 'FTP', 'FTPS', 'TLS', 'PAC', 'SOCKS5', 'UPnP', 'KB', 'MB', 'GB', 'KB/s', 'MB/s', 'B', 'N',
      'Client', 'Downloads', 'Info', 'Name', 'Peers', 'Proxy', 'Server', 'Status', 'System', 'Torrent', 'Torrents', 'Tracker', 'Web',
      'ZIP 7Z ISO',
    ].includes(t)
    && !/^(sample-|fixture|reuse|open-data|long-filename|a-long-filename-|overflow|-amd64\.iso|tation\.pdf|kspace\.tar\.gz|readme\.txt|assets\.zip|Main download queue|Synchronization queue|Night downloads|General|Compressed|owner|192\.0\.2\.\d+:\d+|Synthetic |Synthetic peer|Synthetic Firefox extension|downloads\.example\.test|https?:\/\/|magnet:|readme\/|\/downloads\/|\d|[.\-: ]+$)/.test(t)).sort();
  const untranslated = {};
  for (const lang of ['ar', 'de']) untranslated[lang] = sameInEnglish(await visibleForLanguage(lang));
  assert.deepEqual(untranslated, { ar: [], de: [] }, 'visible English text in ar/de: ' + JSON.stringify(untranslated, null, 1));
  check('ar and de translate every visible web text across the list, windows, Add, settings and menus');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(preview.url + '?lang=ar&mode=workspace'); await loaded();
  const fits = async () => page.evaluate(() => {
    const bad = [];
    for (const col of ['size', 'speed', 'eta']) {
      const span = document.querySelector(`#thead th.c-${col} .th-sort span`);
      if (!span || span.scrollWidth > span.clientWidth + 1) bad.push('header ' + col);
      for (const td of document.querySelectorAll(`#tbody td.c-${col}`)) if (td.scrollWidth > td.clientWidth + 1) { bad.push(col + ': ' + td.textContent); break; }
    }
    const fig = document.querySelector('#speed-down');
    const icon = document.querySelector('#btn-speed .ic');
    const a = fig.getBoundingClientRect(), b = icon.getBoundingClientRect();
    if (fig.scrollWidth > fig.clientWidth + 1) bad.push('speed text');
    if (a.left < b.right && b.left < a.right) bad.push('speed text overlaps icon');
    const btn = document.querySelector('#btn-speed');
    if (btn.scrollWidth > btn.clientWidth + 1) bad.push('speed button');
    return bad;
  });
  assert.deepEqual(await fits(), [], 'RTL columns and speed fit');
  await page.locator('.th-sort[data-col="speed"]').click(); assert.deepEqual(await fits(), []);
  await page.locator('.th-sort[data-col="eta"]').click(); assert.deepEqual(await fits(), []);
  check('RTL size, speed and time columns and the header speed fit without truncation or overlap');

  assert.deepEqual(cspMessages, [], 'CSP console messages: ' + JSON.stringify(cspMessages.slice(0, 5)));
  assert.deepEqual(await page.evaluate(() => window.__cspViolations || []), [], 'CSP securitypolicyviolation events');
  assert.deepEqual(errors, [], 'no uncaught browser errors');
  console.log(`web: ${checks} checks passed; screenshots in target/web-shots`);
} finally { await context.close(); await browser.close(); await preview.close(); }
