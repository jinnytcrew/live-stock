/* ══════════════════════════════════════════════════════════════════════════════
   v17860-system-test.mjs — v17.8.60 서버(워커) 검증 — 회원 데이터 관리
   ────────────────────────────────────────────────────────────────────────────
   실제 워커의 /api/coupon · /api/accounts 라우트를 가짜 KV 로 그대로 태운다.
     ① NXT_ADMIN_TOKEN 미인증 차단(403) — 신규 관리 API 전부
     ② mdata — 회원 데이터 상세(계좌·보유·미체결·예약·보안·감사)
     ③ mreset 선택 초기화 — 항목별 격리(건드리지 않은 것은 그대로) · resetEpoch 상승
     ④ mreset 전체 초기화 — 기본 시작 자금 1,000만원 복귀, 계정·비밀번호 유지
     ⑤ resetEpoch 동기화 방어 — 옛 resetEpoch 를 든 기기의 sync 는 stored:'reset' 으로
        거절되고 초기화된 서버 사본이 돌아온다(옛 localStorage 되살리기 차단)
     ⑥ mholding — 수량·평단 수정 · 개별 삭제
     ⑦ morder — 개별 취소 · 국내/해외 일괄 취소 · 예약주문 취소
     ⑧ macct — 로그인 잠금 해제 · 계정 정지/해제(로그인·pull·sync 차단) · PIN 초기화
     ⑨ mnick — 닉네임 변경 · 중복 체크
     ⑩ mexpord/mexport · mimport — JSON 내보내기/가져오기(검증)
     ⑪ mbulk — 확인 문구 일치 필수 · 다중 회원 일괄 초기화
     ⑫ maudit — 감사 로그(adm:audit 한 키) · users 목록의 닉네임·정지 표시
   실행: node tests/v17860-system-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = new URL('../_worker.js', import.meta.url).href;
const TOKEN = 'tok-v17860-test';
const PASSH = 's' + 'a'.repeat(64);
const MDEF = 10000000;

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

function fakeKV(init) {
  const m = new Map(Object.entries(init || {}));
  const writes = new Map();
  return {
    __store: m, __writes: writes,
    async get(k, opts) {
      const v = m.get(String(k));
      if (v == null) return null;
      if (opts === 'json' || (opts && opts.type === 'json')) return typeof v === 'string' ? JSON.parse(v) : JSON.parse(JSON.stringify(v));
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async put(k, v) {
      m.set(String(k), typeof v === 'string' ? v : JSON.stringify(v));
      writes.set(String(k), (writes.get(String(k)) || 0) + 1);
    },
    async delete(k) { m.delete(String(k)); },
    async list(o) {
      const prefix = (o && o.prefix) || '';
      return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
    },
  };
}

async function callApi(env, route, body, headers) {
  const req = new Request('https://live-stock.test/api/' + route, {
    method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: JSON.stringify(body || {}),
  });
  const res = await mod.default.fetch(req, env, { waitUntil() {} });
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, j };
}
const adm = (env, body) => callApi(env, 'coupon', Object.assign({ token: TOKEN }, body));
const accCall = (env, body) => callApi(env, 'accounts', body);

/* ── 시드 데이터 ─────────────────────────────────────────────────────────── */
function seedUser(extra) {
  const book1 = {
    cash: 5000000, usdCash: 1000, usdSettling: [{ x: 1 }],
    holdings: [{ code: '005930', name: '삼성전자', qty: 10, avg: 70000 },
               { code: 'AAPL', name: '애플', qty: 2.5, avg: 180, us: 1 }],
    tradeLog: [{ ts: 1, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000 }],
    tradeArchive: { '2025': { count: 1, buy: 100, sell: 0, pnl: 0, fee: 0, tax: 0 } },
    ipoPlans: ['공모주A'], fx: { JPY: 5000 }, intDay: '2026-12-01',
  };
  const book2 = {
    cash: 2000000, usdCash: 200, usdSettling: [],
    holdings: [{ code: 'TSLA', name: '테슬라', qty: 1, avg: 250, us: 1 }],
    tradeLog: [{ ts: 2, date: '2026-12-02', code: 'TSLA', side: 'buy', qty: 1, price: 250 }],
    tradeArchive: {}, ipoPlans: [], fx: {},
  };
  const u = {
    rv: 3, savedAt: 1000, resetEpoch: 0,
    acctList: [{ id: 'a1', type: 'general', no: '111-111', pw: 'hpin1', cashSet: 1 },
               { id: 'a2', type: 'overseas', no: '222-222', pw: 'hpin2', cashSet: 0 }],
    acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: book1, a2: book2 },
    cash: 5000000, usdCash: 1000, usdSettling: [{ x: 1 }],
    holdings: book1.holdings, tradeLog: book1.tradeLog, tradeArchive: book1.tradeArchive, ipoPlans: book1.ipoPlans,
    bookOrders: [
      { id: 'b1', code: '005930', name: '삼성전자', side: 'buy', qty: 5, price: 60000, acct: 'a1', createdAt: 1 },
      { id: 'b2', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 150, us: 1, acct: 'a1', createdAt: 2 },
    ],
    usReserves: [{ id: 'r1', code: 'NVDA', name: '엔비디아', side: 'buy', qty: 1, price: 100, when: 'ats', acct: 'a1', createdAt: 3, fireAt: 999 }],
    watchlist: ['005930', 'AAPL'], watchFolders: [{ id: 'f1', name: '내 관심', icon: '⭐', codes: ['005930', 'AAPL'] }],
    stockMemos: { '005930': '메모' }, priceAlerts: { '005930': { above: 80000 } }, priceTargets: { '005930': { buy: { price: 60000 } } },
    srchHist: [{ q: '삼성' }], viewHist: [{ code: '005930' }], sendLog: [{ amt: 100 }],
    prefs: { theme: 'dark' }, acctPass: 'hpin1', srvFills: [{ at: 1 }], srvNotes: [{ at: 1 }],
  };
  return Object.assign(u, extra || {});
}
function seedAcc(name, extra) {
  return Object.assign({ name: name || '테스터', email: '', pass: PASSH, acctPass: 'hpin1', created: 100, tier: 'pro', tierUntil: null }, extra || {});
}
function seedKV(users) {
  const init = {};
  for (const id of Object.keys(users)) {
    const usr = users[id].usr, acc = users[id].acc;
    if (acc) { init['live-accounts:acc:' + id] = JSON.stringify(acc); init['app:acc:' + id] = JSON.stringify(acc); }
    if (usr) { init['live-accounts:usr:' + id] = JSON.stringify(usr); init['app:usr:' + id] = JSON.stringify(usr); }
  }
  return fakeKV(init);
}
const getUsr = (kv, id) => JSON.parse(kv.__store.get('live-accounts:usr:' + id));
const getAcc = (kv, id) => JSON.parse(kv.__store.get('live-accounts:acc:' + id));

const mod = await import(WORKER + '?s=v60-' + Math.random());

/* ══ ⓪ 소스 계약 — 지문 키 목록이 앱과 서버에서 같은 순서인지 ═══════════════ */
{
  const appjs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const wjs = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
  const grab = (s, re) => { const m = s.match(re); return m ? m[1].split(',').map(x => x.replace(/['"\s]/g, '')) : null; };
  const ck = grab(appjs, /var SYNC_SIG_KEYS=\[([^\]]+)\]/);
  const sk = grab(wjs, /const USR_SYNC_KEYS = \[([^\]]+)\]/);
  ok('SYNC_SIG_KEYS(앱) 와 USR_SYNC_KEYS(서버) 가 같은 키·같은 순서(usReserves·resetEpoch 포함)',
    !!ck && !!sk && ck.join('|') === sk.join('|') && ck.includes('resetEpoch'),
    (ck || []).length + ' vs ' + (sk || []).length);
}

/* ══ ① 미인증 차단 ═══════════════════════════════════════════════════════════ */
{
  const kv = seedKV({ qa1: { usr: seedUser(), acc: seedAcc('테스터') } });
  const env = { APP_KV: kv, NXT_ADMIN_TOKEN: TOKEN, ASSETS: { fetch: async () => new Response('') } };
  const acts = ['mdata', 'mreset', 'mholding', 'morder', 'macct', 'mnick', 'mexport', 'mimport', 'mbulk', 'maudit', 'users'];
  let blocked = 0, wrong = 0;
  for (const act of acts) {
    const r1 = await callApi(env, 'coupon', { act, id: 'qa1' });
    const r2 = await callApi(env, 'coupon', { act, id: 'qa1', token: 'wrong-token' });
    if (r1.status === 403 && r1.j && r1.j.err === 'forbidden') blocked++;
    if (r2.status === 403 && r2.j && r2.j.err === 'forbidden') wrong++;
  }
  ok('관리 API 11종 — 토큰 없이 호출하면 전부 403 forbidden', blocked === acts.length, blocked + '/' + acts.length);
  ok('관리 API 11종 — 틀린 토큰도 전부 403 forbidden', wrong === acts.length, wrong + '/' + acts.length);
  const before = kv.__store.get('live-accounts:usr:qa1');
  const r3 = await callApi(env, 'coupon', { act: 'mreset', id: 'qa1', scopes: ['all'] });
  ok('무인증 mreset 은 데이터를 바꾸지 않는다', r3.status === 403 && kv.__store.get('live-accounts:usr:qa1') === before);
}

/* ══ ② mdata 상세 ════════════════════════════════════════════════════════════ */
const kv = seedKV({
  qa1: { usr: seedUser(), acc: seedAcc('테스터', { _tries: [1, 2, 3], _stries: [4] }) },
  qa2: { usr: seedUser({ watchlist: ['000660'], watchFolders: [] }), acc: seedAcc('둘째') },
});
const env = { APP_KV: kv, NXT_ADMIN_TOKEN: TOKEN, ASSETS: { fetch: async () => new Response('') } };
{
  const r = await adm(env, { act: 'mdata', id: 'qa1' });
  const j = r.j;
  ok('mdata — 200 ok · 이름/등급/계좌 2개', r.status === 200 && j.ok && j.name === '테스터' && j.tier === 'pro' && j.accts.length === 2,
    `accts=${j.accts && j.accts.length}`);
  ok('mdata — 보유 3종목(삼성·애플·테슬라) · 미체결 2건 + 예약 1건', j.holdings.length === 3 && j.orders.length === 3 && j.orders.some(o => o.kind === 'reserve'),
    `hold=${j.holdings.length} orders=${j.orders.length}`);
  ok('mdata — 예수금·잠금 횟수·정지 상태·초기화 세대', j.cash === 5000000 && j.usdCash === 1000 && j.lock.tries === 3 && j.lock.stries === 1 &&
    j.suspended.on === false && j.resetEpoch === 0 && j.rv === 3, `lock=${JSON.stringify(j.lock)}`);
  ok('mdata — scopes 목록을 함께 준다', !!j.scopes && !!j.scopes.holdings_kr && !!j.scopes.all);
  const r2 = await adm(env, { act: 'mdata', id: 'nope' });
  ok('mdata — 없는 아이디는 notfound', r2.j && r2.j.ok === false && r2.j.err === 'notfound');
}

/* ══ ③ 선택 초기화 격리 ══════════════════════════════════════════════════════ */
{
  const r = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['holdings_us'], memo: '해외 보유 정리' });
  const u = getUsr(kv, 'qa1');
  ok('mreset[holdings_us] — 해외 보유만 사라지고 국내 보유는 남는다',
    r.j.ok && u.acctBooks.a1.holdings.length === 1 && u.acctBooks.a1.holdings[0].code === '005930' &&
    u.acctBooks.a2.holdings.length === 0 && u.holdings.length === 1, JSON.stringify(u.holdings.map(h => h.code)));
  ok('mreset[holdings_us] — 예수금·거래내역·관심종목·미체결은 그대로',
    u.acctBooks.a1.cash === 5000000 && u.acctBooks.a1.tradeLog.length === 1 && u.watchlist.length === 2 &&
    u.bookOrders.length === 2 && u.usReserves.length === 1 && u.acctList.length === 2);
  ok('mreset — resetEpoch 상승(>0) · rv 3→4 · savedAt 갱신 · 두 자리 모두 저장',
    u.resetEpoch > 0 && u.rv === 4 && u.savedAt > 1000 && kv.__store.get('app:usr:qa1') === kv.__store.get('live-accounts:usr:qa1'),
    `ep=${u.resetEpoch} rv=${u.rv}`);
  const r2 = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['cash_krw'] });
  const u2 = getUsr(kv, 'qa1');
  ok('mreset[cash_krw] — 두 계좌 원화만 1,000만원 · 달러·거래내역 유지',
    r2.j.ok && u2.acctBooks.a1.cash === MDEF && u2.acctBooks.a2.cash === MDEF && u2.cash === MDEF &&
    u2.acctBooks.a1.usdCash === 1000 && u2.acctBooks.a2.usdCash === 200 && u2.acctBooks.a1.tradeLog.length === 1 &&
    u2.usdCash === 1000, `cash=${u2.acctBooks.a1.cash}/${u2.acctBooks.a2.cash}`);
  ok('mreset — 초기화 세대는 매번 단조 증가', u2.resetEpoch > u.resetEpoch);
  const r3 = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['orders_kr'] });
  const u3 = getUsr(kv, 'qa1');
  ok('mreset[orders_kr] — 국내 미체결만 취소 · 해외 주문·예약주문 유지',
    r3.j.ok && u3.bookOrders.length === 1 && u3.bookOrders[0].id === 'b2' && u3.usReserves.length === 1,
    JSON.stringify(u3.bookOrders.map(o => o.id)));
  const r4 = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['watch', 'history'] });
  const u4 = getUsr(kv, 'qa1');
  ok('mreset[watch,history] — 관심종목·폴더·알림·목표가·조회기록만 비고 나머지 유지',
    r4.j.ok && u4.watchlist.length === 0 && u4.watchFolders.length === 0 && Object.keys(u4.priceAlerts).length === 0 &&
    Object.keys(u4.priceTargets).length === 0 && u4.srchHist.length === 0 && u4.viewHist.length === 0 &&
    u4.acctBooks.a1.holdings.length === 1 && u4.tradeLog.length === 1 && u4.bookOrders.length === 1);
  const r5 = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['trades'] });
  const u5 = getUsr(kv, 'qa1');
  ok('mreset[trades] — 거래·체결 내역·연도요약·서버 알림만 초기화',
    r5.j.ok && u5.acctBooks.a1.tradeLog.length === 0 && u5.acctBooks.a2.tradeLog.length === 0 &&
    Object.keys(u5.acctBooks.a1.tradeArchive).length === 0 && u5.tradeLog.length === 0 &&
    u5.srvFills.length === 0 && u5.srvNotes.length === 0 && u5.acctBooks.a1.holdings.length === 1 && u5.cash === MDEF);
  const r6 = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['nonsense'] });
  ok('mreset — 없는 항목만 보내면 scope 오류(저장 안 함)', r6.j.ok === false && r6.j.err === 'scope' && getUsr(kv, 'qa1').resetEpoch === u5.resetEpoch);
  const r7 = await adm(env, { act: 'mreset', id: 'ghost', scopes: ['all'] });
  ok('mreset — 없는 회원은 notfound', r7.j.ok === false && r7.j.err === 'notfound');
}

/* ══ ④ 전체 초기화 ═══════════════════════════════════════════════════════════ */
{
  const r = await adm(env, { act: 'mreset', id: 'qa1', scopes: ['all'] });
  const u = getUsr(kv, 'qa1');
  const bk = u.acctBooks.a1, bk2 = u.acctBooks.a2;
  ok('mreset[all] — 모든 계좌 예수금 1,000만원 · 달러 0 · 보유/거래/외화/공모주 비움',
    r.j.ok && bk.cash === MDEF && bk2.cash === MDEF && bk.usdCash === 0 && bk2.usdCash === 0 &&
    bk.holdings.length === 0 && bk2.holdings.length === 0 && bk.tradeLog.length === 0 && bk.tradeArchive && Object.keys(bk.tradeArchive).length === 0 &&
    Object.keys(bk.fx).length === 0 && bk.ipoPlans.length === 0 && bk.intDay === new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10),
    JSON.stringify(r.j.summary || {}));
  ok('mreset[all] — 미체결·예약·관심·메모·알림·기록·이체 모두 비움',
    u.bookOrders.length === 0 && u.usReserves.length === 0 && u.watchlist.length === 0 && u.watchFolders.length === 0 &&
    Object.keys(u.stockMemos).length === 0 && Object.keys(u.priceAlerts).length === 0 && Object.keys(u.priceTargets).length === 0 &&
    u.srchHist.length === 0 && u.viewHist.length === 0 && u.sendLog.length === 0 && u.srvFills.length === 0 && u.srvNotes.length === 0);
  ok('mreset[all] — 계정·계좌·PIN·prefs 유지(계정 로그인/닉네임 보존)',
    u.acctList.length === 2 && u.acctList[0].pw === 'hpin1' && u.acctList[1].pw === 'hpin2' && u.acctActive === 'a1' &&
    u.acctPass === 'hpin1' && u.prefs && u.prefs.theme === 'dark' && getAcc(kv, 'qa1').name === '테스터');
  ok('mreset[all] — 상위 화면 값도 활성 계좌 장부와 일치', u.cash === MDEF && u.usdCash === 0 && u.holdings.length === 0 && u.tradeLog.length === 0);
  ok('mreset[all] — 초기화 후에도 save 응답으로 요약 반환', r.j.summary && r.j.summary.cash === MDEF && r.j.summary.holdings === 0 && r.j.summary.orders === 0);
}

/* ══ ⑤ resetEpoch 동기화 방어 — 옛 기기 sync 가 되살리지 못한다 ══════════════ */
{
  const cur = getUsr(kv, 'qa1');
  const oldLocal = seedUser();           /* 초기화 전 옛 데이터(resetEpoch 0, rv 3) */
  oldLocal.rv = 3;
  const r1 = await accCall(env, { action: 'sync', id: 'qa1', pass: PASSH, baseRv: cur.rv, user: oldLocal });
  const after1 = getUsr(kv, 'qa1');
  ok('옛 resetEpoch(0) 로컬을 그대로 올리면 stored:"reset" 거절 + 초기화된 서버 사본 반환',
    r1.j && r1.j.ok && r1.j.stored === 'reset' && r1.j.guarded === true && r1.j.user && r1.j.user.resetEpoch === cur.resetEpoch &&
    r1.j.user.holdings.length === 0 && r1.j.user.cash === MDEF, 'stored=' + (r1.j && r1.j.stored));
  ok('거절된 sync 는 서버 데이터를 바꾸지 않는다(옛 보유·거래 부활 차단)',
    after1.resetEpoch === cur.resetEpoch && after1.holdings.length === 0 && after1.cash === MDEF);
  /* app.js 가 이 응답을 받으면 reconcileUser 의 resetEpoch 검사로 병합 없이 덮어쓴다(UI e2e 에서 확인) */
  const r2 = await accCall(env, { action: 'pull', id: 'qa1', pass: PASSH, rv: 0, sig: 'old-sig' });
  ok('pull — 같은 옛 판(rv 0)에도 초기화된 서버 사본(resetEpoch 포함)을 준다',
    r2.j && r2.j.ok && r2.j.user && r2.j.user.resetEpoch === cur.resetEpoch && r2.j.rv === cur.rv);
  /* 최신 세대(resetEpoch == 서버) 를 든 기기의 sync 는 정상 저장 */
  const fresh = JSON.parse(JSON.stringify(cur));
  fresh.holdings = [{ code: '035420', name: 'NAVER', qty: 1, avg: 200000 }];
  fresh.acctBooks.a1.holdings = fresh.holdings.slice();
  fresh.acctBooks.a1.cash = 9800000; fresh.cash = 9800000;
  const r3 = await accCall(env, { action: 'sync', id: 'qa1', pass: PASSH, baseRv: cur.rv, user: fresh });
  const after3 = getUsr(kv, 'qa1');
  ok('같은 세대(resetEpoch 일치) 기기의 sync 는 정상 저장', r3.j && r3.j.ok && r3.j.stored === 'usr' && after3.holdings.length === 1 && after3.cash === 9800000,
    'stored=' + (r3.j && r3.j.stored) + ' rv=' + after3.rv);
  ok('정상 sync 뒤에도 resetEpoch 는 유지', after3.resetEpoch === cur.resetEpoch);
}

/* ══ ⑥ mholding ══════════════════════════════════════════════════════════════ */
{
  const r1 = await adm(env, { act: 'mholding', id: 'qa1', acctId: 'a1', code: '035420', us: false, op: 'set', qty: 7, avg: 195000 });
  const u1 = getUsr(kv, 'qa1');
  ok('mholding set — 수량·평단 변경', r1.j.ok && u1.acctBooks.a1.holdings[0].qty === 7 && u1.acctBooks.a1.holdings[0].avg === 195000 &&
    u1.holdings[0].qty === 7, JSON.stringify(u1.holdings[0]));
  const r2 = await adm(env, { act: 'mholding', id: 'qa1', acctId: 'a1', code: '035420', us: false, op: 'set', qty: 0, avg: 195000 });
  ok('mholding set — 수량 0 은 거부(삭제는 del)', r2.j.ok === false && r2.j.err === 'form');
  const r3 = await adm(env, { act: 'mholding', id: 'qa1', acctId: 'a1', code: 'NOPE', op: 'del' });
  ok('mholding — 없는 종목은 nohold', r3.j.ok === false && r3.j.err === 'nohold');
  const r4 = await adm(env, { act: 'mholding', id: 'qa1', acctId: 'a1', code: '035420', us: false, op: 'del' });
  const u4 = getUsr(kv, 'qa1');
  ok('mholding del — 개별 삭제 · 초기화 세대 상승', r4.j.ok && u4.acctBooks.a1.holdings.length === 0 && u4.holdings.length === 0 &&
    u4.resetEpoch > u1.resetEpoch);
}

/* ══ ⑦ morder ════════════════════════════════════════════════════════════════ */
{
  const seed = getUsr(kv, 'qa1');
  seed.bookOrders = [{ id: 'o1', code: '005930', name: '삼성전자', side: 'buy', qty: 2, price: 60000, acct: 'a1' },
                     { id: 'o2', code: 'AAPL', name: '애플', side: 'sell', qty: 1, price: 200, us: 1, acct: 'a1' }];
  seed.usReserves = [{ id: 'rv1', code: 'NVDA', name: '엔비디아', side: 'buy', qty: 1, price: 100, when: 'ats', acct: 'a1', fireAt: 1 }];
  kv.__store.set('live-accounts:usr:qa1', JSON.stringify(seed)); kv.__store.set('app:usr:qa1', JSON.stringify(seed));
  /* govKV 메모리 거울은 essential 키를 저장하지 않으므로(put 시 삭제) 그대로 읽힌다 */
  const r1 = await adm(env, { act: 'morder', id: 'qa1', op: 'cancel', oid: 'o1' });
  const u1 = getUsr(kv, 'qa1');
  ok('morder cancel — 국내 미체결 1건 취소 + 사용자 취소 알림(srvNotes)',
    r1.j.ok && u1.bookOrders.length === 1 && u1.bookOrders[0].id === 'o2' && u1.usReserves.length === 1 &&
    (u1.srvNotes || []).some(n => n.kind === 'cancel' && n.oid === 'o1'),
    JSON.stringify((u1.srvNotes || []).slice(-1)));
  const r2 = await adm(env, { act: 'morder', id: 'qa1', op: 'cancel', oid: 'missing' });
  ok('morder cancel — 없는 주문은 noorder', r2.j.ok === false && r2.j.err === 'noorder');
  const r3 = await adm(env, { act: 'morder', id: 'qa1', op: 'cancelall', market: 'us' });
  const u3 = getUsr(kv, 'qa1');
  ok('morder cancelall us — 해외 미체결 + 예약주문 취소', r3.j.ok && u3.bookOrders.length === 0 && u3.usReserves.length === 0 &&
    (r3.j.removed || []).length === 2, 'removed=' + ((r3.j.removed || []).length));
  const r4 = await adm(env, { act: 'morder', id: 'qa1', op: 'cancelall' });
  ok('morder cancelall — 취소할 주문이 없으면 noorder', r4.j.ok === false && r4.j.err === 'noorder');
}

/* ══ ⑧ macct — 잠금 해제 · 정지/해제 · PIN 초기화 ═══════════════════════════ */
{
  /* 실제 실패 경로로 실패 기록을 쌓는다 — 틀린 비밀번호로 로그인 3번 + 동기화 1번 */
  for (let i = 0; i < 3; i++) await accCall(env, { action: 'login', id: 'qa1', pass: 's' + 'b'.repeat(64) });
  await accCall(env, { action: 'sync', id: 'qa1', pass: 's' + 'b'.repeat(64), baseRv: 1, user: {} });
  const dLock = await adm(env, { act: 'mdata', id: 'qa1' });
  ok('mdata — 실패 기록이 쌓이면 잠금 횟수로 보인다', dLock.j.lock.tries === 3 && dLock.j.lock.stries === 1, JSON.stringify(dLock.j.lock));
  const r0 = await adm(env, { act: 'macct', id: 'qa1', op: 'unlock' });
  const a0 = getAcc(kv, 'qa1');
  ok('macct unlock — 로그인/동기화 실패 기록 제거', r0.j.ok && r0.j.cleared === 4 && !a0._tries && !a0._stries);
  const r1 = await adm(env, { act: 'macct', id: 'qa1', op: 'suspend' });
  ok('macct suspend — 사유 없으면 거부', r1.j.ok === false && r1.j.err === 'form');
  const r2 = await adm(env, { act: 'macct', id: 'qa1', op: 'suspend', memo: '규정 위반' });
  ok('macct suspend — 정지 플래그·사유 저장', r2.j.ok && r2.j.suspended === true && getAcc(kv, 'qa1').suspended === 1 && getAcc(kv, 'qa1').suspendReason === '규정 위반');
  const l1 = await accCall(env, { action: 'login', id: 'qa1', pass: PASSH });
  const l2 = await accCall(env, { action: 'pull', id: 'qa1', pass: PASSH });
  const l3 = await accCall(env, { action: 'sync', id: 'qa1', pass: PASSH, baseRv: 1, user: getUsr(kv, 'qa1') });
  ok('정지 계정 — login·pull·sync 모두 suspended 로 차단',
    l1.j && l1.j.ok === false && l1.j.err === 'suspended' && l1.j.reason === '규정 위반' &&
    l2.j && l2.j.ok === false && l2.j.err === 'suspended' && l3.j && l3.j.ok === false && l3.j.err === 'suspended');
  const d0 = await adm(env, { act: 'mdata', id: 'qa1' });
  ok('mdata — 정지 상태 표시', d0.j.suspended && d0.j.suspended.on === true && d0.j.suspended.reason === '규정 위반');
  const r3 = await adm(env, { act: 'macct', id: 'qa1', op: 'unsuspend' });
  const l4 = await accCall(env, { action: 'login', id: 'qa1', pass: PASSH });
  ok('정지 해제 뒤 다시 로그인된다', r3.j.ok && r3.j.suspended === false && l4.j && l4.j.ok === true && getAcc(kv, 'qa1').suspended === undefined);

  const r4 = await adm(env, { act: 'macct', id: 'qa1', op: 'resetpin' });
  const u4 = getUsr(kv, 'qa1');
  const h0 = 's' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('livejt|0000')))].map(b => b.toString(16).padStart(2, '0')).join('');
  ok('macct resetpin — 계좌 PIN·공용 PIN·계정 acctPass 를 0000 해시로 되돌린다',
    r4.j.ok && u4.acctList.every(a => a.pw === h0) && u4.acctPass === h0 && getAcc(kv, 'qa1').acctPass === h0,
    'h0=' + h0.slice(0, 12) + '…');
  const r5 = await adm(env, { act: 'macct', id: 'qa1', op: 'weird' });
  ok('macct — 알 수 없는 op 는 op 오류', r5.j.ok === false && r5.j.err === 'op');
}

/* ══ ⑨ mnick ═════════════════════════════════════════════════════════════════ */
{
  const r1 = await adm(env, { act: 'mnick', id: 'qa1', nick: '연우테스터' });
  ok('mnick — 닉네임 변경(계정 이름) + 중복 인덱스 저장',
    r1.j.ok && r1.j.before === '테스터' && r1.j.after === '연우테스터' && getAcc(kv, 'qa1').name === '연우테스터' &&
    kv.__store.get('adm:nick:연우테스터') === 'qa1');
  const r2 = await adm(env, { act: 'mnick', id: 'qa2', nick: '연우테스터' });
  ok('mnick — 다른 회원이 쓰는 닉네임은 dup', r2.j.ok === false && r2.j.err === 'dup');
  const r3 = await adm(env, { act: 'mnick', id: 'qa1', nick: 'QA1' });
  ok('mnick — 아이디와 같은 닉네임은 dup', r3.j.ok === false && r3.j.err === 'dup');
  const r4 = await adm(env, { act: 'mnick', id: 'qa1', nick: '연우테스터' });
  ok('mnick — 지금과 같은 닉네임은 same', r4.j.ok === false && r4.j.err === 'same');
  const r5 = await adm(env, { act: 'mnick', id: 'qa1', nick: '새이름' });
  const r6 = await adm(env, { act: 'mnick', id: 'qa2', nick: '연우테스터' });
  ok('mnick — 바꾼 뒤 옛 닉네임은 다시 쓸 수 있다', r5.j.ok && r6.j.ok && getAcc(kv, 'qa2').name === '연우테스터');
}

/* ══ ⑩ mexport / mimport ═════════════════════════════════════════════════════ */
{
  const e = await adm(env, { act: 'mexport', id: 'qa1' });
  ok('mexport — 백업 객체(v·kind·account·user) 반환', e.j.ok && e.j.backup && e.j.backup.kind === 'member-backup' &&
    e.j.backup.id === 'qa1' && e.j.backup.user && e.j.backup.account && e.j.backup.account.name === '새이름');
  const data = JSON.parse(JSON.stringify(e.j.backup));
  data.user.cash = 1234567; data.user.acctBooks.a1.cash = 1234567;
  data.user.acctBooks.a1.holdings = [{ code: '005930', name: '삼성전자', qty: 3, avg: 71000 }];
  data.user.holdings = data.user.acctBooks.a1.holdings;
  data.user.resetEpoch = 1; data.user.rv = 1;   /* 파일이 서버 값을 흉내 내도 무시해야 한다 */
  const before = getUsr(kv, 'qa1');
  const i1 = await adm(env, { act: 'mimport', id: 'qa1', data });
  const u1 = getUsr(kv, 'qa1');
  ok('mimport — 검증 후 덮어쓰기 · 서버 rv/resetEpoch 는 앞으로만 간다',
    i1.j.ok && u1.cash === 1234567 && u1.holdings.length === 1 && u1.holdings[0].qty === 3 &&
    u1.resetEpoch > before.resetEpoch && u1.rv === before.rv + 1, `ep=${u1.resetEpoch} rv=${u1.rv}`);
  const i2 = await adm(env, { act: 'mimport', id: 'qa1', data: '{broken json' });
  ok('mimport — 깨진 JSON 문자열은 json 오류', i2.j.ok === false && i2.j.err === 'json');
  const i3 = await adm(env, { act: 'mimport', id: 'qa1', data: JSON.stringify({ foo: 1 }) });
  ok('mimport — 회원 데이터가 없는 객체는 form 오류(서버 데이터 보존)', i3.j.ok === false && i3.j.err === 'form' && getUsr(kv, 'qa1').cash === 1234567);
  const i4 = await adm(env, { act: 'mimport', id: 'qa1', data: { user: { watchlist: ['005930'], big: 'x'.repeat(950000) } } });
  ok('mimport — 900KB 초과는 big 오류', i4.j.ok === false && i4.j.err === 'big');
}

/* ══ ⑪ mbulk ═════════════════════════════════════════════════════════════════ */
{
  const b0 = await adm(env, { act: 'mbulk', ids: ['qa1', 'qa2'], scopes: ['watch'], confirm: '아니오' });
  ok('mbulk — 확인 문구가 "초기화"가 아니면 confirm 오류', b0.j.ok === false && b0.j.err === 'confirm');
  ok('mbulk — 확인 문구 불일치 시 데이터 변화 없음', getUsr(kv, 'qa2').watchlist.length === 1);
  const b1 = await adm(env, { act: 'mbulk', ids: ['qa1', 'qa2', 'ghost'], scopes: ['watch'], confirm: '초기화' });
  ok('mbulk — 다중 회원 일괄 초기화(성공 2 · 실패 1 노다타)',
    b1.j.ok && b1.j.done === 2 && b1.j.total === 3 && getUsr(kv, 'qa1').watchlist.length === 0 && getUsr(kv, 'qa2').watchlist.length === 0 &&
    getUsr(kv, 'qa2').acctBooks.a1.holdings.length === 2, JSON.stringify(b1.j.result));
  ok('mbulk — 각 회원 초기화 세대가 올라간다', getUsr(kv, 'qa1').resetEpoch > 0 && getUsr(kv, 'qa2').resetEpoch > 0);
}

/* ══ ⑫ 감사 로그 · 회원 목록 ═════════════════════════════════════════════════ */
{
  const a = await adm(env, { act: 'maudit' });
  const items = (a.j && a.j.items) || [];
  const kinds = new Set(items.map(x => x.act));
  ok('maudit — 감사 로그가 한 키(adm:audit)에 롤링 저장되고 모든 작업이 남는다',
    a.j.ok && items.length > 0 && ['mreset', 'mholding', 'morder', 'macct', 'mnick', 'mexport', 'mimport', 'mbulk'].every(k => kinds.has(k)) &&
    kv.__store.has('adm:audit'), [...kinds].join(','));
  ok('감사 로그 — 최신순 · 대상 아이디·요약 포함', items[0].at >= items[items.length - 1].at && items.some(x => x.id === 'qa1' && x.scopes && x.scopes.includes('holdings_us') && x.memo === '해외 보유 정리'));
  const m = await adm(env, { act: 'mdata', id: 'qa1' });
  ok('mdata — 그 회원의 최근 관리 이력(audit)을 함께 준다', Array.isArray(m.j.audit) && m.j.audit.length > 0 && m.j.audit.every(x => x.id === 'qa1'));
  const us = await adm(env, { act: 'users', q: 'qa' });
  const row = (us.j.rows || []).find(x => x.id === 'qa1');
  ok('users — 회원 목록에 닉네임·정지 여부 포함', us.j.ok && !!row && row.name === '새이름' && row.suspended === false,
    JSON.stringify(row));
}

console.log('\n' + (fail ? 'FAILED ' + fail + ' / ' : 'ALL PASS ') + (pass + fail) + ' checks');
process.exit(fail ? 1 : 0);
