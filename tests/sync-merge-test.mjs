/* ══════════════════════════════════════════════════════════════════════════════
   sync-merge-test.mjs — 기기 간 계좌 동기화 회귀 검증 (v17.8.58)
   ─────────────────────────────────────────────────────────────────────────────
   2026-12-08 사용자 제보
     "같은 계정인데도 다른 기기와 브라우저에서 계좌 내용도 다르고 동기화도 잘 안
      된다. 분명히 다른 곳에서 거래를 했는데 반영 안 되는 것도 있다"

   검증
     A. mergeUser 의 계좌 장부 병합
        ① 기기 B 가 앱을 열어 이자 정산(intDay)만 적어 savedAt 을 올려도,
           기기 A 의 최신 거래·예수금·보유가 살아남는가
        ② 두 기기의 거래내역이 합쳐지고 같은 체결은 한 번만 남는가
        ③ 연도 요약(tradeArchive)·공모주 관심(ipoPlans)이 유실되지 않는가
        ④ intDay 는 더 나중 날짜를 두는가(이자 두 번 방지)
        ⑤ 이 기기가 아무것도 안 바꿨으면 서버 장부를 그대로 쓰는가
     B. cloudCall 의 keepalive 전송
        — 앱을 닫을 때 보내는 요청(작은 본문)은 keepalive, 64KB 초과 본문은 일반 fetch
     C. 서버 usrLoad 의 KV 복제 지연 방어
        — 방금 더 앞선 개정판을 쓴 인스턴스가 옛 KV 사본을 읽어도 최신 판을 돌려주는가

   실행: node tests/sync-merge-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
const APPJS = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

function grab(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('not found: ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}

/* ── A. 클라이언트 병합기 ─────────────────────────────────────────────────── */
const ctx = vm.createContext({ console, Date, JSON, Math, Object, Array, String, Number, Set, Map });
vm.runInContext(
  [
    grab(APPJS, '_eq'), grab(APPJS, '_merge3'), grab(APPJS, '_mergeMap'), grab(APPJS, '_mergeList'),
    grab(APPJS, '_tradeKey'), grab(APPJS, '_mergeTrades'), grab(APPJS, '_mergeArchive'),
    grab(APPJS, '_bookWeight'), grab(APPJS, '_mergeBook'), grab(APPJS, 'mergeUser'),
  ].join('\n'),
  ctx
);

const BOOK_OLD = {
  cash: 1_000_000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 10, avg: 70000 }],
  tradeLog: [{ ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 }],
  tradeArchive: {}, ipoPlans: ['에이전트AI'], intDay: '2026-12-05', savedAt: 1000,
};
/* 기기 A: 12-08 매수 5주 더 — 예수금·보유·거래내역이 앞선 장부 */
const BOOK_A = {
  cash: 650_000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 15, avg: 70000 }],
  tradeLog: [
    { ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 },
    { ts: 5000, date: '2026-12-08', code: '005930', side: 'buy', qty: 5, price: 70000, amount: 350000, fee: 0, tax: 0 },
  ],
  tradeArchive: { '2025': { count: 3, buy: 100, sell: 0, pnl: 0, fee: 0, tax: 0 } },
  ipoPlans: ['에이전트AI'], intDay: '2026-12-06', savedAt: 5000,
};
/* 기기 B: 예전 장부. 앱을 열자 이자 정산이 intDay 를 적어 savedAt 이 더 새로워졌다 */
const BOOK_B = Object.assign({}, JSON.parse(JSON.stringify(BOOK_OLD)), { intDay: '2026-12-08', savedAt: 9000 });

const base = { acctList: [{ id: 'a1', type: 'general' }], acctActive: 'a1', acctBooks: { a1: BOOK_OLD }, acctType: 'general', savedAt: 1000 };
const loc = { acctList: [{ id: 'a1', type: 'general' }], acctActive: 'a1', acctBooks: { a1: BOOK_B }, acctType: 'general', savedAt: 9000 };
const srv = { acctList: [{ id: 'a1', type: 'general' }], acctActive: 'a1', acctBooks: { a1: BOOK_A }, acctType: 'general', savedAt: 5000 };

const merged = ctx.mergeUser(base, loc, srv);
const bk = merged.acctBooks.a1;

ok('A① savedAt 이 더 새로워도 기기 A 의 예수금이 남는다(650,000)',
  bk.cash === 650_000, 'merged cash=' + bk.cash);
ok('A① 기기 A 의 보유 수량이 남는다(15주)', bk.holdings[0].qty === 15, 'qty=' + bk.holdings[0].qty);
ok('A② 두 기기의 거래내역이 합쳐진다(2건, 중복 없음)', bk.tradeLog.length === 2, 'n=' + bk.tradeLog.length);
ok('A② 합친 거래내역이 시간순으로 정렬된다',
  bk.tradeLog.every((t, i) => i === 0 || (t.ts || 0) >= (bk.tradeLog[i - 1].ts || 0)));
ok('A② 화면 값(merged.cash)도 병합된 장부를 따른다', merged.cash === 650_000, 'cash=' + merged.cash);
ok('A③ 연도 요약이 유실되지 않는다', !!(bk.tradeArchive && bk.tradeArchive['2025'] && bk.tradeArchive['2025'].count === 3));
ok('A③ 공모주 관심이 유실되지 않는다',
  Array.isArray(bk.ipoPlans) && bk.ipoPlans.includes('에이전트AI'), JSON.stringify(bk.ipoPlans));
ok('A④ 이자 정산일은 더 나중 날짜(2026-12-08)를 둔다', bk.intDay === '2026-12-08', 'intDay=' + bk.intDay);

/* 이 기기가 아무것도 안 바꿨다 → 서버 장부 그대로 */
const sameLoc = JSON.parse(JSON.stringify(base));
const m2 = ctx.mergeUser(base, Object.assign({}, sameLoc, { savedAt: 9000 }), srv);
ok('A⑤ 이 기기가 안 바꿨으면 서버 장부를 쓴다(cash 650,000)',
  m2.acctBooks.a1.cash === 650_000, 'cash=' + m2.acctBooks.a1.cash);

/* 두 기기가 각각 한 건씩 거래한 경우 — 기록은 둘 다 남고 잔고는 최근 거래 쪽 */
const BOOK_L2 = {
  cash: 900_000, holdings: [{ code: '000660', qty: 2, avg: 150000 }],
  tradeLog: [
    { ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 },
    { ts: 8000, date: '2026-12-08', code: '000660', side: 'buy', qty: 2, price: 150000, amount: 300000, fee: 0, tax: 0 },
  ],
  tradeArchive: {}, ipoPlans: [], intDay: '2026-12-08', savedAt: 8000,
};
const BOOK_S2 = {
  cash: 650_000, holdings: [{ code: '005930', qty: 15, avg: 70000 }],
  tradeLog: BOOK_A.tradeLog.slice(), tradeArchive: {}, ipoPlans: [], intDay: '2026-12-08', savedAt: 6000,
};
const m3 = ctx.mergeUser(
  { acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: BOOK_OLD } },
  { acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: BOOK_L2 } },
  { acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: BOOK_S2 } }
);
ok('A⑥ 각자 거래한 경우 두 건 모두 기록에 남는다(3건)',
  m3.acctBooks.a1.tradeLog.length === 3, 'n=' + m3.acctBooks.a1.tradeLog.length);
ok('A⑥ 잔고는최근 거래(ts=8000) 쪽을 따른다(cash 900,000)',
  m3.acctBooks.a1.cash === 900_000, 'cash=' + m3.acctBooks.a1.cash);

/* 1,000건 상한 — 넘치면 연도 요약으로 접는다 */
const many = [];
for (let i = 0; i < 1200; i++) many.push({ ts: 1000 + i, date: '2026-12-01', code: 'X', side: 'buy', qty: 1, price: 100, amount: 100, fee: 0, tax: 0 });
const m4 = ctx.mergeUser({ acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: BOOK_OLD } },
  { acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: BOOK_B } },
  { acctList: [{ id: 'a1' }], acctActive: 'a1', acctBooks: { a1: Object.assign({}, BOOK_A, { tradeLog: many }) } });
ok('A⑦ 병합 뒤에도 거래내역은 1,000건까지만 둔다', m4.acctBooks.a1.tradeLog.length === 1000,
  'n=' + m4.acctBooks.a1.tradeLog.length);

/* ── B. keepalive 전송 ───────────────────────────────────────────────────── */
const calls = [];
const callCtx = vm.createContext({
  console, JSON, Object, AbortController,
  setTimeout, clearTimeout,
  window: {},
  fetch: async (url, init) => { calls.push(init); return { ok: true, status: 200, headers: { get: () => '' }, json: async () => ({ ok: true }) }; },
});
callCtx.CLOUD = true;
vm.runInContext('var CLOUD=true;' + 'const KA_MAX=60000;' + 'async ' + grab(APPJS, 'cloudCall'), callCtx);

await callCtx.cloudCall({ action: 'sync', id: 'u', user: { cash: 1 } }, { keepalive: true });
ok('B① 닫히는 순간의 작은 요청은 keepalive 로 나간다', calls[0] && calls[0].keepalive === true);
ok('B① keepalive 요청에는 중단 장치(signal)를 달지 않는다', calls[0] && !calls[0].signal);
await callCtx.cloudCall({ action: 'sync', id: 'u', user: { cash: 1 } });
ok('B② keepalive 옵션이 없으면 일반 전송', !calls[1].keepalive && !!calls[1].signal);
const big = { action: 'sync', id: 'u', user: { blob: 'x'.repeat(120000) } };
await callCtx.cloudCall(big, { keepalive: true });
ok('B③ 64KB 를 넘는 본문은 keepalive 를 쓰지 않는다(일반 fetch 폴백)', !calls[2].keepalive && !!calls[2].signal,
  'len=' + JSON.stringify(big).length);

/* ── C. 서버 KV 복제 지연 방어 ───────────────────────────────────────────── */
const wCtx = vm.createContext({ console, JSON, Date, Object, Math, String, Number });
vm.runInContext(
  'var _usrCache = {}; const USR_CACHE_MS = 20000; var _usrSig = {};' +
  grab(WORKER, 'usrSigOf') + 'async ' + grab(WORKER, 'usrLoad'),
  wCtx
);
const older = { rv: 3, cash: 100 };
const newer = { rv: 4, cash: 900 };
wCtx._usrCache['u1'] = { v: newer, at: Date.now() };
const staleStore = { get: async () => older, setJSON: async () => {} };
const got = await wCtx.usrLoad(staleStore, 'u1', null, true);
ok('C① KV 사본이 rv 3 으로 뒤처져도 메모리의 rv 4 를 돌려준다', got && got.rv === 4, 'rv=' + (got && got.rv));
wCtx._usrCache['u2'] = { v: older, at: Date.now() };
const got2 = await wCtx.usrLoad({ get: async () => newer, setJSON: async () => {} }, 'u2', null, true);
ok('C② KV 가 더 앞서면 KV 것을 쓴다', got2 && got2.rv === 4, 'rv=' + (got2 && got2.rv));

console.log('\n' + (fail ? 'FAILED ' + fail + ' / ' : 'ALL PASS ') + (pass + fail) + ' checks');
process.exit(fail ? 1 : 0);
