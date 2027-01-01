#!/usr/bin/env node
/* ══════════════════════════════════════════════════════════════════════════════
   perf-bench.mjs — 터치·검색 전환·사이드바(드로어) 개폐 반응시간 실측 벤치
   ──────────────────────────────────────────────────────────────────────────────
   사용법: node tests/perf-bench.mjs <rootDir> <label> [outJson]
     · rootDir 의 정적 파일을 로컬 서버(8489)로 서빙하고 API 는 mock 으로 응답
     · 모바일 390×844 · CPU 4x 스로틀(CDP Emulation.setCPUThrottlingRate=4)
     · 측정: ①Event Timing(click → next paint, duration)
             ②Long Task 수/합계(ms)
             ③CDP Performance metrics 차분(Script/Layout/StyleRecalc ms, 횟수)
             ④settle(행동 완료까지 경과 ms)
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] || '.');
const LABEL = process.argv[3] || 'run';
const OUTJSON = process.argv[4] || '';
const PORT = 8489;
const REPS = Number(process.env.BENCH_REPS || 3);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

/* ── mock 데이터: 국내 120종목(검색·순위용) ──────────────────────────────── */
const NAMES = ['삼성전자', 'SK하이닉스', 'NAVER', '현대차', '카카오', '셀트리온', 'POSCO홀딩스', '기아', '삼성SDI', 'LG화학', '현대모비스', '삼성바이오로직스', '에코프로비엠', '알테오젠', 'HLB', '펄어비스', '삼성물산', '삼성생명', '삼성화재', '삼성전기', 'LG에너지솔루션', 'LG전자', 'SK', 'SK이노베이션', 'SK텔레콤', 'KT', 'LG유플러스', '한국전력', '한화에어로스페이스', '두산에너빌리티', 'HD현대중공업', 'HD한국조선해양', '크래프톤', '엔씨소프트', '넷마블', '하이브', 'SM', '와이지엔터테인먼트', 'JYP Ent.', '신한지주', 'KB금융', '하나금융지주', '우리금융지주', '메리츠금융지주', '카카오뱅크', '카카오페이', '삼성에스디에스', '삼성전자우', '현대건설', '대우건설', 'GS건설', 'DL이앤씨'];
const STOCKS = [];
for (let i = 0; i < 120; i++) {
  const name = i < NAMES.length ? NAMES[i] : `${NAMES[i % NAMES.length]}${Math.floor(i / NAMES.length) + 1}호`;
  const code = String(100000 + i * 37 % 899999).padStart(6, '0').slice(0, 6);
  const px = 10000 + ((i * 7919) % 400) * 1000;
  const prev = Math.round(px * (1 + (((i % 7) - 3) * 0.004)));
  STOCKS.push([code, name, px, prev, i % 4 === 0 ? 'KOSDAQ' : 'KOSPI']);
}
const NAME = Object.fromEntries(STOCKS.map(s => [s[0], s[1]]));
const QUOTES = {};
STOCKS.forEach(([code, name, px, prev, mkt], i) => {
  QUOTES[code] = { code, name, price: px, prevClose: prev, open: Math.round(prev * 1.002), high: Math.round(Math.max(px, prev) * 1.012), low: Math.round(Math.min(px, prev) * 0.992), volume: 920000 + i * 1331, value: px * (300 + i * 41) * 100, market: mkt };
});
const HOLD = [
  { code: STOCKS[0][0], qty: 120, avg: 172000, plan: { stop: 165000, target: 205000, horizon: 'swing' } },
  { code: STOCKS[1][0], qty: 8, avg: 1015000, plan: { stop: 950000, target: 1300000, horizon: 'swing' } },
];
const USER = {
  name: '한연우', email: 'jinnytcrew@gmail.com', cash: 8420000, usdCash: 3250.5, usdSettling: [], watchlist: [STOCKS[0][0], STOCKS[1][0], STOCKS[2][0]],
  acctType: 'general', acctActive: 'a1', acctList: [{ id: 'a1', type: 'general', name: '일반' }],
  acctBooks: { a1: { cash: 8420000, usdCash: 3250.5, usdSettling: [], holdings: HOLD, tradeLog: [] } },
  holdings: HOLD, tradeLog: [], bookOrders: [], sendLog: [],
  watchFolders: [{ id: 'f1', name: '관심', codes: [STOCKS[0][0]] }],
  equityHist: Array.from({ length: 20 }, (_, i) => ({ d: '2026-12-' + String(i + 1).padStart(2, '0'), v: 24000000 + i * 180000 })),
};
const histSeries = (base, n = 30, amp = 0.004) => Array.from({ length: n }, (_, i) => Math.round(base * (1 + Math.sin(i / 4) * amp + (i - n / 2) * 0.0004) * 100) / 100);
const INDICES = [
  { key: 'KOSPI', name: '코스피', price: 2685.42, change: 16.55, rate: 0.62, tag: '국내', history: histSeries(2650, 30) },
  { key: 'KOSDAQ', name: '코스닥', price: 872.15, change: -3.58, rate: -0.41, tag: '국내', history: histSeries(880, 30) },
  { key: 'NASDAQ', name: '나스닥', price: 20145.3, change: 219.2, rate: 1.10, tag: '해외', history: histSeries(19800, 30) },
];
const rankItems = (kind) => STOCKS.map(([code, name, px, prev, mkt], i) => {
  let rate = kind === 'rise' ? 29.8 - i * 0.24 : kind === 'fall' ? -(29.4 - i * 0.24) : ((i % 37) - 18) * 0.42;
  const p = Math.round(prev * (1 + rate / 100));
  return { code, name, price: p, rate: +rate.toFixed(2), vol: 120000 + (i * 7331) % 90000, value: Math.round(px * (300 + i * 41) / 100) * 100, market: mkt };
});
function candles(n, base) {
  const out = []; let px = base || 170000;
  for (let i = 0; i < n; i++) { const d = new Date(Date.now() - (n - i) * 86400000); px = Math.round(px * (1 + Math.sin(i / 6) * 0.011 + 0.0009)); out.push({ d: d.toISOString().slice(0, 10), t: d.getTime(), o: px - 400, h: px + 900, l: px - 1100, c: px, v: 300000 + (i % 9) * 40000 }); }
  return out;
}
const NEWS = [['한국경제', '코스피, 외국인·기관 쌍끌이 매수에 2,680선 회복… 반도체 강세', 12], ['연합뉴스', '삼성전자, 4분기 HBM 출하 확대 전망… 증권사 목표주가 상향', 28], ['매일경제', '美 나스닥 사상 최고치 경신… AI 관련주 일제히 강세', 44]];
const newsItems = (top) => NEWS.slice(0, top || 3).map(([press, t, m], i) => ({ press, t, url: 'https://example.com/news/' + i, time: Date.now() - m * 60000 }));
const THEMES = [{ name: '반도체', rate: 2.84, up: 38, down: 9, leaders: [{ code: STOCKS[0][0], name: STOCKS[0][1] }], no: 1 }, { name: '2차전지', rate: 1.62, up: 24, down: 12, leaders: [{ code: STOCKS[8][0], name: STOCKS[8][1] }], no: 2 }];
const APP_VER = (fs.readFileSync(path.join(ROOT, 'version-info.js'), 'utf8').match(/version:\s*'([^']+)'/) || [])[1] || '18.0.2';

function apiBody(url) {
  const u = new URL(url, 'http://x');
  const p = u.pathname.replace(/^\/api\//, '');
  const q = u.searchParams;
  if (p === 'maintenance') return { ok: true, enabled: false, ver: APP_VER };
  if (p === 'market') return { ok: true, indices: INDICES, crypto: [], fx: [] };
  if (p === 'invtrend') return { ok: true, src: 'm.stock', at: '2027-01-01 13:40 KST', kospi: { date: '26.12.30', 개인: 11500, 외국인: -2408, 기관: -9307 }, kosdaq: { date: '26.12.30', 개인: -3047, 외국인: 695, 기관: 2137 } };
  if (p === 'fx') return { ok: true, open: true, at: Date.now(), fx: [{ key: 'USD', price: 1472.5, change: 3.2, rate: 0.22, history: histSeries(1470, 30) }] };
  if (p === 'fxall') return { ok: true, rates: { KRW: 1472.5, USD: 1, JPY: 0.00642 } };
  if (p === 'popular') return { ok: true, type: q.get('type'), items: rankItems(q.get('type')) };
  if (p === 'quote' || p === 'nxtquote') { const codes = String(q.get('codes') || '').split(',').filter(Boolean); return { ok: true, quotes: codes.map(c => QUOTES[c]).filter(Boolean) }; }
  if (p === 'chart') { const code = q.get('code'); const base = (QUOTES[code] && QUOTES[code].price) || 170000; if (q.get('tf') === 'MIN' || q.get('m')) return { ok: true, candles: candles(120, base).map((c, i) => ({ ...c, d: new Date(Date.now() - (120 - i) * 60000).toISOString() })) }; return { ok: true, candles: candles(260, base * 0.9) }; }
  if (p === 'askprice') { const qq = QUOTES[q.get('code') || STOCKS[0][0]] || QUOTES[STOCKS[0][0]]; const sell = [], buy = []; for (let i = 0; i < 10; i++) { sell.push({ p: qq.price + 100 * (10 - i), q: 1200 + i * 640, r: 30 + i * 6 }); buy.push({ p: qq.price - 100 * (i + 1), q: 900 + i * 560, r: 24 + i * 5 }); } return { ok: true, code: qq.code, prevClose: qq.prevClose, totalSell: 44000, totalBuy: 38000, sell, buy, bestAsk: sell[9].p, bestBid: buy[0].p, spread: 100, levels: 10, at: Date.now() }; }
  if (p === 'news') return { ok: true, titles: NEWS.map(x => x[1]), items: newsItems(3) };
  if (p === 'investors') return { ok: true, investors: { foreign: 182000000000, inst: 94000000000, personal: -276000000000 }, kospi: { foreign: 1, inst: 2, personal: 3 }, kosdaq: { foreign: 1, inst: 2, personal: 3 } };
  if (p === 'themes') return { ok: true, items: THEMES };
  if (p === 'calendar') return { ok: true, events: [] };
  if (p === 'ipo') return { ok: true, items: [] };
  if (p === 'etflist') return { ok: true, items: [] };
  if (p === 'usrank' || p === 'uspopular') return { ok: true, items: [] };
  if (p === 'usall') return { ok: true, items: [] };
  if (p === 'usquote') return { ok: true, codes: {}, fx: 1472.5 };
  if (p === 'uscandle') return { ok: true, candles: [] };
  if (p === 'ussearch') return { ok: true, items: [] };
  if (p === 'usinfo') return { ok: true };
  if (p === 'meta') return { ok: true, items: [] };
  if (p === 'stocklist') { const pg = Number(q.get('page') || 1); const mk = q.get('market'); const items = pg === 1 ? STOCKS.filter(s => s[4] === mk).map(([code, name, px, prev]) => ({ code, name, market: mk, price: px, prevClose: prev })) : []; return { ok: true, n: items.length ? 1 : 0, items }; }
  if (p === 'search') { const kw = String(q.get('q') || ''); return { ok: true, items: STOCKS.filter(s => s[1].includes(kw)).slice(0, 8).map(([code, name, px, prev, mkt]) => ({ code, name, market: mkt, price: px })) }; }
  if (p === 'picks') return { ok: true, items: rankItems('rise').slice(0, 6) };
  if (p === 'banner') return { ok: true, items: [] };
  if (p === 'push') return { ok: true };
  if (p === 'coupon') return { ok: true, items: [] };
  if (p === 'accounts') return { ok: true, stored: 'kept', rv: 0, user: USER };
  if (p === 'version') return { ok: true, version: APP_VER, notes: [], releasedAt: '2026-12-31 19:00' };
  if (p === 'clan' || p === 'friends' || p === 'ai-trade') return { ok: true, items: [] };
  if (p === 'fundamentals') return { ok: true, summary: { code: q.get('code') }, per: 12.4, pbr: 1.3, eps: 14200, bps: 138000, div: 2.1, cap: 109000000000000, high52: 192000, low52: 141000 };
  if (p === 'nxtlist') return { ok: true, list: STOCKS.slice(0, 60).map(s => s[0]), asOf: '2026-12-31' };
  if (p === 'nxtrefresh') return { ok: true };
  return { ok: true, items: [], datas: [], candles: [], list: [] };
}

const flatMetrics = (o) => Object.fromEntries(o.metrics.map(m => [m.name, m.value]));
const DIFF_KEYS = ['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration', 'LayoutCount', 'RecalcStyleCount', 'Layout()'];

const PERF_INIT = () => {
  window.__lt = []; window.__ev = [];
  try {
    new PerformanceObserver((l) => { l.getEntries().forEach(e => window.__lt.push({ startTime: e.startTime, duration: e.duration })); }).observe({ type: 'longtask', buffered: true });
  } catch (e) { }
  try {
    new PerformanceObserver((l) => { l.getEntries().forEach(e => window.__ev.push({ name: e.name, startTime: e.startTime, duration: e.duration, processingStart: e.processingStart, processingEnd: e.processingEnd, interactionId: e.interactionId || 0 })); }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  } catch (e) { }
  window.__raf2 = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(performance.now()))));
  window.__mark = () => { window.__m = { t0: performance.now(), lti: window.__lt.length, evi: window.__ev.length }; };
  window.__collect = () => {
    const m = window.__m; const t1 = performance.now();
    const lt = window.__lt.slice(m.lti).filter(e => e.startTime >= m.t0 - 2 && e.startTime <= t1 + 2);
    const ev = window.__ev.slice(m.evi).filter(e => e.startTime >= m.t0 - 2);
    return { settle: +(t1 - m.t0).toFixed(1), ltCount: lt.length, ltMs: +lt.reduce((a, e) => a + e.duration, 0).toFixed(1), ev: ev.map(e => ({ n: e.name, d: +e.duration.toFixed(1), pp: +(e.processingStart - m.t0).toFixed(1), pe: +(e.processingEnd - m.t0).toFixed(1) })) };
  };
};

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch({ args: ['--enable-gpu-rasterization'] });
  const errors = [];
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push('[pageerror] ' + String(e.message || e).slice(0, 160)));
  pg.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!/Failed to load resource|net::ERR|401|404/.test(t)) errors.push('[console] ' + t.slice(0, 160)); } });
  await pg.route('**/*', r => {
    const u = r.request().url();
    if (/\/api\//.test(u)) return r.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: JSON.stringify(apiBody(u)) });
    if (/^https?:\/\/(?!127\.0\.0\.1)/.test(u)) return r.abort();
    return r.continue();
  });
  await pg.addInitScript(([user]) => {
    localStorage.setItem('session', JSON.stringify('tester'));
    localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '한연우', email: 'jinnytcrew@gmail.com' } }));
    localStorage.setItem('user:tester', JSON.stringify(user));
    localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: false, theme: 'light' }));
    localStorage.setItem('permOnboard1', '1');
    try { sessionStorage.setItem('permBanHide', '1'); sessionStorage.setItem('updGateSkip', '1'); } catch (e) { }
  }, [USER]);
  await pg.addInitScript(PERF_INIT);

  const cdp = await ctx.newCDPSession(pg);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }).catch(() => { });

  await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pg.waitForFunction(() => !!(window.__diag && window.__diag.showView), null, { timeout: 30000 }).catch(() => { });
  await pg.waitForTimeout(2500);
  await pg.evaluate(() => {
    try {
      document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; o.style.display = ''; });
      const ug = document.getElementById('updGate'); if (ug) ug.style.display = 'none';
      document.querySelectorAll('#permGate,#permBanner,#updGate').forEach(o => o.remove());
      const tw = document.getElementById('toastWrap'); if (tw) tw.innerHTML = '';
      const bg = document.getElementById('bootGate'); if (bg) bg.style.display = 'none';
      document.body.classList.remove('locked', 'booting', 'needs-auth');
    } catch (e) { }
  });
  await pg.waitForTimeout(600);

  const M = async () => flatMetrics(await cdp.send('Performance.getMetrics'));
  const tap = async (sel) => {
    const el = await pg.$(sel); if (!el) throw new Error('no el ' + sel);
    await el.scrollIntoViewIfNeeded().catch(() => { });
    const b = await el.boundingBox(); if (!b) throw new Error('no box ' + sel);
    await pg.touchscreen.tap(Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2));
  };
  const raf2 = () => pg.evaluate(() => window.__raf2());
  const results = {};
  const step = async (name, fn, opts = {}) => {
    try {
      await pg.evaluate(() => window.__mark());
      const m0 = await M();
      await fn();
      if (opts.after) await opts.after();
      await raf2();
      if (opts.wait) await pg.waitForTimeout(opts.wait);
      const c = await pg.evaluate(() => window.__collect());
      const m1 = await M();
      const d = {};
      DIFF_KEYS.forEach(k => { if (m0[k] != null && m1[k] != null) d[k] = +((m1[k] - m0[k]) * (k.endsWith('Duration') || k.endsWith(')') ? 1000 : 1)).toFixed(1); });
      const evClick = c.ev.filter(e => e.n === 'click' || e.n === 'pointerup' || e.n === 'touchend' || e.n === 'input').sort((a, b) => b.d - a.d)[0] || null;
      const r = { settle: c.settle, evDur: evClick ? evClick.d : null, evName: evClick ? evClick.n : '', evProc: evClick ? +(evClick.pe - evClick.pp).toFixed(1) : null, ltCount: c.ltCount, ltMs: c.ltMs, scriptMs: d.ScriptDuration || 0, layoutMs: d.LayoutDuration || 0, styleMs: d.RecalcStyleDuration || 0, taskMs: d.TaskDuration || 0, layouts: d.LayoutCount || 0, styles: d.RecalcStyleCount || 0 };
      (results[name] = results[name] || []).push(r);
    } catch (e) { (results[name] = results[name] || []).push({ err: String(e).slice(0, 120) }); }
  };

  const openMenu = async () => { await tap('#mobileMenuToggle'); await pg.waitForFunction(() => document.getElementById('mainNav').classList.contains('open')); };
  /* 닫기: 드로어 위(스크림)를 탭 — One UI 바텀시트의 실제 닫기 동작. (토글 버튼은 열린 드로어에 가려진다) */
  const closeMenu = async () => { await pg.touchscreen.tap(195, 80); await pg.waitForFunction(() => !document.getElementById('mainNav').classList.contains('open')); };
  const goHome = async () => { await pg.evaluate(() => window.__diag.showView('home')); await pg.waitForTimeout(500); };

  /* ── 워밍업(캐시·폰트·1회성 초기화 제거) ── */
  await pg.evaluate(() => window.__diag.showView('search')); await pg.waitForTimeout(1200);
  await pg.evaluate(() => window.__diag.showView('home')); await pg.waitForTimeout(800);

  for (let rep = 0; rep < REPS; rep++) {
    /* 1. 홈에서 사이드바 열기 / 닫기 */
    await goHome();
    await pg.waitForTimeout(1200);
    /* [v18.0.4] 홈 재진입 렌더 + 지수 필터 전환(해외 → 전체) */
    await step('home-render', async () => { await pg.evaluate(() => window.__diag.showView('account')); await pg.waitForTimeout(120); await pg.evaluate(() => window.__diag.showView('home')); }, { wait: 150 });
    await pg.waitForTimeout(500);
    await step('idx-filter', async () => {
      await tap('#idxChips button[data-t="해외"]');
      await pg.waitForFunction(() => document.querySelectorAll('#idxGrid .idx-card').length === 1, null, { timeout: 4000 }).catch(() => { });
      await tap('#idxChips button[data-t="전체"]');
      await pg.waitForFunction(() => document.querySelectorAll('#idxGrid .idx-card').length === 3, null, { timeout: 4000 }).catch(() => { });
    }, { wait: 150 });
    await pg.waitForTimeout(400);
    await step('menu-open(home)', openMenu);
    await pg.waitForTimeout(500);
    await step('menu-close(home)', closeMenu);
    await pg.waitForTimeout(400);

    /* 2. 탭바에서 종목검색 열기(캐시 있음 → 100행 재구축) */
    await pg.waitForTimeout(300);
    await step('search-open', () => tap('#tabbar button[data-bv="search"]'), { after: () => pg.waitForFunction(() => document.querySelectorAll('#searchResults .sr').length >= 50, null, { timeout: 8000 }) });
    await pg.waitForTimeout(700);

    /* 3. 검색어 입력('삼성') */
    await tap('#searchInput');
    await pg.waitForTimeout(250);
    await step('search-type', async () => { await pg.keyboard.type('삼성', { delay: 40 }); await pg.waitForTimeout(500); }, { after: () => pg.waitForFunction(() => { const i = document.getElementById('searchInput'); return i && i.value === '삼성' && document.querySelectorAll('#searchResults .sr, #searchResults .sx').length > 0 && document.querySelectorAll('#searchResults .sr, #searchResults .sx').length <= 40; }, null, { timeout: 6000 })   /* [v18.0.5] 검색 결과 카드 .sx 포함 */.catch(() => { }) });
    await pg.waitForTimeout(400);

    /* 4. 검색 지우기 → 순위 100행 복귀 */
    await step('search-clear', () => tap('#searchClear'), { after: () => pg.waitForFunction(() => document.querySelectorAll('#searchResults .sr').length >= 50, null, { timeout: 8000 }) });
    await pg.waitForTimeout(700);

    /* 5. 검색 목록 위에서 사이드바 열기 / 닫기 (사용자 제보 핵심) */
    await step('menu-open(search)', openMenu);
    await pg.waitForTimeout(500);
    await step('menu-close(search)', closeMenu);
    await pg.waitForTimeout(400);

    /* 6. 첫 행 탭 → 미리보기 사이드 패널 */
    await step('row-tap', () => tap('#searchResults .sr'), { after: () => pg.waitForFunction(() => { const p = document.getElementById('stockSidePanel'); return p && !p.hidden && p.classList.contains('open'); }, null, { timeout: 8000 }) });
    await pg.waitForTimeout(600);

    /* 6b. 미리보기 → 종목 상세 */
    await step('side-detail', () => tap('#stockSideDetail'), { after: () => pg.waitForFunction(() => { const d = document.getElementById('stockDetailScreen'); const v = document.getElementById('view-trade'); return d && !d.hidden && v && !v.hidden; }, null, { timeout: 8000 }) });
    await pg.waitForTimeout(900);

    /* 7. 상세 → 차트 탭 */
    await step('detail-chart-tab', () => tap('.info-tabs button[data-info="chart"]'), { wait: 150 });
    await pg.waitForTimeout(600);

    /* 8. 상세 → 매수(주문 화면) */
    /* [v18.0.8] 차트 탭은 전체화면 모드라 #dBuyEntry 가 숨는다 → 전체화면의 빠른 주문 버튼(#ctOrderBtn)으로 연다 */
    await step('order-open', () => pg.evaluate(() => { const fs = document.body.classList.contains('dt-chart-fs'); const b = document.getElementById(fs ? 'ctOrderBtn' : 'dBuyEntry'); if (b) b.click(); }), { after: () => pg.waitForFunction(() => { const d = document.getElementById('stockOrderScreen'); return d && !d.hidden; }, null, { timeout: 8000 }) });
    await pg.waitForTimeout(700);
    /* 8b. 주문 탭 전환(호가 탭) */
    await step('order-tab-sell', () => tap('#orderWorkTabs button[data-order-tab="sell"]'), { wait: 120 }).catch(() => { });
    await pg.waitForTimeout(500);
    /* 9. 주문 → 종목 상세로 돌아가 홈으로 */
    await tap('#orderBackToDetail').catch(() => { });
    await pg.waitForTimeout(400);
    await goHome();
    await pg.waitForTimeout(300);
  }

  const med = (arr) => { const a = arr.filter(x => typeof x === 'number').sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
  const summary = {};
  for (const k of Object.keys(results)) {
    const rs = results[k].filter(r => !r.err);
    if (!rs.length) { summary[k] = { err: results[k][0] && results[k][0].err }; continue; }
    summary[k] = { settle: med(rs.map(r => r.settle)), evDur: med(rs.map(r => r.evDur)), evProc: med(rs.map(r => r.evProc)), ltCount: med(rs.map(r => r.ltCount)), ltMs: med(rs.map(r => r.ltMs)), scriptMs: med(rs.map(r => r.scriptMs)), layoutMs: med(rs.map(r => r.layoutMs)), styleMs: med(rs.map(r => r.styleMs)), taskMs: med(rs.map(r => r.taskMs)), layouts: med(rs.map(r => r.layouts)), styles: med(rs.map(r => r.styles)) };
  }
  console.log('\n=== ' + LABEL + ' (' + ROOT + ') ===');
  console.log('step'.padEnd(20), 'settle'.padStart(7), 'evDur'.padStart(7), 'evProc'.padStart(7), 'LTn'.padStart(4), 'LTms'.padStart(6), 'script'.padStart(7), 'layout'.padStart(7), 'style'.padStart(6), 'task'.padStart(7), 'Lay#'.padStart(5), 'Sty#'.padStart(5));
  for (const k of Object.keys(summary)) {
    const s = summary[k];
    if (s.err) { console.log(k.padEnd(20), 'ERR ' + s.err); continue; }
    console.log(k.padEnd(20), String(s.settle).padStart(7), String(s.evDur ?? '-').padStart(7), String(s.evProc ?? '-').padStart(7), String(s.ltCount).padStart(4), String(s.ltMs).padStart(6), String(s.scriptMs).padStart(7), String(s.layoutMs).padStart(7), String(s.styleMs).padStart(6), String(s.taskMs).padStart(7), String(s.layouts).padStart(5), String(s.styles).padStart(5));
  }
  if (errors.length) console.log('errors:', errors.slice(0, 8));
  if (OUTJSON) fs.writeFileSync(OUTJSON, JSON.stringify({ label: LABEL, root: ROOT, summary, raw: results, errors }, null, 1));
  await br.close(); srv.close();
};
main().catch(e => { console.error(e); process.exit(1); });
