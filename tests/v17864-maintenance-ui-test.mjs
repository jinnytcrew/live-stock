/* ══════════════════════════════════════════════════════════════════════════════
   v17864-maintenance-ui-test.mjs — v17.8.64 화면 검증 (실제 앱 · Playwright)
   ────────────────────────────────────────────────────────────────────────────
   A. 점검 ON · 일반 사용자(모바일 390px) — 모의 /api/maintenance · 나머지 API 503
      · 부팅 즉시 전체 화면 점검 안내(#maintOverlay): 제목·안내 문구·예상 종료 시각·다시 확인
      · 하단 [관리자 로그인] 노출 · 라이트/다크 테마 · z-index 가 입장 화면보다 위
      · [관리자 로그인] → 오토큰 거부 · [다시 확인] → 아직 점검 중 안내
      · 올바른 토큰 → admTok 저장 → 새로고침 후 관리자로 정상 부팅(오버레이 사라짐)
        + 모든 /api 요청에 x-adm-token 헤더 자동 첨부
   B. 관리자 패널 점검 설정 UI (모바일 390px · 데스크톱 1180px)
      · 관리자 → 시스템 탭: 상태 배지(정상 운영/점검 중) · ON/OFF 스위치 · 제목 · 예상 종료 시각 · 안내 문구
      · 켜기 → 확인 모달 → POST /api/maintenance(set enabled:true) → 배지·문구 갱신 · x-adm-token 헤더
      · 끄기 → 확인 모달 없음 → POST enabled:false → 정상 운영 복귀
   실행: node tests/v17864-maintenance-ui-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOT_DIR = path.resolve(ROOT, '..', '..', 'browser');
try { fs.mkdirSync(SHOT_DIR, { recursive: true }); } catch (e) {}
const PORT = 8497;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (detail ? '  — ' + detail : '')); }
  else { fail++; console.log('FAIL  ' + name + (detail ? '  — ' + detail : '')); }
};
const J = (o) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });

const USER = {
  cash: 5000000, usdCash: 0, usdSettling: [], watchlist: ['005930'], acctType: 'general', acctActive: 'a1',
  acctList: [{ id: 'a1', type: 'general', name: '종합', pw: 'h1234' }],
  acctBooks: { a1: { cash: 5000000, usdCash: 0, usdSettling: [], holdings: [], tradeLog: [] } },
  holdings: [], tradeLog: [], bookOrders: [], usReserves: [], sendLog: [],
};

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch({ args: ['--no-sandbox'] });

  /* ══════════════════════════════════════════════════════════════════════════
     A. 점검 ON · 일반 사용자(모바일 390px) → 차단 화면
     ══════════════════════════════════════════════════════════════════════════ */
  const MAINT = { title: '서비스 점검 중입니다', message: '더 안정적인 서비스를 위해 서버를 점검하고 있습니다.\n잠시 후 다시 이용해 주세요.', endAt: '오늘 18:00 예정' };
  const reqLog = [];
  const pg = await br.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e && e.message || e)));
  let adminLogged = false;
  /* 라우트는 한 겹으로 — Playwright 는 여러 route 의 LIFO/fallback 이 얽히면 재요청을 놓칠 수 있다 */
  await pg.route('**/api/**', async (route) => {
    const rq = route.request();
    const adm = rq.headers()['x-adm-token'] === 'mock-admin-token';
    const p = new URL(rq.url()).pathname;
    if (p === '/api/maintenance') {
      reqLog.push({ m: rq.method(), path: '/api/maintenance', adm });
      if (rq.method() === 'POST') {
        let b = {}; try { b = JSON.parse(rq.postData() || '{}'); } catch (e) {}
        if (b.token === 'mock-admin-token') { adminLogged = true; return route.fulfill(J({ ok: true, verified: true, admin: true, enabled: true, ...MAINT, config: MAINT })); }
        return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ ok: false, err: 'forbidden', error: 'forbidden' }) });
      }
      if (adm) return route.fulfill(J({ ok: true, enabled: true, admin: true, ...MAINT, config: MAINT }));
      return route.fulfill(J({ ok: true, enabled: true, ...MAINT }));
    }
    if (adm) {
      if (p === '/api/accounts') return route.fulfill(J({ ok: true, stored: 'kept', rv: 0, user: USER }));
      return route.fulfill(J({ ok: true, items: [], datas: [], quotes: [], candles: [], ok2: 1 }));
    }
    return route.fulfill({ status: 503, contentType: 'application/json',
      body: JSON.stringify({ ok: false, error: 'maintenance', maintenance: true, ...MAINT, status: 503 }) });
  });
  await pg.addInitScript((arg) => {
    /* 테스트에서는 서비스워커를 끈다 — SW 가 페이지를 제어하면 Playwright 라우트 가로채기가 풀린다 */
    try { if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('sw off for test')); } catch (e) {}
    try {
      if (!sessionStorage.getItem('__init')) {
        localStorage.setItem('session', JSON.stringify('tester'));
        localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '테스터' } }));
        localStorage.setItem('user:tester', JSON.stringify(arg.user));
        localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: true }));
        localStorage.setItem('onboarded', '1');
        sessionStorage.setItem('__init', '1');
      }
    } catch (e) {}
    setInterval(() => { document.querySelectorAll('#permGate,.upd-overlay,#updBanner').forEach(o => o.remove()); }, 250);
  }, { user: USER });
  await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pg.waitForSelector('#maintOverlay:not([hidden])', { timeout: 30000 });
  await pg.waitForTimeout(500);

  const a1 = await pg.evaluate(() => {
    const o = document.getElementById('maintOverlay');
    const r = o.getBoundingClientRect();
    const cs = getComputedStyle(o);
    const card = o.querySelector('.mt-ov-card').getBoundingClientRect();
    const retry = document.getElementById('mtOvRetry');
    const admBtn = document.getElementById('mtOvAdmin');
    const end = document.getElementById('mtOvEnd');
    const bg = document.getElementById('bootGate');
    return {
      vis: !o.hidden, w: r.width, h: r.height, z: cs.zIndex, pos: cs.position,
      title: document.getElementById('mtOvTitle').textContent,
      msg: document.getElementById('mtOvMsg').innerText,
      endHidden: end.hidden, endTxt: document.getElementById('mtOvEndTxt').textContent,
      retryTxt: retry.textContent.trim(), retryVisible: retry.offsetParent !== null,
      admTxt: admBtn.textContent.trim(), admVisible: admBtn.offsetParent !== null,
      cardW: card.width, cardL: card.left, cardR: card.right,
      state: window.__maint && window.__maint.state ? { on: window.__maint.state.on, blockedBoot: window.__maint.state.blockedBoot } : null,
      bootZ: bg ? getComputedStyle(bg).zIndex : null,
      bootShown: bg ? (bg.style.display !== 'none' && !bg.classList.contains('gone')) : false,
      htmlClass: document.documentElement.className, bodyClass: document.body.className,
      hasDiag: !!window.__diag,
    };
  });
  ok('A1. 점검 ON 부팅 — 전체 화면 점검 오버레이(#maintOverlay) 표시 · 부팅 차단(blockedBoot)', a1.vis && a1.state && a1.state.on === true && a1.state.blockedBoot === true, JSON.stringify(a1.state));
  ok('A2. 오버레이가 화면 전체를 덮는다(390×844 · position:fixed · z-index 2000005 > 입장화면 2000000)', a1.w === 390 && a1.h === 844 && a1.pos === 'fixed' && +a1.z === 2000005 && +a1.bootZ === 2000000, `w=${a1.w} h=${a1.h} z=${a1.z} bootZ=${a1.bootZ}`);
  ok('A3. 제목·안내 문구 표시', a1.title === '서비스 점검 중입니다' && a1.msg.includes('더 안정적인 서비스를 위해 서버를 점검하고 있습니다.') && a1.msg.includes('잠시 후 다시 이용해 주세요.'), a1.title + ' / ' + a1.msg.replace(/\n/g, ' '));
  ok('A4. 예상 종료 시각 표시', a1.endHidden === false && a1.endTxt === '오늘 18:00 예정', a1.endTxt);
  ok('A5. [다시 확인] · 하단 [관리자 로그인] 버튼 노출', a1.retryVisible && a1.retryTxt === '다시 확인' && a1.admVisible && a1.admTxt === '관리자 로그인');
  ok('A6. 모바일 390px 카드 레이아웃 — 좌우 16px 여백 안에 들어온다', a1.cardL >= 10 && a1.cardR <= 380 && a1.cardW <= 360, `L=${Math.round(a1.cardL)} R=${Math.round(a1.cardR)} W=${Math.round(a1.cardW)}`);
  ok('A7. 페이지 예외 0건', errs.length === 0, errs.slice(0, 2).join(' | '));
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-01-390-maintenance-overlay.png') });

  /* [관리자 로그인] 펼침 → 오토큰 거부 */
  await pg.click('#mtOvAdmin');
  await pg.waitForSelector('#mtOvAdm:not([hidden])', { timeout: 3000 });
  await pg.waitForTimeout(200);
  ok('A9. [관리자 로그인] 클릭 → 토큰 입력칸 펼침', await pg.evaluate(() => { const i = document.getElementById('mtOvTok'); return !!i && i.offsetParent !== null; }));
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-03-390-maintenance-admin-login.png') });
  await pg.fill('#mtOvTok', 'wrong-token');
  await pg.click('#mtOvAdmGo');
  await pg.waitForFunction(() => document.getElementById('mtOvAdmMsg').textContent.length > 0, null, { timeout: 5000 });
  ok('A10. 오토큰 → 403 · "관리자 토큰이 맞지 않습니다" · 오버레이 유지', (await pg.textContent('#mtOvAdmMsg')).includes('맞지 않습니다') && await pg.evaluate(() => !document.getElementById('maintOverlay').hidden) && !(await pg.evaluate(() => sessionStorage.getItem('admtok'))));

  /* [다시 확인] → 아직 점검 중 안내 */
  await pg.click('#mtOvRetry');
  await pg.waitForFunction(() => /아직 점검 중/.test(document.getElementById('mtOvNote').textContent), null, { timeout: 5000 });
  ok('A11. [다시 확인] → ON 유지 시 "아직 점검 중입니다" 안내 · 버튼 복구', (await pg.textContent('#mtOvNote')).includes('아직 점검 중') && (await pg.textContent('#mtOvRetry')).trim() === '다시 확인');

  /* 올바른 토큰 → 저장 → 새로고침 → 관리자 정상 부팅 */
  await pg.fill('#mtOvTok', 'mock-admin-token');
  await Promise.all([
    pg.waitForNavigation({ waitUntil: 'load', timeout: 15000 }).catch(() => {}),
    pg.click('#mtOvAdmGo'),
  ]);
  await pg.waitForFunction(() => !!(window.__maint && window.__maint.state && window.__maint.state.admin === true && window.__diag), null, { timeout: 30000 }).catch(() => {});
  await pg.waitForTimeout(800);
  const a12 = await pg.evaluate(() => ({
    adm: sessionStorage.getItem('admtok'),
    overlayHidden: document.getElementById('maintOverlay').hidden,
    admin: window.__maint && window.__maint.state && window.__maint.state.admin,
    on: window.__maint && window.__maint.state && window.__maint.state.on,
    hasDiag: !!window.__diag,
  }));
  ok('A12. 올바른 관리자 토큰 → admTok 저장 · 새로고침 후 관리자로 정상 부팅(오버레이 숨김)',
    a12.adm === 'mock-admin-token' && a12.overlayHidden === true && a12.admin === true && a12.on === false && a12.hasDiag === true, JSON.stringify(a12));
  const adminApiReqs = reqLog.filter(r => r.adm && r.path === '/api/maintenance');
  ok('A13. 관리자 부팅 뒤 /api/maintenance 요청에 x-adm-token 자동 첨부', adminApiReqs.length >= 1, 'n=' + adminApiReqs.length);
  await pg.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-04-390-admin-session-resumed.png') });
  await pg.close();

  /* 다크 테마 대응 — 메인 흐름이 끝난 뒤 별도 페이지(설정 theme:dark)에서 확인한다
     (Chromium headless-shell 에서 페이지를 두 장 동시에 열면 라우트 가로채기가 풀리는 버그가 있어 순서를 분리) */
  const pgD = await br.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  await pgD.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/api/maintenance') return route.fulfill(J({ ok: true, enabled: true, ...MAINT }));
    return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'maintenance', maintenance: true, ...MAINT, status: 503 }) });
  });
  await pgD.addInitScript(() => { try { if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('sw off for test')); } catch (e) {} try { localStorage.setItem('settings', JSON.stringify({ theme: 'dark' })); localStorage.setItem('onboarded', '1'); } catch (e) {} });
  await pgD.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pgD.waitForSelector('#maintOverlay:not([hidden])', { timeout: 30000 });
  await pgD.waitForTimeout(400);
  const darkInfo = await pgD.evaluate(() => ({ bg: getComputedStyle(document.getElementById('maintOverlay')).backgroundImage, theme: document.documentElement.getAttribute('data-theme'), vis: !document.getElementById('maintOverlay').hidden }));
  await pgD.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-02-390-maintenance-dark.png') });
  await pgD.close();
  ok('A8. 다크 테마(data-theme=dark) 점검 화면 — 어두운 배경(radial-gradient)으로 표시', darkInfo.theme === 'dark' && darkInfo.vis && /radial-gradient/.test(darkInfo.bg), darkInfo.theme + ' · ' + darkInfo.bg.slice(0, 52));

  /* ══════════════════════════════════════════════════════════════════════════
     B. 관리자 패널 — 점검 모드 설정 UI (모바일 390px · 데스크톱 1180px)
     ══════════════════════════════════════════════════════════════════════════ */
  const mstate = { enabled: false, title: '서비스 점검 중입니다', message: '더 안정적인 서비스를 위해 서버를 점검하고 있습니다. 잠시 후 다시 이용해 주세요.', endAt: '' };
  const posts = [];
  function mkAdminPage(viewport) {
    return br.newPage({ viewport, deviceScaleFactor: 1 });
  }
  async function setupAdmin(p) {
    const perrs = [];
    p.on('pageerror', e => perrs.push(String(e && e.message || e)));
    await p.route('**/api/**', async (route) => {
      const rq = route.request();
      const p2 = new URL(rq.url()).pathname;
      const adm = rq.headers()['x-adm-token'] === 'mock-admin-token';
      if (p2 === '/api/maintenance') {
        if (rq.method() === 'POST') {
          let b = {}; try { b = JSON.parse(rq.postData() || '{}'); } catch (e) {}
          posts.push({ body: b, adm });
          if (b.token !== 'mock-admin-token' && !adm) return route.fulfill({ status: 403, contentType: 'application/json', body: '{"ok":false,"err":"forbidden"}' });
          if (b.action === 'set') { mstate.enabled = !!b.enabled; mstate.title = b.title || mstate.title; mstate.message = b.message != null ? b.message : mstate.message; mstate.endAt = b.endAt != null ? b.endAt : mstate.endAt; }
          return route.fulfill(J({ ok: true, saved: true, admin: true, enabled: mstate.enabled, title: mstate.title, message: mstate.message, endAt: mstate.endAt, config: { title: mstate.title, message: mstate.message, endAt: mstate.endAt } }));
        }
        return route.fulfill(J({ ok: true, admin: true, enabled: mstate.enabled, title: mstate.title, message: mstate.message, endAt: mstate.endAt, config: { title: mstate.title, message: mstate.message, endAt: mstate.endAt } }));
      }
      if (p2 === '/api/coupon') return route.fulfill(J({ ok: true, items: [] }));
      if (p2 === '/api/accounts') return route.fulfill(J({ ok: true, stored: 'kept', rv: 0, user: USER }));
      return route.fulfill(J({ ok: true, items: [], datas: [], quotes: [], candles: [] }));
    });
    await p.addInitScript((arg) => {
      try { if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('sw off for test')); } catch (e) {}
      try {
        localStorage.setItem('session', JSON.stringify('tester'));
        localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '테스터' } }));
        localStorage.setItem('user:tester', JSON.stringify(arg.user));
        localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: true }));
        localStorage.setItem('onboarded', '1');
        localStorage.setItem('permOnboard1', '1');
        sessionStorage.setItem('permBanHide', '1');
        sessionStorage.setItem('admtok', 'mock-admin-token');
        sessionStorage.setItem('admTab', 'sys');
      } catch (e) {}
      setInterval(() => { document.querySelectorAll('#permGate,#permBanner,.upd-overlay,#updBanner').forEach(o => o.remove()); }, 250);
    }, { user: USER });
    await p.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
    await p.waitForTimeout(500);
    await p.evaluate(() => {
      document.querySelectorAll('.upd-overlay,#updBanner,.notice,#pushAsk,#permGate,#obOv,#bootGate').forEach(o => o.remove());
      document.body.classList.remove('locked', 'booting', 'needs-auth');
      window.__diag.showView('admin');
    });
    await p.waitForSelector('#mtmSec', { timeout: 8000 });
    await p.waitForTimeout(500);
    return perrs;
  }

  /* ── 모바일 390px ── */
  const pm = await mkAdminPage({ width: 390, height: 844 });
  const errsM = await setupAdmin(pm);
  const b1 = await pm.evaluate(() => {
    const sec = document.getElementById('mtmSec');
    const sw = document.getElementById('mtmSwitch');
    return {
      secVisible: !!sec && sec.offsetParent !== null,
      heading: sec.querySelector('.as-h').innerText.trim(),
      badge: document.getElementById('mtmBadge').textContent,
      badgeClass: document.getElementById('mtmBadge').className,
      aria: sw.getAttribute('aria-checked'), txt: sw.querySelector('.mtm-txt').textContent,
      state: document.getElementById('mtmState').textContent,
      title: document.getElementById('mtmTitle').value, msg: document.getElementById('mtmMsg').value, endAt: document.getElementById('mtmEndAt').value,
      apply: document.getElementById('mtmApply').textContent, reload: document.getElementById('mtmReload').textContent,
      sysCount: [...document.querySelectorAll('#admWork .adm-sec[data-ag="sys"]')].filter(x => !x.hidden).length,
      tabTxt: (document.querySelector('#admTabs button[data-ag="sys"]') || {}).textContent || '',
    };
  });
  ok('B1. 관리자 → 시스템 탭에 "서비스 점검 모드" 섹션 표시 · 탭 뱃지 4', b1.secVisible && b1.heading.includes('서비스 점검 모드') && b1.sysCount === 4 && /4/.test(b1.tabTxt), `${b1.heading.replace(/\n/g, ' ')} / sys=${b1.sysCount} / tab=${b1.tabTxt.replace(/\s+/g, ' ')}`);
  ok('B2. 현재 상태 배지 — "정상 운영"(off) · 스위치 OFF(aria-checked=false)', b1.badge === '정상 운영' && /off/.test(b1.badgeClass) && b1.aria === 'false' && b1.txt === 'OFF' && b1.state.includes('정상 운영'), `${b1.badge} / ${b1.aria} ${b1.txt}`);
  ok('B3. 점검 제목·안내 문구 초기값 불러옴 · 예상 종료 시각 빈칸 · [저장 · 적용]/[현재 설정 불러오기]',
    b1.title === '서비스 점검 중입니다' && b1.msg.includes('더 안정적인 서비스를 위해') && b1.endAt === '' && b1.apply === '저장 · 적용' && b1.reload === '현재 설정 불러오기', b1.title);
  const scrollToMaint = (p) => p.evaluate(() => {
    document.querySelectorAll('#permGate,#permBanner,.upd-overlay').forEach(o => o.remove());
    const el = document.getElementById('mtmSec');
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 260);
    document.querySelectorAll('#toastWrap .toast,#toastWrap').forEach(t => t.style.display = 'none');
  });
  await scrollToMaint(pm);
  await pm.waitForTimeout(250);
  await pm.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-05-390-admin-maint-ui-off.png') });

  /* 켜기 — 값 입력 → 스위치 ON → 저장 → 확인 모달 */
  await pm.fill('#mtmTitle', '긴급 서버 점검');
  await pm.fill('#mtmMsg', '지금 서버를 점검하고 있습니다.\n18:00에 다시 열겠습니다.');
  await pm.fill('#mtmEndAt', '오늘 18:00 예정');
  await pm.click('#mtmSwitch');
  await pm.waitForTimeout(150);
  const b4 = await pm.evaluate(() => ({ aria: document.getElementById('mtmSwitch').getAttribute('aria-checked'), txt: document.querySelector('#mtmSwitch .mtm-txt').textContent, st: document.getElementById('mtmState').textContent, on: document.getElementById('mtmSwitch').classList.contains('on') }));
  ok('B4. 스위치 클릭 → 초안 ON(aria-checked=true · ON · "저장 · 적용" 안내) · 아직 서버 반영 전', b4.aria === 'true' && b4.txt === 'ON' && b4.on && /저장 · 적용/.test(b4.st), JSON.stringify(b4));
  await pm.click('#mtmApply');
  await pm.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  const b5 = await pm.evaluate(() => ({ t: document.getElementById('askTitle').textContent, d: document.getElementById('askDesc').innerText }));
  ok('B5. 켜기 확인 모달 — "관리자를 제외한 모든 사용자" 차단 안내', b5.t.includes('점검 모드 켜기') && b5.d.includes('관리자를 제외한 모든 사용자'), b5.t + ' / ' + b5.d.replace(/\n/g, ' '));
  await pm.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-06-390-admin-maint-on-confirm.png') });
  await pm.click('#askOk');
  await pm.waitForFunction(() => document.getElementById('mtmBadge').textContent.includes('점검 중'), null, { timeout: 8000 });
  await pm.waitForTimeout(300);
  const b6 = await pm.evaluate(() => ({
    badge: document.getElementById('mtmBadge').textContent, cls: document.getElementById('mtmBadge').className,
    out: document.getElementById('mtmOut').innerText, aria: document.getElementById('mtmSwitch').getAttribute('aria-checked'),
  }));
  const pOn = posts[posts.length - 1];
  ok('B6. POST /api/maintenance — action:set · enabled:true · 제목/문구/종료시각 · x-adm-token 헤더',
    pOn && pOn.adm === true && pOn.body.action === 'set' && pOn.body.enabled === true && pOn.body.title === '긴급 서버 점검' &&
    pOn.body.message.includes('지금 서버를 점검하고 있습니다.') && pOn.body.endAt === '오늘 18:00 예정', JSON.stringify(pOn && pOn.body).slice(0, 120));
  ok('B7. 적용 뒤 상태 배지 "점검 중 · 일반 접속 차단"(on) · 결과 문구', b6.badge === '점검 중 · 일반 접속 차단' && /on/.test(b6.cls) && b6.out.includes('점검 모드가 켜졌습니다') && b6.aria === 'true', b6.badge + ' / ' + b6.out.replace(/\n/g, ' '));
  await scrollToMaint(pm);
  await pm.waitForTimeout(250);
  await pm.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-07-390-admin-maint-on.png') });

  /* 끄기 — 확인 모달 없이 바로 */
  await pm.click('#mtmSwitch');
  await pm.click('#mtmApply');
  await pm.waitForFunction(() => document.getElementById('mtmBadge').textContent === '정상 운영', null, { timeout: 8000 });
  const b8 = await pm.evaluate(() => ({ badge: document.getElementById('mtmBadge').textContent, out: document.getElementById('mtmOut').innerText, askHidden: document.getElementById('askOk') ? document.getElementById('askOk').hidden : true }));
  const pOff = posts[posts.length - 1];
  ok('B8. 끄기 — 확인 모달 없이 POST enabled:false → "정상 운영" 복귀 · 결과 문구', pOff && pOff.body.enabled === false && b8.badge === '정상 운영' && b8.out.includes('정상 운영으로 돌아왔습니다'), b8.out.replace(/\n/g, ' '));
  ok('B9. 모바일 관리자 화면 예외 0건', errsM.length === 0, errsM.slice(0, 2).join(' | '));
  await pm.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-08-390-admin-maint-off.png') });
  await pm.close();

  /* ── 데스크톱 1180px ── */
  const pd = await mkAdminPage({ width: 1180, height: 1000 });
  const errsD = await setupAdmin(pd);
  await pd.evaluate(() => { const el = document.getElementById('mtmSec'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 150); document.querySelectorAll('#toastWrap .toast,#toastWrap').forEach(t => t.style.display = 'none'); });
  await pd.waitForTimeout(250);
  await pd.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-09-1180-admin-maint-ui-off.png') });
  await pd.fill('#mtmTitle', '긴급 서버 점검');
  await pd.fill('#mtmMsg', '지금 서버를 점검하고 있습니다.\n18:00에 다시 열겠습니다.');
  await pd.fill('#mtmEndAt', '오늘 18:00 예정');
  await pd.click('#mtmSwitch');
  await pd.click('#mtmApply');
  await pd.waitForSelector('#askOk:not([hidden])', { timeout: 5000 });
  await pd.click('#askOk');
  await pd.waitForFunction(() => document.getElementById('mtmBadge').textContent.includes('점검 중'), null, { timeout: 8000 });
  await pd.waitForTimeout(300);
  await pd.evaluate(() => { const el = document.getElementById('mtmSec'); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 150); document.querySelectorAll('#toastWrap .toast,#toastWrap').forEach(t => t.style.display = 'none'); });
  await pd.waitForTimeout(200);
  await pd.screenshot({ path: path.join(SHOT_DIR, 'live-stock-v17.8.64-10-1180-admin-maint-on.png') });
  const d1 = await pd.evaluate(() => ({ badge: document.getElementById('mtmBadge').textContent, w: document.getElementById('mtmSec').getBoundingClientRect().width }));
  ok('B10. 데스크톱 1180px — 점검 모드 섹션 정상 표시·ON 적용', d1.badge === '점검 중 · 일반 접속 차단' && d1.w > 600, `badge=${d1.badge} w=${Math.round(d1.w)}`);
  ok('B11. 데스크톱 관리자 화면 예외 0건', errsD.length === 0, errsD.slice(0, 2).join(' | '));
  await pd.close();

  await br.close();
  srv.close();
  console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILED') + `  ${pass}/${pass + fail}`);
  process.exit(fail ? 1 : 0);
};

main().catch((e) => { console.error(e); process.exit(1); });
