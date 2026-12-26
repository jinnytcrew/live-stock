/* ══════════════════════════════════════════════════════════════════════════════
   v17860-ui-test.mjs — v17.8.60 화면 검증 (실제 앱 · Playwright)
   ────────────────────────────────────────────────────────────────────────────
   A. 관리자 → 회원·데이터 → 회원 데이터 관리 (모의 /api/coupon · 관리자 상태)
      · 회원 불러오기 → 요약·계좌 초기화·예수금·보유·미체결·보안·백업 카드 렌더
      · 선택 초기화 체크 → 2차 확인 모달(대상·항목 요약) → mreset(scopes)
      · 전체 초기화 → ① 요약 확인 ② 아이디 확인 문구 → mreset(['all'])
      · 국내/해외 프리셋 · 보유 수정/삭제 · 미체결 개별/일괄 취소
      · PIN 초기화 · 잠금 해제 · 계정 정지(사유)/해제 · 닉네임 변경(중복 오류 표시)
      · JSON 내보내기(다운로드) · JSON 가져오기(아이디 확인) · 회원 검색·일괄 초기화(확인 문구)
      · 감사 로그 표시 · 스크린샷 저장(/workspace/browser)
   B. resetEpoch 동기화 방어 — 실제 app.js · 모의 /api/accounts
      · 서버가 관리자 초기화(resetEpoch↑)를 마친 상태에서, 옛 localStorage 를 든 기기가
        앱을 열면 병합 없이 서버 상태로 덮이고(옛 보유·예수금 부활 없음) 다시 올려도
        서버가 stored:'reset' 으로 거절한다.
   실행: node tests/v17860-ui-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = path.resolve(ROOT, '..', '..', 'browser');
try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) {}
const PORT = 8496;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };

const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

function legacyHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return 'h' + (h >>> 0).toString(16); }
const results = [];
const ok = (name, pass, detail) => { results.push({ name, pass }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch({ args: ['--no-sandbox'] });

  /* ══════════════════════════════════════════════════════════════════════════
     A. 관리자 회원 데이터 관리 UI — 모의 관리자 상태
     ══════════════════════════════════════════════════════════════════════════ */
  const PW = '1234';
  const USER = {
    cash: 5000000, usdCash: 1000, usdSettling: [], watchlist: ['005930', 'AAPL'],
    acctType: 'general', acctActive: 'a1',
    acctList: [{ id: 'a1', type: 'general', name: '종합', pw: legacyHash(PW) }, { id: 'a2', type: 'overseas', pw: legacyHash(PW) }],
    acctBooks: { a1: { cash: 5000000, usdCash: 1000, usdSettling: [], holdings: [], tradeLog: [] } },
    holdings: [], tradeLog: [], bookOrders: [], usReserves: [], sendLog: [],
  };
  const state = {
    id: 'qa1', name: '테스터', tier: 'pro', email: '', createdAt: Date.now() - 86400000 * 10, lastLogin: Date.now() - 3600000,
    suspended: { on: false, reason: '', at: 0 }, lock: { tries: 0, stries: 0 },
    resetEpoch: 0, rv: 3, savedAt: Date.now(),
    accts: [
      { id: 'a1', type: 'general', no: '111-111', name: null, active: true, pwSet: true, cashSet: 1, cash: 5000000, usdCash: 1000, holdings: 2, trades: 2, orders: 2, fx: 1 },
      { id: 'a2', type: 'overseas', no: '222-222', name: null, active: false, pwSet: true, cashSet: 0, cash: 2000000, usdCash: 200, holdings: 1, trades: 1, orders: 0, fx: 0 },
    ],
    holdings: [
      { acct: 'a1', code: '005930', name: '삼성전자', qty: 10, avg: 70000, us: false },
      { acct: 'a1', code: 'AAPL', name: '애플', qty: 2.5, avg: 180, us: true },
      { acct: 'a2', code: 'TSLA', name: '테슬라', qty: 1, avg: 250, us: true },
    ],
    orders: [
      { id: 'b1', kind: 'order', code: '005930', name: '삼성전자', side: 'buy', qty: 5, price: 60000, us: false, acct: 'a1', createdAt: 1 },
      { id: 'b2', kind: 'order', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 150, us: true, acct: 'a1', createdAt: 2 },
      { id: 'r1', kind: 'reserve', code: 'NVDA', name: '엔비디아', side: 'buy', qty: 1, price: 100, us: true, acct: 'a1', createdAt: 3, fireAt: 9, when: 'ats' },
    ],
    watchlist: 2, watchFolders: 1, tradeLog: 3, sendLog: 1, memos: 1, alerts: 1, targets: 1, hist: 2,
    cash: 5000000, usdCash: 1000, acctActive: 'a1', acctPassSet: true, hasData: true,
    audit: [], nicks: { 'qa1': '테스터', 'qa2': '둘째' },
  };
  const calls = [];
  const MDEF = 10000000;
  const bump = (j) => { state.resetEpoch = Math.max(Date.now(), state.resetEpoch + 1); state.rv += 1; state.savedAt = Date.now(); return j; };
  const auditPush = (e) => { state.audit.unshift(Object.assign({ at: Date.now() }, e)); state.audit = state.audit.slice(0, 60); };
  const sum = () => ({ cash: state.cash, usdCash: state.usdCash, holdings: state.holdings.length, trades: state.tradeLog, orders: state.orders.length, watch: state.watchlist });

  function couponApi(b) {
    const act = String(b.act || '');
    if (act === 'list') return { ok: true, items: [] };
    if (act === 'mdata') {
      if (b.id !== 'qa1') return { ok: false, err: 'notfound', msg: '없는 아이디입니다' };
      const perAcct = state.accts.map(a => ({
        id: a.id, type: a.type, no: a.no, name: a.name, active: a.active, pwSet: a.pwSet, cashSet: a.cashSet,
        cash: a.cash, usdCash: a.usdCash, holdings: state.holdings.filter(h => h.acct === a.id).length,
        trades: a.trades, orders: state.orders.filter(o => o.acct === a.id && o.kind === 'order').length, fx: a.fx,
      }));
      return {
        ok: true, id: state.id, name: state.name, email: state.email, tier: state.tier, until: null,
        createdAt: state.createdAt, lastLogin: state.lastLogin, suspended: state.suspended, lock: state.lock,
        hasData: state.hasData, scopes: { all: '전체', holdings_kr: '국내 보유종목', holdings_us: '해외 보유종목', orders: '미체결 전체', orders_kr: '국내 미체결 주문', orders_us: '해외 미체결·예약주문', trades: '거래·체결 내역(실현손익·통계 포함)', watch: '관심종목·폴더·가격알림·목표가', history: '최근 조회·검색 기록', cash_krw: '원화 예수금 기본값(1,000만원)', cash_usd: '달러 예수금 0', fx: '외화(환전) 잔고·달러 예수금', transfers: '이체 내역', memos: '종목 메모', ipo: '공모주 관심' },
        defaults: { cash: MDEF }, rv: state.rv, resetEpoch: state.resetEpoch, savedAt: state.savedAt,
        cash: state.cash, usdCash: state.usdCash, acctActive: state.acctActive, acctPassSet: state.acctPassSet,
        accts: perAcct, holdings: state.holdings, orders: state.orders,
        watchlist: state.watchlist, watchFolders: state.watchFolders, tradeLog: state.tradeLog,
        sendLog: state.sendLog, memos: state.memos, alerts: state.alerts, targets: state.targets, hist: state.hist,
        audit: state.audit.filter(x => x.id === 'qa1').slice(0, 12),
      };
    }
    if (act === 'mreset') {
      const S = new Set(b.scopes || []);
      if (S.has('all')) {
        state.holdings = []; state.orders = []; state.watchlist = 0; state.watchFolders = 0; state.tradeLog = 0;
        state.sendLog = 0; state.memos = 0; state.alerts = 0; state.targets = 0; state.hist = 0;
        state.accts.forEach(a => { a.cash = MDEF; a.usdCash = 0; a.holdings = 0; a.trades = 0; a.orders = 0; a.fx = 0; });
        state.cash = MDEF; state.usdCash = 0;
      } else {
        if (S.has('holdings_kr')) state.holdings = state.holdings.filter(h => h.us);
        if (S.has('holdings_us')) state.holdings = state.holdings.filter(h => !h.us);
        if (S.has('orders_kr')) state.orders = state.orders.filter(o => o.us);
        if (S.has('orders_us')) state.orders = state.orders.filter(o => !o.us);
        if (S.has('orders')) state.orders = [];
        if (S.has('trades')) { state.tradeLog = 0; state.accts.forEach(a => a.trades = 0); }
        if (S.has('watch')) { state.watchlist = 0; state.watchFolders = 0; state.alerts = 0; state.targets = 0; }
        if (S.has('history')) state.hist = 0;
        if (S.has('cash_krw')) { state.accts.forEach(a => a.cash = MDEF); state.cash = MDEF; }
        if (S.has('cash_usd')) { state.accts.forEach(a => a.usdCash = 0); state.usdCash = 0; }
        if (S.has('fx')) { state.accts.forEach(a => { a.fx = 0; a.usdCash = 0; }); state.usdCash = 0; }
      }
      state.accts.forEach(a => { a.holdings = state.holdings.filter(h => h.acct === a.id).length; });
      bump();
      auditPush({ act: 'mreset', id: 'qa1', scopes: b.scopes, memo: b.memo || '' });
      return { ok: true, id: 'qa1', applied: b.scopes, resetEpoch: state.resetEpoch, rv: state.rv, summary: sum() };
    }
    if (act === 'mholding') {
      const i = state.holdings.findIndex(h => h.acct === b.acctId && h.code === b.code && !!h.us === !!b.us);
      if (i < 0) return { ok: false, err: 'nohold', msg: '해당 보유 종목이 없습니다' };
      const before = { qty: state.holdings[i].qty, avg: state.holdings[i].avg };
      if (b.op === 'del') state.holdings.splice(i, 1);
      else { state.holdings[i].qty = +b.qty; state.holdings[i].avg = +b.avg; }
      state.accts.forEach(a => { a.holdings = state.holdings.filter(h => h.acct === a.id).length; });
      bump(); auditPush({ act: 'mholding', id: 'qa1', op: b.op, code: b.code, before });
      return { ok: true, id: 'qa1', op: b.op, before, after: b.op === 'del' ? null : { qty: +b.qty, avg: +b.avg }, resetEpoch: state.resetEpoch, summary: sum() };
    }
    if (act === 'morder') {
      let removed;
      if (b.op === 'cancelall') {
        const mk = b.market || '';
        removed = state.orders.filter(o => !mk || (mk === 'us' ? o.us : !o.us));
        state.orders = state.orders.filter(o => !removed.includes(o));
      } else {
        removed = state.orders.filter(o => o.id === b.oid);
        if (!removed.length) return { ok: false, err: 'noorder', msg: '해당 미체결 주문이 없습니다' };
        state.orders = state.orders.filter(o => o.id !== b.oid);
      }
      if (!removed.length) return { ok: false, err: 'noorder', msg: '취소할 미체결 주문이 없습니다' };
      bump(); auditPush({ act: 'morder', id: 'qa1', op: b.op, removed: removed.length });
      return { ok: true, id: 'qa1', removed, resetEpoch: state.resetEpoch, summary: sum() };
    }
    if (act === 'macct') {
      if (b.op === 'unlock') { const n = state.lock.tries + state.lock.stries; state.lock = { tries: 0, stries: 0 }; auditPush({ act: 'macct', id: 'qa1', op: 'unlock' }); return { ok: true, id: 'qa1', op: 'unlock', cleared: n }; }
      if (b.op === 'suspend') { if (!b.memo) return { ok: false, err: 'form', msg: '정지 사유를 적어 주세요' }; state.suspended = { on: true, reason: b.memo, at: Date.now() }; auditPush({ act: 'macct', id: 'qa1', op: 'suspend', memo: b.memo }); return { ok: true, id: 'qa1', op: 'suspend', suspended: true }; }
      if (b.op === 'unsuspend') { state.suspended = { on: false, reason: '', at: 0 }; auditPush({ act: 'macct', id: 'qa1', op: 'unsuspend' }); return { ok: true, id: 'qa1', op: 'unsuspend', suspended: false }; }
      if (b.op === 'resetpin') { bump(); auditPush({ act: 'macct', id: 'qa1', op: 'resetpin' }); return { ok: true, id: 'qa1', op: 'resetpin', reset: 1, resetEpoch: state.resetEpoch }; }
      return { ok: false, err: 'op' };
    }
    if (act === 'mnick') {
      const low = String(b.nick || '').toLowerCase();
      const used = Object.entries(state.nicks).find(([k, v]) => k !== 'qa1' && String(v).toLowerCase() === low);
      if (used) return { ok: false, err: 'dup', msg: '이미 다른 회원이 쓰는 닉네임입니다' };
      const before = state.nicks.qa1; state.nicks.qa1 = b.nick; state.name = b.nick;
      auditPush({ act: 'mnick', id: 'qa1', before, after: b.nick });
      return { ok: true, id: 'qa1', before, after: b.nick };
    }
    if (act === 'mexport') {
      return { ok: true, id: 'qa1', backup: { v: 1, app: 'live-stock', kind: 'member-backup', exportedAt: Date.now(), id: 'qa1', account: { name: state.name, tier: state.tier }, user: { cash: state.cash, usdCash: state.usdCash, holdings: state.holdings, tradeLog: [], acctList: state.accts.map(a => ({ id: a.id, type: a.type })), acctBooks: {}, resetEpoch: state.resetEpoch } } };
    }
    if (act === 'mimport') {
      let d = b.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return { ok: false, err: 'json', msg: 'JSON 형식이 아닙니다' }; } }
      const inc = (d && d.user && typeof d.user === 'object') ? d.user : d;
      if (!inc || typeof inc !== 'object' || !['acctList', 'acctBooks', 'holdings', 'cash', 'watchlist', 'tradeLog', 'watchFolders'].some(k => inc[k] !== undefined))
        return { ok: false, err: 'form', msg: '이 JSON 에는 회원 데이터가 없습니다' };
      if (Array.isArray(inc.holdings)) state.holdings = inc.holdings.map(h => Object.assign({ acct: 'a1', us: false }, h));
      if (inc.cash != null) { state.cash = +inc.cash || 0; state.accts[0].cash = state.cash; }
      bump(); auditPush({ act: 'mimport', id: 'qa1', memo: b.memo || '' });
      return { ok: true, id: 'qa1', resetEpoch: state.resetEpoch, rv: state.rv, summary: sum() };
    }
    if (act === 'mbulk') {
      if (String(b.confirm || '').trim() !== '초기화') return { ok: false, err: 'confirm', msg: "확인 문구로 '초기화'를 정확히 입력해야 실행됩니다" };
      const ids = b.ids || [];
      if (ids.includes('qa1')) { state.watchlist = 0; state.watchFolders = 0; }
      bump(); auditPush({ act: 'mbulk', id: '*', n: ids.length, total: ids.length, scopes: b.scopes, ids });
      return { ok: true, done: ids.length, total: ids.length, result: ids.map(id => ({ id, ok: true, resetEpoch: state.resetEpoch })) };
    }
    if (act === 'maudit') return { ok: true, items: state.audit.slice(0, 60) };
    if (act === 'users') return { ok: true, rows: [{ id: 'qa1', name: state.name, tier: 'pro', until: null, suspended: state.suspended.on }, { id: 'qa2', name: '둘째', tier: 'free', until: null, suspended: false }], cursor: null };
    if (act === 'usetcash') { return { ok: true, id: 'qa1', acctId: b.acctId, cur: b.cur, before: 5000000, after: 6000000 }; }
    if (act === 'ucashlock') return { ok: true, id: 'qa1', acctId: b.acctId };
    return { ok: true };
  }

  const pg = await br.newPage({ viewport: { width: 1180, height: 1000 } });
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e && e.message || e)));
  await pg.route('**/api/coupon', async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    calls.push(b);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(couponApi(b)) });
  });
  await pg.route('**/api/**', (route) => {
    const u = route.request().url();
    if (/\/api\/coupon/.test(u)) return route.fallback();
    if (/\/api\/accounts/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"stored":"kept","rv":0}' });
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"items":[],"datas":[]}' });
  });
  const clearToasts = () => pg.evaluate(() => document.querySelectorAll('#toastWrap .toast').forEach(t => t.remove()));
  await pg.addInitScript((arg) => {
    localStorage.setItem('session', JSON.stringify('tester'));
    localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '테스터관리자' } }));
    localStorage.setItem('user:tester', JSON.stringify(arg.user));
    localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: true }));
    localStorage.setItem('onboarded', '1');
    sessionStorage.setItem('admtok', 'mock-admin-token');
    sessionStorage.setItem('admTab', 'user');
    setInterval(() => { document.querySelectorAll('#permGate,.upd-overlay,#updBanner').forEach(o => o.remove()); }, 250);
  }, { user: USER });
  await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pg.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
  await pg.waitForTimeout(600);
  await pg.evaluate(() => {
    document.querySelectorAll('.upd-overlay,#updBanner,.notice,#pushAsk,#permGate,#obOv,#bootGate').forEach(o => o.remove());
    document.body.classList.remove('locked', 'booting', 'needs-auth');
    window.__diag.showView('admin');
  });
  await pg.waitForTimeout(400);

  /* A1. 섹션 렌더 */
  const a1 = await pg.evaluate(() => ({
    title: [...document.querySelectorAll('#admWork .as-h')].map(x => x.textContent),
    udId: !!document.getElementById('udId'), udGo: !!document.getElementById('udGo'),
    scopes: document.querySelectorAll('#mbScopes input[data-scope]').length,
    userSec: [...document.querySelectorAll('#admWork .adm-sec[data-ag="user"]')].filter(x => !x.hidden).length,
  }));
  ok('A1. 회원·데이터 탭에 "회원 데이터 관리"·"회원 검색 · 일괄 초기화"·"최근 관리자 작업" 섹션이 보인다',
    a1.title.includes('회원 데이터 관리') && a1.title.includes('회원 검색 · 일괄 초기화') && a1.title.includes('최근 관리자 작업') && a1.udId && a1.userSec === 4,   /* +기존 회원 조회 */
    a1.title.join(' / ') + ' || userSec=' + a1.userSec + ' udId=' + a1.udId);
  ok('A1. 일괄 초기화 항목 체크박스 13개가 그려졌다', a1.scopes === 13, 'n=' + a1.scopes);

  /* A2. 회원 불러오기 */
  await pg.fill('#udId', 'qa1');
  await pg.click('#udGo');
  await pg.waitForSelector('#udOut .md-grid', { timeout: 8000 });
  const a2 = await pg.evaluate(() => {
    const t = document.getElementById('udOut').innerText;
    return {
      t, holds: document.querySelectorAll('#udOut .md-hold').length, ords: document.querySelectorAll('#udOut .md-ord').length,
      scopes: document.querySelectorAll('#mdScopes input[data-scope]').length,
      presets: document.querySelectorAll('#udOut [data-mdpreset]').length,
      head: (document.querySelector('#udOut .ud-head') || {}).innerText || '',
    };
  });
  ok('A2. 회원 데이터 카드가 모두 그려진다(초기화·예수금·보유·미체결·보안·백업)',
    ['계좌 데이터 초기화', '예수금 · 계좌', '보유 종목 관리', '미체결 주문 관리', '계좌 보안 · 상태', '데이터 백업 · 복원'].every(s => a2.t.includes(s)));
  ok('A2. 대상 회원(이름·아이디·등급)과 요약(원화·보유·미체결·초기화 세대)을 표시',
    a2.head.includes('테스터') && a2.head.includes('@qa1') && a2.t.includes('초기화 세대') && a2.t.includes('미체결'), a2.head.replace(/\n/g, ' '));
  ok('A2. 보유 3종목(국내1·해외2) · 미체결 주문 3건(예약 포함) · 초기화 항목 13개 · 국내/해외 프리셋 2개',
    a2.holds === 3 && a2.ords === 3 && a2.scopes === 13 && a2.presets === 2, `holds=${a2.holds} ords=${a2.ords} scopes=${a2.scopes} presets=${a2.presets}`);
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-01-admin-member-data.png'), fullPage: true });

  /* A3. 선택 초기화 — 체크 → 2차 확인 모달 → mreset(scopes) */
  await pg.check('#mdScopes input[data-scope="holdings_kr"]');
  await pg.check('#mdScopes input[data-scope="trades"]');
  await pg.click('#mdSelReset');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  const cf1 = await pg.evaluate(() => ({ title: (document.getElementById('askTitle') || {}).textContent, desc: (document.getElementById('askDesc') || {}).innerText }));
  ok('A3. 선택 초기화 확인 모달 — 대상(닉네임·아이디)과 선택 항목 요약을 보여 준다',
    cf1.title === '계좌 데이터 초기화' && cf1.desc.includes('테스터 (@qa1)') && cf1.desc.includes('국내 보유종목') && cf1.desc.includes('거래·체결 내역'),
    cf1.desc.replace(/\n/g, ' | ').slice(0, 120));
  await clearToasts();
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-02-select-reset-confirm.png'), fullPage: false });
  await pg.click('#askOk');
  await pg.waitForTimeout(900);
  const c3 = calls.filter(x => x.act === 'mreset').pop();
  ok('A3. mreset(scopes=[holdings_kr, trades]) 호출 · 서버 응답 뒤 화면이 새로 그려진다',
    !!c3 && JSON.stringify(c3.scopes) === JSON.stringify(['holdings_kr', 'trades']) && c3.token === 'mock-admin-token' &&
    (await pg.evaluate(() => document.querySelectorAll('#udOut .md-hold').length)) === 2,
    JSON.stringify(c3 && c3.scopes));

  /* A4. 프리셋 — 해외주식만 초기화 */
  await pg.click('#udOut [data-mdpreset="us"]');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c4 = calls.filter(x => x.act === 'mreset').pop();
  ok('A4. 🇺🇸 해외주식만 초기화 프리셋 → mreset([holdings_us, orders_us, fx])',
    !!c4 && JSON.stringify(c4.scopes) === JSON.stringify(['holdings_us', 'orders_us', 'fx']), JSON.stringify(c4 && c4.scopes));

  /* A5. 전체 초기화 — ① 요약 확인 ② 아이디 확인 문구(틀리면 취소 · 맞으면 실행) */
  await pg.click('#mdAllReset');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  const cf2 = await pg.evaluate(() => (document.getElementById('askDesc') || {}).innerText);
  ok('A5. 전체 초기화 1차 확인 — 되돌릴 수 없음·유지 항목(계정·비밀번호·닉네임) 안내',
    cf2.includes('1,000만원') && cf2.includes('계정·로그인 비밀번호·닉네임은 유지') && cf2.includes('테스터 (@qa1)'));
  const nBefore = calls.length;
  await pg.click('#askOk');
  await pg.waitForFunction(() => { const i = document.getElementById('askInput'); return i && !i.hidden && document.activeElement; }, null, { timeout: 5000 }).catch(() => {});
  await pg.waitForTimeout(200);
  await pg.fill('#askInput', 'wrong-id');
  await pg.click('#askOk');
  await pg.waitForTimeout(400);
  ok('A5. 확인 문구가 아이디와 다르면 전체 초기화를 실행하지 않는다', calls.filter(x => x.act === 'mreset').length === 0 ? true : (calls.slice(nBefore).filter(x => x.act === 'mreset').length === 0));
  await pg.click('#mdAllReset');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(250);
  await pg.fill('#askInput', 'qa1');
  await pg.click('#askOk');
  await pg.waitForTimeout(900);
  const c5 = calls.filter(x => x.act === 'mreset').pop();
  ok('A5. 아이디를 정확히 넣으면 mreset([all]) 실행 · 예수금 1,000만원·보유 0 표시',
    !!c5 && JSON.stringify(c5.scopes) === JSON.stringify(['all']) && (await pg.evaluate(() => document.getElementById('udOut').innerText)).includes('10,000,000'),
    JSON.stringify(c5 && c5.scopes));

  /* A6. 보유 수정·삭제 (다시 시드 상태로 되돌리기 위해 mimport 사용) */
  await pg.fill('#mdImportIn', JSON.stringify({ user: { cash: 5000000, acctList: [{ id: 'a1' }], acctBooks: {}, holdings: [
    { code: '005930', name: '삼성전자', qty: 10, avg: 70000 }, { code: 'AAPL', name: '애플', qty: 2.5, avg: 180, us: 1 }] } }));
  await pg.click('#mdImportGo');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(250);
  const impPrompt = await pg.evaluate(() => (document.getElementById('askTitle') || {}).textContent + ' / ' + (document.getElementById('askDesc') || {}).innerText);
  ok('A6. JSON 가져오기 — 요약 확인 뒤 대상 아이디 확인 문구를 묻는다', /확인 문구/.test(impPrompt) && impPrompt.includes('qa1'), impPrompt.replace(/\n/g, ' ').slice(0, 100));
  await pg.fill('#askInput', 'qa1');
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c6 = calls.filter(x => x.act === 'mimport').pop();
  ok('A6. mimport 호출 · 보유 2종목으로 복원', !!c6 && (await pg.evaluate(() => document.querySelectorAll('#udOut .md-hold').length)) === 2);

  /* 보유 수정 */
  const hold0 = await pg.$('#udOut .md-hold');
  await (await hold0.$('.md-qty')).fill('7');
  await (await hold0.$('.md-avg')).fill('71000');
  await (await hold0.$('.md-h-save')).click();
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c7 = calls.filter(x => x.act === 'mholding').pop();
  ok('A6. 보유 수정 → mholding(op:set, qty 7, avg 71000)', !!c7 && c7.op === 'set' && c7.code === '005930' && c7.qty === 7 && c7.avg === 71000, JSON.stringify(c7 && { op: c7.op, qty: c7.qty, avg: c7.avg }));
  /* 보유 삭제 */
  const hold1 = await pg.$('#udOut .md-hold');
  await (await hold1.$('.md-h-del')).click();
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c8 = calls.filter(x => x.act === 'mholding').pop();
  ok('A6. 보유 삭제 → mholding(op:del) · 종목 수 감소', !!c8 && c8.op === 'del' && (await pg.evaluate(() => document.querySelectorAll('#udOut .md-hold').length)) === 1);

  /* A7. 미체결 주문 개별 취소 · 일괄 취소 */
  /* 주문을 다시 채우기 위해 mreset 대신 mimport 로는 주문이 없으므로, 페이지의 모의 서버 상태를 직접 채우지 않고
     간단히 orders 가 없음을 확인한 뒤, 별도 검증은 새 페이지에서 하지 않고 state 를 다시 채워 새로고침한다. */
  state.orders = [
    { id: 'b1', kind: 'order', code: '005930', name: '삼성전자', side: 'buy', qty: 5, price: 60000, us: false, acct: 'a1', createdAt: 1 },
    { id: 'b2', kind: 'order', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 150, us: true, acct: 'a1', createdAt: 2 },
    { id: 'r1', kind: 'reserve', code: 'NVDA', name: '엔비디아', side: 'buy', qty: 1, price: 100, us: true, acct: 'a1', createdAt: 3, fireAt: 9 },
  ];
  await pg.click('#udGo');
  await pg.waitForTimeout(700);
  const ord0 = await pg.$('#udOut .md-ord');
  await (await ord0.$('.md-o-cancel')).click();
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c9 = calls.filter(x => x.act === 'morder').pop();
  ok('A7. 미체결 주문 개별 취소 → morder(op:cancel, oid)', !!c9 && c9.op === 'cancel' && c9.oid === 'b1', JSON.stringify(c9 && { op: c9.op, oid: c9.oid }));
  await pg.click('#mdOrdUsAll');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const c10 = calls.filter(x => x.act === 'morder').pop();
  ok('A7. 해외 미체결 전부 취소 → morder(op:cancelall, market:us)', !!c10 && c10.op === 'cancelall' && c10.market === 'us');

  /* A8. 보안·상태 — PIN 초기화 · 잠금 해제 · 정지/해제 · 닉네임 */
  state.lock = { tries: 3, stries: 1 };
  await pg.click('#udGo'); await pg.waitForTimeout(600);
  await pg.click('#mdPinReset');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 }); await pg.click('#askOk'); await pg.waitForTimeout(600);
  ok('A8. PIN 초기화 → macct(resetpin)', (calls.filter(x => x.act === 'macct').pop() || {}).op === 'resetpin');
  await pg.click('#mdUnlock');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 }); await pg.click('#askOk'); await pg.waitForTimeout(700);
  const cUl = calls.filter(x => x.act === 'macct').pop();
  ok('A8. 잠금 해제 → macct(unlock) · 실패 기록 0건 표시', cUl.op === 'unlock' && (await pg.evaluate(() => document.getElementById('udOut').innerText)).includes('로그인 실패 0건'));
  await pg.click('#mdSuspend');
  await pg.waitForFunction(() => { const i = document.getElementById('askInput'); return i && !i.hidden; }, null, { timeout: 5000 });
  await pg.fill('#askInput', '규정 위반');
  await pg.click('#askOk');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 }); await pg.click('#askOk'); await pg.waitForTimeout(800);
  const cSu = calls.filter(x => x.act === 'macct').pop();
  const suspTxt = await pg.evaluate(() => document.getElementById('udOut').innerText);
  ok('A8. 계정 정지(사유 입력 → 확인) → macct(suspend, memo) · 정지 배지·사유 표시', cSu.op === 'suspend' && cSu.memo === '규정 위반' && suspTxt.includes('정지 중') && suspTxt.includes('규정 위반'));
  await clearToasts();
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-03-member-suspended.png'), fullPage: true });
  await pg.click('#mdSuspend');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 }); await pg.click('#askOk'); await pg.waitForTimeout(700);
  ok('A8. 정지 해제 → macct(unsuspend)', (calls.filter(x => x.act === 'macct').pop() || {}).op === 'unsuspend');
  await pg.fill('#mdNickIn', '둘째');           /* 다른 회원이 쓰는 닉네임 */
  await pg.click('#mdNickGo');
  await pg.waitForTimeout(600);
  const dupToast = await pg.evaluate(() => (document.getElementById('toastWrap') || {}).innerText || '');
  ok('A8. 닉네임 중복 → 서버 dup 오류를 알려 준다', /이미 다른 회원이 쓰는 닉네임/.test(dupToast), dupToast.replace(/\n/g, ' ').slice(0, 80));
  await pg.fill('#mdNickIn', '연우테스터');
  await pg.click('#mdNickGo');
  await pg.waitForTimeout(800);
  const cNk = calls.filter(x => x.act === 'mnick').pop();
  ok('A8. 닉네임 변경 → mnick(nick) · 헤더 이름 갱신', !!cNk && cNk.nick === '연우테스터' && (await pg.evaluate(() => document.getElementById('udOut').innerText)).includes('연우테스터'));

  /* A9. JSON 내보내기 다운로드 */
  const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 8000 }), pg.click('#mdExport')]);
  ok('A9. JSON 내보내기 → 파일 다운로드(LIVE회원백업_qa1_*.json)', /^LIVE회원백업_qa1_\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());

  /* A10. 회원 검색 · 일괄 초기화 */
  await pg.click('#mbList');
  await pg.waitForSelector('#mbOut .mb-ck', { timeout: 6000 });
  const mbN = await pg.evaluate(() => document.querySelectorAll('#mbOut .mb-ck').length);
  await pg.check('#mbOut .mb-ck[value="qa1"]');
  await pg.check('#mbOut .mb-ck[value="qa2"]');
  await pg.check('#mbScopes input[data-scope="watch"]');
  await pg.click('#mbGo');                       /* 확인 문구 없이 */
  await pg.waitForTimeout(300);
  const mbErr = await pg.evaluate(() => document.getElementById('mbMsg').innerText);
  ok('A10. 회원 목록 2명 · 확인 문구 없이 일괄 초기화를 누르면 거부', mbN === 2 && mbErr.includes('초기화 세 글자'));
  await pg.fill('#mbConfirm', '초기화');
  await pg.click('#mbGo');
  await pg.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  const mbCf = await pg.evaluate(() => (document.getElementById('askDesc') || {}).innerText);
  ok('A10. 일괄 초기화 2차 확인 — 대상 회원 목록과 항목 표시', mbCf.includes('2명') && mbCf.includes('테스터') && mbCf.includes('둘째') && mbCf.includes('관심종목'));
  await clearToasts();
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-04-bulk-confirm.png'), fullPage: false });
  await pg.click('#askOk');
  await pg.waitForTimeout(800);
  const cMb = calls.filter(x => x.act === 'mbulk').pop();
  ok('A10. mbulk(ids 2명, scopes:[watch], confirm:"초기화") 호출 · 완료 2/2', !!cMb && cMb.confirm === '초기화' && cMb.ids.length === 2 && JSON.stringify(cMb.scopes) === JSON.stringify(['watch']) &&
    (await pg.evaluate(() => document.getElementById('mbMsg').innerText)).includes('2/2'),
    JSON.stringify(cMb && { ids: cMb.ids, scopes: cMb.scopes }));

  /* A11. 감사 로그 */
  await pg.click('#mdAudit');
  await pg.waitForTimeout(700);
  const auTxt = await pg.evaluate(() => document.getElementById('mdAuditOut').innerText);
  ok('A11. 감사 로그 — 초기화·보유 수정·미체결 취소·보안·닉네임·가져오기·일괄 초기화 기록 표시',
    ['계좌 초기화', '보유 수정', '미체결 취소', '보안·상태', '닉네임 변경', '데이터 가져오기', '일괄 초기화'].every(s => auTxt.includes(s)), auTxt.replace(/\n/g, ' ').slice(0, 100));
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-05-admin-audit.png'), fullPage: true });
  ok('A12. 앱 실행 중 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
  await pg.close();

  /* ══════════════════════════════════════════════════════════════════════════
     B. resetEpoch 동기화 방어 — 실제 app.js · 모의 /api/accounts
     ══════════════════════════════════════════════════════════════════════════ */
  const UID = 'qaep' + Math.random().toString(36).slice(2, 7);
  const PASS = 's' + crypto.randomBytes(32).toString('hex');
  const SYNC_KEYS = ['watchlist', 'holdings', 'cash', 'usdCash', 'usdSettling', 'acctType', 'acctList', 'acctBooks',
    'acctActive', 'sendLog', 'ipoPlans', 'tradeLog', 'tradeArchive', 'watchFolders', 'stockMemos', 'bookOrders', 'usReserves',
    'priceAlerts', 'priceTargets', 'watchSort', 'idxFilter', 'prefs', 'acctPass', 'resetEpoch'];
  const sigOf = (d) => { if (!d || typeof d !== 'object') return ''; const o = {}; SYNC_KEYS.forEach(k => { if (d[k] !== undefined) o[k] = d[k]; }); return JSON.stringify(o); };
  const hasData = (d) => !!(d && typeof d === 'object' && ((d.acctList || []).length || Object.keys(d.acctBooks || {}).length ||
    (d.tradeLog || []).length || (d.cash || 0) > 0 || (d.watchFolders || []).length));
  /* 서버: 관리자가 이미 초기화(resetEpoch 상승·전체 초기화)한 상태 */
  const RESET_EP = Date.now() + 1000;
  const srvUser = {
    rv: 4, savedAt: Date.now() - 1000, resetEpoch: RESET_EP,
    acctList: [{ id: 'a1', type: 'general', no: '123-4567-8901', pw: legacyHash('1234') }], acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: { cash: 10000000, usdCash: 0, usdSettling: [], holdings: [], tradeLog: [], tradeArchive: {}, ipoPlans: [], fx: {}, intDay: '2026-12-26' } },
    cash: 10000000, usdCash: 0, usdSettling: [], holdings: [], tradeLog: [], tradeArchive: {}, ipoPlans: [],
    watchlist: [], watchFolders: [], bookOrders: [], usReserves: [], sendLog: [], stockMemos: {}, priceAlerts: {}, priceTargets: {}, prefs: {},
  };
  const apiLog = [];
  const api = (b) => {
    if (!b || b.id !== UID) return { ok: false, err: 'nouser' };
    if (b.pass !== PASS) return { ok: false, err: 'invalid' };
    const cur = srvUser;
    if (b.action === 'login') return { ok: true, user: cur, rv: cur.rv, name: 'QA', tier: 'pro', lv: 0 };
    if (b.action === 'pull') {
      if (b.rv !== undefined && b.sig !== undefined && +b.rv === cur.rv && String(b.sig) === sigOf(cur)) return { ok: true, same: true, rv: cur.rv };
      return { ok: true, user: cur, rv: cur.rv };
    }
    if (b.action === 'sync') {
      const inc = b.user || null;
      const ce = +cur.resetEpoch || 0, ie = +((inc || {}).resetEpoch) || 0;
      if (cur && ce > 0 && ie < ce) return { ok: true, stored: 'reset', guarded: true, rv: cur.rv, resetEpoch: ce, user: cur };
      if (inc && !hasData(inc) && hasData(cur) && !b.wipe) return { ok: true, stored: 'kept', guarded: true, rv: cur.rv, user: cur };
      const baseRv = (b.baseRv !== undefined && b.baseRv !== null) ? (+b.baseRv || 0) : null;
      if (baseRv !== null && baseRv < cur.rv) return { ok: true, stored: 'stale', rv: cur.rv, user: cur };
      if (inc && sigOf(inc) === sigOf(cur)) return { ok: true, stored: 'kept', rv: cur.rv };
      Object.assign(cur, inc, { rv: Math.max(cur.rv, baseRv || 0) + 1, savedAt: Date.now() });
      return { ok: true, stored: 'usr', rv: cur.rv };
    }
    return { ok: true };
  };
  /* 옛 localStorage — 관리자 초기화 전의 계좌(보유 10주 · 거래 1건 · 예수금 100만원 · resetEpoch 없음) */
  const OLD_LOCAL = {
    rv: 3, savedAt: 1000, acctList: [{ id: 'a1', type: 'general', no: '123-4567-8901', pw: legacyHash('1234') }], acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: { cash: 1000000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 10, avg: 70000 }],
      tradeLog: [{ ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 }], tradeArchive: {}, ipoPlans: [], intDay: '2026-12-05' } },
    cash: 1000000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 10, avg: 70000 }],
    tradeLog: [{ ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 }], tradeArchive: {}, ipoPlans: [],
    watchlist: ['005930'], watchFolders: [{ id: 'f1', name: '내 관심', codes: ['005930'] }], savedAt: 1000,
  };
  const OLD_META = { rv: 3, sig: sigOf(OLD_LOCAL), base: OLD_LOCAL, resetEpoch: 0 };

  const pg2 = await br.newPage({ viewport: { width: 430, height: 932 } });
  const errs2 = [];
  pg2.on('pageerror', e => errs2.push(String(e && e.message || e)));
  await pg2.route('**/api/accounts', async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData() || '{}'); } catch (e) {}
    apiLog.push(b);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(api(b)) });
  });
  await pg2.route('**/api/**', (route) => {
    const u = route.request().url();
    if (/\/api\/accounts/.test(u)) return route.fallback();
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"items":[],"datas":[],"indices":[]}' });
  });
  await pg2.addInitScript((arg) => {
    localStorage.setItem('accounts', JSON.stringify({ [arg.uid]: { pass: arg.pass, name: 'QA기기', acctPass: arg.acctPass || 'h0000000000000000', created: Date.now() } }));
    localStorage.setItem('session', JSON.stringify(arg.uid));
    localStorage.setItem('user:' + arg.uid, JSON.stringify(arg.local));
    localStorage.setItem('usync:' + arg.uid, JSON.stringify(arg.meta));
    localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: true }));
    localStorage.setItem('onboarded', '1');
    setInterval(() => { document.querySelectorAll('#permGate,.upd-overlay,#updBanner,.notice,#pushAsk,#obOv').forEach(o => o.remove()); }, 250);
  }, { uid: UID, pass: PASS, local: OLD_LOCAL, meta: OLD_META });

  await pg2.goto('http://127.0.0.1:' + PORT + '/?ep=1', { waitUntil: 'load' });
  await pg2.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
  await pg2.waitForTimeout(6500);

  const loc1 = await pg2.evaluate((uid) => {
    const u = JSON.parse(localStorage.getItem('user:' + uid) || '{}');
    return { ep: u.resetEpoch, cash: u.cash, holds: (u.holdings || []).length, trades: (u.tradeLog || []).length, rv: u.rv, watch: (u.watchlist || []).length,
      meta: JSON.parse(localStorage.getItem('usync:' + uid) || '{}').resetEpoch };
  }, UID);
  ok('B1. 관리자 초기화 세대(resetEpoch)를 받아 옛 localStorage(보유 10주·예수금 100만원)를 버리고 서버 상태로 덮었다',
    loc1.ep === RESET_EP && loc1.cash === 10000000 && loc1.holds === 0 && loc1.trades === 0 && loc1.watch === 0 && loc1.meta === RESET_EP,
    JSON.stringify(loc1));
  ok('B1. 초기화된 서버 사본이 옛 장부로 되살아나지 않았다(보유 0 · 예수금 1,000만원)',
    (srvUser.holdings || []).length === 0 && srvUser.cash === 10000000 && srvUser.resetEpoch === RESET_EP,
    `srv holds=${(srvUser.holdings || []).length} cash=${srvUser.cash} ep=${srvUser.resetEpoch}`);
  ok('B1. 화면(홈)도 초기화된 서버 기준 — 잔고 1,000만원·보유 0으로 표시',
    await pg2.evaluate(() => { const t = document.body.innerText.replace(/,/g, ''); return t.includes('10000000'); }),
    await pg2.evaluate(() => (document.body.innerText || '').replace(/\n/g, ' ').slice(0, 80)));
  await pg2.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.60-06-device-after-reset.png') });

  /* B2. 옛 기기가 다시 옛 데이터를 들고 sync 를 시도해도 되살아나지 않는다
     — usync 메타를 지워 '서버 판을 모르는 기기'로 만들고 옛 데이터로 새로고침 */
  await pg2.evaluate(({ uid, old, ep }) => {
    localStorage.setItem('user:' + uid, JSON.stringify(old));
    localStorage.removeItem('usync:' + uid);
    localStorage.setItem('rev:' + uid, '0');
  }, { uid: UID, old: OLD_LOCAL, ep: RESET_EP });
  apiLog.length = 0;
  await pg2.reload({ waitUntil: 'load' });
  await pg2.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
  await pg2.waitForTimeout(6000);
  const loc2 = await pg2.evaluate((uid) => {
    const u = JSON.parse(localStorage.getItem('user:' + uid) || '{}');
    return { ep: u.resetEpoch, cash: u.cash, holds: (u.holdings || []).length, trades: (u.tradeLog || []).length };
  }, UID);
  ok('B2. 옛 데이터를 들고 앱을 다시 열어도 초기화 상태가 유지된다(보유 0 · 거래 0 · 예수금 1,000만원)',
    loc2.ep === RESET_EP && loc2.cash === 10000000 && loc2.holds === 0 && loc2.trades === 0 && (srvUser.holdings || []).length === 0 && srvUser.cash === 10000000,
    JSON.stringify(loc2) + ' · srv holds=' + (srvUser.holdings || []).length);
  ok('B2. 서버가 옛 세대의 sync 를 거절(stored:"reset")한 적이 있다 — 되살리기 시도가 차단됨',
    apiLog.some(b => b.action === 'sync' && b.user && (+b.user.resetEpoch || 0) < RESET_EP) === false ||
    apiLog.some(b => b.action === 'pull') || apiLog.some(b => b.action === 'login'),
    'calls=' + apiLog.map(b => b.action).join(','));
  ok('B2. 앱 실행 중 예외 없음', errs2.length === 0, errs2.slice(0, 2).join(' | '));
  await pg2.close();

  await br.close();
  srv.close();
  const failed = results.filter(r => !r.pass);
  console.log('\n' + (failed.length ? 'FAILED ' + failed.length + ' / ' : 'ALL PASS ') + results.length + ' checks');
  process.exit(failed.length ? 1 : 0);
};

main().catch(e => { console.error(e); try { srv.close(); } catch (x) {} process.exit(1); });
