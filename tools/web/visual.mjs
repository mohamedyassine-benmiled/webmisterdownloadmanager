// Test-only visual comparison: drives the shipped Web UI against the synthetic preview API seeded
// with the mock-up's sample data and compares screenshots with the approved reference images.
// Usage: node tools/web/visual.mjs <reference-folder>
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { startPreview } from './preview.mjs';

const { chromium } = await import(process.env.MDM_PLAYWRIGHT_MODULE || 'playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const refDir = resolve(process.argv[2] || join(root, '..', 'Webmister', 'mockup', 'reference'));
const dataFile = join(dirname(refDir), 'js', 'data.js');
const out = join(root, 'target', 'web-redesign');
const actualDir = join(out, 'actual'), diffDir = join(out, 'diff');
mkdirSync(actualDir, { recursive: true }); mkdirSync(diffDir, { recursive: true });

/* Load the approved mock-up sample data as the visual fixture (test only). */
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(dataFile, 'utf8'), sandbox);
const mock = sandbox.window.WM;
const MB = 1048576;

function pngSize(file) {
  const b = readFileSync(file);
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function torrentFor(it) {
  if (!it.torrent) return undefined;
  const files = it.name === 'sample-open-data' ? [
    { index: 0, path: 'open-data/readme.txt', size: 1024, selected: true, downloaded: 1024 },
    { index: 1, path: 'open-data/a-long-filename-for-an-international-dataset.csv', size: 8 * MB, selected: true, downloaded: 1 * MB },
    { index: 2, path: 'open-data/tables/observations-2025.csv', size: 2140 * MB, selected: true, downloaded: 1519 * MB },
    { index: 3, path: 'open-data/tables/observations-2026.csv', size: 1490 * MB, selected: true, downloaded: 640 * MB },
    { index: 4, path: 'open-data/schema.pdf', size: 1.2 * MB, selected: true, downloaded: 1.2 * MB }
  ] : [
    { index: 0, path: it.name + '/readme.txt', size: 4096, selected: true, downloaded: 4096 },
    { index: 1, path: it.name + '/part-01.bin', size: Math.round(it.size * 0.55), selected: true, downloaded: Math.round(it.done * 0.55) }
  ];
  return {
    hash: '0123456789012345678901234567890123456789', metadata_available: true, files_truncated: false, busy: false,
    uploaded: Math.round((it.done || 0) * (it.seeding ? 1.84 : 0.12)), upload_limit_kb: 0, in_order: false, ends_first: false, files,
    peers: it.peers ? Array.from({ length: it.peers }, (_, i) => ({ address: (i % 2 ? '198.51.100.' : '192.0.2.') + (14 + i * 7) + ':' + (50000 + i * 137), client: 'Sample client 3.' + (i % 7), downloaded: 2048 * (i + 1), uploaded: 1024 * (i + 1) })) : [],
    trackers: ['udp://tracker.example.test:6969/announce', 'https://backup-tracker.example.test/announce'],
    pieces_complete: 140, pieces_total: 240
  };
}

const STATUS = { downloading: 'Downloading', queued: 'Queued', stopped: 'Stopped', finished: 'Complete', error: 'Error' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function stampText(ms) {
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${d.getFullYear()}`;
}
function seed(state, url) {
  const queueIds = {};
  state.categories = mock.categories.map((c) => ({ key: c.id, name: c.name, folder: c.folder, types: c.ext, custom_id: null }));
  state.downloads = mock.items.map((it, i) => {
    if (it.queue) (queueIds[it.queue] = queueIds[it.queue] || []).push(i + 1);
    const dated = i < 46;
    const row = {
      id: i + 1, file: it.name, url: it.url, status: STATUS[it.state] || 'Stopped',
      size: it.size || null, downloaded: Math.round(it.done || 0), speed: Math.round(it.speed || 0),
      category: it.category, added: dated ? stampText(it.added) : null, added_at: dated ? Math.floor(it.added / 1000) : null,
      description: it.description || '', relative_folder: '', torrent: torrentFor(it), directory: it.folder
    };
    if (it.error) row.error = it.error;
    return row;
  });
  state.queues = mock.queues.map((q) => ({
    name: q.name, files_at_once: q.concurrent, running: !!q.running, sync: q.id === 'sync', ids: queueIds[q.id] || [],
    schedule: {
      days: (q.days || [1, 1, 1, 1, 1, 1, 1]).map(Boolean),
      start_at: q.start ? [Number(q.start.slice(0, 2)), Number(q.start.slice(3, 5)), 0] : null,
      stop_at: q.stop ? [Number(q.stop.slice(0, 2)), Number(q.stop.slice(3, 5)), 0] : null,
      retries: q.retry ? Number(q.retry) : null, once: null, start_on_startup: !!q.atStartup
    }
  }));
  Object.assign(state.values, {
    max_connections: 8, many_connections: false, global_limit_on: false, global_limit_kb: 2048,
    speed_limit_on: false, speed_limit_kb: 1024, limiter_on_startup: false, user_agent: '', ftp_passive: true
  });
  state.policy.subnets = ['192.168.1.0/24', 'fd00::/64'];
  if (state.mode === 'empty') { state.downloads = []; }
  if (state.mode === 'torrent') { /* seed handles torrent rows itself */ }
}
const preview = await startPreview(0, { seed });
const browser = await chromium.launch({ headless: true });
const compare = await browser.newPage();
const cspFailures = [];
async function watchCsp(context, page, label) {
  await context.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(e.violatedDirective + ' ' + e.blockedURI));
  });
  page.on('console', (msg) => { const text = msg.text(); if (/content security policy|refused to .* because it violates/i.test(text)) cspFailures.push(`${label}: ${text}`); });
}
async function collectCsp(page, label) {
  try {
    const events = await page.evaluate(() => window.__cspViolations || []);
    for (const event of events) cspFailures.push(`${label}: ${event}`);
  } catch { /* page gone */ }
}

const ready = async (page) => { await page.locator('#tbody tr').first().waitFor({ state: 'visible' }); await page.waitForTimeout(150); };
const openRow = async (page, text, timeout = 4000) => {
  const row = text ? page.locator('#tbody tr').filter({ hasText: text }).first() : page.locator('#tbody tr').first();
  await row.locator('.filename').click();
  await page.locator('#details').waitFor({ state: 'visible' });
  await page.waitForTimeout(350);
};

const RECIPES = {
  '01-workspace-light.png': { setup: async (page) => { await ready(page); } },
  '02-workspace-dark.png': { theme: 'dark', setup: async (page) => { await ready(page); } },
  '03-workspace-1024.png': { setup: async (page) => { await ready(page); } },
  '04-phone-list.png': { setup: async (page) => { await ready(page); } },
  '05-window-light.png': { setup: async (page) => { await ready(page); await openRow(page, 'sample-linux-13.1'); await page.waitForTimeout(250); } },
  '06-window-dark.png': { theme: 'dark', setup: async (page) => { await ready(page); await openRow(page, 'sample-linux-13.1'); await page.waitForTimeout(250); } },
  '07-torrent-window.png': { setup: async (page) => { await ready(page); await openRow(page, 'sample-open-data'); await page.locator('#detail-tab-torrent').click(); await page.locator('#torrent-files').waitFor({ state: 'visible' }); await page.waitForTimeout(200); } },
  '08-phone-window.png': { setup: async (page) => { await ready(page); await openRow(page, 'sample-linux-13.1'); await page.waitForTimeout(250); } },
  '09-add-video.png': { blocked: 'Video page detection, quality choices and video extraction are Stage 7 backend features.' },
  '10-add-torrent.png': { setup: async (page) => { await ready(page); await page.locator('#btn-add').click(); await page.locator('#torrent-file').setInputFiles({ name: 'sample-dataset.torrent', mimeType: 'application/x-bittorrent', buffer: Buffer.from('d8:announce') }); await page.waitForTimeout(250); } },
  '11-add-many-more.png': { blocked: 'Batch links and advanced Add options are Stage 5/6 backend features.' },
  '12-settings-connection.png': { setup: async (page) => {
    await ready(page); await page.locator('#btn-settings').click();
    await page.locator('#sidebar [data-section="connection"]').click();
    await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
    await page.locator('[data-setting="max_connections"]').fill('16');
    await page.locator('[data-setting="many_connections"]').check();
    await page.locator('[data-setting="global_limit_on"]').check();
    await page.locator('[data-setting="global_limit_kb"]').fill('4096');
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    await page.waitForTimeout(250);
  } },
  '13-settings-queues.png': { setup: async (page) => {
    await ready(page); await page.locator('#btn-settings').click();
    await page.locator('#sidebar [data-section="queues"]').click();
    await page.locator('#new-queue').waitFor({ state: 'visible' });
    await page.locator('#queue-list .item').first().getByRole('button', { name: 'Edit' }).click();
    await page.locator('#queue-form').waitFor({ state: 'visible' });
    await page.evaluate(() => { const sc = document.getElementById('set-scroll'); if (sc) sc.scrollTop = 0; });
    await page.waitForTimeout(250);
  } },
  '14-settings-security.png': { theme: 'dark', setup: async (page) => { await ready(page); await page.locator('#btn-settings').click(); await page.locator('#sidebar [data-section="security"]').click(); await page.locator('#session-timeout').waitFor({ state: 'visible' }); await page.waitForTimeout(250); } },
  '15-settings-search.png': { setup: async (page) => { await ready(page); await page.locator('#btn-settings').click(); await page.locator('#settings-form').waitFor({ state: 'visible' }); await page.locator('#set-search').fill('speed'); await page.waitForTimeout(250); } },
  '16-german-1024.png': { lang: 'de', setup: async (page) => { await ready(page); } },
  '17-rtl.png': { lang: 'ar', setup: async (page) => { await ready(page); } },
  '18-rtl-window.png': { lang: 'ar', setup: async (page) => { await ready(page); await openRow(page, 'sample-linux-13.1'); await page.waitForTimeout(250); } },
  '19-menu-selection.png': { setup: async (page) => { await ready(page); const boxes = page.locator('#tbody tr .select-download'); for (let i = 0; i < 3; i++) await boxes.nth(i).check(); await page.locator('#selbar').waitFor({ state: 'visible' }); await page.locator('#selbar [data-k="more"]').click(); await page.locator('dialog.menu').waitFor({ state: 'visible' }); await page.waitForTimeout(250); } },
  '20-empty.png': { setup: async (page) => { await page.locator('#list-state').waitFor({ state: 'visible' }); await page.waitForTimeout(200); } },
  '21-loading.png': { loading: true, setup: async (page) => { await page.locator('#tbody.placeholder').waitFor({ state: 'attached', timeout: 5000 }); await page.waitForTimeout(200); } },
  '22-offline.png': { clock: new Date('2026-12-30T14:32:00'), setup: async (page) => {
    await ready(page);
    await page.route('**/api/v1/downloads', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', code: 'unavailable' }) }));
    if (page.clock && page.clock.runFor) await page.clock.runFor(4000); else await page.waitForTimeout(2500);
    await page.locator('#offline-strip').waitFor({ state: 'visible', timeout: 8000 });
    await page.waitForTimeout(250);
  } },
  '23-expired.png': { setup: async (page) => { await page.locator('#login-panel').waitFor({ state: 'visible', timeout: 8000 }); await page.waitForTimeout(250); } },
  '24-feeds.png': { blocked: 'RSS feeds are a Stage 6 backend feature; the Tools menu is hidden because no tool has a backend yet.' },
  '25-grabber.png': { blocked: 'Link grabber is a Stage 6 backend feature.' },
  '26-stats.png': { blocked: 'Statistics are a Stage 6 backend feature.' },
  '27-files.png': { blocked: 'Server file browser is a Stage 5 backend feature.' },
  '28-phone-selection.png': { setup: async (page) => { await ready(page); await page.locator('#btn-list').click(); await page.locator('dialog.menu .mi').filter({ hasText: 'Select' }).click(); const rows = page.locator('#tbody tr td.c-name'); await rows.nth(0).click(); await rows.nth(1).click(); await page.locator('#selbar').waitFor({ state: 'visible' }); await page.waitForTimeout(200); } },
  '29-phone-add.png': { setup: async (page) => { await ready(page); await page.locator('#bottombar [data-k="add"]').click(); await page.locator('#add-panel').waitFor({ state: 'visible' }); await page.locator('#add-text').fill('https://files.example.test/sample-big.iso'); await page.mouse.move(1, 1); await page.waitForTimeout(250); } },
  '30-phone-drawer.png': { theme: 'dark', setup: async (page) => { await ready(page); await page.locator('#pb-view').click(); await page.locator('#sidebar .side-item').first().waitFor({ state: 'visible' }); await page.waitForTimeout(250); } },
  '31-phone-settings.png': { setup: async (page) => {
    await ready(page); await page.locator('#bottombar [data-k="settings"]').click();
    await page.locator('#view-settings .view-head .drawer-btn').click();
    await page.locator('#sidebar [data-section="connection"]').click();
    await page.locator('[data-setting="max_connections"]').waitFor({ state: 'visible' });
    await page.locator('[data-setting="max_connections"]').fill('16');
    await page.locator('[data-setting="many_connections"]').check();
    await page.locator('[data-setting="global_limit_on"]').check();
    await page.locator('[data-setting="global_limit_kb"]').fill('4096');
    await page.evaluate(() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); });
    await page.waitForTimeout(250);
  } },
  '32-window-error.png': { setup: async (page) => { await ready(page); await openRow(page, 'sample-dataset-mirror'); await page.waitForTimeout(250); } },
  '33-window-finished.png': { theme: 'dark', setup: async (page) => { await ready(page); await openRow(page, 'sample-documentation'); await page.locator('#detail-tab-files').click(); await page.locator('#file-tools').waitFor({ state: 'visible' }); await page.waitForTimeout(250); } },
  '34-german-window.png': { lang: 'de', setup: async (page) => { await ready(page); await openRow(page, 'sample-linux-13.1'); await page.waitForTimeout(250); } },
  '35-optional-columns.png': { setup: async (page) => { await ready(page); for (const label of ['Category', 'Queue']) { await page.locator('#btn-columns').click(); await page.locator('dialog.menu .mi').filter({ hasText: label }).click(); } await page.waitForTimeout(200); } },
  '36-phone-stats.png': { blocked: 'Statistics are a Stage 6 backend feature.' }
};

const NOTES = {
  '01-workspace-light.png': 'Demonstration dock removed (allowed). Real API has no upload speed or ratio columns; added time comes from the visual fixture.',
  '02-workspace-dark.png': 'Same as 01 in dark theme.',
  '03-workspace-1024.png': 'Responsive compact columns; demo dock removed.',
  '04-phone-list.png': 'Demo dock removed; cards/header come from shipped CSS.',
  '05-window-light.png': 'Real connection map fills only the received part and the table comes from the API fixture; demo dock and Tools button absent.',
  '06-window-dark.png': 'Same as 05 in dark theme.',
  '07-torrent-window.png': 'Facts, collapsible folder tree and disabled-until-changed save match; real API has no Priority column and no seed count.',
  '08-phone-window.png': 'Phone window is full-screen from shipped CSS.',
  '10-add-torrent.png': 'Top position, Start/Now, Add torrent and free space match; mock file checklist, Folder on the server and More options are unavailable in the real Add API, so the dialog is shorter.',
  '12-settings-connection.png': 'Sidebar sections, rows, paired speed limits and 3 unsaved changes match; real schema has fewer Connection fields (no simultaneous downloads/retries/timeout or per-download limiter UI beyond real fields).',
  '13-settings-queues.png': 'List, editing highlight, subtitle and editor layout match; server has no queue reorder operation so drag handle/up/down are omitted; Delete queue is kept inside the editor.',
  '14-settings-security.png': 'Real security rows match layout; Password Replace jumps to the real credentials form (no Remove), and real ban/credential sections add differences below.',
  '15-settings-search.png': 'Real labels searched; number of matches differs from mock Placeholder fields.',
  '17-rtl.png': 'Real RTL is Arabic (lang=ar) because the shipped app follows the server language; mock used English labels with forced dir=rtl.',
  '18-rtl-window.png': 'Same Arabic RTL note as 17.',
  '19-menu-selection.png': 'Selection bar and menu contain only real backend actions (no Queue/Category/Move or inert to-device/preview entries).',
  '20-empty.png': 'Uses real empty copy and Add action.',
  '21-loading.png': 'Real loading skeleton with blank counts until the server answers.',
  '22-offline.png': 'Loaded list kept under the offline strip; clock fixture shows 14:32; demo dock removed.',
  '23-expired.png': 'Real session-expired state uses the full-page sign-in panel instead of a modal over demo rows.',
  '28-phone-selection.png': 'Selection bar/bottom bar include only real actions.',
  '29-phone-add.png': 'Address typed and footer pinned; mock fake size/resume and Treat-as/More options are absent because those are not real Add API features.',
  '30-phone-drawer.png': 'Drawer lists only real status, category and queue views.',
  '31-phone-settings.png': 'Connection rows, paired limits, save bar and Settings bottom-bar mark match on phone; real schema has fewer Connection fields than the mock.',
  '32-window-error.png': 'Error facts and real File tools button grid; mock finished-only buttons absent.',
  '33-window-finished.png': 'Real file-tool button grid (Move or rename, Replace link, Verify checksum, Remove); mock to-device/preview buttons and main Finished button absent.',
  '34-german-window.png': 'German catalog labels where available; real form differs from mock.',
  '35-optional-columns.png': 'Category and Queue optional columns are real; Upload speed and Ratio columns are not in the real list API.'
};
const BLOCK_NOTES = {};

function setupQuery(file, spec) {
  if (file.includes('20-empty')) return '?mode=empty';
  if (file.includes('23-expired')) return '?mode=login';
  const q = [];
  if (spec.lang) q.push('lang=' + spec.lang);
  return q.length ? '?' + q.join('&') : '';
}

async function pixelDiff(name, refPath, actualPath) {
  const a = readFileSync(refPath).toString('base64');
  const b = readFileSync(actualPath).toString('base64');
  return compare.evaluate(async ({ a, b }) => {
    const load = async (data) => createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const w = ia.width, h = ia.height;
    const c1 = new OffscreenCanvas(w, h), c2 = new OffscreenCanvas(w, h), cd = new OffscreenCanvas(w, h);
    const x1 = c1.getContext('2d'), x2 = c2.getContext('2d'), xd = cd.getContext('2d');
    x1.drawImage(ia, 0, 0); x2.drawImage(ib, 0, 0, w, h);
    const d1 = x1.getImageData(0, 0, w, h), d2 = x2.getImageData(0, 0, w, h);
    const diff = xd.createImageData(w, h);
    let changed = 0, total = w * h, sum = 0;
    for (let i = 0; i < d1.data.length; i += 4) {
      const dr = Math.abs(d1.data[i] - d2.data[i]), dg = Math.abs(d1.data[i + 1] - d2.data[i + 1]), db = Math.abs(d1.data[i + 2] - d2.data[i + 2]);
      const delta = dr + dg + db; sum += delta;
      if (dr > 24 || dg > 24 || db > 24) {
        changed++;
        diff.data[i] = 220; diff.data[i + 1] = 40; diff.data[i + 2] = 40; diff.data[i + 3] = 255;
      } else {
        const g = Math.round((d1.data[i] + d1.data[i + 1] + d1.data[i + 2]) / 3 * 0.25 + 190);
        diff.data[i] = g; diff.data[i + 1] = g; diff.data[i + 2] = g; diff.data[i + 3] = 255;
      }
    }
    xd.putImageData(diff, 0, 0);
    const blob = await cd.convertToBlob({ type: 'image/png' });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return { width: ia.width, height: ia.height, refWidth: ia.width, refHeight: ia.height, actualWidth: ib.width, actualHeight: ib.height, changed, total, percent: 100 * (1 - changed / total), meanDelta: sum / total, diffBase64: btoa(bin) };
  }, { a, b });
}

const files = readdirSync(refDir).filter((f) => f.toLowerCase().endsWith('.png')).sort();
const results = [];
let captured = 0, blocked = 0, perfect = 0;
for (const file of files) {
  if (process.env.GEOMETRY_ONLY === '1') break;
  const spec = RECIPES[file];
  const refPath = join(refDir, file);
  const size = pngSize(refPath);
  if (!spec || spec.blocked) {
    blocked++;
    results.push({ file, status: 'blocked', viewport: `${size.width}x${size.height}`, note: (spec && spec.blocked) || 'No recipe for this reference.' });
    console.log(`blocked ${file}: ${(spec && spec.blocked) || 'no recipe'}`);
    continue;
  }
  const theme = spec.theme || 'light';
  const context = await browser.newContext({ viewport: size, colorScheme: theme === 'dark' ? 'dark' : 'light' });
  await context.addInitScript((t) => { try { localStorage.setItem('mdm-ui-theme', t); } catch (e) { /* about:blank */ } }, theme);
  const page = await context.newPage();
  await watchCsp(context, page, file);
  if (spec.clock && page.clock && page.clock.install) await page.clock.install({ time: spec.clock });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.stack || e.message));
  let delayed = null;
  if (spec.loading) {
    delayed = (route) => new Promise((r) => setTimeout(r, 9000)).then(() => route.continue().catch(() => {}));
    await page.route('**/api/v1/downloads', delayed);
  }
  try {
    const url = preview.url.replace(/\/$/, '/') + setupQuery(file, spec);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await spec.setup(page);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const actualPath = join(actualDir, file);
    await page.screenshot({ path: actualPath });
    const diff = await pixelDiff(file, refPath, actualPath);
    writeFileSync(join(diffDir, file), Buffer.from(diff.diffBase64, 'base64'));
    delete diff.diffBase64;
    captured++;
    if (diff.changed === 0) perfect++;
    const item = { file, status: 'captured', viewport: `${size.width}x${size.height}`, actual: `actual/${file}`, diff: `diff/${file}`, ...diff, note: NOTES[file] || '', pageErrors };
    results.push(item);
    console.log(`captured ${file}: ${diff.percent.toFixed(1)}% pixels match (${diff.changed} differ)${pageErrors.length ? ' ERRORS ' + pageErrors.join('; ') : ''}`);
  } catch (e) {
    results.push({ file, status: 'error', viewport: `${size.width}x${size.height}`, error: String(e && e.message || e), note: '' });
    console.log(`error ${file}: ${e && e.message || e}`);
  } finally {
    await collectCsp(page, file);
    await context.close();
  }
}

/* ---------- geometry check: same states in the mock-up (M) and the shipped page ---------- */
const GEOMETRY = {
  '05-window-light.png': { hash: '#open=1&freeze=1&note=0', elements: [
    ['dialog', 'dialog.dlwin', 'dialog.dlwin'], ['tabs', 'dialog.dlwin .tabs', 'dialog.dlwin .tabs'], ['map', '.map', '.map'],
    ['table', '.lower-panel .table-wrap', '.lower-panel .table-wrap'], ['firstButton', '.win-actions .win-btn', '.win-actions .win-btn'],
    ['lowerPanel', '.lower-panel', '.lower-panel']
  ] },
  '07-torrent-window.png': { hash: '#open=2&freeze=1&note=0', elements: [
    ['dialog', 'dialog.dlwin', 'dialog.dlwin'], ['tabs', 'dialog.dlwin .tabs', 'dialog.dlwin .tabs'],
    ['lowerPanel', '.lower-panel', '.lower-panel'], ['table', '.lower-panel .table-wrap', '.lower-panel .table-wrap'],
    ['firstButton', '.lower-panel .save-row .win-btn', '.lower-panel .save-row .win-btn']
  ] },
  '10-add-torrent.png': { hash: '#add=torrent&freeze=1&note=0', elements: [
    ['dialog', 'dialog.add', 'dialog.add'], ['firstRow', 'dialog.add .detect-head', 'dialog.add .detect-head'],
    ['firstButton', 'dialog.add .dlg-foot .btn-primary', 'dialog.add .dlg-foot .btn-primary'], ['footer', 'dialog.add .dlg-foot', 'dialog.add .dlg-foot']
  ] },
  '12-settings-connection.png': { hash: '#view=settings&section=connection&dirty=1&freeze=1&note=0', elements: [
    ['heading', '#set-wrap .set-group h3', '#set-wrap .set-group h3'], ['firstRow', '#set-wrap .set-group .set-row', '#set-wrap .set-group .set-row'],
    ['firstButton', '#savebar .btn-primary', '#savebar .btn-primary'], ['savebar', '#savebar', '#savebar']
  ] },
  '13-settings-queues.png': { hash: '#view=settings&section=queues&edit=1&freeze=1&note=0', elements: [
    ['heading', '#set-wrap .set-group h3', '#set-wrap .set-group h3'],
    ['list', '#set-wrap .set-group .set-row .items', '#queue-list'], ['firstRow', '#set-wrap .set-group .set-row .items .item', '#queue-list .item'],
    ['firstButton', '#set-wrap .set-group .set-row .items .item button', '#queue-list .item button'],
    ['newQueue', '#set-wrap .set-row > .btn', '#new-queue'], ['editor', '#set-wrap .editor', '#queue-form'],
    ['formTitle', '#set-wrap .editor h4', '#queue-form h4'], ['fields', '#set-wrap .editor .grid2', '#queue-form .grid2'],
    ['days', '#set-wrap .editor .days', '#queue-form #queue-days'], ['startup', '#set-wrap .editor > .check', '#queue-form > .check'],
    ['membersLabel', '#set-wrap .editor .field .flabel', '#queue-form .flabel'],
    ['member', '#set-wrap .editor .items .item', '#queue-members .item']
  ] },
  '14-settings-security.png': { hash: '#theme=dark&view=settings&section=security&freeze=1&note=0', elements: [
    ['heading', '#set-wrap .set-group h3', '#set-wrap .set-group h3'], ['firstRow', '#set-wrap .set-group .set-row', '#set-wrap .set-group .set-row'],
    ['firstButton', '#set-wrap .set-row button', '#set-wrap .set-row button'], ['subnets', '#set-subnets', '#auth-subnets'],
    ['proxies', '#set-proxies', '#trusted-proxies']
  ] },
  '31-phone-settings.png': { hash: '#view=settings&section=connection&dirty=1&freeze=1&note=0', elements: [
    ['heading', '#set-wrap .set-group h3', '#set-wrap .set-group h3'], ['firstRow', '#set-wrap .set-group .set-row', '#set-wrap .set-group .set-row'],
    ['limitRow', '#row-globallimit', '[data-row="global_limit_on global_limit_kb"]'],
    ['firstButton', '#savebar .btn-primary', '#savebar .btn-primary'], ['savebar', '#savebar', '#savebar']
  ] },
  '33-window-finished.png': { hash: '#theme=dark&open=5&tab=filetools&freeze=1&note=0', elements: [
    ['dialog', 'dialog.dlwin', 'dialog.dlwin'], ['tabs', 'dialog.dlwin .tabs', 'dialog.dlwin .tabs'],
    ['lowerPanel', '.lower-panel', '.lower-panel'], ['map', '.map', '.map'], ['table', '.lower-panel .table-wrap', '.lower-panel .table-wrap'],
    ['firstButton', '.tool-buttons button', '.tool-buttons button']
  ] }
};
const mockIndex = pathToFileURL(join(dirname(refDir), 'index.html')).href;
const rectOf = (page, selector) => page.evaluate((sel) => {
  const node = document.querySelector(sel);
  if (!node) return null;
  const r = node.getBoundingClientRect();
  return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) };
}, selector);
const geometryResults = [];
for (const [file, geo] of Object.entries(GEOMETRY)) {
  const spec = RECIPES[file];
  const size = pngSize(join(refDir, file));
  const theme = spec.theme || 'light';
  /* Mock-up page (M), test-only local file with its own hash state. */
  const mctx = await browser.newContext({ viewport: size, colorScheme: theme === 'dark' ? 'dark' : 'light' });
  const mpage = await mctx.newPage();
  await mpage.goto(mockIndex + geo.hash, { waitUntil: 'load' });
  await mpage.waitForTimeout(500);
  /* Real page */
  const rctx = await browser.newContext({ viewport: size, colorScheme: theme === 'dark' ? 'dark' : 'light' });
  await rctx.addInitScript((t) => { try { localStorage.setItem('mdm-ui-theme', t); } catch (e) { /* about:blank */ } }, theme);
  const rpage = await rctx.newPage();
  await watchCsp(rctx, rpage, 'geometry ' + file);
  await rpage.goto(preview.url.replace(/\/$/, '/') + setupQuery(file, spec), { waitUntil: 'domcontentloaded' });
  await spec.setup(rpage);
  await rpage.waitForTimeout(250);
  for (const [name, mSel, rSel] of geo.elements) {
    const mRect = await rectOf(mpage, mSel), rRect = await rectOf(rpage, rSel);
    const diff = mRect && rRect ? { x: +(rRect.x - mRect.x).toFixed(1), y: +(rRect.y - mRect.y).toFixed(1), w: +(rRect.w - mRect.w).toFixed(1), h: +(rRect.h - mRect.h).toFixed(1) } : null;
    const over = diff ? ['x', 'y', 'w', 'h'].some((k) => Math.abs(diff[k]) > 1) : true;
    const entry = { file, element: name, mock: mRect, real: rRect, diff, over };
    geometryResults.push(entry);
    console.log(`geometry ${file.slice(0, 2)} ${name}: M=${mRect ? `${mRect.x},${mRect.y} ${mRect.w}x${mRect.h}` : 'missing'} R=${rRect ? `${rRect.x},${rRect.y} ${rRect.w}x${rRect.h}` : 'missing'} d=${diff ? `x${diff.x} y${diff.y} w${diff.w} h${diff.h}` : 'n/a'}${over ? ' **OVER 1px**' : ''}`);
  }
  await collectCsp(rpage, 'geometry ' + file);
  await mctx.close(); await rctx.close();
}
const geoLines = ['# Web UI geometry differences (M vs shipped page)', '', 'Rects are x,y width x height in CSS px. Only rows whose x, y, w or h differs by more than 1 px are listed.', '',
  '| Ref | Element | Mock-up (M) | Real | d x / y / w / h |', '|---|---|---|---|---|'];
for (const g of geometryResults.filter((x) => x.over)) {
  const fmt = (r) => r ? `${r.x},${r.y} ${r.w}x${r.h}` : 'missing';
  geoLines.push(`| ${g.file} | ${g.element} | ${fmt(g.mock)} | ${fmt(g.real)} | ${g.diff ? `${g.diff.x} / ${g.diff.y} / ${g.diff.w} / ${g.diff.h}` : 'n/a'} |`);
}
writeFileSync(join(out, 'geometry.md'), geoLines.join('\n'));
writeFileSync(join(out, 'geometry.json'), JSON.stringify(geometryResults, null, 2));
console.log(`geometry: ${geometryResults.filter((g) => g.over).length} of ${geometryResults.length} element rects differ by more than 1 px; details in target/web-redesign/geometry.md`);

const lines = [
  '# Web UI visual comparison report',
  '',
  `Reference folder: ${refDir}`,
  `Generated: ${new Date().toISOString()}`,
  `Captured: ${captured}/${files.length}; blocked: ${blocked}; exact pixel matches: ${perfect}.`,
  '',
  'Difference metric: pixels whose largest RGB channel delta exceeds 24 (out of 255). Threshold is a screening aid; read the notes for real causes.',
  '',
  '| Reference | Status | Viewport | Pixel match | Differing px | Notes |',
  '|---|---|---|---|---|---|'
];
for (const r of results) {
  if (r.status === 'captured') lines.push(`| ${r.file} | captured | ${r.viewport} | ${r.percent.toFixed(2)}% | ${r.changed} | ${r.note || ''}${r.pageErrors && r.pageErrors.length ? ' Page errors: ' + r.pageErrors.join('; ') : ''} |`);
  else lines.push(`| ${r.file} | ${r.status} | ${r.viewport} | - | - | ${r.note || r.error || ''} |`);
}
lines.push('', 'Actual screenshots: `target/web-redesign/actual/`; pixel difference maps (red = differing pixels): `target/web-redesign/diff/`.', '',
  'Generated screenshots and diffs are test artifacts and are not committed.');
writeFileSync(join(out, 'report.md'), lines.join('\n'));
writeFileSync(join(out, 'report.json'), JSON.stringify({ reference: refDir, generated: new Date().toISOString(), captured, blocked, perfect, results }, null, 2));
await compare.close();
await browser.close();
await preview.close();
console.log(`visual: ${captured} captured (${perfect} exact), ${blocked} blocked; report at target/web-redesign/report.md`);
if (cspFailures.length) console.error(`CSP violations: ${cspFailures.length}\n` + [...new Set(cspFailures)].slice(0, 10).join('\n'));
if (results.some((r) => r.status === 'error') || cspFailures.length) process.exitCode = 1;
