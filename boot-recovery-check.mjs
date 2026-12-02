#!/usr/bin/env node
/* Offline regression tests for the boot (입장 화면) path. Run: node boot-recovery-check.mjs
   ────────────────────────────────────────────────────────────────────────────────
   [v17.8.53] 실기 사진의 두 증상을 한 번에 재현하던 구조를 다시 만들지 않는다.
     · '실행 환경을 확인하는 중 8%'  → 진행 막대의 다음 단계는 app.js 의 step(2) 뿐
     · 'v—'                        → 버전 배지는 app.js 의 ver() 뿐
   그래서 app.js 를 받지 못하면 화면이 그 자리에서 굳었다. 아래는 그 의존을
   없앤 장치들이 실제로 파일 안에 있는지, 그리고 두 번들이 함께 돌지 않는지
   확인한다. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const pass = (label) => console.log('PASS  ' + label);

const html = read('index.html'), app = read('app.js'), sw = read('sw.js');
const worker = read('_worker.js'), versionInfo = read('version-info.js');
const css = read('app.css');

/* ── 1. 버전 표기가 'v—' 로 남지 않는다 ─────────────────────────────────── */
assert.match(html, /id="bgVerBadge">v—</, 'badge starts empty in markup (fallback only)');
assert.match(html, /getElementById\('bgVerBadge'\)\.textContent = 'v17\.8\.54'/, 'HTML paints the version immediately');
const vHtml = (html.match(/bgVerBadge'\)\.textContent = 'v([\d.]+)'/) || [])[1];
const vWorker = (worker.match(/var APP_VER\s*=\s*["']([^"']+)/) || [])[1];
const vInfo = (versionInfo.match(/version:\s*['"]([^'"]+)/) || [])[1];
assert.equal(vHtml, vWorker, 'index.html badge version equals worker APP_VER');
assert.equal(vWorker, vInfo, 'worker APP_VER equals version-info version');
pass('version badge is HTML-painted and all three version sources agree');

/* ── 2. 진행 막대가 한 가닥(rAF)에만 매달리지 않는다 ─────────────────────── */
assert.match(html, /var watchdog = setInterval\(function\(\)\{/, 'a timer-based watchdog exists besides requestAnimationFrame');
assert.match(html, /if\(el > 9000 && tries === 0\) loadApp\(\);/, 'watchdog retries the app bundle when the <head> tag never answered');
assert.match(html, /if\(el > 16000\) showFix\('앱 코드를 불러오지 못했습니다'\);/, 'watchdog surfaces a visible failure instead of freezing');
assert.match(html, /!doneReq && !holdOpen && el > HARD/, 'gate never covers the screen forever once the app started');
/* 예전의 15초 '그냥 걷기'는 다시 들어오면 안 된다 */
assert.doesNotMatch(html, /stepIdx = STEPS\.length-1; target = 100; doneReq = true;\s*\n\s*try\{ msg\.textContent = '연결이 느려요/,
  'the old silent 15s escape is gone');
pass('boot watchdog, retry and visible failure path are wired');

/* ── 3. 앱 번들을 다시 받을 수 있다 ──────────────────────────────────────── */
assert.match(html, /function appUrl\(n\)\{/, 'app bundle URL builder exists');
assert.match(html, /import\(u\)\.then/, 'app bundle is dynamically importable for retry');
assert.match(html, /'\/app\.js\?v=' \+ APP_JS_KEY \+ \(n > 1 \? '&r=' \+ n : ''\)/, 'retries use a new URL so a failed module is not reused');
assert.match(html, />다시 시도</, 'retry button is in the gate markup');
assert.match(html, />캐시 정리 후 다시 시작</, 'service-worker/cache repair button is in the gate markup');
assert.match(html, /navigator\.serviceWorker\.getRegistrations\(\)/, 'repair unregisters service workers');
assert.match(html, /caches\.keys\(\)/, 'repair clears Cache Storage');
pass('retry, cache-busted reload and SW/cache repair are present');

/* ── 4. 앱 코드가 먼저 요청되고, 두 벌이 함께 돌지 않는다 ───────────────── */
const headEnd = html.indexOf('</head>');
const scriptAt = html.indexOf('src="/app.js?v=715"');
assert.ok(scriptAt > 0 && scriptAt < headEnd, 'app bundle is requested from <head> (earlier than the end of the document)');
assert.equal((html.match(/src="\/app\.js\?v=715"/g) || []).length, 1, 'exactly one static module tag (no double download)');
assert.match(html, /var APP_JS_KEY = '715';/, 'retry key matches the static tag');
assert.match(app, /if\(window\.__APP_RUNNING\)\{ throw new Error\('LIVE증권 already booting'\); \}/, 'a second copy of the bundle aborts instead of double-binding');
assert.match(app, /if\(window\.__boot && window\.__boot\.started\) window\.__boot\.started\(\);/, 'bundle announces itself as soon as its body runs');
assert.match(html, /started: function\(\)\{ started = true;/, '__boot.started() clears the watchdog state');
pass('early request, retry key, and duplicate-boot guard');

/* ── 5. 실패는 조용히 지나가지 않는다(서비스 워커) ───────────────────────── */
assert.match(sw, /status: 504, statusText: 'upstream-failed'/, 'service worker returns an explicit 504 instead of a bare network error');
assert.match(sw, /SW_VER = 'v10\.55'/, 'service worker release key bumped');
pass('service worker failure is explicit');

/* ── 6. 새로 넣은 스타일이 앱 스타일과 부딪히지 않는다 ───────────────────── */
for (const cls of ['bg-fix', 'bg-fixbtn', 'bg-fixt']) {
  assert.ok(css.indexOf('.' + cls) < 0, `app.css does not redefine .${cls}`);
}
assert.match(html, /\.bg-fix\.on\{display:flex\}/, 'failure panel styles live in the inline boot stylesheet');
pass('boot failure panel is self-contained');

console.log('\nAll boot-recovery checks passed.');
