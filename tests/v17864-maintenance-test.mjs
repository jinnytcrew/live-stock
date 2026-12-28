/* ══════════════════════════════════════════════════════════════════════════════
   v17864-maintenance-test.mjs — v17.8.64 서비스 점검 모드(관리자 외 접속 차단) 검증
   ────────────────────────────────────────────────────────────────────────────
   실제 워커의 /api/maintenance 라우트와 onRequest 점검 게이트를 가짜 KV 로 그대로 태운다.
     A. 소스 계약 — 버전(v17.8.64) 일괄 상향 · kvEssential(sys:maintenance) · 클라이언트 배선
     B. 점검 OFF — 공개 상태 200 {enabled:false} · 일반 API 정상(200) · KV 쓰기 0회
     C. 메모리 캐시 — 12초 TTL 안 재조회 0회 읽기 · 관리자 변경 시 즉시 갱신
     D. 보안 — 비인증/오토큰 변경 요청 403 · 상태·감사 로그 불변
     E. 관리자 ON — title/message/endAt 저장 · 감사 로그(adm:audit) · Set-Cookie(HMAC)
     F. 점검 ON 차단 — 일반 사용자/게스트/체험권 API 전부 503
        { error:'maintenance', maintenance:true, title, message, endAt }
     G. 관리자 우회 — x-adm-token · Authorization: Bearer · 서명 쿠키 · 위조/만료 쿠키 차단
     H. 일반 사용자의 해제 시도 403 · 상태 불변
     I. 관리자 OFF — 정상 복귀 · 감사 로그 · 공개 상태에서 문구 숨김
     J. 1분 크론 — 점검 ON 이면 스킵(자동체결·AI 자동매매·프리마켓 수집)
     K. 입력 검증 — 제목 기본값·길이 제한 · on 별칭
   실행: node tests/v17864-maintenance-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = new URL('../_worker.js', import.meta.url).href;
const TOKEN = 'tok-v17864-test';
const MKEY = 'sys:maintenance';

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

function fakeKV(init) {
  const m = new Map(Object.entries(init || {}));
  const writes = [];          /* put/delete 순서 */
  const gets = {};
  return {
    __store: m, __writes: writes, __gets: gets,
    async get(k, opts) {
      k = String(k); gets[k] = (gets[k] || 0) + 1;
      const v = m.get(k);
      if (v == null) return null;
      if (opts === 'json' || (opts && opts.type === 'json')) return JSON.parse(v);
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async put(k, v) { k = String(k); writes.push(['put', k]); m.set(k, typeof v === 'string' ? v : JSON.stringify(v)); },
    async delete(k) { k = String(k); writes.push(['del', k]); m.delete(k); },
    async list(o) {
      const prefix = (o && o.prefix) || '';
      return { keys: [...m.keys()].filter(k => k.startsWith(prefix)).map(name => ({ name })), list_complete: true };
    },
  };
}

const mod = await import(WORKER + '?v64=' + Math.random());
const W = mod.default, T = mod.__kvtest;
const APPJS = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const WORKER_SRC = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const VERINFO = fs.readFileSync(path.join(ROOT, 'version-info.js'), 'utf8');

const makeEnv = (kv, extra) => Object.assign({ APP_KV: kv, NXT_ADMIN_TOKEN: TOKEN, ASSETS: { fetch: async () => new Response('') } }, extra || {});
const reset = () => T.maintInvalidate();

async function call(env, route, opt = {}) {
  const method = (opt.method || 'GET').toUpperCase();
  const headers = Object.assign({}, opt.headers || {});
  let body;
  if (opt.body !== undefined) { headers['content-type'] = headers['content-type'] || 'application/json'; body = JSON.stringify(opt.body); }
  const req = new Request('https://live-stock.test/api/' + route, { method, headers, body });
  const res = await W.fetch(req, env, { waitUntil() {} });
  let j = null; try { j = await res.json(); } catch (e) {}
  return { status: res.status, j, headers: res.headers, res };
}
const mint = (env, body, headers) => call(env, 'maintenance', { method: 'POST', body, headers });

/* ══ A. 소스 계약 ═══════════════════════════════════════════════════════════ */
{
  ok('A1. _worker.js APP_VER = 17.8.64', /var APP_VER = "17\.8\.64"/.test(WORKER_SRC));
  ok('A2. version-info.js version = 17.8.64 · history[0] = 17.8.64', /version: '17\.8\.64'/.test(VERINFO) && /history: \[\s*\{ v: '17\.8\.64'/.test(VERINFO));
  ok('A3. index.html — app.js?v=731 · app.css?v=711 · APP_JS_KEY 731 · 배지 v17.8.64',
    INDEX.includes('/app.js?v=731') && INDEX.includes('/app.css?v=711') && /APP_JS_KEY = '731'/.test(INDEX) && INDEX.includes("'v17.8.64'"));
  ok('A4. sw.js SW_VER = v10.66', /SW_VER = 'v10\.66'/.test(SW));
  ok('A5. 워커 BUNDLED_VERSION(17.8.64) · 동기화 블록 릴리스 노트 일치',
    /var BUNDLED_VERSION = \{\s*version: "17\.8\.64",\s*releasedAt: "([^"]+)"/.test(WORKER_SRC) &&
    WORKER_SRC.includes('BUNDLED_VERSION.version = APP_VER; BUNDLED_VERSION.releasedAt = "2026-12-28 16:50"'));
  ok('A6. kvEssential(sys:maintenance) = true · 다른 sys 키는 false',
    T.kvEssential('sys:maintenance') === true && T.kvEssential('sys:other') === false);
  ok('A7. onRequest 점검 게이트 — maintenance 를 뺀 모든 라우트 차단',
    /if \(name !== "maintenance"\) \{\s*let blocked = null;\s*try \{ blocked = await maintGate\(request\);/.test(WORKER_SRC));
  ok('A8. scheduled — 점검 ON 이면 크론 스킵', /const _mt = await maintLoad\(false\);\s*if \(_mt && _mt\.on\) \{ console\.log\("\[maint\] cron skip/.test(WORKER_SRC));
  ok('A9. index.html — 점검 오버레이 마크업(제목·문구·종료시각·다시 확인·관리자 로그인·토큰입력)',
    ['id="maintOverlay"', 'id="mtOvTitle"', 'id="mtOvMsg"', 'id="mtOvEnd"', 'id="mtOvEndTxt"', 'id="mtOvRetry"',
     'id="mtOvAdmin"', 'id="mtOvAdm"', 'id="mtOvTok"', 'id="mtOvAdmGo"'].every(s => INDEX.includes(s)));
  ok('A10. app.css — 점검 오버레이·관리자 점검 스위치 스타일(라이트/다크)',
    CSS.includes('#maintOverlay{') && CSS.includes('.mt-ov-card{') && CSS.includes('.mtm-switch{') && CSS.includes('html[data-theme="dark"] #maintOverlay'));
  ok('A11. app.js — fetch 래퍼가 관리자 토큰 헤더(x-adm-token) 첨부 · 503 maintenance 감지',
    APPJS.includes("h.set('x-adm-token', tok)") && APPJS.includes('j && j.maintenance) __maintBlocked(j)'));
  ok('A12. app.js — 부팅 때 /api/maintenance 먼저 확인 후 __bootMain 실행',
    APPJS.includes('__maintBoot().then((blocked)=>{ if(!blocked) __runBootMain(); })') && APPJS.includes("orig('/api/maintenance?t=' + Date.now()"));
  ok('A13. app.js — 관리자 패널 점검 모드 섹션(스위치·제목·종료시각·안내문구·저장)',
    ['id="mtmSec"', 'id="mtmBadge"', 'id="mtmSwitch"', 'id="mtmTitle"', 'id="mtmEndAt"', 'id="mtmMsg"', 'id="mtmApply"', 'id="mtmReload"'].every(s => APPJS.includes(s)));
  ok('A14. app.js — 감사 로그 라벨에 점검 모드(maint/on/off)',
    APPJS.includes("maint:'점검 모드'") && APPJS.includes("on:'ON · 일반 접속 차단'"));
}

/* ══ B. 점검 OFF — 정상 운영 ════════════════════════════════════════════════ */
{
  reset();
  const kv = fakeKV({});
  const env = makeEnv(kv);
  const st = await call(env, 'maintenance');
  ok('B1. OFF 공개 상태 — 200 · ok · enabled:false · no-store',
    st.status === 200 && st.j.ok === true && st.j.enabled === false && st.headers.get('cache-control') === 'no-store',
    JSON.stringify(st.j));
  ok('B2. OFF 공개 상태 — 문구·설정 미노출(title/message/endAt 없음)', !('title' in st.j) && !('message' in st.j) && !('endAt' in st.j));
  ok('B3. OFF 공개 상태 — 버전 17.8.64', st.j.ver === '17.8.64');
  const v = await call(env, 'version');
  ok('B4. OFF 일반 API — /api/version 200 정상', v.status === 200 && !(v.j && v.j.maintenance), 'status=' + v.status);
  const bn = await call(env, 'banner');
  ok('B5. OFF 일반 API — /api/banner 200 정상', bn.status === 200 && bn.j && bn.j.ok === true, 'status=' + bn.status);
  const c0 = await call(env, 'coupon', { method: 'POST', body: { act: 'list' } });
  ok('B6. OFF 일반 API — /api/coupon 무토큰은 자체 403(503 아님)', c0.status === 403 && !(c0.j && c0.j.maintenance), 'status=' + c0.status);

  /* KV 쓰기 0회 — 점검 OFF 상태에서 일반 요청만 (25회 미만이라 budgetTick 도 안 씀) */
  const kv2 = fakeKV({});
  const env2 = makeEnv(kv2); reset();
  for (let i = 0; i < 3; i++) await call(env2, 'maintenance');
  await call(env2, 'version'); await call(env2, 'banner');
  reset(); await call(env2, 'maintenance'); await call(env2, 'version');
  ok('B7. OFF 일반 요청 — KV 쓰기(sys:maintenance·adm:audit·전체) 0회',
    kv2.__writes.length === 0, 'writes=' + JSON.stringify(kv2.__writes));
}

/* ══ C. 메모리 캐시(12초) ═══════════════════════════════════════════════════ */
{
  reset();
  const kv = fakeKV({});
  const env = makeEnv(kv);
  await call(env, 'maintenance');
  const g0 = kv.__gets[MKEY] || 0;
  for (let i = 0; i < 8; i++) await call(env, 'maintenance');
  await call(env, 'version');
  const g1 = kv.__gets[MKEY] || 0;
  ok('C1. 12초 TTL 안 반복 요청 — KV 읽기 1회만(sys:maintenance)', g0 === 1 && g1 === 1, `g0=${g0} g1=${g1}`);
  T.maintInvalidate();
  await call(env, 'maintenance');
  ok('C2. 캐시 무효화 뒤 다시 읽는다', (kv.__gets[MKEY] || 0) === 2, 'gets=' + (kv.__gets[MKEY] || 0));
}

/* ══ D. 보안 — 비인증/오토큰 변경 차단 ═══════════════════════════════════════ */
{
  reset();
  const kv = fakeKV({});
  const env = makeEnv(kv);
  const a = await mint(env, { action: 'set', enabled: true, title: '해킹' });
  ok('D1. 무토큰 POST /api/maintenance → 403 forbidden', a.status === 403 && a.j && a.j.ok === false && a.j.err === 'forbidden');
  const b = await mint(env, { token: 'wrong-token', action: 'set', enabled: true, title: '해킹' });
  ok('D2. 오토큰 POST → 403 forbidden', b.status === 403 && b.j && b.j.err === 'forbidden');
  const c = await mint(env, { token: 'wrong', action: 'logout' });
  ok('D3. 오토큰 logout → 403', c.status === 403);
  const d = await call(env, 'maintenance', { method: 'POST', headers: { 'x-adm-token': 'wrong' }, body: { action: 'set', enabled: true } });
  ok('D4. 오토큰 x-adm-token 헤더 POST → 403', d.status === 403);
  ok('D5. 403 요청은 KV 에 아무것도 쓰지 않았다', kv.__writes.length === 0 && !kv.__store.has(MKEY) && !kv.__store.has('adm:audit'),
    'writes=' + JSON.stringify(kv.__writes));
  const e = await call(env, 'maintenance', { method: 'GET', headers: { cookie: 'lva_adm=123.abc' } });
  ok('D6. 위조 쿠키 GET → admin:false (상태만 공개)', e.status === 200 && !e.j.admin);
}

/* ══ E. 관리자 ON — 저장 · 감사 로그 · 관리자 세션 ═══════════════════════════ */
{
  reset();
  const kv = fakeKV({});
  const env = makeEnv(kv);
  {
    const r = await mint(env, { token: TOKEN, action: 'set', enabled: true,
      title: '긴급 서버 점검', message: '더 안정적인 서비스를 위해 점검 중입니다.\n곧 다시 열겠습니다.', endAt: '오늘 18:00 예정' });
    ok('E1. 관리자 ON — 200 · saved · enabled:true · admin:true',
      r.status === 200 && r.j.ok === true && r.j.saved === true && r.j.enabled === true && r.j.admin === true, JSON.stringify(r.j).slice(0, 140));
    ok('E2. 저장된 문구가 응답에 그대로 돌아온다',
      r.j.title === '긴급 서버 점검' && r.j.message === '더 안정적인 서비스를 위해 점검 중입니다.\n곧 다시 열겠습니다.' && r.j.endAt === '오늘 18:00 예정');
    const rec = JSON.parse(kv.__store.get(MKEY) || '{}');
    ok('E3. KV sys:maintenance 단일 키에 on:true·title·message·endAt·at 저장',
      rec.on === true && rec.title === '긴급 서버 점검' && rec.endAt === '오늘 18:00 예정' && rec.at > 0);
    ok('E4. KV 쓰기는 sys:maintenance + adm:audit 2건뿐', kv.__writes.length === 2 && kv.__writes[0][1] === MKEY && kv.__writes[1][1] === 'adm:audit',
      JSON.stringify(kv.__writes));
    const audit = JSON.parse(kv.__store.get('adm:audit') || '[]');
    ok('E5. 감사 로그 adm:audit 최신 항목 — act:maint · op:on · 메모(제목·종료시각)',
      Array.isArray(audit) && audit[0] && audit[0].act === 'maint' && audit[0].op === 'on' && audit[0].on === true &&
      /긴급 서버 점검/.test(audit[0].memo || '') && /오늘 18:00 예정/.test(audit[0].memo || ''), JSON.stringify(audit[0]));
    const sc = r.headers.get('set-cookie') || '';
    ok('E6. 관리자 세션 쿠키 발급 — lva_adm · HttpOnly · Secure · SameSite=Lax · Max-Age=43200',
      /^lva_adm=\d{10,16}\.[A-Za-z0-9_-]{20,};/.test(sc) && /HttpOnly/.test(sc) && /Secure/.test(sc) && /SameSite=Lax/.test(sc) && /Max-Age=43200/.test(sc), sc.slice(0, 40) + '…');
  }
  /* Authorization: Bearer 만으로 켜는 경우(본문 토큰 없음) */
  {
    const r2 = await mint(env, { action: 'set', enabled: false }, { authorization: 'Bearer ' + TOKEN });
    ok('E7. Authorization: Bearer 헤더만으로도 변경 가능(OFF)', r2.status === 200 && r2.j.enabled === false);
    const r3 = await mint(env, { action: 'set', enabled: true }, { 'x-adm-token': TOKEN });
    ok('E8. x-adm-token 헤더만으로도 변경 가능(ON)', r3.status === 200 && r3.j.enabled === true);
  }
}

/* ══ F. 점검 ON — 일반 사용자·게스트·체험권 차단(503) ═══════════════════════ */
{
  reset();
  const kv = fakeKV({ [MKEY]: JSON.stringify({ on: true, title: '서비스 점검 중입니다', message: '잠시만 기다려 주세요.', endAt: '오늘 18:00 예정', at: Date.now() }) });
  const env = makeEnv(kv);
  const pub = await call(env, 'maintenance');
  ok('F1. ON 공개 상태 — 200 enabled:true · title·message·endAt 노출 · admin 없음',
    pub.status === 200 && pub.j.enabled === true && pub.j.title === '서비스 점검 중입니다' && pub.j.message === '잠시만 기다려 주세요.' &&
    pub.j.endAt === '오늘 18:00 예정' && !pub.j.admin && !('config' in pub.j), JSON.stringify(pub.j));

  let extCalls = 0;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...a) => { extCalls++; return new Response('{}', { status: 200 }); };
  let q, acc, cp, unk, bn, ver;
  try {
    q = await call(env, 'quote?codes=005930');
    acc = await call(env, 'accounts', { method: 'POST', body: { action: 'sync', id: 'u1', pass: 'p', user: { cash: 1 } } });
    cp = await call(env, 'coupon', { method: 'POST', body: { act: 'list', token: 'user-token' } });
    unk = await call(env, 'not-a-route');
    bn = await call(env, 'banner');
    ver = await call(env, 'version');
  } finally { globalThis.fetch = realFetch; }

  const isMaint = (r) => r.status === 503 && r.j && r.j.error === 'maintenance' && r.j.maintenance === true &&
    r.j.title === '서비스 점검 중입니다' && r.j.message === '잠시만 기다려 주세요.' && r.j.endAt === '오늘 18:00 예정';
  ok('F2. 일반 /api/quote → 503 maintenance', isMaint(q), 'status=' + q.status + ' ' + JSON.stringify(q.j).slice(0, 80));
  ok('F3. 일반 /api/accounts(sync) → 503 maintenance', isMaint(acc));
  ok('F4. 일반 /api/coupon(체험권·쿠폰 포함) → 503 maintenance', isMaint(cp));
  ok('F5. 없는 /api 경로도 503 maintenance (404 로 존재를 드러내지 않음)', isMaint(unk));
  ok('F6. /api/banner → 503 maintenance', isMaint(bn));
  ok('F7. /api/version → 503 maintenance', isMaint(ver));
  ok('F8. 503 응답 헤더 — no-store · retry-after 60 · application/json',
    ver.headers.get('cache-control') === 'no-store' && ver.headers.get('retry-after') === '60' && /application\/json/.test(ver.headers.get('content-type') || ''));
  ok('F9. 차단된 요청은 외부 호출(subrequest) 0회', extCalls === 0, 'extCalls=' + extCalls);
  ok('F10. 차단만으로는 KV 쓰기 0회', kv.__writes.length === 0, JSON.stringify(kv.__writes));
}

/* ══ G. 관리자 우회 — 점검 ON 에서도 정상 접근 ═══════════════════════════════ */
{
  reset();
  const kv = fakeKV({ [MKEY]: JSON.stringify({ on: true, title: '점검 중', message: '메시지', endAt: '', at: Date.now() }) });
  const env = makeEnv(kv);

  /* 관리자 세션 쿠키 발급 */
  const login = await mint(env, { token: TOKEN });
  const sc = login.headers.get('set-cookie') || '';
  const cookie = sc.split(';')[0];
  ok('G1. 관리자 토큰 확인 POST — verified · admin:true · 현재 설정 반환 · 쿠키 발급',
    login.status === 200 && login.j.ok === true && login.j.verified === true && login.j.admin === true && login.j.enabled === true &&
    login.j.config && login.j.config.title === '점검 중' && /^lva_adm=/.test(cookie), JSON.stringify(login.j).slice(0, 120));

  const a1 = await call(env, 'version', { headers: { 'x-adm-token': TOKEN } });
  ok('G2. 점검 ON + x-adm-token → /api/version 200', a1.status === 200 && !(a1.j && a1.j.maintenance), 'status=' + a1.status);
  const a2 = await call(env, 'version', { headers: { authorization: 'Bearer ' + TOKEN } });
  ok('G3. 점검 ON + Authorization: Bearer → /api/version 200', a2.status === 200);
  const a3 = await call(env, 'version', { headers: { cookie } });
  ok('G4. 점검 ON + 관리자 세션 쿠키 → /api/version 200', a3.status === 200, 'status=' + a3.status);
  const a4 = await call(env, 'banner', { headers: { cookie } });
  ok('G5. 점검 ON + 쿠키 → /api/banner 200', a4.status === 200 && a4.j && a4.j.ok === true);
  const a5 = await call(env, 'coupon', { method: 'POST', headers: { cookie }, body: { act: 'list', token: TOKEN } });
  ok('G6. 점검 ON + 쿠키 → 관리자 /api/coupon(list) 정상', a5.status === 200 && a5.j && a5.j.ok === true, 'status=' + a5.status);
  const a6 = await call(env, 'maintenance', { headers: { 'x-adm-token': TOKEN } });
  ok('G7. 점검 ON + 관리자 GET /api/maintenance → admin:true · config(문구) 포함',
    a6.status === 200 && a6.j.admin === true && a6.j.enabled === true && a6.j.config && a6.j.config.title === '점검 중' && a6.j.title === '점검 중');

  /* 위조·만료 쿠키 */
  const bad = cookie.slice(0, -2) + (cookie.slice(-2) === 'aa' ? 'bb' : 'aa');
  const g1 = await call(env, 'version', { headers: { cookie: bad } });
  ok('G8. 서명이 바뀐 쿠키 → 503 차단', g1.status === 503);
  const expPast = Date.now() - 1000;
  const sigPast = await T.maintSessSign(expPast);
  const g2 = await call(env, 'version', { headers: { cookie: 'lva_adm=' + sigPast } });
  ok('G9. 만료된 관리자 쿠키 → 503 차단', g2.status === 503, 'status=' + g2.status);
  /* 다른 키로 서명한 쿠키 */
  function b64u(b) { return Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  const expF = Date.now() + 3600e3;
  const sigF = crypto.createHmac('sha256', 'other-secret').update('lva-adm-sess:' + expF).digest();
  const g3 = await call(env, 'version', { headers: { cookie: 'lva_adm=' + expF + '.' + b64u(sigF) } });
  ok('G10. 다른 키로 서명한 쿠키 → 503 차단', g3.status === 503);
  /* 쿠키 없이 본문에 토큰만 넣은 일반 API 요청은 우회 불가(본문 토큰은 게이트에서 안 봄) */
  const g4 = await call(env, 'coupon', { method: 'POST', body: { act: 'list', token: TOKEN } });
  ok('G11. 헤더·쿠키 없이 본문 토큰만 → 일반 API 는 503(게이트는 헤더·쿠키만 인정)', g4.status === 503);
}

/* ══ H/I. 일반 사용자 해제 시도 → 403 · 관리자 OFF → 정상 복귀 ══════════════ */
{
  reset();
  const kv = fakeKV({ [MKEY]: JSON.stringify({ on: true, title: '점검 중', message: '메시지', endAt: '18:00', at: Date.now() }) });
  const env = makeEnv(kv);
  const h1 = await mint(env, { token: 'user', action: 'set', enabled: false });
  ok('H1. 일반 사용자 OFF 시도 → 403 · 상태 불변(여전히 503)',
    h1.status === 403 && (await call(env, 'version')).status === 503 && JSON.parse(kv.__store.get(MKEY)).on === true);
  const h2 = await mint(env, { action: 'toggle' });
  ok('H2. 무토큰 toggle → 403', h2.status === 403);
  const h3 = await call(env, 'maintenance', { method: 'DELETE' });
  ok('H3. 지원하지 않는 메서드 DELETE → 405', h3.status === 405);

  const off = await mint(env, { token: TOKEN, action: 'set', enabled: false });
  ok('I1. 관리자 OFF — 200 · enabled:false · config 보존(제목 유지)',
    off.status === 200 && off.j.ok === true && off.j.enabled === false && off.j.config && off.j.config.title === '점검 중');
  ok('I2. ON/OFF 모두 같은 관리자 세션 쿠키 유지(재발급)', /^lva_adm=/.test(off.headers.get('set-cookie') || ''));
  ok('I3. KV on:false 저장 · 감사 로그에 op:off 기록',
    JSON.parse(kv.__store.get(MKEY)).on === false && JSON.parse(kv.__store.get('adm:audit'))[0].op === 'off');
  const after = await call(env, 'version');
  ok('I4. OFF 직후 같은 인스턴스에서 일반 /api/version 200 (메모리 캐시 즉시 갱신)', after.status === 200, 'status=' + after.status);
  const pubOff = await call(env, 'maintenance');
  ok('I5. OFF 공개 상태 — enabled:false · 일반에겐 문구 미노출', pubOff.status === 200 && pubOff.j.enabled === false && !('title' in pubOff.j));
  const admOff = await call(env, 'maintenance', { headers: { 'x-adm-token': TOKEN } });
  ok('I6. OFF 관리자 상태 — admin:true · config(편집용 문구) 반환',
    admOff.j.admin === true && admOff.j.enabled === false && admOff.j.config && admOff.j.config.title === '점검 중' && admOff.j.config.endAt === '18:00');
  const rot = await mint(env, { token: TOKEN, action: 'logout' });
  ok('I7. 관리자 logout — 쿠키 만료(Max-Age=0) 지시', rot.status === 200 && /Max-Age=0/.test(rot.headers.get('set-cookie') || ''));
}

/* ══ J. 1분 크론 스킵 ═══════════════════════════════════════════════════════ */
{
  reset();
  const kv = fakeKV({ [MKEY]: JSON.stringify({ on: true, title: '점검 중', message: '', endAt: '', at: Date.now() }) });
  const env = makeEnv(kv);
  const r = await W.scheduled({ scheduledTime: Date.parse('2026-12-28T16:00:00+09:00') }, env, { waitUntil() {} });
  ok('J1. 점검 ON 이면 scheduled() 가 즉시 null 반환(자동체결·AI 자동매매·프리마켓 수집 스킵)', r === null);
  ok('J2. 스킵된 크론은 KV 쓰기 0회', kv.__writes.length === 0, JSON.stringify(kv.__writes));
}

/* ══ K. 입력 검증 ═══════════════════════════════════════════════════════════ */
{
  reset();
  const kv = fakeKV({});
  const env = makeEnv(kv);
  const r1 = await mint(env, { token: TOKEN, action: 'set', enabled: true, title: '   ', message: 'x'.repeat(400), endAt: 'y'.repeat(90) });
  ok('K1. 빈 제목 → 기본 "서비스 점검 중입니다" · message 300자 · endAt 60자 제한',
    r1.j.title === '서비스 점검 중입니다' && r1.j.message.length === 300 && r1.j.endAt.length === 60,
    `title=${r1.j.title} m=${r1.j.message.length} e=${r1.j.endAt.length}`);
  const r2 = await mint(env, { token: TOKEN, on: 1, title: 'on 별칭 시험' });
  ok('K2. on:1 별칭으로도 켜진다 · 제목 반영', r2.j.enabled === true && r2.j.title === 'on 별칭 시험');
  const r3 = await mint(env, { token: TOKEN, on: 0 });
  ok('K3. on:0 별칭으로 꺼진다 · title 생략 시 기존 제목 유지', r3.j.enabled === false && r3.j.title === 'on 별칭 시험');
  const r4 = await call(env, 'maintenance', { method: 'POST', body: 'not-json', headers: { 'content-type': 'text/plain' } });
  ok('K4. 비JSON 본문 POST → 토큰 없음 403 (서버 오류 아님)', r4.status === 403);
}

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILED') + `  ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
