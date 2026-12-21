/* ══════════════════════════════════════════════════════════════════════════════
   v17859-ui-test.mjs — v17.8.59 화면 검증 (실제 앱 · 모바일 뷰포트 · 고정 시각)
   ────────────────────────────────────────────────────────────────────────────
   ① 신규 상장주 +150% — 실제 주문 버튼 경로로 주문이 막히지 않는다
      · 상한가 잠금 오인 없음 · 확대 제한폭 안내 · 400% 밖은 거부
   ② 미국주식 23시간 50분 세션 — ATS/휴장 10분 판정 · 새 시간표·유효시간·예약주문 안내
   ③ 휴장 10분(09:50~10:00) [매수] 클릭 → 예약주문 안내 팝업([아니요]/[네, 등록합니다.])
      → 예약 매수주문 모달(1회/기간 · ATS/장개시/… · 계좌·종목·가격구분·수량·단가)
      → 확인 → 예약 등록 → 발주 시각 도래 시 미체결 주문으로 자동 발주
   ④ 해외주식 계좌 비밀번호 — 국내와 같은 키패드 모달(#pwGate) · 해외 전용 입력칸 없음
      · 틀린 비밀번호 안내 · 맞으면 주문 체결
   ⑤ 해외주식 폴링 주기(usQuoteIv) — 거래 중 4초 · 휴장/휴장 10분 60초

   실행: node tests/v17859-ui-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8486;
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

function legacyHash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return 'h' + (h >>> 0).toString(16); }
const PW = '1234';

const USER = {
  cash: 5000000, usdCash: 50000, usdSettling: [], watchlist: ['005930'],
  acctType: 'general', acctActive: 'a1',
  acctList: [{ id: 'a1', type: 'general', name: '종합', pw: legacyHash(PW) }],
  acctBooks: { a1: { cash: 5000000, usdCash: 50000, usdSettling: [], holdings: [], tradeLog: [] } },
  holdings: [], tradeLog: [], bookOrders: [], usReserves: [], sendLog: [],
};

const results = [];
const ok = (name, pass, detail) => {
  results.push({ name, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

async function boot(br, opts = {}) {
  const iso = opts.iso || '2026-12-22T10:30:00+09:00';
  const pg = await br.newPage({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });
  const errs = [];
  pg.on('pageerror', e => errs.push(String(e && e.message || e)));
  await pg.clock.install({ time: new Date(iso) });
  await pg.clock.setFixedTime(new Date(iso));
  await pg.route('**/*', r => {
    const u = r.request().url();
    if (/\/api\//.test(u)) return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"items":[],"datas":[]}' });
    return r.continue();
  });
  await pg.addInitScript((arg) => {
    localStorage.setItem('session', JSON.stringify('tester'));
    localStorage.setItem('accounts', JSON.stringify({ tester: { pass: 'x', name: '테스터' } }));
    localStorage.setItem('user:tester', JSON.stringify(arg.user));
    localStorage.setItem('settings', JSON.stringify({ orderPass: arg.orderPass, realHours: true }));
    localStorage.setItem('usFxLast', JSON.stringify({ v: 1327, at: Date.now() }));
    localStorage.setItem('onboarded', '1');
    setInterval(() => {
      document.querySelectorAll('#permGate,.upd-overlay,#updBanner').forEach(o => o.remove());
    }, 250);
  }, { user: USER, orderPass: opts.orderPass !== false });
  await pg.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load' });
  await pg.waitForFunction(() => !!(window.__diag && window.__diag.state), null, { timeout: 30000 });
  await pg.waitForTimeout(700);
  await pg.evaluate(() => {
    document.querySelectorAll('.upd-overlay,#updBanner,.notice,#pushAsk,#permGate,#obOv').forEach(o => o.remove());
    document.querySelectorAll('#bootGate').forEach(o => o.remove());
    document.body.classList.remove('locked', 'booting', 'needs-auth');
  });
  return { pg, errs };
}

async function openUsBuy(pg, code = 'AAPL', px = 150.25) {
  await pg.evaluate((c) => window.__diag.openUS(c), code);
  await pg.waitForTimeout(500);
  await pg.evaluate(([c, p]) => window.__diag.usQTest(c, { price: p, prev: 150, ext: null }), [code, px]);
  await pg.evaluate(() => { const b = document.getElementById('usCtaBuy'); if (b) b.click(); });
  await pg.waitForTimeout(400);
}

const main = async () => {
  const { chromium } = await import('playwright');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const br = await chromium.launch();

  /* ══ ① 신규 상장 확대 제한폭 — 실제 주문 버튼 경로 ═══════════════════════ */
  {
    /* 화요일 10:30 KST — 국내 정규장(09:00~15:20) · 미국 ATS(10:00~11:00) */
    const { pg, errs } = await boot(br, { iso: '2026-12-22T10:30:00+09:00', orderPass: false });
    const ses = await pg.evaluate(() => window.__diag.usSessionInfo());
    ok('미국 세션 — 화요일 10:30 KST 는 ATS (대체거래소)', ses.phase === 'ats' && /ATS/.test(ses.label), `${ses.phase} · ${ses.label}`);
    ok('해외 폴링 주기 — 거래 중(Ats) 4초', (await pg.evaluate(() => window.__diag.usQuoteIv())) === 4000);

    /* 신규 상장 +150% 상황: 기준가(공모가) 10,000 → 현재가 25,000 */
    const lk = await pg.evaluate(() => {
      window.__diag.quoteTest('005930', { price: 25000, prevClose: 10000, open: 20000, high: 26000, low: 19000, uniPx: null, nxtPx: null, market: '코스피' });
      return { l1: window.__diag.lockOf('005930', 25000), l2: window.__diag.lockOf('005930', 40000), l3: window.__diag.lockOf('005930', 6000) };
    });
    ok('신규 상장 +150%(25,000) — 상한가 잠금으로 오인하지 않는다',
      lk.l1 && lk.l1.locked === false && lk.l1.at == null && lk.l1.band && lk.l1.band.expanded === true,
      `at=${lk.l1 && lk.l1.at} locked=${lk.l1 && lk.l1.locked} up=${lk.l1 && lk.l1.up} down=${lk.l1 && lk.l1.down}`);
    ok('신규 상장 확대 상한가(40,000 = 공모가×4)에서는 매수 잠금',
      lk.l2 && lk.l2.at === 'up' && lk.l2.locked === true, `at=${lk.l2 && lk.l2.at} locked=${lk.l2 && lk.l2.locked}`);
    ok('신규 상장 확대 하한가(6,000 = 공모가×0.6)에서는 하한가 판정',
      lk.l3 && lk.l3.at === 'down', `at=${lk.l3 && lk.l3.at} down=${lk.l3 && lk.l3.down}`);

    /* 실제 주문 버튼 경로 — 25,000 매수 1주 */
    const r1 = await pg.evaluate(async () => {
      window.__diag.openTrade('005930');
      await new Promise(r => setTimeout(r, 300));
      const d = document.getElementById('dBuyEntry'); if (d) d.click();
      await new Promise(r => setTimeout(r, 300));
      const px = document.getElementById('pxInput'), qty = document.getElementById('qtyInput');
      if (px) { px.value = '25,000'; px.dispatchEvent(new Event('input', { bubbles: true })); }
      if (qty) { qty.value = '1'; qty.dispatchEvent(new Event('input', { bubbles: true })); }
      const lockHtml = (document.getElementById('orderLimitLock') || {}).textContent || '';
      const before = window.__diag.snapshot();
      const btn = document.getElementById('submitBtn'); if (btn) btn.click();
      await new Promise(r => setTimeout(r, 350));
      const toasts = [...document.querySelectorAll('#toastWrap .toast')].map(x => x.textContent.replace(/\s+/g, ' '));
      const after = window.__diag.snapshot();
      return { lockHtml: lockHtml.replace(/\s+/g, ' ').trim(), toasts, before, after };
    });
    const bandToast = r1.toasts.some(t => /가격제한폭 밖/.test(t));
    ok('신규 상장 +150% · 실제 주문 버튼으로 매수 25,000 → 차단되지 않고 체결/접수된다',
      !bandToast && (r1.after.tr > r1.before.tr || r1.after.books2 > r1.before.books2),
      `체결 ${r1.after.tr - r1.before.tr}건 · 미체결 ${r1.after.books2 - r1.before.books2}건 · 토스트 ${r1.toasts.slice(-1)[0] || '-'}`);
    ok('주문 화면에 신규 상장일 확대 제한폭 안내(60%~400%) 표시',
      /신규 상장일 확대 제한폭/.test(r1.lockHtml) && /60%\s*~\s*400%/.test(r1.lockHtml), r1.lockHtml.slice(0, 90));

    /* 400% 밖(45,000) — 거부 + 확대 제한폭 문구 */
    const r2 = await pg.evaluate(async () => {
      window.__diag.clearOrders();
      await new Promise(r => setTimeout(r, 150));
      const px = document.getElementById('pxInput'), qty = document.getElementById('qtyInput');
      if (px) { px.value = '45,000'; px.dispatchEvent(new Event('input', { bubbles: true })); }
      if (qty) { qty.value = '1'; qty.dispatchEvent(new Event('input', { bubbles: true })); }
      const btn = document.getElementById('submitBtn'); if (btn) btn.click();
      await new Promise(r => setTimeout(r, 300));
      const toasts = [...document.querySelectorAll('#toastWrap .toast')].map(x => x.textContent.replace(/\s+/g, ' '));
      return { toasts, after: window.__diag.snapshot() };
    });
    ok('확대 제한폭 밖(45,000 > 40,000) → 주문 거부 + 확대 제한폭 안내',
      r2.toasts.some(t => /가격제한폭 밖의 주문가격/.test(t) && /신규 상장일 확대 제한폭/.test(t)) && r2.after.books2 === 0,
      (r2.toasts.slice(-1)[0] || '').slice(0, 100));

    /* 일반 종목(±30%)은 그대로 — 기준가 10,000 · 현재 13,000(상한가) → 잠금 */
    const norm = await pg.evaluate(() => {
      window.__diag.quoteTest('005930', { price: 13000, prevClose: 10000, open: 10000, high: 13000, low: 10000, uniPx: null, nxtPx: null, market: '코스피' });
      return window.__diag.lockOf('005930', 13000);
    });
    ok('일반 종목 +30% 상한가(13,000) — 기존대로 매수 잠금 유지',
      norm && norm.at === 'up' && norm.locked === true && norm.band && norm.band.expanded === false,
      `at=${norm && norm.at} locked=${norm && norm.locked} expanded=${norm.band && norm.band.expanded}`);

    /* 폴링 주기 — 거래 중 외 세션/휴장 */
    const ivs = [];
    for (const [iso, exp] of [['2026-12-22T18:30:00+09:00', 4000], ['2026-12-22T23:40:00+09:00', 4000],
      ['2026-12-23T06:30:00+09:00', 4000], ['2026-12-23T09:55:00+09:00', 60000], ['2026-12-26T12:00:00+09:00', 60000]]) {
      await pg.clock.setFixedTime(new Date(iso));
      const iv = await pg.evaluate(() => window.__diag.usQuoteIv());
      const ph = await pg.evaluate(() => window.__diag.usSessionInfo().phase);
      ivs.push({ iso, iv, ph, exp });
    }
    ok('해외 폴링 주기 — 프리·정규·애프터 4초 · 휴장 10분/주말 60초',
      ivs.every(x => x.iv === x.exp), ivs.map(x => `${x.ph}:${x.iv}`).join(' '));
    ok('① 화면 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  /* ══ ② ③ 휴장 10분 — 예약주문 팝업 → 예약 모달 → 등록 → 자동 발주 ══════════ */
  {
    /* 수요일 09:55 KST — 미국 휴장 10분(09:50~10:00) · 오늘 10:00 이 ATS 개장 */
    const { pg, errs } = await boot(br, { iso: '2026-12-23T09:55:00+09:00', orderPass: true });
    const ses = await pg.evaluate(() => window.__diag.usSessionInfo());
    ok('미국 세션 — 09:55 KST 는 휴장 10분 · ATS 예약주문', ses.phase === 'break' && /휴장 10분/.test(ses.label), `${ses.phase} · ${ses.label}`);
    await openUsBuy(pg, 'AAPL', 150.25);
    const ban = await pg.evaluate(() => (document.querySelector('#usOrderBody .us-break') || {}).textContent || '');
    ok('주문 화면에 휴장 10분 안내 배너', /휴장 10분/.test(ban) && /09:50 ~ 10:00/.test(ban), ban.replace(/\s+/g, ' ').slice(0, 70));

    /* [매수] 클릭 → 팝업 */
    await pg.click('#usSubmit');
    await pg.waitForTimeout(300);
    const pop = await pg.evaluate(() => {
      const ov = document.getElementById('askOv');
      const g = (id) => (document.getElementById(id) || {}).textContent || '';
      return { hidden: ov ? ov.hidden : true, title: g('askTitle'), desc: g('askDesc'), ok: g('askOk'), cancel: g('askCancel') };
    });
    ok('휴장 10분 [매수] 클릭 → 팝업 "장 운영시간이 아닙니다. / 예약 주문으로 등록하시겠습니까?"',
      pop.hidden === false && pop.title === '장 운영시간이 아닙니다.' && pop.desc === '예약 주문으로 등록하시겠습니까?',
      `${pop.title} ${pop.desc}`);
    ok('팝업 버튼 — [아니요] / [네, 등록합니다.]',
      pop.cancel === '아니요' && pop.ok === '네, 등록합니다.', `${pop.cancel} / ${pop.ok}`);
    ok('팝업만 뜨고 비밀번호 키패드는 열리지 않는다', (await pg.evaluate(() => document.getElementById('pwGate').hidden)) === true);
    await pg.click('#askCancel');
    await pg.waitForTimeout(200);
    ok('[아니요] → 예약 모달 없음 · 예약 0건',
      (await pg.evaluate(() => !document.getElementById('usResvOv') || document.getElementById('usResvOv').hidden)) && (await pg.evaluate(() => window.__diag.state().reserves)) === 0);

    /* 다시 [매수] → [네, 등록합니다.] → 예약 모달 */
    await pg.click('#usSubmit');
    await pg.waitForTimeout(250);
    await pg.click('#askOk');
    await pg.waitForTimeout(350);
    const mod = await pg.evaluate(() => {
      const ov = document.getElementById('usResvOv');
      const t = (ov ? ov.textContent : '').replace(/\s+/g, ' ').trim();
      return {
        shown: !!ov && ov.hidden === false,
        title: (document.getElementById('usResvTitle') || {}).textContent || '',
        tabs: [...ov.querySelectorAll('[data-usresv-mode]')].map(b => b.textContent.trim()),
        whens: [...ov.querySelectorAll('input[name="usResvWhen"]')].map(i => i.value + (i.checked ? '*' : '')),
        rows: [...ov.querySelectorAll('.us-resv-row')].map(r => r.textContent.replace(/\s+/g, ' ').trim()),
        btns: [...ov.querySelectorAll('.us-resv-btns button')].map(b => b.textContent.trim()),
        txt: t,
      };
    });
    ok('예약 모달 — "예약 매수주문" · 탭 [1회 예약주문 | 기간 예약주문]',
      mod.shown && mod.title === '예약 매수주문' && mod.tabs.join('|') === '1회 예약주문|기간 예약주문', `${mod.title} · ${mod.tabs.join(' / ')}`);
    ok('주문유형 — ATS(기본) · 장개시 · 장개시 30분 후 · 장마감 30분 전',
      mod.whens.join(',') === 'ats*,open,open30,close30', mod.whens.join(' '));
    ok('항목 — 계좌번호 · 종목번호 · 가격구분(보통지정가) · 주문수량 · 단가',
      /계좌번호/.test(mod.txt) && /종목번호/.test(mod.txt) && /가격구분\s*보통지정가/.test(mod.txt) && /주문수량/.test(mod.txt) && /단가/.test(mod.txt) && /나스닥\s*AAPL/.test(mod.txt),
      mod.rows.slice(0, 4).join(' / ').slice(0, 120));
    ok('버튼 — [취소] / [확인]', mod.btns.join('/') === '취소/확인', mod.btns.join('/'));

    /* 기간 예약주문 탭 → 기간 입력칸 표시 */
    const per = await pg.evaluate(() => {
      document.querySelector('[data-usresv-mode="period"]').click();
      const vis = !document.getElementById('usResvUntilRow').hidden;
      document.querySelector('[data-usresv-mode="once"]').click();
      return { vis, back: document.getElementById('usResvUntilRow').hidden === true };
    });
    ok('기간 예약주문 탭 — 기간 입력칸 표시/숨김', per.vis && per.back);

    /* 단가 140 · 장개시 선택 · 확인 */
    await pg.evaluate(() => {
      const px = document.getElementById('usResvPx'); px.value = '140'; px.dispatchEvent(new Event('input', { bubbles: true }));
      const open = document.querySelector('input[name="usResvWhen"][value="open"]'); open.checked = true; open.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pg.click('#usResvOk');
    await pg.waitForTimeout(350);
    const dg = await pg.evaluate(() => window.__diag.usResvDiag());
    const boxTxt = await pg.evaluate(() => ((document.querySelector('.us-resv-box') || {}).textContent || '').replace(/\s+/g, ' ').trim());
    ok('예약 등록 — 장개시(정규장 23:30) 예약 1건 · 화면에 예약주문 표시',
      dg.list.length === 1 && dg.list[0].when === 'open' && dg.list[0].price === 140 &&
      dg.list[0].fireAt === Date.parse('2026-12-23T23:30:00+09:00') && /장개시/.test(boxTxt),
      `예약 ${dg.list.length}건 · ${boxTxt.slice(0, 80)}`);

    /* 발주 시각 도래 → 자동 발주(미체결 주문으로 이동) */
    const tick = await pg.evaluate((t) => {
      const r = window.__diag.usResvTick(t);
      return { r, st: window.__diag.state(), books: window.__diag.snapshot().books2, resv: window.__diag.usResvDiag().list.length };
    }, Date.parse('2026-12-23T23:30:05+09:00'));
    ok('발주 시각 도래 — 예약주문이 자동으로 미체결 매수 주문(140)으로 접수',
      tick.books === 1 && tick.resv === 0, `미체결 ${tick.books}건 · 남은 예약 ${tick.resv}건 · tick=${JSON.stringify(tick.r)}`);
    ok('② ③ 화면 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  /* ══ ④ 해외주식 계좌 비밀번호 — 국내와 같은 키패드 모달 ══════════════════ */
  {
    /* 화요일 23:40 KST — 미국 정규장 */
    const { pg, errs } = await boot(br, { iso: '2026-12-22T23:40:00+09:00', orderPass: true });
    await openUsBuy(pg, 'AAPL', 150.25);
    const noInline = await pg.evaluate(() => document.getElementById('usPassIn') === null && document.getElementById('usPassWrap') === null);
    ok('해외 주문 화면에 별도 인라인 비밀번호 입력칸이 없다', noInline);
    await pg.click('#usSubmit');
    await pg.waitForTimeout(300);
    const pw0 = await pg.evaluate(() => ({ hidden: document.getElementById('pwGate').hidden, title: document.getElementById('pwTitle').textContent }));
    ok('해외 [매수 주문] → 국내와 같은 4자리 키패드 모달(#pwGate)',
      pw0.hidden === false && pw0.title === '매수 · 계좌 비밀번호', `${pw0.title}`);

    /* 틀린 비밀번호 9999 → 안내 메시지 */
    for (const d of ['9', '9', '9', '9']) await pg.click(`#keypad button:text-is("${d}")`);
    await pg.waitForTimeout(400);
    const bad = await pg.evaluate(() => ({ msg: document.getElementById('pwMsg').textContent, open: !document.getElementById('pwGate').hidden, orders: window.__diag.state().view }));
    ok('틀린 비밀번호 — 국내와 같은 오류 안내 · 모달 유지', /비밀번호가 올바르지 않습니다/.test(bad.msg) && bad.open, bad.msg.slice(0, 50));

    /* 맞는 비밀번호 1234 → 주문 진행·체결 */
    const before = await pg.evaluate(() => window.__diag.snapshot());
    for (const d of ['1', '2', '3', '4']) await pg.click(`#keypad button:text-is("${d}")`);
    await pg.waitForTimeout(700);
    const after = await pg.evaluate(() => ({ s: window.__diag.snapshot(), open: !document.getElementById('pwGate').hidden }));
    ok('맞는 비밀번호 — 모달 닫힘 · 해외 매수 주문이 체결된다',
      after.open === false && after.s.tr > before.tr, `체결 +${after.s.tr - before.tr}건 · 미체결 ${after.s.books2}`);
    ok('④ 화면 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  /* ══ ⑤ 해외 05 장 시간 탭 · 해외 라운지 히어로 — 새 시간표 문구 ═════════════ */
  {
    const { pg, errs } = await boot(br, { iso: '2026-12-22T17:30:00+09:00', orderPass: false });
    await pg.evaluate(() => window.__diag.openUS('AAPL'));
    await pg.waitForTimeout(500);
    await pg.evaluate(() => { document.querySelector('#usOrderTabs [data-us-order-tab="guide"]').click(); });
    await pg.waitForTimeout(300);
    const g = await pg.evaluate(() => (document.getElementById('usOrderBody') || {}).textContent.replace(/\s+/g, ' '));
    const need = ['하루 23시간 50분', 'ATS (대체거래소)', '10:00 ~ 11:00', '데이마켓 (정규)', '11:00 ~ 18:00', '(45분 연장)',
      '프리마켓', '18:00 ~ 23:30', '정규장', '23:30 ~ 06:00', '애프터마켓', '06:00 ~ 09:50', '(20분 연장)',
      '휴장 10분 · ATS 예약주문', '09:50 ~ 10:00', '다음날 오전 09:50까지 주문이 자동유지',
      '다시 주문할 필요가 없습니다', '10:00 정각에 자동으로 주문이 접수', 'ATS 예약주문 방법',
      '장 운영시간이 아닙니다. 예약 주문으로 등록하시겠습니까?', '네, 등록합니다.', '예약 매수주문 화면으로 이동', '원하는 주문유형 선택 후 [확인]', '주문유형별 발주 시점',
      '10:00에 바로 주문 발주', '정규장(23:30)에 주문 발주', '실시간 시세 24시간 확인 가능', 'Blueocean, Moon, Bruce'];
    const miss = need.filter(x => !g.includes(x));
    ok('해외 05 장 시간 탭 — 23시간 50분 시간표·유효시간·예약주문 안내 전부 반영', miss.length === 0,
      miss.length ? '누락: ' + miss.join(' / ') : `${need.length}개 문구 확인`);

    await pg.evaluate(() => window.__diag.showView('us'));
    await pg.waitForTimeout(500);
    const hero = await pg.evaluate(() => {
      const h = document.getElementById('usHero');
      return { txt: (h ? h.textContent : '').replace(/\s+/g, ' '), segs: [...(h ? h.querySelectorAll('.uz-seg') : [])].map(s => s.className.replace('uz-seg ', '').replace(' now', '*')) };
    });
    ok('해외 라운지 히어로 — 24시간 트랙(Ats·데이·프리·정규·애프터·휴장 10분)과 데이마켓 표시(17:30 KST)',
      /미국 증시 데이마켓/.test(hero.txt) && /LIVE 4초/.test(hero.txt) && hero.segs.some(s => /day\*/.test(s)) && hero.segs.some(s => /break/.test(s)),
      `${hero.txt.slice(0, 60)} · seg ${hero.segs.join(' ')}`);
    ok('⑤ 화면 예외 없음', errs.length === 0, errs.slice(0, 2).join(' | '));
    await pg.close();
  }

  await br.close();
  srv.close();
  const failed = results.filter(r => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} 통과`);
  if (failed.length) { failed.forEach(f => console.log(' - ' + f.name)); process.exitCode = 1; }
};

main().catch(e => { console.error(e); process.exit(2); });
