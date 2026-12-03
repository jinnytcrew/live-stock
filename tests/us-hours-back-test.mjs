/* ══════════════════════════════════════════════════════════════════════════════
   us-hours-back-test.mjs — 해외주식 ①장 시간 제한 OFF 인데 막히던 문제 ②상세화면
   뒤로 가기가 먹지 않던 문제 회귀 검증 (실제 앱 화면 · 모바일 뷰포트)

   2026-12-03 사용자 제보
     "설정에서 장 시간 제한을 꺼도 해외주식 주문이 '미국 증시 휴장'으로 막힌다"
     "해외주식 종목 상세에서 기기 뒤로 가기를 눌러도 이전 화면으로 안 돌아간다"

   실행: node tests/us-hours-back-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8478;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

/* 종합위탁 계좌 · 원화 예수금 500만원 · 달러 0 */
const USER = {
  cash: 5000000, usdCash: 0, usdSettling: [], watchlist: ['005930'],
  acctType: 'general', acctActive: 'a1',
  acctList: [{ id: 'a1', type: 'general', name: '종합' }],
  acctBooks: { a1: { cash: 5000000, usdCash: 0, usdSettling: [], holdings: [], tradeLog: [] } },
  holdings: [], tradeLog: [], bookOrders: [], sendLog: [],
};


/* 목록 행은 시세가 올 때마다 다시 그려져 locator 가 떨어져 나간다 —
   화면 좌표로 실제 마우스 클릭을 보낸다. */
async function clickThemeRow(pg) {
  const box = await pg.evaluate(() => {
    const el = document.querySelector('#uspane-find #usThemeBody .us-row[data-us]');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (!box) throw new Error('no us-row');
  await pg.waitForTimeout(150);
  await pg.mouse.click(box.x, box.y);
}

const results = [];
const ok = (name, pass, detail) => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

async function boot(br, opts = {}) {
  const pg = await br.newPage({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e && e.message || e)));
  await pg.route('**/*', r => {
    const u = r.request().url();
    if (/\/api\//.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"items":[],"datas":[]}' });
    return r.continue();
  });
  await pg.addInitScript((arg) => {
    localStorage.setItem('session', JSON.stringify('tester'));
    localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '테스터' } }));
    localStorage.setItem('user:tester', JSON.stringify(arg.user));
    localStorage.setItem('settings', JSON.stringify({ orderPass: false, realHours: arg.realHours }));
    localStorage.setItem('usFxLast', JSON.stringify({ v: 1327, at: Date.now() }));
    /* 테스트 하니스 — 알림·권한·업데이트 안내창은 자동으로 걷어 둔다 */
    setInterval(() => {
      document.querySelectorAll('#permGate,.upd-overlay,#updBanner').forEach(o => o.remove());
    }, 250);
  }, { user: USER, realHours: opts.realHours !== false });
  await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pg.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
  await pg.waitForTimeout(900);
  await pg.evaluate(() => {
    document.querySelectorAll('.upd-overlay,#updBanner,.notice,#pushAsk,#permGate').forEach(o => o.remove());
    document.querySelectorAll('.overlay').forEach(o => { if (o.id !== 'authGate') o.hidden = true; });
    const bg = document.getElementById('bootGate'); if (bg) bg.remove();
    document.body.classList.remove('locked', 'booting', 'needs-auth');
  });
  return { pg, errs };
}

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch();

  /* ── ① 장 시간 제한 OFF — 해외 주문이 휴장 토스트로 막히면 안 된다 ─────── */
  {
    const { pg, errs } = await boot(br, { realHours: false });
    const st = await pg.evaluate(() => window.__diag.state());
    const ses = await pg.evaluate(() => { try { return window.__diag.usSessionInfo(); } catch (e) { return { err: String(e) }; } });
    const r = await pg.evaluate(() => window.__diag.usOrderTest({ code: 'NVDA', side: 'buy', qty: 0.01, pay: 'krw' }));
    const toasts = await pg.evaluate(() => Array.from(document.querySelectorAll('#toastWrap .toast')).map(t => t.textContent));
    const holiday = toasts.some(t => /미국 증시 휴장/.test(t || ''));
    ok('장 시간 제한 OFF · 해외 매수(모의)가 휴장 토스트로 막히지 않는다',
      r && r.ok === true && !holiday && !/휴장/.test(r.reason || ''),
      `주문 ${r && r.ok ? '체결/접수' : '거부'} · 사유 ${r && r.reason || '-'} · 세션 ${ses && ses.phase} · 토스트 ${holiday ? '휴장 있음' : '휴장 없음'} · view ${st.view}`);
    ok('장 시간 제한 OFF · 실제 거래/체결 기록이 남는다',
      !!(r && r.trades > 0), `체결 기록 ${r && r.trades}건 · 예수금 ${r && r.cash}`);
    ok('① 앱 실행 중 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  /* ── ② 장 시간 제한 ON — 휴장이면 지금처럼 막히는 것이 정상 ──────────── */
  {
    const { pg } = await boot(br, { realHours: true });
    const r = await pg.evaluate(() => window.__diag.usOrderTest({ code: 'NVDA', side: 'buy', qty: 0.01, pay: 'krw' }));
    const sess = await pg.evaluate(() => window.__diag.usSessionInfo());
    const closed = sess && sess.phase === 'closed';
    ok('장 시간 제한 ON · 휴장에는 막힌다(설정이 살아 있다)',
      !closed || !!(r && r.ok === false && /휴장/.test(r.reason || '')),
      `세션 ${sess && sess.phase} · 주문 ${r && (r.ok ? '통과' : r.reason)}`);
    await pg.close();
  }

  /* ── ③ 해외주식 상세 진입 → 기기 뒤로 가기 → 목록으로 복귀 ─────────────── */
  {
    const { pg, errs } = await boot(br, { realHours: false });
    /* 하단 탭 '해외주식' (data-bv=ustrade) → 종목 없음 → 목록으로 자동 전환되는 경로 */
    await pg.click('#tabbar button[data-bv="ustrade"]');
    await pg.waitForTimeout(700);
    let s1 = await pg.evaluate(() => window.__diag.nav());
    /* 목록에서 종목 줄 → 미리보기 패널 → 상세 보기 */
    await clickThemeRow(pg);
    await pg.waitForTimeout(600);
    await pg.click('[data-usside-detail]');
    await pg.waitForTimeout(700);
    const s2 = await pg.evaluate(() => window.__diag.nav());
    await pg.goBack();
    await pg.waitForTimeout(700);
    const s3 = await pg.evaluate(() => window.__diag.nav());
    ok('해외 상세 → 뒤로 가기 → 해외 목록으로 복귀',
      s2.view === 'ustrade' && s3.view === 'us',
      `탭진입 ${s1.view} → 상세 ${s2.view} → 뒤로 ${s3.view}`);
    /* 목록에서 한 번 더 뒤로 → 상세로 되돌아가면 안 되고 홈이어야 한다 */
    await pg.goBack();
    await pg.waitForTimeout(700);
    const s4 = await pg.evaluate(() => window.__diag.nav());
    ok('해외 목록 → 뒤로 가기 → 상세로 되돌아가지 않고 이전 화면(홈)',
      s4.view === 'home',
      `뒤로 ${s4.view} · 스택 ${JSON.stringify(s4.stack)}`);
    ok('③ 앱 실행 중 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  /* ── ④ 목록에서 종목 줄을 바로 눌러 들어간 경우도 뒤로 가기 복귀 ────────── */
  {
    const { pg } = await boot(br, { realHours: false });
    await pg.evaluate(() => window.__diag.showView('us'));
    await pg.waitForTimeout(600);
    await clickThemeRow(pg);
    await pg.waitForTimeout(500);
    await pg.click('[data-usside-detail]');
    await pg.waitForTimeout(600);
    const a = await pg.evaluate(() => window.__diag.nav());
    await pg.goBack();
    await pg.waitForTimeout(600);
    const b = await pg.evaluate(() => window.__diag.nav());
    ok('목록 → 상세 → 뒤로 가기 → 목록',
      a.view === 'ustrade' && b.view === 'us', `${a.view} → ${b.view}`);
    await pg.close();
  }

  await br.close();
  srv.close();
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) { failed.forEach(f => console.log(' - ' + f.name)); process.exitCode = 1; }
};

main().catch(e => { console.error(e); process.exit(2); });
