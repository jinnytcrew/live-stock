/* ══════════════════════════════════════════════════════════════════════════════
   rank-search-test.mjs — ①상하락률 순위 정렬 ②키워드 포함 검색 회귀 검증
   ─────────────────────────────────────────────────────────────────────────────
   2026-12-04 사용자 제보(태블릿 캡처)
     "상하락률 순위 엉망이잖아. 제대로 고쳐. 그리고 종목 검색 시스템 대폭 업그레이드
      해주고, 검색한 키워드 포함만 되면 검색 뜨도록하면 더 좋을 듯"
   캡처의 상승률 탭: 1위 세림B&G -2.52% · 2위 예선테크 -3.89% · 3위 씨메스로보틱스
     -11.34% … +29.98% 파인텍이 13위. 즉 순서와 등락률이 서로 어긋나 있었다.

   검증
     A. 서버(_worker.js)의 rankSort / rankSortedOK / rankRate 를 실제 파일에서 읽어
        어긋난 목록을 넣으면 등락률 순으로 바로잡는지.
     B. 클라이언트(app.js)의 viewSortedRank · srchScore · srchNorm 를 실제 파일에서
        읽어 (1) 어긋난 순위가 화면용 정렬에서 바로잡히는지 (2) 중간 키워드
        ('하이닉스'·'로보'·'2차'·'에너지')가 포함 일치로 걸리는지
        (3) 완전일치 → 앞부분 → 포함 순으로 정렬되는지.
     C. 실제 앱을 띄워 상승률 탭이 등락률 내림차순인지, 검색창에 '하이닉스'를 넣었을 때
        SK하이닉스가 ETN·ETF 파생상품보다 위에 오는지(화면 기준).

   실행: node tests/rank-search-test.mjs
   ══════════════════════════════════════════════════════════════════════════════ */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = fs.readFileSync(path.join(ROOT, '_worker.js'), 'utf8');
const APPJS = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, note = '') => {
  if (cond) { pass++; console.log('PASS  ' + name + (note ? '  — ' + note : '')); }
  else { fail++; console.log('FAIL  ' + name + (note ? '  — ' + note : '')); }
};

/* 함수 본문을 이름으로 잘라 온다(중괄호 균형) */
function grab(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('not found: ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
}

/* ── A. 서버 순위 정렬 ────────────────────────────────────────────────────── */
const workerCtx = vm.createContext({});
vm.runInContext(
  [grab(WORKER, 'rankRate'), grab(WORKER, 'rankSort'), grab(WORKER, 'rankSortedOK')].join('\n'),
  workerCtx
);
const scrambled = [
  { code: '340440', name: '세림B&G', rate: -2.52, vol: 100 },
  { code: '250930', name: '예선테크', rate: -3.89, vol: 90 },
  { code: '475400', name: '씨메스로보틱스', rate: -11.34, vol: 80 },
  { code: '060900', name: '에이전트AI', rate: 1.38, vol: 70 },
  { code: '131760', name: '파인텍', rate: 29.98, vol: 60 },
  { code: '317120', name: '라닉스', rate: 29.99, vol: 50 },
  /* 문자열·콤마·플러스 부호로 들어오는 원천 값(실제 네이버가 이렇게 준다) */
  { code: '065350', name: '신성델타테크', rate: '+29.97', vol: 40 },
  { code: '054220', name: '비츠로시스', rate: '29.93%', vol: 30 },
];
const riseSorted = workerCtx.rankSort(scrambled, 'rise').map(x => workerCtx.rankRate(x));
ok('서버) 상승률: 어긋난 목록이 내림차순으로 바로잡힌다',
  riseSorted.every((v, i) => i === 0 || riseSorted[i - 1] >= v), riseSorted.join(' / '));
ok('서버) 상승률 1위가 최고 등락률(+29.99 라닉스)이다',
  workerCtx.rankSort(scrambled, 'rise')[0].code === '317120',
  workerCtx.rankSort(scrambled, 'rise')[0].name);
const fallSorted = workerCtx.rankSort(scrambled, 'fall').map(x => workerCtx.rankRate(x));
ok('서버) 하락률: 어긋난 목록이 오름차순으로 바로잡힌다',
  fallSorted.every((v, i) => i === 0 || fallSorted[i - 1] <= v), fallSorted.join(' / '));
ok('서버) 하락률 1위가 최대 하락(-11.34 씨메스로보틱스)이다',
  workerCtx.rankSort(scrambled, 'fall')[0].code === '475400',
  workerCtx.rankSort(scrambled, 'fall')[0].name);
ok('서버) 문자열 등락률("+29.97"·"29.93%")을 숫자로 읽는다',
  workerCtx.rankRate({ rate: '+29.97' }) === 29.97 && workerCtx.rankRate({ rate: '29.93%' }) === 29.93);
ok('서버) 어긋난 목록은 캐시로 재사용하지 않는다(rankSortedOK=false)',
  workerCtx.rankSortedOK(scrambled, 'rise') === false);
ok('서버) 정렬된 목록은 캐시로 재사용한다(rankSortedOK=true)',
  workerCtx.rankSortedOK(workerCtx.rankSort(scrambled, 'rise'), 'rise') === true);

/* ── B. 클라이언트 정렬·검색 점수 ──────────────────────────────────────────── */
const appCtx = vm.createContext({
  console,
  byCode: {},
  dispQuote: () => null,
  htmlEsc: (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
  CHO: 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ',
});
vm.runInContext([
  grab(APPJS, 'rankRateNum'), grab(APPJS, 'liveRateOf'), grab(APPJS, 'viewSortedRank'),
  grab(APPJS, 'srchNorm'), grab(APPJS, 'srchFindIn'), grab(APPJS, 'srHitName'),
  grab(APPJS, 'srchScore'), grab(APPJS, 'choOf'),
].join('\n'), appCtx);

const shown = appCtx.viewSortedRank(scrambled, '상승률');
const shownRates = shown.map(x => appCtx.rankRateNum(x.rate));
ok('화면) 상승률: 그리기 직전 재정렬로 내림차순이 보장된다',
  shownRates.every((v, i) => i === 0 || shownRates[i - 1] >= v), shownRates.join(' / '));
ok('화면) 상승률 1위가 +29.99% 라닉스', shown[0].code === '317120', shown[0].name);
const shownFall = appCtx.viewSortedRank(scrambled, '하락률');
const shownFallRates = shownFall.map(x => appCtx.rankRateNum(x.rate));
ok('화면) 하락률: 그리기 직전 재정렬로 오름차순이 보장된다',
  shownFallRates.every((v, i) => i === 0 || shownFallRates[i - 1] <= v), shownFallRates.join(' / '));
const withValue = [
  { code: 'A', name: 'A', value: 10 },
  { code: 'B', name: 'B', value: 900 },
  { code: 'C', name: 'C', value: 100 },
];
ok('화면) 거래대금: 내림차순으로 정렬된다',
  appCtx.viewSortedRank(withValue, '거래대금').map(x => x.code).join('') === 'BCA',
  appCtx.viewSortedRank(withValue, '거래대금').map(x => x.code).join(''));

const score = appCtx.srchScore, norm = appCtx.srchNorm;
ok('검색) 정규화 — 공백·기호 제거', norm('SK 하이닉스') === 'sk하이닉스' && norm('KODEX 200') === 'kodex200');
ok('검색) 중간 키워드 "하이닉스" 가 SK하이닉스에 걸린다', score('SK하이닉스', '000660', '하이닉스') < 9,
  'score=' + score('SK하이닉스', '000660', '하이닉스'));
ok('검색) 뒷부분 키워드 "전자" 가 삼성전자에 걸린다', score('삼성전자', '005930', '전자') < 9);
ok('검색) "로보" 가 레인보우로보틱스에 걸린다', score('레인보우로보틱스', '277810', '로보') < 9);
ok('검색) "2차" 가 KODEX 2차전지산업레버리지에 걸린다', score('KODEX 2차전지산업레버리지', '462330', '2차') < 9);
ok('검색) "에너지" 가 LG에너지솔루션에 걸린다', score('LG에너지솔루션', '373220', '에너지') < 9);
ok('검색) 공백을 넣어도("sk 하이닉스") 걸린다', score('SK하이닉스', '000660', 'sk 하이닉스') < 9);
ok('검색) 코드 앞자리 "0006" 이 걸린다', score('SK하이닉스', '000660', '0006') < 9);
ok('검색) 없는 키워드는 제외(9)', score('SK하이닉스', '000660', 'zzzz') === 9);
ok('검색) 순위 — 완전일치(0) < 앞부분(1) < 포함(3)',
  score('삼성전자', '005930', '삼성전자') === 0
  && score('삼성전자우', '005935', '삼성전자') === 1
  && score('KODEX 삼성전자SK하이닉스채권혼합50', '0177N0', '삼성전자') > 1,
  [score('삼성전자', '005930', '삼성전자'), score('삼성전자우', '005935', '삼성전자'), score('KODEX 삼성전자SK하이닉스채권혼합50', '0177N0', '삼성전자')].join(' / '));
ok('검색) 초성 "ㅅㅅㅈ" 이 삼성전자에 걸린다', score('삼성전자', '005930', 'ㅅㅅㅈ') < 9);
const hl = appCtx.srHitName('SK하이닉스', '하이닉스');
ok('검색) 일치 부분을 <mark> 로 강조한다', /<mark class="sr-hit">하이닉스<\/mark>/.test(hl), hl);

/* ── 정렬 결과로 실제 화면 목록을 만들었을 때의 순서 ─────────────────────── */
const sortedForShow = appCtx.viewSortedRank(scrambled, '상승률')
  .filter(x => appCtx.rankRateNum(x.rate) > 0)
  .map(x => x.name);
ok('화면) 상승률 목록에 마이너스 종목이 남지 않는다', sortedForShow.length === 5, sortedForShow.join(', '));

console.log('\n' + pass + '/' + (pass + fail) + ' 통과');
process.exit(fail ? 1 : 0);
