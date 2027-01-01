/* ══════════════════════════════════════════════════════════════════════════════
   autotrade-engine-check.mjs — v18.2.6 🤖 AI 자동매매 엔진 검증
   ────────────────────────────────────────────────────────────────────────────
   [왜 이 테스트를 쓰나] 2026-12-28 사용자가 '운용 시작'을 눌러 운용 중으로 띄워
   두었는데도 체결이 0건이었다(같은 날 09:20 관리자 계좌 초기화로 자동 일시정지).
   원인은 ① 균형형 신호가 "골든크로스 ∧ RSI≤40" 을 동시에 요구해 사실상 0건
   ② 초단타·단타가 5분 주기라면서 일봉 지표만 계산 ③ 직접 0종이면 관심종목 밖엔
   후보가 없음 ④ 실계좌 예수금이 최소현금 유지에 막혀 0원이어도 화면에 안 보임
   ⑤ 정지(일일 손실·쿨다운) 중에도 일반 매수가 나가던 버그.
   이 테스트는 그 다섯 가지와 10종 성향의 매수·손절·익절·트레일링·분할·타임컷·
   DCA·신규상장 경로를 모두 실제 틱(aiTickUser)으로 확인한다.

   ① 장 열림 + 충분한 예수금 + 매수 신호 → 실제 모의주문 체결 (모의계좌 실체결·가상)
   ② 장 닫힘 / 공휴일 / 일시정지 / 쿨다운 / 예수금 부족 / 1회 한도 미만 → 명확한 사유
   ③ 직접 0종 → 자동 후보 스캔 (관심·거래대금·모멘텀) + 후보 로그
   ④ 멀티 프리셋(초단타+단타+스윙+신규상장) 정상 신호 · IPO 단독/혼합 분리
   ⑤ 10종 성향 — 초단타·단타·스윙·중기·장타·DCA·방어형·성장주·역발상·신규상장
   ⑥ 성능·안전 — in-flight lock · 5분봉 집계 · 예수금 스냅샷 · 관망 KV 쓰기 0회
   실행: node tests/autotrade-engine-check.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import { pathToFileURL } from 'node:url';

const WORKER = new URL('../_worker.js', import.meta.url).href;
const mod = await import(WORKER);
const T = mod.__aitest;
if (!T) { console.error('__aitest export missing'); process.exit(1); }

const UID = 'aitester1826';
const PASS = 'spass-v1826';
let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

/* ── 가짜 KV · API · 고정 시각 도우미 ─────────────────────────────────────── */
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
function seedKV(extra) {
  const acc = { name: 'AI테스터', email: '', pass: PASS, acctPass: 'hpin', created: 1, tier: 'pro', tierUntil: null };
  const book = { cash: 10000000, usdCash: 5000, usdSettling: [], holdings: [], tradeLog: [], tradeArchive: {} };
  const usr = { rv: 1, savedAt: 1000, resetEpoch: 0, bookRev: 0,
    acctList: [{ id: 'a1', type: 'general', no: '111', pw: 'hpin', cashSet: 1 }], acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: book }, cash: book.cash, usdCash: book.usdCash, holdings: [], tradeLog: [], tradeArchive: {},
    watchlist: ['005930', '000660'], bookOrders: [], usrReserves: [], srvFills: [], srvNotes: [] };
  const init = {
    ['live-accounts:acc:' + UID]: JSON.stringify(acc), ['app:acc:' + UID]: JSON.stringify(acc),
    ['live-accounts:usr:' + UID]: JSON.stringify(usr), ['app:usr:' + UID]: JSON.stringify(usr),
  };
  return fakeKV(Object.assign(init, extra || {}));
}
async function api(env, route, body, method, headers) {
  const req = new Request('https://live-stock.test/api/ai-trade/' + route, {
    method: method || 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}),
    body: (method === 'GET' || method === 'HEAD') ? undefined : JSON.stringify(body || {}),
  });
  const res = await mod.default.fetch(req, env, { waitUntil() {} });
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, j };
}
const kst = (y, mo, d, H, Mi) => Date.UTC(y, mo - 1, d, H - 9, Mi || 0);
const ymd = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const dayStr = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
const NOW_OK = kst(2026, 12, 28, 10, 0);          /* 2026-12-28(월) 10:00 KST — KRX 정규장 */
const closeEnv = (kv) => ({ APP_KV: kv });

function mkQuote(price, prev, opt = {}) {
  return Object.assign({ price, reg: price, over: price, prev, regular: true, overOpen: false, open: true,
    op: opt.open != null ? opt.open : price, hi: opt.hi != null ? opt.hi : price, lo: opt.lo != null ? opt.lo : price,
    status: 'OPEN', name: opt.name || '', tail: '', vol: opt.vol != null ? opt.vol : 2000 }, {});
}
function mkUsr(cash, extra) {
  const book = { cash: cash != null ? cash : 10000000, usdCash: 5000, usdSettling: [], holdings: [], tradeLog: [], tradeArchive: {} };
  return Object.assign({ rv: 1, savedAt: 1000, resetEpoch: 0, bookRev: 0,
    acctList: [{ id: 'a1', type: 'general', no: '111', pw: 'hpin', cashSet: 1 }], acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: book }, cash: book.cash, usdCash: book.usdCash, holdings: book.holdings, tradeLog: book.tradeLog, tradeArchive: {},
    watchlist: ['005930'], bookOrders: [], srvReserves: [], usrReserves: [], srvFills: [], srvNotes: [] }, extra || {});
}
/* 일봉 합성 — 마지막 봉 날짜 = now 의 KST 날짜 */
function mkDaily(now, closes, vols) {
  const N = closes.length, out = [];
  for (let i = 0; i < N; i++) {
    const d = ymd(now - (N - 1 - i) * 86400000);
    const c = closes[i];
    out.push({ d, o: c * 0.998, h: c * 1.002, l: c * 0.997, c, v: (vols && vols[i] != null) ? vols[i] : 1000 });
  }
  out[N - 1].d = ymd(now);
  return out;
}
function waveDaily(n, base = 100, amp = 0.07, per = 16) {
  return Array.from({ length: n }, (_, i) => Math.round(base * (1 + amp * Math.sin(i / per * 2 * Math.PI) + i * 0.0002) * 100) / 100);
}
function mkBotCfg(cfgRaw, now, usr) {
  const cfg = T.aiNormCfg(Object.assign({ on: true }, cfgRaw));
  cfg.on = true;
  cfg.notifications = Object.assign({}, T.aiDefCfg().notifications, { enabled: false });
  const bot = T.aiNewBot(UID);
  bot.cfg = cfg; bot.st.running = true; bot.st.dayKey = dayStr(now);
  if (cfg.execMode === 'sim') bot.st.sim = { cash: cfg.budget, pos: {}, stats: { buys: 0, sells: 0, wins: 0, losses: 0, realizedPnl: 0, trades: 0 }, startedAt: 1 };
  return bot;
}
const baseCfgRaw = (over) => Object.assign(T.aiDefCfg(), {
  on: true, execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }],
  market: 'kr', notifications: Object.assign({}, T.aiDefCfg().notifications, { enabled: false }),
}, over || {});
/* 성향 프리셋 적용 + 개인 설정(예산·종목·실행 모드) 고정 */
function presetCfg(keys, over) {
  const base = T.aiNormCfg(baseCfgRaw());
  let cfg = (Array.isArray(keys) && keys.length) ? T.aiApplyStyles(base, keys) : base;
  if (!cfg) cfg = base;
  cfg.on = true;
  cfg.notifications = Object.assign({}, T.aiDefCfg().notifications, { enabled: false });
  if (over) Object.assign(cfg, over);
  return T.aiNormCfg(cfg);
}

/* ── 5분봉(1분봉 집계) 합성 — 09:00 부터 5분봉 78개(=390분, 15:30 까지) ─────── */
function sinus5(amp = 4) {
  const c5 = []; for (let i = 0; i < 78; i++) c5.push(Math.round((100 + amp * Math.sin(i / 5) + 1.5 * Math.sin(i / 2.3) + i * 0.02) * 100) / 100);
  return c5;
}
function minuteRowsFrom5(closes5, opts) {
  opts = opts || {};
  const rows = []; let t = 9 * 60; const ymdS = opts.ymd || '20261228';
  for (let bi = 0; bi < closes5.length; bi++) {
    const c = closes5[bi];
    for (let k = 0; k < 5; k++) {
      const hh = String(Math.floor(t / 60)).padStart(2, '0'), mm = String(t % 60).padStart(2, '0');
      rows.push({ d: ymdS + hh + mm, o: c, h: c, l: c, c: c, v: 1000 });
      t++;
    }
  }
  if (opts.spikeLast) { const n = rows.length; for (let k = n - 5; k < n; k++) rows[k].v = 4000; }
  return rows;
}
/* 5분봉 흐름에서 '매수 신호'가 나오는 첫 컷(5분봉 개수)을 찾는다 */
function findIntraBuyCut(cfg, closes5) {
  const full = minuteRowsFrom5(closes5, {});
  for (let bi = 8; bi <= closes5.length; bi++) {
    const cut = bi * 5;
    const rows = full.slice(0, cut).map((r, k, a) => (k >= a.length - 5 ? Object.assign({}, r, { v: 4000 }) : r));   /* 마지막 5분봉 거래량 급증 */
    const now = kst(2026, 12, 28, 9, 0) + cut * 60000;
    const q = { price: closes5[bi - 1], prev: closes5[0], op: closes5[0], hi: closes5[bi - 1], lo: closes5[bi - 1] };
    const ind = T.aiIntradayInd(T.aiAggIntraday(rows, now), q, cfg, now);
    if (!ind) continue;
    const sig = T.aiSignal(cfg.strategy, ind, cfg);
    if (sig && sig.action === 'buy') return { bi, cut, now, rows, closes5: closes5.slice(0, bi), sig };
  }
  return null;
}
/* 일봉 흐름에서 '매수 신호'가 나오는 날을 찾는다(volSpike 그날 거래량 4배) */
function findDailyBuy(cfg, closes) {
  for (let i = Math.max(30, Math.min(cfg.maLong || 0, 125) + 2); i < closes.length; i++) {
    const now = kst(2026, 12, 28, 10, 0) - (closes.length - 1 - i) * 86400000;
    if (!T.aiMarketState(now, cfg).krOpen) continue;   /* 주말·공휴일은 장이 안 열린다 */
    const cs = closes.slice(0, i + 1), vols = cs.map(() => 1000); vols[vols.length - 1] = 4000;
    const ind = T.aiIndicators(mkDaily(now, cs, vols), mkQuote(cs[cs.length - 1], cs[cs.length - 2]), cfg, now);
    if (!ind) continue;
    const sig = T.aiSignal(cfg.strategy, ind, cfg);
    if (sig && sig.action === 'buy') return { i, now, closes: cs, vols, sig };
  }
  return null;
}
const TARGET_1 = [{ code: '005930', name: '삼성전자', us: 0 }];

console.log('── ① 장 열림 + 충분한 예수금 + 매수 신호 → 실제 체결 ─────────────────────');
{
  /* A1. 모의계좌 실체결 — RSI 과매도 커스텀 전략 (기존 경로 회귀) */
  const cfg = presetCfg(['swing'], {
    strategy: 'custom', execMode: 'real', budget: 1000000, maxPerBuy: 500000, maxDailyTrades: 10, minCashPct: 0,
    custom: { logic: 'AND', buy: ['rsiOversold'], sell: ['rsiOverbought'] }, rsiBuy: 30, rsiSell: 70, minScore: 0,
    orderUnit: 'amt', orderAmt: 300000, stopLossPct: 5, takeProfitPct: 10, splitSteps: 1, takeStepOn: false, trailOn: false,
    dayTimeCut: '', ipoMode: { enabled: false },
  });
  cfg.investmentStyles = []; cfg.styleCustom = false; cfg.strategy = 'custom'; cfg.intradayOn = false;
  const bot = mkBotCfg(cfg, NOW_OK);
  const usr = mkUsr(10000000);
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  const res = await T.aiTickUser(UID, bot, usr, NOW_OK, {
    quotes: { '005930': mkQuote(85, 88, { open: 88, hi: 88.5, lo: 84.5 }) },
    candles: { '005930': mkDaily(NOW_OK, falling) }, fx: null, ipoList: [], targets: TARGET_1 });
  const tr = res.trades[0];
  ok('A1 실체결 매수 — 시그널 buy → 계좌 원장에 체결 1건', res.trades.length === 1 && tr.side === 'buy' && tr.qty > 0, tr && `${tr.qty}주 @${tr.price}`);
  const bk = usr.acctBooks.a1;
  ok('A1 체결 후 — 예수금 차감 · 보유 추가 · 거래내역 ai:1 · rv/bookRev ↑ · srvFills',
    bk.cash < 10000000 && bk.holdings.length === 1 && bk.tradeLog.length === 1 && bk.tradeLog[0].ai === 1 && usr.rv === 2 && usr.bookRev === 1 && usr.srvFills.length === 1);
  ok('A1 이번 점검 기록(evals) — decision trade · fillPrice · tag', res.evals.length === 1 && res.evals[0].decision === 'trade' && res.evals[0].fillPrice === 85 && !!res.evals[0].tag, JSON.stringify(res.evals[0]).slice(0, 120));

  /* A2. 가상 시뮬레이션 — 일봉 균형형(새 규칙) 매수 → 가상 포지션 생성 */
  const w = waveDaily(200);
  const cfgB = presetCfg(['swing'], { execMode: 'sim', budget: 1000000 });
  const hit = findDailyBuy(cfgB, w);
  ok('A2 일봉 균형형(스윙) — 파동 데이터에서 실제 매수 신호 발견', !!hit && hit.sig.action === 'buy', hit && `${hit.sig.code} 확신도 ${hit.sig.score} · RSI ${hit.sig.reason.slice(0, 40)}`);
  if (hit) {
    const bot2 = mkBotCfg(cfgB, hit.now); bot2.st.dayKey = dayStr(hit.now);
    const q2 = mkQuote(hit.closes[hit.closes.length - 1], hit.closes[hit.closes.length - 2]);
    const r2 = await T.aiTickUser(UID, bot2, mkUsr(10000000), hit.now, { quotes: { '005930': q2 }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('A2 가상 매수 체결 — sim.pos 생성 · 현금 차감 · decision trade', r2.trades.length === 1 && r2.trades[0].side === 'buy' && !!bot2.st.sim.pos['005930'] && bot2.st.sim.cash < 1000000 && r2.evals[0].decision === 'trade',
      r2.trades[0] && `${r2.trades[0].qty}주 @${r2.trades[0].price} tag=${r2.trades[0].tag}`);
  }
}

console.log('── ② 장 닫힘 · 정지 · 예수금 부족 — 명확한 사유 ─────────────────────────');
{
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  const cfgBuy = presetCfg(['swing'], { execMode: 'sim', strategy: 'custom', custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0, intradayOn: false, orderUnit: 'amt', orderAmt: 200000, maxPerBuy: 500000, minCashPct: 0, stopLossPct: 0, takeProfitPct: 0, splitSteps: 1, dayTimeCut: '' });
  cfgBuy.investmentStyles = []; cfgBuy.styleCustom = false; cfgBuy.strategy = 'custom'; cfgBuy.intradayOn = false;
  const depsBuy = (now) => ({ quotes: { '005930': mkQuote(85, 88, { open: 88, hi: 88.5, lo: 84.5 }) }, candles: { '005930': mkDaily(now, falling) }, fx: null, ipoList: [], targets: TARGET_1 });

  /* B1. 주말 */
  let bot = mkBotCfg(cfgBuy, NOW_OK);
  let r = await T.aiTickUser(UID, bot, mkUsr(10000000), kst(2026, 12, 27, 10, 0), depsBuy(NOW_OK));
  ok('B1 주말 틱 → skipped market_closed', r.skipped === 'market_closed' && r.trades.length === 0, r.skipped);

  /* B2. 평일 공휴일(2027-01-01 신정) — 예전에는 '장 열림'으로 오판했다 */
  const holNow = kst(2027, 1, 1, 10, 0);
  ok('B2 공휴일 판정 — aiKrHoliday(2027-01-01)=true', T.aiKrHoliday(holNow) === true);
  bot = mkBotCfg(cfgBuy, holNow);
  r = await T.aiTickUser(UID, bot, mkUsr(10000000), holNow, depsBuy(holNow));
  const msH = T.aiMarketState(holNow, cfgBuy);
  ok('B2 신정 10:00 → skipped market_closed · krReason "공휴일 휴장"', r.skipped === 'market_closed' && msH.krOpen === false && /공휴일 휴장/.test(msH.krReason), msH.krReason);

  /* B3. 장 시작 전 (정규장 모드 08:30) */
  bot = mkBotCfg(cfgBuy, NOW_OK);
  const pre = kst(2026, 12, 28, 8, 30);
  r = await T.aiTickUser(UID, bot, mkUsr(10000000), pre, depsBuy(NOW_OK));
  ok('B3 장 시작 전(08:30 · regular) → skipped · 사유 "장 시작 전"', r.skipped === 'market_closed' && /장 시작 전/.test(T.aiMarketState(pre, cfgBuy).krReason), T.aiMarketState(pre, cfgBuy).krReason);

  /* B4. 일시정지(일일 손실 한도) — 예전에는 IPO 경로만 막고 일반 매수는 나갔다 */
  bot = mkBotCfg(cfgBuy, NOW_OK);
  bot.st.haltedDay = dayStr(NOW_OK); bot.st.haltedReason = '일일 손실 한도 (-50,000원) 도달 — 오늘 자동매매 정지';
  r = await T.aiTickUser(UID, bot, mkUsr(10000000), NOW_OK, depsBuy(NOW_OK));
  ok('B4 일일 손실 한도 정지 중 → 매수 체결 0건 · eval skipCode halted · 사유 로그',
    r.trades.length === 0 && r.evals[0].decision === 'skip' && r.evals[0].blockCode === 'halted' && /일일 손실 한도/.test(r.evals[0].skip) && r.logs.some(l => /신호 보류/.test(l.reason) && /일일 손실 한도/.test(l.reason)),
    r.evals[0].skip);

  /* B5. 연속 손절 쿨다운 */
  bot = mkBotCfg(cfgBuy, NOW_OK);
  bot.st.cooldownUntil = NOW_OK + 25 * 60000;
  r = await T.aiTickUser(UID, bot, mkUsr(10000000), NOW_OK, depsBuy(NOW_OK));
  ok('B5 쿨다운 중 → 매수 0건 · skipCode halted · "쿨다운" 사유', r.trades.length === 0 && r.evals[0].blockCode === 'halted' && /쿨다운/.test(r.evals[0].skip), r.evals[0].skip);

  /* B6. 실계좌 예수금 부족 — 계좌 예수금 3,895원 · 최소현금 10% 유지 → 주문 가능 0원 */
  const cfgReal = presetCfg(['swing'], { execMode: 'real', strategy: 'custom', custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0, intradayOn: false, orderUnit: 'pct', orderPct: 23.33, maxPerBuy: 262500, minCashPct: 10, stopLossPct: 4.88, takeProfitPct: 10.63, splitSteps: 1, dayTimeCut: '' });
  cfgReal.investmentStyles = []; cfgReal.styleCustom = false; cfgReal.strategy = 'custom'; cfgReal.intradayOn = false;
  bot = mkBotCfg(cfgReal, NOW_OK);
  const usrPoor = mkUsr(3895);
  usrPoor.acctBooks.a1.holdings = [{ code: '445680', qty: 74, avg: 67600, name: '큐리옥스' }, { code: '032620', qty: 1001, avg: 4945, name: 'GC메디아이' }];
  r = await T.aiTickUser(UID, bot, usrPoor, NOW_OK, depsBuy(NOW_OK));
  const evP = r.evals[0];
  ok('B6 예수금 부족(3,895원) → 체결 0건 · skipCode insuff · "예수금 부족" + 배정·주문 가능 금액 병기',
    r.trades.length === 0 && evP.decision === 'skip' && evP.blockCode === 'insuff' && /예수금 부족/.test(evP.skip) && /배정 1,000,000원/.test(evP.skip) && /주문 가능 0원/.test(evP.skip) && /3,895원/.test(evP.skip), evP.skip);
  const snap = T.aiCashSnapshot(bot, usrPoor, NOW_OK);
  ok('B6 예수금 스냅샷 — 계좌 3,895원 · 주문 가능 0원 · 최소현금 유지 > 0 · 1회 한도 233,300원',
    snap.mode === 'real' && snap.cash === 3895 && snap.usable === 0 && snap.reserve > 0 && snap.minTicket === 233300, JSON.stringify(snap));
  const pay = T.aiStatePayload(UID, bot, usrPoor, NOW_OK, null);
  ok('B6 state 응답에 cash 스냅샷 포함(배너가 같은 숫자를 쓴다)', pay.cash && pay.cash.usable === 0 && pay.cash.cash === 3895 && pay.autoScan === false);

  /* B7. 1회 주문 한도 미만 — 1회 한도 233,300원 < 1주 1,117,000원 */
  const cfgTicket = Object.assign({}, cfgBuy, { execMode: 'sim', orderUnit: 'pct', orderPct: 23.33, maxPerBuy: 262500, maxWeightPct: 30 });
  bot = mkBotCfg(cfgTicket, NOW_OK);
  r = await T.aiTickUser(UID, bot, mkUsr(10000000), NOW_OK, {
    quotes: { '005930': mkQuote(1117000, 1100000, { open: 1100000, hi: 1120000, lo: 1100000 }) },
    candles: { '005930': mkDaily(NOW_OK, falling.map(x => x * 13000)) }, fx: null, ipoList: [], targets: TARGET_1 });
  ok('B7 1회 주문 한도가 1주 가격보다 작으면 → skipCode ticket · "1회 주문 한도 … 미만"',
    r.trades.length === 0 && r.evals[0].blockCode === 'ticket' && /1회 주문 한도 233,300원 미만/.test(r.evals[0].skip) && /1주 1,117,000원 필요/.test(r.evals[0].skip), r.evals[0].skip);

  /* B8. 지금 신호 분석 — 장 닫힘 사유 + 예수금 부족 사유가 카드에 그대로 */
  bot = mkBotCfg(cfgReal, NOW_OK);
  const anClosed = await T.aiAnalyze(UID, bot, usrPoor, kst(2026, 12, 28, 16, 0), bot.cfg, { quotes: { '005930': mkQuote(85, 88) }, candles: { '005930': mkDaily(NOW_OK, falling) }, fx: null, ipoList: [], targets: TARGET_1 });
  ok('B8 analyze(장 마감) — decision skip · "국내장 마감" 사유', anClosed.ok && anClosed.items[0].decision === 'skip' && /국내장 마감/.test(anClosed.items[0].skip), anClosed.items[0].skip);
  const anPoor = await T.aiAnalyze(UID, bot, usrPoor, NOW_OK, bot.cfg, { quotes: { '005930': mkQuote(85, 88, { open: 88, hi: 88.5, lo: 84.5 }) }, candles: { '005930': mkDaily(NOW_OK, falling) }, fx: null, ipoList: [], targets: TARGET_1 });
  ok('B8 analyze(예수금 부족) — skipCode insuff · 주문 가능 예수금·배정 병기', anPoor.items[0].decision === 'skip' && anPoor.items[0].skipCode === 'insuff' && /주문 가능 예수금 0원/.test(anPoor.items[0].skip) && /배정 1,000,000원/.test(anPoor.items[0].skip), anPoor.items[0].skip);
  ok('B8 analyze 응답 — cash 스냅샷 · market.krReason 포함', anPoor.cash && anPoor.cash.usable === 0 && /정규장/.test(anPoor.market.krReason || ''));
}

console.log('── ③ 직접 0종 → 자동 후보 스캔 ──────────────────────────────────────────');
{
  const n1 = T.aiScanNormalizeList(['005930', { code: '000660', name: 'SK하이닉스', src: '모멘텀' }, 'AAPL', { code: '005930', src: '관심종목' }, { code: '0158J0', name: '제논', us: 0 }], { market: 'kr' });
  ok('C1 스캔 목록 정리 — 중복 제거 · 시장 필터(AAPL 제외) · 이름 보존', n1.length === 3 && n1[0].code === '005930' && n1[1].code === '000660' && n1[1].src === '모멘텀' && !n1.some(x => x.code === 'AAPL'), JSON.stringify(n1));
  ok('C2 aiScanCandidates(deps.candidates) — 주입 목록을 그대로 정규화', (await T.aiScanCandidates({ market: 'kr' }, { watchlist: [] }, NOW_OK, { candidates: ['005930', '000660'] })).length === 2);

  const cfgAuto = presetCfg(['swing'], { execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [] });
  cfgAuto.intradayOn = false;
  const w = waveDaily(200);
  const hit = findDailyBuy(cfgAuto, w);
  const q = mkQuote(hit.closes[hit.closes.length - 1], hit.closes[hit.closes.length - 2]);
  const cands = [{ code: '005930', name: '삼성전자', us: 0, src: '거래대금' }, { code: '000660', name: 'SK하이닉스', us: 0, src: '모멘텀' }, { code: '035720', name: '카카오', us: 0, src: '관심종목' }];
  const bot = mkBotCfg(cfgAuto, hit.now); bot.st.dayKey = dayStr(hit.now);
  const usr = mkUsr(10000000, { watchlist: ['035720'] });
  const deps = { candidates: cands, quotes: { '005930': q, '000660': mkQuote(100, 99) }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols), '000660': mkDaily(hit.now, waveDaily(120)) }, fx: null, ipoList: [] };
  const r = await T.aiTickUser(UID, bot, usr, hit.now, deps);
  ok('C3 직접 0종 → 주입된 3개 후보(관심·거래대금·모멘텀)를 스캔해 평가', Array.isArray(r.scan) && r.scan.length === 3 && r.scan.map(x => x.src).join(',') === '거래대금,모멘텀,관심종목' && r.evals.length === 3, JSON.stringify(r.scan));
  ok('C3 후보 로그 — "직접 0종 → 자동 후보 3종 (거래대금 1 · 모멘텀 1 · 관심종목 1)" 1회 기록', r.logs.some(l => /자동 후보 3종/.test(l.reason) && /거래대금 1/.test(l.reason) && /모멘텀 1/.test(l.reason)), (r.logs.find(l => /자동 후보/.test(l.reason)) || {}).reason);
  ok('C3 스캔 후보 중 매수 신호 종목은 실제 체결', r.trades.some(t => t.code === '005930' && t.side === 'buy'), r.trades.map(t => t.code + ':' + t.side).join(','));
  ok('C3 시세 없는 후보(035720)는 "시세 없음" 스킵 사유로 남음', r.evals.some(e => e.code === '035720' && e.blockCode === 'nodata' && /시세 없음/.test(e.skip)));
  bot.log = []; bot.st.lastSig = {};
  const r2 = await T.aiTickUser(UID, bot, usr, hit.now + 60000, deps);
  ok('C3 같은 후보 목록 반복 틱 → 후보 스캔 로그 재기록 없음(KV 쓰기 절약)', !r2.logs.some(l => /자동 후보 3종/.test(l.reason)));
  const an = await T.aiAnalyze(UID, bot, usr, hit.now, bot.cfg, deps);
  ok('C5 analyze(직접 0종) — autoScan true · scan 3종 반환 · item에 출처(src) 표시', an.ok && an.autoScan === true && Array.isArray(an.scan) && an.scan.length === 3 && an.items.some(x => x.src === '모멘텀'));
}

console.log('── ④ 멀티 프리셋(초단타+단타+스윙+신규상장) 정상 신호 ────────────────────');
{
  const cfg4 = presetCfg(['ipo', 'daytrade', 'scalp', 'swing'], { execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [] });
  ok('D1 4개 조합 — 전략 균형형 · 5분봉 지표 ON · 신규상장 모드 ON · 확신도 53',
    cfg4.strategy === 'balanced' && cfg4.intradayOn === true && cfg4.ipoMode.enabled === true && cfg4.minScore === 53,
    JSON.stringify({ strategy: cfg4.strategy, intradayOn: cfg4.intradayOn, ipo: cfg4.ipoMode.enabled, minScore: cfg4.minScore }));
  ok('D1 4개 조합 — 수치 평균(MA 4/15 · RSI 30/70 · 5분 주기 · 타임컷 15:10 · 1회 23.33%)',
    cfg4.maShort === 4 && cfg4.maMid === 15 && cfg4.rsiBuy === 30 && cfg4.rsiSell === 70 && cfg4.intervalMin === 5 && cfg4.dayTimeCut === '15:10' && Math.abs(cfg4.orderPct - 23.33) < 0.02,
    JSON.stringify({ ma: [cfg4.maShort, cfg4.maMid], rsi: [cfg4.rsiBuy, cfg4.rsiSell], iv: cfg4.intervalMin, cut: cfg4.dayTimeCut, pct: cfg4.orderPct }));
  const c5 = sinus5(4);
  const hit = findIntraBuyCut(cfg4, c5);
  ok('D4 4개 조합 5분봉 — 실제 매수 신호 산출(골든크로스 또는 추세 눌림)', !!hit && hit.sig.action === 'buy' && hit.sig.score >= 53, hit && `${hit.sig.code} 확신도 ${hit.sig.score} · ${hit.sig.reason.slice(0, 70)}`);

  /* 저장된 옛 설정(intradayOn 없음 · investmentStyles 있음) → 자동 이관 */
  const legacy = T.aiNormCfg({ investmentStyle: 'custom', investmentStyles: ['ipo', 'daytrade', 'scalp', 'swing'], strategy: 'balanced', maShort: 4, maMid: 15 });
  ok('D4 옛 저장 설정(intradayOn 없음) → 성향(scalp/daytrade 포함) 기준 intradayOn=true 자동 이관', legacy.intradayOn === true);
  const legacySwing = T.aiNormCfg({ investmentStyle: 'swing', strategy: 'balanced' });
  ok('D4 swing 단독 옛 설정 → intradayOn=false (일봉 유지)', legacySwing.intradayOn === false);

  /* IPO 단독 vs 혼합 분리 */
  const cfgIpo = presetCfg(['ipo'], { execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자', us: 0 }] });
  ok('D2 신규상장 단독 — 전략 ipo · ipoMode ON · intradayOn OFF', cfgIpo.strategy === 'ipo' && cfgIpo.ipoMode.enabled === true && cfgIpo.intradayOn === false);
  const nowIpo = kst(2026, 12, 28, 9, 10);
  const ipoList = [{ code: '0158J0', name: '제논', listed: '20261228', poPrice: 10000, price: 25000, ratio: 150 }];
  const depsIpo = {
    quotes: { '005930': mkQuote(85, 85), '0158J0': mkQuote(22000, 10000, { open: 20000, hi: 22500, lo: 19500 }) },
    candles: { '005930': mkDaily(nowIpo, waveDaily(80)), '0158J0': [{ d: '20261228', o: 20000, h: 22500, l: 19500, c: 22000, v: 100000 }] },
    minute: { '0158J0': { prevBarUp: true, mVolRatio: 2.5 } }, ipoList, fx: null, targets: [{ code: '005930', name: '삼성전자', us: 0 }],
  };
  const botIpo = mkBotCfg(cfgIpo, nowIpo); botIpo.st.dayKey = dayStr(nowIpo);
  const rIpo = await T.aiTickUser(UID, botIpo, mkUsr(10000000), nowIpo, depsIpo);
  ok('D2 IPO 단독 — 일반 종목(005930)은 "신규 상장주 전용 모듈" 관망, 신규상장(0158J0)은 IPO 진입 체결',
    rIpo.trades.length === 1 && rIpo.trades[0].code === '0158J0' && /IPO 진입/.test(rIpo.trades[0].tag) && rIpo.evals.some(e => e.code === '005930' && e.action === 'hold' && /신규 상장주 전용/.test(e.reason)),
    rIpo.trades.map(t => t.code + ':' + t.tag).join(','));

  /* 혼합(4개 조합) — 일반 종목은 5분봉 균형형, 신규상장은 IPO 모듈 (분리 처리) */
  if (hit) {
    const rowsCut = hit.rows, bi = hit.bi;
    const nowM = hit.now;
    const prevClose = waveDaily(80)[79];
    const cfgMix = cfg4;
    const botM = mkBotCfg(cfgMix, nowM); botM.st.dayKey = dayStr(nowM);
    const dailyM = waveDaily(80).map(x => x * 1);   /* 005930 일봉은 100 근처 */
    const depsMix = {
      candidates: [{ code: '005930', name: '삼성전자', us: 0, src: '거래대금' }, { code: '0158J0', name: '제논', us: 0, src: '신규상장' }],
      quotes: { '005930': mkQuote(hit.closes5[hit.closes5.length - 1], prevClose, { open: hit.closes5[0], hi: hit.closes5[hit.closes5.length - 1], lo: hit.closes5[0] }), '0158J0': mkQuote(22000, 10000, { open: 20000, hi: 22500, lo: 19500 }) },
      candles: { '005930': mkDaily(nowM, dailyM), '0158J0': [{ d: ymd(nowM), o: 20000, h: 22500, l: 19500, c: 22000, v: 100000 }] },
      minuteCandles: { '005930': rowsCut }, minute: { '0158J0': { prevBarUp: true, mVolRatio: 2.5 } },
      ipoList: [{ code: '0158J0', name: '제논', listed: ymd(nowM), poPrice: 10000 }], fx: null,
    };
    const rMix = await T.aiTickUser(UID, botM, mkUsr(10000000), nowM, depsMix);
    ok('D3 혼합 — 일반 종목(005930)은 5분봉 균형형 매수 체결', rMix.trades.some(t => t.code === '005930' && t.side === 'buy'), rMix.trades.map(t => t.code + ':' + t.tag).join(','));
    ok('D3 혼합 — 신규상장(0158J0)은 IPO 모듈이 따로 판단(진입 또는 관망 + ipoDetected)',
      rMix.evals.some(e => e.code === '0158J0' && (e.isIpo === 1)) && (rMix.trades.some(t => t.code === '0158J0' && /IPO/.test(t.tag)) || rMix.notifs.some(n => n.type === 'ipoDetected')),
      JSON.stringify(rMix.evals.find(e => e.code === '0158J0') || {}).slice(0, 140));
  }
}

console.log('── ⑤ 10종 성향 — 매수와 청산(익절·손절·트레일링·분할·타임컷·DCA·IPO) ──────');
{
  /* ① 초단타 — 5분봉 매수 → +3% 익절 */
  {
    const cfg = presetCfg(['scalp'], { execMode: 'sim', budget: 1000000 });
    const hit = findIntraBuyCut(cfg, sinus5(4));
    const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
    const px = hit.closes5[hit.closes5.length - 1];
    const d0 = { quotes: { '005930': mkQuote(px, hit.closes5[0], { open: hit.closes5[0], hi: px, lo: px }) }, candles: { '005930': mkDaily(hit.now, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 };
    const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, d0);
    ok('⑤-1 초단타 — 5분봉 지표로 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy' && rb.evals[0].indMode === '5분봉', rb.trades[0] && `${rb.trades[0].qty}주 @${rb.trades[0].price}`);
    const avg = rb.trades[0].price;
    const t1 = hit.now + 5 * 60000, up = Math.round(avg * 1.03);
    const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(up, px) }, candles: { '005930': mkDaily(t1, waveDaily(80)) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-1 초단타 — +3% 상승 → 익절 전량 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /익절/.test(rs.trades[0].tag) && !bot.st.sim.pos['005930'], rs.trades[0] && rs.trades[0].tag);
  }
  /* ② 단타 — 5분봉 매수 → -3.5% 손절 */
  {
    const cfg = presetCfg(['daytrade'], { execMode: 'sim', budget: 1000000 });
    const hit = findIntraBuyCut(cfg, sinus5(4));
    const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
    const px = hit.closes5[hit.closes5.length - 1];
    const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, hit.closes5[0], { open: hit.closes5[0], hi: px, lo: px }) }, candles: { '005930': mkDaily(hit.now, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-2 단타 — 5분봉 지표로 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && `${rb.trades[0].qty}주 @${rb.trades[0].price}`);
    const avg = rb.trades[0].price;
    const t1 = hit.now + 5 * 60000, dn = Math.floor(avg * 0.96);
    const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(dn, px) }, candles: { '005930': mkDaily(t1, waveDaily(80)) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-2 단타 — -4% 하락 → 손절 전량 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /손절/.test(rs.trades[0].tag), rs.trades[0] && rs.trades[0].tag);
  }
  /* ③ 스윙 — 일봉 매수 → +11% 익절 */
  {
    const cfg = presetCfg(['swing'], { execMode: 'sim', budget: 1000000 });
    const w = waveDaily(200); const hit = findDailyBuy(cfg, w);
    const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
    const px = hit.closes[hit.closes.length - 1], prev = hit.closes[hit.closes.length - 2];
    const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, prev) }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-3 스윙 — 일봉 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
    const avg = rb.trades[0].price; const up = Math.round(avg * 1.11);
    const t1 = hit.now + 30 * 60000;
    const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(up, px) }, candles: { '005930': mkDaily(t1, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-3 스윙 — +11% → 익절 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /익절/.test(rs.trades[0].tag), rs.trades[0] && rs.trades[0].tag);
  }
  /* ④ 중기 — 모멘텀 일봉 매수 → +11% 분할익절 1단계 */
  {
    const cfg = presetCfg(['midterm'], { execMode: 'sim', budget: 1000000 });
    const w = waveDaily(200, 100, 0.07, 16); const hit = findDailyBuy(cfg, w);
    ok('⑤-4 중기 — 모멘텀(거래량 급증+20일 고점 돌파) 매수 신호', !!hit && hit.sig.code === 'mom_buy', hit && `${hit.sig.code} ${hit.sig.score}`);
    if (hit) {
      const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
      const px = hit.closes[hit.closes.length - 1], prev = hit.closes[hit.closes.length - 2];
      const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, prev) }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-4 중기 — 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
      const avg = rb.trades[0].price, tot = rb.trades[0].qty, up = Math.round(avg * 1.11);
      const t1 = hit.now + 60 * 60000;
      const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(up, px) }, candles: { '005930': mkDaily(t1, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-4 중기 — +11% → 분할익절 1단계(50%) 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /분할익절 1단계/.test(rs.trades[0].tag) && Math.abs(rs.trades[0].qty - Math.floor(tot * 0.5)) <= 1, rs.trades[0] && `${rs.trades[0].tag} ${rs.trades[0].qty}주`);
    }
  }
  /* ⑤ 장타 — 일봉 매수 → +41% 익절 */
  {
    const cfg = presetCfg(['longterm'], { execMode: 'sim', budget: 1000000 });
    const w = waveDaily(220); const hit = findDailyBuy(cfg, w);
    ok('⑤-5 장타 — 일봉 매수 신호(MA20/60/120)', !!hit, hit && `${hit.sig.code} ${hit.sig.score}`);
    if (hit) {
      const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
      const px = hit.closes[hit.closes.length - 1], prev = hit.closes[hit.closes.length - 2];
      const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, prev) }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-5 장타 — 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
      const avg = rb.trades[0].price, up = Math.round(avg * 1.41), t1 = hit.now + 60 * 60000;
      const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(up, px) }, candles: { '005930': mkDaily(t1, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-5 장타 — +41% → 익절 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /익절/.test(rs.trades[0].tag), rs.trades[0] && rs.trades[0].tag);
    }
  }
  /* ⑥ DCA — 매일 1회 적립, 같은 날 재실행 안 함, 다음 날 다시 매수 */
  {
    const cfg = presetCfg(['dca'], { execMode: 'sim', budget: 3000000 });
    const d0 = NOW_OK, bot = mkBotCfg(cfg, d0); bot.st.dayKey = dayStr(d0);
    const w = waveDaily(80);
    const dpx = 100, dq = mkQuote(dpx, 99);
    const r1 = await T.aiTickUser(UID, bot, mkUsr(10000000), d0, { quotes: { '005930': dq }, candles: { '005930': mkDaily(d0, w) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-6 DCA — 첫 점검에 적립 매수 체결', r1.trades.length === 1 && r1.trades[0].side === 'buy' && /DCA 적립/.test(r1.trades[0].tag), r1.trades[0] && r1.trades[0].tag);
    const r2 = await T.aiTickUser(UID, bot, mkUsr(10000000), d0 + 10 * 60000, { quotes: { '005930': dq }, candles: { '005930': mkDaily(d0, w) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-6 DCA — 같은 날 두 번째 점검은 적립 주기 대기(매수 없음)', r2.trades.length === 0 && r2.evals[0].skip && /적립 주기 대기/.test(r2.evals[0].skip), r2.evals[0].skip);
    const d1 = d0 + 86400000;
    const r3 = await T.aiTickUser(UID, bot, mkUsr(10000000), d1, { quotes: { '005930': mkQuote(101, 100) }, candles: { '005930': mkDaily(d1, w) }, fx: null, ipoList: [], targets: TARGET_1 });
    ok('⑤-6 DCA — 다음 날 다시 적립 매수', r3.trades.length === 1 && r3.trades[0].side === 'buy' && /DCA 적립/.test(r3.trades[0].tag), r3.trades[0] && r3.trades[0].tag);
  }
  /* ⑦ 초보·방어형 — 일봉 매수 → -3.5% 손절 */
  {
    const cfg = presetCfg(['defensive'], { execMode: 'sim', budget: 1000000 });
    const w = waveDaily(200); const hit = findDailyBuy(cfg, w);
    ok('⑤-7 방어형 — 일봉 매수 신호', !!hit, hit && `${hit.sig.code} ${hit.sig.score}`);
    if (hit) {
      const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
      const px = hit.closes[hit.closes.length - 1], prev = hit.closes[hit.closes.length - 2];
      const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, prev) }, candles: { '005930': mkDaily(hit.now, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-7 방어형 — 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
      const avg = rb.trades[0].price, dn = Math.floor(avg * 0.96), t1 = hit.now + 30 * 60000;
      const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(dn, px) }, candles: { '005930': mkDaily(t1, hit.closes, hit.vols) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-7 방어형 — -4% → 손절 매도', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /손절/.test(rs.trades[0].tag), rs.trades[0] && rs.trades[0].tag);
    }
  }
  /* ⑧ 공격·성장주형 — 5분봉 모멘텀 매수 → 고점 대비 -4% 트레일링 청산 */
  {
    const cfg = presetCfg(['growth'], { execMode: 'sim', budget: 1000000 });
    const hit = findIntraBuyCut(cfg, sinus5(4));
    ok('⑤-8 성장주 — 5분봉 모멘텀(거래량 급증+돌파) 매수 신호', !!hit && hit.sig.code === 'mom_buy', hit && `${hit.sig.code} ${hit.sig.score}`);
    if (hit) {
      const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
      const px = hit.closes5[hit.closes5.length - 1];
      const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, hit.closes5[0], { open: hit.closes5[0], hi: px, lo: px }) }, candles: { '005930': mkDaily(hit.now, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-8 성장주 — 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
      const avg = rb.trades[0].price;
      const t1 = hit.now + 10 * 60000, hi1 = Math.round(avg * 1.12);
      await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(hi1, px) }, candles: { '005930': mkDaily(t1, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 });
      const t2 = t1 + 5 * 60000, dn2 = Math.floor(hi1 * 0.955);
      const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t2, { quotes: { '005930': mkQuote(dn2, hi1) }, candles: { '005930': mkDaily(t2, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-8 성장주 — 고점 +12% 뒤 -4.5% → 트레일링 청산', rs.trades.some(t => t.side === 'sell' && /트레일링/.test(t.tag)), rs.trades.map(t => t.tag).join(','));
    }
  }
  /* ⑨ 변동성 역발상 — 5분봉 눌림목 매수 → +5.5% 분할익절 1단계 */
  {
    const cfg = presetCfg(['diprev'], { execMode: 'sim', budget: 1000000 });
    const hit = findIntraBuyCut(cfg, sinus5(4));
    ok('⑤-9 역발상 — 5분봉 눌림목(RSI 과매도+고점 대비 -3%) 매수 신호', !!hit && hit.sig.code === 'dip_buy', hit && `${hit.sig.code} ${hit.sig.score}`);
    if (hit) {
      const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
      const px = hit.closes5[hit.closes5.length - 1];
      const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), hit.now, { quotes: { '005930': mkQuote(px, hit.closes5[0], { open: hit.closes5[0], hi: px, lo: px }) }, candles: { '005930': mkDaily(hit.now, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-9 역발상 — 매수 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy', rb.trades[0] && rb.trades[0].tag);
      const avg = rb.trades[0].price, tot = rb.trades[0].qty, up = Math.round(avg * 1.055), t1 = hit.now + 5 * 60000;
      const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t1, { quotes: { '005930': mkQuote(up, px) }, candles: { '005930': mkDaily(t1, waveDaily(80)) }, fx: null, ipoList: [], targets: TARGET_1 });
      ok('⑤-9 역발상 — +5.5% → 분할익절 1단계 매도(40%)', rs.trades.length === 1 && rs.trades[0].side === 'sell' && /분할익절 1단계/.test(rs.trades[0].tag), rs.trades[0] && `${rs.trades[0].tag} ${rs.trades[0].qty}/${tot}`);
    }
  }
  /* ⑩ 신규 상장주 — IPO 진입 → 트레일링 + 타임컷 */
  {
    const cfg = presetCfg(['ipo'], { execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [] });
    const now = kst(2026, 12, 28, 9, 10);
    const ipoList = [{ code: '0158J0', name: '제논', listed: '20261228', poPrice: 10000 }];
    const bar = (t) => [{ d: '20261228', o: 20000, h: Math.max(22500, t), l: 19500, c: t, v: 100000 }];
    const depsAt = (t, px, minM) => ({ quotes: { '0158J0': mkQuote(px, 10000, { open: 20000, hi: Math.max(px, 22500), lo: 19500 }) }, candles: { '0158J0': bar(px) }, minute: { '0158J0': minM }, ipoList, fx: null, candidates: [{ code: '0158J0', name: '제논', us: 0, src: '신규상장' }] });
    const bot = mkBotCfg(cfg, now); bot.st.dayKey = dayStr(now);
    const rb = await T.aiTickUser(UID, bot, mkUsr(10000000), now, depsAt(now, 22000, { prevBarUp: true, mVolRatio: 2.5 }));
    ok('⑤-10 신규상장 — 관망 5분 경과 + 돌파 → IPO 진입 체결', rb.trades.length === 1 && rb.trades[0].side === 'buy' && /IPO 진입/.test(rb.trades[0].tag), rb.trades[0] && `${rb.trades[0].qty}주 @${rb.trades[0].price}`);
    const t1 = now + 10 * 60000;
    await T.aiTickUser(UID, bot, mkUsr(10000000), t1, depsAt(t1, 26000, { prevBarUp: true, mVolRatio: 1 }));
    const t2 = t1 + 60000;
    const rs = await T.aiTickUser(UID, bot, mkUsr(10000000), t2, depsAt(t2, 23800, { prevBarUp: false, mVolRatio: 0.5 }));
    ok('⑤-10 신규상장 — 고점 -8.5% → IPO 트레일링 청산', rs.trades.some(t => t.side === 'sell' && /IPO 트레일링/.test(t.tag)), rs.trades.map(t => t.tag).join(','));
    /* 타임컷 */
    const bot2 = mkBotCfg(cfg, now); bot2.st.dayKey = dayStr(now);
    await T.aiTickUser(UID, bot2, mkUsr(10000000), now, depsAt(now, 22000, { prevBarUp: true, mVolRatio: 2.5 }));
    const tc = kst(2026, 12, 28, 15, 5);
    const rtc = await T.aiTickUser(UID, bot2, mkUsr(10000000), tc, depsAt(tc, 23000, { prevBarUp: true, mVolRatio: 1 }));
    ok('⑤-10 신규상장 — 15:05(타임컷 15:00 경과) → IPO 타임컷 전량 청산', rtc.trades.length === 1 && rtc.trades[0].side === 'sell' && /IPO 타임컷/.test(rtc.trades[0].tag), rtc.trades[0] && rtc.trades[0].tag);
  }
}

console.log('── ⑥ 핵심 시나리오(사용자 재현) — 운용중·장열림·직접 0종·4개 프리셋 ───────');
{
  const cfg = presetCfg(['ipo', 'daytrade', 'scalp', 'swing'], { execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [] });
  const c5 = sinus5(4);
  const hit = findIntraBuyCut(cfg, c5);
  const bot = mkBotCfg(cfg, hit.now); bot.st.dayKey = dayStr(hit.now);
  const prevClose = waveDaily(80)[79];
  const px = hit.closes5[hit.closes5.length - 1];
  const cands = [{ code: '005930', name: '삼성전자', us: 0, src: '거래대금' }, { code: '000660', name: 'SK하이닉스', us: 0, src: '모멘텀' }, { code: '035720', name: '카카오', us: 0, src: '관심종목' }];
  const deps = { candidates: cands,
    quotes: { '005930': mkQuote(px, prevClose, { open: hit.closes5[0], hi: px, lo: hit.closes5[0] }), '000660': mkQuote(100, 99.5) },
    candles: { '005930': mkDaily(hit.now, waveDaily(80)), '000660': mkDaily(hit.now, waveDaily(80)) },
    minuteCandles: { '005930': hit.rows, '000660': minuteRowsFrom5(sinus5(2)) },
    fx: null, ipoList: [] };
  const usr = mkUsr(10000000, { watchlist: ['035720'] });
  const r1 = await T.aiTickUser(UID, bot, usr, hit.now, deps);
  ok('⑥1 운용중 + 장 열림 + 직접 0종 + 4개 프리셋 → 자동 후보 스캔 후 실제 매수 체결', r1.trades.some(t => t.side === 'buy') && r1.scan && r1.scan.length === 3,
    r1.trades.map(t => t.code + ':' + t.tag).join(','));
  const buyTr = r1.trades.find(t => t.code === '005930' && t.side === 'buy');
  const avg = buyTr ? buyTr.price : px;
  /* +3% 고점 → -1.2% 되돌림: 합성 트레일링(발동 +2.25% · 고점 대비 -1.15%) 청산 */
  const t2 = hit.now + 5 * 60000, hi2 = Math.round(avg * 1.03);
  await T.aiTickUser(UID, bot, usr, t2, { quotes: { '005930': mkQuote(hi2, px) }, candles: { '005930': mkDaily(t2, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: [{ code: '005930', name: '삼성전자', us: 0 }] });
  const t3 = t2 + 5 * 60000, dn3 = Math.floor(hi2 * 0.985);
  const r3 = await T.aiTickUser(UID, bot, usr, t3, { quotes: { '005930': mkQuote(dn3, hi2) }, candles: { '005930': mkDaily(t3, waveDaily(80)) }, minuteCandles: { '005930': hit.rows }, fx: null, ipoList: [], targets: [{ code: '005930', name: '삼성전자', us: 0 }] });
  ok('⑥2 자동 청산 — 고점 +3% 뒤 -1.2% → 합성 트레일링/익절 매도 체결', r3.trades.some(t => t.side === 'sell' && (t.code === '005930')), r3.trades.map(t => t.code + ':' + t.tag + ':' + (t.roi != null ? t.roi : '')).join(','));
  const evs = r1.evals || [];
  ok('⑥3 판정 카드 자료 — evals에 후보별 점수·지표·진입/스킵 사유가 모두 남는다',
    evs.length === 3 && evs.every(e => e.decision && e.reason != null) && evs.some(e => e.decision === 'trade') && evs.some(e => e.blockCode === 'nodata'),
    evs.map(e => `${e.code}:${e.decision}:${e.blockCode || '-'}`).join(' | '));
}

console.log('── ⑦ 성능 · 안전 — 5분봉 집계 · in-flight lock · 관망 KV 0쓰기 ────────────');
{
  const rows = minuteRowsFrom5([100, 101, 102], {});
  const bars = T.aiAggIntraday(rows, kst(2026, 12, 28, 9, 12));
  ok('⑦1 1분봉 15개 → 5분봉 3개로 묶임(시·고·저·종·거래량 합)', bars.length === 3 && bars[0].o === 100 && bars[2].c === 102 && bars[0].v === 5000, JSON.stringify(bars[0]));

  const cfg = presetCfg(['scalp'], { execMode: 'sim', budget: 1000000 });
  const c5 = sinus5(4); const hit = findIntraBuyCut(cfg, c5);
  const indI = T.aiIntradayInd(T.aiAggIntraday(hit.rows, hit.now), { price: hit.closes5[hit.closes5.length - 1], prev: c5[0], op: c5[0] }, cfg, hit.now);
  ok('⑦2 aiIntradayInd — 5분봉 지표 표시(intra=1 · barMin=5) · MA/RSI 계산', indI && indI.intra === 1 && indI.barMin === 5 && indI.maS != null && indI.rsi != null && indI.bars >= 6, indI && `bars=${indI.bars} MA ${indI.maS.toFixed(2)}/${indI.maM.toFixed(2)} RSI ${indI.rsi.toFixed(1)}`);

  /* 5분봉 데이터가 없으면 일봉으로 폴백 */
  const botF = mkBotCfg(cfg, NOW_OK); botF.st.dayKey = dayStr(NOW_OK);
  const w = waveDaily(200);
  const rF = await T.aiTickUser(UID, botF, mkUsr(10000000), NOW_OK, { quotes: { '005930': mkQuote(100, 99.5) }, candles: { '005930': mkDaily(NOW_OK, w) }, fx: null, ipoList: [], targets: TARGET_1 });
  ok('⑦3 intradayOn 이어도 5분봉이 없으면 일봉 지표로 폴백(평가 유지 · indMode "일봉")', rF.evals.length === 1 && rF.evals[0].indMode === '일봉', rF.evals[0] && rF.evals[0].indMode);

  /* in-flight lock — 동시 호출 두 번째는 busy */
  const flat = Array.from({ length: 40 }, () => 100);
  const botL = mkBotCfg(presetCfg(['swing'], { execMode: 'sim', budget: 1000000, minScore: 0 }), NOW_OK); botL.st.dayKey = dayStr(NOW_OK);
  const kvL = seedKV({ ['ai:bot:' + UID]: JSON.stringify(botL), 'ai:active_users': JSON.stringify({ v: 1, at: 0, users: { [UID]: { iv: 5, on: 1 } } }) });
  const depsL = { quotes: { '005930': mkQuote(100, 100) }, candles: { '005930': mkDaily(NOW_OK, flat) }, fx: null, ipoList: [], targets: TARGET_1 };
  const p1 = T.aiTick(closeEnv(kvL), kst(2026, 12, 28, 10, 0), { force: true, deps: depsL });
  const p2 = T.aiTick(closeEnv(kvL), kst(2026, 12, 28, 10, 0), { force: true, deps: depsL });
  const [o1, o2] = await Promise.all([p1, p2]);
  ok('⑦4 1분 크론 in-flight lock — 겹친 두 번째 호출은 busy 로 즉시 반환', (o1.busy === true) !== (o2.busy === true), JSON.stringify({ a: !!o1.busy, b: !!o2.busy }));

  /* 관망 반복 틱 → KV 쓰기 0회 (관망 틱은 lastEvalAt 도 안 쓴다) */
  const kvH = seedKV({ ['ai:bot:' + UID]: JSON.stringify(botL), 'ai:active_users': JSON.stringify({ v: 1, at: 0, users: { [UID]: { iv: 5, on: 1 } } }) });
  const envH = closeEnv(kvH);
  let out = await T.aiTick(envH, NOW_OK, { force: true, deps: depsL });
  const w1 = kvH.__writes.get('ai:bot:' + UID) || 0;
  out = await T.aiTick(envH, NOW_OK + 5 * 60000, { force: true, deps: depsL });
  ok('⑦5 같은 관망 반복 틱 → KV 추가 쓰기 0회', (kvH.__writes.get('ai:bot:' + UID) || 0) === w1, `w1=${w1} now=${kvH.__writes.get('ai:bot:' + UID) || 0}`);
  const stPay = T.aiStatePayload(UID, botL, mkUsr(10000000), NOW_OK, null);
  ok('⑦5 관망 틱 뒤에도 state 의 lastEvalAt 은 메모리 값으로 갱신(마지막 점검 표시)', stPay.bot.st.lastEvalAt >= NOW_OK && /12-28/.test(stPay.bot.st.lastEvalKst || ''), stPay.bot.st.lastEvalKst);

  /* 예수금 스냅샷 — 가상/실계좌 */
  const snapSim = T.aiCashSnapshot(botL, mkUsr(10000000), NOW_OK);
  ok('⑦6 가상 스냅샷 — cash=usable=1,000,000 · minTicket = 1회 주문 한도', snapSim.mode === 'sim' && snapSim.cash === 1000000 && snapSim.usable === 1000000 && snapSim.minTicket > 0, JSON.stringify(snapSim));
}

console.log('\n' + (fail ? `FAILED ${fail} / ${pass + fail}` : `ALL PASS ${pass} checks`));
process.exit(fail ? 1 : 0);
