#!/usr/bin/env node
/* ══════════════════════════════════════════════════════════════════════════════
   mint-shots.mjs — 로컬 mock 하네스로 리뉴얼 화면을 캡처·검사한다.
   사용법: node tests/mint-shots.mjs <outDir> <mode> [prefix]
     mode: full | home | quick | maint | auth
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8487;
const OUT = process.argv[2] || '/workspace/screenshots/live-stock-mint';
const MODE = process.argv[3] || 'full';
const PREFIX = process.argv[4] || 'mint';
fs.mkdirSync(OUT, { recursive: true });

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

/* ── 종목 데이터 ─────────────────────────────────────────────── */
const STOCKS = [
  ['005930', '삼성전자', 182400, 183700, 'KOSPI'],
  ['000660', 'SK하이닉스', 1163000, 1178000, 'KOSPI'],
  ['035420', 'NAVER', 231500, 229000, 'KOSPI'],
  ['005380', '현대차', 253000, 250500, 'KOSPI'],
  ['035720', '카카오', 45250, 44800, 'KOSPI'],
  ['068270', '셀트리온', 191500, 189000, 'KOSPI'],
  ['005490', 'POSCO홀딩스', 341000, 344500, 'KOSPI'],
  ['000270', '기아', 118500, 117000, 'KOSPI'],
  ['006400', '삼성SDI', 356000, 352000, 'KOSPI'],
  ['051910', 'LG화학', 402000, 398000, 'KOSPI'],
  ['012330', '현대모비스', 246500, 244000, 'KOSPI'],
  ['207940', '삼성바이오로직스', 812000, 805000, 'KOSPI'],
  ['247540', '에코프로비엠', 168000, 172000, 'KOSDAQ'],
  ['196170', '알테오젠', 312000, 305000, 'KOSDAQ'],
  ['028300', 'HLB', 78500, 72000, 'KOSDAQ'],
  ['263750', '펄어비스', 41200, 40500, 'KOSDAQ'],
  ['122630', 'KODEX 레버리지', 54695, 55400, 'KOSPI'],
  ['069500', 'KODEX 200', 81080, 81500, 'KOSPI'],
];
const NAME = Object.fromEntries(STOCKS.map(s => [s[0], s[1]]));
const MKT = Object.fromEntries(STOCKS.map(s => [s[0], s[4]]));
const QUOTES = {};
STOCKS.forEach(([code, name, px, prev, mkt]) => {
  QUOTES[code] = { code, name, price: px, prevClose: prev, open: Math.round(prev * 1.002), high: Math.round(Math.max(px, prev) * 1.012), low: Math.round(Math.min(px, prev) * 0.992), volume: 920000 + (px % 7000) * 13, value: px * 920000, market: mkt };
});
const HOLD = [
  { code: '005930', qty: 120, avg: 172000, plan: { stop: 165000, target: 205000, horizon: 'swing', autoStop: 1, autoTake: 1, why: '장기' } },
  { code: '000660', qty: 8, avg: 1015000, plan: { stop: 950000, target: 1300000, horizon: 'swing', autoStop: 1, autoTake: 1, why: 'AI 반도체' } },
  { code: '035420', qty: 45, avg: 218000, plan: { stop: 205000, target: 260000, horizon: 'swing' } },
  { code: '068270', qty: 30, avg: 186500, plan: { stop: 175000, target: 220000, horizon: 'long' } },
];
const USER = {
  name: '한연우', email: 'jinnytcrew@gmail.com', cash: 8420000, usdCash: 3250.5, usdSettling: [], watchlist: ['005930', '000660', '035420', '247540', '196170'],
  acctType: 'general', acctActive: 'a1', acctList: [{ id: 'a1', type: 'general', name: '일반' }, { id: 'a2', type: 'isa', name: 'ISA' }],
  acctBooks: { a1: { cash: 8420000, usdCash: 3250.5, usdSettling: [], holdings: HOLD, tradeLog: [] } },
  holdings: HOLD, tradeLog: [], bookOrders: [], sendLog: [],
  watchFolders: [{ id: 'f1', name: '관심', codes: ['005930', '000660', '035420'] }, { id: 'f2', name: '반도체', codes: ['247540', '196170'] }],
  equityHist: Array.from({ length: 20 }, (_, i) => ({ d: '2026-12-' + String(i + 1).padStart(2, '0'), v: 24000000 + i * 180000 })),
};

function candles(n, base) {
  const out = []; let px = base || 170000;
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.now() - (n - i) * 86400000);
    px = Math.round(px * (1 + Math.sin(i / 6) * 0.011 + 0.0009));
    out.push({ d: d.toISOString().slice(0, 10), t: d.getTime(), o: px - 400, h: px + 900, l: px - 1100, c: px, v: 300000 + (i % 9) * 40000 });
  }
  return out;
}
const CANDLES = candles(260, 160000);
function intraday(n, base) {
  const out = []; let px = base;
  const t0 = Date.now() - n * 60000;
  for (let i = 0; i < n; i++) {
    px = Math.round(px * (1 + Math.sin(i / 9) * 0.0022));
    const dt = new Date(t0 + i * 60000);
    const ds = String(dt.getFullYear()) + String(dt.getMonth() + 1).padStart(2, '0') + String(dt.getDate()).padStart(2, '0') + String(dt.getHours()).padStart(2, '0') + String(dt.getMinutes()).padStart(2, '0');
    out.push({ d: ds, t: t0 + i * 60000, o: px - 50, h: px + 80, l: px - 70, c: px, v: 12000 + (i % 7) * 2500 });
  }
  return out;
}
const histSeries = (base, n = 30, amp = 0.004) => Array.from({ length: n }, (_, i) => Math.round(base * (1 + Math.sin(i / 4) * amp + (i - n / 2) * 0.0004) * 100) / 100);
const INDICES = [
  { key: 'KOSPI', name: '코스피', price: 2685.42, change: 16.55, rate: 0.62, tag: '국내', history: histSeries(2650, 30) },
  { key: 'KOSDAQ', name: '코스닥', price: 872.15, change: -3.58, rate: -0.41, tag: '국내', history: histSeries(880, 30) },
  { key: 'NASDAQ', name: '나스닥', price: 20145.3, change: 219.2, rate: 1.10, tag: '해외', history: histSeries(19800, 30) },
  { key: 'SP500', name: 'S&P 500', price: 6120.4, change: 31.7, rate: 0.52, tag: '해외', history: histSeries(6050, 30) },
  { key: 'DOW', name: '다우존스', price: 44210.7, change: -80.3, rate: -0.18, tag: '해외', history: histSeries(44300, 30) },
  { key: 'NIKKEI', name: '닛케이 225', price: 39420.1, change: 152.4, rate: 0.39, tag: '해외', history: histSeries(39100, 30) },
  /* [v18.0.4] 선물·지표·원자재까지 — 분류 칩 7종(스크롤·페이드)과 태그 색을 실제처럼 검증 */
  { key: 'NQF', name: '나스닥100 선물', price: 21300.5, change: 180.2, rate: 0.85, tag: '선물', history: histSeries(21100, 30) },
  { key: 'K200F', name: '코스피200 선물', price: 485.2, change: 2.15, rate: 0.45, tag: '선물', history: histSeries(483, 30) },
  { key: 'VIX', name: 'VIX 변동성', price: 14.82, change: -0.35, rate: -2.31, tag: '지표', history: histSeries(15, 30) },
  { key: 'GOLD', name: '금', price: 3452.8, change: 12.4, rate: 0.36, tag: '원자재', history: histSeries(3420, 30) },
];
const CRYPTO = [
  { key: 'BTC', name: '비트코인', price: 131420000, change: 1850000, rate: 1.43, tag: '가상자산', history: histSeries(129000000, 30) },
  { key: 'ETH', name: '이더리움', price: 4820000, change: -31000, rate: -0.64, tag: '가상자산', history: histSeries(4870000, 30) },
];
const rankItems = (kind) => STOCKS.filter(s => !/KODEX/.test(s[1])).map(([code, name, px, prev, mkt], i) => {
  let rate;
  if (kind === 'rise') rate = 29.8 - i * 1.7; else if (kind === 'fall') rate = -(29.4 - i * 1.6); else rate = ((px % 37) - 18) * 0.18;
  const p = kind === 'search' ? px : Math.round(prev * (1 + rate / 100));
  return { code, name, price: p, rate: +rate.toFixed(2), vol: 120000 + (i * 7331) % 90000, value: Math.round(px * (300 + i * 41) / 100) * 100, market: mkt };
});
const NEWS = [
  ['한국경제', '코스피, 외국인·기관 쌍끌이 매수에 2,680선 회복… 반도체 강세', 12],
  ['연합뉴스', '삼성전자, 4분기 HBM 출하 확대 전망… 증권가 목표주가 상향', 28],
  ['매일경제', '美 나스닥 사상 최고치 경신… AI 관련주 일제히 강세', 44],
  ['서울경제', '원/달러 환율 1,470원선 등락… 수출 기업 실적 기대감', 71],
  ['파이낸셜뉴스', '코스닥 바이오주 차별화… 알테오젠·HLB 거래량 급증', 95],
  ['SBS Biz', '내년 1분기 실적 시즌 앞두고 밸류업 기대 커지는 저PBR주', 130],
  ['한국경제', 'SK하이닉스 HBM4 양산 준비 순항… "고객사 인증 마무리 단계"', 165],
  ['연합뉴스', '기관, 유가증권시장서 5거래일 연속 순매수', 190],
  ['매일경제', 'IPO 시장 활기… 내년 상반기 대어 상장 줄줄이 예정', 220],
  ['서울경제', '개인 투자자, 미국 주식 직접 투자 사상 최대', 260],
];
const newsItems = (top) => NEWS.slice(0, top || 10).map(([press, t, minsAgo], i) => ({ press, t, url: 'https://example.com/news/' + i, time: Date.now() - minsAgo * 60000 }));
const THEMES = [
  { name: '반도체', rate: 2.84, up: 38, down: 9, leaders: [{ code: '005930', name: '삼성전자' }, { code: '000660', name: 'SK하이닉스' }], no: 1 },
  { name: '2차전지', rate: 1.62, up: 24, down: 12, leaders: [{ code: '006400', name: '삼성SDI' }, { code: '051910', name: 'LG화학' }], no: 2 },
  { name: '바이오', rate: 1.15, up: 31, down: 17, leaders: [{ code: '196170', name: '알테오젠' }, { code: '028300', name: 'HLB' }], no: 3 },
  { name: '인터넷', rate: 0.54, up: 12, down: 8, leaders: [{ code: '035420', name: 'NAVER' }, { code: '035720', name: '카카오' }], no: 4 },
  { name: '자동차', rate: -0.32, up: 9, down: 14, leaders: [{ code: '005380', name: '현대차' }, { code: '000270', name: '기아' }], no: 5 },
  { name: '화학', rate: -0.78, up: 5, down: 19, leaders: [{ code: '051910', name: 'LG화학' }], no: 6 },
  { name: '게임', rate: -1.24, up: 3, down: 16, leaders: [{ code: '263750', name: '펄어비스' }], no: 7 },
  { name: '은행', rate: 0.91, up: 11, down: 2, leaders: [], no: 8 },
];
const ETF_LIST = [
  { code: '069500', name: 'KODEX 200', price: 81080, rate: -0.51, aum: 91200, issuer: '삼성' },
  { code: '122630', name: 'KODEX 레버리지', price: 54695, rate: -1.25, aum: 28400, issuer: '삼성' },
  { code: '360750', name: 'TIGER 미국S&P500', price: 21350, rate: 0.72, aum: 41200, issuer: '미래에셋' },
  { code: '133690', name: 'TIGER 미국나스닥100', price: 158200, rate: 1.18, aum: 19800, issuer: '미래에셋' },
  { code: '305720', name: 'KODEX 2차전지산업', price: 12840, rate: 1.92, aum: 9800, issuer: '삼성' },
  { code: '102110', name: 'TIGER 200', price: 40850, rate: -0.44, aum: 22400, issuer: '미래에셋' },
];
const US_LIST = [
  ['NVDA', '엔비디아', 187.42, 183.1], ['AAPL', '애플', 258.9, 256.2], ['MSFT', '마이크로소프트', 512.3, 508.1],
  ['TSLA', '테슬라', 442.7, 450.2], ['AMZN', '아마존', 231.5, 228.9], ['GOOGL', '알파벳', 198.2, 195.4],
  ['META', '메타', 612.4, 601.3], ['PLTR', '팔란티어', 84.2, 80.5], ['SOFI', '소파이', 28.4, 27.1], ['NFLX', '넷플릭스', 1120.5, 1102.7],
];
/* [v18.0.5] 임의의 국내 코드에도 합성 시세를 돌려준다 — 검색 결과(전 종목) 카드 QA 용 */
function synQuote(code){
  const k=String(code||'').toUpperCase();
  if(QUOTES[k])return QUOTES[k];
  if(!/^[0-9A-Z]{6}$/.test(k))return null;
  let h=0; for(const ch of k) h=(h*31+ch.charCodeAt(0))>>>0;
  const prev=20000+(h%180)*1000, rate=((h%2001)-1000)/100, price=Math.round(prev*(1+rate/100));
  return { code:k, name:NAME[k]||k, price, prevClose:prev, open:Math.round(prev*1.001), high:Math.round(Math.max(price,prev)*1.01), low:Math.round(Math.min(price,prev)*0.99), volume:500000+(h%900)*100, value:price*(500000+(h%900)*100), market:MKT[k]||'KOSPI' };
}
let MAINT = false;
let FX_OPEN = true;   /* [v18.0.5] 환율 시장 개장 여부(휴장 QA 는 false) */
let MKT_TICK = false;   /* [v18.0.4] 폴링 숫자 틱 검증용 */

/* _worker.js 의 aiDefCfg/aiDefNotify/aiDefIpo 를 그대로 실행해 기본 설정을 만든다 */
function buildAiState() {
  try {
    const src = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
    const grab = (name) => {
      const i = src.indexOf('function ' + name + '(');
      let j = src.indexOf('{', i), d = 0, k = j;
      for (; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (d === 0) { k++; break; } } }
      return src.slice(i, k);
    };
    const fn = new Function(grab('aiDefNotify') + '\n' + grab('aiDefIpo') + '\n' + grab('aiDefCfg') + '\nreturn aiDefCfg();');
    const cfg = fn();
    cfg.on = false; cfg.investmentStyles = ['swing', 'dividend'] ; cfg.styleCustom = false;
    const styles = [['scalp', '⚡ 초단타 (스캘핑)', '초단타', '매우 높음', '수 분 ~ 당일', '5분 주기 · 이평 3/10 · 손절 -1.5% / 익절 +2.5%'], ['daytrade', '🔥 단타 (데이트레이딩)', '단타', '높음', '당일', '5분 주기 · 이평 5/15 · 손절 -3% / 익절 +5%'], ['swing', '🌊 단기 스윙 (2~7일)', '스윙', '보통', '2 ~ 7일', '15분 주기 · 이평 5/20 · 손절 -5% / 익절 +10%'], ['midterm', '📈 중기 추세 (수주~수개월)', '중기', '보통', '수 주 ~ 수개월', '30분 주기 · 이평 20/60 · 손절 -8% / 익절 +20%'], ['longterm', '🌳 장타 (가치·우량주)', '장타', '낮음', '수개월 ~ 1년+', '30분 주기 · 장기 보유 · 손절 -12% / 익절 +35%'], ['dca', '💰 적립식 장기 (DCA)', '적립식', '낮음', '장기', '분할 적립 · 손절 없음 · 익절 +25%'], ['defensive', '🛡️ 초보·방어형 (안정)', '방어형', '낮음', '수일 ~ 수주', '30분 주기 · RSI 25/65 · 손절 -3% / 익절 +4%'], ['growth', '🚀 공격·성장주형', '성장주', '높음', '수일 ~ 수주', '15분 주기 · 거래량 급증 · 손절 -7% / 익절 +15%'], ['diprev', '🎯 변동성 역발상 (눌림목)', '역발상', '보통', '2 ~ 10일', '15분 주기 · RSI 25/60 · 손절 -4.5% / 익절 +8%'], ['ipo', '🎪 신규 상장주 특화 (IPO)', '신규상장', '매우 높음', '당일', '신규 상장 당일 · 공모가 대비 · 타임컷 14:30']].map(([key, label, short, risk, hold, desc]) => ({ key, label, short, risk, hold, desc }));
    const st = { running: false, pausedReason: 'user', lastEvalAt: Date.now() - 90000, lastEvalKst: '2026-12-30 20:50', lastAction: '관망 — 조건 미충족', startedAt: 0, dayKey: '', dayTrades: 0, dayRealized: 0, haltedDay: '', haltedReason: '', consecLosses: 0, cooldownUntil: 0, budgetUsed: 0, reportDay: '', ipoHaltDay: '', simCash: 1000000 };
    const log = [
      { at: Date.now() - 180000, kind: 'eval', msg: '신호 평가 — 매수 조건 충족 종목 없음 (점수 최고 52점)' },
      { at: Date.now() - 360000, kind: 'eval', msg: '신호 평가 — 삼성전자 52점 · SK하이닉스 48점' },
    ];
    return { ok: true, ver: APP_VER, now: Date.now(), kstNow: '2026-12-30 20:50', bot: { cfg, st, log, summary: { mode: 'sim', budget: cfg.budget, cash: 1000000, invested: 0, value: 0, unrealizedPnl: 0, realizedPnl: 0, equity: 1000000, cumReturnPct: 0, dayTrades: 0, maxDailyTrades: cfg.maxDailyTrades, dayRealized: 0, wins: 0, losses: 0, winRate: null, openPositions: 0, maxPositions: cfg.maxPositions, positions: [], haltedDay: '', haltedReason: '', consecLosses: 0, cooldownUntil: 0, lastEvalAt: st.lastEvalAt, lastEvalKst: st.lastEvalKst, budgetUsed: 0, ipoHaltDay: '' } }, account: { cash: USER.cash, usdCash: USER.usdCash, holdings: HOLD.map(h => ({ code: h.code, name: NAME[h.code] || h.code, qty: h.qty, avg: h.avg, us: 0 })), watchlist: USER.watchlist, acctActive: 'a1' }, styles, defaults: cfg, market: { kr: 'open', us: 'closed', label: '장 마감' }, active: false };
  } catch (e) { return { ok: false, err: String(e).slice(0, 80) }; }
}
let AI_STATE = null;
function aiState() { if (!AI_STATE) AI_STATE = buildAiState(); return AI_STATE; }

const APP_VER = (fs.readFileSync(path.join(ROOT, 'version-info.js'), 'utf8').match(/version:\s*'([^']+)'/) || [])[1] || '17.8.64';

let V1820_DEMO = false;
const EVENTS_DEMO = [
  { id: 'ev1', type: 'tier', tier: 'plus', days: 7, title: '2027 새해 첫 거래 인증 이벤트', desc: '새해 첫 매매를 인증하면 이용권 7일 코드를 바로 드립니다.', joinMode: 'instant', joined: 1284, maxJoin: 3000, endAt: Date.now() + 5 * 86400e3, mission: '국내·해외 아무 종목이나 1주 이상 매수하기', mine: false },
  { id: 'ev2', type: 'cash', amount: 1000000, title: '친구 초대하고 예수금 받기', desc: '친구가 가입하면 나와 친구 모두에게 100만 원 예수금을 드려요.', joinMode: 'entry', joined: 642, maxJoin: 1000, endAt: Date.now() + 2 * 86400e3, mission: '내 친구 아이디로 친구 신청 보내기', mine: true },
  { id: 'ev3', type: 'bundle', items: [1, 2, 3, 4], title: '출석체크 7일 연속 상자', desc: '7일 연속 출석하면 랜덤 박스를 엽니다.', joinMode: 'instant', joined: 2210, endAt: Date.now() + 20 * 86400e3, mine: false },
];
const FRIENDS_DEMO = { ok: true, friends: [
  { id: 'minjun', name: '김민준', rate: 8.42, msg: '반도체 위주로 갑니다', tr: 14, ts: Date.now() - 1800000 },
  { id: 'seoyeon', name: '이서연', rate: 3.17, msg: '', tr: 6, ts: Date.now() - 7200000 },
  { id: 'dohyun', name: '박도현', rate: -1.84, msg: '현금 비중 늘리는 중', tr: 3, ts: Date.now() - 86400000 } ],
  reqIn: [ { id: 'jihoon', name: '최지훈' } ], reqOut: [], me: { name: '한연우', msg: '2027 새해 복 많이 받으세요' } };
/* ══ [v18.2.4] 클랜·친구 실시간 수익률 QA — 라이브 실제 값 그대로(+4.94% · 0.00% · 미집계 0) ══ */
let V1824_DEMO = false;
const C1824_HOLD = [{ code: '445680', qty: 74, avg: 67600, name: '큐리옥스바이오시스템즈' }, { code: '032620', qty: 1001, avg: 4945, name: 'GC메디아이' }];
const CLAN1824 = () => ({ ok: true, me: 'tester', clan: { cid: 'c1', code: 'LQXRZP', emblem: '🛡️', name: '주식 배틀', intro: '', open: true, leader: 'tester', me: 'tester', createdAt: Date.now() - 20 * 864e5,
  level: { lv: 2, pct: 40, exp: 100 }, goal: null, ym: '2027-01',
  members: [
    { id: 'tester', name: '한연우', rate: 4.94, mrate: 0, mrateKind: 'month', rateSrc: 'acct', msg: '주식 대폭락중...', role: '', tr: 24, hold: 2,
      holds: [{ c: '445680', n: '큐리옥스바이오시스템즈', r: 15.53, us: 0 }, { c: '032620', n: 'GC메디아이', r: -5.76, us: 0 }],
      best: { c: '445680', n: '큐리옥스바이오시스템즈', r: 15.53 }, worst: { c: '032620', n: 'GC메디아이', r: -5.76 }, joinedAt: Date.now() - 20 * 864e5, updatedAt: Date.now(), lastAt: Date.now() },
    { id: 'meidel1205@gmail.com', name: '이동국', rate: 0, mrate: 0, mrateKind: 'month', rateSrc: 'acct', msg: '', role: '', tr: 0, hold: 0, holds: [], best: null, worst: null, joinedAt: Date.now() - 3600e3, updatedAt: Date.now() - 3000e3, lastAt: Date.now() - 3000e3 },
    { id: 'dalkinamu@gmail.com', name: '이정현', rate: 0, mrate: 0, mrateKind: 'cum', rateSrc: 'acct', msg: '', role: '', tr: 1, hold: 0, holds: [], best: null, worst: null, joinedAt: Date.now() - 19 * 864e5, updatedAt: Date.now() - 36 * 864e5, lastAt: Date.now() - 3600e3 },
    { id: 'yunichoigo@gmail.com', name: '한병윤', rate: 0, mrate: 0, mrateKind: 'cum', rateSrc: 'acct', msg: '', role: '', tr: 0, hold: 0, holds: [], best: null, worst: null, joinedAt: Date.now() - 18 * 864e5, updatedAt: Date.now() - 58 * 864e5, lastAt: Date.now() - 5 * 864e5 } ],
  stat: { avg: 1.24, best: 4.94, n: 4, trades: 25, rated: 4 },
  missions: [ { k: '멤버 모으기', cur: 4, goal: 5, unit: '명', done: false }, { k: '클랜 누적 체결', cur: 25, goal: 100, unit: '건', done: false }, { k: '수익률 등록 멤버', cur: 4, goal: 4, unit: '명', done: true }, { k: '클랜 평균 수익률', cur: 1.2, goal: 5, unit: '%', done: false } ],
  chat: [], feed: [], pending: [], hof: [ { ym: '2026-12', name: '한연우', rate: -3.42 }, { ym: '2026-11', name: '한연우', rate: 0.27 } ] } });
const FRIENDS1824 = () => ({ ok: true, me: { id: 'tester', name: '한연우', rate: 4.94, mrate: 0, msg: '' }, friends: [
    { id: 'yunichoigo@gmail.com', name: '한병윤', rate: 0, mrate: 0, mrateKind: 'cum', msg: '', hold: 0, holds: [], best: null, worst: null, tr: 0, ts: Date.now() - 5 * 864e5 },
    { id: 'dalkinamu@gmail.com', name: '이정현', rate: 0, mrate: 0, mrateKind: 'cum', msg: '', hold: 0, holds: [], best: null, worst: null, tr: 1, ts: Date.now() - 3600e3 } ], reqIn: [], reqOut: [] });
const CLAN_DEMO = { ok: true, me: 'tester', clan: { cid: 'c1', code: 'K7X2M9', emblem: '🛡️', name: '만촌동 베어스', intro: '꾸준히, 같이, 오래 — 대구 만촌동 모의투자 클랜', open: true, leader: 'minjun', me: 'tester', createdAt: Date.now() - 31 * 86400e3,
  level: { lv: 4, pct: 62, exp: 1240 }, goal: 12.5,
  members: [ { id: 'minjun', name: '김민준', rate: 8.42, msg: '반도체 위주로 갑니다', tr: 14, updatedAt: Date.now() - 1800000, role: 'leader' },
    { id: 'tester', name: '한연우', rate: 5.13, msg: '2027 새해 복 많이 받으세요', tr: 9, updatedAt: Date.now() - 600000, role: 'member' },
    { id: 'seoyeon', name: '이서연', rate: 3.17, msg: '', tr: 6, updatedAt: Date.now() - 7200000 },
    { id: 'dohyun', name: '박도현', rate: -1.84, msg: '현금 비중 늘리는 중', tr: 3, updatedAt: Date.now() - 86400000 },
    { id: 'jihoon', name: '최지훈', rate: 0.42, msg: '', tr: 2, updatedAt: Date.now() - 172800000 } ],
  stat: { avg: 3.06, best: 8.42, n: 5, trades: 34 }, missions: [ { k: '이번 달 클랜 평균 +5%', cur: 3.1, goal: 5, unit: '%', done: false }, { k: '클랜 누적 체결 100건', cur: 34, goal: 100, unit: '건', done: false } ],
  chat: [], feed: [ { t: '한연우 님이 삼성전자를 매수했습니다', ts: Date.now() - 600000 } ], pending: [], hof: [ { ym: '2026-12', name: '김민준', rate: 12.4 } ] } };
const REWARD_DEMO = [
  { at: Date.now() - 3600000, kind: 'tier', label: '이용권 7일 코드', src: '2027 새해 첫 거래 인증 이벤트', code: 'NEW-2027-TIER-7D', used: false },
  { at: Date.now() - 86400000, kind: 'cash', label: '예수금 100만 원', src: '친구 초대 이벤트', used: true },
  { at: Date.now() - 2 * 86400000, kind: 'entry', label: '2027 신년 랜덤박스 응모', src: '출석체크 7일 상자', used: false },
];

function apiBody(url, method) {
  const u = new URL(url, 'http://x');
  const p = u.pathname.replace(/^\/api\//, '');
  const q = u.searchParams;
  const J = (o) => o;
  if (p === 'maintenance') return MAINT ? { ok: true, enabled: true, title: '서비스 점검&업데이트 중', message: '더 나은 서비스를 위해 대규모 업데이트를 진행합니다.\n업데이트 기간 동안 접속이 차단되오니 양해바랍니다.', endAt: '미정', ver: APP_VER } : { ok: true, enabled: false, ver: APP_VER };
  if (MAINT) return { ok: false, error: 'maintenance', maintenance: true, status: 503 };
  /* [v18.0.4] MKT_TICK=1 이면 코스피에 한 틱(가격 +21.3)을 넣어 폴링 숫자 틱을 검증한다 */
  if (p === 'market') return { ok: true, indices: MKT_TICK ? INDICES.map((x, i) => {
    if (i !== 0) return x;
    const prev = x.price - x.change, np = +(x.price + 21.3).toFixed(2), nc = +(np - prev).toFixed(2);
    return { ...x, price: np, change: nc, rate: +(nc / prev * 100).toFixed(2), history: [...x.history.slice(1), np] };
  }) : INDICES, crypto: CRYPTO, fx: [] };
  /* [v18.0.4] 투자자별 매매동향 — 국내 지수 카드 우측 인라인 통합용(단위 억원) */
  if (p === 'invtrend') return { ok: true, src: 'm.stock', at: '2027-01-01 13:40 KST',
    kospi: { date: '26.12.30', 개인: 11500, 외국인: -2408, 기관: -9307 },
    kosdaq: { date: '26.12.30', 개인: -3047, 외국인: 695, 기관: 2137 } };
  if (p === 'fx') return { ok: true, open: FX_OPEN, at: Date.now(), fx: [
    { key: 'USD', flag: '🇺🇸', name: '미국 달러', unit: 'USD', dp: 2, price: 1472.5, change: 3.2, rate: 0.22, history: histSeries(1470, 30) },
    { key: 'JPY', flag: '🇯🇵', name: '일본 엔', unit: 'JPY 100', dp: 2, price: 9.42, change: -0.03, rate: -0.32, history: histSeries(9.4, 30) },
    { key: 'EUR', flag: '🇪🇺', name: '유로', unit: 'EUR', dp: 2, price: 1598.4, change: 2.1, rate: 0.13, history: histSeries(1595, 30) },
    { key: 'CNY', flag: '🇨🇳', name: '중국 위안', unit: 'CNY', dp: 2, price: 196.8, change: 0.4, rate: 0.2, history: histSeries(196, 30) },
    { key: 'GBP', flag: '🇬🇧', name: '영국 파운드', unit: 'GBP', dp: 2, price: 1860.2, change: -1.5, rate: -0.08, history: histSeries(1862, 30) },
    { key: 'CAD', flag: '🇨🇦', name: '캐나다 달러', unit: 'CAD', dp: 2, price: 1068.1, change: 1.1, rate: 0.1, history: histSeries(1066, 30) },
    { key: 'AUD', flag: '🇦🇺', name: '호주 달러', unit: 'AUD', dp: 2, price: 942.7, change: 3.05, rate: 0.32, history: histSeries(940, 30) },
    { key: 'HKD', flag: '🇭🇰', name: '홍콩 달러', unit: 'HKD', dp: 2, price: 189.3, change: 0.2, rate: 0.11, history: histSeries(189, 30) },
    { key: 'TWD', flag: '🇹🇼', name: '대만 달러', unit: 'TWD', dp: 2, price: 44.8, change: -0.05, rate: -0.11, history: histSeries(44.9, 30) },
    { key: 'SGD', flag: '🇸🇬', name: '싱가포르 달러', unit: 'SGD', dp: 2, price: 1088.4, change: 0.9, rate: 0.08, history: histSeries(1087, 30) },
    { key: 'THB', flag: '🇹🇭', name: '태국 바트', unit: 'THB', dp: 2, price: 43.1, change: -0.02, rate: -0.05, history: histSeries(43.1, 30) },
    { key: 'VND', flag: '🇻🇳', name: '베트남 동', unit: 'VND 100', dp: 2, price: 5.61, change: 0.01, rate: 0.18, history: histSeries(5.6, 30) },
  ] };
  if (p === 'fxall') return { ok: true, rates: { KRW: 1472.5, USD: 1, JPY: 0.00642, EUR: 0.000921, CNY: 0.00494 } };
  if (p === 'popular') return { ok: true, type: q.get('type'), items: rankItems(q.get('type')) };
  if (V1824_DEMO && p === 'quote') { QUOTES['445680'] = { code: '445680', name: '큐리옥스바이오시스템즈', price: 78100, prevClose: 71100, open: 71800, high: 82000, low: 70800, volume: 673788, value: 51508000000, market: 'KOSDAQ' }; QUOTES['032620'] = { code: '032620', name: 'GC메디아이', price: 4660, prevClose: 4650, open: 4570, high: 4775, low: 4440, volume: 2675326, value: 12393000000, market: 'KOSDAQ' }; NAME['445680'] = '큐리옥스바이오시스템즈'; NAME['032620'] = 'GC메디아이'; }
  if (p === 'quote' || p === 'nxtquote') { const codes = String(q.get('codes') || '').split(',').filter(Boolean); return { ok: true, quotes: codes.map(c => synQuote(c)).filter(Boolean) }; }
  if (p === 'chart') { const tf = q.get('tf'); const code = q.get('code'); const base = (QUOTES[code] && QUOTES[code].price) || 170000; if (tf === 'MIN' || q.get('m')) return { ok: true, candles: intraday(320, base * 0.985) }; return { ok: true, candles: candles(260, base * 0.9).map(c => ({ ...c, d: c.d })) }; }
  /* [v18.1.0] /api/book 모의 응답 — 2컬럼 주문 화면 호가창 검증용(매도 10단·매수 10단) */
  if (p === 'book') { const code = q.get('code') || '005930'; const qq = QUOTES[code] || QUOTES['005930']; const sell = [], buy = [];
    for (let i = 0; i < 10; i++) { sell.push({ p: qq.price + 100 * (10 - i), q: 1200 + i * 640, r: 30 + i * 6 }); buy.push({ p: qq.price - 100 * (i + 1), q: 900 + i * 560, r: 24 + i * 5 }); }
    return { ok: true, code, price: qq.price, ask: qq.price + 100, bid: qq.price - 100, prevClose: qq.prevClose, bestAsk: qq.price + 100, bestBid: qq.price - 100, spread: 200, sell, buy, levels: 10, depthOk: true, totalSell: 44000, totalBuy: 38000, at: Date.now() }; }
  if (p === 'askprice') { const code = q.get('code') || '005930'; const qq = QUOTES[code] || QUOTES['005930']; const sell = [], buy = []; for (let i = 0; i < 10; i++) { sell.push({ p: qq.price + 100 * (10 - i), q: 1200 + i * 640, r: 30 + i * 6 }); buy.push({ p: qq.price - 100 * (i + 1), q: 900 + i * 560, r: 24 + i * 5 }); } return { ok: true, code, prevClose: qq.prevClose, totalSell: 44000, totalBuy: 38000, sell, buy, bestAsk: sell[9].p, bestBid: buy[0].p, spread: 100, levels: 10, at: Date.now() }; }
  if (p === 'news') { if (q.get('code')) return { ok: true, items: newsItems(8).map(x => ({ ...x, t: '[' + (NAME[q.get('code')] || '종목') + '] ' + x.t })) }; return { ok: true, titles: NEWS.map(x => x[1]), items: newsItems(10) }; }
  if (p === 'investors') { if (q.get('code')) { const dates = ['2026.12.30','2026.12.29','2026.12.28','2026.12.24','2026.12.23','2026.12.22','2026.12.21','2026.12.18','2026.12.17','2026.12.16','2026.12.15','2026.12.14'];
      const rows = dates.map((d, i) => ({ date: d, values: { '개인': 3921003 - i * 410000 + (i % 3) * 1100000, '외국인': -1585456 + i * 320000 - (i % 2) * 900000, '기관계': -2453812 + i * 700000 } }));
      return { ok: true, investors: { columns: ['개인', '외국인', '기관계'], rows, total: { '개인': 9503219, '외국인': -23533390, '기관계': 13827223 }, source: 'KRX', partial: false } }; }
    return { ok: true, kospi: { foreign: 182000000000, inst: 94000000000, personal: -276000000000 }, kosdaq: { foreign: -31000000000, inst: 22000000000, personal: 9000000000 } }; }
  if (p === 'exchange') { const code = q.get('code') || '005930'; const qq = QUOTES[code] || QUOTES['005930']; const prev = qq.prevClose, px = qq.price;
    const mk = (v, vol) => ({ price: Math.round(v), change: Math.round(v - prev), rate: +(((v - prev) / prev) * 100).toFixed(2), volume: vol });
    return { ok: true, code, prevClose: prev, unified: mk(px, Math.round(qq.volume * 0.72)), krx: mk(prev * 1.012, Math.round(qq.volume * 0.44)), nxt: mk(px, Math.round(qq.volume * 0.28)), expected: { price: px, rate: +(((px - prev) / prev) * 100).toFixed(2) }, nxtSupported: true }; }
  if (p === 'sidestats') { return { ok: true, marketCapEok: 4850000, strength: { value: 112.4, n: 320 }, per: 12.4, eps: 14200, investor: { date: '2026.12.30', foreign: 152000, inst: -84000 } }; }
  if (p === 'themes') return { ok: true, items: THEMES };
  if (p === 'calendar') return { ok: true, events: [] };
  if (p === 'ipo') return process.env.MINT_IPO ? { ok: true, items: [
    { name: 'BNK스팩4호', subStart: '2027-01-11', subEnd: '2027-01-12', refund: '2027-01-14', listing: '2027-01-22', priceBand: '2,000~2,000', brokers: ['NH투자증권'], sector: '금융(스팩)', product: '스팩 합병 대상 탐색', demand: null },
    { name: '제이앤티지', subStart: '2027-01-13', subEnd: '2027-01-14', refund: '2027-01-18', listing: '', priceBand: '21,000~26,000', brokers: ['한국투자증권', '미래에셋증권'], sector: '제조·부품', product: '이차전지 부품', demand: null },
    { name: '케이뱅크', subStart: '2027-01-18', subEnd: '2027-01-19', refund: '2027-01-21', listing: '', priceBand: '9,500~11,000', brokers: ['NH투자증권', 'KB증권'], sector: '은행', product: '인터넷전문은행', demand: 1280 },
  ] } : { ok: true, items: [] };
  if (p === 'etflist') return { ok: true, items: [
    { code: '069500', name: 'KODEX 200', brand: 'KODEX', tab: '국내 시장지수', tabCode: 'KINDEX', price: 81080, changeRate: -0.51, m3: 4.2, marketSum: 91200, lev: 1 },
    { code: '122630', name: 'KODEX 레버리지', brand: 'KODEX', tab: '국내 시장지수', tabCode: 'KINDEX', price: 54695, changeRate: -1.25, m3: 11.8, marketSum: 28400, lev: 2 },
    { code: '360750', name: 'TIGER 미국S&P500', brand: 'TIGER', tab: '해외 주식', tabCode: 'OVERSEAS', price: 21350, changeRate: 0.72, m3: 6.4, marketSum: 41200, lev: 1 },
    { code: '133690', name: 'TIGER 미국나스닥100', brand: 'TIGER', tab: '해외 주식', tabCode: 'OVERSEAS', price: 158200, changeRate: 1.18, m3: 9.1, marketSum: 19800, lev: 1 },
    { code: '305720', name: 'KODEX 2차전지산업', brand: 'KODEX', tab: '국내 업종·테마', tabCode: 'THEME', price: 12840, changeRate: 1.92, m3: -5.3, marketSum: 9800, lev: 1 },
    { code: '102110', name: 'TIGER 200', brand: 'TIGER', tab: '국내 시장지수', tabCode: 'KINDEX', price: 40850, changeRate: -0.44, m3: 4.1, marketSum: 22400, lev: 1 },
    { code: '152100', name: 'KODEX 레버리지(합성)', brand: 'KODEX', tab: '국내 파생', tabCode: 'DERIV', price: 31200, changeRate: 2.35, m3: 15.2, marketSum: 14200, lev: 2 }
  ] };
  if (p === 'etf') { const c = q.get('code'); return { ok: true, etf: ETF_LIST.find(e => e.code === c) || ETF_LIST[0], holdings: [], nav: 81080, aum: 91200, fee: 0.15, trace: 0.08 }; }
  if (p === 'usrank' || p === 'uspopular') return { ok: true, items: US_LIST.map(([t, n, px, prev], i) => ({ ticker: t, reu: t, name: n, price: px, prevClose: prev, rate: +(((px - prev) / prev) * 100).toFixed(2), vol: 12000000 + i * 3000000, value: px * (5e6 + i * 2e6) })) };
  if (p === 'usall') return { ok: true, items: US_LIST.map(([t, n, px]) => ({ ticker: t, reu: t, name: n, price: px })) };
  if (p === 'usquote') { const codes = String(q.get('codes') || '').split(',').filter(Boolean); const out = {}; codes.forEach((c, i) => { const f = US_LIST.find(x => x[0] === c) || US_LIST[0]; const h0 = [...String(c)].reduce((a, ch) => (a * 33 + ch.charCodeAt(0)) % 9973, 7); out[c] = { price: f[2], prev: f[3], prevClose: f[3], open: +(f[3] * 1.002).toFixed(2), high: +(Math.max(f[2], f[3]) * 1.01).toFixed(2), low: +(Math.min(f[2], f[3]) * 0.99).toFixed(2), volume: 18600000 + h0 * 900, vol: 18600000 + h0 * 900, cap: (180 + i * 97 + h0 % 400) * 1e9, w52h: +(f[2] * 1.32).toFixed(2), w52l: +(f[2] * 0.61).toFixed(2), rate: +(((f[2] - f[3]) / f[3]) * 100).toFixed(2), ...(c === 'MSFT.O' ? { per: 34.56, eps: 14.82, div: 0.71 } : {}) }; }); return { ok: true, codes: out, fx: 1472.5 }; }
  if (p === 'uscandle') {
    /* [v18.2.10] 해외 차트 QA — 달러 스케일(±1%대)의 일봉/분봉을 만든다(국내용 candles() 는 ±900원이라 해외에선 과대) */
    const f0 = US_LIST.find(x => x[0] === (q.get('code') || '')) || US_LIST[0];
    const base = f0[2]; const n = 260; let px = base * 0.84; const out = [];
    for (let i = 0; i < n; i++) { const d = new Date(Date.now() - (n - i) * 86400000); px = +(px * (1 + Math.sin(i / 6) * 0.011 + 0.0009)).toFixed(2); out.push({ t: d.getTime(), o: +(px * 0.996).toFixed(2), h: +(px * 1.012).toFixed(2), l: +(px * 0.988).toFixed(2), c: px, v: 300000 + (i % 9) * 40000 }); }
    return { ok: true, candles: out };
  }
  if (p === 'ussearch') { const qq = String(q.get('q') || '').trim().toLowerCase();
    const hits = US_LIST.filter(([t, n]) => !qq || String(t).toLowerCase().includes(qq) || String(n).toLowerCase().includes(qq));
    return { ok: true, items: hits.map(([t, n, px, prev]) => ({ ticker: t, reu: t, name: n, price: px, prevClose: prev })) }; }
  if (p === 'usinfo') return { ok: true };
  if (p === 'meta') return { ok: true, items: [] };
  if (p === 'stocklist') return { ok: true, items: STOCKS.map(([code, name, px, prev, mkt]) => ({ code, name, market: mkt, price: px, prevClose: prev })) };
  if (p === 'search') { const qq = String(q.get('q') || '').trim().toLowerCase(); if (!qq) return { ok: true, items: [] };
    const hits = STOCKS.filter(([code, name]) => String(name).toLowerCase().includes(qq) || String(code).includes(qq)).slice(0, 8);
    return { ok: true, items: hits.map(([code, name, px, prev, mkt]) => ({ code, name, market: mkt, kind: /KODEX|TIGER/.test(name) ? 'ETF' : '', price: px })) }; }
  if (p === 'picks') return { ok: true, items: rankItems('rise').slice(0, 6) };
  if (p === 'banner') return { ok: true, items: [] };
  if (p === 'push') return { ok: true };
  if (p === 'coupon') return V1820_DEMO ? { ok: true, items: EVENTS_DEMO } : { ok: true, items: [] };
  if (p === 'accounts') return { ok: true, stored: 'kept', rv: 0, user: USER };
  if (p === 'version') return { ok: true, version: APP_VER, notes: [], releasedAt: '2026-12-30 21:00' };
  if (p === 'clan') return V1824_DEMO ? CLAN1824() : (V1820_DEMO ? JSON.parse(JSON.stringify(CLAN_DEMO)) : { ok: true });
  if (p === 'friends') return V1824_DEMO ? FRIENDS1824() : (V1820_DEMO ? JSON.parse(JSON.stringify(FRIENDS_DEMO)) : { ok: true, items: [] });
  if (p === 'ai-trade') return { ok: true };
  if (p.startsWith('ai-trade/')) return aiState();
  if (p === 'fundamentals') return { ok: true, summary: { code: q.get('code') }, per: 12.4, pbr: 1.3, eps: 14200, bps: 138000, div: 2.1, cap: 109000000000000, high52: 192000, low52: 141000 };
  if (p === 'nxtlist') return { ok: true, codes: STOCKS.map(x => x[0]), asOf: '2026-12-30', source: 'NXT', markets: {} };
  if (p === 'nxtrefresh') return { ok: true };
  return { ok: true, items: [], datas: [], candles: [], list: [] };
}

/* ── 측정 ─────────────────────────────────────────────────── */
const SCAN = () => {
  const out = { docW: document.documentElement.scrollWidth, winW: window.innerWidth, over: [] };
  const vw = window.innerWidth;
  const els = document.querySelectorAll('body *');
  for (const el of els) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed' && el.closest('#bootGate')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right > vw + 1.5 || r.left < -1.5) {
      // 스크롤 컨테이너 안쪽 요소는 제외
      let p = el.parentElement, scroller = false;
      while (p && p !== document.body) { const pc = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(pc.overflowX)) { scroller = true; break; } p = p.parentElement; }
      if (!scroller) out.over.push({ c: (el.className && String(el.className).slice(0, 40)) || el.tagName, id: el.id || '', l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top) });
    }
  }
  out.over = out.over.slice(0, 12);
  return out;
};

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch();
  const errors = [];
  const report = {};
  const mkCtx = async (vp, opt = {}) => {
    const mobile = vp.width < 600;
    const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: opt.dsf || (mobile ? 2 : 1), isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    const pg = await ctx.newPage();
    pg.on('pageerror', e => errors.push('[pageerror] ' + String(e.message || e).slice(0, 160)));
    pg.on('console', m => { if (m.type() === 'error') { const t = m.text(); if (!/Failed to load resource|net::ERR|401|404/.test(t)) errors.push('[console] ' + t.slice(0, 160)); } });
    await pg.route('**/*', r => {
      const u = r.request().url();
      if (/\/api\//.test(u)) {
        if (process.env.MINT_DEBUG) console.log('  API', r.request().method(), u.replace('http://127.0.0.1:' + PORT, ''));
        /* [v18.2.10] 해외 로고 중계(/api/uslogo) — QA 용 가짜 기업 로고 SVG (실패 시 폴백 배지는 별도 검증) */
        if (/\/api\/uslogo/.test(u)) {
          if (/FAILLOGO/.test(u)) return r.fulfill({ status: 404, contentType: 'text/plain', body: 'none' });
          const tk0 = decodeURIComponent((u.match(/[?&]t=([^&]+)/) || [, 'US'])[1]).replace(/[^A-Za-z0-9.-]/g, '').slice(0, 6) || 'US';
          let h = 0; for (const ch of tk0) h = (h * 33 + ch.charCodeAt(0)) % 360;
          const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="hsl(' + h + ',68%,42%)"/><text x="32" y="41" font-size="26" font-family="Arial" font-weight="700" text-anchor="middle" fill="#fff">' + tk0.slice(0, 2).toUpperCase() + '</text></svg>';
          return r.fulfill({ status: 200, contentType: 'image/svg+xml; charset=utf-8', body: svg });
        }
        if (opt.blockQuote && /\/api\/(quote|nxtquote)/.test(u)) return r.fulfill({ status: 200, contentType: 'application/json; charset=utf-8', body: '{"ok":true,"quotes":[]}' });
        const b = apiBody(u, r.request().method());
        const st = b && b.maintenance ? 503 : 200;
        return r.fulfill({ status: st, contentType: 'application/json; charset=utf-8', body: JSON.stringify(b) });
      }
      if (/^https?:\/\/(?!127\.0\.0\.1)/.test(u)) return r.continue();
      return r.continue();
    });
    if (process.env.MINT_CLOCK) await pg.addInitScript((iso) => {
      try {
        const RealDate = Date, target = new RealDate(iso).getTime(), off = target - RealDate.now();
        class FakeDate extends RealDate {
          constructor(...a) { if (a.length === 0) super(RealDate.now() + off); else super(...a); }
          static now() { return RealDate.now() + off; }
        }
        window.Date = FakeDate;
      } catch (e) { }
    }, process.env.MINT_CLOCK);
    if (opt.auth !== false) await pg.addInitScript(([user, theme, seen, reward]) => {
      localStorage.setItem('session', JSON.stringify('tester'));
      localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '한연우', email: 'jinnytcrew@gmail.com' } }));
      localStorage.setItem('user:tester', JSON.stringify(user));
      localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: false, theme: theme }));
      localStorage.setItem('permOnboard1', '1');
      if (seen) localStorage.setItem('ls_whatsnew_v1820', '1');
      if (reward) localStorage.setItem('rewardLog:tester', JSON.stringify(reward));
      try { sessionStorage.setItem('permBanHide', '1'); sessionStorage.setItem('updGateSkip', '1'); } catch (e) { }
    }, [USER, opt.theme || 'light', opt.seen !== false, opt.reward || null]);
    return { ctx, pg };
  };
  const boot = async (pg, theme) => {
    await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await pg.waitForFunction(() => !!(window.__diag && window.__diag.showView), null, { timeout: 30000 }).catch(() => { });
    await pg.waitForTimeout(1500);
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
    await pg.waitForTimeout(300);
  };
  const shot = async (pg, name, full = false) => {
    await pg.evaluate(() => { document.querySelectorAll('#updGate,#permGate,#permBanner').forEach(o => o.remove()); const tw = document.getElementById('toastWrap'); if (tw) tw.innerHTML = ''; });
    const scan = await pg.evaluate(SCAN);
    report[name] = scan;
    await pg.screenshot({ path: path.join(OUT, name + '.png'), fullPage: full });
    console.log('shot', name, 'over=' + scan.over.length + (scan.over.length ? ' ' + JSON.stringify(scan.over.slice(0, 3)) : ''));
  };
  const view = async (pg, v, wait = 700) => { await pg.evaluate((vv) => window.__diag.showView(vv), v); await pg.waitForTimeout(wait); };

  if (MODE === 'auth' || MODE === 'full') {
    const { ctx, pg } = await mkCtx({ width: 390, height: 844 });
    await pg.addInitScript(() => { localStorage.clear(); localStorage.setItem('settings', JSON.stringify({ theme: 'light' })); });
    await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await pg.waitForTimeout(4500);
    await pg.screenshot({ path: path.join(OUT, PREFIX + '-auth-mobile-light.png') }); console.log('shot auth');
    await ctx.close();
  }
  if (MODE === 'maint' || MODE === 'full') {
    MAINT = true;
    for (const [nm, vp, theme] of [['maint-mobile-light', { width: 390, height: 844 }, 'light'], ['maint-mobile-dark', { width: 390, height: 844 }, 'dark'], ['maint-desktop-light', { width: 1280, height: 800 }, 'light']]) {
      const { ctx, pg } = await mkCtx(vp, { auth: false });
      await pg.addInitScript((t) => { try { window.__THEME = t; localStorage.setItem('settings', JSON.stringify({ theme: t })); } catch (e) { } }, theme);
      await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
      await pg.waitForTimeout(3500);
      await pg.screenshot({ path: path.join(OUT, PREFIX + '-' + nm + '.png') }); console.log('shot', nm);
      await ctx.close();
    }
    MAINT = false;
  }

  if (MODE === 'full' || MODE === 'home' || MODE === 'quick') {
    for (const [tag, vp, theme] of [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['d1280-dark', { width: 1280, height: 800 }, 'dark']]) {
      if (MODE === 'quick' && !/m390/.test(tag)) continue;
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      if (MODE === 'home' || MODE === 'quick') { await view(pg, 'home', 1500); await shot(pg, `${PREFIX}-home-${tag}`, false); await ctx.close(); continue; }
      const pfx = `${PREFIX}-${tag}`;
      await view(pg, 'home', 1800); await shot(pg, `${pfx}-01-home`);
      if (theme === 'light') await shot(pg, `${pfx}-01-home-full`, true);
      await view(pg, 'search', 1800); await shot(pg, `${pfx}-02-search`);
      await view(pg, 'watch', 900); await shot(pg, `${pfx}-03-watch`);
      await view(pg, 'account', 1200); await shot(pg, `${pfx}-04-account`);
      await pg.evaluate((c) => { try { window.__diag.openTrade(c); } catch (e) { } }, process.env.MINT_CODE || '005930'); await pg.waitForTimeout(2200); await shot(pg, `${pfx}-05-trade`);
      /* [v18.0.2] 종목 상세 — 차트 탭·호가 탭 캡처(알약 세그먼트·모던 호가 카드 검증) */
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="chart"]'); if (b) b.click(); }); await pg.waitForTimeout(1600);
      console.log('scroll chart', await pg.evaluate(() => { const t = document.querySelector('#stockDetailScreen .info-tabs'); if (!t) return 'no-tabs'; const r = t.getBoundingClientRect(); window.scrollTo(0, Math.max(0, window.scrollY + r.top - 70)); return { y: Math.round(window.scrollY), top: Math.round(r.top), docH: document.documentElement.scrollHeight }; })); await pg.waitForTimeout(700);
      await pg.evaluate(() => { const t = document.querySelector('#stockDetailScreen .info-tabs'); if (t) { const r = t.getBoundingClientRect(); window.scrollTo(0, Math.max(0, window.scrollY + r.top - 70)); } }); await pg.waitForTimeout(300); await shot(pg, `${pfx}-05b-trade-chart`);
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="asking"]'); if (b) b.click(); }); await pg.waitForTimeout(1900);
      console.log('scroll asking', await pg.evaluate(() => { const t = document.querySelector('#stockDetailScreen .info-tabs'); if (!t) return 'no-tabs'; const r = t.getBoundingClientRect(); window.scrollTo(0, Math.max(0, window.scrollY + r.top - 70)); return { y: Math.round(window.scrollY), top: Math.round(r.top) }; })); await pg.waitForTimeout(500); await shot(pg, `${pfx}-05c-trade-asking`);
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="summary"]'); if (b) b.click(); }); await pg.waitForTimeout(600);
      await pg.evaluate(() => window.scrollTo(0, 0));
      await view(pg, 'trade', 400);
      await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); }); await pg.waitForTimeout(1500); await shot(pg, `${pfx}-06-order`);
      await view(pg, 'aitrade', 1200); await shot(pg, `${pfx}-07-aitrade`);
      await view(pg, 'etf', 1200); await shot(pg, `${pfx}-08-etf`);
      await view(pg, 'us', 1200); await shot(pg, `${pfx}-09-us`);
      await view(pg, 'pro', 1200); await shot(pg, `${pfx}-10-pro`);
      await view(pg, 'sector', 1200); await shot(pg, `${pfx}-11-sector`);
      await view(pg, 'folio', 1200); await shot(pg, `${pfx}-12-folio`);
      await view(pg, 'clan', 900); await shot(pg, `${pfx}-13-clan`);
      await view(pg, 'friend', 900); await shot(pg, `${pfx}-14-friend`);
      await view(pg, 'tier', 900); await shot(pg, `${pfx}-15-tier`);
      await view(pg, 'event', 900); await shot(pg, `${pfx}-16-event`);
      await view(pg, 'mydata', 900); await shot(pg, `${pfx}-17-mydata`);
      await view(pg, 'admin', 800); await shot(pg, `${pfx}-18-admin`);
      // menu sheet
      await view(pg, 'home', 500);
      await pg.evaluate(() => { const m = document.getElementById('mobileMenuToggle') || document.getElementById('navToggle'); if (m) m.click(); }); await pg.waitForTimeout(700); await shot(pg, `${pfx}-19-menu`);
      await pg.evaluate(() => { const m = document.getElementById('mobileMenuToggle') || document.getElementById('navToggle'); if (m) m.click(); }); await pg.waitForTimeout(400);
      // settings
      await pg.evaluate(() => { const g = document.getElementById('setGear'); if (g) g.click(); }); await pg.waitForTimeout(800); await shot(pg, `${pfx}-20-settings`);
      await pg.evaluate(() => { const g = document.getElementById('setClose'); if (g) g.click(); }); await pg.waitForTimeout(400);
      await pg.evaluate(() => { const g = document.getElementById('profileBtn'); if (g) g.click(); }); await pg.waitForTimeout(800); await shot(pg, `${pfx}-21-profile`);
      await ctx.close();
    }
  }
  /* [v18.0.4] 홈 주요 지수 섹션 집중 캡처 — 카드·스파크·투자자 인라인·필터 칩·상세 이동 */
  if (MODE === 'idx') {
    const CLIP = () => {
      const out = [];
      document.querySelectorAll('#idxGrid .idx-card').forEach(card => {
        const cr = card.getBoundingClientRect();
        card.querySelectorAll('*').forEach(el => {
          const cs = getComputedStyle(el); if (cs.display === 'none') return;
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
          if (r.right > cr.right + 0.6 || r.left < cr.left - 0.6) out.push({ k: (card.dataset.idx || card.dataset.key || '?'), c: String(el.className).slice(0, 24), why: 'out', r: Math.round(r.right - cr.right), l: Math.round(cr.left - r.left) });
          if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && el.tagName !== 'CANVAS') out.push({ k: (card.dataset.idx || card.dataset.key || '?'), c: String(el.className).slice(0, 24), why: 'scrollW', sw: el.scrollWidth, cw: el.clientWidth });
        });
      });
      return out.slice(0, 20);
    };
    const METR = () => {
      const rail = document.getElementById('idxGrid'); if (!rail) return null;
      const cards = [...rail.querySelectorAll('.idx-card')];
      return {
        mode: rail.scrollWidth > rail.clientWidth + 2 ? 'scroll' : 'grid',
        railW: rail.clientWidth, railSW: rail.scrollWidth, gap: Math.round(cards[1] ? cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().right : 0),
        cards: cards.map(c => ({ k: c.dataset.idx || c.dataset.key || '', w: Math.round(c.getBoundingClientRect().width), h: Math.round(c.getBoundingClientRect().height) })),
        chips: (() => { const c = document.getElementById('idxChips'); const r = c.getBoundingClientRect(); const cs = getComputedStyle(c); return { w: c.clientWidth, sw: c.scrollWidth, sl: c.scrollLeft, cls: c.className, l: Math.round(r.left), r: Math.round(r.right), mask: (cs.maskImage || cs.webkitMaskImage || '').slice(0, 46), over: cs.overflowX }; })(),
        scrollSnap: getComputedStyle(rail).scrollSnapType,
      };
    };
    for (const [tag, vp, theme] of [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['d1280-dark', { width: 1280, height: 800 }, 'dark']]) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      await view(pg, 'home', 1800);
      await shot(pg, `${PREFIX}-${tag}-home`);
      if (theme === 'light') await shot(pg, `${PREFIX}-${tag}-home-full`, true);
      if (process.env.MINT_TICK) {
        /* 폴링 한 틱 — 카드 DOM 은 그대로 두고 숫자만 바뀌는지(배경 깜빡임 없음) 확인 */
        await pg.evaluate(() => { window.__c0 = document.querySelector('.idx-card[data-idx="KOSPI"]'); window.__lv0 = window.__c0 && window.__c0.querySelector('.ix-lv'); window.__bg0 = window.__c0 && getComputedStyle(window.__c0).backgroundColor; });
        MKT_TICK = true;
        await pg.waitForFunction(() => { const lv = document.querySelector('.idx-card[data-idx="KOSPI"] .ix-lv'); return lv && window.__lv0 && lv.textContent !== window.__lv0.textContent; }, null, { timeout: 15000 }).catch(() => { });
        const tk = await pg.evaluate(() => { const c = document.querySelector('.idx-card[data-idx="KOSPI"]'); const lv = c && c.querySelector('.ix-lv'); return { sameCard: window.__c0 === c, sameLvNode: window.__lv0 === lv, lv: lv && lv.textContent, lvCls: lv && lv.className, flash: lv && /tk-(up|dn)/.test(lv.className), df: c && c.querySelector('.ix-df') && c.querySelector('.ix-df').textContent, invs: c && c.querySelector('.ix-invs') && c.querySelector('.ix-invs').textContent.replace(/\s+/g, ' ').trim(), foot: c && c.querySelector('.ix-foot') && c.querySelector('.ix-foot').textContent.trim(), bgSame: window.__bg0 === getComputedStyle(c).backgroundColor, cards: document.querySelectorAll('#idxGrid .idx-card').length }; });
        console.log('TICK', tag, JSON.stringify(tk));
        await pg.waitForTimeout(150);
        await shot(pg, `${PREFIX}-${tag}-idx-tick`);
        MKT_TICK = false;
      }
      await pg.evaluate(() => { const g = document.getElementById('idxGrid'); const s = document.getElementById('idxSec') || (g && g.closest('.sec')) || g; const hd = document.querySelector('.site-header'); const hh = (hd && getComputedStyle(hd).position === 'sticky') ? hd.getBoundingClientRect().height : 0; if (s) window.scrollTo(0, Math.max(0, window.scrollY + s.getBoundingClientRect().top - hh - 6)); });
      await pg.waitForTimeout(600);
      await shot(pg, `${PREFIX}-${tag}-idx`);
      console.log('METR', tag, JSON.stringify(await pg.evaluate(METR)));
      console.log('CLIP', tag, JSON.stringify(await pg.evaluate(CLIP)));
      for (const t of ['국내', '해외', '가상자산', '지표']) {
        await pg.evaluate((tt) => { const b = document.querySelector('#idxChips button[data-t="' + tt + '"]'); if (b) { try { b.scrollIntoView({ block: 'nearest', inline: 'center' }); } catch (e) { } b.click(); } }, t);
        await pg.waitForTimeout(450);
        await shot(pg, `${PREFIX}-${tag}-idx-${t}`);
      }
      await pg.evaluate(() => { const b = document.querySelector('#idxChips button[data-t="전체"]'); if (b) { try { b.scrollIntoView({ block: 'nearest', inline: 'start' }); } catch (e) { } b.click(); } });
      await pg.waitForTimeout(450);
      await pg.evaluate(() => { const r = document.getElementById('idxGrid'); if (r && r.scrollWidth > r.clientWidth + 2) r.scrollLeft = Math.round(r.clientWidth * 0.92); });
      await pg.waitForTimeout(500);
      await shot(pg, `${PREFIX}-${tag}-idx-scrolled`);
      await pg.evaluate(() => { const r = document.getElementById('idxGrid'); if (r) r.scrollLeft = 0; });
      await pg.waitForTimeout(250);
      await pg.evaluate(() => { const c = document.querySelector('.idx-card[data-idx="KOSPI"]') || document.querySelector('.idx-card[data-idx]'); if (c) c.click(); });
      await pg.waitForTimeout(1600);
      await shot(pg, `${PREFIX}-${tag}-idx-detail`);
      console.log('DETAIL', tag, await pg.evaluate(() => { const h = document.querySelector('#idxDetail h2, #idxDetail .ixd-nm, #idxDetail b'); return (document.body.innerText.match(/코스피[\s\S]{0,80}/) || [''])[0].replace(/\n/g, ' | ').slice(0, 90); }));
      await ctx.close();
    }
  }
  /* [v18.0.1] 딥 민트 히어로 대비 전수 점검 — 히어로 컨테이너 안 글자색과 그라데이션 양 끝 스톱의
     대비를 계산해 WCAG 기준(본문 4.5 / 큰 글자 3.0) 미달만 보고한다. 보이는 화면만 검사한다. */
  if (MODE === 'contrast') {
    const HERO_SEL = '.hero-assets,.order-workspace-head,.order-form-aside,.uz-hero,.evt-hero,.site-foot';
    const SCAN_HERO = (sel) => {
      const P = (s) => { const m = s && s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const a = m[1].split(',').map(x => +x.trim()); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; };
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const L = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
      const cr = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const mix = (fg, bg) => { const a = fg.a; return { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a), a: 1 }; };
      const stopsOf = (cs) => { const bg = cs.backgroundImage || ''; const out = []; const re = /rgba?\([^)]+\)/g; let m; while ((m = re.exec(bg))) { const c = P(m[0]); if (c) out.push(c); } return out; };
      const res = [];
      document.querySelectorAll(sel).forEach(host => {
        if (host.closest('[hidden]')) return;
        const hr = host.getBoundingClientRect(); if (!hr.width || !hr.height) return;
        const hcs = getComputedStyle(host);
        let stops = stopsOf(hcs); if (!stops.length) { const bc = P(hcs.backgroundColor); stops = [bc && bc.a > 0.5 ? bc : { r: 255, g: 255, b: 255, a: 1 }]; }
        /* [v18.0.2] 연한 파스텔 민트 히어로까지 전수 점검 — 밝은 히어로를 건너뛰던 조건을 없애고,
           반투명 스톱(다크 틴트)은 페이지 기본 배경 위에 합성해 실제 보이는 색으로 대비를 잰다. */
        const baseBg = document.documentElement.getAttribute('data-theme') === 'dark' ? { r: 6, g: 10, b: 11, a: 1 } : { r: 241, g: 245, b: 245, a: 1 };
        stops = stops.map(s => (s.a < 1 ? mix(s, baseBg) : s));
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
        let n; const seen = new Set();
        while ((n = walker.nextNode())) {
          if (!n.textContent.trim()) continue;
          const el = n.parentElement; if (!el || seen.has(el)) continue; seen.add(el);
          if (el.closest('[hidden]')) continue;
          const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) continue;
          const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
          const col = P(cs.color); if (!col) continue;
          const layers = []; let p = el;
          while (p && p !== host.parentElement) { const pc = getComputedStyle(p); const bc = P(pc.backgroundColor); if (bc && bc.a > 0) layers.push(bc); if (p === host) break; p = p.parentElement; }
          const fs = parseFloat(cs.fontSize), fw = +cs.fontWeight || 400;
          const large = fs >= 24 || (fs >= 18.66 && fw >= 700);
          const need = large ? 3 : 4.5;
          let minCr = 99, worst = null;
          stops.forEach(st => {
            let bg = { ...st, a: 1 };
            for (let i = layers.length - 1; i >= 0; i--) bg = mix(layers[i], bg);
            const fg = mix(col, bg);
            const c = cr(fg, bg); if (c < minCr) { minCr = c; worst = st; }
          });
          if (minCr < need + 0.05) res.push({ t: (n.textContent || '').trim().slice(0, 22), c: (el.className && String(el.className).slice(0, 28)) || el.tagName, id: el.id || '', col: cs.color, bg: layers.length ? layers[0] : null, fs, fw, cr: +minCr.toFixed(2), need, host: (host.className || host.tagName).slice(0, 18), worst: 'rgb(' + Math.round(worst.r) + ',' + Math.round(worst.g) + ',' + Math.round(worst.b) + ')' });
        }
      });
      return res;
    };
    for (const [tag, vp, theme] of [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['d1280-dark', { width: 1280, height: 800 }, 'dark']]) {
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      const out = {};
      await view(pg, 'home', 1500); out.home = await pg.evaluate(SCAN_HERO, HERO_SEL);
      await pg.evaluate((c) => { try { window.__diag.openTrade(c); } catch (e) { } }, process.env.MINT_CODE || '005930'); await pg.waitForTimeout(2000);
      await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); }); await pg.waitForTimeout(1500);
      out.order = await pg.evaluate(SCAN_HERO, HERO_SEL);
      await view(pg, 'us', 2600); out.us = await pg.evaluate(SCAN_HERO, HERO_SEL);
      await view(pg, 'event', 1000); out.event = await pg.evaluate(SCAN_HERO, HERO_SEL);
      await view(pg, 'account', 1200); out.account = await pg.evaluate(SCAN_HERO, HERO_SEL);
      await view(pg, 'aitrade', 1300); out.aitrade = await pg.evaluate(SCAN_HERO, HERO_SEL);
      console.log('CONTRAST ' + tag);
      for (const [k, arr] of Object.entries(out)) for (const x of arr) console.log('  [' + k + '] ' + JSON.stringify(x));
      await ctx.close();
    }
  }

  /* ══ [v18.0.5] 검색 리뉴얼 + 환율 마퀴 + 가격 '—' 수리 QA ══════════════════════
     node tests/mint-shots.mjs <outDir> v1805 <prefix>   (MINT_CLOCK 으로 휴장일 재현 가능)
     ① 홈 — AI 브리핑 없음 · 지수 아래 환율 마퀴(지표·동작) · 투자 캘린더 순서
     ② 종목검색 — 돋보기 버튼 · 한 줄 탭(5개·굵은 세로 구분선) · 360px 넘침 0
     ③ 검색어 결과 — 요약·필터 칩 · 리치 카드(.sx) · ♡ 토글 · 빈 결과/오류 상태
     ④ 가격 '—' 회귀 — 저장된 순위 캐시(가격 없음) + 시세 API 빈 응답이어도 순위 응답의
        가격으로 숫자가 떠야 한다(v18.0.4 에서는 '—' 고착). */
  if (MODE === 'v1805') {
    const R = {};
    const runs = [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['m360-light', { width: 360, height: 780 }, 'light']];
    for (const [tag, vp, theme] of runs) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      await view(pg, 'home', 2000);
      await pg.waitForFunction(() => document.querySelectorAll('#fxmTrack .fxm-i').length > 0, null, { timeout: 9000 }).catch(() => {});
      await shot(pg, `${PREFIX}-${tag}-01-home`);
      /* 마퀴 영역만 잘라 저장 — 확대 비교용 */
      try { const el = await pg.$('#fxMarquee'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-01b-marquee.png`) }); } catch (e) { }
      /* 주요 지수 ~ (환율 마퀴) ~ 투자 캘린더 구간 비교 컷 — 지수 섹션을 화면 맨 위로 */
      try { await pg.evaluate(() => { const t = document.getElementById('idxSec'); if (t) window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY - 8); }); await pg.waitForTimeout(350); await shot(pg, `${PREFIX}-${tag}-01c-home-index`); await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(150); } catch (e) { }
      const mq = await pg.evaluate(async () => {
        const w = document.getElementById('fxMarquee'), t = document.getElementById('fxmTrack'), v = document.getElementById('fxmView');
        if (!w || !t) return null;
        const items = t.querySelectorAll('.fxm-i'); const grps = t.querySelectorAll('.fxm-grp');
        const tf = () => { const m = getComputedStyle(t).transform; if (!m || m === 'none') return 0; const a = m.match(/matrix\(([^)]+)\)/); return a ? +a[1].split(',')[4] : 0; };
        const x0 = tf(); await new Promise(r => setTimeout(r, 600)); const x1 = tf();
        w.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise(r => setTimeout(r, 80));
        const p0 = tf(); await new Promise(r => setTimeout(r, 500)); const p1 = tf();
        w.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        /* AI 브리핑 잔재 0 */
        const aiLeft = !!document.querySelector('#aiBrief,#aiBot,#aiSeat,#aiDots,#aiNext,#aiText,#briefTts,#idxAiMore,.ai-sec');
        const order = [...document.querySelectorAll('#view-home > .sec, #view-home > .fxm')].map(e => e.id || e.className.split(' ').slice(0, 2).join('.'));
        return { w: Math.round(w.getBoundingClientRect().width), h: Math.round(w.getBoundingClientRect().height), items: items.length, grps: grps.length, date: (document.getElementById('fxmDate') || {}).textContent, moved: +(x1 - x0).toFixed(1), pausedDelta: +(p1 - p0).toFixed(2), dur: getComputedStyle(t).animationDuration, anim: getComputedStyle(t).animationName, overflow: document.documentElement.scrollWidth - window.innerWidth, aiLeft, order };
      });
      R['marquee_' + tag] = mq;
      console.log('MARQ', tag, JSON.stringify(mq));
      /* 검색 — 순위 화면 + 탭 한 줄 */
      await view(pg, 'search', 1600);
      await shot(pg, `${PREFIX}-${tag}-02-search`);
      const tabs = await pg.evaluate(() => {
        const row = document.getElementById('srchTabsRow'); if (!row) return null;
        const bs = [...row.querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return { t: b.textContent.trim(), l: Math.round(r.left), r: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
        const sep = row.querySelector('.srch-sep').getBoundingClientRect();
        const go = document.getElementById('searchGo').getBoundingClientRect();
        const inp = document.getElementById('searchInput').getBoundingClientRect();
        return { sw: row.scrollWidth, cw: row.clientWidth, oneRow: new Set(bs.map(b => b.top)).size === 1, clipped: bs.some(b => b.l < 0 || b.r > window.innerWidth + 0.5), bs, sep: { w: +sep.width.toFixed(1), h: Math.round(sep.height), between: Math.round(sep.left) }, go: { w: Math.round(go.width), h: Math.round(go.height), inside: go.right <= inp.right + 1 && go.left >= inp.left }, visited: document.getElementById('srchTabsRow').offsetHeight > 0 };
      });
      R['tabs_' + tag] = tabs; console.log('TABS', tag, JSON.stringify(tabs));
      /* 검색어 '삼성' — 필터 칩 · 리치 카드 */
      await pg.evaluate(() => { const i = document.getElementById('searchInput'); i.value = '삼성'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await pg.waitForTimeout(1500);
      await shot(pg, `${PREFIX}-${tag}-03-search-q`);
      const q = await pg.evaluate(() => {
        const cards = [...document.querySelectorAll('#searchResults .sx')];
        const first = cards[0];
        const cs = first ? getComputedStyle(first) : null;
        return { n: cards.length, sum: (document.querySelector('.sx-sum') || {}).textContent, chips: [...document.querySelectorAll('.sx-chip')].map(b => b.textContent), cols: (document.querySelector('.sx-cols') || {}).className, firstPx: first && (first.querySelector('.px') || {}).textContent, firstCh: first && (first.querySelector('.ch') || {}).textContent, firstState: first && (first.querySelector('.sx-state') || {}).textContent, heart: first && (first.querySelector('.sx-heart') || {}).textContent, dashCards: cards.filter(c => ((c.querySelector('.px') || {}).textContent || '').trim() === '—').length, grid: cs ? cs.display : null, over: document.documentElement.scrollWidth - window.innerWidth };
      });
      R['q_' + tag] = q; console.log('Q', tag, JSON.stringify(q));
      /* ♡ 토글 — 관심 담기(폴더 팝오버) 또는 해제 동작 확인은 상태 변화만 본다 */
      const heart = await pg.evaluate(async () => {
        const b = document.querySelector('#searchResults .sx-heart'); if (!b) return null;
        const before = b.classList.contains('on'); b.click(); await new Promise(r => setTimeout(r, 250));
        const pop = !!document.querySelector('.fd-pop'); const popTxt = (document.querySelector('.fd-pop') || {}).textContent || '';
        document.body.click(); await new Promise(r => setTimeout(r, 120));
        return { before, pop, popTxt: popTxt.slice(0, 60) };
      });
      R['heart_' + tag] = heart; console.log('HEART', tag, JSON.stringify(heart));
      if (tag === 'm390-light' || tag === 'd1280-light') {
        /* 칩 필터 — ETF */
        let hasEtf = await pg.evaluate(() => !!document.querySelector('.sx-chip[data-chip="ETF"]'));
        if (!hasEtf) { await pg.evaluate(() => { const i = document.getElementById('searchInput'); i.value = 'KODEX'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await pg.waitForTimeout(1400); await shot(pg, `${PREFIX}-${tag}-03b-search-kodex`); }
        const chip = await pg.evaluate(async () => { const b = document.querySelector('.sx-chip[data-chip="ETF"]'); if (!b) return null; b.click(); await new Promise(r => setTimeout(r, 500));
          const on = (document.querySelector('.sx-chip.on') || {}).textContent; const names = [...document.querySelectorAll('#searchResults .sx .nm-t')].slice(0, 6).map(e => e.textContent); return { on, n: document.querySelectorAll('#searchResults .sx').length, names }; });
        R['chipEtf_' + tag] = chip; console.log('CHIP-ETF', tag, JSON.stringify(chip));
        await shot(pg, `${PREFIX}-${tag}-04-search-etf`);
        await pg.evaluate(() => { const b = document.querySelector('.sx-chip[data-chip="전체"]'); if (b) b.click(); });
        await pg.waitForTimeout(300);
      }
      /* 해외 결과 — '애플' */
      if (tag === 'm390-light' || tag === 'd1280-light') {
        await pg.evaluate(() => { const i = document.getElementById('searchInput'); i.value = '애플'; i.dispatchEvent(new Event('input', { bubbles: true })); });
        await pg.waitForTimeout(1300); await shot(pg, `${PREFIX}-${tag}-05-search-us`);
        R['us_' + tag] = await pg.evaluate(() => ({ n: document.querySelectorAll('#searchResults .sx').length, us: document.querySelectorAll('#searchResults .sx.us-row').length, cols: (document.querySelector('.sx-cols') || {}).className, px: [...document.querySelectorAll('#searchResults .sx .px')].slice(0, 3).map(e => e.textContent) }));
        console.log('USQ', tag, JSON.stringify(R['us_' + tag]));
      }
      /* 빈 결과 */
      await pg.evaluate(() => { const i = document.getElementById('searchInput'); i.value = 'zzzzqq'; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await pg.waitForTimeout(1300); await shot(pg, `${PREFIX}-${tag}-06-search-empty`);
      R['empty_' + tag] = await pg.evaluate(() => ({ has: !!document.querySelector('.sx-empty'), sug: document.querySelectorAll('.sx-sug-b').length, txt: (document.querySelector('.sx-empty h3') || {}).textContent }));
      console.log('EMPTY', tag, JSON.stringify(R['empty_' + tag]));
      /* 검색 실행 버튼 — '카카오' 입력 후 돋보기 클릭 */
      if (tag === 'm390-light') {
        await pg.evaluate(() => { const i = document.getElementById('searchInput'); i.value = '카카오'; i.dispatchEvent(new Event('input', { bubbles: true })); });
        await pg.waitForTimeout(400);
        await pg.click('#searchGo'); await pg.waitForTimeout(900);
        await shot(pg, `${PREFIX}-${tag}-07-search-go`);
        R['go_' + tag] = await pg.evaluate(() => ({ blur: document.activeElement !== document.getElementById('searchInput'), n: document.querySelectorAll('#searchResults .sx').length, first: (document.querySelector('#searchResults .sx .nm-t') || {}).textContent }));
        console.log('GO', tag, JSON.stringify(R['go_' + tag]));
      }
      await ctx.close();
    }
    /* ── 가격 '—' 회귀 시나리오: 저장된 순위 캐시(가격 없음) + 시세 API 빈 응답 ── */
    {
      const seed = STOCKS.map(([code, name, px, prev, mkt]) => ({ code, name, price: px, rate: +(((px - prev) / prev) * 100).toFixed(2), market: mkt }));
      const noPrice = seed.map(x => ({ code: x.code, name: x.name, origin: 'view+value', fill: '' }));
      const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme: 'light', blockQuote: true });
      await pg.addInitScript(([items, at]) => { try { localStorage.setItem('rankCacheV2', JSON.stringify({ at, data: { '조회수': items }, stale: {} })); } catch (e) { } }, [noPrice, Date.now() - 120000]);
      await boot(pg, 'light');
      await view(pg, 'search', 700);
      await shot(pg, `${PREFIX}-regress-cache-early`);
      /* 배경 순위 재조회(가격 포함)가 끝나고 화면 숫자가 채워질 때까지 */
      await pg.waitForFunction(() => { const el = document.querySelector('#searchResults .sr .px'); return el && !/—/.test(el.textContent); }, null, { timeout: 12000 }).catch(() => { });
      await pg.waitForTimeout(600);
      await shot(pg, `${PREFIX}-regress-cache-late`);
      const rg = await pg.evaluate(() => [...document.querySelectorAll('#searchResults .sr[data-code]')].slice(0, 4).map(el => ({ code: el.dataset.code, px: (el.querySelector('.px') || {}).textContent, ch: (el.querySelector('.ch') || {}).textContent })));
      R.regressPrice = rg; console.log('REGRESS-PRICE', JSON.stringify(rg));
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1805-report.json'), JSON.stringify({ R, errors }, null, 1));
  }
  /* ══ [v18.0.6] 리비 로봇 복구 · 뉴스/관심/계좌 리뉴얼 QA ══════════════════════
     node tests/mint-shots.mjs <outDir> v1806 <prefix>
     ① 홈 — 리비 로봇 복구 + 인사 컴팩트 높이 · 환율 마퀴 속도(px/s)·연한 민트 태그·탭 시트
     ② 홈 — 실시간 뉴스 리뉴얼 높이 · 홈 환율 카드 섹션 삭제 · 환율 알림은 내 계좌로 이동
     ③ 관심종목 — 폴더 필 바·툴바·슬림 요약·새 카드 목록(라이트/다크/1280/360)·편집/선택 모드
     ④ 내 계좌 — 컴팩트 총자산 박스 높이 · 390 한 화면 구성 */
  if (MODE === 'v1806') {
    const R = {};
    const runs = [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['d1280-dark', { width: 1280, height: 800 }, 'dark'], ['m360-light', { width: 360, height: 780 }, 'light']];
    for (const [tag, vp, theme] of runs) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      await view(pg, 'home', 2200);
      await pg.waitForFunction(() => document.querySelectorAll('#fxmTrack .fxm-i').length > 0, null, { timeout: 9000 }).catch(() => { });
      await pg.waitForTimeout(900);
      await shot(pg, `${PREFIX}-${tag}-01-home`);
      try { const el = await pg.$('#homeHello'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-01a-hello.png`) }); } catch (e) { }
      try { const el = await pg.$('#fxMarquee'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-01b-marquee.png`) }); } catch (e) { }
      if (theme === 'light' && /m390/.test(tag)) await shot(pg, `${PREFIX}-${tag}-01-home-full`, true);
      /* ① 홈 인사 — 리비 로봇 복구 + 컴팩트 높이 */
      const hello = await pg.evaluate(() => {
        const R2 = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
        const hh = document.getElementById('homeHello'), bot = document.getElementById('helloBot'), bub = hh && hh.querySelector('.hello-bubble');
        const mib = bot && bot.querySelector('svg.mib');
        const t = document.getElementById('homeGreet'), s = document.getElementById('homeSub'), se = document.getElementById('homeSess');
        return { hello: R2(hh), bot: R2(bot), bubble: R2(bub), hasMib: !!mib, otherSvg: !!(bot && bot.querySelector('svg:not(.mib)')),
          mibIds: mib ? [...mib.querySelectorAll('[id]')].map(e => e.id).join(',') : '', mibPaths: mib ? mib.querySelectorAll('path,rect,ellipse,circle').length : 0,
          title: t ? { fs: getComputedStyle(t).fontSize, h: Math.round(t.getBoundingClientRect().height) } : null,
          sub: R2(s), sess: R2(se), bubPad: bub ? getComputedStyle(bub).padding : null,
          aiGone: !document.querySelector('#aiBot,#aiBrief,#briefTts,#aiSec'),
          hasAnim: mib ? getComputedStyle(mib).animationName : null };
      });
      R['hello_' + tag] = hello; console.log('HELLO', tag, JSON.stringify(hello));
      /* ② 환율 마퀴 — 속도 px/s · 색 · 클릭 시트 */
      const mq = await pg.evaluate(async () => {
        const w = document.getElementById('fxMarquee'), t = document.getElementById('fxmTrack'), tagEl = w && w.querySelector('.fxm-tag');
        if (!w || !t) return null;
        const tf = () => { const m = getComputedStyle(t).transform; if (!m || m === 'none') return 0; const a = m.match(/matrix\(([^)]+)\)/); return a ? +a[1].split(',')[4] : 0; };
        const cs = getComputedStyle(t);
        const dur = parseFloat(cs.animationDuration) || 0;
        const x0 = tf(); await new Promise(r => setTimeout(r, 700)); const x1 = tf();
        const measured = +(((x0 - x1) / 0.7)).toFixed(2);
        w.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); await new Promise(r => setTimeout(r, 100));
        const p0 = tf(); await new Promise(r => setTimeout(r, 450)); const p1 = tf();
        w.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        const tg = tagEl ? getComputedStyle(tagEl) : null;
        return { h: Math.round(w.getBoundingClientRect().height), w: Math.round(w.getBoundingClientRect().width), dur, anim: cs.animationName,
          trackW: Math.round(t.scrollWidth), halfW: Math.round(t.scrollWidth / 2), cssPs: dur ? +(t.scrollWidth / 2 / dur).toFixed(2) : 0, measured, pausedDelta: +(p1 - p0).toFixed(2),
          items: t.querySelectorAll('.fxm-i').length, grps: t.querySelectorAll('.fxm-grp').length,
          tagBg: tg ? (tg.backgroundImage !== 'none' ? tg.backgroundImage : tg.backgroundColor) : null, tagColor: tg ? tg.color : null,
          date: (document.getElementById('fxmDate') || {}).textContent };
      });
      R['marquee_' + tag] = mq; console.log('MARQ', tag, JSON.stringify(mq));
      if (/m390-light|d1280-light/.test(tag)) {
        await pg.evaluate(() => { const b = document.querySelector('#fxmTrack .fxm-i'); if (b) b.click(); });
        await pg.waitForTimeout(600);
        await shot(pg, `${PREFIX}-${tag}-01d-fx-sheet`);
        R['fxsheet_' + tag] = await pg.evaluate(() => { const g = document.getElementById('liteGate'); const b = document.getElementById('liteBody');
          return { open: !!(g && !g.hidden), title: (document.getElementById('liteTitle') || {}).textContent, txt: ((b && b.textContent) || '').replace(/\s+/g, ' ').trim().slice(0, 140), btns: [...document.querySelectorAll('#liteBody button')].map(x => x.textContent.trim()), canvas: !!(b && b.querySelector('canvas')) }; });
        console.log('FXSHEET', tag, JSON.stringify(R['fxsheet_' + tag]));
        await pg.evaluate(() => { const x = document.getElementById('liteClose'); if (x) x.click(); });
        await pg.waitForTimeout(250);
      }
      /* ③ 실시간 뉴스 — 높이·구성 / 홈 환율 카드 삭제 */
      await pg.evaluate(() => { const s = document.getElementById('homeNews'); const sec = s && s.closest('.sec'); if (sec) window.scrollTo(0, Math.max(0, window.scrollY + sec.getBoundingClientRect().top - 76)); });
      await pg.waitForTimeout(450);
      await shot(pg, `${PREFIX}-${tag}-02-home-news`);
      try { const el = await pg.$('#homeNews'); if (el) { const sec = await el.evaluateHandle(e => e.closest('.sec')); await sec.asElement().screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-02a-news-sec.png`) }); } } catch (e) { }
      await pg.evaluate(() => window.scrollTo(0, 0)); await pg.waitForTimeout(200);
      const nw = await pg.evaluate(() => {
        const host = document.getElementById('homeNews'); if (!host) return null;
        const panel = host.closest('.news-panel');
        const links = [...host.querySelectorAll('a')];
        const lead = host.querySelector('.hnl-lead,.hn-lead');
        const more = document.getElementById('hnMore');
        const after = (() => { const sec = host.closest('.sec'); const nx = sec && sec.nextElementSibling; return nx ? (nx.querySelector('.sec-title') || {}).textContent : null; })();
        return { panelH: panel ? Math.round(panel.getBoundingClientRect().height) : null, secH: Math.round(host.closest('.sec').getBoundingClientRect().height),
          links: links.length, lead: !!lead, leadH: lead ? Math.round(lead.getBoundingClientRect().height) : 0,
          items: links.filter(a => a !== lead).map(a => Math.round(a.getBoundingClientRect().height)),
          more: !!more, moreTxt: more ? more.textContent.trim() : '', moreH: more ? Math.round(more.getBoundingClientRect().height) : 0,
          times: links.slice(0, 4).map(a => ((a.querySelector('.hnl-time,.hn-time') || {}).textContent || '')),
          press: links.slice(0, 4).map(a => ((a.querySelector('.hnl-press,.hn-p') || {}).textContent || '').trim()),
          titles: links.slice(0, 4).map(a => { const e = a.querySelector('.hnl-t,.hnl-h,.hn-t'); return { t: ((e || {}).textContent || '').slice(0, 30), h: e ? Math.round(e.getBoundingClientRect().height) : 0, clip: e ? e.scrollWidth - e.clientWidth : 0 }; }),
          fxGone: !document.getElementById('fxRow') && !document.getElementById('fxStatus') && !document.getElementById('fxPrev'),
          fxText: /30여 개 통화/.test(document.getElementById('view-home').textContent),
          fxAlertHome: !!document.querySelector('#view-home #fxAlertBox'), nextSecAfterNews: after, order: [...document.querySelectorAll('#view-home > .sec, #view-home > .fxm')].map(e => e.id || String(e.className).split(' ').slice(0, 2).join('.')) };
      });
      R['news_' + tag] = nw; console.log('NEWS', tag, JSON.stringify(nw));
      /* ④ 관심종목 — 전면 리뉴얼 */
      await view(pg, 'watch', 1100);
      await shot(pg, `${PREFIX}-${tag}-03-watch`);
      try { const el = await pg.$('#watchWrap'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-03a-watch-wrap.png`) }); } catch (e) { }
      const wl = await pg.evaluate(() => {
        const w = document.getElementById('watchWrap'); if (!w) return null;
        const tabs = document.getElementById('wlTabs') || (w.querySelector('[data-t]') && w.querySelector('[data-t]').parentElement);
        const tools = w.querySelector('.wltools,.wl-tools');
        const sum = w.querySelector('.wls,.wl-stats');
        const rows = [...w.querySelectorAll('.wlr')];
        const tb = document.getElementById('tabbar');
        const tabTop = tb && tb.offsetHeight ? tb.getBoundingClientRect().top : null;
        const out = (row) => { const rc = row.getBoundingClientRect(); const o = []; row.querySelectorAll('*').forEach(el => { const b = el.getBoundingClientRect(); if (b.width && b.height && (b.right > rc.right + 0.6 || b.left < rc.left - 0.6)) o.push(String(el.className).slice(0, 18)); }); return o.slice(0, 4); };
        const R2 = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), sw: el.scrollWidth, cw: el.clientWidth }; };
        return { tabs: R2(tabs), tools: R2(tools), toolsBtns: tools ? [...tools.querySelectorAll('button')].map(b => b.textContent.trim()) : [],
          sum: R2(sum), rows: rows.length, rowH: rows.length ? rows.map(r => Math.round(r.getBoundingClientRect().height)) : [...w.querySelectorAll('#watchBody tr')].map(r => Math.round(r.getBoundingClientRect().height)), trs: w.querySelectorAll('#watchBody tr').length, rowClip: rows.slice(0, 4).map(out),
          table: !!w.querySelector('table'), folderPill: w.querySelectorAll('.wl-fd').length, tgtInputs: w.querySelectorAll('.tgt-wrap input').length,
          first: rows[0] ? { nm: ((rows[0].querySelector('.nm-t,.wlr-nm') || {}).textContent || '').trim(), px: ((rows[0].querySelector('.wlr-px,.px') || {}).textContent || '').trim(), ch: ((rows[0].querySelector('.wlr-ch,.ch') || {}).textContent || '').trim(), cdl: !!rows[0].querySelector('svg.cdl,.cdl-td svg'), act: rows[0].querySelectorAll('button').length } : null,
          lastRowToTab: rows.length && tabTop != null ? Math.round(tabTop - rows[rows.length - 1].getBoundingClientRect().bottom) : null,
          wrapPB: getComputedStyle(w).paddingBottom, over: document.documentElement.scrollWidth - window.innerWidth };
      });
      R['watch_' + tag] = wl; console.log('WATCH', tag, JSON.stringify(wl));
      if (/m390-light|d1280-light|m360-light/.test(tag)) {
        /* 편집 모드 → 선택 모드 */
        const ed = await pg.evaluate(async () => { const b0 = document.getElementById('wlEdit'); if (!b0) return { noEdit: true }; b0.click(); await new Promise(r => setTimeout(r, 350));
          const tb = document.querySelector('.wltools,.wl-tools'); const btns = tb ? [...tb.querySelectorAll('button')].map(x => ({ id: x.id, t: x.textContent.trim() })) : [];
          const b = document.getElementById('wlEdit');
          return { btns, editMode: !!(b && (/완료/.test(b.textContent) || b.classList.contains('on'))), sw: tb ? tb.scrollWidth : 0, cw: tb ? tb.clientWidth : 0 }; });
        R['watchEdit_' + tag] = ed; console.log('WATCH-EDIT', tag, JSON.stringify(ed));
        await shot(pg, `${PREFIX}-${tag}-03b-watch-edit`);
        const sel = await pg.evaluate(async () => { const b = document.getElementById('wlSel'); if (!b) return { noSel: true }; b.click(); await new Promise(r => setTimeout(r, 350));
          return { cks: document.querySelectorAll('#watchWrap input[data-sel]').length, bar: (document.querySelector('.wl-selbar') || {}).textContent ? document.querySelector('.wl-selbar').textContent.replace(/\s+/g, ' ').trim() : '' }; });
        R['watchSel_' + tag] = sel; console.log('WATCH-SEL', tag, JSON.stringify(sel));
        await shot(pg, `${PREFIX}-${tag}-03c-watch-select`);
        await pg.evaluate(async () => { const x = document.getElementById('wlSelX'); if (x) x.click(); await new Promise(r => setTimeout(r, 250)); const e = document.getElementById('wlEdit'); if (e) e.click(); });
        await pg.waitForTimeout(350);
        /* 목표가 버튼 → 모달 */
        const tg2 = await pg.evaluate(async () => { const b = document.querySelector('#watchWrap .wlr-tgt[data-wt], #watchWrap .wl-tgt[data-wt], #watchWrap .wlr-act[data-wt]'); if (!b) return { none: true }; b.click(); await new Promise(r => setTimeout(r, 350));
          const g = document.getElementById('liteGate'); const res = { open: !!(g && !g.hidden), title: (document.getElementById('liteTitle') || {}).textContent, inputs: document.querySelectorAll('#liteBody input').length }; const x = document.getElementById('liteClose'); if (x) x.click(); return res; });
        R['watchTgt_' + tag] = tg2; console.log('WATCH-TGT', tag, JSON.stringify(tg2));
        await pg.waitForTimeout(200);
      }
      /* ⑤ 내 계좌 — 컴팩트 총자산 박스 */
      await view(pg, 'account', 1500);
      await shot(pg, `${PREFIX}-${tag}-04-account`);
      try { const el = await pg.$('#acctHeroPanel'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-04a-account-hero.png`) }); } catch (e) { }
      const ac = await pg.evaluate(() => {
        const R2 = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
        const LI = (el) => { if (!el) return null; const cs = getComputedStyle(el); const b = el.getBoundingClientRect(); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; return { h: Math.round(b.height), lines: Math.max(1, Math.round((b.height - 1) / lh)), fs: +parseFloat(cs.fontSize).toFixed(1), lh: +lh.toFixed(1) }; };
        const hero = document.getElementById('acctHeroPanel');
        const bar = document.querySelector('#acctBar .acct-bar, #acctBar > *');
        const holds = [...document.querySelectorAll('#view-account .sec-title')].find(e => /보유 종목/.test(e.textContent));
        const sub = hero && hero.querySelector('.ah-sub,.ah-line,.ah-stats');
        const kids = sub ? [...sub.children].map(k => { const b = k.getBoundingClientRect(); return { t: k.textContent.replace(/\s+/g, ' ').trim().slice(0, 20), top: Math.round(b.top), h: Math.round(b.height), left: Math.round(b.left), right: Math.round(b.right), w: Math.round(b.width) }; }) : [];
        const subW = sub ? Math.round(sub.getBoundingClientRect().width) : null;
        return { hero: R2(hero), bar: R2(bar), kids, subW,
          heroKids: hero ? [...hero.children].map(c => ({ c: String(c.className).slice(0, 22), h: Math.round(c.getBoundingClientRect().height), lines: LI(c).lines, top: Math.round(c.getBoundingClientRect().top) })) : [],
          assets: LI(document.getElementById('acctAssets')), pnl: LI(document.getElementById('acctPnl')), rate: LI(document.getElementById('acctRate')), cash: LI(document.getElementById('acctCash')),
          k: LI(hero && hero.querySelector('.ah-k')), cashRow: R2(hero && hero.querySelector('.ah-cash-row')), policy: LI(document.getElementById('cashPolicyHint')),
          sameRow: kids.length ? new Set(kids.map(k => k.top)).size === 1 : null, rowRight: kids.length ? Math.max(...kids.map(k => k.right)) : null,
          holdsTop: holds ? Math.round(holds.getBoundingClientRect().top) : null, firstHoldBottom: (() => { const tr = document.querySelector('#holdBody tr'); return tr ? Math.round(tr.getBoundingClientRect().bottom) : null; })(),
          vh: window.innerHeight, holdVisible: holds ? holds.getBoundingClientRect().top < window.innerHeight : false,
          fxAlertAcct: (() => { const b = document.getElementById('fxAlertBox'); if (!b) return null; const sec = b.closest('.sec'); return { inView: !!b.closest('#view-account'), inAcctFx: !!b.closest('#acctFxSec'), txt: (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50), h: Math.round(b.getBoundingClientRect().height) }; })(),
          over: document.documentElement.scrollWidth - window.innerWidth };
      });
      R['account_' + tag] = ac; console.log('ACCOUNT', tag, JSON.stringify(ac));
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1806-report.json'), JSON.stringify({ R, errors }, null, 1));
  }
  /* ══ [v18.0.7] 계좌·미리보기·종목상세 전면 리뉴얼 + 탭바 겹침 수정 QA ══════════
     node tests/mint-shots.mjs <outDir> v1807 <prefix>
     ① 내 계좌 — 거래 계좌 박스 슬림 높이 · 총자산 글자 크기 · 평가손익/수익률/예수금 간격
     ② 종목 미리보기 바텀시트 — 중복 헤더 제거 · 가격/상태 · 차트(그라데이션·점선) · 6지표 한 화면 · 액션바 색
     ③ 종목 세부화면 — 히어로·툴바 한 줄·시세 매트릭스·거래소 스트립·거래바
     ④ 탭바 전수 검사 — 10개 탭 각각 전환·스크롤: 헤더 아래 딱 붙음(0px)·첫 콘텐츠 가림 0·불투명 배경 */
  if (MODE === 'v1807') {
    const R = {};
    const runs = [['m390-light', { width: 390, height: 844 }, 'light'], ['m390-dark', { width: 390, height: 844 }, 'dark'], ['d1280-light', { width: 1280, height: 800 }, 'light'], ['m360-light', { width: 360, height: 780 }, 'light']];
    const TABS = ['summary', 'chart', 'asking', 'sise', 'ai', 'backtest', 'news', 'investor', 'consensus', 'finance'];
    for (const [tag, vp, theme] of runs) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);

      /* ① 내 계좌 */
      await view(pg, 'account', 1600);
      await shot(pg, `${PREFIX}-${tag}-01-account`);
      try { const el = await pg.$('#acctBar .acct-bar'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-01a-acctbar.png`) }); } catch (e) { }
      try { const el = await pg.$('#acctHeroPanel'); if (el) await el.screenshot({ path: path.join(OUT, `${PREFIX}-${tag}-01b-accthero.png`) }); } catch (e) { }
      const acct = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: Math.round(b.top), bottom: Math.round(b.bottom), sw: el.scrollWidth, cw: el.clientWidth }; };
        const bar = document.querySelector('#acctBar .acct-bar');
        const hero = document.getElementById('acctHeroPanel');
        const big = document.getElementById('acctAssets');
        const sub = hero && hero.querySelector('.ah-sub');
        const kids = sub ? [...sub.children].map(k => { const b = k.getBoundingClientRect(); return { t: k.textContent.replace(/\s+/g, ' ').trim().slice(0, 24), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), top: Math.round(b.top), h: Math.round(b.height) }; }) : [];
        const gaps = []; for (let i = 1; i < kids.length; i++) gaps.push(Math.round(kids[i].l - kids[i - 1].r));
        const gsBig = big ? getComputedStyle(big) : null;
        const bb = big ? big.getBoundingClientRect() : null;
        const lh = gsBig ? (parseFloat(gsBig.lineHeight) || parseFloat(gsBig.fontSize) * 1.2) : 0;
        return {
          bar: rr(bar), barKids: bar ? [...bar.children].map(c => ({ c: String(c.className).slice(0, 20), h: Math.round(c.getBoundingClientRect().height), top: Math.round(c.getBoundingClientRect().top), sw: c.scrollWidth, cw: c.clientWidth })) : [],
          barBtns: bar ? [...bar.querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return { id: b.id, t: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; }) : [],
          barOverflow: bar ? bar.scrollWidth - bar.clientWidth : null,
          hero: rr(hero), big: big ? { fs: +parseFloat(gsBig.fontSize).toFixed(1), h: Math.round(bb.height), lines: Math.max(1, Math.round((bb.height - 1) / lh)), w: Math.round(bb.width), txt: big.textContent } : null,
          sub: rr(sub), kids, gaps, sameRow: kids.length ? new Set(kids.map(k => k.top)).size === 1 : null,
          cashRow: rr(hero && hero.querySelector('.ah-cash-row')), policy: rr(document.getElementById('cashPolicyHint')),
          over: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      R['acct_' + tag] = acct; console.log('ACCT', tag, JSON.stringify(acct));

      /* ② 종목 미리보기 바텀시트 */
      await view(pg, 'search', 1500);
      await pg.waitForFunction(() => !!document.querySelector('#searchResults [data-code], #searchResults .sx, #searchResults .sr'), null, { timeout: 9000 }).catch(() => { });
      await pg.evaluate(() => { const el = document.querySelector('#searchResults [data-code], #searchResults .sx, #searchResults .sr'); if (el) el.click(); });
      await pg.waitForTimeout(1800);
      await pg.waitForFunction(() => { const b = document.getElementById('stockSideBody'); return b && b.querySelector('.sp2, .ssp-identity'); }, null, { timeout: 8000 }).catch(() => { });
      await pg.waitForFunction(() => { const b = document.getElementById('stockSideBody'); return !!(b && b.querySelector('.sp2-chart svg, .ssp-chart svg')); }, null, { timeout: 6000 }).catch(() => { });
      await pg.waitForTimeout(600);
      await shot(pg, `${PREFIX}-${tag}-02-preview`);
      const pv = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left) }; };
        const panel = document.getElementById('stockSidePanel'), body = document.getElementById('stockSideBody');
        if (!panel || panel.hidden) return { open: false };
        const txt = (sel) => { const e = panel.querySelector(sel); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; };
        const svg = body.querySelector('.sp2-chart svg');
        const statEls = [...body.querySelectorAll('.sp2-st, .ssp-stat')];
        const bodyR = body.getBoundingClientRect();
        const lastStat = statEls[statEls.length - 1];
        const actions = panel.querySelector('#stockSideActions, .stock-side-actions');
        const btn = actions && actions.querySelector('#stockSideTrade, .stock-side-trade');
        const btnCs = btn ? getComputedStyle(btn) : null;
        const head = panel.querySelector('#stockSideHead, .stock-side-head');
        return {
          open: !panel.hidden && panel.classList.contains('open'), panel: rr(panel), head: rr(head),
          heading: txt('#stockSideHeading'), kicker: !!panel.querySelector('.stock-side-kicker'), dupPreview: /미리보기/.test((head || {}).textContent || ''),
          star: !!panel.querySelector('#stockSideStar'), close: !!panel.querySelector('#stockSideClose'),
          body: rr(body), bodyScrollH: body.scrollHeight, bodyClientH: body.clientHeight,
          price: (() => { const e = body.querySelector('.sp2-price, .ssp-price'); if (!e) return null; const cs = getComputedStyle(e); return { txt: e.textContent.trim(), fs: +parseFloat(cs.fontSize).toFixed(1), tnum: cs.fontVariantNumeric }; })(),
          chg: txt('.sp2-chg, .ssp-change'), status: txt('.sp2-status, .ssp-live-label'),
          chartSvg: !!svg, grad: !!(svg && svg.querySelector('linearGradient')), dashed: !!(svg && svg.querySelector('[stroke-dasharray]')),
          rangeBar: !!body.querySelector('.sp2-rangebar, .ssp-range-track'),
          statN: statEls.length, statCols: statEls.length ? getComputedStyle(statEls[0].parentElement).gridTemplateColumns.split(' ').length : 0,
          statBottom: lastStat ? Math.round(lastStat.getBoundingClientRect().bottom) : null, bodyBottom: Math.round(bodyR.bottom),
          statsVisible: lastStat ? lastStat.getBoundingClientRect().bottom <= bodyR.bottom + 0.5 : false,
          actions: rr(actions), tradeBg: btnCs ? (btnCs.backgroundImage !== 'none' ? btnCs.backgroundImage : btnCs.backgroundColor) : null,
          tradeColor: btnCs ? btnCs.color : null, detailExists: !!panel.querySelector('#stockSideDetail'),
          over: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      R['preview_' + tag] = pv; console.log('PREVIEW', tag, JSON.stringify(pv));
      await pg.evaluate(() => { const x = document.getElementById('stockSideClose'); if (x) x.click(); });
      await pg.waitForTimeout(400);

      /* ③ 종목 세부화면 — 상단 히어로·툴바·시세 매트릭스·거래소 스트립·거래바 */
      await pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await pg.waitForTimeout(2400);
      await pg.evaluate(() => window.scrollTo(0, 0));
      await pg.waitForTimeout(300);
      await shot(pg, `${PREFIX}-${tag}-03-detail-top`);
      const det = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
        const root = document.getElementById('stockDetailScreen');
        const hero = root.querySelector('.stock-overview-panel');
        const q = (s) => root.querySelector(s);
        const price = q('#dPrice'), chg = q('#dChange'), src = q('#dSrc'), live = q('#dLive'), meta = q('.sd-meta');
        const tools = [...root.querySelectorAll('.d-toolbar .d-tool')];
        const tb = q('.d-toolbar');
        const stats = q('#dStats'), stCells = [...root.querySelectorAll('#dStats .st')];
        const ex = q('#exRow'), exBoxes = [...root.querySelectorAll('#exRow .ex-box')];
        const buy = q('#dBuyEntry'), sell = q('#dSellEntry'), hist = q('#dOrderHistoryEntry');
        const back = q('#sdBack'); const memoTop = q('#memoTopBtn');
        return {
          hero: rr(hero), back: rr(back), memoTop: rr(memoTop),
          name: (q('#dName') || {}).textContent, code: (q('#dCode') || {}).textContent,
          price: price ? { fs: +parseFloat(getComputedStyle(price).fontSize).toFixed(1), txt: price.textContent, tnum: getComputedStyle(price).fontVariantNumeric } : null,
          chg: chg ? { h: Math.round(chg.getBoundingClientRect().height), txt: chg.textContent.replace(/\s+/g, ' ').trim(), fs: +parseFloat(getComputedStyle(chg).fontSize).toFixed(1) } : null,
          src: src ? { txt: src.textContent, hidden: src.hidden, h: Math.round(src.getBoundingClientRect().height) } : null,
          live: live ? { txt: live.textContent.replace(/\s+/g, ' ').trim(), h: Math.round(live.getBoundingClientRect().height) } : null,
          meta: meta ? { w: +meta.getBoundingClientRect().width.toFixed(1), h: +meta.getBoundingClientRect().height.toFixed(1), sw: meta.scrollWidth, cw: meta.clientWidth } : null, metaTxt: meta ? meta.textContent.replace(/\s+/g, ' ').trim().slice(0, 120) : null,
          toolN: tools.length, toolRows: [...new Set(tools.map(b => Math.round(b.getBoundingClientRect().top)))].length,
          toolLabs: tools.map(b => b.textContent.replace(/\s+/g, ' ').trim()), toolW: tools.map(b => Math.round(b.getBoundingClientRect().width)),
          toolH: tools.length ? Math.round(tools[0].getBoundingClientRect().height) : 0,
          toolbar: tb ? { sw: tb.scrollWidth, cw: tb.clientWidth, h: Math.round(tb.getBoundingClientRect().height), clip: tools.some(b => b.getBoundingClientRect().right > tb.getBoundingClientRect().right + 0.5) } : null,
          stats: stats ? { h: Math.round(stats.getBoundingClientRect().height), cols: getComputedStyle(stats).gridTemplateColumns.split(' ').length, n: stCells.length, cellH: stCells.length ? Math.round(stCells[0].getBoundingClientRect().height) : 0 } : null,
          ex: ex ? { h: Math.round(ex.getBoundingClientRect().height), n: exBoxes.length, boxH: exBoxes.length ? Math.round(exBoxes[0].getBoundingClientRect().height) : 0 } : null,
          trade: { buy: rr(buy), sell: rr(sell), hist: rr(hist), oneRow: buy && sell && hist ? Math.abs(buy.getBoundingClientRect().top - sell.getBoundingClientRect().top) < 1 && Math.abs(buy.getBoundingClientRect().top - hist.getBoundingClientRect().top) < 1 : null },
          infoPanel: rr(q('.info-panel')),
          over: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      R['detail_' + tag] = det; console.log('DETAIL', tag, JSON.stringify(det));

      /* ④ 탭바 겹침 전수 검사 — 10개 탭 각각 전환·스크롤·측정 */
      const tabRes = {};
      for (const key of TABS) {
        const exists = await pg.evaluate((k) => { const b = document.querySelector(`#stockDetailScreen .info-tabs button[data-info="${k}"]`); return b ? b.offsetParent !== null : false; }, key);
        if (!exists) { tabRes[key] = { missing: true }; continue; }
        await pg.evaluate((k) => { const b = document.querySelector(`#stockDetailScreen .info-tabs button[data-info="${k}"]`); if (b) b.click(); }, key);
        await pg.waitForTimeout(key === 'chart' || key === 'asking' || key === 'ai' || key === 'backtest' ? 2200 : 1200);
        const m = await pg.evaluate(async () => {
          const wait = (ms) => new Promise(r => setTimeout(r, ms));
          const tabs = document.querySelector('#stockDetailScreen .info-tabs');
          const panel = document.querySelector('#stockDetailScreen .info-panel');
          const hdr = document.querySelector('.site-header');
          const hdrR = hdr.getBoundingClientRect();
          const hdrBottom = hdrR.width < 320 ? 0 : Math.round(hdrR.bottom);
          const absTop = (el) => el.getBoundingClientRect().top + window.scrollY;
          const want = Math.max(0, absTop(panel) - hdrBottom);
          window.scrollTo(0, want);
          await wait(280);
          const tr = tabs.getBoundingClientRect();
          const cs = getComputedStyle(tabs);
          const body = document.getElementById('infoBody');
          const cc = document.getElementById('chartCard');
          let first = null;
          if (cc && !cc.hidden && cc.offsetParent !== null) first = cc;
          else if (body) { first = [...body.children].find(e => { const b = e.getBoundingClientRect(); return b.height > 4 && getComputedStyle(e).display !== 'none'; }) || null; }
          const fr = first ? first.getBoundingClientRect() : null;
          const bg = cs.backgroundColor;
          const rgba = (bg.match(/rgba?\(([^)]+)\)/) || ['', '0,0,0,0'])[1].split(',').map(Number);
          const alpha = rgba.length > 3 ? rgba[3] : 1;
          const panelCs = getComputedStyle(panel);
          window.__v1807want = want;
          return { hdrBottom, tabTop: +tr.top.toFixed(1), tabBottom: +tr.bottom.toFixed(1), tabH: Math.round(tr.height), gapAbove: +(tr.top - hdrBottom).toFixed(1), clamped: window.scrollY < want - 1,
            position: cs.position, zIndex: cs.zIndex, bg, alpha, backdrop: cs.backdropFilter || cs.webkitBackdropFilter || 'none', panelOverflow: panelCs.overflowY + '/' + panelCs.overflowX,
            firstCls: first ? (String(first.className).slice(0, 30) || first.id) : null, firstTop: fr ? +fr.top.toFixed(1) : null, firstH: fr ? Math.round(fr.height) : null, firstCovered: fr ? fr.top < tr.bottom - 0.5 : null, contentGap: fr ? +(fr.top - tr.bottom).toFixed(1) : null, firstText: first ? first.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) : null,
            scrollY: Math.round(window.scrollY), docH: document.documentElement.scrollHeight };
        });
        await pg.waitForTimeout(450);
        await shot(pg, `${PREFIX}-${tag}-04-tab-${key}`);
        /* 120px 더 스크롤해도 탭바가 헤더 아래 그 자리에 붙어 있는지(스티키 동작) */
        m.stuckAfter = await pg.evaluate(async () => {
          const wait = (ms) => new Promise(r => setTimeout(r, ms));
          const tabs = document.querySelector('#stockDetailScreen .info-tabs');
          const hdr = document.querySelector('.site-header'); const hdrR = hdr.getBoundingClientRect();
          const hdrBottom = hdrR.width < 320 ? 0 : Math.round(hdrR.bottom);
          window.scrollTo(0, (window.__v1807want || 0) + 120);
          await wait(240);
          return +((tabs.getBoundingClientRect().top) - hdrBottom).toFixed(1);
        });
        tabRes[key] = m;
      }
      R['tabs_' + tag] = tabRes;
      for (const k of Object.keys(tabRes)) console.log('TAB', tag, k, JSON.stringify(tabRes[k]));

      /* ⑤ 중하단(거래바/탭/사업요약) 캡처 — 요약 탭에서 거래바를 화면 위쪽으로 */
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="summary"]'); if (b) b.click(); });
      await pg.waitForTimeout(900);
      await pg.evaluate(() => { const t = document.getElementById('dBuyEntry'); if (t) window.scrollTo(0, Math.max(0, t.getBoundingClientRect().top + window.scrollY - 220)); });
      await pg.waitForTimeout(400);
      await shot(pg, `${PREFIX}-${tag}-05-detail-lower`);

      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1807-report.json'), JSON.stringify({ R, errors }, null, 1));
  }

  /* ══ [v18.1.0] 풀스크린 차트 · MTS 2컬럼 주문 화면 QA + 비교 캡처 ══════════ */
  if (MODE === 'v1808') {
    const R = {};
    const runs = [['390-light', { width: 390, height: 844 }, 'light'], ['390-dark', { width: 390, height: 844 }, 'dark'], ['1280-light', { width: 1280, height: 800 }, 'light'], ['360-light', { width: 360, height: 780 }, 'light']];
    for (const [tag, vp, theme] of runs) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const small = tag === '360-light';
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      await pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await pg.waitForTimeout(2300);
      /* ① 차트 전체화면 */
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="chart"]'); if (b) b.click(); });
      await pg.waitForTimeout(2300);
      if (!small) await shot(pg, `${PREFIX}-${tag}-chart`);
      const ch = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: +b.width.toFixed(1), h: +b.height.toFixed(1), top: Math.round(b.top), bottom: Math.round(b.bottom) }; };
        const seg = document.getElementById('tfSeg');
        const btns = [...seg.querySelectorAll('button')].map(b => { const q = b.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(b); const t = rg.getBoundingClientRect(); return { tf: b.dataset.tf, on: b.classList.contains('on'), w: +q.width.toFixed(1), textW: +t.width.toFixed(1), dc: +((t.left + t.width / 2) - (q.left + q.width / 2)).toFixed(1), inside: t.left >= q.left - 0.5 && t.right <= q.right + 0.5 }; });
        return { fs: document.body.classList.contains('dt-chart-fs'), hdr: getComputedStyle(document.querySelector('.site-header')).display, tabbar: getComputedStyle(document.getElementById('tabbar')).display, view: rr(document.getElementById('view-trade')), hero: rr(document.querySelector('#stockDetailScreen .stock-overview-panel')), tabs: rr(document.querySelector('#stockDetailScreen .info-tabs')), canvas: rr(document.getElementById('chart')), bot: rr(document.querySelector('#chartCard .ct-bot')), seg: rr(seg), btns, allInside: btns.every(b => b.inside && Math.abs(b.dc) < 0.6), maxDc: Math.max(...btns.map(b => Math.abs(b.dc))), over: document.documentElement.scrollWidth - window.innerWidth };
      });
      R['chart_' + tag] = ch; console.log('CHART', tag, JSON.stringify(ch));
      /* 기간 60분 전환 — 알약 정합 유지 */
      await pg.evaluate(() => { const b = document.querySelector('#tfSeg button[data-tf="60m"]'); if (b) b.click(); });
      await pg.waitForTimeout(1500);
      const tf60 = await pg.evaluate(() => { const seg = document.getElementById('tfSeg'); const on = seg.querySelector('button.on'); const q = on.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(on); const t = rg.getBoundingClientRect(); return { on: on.dataset.tf, dc: +((t.left + t.width / 2) - (q.left + q.width / 2)).toFixed(1), inside: t.left >= q.left - 0.5 && t.right <= q.right + 0.5 }; });
      R['tf60_' + tag] = tf60; console.log('TF60', tag, JSON.stringify(tf60));
      await pg.evaluate(() => { const b = document.querySelector('#tfSeg button[data-tf="D"]'); if (b) b.click(); });
      await pg.waitForTimeout(800);
      /* 뒤로 → 일반 레이아웃 복귀 */
      await pg.evaluate(() => { const b = document.getElementById('sdBack'); if (b) b.click(); });
      await pg.waitForTimeout(800);
      R['back_' + tag] = await pg.evaluate(() => ({ fs: document.body.classList.contains('dt-chart-fs'), tabOn: (document.querySelector('#stockDetailScreen .info-tabs button.on') || {}).textContent, detailHidden: document.getElementById('stockDetailScreen').hidden }));
      console.log('BACK', tag, JSON.stringify(R['back_' + tag]));
      /* ② 주문/매수 */
      await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
      await pg.waitForTimeout(1800);
      if (!small) await shot(pg, `${PREFIX}-${tag}-order-buy`);
      const ord = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
        const q = (s) => document.querySelector(s);
        const rows = [...document.querySelectorAll('#orderBookBody .obc-r')].filter(r => getComputedStyle(r).display !== 'none');
        const tb = q('#tabbar'); const tbR = tb ? tb.getBoundingClientRect() : null;
        const sub = q('#submitBtn').getBoundingClientRect();
        return { vh: window.innerHeight, vw: window.innerWidth, head: rr(q('.order-workspace-head')), acct: rr(q('.mo-acctbar')), tabs: rr(q('#orderWorkTabs')), gate: rr(q('#tradeGate')), grid: rr(q('.order-trade-layout')), book: rr(q('#orderBookPane')), form: rr(q('.order-config-pane')), submit: rr(q('#submitBtn')), tabbar: rr(tb), rows: rows.length, submitAboveFold: sub.bottom <= window.innerHeight - 2, noTabbarOverlap: !tbR || tbR.width === 0 || sub.bottom <= tbR.top + 0.5, submitText: q('#submitBtn').textContent, price: q('#orderStockPrice').textContent, chg: q('#orderStockChange').textContent, over: document.documentElement.scrollWidth - window.innerWidth };
      });
      R['order_' + tag] = ord; console.log('ORDER', tag, JSON.stringify(ord));
      /* ③ 주문/매도 (390 라이트만 캡처) */
      if (tag === '390-light' || tag === '360-light') {
        await pg.evaluate(() => { const b = document.querySelector('#orderWorkTabs [data-order-tab="sell"]'); if (b) b.click(); });
        await pg.waitForTimeout(800);
        if (!small) await shot(pg, `${PREFIX}-${tag}-order-sell`);
        R['sell_' + tag] = await pg.evaluate(() => ({ text: document.getElementById('submitBtn').textContent, cls: document.getElementById('submitBtn').className, tabOn: document.querySelector('#orderWorkTabs button.on').textContent }));
        console.log('SELL', tag, JSON.stringify(R['sell_' + tag]));
      }
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1808-report.json'), JSON.stringify({ R, errors }, null, 1));
  }

  /* ══ [v18.0.9] 주문 화면 풀폭·MTS 크기 확대 QA + 캡처 (SK하이닉스 1,128,000원) ══ */
  if (MODE === 'v1809') {
    const HQ = QUOTES['000660'];
    Object.assign(HQ, { name: 'SK하이닉스', price: 1128000, prevClose: 1157000, open: 1130000, high: 1135000, low: 1121000, volume: 2334900, value: 2635800000000, market: 'KOSPI' });
    const R = {};
    const runs = [['390-light', { width: 390, height: 844 }, 'light'], ['390-dark', { width: 390, height: 844 }, 'dark'], ['360-light', { width: 360, height: 780 }, 'light'], ['1280-light', { width: 1280, height: 800 }, 'light']];
    for (const [tag, vp, theme] of runs) {
      if (process.env.MINT_TAG && !new RegExp(process.env.MINT_TAG).test(tag)) continue;
      const { ctx, pg } = await mkCtx(vp, { theme });
      await boot(pg, theme);
      await pg.evaluate(() => { try { window.__diag.openTrade('000660'); } catch (e) { } });
      await pg.waitForTimeout(1600);
      await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
      await pg.waitForTimeout(1600);
      await shot(pg, `${PREFIX}-${tag}-order-buy`);
      const ord = await pg.evaluate(() => {
        const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
        const q = (s) => document.querySelector(s);
        const cs = (el) => getComputedStyle(el);
        const rows = [...document.querySelectorAll('#orderBookBody .obc-r')].filter(r => cs(r).display !== 'none');
        const rowInfo = rows.map(r => { const p = r.querySelector('.obc-p'), qq = r.querySelector('.obc-q'), rt = r.querySelector('.obc-rate'); const rb = r.getBoundingClientRect(); return { h: +rb.height.toFixed(1), cw: Math.round(rb.width), p: p ? p.textContent : '', q: qq ? qq.textContent : '', rate: rt ? rt.textContent : null, pOver: p ? p.scrollWidth > p.clientWidth + 1 : false, qOver: qq ? qq.scrollWidth > qq.clientWidth + 1 : false, fsP: p ? cs(p).fontSize : null, fsQ: qq ? cs(qq).fontSize : null }; });
        const tb = q('#tabbar'); const tbR = tb ? tb.getBoundingClientRect() : null;
        const sub = q('#submitBtn').getBoundingClientRect();
        const foot = q('#stockOrderScreen .order-footnote');
        const meta = q('.mo-meta'), val = q('#orderStockValue'), r2 = q('.mo-r2'), quote = q('.mo-quote'), nm = q('.mo-name'), hdr = q('.mo-head');
        const clip = (el) => el ? { sw: el.scrollWidth, cw: el.clientWidth, over: el.scrollWidth > el.clientWidth + 1, r: Math.round(el.getBoundingClientRect().right), l: Math.round(el.getBoundingClientRect().left), vis: cs(el).display !== 'none' && el.getBoundingClientRect().width > 0 } : null;
        const mh = (s) => { const el = q(s); return el ? Math.round(el.getBoundingClientRect().height) : null; };
        const fs = (s) => { const el = q(s); return el ? cs(el).fontSize : null; };
        const overStack = [];
        const els = [...document.querySelectorAll('#stockOrderScreen *, #view-trade *')];
        for (const el of els) {
          const c = cs(el); if (c.display === 'none' || c.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
          if (r.right > window.innerWidth + 1.5 || r.left < -1.5) {
            let p = el.parentElement, sc = false; while (p && p !== document.body) { const pc = cs(p); if (/(auto|scroll|hidden)/.test(pc.overflowX)) { sc = true; break; } p = p.parentElement; }
            if (!sc) overStack.push({ c: (el.className && String(el.className).slice(0, 30)) || el.tagName, id: el.id || '', l: Math.round(r.left), r: Math.round(r.right) });
          }
        }
        return { vh: window.innerHeight, vw: window.innerWidth, docW: document.documentElement.scrollWidth,
          bleed: document.body.classList.contains('mo-order-bleed'),
          head: rr(hdr), acct: rr(q('.mo-acctbar')), tabs: rr(q('#orderWorkTabs')), gate: rr(q('#tradeGate')), grid: rr(q('.order-trade-layout')), book: rr(q('#orderBookPane')), form: rr(q('.order-config-pane')), submit: rr(q('#submitBtn')), tabbar: tbR ? { w: Math.round(tbR.width), h: Math.round(tbR.height), top: Math.round(tbR.top), bottom: Math.round(tbR.bottom) } : null,
          footnote: rr(foot), rows: rows.length, row0: rowInfo[0], rowInfo,
          gaps: { head: rr(hdr) ? Math.round(q('.mo-head').getBoundingClientRect().left) : null },
          price: q('#orderStockPrice') ? q('#orderStockPrice').textContent : '', chg: q('#orderStockChange') ? q('#orderStockChange').textContent : '', value: q('#orderStockValue') ? q('#orderStockValue').textContent : '',
          clip: { meta: clip(meta), val: clip(val), r2: clip(r2), quote: clip(quote), nm: clip(nm), hdr: clip(hdr) },
          heights: { mode: mh('#ordModeSeg'), ot: mh('#otSelect'), mkt: mh('.mo-mkt'), qty: mh('#qtyDown'), px: mh('#pxDown'), quick: mh('#qtyQuick button'), avail: mh('.mo-avail'), total: mh('.mo-total'), submit: mh('#submitBtn'), tabsBtn: mh('#orderWorkTabs button'), acct: mh('.mo-acctbar'), bookRow: rowInfo.length ? rowInfo[0].h : null, cur: mh('.obc-cur'), bookHead: mh('.order-book-head') },
          fonts: { price: fs('#orderStockPrice'), p: fs('.obc-p'), q: fs('.obc-q'), rate: fs('.obc-rate'), input: fs('#qtyInput'), quick: fs('#qtyQuick button'), submit: fs('#submitBtn'), total: fs('#ordTotal'), tabs: fs('#orderWorkTabs button'), mode: fs('#ordModeSeg button') },
          submitAboveFold: sub.bottom <= (tbR ? tbR.top : window.innerHeight), overlapTabbar: tbR && tbR.width ? sub.bottom > tbR.top : false,
          over: overStack.slice(0, 10) };
      });
      R['order_' + tag] = ord; console.log('ORDER', tag, JSON.stringify(ord));
      if (tag === '390-light' || tag === '390-dark') {
        await pg.evaluate(() => { const b = document.querySelector('#orderWorkTabs [data-order-tab="sell"]'); if (b) b.click(); });
        await pg.waitForTimeout(700);
        await shot(pg, `${PREFIX}-${tag}-order-sell`);
        R['sell_' + tag] = await pg.evaluate(() => ({ text: document.getElementById('submitBtn').textContent, cls: document.getElementById('submitBtn').className, tabOn: document.querySelector('#orderWorkTabs button.on').textContent }));
        console.log('SELL', tag, JSON.stringify(R['sell_' + tag]));
      }
      await ctx.close();
    }
    /* 390 라이트에서 6자리 종목(삼성전자 182,400원)도 같은 줄/줄바꿈·잘림 없는지 확인 */
    if (!process.env.MINT_TAG || /390-light/.test(process.env.MINT_TAG)) {
      const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme: 'light' });
      await boot(pg, 'light');
      await pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await pg.waitForTimeout(1500);
      await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
      await pg.waitForTimeout(1500);
      await shot(pg, `${PREFIX}-390-light-order-samsung`);
      R['samsung_390'] = await pg.evaluate(() => {
        const r = (s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height), sw: el.scrollWidth, cw: el.clientWidth }; };
        const rows = [...document.querySelectorAll('#orderBookBody .obc-r')].filter(x => getComputedStyle(x).display !== 'none');
        const q = r('.mo-quote'), m = r('.mo-meta'), val = r('#orderStockValue'), r2 = r('.mo-r2');
        return { r2, quote: q, meta: m, val, sameLine: !!(q && m && Math.abs((q.t + q.h / 2) - (m.t + m.h / 2)) < 3), clipped: !!(val && val.sw > val.cw + 1), price: document.getElementById('orderStockPrice').textContent, chg: document.getElementById('orderStockChange').textContent, valTxt: document.getElementById('orderStockValue').textContent, rowH: rows.length ? +rows[0].getBoundingClientRect().height.toFixed(1) : 0, rows: rows.length, grid: r('.order-trade-layout'), fill: r('#orderStockFill') };
      });
      console.log('SAMSUNG 390', JSON.stringify(R['samsung_390']));
      await ctx.close();
    }
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1809-report.json'), JSON.stringify({ R, errors }, null, 1));
  }

  /* ══ [v18.1.0] 전 메뉴 캡처 — 설명문 삭제 · 캘린더 · 공모주 · 10개 메뉴 정리 QA ══ */
  if (MODE === 'v1810') {
    Object.assign(QUOTES['000660'], { price: 1128000, prevClose: 1157000, open: 1130000, high: 1135000, low: 1121000, volume: 2334900, value: 2635800000000, market: 'KOSPI' });
    const R = {};
    const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme: 'light' });
    await boot(pg, 'light');
    await pg.waitForTimeout(1800);
    /* 홈: 캘린더 + 공모주 */
    await pg.evaluate(() => { const b = document.getElementById('calToday'); if (b) b.click(); });
    await pg.waitForTimeout(700);
    await shot(pg, `${PREFIX}-home-1-cal-0101`);
    R.cal0101 = await pg.evaluate(() => ({
      date: document.querySelector('#calEvents .cal-date-lab') ? document.querySelector('#calEvents .cal-date-lab').textContent : '',
      evs: [...document.querySelectorAll('#calEvents .cal-ev')].map(e => ({ cat: e.dataset.cat, t: (e.querySelector('.cal-ev-t') || {}).textContent, tag: (e.querySelector('.cal-ev-tag') || {}).textContent })),
      chips: [...document.querySelectorAll('#calFilters button')].map(b => b.textContent),
      docW: document.documentElement.scrollWidth,
    }));
    console.log('CAL0101', JSON.stringify(R.cal0101));
    /* 1/8 클릭 — 고용보고서 · 삼성전자 실적 */
    await pg.evaluate(() => { const b = document.querySelector('#calGrid .cal-cell[data-d="2027-01-08"]'); if (b) b.click(); });
    await pg.waitForTimeout(700);
    await shot(pg, `${PREFIX}-home-2-cal-0108`);
    R.cal0108 = await pg.evaluate(() => ({ date: (document.querySelector('#calEvents .cal-date-lab') || {}).textContent, evs: [...document.querySelectorAll('#calEvents .cal-ev')].map(e => ({ cat: e.dataset.cat, t: (e.querySelector('.cal-ev-t') || {}).textContent })) }));
    console.log('CAL0108', JSON.stringify(R.cal0108));
    /* 1/4 클릭 */
    await pg.evaluate(() => { const b = document.querySelector('#calGrid .cal-cell[data-d="2027-01-04"]'); if (b) b.click(); });
    await pg.waitForTimeout(500);
    R.cal0104 = await pg.evaluate(() => ({ evs: [...document.querySelectorAll('#calEvents .cal-ev')].map(e => ({ cat: e.dataset.cat, t: (e.querySelector('.cal-ev-t') || {}).textContent })) }));
    console.log('CAL0104', JSON.stringify(R.cal0104));
    /* 필터 칩: 실적 */
    await pg.evaluate(() => { const b = document.querySelector('#calFilters [data-cf="earn"]'); if (b) b.click(); });
    await pg.waitForTimeout(400);
    R.filterEarn = await pg.evaluate(() => ({ on: (document.querySelector('#calFilters button.on') || {}).textContent, evs: [...document.querySelectorAll('#calEvents .cal-ev')].map(e => (e.querySelector('.cal-ev-t') || {}).textContent) }));
    console.log('FILTER', JSON.stringify(R.filterEarn));
    await pg.evaluate(() => { const b = document.querySelector('#calFilters [data-cf="all"]'); if (b) b.click(); const t = document.getElementById('calToday'); if (t) t.click(); });
    await pg.waitForTimeout(400);
    /* 공모주 섹션으로 스크롤 */
    await pg.evaluate(() => { const el = document.querySelector('.ipo2'); if (el) el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -70); });
    await pg.waitForTimeout(2500);
    await shot(pg, `${PREFIX}-home-3-ipo`);
    R.ipo = await pg.evaluate(() => ({
      cards: [...document.querySelectorAll('#ipoCards .ipo-card')].map(c => ({ h: Math.round(c.getBoundingClientRect().height), nm: (c.querySelector('.ipo-nm') || {}).textContent, dday: (c.querySelector('.dday') || {}).textContent, strip: [...c.querySelectorAll('.ipo-si b')].map(b => b.textContent), clip: [...c.querySelectorAll('.ipo-strip b,.ipo-nm,.ipo-sub b')].some(b => b.scrollWidth > b.clientWidth + 1) })),
      note: (document.getElementById('ipoStatus') || {}).textContent, docW: document.documentElement.scrollWidth,
    }));
    console.log('IPO', JSON.stringify(R.ipo));
    /* 세부 토글 */
    await pg.evaluate(() => { const b = document.querySelector('#ipoCards .ipo-detail-btn'); if (b) b.click(); });
    await pg.waitForTimeout(500);
    await shot(pg, `${PREFIX}-home-4-ipo-open`);
    /* 나머지 메뉴 */
    const views = [['search', '종목검색'], ['watch', '관심종목'], ['account', '내계좌'], ['etf', 'ETF'], ['us', '해외주식'], ['sector', '주도섹터'], ['tier', '멤버십'], ['clan', '클랜'], ['friend', '친구'], ['event', '이벤트'], ['mydata', 'MY데이터'], ['folio', 'MY포트폴리오'], ['pro', '고급서비스'], ['aitrade', 'AI자동매매']];
    for (const [v, lab] of views) {
      await pg.evaluate((vv) => { try { window.__diag.showView(vv); } catch (e) { } window.scrollTo(0, 0); }, v);
      await pg.waitForTimeout(1400);
      await shot(pg, `${PREFIX}-menu-${v}`);
      R['view_' + v] = await pg.evaluate(() => {
        const vw = window.innerWidth;
        const over = [];
        for (const el of document.querySelectorAll('.view:not([hidden]) *')) {
          const c = getComputedStyle(el); if (c.display === 'none' || c.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
          if (r.right > vw + 1.5 || r.left < -1.5) { let p = el.parentElement, sc = false; while (p && p !== document.body) { const pc = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(pc.overflowX)) { sc = true; break; } p = p.parentElement; } if (!sc) over.push({ c: String(el.className || el.tagName).slice(0, 36), id: el.id || '', l: Math.round(r.left), r: Math.round(r.right) }); }
        }
        const sub = document.querySelector('.view:not([hidden]) .page-sub');
        return { docW: document.documentElement.scrollWidth, subVisible: !!(sub && getComputedStyle(sub).display !== 'none' && sub.getBoundingClientRect().height > 0), over: over.slice(0, 6) };
      });
      console.log('VIEW', v, JSON.stringify(R['view_' + v]));
    }
    await ctx.close();
    /* 다크 홈 캘린더 */
    const d = await mkCtx({ width: 390, height: 844 }, { theme: 'dark' });
    await boot(d.pg, 'dark'); await d.pg.waitForTimeout(1800);
    await shot(d.pg, `${PREFIX}-home-dark-cal`);
    await d.ctx.close();
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1810-report.json'), JSON.stringify({ R, errors }, null, 1));
  }

  if (MODE === 'domdump') {
    const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme: 'light' });
    await boot(pg, 'light'); await pg.waitForTimeout(1200);
    for (const v of ['etf', 'us', 'sector', 'tier', 'clan', 'friend', 'event', 'mydata', 'folio', 'pro']) {
      await pg.evaluate((vv) => { try { window.__diag.showView(vv); } catch (e) { } }, v);
      await pg.waitForTimeout(1200);
      const dump = await pg.evaluate(() => {
        const root = document.querySelector('.view:not([hidden])');
        const out = [];
        const walk = (el, d) => { if (d > 3) return; for (const ch of el.children) { const c = getComputedStyle(ch); if (c.display === 'none') continue; const r = ch.getBoundingClientRect(); const t = (ch.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 34); out.push(' '.repeat(d) + ch.tagName.toLowerCase() + (ch.id ? '#' + ch.id : '') + '.' + String(ch.className || '').replace(/\s+/g, '.').slice(0, 60) + ' [' + Math.round(r.width) + 'x' + Math.round(r.height) + '] ' + t); walk(ch, d + 1); } };
        walk(root, 0); return out.slice(0, 70).join('\n');
      });
      console.log('=== VIEW ' + v + '\n' + dump);
    }
    await ctx.close();
  }

  /* ══ [v18.1.0] 최종 캡처 — 390 라이트/다크 · 360 · 1280 태블릿(펼침/접힘) ══ */
  if (MODE === 'v1810f') {
    Object.assign(QUOTES['000660'], { name: 'SK하이닉스', price: 1128000, prevClose: 1157000, open: 1130000, high: 1135000, low: 1121000, volume: 2334900, value: 2635800000000, market: 'KOSPI' });
    const R = {};
    const scrollToSel = async (pg, sel, off = 70) => {
      await pg.evaluate(([s, o]) => { const el = document.querySelector(s); if (!el) return; const y = el.getBoundingClientRect().top + (window.scrollY || document.documentElement.scrollTop || 0) - o; try { window.scrollTo({ top: y, behavior: 'instant' }); } catch (e) { window.scrollTo(0, y); } document.documentElement.scrollTop = y; document.body.scrollTop = y; }, [sel, off]);
      await pg.waitForTimeout(700);
    };
    /* ── 390 라이트 ── */
    const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme: 'light' });
    await boot(pg, 'light'); await pg.waitForTimeout(1900);
    await pg.evaluate(() => { const b = document.getElementById('calToday'); if (b) b.click(); });
    await pg.waitForTimeout(600);
    await scrollToSel(pg, '#view-home #idxSec .sec-title', 60);
    await scrollToSel(pg, '#view-home .cal-panel', 56);
    await shot(pg, `${PREFIX}-390-light-cal-0101`);
    await pg.evaluate(() => { const b = document.querySelector('#calGrid .cal-cell[data-d="2027-01-08"]'); if (b) b.click(); });
    await pg.waitForTimeout(600);
    await shot(pg, `${PREFIX}-390-light-cal-0108`);
    await pg.evaluate(() => { const b = document.querySelector('#calGrid .cal-cell[data-d="2027-01-01"]'); if (b) b.click(); });
    await pg.waitForTimeout(400);
    await pg.evaluate(() => { const el = document.querySelector('.ipo2'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 60); });
    await pg.waitForTimeout(2600);
    await shot(pg, `${PREFIX}-390-light-ipo`);
    await pg.evaluate(() => { const b = document.querySelector('#ipoCards .ipo-detail-btn'); if (b) b.click(); });
    await pg.waitForTimeout(500);
    await shot(pg, `${PREFIX}-390-light-ipo-open`);
    R.ipo = await pg.evaluate(() => ({ cards: [...document.querySelectorAll('#ipoCards .ipo-card')].map(c => ({ h: Math.round(c.getBoundingClientRect().height), nm: (c.querySelector('.ipo-nm') || {}).textContent, dday: (c.querySelector('.dday') || {}).textContent, strip: [...c.querySelectorAll('.ipo-si b')].map(b => b.textContent), clip: [...c.querySelectorAll('.ipo-strip b,.ipo-nm,.ipo-sub b')].some(b => b.scrollWidth > b.clientWidth + 1) })) }));
    console.log('IPO', JSON.stringify(R.ipo));
    /* 메뉴 */
    for (const v of ['search', 'etf', 'us', 'sector', 'folio', 'pro', 'tier', 'clan', 'friend', 'event', 'mydata', 'watch', 'account']) {
      await pg.evaluate((vv) => { try { window.__diag.showView(vv); } catch (e) { } window.scrollTo(0, 0); document.documentElement.scrollTop = 0; }, v);
      await pg.waitForTimeout(1300);
      await shot(pg, `${PREFIX}-390-light-${v}`);
    }
    /* 주문 화면 — SK하이닉스 1,128,000원 */
    await pg.evaluate(() => { try { window.__diag.openTrade('000660'); } catch (e) { } });
    await pg.waitForTimeout(1500);
    await pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
    await pg.waitForTimeout(1500);
    await shot(pg, `${PREFIX}-390-light-order-buy`);
    R.order390 = await pg.evaluate(() => {
      const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
      const rows = [...document.querySelectorAll('#orderBookBody .obc-r')].filter(r => getComputedStyle(r).display !== 'none');
      const val = document.getElementById('orderStockValue'), meta = document.querySelector('.mo-meta');
      return { bleed: document.body.classList.contains('mo-order-bleed'), head: rr(document.querySelector('.mo-head')), acct: rr(document.querySelector('.mo-acctbar')), tabs: rr(document.getElementById('orderWorkTabs')), grid: rr(document.querySelector('.order-trade-layout')), book: rr(document.getElementById('orderBookPane')), form: rr(document.querySelector('.order-config-pane')), submit: rr(document.getElementById('submitBtn')), tabbar: rr(document.getElementById('tabbar')), rows: rows.length, rowH: rows.length ? +rows[0].getBoundingClientRect().height.toFixed(1) : 0, price: document.getElementById('orderStockPrice').textContent, chg: document.getElementById('orderStockChange').textContent, valTxt: val.textContent, valCut: val.scrollWidth > val.clientWidth + 1, metaCut: meta.scrollWidth > meta.clientWidth + 1, metaOverflow: getComputedStyle(meta).overflow, docW: document.documentElement.scrollWidth };
    });
    console.log('ORDER390', JSON.stringify(R.order390));
    await ctx.close();
    /* ── 390 다크 ── */
    const d = await mkCtx({ width: 390, height: 844 }, { theme: 'dark' });
    await boot(d.pg, 'dark'); await d.pg.waitForTimeout(1800);
    await d.pg.evaluate(() => { try { window.__diag.openTrade('000660'); } catch (e) { } });
    await d.pg.waitForTimeout(1400);
    await d.pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
    await d.pg.waitForTimeout(1400);
    await shot(d.pg, `${PREFIX}-390-dark-order-buy`);
    await d.pg.evaluate(() => { try { window.__diag.showView('home'); } catch (e) { } });
    await d.pg.waitForTimeout(1200);
    await d.pg.evaluate(() => { const el = document.querySelector('.cal-panel'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 56); });
    await d.pg.waitForTimeout(700);
    await shot(d.pg, `${PREFIX}-390-dark-cal`);
    await d.ctx.close();
    /* ── 360 라이트 ── */
    const s3 = await mkCtx({ width: 360, height: 780 }, { theme: 'light' });
    await boot(s3.pg, 'light'); await s3.pg.waitForTimeout(1800);
    await s3.pg.evaluate(() => { try { window.__diag.openTrade('000660'); } catch (e) { } });
    await s3.pg.waitForTimeout(1400);
    await s3.pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
    await s3.pg.waitForTimeout(1400);
    await shot(s3.pg, `${PREFIX}-360-light-order-buy`);
    await s3.ctx.close();
    /* ── 1280 태블릿: 펼침 / 접힘 ── */
    const t = await mkCtx({ width: 1280, height: 800 }, { theme: 'light' });
    await boot(t.pg, 'light'); await t.pg.waitForTimeout(2200);
    await t.pg.evaluate(() => { const el = document.querySelector('#view-home #idxSec'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 84); });
    await t.pg.waitForTimeout(900);
    await shot(t.pg, `${PREFIX}-tablet-1280-light-home-expanded`);
    const measure = () => t.pg.evaluate(() => {
      const rr = (s) => { const el = document.querySelector(s); if (!el) return null; const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), right: Math.round(b.right), top: Math.round(b.top) }; };
      const rail = document.getElementById('idxGrid');
      const cards = [...rail.querySelectorAll('.idx-card')];
      const tops = [...new Set(cards.map(c => Math.round(c.getBoundingClientRect().top)))];
      const hdr = document.querySelector('.site-header');
      return { railDisplay: getComputedStyle(rail).display, flexWrap: getComputedStyle(rail).flexWrap, overflowX: getComputedStyle(rail).overflowX, scrollW: rail.scrollWidth, clientW: rail.clientWidth, scrollable: rail.scrollWidth > rail.clientWidth + 2, cards: cards.length, distinctTops: tops.length, cardW: cards.slice(0, 4).map(c => Math.round(c.getBoundingClientRect().width)), cardH: cards.slice(0, 4).map(c => Math.round(c.getBoundingClientRect().height)), arrows: [...document.querySelectorAll('#idxSec .idx-arrow')].map(a => getComputedStyle(a).display), sidebarW: Math.round(hdr.getBoundingClientRect().width), main: rr('main.container'), collapsed: document.body.classList.contains('side-collapsed'), navTextShown: [...document.querySelectorAll('#mainNav button[data-view] span')].filter(s => getComputedStyle(s).display !== 'none').length, navBtns: [...document.querySelectorAll('#mainNav button[data-view]')].map(b => Math.round(b.getBoundingClientRect().width)).slice(0, 4), docW: document.documentElement.scrollWidth, vw: window.innerWidth };
    });
    R.tabletExpanded = await measure(); console.log('TABLET_EXPANDED', JSON.stringify(R.tabletExpanded));
    /* 접기 버튼 클릭 */
    await t.pg.evaluate(() => { const b = document.getElementById('sideCollapse'); if (b) b.click(); });
    await t.pg.waitForTimeout(700);
    await shot(t.pg, `${PREFIX}-tablet-1280-light-home-collapsed`);
    R.tabletCollapsed = await measure(); console.log('TABLET_COLLAPSED', JSON.stringify(R.tabletCollapsed));
    /* 새로고침 후 접힘 유지 확인 */
    await t.pg.reload({ waitUntil: 'load' });
    await t.pg.waitForFunction(() => !!(window.__diag && window.__diag.showView), null, { timeout: 30000 }).catch(() => { });
    await t.pg.waitForTimeout(1500);
    R.collapsedPersist = await t.pg.evaluate(() => ({ collapsed: document.body.classList.contains('side-collapsed'), sidebarW: Math.round(document.querySelector('.site-header').getBoundingClientRect().width), ls: (() => { try { return localStorage.getItem('sideCollapsed'); } catch (e) { return 'na'; } })() }));
    console.log('PERSIST', JSON.stringify(R.collapsedPersist));
    /* 다시 펼치고 주문 화면(1280) 캡처 */
    await t.pg.evaluate(() => { const b = document.getElementById('sideCollapse'); if (b) b.click(); });
    await t.pg.waitForTimeout(600);
    await t.pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
    await t.pg.waitForTimeout(2000);
    await shot(t.pg, `${PREFIX}-tablet-1280-light-detail`);
    R.detailEx = await t.pg.evaluate(() => { const boxes = [...document.querySelectorAll('#view-trade .ex-box')]; return boxes.map(b => { const rr = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) }; }; const bb = rr(b), bb2 = rr(b.querySelector('.ex-b')), px = rr(b.querySelector('.ex-px')), ch = rr(b.querySelector('.ex-ch')), v = rr(b.querySelector('.ex-v')); const disp = getComputedStyle(b).display; let sideBySide = false; if (disp === 'grid' || disp === 'flex') { sideBySide = !!(bb2 && px && (px.right <= bb.right + 1) && (bb2.x < px.x) && Math.abs((bb2.y + bb2.h / 2) - (px.y + px.h / 2)) < 40 && px.y < (v ? v.y + v.h : 9999)); } return { cls: b.className, disp, h: bb.h, w: bb.w, b: bb2, px, ch, v, sideBySide }; }); });
    console.log('DETAIL_EX', JSON.stringify(R.detailEx));
    await t.pg.evaluate(() => { const b = document.getElementById('dBuyEntry'); if (b) b.click(); });
    await t.pg.waitForTimeout(1500);
    await shot(t.pg, `${PREFIX}-1280-light-order-buy`);
    R.order1280 = await t.pg.evaluate(() => { const rr = (s) => { const el = document.querySelector(s); const b = el.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), left: Math.round(b.left), right: Math.round(b.right) }; }; return { grid: rr('.order-trade-layout'), book: rr('#orderBookPane'), form: rr('.order-config-pane'), submit: rr('#submitBtn'), docW: document.documentElement.scrollWidth, vw: window.innerWidth }; });
    console.log('ORDER1280', JSON.stringify(R.order1280));
    await t.ctx.close();
    fs.writeFileSync(path.join(OUT, PREFIX + '-v1810f-report.json'), JSON.stringify({ R, errors }, null, 1));
  }

  if (MODE === 'detail1280') {
    const t = await mkCtx({ width: 1280, height: 800 }, { theme: 'light' });
    await boot(t.pg, 'light'); await t.pg.waitForTimeout(2500);
    await t.pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
    await t.pg.waitForTimeout(2600);
    await shot(t.pg, `${PREFIX}-tablet-1280-light-detail`);
    await t.pg.evaluate(() => { const el = document.querySelector('#view-trade .ex-row'); if (el) window.scrollTo(0, el.getBoundingClientRect().top + (window.scrollY || 0) - 200); });
    await t.pg.waitForTimeout(700);
    await shot(t.pg, `${PREFIX}-tablet-1280-light-detail-exrow`);
    console.log('DETAIL', JSON.stringify(await t.pg.evaluate(() => [...document.querySelectorAll('#view-trade .ex-box')].map(b => { const r = b.getBoundingClientRect(); const px = b.querySelector('.ex-px').getBoundingClientRect(); const eb = b.querySelector('.ex-b').getBoundingClientRect(); const v = b.querySelector('.ex-v').getBoundingClientRect(); return { cls: b.className, w: Math.round(r.width), h: Math.round(r.height), badgeLeft: Math.round(eb.left - r.left), priceRight: Math.round(r.right - px.right), sideBySide: px.left > eb.right && px.top < v.top + 6 && v.left < px.left }; }))));
    await t.ctx.close();
  }

  /* ══ [v18.2.0] 2세대 QA — What's New 자동 오픈·슬라이드·로고·스플래시·9개 메뉴 캡처 ══ */
  if (MODE === 'v1820') {
    const DL = '/workspace/downloads';
    const R = {};
    V1820_DEMO = true;
    const wnState = (pg) => pg.evaluate(() => {
      const g = document.getElementById('wnGate'); const cur = window.__wn ? window.__wn.idx : -1;
      const sl = document.querySelectorAll('.wn-slide')[cur];
      return { open: !!g && g.hidden === false, idx: cur, count: (document.getElementById('wnCount') || {}).textContent || '',
        dots: document.querySelectorAll('.wn-dot').length,
        h: sl ? (sl.querySelector('.wn-h') || {}).textContent : '', eyebrow: sl ? (sl.querySelector('.wn-eyebrow') || {}).textContent : '',
        over: sl ? [...sl.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1.5 && !el.closest('svg'); }).length : -1,
        slideOverX: sl ? (sl.scrollWidth - sl.clientWidth) : -1 };
    });
    /* 1) 자동 오픈 (390 라이트) */
    const a = await mkCtx({ width: 390, height: 844 }, { theme: 'light', seen: false });
    await a.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await a.pg.waitForFunction(() => { const g = document.getElementById('wnGate'); return g && g.hidden === false; }, null, { timeout: 25000 }).catch(() => { });
    await a.pg.waitForTimeout(520);
    R.cover390 = await wnState(a.pg);
    R.coverTexts = await a.pg.evaluate(() => { const g = document.getElementById('wnGate'); return { pill: (g.querySelector('.wn-pill') || {}).textContent, hi: (g.querySelector('.wn-cover-hi') || {}).textContent, h1: (g.querySelector('.wn-cover h1') || {}).textContent, sub: (g.querySelector('.wn-cover-sub') || {}).textContent, en: (g.querySelector('.wn-cover-en') || {}).textContent, start: (g.querySelector('#wnStart') || {}).textContent, skip: (g.querySelector('#wnSkip') || {}).textContent }; });
    await a.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-cover-390.png') });
    console.log('WN cover390', JSON.stringify(R.cover390), JSON.stringify(R.coverTexts));
    /* 2) 업그레이드 둘러보기 → 슬라이드 1 */
    await a.pg.click('#wnStart'); await a.pg.waitForTimeout(520);
    R.slide1 = await wnState(a.pg);
    await a.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-slide1-390.png') });
    console.log('WN slide1', JSON.stringify(R.slide1));
    /* 3) 다음×4 → 슬라이드 5 */
    for (let i = 0; i < 4; i++) { await a.pg.click('#wnNext'); await a.pg.waitForTimeout(420); }
    R.slide5 = await wnState(a.pg);
    await a.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-slide5-390.png') });
    console.log('WN slide5', JSON.stringify(R.slide5));
    /* 4) 전체 슬라이드 넘침 감사 */
    R.audit = []; R.titles = [];
    for (let i = 0; i <= 10; i++) { await a.pg.evaluate((k) => window.__wn.go(k), i); await a.pg.waitForTimeout(120); const st = await wnState(a.pg); R.audit.push({ i, over: st.over, x: st.slideOverX, count: st.count }); if (i > 0) R.titles.push(st.eyebrow + ' | ' + st.h); }
    console.log('WN audit', JSON.stringify(R.audit));
    console.log('WN titles', JSON.stringify(R.titles));
    /* 5) 마지막 장 + 시작하기 → 닫힘 + 저장 */
    R.last = await wnState(a.pg);
    R.doneTxt = await a.pg.evaluate(() => (document.getElementById('wnDone') || {}).textContent);
    await a.pg.click('#wnDone'); await a.pg.waitForTimeout(420);
    R.afterDone = await a.pg.evaluate(() => ({ hidden: document.getElementById('wnGate').hidden, flag: localStorage.getItem('ls_whatsnew_v1820') }));
    /* 6) 설정 재열람 버튼 */
    await a.pg.evaluate(() => { const b = document.getElementById('wnReopen'); if (b) b.click(); });
    await a.pg.waitForTimeout(450);
    R.reopen = await wnState(a.pg);
    await a.pg.evaluate(() => window.__wn && window.__wn.close()); await a.pg.waitForTimeout(300);
    console.log('WN last/done/reopen', R.last.count, R.doneTxt, JSON.stringify(R.afterDone), JSON.stringify(R.reopen));
    await a.ctx.close();
    /* 7) 다크 390 커버 · 1280 커버 */
    const d = await mkCtx({ width: 390, height: 844 }, { theme: 'dark', seen: false });
    await d.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await d.pg.waitForFunction(() => { const g = document.getElementById('wnGate'); return g && g.hidden === false; }, null, { timeout: 25000 }).catch(() => { });
    await d.pg.waitForTimeout(520);
    await d.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-dark-390.png') });
    R.dark = await wnState(d.pg); console.log('WN dark', JSON.stringify(R.dark));
    await d.pg.evaluate(() => window.__wn.go(5)); await d.pg.waitForTimeout(420);
    await d.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-dark-slide5-390.png') });
    await d.ctx.close();
    const w = await mkCtx({ width: 1280, height: 800 }, { theme: 'light', seen: false });
    await w.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await w.pg.waitForFunction(() => { const g = document.getElementById('wnGate'); return g && g.hidden === false; }, null, { timeout: 25000 }).catch(() => { });
    await w.pg.waitForTimeout(520);
    R.w1280 = await wnState(w.pg);
    await w.pg.screenshot({ path: path.join(DL, 'live-stock-v1820-whatsnew-cover-1280.png') });
    console.log('WN 1280', JSON.stringify(R.w1280));
    await w.ctx.close();

    /* 8) 입장 로딩 화면 — app.js 차단 + rAF 정지 후 정적 캡처 */
    const sp = async (tag, vp, theme) => {
      const mobile = vp.width < 600;
      const c = await br.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      await c.addInitScript((t) => { try { localStorage.setItem('settings', JSON.stringify({ theme: t })); window.requestAnimationFrame = function () { return 0; }; window.cancelAnimationFrame = function () { }; } catch (e) { } }, theme);
      const p = await c.newPage();
      const errs = []; p.on('pageerror', e => errs.push(String(e.message || e).slice(0, 120)));
      await p.route('**/app.js*', r => r.abort());
      await p.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => { });
      await p.waitForTimeout(1100);
      const info = await p.evaluate(() => {
        const g = document.getElementById('bootGate'); if (!g) return null;
        g.classList.remove('gone'); g.style.display = ''; g.style.opacity = '1';
        const m = document.getElementById('bgMsg'); if (m) m.textContent = '국내·해외 종목 정보를 여는 중';
        const pc = document.getElementById('bgPct'); if (pc) pc.textContent = '58%';
        const f = document.getElementById('bgFill'); if (f) f.style.width = '58%';
        const st = g.querySelectorAll('.bg-step'); if (st[0]) st[0].classList.add('done'); if (st[1]) st[1].classList.add('on');
        const cs = getComputedStyle(g); const r = g.getBoundingClientRect();
        return { dark: g.classList.contains('bg-dark'), bg: cs.backgroundImage.slice(0, 60), w: Math.round(r.width), h: Math.round(r.height),
          name: (g.querySelector('.bg-name') || {}).textContent, gen: (g.querySelector('.bg-gen') || {}).textContent, ver: (g.querySelector('#bgVerBadge') || {}).textContent,
          legal: (g.querySelector('.bg-legal') || {}).textContent, steps: [...g.querySelectorAll('.bg-step')].map(x => x.textContent),
          docW: document.documentElement.scrollWidth, blur: [...g.querySelectorAll('*')].filter(el => /blur/.test(getComputedStyle(el).backdropFilter || '')).length };
      });
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(DL, `live-stock-v1820-splash-${tag}.png`) });
      console.log('SPLASH', tag, JSON.stringify(info), 'errs=' + errs.length);
      R['splash_' + tag] = info;
      await c.close();
    };
    await sp('1280-light', { width: 1280, height: 800 }, 'light');
    await sp('390-light', { width: 390, height: 844 }, 'light');
    await sp('390-dark', { width: 390, height: 844 }, 'dark');

    /* 9) 9개 메뉴 전면 리뉴얼 캡처 (390 라이트) */
    const m = await mkCtx({ width: 390, height: 844 }, { theme: 'light', reward: REWARD_DEMO });
    await boot(m.pg, 'light');
    await m.pg.waitForTimeout(1200);
    const menus = [['us', 'us'], ['sector', 'sector'], ['tier', 'tier'], ['clan', 'clan'], ['friend', 'friend'], ['event', 'event'], ['mydata', 'mydata'], ['folio', 'folio'], ['pro', 'pro']];
    R.menus = {};
    for (const [v, nm] of menus) {
      await m.pg.evaluate((vv) => { try { window.__diag.showView(vv); } catch (e) { } window.scrollTo(0, 0); }, v);
      await m.pg.waitForTimeout(v === 'us' || v === 'sector' ? 2600 : 1500);
      const scan = await m.pg.evaluate(() => {
        const vw = window.innerWidth; const over = [];
        for (const el of document.querySelectorAll('.view:not([hidden]) *')) {
          const c = getComputedStyle(el); if (c.display === 'none' || c.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect(); if (r.width === 0 || r.height === 0) continue;
          if ((r.right > vw + 1.5 || r.left < -1.5) && !el.closest('.g2-seg') && !el.closest('.g2-hot-strip') && !el.closest('.g2-chiprow') && !el.closest('.uz-track') && !el.closest('.uz-tick')) { let p = el.parentElement, sc = false; while (p && p !== document.body) { const pc = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(pc.overflowX)) { sc = true; break; } p = p.parentElement; } if (!sc) over.push({ c: String(el.className || el.tagName).slice(0, 34), id: el.id || '', l: Math.round(r.left), r: Math.round(r.right) }); }
        }
        const view = document.querySelector('.view:not([hidden])');
        const g2 = view ? view.querySelectorAll('[class*="g2-"]').length : 0;
        return { docW: document.documentElement.scrollWidth, g2, over: over.slice(0, 6), title: view ? (view.querySelector('.page-title,.g2-pro-head h2,.g2-us-hero') || {}).textContent || '' : '' };
      });
      await m.pg.screenshot({ path: path.join(DL, `live-stock-v1820-menu-${nm}.png`) });
      R.menus[nm] = scan;
      console.log('MENU', nm, JSON.stringify(scan).slice(0, 300));
    }
    await m.ctx.close();
    fs.writeFileSync(path.join('/workspace/work_v1820', 'v1820-report.json'), JSON.stringify({ R, errors }, null, 1));
    console.log('v1820 QA done');
  }


  if (MODE === 'v1821') {
    /* ══ [v18.2.1] 쇼케이스 실화면 + 타이포 + 미세 잘림 2건 QA ══════════════ */
    const DL = '/workspace/downloads';
    const R = {};
    V1820_DEMO = true;
    const wnState = (pg) => pg.evaluate(() => {
      const g = document.getElementById('wnGate'); const cur = window.__wn ? window.__wn.idx : -1;
      const sl = document.querySelectorAll('.wn-slide')[cur];
      const shot = sl ? sl.querySelector('.wn-shot img') : null;
      return { open: !!g && g.hidden === false, idx: cur, count: (document.getElementById('wnCount') || {}).textContent || '',
        dots: document.querySelectorAll('.wn-dot').length,
        h: sl ? (sl.querySelector('.wn-h') || {}).textContent : '', eyebrow: sl ? (sl.querySelector('.wn-eyebrow') || {}).textContent : '',
        img: shot ? { src: shot.getAttribute('src'), w: shot.naturalWidth, h: shot.naturalHeight, cw: Math.round(shot.getBoundingClientRect().width), ch: Math.round(shot.getBoundingClientRect().height) } : null,
        nImg: sl ? sl.querySelectorAll('.wn-shot img').length : 0,
        over: sl ? [...sl.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1.5 && !el.closest('svg'); }).length : -1,
        slideOverX: sl ? (sl.scrollWidth - sl.clientWidth) : -1, slideScrollY: sl ? (sl.scrollHeight - sl.clientHeight) : -1 };
    });
    const waitImg = (pg) => pg.waitForFunction(() => {
      const cur = window.__wn.idx; const sl = document.querySelectorAll('.wn-slide')[cur]; if (!sl) return true;
      const ims = [...sl.querySelectorAll('.wn-shot img')];
      return ims.length > 0 && ims.every(i => i.complete);
    }, null, { timeout: 8000 }).catch(() => { });
    /* 1) 390 라이트 — 커버 → 1 → 2 → 6 → 10 */
    const a = await mkCtx({ width: 390, height: 844 }, { theme: 'light', seen: false });
    await a.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await a.pg.waitForFunction(() => { const g = document.getElementById('wnGate'); return g && g.hidden === false; }, null, { timeout: 25000 }).catch(() => { });
    await a.pg.waitForTimeout(520);
    R.cover390 = await wnState(a.pg);
    R.coverTypo = await a.pg.evaluate(() => {
      const q = (s) => { const e = document.querySelector(s); if (!e) return null; const c = getComputedStyle(e); return { fs: c.fontSize, fw: c.fontWeight, color: c.color, text: e.textContent, w: Math.round(e.getBoundingClientRect().width) }; };
      return { hi: q('.wn-cover-hi'), h1: q('.wn-cover h1'), sub: q('.wn-cover-sub'), en: q('.wn-cover-en') };
    });
    await a.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-whatsnew-cover-390.png') });
    console.log('WN cover390', JSON.stringify(R.cover390), JSON.stringify(R.coverTypo));
    await a.pg.click('#wnStart'); await a.pg.waitForTimeout(480);
    await waitImg(a.pg); await a.pg.waitForTimeout(200);
    R.slide1 = await wnState(a.pg);
    console.log('WN slide1', JSON.stringify(R.slide1));
    const shots390 = [[2, 'live-stock-v1821-whatsnew-slide2-390.png'], [6, 'live-stock-v1821-whatsnew-slide6-390.png'], [10, 'live-stock-v1821-whatsnew-slide10-390.png']];
    for (const [i, fn] of shots390) {
      await a.pg.evaluate((k) => window.__wn.go(k), i); await a.pg.waitForTimeout(420); await waitImg(a.pg); await a.pg.waitForTimeout(220);
      R['slide' + i] = await wnState(a.pg);
      await a.pg.screenshot({ path: path.join(DL, fn) });
      console.log('WN slide' + i, JSON.stringify(R['slide' + i]));
    }
    /* 전 슬라이드 넘침·이미지 적재 감사 */
    R.audit = [];
    for (let i = 0; i <= 10; i++) {
      await a.pg.evaluate((k) => window.__wn.go(k), i); await a.pg.waitForTimeout(260);
      if (i > 0) { await waitImg(a.pg); await a.pg.waitForTimeout(140); }
      const st = await wnState(a.pg);
      R.audit.push({ i, over: st.over, x: st.slideOverX, y: st.slideScrollY, nImg: st.nImg, img: st.img ? (st.img.src + ' ' + st.img.w + 'x' + st.img.h + ' cw' + st.img.cw) : '' });
    }
    console.log('WN audit', JSON.stringify(R.audit));
    /* 마지막 장 + 시작하기 → 닫힘 + 저장 */
    await a.pg.evaluate(() => window.__wn.go(10)); await a.pg.waitForTimeout(300);
    await a.pg.click('#wnDone'); await a.pg.waitForTimeout(420);
    R.afterDone = await a.pg.evaluate(() => ({ hidden: document.getElementById('wnGate').hidden, flag: localStorage.getItem('ls_whatsnew_v1820') }));
    await a.ctx.close();
    /* 2) 1280 데스크톱 — 커버 · 2컬럼 슬라이드 */
    const w = await mkCtx({ width: 1280, height: 800 }, { theme: 'light', seen: false });
    await w.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await w.pg.waitForFunction(() => { const g = document.getElementById('wnGate'); return g && g.hidden === false; }, null, { timeout: 25000 }).catch(() => { });
    await w.pg.waitForTimeout(520);
    await w.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-whatsnew-cover-1280.png') });
    R.w1280 = {};
    for (const i of [2, 6]) {
      await w.pg.evaluate((k) => window.__wn.go(k), i); await w.pg.waitForTimeout(460); await waitImg(w.pg); await w.pg.waitForTimeout(260);
      R.w1280['s' + i] = await wnState(w.pg);
      await w.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-whatsnew-slide' + i + '-1280.png') });
    }
    console.log('WN 1280', JSON.stringify(R.w1280));
    await w.ctx.close();

    /* 3) 입장 로딩 화면 — app.js 차단 + rAF 정지 후 정적 캡처 */
    const sp = async (tag, vp, theme) => {
      const mobile = vp.width < 600;
      const c = await br.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      await c.addInitScript((t) => { try { localStorage.setItem('settings', JSON.stringify({ theme: t })); window.requestAnimationFrame = function () { return 0; }; window.cancelAnimationFrame = function () { }; } catch (e) { } }, theme);
      const p = await c.newPage();
      await p.route('**/app.js*', r => r.abort());
      await p.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => { });
      await p.waitForTimeout(1100);
      const info = await p.evaluate(() => {
        const g = document.getElementById('bootGate'); if (!g) return null;
        g.classList.remove('gone'); g.style.display = ''; g.style.opacity = '1';
        const m = document.getElementById('bgMsg'); if (m) m.textContent = '국내·해외 종목 정보를 여는 중';
        const pc = document.getElementById('bgPct'); if (pc) pc.textContent = '58%';
        const f = document.getElementById('bgFill'); if (f) f.style.width = '58%';
        const st = g.querySelectorAll('.bg-step'); if (st[0]) st[0].classList.add('done'); if (st[1]) st[1].classList.add('on');
        const gg = g.querySelector('.bg-gen'); const gc = gg ? getComputedStyle(gg) : null;
        return { dark: g.classList.contains('bg-dark'), gen: gg ? gg.textContent : '', genFs: gc ? gc.fontSize : '', genFw: gc ? gc.fontWeight : '', genColor: gc ? gc.color : '', genW: gg ? Math.round(gg.getBoundingClientRect().width) : 0,
          docW: document.documentElement.scrollWidth, winW: window.innerWidth, ver: (g.querySelector('#bgVerBadge') || {}).textContent };
      });
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(DL, `live-stock-v1821-splash-${tag}.png`) });
      console.log('SPLASH', tag, JSON.stringify(info));
      R['splash_' + tag] = info;
      await c.close();
    };
    await sp('1280-light', { width: 1280, height: 800 }, 'light');
    await sp('390-light', { width: 390, height: 844 }, 'light');
    await sp('390-dark', { width: 390, height: 844 }, 'dark');

    /* 4) 실화면 소스 캡처(390) — 홈 상단(3D 리비) · 환율 마퀴 · 뉴스 + 고급 서비스/해외주식 검증 */
    const m = await mkCtx({ width: 390, height: 844 }, { theme: 'light', rm: true });
    await m.pg.addInitScript(() => { try { document.documentElement.classList.add('reduce-motion'); localStorage.setItem('rm', '1'); } catch (e) { } });
    await boot(m.pg, 'light');
    await m.pg.waitForTimeout(2600);
    await m.pg.evaluate(() => { try { window.__diag.showView('home'); } catch (e) { } window.scrollTo(0, 0); });
    await m.pg.waitForTimeout(2200);
    await m.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-src-home.png') });
    try { await m.pg.locator('#fxMarquee').screenshot({ path: path.join(DL, 'live-stock-v1821-src-fx.png') }); console.log('SRC fx ok'); } catch (e) { console.log('fx fail', String(e).slice(0, 120)); }
    try {
      await m.pg.evaluate(() => { const el = document.querySelector('#homeNews'); if (el) el.scrollIntoView({ block: 'center' }); });
      await m.pg.waitForTimeout(700);
      await m.pg.locator('#homeNews').locator('xpath=ancestor::div[contains(@class,"sec")][1]').screenshot({ path: path.join(DL, 'live-stock-v1821-src-news.png') });
      console.log('SRC news ok');
    } catch (e) { console.log('news fail', String(e).slice(0, 120)); }
    /* 고급 서비스 — [다시 스캔] 잘림 0 실측 */
    await m.pg.evaluate(() => { try { window.__diag.showView('pro'); } catch (e) { } window.scrollTo(0, 0); });
    await m.pg.waitForTimeout(2000);
    R.proFix = await m.pg.evaluate(() => {
      const b = document.getElementById('surgeRun'); if (!b) return null;
      const r = b.getBoundingClientRect(); const hr = b.closest('.pro-head-r') || b.parentElement; const hcs = getComputedStyle(hr);
      const head = b.closest('.pro-head');
      return { text: b.textContent, left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth, clipped: r.right > window.innerWidth + 0.5 || r.left < -0.5,
        visibleW: Math.round(r.width), needW: b.scrollWidth, wrap: hcs.flexWrap, bufOverflowX: hcs.overflowX, docW: document.documentElement.scrollWidth, headH: head ? Math.round(head.getBoundingClientRect().height) : 0,
        pr: Math.round(b.parentElement.getBoundingClientRect().right) };
    });
    await m.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-menu-pro.png') });
    console.log('PRO fix', JSON.stringify(R.proFix));
    /* 해외주식 — ATS 라벨 정렬 실측 */
    await m.pg.evaluate(() => { try { window.__diag.showView('us'); } catch (e) { } window.scrollTo(0, 0); });
    await m.pg.waitForTimeout(2600);
    R.usFix = await m.pg.evaluate(() => {
      const tr = document.querySelector('#usHero .uz-track'); const ats = document.querySelector('#usHero .uz-seg.ats'); const i = ats ? ats.querySelector('i') : null;
      if (!tr || !ats || !i) return null;
      const t = tr.getBoundingClientRect(), a = ats.getBoundingClientRect(), g = i.getBoundingClientRect();
      const cs = getComputedStyle(ats), cis = getComputedStyle(i);
      const dayL = document.querySelector('#usHero .uz-seg.day i');
      return { trackL: Math.round(t.left), trackR: Math.round(t.right), segL: Math.round(a.left), segW: Math.round(a.width), labL: Math.round(g.left), labR: Math.round(g.right), labW: Math.round(g.width),
        labInset: Math.round(g.left - t.left), justify: cs.justifyContent, ml: cis.marginLeft, dayL: dayL ? Math.round(dayL.getBoundingClientRect().left) : null, text: i.textContent, docW: document.documentElement.scrollWidth };
    });
    await m.pg.screenshot({ path: path.join(DL, 'live-stock-v1821-menu-us.png') });
    console.log('US fix', JSON.stringify(R.usFix));
    await m.ctx.close();
    fs.writeFileSync(path.join('/workspace/work_v1821', 'v1821-report.json'), JSON.stringify({ R, errors }, null, 1));
    console.log('v1821 QA done');
  }

  if (MODE === 'v1823') {
    /* ══ [v18.2.3] 모바일 보유 종목 카드형 QA ═══════════════════════════════
       390px 라이트/다크 캡처 + 좌우 스크롤 0px · 모든 항목 노출 · 넘침 0건 실측 */
    const DL = '/workspace/downloads';
    const R = {};
    const measure = (pg) => pg.evaluate(() => {
      const cards = document.getElementById('holdCards');
      const wrap = document.querySelector('.hold-wrap');
      const tip = document.getElementById('holdTip');
      const cs = cards ? getComputedStyle(cards) : null;
      const ws = wrap ? getComputedStyle(wrap) : null;
      const cardEls = cards ? [...cards.querySelectorAll('.hcard')] : [];
      const over = [];
      const cr = cards ? cards.getBoundingClientRect() : null;
      if (cards && cs.display !== 'none') {
        for (const el of cards.querySelectorAll('*')) {
          const r = el.getBoundingClientRect(); const c = getComputedStyle(el);
          if (c.display === 'none' || r.width === 0 || r.height === 0) continue;
          if (el.scrollWidth > el.clientWidth + 1) over.push({ k: 'clip', c: String(el.className || el.tagName).slice(0, 26), t: (el.textContent || '').trim().slice(0, 22), sw: el.scrollWidth, cw: el.clientWidth });
          if (r.right > cr.right + 0.5 || r.left < cr.left - 0.5) over.push({ k: 'out', c: String(el.className || el.tagName).slice(0, 26), t: (el.textContent || '').trim().slice(0, 22), l: Math.round(r.left), r: Math.round(r.right) });
        }
      }
      const first = cardEls[0];
      const txt = (s) => first ? ((first.querySelector(s) || {}).textContent || null) : null;
      return {
        viewW: window.innerWidth, docW: document.documentElement.scrollWidth,
        cardsDisplay: cs ? cs.display : null, tableDisplay: ws ? ws.display : null,
        tipHidden: tip ? tip.hidden : null, tipShown: tip ? getComputedStyle(tip).display !== 'none' : null,
        n: cardEls.length, cardsScrollX: cards ? cards.scrollWidth - cards.clientWidth : null,
        card: first ? {
          nm: txt('.hc-nm .nm'), tag: txt('.hc-nm .mkt-tag'), cd: txt('.hc-id .cd'), ev: txt('.hc-ev'), pl: txt('.hc-pl'),
          labels: [...first.querySelectorAll('.hc-c i')].map(e => e.textContent), vals: [...first.querySelectorAll('.hc-c b')].map(e => e.textContent),
          barW: first.querySelector('.hc-bar i') ? first.querySelector('.hc-bar i').style.width : null,
          barH: first.querySelector('.hc-bar') ? Math.round(first.querySelector('.hc-bar').getBoundingClientRect().height) : null,
          hasLogo: !!first.querySelector('.lgo'), hasClick: typeof first.onclick === 'function',
        } : null,
        over: over.slice(0, 10), overN: over.length,
        allCards: cardEls.map(cd => ({ nm: (cd.querySelector('.hc-nm .nm') || {}).textContent, ev: (cd.querySelector('.hc-ev') || {}).textContent, pl: (cd.querySelector('.hc-pl') || {}).textContent, cd: (cd.querySelector('.hc-id .cd') || {}).textContent, vals: [...cd.querySelectorAll('.hc-c b')].map(e => e.textContent), w: Math.round(cd.getBoundingClientRect().width), h: Math.round(cd.getBoundingClientRect().height) })),
      };
    });
    for (const [tag, theme, shot] of [['390-light', 'light', true], ['390-dark', 'dark', true], ['360-light', 'light', false]]) {
      const w = tag.startsWith('360') ? 360 : 390;
      const m = await mkCtx({ width: w, height: 844 }, { theme });
      await boot(m.pg, theme);
      await view(m.pg, 'account', 1800);
      await m.pg.waitForTimeout(1200);
      await m.pg.evaluate(() => {
        const t = [...document.querySelectorAll('#view-account .sec-title')].find(e => /보유 종목/.test(e.textContent));
        if (t) window.scrollTo(0, Math.max(0, t.getBoundingClientRect().top + window.scrollY - 58));
      });
      await m.pg.waitForTimeout(500);
      R[tag] = await measure(m.pg);
      if (shot) await m.pg.screenshot({ path: path.join(DL, `live-stock-v1823-${tag}-holdings.png`) });
      console.log('V1823', tag, JSON.stringify({ vw: R[tag].viewW, docW: R[tag].docW, cards: R[tag].cardsDisplay, table: R[tag].tableDisplay, tipShown: R[tag].tipShown, n: R[tag].n, scrollX: R[tag].cardsScrollX, overN: R[tag].overN, over: R[tag].over.slice(0, 3), card: R[tag].card }));
      await m.ctx.close();
    }
    /* 데스크톱(1280) — 기존 표 유지 · 카드 숨김 */
    const d = await mkCtx({ width: 1280, height: 800 }, { theme: 'light' });
    await boot(d.pg, 'light');
    await view(d.pg, 'account', 1600);
    await d.pg.waitForTimeout(900);
    R['1280-light'] = await d.pg.evaluate(() => {
      const cards = document.getElementById('holdCards'); const wrap = document.querySelector('.hold-wrap');
      return { cardsDisplay: cards ? getComputedStyle(cards).display : null, tableDisplay: wrap ? getComputedStyle(wrap).display : null, rows: document.querySelectorAll('#holdBody tr').length, tipHidden: document.getElementById('holdTip') ? document.getElementById('holdTip').hidden : null };
    });
    console.log('V1823 1280', JSON.stringify(R['1280-light']));
    await d.ctx.close();
    fs.writeFileSync(path.join('/workspace/work_v1808', 'v1823-report.json'), JSON.stringify({ R, errors }, null, 1));
    console.log('v1823 QA done');
  }

  if (MODE === 'v1824') {
    /* ══ [v18.2.4] 클랜·친구 실시간 수익률 QA ══════════════════════════════════
       390 라이트/다크 — 미집계 0 · 0.00% 중립 배지 · 내 줄 +4.94% · 토글 · 탭바 가림 실측 */
    const R = {};
    V1824_DEMO = true;
    Object.assign(USER, { cash: 3895, usdCash: 0, watchlist: ['445680', '032620'], holdings: C1824_HOLD });
    USER.acctList = [{ id: 'a1', type: 'isa', name: 'ISA' }];
    USER.acctActive = 'a1';
    USER.acctBooks = { a1: { cash: 3895, usdCash: 0, usdSettling: [], holdings: C1824_HOLD, tradeLog: [] } };
    USER.tradeLog = Array.from({ length: 24 }, (_, i) => ({ ts: Date.now() - (24 - i) * 60000, code: '445680', side: i % 2 ? 'sell' : 'buy', qty: 1, price: 70000 }));
    const readClan = (pg) => pg.evaluate(() => {
      const txt = (e) => e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : null;
      return {
        kpi: [...document.querySelectorAll('#clanPane .g2-ck')].map(e => txt(e)),
        missions: [...document.querySelectorAll('#clanPane .ms-r')].map(e => txt(e)),
        rows: [...document.querySelectorAll('#clanRank .g2-lb')].map(r => ({ nm: txt(r.querySelector('.cr-nm')), pill: txt(r.querySelector('.g2-lb-r')), cls: r.querySelector('.g2-lb-r').className, sub: txt(r.querySelector('.cr-sub')), meta: txt(r.querySelector('.cr-meta')), w: r.querySelector('.g2-lb-gauge i').style.width })),
        my: txt(document.querySelector('#clanPane .clan-my .cmy-l')), sub: txt(document.querySelector('#clanPane .clan-my .cmy-sub')),
        seg: [...document.querySelectorAll('#clanPane .perf-seg button')].map(b => ({ t: txt(b), on: b.classList.contains('on') })),
        note: txt(document.querySelector('#clanPane .perf-note')),
        hof: [...document.querySelectorAll('#clanHof .hof-r')].map(e => txt(e)),
        docW: document.documentElement.scrollWidth, viewW: window.innerWidth,
        over: (() => { const o = []; const p = document.getElementById('clanPane'); if (!p) return o; const pr = p.getBoundingClientRect(); p.querySelectorAll('*').forEach(el => { const r = el.getBoundingClientRect(); if (!r.width || !r.height) return; if (r.right > pr.right + 1 || el.scrollWidth > el.clientWidth + 1) o.push(String(el.className || el.tagName).slice(0, 30)); }); return [...new Set(o)].slice(0, 8); })(),
      };
    });
    const readFriend = (pg) => pg.evaluate(() => {
      const txt = (e) => e ? (e.textContent || '').replace(/\s+/g, ' ').trim() : null;
      return {
        hero: txt(document.querySelector('.g2-fr-me')), rate: txt(document.querySelector('.g2-fr-rate')),
        rows: [...document.querySelectorAll('.g2-fr-rank .g2-fr-row')].map(r => ({ nm: txt(r.querySelector('.g2-fr-rowb b')), meta: txt(r.querySelector('.g2-fr-rowb span')), sub: txt(r.querySelector('.fr-sub2')), pill: txt(r.querySelector('.g2-fr-pill')), cls: r.querySelector('.g2-fr-pill').className })),
        seg: [...document.querySelectorAll('#friendBody .perf-seg button')].map(b => ({ t: txt(b), on: b.classList.contains('on') })),
        note: txt(document.querySelector('#friendBody .perf-note')), docW: document.documentElement.scrollWidth, viewW: window.innerWidth,
      };
    });
    const overl = (pg) => pg.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight + 500);
      return new Promise(res => setTimeout(() => {
        const tb = document.querySelector('.tabbar'); const tr = tb ? tb.getBoundingClientRect() : null;
        const hof = document.querySelector('#clanHof .hof-wrap'); const hr = hof ? hof.getBoundingClientRect() : null;
        const foot = document.querySelector('#view-clan .clan-foot'); const fr = foot ? foot.getBoundingClientRect() : null;
        res({ tbTop: tr ? Math.round(tr.top) : null, tbH: tr ? Math.round(tr.height) : null, hofBottom: hr ? Math.round(hr.bottom) : null, footBottom: fr ? Math.round(fr.bottom) : null, hofOverTab: (hr && tr) ? Math.round(hr.bottom - tr.top) : null, footOverTab: (fr && tr) ? Math.round(fr.bottom - tr.top) : null, scrollY: Math.round(window.scrollY), docH: document.documentElement.scrollHeight, tabbarVar: getComputedStyle(document.documentElement).getPropertyValue('--tabbar-h') });
      }, 350));
    });
    for (const [tag, theme] of [['m390-light', 'light'], ['m390-dark', 'dark']]) {
      const { ctx, pg } = await mkCtx({ width: 390, height: 844 }, { theme });
      await boot(pg, theme);
      await view(pg, 'clan', 1600);
      R[tag] = {};
      R[tag].clan = await readClan(pg);
      await shot(pg, `${PREFIX}-${tag}-clan`);
      await pg.evaluate(() => window.scrollTo(0, 420)); await pg.waitForTimeout(300);
      await shot(pg, `${PREFIX}-${tag}-clan-league`);
      R[tag].overlap = await overl(pg);
      await shot(pg, `${PREFIX}-${tag}-clan-bottom`);
      await pg.evaluate(() => window.scrollTo(0, 0));
      /* 토글 — 이번 달 */
      await pg.evaluate(() => { const b = document.querySelector('#clanPane .perf-seg button[data-pb="month"]'); if (b) b.click(); }); await pg.waitForTimeout(500);
      R[tag].clanMonth = await readClan(pg);
      await pg.evaluate(() => window.scrollTo(0, 420)); await pg.waitForTimeout(200);
      await shot(pg, `${PREFIX}-${tag}-clan-month`);
      /* 멤버 상세 — 이정현(보유 초기화) */
      await pg.evaluate(() => { const r = [...document.querySelectorAll('#clanRank .g2-lb')].find(x => /이정현/.test(x.textContent)); if (r) r.click(); }); await pg.waitForTimeout(600);
      R[tag].memberCard = await pg.evaluate(() => { const lg = document.querySelector('.lite-gate-body') || document.querySelector('.overlay:not([hidden])'); return lg ? lg.innerText.replace(/\s+/g, ' ').slice(0, 400) : null; });
      await shot(pg, `${PREFIX}-${tag}-clan-member`);
      await pg.evaluate(() => { const x = document.getElementById('liteClose'); if (x) x.click(); }); await pg.waitForTimeout(400);
      /* 누적으로 되돌리고 친구 */
      await pg.evaluate(() => { const b = document.querySelector('#clanPane .perf-seg button[data-pb="cum"]'); if (b) b.click(); }); await pg.waitForTimeout(300);
      await view(pg, 'friend', 1600);
      R[tag].friend = await readFriend(pg);
      await shot(pg, `${PREFIX}-${tag}-friend`);
      await ctx.close();
    }
    console.log('V1824 ' + JSON.stringify(R));
  }

  if (MODE === 'v1827') {
    /* ══ [v18.2.7] 종목 세부화면 히어로 카드 QA ══════════════════════════════════
       ① 통합/KRX/NXT 스트립 — 배지↔가격 간격(붙음) · 가격↔다음 배지 간격(벌어짐) · 세로 구분선
       ② 관심~메모 툴바 — 높이·히어로 카드 높이 · 한 줄/줄바꿈 · 라벨 잘림 0
       node tests/mint-shots.mjs /workspace/tmp/v1827 v1827 v1827 */
    const DL = '/workspace/downloads';
    const R = {};
    const measure = (pg) => pg.evaluate(() => {
      const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
      const tb = document.querySelector('#stockDetailScreen .d-toolbar');
      const tools = [...document.querySelectorAll('#stockDetailScreen .d-toolbar .d-tool')];
      const hero = document.querySelector('#stockDetailScreen .stock-overview-panel');
      const boxes = [...document.querySelectorAll('#stockDetailScreen .ex-row > .ex-box')];
      const ex = boxes.map((b, i) => {
        const badge = b.querySelector('.ex-b'), px = b.querySelector('.ex-px'), ch = b.querySelector('.ex-ch'), v = b.querySelector('.ex-v');
        const nb = boxes[i + 1] ? boxes[i + 1].querySelector('.ex-b') : null;
        const br = rr(badge), pr = rr(px), cr = rr(ch), vr = rr(v), nbr = rr(nb), bxr = rr(b);
        return { cls: (b.className || '').trim(), boxW: bxr ? bxr.w : null, boxH: bxr ? bxr.h : null,
          badgeToPrice: (br && pr) ? Math.round(pr.l - br.r) : null,
          priceToNextBadge: (pr && nbr) ? Math.round(nbr.l - pr.r) : null,
          badgeInset: (br && bxr) ? Math.round(br.l - bxr.l) : null,
          priceInsetRight: (pr && bxr) ? Math.round(bxr.r - pr.r) : null,
          badgePriceSameRow: (br && pr) ? (br.t < pr.b && pr.t < br.b) : null,
          divider: (i > 0 && bxr) ? getComputedStyle(b).borderLeftWidth : null };
      });
      return {
        vw: innerWidth, docW: document.documentElement.scrollWidth,
        hero: rr(hero), head: rr(document.querySelector('#stockDetailScreen .d-head')),
        toolbar: rr(tb), toolDir: tools[0] ? getComputedStyle(tools[0]).flexDirection : null,
        tool: tools.map(t => ({ lab: (t.textContent || '').trim(), w: rr(t).w, h: rr(t).h, ic: rr(t.querySelector('.dt-ic')).w })),
        toolRows: tb ? new Set(tools.map(t => Math.round(t.getBoundingClientRect().top))).size : null,
        toolClipped: tools.filter(t => { const s = t.querySelector('span'); return s && s.scrollWidth > s.clientWidth + 1; }).map(t => (t.textContent || '').trim()),
        ex, exRowH: (rr(document.querySelector('#stockDetailScreen .ex-row')) || {}).h,
        stats: rr(document.querySelector('#stockDetailScreen .d-stats')),
        scrollY: window.scrollY,
      };
    });
    for (const [tag, vp, theme, save] of [
      ['tablet-1280', { width: 1280, height: 800 }, 'light', true],
      ['tablet-1100', { width: 1100, height: 800 }, 'light', true],
      ['tablet-1024', { width: 1024, height: 768 }, 'light', false],
      ['tablet-1280-dark', { width: 1280, height: 800 }, 'dark', false],
      ['mobile-390', { width: 390, height: 844 }, 'light', true],
      ['mobile-360', { width: 360, height: 760 }, 'light', false],
    ]) {
      const m = await mkCtx(vp, { theme });
      await boot(m.pg, theme);
      await m.pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await m.pg.waitForTimeout(2800);
      await m.pg.evaluate(() => { document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; }); document.body.classList.remove('menu-open'); window.scrollTo(0, 0); });
      await m.pg.waitForTimeout(300);
      /* 1024 처럼 히어로가 화면 아래에 걸린 폭에서는 히어로+스트립이 함께 보이게 스크롤 */
      await m.pg.evaluate(() => { const h = document.querySelector('#stockDetailScreen .stock-overview-panel'); if (!h) return; const t = h.getBoundingClientRect().top; if (t > 90) window.scrollTo(0, window.scrollY + t - 12); });
      await m.pg.waitForTimeout(500);
      R[tag] = await measure(m.pg);
      if (save) await m.pg.screenshot({ path: path.join(DL, `live-stock-v1827-${tag}-detail-top.png`) });
      console.log('V1827', tag, JSON.stringify(R[tag]));
      await m.ctx.close();
    }
    fs.mkdirSync('/workspace/tmp/v1827', { recursive: true });
    fs.writeFileSync('/workspace/tmp/v1827/v1827-report.json', JSON.stringify({ R, errors }, null, 1));
    console.log('v1827 QA done');
  }

  if (MODE === 'v1828') {
    /* ══ [v18.2.8] 종목 세부화면 상단 메타·스트립·체결 흐름 압축 QA ═══════════════
       ① 메타 문구가 액션 툴바 오른쪽 한 줄로 (와이드) · 좁은 폭은 위아래 유지
       ② 통합/KRX/NXT 아래 '장 마감 · 최종 종가 기준' 안내 띠 사라짐
       ③ 체결 흐름 4지표 — ≥720px 1줄 4칸 · <720px 2×2
       node tests/mint-shots.mjs /workspace/tmp/v1828 v1828 v1828
       V1828_FINAL=1 이면 downloads/live-stock-v1828-*.png 로 저장 */
    const DL = '/workspace/downloads';
    const FINAL = !!process.env.V1828_FINAL;
    const R = {};
    const measure = (pg) => pg.evaluate(() => {
      const rr = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
      const q = (s) => document.querySelector(s);
      const sy = window.scrollY;
      const hero = q('#stockDetailScreen .stock-overview-panel');
      const tb = q('#stockDetailScreen .d-toolbar');
      const meta = q('#stockDetailScreen .sd-meta');
      const tools = [...document.querySelectorAll('#stockDetailScreen .d-toolbar .d-tool')];
      const tr = rr(tb), mr = rr(meta), hr = rr(hero), head = rr(q('#stockDetailScreen .d-head')), dtop = rr(q('#stockDetailScreen .d-top')), act = rr(q('#stockDetailScreen .d-actrow'));
      const metaKids = meta ? [...meta.children].filter(c => !c.hidden && getComputedStyle(c).display !== 'none' && (c.textContent || '').trim()) : [];
      const metaBg = meta ? getComputedStyle(meta) : null;
      const exRow = q('#stockDetailScreen .ex-row');
      const exNote = q('#stockDetailScreen .ex-row .ex-note');
      const exBoxes = [...document.querySelectorAll('#stockDetailScreen .ex-row > .ex-box')];
      const matrix = q('#stockDetailScreen .sd-matrix-card');
      const g = q('#dGlance');
      const gVisible = !!(g && !g.hidden && getComputedStyle(g).display !== 'none' && g.getBoundingClientRect().height > 0);
      const grid = q('#dGlance .dg-grid');
      const cells = grid ? [...grid.children] : [];
      const cellInfo = cells.map(c => { const k = c.querySelector('.dg-k'), v = c.querySelector('.dg-v'), h = c.querySelector('.dg-hint'); const cr = rr(c), vr = rr(v), hr2 = rr(h); return {
        w: cr.w, h: cr.h, topAbs: cr.t + sy, k: k ? k.textContent : null, v: v ? v.textContent : null, hint: h ? h.textContent : null,
        vClipped: v ? v.scrollWidth > v.clientWidth + 1 : null, overRight: (hr2 && cr) ? Math.round(hr2.r - cr.r) : null,
        valueRow: vr ? Math.round(vr.t - cr.t) : null }; });
      const gRows = cells.length ? [...new Set(cells.map(c => Math.round(c.getBoundingClientRect().top)))].length : 0;
      const gCols = cells.length ? [...new Set(cells.map(c => Math.round(c.getBoundingClientRect().left)))].length : 0;
      const info = rr(q('#stockDetailScreen .info-panel'));
      const orderBar = rr(q('#stockDetailScreen .detail-trade-actions'));
      return {
        vw: innerWidth, docW: document.documentElement.scrollWidth, scrollY: sy,
        hero: hr, head, dtop, actrow: act, toolbar: tr, meta: mr,
        metaSameRowAsTools: (tr && mr) ? (mr.t < tr.b && tr.t < mr.b) : null,
        metaGapFromTools: (tr && mr) ? Math.round(mr.l - tr.r) : null,
        metaInsideToolbarBox: (tr && mr) ? (mr.l >= tr.l - 1 && mr.r <= tr.r + 1) : null,
        metaText: meta ? (meta.innerText || '').replace(/\s+/g, ' ').trim() : '',
        metaKids: metaKids.length, metaClipped: meta ? meta.scrollWidth > meta.clientWidth + 1 : null,
        metaOverflowX: metaBg ? metaBg.overflowX : null,
        toolRows: tb ? new Set(tools.map(t => Math.round(t.getBoundingClientRect().top))).size : null,
        toolClipped: tools.filter(t => { const s = t.querySelector('span'); return s && s.scrollWidth > s.clientWidth + 1; }).map(t => (t.textContent || '').trim()),
        toolOverflowRight: tb ? tools.filter(t => t.getBoundingClientRect().right > tb.getBoundingClientRect().right + 1).length : null,
        exRowH: rr(exRow) ? rr(exRow).h : null, exBoxH: exBoxes.length ? rr(exBoxes[0]).h : null,
        exNote: exNote ? { h: rr(exNote).h, text: (exNote.textContent || '').slice(0, 60) } : null,
        matrixH: rr(matrix) ? rr(matrix).h : null,
        matrixBottomAbs: rr(matrix) ? Math.round(rr(matrix).b + sy) : null,
        orderBarH: orderBar ? orderBar.h : null,
        glanceVisible: gVisible, glanceH: gVisible ? Math.round(rr(g).h) : 0,
        glanceTopAbs: gVisible ? Math.round(rr(g).t + sy) : null,
        gridCols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : null,
        gridDisplay: grid ? getComputedStyle(grid).display : null,
        gRows, gCols, cells: cellInfo,
        rowsH: q('#dGlance .dg-lean') ? Math.round(rr(q('#dGlanceBody')).h) : null,
        infoTopAbs: info ? Math.round(info.t + sy) : null,
        heroTopAbs: hr ? Math.round(hr.t + sy) : null,
        aboveTabs: (info && hr) ? Math.round(info.t + sy - (hr.t + sy)) : null,
        pageH: Math.round(document.documentElement.scrollHeight),
        docOverflow: document.documentElement.scrollWidth - innerWidth,
      };
    });
    const vps = [
      ['tablet-1280', { width: 1280, height: 800 }, 'light', true],
      ['tablet-1100', { width: 1100, height: 800 }, 'light', true],
      ['tablet-1024', { width: 1024, height: 768 }, 'light', false],
      ['tablet-900', { width: 900, height: 800 }, 'light', false],
      ['tablet-768', { width: 768, height: 900 }, 'light', false],
      ['tablet-1159', { width: 1159, height: 800 }, 'light', false],
      ['tablet-1160', { width: 1160, height: 800 }, 'light', false],
      ['tablet-1280-dark', { width: 1280, height: 800 }, 'dark', 'tmp'],
      ['mobile-390', { width: 390, height: 844 }, 'light', true],
      ['mobile-360', { width: 360, height: 760 }, 'light', false],
    ];
    for (const [tag, vp, theme, save] of vps) {
      const m = await mkCtx(vp, { theme });
      await boot(m.pg, theme);
      await m.pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await m.pg.waitForTimeout(3200);
      await m.pg.evaluate(() => { document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; }); document.body.classList.remove('menu-open'); window.scrollTo(0, 0); });
      await m.pg.waitForTimeout(400);
      await m.pg.evaluate(() => { const h = document.querySelector('#stockDetailScreen .stock-overview-panel'); if (!h) return; const t = h.getBoundingClientRect().top; if (t > 90) window.scrollTo(0, window.scrollY + t - 12); });
      await m.pg.waitForTimeout(500);
      R[tag] = await measure(m.pg);
      if (save) {
        const p = (save === 'tmp' || !FINAL) ? path.join(OUT, `v1828-${tag}-detail-top.png`) : path.join(DL, `live-stock-v1828-${tag}-detail-top.png`);
        await m.pg.screenshot({ path: p });
      }
      console.log('V1828', tag, JSON.stringify(R[tag]));
      await m.ctx.close();
    }
    fs.mkdirSync('/workspace/tmp/v1828', { recursive: true });
    fs.writeFileSync(path.join('/workspace/tmp/v1828', FINAL ? 'v1828-report-final.json' : (process.env.V1828_OUT || 'v1828-report-before.json')), JSON.stringify({ R, errors }, null, 1));
    console.log('v1828 QA done', errors.length ? errors.slice(0, 5) : 'no errors');
  }

  if (MODE === 'v1829') {
    /* ══ [v18.2.9] 7건 통합 QA — 차트 설정 스크롤 · 매물대 오버레이 · 슬림 거래량 · ETF · 해외 미리보기 · 해외 상세/주문 분리 · 호가창 겹침
       node tests/mint-shots.mjs /workspace/tmp/v1829 v1829 v1829
       V1829_FINAL=1 이면 downloads/live-stock-v1829-*.png 로 저장 */
    const DL = '/workspace/downloads';
    const FINAL = !!process.env.V1829_FINAL;
    const R = {};
    const rr = (pg, sel) => pg.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; }, sel);
    for (const [tag, vp, theme, mobile] of [['m390', { width: 390, height: 844 }, 'light', true], ['m360', { width: 360, height: 760 }, 'light', true], ['t1280', { width: 1280, height: 800 }, 'light', false]]) {
      if (process.env.V1829_TAG && !new RegExp(process.env.V1829_TAG).test(tag)) continue;
      const m = await mkCtx(vp, { theme });
      const pg = m.pg; const save = mobile && FINAL; const out = {};
      const snap = async (opt) => { await pg.evaluate(() => { const t = document.getElementById('toastWrap'); if (t) t.innerHTML = ''; }); await pg.screenshot(opt); };
      await boot(pg, theme);
      /* ── A. 차트(셀트리온) + 차트 설정 스크롤 ── */
      await pg.evaluate(() => { try { window.__diag.openTrade('068270'); } catch (e) { } });
      await pg.waitForTimeout(2600);
      await pg.evaluate(() => { document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; }); document.body.classList.remove('menu-open'); window.scrollTo(0, 0); });
      await pg.waitForTimeout(300);
      await pg.evaluate(() => { const b = document.querySelector('#stockDetailScreen .info-tabs button[data-info="chart"]'); if (b) b.click(); });
      await pg.waitForTimeout(2000);
      await pg.evaluate(() => { const t = document.querySelector('#stockDetailScreen .info-tabs'); if (!t) return; const r = t.getBoundingClientRect(); window.scrollTo(0, Math.max(0, window.scrollY + r.top - 70)); });
      await pg.waitForTimeout(700);
      out.chart = await pg.evaluate(() => {
        const c = document.querySelector('#chart'); const r = c ? c.getBoundingClientRect() : null; const g = (() => { try { return window.__diag.chartGeo(); } catch (e) { return null; } })();
        return { canvas: r ? { w: Math.round(r.width), h: Math.round(r.height), t: Math.round(r.top), b: Math.round(r.bottom) } : null, geo: g ? { priceH: g.priceH, volH: g.volH, padL: g.padL, plotW: g.plotW, vpColW: g.vpColW, x1c: g.x1c, x1: g.x1 } : null };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-chart-volume-profile.png' : `v1829-${tag}-chart.png`) });
      await pg.evaluate(() => { const b = document.getElementById('ccGear'); if (b) b.click(); });
      await pg.waitForTimeout(600);
      out.cc = await pg.evaluate(() => {
        const box = document.querySelector('#ccOv .cc-box'), body = document.querySelector('#ccOv .cc-body'), head = document.querySelector('#ccOv .cc-h');
        if (!box || !body) return null;
        const r = (e) => { const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height), l: Math.round(b.left), r: Math.round(b.right) }; };
        const first = body.querySelector('.cc-sec'); const fr = first ? first.getBoundingClientRect() : null;
        body.scrollTop = 0; const top0 = body.scrollTop; const br = r(body);
        const firstVisibleAtTop = !!(fr && fr.top >= br.t - 1 && fr.bottom <= br.b + 1);
        body.scrollTop = body.scrollHeight; const bottom = body.scrollTop; body.scrollTop = 0;
        return { box: r(box), head: r(head), body: br, bodyScrollH: body.scrollHeight, bodyClientH: body.clientHeight, canScroll: body.scrollHeight > body.clientHeight + 2, top0, bottom, firstVisibleAtTop, vh: innerHeight, inViewport: r(box).t >= 0 && r(box).b <= innerHeight + 1 };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-chart-settings-scroll.png' : `v1829-${tag}-cc.png`) });
      await pg.evaluate(() => { const x = document.getElementById('ccX'); if (x) x.click(); });
      /* ── B. 호가창 + 주문 폼 ── */
      await pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
      await pg.waitForTimeout(2200);
      await pg.evaluate(() => { try { window.__diag.openOrder('005930', 'buy'); } catch (e) { } });
      await pg.waitForTimeout(2200);
      /* 호가 행을 눌러 선택(picked) 상태와 주문가 반영까지 확인 */
      await pg.evaluate(() => { const r = document.querySelector('#orderBookBody .obc-r[data-p="182300"]'); if (r) r.click(); });
      await pg.waitForTimeout(500);
      out.order = await pg.evaluate(() => {
        const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
        const pane = document.querySelector('#stockOrderScreen .order-book-pane'), form = document.querySelector('#stockOrderScreen .order-config-pane');
        const pr = rect(pane), fr = rect(form);
        const body = document.querySelector('#orderBookBody'); const br = rect(body);
        const rows = [...document.querySelectorAll('#orderBookBody .obc-r')];
        const rowOver = rows.filter(x => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.right > (br ? br.r : pr.r) + 1 || r.left < (br ? br.l : pr.l) - 1); }).length;
        const txtOver = rows.filter(x => { const p = x.querySelector('.obc-p'), q = x.querySelector('.obc-q'); if (!p || !q) return false; const a = p.getBoundingClientRect(), b = q.getBoundingClientRect(), rr2 = x.getBoundingClientRect(); return a.right > b.left + 1 || a.left < rr2.left - 1 || b.right > rr2.right + 1; }).map(x => (x.textContent || '').trim().slice(0, 20));
        const fkids = [...form.querySelectorAll('.mo-mode,.mo-type,.ot-select,.mo-step,.mo-quick,.mo-avail,.mo-total,.submit,.mo-mkt')];
        const fOver = fkids.filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.left < fr.l - 1 || r.right > fr.r + 1); }).map(e => ({ c: String(e.className || e.id).slice(0, 24), l: Math.round(e.getBoundingClientRect().left), r: Math.round(e.getBoundingClientRect().right) }));
        /* 호가창 오른쪽 끝이 폼 왼쪽을 넘어 덮는지 */
        const cover = rect(body) ? Math.max(0, Math.round(rect(body).r - fr.l)) : null;
        const docW = document.documentElement.scrollWidth, vw = innerWidth;
        const cta = document.querySelector('#usCta');
        const fn = document.querySelector('#stockOrderScreen .order-footnote'), tb = document.querySelector('#tabbar');
        const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), h: Math.round(b.height) }; };
        return { vw, docW, pane: pr, form: fr, bookBody: br, rows: rows.length, rowOver, txtOver, fOver, cover, tableW: rect(document.querySelector('#stockOrderScreen .mo-grid')), footnote: r(fn), tabbar: r(tb), fnOverTab: (fn && tb) ? Math.round(fn.getBoundingClientRect().bottom - tb.getBoundingClientRect().top) : null, picked: (() => { const p = document.querySelector('#orderBookBody .obc-r.picked'); return p ? { p: p.dataset.p, shadow: getComputedStyle(p).boxShadow, bg: getComputedStyle(p).backgroundColor } : null; })(), pxVal: (document.getElementById('pxInput') || {}).value };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-orderbook-390.png' : `v1829-${tag}-order.png`) });
      /* ── C. ETF 메뉴 ── */
      await pg.evaluate(() => { try { window.__diag.showView('etf'); } catch (e) { } });
      await pg.waitForTimeout(2400);
      out.etf = await pg.evaluate(() => {
        const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
        const wrap = document.querySelector('#etfRows'); const head = document.querySelector('#view-etf .etf-table-head');
        const rows = [...document.querySelectorAll('#etfRows .etf-row')];
        const bad = [];
        rows.forEach((row, i) => {
          const rk = row.querySelector('.rk'), lg = row.querySelector('.lgo'), c1 = row.querySelector('.c1'), e2 = row.querySelector('.e2-nm b'), c2 = row.querySelector('.c2'), c3 = row.querySelector('.c3');
          const a = rect(rk), b = rect(lg), c = rect(c1), p = rect(c2), q = rect(c3), rr2 = rect(row);
          const hit = (x, y) => x && y && x.l < y.r - 1 && y.l < x.r - 1 && x.t < y.b - 1 && y.t < x.b - 1;
          const over = hit(a, b) || hit(b, c) || hit(c, p) || hit(p, q) || (rr2 && (a.l < rr2.l - 1 || q.r > rr2.r + 1));
          const nameClip = e2 ? (e2.scrollWidth > e2.clientWidth + 1) : false;
          if (over || nameClip) bad.push({ i: i + 1, nm: e2 ? e2.textContent : '', over, nameClip, rk: a, lgo: b, c1: c });
        });
        const hr = rect(head), wrapR = rect(wrap);
        return { vw: innerWidth, docW: document.documentElement.scrollWidth, rows: rows.length, bad: bad.slice(0, 5), badN: bad.length, head: hr, headH: hr ? hr.h : null, headClipped: head ? (head.scrollHeight > head.clientHeight + 1) : null, firstRow: rect(rows[0]), headText: head ? head.innerText.replace(/\s+/g, ' ').trim() : '' };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-etf-390.png' : `v1829-${tag}-etf.png`) });
      /* ── D. 해외 미리보기 ── */
      await pg.evaluate(() => { try { window.__diag.openUS('NVDA'); } catch (e) { } });
      await pg.waitForTimeout(2200);
      await pg.evaluate(() => { try { window.__diag.sidePreview('NVDA'); } catch (e) { } });
      await pg.waitForTimeout(1800);
      out.usPrev = await pg.evaluate(() => {
        const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
        const panel = document.querySelector('#stockSidePanel'), body = document.querySelector('#stockSideBody'), acts = document.querySelector('#stockSideActionsUs');
        const btns = [...document.querySelectorAll('#stockSideActionsUs button')].filter(b => b.offsetParent);
        const r = rect(panel), br = rect(body), ar = rect(acts);
        return { vh: innerHeight, panel: r, body: br, bodyScrollH: body ? body.scrollHeight : null, bodyClientH: body ? body.clientHeight : null, noScroll: body ? body.scrollHeight <= body.clientHeight + 2 : null, acts: ar, btns: btns.map(b => ({ t: (b.textContent || '').trim(), r: rect(b) })), allVisible: !!(ar && r && ar.b <= r.b + 1 && (!body || body.scrollHeight <= body.clientHeight + 2)) };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-us-preview-390.png' : `v1829-${tag}-usprev.png`) });
      await pg.evaluate(() => { try { document.getElementById('stockSideClose')?.click(); } catch (e) { } });
      await pg.waitForTimeout(400);
      /* ── E. 해외 상세 ↔ 주문 분리 ── */
      out.usDetail = await pg.evaluate(() => {
        const d = document.querySelector('#usDetailScreen'), o = document.querySelector('#usOrderScreen');
        const vis = (e) => !!(e && !e.hidden && e.offsetParent !== null);
        return { detailVis: vis(d), orderVis: vis(o), ctaVis: (() => { const c = document.getElementById('usCta'); return !!(c && !c.hidden && getComputedStyle(c).display !== 'none'); })(), ctaRect: (() => { const c = document.getElementById('usCta'); if (!c) return null; const b = c.getBoundingClientRect(); const cs = getComputedStyle(c); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), pos: cs.position, bottom: cs.bottom, z: cs.zIndex, hidden: c.hidden }; })(), tabbarRect: (() => { const c = document.getElementById('tabbar'); if (!c) return null; const b = c.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom) }; })(), detailTitle: d ? (d.innerText || '').slice(0, 60) : '' };
      });
      if (mobile && FINAL) {
        await snap(path.join(DL, 'live-stock-v1829-us-detail-390.png'));
      } else if (mobile) await snap({ path: path.join(OUT, `v1829-${tag}-usdetail.png`) });
      /* 미리보기 매수 버튼 → 분리된 주문창 */
      await pg.evaluate(() => { try { window.__diag.sidePreview('NVDA'); } catch (e) { } });
      await pg.waitForTimeout(1000);
      await pg.evaluate(() => { const b = document.querySelector('#stockSideActionsUs [data-usside-order="buy"]'); if (b) b.click(); });
      await pg.waitForTimeout(1800);
      out.usOrder = await pg.evaluate(() => {
        const rect = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
        const d = document.querySelector('#usDetailScreen'), o = document.querySelector('#usOrderScreen');
        const vis = (e) => !!(e && !e.hidden && e.offsetParent !== null);
        const sub = document.querySelector('#usSubmit'); const px = document.querySelector('#usPxIn'); const qty = document.querySelector('#usQtyIn');
        const tabs = document.querySelector('#usOrderTabs');
        const back = document.querySelector('#usOrderScreen .us-order-back') || document.querySelector('#usOrderBack');
        return { detailVis: vis(d), orderVis: vis(o), title: o ? (o.innerText || '').slice(0, 80) : '', sub: sub ? { t: sub.textContent.trim(), r: rect(sub) } : null, px: px ? px.value : null, qty: qty ? qty.value : null, tabsN: tabs ? tabs.querySelectorAll('button').length : 0, back: rect(back), vh: innerHeight, docW: document.documentElement.scrollWidth, vw: innerWidth, subInView: sub ? (rect(sub).t >= 0 && rect(sub).b <= innerHeight) : null };
      });
      if (mobile) await snap({ path: path.join(FINAL ? DL : OUT, FINAL ? 'live-stock-v1829-us-detail-and-order-390.png' : `v1829-${tag}-usorder.png`) });
      /* 뒤로 → 상세 복귀 */
      out.usBack = await pg.evaluate(() => { const b = document.querySelector('#usOrderBack'); if (b) b.click(); return new Promise(res => setTimeout(() => { const d = document.querySelector('#usDetailScreen'), o = document.querySelector('#usOrderScreen'); const vis = (e) => !!(e && !e.hidden && e.offsetParent !== null); res({ detailVis: vis(d), orderVis: vis(o) }); }, 500)); });
      R[tag] = out;
      console.log('V1829', tag, JSON.stringify(out).slice(0, 4000));
      await m.ctx.close();
    }
    fs.mkdirSync('/workspace/tmp/v1829', { recursive: true });
    fs.writeFileSync(path.join('/workspace/tmp/v1829', FINAL ? 'v1829-report-final.json' : (process.env.V1829_OUT || 'v1829-report-before.json')), JSON.stringify({ R, errors }, null, 1));
    console.log('v1829 QA done', errors.length ? errors.slice(0, 5) : 'no errors');
  }

  if (MODE === 'v18210') {
    /* ══ [v18.2.10] 해외↔국내 상세·미리보기 통일 · 해외 로고 · 보유 카드 · Google 로그인 버튼 QA
       node tests/mint-shots.mjs /workspace/tmp/v18210 v18210 v18210
       V18210_FINAL=1 → downloads/live-stock-v18210-*.png 저장 */
    const DL = '/workspace/downloads';
    const FINAL = !!process.env.V18210_FINAL;
    const tmp = '/workspace/tmp/v18210'; fs.mkdirSync(tmp, { recursive: true });
    const R = {};
    const rects = () => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
      const q = (s) => document.querySelector(s);
      const qa = (s) => [...document.querySelectorAll(s)];
      return { r, q, qa };
    };
    const vp = { width: 390, height: 844 };
    const m = await mkCtx(vp, { theme: 'light' });
    const pg = m.pg;
    const clear = async () => { await pg.evaluate(() => { document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; }); document.body.classList.remove('menu-open'); const t = document.getElementById('toastWrap'); if (t) t.innerHTML = ''; }); };
    const snap = async (name) => { await clear(); await pg.screenshot({ path: FINAL ? path.join(DL, name) : path.join(tmp, name) }); console.log('shot', name); };
    await boot(pg, 'light');

    /* ── 1. 국내 미리보기 ── */
    await pg.evaluate(() => { window.scrollTo(0, 0); try { window.__diag.sidePreview('005930'); } catch (e) { } });
    await pg.waitForTimeout(1800);
    R.krPrev = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), h: Math.round(b.height) }; };
      const panel = document.querySelector('#stockSidePanel'), body = document.querySelector('#stockSideBody');
      const acts = [...document.querySelectorAll('#stockSidePanel .ss2-actions button')].filter(b => b.offsetParent);
      return { panel: r(panel), bodyH: body ? r(body).h : null, bodyScrollH: body ? body.scrollHeight : null, noScroll: body ? body.scrollHeight <= body.clientHeight + 2 : null,
        price: (document.querySelector('#stockSidePanel .sp2-price') || {}).textContent, status: (document.querySelector('#stockSidePanel .sp2-status') || {}).innerText,
        note: (document.querySelector('#stockSidePanel .sp2-note') || {}).textContent, statsN: document.querySelectorAll('#stockSidePanel .sp2-st').length,
        statTexts: [...document.querySelectorAll('#stockSidePanel .sp2-st')].map(x => x.innerText.replace(/\s+/g, ' ')),
        chartH: r(document.querySelector('#stockSidePanel .sp2-chart')) ? r(document.querySelector('#stockSidePanel .sp2-chart')).h : null,
        acts: acts.map(b => ({ t: b.textContent.trim(), r: r(b) })), allVisible: !!(body && body.scrollHeight <= body.clientHeight + 2) };
    });
    await snap('live-stock-v18210-kr-preview-390.png');
    await pg.evaluate(() => { const x = document.getElementById('stockSideClose'); if (x) x.click(); });
    await pg.waitForTimeout(500);

    /* ── 2. 국내 상세 상단 ── */
    await pg.evaluate(() => { try { window.__diag.openTrade('005930'); } catch (e) { } });
    await pg.waitForTimeout(2800);
    await clear();
    await pg.evaluate(() => { window.scrollTo(0, 0); const h = document.querySelector('#stockDetailScreen .stock-overview-panel'); if (h) { const t = h.getBoundingClientRect().top; if (t > 90) window.scrollTo(0, window.scrollY + t - 12); } });
    await pg.waitForTimeout(500);
    R.krDetail = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      const d = document.querySelector('#stockDetailScreen');
      return { hero: r(d.querySelector('.stock-overview-panel')), head: r(d.querySelector('.d-head')), top: r(d.querySelector('.d-top')), toolbar: r(d.querySelector('.d-toolbar')),
        toolsN: d.querySelectorAll('.d-toolbar .d-tool').length, toolRows: new Set([...d.querySelectorAll('.d-toolbar .d-tool')].map(t => Math.round(t.getBoundingClientRect().top))).size,
        board: r(d.querySelector('.sd-board')), matrix: r(d.querySelector('.sd-matrix-card')), statsN: d.querySelectorAll('.d-stats .st').length, statsCols: getComputedStyle(d.querySelector('.d-stats')).gridTemplateColumns.split(' ').length,
        exRow: r(d.querySelector('.ex-row')), exN: d.querySelectorAll('.ex-row .ex-box').length, actions: r(d.querySelector('.detail-trade-actions')),
        price: (d.querySelector('#dPrice') || {}).textContent, src: (d.querySelector('#dSrc') || {}).textContent, name: (d.querySelector('#dName') || {}).innerText.replace(/\s+/g, ' '),
        info: r(d.querySelector('.info-panel')), tabs: [...d.querySelectorAll('.info-tabs button')].map(b => b.textContent.trim()), docW: document.documentElement.scrollWidth, vw: innerWidth };
    });
    await snap('live-stock-v18210-kr-detail-390.png');

    /* ── 3. 해외 상세 상단 (같은 클래스·레이아웃인지 수치 비교) ── */
    await pg.evaluate(() => { try { window.__diag.openUS('NVDA'); } catch (e) { } });
    await pg.waitForTimeout(2800);
    await clear();
    await pg.evaluate(() => { window.scrollTo(0, 0); const h = document.querySelector('#usDetailScreen .stock-overview-panel'); if (h) { const t = h.getBoundingClientRect().top; if (t > 90) window.scrollTo(0, window.scrollY + t - 12); } });
    await pg.waitForTimeout(600);
    R.usDetail = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      const d = document.querySelector('#usDetailScreen');
      const logo = d.querySelector('#usdName .us-tick'); const lgIm = logo ? logo.querySelector('img.ut-im') : null;
      return { hero: r(d.querySelector('.stock-overview-panel')), head: r(d.querySelector('.d-head')), top: r(d.querySelector('.d-top')), toolbar: r(d.querySelector('.d-toolbar')),
        toolsN: d.querySelectorAll('.d-toolbar .d-tool').length, toolRows: new Set([...d.querySelectorAll('.d-toolbar .d-tool')].map(t => Math.round(t.getBoundingClientRect().top))).size,
        board: r(d.querySelector('.sd-board')), matrix: r(d.querySelector('.sd-matrix-card')), statsN: d.querySelectorAll('.d-stats .st').length, statsCols: getComputedStyle(d.querySelector('.d-stats')).gridTemplateColumns.split(' ').length,
        statTexts: [...d.querySelectorAll('.d-stats .st')].map(x => x.innerText.replace(/\s+/g, ' ')),
        exRow: r(d.querySelector('.ex-row')), exN: d.querySelectorAll('.ex-row .ex-box').length,
        exTexts: [...d.querySelectorAll('.ex-row .ex-box')].map(x => x.innerText.replace(/\s+/g, ' ')),
        actions: r(d.querySelector('.detail-trade-actions')), actionTexts: [...d.querySelectorAll('#usDetailScreen .detail-trade-actions button')].map(b => b.textContent.trim()),
        price: (d.querySelector('#usdPrice') || {}).textContent, src: (d.querySelector('#usdSrc') || {}).textContent, change: (d.querySelector('#usdChange') || {}).innerText,
        name: (d.querySelector('#usdName') || {}).innerText.replace(/\s+/g, ' '), code: (d.querySelector('#usdCode') || {}).textContent,
        tags: (d.querySelector('#usdTags') || {}).innerText.replace(/\s+/g, ' '), live: (d.querySelector('#usdLive') || {}).textContent,
        logoOn: !!(logo && logo.classList.contains('on')), logoImg: !!(lgIm && lgIm.naturalWidth > 0),
        info: r(d.querySelector('.info-panel')), tabs: [...d.querySelectorAll('#usInfoTabs button')].map(b => b.textContent.trim()),
        summaryBigPrice: !!d.querySelector('.us-px-big'), usCta: !!document.getElementById('usCta'),
        orderVis: (() => { const o = document.getElementById('usOrderScreen'); return !!(o && !o.hidden); })(),
        docW: document.documentElement.scrollWidth, vw: innerWidth };
    });
    await snap('live-stock-v18210-us-detail-390.png');

    /* ── 4. 해외 상세 탭: 요약 → 차트(전체화면) → 시세/호가 동작 ── */
    await pg.evaluate(() => { const b = document.querySelector('#usInfoTabs button[data-uinfo="chart"]'); if (b) b.click(); });
    await pg.waitForTimeout(2200);
    R.usChartFs = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      const cv = document.getElementById('chart'); const cc = document.getElementById('chartCard');
      return { fs: document.body.classList.contains('dt-chart-fs'), chartCardInUs: !!(cc && cc.closest('#usDetailScreen')), canvas: r(cv), cvW: cv ? cv.width : null, cvH: cv ? cv.height : null, boxH: (() => { const b = document.querySelector('#chartCard .chart-box'); return b ? Math.round(b.getBoundingClientRect().height) : null; })(), vh: innerHeight,
        headerHidden: (() => { const h = document.querySelector('.site-header'); return !h || getComputedStyle(h).display === 'none'; })(),
        tabbarHidden: (() => { const h = document.querySelector('#tabbar'); return !h || getComputedStyle(h).display === 'none'; })(),
        tfN: document.querySelectorAll('#tfSeg button').length, ovloSeg: !!document.getElementById('ovloSeg') };
    });
    await snap('live-stock-v18210-us-chart-390.png');
    await pg.evaluate(() => { const b = document.querySelector('#usInfoTabs button[data-uinfo="summary"]'); if (b) b.click(); });
    await pg.waitForTimeout(900);
    R.usBackSummary = await pg.evaluate(() => ({ fs: document.body.classList.contains('dt-chart-fs'), summaryVis: document.getElementById('usInfoBody').style.display !== 'none', chartHidden: document.getElementById('usChartCard').hidden }));
    await pg.evaluate(() => { const b = document.querySelector('#usInfoTabs button[data-uinfo="asking"]'); if (b) b.click(); });
    await pg.waitForTimeout(900);
    R.usAsking = await pg.evaluate(() => ({ bodyLen: (document.getElementById('usInfoBody').innerText || '').length, ladder: document.querySelectorAll('#usInfoBody .us-ladder-r').length }));
    await pg.evaluate(() => { const b = document.querySelector('#usInfoTabs button[data-uinfo="sise"]'); if (b) b.click(); });
    await pg.waitForTimeout(900);
    R.usSise = await pg.evaluate(() => ({ bodyLen: (document.getElementById('usInfoBody').innerText || '').length }));
    await pg.evaluate(() => { const b = document.querySelector('#usInfoTabs button[data-uinfo="summary"]'); if (b) b.click(); });
    await pg.waitForTimeout(500);

    /* ── 5. 해외 상세 → 주문창 → 뒤로 ── */
    await pg.evaluate(() => { const b = document.getElementById('usdBuyEntry'); if (b) b.click(); });
    await pg.waitForTimeout(1800);
    R.usOrder = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      const o = document.getElementById('usOrderScreen'), d = document.getElementById('usDetailScreen');
      return { orderVis: !!(o && !o.hidden), detailVis: !!(d && !d.hidden), head: r(document.querySelector('#usOrderScreen .us-term-head')), headH: document.querySelector('#usOrderScreen .us-term-head') ? Math.round(document.querySelector('#usOrderScreen .us-term-head').getBoundingClientRect().height) : null,
        tabs: r(document.querySelector('#usOrder .order-work-tabs')), sub: r(document.getElementById('usSubmit')), px: (document.getElementById('usPxIn') || {}).value, qty: (document.getElementById('usQtyIn') || {}).value, docW: document.documentElement.scrollWidth, vw: innerWidth };
    });
    await snap('live-stock-v18210-us-order-390.png');
    await pg.evaluate(() => { const b = document.getElementById('usOrderBack'); if (b) b.click(); });
    await pg.waitForTimeout(700);
    R.usOrderBack = await pg.evaluate(() => ({ detailVis: !document.getElementById('usDetailScreen').hidden, orderVis: !document.getElementById('usOrderScreen').hidden }));

    /* ── 6. 해외 미리보기 (국내와 비교) ── */
    await pg.evaluate(() => { try { window.__diag.showView('us'); } catch (e) { } });
    await pg.waitForTimeout(2600);
    await clear();
    await pg.evaluate(() => { window.scrollTo(0, 0); });
    await pg.waitForTimeout(400);
    R.usList = await pg.evaluate(() => {
      const rows = [...document.querySelectorAll('#usThemeBody .g2-usrow, #usStars .us-star')].slice(0, 12);
      const ticks = rows.map(x => x.querySelector('.us-tick'));
      return { rows: rows.length, logos: ticks.filter(t => t && t.classList.contains('on')).length, logoTick: ticks.filter(t => t).length,
        tickerPills: document.querySelectorAll('.g2-utk').length,
        names: rows.slice(0, 6).map(x => (x.innerText || '').replace(/\s+/g, ' ').slice(0, 26)),
        logoImgs: document.querySelectorAll('#view-us .us-tick img.ut-im').length };
    });
    await snap('live-stock-v18210-us-list-logos-390.png');
    await pg.evaluate(() => { try { window.__diag.sidePreview('NVDA'); } catch (e) { } });
    await pg.waitForTimeout(1800);
    R.usPrev = await pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), h: Math.round(b.height) }; };
      const panel = document.querySelector('#stockSidePanel'), body = document.querySelector('#stockSideBody');
      const acts = [...document.querySelectorAll('#stockSideActionsUs button')].filter(b => b.offsetParent);
      return { panel: r(panel), bodyH: body ? r(body).h : null, bodyScrollH: body ? body.scrollHeight : null, noScroll: body ? body.scrollHeight <= body.clientHeight + 2 : null,
        price: (document.querySelector('#stockSidePanel .sp2-price') || {}).textContent,
        status: (document.querySelector('#stockSidePanel .sp2-status') || {}).innerText,
        statusCls: (() => { const e = document.querySelector('#stockSidePanel .sp2-status .px-src'); return e ? e.className : null; })(),
        note: (document.querySelector('#stockSidePanel .sp2-note') || {}).textContent, statsN: document.querySelectorAll('#stockSidePanel .sp2-st').length,
        statTexts: [...document.querySelectorAll('#stockSidePanel .sp2-st')].map(x => x.innerText.replace(/\s+/g, ' ')),
        chartH: r(document.querySelector('#stockSidePanel .sp2-chart')) ? r(document.querySelector('#stockSidePanel .sp2-chart')).h : null,
        acts: acts.map(b => ({ t: b.textContent.trim(), r: r(b) })), allVisible: !!(body && body.scrollHeight <= body.clientHeight + 2) };
    });
    await snap('live-stock-v18210-us-preview-390.png');
    await pg.evaluate(() => { const x = document.getElementById('stockSideClose'); if (x) x.click(); });
    await pg.waitForTimeout(500);

    /* ── 7. MY 자산 · 보유 종목 카드 (시장 배지 + 코드 한 줄) ── */
    await pg.evaluate(() => { try { window.__diag.showView('account'); } catch (e) { } });
    await pg.waitForTimeout(2400);
    await clear();
    await pg.evaluate(() => { const h = document.getElementById('holdCards'); if (h) { const t = h.getBoundingClientRect().top + window.scrollY; window.scrollTo(0, Math.max(0, t - 120)); } });
    await pg.waitForTimeout(500);
    R.holdings = await pg.evaluate(() => {
      const cards = [...document.querySelectorAll('#holdCards .hcard')];
      const rows = cards.map(c => { const nm = c.querySelector('.hc-nm'); const sub = c.querySelector('.hc-sub'); return { name: nm ? nm.innerText.replace(/\s+/g, ' ') : '', sub: sub ? sub.innerText.replace(/\s+/g, ' ') : '', hasBadge: !!(sub && sub.querySelector('.mkt-tag')), badge: sub && sub.querySelector('.mkt-tag') ? sub.querySelector('.mkt-tag').textContent : '', code: sub && sub.querySelector('.cd') ? sub.querySelector('.cd').textContent : '' }; });
      return { cards: cards.length, rows, fullTexts: cards.slice(0, 2).map(c => (c.innerText || '').replace(/\s+/g, ' ').slice(0, 80)) };
    });
    await snap('live-stock-v18210-holdings-390.png');

    /* ── 8. 로그인 화면 Google 버튼 ── */
    const m2 = await mkCtx(vp, { theme: 'light', auth: false });
    await m2.pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' }).catch(() => { });
    await m2.pg.waitForTimeout(2500);
    await m2.pg.evaluate(() => {
      try { document.querySelectorAll('#permGate,#permBanner,#updGate,#bootGate').forEach(o => { o.style.display = 'none'; }); } catch (e) { }
      const g = document.getElementById('authGate'); if (g) { g.hidden = false; g.style.display = ''; }
    });
    await m2.pg.waitForTimeout(500);
    R.login = await m2.pg.evaluate(() => {
      const b = document.querySelector('#authGate .oa-google'); if (!b) return null;
      const t = b.querySelector('b'); const cs = getComputedStyle(b), ct = t ? getComputedStyle(t) : null;
      const rb = b.getBoundingClientRect(), rt = t ? t.getBoundingClientRect() : null, rg = b.querySelector('.oa-g') ? b.querySelector('.oa-g').getBoundingClientRect() : null;
      return { btnBg: cs.backgroundColor, btnColor: cs.color, text: t ? t.textContent : null, textColor: ct ? ct.color : null,
        textW: rt ? Math.round(rt.width) : null, textH: rt ? Math.round(rt.height) : null, btnH: Math.round(rb.height), btnW: Math.round(rb.width),
        icon: rg ? { t: Math.round(rg.top), b: Math.round(rg.bottom), l: Math.round(rg.left), r: Math.round(rg.right) } : null,
        textR: rt ? { t: Math.round(rt.top), b: Math.round(rt.bottom), l: Math.round(rt.left), r: Math.round(rt.right) } : null,
        textVisible: !!(t && ct && ct.color !== cs.backgroundColor && rt && rt.width > 40 && rt.height > 8 && t.offsetParent) };
    });
    await m2.pg.screenshot({ path: FINAL ? path.join(DL, 'live-stock-v18210-login-google-390.png') : path.join(tmp, 'live-stock-v18210-login-google-390.png') });
    await m2.ctx.close();

    R.errors = errors.slice(0, 10);
    fs.writeFileSync(path.join(tmp, FINAL ? 'v18210-report-final.json' : (process.env.V18210_OUT || 'v18210-data.json')), JSON.stringify(R, null, 1));
    console.log('V18210', JSON.stringify(R).slice(0, 200));
    await m.ctx.close();
    console.log('v18210 QA done', errors.length ? errors.slice(0, 5) : 'no errors');
  }

  if (MODE === 'v18211') {
    /* ══ [v18.2.11] 해외 미리보기 하단 지표 카드 — 국내 .ssp-mts 동일 구조 QA
       node tests/mint-shots.mjs /workspace/tmp/v18211 v18211 v18211
       V18211_FINAL=1 → downloads/live-stock-v18211-*.png 저장 */
    const DL = '/workspace/downloads';
    const FINAL = !!process.env.V18211_FINAL;
    const tmp = '/workspace/tmp/v18211'; fs.mkdirSync(tmp, { recursive: true });
    const R = {};
    const vp = { width: 390, height: 844 };
    const m = await mkCtx(vp, { theme: 'light' });
    const pg = m.pg;
    const clear = async () => { await pg.evaluate(() => { document.querySelectorAll('.overlay:not(#authGate):not(#maintOverlay)').forEach(o => { o.hidden = true; }); document.body.classList.remove('menu-open'); const t = document.getElementById('toastWrap'); if (t) t.innerHTML = ''; }); };
    const snapTo = async (name) => { await clear(); await pg.screenshot({ path: FINAL ? path.join(DL, name) : path.join(tmp, name) }); console.log('shot', name); };
    const measure = () => pg.evaluate(() => {
      const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right), w: Math.round(b.width), h: Math.round(b.height) }; };
      const panel = document.querySelector('#stockSidePanel'), body = document.querySelector('#stockSideBody');
      const card = body.querySelector('.ssp-mts');
      const acts = [...document.querySelectorAll('#stockSideActionsUs button')].filter(b => b.offsetParent);
      const kvs = [...body.querySelectorAll('.ssp-mts .ssp-kv')].map(row => ({ k: (row.querySelector('span') || {}).textContent || '', v: (row.querySelector('b') || {}).innerText.replace(/\s+/g, ' ').trim() }));
      return { panel: r(panel), bodyH: r(body) ? r(body).h : null, scrollH: body.scrollHeight, clientH: body.clientHeight,
        noScroll: body.scrollHeight <= body.clientHeight + 2, scrollTop: body.scrollTop,
        statsN: body.querySelectorAll('.sp2-st').length, statTexts: [...body.querySelectorAll('.sp2-st')].map(x => x.innerText.replace(/\s+/g, ' ')),
        cardCls: card ? card.className : null, cardR: r(card), kvN: kvs.length, kvs,
        seps: body.querySelectorAll('.ssp-mts .ssp-kv-sep').length, titles: [...body.querySelectorAll('.ssp-mts .ssp-mts-t')].map(x => x.innerText.replace(/\s+/g, ' ')),
        note: (body.querySelector('.ssp-mts .ssp-mts-note') || {}).textContent || null,
        foot: (body.querySelector('.sp2-foot') || {}).textContent || null, footR: r(body.querySelector('.sp2-foot')),
        acts: acts.map(b => ({ t: b.textContent.trim(), r: r(b) })), actsAllInView: acts.every(b => { const q = b.getBoundingClientRect(); return q.bottom <= innerHeight + 1 && q.top >= 0; }),
        docW: document.documentElement.scrollWidth, vw: innerWidth,
        over: [...body.querySelectorAll('.ssp-mts *')].filter(e => { const q = e.getBoundingClientRect(); return q.right > innerWidth + 1 || q.left < -1; }).map(e => e.className || e.tagName) };
    });
    const scrollBodyBottom = () => pg.evaluate(() => { const b = document.querySelector('#stockSideBody'); if (b) b.scrollTop = b.scrollHeight; });
    await boot(pg, 'light');

    /* 1) 국내 미리보기 — 비교 기준 */
    await pg.evaluate(() => { window.scrollTo(0, 0); try { window.__diag.sidePreview('005930'); } catch (e) { } });
    await pg.waitForTimeout(1600);
    R.kr = await measure();
    await snapTo('live-stock-v18211-kr-preview-top-390.png');
    await scrollBodyBottom(); await pg.waitForTimeout(250);
    R.krBottom = await measure();
    await snapTo('live-stock-v18211-kr-preview-390.png');
    await pg.evaluate(() => { const x = document.getElementById('stockSideClose'); if (x) x.click(); });
    await pg.waitForTimeout(500);

    /* 2) 해외 미리보기 NVDA — 실 API 처럼 PER/EPS/배당 없음 */
    await pg.evaluate(() => { try { window.__diag.showView('us'); } catch (e) { } });
    await pg.waitForTimeout(2200);
    await clear();
    await pg.evaluate(() => { try { window.__diag.sidePreview('NVDA'); } catch (e) { } });
    await pg.waitForTimeout(1800);
    R.us = await measure();
    await snapTo('live-stock-v18211-us-preview-top-390.png');
    await scrollBodyBottom(); await pg.waitForTimeout(250);
    R.usBottom = await measure();
    await snapTo('live-stock-v18211-us-preview-390.png');
    await pg.evaluate(() => { const x = document.getElementById('stockSideClose'); if (x) x.click(); });
    await pg.waitForTimeout(500);

    /* 3) 해외 MSFT — mock 에 per/eps/div 가 있는 경우에만 추가 줄 */
    await pg.evaluate(() => { try { window.__diag.showView('us'); } catch (e) { } });
    await pg.waitForTimeout(1200);
    await clear();
    await pg.evaluate(() => { try { window.__diag.sidePreview('MSFT'); } catch (e) { } });
    await pg.waitForTimeout(1600);
    R.msft = await measure();
    await scrollBodyBottom(); await pg.waitForTimeout(250);
    R.msftBottom = await measure();
    await snapTo('live-stock-v18211-us-preview-per-390.png');

    R.errors = errors.slice(0, 10);
    fs.writeFileSync(path.join(tmp, FINAL ? 'v18211-report-final.json' : 'v18211-data.json'), JSON.stringify(R, null, 1));
    await m.ctx.close();
    console.log('v18211 QA done', errors.length ? errors.slice(0, 5) : 'no errors');
  }

  if (MODE === 'splash') {
    for (const [tag, vp] of [['1280', { width: 1280, height: 800 }], ['390', { width: 390, height: 844 }]]) {
      const mobile = vp.width < 600;
      const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
      const pg = await ctx.newPage();
      await pg.route('**/app.js*', r => r.abort());
      await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'domcontentloaded' }).catch(() => { });
      await pg.waitForTimeout(6500);
      await pg.evaluate(() => {
        const g = document.getElementById('bootGate'); if (!g) return;
        g.classList.remove('gone'); g.style.display = ''; g.style.opacity = '1';
        const m = document.getElementById('bgMsg'); if (m) m.textContent = '국내·해외 종목 정보를 여는 중';
        const p = document.getElementById('bgPct'); if (p) p.textContent = '58%';
        const f = document.getElementById('bgFill'); if (f) f.style.width = '58%';
      });
      await pg.waitForTimeout(400);
      await pg.screenshot({ path: path.join(OUT, `${PREFIX}-splash-${tag}.png`) });
      console.log('shot splash', tag);
      await ctx.close();
    }
  }

  await br.close(); srv.close();
  fs.writeFileSync(path.join(OUT, PREFIX + '-report.json'), JSON.stringify({ report, errors }, null, 1));
  if (errors.length) console.log('ERRORS:\n' + [...new Set(errors)].slice(0, 15).join('\n'));
  console.log('done →', OUT);
};
main().catch(e => { console.error(e); process.exit(2); });
