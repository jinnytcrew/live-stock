/* ══════════════════════════════════════════════════════════════════════════════
   clan-friend-sync-check.mjs — v18.2.4 클랜·친구 수익률·보유 동기화 검증
   ────────────────────────────────────────────────────────────────────────────
   실제 워커의 /api/clan · /api/friends 라우트를 가짜 KV + 가짜 시세로 그대로 태운다.
     A. 소스 계약 — 버전(v18.2.4) · 캐시 키 815 · SW v10.81 · 중립(f lat) 배지 CSS
     B. 내 실제 계좌(+4.94%, 큐리옥스바이오시스템즈·GC메디아이) → 클랜 표시 +4.94% 일치
        · 누적(rate) = 평가손익 ÷ 매입원금(내 자산 탭과 같은 식)
        · 보유 2종목 이름·수익률·BEST/WORST·보유 수·누적 체결(24건)
     C. 미집계 근본 해결 — 새 달(2027-01) 월초 기록이 없어도 전원 number
        · 이정현(보유 초기화됨) → 0.00%(중립) · 보유 0 · best null
        · 한병윤(거래·보유 없음) → 0.00% · 이동국(월초 기록 있음) → month 기준
     D. 보유 초기화 → 클랜 저장 스냅샷 정합성 보정(옛 삼성전자 -27.83% 제거)
        · 홀딩스 [] · hold 0 · best null · worst null · KV 1회 쓰기 뒤 되풀이 0회
     E. KV 쓰기 0회 — 변경이 없으면 get · sync 모두 쓰지 않는다(해시 비교)
     F. 친구 랭킹 — 친구가 올린 옛 숫자가 아니라 친구 계좌를 그 순간 시세로 평가
        · 보유 초기화된 친구 → 0.00% · 계좌가 바뀌면 친구 sync 없이도 즉시 반영
     G. 반올림·경계 — 소수점 둘째 자리, 보유 0종목 0.00%, 월초 기록 없음 → 누적 기준
   실행: node tests/clan-friend-sync-check.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = new URL('../_worker.js', import.meta.url).href;

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

function fakeKV(init) {
  const m = new Map(Object.entries(init || {}));
  const writes = [];
  return {
    __store: m, __writes: writes,
    async get(k, opts) {
      k = String(k); const v = m.get(k);
      if (v == null) return null;
      if (opts === 'json' || (opts && opts.type === 'json')) { try { return JSON.parse(v); } catch (e) { return v; } }
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async put(k, v) { k = String(k); writes.push(['put', k]); m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { k = String(k); writes.push(['del', k]); m.delete(k); },
    async list(o) { const p = (o && o.prefix) || ''; return { keys: [...m.keys()].filter(k => k.startsWith(p)).map(name => ({ name })), list_complete: true }; },
  };
}

/* ── 가짜 네이버 시세 (2027-01-01 밤 실제 값 그대로) ─────────────────────────
   445680 큐리옥스바이오시스템즈: KRX 종가 78,200 · NXT 마지막 체결 78,100
     → 앱의 보유 평가(dispQuote)는 장 마감 뒤 NXT 값 78,100 을 쓴다 → +15.53%
   032620 GC메디아이: KRX 종가 4,660 → -5.76%
   합계: 매입원금 9,952,345 · 평가 10,444,060 · 평가손익 +491,715 → +4.94% */
const KR = {
  '445680': { name: '큐리옥스바이오시스템즈', close: 78200, over: 78100 },
  '032620': { name: 'GC메디아이', close: 4660, over: null },
  '005930': { name: '삼성전자', close: 210000, over: null },
};
const realFetch = globalThis.fetch;
let quoteCalls = 0;
globalThis.fetch = async (u, opts) => {
  const url = String(u && u.url ? u.url : u);
  if (/polling\.finance\.naver\.com\/api\/realtime\/domestic\/stock\//.test(url)) {
    quoteCalls++;
    const codes = url.split('/').pop().split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    const datas = codes.map(c => {
      const q = KR[c];
      if (!q) return null;
      const d = { itemCode: c, stockName: q.name, closePrice: q.close, marketStatus: 'CLOSE', compareToPreviousClosePrice: 0 };
      if (q.over) d.overMarketPriceInfo = { overPrice: q.over, overMarketStatus: 'CLOSE', compareToPreviousClosePrice: 0 };
      return d;
    }).filter(Boolean);
    return { ok: true, status: 200, async text() { return JSON.stringify({ datas }); }, async json() { return { datas }; } };
  }
  if (/api\/fx/.test(url)) return { ok: true, status: 200, async json() { return { ok: true, fx: [{ key: 'USD', price: 1472.5 }] }; } };
  return { ok: false, status: 404, async text() { return ''; }, async json() { return null; } };
};

const mod = await import(WORKER + '?v1824=' + Math.random());
const W = mod.default, T = mod.__kvtest;
const APPJS = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const WORKER_SRC = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const VERINFO = fs.readFileSync(path.join(ROOT, 'version-info.js'), 'utf8');

const makeEnv = (kv) => ({ APP_KV: kv, NXT_ADMIN_TOKEN: 'tok-test', ASSETS: { fetch: async () => new Response('') } });
const call = async (env, route, body) => {
  const req = new Request('https://live-stock.test/api/' + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const res = await W.fetch(req, env, { waitUntil() { } });
  let j = null; try { j = await res.json(); } catch (e) { }
  return { status: res.status, j };
};
const clearMem = () => {
  try { for (const k of Object.keys(T._acctEvalMem)) delete T._acctEvalMem[k]; } catch (e) { }
  try { for (const k of Object.keys(T._usrCache)) delete T._usrCache[k]; } catch (e) { }
  try { for (const k of Object.keys(T._usrSig)) delete T._usrSig[k]; } catch (e) { }
  try { for (const k of Object.keys(T._accCache)) delete T._accCache[k]; } catch (e) { }
};

/* ── 데이터: 라이브 KV 에서 확인한 2027-01-01 밤 실제 상태를 그대로 옮겼다 ── */
const T0 = 1798810000000;                       // 2027-01-01 저녁
const tr24 = Array.from({ length: 24 }, (_, i) => ({ ts: T0 - (24 - i) * 60000, code: '445680', side: i % 2 ? 'sell' : 'buy', qty: 1, price: 70000 }));
const accDoc = (name) => ({ name, pass: 'pw-' + name, clanId: 'c1' });
const ownerUsr = {
  cash: 3895, usdCash: 0, acctActive: 'a1', acctType: 'isa',
  acctList: [{ id: 'a1', type: 'isa' }],
  holdings: [
    { code: '445680', qty: 74, avg: 67600, name: '큐리옥스바이오시스템즈' },
    { code: '032620', qty: 1001, avg: 4945, name: 'GC메디아이' },
  ],
  tradeLog: tr24, tradeArchive: {},
  prefs: { monthBase: { ym: '2026-12', base: 10152068 } },     // 지난달 기록만 있다
  acctBooks: { a1: { cash: 3895, usdCash: 0, holdings: [
    { code: '445680', qty: 74, avg: 67600, name: '큐리옥스바이오시스템즈' },
    { code: '032620', qty: 1001, avg: 4945, name: 'GC메디아이' },
  ], tradeLog: tr24, tradeArchive: {} } },
  savedAt: T0 + 5000, rv: 520, resetEpoch: 0,
};
const jhyunUsr = {         // 이정현 — 보유 초기화됨(현금 1,000만 · 보유 0) · 옛 거래 1건
  cash: 10000000, usdCash: 0, acctActive: 'b1', acctList: [{ id: 'b1', type: 'isa' }],
  holdings: [], tradeLog: [{ ts: 1793250901924, code: '005930', side: 'buy', qty: 10, price: 231250 }], tradeArchive: {},
  prefs: { monthBase: { ym: '2026-10', base: 10000000 } },
  acctBooks: { b1: { cash: 10000000, usdCash: 0, holdings: [], tradeLog: [{ ts: 1793250901924, code: '005930', side: 'buy', qty: 10, price: 231250 }], tradeArchive: {} } },
  savedAt: T0 + 90000, rv: 13, resetEpoch: 1798387377616,
};
const byunUsr = {          // 한병윤 — 거래·보유 0
  cash: 10000000, usdCash: 0, acctActive: 'c1', acctList: [{ id: 'c1', type: 'isa' }],
  holdings: [], tradeLog: [], tradeArchive: {},
  prefs: { monthBase: { ym: '2026-10', base: 10000000 } },
  acctBooks: { c1: { cash: 10000000, usdCash: 0, holdings: [], tradeLog: [], tradeArchive: {} } },
  savedAt: T0 - 86400000 * 5, rv: 5,
};
const dongukUsr = {        // 이동국 — 2027-01 월초 기록이 있는 멤버(이번 달 기준 확인용)
  cash: 10000000, usdCash: 0, acctActive: 'd1', acctList: [{ id: 'd1', type: 'pension' }],
  holdings: [{ code: '005930', qty: 10, avg: 200000, name: '삼성전자' }],
  tradeLog: [], tradeArchive: {},
  prefs: { monthBase: { ym: '2027-01', base: 10000000 } },
  acctBooks: { d1: { cash: 10000000, usdCash: 0, holdings: [{ code: '005930', qty: 10, avg: 200000, name: '삼성전자' }], tradeLog: [], tradeArchive: {} } },
  savedAt: T0 + 1000, rv: 2,
};

const clanDoc = {
  cid: 'c1', code: 'LQXRZP', name: '주식 배틀', leader: 'owner', createdAt: T0 - 86400000 * 20,
  emblem: '🛡️', intro: '', open: true, goal: null, ym: '2027-01', pending: {}, chat: [], feed: [], hof: [{ ym: '2026-12', name: '한연우', rate: -3.42 }],
  members: {
    owner: { name: '한연우', rate: 0, msg: '주식 대폭락중...', role: '', tr: 24, hold: 2, joinedAt: T0 - 86400000 * 20, updatedAt: T0 + 2000,
      holds: [{ n: '큐리옥스바이오시스템즈', r: 15.53, us: 0 }, { n: 'GC메디아이', r: -5.76, us: 0 }], best: { n: '큐리옥스바이오시스템즈', r: 15.53 }, worst: { n: 'GC메디아이', r: -5.76 } },
    jhyun: { name: '이정현', rate: null, msg: '', role: '', tr: 1, hold: 1, joinedAt: T0 - 86400000 * 19, updatedAt: T0 - 86400000 * 36,
      holds: [{ n: '삼성전자', r: -27.83, us: 0 }], best: { n: '삼성전자', r: -27.83 }, worst: null,
      _sig: JSON.stringify({ r: -0.4, s: '', t: 1, h: 1, hs: [{ n: '삼성전자', r: -27.83, us: 0 }], b: { n: '삼성전자', r: -27.83 }, w: null }) },
    byun: { name: '한병윤', rate: null, msg: '', role: '', tr: 0, hold: 0, joinedAt: T0 - 86400000 * 18, updatedAt: T0 - 86400000 * 58, holds: [], best: null, worst: null },
    donguk: { name: '이동국', rate: 0, msg: '', role: '', tr: 0, hold: 0, joinedAt: T0 - 3600000, updatedAt: T0 - 3500000, holds: [], best: null, worst: null },
  },
};

const init = {
  'live-accounts:acc:owner': JSON.stringify(accDoc('owner')),
  'live-accounts:acc:jhyun': JSON.stringify(accDoc('jhyun')),
  'live-accounts:acc:byun': JSON.stringify(accDoc('byun')),
  'live-accounts:acc:donguk': JSON.stringify(accDoc('donguk')),
  'live-accounts:usr:owner': JSON.stringify(ownerUsr),
  'live-accounts:usr:jhyun': JSON.stringify(jhyunUsr),
  'live-accounts:usr:byun': JSON.stringify(byunUsr),
  'live-accounts:usr:donguk': JSON.stringify(dongukUsr),
  'live-clans:clan:c1': JSON.stringify(clanDoc),
  /* 친구 — owner 의 친구: jhyun · byun. jhyun 이 올려 둔 옛 숫자는 99.00% 로 낡았다 */
  'live-social:fr:owner': JSON.stringify({ friends: ['jhyun', 'byun'], reqIn: [], reqOut: [], profile: { name: '한연우', rate: 0, msg: '', tr: 24, ts: T0 } }),
  'live-social:fr:jhyun': JSON.stringify({ friends: ['owner'], reqIn: [], reqOut: [], profile: { name: '이정현', rate: 99.0, crate: 99.0, msg: '', tr: 1, ts: T0 - 86400000 * 30 } }),
  'live-social:fr:byun': JSON.stringify({ friends: ['owner'], reqIn: [], reqOut: [], profile: { name: '한병윤', rate: 0, msg: '', tr: 0, ts: T0 - 86400000 * 5 } }),
  /* 이용권 코드 — 신규 가입자 newbie 가 쓴다 */
  'live-accounts:acc:newbie@gmail.com': JSON.stringify({ created: T0, name: '신입', email: 'newbie@gmail.com', pass: 'pw-new' }),
  'app:acc:newbie@gmail.com': JSON.stringify({ created: T0, name: '신입', email: 'newbie@gmail.com', pass: 'pw-new' }),
  'cpn:LIVEQQQQQRRRRRSSSSS5': JSON.stringify({ tier: 'max', days: 0, maxUse: 1, used: 0, usedBy: [], memo: '', at: T0, expireAt: null }),
  'live-clans:clan:c9': JSON.stringify({ cid: 'c9', code: 'JOIN99', name: '테스트클랜', leader: 'leader1', createdAt: T0 - 86400000, emblem: '🛡️', intro: '', open: true, goal: null, ym: '2027-01', pending: {}, chat: [], feed: [], hof: [],
    members: { leader1: { name: '리더', rate: 0, msg: '', role: '', tr: 0, hold: 0, joinedAt: T0 - 86400000, updatedAt: T0 } } }),
  'live-clans:code:JOIN99': JSON.stringify({ cid: 'c9' }),
};

const kv = fakeKV(init);
const env = makeEnv(kv);
kv.__writes.length = 0;

/* ══ A. 소스 계약 ══════════════════════════════════════════════════════════════ */
ok('A1 버전 18.2.7 (_worker APP_VER)', /var APP_VER = "18\.2\.7"/.test(WORKER_SRC));
ok('A2 캐시 키 818 (index.html)', /app\.js\?v=818/.test(INDEX) && /app\.css\?v=818/.test(INDEX) && /APP_JS_KEY = '818'/.test(INDEX));
ok('A3 SW v10.84', /SW_VER = 'v10\.84'/.test(SW));
ok('A4 version-info 18.2.7', /version: '18\.2\.7'/.test(VERINFO));
ok('A5 0.00% 중립 배지 CSS (.g2-lb-r.flat · .g2-fr-pill.flat)', /\.g2-lb-r\.flat/.test(CSS) && /\.g2-fr-pill\.flat/.test(CSS));
ok('A6 기준 토글 [누적 | 이번 달] 배선', /data-pb="cum"/.test(APPJS) && /data-pb="month"/.test(APPJS) && /perfWireSeg/.test(APPJS));
ok('A7 내 줄 로컬 오버레이 (acctPerf · clanMembersLive)', /function acctPerf\(/.test(APPJS) && /function clanMembersLive\(/.test(APPJS));
ok('A8 0.00% 는 dirOf → flat (rate>=0 으로 빨강 주지 않는다)', /perfDir\(r\)/.test(APPJS) && /function perfDir\(n\)\{ return n==null\?'flat':dirOf\(n\); \}/.test(APPJS));
ok('A9 명예의 전당 하단 여백 보강', /#view-clan\{padding-bottom:calc\(var\(--tabbar-h,64px\) \+ 34px/.test(CSS));

/* ══ B. 내 실제 계좌 → 클랜 수익률 +4.94% ════════════════════════════════════ */
const getClan = () => call(env, 'clan', { action: 'get', id: 'owner', pass: 'pw-owner', ym: '2027-01' });
let r = await getClan();
ok('B0 /api/clan get 성공', !!(r.j && r.j.ok && r.j.clan), JSON.stringify(r.j && r.j.err || ''));
const mem = (j, id) => (j.clan.members || []).find(m => m.id === id) || {};
const me0 = mem(r.j, 'owner');
ok('B1 한연우 누적 수익률 +4.94% (내 자산 탭과 일치)', me0.rate === 4.94, 'rate=' + me0.rate);
ok('B2 보유 2종목 — 이름까지', Array.isArray(me0.holds) && me0.holds.length === 2 && me0.holds[0].n === '큐리옥스바이오시스템즈' && me0.holds[1].n === 'GC메디아이', JSON.stringify(me0.holds));
ok('B3 종목별 수익률 +15.53% / -5.76%', me0.holds[0].r === 15.53 && me0.holds[1].r === -5.76);
ok('B4 BEST 큐리옥스 · WORST GC메디아이', me0.best && me0.best.n === '큐리옥스바이오시스템즈' && me0.best.r === 15.53 && me0.worst && me0.worst.n === 'GC메디아이' && me0.worst.r === -5.76);
ok('B5 보유 수 2 · 누적 체결 24건', me0.hold === 2 && me0.tr === 24);
ok('B6 상태 메시지 유지', me0.msg === '주식 대폭락중...');
ok('B7 최근 활동 = 계좌 저장 시각(오늘)', me0.lastAt >= T0, 'lastAt=' + me0.lastAt);
ok('B8 클랜 통계 — 평균·최고·멤버·체결', r.j.clan.stat.n === 4 && r.j.clan.stat.best === 5 && r.j.clan.stat.avg === 2.49 && r.j.clan.stat.trades === 25 && r.j.clan.stat.rated === 4,
  JSON.stringify(r.j.clan.stat));
ok('B9 클랜 미션 — 등록 멤버 4/4 · 누적 체결 25건', (() => {
  const ms = r.j.clan.missions || [];
  const reg = ms.find(x => /등록/.test(x.k)), tr = ms.find(x => /체결/.test(x.k));
  return reg && reg.cur === 4 && reg.goal === 4 && reg.done && tr && tr.cur === 25 && !tr.done;
})());
ok('B10 리더보드 정렬 — 5.00% 이동국 · 4.94% 한연우 순', r.j.clan.members[0].id === 'donguk' && r.j.clan.members[0].rate === 5 && r.j.clan.members[1].id === 'owner' && r.j.clan.members[1].rate === 4.94);

/* ══ C. 미집계 해결 — 새 달 월초 기록이 없어도 전원 숫자 ═══════════════════════ */
const jh = mem(r.j, 'jhyun'), by = mem(r.j, 'byun'), dg = mem(r.j, 'donguk');
ok('C1 이정현 — 미집계 아님(null 아님) · 보유 초기화로 0.00%', jh.rate === 0 && jh.rate != null, 'rate=' + jh.rate);
ok('C2 이정현 — 보유 0종목 · holds [] · best null (옛 삼성전자 제거)', jh.hold === 0 && Array.isArray(jh.holds) && jh.holds.length === 0 && jh.best === null && jh.worst === null, JSON.stringify({ hold: jh.hold, holds: jh.holds, best: jh.best }));
ok('C3 이정현 — 누적 체결 1건 · 최근 활동 = 오늘 초기화 시각', jh.tr === 1 && jh.lastAt >= T0);
ok('C4 한병윤 — 거래·보유 0 → 0.00% 중립', by.rate === 0 && by.hold === 0 && by.holds.length === 0 && by.best === null);
ok('C5 전 멤버 rate 가 숫자 (미집계 0명)', r.j.clan.members.every(m => typeof m.rate === 'number') && r.j.clan.stat.rated === 4);
ok('C6 이동국 — 이번 달 월초 기록 있음 → mrateKind month(월초 1,000만 → 총자산 1,210만 = +21%) · 누적(+5%)과 구분', dg.mrateKind === 'month' && dg.rate === 5 && dg.mrate === 21, JSON.stringify({ rate: dg.rate, mrate: dg.mrate, kind: dg.mrateKind }));
ok('C7 월초 기록 없는 멤버의 이번 달 값은 누적 기준으로 대체(미집계 없음)', jh.mrateKind === 'cum' && typeof jh.mrate === 'number' && typeof me0.mrate === 'number');

/* ══ D. 보유 초기화 → 저장된 클랜 스냅샷 정합성 보정 ══════════════════════════ */
const clanAfter = JSON.parse(kv.__store.get('live-clans:clan:c1'));
const jhStored = clanAfter.members.jhyun;
ok('D1 KV 클랜 문서의 이정현 — 옛 보유 스냅샷이 계좌 기준으로 보정됨', Array.isArray(jhStored.holds) && jhStored.holds.length === 0 && jhStored.best === null && jhStored.hold === 0 && jhStored.tr === 1, JSON.stringify({ holds: jhStored.holds, best: jhStored.best, hold: jhStored.hold }));
ok('D2 보정은 바뀔 때만 1회 — 같은 상태로 다시 get 해도 KV 쓰기 0회', await (async () => {
  const w0 = kv.__writes.length;
  const r2 = await getClan();
  return kv.__writes.length === w0 && r2.j.ok;
})());
ok('D3 보정 뒤에도 응답은 그대로 (이정현 0.00% · 0종목)', (() => { const m = mem(r.j, 'jhyun'); return m.rate === 0 && m.hold === 0; })());

/* ══ E. KV 쓰기 보호 — 변경 없는 get·sync 는 0회 ══════════════════════════════ */
{
  const w0 = kv.__writes.length;
  await getClan(); await getClan();
  ok('E1 변경 없는 get 2회 → KV 쓰기 0회', kv.__writes.length === w0, 'writes=' + (kv.__writes.length - w0));
  const payload = { action: 'sync', id: 'owner', pass: 'pw-owner', ym: '2027-01', name: '한연우',
    rate: 0, crate: 4.94, tr: 24, hold: 2,
    holds: [{ n: '큐리옥스바이오시스템즈', c: '445680', r: 15.53, us: 0 }, { n: 'GC메디아이', c: '032620', r: -5.76, us: 0 }],
    best: { n: '큐리옥스바이오시스템즈', c: '445680', r: 15.53 }, worst: { n: 'GC메디아이', c: '032620', r: -5.76 } };
  await call(env, 'clan', payload);
  const w1 = kv.__writes.length;
  await call(env, 'clan', payload);
  ok('E2 같은 sync 반복 → KV 쓰기 0회 (해시 비교)', kv.__writes.length === w1, 'writes=' + (kv.__writes.length - w1));
  const rs = await call(env, 'clan', payload);
  ok('E3 sync 응답도 서버 평가값(4.94%)', rs.j.ok && mem(rs.j, 'owner').rate === 4.94);
}

/* ══ F. 보유 초기화 직후 — 클랜 재접속 없이도 정확히 반영 ═══════════════════ */
{
  const reset = JSON.parse(kv.__store.get('live-accounts:usr:owner'));
  reset.holdings = []; reset.acctBooks.a1.holdings = []; reset.cash = 10000000; reset.acctBooks.a1.cash = 10000000;
  reset.tradeLog = []; reset.acctBooks.a1.tradeLog = [];
  reset.savedAt = Date.now() + 60000; reset.resetEpoch = Date.now() + 60000; reset.rv = 521;   // 방금 초기화(가장 최근 계좌 저장)
  kv.__store.set('live-accounts:usr:owner', JSON.stringify(reset));
  clearMem();
  const r3 = await getClan();
  const me3 = mem(r3.j, 'owner');
  ok('F1 초기화 직후 클랜 — 0.00% · 보유 0종목 · holds [] · best null', me3.rate === 0 && me3.hold === 0 && me3.holds.length === 0 && me3.best === null && me3.worst === null && me3.tr === 0, JSON.stringify({ rate: me3.rate, hold: me3.hold, holds: me3.holds, best: me3.best }));
  const st3 = JSON.parse(kv.__store.get('live-clans:clan:c1')).members.owner;
  ok('F2 KV 클랜 문서에도 초기화 반영(옛 보유 잔존 없음)', st3.hold === 0 && st3.holds.length === 0 && st3.best === null && st3.tr === 0);
  ok('F3 클랜 통계도 즉시 다시 계산 — 최고 수익률 5.00%(이동국)', r3.j.clan.stat.best === 5 && r3.j.clan.stat.trades === 1, JSON.stringify(r3.j.clan.stat));
  ok('F4 0.00% 는 여전히 숫자 0 (UI 는 flat 중립)', me3.rate === 0);
}

/* ══ G. 친구 랭킹 — 친구 계좌를 그 순간 시세로 평가 ════════════════════════ */
{
  clearMem();
  const fr = await call(env, 'friends', { action: 'get', id: 'owner', pass: 'pw-owner' });
  ok('G0 /api/friends get 성공', !!(fr.j && fr.j.ok), JSON.stringify(fr.j && fr.j.err || ''));
  const f = (id) => (fr.j.friends || []).find(x => x.id === id) || {};
  const fj = f('jhyun'), fb = f('byun');
  ok('G1 이정현 — 올려 둔 옛 숫자(99%) 무시 · 계좌 기준 0.00%', fj.rate === 0 && fj.rate != null, 'rate=' + fj.rate);
  ok('G2 이정현 — 보유 0 · 체결 1건 · 최근 활동 = 계좌 저장 시각', fj.hold === 0 && Array.isArray(fj.holds) && fj.holds.length === 0 && fj.tr === 1 && fj.ts >= T0);
  ok('G3 한병윤 — 0.00% · 보유 0 · 체결 0 (미집계 아님)', fb.rate === 0 && fb.hold === 0 && fb.tr === 0 && fb.rate != null);
  ok('G4 친구 정렬 — 수익률 내림차순, 전원 숫자', fr.j.friends.every(x => typeof x.rate === 'number') && fr.j.friends[0].rate >= fr.j.friends[fr.j.friends.length - 1].rate);
  ok('G5 내 프로필도 서버 평가 포함(누적 0.00% · 체결 0)', fr.j.me && fr.j.me.rate === 0 && fr.j.me.tr === 0);

  /* 친구 계좌가 바뀌면 친구가 sync 를 부르지 않아도 다음 조회에 바로 반영 */
  const by2 = JSON.parse(kv.__store.get('live-accounts:usr:byun'));
  by2.holdings = [{ code: '005930', qty: 10, avg: 200000, name: '삼성전자' }];
  by2.acctBooks.c1.holdings = by2.holdings; by2.cash = 10000000; by2.acctBooks.c1.cash = 10000000;
  by2.savedAt = Date.now() + 60000; by2.rv = 6;
  kv.__store.set('live-accounts:usr:byun', JSON.stringify(by2));
  clearMem();
  const fr2 = await call(env, 'friends', { action: 'get', id: 'owner', pass: 'pw-owner' });
  const fb2 = (fr2.j.friends || []).find(x => x.id === 'byun') || {};
  ok('G6 친구 계좌 변경(삼성전자 10주 @200,000 → 210,000) → +5.00% · 1종목 즉시 반영', fb2.rate === 5 && fb2.hold === 1 && fb2.best && fb2.best.c === '005930' && fb2.best.r === 5, JSON.stringify({ rate: fb2.rate, hold: fb2.hold, best: fb2.best }));
  ok('G7 친구 BEST/WORST — 정렬된 보유 목록', fb2.holds && fb2.holds[0].n === '삼성전자' && fb2.holds[0].r === 5);
}

/* ══ H. acctEvalCompute 단위 — 보유 0 · 환율 없음 · 반올림 ═══════════════════ */
{
  const e1 = T.acctEvalCompute({ cash: 5000000, holdings: [], tradeLog: [] }, {}, null, '2027-01');
  ok('H1 현금만 있는 계좌 → 누적 0.00% · 보유 0 · best null', e1.cRate === 0 && e1.hold === 0 && e1.best === null && e1.holds.length === 0);
  const e2 = T.acctEvalCompute(ownerUsr, { '445680': { px: 78100, name: '' }, '032620': { px: 4660, name: '' } }, null, '2027-01');
  ok('H2 +4.94% 소수점 둘째 자리', e2.cRate === 4.94 && e2.best.r === 15.53 && e2.worst.r === -5.76, 'cRate=' + e2.cRate);
  const e3 = T.acctEvalCompute({ cash: 0, holdings: [{ code: '005930', qty: 1, avg: 100000 }], prefs: { monthBase: { ym: '2027-01', base: 90000 } } }, { '005930': { px: 100000 } }, null, '2027-01');
  ok('H3 이번 달 기록이 이번 달이면 mrateKind month', e3.mRateKind === 'month' && e3.mRate === 11.11 && e3.cRate === 0, JSON.stringify({ m: e3.mRate, k: e3.mRateKind, c: e3.cRate }));
  const e4 = T.acctEvalCompute({ cash: 0, holdings: [{ code: '005930', qty: 1, avg: 100000 }], prefs: { monthBase: { ym: '2026-12', base: 90000 } } }, { '005930': { px: 100000 } }, null, '2027-01');
  ok('H4 지난달 기록뿐이면 이번 달 → 누적 기준(cum)으로 대체 · 미집계 없음', e4.mRateKind === 'cum' && e4.mRate === 0 && e4.mRate != null);
  ok('H5 afDispPx — 정규장이면 KRX, 마감 뒤엔 NXT 마지막 체결가', T.afDispPx({ regular: true, reg: 78200, over: 78100, price: 78200 }) === 78200 && T.afDispPx({ regular: false, reg: 78200, over: 78100, price: 78200 }) === 78100 && T.afDispPx({ regular: false, reg: 4660, over: null, price: 4660 }) === 4660);
}

/* ══ I. 정합성 보정 단위 — snapAt 으로 되풀이 쓰기 방지 ══════════════════════ */
{
  const c = { members: { a: { name: 'A', rate: 0, updatedAt: 100, holds: [{ n: '옛종목', r: -27.83 }], best: { n: '옛종목', r: -27.83 }, hold: 1, tr: 1 } } };
  const ev = { a: { srcAt: 200, hold: 0, holds: [], best: null, worst: null, tr: 1, cRate: 0 } };
  ok('I1 계좌가 더 새로우면 보정 true', T.reconcileClanSnap(c, ev) === true && c.members.a.hold === 0 && c.members.a.holds.length === 0 && c.members.a.best === null);
  ok('I2 같은 계좌 판으로 다시 부르면 보정 false (쓰기 0회)', T.reconcileClanSnap(c, ev) === false);
}

ok('J1 시세 조회가 실제로 쓰였다(가짜 네이버 응답)', quoteCalls > 0, 'quoteCalls=' + quoteCalls);

/* ══ K. 이용권 코드 등록 → 등급이 두 자리 모두에 남는다 (2027-01-01 제보) ═══════
   [증상] LIVE-5ARK5-CSLB6-5LPRT-5 를 meidel1205@gmail.com 이 썼는데(usedBy 확인)
   회원 목록엔 Free. [원인] coupon 라우트의 accSave(store="app") 가 app:acc 에만 쓰고
   live-accounts:acc 에는 등급을 안 썼고, 뒤이은 live-accounts 쪽 accSave(클랜 가입 등)가
   낡은 사본으로 둘 다 덮었다. [고침] accSave 가 두 자리를 항상 같은 내용으로 쓴다. */
{
  const CODE = 'LIVE-QQQQQ-RRRRR-SSSSS-5';
  const rd = await call(env, 'coupon', { act: 'redeem', id: 'newbie@gmail.com', pass: 'pw-new', code: CODE });
  ok('K1 코드 등록 성공 · Max 지급 응답', !!(rd.j && rd.j.ok && rd.j.tier === 'max'), JSON.stringify(rd.j && { err: rd.j.err, tier: rd.j.tier }));
  const liveAcc = JSON.parse(kv.__store.get('live-accounts:acc:newbie@gmail.com'));
  const appAcc = JSON.parse(kv.__store.get('app:acc:newbie@gmail.com'));
  ok('K2 live-accounts:acc 에도 tier max (무기한)', liveAcc.tier === 'max' && liveAcc.tierUntil === null && liveAcc.tierFrom === CODE);
  ok('K3 app:acc 도 tier max — 두 자리 일치', appAcc.tier === 'max' && appAcc.tierUntil === null && JSON.stringify(appAcc) === JSON.stringify(liveAcc));
  const us1 = await call(env, 'coupon', { act: 'users', token: 'tok-test' });
  const nw1 = ((us1.j && us1.j.rows) || []).find(x => x.id === 'newbie@gmail.com') || {};
  ok('K4 관리자 회원 목록에 Max 로 표시', nw1.tier === 'max', JSON.stringify(nw1));
  const cp1 = JSON.parse(kv.__store.get('cpn:LIVEQQQQQRRRRRSSSSS5'));
  ok('K5 코드 사용 기록 — usedBy · 사용 시각(uses)', cp1.used === 1 && cp1.usedBy[0] === 'newbie@gmail.com' && Array.isArray(cp1.uses) && cp1.uses[0].id === 'newbie@gmail.com' && cp1.uses[0].at > 0);
  const again = await call(env, 'coupon', { act: 'redeem', id: 'newbie@gmail.com', pass: 'pw-new', code: CODE });
  ok('K6 같은 사람이 다시 넣으면 already (중복 차감 없음)', again.j && again.j.err === 'already' && JSON.parse(kv.__store.get('cpn:LIVEQQQQQRRRRRSSSSS5')).used === 1);
  /* 이제 클랜 가입(→ live-accounts 쪽 accSave)이 일어나도 등급이 살아남아야 한다 */
  const jn = await call(env, 'clan', { action: 'join', id: 'newbie@gmail.com', pass: 'pw-new', name: '신입', code: 'JOIN99', ym: '2027-01' });
  ok('K7 클랜 가입 성공', !!(jn.j && jn.j.ok), JSON.stringify(jn.j && jn.j.err));
  const live2 = JSON.parse(kv.__store.get('live-accounts:acc:newbie@gmail.com'));
  const app2 = JSON.parse(kv.__store.get('app:acc:newbie@gmail.com'));
  ok('K8 클랜 가입(다른 accSave) 뒤에도 두 자리 모두 Max 유지', live2.tier === 'max' && app2.tier === 'max' && live2.clanId === 'c9');
  const us2 = await call(env, 'coupon', { act: 'users', token: 'tok-test' });
  const nw2 = ((us2.j && us2.j.rows) || []).find(x => x.id === 'newbie@gmail.com') || {};
  ok('K9 회원 목록도 그대로 Max', nw2.tier === 'max');
  /* 발급 현황 — 누가 썼는지 보인다 */
  const ls = await call(env, 'coupon', { act: 'list', token: 'tok-test' });
  const it = ((ls.j && ls.j.items) || []).find(x => String(x.code).replace(/-/g, '') === 'LIVEQQQQQRRRRRSSSSS5') || {};
  ok('K11 회원 목록에 가입일(joinedAt = 계정 created) 포함', nw1.joinedAt === T0 && nw1.createdAt === T0, JSON.stringify({ joinedAt: nw1.joinedAt }));
  const u1 = await call(env, 'coupon', { act: 'user', token: 'tok-test', id: 'newbie@gmail.com' });
  ok('K12 1명 조회에도 가입일(createdAt) — 계정의 created 필드를 읽는다', !!(u1.j && u1.j.ok && u1.j.createdAt === T0), JSON.stringify(u1.j && { createdAt: u1.j.createdAt }));
  ok('A10 관리자 회원 목록 표에 가입일 열', /<th>가입일<\/th>/.test(APPJS) && /dday\(r\.joinedAt\|\|r\.createdAt\)/.test(APPJS));
  ok('K10 발급 현황에 사용 계정 ID·시각이 함께 온다', Array.isArray(it.usedBy) && it.usedBy[0] === 'newbie@gmail.com' && Array.isArray(it.uses) && it.uses[0].id === 'newbie@gmail.com', JSON.stringify({ usedBy: it.usedBy, uses: it.uses }));
}

globalThis.fetch = realFetch;
console.log('\n' + '─'.repeat(60));
console.log(`결과: ${pass} 통과 · ${fail} 실패`);
process.exit(fail ? 1 : 0);
