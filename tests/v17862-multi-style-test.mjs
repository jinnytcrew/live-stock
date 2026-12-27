/* ══════════════════════════════════════════════════════════════════════════════
   v17862-multi-style-test.mjs — v17.8.62 🤖 AI 자동매매 투자 성향 중복 선택 (블렌딩)
   ────────────────────────────────────────────────────────────────────────────
     ① 데이터 모델 · 하위 호환 — investmentStyles 배열 · 기존 단일 문자열 이관
     ② 블렌딩 계산 — 단일 / 2개 / 3개 / 10개 · 수치 평균 · 지표 합집합 · ipoMode
     ③ 커스텀 판정 — 세부값 직접 수정 · 보존 영역(예산·manualCodes·직접 켠 ipoMode)
     ④ 미리보기 API — /api/ai-trade/preview (KV 쓰기 0회)
     ⑤ 설정 저장·조회 API — ai:bot:<uid> 단일 키에 저장 · 재조회 유지
     ⑥ 1분 크론 반영 — 합성 손절/익절 경계가 실제 틱 판단을 바꾼다
   실행: node tests/v17862-multi-style-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import { fileURLToPath } from 'node:url';

const WORKER = new URL('../_worker.js', import.meta.url).href;
const mod = await import(WORKER);
const T = mod.__aitest;
if (!T) { console.error('__aitest export missing'); process.exit(1); }
const PASS = 'spass-v17862';
const UID = 'aistyle62';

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
  return { status: res.status, j };
}
const closeEnv = (kv) => ({ APP_KV: kv });

/* 고정 시각 — 2026-12-28(월) 10:00 KST (KRX 정규장) */
const kst = (y, mo, d, H, Mi) => Date.UTC(y, mo - 1, d, H - 9, Mi || 0);
const NOW_OPEN = kst(2026, 12, 28, 10, 0);
const ymd = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const dayStr = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
function mkCandles(now, closes, vols) {
  const N = closes.length, out = [];
  for (let i = 0; i < N; i++) {
    const dt = new Date(NOW_OPEN - (N - 1 - i) * 86400e3);
    const d = new Date(dt.getTime() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
    const c = closes[i];
    out.push({ d, o: c * 0.998, h: c * 1.005, l: c * 0.995, c, v: (vols && vols[i] != null) ? vols[i] : 1000 });
  }
  out[out.length - 1].d = ymd(now);
  return out;
}
function mkQuote(price, prev) {
  return { price, reg: price, over: price, prev, regular: true, overOpen: false, open: true, op: price, hi: price, lo: price, status: 'OPEN', name: '', tail: '', vol: 2000 };
}
const ALL10 = ['scalp', 'daytrade', 'swing', 'midterm', 'longterm', 'dca', 'defensive', 'growth', 'diprev', 'ipo'];

console.log('── ① 데이터 모델 · 하위 호환 ────────────────────────────────────────────');
{
  const def = T.aiDefCfg();
  ok('기본 설정 — investmentStyles 빈 배열 · investmentStyle ""', Array.isArray(def.investmentStyles) && def.investmentStyles.length === 0 && def.investmentStyle === '');
  // 기존 단일 문자열만 있는 계정 → 자동 이관
  const m1 = T.aiNormCfg({ investmentStyle: 'swing' });
  ok('하위 호환 — investmentStyle "swing" → investmentStyles ["swing"]', m1.investmentStyles.join(',') === 'swing' && m1.investmentStyle === 'swing' && m1.styleCustom === false);
  const m2 = T.aiNormCfg({ investmentStyle: 'daytrade', styleCustom: true });
  ok('하위 호환 — 커스텀 단일 계정 → ["daytrade"] · investmentStyle "custom"', m2.investmentStyles.join(',') === 'daytrade' && m2.investmentStyle === 'custom' && m2.styleCustom === true);
  const m3 = T.aiNormCfg({ investmentStyle: 'custom' });
  ok('알 수 없는 investmentStyle("custom") → 빈 배열', m3.investmentStyles.length === 0 && m3.investmentStyle === '');
  const m4 = T.aiNormCfg({ investmentStyles: ['scalp', 'ipo', 'scalp', 'bogus', 123] });
  ok('배열 정제 — 중복·잘못된 키 제거 · 순서 유지', m4.investmentStyles.join(',') === 'scalp,ipo' && m4.investmentStyle === 'multi');
  const m5 = T.aiNormCfg({ investmentStyles: ['scalp'] });
  ok('1개 선택 → investmentStyle = 해당 키', m5.investmentStyle === 'scalp' && m5.investmentStyles.join(',') === 'scalp');
  const m6 = T.aiNormCfg({ investmentStyles: ['scalp', 'ipo'], styleCustom: true });
  ok('2개 선택 + 직접 수정 → investmentStyle "custom"', m6.investmentStyle === 'custom' && m6.investmentStyles.join(',') === 'scalp,ipo');
  const m7 = T.aiNormCfg({ investmentStyles: [] });
  ok('0개 선택 → 빈 배열 · "" · styleCustom false', m7.investmentStyles.length === 0 && m7.investmentStyle === '' && m7.styleCustom === false);
  // 기존 저장 봇(문자열만) → aiNormalizeBot 로 읽을 때 이관
  const botOld = { v: 1, uid: UID, cfg: { on: true, investmentStyle: 'growth', strategy: 'momentum', intervalMin: 10 }, st: {}, log: [] };
  const nb = T.aiNormBot(UID, botOld);
  ok('기존 저장 봇(문자열만) 읽기 → 자동 이관 + 스타일 값 유지', nb.cfg.investmentStyles.join(',') === 'growth' && nb.cfg.investmentStyle === 'growth' && nb.cfg.strategy === 'momentum');
}

console.log('── ② 블렌딩 계산 — 단일 · 2개 · 3개 · 10개 ──────────────────────────────');
{
  const base = T.aiNormCfg({ budget: 3000000, universe: [{ code: '005930', name: '삼성전자' }], notifications: Object.assign({}, T.aiDefCfg().notifications, { onBuy: false }) });
  // 단일 — 기존 aiApplyStyle 과 동일
  const one = T.aiApplyStyles(base, ['scalp']);
  const oneLegacy = T.aiApplyStyle(base, 'scalp');
  ok('단일 선택(초단타) — 기존 단일 적용과 완전히 동일', JSON.stringify(one) === JSON.stringify(oneLegacy) && one.investmentStyle === 'scalp' && one.investmentStyles.join(',') === 'scalp' && one.stopLossPct === 1.5 && one.takeProfitPct === 2.5 && one.intervalMin === 5 && one.dayTimeCut === '15:20');
  ok('조합 적용해도 예산·종목·알림 등 개인 설정 보존', one.budget === 3000000 && one.universe[0].code === '005930' && one.notifications.onBuy === false);
  // 2개: 초단타 + 신규상장
  const c2 = T.aiApplyStyles(base, ['scalp', 'ipo']);
  ok('2개 조합(초단타+신규상장) — 수치 평균: 손절 5.75 · 익절 13.75 · 주기 5분 · 일일 11회', c2.stopLossPct === 5.75 && c2.takeProfitPct === 13.75 && c2.intervalMin === 5 && c2.maxDailyTrades === 11);
  ok('2개 조합 — 1회 비중 22.5% · 최대 매수 275,000원 · 최소 확신도 50', c2.orderUnit === 'pct' && c2.orderPct === 22.5 && c2.maxPerBuy === 275000 && c2.minScore === 50);
  ok('2개 조합 — 전략 투표(ipo 제외) → 균형형 · 지표는 초단타(MA 3/10 · RSI 28/72) · 타임컷 15:20', c2.strategy === 'balanced' && c2.maShort === 3 && c2.maMid === 10 && c2.rsiBuy === 28 && c2.rsiSell === 72 && c2.dayTimeCut === '15:20');
  ok('2개 조합 — ipoMode 자동 ON + 신규상장 전용 권장값(관망 5분 · +10~+180% · 예산 20% · 15:00 타임컷)', c2.ipoMode.enabled === true && c2.ipoMode.watchMin === 5 && c2.ipoMode.entryMinPct === 10 && c2.ipoMode.entryMaxPct === 180 && c2.ipoMode.budgetPct === 20 && c2.ipoMode.timeCut === '15:00');
  ok('2개 조합 — investmentStyle "multi" · styleCustom false', c2.investmentStyle === 'multi' && c2.investmentStyles.join(',') === 'scalp,ipo' && c2.styleCustom === false);
  // 3개: 단타 + 성장주 + 역발상
  const c3 = T.aiApplyStyles(base, ['daytrade', 'growth', 'diprev']);
  ok('3개 조합 — 손절 4.67 · 익절 11.67 · 트레일 발동 6.5/하락 2.75', c3.stopLossPct === 4.67 && c3.takeProfitPct === 11.67 && c3.trailArmPct === 6.5 && c3.trailDropPct === 2.75);
  ok('3개 조합 — 주기 평균 8.33→10분 · 최소 확신도 55 · 최대 매수 283,333원', c3.intervalMin === 10 && c3.minScore === 55 && c3.maxPerBuy === Math.round((300000 + 300000 + 250000) / 3));
  ok('3개 조합 — 지표·필터 합집합: 볼린저 ON(역발상) · 거래량 2배는 3개 평균(성장주만 정의 → 2)', c3.bbOn === true && c3.volSpikeMult === 2);
  ok('3개 조합 — 불리언 합집합: trailOn · takeStepOn ON(역발상)', c3.trailOn === true && c3.takeStepOn === true);
  ok('3개 조합 — 분할익절 단계 평균: 1단계 +5% 40%, 2단계 +10% 60%(역발상 단독)', c3.takeSteps[0].pct === 5 && c3.takeSteps[0].sellPct === 40 && c3.takeSteps[1].pct === 10 && c3.takeSteps[1].sellPct === 60);
  ok('3개 조합 — 전략 동률(균형·모멘텀·눌림목) → 먼저 고른 성향(단타=균형형)', c3.strategy === 'balanced');
  ok('3개 조합 — ipo 미포함 → ipoMode OFF 유지', c3.ipoMode.enabled === false);
  // 3개 중 전략 다수결: 초단타(균형) + 단타(균형) + 성장주(모멘텀) → 균형형 2표
  const cM = T.aiApplyStyles(base, ['scalp', 'daytrade', 'growth']);
  ok('3개 조합 — 전략 다수결(균형 2 : 모멘텀 1) → 균형형', cM.strategy === 'balanced');
  // 2개 동률 → 먼저 고른 성향: 성장주(모멘텀) + 역발상(눌림목) → 모멘텀
  const cT = T.aiApplyStyles(base, ['growth', 'diprev']);
  ok('2개 조합 — 전략 동률 → 먼저 고른 성향(성장주=모멘텀)', cT.strategy === 'momentum');
  // ipo 단독
  const ipoOnly = T.aiApplyStyles(base, ['ipo']);
  ok('ipo 단독 — 전략 "ipo" · ipoMode ON · investmentStyle "ipo"', ipoOnly.strategy === 'ipo' && ipoOnly.ipoMode.enabled === true && ipoOnly.investmentStyle === 'ipo');
  // ipo 미포함이어도 사용자가 직접 켜 둔 ipoMode 보존 + manualCodes 보존
  const curOn = T.aiNormCfg({ ipoMode: { enabled: true, manualCodes: [{ code: '0158J0', name: '제논' }] } });
  const cPres = T.aiApplyStyles(curOn, ['scalp', 'swing']);
  ok('ipo 미포함 조합 — 사용자가 직접 켜 둔 ipoMode.enabled·manualCodes 보존', cPres.ipoMode.enabled === true && cPres.ipoMode.manualCodes.length === 1 && cPres.ipoMode.manualCodes[0].code === '0158J0');
  const cIpoMc = T.aiApplyStyles(curOn, ['scalp', 'ipo']);
  ok('ipo 포함 조합 — manualCodes 보존 + 프리셋 권장값 적용', cIpoMc.ipoMode.enabled === true && cIpoMc.ipoMode.manualCodes.length === 1 && cIpoMc.ipoMode.watchMin === 5 && cIpoMc.ipoMode.timeCut === '15:00');
  // 10개 전부
  const all = T.aiApplyStyles(base, ALL10);
  ok('10개 전부 선택 — 정상 합성 · ipoMode ON · investmentStyle "multi"', all && all.investmentStyles.length === 10 && all.ipoMode.enabled === true && all.investmentStyle === 'multi' && all && all.styleCustom === false, JSON.stringify({ iv: all.intervalMin, stop: all.stopLossPct, take: all.takeProfitPct, strat: all.strategy }));
  ok('10개 전부 — 수치 평균(손절 5.65 · 익절 13.85) · 주기 30분', all.stopLossPct === 5.65 && all.takeProfitPct === 13.85 && all.intervalMin === 30);
  // 타임컷 평균·스냅: 초단타 15:20 + 단타 15:10 → 평균 15:15 → 가까운 옵션(동률 → 이른 쪽) 15:10
  const cCut = T.aiApplyStyles(base, ['scalp', 'daytrade']);
  ok('타임컷 합성 — 15:20·15:10 평균 15:15 → 옵션 목록 근사 15:10', cCut.dayTimeCut === '15:10', cCut.dayTimeCut);
  // 잘못된 입력
  ok('빈 배열·모르는 키 → null', T.aiApplyStyles(base, []) === null && T.aiApplyStyles(base, ['nope']) === null);
  ok('aiStyleKeysClean — 순서 유지·중복 제거', T.aiStyleKeysClean(['ipo', 'scalp', 'ipo', 'x', 'growth']).join(',') === 'ipo,scalp,growth');
}

console.log('── ③ 커스텀 판정 ────────────────────────────────────────────────────────');
{
  const base = T.aiDefCfg();
  const c = T.aiApplyStyles(base, ['scalp', 'ipo']);
  ok('합성 값 그대로 → 커스텀 아님', T.aiIsStyleCustom(c) === false);
  ok('손절 값을 바꾸면 → 커스텀', T.aiIsStyleCustom(Object.assign({}, c, { stopLossPct: 7 })) === true);
  ok('주기 값을 바꾸면 → 커스텀', T.aiIsStyleCustom(Object.assign({}, c, { intervalMin: 30 })) === true);
  ok('합집합에 없는 필드(예산·종목) 변경은 → 커스텀 아님', T.aiIsStyleCustom(Object.assign({}, c, { budget: 5000000, universe: [{ code: '005930', name: '삼성전자', us: 0 }] })) === false);
  ok('ipo 조합 — ipoMode 세부값 변경 → 커스텀', T.aiIsStyleCustom(Object.assign({}, c, { ipoMode: Object.assign({}, c.ipoMode, { entryMaxPct: 120 }) })) === true);
  ok('ipo 조합 — manualCodes 추가는 → 커스텀 아님', T.aiIsStyleCustom(Object.assign({}, c, { ipoMode: Object.assign({}, c.ipoMode, { manualCodes: [{ code: '0158J0', name: '제논' }] }) })) === false);
  const cNoIpo = T.aiApplyStyles(base, ['scalp', 'swing']);
  ok('ipo 미포함 조합 — ipoMode 를 직접 켜도 → 커스텀 아님', T.aiIsStyleCustom(Object.assign({}, cNoIpo, { ipoMode: Object.assign({}, cNoIpo.ipoMode, { enabled: true }) })) === false);
  const single = T.aiApplyStyles(base, ['swing']);
  ok('단일 — 세부값 그대로 → 커스텀 아님 · 바꾸면 커스텀', T.aiIsStyleCustom(single) === false && T.aiIsStyleCustom(Object.assign({}, single, { trailOn: true })) === true);
  ok('선택 없음(0개) → 커스텀 아님', T.aiIsStyleCustom(T.aiNormCfg({})) === false);
  ok('strokes: aiStyleSummary — 복합 라벨', T.aiStyleSummary(c).label === '복합 성향 (2개): 초단타 + 신규상장' && T.aiStyleSummary(c).base === '초단타 + 신규상장');
}

console.log('── ④ 미리보기 API — /api/ai-trade/preview ───────────────────────────────');
{
  const kv = seedKV(); const env = closeEnv(kv);
  let r = await api(env, 'preview', { id: UID, pass: PASS, styles: ['scalp', 'ipo'] }, 'POST');
  ok('POST preview — 200 · 조합 요약 텍스트에 손절/익절/비중/신규상장 ON 포함', r.status === 200 && r.j.ok && /손절 -5\.8%/.test(r.j.text) && /익절 \+13\.8%/.test(r.j.text) && /22\.5%/.test(r.j.text) && /275,000원/.test(r.j.text) && /신규상장 AI ON/.test(r.j.text), r.j && r.j.text);
  ok('POST preview — 정규화 cfg 동봉(손절 5.75 · 익절 13.75 · ipoMode ON) · fields·ipoFromStyle', r.j.cfg && r.j.cfg.stopLossPct === 5.75 && r.j.cfg.takeProfitPct === 13.75 && r.j.cfg.ipoMode.enabled === true && r.j.fields.includes('ipoMode') && r.j.ipoFromStyle === true && r.j.cfg.strategy === 'balanced');
  ok('POST preview — 라벨 "복합 성향 (2개): 초단타 + 신규상장"', r.j.label === '복합 성향 (2개): 초단타 + 신규상장' && r.j.count === 2);
  ok('POST preview — KV 쓰기 0회', kv.__writes.size === 0, JSON.stringify([...kv.__writes.entries()]));
  r = await api(env, 'preview', { id: UID, pass: PASS, styles: ['scalp'] }, 'POST');
  ok('POST preview 단일(초단타) — 신규상장 AI OFF · 손절 -1.5% / 익절 +2.5%', r.j.ok && /손절 -1\.5%/.test(r.j.text) && /익절 \+2\.5%/.test(r.j.text) && /신규상장 AI OFF/.test(r.j.text) && r.j.ipoFromStyle === false && !r.j.fields.includes('ipoMode'));
  r = await api(env, 'preview', { id: UID, pass: PASS, styles: [] }, 'POST');
  ok('POST preview 빈 배열 → 400 bad_style', r.status === 400 && r.j.err === 'bad_style');
  r = await api(env, 'preview', { id: UID, pass: PASS, styles: ['bogus'] }, 'POST');
  ok('POST preview 잘못된 키 → 400 bad_style', r.status === 400 && r.j.err === 'bad_style');
  r = await api(env, 'preview', { id: 'nobody', pass: 'x', styles: ['scalp'] }, 'POST');
  ok('POST preview 무인증(잘못된 계정) → 401', r.status === 401);
  r = await api(env, 'preview', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('GET preview → 405 method', r.status === 405);
}

console.log('── ⑤ 설정 저장·조회 API — ai:bot:<uid> ──────────────────────────────────');
{
  const kv = seedKV(); const env = closeEnv(kv);
  let r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: ['scalp', 'ipo'], cfg: { targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], budget: 1000000 } }, 'PUT');
  ok('PUT config applyStyles [scalp,ipo] → 저장 · investmentStyles 2개 · investmentStyle "multi"', r.j.ok && r.j.bot.cfg.investmentStyles.join(',') === 'scalp,ipo' && r.j.bot.cfg.investmentStyle === 'multi' && r.j.bot.cfg.styleCustom === false);
  ok('저장된 cfg — 합성 수치(5.75/13.75/22.5%/275000) + ipoMode ON', r.j.bot.cfg.stopLossPct === 5.75 && r.j.bot.cfg.takeProfitPct === 13.75 && r.j.bot.cfg.orderPct === 22.5 && r.j.bot.cfg.maxPerBuy === 275000 && r.j.bot.cfg.ipoMode.enabled === true);
  ok('저장 키는 ai:bot:<uid> 단일(새 KV 키 없음)', !!kv.__store.get('ai:bot:' + UID) && ![...kv.__store.keys()].some(k => /^ai:(style|blend|preview)/.test(k)));
  // 새로고침·다른 기기 시뮬레이션 — 같은 KV 를 새 env 로 다시 읽기
  const env2 = closeEnv(kv);
  let s = await api(env2, 'state', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('GET state 재조회 — 조합·합성값 유지 (새로고침·다른 기기)', s.j.ok && s.j.bot.cfg.investmentStyles.join(',') === 'scalp,ipo' && s.j.bot.cfg.stopLossPct === 5.75 && s.j.bot.cfg.investmentStyle === 'multi' && s.j.bot.cfg.ipoMode.enabled === true);
  // 세부값 수정 저장 → 커스텀 (기반 유지)
  r = await api(env, 'config', { id: UID, pass: PASS, cfg: { stopLossPct: 7 } }, 'PUT');
  ok('세부값만 변경 저장 → styleCustom true · investmentStyle "custom" · investmentStyles [scalp,ipo] 유지', r.j.bot.cfg.styleCustom === true && r.j.bot.cfg.investmentStyle === 'custom' && r.j.bot.cfg.investmentStyles.join(',') === 'scalp,ipo' && r.j.bot.cfg.stopLossPct === 7);
  // 다시 [scalp] 로 토글 해제(단일)
  r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: ['scalp'] }, 'PUT');
  ok('조합 해제 [scalp] → 단일 초단타 값 복귀 · investmentStyle "scalp" · styleCustom false', r.j.bot.cfg.investmentStyles.join(',') === 'scalp' && r.j.bot.cfg.investmentStyle === 'scalp' && r.j.bot.cfg.styleCustom === false && r.j.bot.cfg.stopLossPct === 1.5 && r.j.bot.cfg.ipoMode.enabled === false);
  // 기존 단일 applyStyle 필드도 계속 동작
  r = await api(env, 'config', { id: UID, pass: PASS, applyStyle: 'daytrade' }, 'PUT');
  ok('레거시 applyStyle "daytrade" → investmentStyles ["daytrade"] · investmentStyle "daytrade"', r.j.ok && r.j.bot.cfg.investmentStyles.join(',') === 'daytrade' && r.j.bot.cfg.investmentStyle === 'daytrade' && r.j.bot.cfg.intervalMin === 5 && r.j.bot.cfg.dayTimeCut === '15:10');
  // 3개 조합 저장
  r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: ['scalp', 'growth', 'ipo'] }, 'PUT');
  ok('3개 조합 저장 (초단타+성장주+신규상장) — investmentStyles 3개 · multi · ipoMode ON', r.j.ok && r.j.bot.cfg.investmentStyles.join(',') === 'scalp,growth,ipo' && r.j.bot.cfg.investmentStyle === 'multi' && r.j.bot.cfg.ipoMode.enabled === true && r.j.bot.cfg.strategy === 'balanced' && r.j.bot.cfg.volSpikeMult === 2);
  // 잘못된 요청
  r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: [] }, 'PUT');
  ok('applyStyles 빈 배열 → 400 bad_style', r.status === 400 && r.j.err === 'bad_style');
  r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: ['nope'] }, 'PUT');
  ok('applyStyles 잘못된 키 → 400 bad_style', r.status === 400 && r.j.err === 'bad_style');
  // 토글 ON 로그에 조합 표시
  r = await api(env, 'toggle', { id: UID, pass: PASS, on: true }, 'POST');
  ok('운용 시작 로그 — 복합 성향 (3개): 초단타 + 성장주 + 신규상장', r.j.ok && r.j.bot.log.some(x => /운용 시작/.test(x.reason) && /복합 성향 \(3개\): 초단타 \+ 성장주 \+ 신규상장/.test(x.reason)), (r.j.bot.log.slice(-1)[0] || {}).reason);
  r = await api(env, 'toggle', { id: UID, pass: PASS, on: false }, 'POST');
  // 기존 문자열만 저장된 봇 → state 읽기 이관
  const kvOld = seedKV({ ['ai:bot:' + UID]: JSON.stringify({ v: 1, uid: UID, updatedAt: 1, cfg: { on: false, investmentStyle: 'swing', strategy: 'balanced', stopLossPct: 5 }, st: {}, log: [] }) });
  s = await api(closeEnv(kvOld), 'state', null, 'GET', { 'x-ls-id': UID, 'x-ls-pass': PASS });
  ok('기존 문자열 봇 state 조회 → investmentStyles ["swing"] 자동 이관', s.j.ok && s.j.bot.cfg.investmentStyles.join(',') === 'swing' && s.j.bot.cfg.investmentStyle === 'swing');
  // analyze 응답 라벨 — 복합
  const kvAn = seedKV({ ['ai:bot:' + UID]: JSON.stringify(r.j && r.j.bot ? r.j.bot : {}) });
  const an = await api(closeEnv(kvAn), 'analyze', { id: UID, pass: PASS, applyStyles: ['scalp', 'ipo'] }, 'POST');
  ok('POST analyze applyStyles → 응답 investmentStyleLabel "복합 성향 (2개): 초단타 + 신규상장" · styleSummary', an.j.ok && an.j.investmentStyleLabel === '복합 성향 (2개): 초단타 + 신규상장' && an.j.styleSummary && an.j.styleSummary.count === 2);
}

console.log('── ⑥ 1분 크론 반영 — 합성 손절/익절 경계가 실제 틱 판단을 바꾼다 ────────');
{
  const flat = Array.from({ length: 40 }, () => 100);
  const mkDeps = (price) => ({ quotes: { '005930': mkQuote(price, 100) }, candles: { '005930': mkCandles(NOW_OPEN, flat, null) }, fx: null, ipoList: [] });
  async function prepBot(keys) {
    const kv = seedKV(); const env = closeEnv(kv);
    let r = await api(env, 'config', { id: UID, pass: PASS, applyStyles: keys, cfg: { targetMode: 'direct', universe: [{ code: '005930', name: '삼성전자' }], budget: 1000000, execMode: 'sim' } }, 'PUT');
    await api(env, 'toggle', { id: UID, pass: PASS, on: true }, 'POST');
    const bot = J(kv.__store.get('ai:bot:' + UID));
    bot.st.dayKey = dayStr(NOW_OPEN);
    bot.st.sim = { cash: 500000, pos: { '005930': { qty: 10, avg: 100, cost: 1000000, us: 0, name: '삼성전자', steps: [{ qty: 10, px: 100, at: 1 }], takeDone: [], peak: 100, bot: 1, ipo: 0, openedAt: 1 } },
      stats: { buys: 1, sells: 0, wins: 0, losses: 0, realizedPnl: 0, trades: 1 }, startedAt: 1 };
    kv.__store.set('ai:bot:' + UID, JSON.stringify(bot));
    return { kv, env, bot };
  }
  // 초단타 단독(-1.5%) — 가격 97(-3%) → 손절 체결
  {
    const { env } = await prepBot(['scalp']);
    const out = await T.aiTick(env, NOW_OPEN, { force: true, deps: mkDeps(97) });
    const bot = J(env.APP_KV.__store.get('ai:bot:' + UID));
    ok('대조군 — 초단타 단독(손절 -1.5%): 97원(-3%) → 손절 매도', out.trades === 1 && /손절/.test(bot.log.slice(-1)[0].reason) && bot.st.sim.pos['005930'] === undefined, JSON.stringify(bot.log.slice(-1)[0].reason));
  }
  // 초단타+신규상장 합성(손절 -5.75%) — 같은 97원(-3%) → 손절 안 함 · 관망 유지
  {
    const { env } = await prepBot(['scalp', 'ipo']);
    let out = await T.aiTick(env, NOW_OPEN, { force: true, deps: mkDeps(97) });
    let bot = J(env.APP_KV.__store.get('ai:bot:' + UID));
    ok('합성 초단타+신규상장(손절 -5.75%): 97원(-3%) → 손절 미발동 · 보유 유지', out.trades === 0 && bot.st.sim.pos['005930'] && bot.st.sim.pos['005930'].qty === 10, 'trades=' + out.trades);
    // 다음 틱: 113원(+13% < 익절 13.75%) → 아직 익절 아님
    bot.st.lastEvalAt = 0; env.APP_KV.__store.set('ai:bot:' + UID, JSON.stringify(bot));
    out = await T.aiTick(env, NOW_OPEN + 5 * 60000, { force: true, deps: mkDeps(113) });
    bot = J(env.APP_KV.__store.get('ai:bot:' + UID));
    ok('합성 익절 +13.75% 경계: 113원(+13%) → 익절 미발동', out.trades === 0 && bot.st.sim.pos['005930'] && bot.st.sim.pos['005930'].qty === 10, 'trades=' + out.trades + ' log=' + ((bot.log.slice(-1)[0] || {}).reason || ''));
    // 114원(+14% ≥ 13.75%) → 익절 매도
    bot.st.lastEvalAt = 0; bot.st.dayTrades = 0; env.APP_KV.__store.set('ai:bot:' + UID, JSON.stringify(bot));
    out = await T.aiTick(env, NOW_OPEN + 10 * 60000, { force: true, deps: mkDeps(114) });
    bot = J(env.APP_KV.__store.get('ai:bot:' + UID));
    const lastT = bot.log.slice(-1)[0] || {};
    ok('합성 익절 +13.75% 경계: 114원(+14%) → 익절 매도 체결', out.trades === 1 && lastT.tag === 'take' && /목표 수익률 \+13\.8%/.test(lastT.reason || '') && !bot.st.sim.pos['005930'], lastT.reason);
  }
  // 합성 손절 -5.75% — 94원(-6%) → 손절 체결
  {
    const { env } = await prepBot(['scalp', 'ipo']);
    const out = await T.aiTick(env, NOW_OPEN, { force: true, deps: mkDeps(94) });
    const bot = J(env.APP_KV.__store.get('ai:bot:' + UID));
    const lastS = bot.log.slice(-1)[0] || {};
    ok('합성 손절 -5.75% 경계: 94원(-6%) → 손절 매도 체결(태그 stop · 사유 -6%)', out.trades === 1 && lastS.tag === 'stop' && /손절선 이탈/.test(lastS.reason || '') && /-6%/.test(lastS.reason || '') && !bot.st.sim.pos['005930'], lastS.reason);
    ok('손절 수익률 — 합성 손절(-5.75%) 이탈로 체결(초단타 단독 -1.5%·신규상장 -10% 와 구분)', /손절/.test(lastS.tag || '') || lastS.tag === 'stop');
  }
  // 1분 크론이 읽는 ai:bot:<uid> 에 조합·합성값이 실제로 저장돼 있어야 한다
  {
    const { bot } = await prepBot(['scalp', 'ipo']);
    ok('크론이 읽는 저장 봇에 investmentStyles·합성 손절·익절·ipoMode 반영', bot.cfg.investmentStyles.join(',') === 'scalp,ipo' && bot.cfg.stopLossPct === 5.75 && bot.cfg.takeProfitPct === 13.75 && bot.cfg.ipoMode.enabled === true && bot.cfg.investmentStyle === 'multi');
  }
}

console.log('\n' + (fail ? `FAILED ${fail} / ${pass + fail}` : `ALL PASS ${pass} checks`));
process.exit(fail ? 1 : 0);
