/* ══════════════════════════════════════════════════════════════════════════════
   live-sync-test.mjs — 배포된 서버의 '기기 두 대' 동기화를 API 로 직접 확인한다
   ─────────────────────────────────────────────────────────────────────────────
   실제 앱과 같은 순서로 부른다(가입 → 기기 A 동기화 → 기기 B 가 옛 장부로 덮으려
   시도 → 기기 B 병합 후 재동기화 → 두 기기 기록 보존 확인 → 테스트 계정 삭제).

   실행: node tests/live-sync-test.mjs
        (기본 대상 https://live-stock.jinnytcrew.workers.dev, LIVE_BASE 로 바꿀 수 있다)
   ══════════════════════════════════════════════════════════════════════════════ */
import crypto from 'node:crypto';

const BASE = process.env.LIVE_BASE || 'https://live-stock.jinnytcrew.workers.dev';
const ID = 'qa58sync' + Math.random().toString(36).slice(2, 8);
const PASS = 's' + crypto.randomBytes(32).toString('hex');

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};
async function call(body) {
  const r = await fetch(BASE + '/api/accounts', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j: j || {}, kvw: r.headers.get('x-kvw') || '' };
}

const DAY = '2026-12-08';
const bookA = {
  cash: 1_000_000, usdCash: 0, usdSettling: [], holdings: [{ code: '005930', qty: 10, avg: 70000 }],
  tradeLog: [{ ts: 1000, date: '2026-12-01', code: '005930', side: 'buy', qty: 10, price: 70000, amount: 700000, fee: 0, tax: 0 }],
  tradeArchive: {}, ipoPlans: [], intDay: '2026-12-06', savedAt: 1000,
};
const userA = {
  acctList: [{ id: 'a1', type: 'general' }], acctActive: 'a1', acctType: 'general',
  acctBooks: { a1: bookA }, cash: 1_000_000, holdings: [{ code: '005930', qty: 10, avg: 70000 }],
  tradeLog: bookA.tradeLog, watchlist: ['005930'], savedAt: 1000,
};
/* 기기 A 가 새로 한 거래 */
const tradeNew = { ts: 5000, date: DAY, code: '005930', side: 'buy', qty: 5, price: 70000, amount: 350000, fee: 0, tax: 0 };
const bookA2 = Object.assign({}, bookA, {
  cash: 650_000, holdings: [{ code: '005930', qty: 15, avg: 70000 }],
  tradeLog: bookA.tradeLog.concat([tradeNew]), rv: undefined, savedAt: 5000,
});
const userA2 = Object.assign({}, userA, {
  acctBooks: { a1: bookA2 }, cash: 650_000, holdings: bookA2.holdings, tradeLog: bookA2.tradeLog, savedAt: 5000,
});
/* 기기 B: 옛 장부. 앱을 열자 이자 정산이 intDay 를 적어 savedAt 이 더 새로워졌다 */
const bookB = Object.assign({}, bookA, { intDay: DAY, savedAt: Date.now() });
const userB = Object.assign({}, userA, { acctBooks: { a1: bookB }, savedAt: Date.now() });
/* 기기 B 가 병합한 결과(클라이언트 mergeUser 와 같은 규칙: 예수금·보유는 거래 많은 쪽, 내역은 합집합) */
const bookMerged = Object.assign({}, bookA2, {
  tradeLog: bookA.tradeLog.concat([tradeNew]), intDay: DAY, savedAt: Date.now(),
});
const userMerged = Object.assign({}, userA2, { acctBooks: { a1: bookMerged }, savedAt: Date.now() });

console.log('대상', BASE, '· 테스트 계정', ID);

/* 1. 가입 */
let r = await call({ action: 'signup', id: ID, pass: PASS, name: 'QA동기화', email: '', acctPass: PASS, cash: 0 });
ok('① 가입', !!(r.j && r.j.ok), 'status=' + r.status + ' err=' + (r.j && r.j.err || ''));

/* 2. 기기 A 로그인 */
r = await call({ action: 'login', id: ID, pass: PASS });
let rv = (r.j && r.j.ok) ? (+r.j.rv || 0) : null;
ok('② 기기 A 로그인 · 빈 계정', !!(r.j && r.j.ok), 'rv=' + rv);

/* 3. 기기 A 거래 후 동기화 */
r = await call({ action: 'sync', id: ID, pass: PASS, baseRv: rv, user: userA2 });
const rvA = (r.j && (+r.j.rv || 0));
ok('③ 기기 A 동기화 저장', !!(r.j && r.j.ok && r.j.stored === 'usr'), 'stored=' + (r.j && r.j.stored) + ' rv=' + rvA);

/* 4. 기기 B 가 처음 열어 받아 오기 */
r = await call({ action: 'pull', id: ID, pass: PASS });
const pu = r.j && r.j.user || {};
ok('④ 기기 B 가 기기 A 의 거래를 받는다', ((pu.acctBooks || {}).a1 || {}).tradeLog?.length === 2,
  'n=' + (((pu.acctBooks || {}).a1 || {}).tradeLog || []).length + ' rv=' + (r.j && r.j.rv));

/* 5. 기기 B 가 옛 장부 + 새 savedAt 으로 덮으려 시도 — 서버가 거절해야 한다 */
r = await call({ action: 'sync', id: ID, pass: PASS, baseRv: 0, user: userB });
ok('⑤ 낡은 판(baseRv=0)이 최신 내용을 덮지 못한다', !!(r.j && r.j.ok && r.j.stored === 'stale'),
  'stored=' + (r.j && r.j.stored) + ' rv=' + (r.j && r.j.rv));
const srvAfterStale = r.j && r.j.user || {};
ok('⑤ 거절 응답이 최신 사본을 함께 돌려준다',
  (((srvAfterStale.acctBooks || {}).a1 || {}).tradeLog || []).length === 2);

/* 6. 기기 B 가 병합본을 최신 판 위에 올린다 */
r = await call({ action: 'sync', id: ID, pass: PASS, baseRv: rvA, user: userMerged });
const rvB = (r.j && (+r.j.rv || 0));
ok('⑥ 병합본 저장', !!(r.j && r.j.ok && r.j.stored === 'usr'), 'stored=' + (r.j && r.j.stored) + ' rv=' + rvB);
ok('⑥ 병합 뒤에도 두 기기 거래가 모두 남는다', rvB > rvA, rvA + ' → ' + rvB);

/* 7. 최종 상태 확인 — 예수금·보유·거래내역 */
r = await call({ action: 'pull', id: ID, pass: PASS });
const fin = (r.j && r.j.user) || {};
const fb = ((fin.acctBooks || {}).a1) || {};
ok('⑦ 예수금이 기기 A 의 최신 값(650,000)으로 남는다', fb.cash === 650_000, 'cash=' + fb.cash);
ok('⑦ 보유 수량 15주', ((fb.holdings || [])[0] || {}).qty === 15, JSON.stringify(fb.holdings));
ok('⑦ 거래내역 2건 · 최신 거래 포함', (fb.tradeLog || []).length === 2 &&
  (fb.tradeLog || []).some(t => t.ts === 5000), 'n=' + (fb.tradeLog || []).length);
ok('⑦ 화면 값(대표 키)도 장부와 일치', fin.cash === 650_000 && (fin.tradeLog || []).length === 2);

/* 8. 없는 계정을 다시 delete — 정리 */
r = await call({ action: 'delete', id: ID, pass: PASS });
ok('⑧ 테스트 계정 삭제', !!(r.j && r.j.ok && r.j.deleted === ID), 'deleted=' + (r.j && r.j.deleted));
r = await call({ action: 'login', id: ID, pass: PASS });
ok('⑧ 삭제 뒤에는 로그인되지 않는다', !(r.j && r.j.ok && r.j.user && (r.j.user.acctList || []).length),
  'err=' + (r.j && r.j.err));

console.log('\n' + (fail ? 'FAILED ' + fail + ' / ' : 'ALL PASS ') + (pass + fail) + ' checks');
process.exit(fail ? 1 : 0);
