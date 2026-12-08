/* ══════════════════════════════════════════════════════════════════════════════
   sync-client-e2e.mjs — 기기 두 대의 동기화를 '실제 app.js' 로컬 서버에서 재현
   ─────────────────────────────────────────────────────────────────────────────
   실제 워커 대신 같은 규칙(signup/login/pull/sync/delete · rv · stale 거절)을
   메모리로 구현한 서버를 띄우고, 진짜 앱(app.js)을 브라우저에 올려 확인한다.

     A. 로그인 직후 첫 맞춤 전에는 아무것도 올리지 않는다(옛 장부가 서버를 덮지 않게)
     B. 맞춤이 끝나면 이 기기의 내용이 서버로 올라간다(예전 거래 포함)
     C. 다른 기기가 한 거래를 pull 로 받아 화면·저장소에 반영한다(adoptUser)
     D. 이 기기가 옛 장부 + 새 savedAt(이자 정산 흉내)으로 저장해도 서버의
        예수금·보유·거래내역이 살아 있다(장부 항목별 병합)
     E. 앱을 닫는 순간(pagehide)의 저장 요청이 keepalive 로 나간다

   실행: node tests/sync-client-e2e.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8493;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

/* ── 서버: 워커의 계정 API 와 같은 규칙 ─────────────────────────────────── */
const ACC = {};            // id -> { pass }
const USR = {};            // id -> user (+rv)
const SYNC_KEYS = ['watchlist', 'holdings', 'cash', 'usdCash', 'usdSettling', 'acctType', 'acctList', 'acctBooks',
  'acctActive', 'sendLog', 'ipoPlans', 'tradeLog', 'tradeArchive', 'watchFolders', 'stockMemos', 'bookOrders',
  'priceAlerts', 'priceTargets', 'watchSort', 'idxFilter', 'prefs', 'acctPass'];
const sigOf = (d) => { if (!d || typeof d !== 'object') return ''; const o = {}; for (const k of SYNC_KEYS) if (d[k] !== undefined) o[k] = d[k]; return JSON.stringify(o); };
const hasData = (d) => !!(d && typeof d === 'object' && ((d.acctList || []).length || Object.keys(d.acctBooks || {}).length ||
  (d.tradeLog || []).length || (d.cash || 0) > 0 || (d.watchFolders || []).length));

function api(body) {
  const { action, id, pass } = body;
  if (action === 'signup') {
    if (ACC[id]) return { ok: false, err: 'exists' };
    ACC[id] = { pass }; USR[id] = { rv: 0 };
    return { ok: true };
  }
  if (!ACC[id]) return { ok: false, err: 'nouser' };
  if (ACC[id].pass !== pass) return { ok: false, err: 'invalid' };
  const cur = USR[id] || (USR[id] = { rv: 0 });
  if (action === 'login') return { ok: true, user: cur, rv: cur.rv };
  if (action === 'pull') {
    if (body.rv !== undefined && body.sig !== undefined && +body.rv === cur.rv && String(body.sig) === sigOf(cur))
      return { ok: true, same: true, rv: cur.rv };
    return { ok: true, user: cur, rv: cur.rv };
  }
  if (action === 'sync') {
    const inc = body.user || null;
    if (inc && !hasData(inc) && hasData(cur) && !body.wipe) return { ok: true, stored: 'kept', guarded: true, rv: cur.rv, user: cur };
    const baseRv = (body.baseRv !== undefined && body.baseRv !== null) ? (+body.baseRv || 0) : null;
    if (baseRv !== null && baseRv < cur.rv) return { ok: true, stored: 'stale', rv: cur.rv, user: cur };
    if (inc && sigOf(inc) === sigOf(cur)) return { ok: true, stored: 'kept', rv: cur.rv };
    USR[id] = Object.assign({}, inc || {}, { rv: Math.max(cur.rv, baseRv || 0) + 1 });
    return { ok: true, stored: 'usr', rv: USR[id].rv };
  }
  if (action === 'ensure') return { ok: true, user: cur, rv: cur.rv };
  return { ok: true };
}

const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/api/accounts' && req.method === 'POST') {
    let buf = '';
    req.on('data', (c) => buf += c);
    req.on('end', () => {
      let b = {}; try { b = JSON.parse(buf); } catch (e) {}
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(api(b)));
    });
    return;
  }
  if (u.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":false}'); }
  let p = u === '/' ? '/index.html' : u;
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(PORT, r));

/* ── 준비: 계정 하나와 기기 A 의 장부 ───────────────────────────────────── */
const UID = 'qae2e' + Math.random().toString(36).slice(2, 7);
const PASS = 's' + crypto.randomBytes(32).toString('hex');
ACC[UID] = { pass: PASS }; USR[UID] = { rv: 0 };
const DAY = '2026-12-08';
const book1 = {
  cash: 1_000_000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 10, avg: 70000 }],
  tradeLog: [{ ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 }],
  tradeArchive: {}, ipoPlans: [], intDay: '2026-12-05', savedAt: 1000,
};
const seeded = {
  acctList: [{ id: 'a1', type: 'general', no: '123-4567-8901' }], acctActive: 'a1', acctType: 'general',
  acctBooks: { a1: book1 }, cash: 1_000_000, holdings: book1.holdings, tradeLog: book1.tradeLog,
  tradeArchive: {}, ipoPlans: [], watchlist: ['005930'], watchFolders: [], savedAt: 1000,
};

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const ka = [];
page.on('request', (r) => { if (r.url().includes('/api/accounts') && r.method() === 'POST') ka.push({ keepalive: r.headers()['keep-alive'] || '', body: r.postData() || '' }); });
const pageErrs = [];
page.on('pageerror', (e) => pageErrs.push(String(e)));

await page.addInitScript(({ uid, pass, seeded }) => {
  localStorage.setItem('accounts', JSON.stringify({ [uid]: { pass, name: 'QA기기', acctPass: 'h0000000000000000', created: Date.now() } }));
  localStorage.setItem('session', JSON.stringify(uid));
  localStorage.setItem('user:' + uid, JSON.stringify(seeded));
}, { uid: UID, pass: PASS, seeded });

await page.goto('http://127.0.0.1:' + PORT + '/?e2e=1', { waitUntil: 'load' });
await page.waitForTimeout(6000);

const srvUser = () => USR[UID];
ok('A. 로그인 뒤 서버 판을 맞춘다(빈 서버 → 이 기기 것이 첫 판)', (srvUser().tradeLog || []).length === 1,
  'srv trades=' + (srvUser().tradeLog || []).length + ' rv=' + srvUser().rv);
ok('B. 서버에 장부가 올라갔다', (((srvUser().acctBooks || {}).a1 || {}).cash) === 1_000_000,
  'cash=' + (((srvUser().acctBooks || {}).a1 || {}).cash));

let team = '';
/* ── 기기 A 가 한 거래를 서버에 올린다 ─────────────────────────────────── */
const tradeNew = { ts: 5000, date: DAY, code: '005930', side: 'buy', qty: 5, price: 70000, amount: 350000, fee: 0, tax: 0 };
const book2 = Object.assign({}, book1, {
  cash: 650_000, holdings: [{ code: '005930', qty: 15, avg: 70000 }],
  tradeLog: book1.tradeLog.concat([tradeNew]), savedAt: 5000,
});
const rv0 = srvUser().rv;
const r1 = api({ action: 'sync', id: UID, pass: PASS, baseRv: rv0, user: Object.assign({}, seeded, {
  acctBooks: { a1: book2 }, cash: 650_000, holdings: book2.holdings, tradeLog: book2.tradeLog, savedAt: 5000 }) });
const rv1 = srvUser().rv;
ok('기기 A 의 거래가 서버에 저장됐다', r1.stored === 'usr' && (srvUser().tradeLog || []).length === 2, 'stored=' + r1.stored + ' rv=' + rv1);

/* ── 기기 B(이 브라우저) 가 받아 오게 한다 ─────────────────────────────── */
/* 앱이 30초마다 도는 pull 을 기다리지 않고, 화면 복귀 사건으로 같은 길을 태운다 */
await page.evaluate(() => { try { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); } catch (e) {} });
await page.waitForTimeout(4000);
const seen = await page.evaluate((uid) => {
  const u = JSON.parse(localStorage.getItem('user:' + uid) || 'null') || {};
  return { trades: (u.tradeLog || []).length, cash: u.cash, hold: ((u.holdings || [])[0] || {}).qty };
}, UID);
ok('C. 다른 기기의 거래를 받아 저장소에 반영했다', seen.trades === 2 && seen.cash === 650_000,
  JSON.stringify(seen));
team = await page.evaluate(() => (document.body.innerText || ''));
ok('C. 화면(홈 총자산)도 즉시 갱신됐다', team.includes('650,000'),
  'has650k=' + team.includes('650,000') + ' has1M=' + team.includes('1,000,000'));

/* ── 기기 B 가 옛 장부 + 새 savedAt 으로 저장을 시도(이자 정산 흉내) ───── */
const bumped = await page.evaluate(({ uid }) => {
  const key = 'user:' + uid;
  const u = JSON.parse(localStorage.getItem(key) || '{}');
  const bk = u.acctBooks.a1;
  bk.tradeLog = bk.tradeLog.slice(0, 1);              /* 옛 장부(거래 1건) */
  bk.holdings = [{ code: '005930', qty: 10, avg: 70000 }];
  bk.cash = 1_000_000; bk.intDay = '2026-12-08'; bk.savedAt = Date.now();
  u.cash = 1_000_000; u.holdings = bk.holdings; u.tradeLog = bk.tradeLog; u.savedAt = Date.now();
  localStorage.setItem(key, JSON.stringify(u));
  localStorage.removeItem('usync:' + uid);            /* 이 기기가 서버 판을 모르는 상태로 만든다 */
  return { trades: bk.tradeLog.length };
}, { uid: UID });
await page.reload({ waitUntil: 'load' });
await page.waitForTimeout(6000);
ok('D. 옛 장부로 다시 열어도 서버의 최신 거래·예수금이 남는다',
  (srvUser().tradeLog || []).length === 2 && (((srvUser().acctBooks || {}).a1 || {}).cash) === 650_000,
  'trades=' + (srvUser().tradeLog || []).length + ' cash=' + (((srvUser().acctBooks || {}).a1 || {}).cash));
const after = await page.evaluate((uid) => {
  const u = JSON.parse(localStorage.getItem('user:' + uid) || '{}');
  return { trades: (u.tradeLog || []).length, cash: u.cash };
}, UID);
ok('D. 이 기기 화면·저장소도 병합된 최신 상태로 맞춰졌다', after.trades === 2 && after.cash === 650_000, JSON.stringify(after));

/* ── E. 앱을 닫는 순간의 저장 요청 ─────────────────────────────────────── */
ka.length = 0;
/* 아직 못 올린 변경을 만들고(메모) 곧바로 닫는다 — 디바운스(4초)가 돌기 전이다 */
await page.evaluate(() => { try { window.__diag.addMemo('005930', 'e2e-flush'); window.dispatchEvent(new Event('pagehide')); } catch (e) {} });
await page.waitForTimeout(2000);
ok('E. 앱을 닫을 때 밀린 저장을 보낸다(디바운스 전)', ka.length > 0, 'n=' + ka.length +
  ' · lastBody=' + (ka.length ? (ka[ka.length - 1].body || '').slice(0, 40) : ''));

ok('F. 앱 실행 중 예외 없음', pageErrs.length === 0, pageErrs.slice(0, 2).join(' | '));

await browser.close();
srv.close();
console.log('\n' + (fail ? 'FAILED ' + fail + ' / ' : 'ALL PASS ') + (pass + fail) + ' checks');
process.exit(fail ? 1 : 0);
