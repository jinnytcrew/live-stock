/* ══════════════════════════════════════════════════════════════════════════════
   v17859-system-test.mjs — v17.8.59 서버(워커) 단위 검증
   ────────────────────────────────────────────────────────────────────────────
   ① 신규 상장일 확대 가격제한폭(공모가의 60%~400%) — 서버 자동체결(afEvalUser)
   ② 미국주식 23시간 50분 세션 — ATS 체결 · 휴장 10분 정지 · 주말 정지
   ③ 미국 주문 유효시간 — 익일 09:50 경계 · 만료 시 일괄 취소
   ④ 미국 예약주문(ATS·장개시…) — 발주 시각에 자동 발주 · 기간 예약 재예약
   ⑤ 해외 시세 캐시 설정(SWR_CFG.usquote) 단축

   실행: node tests/v17859-system-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
const WORKER = new URL('../_worker.js', import.meta.url).href;

function fakeKV(init) {
  const m = new Map(Object.entries(init || {}));
  return {
    __store: m,
    async get(k, opts) {
      const v = m.get(String(k));
      if (v == null) return null;
      if (opts === 'json' || (opts && opts.type === 'json')) return typeof v === 'string' ? JSON.parse(v) : JSON.parse(JSON.stringify(v));
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async put(k, v) { m.set(String(k), typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { m.delete(String(k)); },
    async list(o) {
      const prefix = (o && o.prefix) || '';
      return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
    },
  };
}

/* 국내 시세 — 기준가 10,000원(공모가)에 현재가 25,000원(+150%) */
function krNewListing(px, base = 10000, o = {}) {
  return {
    datas: [{
      itemCode: '005930', stockName: '신규상장', marketStatus: 'OPEN',
      closePrice: String(px), compareToPreviousClosePrice: String(px - base),
      openPrice: String(o.open ?? Math.round(base * 2)),
      highPrice: String(o.high ?? px), lowPrice: String(o.low ?? Math.round(base * 1.9)),
      overMarketPriceInfo: { overMarketStatus: 'CLOSE', overPrice: String(px) },
    }],
  };
}
/* 미국 시세 — 정규장/확장거래 */
function usQuote(px, o = {}) {
  const prev = o.prev ?? 150;
  const regPx = o.regPx ?? px;
  const reg = o.reg ?? 'CLOSE';
  const ov = o.ov ?? 'OPEN';
  return {
    datas: [{
      reutersCode: 'AAPL.O', stockName: '애플', marketStatus: reg,
      closePrice: String(regPx), compareToPreviousClosePrice: String(regPx - prev),
      localTradedAt: o.at || '',
      overMarketPriceInfo: { overMarketStatus: ov, overPrice: String(px), compareToPreviousClosePrice: String(px - prev) },
    }],
  };
}

function userRecord(extra) {
  const r = {
    id: 'tester', savedAt: Date.now(), rv: 1,
    cash: 50000000, usdCash: 100000, holdings: [], tradeLog: [], usdSettling: [],
    acctActive: 'a1', acctList: [{ id: 'a1', type: 'general', name: '일반' }],
    acctBooks: { a1: { cash: 50000000, usdCash: 100000, holdings: [], tradeLog: [], usdSettling: [] } },
    bookOrders: [], usReserves: [],
  };
  return Object.assign(r, extra || {});
}

async function run(user, quotes, nowIso) {
  const t = Date.parse(nowIso);
  const kv = fakeKV({
    'live-accounts:pendidx': JSON.stringify({ v: 1, at: 0, u: { tester: { sig: 'x', n: 1, plans: 0, at: 0 } } }),
    'live-accounts:usr:tester': JSON.stringify(user),
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url && url.url ? url.url : url);
    let body = {};
    if (u.includes('polling.finance.naver.com/api/realtime/domestic')) body = quotes.kr || { datas: [] };
    else if (u.includes('polling.finance.naver.com/api/realtime/worldstock')) body = quotes.us || { datas: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const mod = await import(WORKER + '?s=v59-' + Math.random());
    const pending = [];
    await mod.default.scheduled({ scheduledTime: t, cron: '* * * * *' }, { APP_KV: kv }, { waitUntil(p) { pending.push(p); } });
    await Promise.allSettled(pending);
    await new Promise(r => setTimeout(r, 10));
    const u = JSON.parse(kv.__store.get('live-accounts:usr:tester'));
    return { user: u, book: u.acctBooks.a1 };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const results = [];
function ok(name, cond, detail) {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const mod0 = await import(WORKER + '?s=v59-pure');
const T = mod0.__kvtest;

/* ══ ① 신규 상장일 확대 가격제한폭 — 서버 자동체결 ═══════════════════════════ */
/* afLimitBand(기준가, 시세) 직접 확인 */
{
  const q = T.afPickQuote(krNewListing(25000).datas[0]);
  const band = T.afLimitBand(q.prev, q);
  ok('afLimitBand — 신규 상장 +150% 종목은 기준가 60%~400% 밴드',
    q.prev === 10000 && band.expanded === true && band.up >= 39000 && band.up <= 40000 && band.down <= 6100 && band.down >= 6000,
    `prev=${q.prev} up=${band.up} down=${band.down} expanded=${band.expanded}`);
  const qn = T.afPickQuote(krNewListing(13000, 10000, { open: 10000, high: 13000, low: 10000 }).datas[0]);
  const bandN = T.afLimitBand(qn.prev, qn);
  ok('afLimitBand — 일반 종목(기준가 ±30% 안)은 기존 ±30% 밴드 유지',
    bandN.expanded === false && bandN.up === 13000 && bandN.down === 7000,
    `up=${bandN.up} down=${bandN.down} expanded=${bandN.expanded}`);
  const qb = T.afPickQuote(krNewListing(45000).datas[0]);
  ok('afLimitBand — 400% 초과 값은 확대 제한폭 아님(기준가 변경 등)',
    T.afExpandedDay(qb) === false, `expanded=${T.afExpandedDay(qb)}`);
}

let t0 = Date.parse('2026-12-22T10:05:00+09:00');
{
  const order = { id: 'n1', code: '005930', name: '신규상장', side: 'buy', qty: 1, price: 25000, acct: 'a1', createdAt: t0 - 60000 };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { kr: krNewListing(25000) }, '2026-12-22T10:05:00+09:00');
  const tr = book.tradeLog[book.tradeLog.length - 1];
  ok('신규 상장 +150%(25,000) · 매수 25,000 대기 → 실제로 체결된다',
    user.bookOrders.length === 0 && tr && tr.side === 'buy' && tr.price === 25000,
    tr ? `체결가 ${tr.price}` : `미체결 ${user.bookOrders.length}건`);
}
{
  const order = { id: 'n2', code: '005930', name: '신규상장', side: 'buy', qty: 1, price: 39000, acct: 'a1', createdAt: t0 - 60000 };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { kr: krNewListing(39000) }, '2026-12-22T10:05:00+09:00');
  const tr = book.tradeLog[book.tradeLog.length - 1];
  ok('신규 상장 +290%(39,000) · 매수 39,000 → 체결(확대 상한가 40,000 미만)',
    user.bookOrders.length === 0 && tr && tr.price === 39000, tr ? `체결가 ${tr.price}` : `미체결 ${user.bookOrders.length}건`);
}
{
  const order = { id: 'n3', code: '005930', name: '신규상장', side: 'buy', qty: 1, price: 40000, acct: 'a1', createdAt: t0 - 60000 };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { kr: krNewListing(40000) }, '2026-12-22T10:05:00+09:00');
  ok('신규 상장 확대 상한가(40,000 = 기준가×4) · 매수 40,000 → 잠금(대기 유지)',
    user.bookOrders.length === 1 && book.tradeLog.length === 0,
    `미체결 ${user.bookOrders.length}건 · 체결 ${book.tradeLog.length}건`);
}
{
  /* 일반 종목 +30% 상한가 잠금은 그대로 (회귀) */
  const ord = { id: 'n4', code: '005930', name: '삼성전자', side: 'buy', qty: 1, price: 130000, acct: 'a1', createdAt: t0 - 60000 };
  const q = { datas: [{ itemCode: '005930', stockName: '삼성전자', marketStatus: 'OPEN', closePrice: '130000', compareToPreviousClosePrice: '30000', openPrice: '100000', highPrice: '130000', lowPrice: '100000', overMarketPriceInfo: { overMarketStatus: 'CLOSE', overPrice: '130000' } }] };
  const { user, book } = await run(userRecord({ bookOrders: [ord] }), { kr: q }, '2026-12-22T10:05:00+09:00');
  ok('일반 종목 +30% 상한가 · 매수 130,000 → 잠금 유지(기존 동작 보존)',
    user.bookOrders.length === 1 && book.tradeLog.length === 0,
    `미체결 ${user.bookOrders.length}건 · 체결 ${book.tradeLog.length}건`);
}

/* ══ ② 미국 세션 판정 (서버) ═══════════════════════════════════════════════ */
{
  const cases = [
    ['2026-12-22T10:30:00+09:00', 'ats'], ['2026-12-22T11:30:00+09:00', 'day'],
    ['2026-12-22T18:00:00+09:00', 'pre'], ['2026-12-22T23:30:00+09:00', 'regular'],
    ['2026-12-23T06:00:00+09:00', 'after'], ['2026-12-23T09:50:00+09:00', 'break'],
    ['2026-12-23T10:00:00+09:00', 'ats'], ['2026-12-26T10:00:00+09:00', 'closed'],
    ['2026-12-25T10:00:00+09:00', 'closed'],
    ['2027-03-16T08:55:00+09:00', 'break'], ['2027-03-16T09:00:00+09:00', 'ats'],
  ];
  const bad = cases.filter(([iso, exp]) => T.afUsPhaseAt(Date.parse(iso)) !== exp);
  ok('afUsPhaseAt — ATS·데이마켓·프리·정규·애프터·휴장 10분·주말·휴일·서머타임', bad.length === 0,
    bad.length ? JSON.stringify(bad.map(([i, e]) => i + '→' + T.afUsPhaseAt(Date.parse(i)) + '(=' + e + ')')) : cases.length + '건 일치');
}

{
  /* ATS 시간(KST 10:30 = ET 20:30) — 확장거래 시세로 체결 */
  const order = { id: 'u1', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, us: 1, pay: 'usd', acct: 'a1', createdAt: Date.parse('2026-12-22T10:25:00+09:00') };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { us: usQuote(150) }, '2026-12-22T10:30:00+09:00');
  const tr = book.tradeLog[book.tradeLog.length - 1];
  ok('미국 ATS(10:30 KST) · 매수 160 대기 → 확장거래 시세 150에 체결',
    user.bookOrders.length === 0 && tr && tr.side === 'buy' && tr.price === 150,
    tr ? `체결가 ${tr.price}` : `미체결 ${user.bookOrders.length}건`);
}
{
  /* 휴장 10분(KST 09:55 = ET 19:55) — 체결 정지, 주문 유지 */
  const order = { id: 'u2', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, us: 1, pay: 'usd', acct: 'a1',
    createdAt: Date.parse('2026-12-23T09:40:00+09:00'), exp: Date.parse('2026-12-24T09:50:00+09:00') };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { us: usQuote(150) }, '2026-12-23T09:55:00+09:00');
  ok('휴장 10분(09:55 KST) · 매수 160 대기 → 체결 없이 유지',
    user.bookOrders.length === 1 && book.tradeLog.length === 0,
    `미체결 ${user.bookOrders.length}건 · 체결 ${book.tradeLog.length}건`);
}
{
  /* 주말(KST 토 12:00 = ET 토 22:00) — 체결 정지 */
  const order = { id: 'u3', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, us: 1, pay: 'usd', acct: 'a1', createdAt: Date.parse('2026-12-25T10:25:00+09:00') };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { us: usQuote(150, { reg: 'OPEN', ov: 'CLOSE' }) }, '2026-12-26T12:00:00+09:00');
  ok('주말(토요일 12:00 KST) · 매수 160 대기 → 체결 없이 유지',
    user.bookOrders.length === 1 && book.tradeLog.length === 0,
    `미체결 ${user.bookOrders.length}건 · 체결 ${book.tradeLog.length}건`);
}

/* ══ ③ 미국 주문 유효시간 — 익일 09:50 ═══════════════════════════════════ */
{
  const e1 = T.afUsExpireAt(Date.parse('2026-12-22T10:05:00+09:00'));
  ok('afUsExpireAt — 화요일 10:05 주문 → 수요일 09:50 KST 만료',
    e1 === Date.parse('2026-12-23T09:50:00+09:00'), new Date(e1).toISOString());
  const e2 = T.afUsExpireAt(Date.parse('2026-12-23T02:00:00+09:00'));
  ok('afUsExpireAt — 수요일 02:00(화요일 사이클) 주문 → 수요일 09:50 만료',
    e2 === Date.parse('2026-12-23T09:50:00+09:00'), new Date(e2).toISOString());
  const e3 = T.afUsExpireAt(Date.parse('2026-12-26T12:00:00+09:00'));   /* 토요일(휴장) */
  ok('afUsExpireAt — 토요일 주문 → 다음 거래 사이클 종료(화요일 09:50) 까지',
    e3 === Date.parse('2026-12-29T09:50:00+09:00'), new Date(e3).toISOString());
  const e4 = T.afUsExpireAt(Date.parse('2027-03-16T10:05:00+09:00'));   /* 서머타임 */
  ok('afUsExpireAt — 서머타임에는 08:50 만료',
    e4 === Date.parse('2027-03-17T08:50:00+09:00'), new Date(e4).toISOString());
}
{
  /* 09:51 에는 만료 → 체결되지 않고 취소 통지 */
  const order = { id: 'u4', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, us: 1, pay: 'usd', acct: 'a1', createdAt: Date.parse('2026-12-22T10:25:00+09:00') };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { us: usQuote(150, { reg: 'OPEN', ov: 'CLOSE' }) }, '2026-12-23T09:51:00+09:00');
  ok('09:51(만료 경과) · 미국 미체결 주문 → 일괄 취소(체결 없음)',
    user.bookOrders.length === 0 && book.tradeLog.length === 0 && (user.srvNotes || []).some(n => n.kind === 'cancel'),
    `미체결 ${user.bookOrders.length}건 · 체결 ${book.tradeLog.length}건 · 취소알림 ${(user.srvNotes || []).filter(n => n.kind === 'cancel').length}건`);
}
{
  /* 유효시간 안(22:00 KST · 정규장) — 10:25 에 접수했으니 익일 09:50 까지 유효 */
  const order = { id: 'u5', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, us: 1, pay: 'usd', acct: 'a1', createdAt: Date.parse('2026-12-22T10:25:00+09:00') };
  const { user, book } = await run(userRecord({ bookOrders: [order] }), { us: usQuote(150, { reg: 'OPEN', ov: 'CLOSE' }) }, '2026-12-22T22:00:00+09:00');
  ok('유효시간 안(22:00 KST · 정규장) · 매수 160 → 시세 150 체결',
    user.bookOrders.length === 0 && book.tradeLog.length === 1 && book.tradeLog[0].price === 150,
    `체결 ${book.tradeLog.length}건 ${book.tradeLog[0] ? book.tradeLog[0].price : ''}`);
}

/* ══ ④ 예약주문 발주 시점 ════════════════════════════════════════════════ */
{
  const n1 = T.afUsNextFireAt('ats', Date.parse('2026-12-23T09:55:00+09:00'));
  const n2 = T.afUsNextFireAt('open', Date.parse('2026-12-23T09:55:00+09:00'));
  const n3 = T.afUsNextFireAt('open30', Date.parse('2026-12-23T09:55:00+09:00'));
  const n4 = T.afUsNextFireAt('close30', Date.parse('2026-12-23T09:55:00+09:00'));
  ok('afUsNextFireAt — ATS 10:00 · 장개시 23:30 · 장개시 30분 후 00:00 · 장마감 30분 전 05:30',
    n1 === Date.parse('2026-12-23T10:00:00+09:00') && n2 === Date.parse('2026-12-23T23:30:00+09:00') &&
    n3 === Date.parse('2026-12-24T00:00:00+09:00') && n4 === Date.parse('2026-12-24T05:30:00+09:00'),
    [n1, n2, n3, n4].map(x => new Date(x).toISOString()).join(' / '));
  const s1 = T.afUsNextFireAt('ats', Date.parse('2026-12-24T10:00:00+09:00'));  /* 목 10:00 → 금(성탄절)·주말 건너뛰고 월 10:00 */
  ok('afUsNextFireAt — 목요일 10:00 다음 ATS 는 크리스마스·주말 건너뛴 월요일 10:00',
    s1 === Date.parse('2026-12-28T10:00:00+09:00'), new Date(s1).toISOString());
}
{
  const fireAt = Date.parse('2026-12-23T10:00:00+09:00');
  const resv = { id: 'rs1', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 160, when: 'ats', mode: 'once', pay: 'usd', acct: 'a1', createdAt: fireAt - 3600e3, fireAt };
  const { user, book } = await run(userRecord({ usReserves: [resv] }), { us: usQuote(150) }, '2026-12-23T10:01:00+09:00');
  const tr = book.tradeLog[book.tradeLog.length - 1];
  ok('ATS 예약주문 — 10:00 정각 발주 → 10:01 크론에서 미체결로 옮겨져 시세 150에 체결',
    (user.usReserves || []).length === 0 && tr && tr.price === 150 && user.bookOrders.length === 0,
    `예약 ${(user.usReserves || []).length}건 · 체결 ${book.tradeLog.length}건 ${tr ? tr.price : ''}`);
}
{
  const fireAt = Date.parse('2026-12-23T10:00:00+09:00');
  const resv = { id: 'rs2', code: 'AAPL', name: '애플', side: 'buy', qty: 1, price: 100, when: 'ats', mode: 'period', until: '2026-12-31', pay: 'usd', acct: 'a1', createdAt: fireAt - 3600e3, fireAt };
  const { user } = await run(userRecord({ usReserves: [resv] }), { us: usQuote(150) }, '2026-12-23T10:01:00+09:00');
  const left = user.usReserves || [];
  const bo = user.bookOrders || [];
  ok('기간 예약주문 — 발주 후 다음 거래일(12-24 10:00)로 재예약 · 미체결 주문으로 접수',
    left.length === 1 && left[0].fireAt === Date.parse('2026-12-24T10:00:00+09:00') && bo.length === 1 && bo[0].id === 'rrs2#' + fireAt,
    `남은 예약 ${left.length}건 fireAt=${left[0] ? new Date(left[0].fireAt).toISOString() : ''} · 주문 ${bo.length}건`);
}

/* ══ ⑤ 해외 시세 캐시 설정 ═════════════════════════════════════════════════ */
{
  ok('SWR_CFG.usquote — fresh 4초 · stale 20초(예전 8/40초)',
    T.SWR_CFG.usquote.fresh === 4000 && T.SWR_CFG.usquote.stale === 20000,
    JSON.stringify(T.SWR_CFG.usquote));
}

const pass = results.filter(r => r.pass).length;
console.log(`\n${pass}/${results.length} 통과`);
process.exit(pass === results.length ? 0 : 1);
