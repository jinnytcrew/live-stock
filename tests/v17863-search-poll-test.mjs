/* ══════════════════════════════════════════════════════════════════════════════
   v17863-search-poll-test.mjs — v17.8.63 종목검색 자동 갱신 · 주가 폴링 가속
   ────────────────────────────────────────────────────────────────────────────
     사용자 제보(2026-12-28 09:23 KST, KRX 장중)
       "LIVE 증권 지금 검색 메뉴에서 리스트가 실시간 자동 업데이트 잘 안 되는 거 같아.
        새로 고침해야 바뀌고, 자동으로는 안 바뀌어서 리스트에 새로 생기거나 없어지는
        종목들이 반영이 전혀 안 되잖아. 리스트 제대로 업데이트하고, 주가 폴링도
        너무 늦는 거 같아. 제대로 빨리빨리 잘 되게 해줘"

   검사 항목
     A. 서버 — SWR 장중 수명(liveFresh) · 미스 응답 no-store · 장외 수명 유지
     B. 서버 — /api/popular 장중 직행 경로(거래대금·상승·하락) · 메모리 8초 캐시 · KV 쓰기 0
     C. 클라이언트 — 순위 재정렬 계획(rankDiffPlan · viewSortedRank): 신규 진입·이탈·순위 역전
     D. 클라이언트 — 검색 자동 갱신 주기(장중 8초·장외 90초)와 소스 연결(탭 중지·복귀 즉시)
     E. 클라이언트 — feed.js LiveFeed: 동적 setTimeout 주기 · 탭 숨김 중지 · 복귀 즉시 갱신 ·
        실패 시 자동 완화 · cache:'no-store'

   실행: node tests/v17863-search-poll-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER_URL = new URL('../_worker.js', import.meta.url).href;
const APPJS = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const WORKER_SRC = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
const FEEDJS = path.join(ROOT, 'feed.js');

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kst = (y, mo, d, H, Mi) => Date.UTC(y, mo - 1, d, H - 9, Mi || 0);
const LIVE_NOW = kst(2026, 12, 28, 9, 30);     /* 월요일 09:30 KST — KRX 정규장 */
const NIGHT_NOW = kst(2026, 12, 28, 23, 0);    /* 같은 날 23:00 KST — 장외 */

const RealNow = Date.now;
async function withNow(t, fn) {
  Date.now = () => t;
  try { return await fn(); } finally { Date.now = RealNow; }
}

/* ── 쓰기 로그를 남기는 가짜 KV ─────────────────────────────────────────── */
function countingKV() {
  const m = new Map(), puts = [], log = { get: 0 };
  return {
    __store: m, __puts: puts, __log: log,
    async get(k, o) {
      log.get++;
      const v = m.get(String(k));
      if (v == null) return null;
      if (o === 'json' || (o && o.type === 'json')) { try { return JSON.parse(v); } catch (e) { return null; } }
      return v;
    },
    async put(k, v) { puts.push(String(k)); m.set(String(k), String(v)); return true; },
    async delete(k) { m.delete(String(k)); return true; },
    async list(o) {
      const p = (o && o.prefix) || '';
      return { keys: [...m.keys()].filter((x) => x.startsWith(p)).map((name) => ({ name })), list_complete: true };
    },
  };
}
const JRes = (o) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } });

/* ══════════════════════════════════════════════════════════════════════════════
   A. 서버 — SWR 장중 수명 · 미스 응답 헤더
   ══════════════════════════════════════════════════════════════════════════════ */
const modA = await import(WORKER_URL + '?a=' + Date.now());
const TA = modA.__kvtest;
ok('A1 SWR_CFG.popular.liveFresh ≤ 10초', TA.SWR_CFG.popular.liveFresh > 0 && TA.SWR_CFG.popular.liveFresh <= 10e3,
  `liveFresh=${TA.SWR_CFG.popular.liveFresh}ms (기존 fresh=${TA.SWR_CFG.popular.fresh}ms)`);
ok('A2 SWR_CFG.quote.liveFresh ≤ 3초', TA.SWR_CFG.quote.liveFresh > 0 && TA.SWR_CFG.quote.liveFresh <= 3e3,
  `liveFresh=${TA.SWR_CFG.quote.liveFresh}ms`);
ok('A3 SWR_CFG.askprice.liveFresh ≤ 2초', TA.SWR_CFG.askprice.liveFresh > 0 && TA.SWR_CFG.askprice.liveFresh <= 2e3,
  `liveFresh=${TA.SWR_CFG.askprice.liveFresh}ms`);
{ const body = WORKER_SRC.slice(WORKER_SRC.indexOf('async function swrRoute('), WORKER_SRC.indexOf('function govKV('));
  ok('A3b SWR 응답 본문은 한 번만 읽는다(clone().json() 미사용 — Workers 500 예방)', /await r\.text\(\)/.test(body) && !/\.clone\(\)\.json\(\)/.test(body)); }

async function swrCall(mod, route, search, t, build) {
  const pending = [];
  const ctx = { env: {}, waitUntil(p) { pending.push(p); } };
  return await withNow(t, async () => {
    const r = await mod.__kvtest.swrRoute(ctx, route, new Request('https://live-stock.test/api/' + route + search), build);
    const body = await r.json().catch(() => null);
    await Promise.all(pending);
    return { status: r.status, cache: r.headers.get('x-cache'), cc: r.headers.get('cache-control'), body };
  });
}

{
  const buildLog = { popular: 0, quote: 0 };
  const mk = (k, t) => async () => { buildLog[k]++; return new Response(JSON.stringify({ ok: true, k, t })); };
  /* 장중 09:30 — popular: miss(무캐시) → 4초 뒤 fresh → 6초 뒤 stale(뒤에서 1회 갱신) */
  const r1 = await swrCall(modA, 'popular', '?type=aa', LIVE_NOW, mk('popular', LIVE_NOW));
  ok('A4 popular 장중 첫 요청 = miss + no-store', r1.cache === 'miss' && r1.cc === 'no-store', `x-cache=${r1.cache} cc=${r1.cc}`);
  ok('A5 popular 장중 첫 요청은 1회 계산', buildLog.popular === 1);
  const r2 = await swrCall(modA, 'popular', '?type=aa', LIVE_NOW + 4000, mk('popular', LIVE_NOW + 4000));
  ok('A6 popular 4초 뒤(5초 이내) = fresh, 재계산 없음', r2.cache === 'fresh' && buildLog.popular === 1, `x-cache=${r2.cache} build=${buildLog.popular}`);
  const r3 = await swrCall(modA, 'popular', '?type=aa', LIVE_NOW + 6000, mk('popular', LIVE_NOW + 6000));
  ok('A7 popular 6초 뒤 = stale(묵은 값 즉시) + 뒤에서 재계산', r3.cache === 'stale' && buildLog.popular === 2, `x-cache=${r3.cache} build=${buildLog.popular}`);
  const r3b = await swrCall(modA, 'popular', '?type=aa', LIVE_NOW + 6500, mk('popular', LIVE_NOW + 6500));
  ok('A8 popular 갱신 뒤에는 새 값(fresh)', r3b.cache === 'fresh' && r3b.body && r3b.body.t === LIVE_NOW + 6000, `x-cache=${r3b.cache}`);

  /* quote 장중 2초 */
  const q1 = await swrCall(modA, 'quote', '?codes=005930', LIVE_NOW, mk('quote', LIVE_NOW));
  ok('A9 quote 장중 miss 응답도 no-store', q1.cache === 'miss' && q1.cc === 'no-store', `x-cache=${q1.cache} cc=${q1.cc}`);
  const q2 = await swrCall(modA, 'quote', '?codes=005930', LIVE_NOW + 1500, mk('quote', LIVE_NOW + 1500));
  ok('A10 quote 1.5초 뒤 = fresh(재계산 없음)', q2.cache === 'fresh' && buildLog.quote === 1, `build=${buildLog.quote}`);
  const q3 = await swrCall(modA, 'quote', '?codes=005930', LIVE_NOW + 2500, mk('quote', LIVE_NOW + 2500));
  ok('A11 quote 2.5초 뒤 = stale + 재계산(장중 2초 수명)', q3.cache === 'stale' && buildLog.quote === 2, `build=${buildLog.quote}`);

  /* 장외 23:00 — popular 는 종전처럼 긴 수명(120초) */
  const beforeNight = buildLog.popular;
  await swrCall(modA, 'popular', '?type=bb', NIGHT_NOW, mk('popular', NIGHT_NOW));
  const n2 = await swrCall(modA, 'popular', '?type=bb', NIGHT_NOW + 30000, mk('popular', NIGHT_NOW + 30000));
  ok('A12 장외 popular 30초 뒤에도 fresh(긴 수명 유지)', n2.cache === 'fresh' && buildLog.popular === beforeNight + 1,
    `x-cache=${n2.cache} build=${buildLog.popular - beforeNight}`);
}

/* ══════════════════════════════════════════════════════════════════════════════
   B. 서버 — /api/popular 장중 직행 경로
   ══════════════════════════════════════════════════════════════════════════════ */
function mkStocks(market, kind) {
  const out = [];
  const base = market === 'KOSPI' ? 0 : 500;
  for (let i = 0; i < 100; i++) {
    const n = base + i;
    const code = String(100000 + n).padStart(6, '0');
    const price = 10000 + (n % 50) * 100;
    let rate, vol;
    if (kind === 'up') { rate = 30 - i * 0.2; vol = 100000 + i * 10; }
    else if (kind === 'down') { rate = -(30 - i * 0.2); vol = 100000 + i * 10; }
    else { rate = ((n % 21) - 10) * 0.5; vol = 5000 + ((n * 37) % 900); }
    const value = (kind === 'value') ? (n === 3 ? 900000 : 5000 + ((n * 53) % 300)) : undefined;
    out.push({
      itemCode: code, stockName: (market === 'KOSPI' ? '코스피종목' : '코스닥종목') + n,
      closePrice: String(price), fluctuationsRatio: String(rate),
      accumulatedTradingVolume: String(vol),
      accumulatedTradingValue: String(value != null ? value : (500 + ((n * 17) % 400))),
    });
  }
  return out;
}
{
  const modB = await import(WORKER_URL + '?b=' + Date.now());
  const WB = modB.default;
  const kv = countingKV();
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const s = String(u);
    calls.push(s);
    if (s.includes('/api/stocks/marketValue/KOSPI')) return JRes({ stocks: mkStocks('KOSPI', 'value') });
    if (s.includes('/api/stocks/marketValue/KOSDAQ')) return JRes({ stocks: mkStocks('KOSDAQ', 'value') });
    if (s.includes('/api/stocks/up/KOSPI')) return JRes({ stocks: mkStocks('KOSPI', 'up') });
    if (s.includes('/api/stocks/up/KOSDAQ')) return JRes({ stocks: mkStocks('KOSDAQ', 'up') });
    if (s.includes('/api/stocks/down/KOSPI')) return JRes({ stocks: mkStocks('KOSPI', 'down') });
    if (s.includes('/api/stocks/down/KOSDAQ')) return JRes({ stocks: mkStocks('KOSDAQ', 'down') });
    return JRes({});
  };
  const env = { APP_KV: kv, ASSETS: { fetch: async () => new Response('nf', { status: 404 }) } };
  const call = async (url, t) => {
    return await withNow(t, async () => {
      const r = await WB.fetch(new Request('https://live-stock.local' + url), env, { waitUntil() {} });
      let j = null; try { j = await r.json(); } catch (e) {}
      return { r, j };
    });
  };
  const sa = await call('/api/popular?type=search&fresh=1', LIVE_NOW);
  const listA = (sa.j && sa.j.items) || [];
  const sortedOK = listA.length > 1 && listA.every((x, i) => i === 0 || (Number(listA[i - 1].value) || 0) >= (Number(x.value) || 0));
  ok('B1 거래대금(장중) = json-live 직행 · KV 없음', sa.j && sa.j.src === 'json-live' && listA.length >= 40, `src=${sa.j && sa.j.src} n=${listA.length}`);
  ok('B2 거래대금 순 정렬(value 내림차순) · value 필드 포함', sortedOK && listA.every((x) => x.value != null),
    `1위=${listA[0] && listA[0].code}(${listA[0] && listA[0].value}) / 2위=${listA[1] && listA[1].value}`);
  ok('B3 거래대금 최우선 종목 = 거래대금 최대 종목', listA[0] && listA[0].code === '100003', `1위=${listA[0] && listA[0].code}`);
  ok('B4 시가총액 상위 4쪽×2시장만 요청(8회)', calls.length === 8, `fetch ${calls.length}회`);
  const sa2 = await call('/api/popular?type=search&fresh=1', LIVE_NOW + 3000);
  ok('B5 8초 메모리 캐시 — 3초 뒤 재요청은 원천 호출 없음', calls.length === 8 && sa2.j && /mem:/.test(String(sa2.j.diag && sa2.j.diag[0])),
    `fetch ${calls.length}회 diag=${sa2.j && sa2.j.diag && sa2.j.diag[0]}`);
  const sa3 = await call('/api/popular?type=search&fresh=1', LIVE_NOW + 9000);
  ok('B6 8초 지나면 다시 받아 온다', calls.length === 16 && sa3.j && sa3.j.src === 'json-live', `fetch ${calls.length}회`);

  const beforeRise = calls.length;
  const sr = await call('/api/popular?type=rise&fresh=1', LIVE_NOW + 10000);
  const rise = (sr.j && sr.j.items) || [];
  const riseSorted = rise.length > 1 && rise.every((x, i) => i === 0 || Number(rise[i - 1].rate) >= Number(x.rate));
  ok('B7 상승률(장중) = json-live · 등락률 내림차순', sr.j && sr.j.src === 'json-live' && riseSorted && rise[0].rate > 29, `1위 rate=${rise[0] && rise[0].rate}`);
  ok('B8 상승률 원천 4회(up×KOSPI/KOSDAQ 2쪽)', calls.length - beforeRise === 4, `fetch ${calls.length - beforeRise}회`);
  const beforeFall = calls.length;
  const sf = await call('/api/popular?type=fall&fresh=1', LIVE_NOW + 12000);
  const fall = (sf.j && sf.j.items) || [];
  const fallSorted = fall.length > 1 && fall.every((x, i) => i === 0 || Number(fall[i - 1].rate) <= Number(x.rate));
  ok('B9 하락률(장중) = json-live · 등락률 오름차순', sf.j && sf.j.src === 'json-live' && fallSorted && fall[0].rate < -29, `1위 rate=${fall[0] && fall[0].rate}`);
  ok('B10 하락률 원천 4회(down×2쪽)', calls.length - beforeFall === 4, `fetch ${calls.length - beforeFall}회`);
  const cachePuts = kv.__puts.filter((k) => !modB.__kvtest.kvEssential(k));
  ok('B11 장중 순위 경로 — 캐시성 KV 쓰기 0회', cachePuts.length === 0, cachePuts.join(',') || '없음');
  globalThis.fetch = realFetch;
}

/* ══════════════════════════════════════════════════════════════════════════════
   C. 클라이언트 — 순위 재정렬 계획 (rankDiffPlan · viewSortedRank)
   ══════════════════════════════════════════════════════════════════════════════ */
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
{
  const ctx = vm.createContext({ byCode: {}, dispQuote: () => null });
  vm.runInContext(
    [grab(APPJS, 'rankRateNum'), grab(APPJS, 'liveRateOf'), grab(APPJS, 'viewSortedRank'), grab(APPJS, 'rankDiffPlan')].join('\n'),
    ctx
  );
  const prev = ['A', 'B', 'C'];
  const items = [
    { code: 'A', name: '에이', rate: 1.0 },
    { code: 'B', name: '비', rate: 12.0 },   /* 순위 상승 */
    { code: 'D', name: '디', rate: 5.0 },    /* 신규 진입 */
    { code: 'E', name: '이', rate: -3.0 },   /* 신규 진입 */
  ];
  const plan = ctx.rankDiffPlan(prev, items, '상승률');
  ok('C1 상승률 탭 — 등락률 내림차순 재정렬', plan.order.join(',') === 'B,D,A,E', plan.order.join(','));
  ok('C2 새로 들어온 종목 = D·E', plan.added.sort().join(',') === 'D,E', plan.added.join(','));
  ok('C3 빠진 종목 = C', plan.removed.join(',') === 'C', plan.removed.join(','));
  ok('C4 순위 역전 — B 상승(+1) · A 하락(-2)', plan.moved.B === 1 && plan.moved.A === -2, JSON.stringify(plan.moved));
  ok('C5 변동 있음 플래그', plan.changed === true);

  const same = ctx.rankDiffPlan(plan.order, items, '상승률');
  ok('C6 같은 목록이면 changed=false(불필요한 갱신 없음)', same.changed === false && same.order.join(',') === plan.order.join(','));

  const valItems = [
    { code: 'X', value: 100 }, { code: 'Y', value: 900 }, { code: 'Z', value: 500 },
  ];
  const planV = ctx.rankDiffPlan(['X', 'Z'], valItems, '거래대금');
  ok('C7 거래대금 탭 — value 내림차순(Y,Z,X)·신규 Y', planV.order.join(',') === 'Y,Z,X' && planV.added.join(',') === 'Y', planV.order.join(','));

  const downItems = [{ code: 'P', rate: -1 }, { code: 'Q', rate: -9 }, { code: 'R', rate: 2 }];
  const planD = ctx.rankDiffPlan(['P', 'Q'], downItems, '하락률');
  ok('C8 하락률 탭 — 등락률 오름차순(Q,P,R)', planD.order.join(',') === 'Q,P,R', planD.order.join(','));
}

/* ══════════════════════════════════════════════════════════════════════════════
   D. 클라이언트 — 검색 자동 갱신 주기와 소스 연결
   ══════════════════════════════════════════════════════════════════════════════ */
{
  const ctxLive = vm.createContext({ krPriceLive: () => true, krxRegularOpen: () => true });
  vm.runInContext(grab(APPJS, 'searchRankAutoIv'), ctxLive);
  const ctxIdle = vm.createContext({ krPriceLive: () => false, krxRegularOpen: () => false });
  vm.runInContext(grab(APPJS, 'searchRankAutoIv'), ctxIdle);
  ok('D1 검색 순위 자동 갱신 주기 — 장중 8초', ctxLive.searchRankAutoIv() === 8000, String(ctxLive.searchRankAutoIv()));
  ok('D2 장외에는 90초로 완화', ctxIdle.searchRankAutoIv() === 90000, String(ctxIdle.searchRankAutoIv()));

  ok('D3 자동 갱신 틱이 rankFetch 를 다시 부른다', /async function searchAutoTick[\s\S]*?await rankFetch\(tab\)/.test(APPJS));
  ok('D4 탭이 숨겨지면 자동 갱신 중지(hidden 검사)', /async function searchAutoTick[\s\S]*?document\.hidden\)return/.test(APPJS));
  ok('D5 visibilitychange — 숨김 시 중지 · 복귀 시 즉시 갱신', /visibilitychange[\s\S]{0,160}searchAutoStop\(\)[\s\S]{0,120}searchAutoKick\(true\)/.test(APPJS));
  ok('D6 검색 화면 진입 시 즉시 kick · 이탈 시 중지', /searchAutoKick\(true\)/.test(APPJS) && /if\(name!=='search'\)\{[^\n]*searchAutoStop\(\)/.test(APPJS));
  ok('D7 검색어 입력 중에는 순위 자동 갱신을 멈춘다', /function srchRenderSoon[\s\S]{0,260}searchAutoStop\(\)/.test(APPJS));
  ok('D8 랭크 갱신이 통째 재렌더 대신 rankReconcile 을 먼저 시도', /rankReconcile\(box,tab,items\)/.test(APPJS) && /function rankReconcile\(/.test(APPJS));
  ok('D9 새 종목 하이라이트 · 순위 변동 배지(고침) 클래스', /row\.classList\.add\('sr-new'\)/.test(APPJS) && /rk-d/.test(APPJS) && /rank-upd/.test(APPJS));
  ok('D9b 순위에서 빠진 종목의 행은 DOM 에서 제거', /const keep=new Set\(plan\.order\)[\s\S]{0,140}el\.remove\(\)/.test(APPJS));
  ok('D10 장중 시세 기본 간격 2초 · 지수 4초', /q:\[2000,4000,8000,60000\],m:\[4000,8000,20000,120000\]/.test(APPJS));
  ok('D11 해외(v17.8.59) 4초 하한 유지', /Math\.max\(4000,base\)/.test(APPJS));
}

/* ══════════════════════════════════════════════════════════════════════════════
   E. 클라이언트 — feed.js LiveFeed (실제 클래스 · 실제 타이머)
   ══════════════════════════════════════════════════════════════════════════════ */
{
  const { LiveFeed } = await import('file://' + FEEDJS + '?e=' + Date.now());
  const visHandlers = [];
  globalThis.document = {
    hidden: false,
    addEventListener(t, cb) { if (t === 'visibilitychange') visHandlers.push(cb); },
  };
  const fireVis = () => visHandlers.forEach((cb) => cb());
  let price = 70000, calls = [], failMode = false;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u, opts) => {
    calls.push({ t: Date.now(), u: String(u), cache: opts && opts.cache });
    if (failMode) throw new Error('net down');
    price += 100;
    return { json: async () => ({ ok: true, quotes: [{ code: '005930', price, marketStatus: 'OPEN' }] }) };
  };
  const f = new LiveFeed(['005930'], { getInterval: () => 1000, active: () => true });
  let quotes = 0;
  f.on('quote', (q) => { quotes++; });
  f.on('snapshot', (q) => { quotes++; });
  f.start();
  await sleep(2250);
  const n1 = calls.length;
  ok('E1 첫 틱 즉시 + 동적 주기(1초)로 반복 요청', n1 >= 3, `${n1}회 / 2250ms`);
  ok('E2 요청은 cache:no-store · /api/quote', calls[0] && calls[0].cache === 'no-store' && /\/api\/quote\?codes=005930/.test(calls[0].u), JSON.stringify(calls[0]));
  ok('E3 시세 이벤트가 quote 로 전달된다', quotes >= 1, `quotes=${quotes}`);

  /* 탭 숨김 → 폴링 중지 */
  globalThis.document.hidden = true;
  fireVis();
  await sleep(40);
  const nH = calls.length;
  await sleep(1250);
  ok('E4 탭이 숨겨지면 폴링 중지(요청 0회 추가)', calls.length === nH, `추가 ${calls.length - nH}회`);

  /* 탭 복귀 → 즉시 갱신 */
  globalThis.document.hidden = false;
  const tResume = Date.now();
  fireVis();
  await sleep(45);
  const resumed = calls.length - nH;
  ok('E5 탭 복귀 시 즉시 1회 갱신(주기 1초를 기다리지 않음)', resumed >= 1 && (calls[nH].t - tResume) < 45,
    `${calls[nH] ? calls[nH].t - tResume : '—'}ms 뒤`);
  await sleep(120);

  /* 실패 시 자동 완화 — 간격이 점점 늘어난다 */
  f.stop();
  failMode = true;
  calls = [];
  const f2 = new LiveFeed(['005930'], { getInterval: () => 1000, active: () => true });
  f2.start();
  await sleep(5600);
  f2.stop();
  const gaps = calls.slice(1).map((c, i) => c.t - calls[i].t);
  ok('E6 실패가 이어지면 주기가 단계적으로 완화된다', gaps.length >= 2 && gaps[1] > gaps[0],
    `간격 ${gaps.slice(0, 4).join(' → ')}ms`);
  ok('E7 완화 상한 8초 이하', gaps.every((g) => g <= 8300), gaps.join(','));
  globalThis.fetch = realFetch;
  delete globalThis.document;
}

console.log('\n' + (fail ? 'FAIL' : 'OK') + ' — ' + pass + '/' + (pass + fail) + ' 항목 통과');
process.exitCode = fail ? 1 : 0;
