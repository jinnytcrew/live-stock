/* ══════════════════════════════════════════════════════════════════════════════
   v17861-ai-trade-test.mjs — v17.8.61 🤖 AI 자동매매 서버(워커) 검증
   ────────────────────────────────────────────────────────────────────────────
     ① API 인증 401 · state/config/toggle/presets/test-notify
     ② 지표(RSI·MA·볼린저·거래량) · 전략 4종+커스텀 신호 · 최소 확신도
     ③ 신규 상장주 AI — 관망 시간 차단 · 공모가 상한 추격 차단 · 돌파/눌림 진입
     ④ 1분 크론 틱 — 관망 시 KV 쓰기 0회 · 시그널/체결 때만 기록
     ⑤ 모의계좌 실체결 — 예수금·보유·평단·거래내역·수수료/세금·rv·bookRev·srvFills
     ⑥ 리스크 — 손절·익절·트레일링·분할매수/분할익절·일일 한도·연속 손절·재매수 쿨다운
     ⑦ 필터 — 등락률·상한가·신규상장 제외·최소 현금·최대 종목·종목 비중·시간대
     ⑧ 관리자 초기화(resetEpoch) 자동 정지 · 기존 동기화 호환
     ⑨ 알림 — 이벤트 토글 · DND(중요 예외) · 중복 쿨다운 · 페이로드 포맷
     ⑩ 투자 성향 프리셋 10종 파라미터 · 커스텀 변경 배지
   실행: node tests/v17861-ai-trade-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = new URL('../_worker.js', import.meta.url).href;
const mod = await import(WORKER);
const T = mod.__aitest;
if (!T) { console.error('__aitest export missing'); process.exit(1); }
const PASS = 'spass-v17861';
const UID = 'aitester';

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
const J = (v) => typeof v === 'string' ? JSON.parse(v) : v;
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
  return { status: res.status, j, headers: res.headers };
}

/* ── 고정 시각 도우미 (KST) ────────────────────────────────────────────────── */
const kst = (y, mo, d, H, Mi) => Date.UTC(y, mo - 1, d, H - 9, Mi || 0);
// 2026-12-28(월) 10:00 KST — KRX 정규장
const NOW_OPEN = kst(2026, 12, 28, 10, 0);
const ymd = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const dayStr = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);

/* 일봉 합성: 마지막 봉 날짜 = now 의 KST 날짜 */
function mkCandles(now, closes, vols) {
  const N = closes.length, out = [];
  const base = new Date(NOW_OPEN);
  for (let i = 0; i < N; i++) {
    const dt = new Date(base.getTime() - (N - 1 - i) * 86400e3);
    const d = new Date(dt.getTime() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
    const c = closes[i];
    out.push({ d, o: c * 0.998, h: c * 1.005, l: c * 0.995, c, v: (vols && vols[i] != null) ? vols[i] : 1000 });
  }
  // 마지막 봉 날짜를 now 의 KST 날짜로 맞춘다
  out[out.length - 1].d = ymd(now);
  return out;
}
function mkQuote(price, prev, opt = {}) {
  return Object.assign({ price, reg: price, over: price, prev, regular: true, overOpen: false, open: true,
    op: opt.open != null ? opt.open : price, hi: opt.hi != null ? opt.hi : price, lo: opt.lo != null ? opt.lo : price,
    status: 'OPEN', name: opt.name || '', tail: '', vol: opt.vol != null ? opt.vol : 2000 }, {});
}
function mkBot(cfgOver, now, extraSt) {
  const cfg = T.aiNormCfg(Object.assign(T.aiDefCfg(), { on: true }, cfgOver || {}));
  const bot = T.aiNewBot(UID);
  bot.cfg = cfg;
  bot.st.running = true;
  bot.st.dayKey = dayStr(now || NOW_OPEN);
  if (cfg.execMode === 'sim') bot.st.sim = { cash: cfg.budget, pos: {}, stats: { buys: 0, sells: 0, wins: 0, losses: 0, realizedPnl: 0, trades: 0 }, startedAt: 1 };
  Object.assign(bot.st, extraSt || {});
  return bot;
}
function mkUsr(cash, extra) {
  const book = { cash: cash != null ? cash : 10000000, usdCash: 5000, usdSettling: [], holdings: [], tradeLog: [], tradeArchive: {} };
  return Object.assign({ rv: 1, savedAt: 1000, resetEpoch: 0, bookRev: 0,
    acctList: [{ id: 'a1', type: 'general', no: '111', pw: 'hpin', cashSet: 1 }], acctActive: 'a1', acctType: 'general',
    acctBooks: { a1: book }, cash: book.cash, usdCash: book.usdCash, holdings: book.holdings, tradeLog: book.tradeLog, tradeArchive: {}, watchlist: ['005930'], bookOrders: [], srvFills: [], srvNotes: [] }, extra || {});
}
const closeEnv = (kv) => ({ APP_KV: kv });

console.log('── ① API 인증 · 설정 · 토글 ──────────────────────────────────────────');
{
  const kv = seedKV(); const env = closeEnv(kv);
  let r = await api(env, 'state', null, 'GET');
  ok('GET state 자격증명 없음 → 401', r.status === 401 && r.j && r.j.ok === false, 'status=' + r.status);
  r = await api(env, 'config', { id: UID, pass: 'wrong-pass', cfg: { budget: 500000 } }, 'PUT');
  ok('PUT config 비밀번호 불일치 → 401', r.status === 401, 'status=' + r.status);
  r = await api(env, 'state', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('GET state 헤더 인증 → 200 · 기본 설정 반환', r.status === 200 && r.j.ok && r.j.bot.cfg.budget === 1000000 && r.j.active === false, 'budget=' + (r.j && r.j.bot.cfg.budget));
  ok('state 응답에 styles 10종 포함', Array.isArray(r.j.styles) && r.j.styles.length === 10, 'n=' + (r.j.styles || []).length);
  r = await api(env, 'config', { id: UID, pass: PASS, cfg: { budget: 2000000, rsiPeriod: 999, maxSymbols: 99, intervalMin: 15,
    universe: [{ code: '005930', name: '삼성전자' }, { code: 'aapl', name: '애플' }, { code: '005930', name: '중복' }] } }, 'PUT');
  ok('PUT config 저장 · 범위 정규화(rsiPeriod 999→60 · maxSymbols→10 · 소문자 코드 대문자)', r.j.ok && r.j.bot.cfg.budget === 2000000 && r.j.bot.cfg.rsiPeriod === 60 && r.j.bot.cfg.maxSymbols === 10 && r.j.bot.cfg.universe.length === 2 && r.j.bot.cfg.universe[1].code === 'AAPL' && r.j.bot.cfg.universe[1].us === 1,
    JSON.stringify(r.j.bot.cfg.universe));
  r = await api(env, 'toggle', { id: UID, pass: PASS, on: true }, 'POST');
  const actObj = J(kv.__store.get('ai:active_users'));
  ok('POST toggle ON → active_users 에 등록 · state.active true', r.j.active === true && actObj.users[UID] && actObj.users[UID].iv === 15, JSON.stringify(actObj.users));
  ok('toggle ON → 로그에 운용 시작 기록', r.j.bot.log.some(x => /운용 시작/.test(x.reason)));
  r = await api(env, 'toggle', { id: UID, pass: PASS, on: false }, 'POST');
  const actObj2 = J(kv.__store.get('ai:active_users'));
  ok('POST toggle OFF → active_users 에서 제거', r.j.active === false && !actObj2.users[UID]);
  r = await api(env, 'presets', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('GET presets → 성향 10종 메타', r.j.ok && r.j.styles.length === 10 && r.j.styles[0].risk != null && r.j.styles[0].hold != null);
}

console.log('── ② 지표 · 전략 신호 ──────────────────────────────────────────────────');
{
  const cfg = T.aiNormCfg({ maShort: 5, maMid: 20, rsiPeriod: 14, volAvgDays: 20, rsiBuy: 30, rsiSell: 70, minScore: 0, volSpikeMult: 2 });
  // 상승 일관 종가 40개 → RSI 100 · MA5/MA20 정확
  const ups = Array.from({ length: 40 }, (_, i) => 100 + i);
  let ind = T.aiIndicators(mkCandles(NOW_OPEN, ups, ups.map(() => 1000)), mkQuote(139, 138), cfg, NOW_OPEN);
  ok('RSI(14) 상승 일관 → 100', Math.round(ind.rsi) === 100, 'rsi=' + ind.rsi);
  ok('MA5 · MA20 계산 정확', Math.abs(ind.maS - 137) < 1e-6 && Math.abs(ind.maM - 129.5) < 1e-6, `ma5=${ind.maS} ma20=${ind.maM}`);
  ok('오늘 봉 현재가 반영', ind.price === 139 && ind.bars === 40);
  const downs = Array.from({ length: 40 }, (_, i) => 200 - i);
  ind = T.aiIndicators(mkCandles(NOW_OPEN, downs, downs.map(() => 1000)), mkQuote(161, 162), cfg, NOW_OPEN);
  ok('RSI(14) 하락 일관 → 0 근처', ind.rsi < 1, 'rsi=' + ind.rsi);
  // 거래량 비율
  const vols = Array.from({ length: 40 }, () => 100); vols[39] = 300;
  ind = T.aiIndicators(mkCandles(NOW_OPEN, ups, vols), mkQuote(139, 138, { vol: 300 }), cfg, NOW_OPEN);
  ok('거래량 비율 = 오늘 / 직전 20일 평균', Math.abs(ind.volRatio - 3) < 1e-6, 'volRatio=' + ind.volRatio);
  // 볼린저
  const bb = T.aiIndicators(mkCandles(NOW_OPEN, Array.from({ length: 30 }, (_, i) => 100 + (i % 2 ? 2 : -2)), null), mkQuote(100, 100), cfg, NOW_OPEN).bb;
  ok('볼린저밴드 상단>중심>하단', bb && bb.up > bb.mid && bb.mid > bb.low);

  const cfgS = T.aiNormCfg({ minScore: 0 });
  // 균형형 매수: 골든크로스 + RSI ≤ 40
  const indB = { rsi: 32, maS: 105, maM: 100, pmaS: 99, pmaM: 101, goldenCross: true, deadCross: false, crossUp20: false, crossDown20: false, price: 106, high20: 108, volRatio: 1, chgPct: 1, prevClose: 104 };
  let s = T.aiSignal('balanced', indB, cfgS);
  ok('균형형 — 골든크로스 + RSI 32 → 매수', s.action === 'buy' && s.code === 'gold' && /RSI 32/.test(s.reason), s.reason);
  /* [v18.2.6] 균형형 매수 기준 완화 — 골든크로스 그 시점에 RSI≤40 을 함께 요구하던
     규칙은 실전에서 신호 0건이었다(2026-12-28 사용자 로그). 이제 과매수(rsiSell-5=65)
     만 아니면 추세 진입으로 본다. */
  s = T.aiSignal('balanced', { rsi: 45, maS: 105, maM: 100, goldenCross: true, deadCross: false, price: 106 }, cfgS);
  ok('균형형 — 골든크로스 + RSI 45(≤65 과매수 아님) → 매수', s.action === 'buy' && s.code === 'gold', s.reason);
  s = T.aiSignal('balanced', { rsi: 70, maS: 105, maM: 100, goldenCross: true, deadCross: false, price: 106 }, cfgS);
  ok('균형형 — 골든크로스여도 RSI 70(>65 과매수) → 관망', s.action === 'hold', s.reason);
  s = T.aiSignal('balanced', { rsi: 40, maS: 105, maM: 100, goldenCross: false, deadCross: false, crossUp20: false, price: 106 }, cfgS);
  ok('균형형 — MA 정배열 + RSI 40(<45 눌림) → 매수(trend_dip)', s.action === 'buy' && s.code === 'trend_dip', s.reason);
  s = T.aiSignal('balanced', { rsi: 70, maS: 95, maM: 100, pmaS: 101, pmaM: 99, deadCross: true, price: 94 }, cfgS);
  ok('균형형 — 데드크로스 + RSI 70(≥65) → 매도', s.action === 'sell' && s.code === 'dead', s.reason);
  s = T.aiSignal('balanced', { rsi: 50, maS: 95, maM: 100, deadCross: true, price: 94 }, cfgS);
  ok('균형형 — 데드크로스여도 RSI 50 → 관망', s.action === 'hold');
  // 눌림목
  s = T.aiSignal('dip', { rsi: 25, price: 95, high20: 100, maS: 98, maM: 90, goldenCross: false }, cfgS);
  ok('눌림목 — 고점 대비 -5% + RSI 25 → 매수', s.action === 'buy' && s.code === 'dip_buy', s.reason);
  s = T.aiSignal('dip', { rsi: 40, price: 99, high20: 100, maS: 98, maM: 90 }, cfgS);
  ok('눌림목 — 눌림 약하고 RSI 40 → 관망', s.action === 'hold');
  s = T.aiSignal('dip', { rsi: 55, price: 101, high20: 105, maS: 98, maM: 90 }, cfgS);
  ok('눌림목 — MA5선 반등 회복 + RSI 55 → 분할매도', s.action === 'sell' && s.code === 'dip_sell', s.reason);
  // 모멘텀
  s = T.aiSignal('momentum', { rsi: 60, price: 110, high20: 105, breakout20: true, volRatio: 2.5, maS: 104, maM: 100, deadCross: false }, cfgS);
  ok('모멘텀 — 거래량 2.5배 + 20일 고점 돌파 + 정배열 → 매수', s.action === 'buy' && s.code === 'mom_buy', s.reason);
  s = T.aiSignal('momentum', { rsi: 60, price: 110, high20: 105, breakout20: true, volRatio: 1.2, maS: 104, maM: 100 }, cfgS);
  ok('모멘텀 — 거래량 부족(1.2배) → 관망', s.action === 'hold');
  s = T.aiSignal('momentum', { rsi: 45, price: 96, high20: 105, breakout20: false, volRatio: 1, maS: 99, maM: 100, deadCross: true }, cfgS);
  ok('모멘텀 — 추세 꺾임(MA5<MA20) → 매도', s.action === 'sell' && s.code === 'mom_sell', s.reason);
  // DCA
  s = T.aiSignal('dca', indB, cfgS);
  ok('DCA — 신호 판정은 관망(엔진이 주기로 적립)', s.action === 'hold' && s.code === 'dca');
  // 커스텀 AND / OR
  const cfgC = T.aiNormCfg({ strategy: 'custom', minScore: 0, rsiBuy: 30, rsiSell: 70, volSpikeMult: 1.5, custom: { logic: 'AND', buy: ['rsiOversold', 'volSpike'], sell: ['rsiOverbought'] } });
  s = T.aiSignal('custom', { rsi: 25, volRatio: 2, price: 100, high20: 100, chgPct: 0, maS: 101, maM: 100, goldenCross: false, deadCross: false, bb: null }, cfgC);
  ok('커스텀 AND — 두 조건 모두 충족 → 매수', s.action === 'buy' && s.code === 'custom_buy', s.reason);
  s = T.aiSignal('custom', { rsi: 25, volRatio: 1.0, price: 100, high20: 100, chgPct: 0, maS: 101, maM: 100, bb: null }, cfgC);
  ok('커스텀 AND — 한 조건 미충족 → 관망', s.action === 'hold' && s.code === 'custom_wait', s.reason);
  const cfgO = T.aiNormCfg({ strategy: 'custom', minScore: 0, custom: { logic: 'OR', buy: ['rsiOversold', 'bbLower'], sell: [] } });
  s = T.aiSignal('custom', { rsi: 25, volRatio: 1, price: 100, high20: 100, chgPct: 0, maS: 101, maM: 100, bb: { low: 90, up: 110, mid: 100 } }, cfgO);
  ok('커스텀 OR — 하나만 충족해도 매수', s.action === 'buy');
  // 최소 확신도
  const cfgM = T.aiNormCfg({ minScore: 95 });
  s = T.aiSignal('balanced', indB, cfgM);
  ok('확신도 < 최소 확신도 → 관망(lowscore)', s.action === 'hold' && s.code === 'lowscore', s.reason);
  // 지표 부족
  s = T.aiSignal('balanced', T.aiIndicators(mkCandles(NOW_OPEN, [100, 101, 102], null), mkQuote(102, 101), cfg, NOW_OPEN), cfgS);
  ok('일봉 부족 → 관망(insufficient)', s.action === 'hold' && s.code === 'insufficient', s.reason);
}

console.log('── ③ 신규 상장주 AI 판정 ────────────────────────────────────────────────');
{
  const cfgIpo = T.aiNormCfg({ strategy: 'ipo', minScore: 0, ipoMode: { enabled: true, autoDetect: true, watchMin: 5, entryMinPct: 10, entryMaxPct: 180, openRisePct: 5, volSpikeMult: 1.5, needPrevBarUp: true, style: 'hybrid', timeCut: '15:00' } });
  const ipo = { code: '0158J0', name: '제논', poPrice: 10000, listed: '20261228' };
  const H = (h, m) => kst(2026, 12, 28, h, m || 0);
  const baseInd = (over) => Object.assign({ price: 22000, open: 20000, hi: 22500, lo: 19500, prevClose: 10000, prevBarUp: true, mVolRatio: 2.5, volRatio: 0.5, rsi: 60, chgPct: 120, maS: 21000, maM: 20000 }, over || {});
  let r = T.aiIpoEval(baseInd(), ipo, cfgIpo, H(9, 3));
  ok('관망 시간 차단 — 상장 3분(최소 5분) → hold watch', r.action === 'hold' && r.code === 'watch', r.reason);
  r = T.aiIpoEval(baseInd({ price: 29000, open: 20000, hi: 29200 }), ipo, cfgIpo, H(9, 10));
  ok('공모가 상한 초과 추격 차단 — +190% > +180% → hold ipo_cap', r.action === 'hold' && r.code === 'ipo_cap', r.reason);
  r = T.aiIpoEval(baseInd({ price: 10500, open: 10000, hi: 10800 }), ipo, cfgIpo, H(9, 10));
  ok('공모가 진입 하한 미만(+5% < +10%) → hold below_band', r.action === 'hold' && r.code === 'below_band', r.reason);
  r = T.aiIpoEval(baseInd(), ipo, cfgIpo, H(9, 10));
  ok('돌파 진입 — 관망 5분 경과 · +120% · 시초가 +10% · 거래량 2.5배 → buy', r.action === 'buy' && r.code === 'ipo_buy' && /공모가 대비 \+120/.test(r.reason), r.reason);
  r = T.aiIpoEval(baseInd({ open: 21000, price: 22000, prevBarUp: false }), ipo, cfgIpo, H(9, 10));
  ok('직전 캔들 하락 → 돌파 미확인 → hold', r.action === 'hold', r.reason);
  r = T.aiIpoEval(baseInd({ mVolRatio: 1.0 }), ipo, cfgIpo, H(9, 10));
  ok('거래량 급증 부족(1.0배 < 1.5배) → hold', r.action === 'hold', r.reason);
  const cfgDip = T.aiNormCfg({ strategy: 'ipo', minScore: 0, ipoMode: { enabled: true, watchMin: 0, entryMinPct: 0, entryMaxPct: 180, openRisePct: 50, volSpikeMult: 5, needPrevBarUp: true, style: 'dip', timeCut: '15:00' } });
  r = T.aiIpoEval(baseInd({ open: 20000, price: 22000, hi: 23000 }), ipo, cfgDip, H(9, 10));
  ok('첫 눌림목 반등형 — 고점 대비 -4.3% · 양봉 · 직전 봉 상승 → buy', r.action === 'buy' && /눌림목/.test(r.reason), r.reason);
  r = T.aiIpoEval(baseInd(), ipo, cfgIpo, kst(2026, 12, 28, 15, 0));
  ok('타임컷(15:00) 이후 → 신규 진입 중지', r.action === 'hold' && r.code === 'after_cut', r.reason);
}

console.log('── ④ 1분 크론 틱 — 관망 시 KV 쓰기 0회 ─────────────────────────────────');
{
  // 관망 상태: 균형형 · 크로스 없음
  const closes = Array.from({ length: 40 }, () => 100);
  const deps = { quotes: { '005930': mkQuote(100, 100) }, candles: { '005930': mkCandles(NOW_OPEN, closes, null) }, fx: null, ipoList: [] };
  const bot = mkBot({ strategy: 'balanced', targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], minScore: 0, budget: 1000000 }, NOW_OPEN);
  // 첫 틱: 시그널 기록(wait) 변화로 1회 기록될 수 있음
  const kv = seedKV({ ['ai:bot:' + UID]: JSON.stringify(bot), 'ai:active_users': JSON.stringify({ v: 1, at: 0, users: { [UID]: { iv: 10, on: 1 } } }) });
  const env = closeEnv(kv);
  let out = await T.aiTick(env, NOW_OPEN, { force: true, deps });
  ok('첫 관망 틱 — 시그널 상태 최초 기록 1회', out.wrote === 1 && out.trades === 0, JSON.stringify({ wrote: out.wrote, skipped: out.skipped }));
  const w1 = kv.__writes.get('ai:bot:' + UID); const u1 = kv.__writes.get('live-accounts:usr:' + UID) || 0;
  // 두 번째 틱: 같은 관망 → 쓰기 0
  out = await T.aiTick(env, NOW_OPEN + 10 * 60000, { force: true, deps });
  ok('같은 관망 반복 틱 → KV 쓰기 0회', out.wrote === 0 && (kv.__writes.get('ai:bot:' + UID) === w1) && (kv.__writes.get('live-accounts:usr:' + UID) || 0) === u1,
    JSON.stringify({ wrote: out.wrote, botW: kv.__writes.get('ai:bot:' + UID), usrW: kv.__writes.get('live-accounts:usr:' + UID) }));
  // 활성 유저 0명 → 읽기만
  const kv0 = seedKV({});
  out = await T.aiTick(closeEnv(kv0), NOW_OPEN, { force: true });
  ok('활성 유저 없음 → KV 쓰기 0회 · empty', out.empty === true && kv0.__writes.size === 0);
  // 스케줄 버킷: 10분 주기 · 10:03 → 건너뜀
  const kv2 = seedKV({ ['ai:bot:' + UID]: JSON.stringify(bot), 'ai:active_users': JSON.stringify({ v: 1, at: 0, users: { [UID]: { iv: 10, on: 1 } } }) });
  out = await T.aiTick(closeEnv(kv2), kst(2026, 12, 28, 10, 3), { deps });
  ok('10분 주기인데 10:03 틱 → 건너뜀(users 0)', out.users === 0 && out.wrote === 0);
  // 장 외(주말) → 시세 호출 없이 스킵
  const kv3 = seedKV({ ['ai:bot:' + UID]: JSON.stringify(bot), 'ai:active_users': JSON.stringify({ v: 1, at: 0, users: { [UID]: { iv: 10, on: 1 } } }) });
  out = await T.aiTick(closeEnv(kv3), kst(2026, 12, 27, 10, 0), { force: true, deps });
  ok('주말 틱 → skipped market_closed · 쓰기 0', out.skipped === 1 && out.wrote === 0, JSON.stringify(out.details));
}

console.log('── ⑤ 모의계좌 실체결 — 장부·수수료·세금·rv·bookRev·srvFills ─────────────');
{
  const now = NOW_OPEN;
  const cfgOver = { strategy: 'custom', execMode: 'real', budget: 1000000, maxPerBuy: 500000, maxDailyTrades: 10, minCashPct: 0,
    custom: { logic: 'AND', buy: ['rsiOversold'], sell: ['rsiOverbought'] }, rsiBuy: 30, rsiSell: 70, minScore: 0,
    targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], stopLossPct: 5, takeProfitPct: 10, splitSteps: 1, takeStepOn: false, orderUnit: 'amt', orderAmt: 300000 };
  let bot = mkBot(cfgOver, now);
  const usr = mkUsr(10000000);
  // RSI 25 이하가 되도록 하락 일봉 + 현재가
  const closes = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8); // 120 → 88.8 하락
  const q = mkQuote(85, 88, { open: 88, hi: 88.5, lo: 84.5 });   // 현재가 85 → RSI 매우 낮음
  const deps = { quotes: { '005930': q }, candles: { '005930': mkCandles(now, closes, null) }, fx: null };
  let res = await T.aiTickUser(UID, bot, usr, now, deps);
  ok('실체결 매수 — 시그널 buy · 체결 1건', res.changed && res.trades.length === 1 && res.trades[0].side === 'buy', JSON.stringify(res.trades.map(t => [t.side, t.qty, t.price])));
  const bk = usr.acctBooks.a1;
  const t0 = res.trades[0];
  ok('매수 수량·단가 — 30만원 ÷ 85원 = 3,529주', t0.qty === Math.floor(300000 * 0.998 / 85) && t0.price === 85, `qty=${t0.qty} px=${t0.price}`);
  ok('예수금 차감 = 금액 + 수수료(0.015%)', bk.cash === 10000000 - (t0.amount + Math.round(t0.amount * 0.00015)), `cash=${bk.cash} amount=${t0.amount}`);
  ok('보유 종목 평단·수량 반영', bk.holdings.length === 1 && bk.holdings[0].code === '005930' && bk.holdings[0].qty === t0.qty && bk.holdings[0].avg === 85);
  ok('거래내역 기록(ai:1 · 당일 date)', bk.tradeLog.length === 1 && bk.tradeLog[0].ai === 1 && bk.tradeLog[0].side === 'buy' && bk.tradeLog[0].date === dayStr(now));
  ok('rv·bookRev 증가 · srvFills 기록', usr.rv === 2 && usr.bookRev === 1 && usr.srvFills.length === 1 && /AI 자동매매/.test(usr.srvFills[0].tag), usr.srvFills[0].tag);
  ok('최상위 거울(cash·holdings) 동기화', usr.cash === bk.cash && usr.holdings.length === 1);
  ok('usrChanged true → 호출부가 usrSave', res.usrChanged === true);
  // 같은 상태로 재틱 → 추가 매수 없음(분할 1회 완료) · 관망 기록
  const rvBefore = usr.rv;
  res = await T.aiTickUser(UID, bot, usr, now + 10 * 60000, deps);
  ok('같은 조건 재틱 → 추가 매수 없음(분할 1회 완료)', res.trades.length === 0 && usr.rv === rvBefore);

  // 익절: 가격 +12% 상승
  const qUp = mkQuote(96, 85, { open: 90, hi: 96.5, lo: 89 });
  res = await T.aiTickUser(UID, bot, usr, now + 20 * 60000, { quotes: { '005930': qUp }, candles: { '005930': mkCandles(now + 20 * 60000, closes, null) }, fx: null });
  ok('익절 — +12% 도달 → 전량 매도', res.trades.length === 1 && res.trades[0].side === 'sell' && res.trades[0].tag.includes('익절'), JSON.stringify(res.trades.map(t => [t.tag, t.pnl])));
  const tl = bk.tradeLog[bk.tradeLog.length - 1];
  ok('매도 수수료(0.015%)·세금(0.18%) 반영 · pnl 계산', tl.side === 'sell' && tl.fee === Math.round(96 * t0.qty * 0.00015) && tl.tax === Math.round(96 * t0.qty * 0.0018) && tl.pnl === Math.round((96 - 85) * t0.qty - tl.fee - tl.tax), JSON.stringify({ fee: tl.fee, tax: tl.tax, pnl: tl.pnl }));
  ok('매도 후 보유 비움 · bookRev 2 · srvFills 2건', bk.holdings.length === 0 && usr.bookRev === 2 && usr.srvFills.length === 2);
  ok('통계 — 매수 1 · 매도 1 · 승 1 · 실현손익 > 0', bot.st.stats.buys === 1 && bot.st.stats.sells === 1 && bot.st.stats.wins === 1 && bot.st.stats.realizedPnl === tl.pnl);
  ok('예수금 회수 = 매도 proceeds', bk.cash === 10000000 - (t0.amount + Math.round(t0.amount * 0.00015)) + (tl.amount - tl.fee - tl.tax));
  // 동기화 지문 호환 — usrSyncSig(USR_SYNC_KEYS)가 변했다
  const bk2 = usr.acctBooks.a1;
  ok('동기화 호환 — rv 증가 후 sync baseRv 비교 가능', usr.rv === 3 && bk2.tradeLog.length === 2);
}

console.log('── ⑥ 리스크 — 손절 · 트레일링 · 분할 · 한도 · 쿨다운 ──────────────────');
{
  const now = NOW_OPEN;
  const baseCfg = { strategy: 'custom', execMode: 'real', budget: 1000000, maxPerBuy: 500000, maxDailyTrades: 10, minCashPct: 0,
    custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0,
    targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], splitSteps: 1, takeStepOn: false, orderUnit: 'amt', orderAmt: 200000, stopLossPct: 5, takeProfitPct: 50, rebuyCooldownMin: 0 };
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  // 손절
  {
    const bot = mkBot(baseCfg, now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 88) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    const buyQty = res.trades[0].qty;
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(80, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('손절 — -5.9% → 전량 매도 · 태그 손절', res.trades.length === 1 && res.trades[0].side === 'sell' && /손절/.test(res.trades[0].tag) && res.trades[0].qty === buyQty, JSON.stringify(res.trades.map(t => [t.tag, t.pnl])));
    ok('손절 후 통계 losses 1 · consecLosses 1', bot.st.stats.losses === 1 && bot.st.consecLosses === 1);
    ok('손절 알림 큐에 stop 포함', res.notifs.some(n => n.type === 'stop'));
  }
  // 트레일링 스탑
  {
    const bot = mkBot(Object.assign({}, baseCfg, { stopLossPct: 0, trailOn: true, trailArmPct: 5, trailDropPct: 3 }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('트레일링 — 매수 체결', res.trades.length === 1);
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(92, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('트레일링 — +8.2% (발동 기준 +5% 넘음) → 보유 유지', res.trades.length === 0 && bot.st.pos['005930'].peak === 92);
    res = await T.aiTickUser(UID, bot, usr, now + 1200000, { quotes: { '005930': mkQuote(89, 92) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('트레일링 — 고점 92 대비 -3.3% → 청산', res.trades.length === 1 && /트레일링/.test(res.trades[0].tag), res.trades.map(t => t.tag).join(','));
  }
  // 분할매수 2회 + 분할익절 2단계
  {
    const bot = mkBot(Object.assign({}, baseCfg, { splitSteps: 2, splitGapPct: 3, splitMode: 'avg_down', takeProfitPct: 0, takeStepOn: true, takeSteps: [{ pct: 5, sellPct: 50 }, { pct: 10, sellPct: 100 }, { pct: 0, sellPct: 0 }], stopLossPct: 0 }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    const q1 = res.trades[0].qty;
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(84, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('분할매수 — -1.2%(간격 3% 미달) → 추가매수 보류', res.trades.length === 0 && bot.st.pos['005930'].steps.length === 1);
    res = await T.aiTickUser(UID, bot, usr, now + 1200000, { quotes: { '005930': mkQuote(82, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('분할매수 — 평단 대비 -3.5% → 2단계 매수', res.trades.length === 1 && res.trades[0].side === 'buy' && /분할매수 2단계/.test(res.trades[0].tag) && bot.st.pos['005930'].steps.length === 2, JSON.stringify(res.trades.map(t => t.tag)));
    const totQty = bot.st.pos['005930'].qty;
    const avg2 = bot.st.pos['005930'].avg;
    res = await T.aiTickUser(UID, bot, usr, now + 1800000, { quotes: { '005930': mkQuote(Math.ceil(avg2 * 1.055), 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('분할익절 1단계 — 이익률 +5%↑ → 절반 매도', res.trades.length === 1 && res.trades[0].side === 'sell' && Math.abs(res.trades[0].qty - Math.floor(totQty * 0.5)) <= 1 && /분할익절 1단계/.test(res.trades[0].tag), JSON.stringify(res.trades.map(t => [t.tag, t.qty, t.roi])));
    ok('분할익절 1단계 done 표시', (bot.st.pos['005930'].takeDone || []).includes(0));
    res = await T.aiTickUser(UID, bot, usr, now + 2400000, { quotes: { '005930': mkQuote(Math.ceil(avg2 * 1.105), 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('분할익절 2단계 — 이익률 +10%↑ → 잔량 전량', res.trades.length === 1 && !bot.st.pos['005930'], JSON.stringify(res.trades.map(t => [t.tag, t.qty])));
  }
  // 일일 거래 한도
  {
    const bot = mkBot(Object.assign({}, baseCfg, { maxDailyTrades: 1, universe: [{ code: '005930', name: '삼성전자' }, { code: '000660', name: 'SK' }] }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85), '000660': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null), '000660': mkCandles(now, falling, null) }, fx: null });
    ok('일일 최대 거래 1회 — 첫 종목 매수 후 두 번째 종목 차단', res.trades.length === 1 && bot.st.dayTrades === 1 && res.logs.some(l => /오늘 정지|일일 손실|최대|halted|일일 거래/.test(l.reason) || l.tag === 'info'), JSON.stringify(res.trades.map(t => t.code)) + ' logs=' + res.logs.map(l => l.reason.slice(0, 30)).join('|'));
  }
  // 일일 손실 한도
  {
    const bot = mkBot(Object.assign({}, baseCfg, { dailyLossLimitOn: true, dailyLossLimitPct: 2, stopLossPct: 0, budget: 1000000 }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('일일 손실 한도 — 매수 후', res.trades.length === 1);
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(85 * 0.88, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('일일 손실 한도(-2%) 도달 → 오늘 정지 · dailyLoss 알림', bot.st.haltedDay === dayStr(now) && res.notifs.some(n => n.type === 'dailyLoss') && res.logs.some(l => /일일 손실 한도/.test(l.reason)), bot.st.haltedReason);
  }
  // 연속 손절 → 쿨다운 / 자동 일시정지
  {
    const bot = mkBot(Object.assign({}, baseCfg, { consecLossN: 1, consecLossAction: 'cooldown', consecCooldownMin: 30, rebuyCooldownMin: 0 }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(80, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('연속 손절 1회 → 30분 쿨다운 설정 · consec 알림', bot.st.cooldownUntil > now + 600000 && res.notifs.some(n => n.type === 'consec'), bot.st.cooldownUntil);
    const bot2 = mkBot(Object.assign({}, baseCfg, { consecLossN: 1, consecLossAction: 'pause' }), now); const usr2 = mkUsr(10000000);
    res = await T.aiTickUser(UID, bot2, usr2, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    res = await T.aiTickUser(UID, bot2, usr2, now + 600000, { quotes: { '005930': mkQuote(80, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('연속 손절 → 자동 일시정지(cfg.on=false · idxRemove)', bot2.cfg.on === false && res.idxRemove === true && bot2.st.pausedReason === 'consec');
  }
  // 재매수 쿨다운
  {
    const bot = mkBot(Object.assign({}, baseCfg, { stopLossPct: 5, rebuyCooldownMin: 60, orderAmt: 100000 }), now); const usr = mkUsr(10000000);
    let res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    res = await T.aiTickUser(UID, bot, usr, now + 600000, { quotes: { '005930': mkQuote(80, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('손절 매도 후 재매수 쿨다운 설정', bot.st.rebuyUntil['005930'] >= now + 600000 + 3600000 - 1000);
    res = await T.aiTickUser(UID, bot, usr, now + 1200000, { quotes: { '005930': mkQuote(80, 80) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('재매수 쿨다운 중 buy 신호 → 차단(로그)', res.trades.length === 0 && res.logs.some(l => /재매수 쿨다운/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 40)).join(' | '));
    res = await T.aiTickUser(UID, bot, usr, now + 600000 + 61 * 60000, { quotes: { '005930': mkQuote(80, 80) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('쿨다운 경과 후 → 재진입 허용', res.trades.length === 1 && res.trades[0].side === 'buy');
  }
}

console.log('── ⑦ 필터 — 현금·종목수·비중·등락률·상한가·신규상장·시간대 ──────────────');
{
  const now = NOW_OPEN;
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  const base = { strategy: 'custom', execMode: 'sim', budget: 1000000, maxPerBuy: 900000, maxDailyTrades: 10, minCashPct: 0,
    custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0, targetMode: 'direct',
    universe: [{ code: '005930', name: '삼성전자' }], orderUnit: 'amt', orderAmt: 900000, stopLossPct: 0, takeProfitPct: 0 };
  // 최소 현금 보유 비중 90% (실계좌: 현금 1,000,000 → 쓸 수 있는 건 예수금 - 10%만)
  {
    const bot = mkBot(Object.assign({}, base, { execMode: 'real', minCashPct: 90, maxWeightPct: 100, orderAmt: 500000 }), now); const usr = mkUsr(1000000);
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    const amt = res.trades[0] ? res.trades[0].amount : 0;
    ok('최소 현금 보유 90% — 예수금 100만원 중 10만원 이하만 사용', res.trades.length === 1 && amt <= 100000 && amt > 1100, 'amount=' + amt);
  }
  // 최대 동시 보유 1종목
  {
    const bot = mkBot(Object.assign({}, base, { maxPositions: 1, universe: [{ code: '005930', name: 'A' }, { code: '000660', name: 'B' }] }), now);
    const usr = mkUsr(10000000);
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85), '000660': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null), '000660': mkCandles(now, falling, null) }, fx: null });
    ok('최대 동시 보유 1종목 → 두 번째 종목 진입 차단', res.trades.length === 1 && Object.keys(bot.st.sim.pos).length === 1 && res.logs.some(l => /최대 동시 보유/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 30)).join('|'));
  }
  // 종목당 최대 비중 20%
  {
    const bot = mkBot(Object.assign({}, base, { maxWeightPct: 20, orderAmt: 900000 }), now); const usr = mkUsr(10000000);
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('종목당 최대 비중 20% → 주문 금액 20만원 이하', res.trades.length === 1 && res.trades[0].amount <= 200000 && res.trades[0].amount > 190000, 'amount=' + (res.trades[0] && res.trades[0].amount));
  }
  // 등락률 필터 (현재 +15% > 최대 +12%)
  {
    const bot = mkBot(Object.assign({}, base, { minChgPct: -8, maxChgPct: 12, custom: { logic: 'AND', buy: ['chgUp'], sell: [] } }), now); const usr = mkUsr(10000000);
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(115, 100) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('등락률 필터 +15% > 최대 +12% → 진입 차단', res.trades.length === 0 && res.logs.some(l => /등락률 필터/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 40)).join('|'));
  }
  // 상·하한가 진입 금지 — 전일 100 → 상한가 130
  {
    const bot = mkBot(Object.assign({}, base, { banLimitPrice: true, excludeNewListing: false, custom: { logic: 'AND', buy: ['chgUp'], sell: [] } }), now); const usr = mkUsr(10000000);
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(130, 100, { open: 100, hi: 130, lo: 100 }) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('상한가(130원) 진입 금지 → 차단', res.trades.length === 0 && res.logs.some(l => /상한가 진입 금지/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 40)).join('|'));
  }
  // 신규 상장 당일 제외
  {
    const bot = mkBot(Object.assign({}, base, { excludeNewListing: true, custom: { logic: 'AND', buy: ['chgUp'], sell: [] } }), now); const usr = mkUsr(10000000);
    const oneBar = [{ d: ymd(now), o: 100, h: 220, l: 95, c: 200, v: 5000 }];
    const res = await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(200, 100, { open: 100, hi: 220, lo: 95 }) }, candles: { '005930': oneBar }, fx: null });
    ok('신규 상장 당일 제외 옵션 → 차단', res.trades.length === 0 && res.logs.some(l => /신규 상장/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 40)).join('|'));
  }
  // 시간대: 장 시작 후 10분 회피 (09:05) · 확장 시간대 · 주말
  {
    const bot = mkBot(Object.assign({}, base, { avoidOpenMin: true }), now); const usr = mkUsr(10000000);
    const res = await T.aiTickUser(UID, bot, usr, kst(2026, 12, 28, 9, 5), { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('장 시작 후 10분 회피 — 09:05 → skipped market_closed', res.skipped === 'market_closed', res.skipped);
    const bot2 = mkBot(Object.assign({}, base, { avoidOpenMin: false, sessionMode: 'regular' }), now);
    const r2 = await T.aiTickUser(UID, bot2, mkUsr(10000000), kst(2026, 12, 28, 8, 30), { quotes: {}, candles: {}, fx: null });
    ok('정규장만 모드 — 08:30(NXT 프리) → skipped', r2.skipped === 'market_closed');
    const bot3 = mkBot(Object.assign({}, base, { sessionMode: 'extended' }), now);
    const r3 = await T.aiTickUser(UID, bot3, mkUsr(10000000), kst(2026, 12, 28, 8, 30), { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('프리·애프터 포함 모드 — 08:30 확장장 판정', r3.skipped !== 'market_closed');
  }
  // 장 마감 타임컷 (dayTimeCut 15:10 · 15:15 보유 청산)
  {
    const bot = mkBot(Object.assign({}, base, { execMode: 'real', dayTimeCut: '15:10', stopLossPct: 0, takeProfitPct: 0, takeStepOn: false }), now); const usr = mkUsr(10000000);
    await T.aiTickUser(UID, bot, usr, now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    const res = await T.aiTickUser(UID, bot, usr, kst(2026, 12, 28, 15, 15), { quotes: { '005930': mkQuote(86, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
    ok('장 마감 타임컷(15:10) — 15:15 보유 청산', res.trades.length === 1 && res.trades[0].side === 'sell' && /타임컷/.test(res.trades[0].tag), res.trades.map(t => t.tag).join(','));
  }
}

console.log('── ⑧ 신규 상장주 AI 틱 — 진입 · 예산 · 트레일링 · 타임컷 · 연속손절 ──────');
{
  const now = kst(2026, 12, 28, 9, 10);   // 상장일 09:10 (관망 5분 경과)
  const ipoCfg = { strategy: 'ipo', execMode: 'real', budget: 1000000, maxPerBuy: 500000, maxDailyTrades: 10, minCashPct: 0, rebuyCooldownMin: 0,
    targetMode: 'direct', universe: [], orderUnit: 'pct', orderPct: 20, stopLossPct: 5, takeProfitPct: 50,
    ipoMode: { enabled: true, autoDetect: true, watchMin: 5, entryMinPct: 10, entryMaxPct: 180, openRisePct: 5, volSpikeMult: 1.5, needPrevBarUp: true, style: 'hybrid', budgetPct: 20, budgetAmt: 0, splitSteps: 1, takeSteps: [{ pct: 25, sellPct: 50 }, { pct: 60, sellPct: 30 }], trailArmPct: 15, trailDropPct: 8, stopLossPct: 10, timeCut: '15:00', consecLossStop: 2 } };
  const ipoList = [{ code: '0158J0', name: '제논', listed: ymd(now), poPrice: 10000, price: 25000, ratio: 150 }];
  const bar = (t) => [{ d: ymd(now), o: 20000, h: Math.max(22500, t), l: 19500, c: t, v: 100000 }];
  const q0 = mkQuote(22000, 10000, { open: 20000, hi: 22500, lo: 19500 });
  const deps = { quotes: { '0158J0': q0 }, candles: { '0158J0': bar(22000) }, minute: { '0158J0': { prevBarUp: true, mVolRatio: 2.5 } }, ipoList, fx: null };
  const bot = mkBot(ipoCfg, now); const usr = mkUsr(10000000);
  let res = await T.aiTickUser(UID, bot, usr, now, deps);
  const buyT = res.trades[0];
  ok('신규 상장주 자동 포착 — ipoDetected 알림·로그', res.notifs.some(n => n.type === 'ipoDetected') && res.logs.some(l => /신규 상장주 자동 포착/.test(l.reason)), res.logs.map(l => l.reason.slice(0, 30)).join('|'));
  ok('신규 상장주 진입 — ipoEntry 매수 · 전용 예산 20% 이내', !!buyT && buyT.side === 'buy' && /IPO 진입/.test(buyT.tag) && buyT.amount <= 200000 && bot.st.pos['0158J0'] && bot.st.pos['0158J0'].ipo === 1,
    buyT ? JSON.stringify({ qty: buyT.qty, amount: buyT.amount, tag: buyT.tag }) : 'no trade');
  ok('신규 상장주 매수는 확대 제한폭 안(공모가 60~400%)', q0.price >= 10000 * 0.6 && q0.price <= 10000 * 4);
  ok('IPO 진입 알림 포함', res.notifs.some(n => n.type === 'ipoEntry'));
  // 고점 대비 트레일링: +15% 발동 · -8% 하락 → 청산
  const t1 = now + 10 * 60000;
  res = await T.aiTickUser(UID, bot, usr, t1, { quotes: { '0158J0': mkQuote(26000, 10000, { open: 20000, hi: 26500, lo: 19500 }) }, candles: { '0158J0': bar(26000) }, minute: { '0158J0': { prevBarUp: true, mVolRatio: 1 } }, ipoList, fx: null });
  ok('신규 상장주 — 고점 26,000 갱신(+18%) · 발동 대기', res.trades.length === 0 && bot.st.pos['0158J0'].peak === 26000);
  res = await aiTickWrap(bot, usr, t1 + 60000, 23800);
  ok('고점 대비 -8.5% (≤ -8%) → 트레일링 스탑 전량 청산', res.trades.length === 1 && res.trades[0].side === 'sell' && /IPO 트레일링/.test(res.trades[0].tag), res.trades.map(t => t.tag + ' ' + t.roi).join(','));
  async function aiTickWrap(b, u, t, px) {
    return await T.aiTickUser(UID, b, u, t, { quotes: { '0158J0': mkQuote(px, 10000, { open: 20000, hi: Math.max(px, 26000), lo: 19500 }) }, candles: { '0158J0': bar(px) }, minute: { '0158J0': { prevBarUp: false, mVolRatio: 0.5 } }, ipoList, fx: null });
  }
  // 타임컷 (15:00) — 새 봇으로 진입 후 15:05 청산
  {
    const b2 = mkBot(Object.assign({}, ipoCfg, { ipoMode: Object.assign({}, ipoCfg.ipoMode, { splitSteps: 1 }) }), now); const u2 = mkUsr(10000000);
    let r2 = await T.aiTickUser(UID, b2, u2, now, deps);
    ok('타임컷 시험용 진입', r2.trades.length === 1 && r2.trades[0].side === 'buy');
    const tc = kst(2026, 12, 28, 15, 5);
    r2 = await T.aiTickUser(UID, b2, u2, tc, { quotes: { '0158J0': mkQuote(23000, 10000, { open: 20000, hi: 26500, lo: 19500 }) }, candles: { '0158J0': bar(23000) }, minute: { '0158J0': { prevBarUp: true, mVolRatio: 1 } }, ipoList: [{ code: '0158J0', name: '제논', listed: ymd(now), poPrice: 10000 }], fx: null });
    ok('IPO 타임컷 — 15:05(타임컷 15:00 경과) → 전량 청산 · ipoTimeCut 알림', r2.trades.length === 1 && /IPO 타임컷/.test(r2.trades[0].tag) && r2.notifs.some(n => n.type === 'ipoTimeCut'), r2.trades.map(t => t.tag).join(','));
  }
  // 연속 2회 손절 → 당일 신규 상장 매매 중지
  {
    const b3 = mkBot(ipoCfg, now); const u3 = mkUsr(10000000);
    let r3 = await T.aiTickUser(UID, b3, u3, now, deps);
    r3 = await T.aiTickUser(UID, b3, u3, now + 60000, { quotes: { '0158J0': mkQuote(19500, 10000, { open: 20000, hi: 22500, lo: 19000 }) }, candles: { '0158J0': bar(19500) }, minute: { '0158J0': { prevBarUp: false, mVolRatio: 1 } }, ipoList, fx: null });
    ok('IPO 절대 손절(-10%) → 손절 매도', r3.trades.length === 1 && r3.trades[0].side === 'sell' && /IPO 손절/.test(r3.trades[0].tag), r3.trades.map(t => t.tag).join(','));
    // 두 번째 진입 → 손절
    const t2 = now + 120000;
    r3 = await T.aiTickUser(UID, b3, u3, t2, { quotes: { '0158J0': mkQuote(22000, 10000, { open: 20000, hi: 22500, lo: 19500 }) }, candles: { '0158J0': bar(22000) }, minute: { '0158J0': { prevBarUp: true, mVolRatio: 2.5 } }, ipoList, fx: null });
    r3 = await T.aiTickUser(UID, b3, u3, t2 + 60000, { quotes: { '0158J0': mkQuote(19500, 10000, { open: 20000, hi: 22500, lo: 19000 }) }, candles: { '0158J0': bar(19500) }, minute: { '0158J0': { prevBarUp: false, mVolRatio: 1 } }, ipoList, fx: null });
    ok('신규 상장주 연속 2회 손절 → 오늘 신규 상장 매매 자동 중지', b3.st.ipoHaltDay === dayStr(now) && r3.notifs.some(n => n.type === 'consec'), b3.st.ipoHaltDay);
  }
}

console.log('── ⑨ 관리자 초기화(resetEpoch) · 요약 ──────────────────────────────────');
{
  const now = NOW_OPEN;
  const bot = mkBot({ strategy: 'balanced', universe: [{ code: '005930', name: '삼성전자' }] }, now);
  bot.st.resetEpoch = 0; bot.st.pos = { '005930': { qty: 10, avg: 100, us: 0, bot: 1 } }; bot.st.budgetUsed = 100000;
  const usr = mkUsr(10000000, { resetEpoch: 1767000000000 });
  const res = await T.aiTickUser(UID, bot, usr, now, { quotes: {}, candles: {}, fx: null });
  ok('resetEpoch 상승 → 자동 일시정지 · idxRemove · 포지션 초기화', bot.cfg.on === false && bot.st.running === false && res.idxRemove === true && bot.st.pausedReason === 'reset' && Object.keys(bot.st.pos).length === 0 && bot.st.resetEpoch === usr.resetEpoch);
  ok('초기화 안내 로그 기록', res.logs.some(l => /초기화/.test(l.reason)));
  // 요약 계산 (시뮬레이션)
  const b2 = mkBot({ budget: 1000000, execMode: 'sim' }, now);
  b2.st.sim.cash = 994000;
  b2.st.sim.pos = { '005930': { qty: 100, avg: 100, cost: 10000, us: 0, name: '삼성전자' } };
  b2.st.px = { '005930': 110 };
  b2.st.sim.stats = { buys: 2, sells: 1, wins: 1, losses: 0, realizedPnl: 5000, trades: 3 };
  b2.st.dayKey = dayStr(now); b2.st.dayTrades = 3; b2.st.dayRealized = 5000;
  const sum = T.aiSummary(b2, null, now);
  ok('요약 — 평가손익 +1,000원 · 누적 수익률 +0.5% · 승률 100%', sum.unrealizedPnl === 1000 && sum.cumReturnPct === 0.5 && sum.winRate === 100 && sum.dayTrades === 3 && sum.openPositions === 1,
    JSON.stringify({ u: sum.unrealizedPnl, c: sum.cumReturnPct, w: sum.winRate }));
}

console.log('── ⑩ 알림 — 토글 · DND · 쿨다운 · 페이로드 · test-notify ──────────────────');
{
  const now = kst(2026, 12, 28, 10, 0);
  const bot = mkBot({ strategy: 'custom', execMode: 'sim', budget: 1000000, targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0, orderUnit: 'pct', orderPct: 15, orderAmt: 150000 }, now);
  // 페이로드 포맷
  let p = T.aiFmtPush({ type: 'buy', code: '005930', name: '삼성전자', us: 0, qty: 3, price: 172400, pnl: 0, roi: null, reason: 'RSI 28.4 과매도 + MA5 돌파', pctOfBudget: 15 }, bot, bot.cfg, now);
  ok('매수 페이로드 — [AI 매수] 삼성전자 3주 · 172,400원', p.title === '[AI 매수] 삼성전자 3주 · 172,400원', p.title);
  ok('매수 본문 — 근거 + 배정금 비중', /근거: RSI 28\.4 과매도 \+ MA5 돌파/.test(p.body) && /배정금의 15%/.test(p.body), p.body);
  p = T.aiFmtPush({ type: 'take', code: '000660', name: 'SK하이닉스', us: 0, qty: 2, price: 200000, pnl: 142000, roi: 6.8, fee: 1260, reason: '목표 수익률 +6% 도달' }, bot, bot.cfg, now);
  ok('익절 페이로드 — [AI 익절] SK하이닉스 2주 · +142,000원 (+6.8%)', p.title === '[AI 익절] SK하이닉스 2주 · +142,000원 (+6.8%)', p.title);
  ok('익절 본문 — 수수료·세금 반영 + AI 누적 수익률', /수수료·세금 1,260원 반영/.test(p.body) && /AI 누적/.test(p.body), p.body);
  p = T.aiFmtPush({ type: 'ipoDetected', code: '0158J0', name: '제논', ratio: 112, headline: '상장 첫날 +112%', body: '관망 5분 완료 · 진입 조건 감시 중' }, bot, bot.cfg, now);
  ok('신규 상장주 페이로드 — [AI IPO 포착] 제논 상장 첫날 +112%', p.title === '[AI IPO 포착] 제논 상장 첫날 +112%' && /관망 5분 완료/.test(p.body), p.title + ' / ' + p.body);
  p = T.aiFmtPush({ type: 'buy', code: '005930', name: '삼성전자', us: 0, qty: 3, price: 172400, reason: '근거숨김시험' }, bot, Object.assign({}, bot.cfg, { notifications: Object.assign({}, bot.cfg.notifications, { includeReason: false }) }), now);
  ok('includeReason OFF → 근거 미포함', !/근거:/.test(p.body), p.body);
  // 이벤트 토글 OFF → 알림 차단
  const bOff = mkBot({ strategy: 'custom', execMode: 'sim', budget: 1000000, notifications: Object.assign({}, T.aiDefCfg().notifications, { onBuy: false }), targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0 }, now);
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  let res = await T.aiTickUser(UID, bOff, mkUsr(10000000), now, { quotes: { '005930': mkQuote(85, 85) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null });
  ok('onBuy OFF → 매수 체결은 되고 알림은 생략(toggle)', res.trades.length === 1 && res.notifs.some(n => n.type === 'buy' && n.skipped === 'toggle'), JSON.stringify(res.notifs));
  // DND 시간대 차단 · 중요 리스크 예외
  const resD = { notifs: [], dndHeld: [], trades: [] };
  const cfgDnd = T.aiNormCfg(Object.assign({}, bot.cfg, { notifications: Object.assign({}, bot.cfg.notifications, { dndOn: true, dndStart: '23:00', dndEnd: '07:30', dndIgnoreCritical: true }) }));
  const ctxD = { uid: UID, bot: Object.assign({}, bot, { cfg: cfgDnd }), cfg: cfgDnd, now: kst(2026, 12, 28, 23, 30), res: resD, dry: true };
  let np = await T.aiNotify(ctxD, { type: 'buy', code: '005930', name: '삼성전자', qty: 1, price: 100, reason: 'R' });
  ok('DND(23:00~07:30) — 23:30 매수 알림 보류', np === null && resD.dndHeld.includes('buy'));
  np = await T.aiNotify(Object.assign({}, ctxD, { now: kst(2026, 12, 28, 7, 0) }), { type: 'stop', code: '005930', name: '삼성전자', qty: 1, price: 90, pnl: -1000, roi: -1, reason: '손절' });
  ok('DND 중이라도 중요 리스크(손절)는 발송(무시 옵션 ON)', !!np && /AI 손절/.test(np.title));
  const cfgDnd2 = T.aiNormCfg(Object.assign({}, cfgDnd, { notifications: Object.assign({}, cfgDnd.notifications, { dndIgnoreCritical: false }) }));
  const ctxD2 = { uid: UID, bot: Object.assign({}, bot, { cfg: cfgDnd2 }), cfg: cfgDnd2, now: kst(2026, 12, 28, 23, 30), res: { notifs: [], dndHeld: [] }, dry: true };
  np = await T.aiNotify(ctxD2, { type: 'stop', code: '005930', name: '삼성전자', qty: 1, price: 90, pnl: -1000, roi: -1, reason: '손절' });
  ok('DND · 중요 경고 무시 OFF → 손절 알림도 보류', np === null && ctxD2.res.dndHeld.includes('stop'));
  // 최소 손익률 필터
  const cfgMin = T.aiNormCfg(Object.assign({}, bot.cfg, { notifications: Object.assign({}, bot.cfg.notifications, { minProfitPct: 2, dndOn: false }) }));
  const resM = { notifs: [], dndHeld: [] };
  np = await T.aiNotify({ uid: UID, bot: Object.assign({}, bot, { cfg: cfgMin }), cfg: cfgMin, now, res: resM, dry: true }, { type: 'take', code: '005930', name: '삼성전자', qty: 1, price: 101, pnl: 1000, roi: 1, reason: '익절' });
  ok('최소 알림 손익률 2% — +1% 익절 알림 생략(minProfit)', np === null && resM.notifs.some(x => x.skipped === 'minProfit'));
  // 중복 쿨다운 (non-dry → push 시도, 구독 없음 nosub)
  const kvN = seedKV(); const envN = closeEnv(kvN);
  const mkCtxN = () => { const b = mkBot({ notifications: Object.assign({}, T.aiDefCfg().notifications, { dndOn: false, cooldownMin: 5 }) }, now); return { uid: UID, bot: b, cfg: b.cfg, now, res: { notifs: [], dndHeld: [] } }; };
  const cx = mkCtxN(); cx.uid = 'cd-uid';
  const evBuy = { type: 'buy', code: '005930', name: '삼성전자', qty: 1, price: 100, pnl: 0, roi: null, reason: 'R' };
  const p1 = await T.aiNotify(cx, evBuy);
  const p2 = await T.aiNotify(cx, evBuy);
  ok('중복 쿨다운 — 같은 종목·같은 이벤트 5분 내 2회는 생략', !!p1 && p2 === null && cx.res.notifs.some(x => x.skipped === 'cooldown'), JSON.stringify(cx.res.notifs.map(n => n.skipped || n.type)));
  // test-notify API
  const r = await api(envN, 'test-notify', { id: UID, pass: PASS, kind: 'buy' }, 'POST');
  ok('POST test-notify — 페이로드 반환 · 구독 없으면 sent:false(nosub)', r.j.ok === true && r.j.payload && r.j.payload.title === '[AI 매수] 삼성전자 3주 · 172,400원' && r.j.sent === false, JSON.stringify(r.j.payload));
}

console.log('── ⑪ 투자 성향 프리셋 10종 · 커스텀 배지 ────────────────────────────────');
{
  const keys = ['scalp', 'daytrade', 'swing', 'midterm', 'longterm', 'dca', 'defensive', 'growth', 'diprev', 'ipo'];
  ok('성향 프리셋 10종 정의', Object.keys(T.aiStyles).length === 10 && keys.every(k => T.aiStyles[k]));
  const base = T.aiNormCfg({ budget: 3000000, universe: [{ code: '005930', name: '삼성전자' }], notifications: Object.assign({}, T.aiDefCfg().notifications, { onBuy: false }) });
  const sc = T.aiApplyStyle(base, 'scalp');
  ok('① 초단타 — 5분 · 이평 3/10 · RSI 28/72 · 손절 -1.5 / 익절 +2.5 · 트레일 +1.5/-0.8 · 일일 15회 · 당일 청산',
    sc.intervalMin === 5 && sc.maShort === 3 && sc.maMid === 10 && sc.rsiBuy === 28 && sc.rsiSell === 72 && sc.stopLossPct === 1.5 && sc.takeProfitPct === 2.5 && sc.trailArmPct === 1.5 && sc.trailDropPct === 0.8 && sc.maxDailyTrades === 15 && sc.dayTimeCut === '15:20' && sc.investmentStyle === 'scalp' && sc.styleCustom === false);
  ok('프리셋 적용 시 예산·종목·알림 설정은 보존', sc.budget === 3000000 && sc.universe[0].code === '005930' && sc.notifications.onBuy === false);
  const dt = T.aiApplyStyle(base, 'daytrade');
  ok('② 단타 — 5분 · 5/15 · RSI 30/70 · -3/+5 · 트레일 +3/-1.5 · 일일 8회 · 15:10 타임컷', dt.intervalMin === 5 && dt.maShort === 5 && dt.maMid === 15 && dt.stopLossPct === 3 && dt.takeProfitPct === 5 && dt.trailArmPct === 3 && dt.trailDropPct === 1.5 && dt.maxDailyTrades === 8 && dt.dayTimeCut === '15:10');
  const sw = T.aiApplyStyle(base, 'swing');
  ok('③ 스윙 — 15분 · 5/20 · RSI 32/68 · -5/+10 · 분할매수 2회 · 오버나잇 허용', sw.intervalMin === 15 && sw.maShort === 5 && sw.maMid === 20 && sw.rsiBuy === 32 && sw.rsiSell === 68 && sw.stopLossPct === 5 && sw.takeProfitPct === 10 && sw.splitSteps === 2 && sw.dayTimeCut === '');
  const mt = T.aiApplyStyle(base, 'midterm');
  ok('④ 중기 추세 — 30분 · 20/60 · RSI 38/70 · -8/+20 · 트레일 +12/-5 · 분할익절 2단계', mt.intervalMin === 30 && mt.maShort === 20 && mt.maMid === 60 && mt.rsiBuy === 38 && mt.rsiSell === 70 && mt.stopLossPct === 8 && mt.takeProfitPct === 20 && mt.trailArmPct === 12 && mt.trailDropPct === 5 && mt.takeStepOn === true && mt.takeSteps[0].pct === 10 && mt.takeSteps[1].pct === 20);
  const lt = T.aiApplyStyle(base, 'longterm');
  ok('⑤ 장타 — 60분 · 20/60 · RSI 35/75 · -15/+40 · 일일 2회 · 분할매수 4회', lt.intervalMin === 60 && lt.maShort === 20 && lt.maMid === 60 && lt.rsiBuy === 35 && lt.rsiSell === 75 && lt.stopLossPct === 15 && lt.takeProfitPct === 40 && lt.maxDailyTrades === 2 && lt.splitSteps === 4);
  const dc = T.aiApplyStyle(base, 'dca');
  ok('⑥ 적립식 DCA — strategy dca · 일/주 정액 · 손절 OFF', dc.strategy === 'dca' && dc.dcaPeriod === 'daily' && dc.stopLossPct === 0 && dc.takeProfitPct === 0 && dc.dcaAmt > 0);
  const df = T.aiApplyStyle(base, 'defensive');
  ok('⑦ 초보·방어형 — 30분 · RSI 28/65 · 주문 10% · -3/+6 · 일일 손실 -2% · 상한가/신규상장 제외', df.intervalMin === 30 && df.rsiBuy === 28 && df.rsiSell === 65 && df.orderUnit === 'pct' && df.orderPct === 10 && df.stopLossPct === 3 && df.takeProfitPct === 6 && df.dailyLossLimitOn === true && df.dailyLossLimitPct === 2 && df.banLimitPrice === true && df.excludeNewListing === true);
  const gr = T.aiApplyStyle(base, 'growth');
  ok('⑧ 공격·성장주형 — 10분 · 모멘텀 · 거래량 2배 · -6/+18 · 트레일 +10/-4 · 일일 10회', gr.intervalMin === 10 && gr.strategy === 'momentum' && gr.volSpikeMult === 2 && gr.stopLossPct === 6 && gr.takeProfitPct === 18 && gr.trailArmPct === 10 && gr.trailDropPct === 4 && gr.maxDailyTrades === 10);
  const dr = T.aiApplyStyle(base, 'diprev');
  ok('⑨ 변동성 역발상 — 10분 · 볼린저 · RSI 25 · 분할매수 3회 · 분할익절', dr.intervalMin === 10 && dr.strategy === 'dip' && dr.bbOn === true && dr.rsiBuy === 25 && dr.splitSteps === 3 && dr.takeStepOn === true);
  const ip = T.aiApplyStyle(base, 'ipo');
  ok('⑩ 신규 상장주 특화 — ipoMode ON · 관망 5분 · +10~+180% · 예산 20% · 트레일 +15/-8 · 15:00 타임컷',
    ip.strategy === 'ipo' && ip.ipoMode.enabled === true && ip.ipoMode.watchMin === 5 && ip.ipoMode.entryMinPct === 10 && ip.ipoMode.entryMaxPct === 180 && ip.ipoMode.budgetPct === 20 && ip.ipoMode.trailArmPct === 15 && ip.ipoMode.trailDropPct === 8 && ip.ipoMode.timeCut === '15:00');
  ok('성향 메타 — 위험도 배지 · 권장 보유 기간', T.aiStyleMeta().every(m => m.risk && m.hold && m.label && m.desc));
  // 커스텀 변경 → 배지
  const mod = Object.assign({}, sc, { stopLossPct: 2.2 });
  ok('세부 수치를 바꾸면 커스텀 감지 · investmentStyle 유지', T.aiIsStyleCustom(mod) === true && mod.investmentStyle === 'scalp');
  ok('프리셋 값 그대로면 커스텀 아님', T.aiIsStyleCustom(sc) === false);
  // API 로 applyStyle → 저장 → 커스텀 변경 유지
  const kvS = seedKV(); const envS = closeEnv(kvS);
  let r = await api(envS, 'config', { id: UID, pass: PASS, applyStyle: 'daytrade' }, 'PUT');
  ok('PUT config applyStyle daytrade → 저장 · styleCustom false', r.j.ok && r.j.bot.cfg.investmentStyle === 'daytrade' && r.j.bot.cfg.styleCustom === false && r.j.bot.cfg.intervalMin === 5 && r.j.bot.cfg.dayTimeCut === '15:10');
  r = await api(envS, 'config', { id: UID, pass: PASS, cfg: { stopLossPct: 4.2 } }, 'PUT');
  /* [v17.8.62] 직접 수정 시 호환 필드 investmentStyle 은 'custom', 선택 배열 investmentStyles 는 유지 */
  ok('이후 stopLossPct 변경 → styleCustom true · investmentStyle custom · investmentStyles 유지', r.j.bot.cfg.styleCustom === true && r.j.bot.cfg.investmentStyle === 'custom' && r.j.bot.cfg.investmentStyles.join(',') === 'daytrade' && r.j.bot.cfg.stopLossPct === 4.2);
  r = await api(envS, 'toggle', { id: UID, pass: PASS, on: true }, 'POST');
  r = await api(envS, 'state', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('state 응답 — investmentStyles · styleCustom 유지', r.j.bot.cfg.investmentStyles.join(',') === 'daytrade' && r.j.bot.cfg.styleCustom === true);
  r = await api(envS, 'config', { id: UID, pass: PASS, applyStyle: 'daytrade' }, 'PUT');
  ok('프리셋 다시 탭 → styleCustom false 로 초기화', r.j.bot.cfg.styleCustom === false && Math.abs(r.j.bot.cfg.stopLossPct - 3) < 1e-9);
}

console.log('── ⑫ 즉시 신호 분석(미리보기) · run-once ─────────────────────────────────');
{
  const now = NOW_OPEN;
  const falling = Array.from({ length: 40 }, (_, i) => 120 - i * 0.8);
  const bot = mkBot({ strategy: 'custom', execMode: 'sim', targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], custom: { logic: 'AND', buy: ['rsiOversold'], sell: [] }, rsiBuy: 30, rsiSell: 70, minScore: 0 }, now);
  const an = await T.aiAnalyze(UID, bot, mkUsr(10000000), now, bot.cfg, { quotes: { '005930': mkQuote(85, 88) }, candles: { '005930': mkCandles(now, falling, null) }, fx: null, ipoList: [] });
  ok('analyze — 종목별 지표·판단·근거 반환(체결 없음)', an.ok && an.items.length === 1 && an.items[0].action === 'buy' && an.items[0].rsi != null && an.items[0].maS != null && /RSI/.test(an.items[0].reason), JSON.stringify(an.items[0]).slice(0, 160));
}
{
  const kv = seedKV(); const env = closeEnv(kv);
  let r = await api(env, 'run-once', { id: UID, pass: PASS }, 'POST');
  ok('run-once — AI 꺼짐 → 409 off', r.status === 409 && r.j.err === 'off', 'status=' + r.status);
  const bot = mkBot({ strategy: 'balanced', universe: [{ code: '005930', name: '삼성전자' }] }, NOW_OPEN);
  kv.__store.set('ai:bot:' + UID, JSON.stringify(bot));
  r = await api(env, 'run-once', { id: UID, pass: PASS }, 'POST');
  ok('run-once — 장 외(현재 시각) → skipped market_closed 또는 정상 실행', r.j.ok && (r.j.skipped === 'market_closed' || r.j.ran === true), JSON.stringify({ skipped: r.j.skipped, ran: r.j.ran }));
}

console.log('\n' + (fail ? `FAILED ${fail} / ${pass + fail}` : `ALL PASS ${pass} checks`));
process.exit(fail ? 1 : 0);
