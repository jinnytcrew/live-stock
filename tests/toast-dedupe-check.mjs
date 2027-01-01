/* v18.2.2 토스트 중복 방지 단위 검증 — app.js 의 실제 toast() 구현을 떼어 가짜 DOM/시계로 돌린다.
   실행: node tests/toast-dedupe-check.mjs */
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const a = src.indexOf('/* ══ [v18.2.2] 토스트 중복 스택 방지');
const b = src.indexOf("window.addEventListener('resize'", a);
if (a < 0 || b < 0) throw new Error('toast 구현 구간을 찾지 못했습니다');
const code = src.slice(a, b);

class El {
  constructor(tag){ this.tag=tag; this.children=[]; this.parentNode=null; this.style={}; this.className=''; this.innerHTML=''; }
  appendChild(c){ c.parentNode=this; this.children.push(c); return c; }
  remove(){ if(this.parentNode){ const i=this.parentNode.children.indexOf(this); if(i>=0) this.parentNode.children.splice(i,1); this.parentNode=null; } }
  get firstElementChild(){ return this.children[0]||null; }
}
const wrap = new El('div');
const document = { createElement:(t)=>new El(t) };
const $ = (id)=> id==='toastWrap' ? wrap : null;
const htmlEsc = (s)=>String(s);

let now = 1_000_000;
const timers = new Map(); let tid = 1;
const setTimeoutF = (cb,ms)=>{ const id=tid++; timers.set(id,{cb,at:now+ms}); return id; };
const clearTimeoutF = (id)=>{ timers.delete(id); };
const advance = (ms)=>{ now+=ms; let ran=true; while(ran){ ran=false;
  for(const [id,t] of [...timers].sort((x,y)=>x[1].at-y[1].at)){
    if(t.at<=now){ timers.delete(id); ran=true; t.cb(); }
  } } };
const FakeDate = { now:()=>now };

const { toast } = new Function('document','$','htmlEsc','setTimeout','clearTimeout','Date',
  code + '\nreturn { toast };')(document,$,htmlEsc,setTimeoutF,clearTimeoutF,FakeDate);

let pass=0, fail=0;
const ok = (cond,msg)=>{ if(cond){pass++; console.log('  ✓ '+msg);} else {fail++; console.log('  ✗ '+msg);} };

const T='권한 허용 완료', S='가격·체결·클랜 알림을 받을 수 있어요';

console.log('[1] 같은 토스트 3연속 호출 → DOM 1개만 존재');
toast('ok',T,S); toast('ok',T,S); toast('ok',T,S);
ok(wrap.children.length===1, `children=${wrap.children.length} (기대 1)`);
ok(wrap.children[0].className==='toast ok', `class="${wrap.children[0].className}" (기대 toast ok — 빨간 ▲ buy 아님)`);
ok(wrap.children[0].innerHTML.includes('✓'), '아이콘이 체크(✓)');
ok(wrap.children[0].innerHTML.includes(T), '제목 유지');

console.log('[2] 떠 있는 동안 다시 호출하면 타이머만 연장');
advance(4000);
toast('ok',T,S);
ok(wrap.children.length===1, '연장 후에도 1개');
advance(1300); // t=5300, 원래 타이머라면 사라졌을 시점
ok(wrap.children.length===1, 't=5.3s — 연장돼 아직 떠 있음');
advance(2500); // t=7800 (연장 시각 4000 + 5200 = 9200 전)
ok(wrap.children.length===1, 't=7.8s — 여전히 떠 있음');
advance(1500); // t=9300 — 페이드 시작(9200), 300ms 뒤 제거 예약
ok(wrap.children.length===1, 't=9.3s — 페이드 중');
advance(500); // t=9800 — 제거 완료
ok(wrap.children.length===0, 't=9.8s — 정상적으로 사라짐');

console.log('[3] 사라진 직후 4초 이내 같은 토스트는 무시');
now = 2_000_000;
wrap.children=[]; timers.clear();
toast('ok',T,S);
const el = wrap.children[0];
el.remove(); // 외부에서 즉시 제거된 상황을 가정
toast('ok',T,S);
ok(wrap.children.length===0, '제거 후 4초 안 재호출 → 다시 뜨지 않음');
now += 4001;
toast('ok',T,S);
ok(wrap.children.length===1, '4초 지난 뒤에는 다시 표시');
advance(6000);

console.log('[4] 다른 토스트 남발해도 동시 노출 최대 3개');
for(let i=1;i<=5;i++) toast('ok','토스트 '+i,'본문 '+i);
ok(wrap.children.length===3, `children=${wrap.children.length} (기대 3)`);
ok(wrap.children.map(x=>x.innerHTML).join('|').includes('토스트 3')
  && wrap.children.map(x=>x.innerHTML).join('|').includes('토스트 5')
  && !wrap.children.map(x=>x.innerHTML).join('|').includes('토스트 1'), '가장 오래된 것부터 정리(3·4·5 남음)');

console.log('[5] 권한 전환 1회 가드 소스 확인');
ok(/let finished=false;\s*const finish=\(\)=>\{\s*if\(finished\)return; finished=true;/.test(src), 'finish() 실행 1회 가드');
ok(src.includes("toast('ok','권한 허용 완료','가격·체결·클랜 알림을 받을 수 있어요')"), "권한 허용 완료 토스트가 ok(✓) 타입");
ok(/if\(!finished\)watchPermChange\(/.test(src), 'granted 즉시 종료 뒤 감시자 등록 안 함');

console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
process.exit(fail?1:0);
