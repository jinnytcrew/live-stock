/* 라이브 v18.0.0 캡처 — 점검 모드 ON 상태에서 보이는 화면(점검 오버레이·관리자 로그인·부팅) */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
const LIVE = 'https://live-stock.jinnytcrew.workers.dev';
const OUT = '/workspace/screenshots/live-stock-mint-v18';
fs.mkdirSync(OUT, { recursive: true });
const main = async () => {
  const br = await chromium.launch();
  const run = async (tag, vp, theme) => {
    const mobile = vp.width < 600;
    const ctx = await br.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    await ctx.addInitScript((t) => { try { localStorage.setItem('settings', JSON.stringify({ theme: t })); } catch (e) { } }, theme);
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', e => errs.push(String(e.message || e).slice(0, 140)));
    await pg.goto(LIVE + '/', { waitUntil: 'load' });
    await pg.waitForTimeout(3200);
    await pg.screenshot({ path: path.join(OUT, `live-${tag}-maint.png`) });
    // 관리자 로그인 펼치기
    const adm = await pg.$('#mtOvAdmin');
    if (adm) { await adm.click(); await pg.waitForTimeout(500); await pg.screenshot({ path: path.join(OUT, `live-${tag}-admin-login.png`) }); }
    console.log('live shot', tag, 'errs=' + errs.length, errs.slice(0, 2).join(' | '));
    await ctx.close();
  };
  await run('390-light', { width: 390, height: 844 }, 'light');
  await run('390-dark', { width: 390, height: 844 }, 'dark');
  await run('1280-light', { width: 1280, height: 800 }, 'light');
  await br.close();
};
main().catch(e => { console.error(e); process.exit(2); });
