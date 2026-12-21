import fs from 'node:fs';
import path from 'node:path';
const OUT = '/workspace/screenshots/live-stock-v17.8.59';
fs.mkdirSync(OUT, { recursive: true });
const LIVE = 'https://live-stock.jinnytcrew.workers.dev/?v=17859';
const qa = { id: 'qav5859u1', pw: 'Qa17859!live' };

const { chromium } = await import('playwright');
const br = await chromium.launch();
const ctx = await br.newContext({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });
const pg = await ctx.newPage();
const errs = [];
pg.on('pageerror', e => errs.push(String(e && e.message || e)));
await pg.addInitScript(() => {
  try { localStorage.setItem('onboarded', '1'); } catch (e) {}
});
let shot = 0;
const snap = async (name) => {
  shot++;
  const f = path.join(OUT, `${String(shot).padStart(2, '0')}-${name}.png`);
  await pg.screenshot({ path: f });
  console.log('SHOT', f);
  return f;
};
const clean = async () => {
  await pg.evaluate(() => {
    document.querySelectorAll('.upd-overlay,#updBanner,#permGate,#obOv,#pushAsk,.notice').forEach(o => o.remove());
    const bg = document.getElementById('bootGate'); if (bg) bg.remove();
    document.body.classList.remove('locked', 'booting', 'needs-auth');
  });
};

await pg.goto(LIVE, { waitUntil: 'load' });
await pg.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 45000 });
await pg.waitForTimeout(1200);
await clean();
await pg.waitForTimeout(300);
const ver = await pg.evaluate(() => ({
  badge: (document.getElementById('bgVerBadge') || {}).textContent || '',
  diag: window.__diag.state(),
  auth: !document.getElementById('authGate') || document.getElementById('authGate').hidden,
}));
console.log('BOOT', JSON.stringify(ver));

/* 로그인 */
const logged = await pg.evaluate(() => !!(document.getElementById('authGate') && !document.getElementById('authGate').hidden));
if (!logged) {
  await snap('live-home');
} else {
  await snap('live-login');
  await pg.fill('#liId', qa.id);
  await pg.fill('#liPw', qa.pw);
  await pg.click('#doLogin');
  await pg.waitForFunction(() => {
    const g = document.getElementById('authGate');
    return !g || g.hidden || document.body.classList.contains('authed');
  }, null, { timeout: 20000 }).catch(() => {});
}
await pg.waitForTimeout(1500);
await clean();
await pg.waitForTimeout(400);
console.log('AFTER-LOGIN', JSON.stringify(await pg.evaluate(() => ({ v: window.__diag.state().view, hasUser: !!(document.getElementById('authGate') && document.getElementById('authGate').hidden) }))));
await snap('live-home-v17859');

/* 해외 라운지 */
await pg.evaluate(() => window.__diag.showView('us'));
await pg.waitForTimeout(1500);
await clean();
const heroTxt = await pg.evaluate(() => ((document.getElementById('usHero') || {}).textContent || '').replace(/\s+/g, ' ').slice(0, 120));
console.log('HERO', heroTxt);
await snap('live-us-lounge');

/* 해외 종목 상세 — AAPL → 매수 주문 화면 */
await pg.evaluate(() => window.__diag.openUS('AAPL'));
await pg.waitForTimeout(1200);
await clean();
await pg.evaluate(() => { const b = document.getElementById('usCtaBuy'); if (b) b.click(); });
await pg.waitForTimeout(600);

/* 05 장 시간 탭 */
await pg.evaluate(() => { const b = document.querySelector('#usOrderTabs [data-us-order-tab="guide"]'); if (b) b.click(); });
await pg.waitForTimeout(400);
const guide = await pg.evaluate(() => ((document.getElementById('usOrderBody') || {}).textContent || '').replace(/\s+/g, ' ').slice(0, 260));
console.log('GUIDE', guide);
await pg.evaluate(() => { const el = document.getElementById('usOrder'); if (el) el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -60); });
await pg.waitForTimeout(200);
await snap('live-us-guide-23h50');

/* 휴장 10분 고정 시각 — 팝업 → 예약 모달 */
await pg.clock.install({ time: new Date('2026-12-23T09:55:00+09:00') });
await pg.clock.setFixedTime(new Date('2026-12-23T09:55:00+09:00'));
await pg.evaluate(() => { document.querySelector('#usOrderTabs [data-us-order-tab="buy"]').click(); });
await pg.waitForTimeout(500);
await clean();
const ses = await pg.evaluate(() => window.__diag.usSessionInfo());
console.log('SES-BREAK', JSON.stringify({ phase: ses.phase, label: ses.label }));
await snap('live-us-break-banner');
await pg.evaluate(() => document.getElementById('usSubmit').click());
await pg.waitForTimeout(500);
const pop = await pg.evaluate(() => ({
  title: (document.getElementById('askTitle') || {}).textContent, desc: (document.getElementById('askDesc') || {}).textContent,
  ok: (document.getElementById('askOk') || {}).textContent, cancel: (document.getElementById('askCancel') || {}).textContent,
  shown: !!(document.getElementById('askOv') && !document.getElementById('askOv').hidden),
}));
console.log('POP', JSON.stringify(pop));
await snap('live-us-break-popup');
await pg.click('#askOk');
await pg.waitForTimeout(600);
await snap('live-us-reserve-modal');
const modal = await pg.evaluate(() => (document.getElementById('usResvOv') || {}).textContent.replace(/\s+/g, ' ').slice(0, 200));
console.log('MODAL', modal);
await pg.click('#usResvCancel');
await pg.waitForTimeout(300);

/* 정규장 시각 — 해외 계좌 비밀번호 키패드 모달 */
await pg.clock.setFixedTime(new Date('2026-12-22T23:40:00+09:00'));
await pg.evaluate(() => document.getElementById('usSubmit').click());
await pg.waitForTimeout(500);
const pw = await pg.evaluate(() => ({ shown: !!(document.getElementById('pwGate') && !document.getElementById('pwGate').hidden), title: (document.getElementById('pwTitle') || {}).textContent }));
console.log('PW', JSON.stringify(pw));
await snap('live-us-pw-keypad');

/* 국내 신규 상장 확대 제한폭 안내 — 진단용 합성 시세(서버 데이터 아님) */
await pg.evaluate(() => {
  document.getElementById('pwCancel').click();
  window.__diag.showView('home');
});
await pg.clock.setFixedTime(new Date('2026-12-22T10:30:00+09:00'));
await pg.waitForTimeout(300);
await pg.evaluate(() => {
  window.__diag.quoteTest('005930', { price: 25000, prevClose: 10000, open: 20000, high: 26000, low: 19000, uniPx: null, nxtPx: null, market: '코스피' });
  window.__diag.openTrade('005930');
});
await pg.waitForTimeout(600);
await pg.evaluate(() => { const d = document.getElementById('dBuyEntry'); if (d) d.click(); });
await pg.waitForTimeout(600);
await clean();
const lk = await pg.evaluate(() => { const el = document.getElementById('orderLimitLock'); return el ? el.textContent.replace(/\s+/g, ' ').trim() : ''; });
console.log('LOCK', lk);
await pg.evaluate(() => { const el = document.getElementById('orderLimitLock'); if (el) el.scrollIntoView({ block: 'center' }); });
await pg.waitForTimeout(200);
await snap('live-kr-newlisting-expanded-band');

console.log('ERRS', JSON.stringify(errs.slice(0, 5)));
await br.close();
