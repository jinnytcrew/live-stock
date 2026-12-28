// feed.js — 브라우저가 /api/quote 를 주기적으로 폴링해 실시간 시세를 받아온다.
// 간격은 getInterval()로 매 틱마다 결정(장중 빠르게 / 마감·주말·휴장 느린 확인만).
// [수정] 장이 닫혀 있어도 "최초 1회 종가 스냅샷"과 "장기 간격 재확인"은 반드시 수행한다.
//        (이전 버전은 휴장 중 요청을 전부 건너뛰어 화면 전체가 '—'로 보였다.)
/* ══ [v17.8.63] 주가 폴링 동적 스케줄 ═══════════════════════════════════════════
   [사용자 제보 2026-12-28 09:23] "주가 폴링도 너무 늦는 거 같아. 제대로 빨리빨리"
   [원인] ① 고정 setInterval 이라 한 틱이 느리면(_busy) 다음 틱을 통째로 건너뛰어
          실제 주기가 6~9초로 벌어졌다 ② fetch 캐시가 'default' 라 서버가 준
          max-age=2 + stale-while-revalidate=30 헤더에 따라 묵은 응답을 즉시 돌려줬다
         ③ 탭이 다시 보여도 다음 틱까지 최대 3초를 기다려야 했다.
   [고침] ① setInterval → 매 틱 '끝난 뒤' 다음 간격을 다시 계산하는 setTimeout 사슬
         (요청이 겹치지 않고, 오래 걸린 만큼 다음 간격이 밀리지 않는다)
         ② 성공하면 기본 간격(장중 2~4초) · 실패하면 2배씩 완화(최대 8초)
         ③ fetch cache:'no-store' — 서버 SWR 이 신선도를 관리하므로 브라우저 캐시를
           거치지 않는다 ④ 탭이 숨으면 폴링 중지, 다시 보이면 즉시 한 번 받아온다. */
export class LiveFeed {
  constructor(codes, opts = {}) {
    this.codes = [...codes];
    this.handlers = { quote: [], snapshot: [], status: [] };
    this.seen = new Set();
    this.getInterval = opts.getInterval || (() => 2000);
    this.active = opts.active || (() => true);
    this.onFetch = opts.onFetch || (() => {});
    this.closedInterval = opts.closedInterval || 600000; // 휴장 중 종가 재확인 주기(10분)
    this.chunk = opts.chunk || 40;                       // 한 요청당 종목 수 상한
    this.maxCodes = opts.maxCodes || 120;                // 동시 구독 상한 — 한 틱 최대 3요청
    this.pinned = new Set(opts.pinned || []);            // 관심·보유·선택은 절대 밀려나지 않는다
    this.interval = this.getInterval();
    this.timer = null;
    this._busy = false;
    this._lastFetch = 0;
    this._err = 0;                                       // [v17.8.63] 연속 실패 횟수 — 주기 완화용
    this._running = false;
    this._visWired = false;
  }
  async _pull(codes) {
    try {
      const urls = [];
      for (let i = 0; i < codes.length; i += this.chunk) urls.push(`/api/quote?codes=${codes.slice(i, i + this.chunk).join(',')}`);
      this.onFetch(urls.length);
      const res = await Promise.all(urls.map((u) => fetch(u, { cache: 'no-store' }).then((r) => r.json()).catch(() => null)));
      for (const j of res) for (const q of ((j && j.ok && j.quotes) || [])) {
        if (!q || !q.code) continue;
        const first = !this.seen.has(q.code); this.seen.add(q.code);
        this._emit(first ? 'snapshot' : 'quote', q);
      }
    } catch (e) {}
  }
  on(type, cb) { (this.handlers[type] ||= []).push(cb); return this; }
  _emit(type, data) { (this.handlers[type] || []).forEach((cb) => cb(data)); }
  /* [v3.4] 예전엔 화면을 옮길 때마다 코드가 쌓이기만 하고 빠지지 않았다.
     검색·순위·ETF를 몇 번만 돌면 수백 종이 되고, 한 틱에 40개씩 나눠 10회 이상
     요청이 나간다. 앞선 요청이 끝날 때까지 다음 틱은 통째로 건너뛰므로(_busy)
     결국 '가끔 한 번씩만 갱신되는' 상태가 된다.
     → 고정 구독(관심·보유·선택)은 항상 지키고, 화면에서 흘러온 코드는
       최근 것 위주로 상한을 둔다. 우선순위가 높은 코드가 밀려나지 않는다. */
  addCode(code, opts) {
    if (!code) return;
    const pin = !!(opts && opts.pin);
    if (pin) this.pinned.add(code);
    if (this.codes.includes(code)) return;
    this.codes.push(code);
    this._fresh = this._fresh || new Set();
    this._fresh.add(code);        // [v17.7.2] 아직 한 번도 못 받은 종목
    this._trim();
    this._lastFetch = 0;          // 새 종목은 휴장 중에도 즉시 한 번 받아온다
    if (!this._busy) this._tick();  // [v17.8.63] 진행 중이 아니면 곧바로 받아온다
  }
  pin(codes) { (codes || []).forEach((c) => c && this.pinned.add(c)); }
  _trim() {
    if (this.codes.length <= this.maxCodes) return;
    const keep = this.codes.filter((c) => this.pinned.has(c));
    const rest = this.codes.filter((c) => !this.pinned.has(c));
    const room = Math.max(0, this.maxCodes - keep.length);
    this.codes = keep.concat(rest.slice(-room));            // 최근에 본 것 우선
  }

  /* [v17.8.63] 다음 간격 계산 — getInterval() × 사용자 배율 */
  _want() {
    let w = this.getInterval();
    try { if (typeof pollFactor === 'function') w = Math.round(w * pollFactor()); } catch (e) {}   // [S6] 갱신 주기 설정
    w = Number(w) || 3000;
    return Math.max(1000, w);
  }
  _arm(ms) {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this._running) return;
    this.timer = setTimeout(() => { this.timer = null; this._tick(); }, Math.max(250, Math.round(ms || 0)));
  }
  _wireVis() {
    if (this._visWired || typeof document === 'undefined') return;
    this._visWired = true;
    document.addEventListener('visibilitychange', () => {
      if (!this._running) return;
      if (document.hidden) { clearTimeout(this.timer); this.timer = null; }   // 배경 탭 — 요청 중지
      else { this._lastFetch = 0; clearTimeout(this.timer); this.timer = null; this._tick(); }  // 복귀 즉시 갱신
    });
  }

  start() { this._running = true; this._wireVis(); this._tick(); }
  stop() { this._running = false; clearTimeout(this.timer); this.timer = null; }
  _schedule() { this._arm(this._want()); }
  _reschedule() {
    const want = this._want();
    if (want !== this.interval) { this.interval = want; if (this._running && !this._busy) this._arm(want); }
  }

  _urls() {
    const out = [];
    for (let i = 0; i < this.codes.length; i += this.chunk) {
      out.push(`/api/quote?codes=${this.codes.slice(i, i + this.chunk).join(',')}`);
    }
    return out;
  }

  async _tick() {
    if (!this._running) return;
    if (this._busy) return;                 // 진행 중이면 그 틱의 finally 가 다음 예약을 맡는다
    clearTimeout(this.timer); this.timer = null;
    this._reschedule();
    const want = this._want();
    if (!this.codes.length) { this._arm(want); return; }

    const hidden = (typeof document !== 'undefined' && document.hidden);
    /* [v17.8.63] 배경 탭 — 장중 폴링을 멈춘다. 탭이 다시 보이면 visibilitychange 가 즉시 깨운다. */
    if (hidden && this.seen.size > 0) { this._arm(30000); return; }

    const live = this.active();
    const firstLoad = this.seen.size === 0;
    const stale = Date.now() - this._lastFetch;

    // 휴장·마감: 최초 스냅샷이 없거나 오래됐을 때만 조용히 1회 갱신(크레딧 절약 유지)
    /* [v17.7.2] 장 마감 중 새로 추가된 종목이 10분 동안 시세를 못 받던 문제.
       앞선 요청이 진행 중(_busy)일 때 추가되면 그 틱을 건너뛰고, 요청이 끝나며
       _lastFetch 가 갱신돼 '방금 받았다'로 처리됐다. 아직 못 받은 종목은 따로 받는다. */
    const fresh = [...(this._fresh || [])].filter((c) => !this.seen.has(c) && this.codes.includes(c));
    if (!live && !firstLoad && stale < this.closedInterval) {
      if (fresh.length) { this._fresh.clear(); this._busy = true; this._arm(want); this._pull(fresh).finally(() => { this._busy = false; }); return; }
      this._emit('status', { online: true, market: 'CLOSE', paused: true });
      this._arm(Math.min(want, 60000));
      return;
    }
    if (this._fresh) this._fresh.clear();

    this._busy = true;
    let ok = false;
    try {
      const urls = this._urls();
      this.onFetch(urls.length);                                  // 사용량 집계(요청 수만큼)
      /* [v3.4] 응답이 느린 요청 하나가 _busy 를 붙들면 그 사이 모든 틱이 사라진다.
         요청마다 시간 제한을 걸어 다음 주기를 확보한다. */
      const results = await Promise.all(urls.map((u) => {
        const ac = new AbortController();
        const tm = setTimeout(() => ac.abort(), Math.max(2500, want * 2.5));
        /* [v4.3 → v17.8.63] no-store — 신선도는 서버 SWR(장중 2초)이 관리한다.
           브라우저 HTTP 캐시(default)는 stale-while-revalidate 로 묵은 값을 즉시
           돌려줘 폴링이 한 박자 늦게 따라왔다. */
        return fetch(u, { cache: 'no-store', signal: ac.signal })
          .then((r) => r.json()).catch(() => null).finally(() => clearTimeout(tm));
      }));
      const quotes = [];
      let anyOk = false;
      for (const j of results) {
        if (j && j.ok && Array.isArray(j.quotes)) { anyOk = true; quotes.push(...j.quotes); }
      }
      if (!anyOk) { this._emit('status', { online: false, paused: false }); return; }
      ok = true;
      this._lastFetch = Date.now();
      let market = 'CLOSE';
      quotes.forEach((q) => {
        if (!q || !q.code) return;
        if (q.marketStatus === 'OPEN') market = 'OPEN';
        const first = !this.seen.has(q.code);
        this.seen.add(q.code);
        this._emit(first ? 'snapshot' : 'quote', q);
      });
      this._emit('status', { online: true, market, paused: !live });
    } catch (e) {
      this._emit('status', { online: false, paused: false });
    } finally {
      this._busy = false;
      /* [v17.8.63] 성공하면 기본 간격(장중 2~4초), 실패하면 2배씩 완화(최대 8초) */
      if (ok) this._err = 0; else this._err = Math.min(3, (this._err || 0) + 1);
      const next = ok ? want : Math.min(8000, Math.ceil(want * (1 + this._err)));
      this._arm(next);
    }
  }
}
