// =====================================================================
// pages/macro-tilt.js — 리밸런싱 '매크로 비중 제안'(2026-12-10 사용자 결정: 직접 적던 목표 비중 카드를 없애고 매크로로 비중을 제안)
// 원래 스펙은 MUSE 가 쓴 '매크로 점검 로직 스펙 v2 — 국면 기울기 + 위험 한도'. 사용자 '이 대시보드를 모르는 뮤즈가 만든 거라
// 환경에 맞게 수정하면 돼' — 고친 곳(docs/rules/plan.md '매크로 비중 제안'):
//  ① 판정 = 매크로 화면 신호등(trdMacro) 그대로: 공격 = 유리, 조심 = 중립, 방어 = 불리. 점수 = (초록 − 빨강) ÷ 판정한 카드 수(오래된 카드 뺌).
//  ② 기준 비중 = 보유 비중을 한 번 찍어 둔 값(처음 볼 때 자동, '다시 찍기'로 바꿈). 매번 지금 비중을 기준으로 하면 기울기가 쌓이기만 한다.
//  ③ 보유가 0% 라 줄일 수 없는 자산군은 건너뛰고 늘리는 쪽도 그만큼 비례로 덜 늘린다(합계 0) — 스펙의 '균일 축소'는 채권이 없는
//     집에서 모든 기울기를 0 으로 만든다(사용자 선택 2026-12-10 '0% 자산군 건너뛰고 만들기'). 하한·상한도 같은 방식.
//  ④ 10년물 기준선은 '위에 있는 동안'(두 관측 연속)만 기울인다 — 아래로 내려오면 그 몫이 빠질 뿐 반대로 기울이지 않는다.
//  ⑤ 기준 비중이 하한·상한 밖이면 그 자산군만 더 밖으로 못 간다(스펙은 제안을 통째로 막는다 — 현금 5% 미만인 집은 아무것도 못 본다).
//  ⑥ 원/달러 하루 변동은 Yahoo KRW=X 일봉(차트 공부와 같은 출처). 급변·연준·한국은행 결정 몫은 다음 정기 검토(월요일)까지만.
//  ⑦ CPI 서프라이즈는 예상치 자료가 없어 끈다. 한국은행 기준금리·한국 CPI 는 한국은행 ECOS(사용자가 인증키를 넣음 2026-12-11) —
//     기준금리가 바뀐 날(ECOS 일 자료) = 결정일, 연준과 같은 주면 두 몫을 더한다(스펙).
// 계산은 순수 함수(mtl*)로 두고 화면 함수는 값만 읽는다. 매수·매도 지시 문구를 쓰지 않는다('점검하세요' 수준).
// =====================================================================

const MTL_KEYS = ['cash','kr','us','ai','bond','fx','etc'];
const MTL_LABEL = {cash:'현금·MMF', kr:'한국 주식', us:'미국 주식', ai:'AI·반도체', bond:'채권', fx:'외화', etc:'금·코인 등'};
const MTL_TIP = {
  cash:'원화 예수금·MMF·초단기채 ETF 처럼 현금처럼 쓰는 자산',
  kr:'국내 주식·ETF(AI·반도체 제외)',
  us:'미국 주식·ETF(국내 상장 미국 ETF 포함, AI·반도체 제외)',
  ai:'AI 테마 ETF·반도체 종목처럼 한 주제에 몰린 자산',
  bond:'국채·회사채 ETF 처럼 금리에 민감한 자산',
  fx:'달러·엔 같은 외화 예수금 — 원/달러에 바로 노출',
  etc:'가상화폐, 금, 그리고 일본처럼 미국·한국 밖 나라 주식(ETF 속 몫 포함)입니다. 매크로 신호로 비중을 바꾸지 않습니다.',
};
// 자산군 색 — 테마마다 한 벌인 CB_CLS·CB_SEC_PALETTE(cobalt.js)에서 고른다(hex 를 따로 적지 않는다, docs/rules/domain.md).
// 겹치는 셋(현금·한국·미국)은 CB_CLS 그대로, 나머지는 섹터 팔레트의 [라이트, 다크] 자리. 이름이 늘 같이 적혀 색은 보조다.
const MTL_COLOR_PICK = {cash:'cash', kr:'kr', us:'us', ai:[10,8], bond:[3,3], fx:[8,4], etc:[11,5]};
function mtlColor(k){
  const p = MTL_COLOR_PICK[k], dark = typeof isDarkTheme==='function' && isDarkTheme();
  if (typeof p==='string') return typeof CB_CLS!=='undefined' && CB_CLS[p] ? CB_CLS[p].color : 'var(--dim)';
  const pal = typeof CB_SEC_PALETTE!=='undefined' ? CB_SEC_PALETTE[dark ? 'dark' : 'light'] : null;
  return p && pal && pal[p[dark ? 1 : 0]] || 'var(--dim)';
}

// ── 설정값(스펙 5·7절 기본값 — 최적값이라는 근거는 없다. ext_data.macroTilt.cfg 로 바꾸면 코드 수정 없이 반영) ──
const MTL_DEFAULTS = {
  confirmN:2,        // 판정 전환 확정 — 연속 몇 번(거래일) 이어져야 하나
  t10Line:5.0,       // 미 10년물 기준선(%)
  fxDayPct:1.0,      // 원/달러 하루 변동(%) — 급변
  refScore:0.30,     // 강도 계수 k = min(1, |점수| ÷ 이 값)
  minMove:2.0,       // 현재와 제안의 차이가 이보다 작으면 '유지'(%p)
  floor:0, cashFloor:5, cap:60,
  maxTilt:{cash:6, kr:4, us:4, ai:5, bond:4, fx:3, etc:0},
  regime:{
    g:{cash:-3.0, kr:1.5, us:2.0, ai:2.5, bond:-2.0, fx:-1.0, etc:0},
    r:{cash:3.5, kr:-1.5, us:-1.5, ai:-3.0, bond:1.5, fx:1.0, etc:0},
  },
  trig:{
    t10:{cash:2.5, ai:-1.5, us:-0.5, bond:-0.5},   // 10년물 기준선 위
    fx:{fx:1.0, kr:-1.0},                           // 원/달러 급등(급락은 부호 반대)
    cpi:{cash:1.5, bond:-1.0, ai:-0.5},             // CPI 예상 상회 — 예상치 자료가 없어 꺼 둔다
    fed:{cash:1.0, bond:-1.0},                      // 연준 인상(인하는 부호 반대, 동결 0)
    bok:{cash:1.0, bond:-1.0},                      // 한국은행 인상(인하는 부호 반대, 동결 0) — 연준과 같은 주면 둘 다 더한다
  },
};
// 한국은행 기준금리 자료(ECOS 일 자료)가 이보다 오래되면 '한국은행 결정' 판단을 쉬고 칸을 흐리게(긴 연휴 넉넉히)
const MTL_BOK_STALE_DAYS = 10;
const MTL_REGIME_WORD = {g:'유리', y:'중립', r:'불리', n:'판정 보류'};
const MTL_TRIG_WORD = {t10:'10년물 기준선 위', fx:'원/달러 급변', cpi:'CPI 서프라이즈', fed:'연준 금리 결정', bok:'한국은행 금리 결정'};

function mtlNum(v, fb){ const n = Number(v); return Number.isFinite(n) ? n : fb; }
// 저장된 설정(있으면)을 기본값 위에 — 아는 칸의 숫자만 받는다
function mtlCfg(over){
  const o = over && typeof over==='object' ? over : ((window._macroTilt||{}).cfg || {});
  // 표는 늘 일곱 자산군 칸 — 기본값에 없는 칸도 설정으로 더할 수 있다(없으면 0)
  const D = MTL_DEFAULTS, tbl = (src, base) => Object.fromEntries(MTL_KEYS.map(k=>[k, mtlNum(src && src[k], Number(base[k])||0)]));
  const cfg = {};
  ['confirmN','t10Line','fxDayPct','refScore','minMove','floor','cashFloor','cap'].forEach(k=>{ cfg[k] = mtlNum(o[k], D[k]); });
  cfg.confirmN = Math.max(1, Math.round(cfg.confirmN));
  cfg.maxTilt = tbl(o.maxTilt, D.maxTilt);
  cfg.regime = {g:tbl(o.regime&&o.regime.g, D.regime.g), r:tbl(o.regime&&o.regime.r, D.regime.r)};
  cfg.trig = Object.fromEntries(Object.keys(D.trig).map(k=>[k, tbl(o.trig&&o.trig[k], D.trig[k])]));
  return cfg;
}
// 표마다 합계 0 · 금·코인 등(etc)은 0 — 어기면 임의로 맞추지 않고 제안 없이 설정 오류(스펙 7.3·7.4)
function mtlCfgCheck(cfg){
  const errors = [];
  const sum = t => MTL_KEYS.reduce((s,k)=>s+(Number(t[k])||0),0);
  const name = {g:'유리 국면', r:'불리 국면', t10:'10년물 트리거', fx:'원/달러 트리거', cpi:'CPI 트리거', fed:'연준 트리거', bok:'한국은행 트리거'};
  [['g',cfg.regime.g],['r',cfg.regime.r],...Object.entries(cfg.trig)].forEach(([k,t])=>{
    const s = Math.round(sum(t)*1000)/1000;
    if (s!==0) errors.push(`${name[k]||k} 기울기 합계 ${s>0?'+':''}${s}%p`);
    if (Number(t.etc)) errors.push(`${name[k]||k} — 금·코인 등은 기울이지 않습니다`);
  });
  if (!(cfg.refScore>0)) errors.push('기준 점수는 0보다 커야 합니다');
  return {ok:!errors.length, errors};
}

// ── 자산군 분류(스펙 4절) — 한 줄을 실제 투자 국가 몫으로 나눌 수는 있지만 같은 금액을 두 번 세지 않는다 ──
const MTL_AI_TKR = new Set(['NVDA','AMD','AVGO','TSM','MU','ASML','SMH','SOXX','SOXL','QCOM','INTC','ARM','AMAT','LRCX','KLAC','MRVL','005930','000660','042700']);
const MTL_CASH_TKR = new Set(['SGOV','BIL','SHV','TFLO','USFR','BILS','JPST']);
const MTL_BOND_TKR = new Set(['TLT','IEF','AGG','BND','TLH','EDV','VGLT','LQD','HYG','VCIT','SCHZ','GOVT','TMF','ZROZ','SPTL','BNDX']);
const MTL_CASH_RE = /MMF|머니마켓|단기채|단기통안|초단기|CD금리|KOFR|SOFR|파킹|단기자금/i;
const MTL_BOND_RE = /채권|국채|국고채|회사채|크레딧|treasury|bond|TIPS|물가채/i;
const MTL_AI_RE = /반도체|인공지능|필라델피아|semiconductor|(^|[^A-Z])AI([^A-Z]|$)/i;
function mtlAutoCls(i){
  const one = (k, why) => ({parts:{[k]:1}, why});
  if (!i) return one('etc','');
  if (i.grp==='현금'){ const cur = String(i.cur||'KRW').toUpperCase(); return cur==='KRW' ? one('cash','원화 현금') : one('fx', `${cur} 예수금`); }
  if (i.grp==='가상화폐') return one('etc','가상화폐 — 기울이지 않음');
  if (i.grp==='금') return one('etc','금 — 기울이지 않음');
  const t = typeof cbStrip==='function' ? cbStrip(i.tkr) : String(i.tkr||'').toUpperCase(), n = String(i.name||'');
  if (MTL_CASH_TKR.has(t) || MTL_CASH_RE.test(n)) return one('cash','초단기채·MMF');
  if (MTL_BOND_TKR.has(t) || MTL_BOND_RE.test(n)) return one('bond','채권 종목·이름');
  if (MTL_AI_TKR.has(t) || MTL_AI_RE.test(n)) return one('ai','AI·반도체 종목·이름');
  const p = typeof cbCountrySplit==='function' ? cbCountrySplit(i).parts : {[typeof cbCls==='function'?cbCls(i):'kr']:1};
  const parts = {};
  Object.entries(p).forEach(([c,f])=>{ const k = c==='us' ? 'us' : c==='kr' ? 'kr' : 'etc'; parts[k] = (parts[k]||0) + f; });
  const ks = Object.keys(parts);
  return {parts, why: ks.length>1 ? '실제 투자 국가 몫대로 나눔' : ks[0]==='etc' ? '미국·한국 밖 주식 — 기울이지 않음' : '실제 투자 국가'};
}
function mtlTkrKey(i){ return typeof cbStrip==='function' ? cbStrip(i && i.tkr) : String(i && i.tkr || '').toUpperCase(); }
// 사용자가 고친 분류(ext_data.macroTilt.cls — 티커마다 한 자산군). 현금은 통화로 정해져 고치지 않는다.
function mtlOverride(i){
  if (!i || i.grp==='현금') return null;
  const m = (window._macroTilt||{}).cls || {}, k = m[mtlTkrKey(i)];
  return MTL_KEYS.includes(k) ? k : null;
}
function mtlClsOf(i){ const o = mtlOverride(i); return o ? {parts:{[o]:1}, why:'직접 고침', fixed:true} : mtlAutoCls(i); }

// 자산군별 지금 평가액·비중 — 소유주 범위는 다른 화면과 같은 finRows 규약(null = 가구 전체)
function mtlCurrent(ownerF){
  const rows = typeof finRows==='function' ? finRows(ownerF) : [];
  const val = Object.fromEntries(MTL_KEYS.map(k=>[k,0])), items = [];
  rows.forEach(r=>{
    const c = mtlClsOf(r.i), gain = r.i.costUnknown ? 0 : (typeof assetGainKRW==='function' ? assetGainKRW(r.i) : 0);
    Object.entries(c.parts).forEach(([k,f])=>{ if (!(f>0)) return; val[k] += r.val*f; items.push({i:r.i, val:r.val*f, gain:gain*f, k, frac:f, why:c.why, fixed:!!c.fixed}); });
  });
  const total = MTL_KEYS.reduce((s,k)=>s+val[k],0);
  return {total, val, w:Object.fromEntries(MTL_KEYS.map(k=>[k, total>0 ? val[k]/total*100 : 0])), items};
}

// 소수 첫째 자리 — 반올림 뒤 합계가 100.0 이 아니면 큰 자산군부터 0.1 씩(스펙 7.5-6). ok(k, v) 가 있으면 그 범위 안에서만.
function mtlRound1(w, ok){
  const t = {}; MTL_KEYS.forEach(k=>{ t[k] = Math.round((Number(w[k])||0)*10); });
  let res = 1000 - MTL_KEYS.reduce((s,k)=>s+t[k],0);
  const order = MTL_KEYS.slice().sort((a,b)=>(Number(w[b])||0)-(Number(w[a])||0));
  for (let guard=0; res!==0 && guard<200; guard+=1){
    const step = res>0 ? 1 : -1;
    const k = order.find(x=>t[x]+step>=0 && (!ok || ok(x,(t[x]+step)/10))) || order[0];
    t[k] += step; res -= step;
  }
  return Object.fromEntries(MTL_KEYS.map(k=>[k, t[k]/10]));
}

// ── 비중 제안(스펙 7절 + 고친 곳 ③⑤) — base·parts → 제안. 순수 함수 ──
// parts = [{src, label, tilt:{자산군:%p}}]. 돌려주는 값: sugg·tilt(반올림한 제안 − 기준)·bySrc(자산군마다 출처별 몫)·축소 기록.
function mtlSuggest(base, parts, cfg){
  if (!base) return {ok:false, why:'base'};
  const b = {}; let sum = 0, bad = false;
  MTL_KEYS.forEach(k=>{ const v = Number(base[k]); if (!Number.isFinite(v) || v<0) bad = true; b[k] = Number.isFinite(v) ? v : 0; sum += b[k]; });
  if (bad || Math.abs(sum-100)>0.1) return {ok:false, why:'base-sum', sum:Math.round(sum*10)/10};
  const raw = Object.fromEntries(MTL_KEYS.map(k=>[k,0]));
  (parts||[]).forEach(p=>MTL_KEYS.forEach(k=>{ raw[k] += Number(p.tilt && p.tilt[k])||0; }));
  // 1) 자산군별 최대 기울기 폭 — 넘으면 총 기울기 전체에 같은 비율(스펙 7.5-2)
  let f1 = 1, hitMax = null;
  MTL_KEYS.forEach(k=>{ const a = Math.abs(raw[k]), m = Math.max(0, Number(cfg.maxTilt[k])||0); if (a>1e-9 && a>m){ const f = m/a; if (f<f1){ f1 = f; hitMax = {k, raw:raw[k], max:m}; } } });
  const t = Object.fromEntries(MTL_KEYS.map(k=>[k, raw[k]*f1]));
  // 2) 하한·현금 하한·상한 — 움직일 여지만큼만(0% 자산군은 못 줄임). 기준이 이미 밖이면 더 밖으로만 못 간다.
  const clipped = [];
  MTL_KEYS.forEach(k=>{
    const v = t[k]; if (Math.abs(v)<1e-9){ t[k] = 0; return; }
    const lo = k==='cash' ? cfg.cashFloor : cfg.floor, hi = cfg.cap;
    const room = v<0 ? Math.max(0, b[k]-lo) : Math.max(0, hi-b[k]);
    if (Math.abs(v) > room+1e-9){ clipped.push({k, want:v, got:Math.sign(v)*room, why: v<0 ? (b[k]<=0 ? 'zero' : k==='cash' ? 'cashFloor' : 'floor') : 'cap'}); t[k] = Math.sign(v)*room; }
  });
  // 3) 합계 0 — 많이 남은 쪽(늘리기·줄이기)을 모자란 쪽 크기에 맞춰 비례로 줄인다
  const P = MTL_KEYS.reduce((s,k)=>s+Math.max(0,t[k]),0), N = MTL_KEYS.reduce((s,k)=>s+Math.max(0,-t[k]),0);
  let side = null;
  if (P>N+1e-9){ const f = P>0 ? N/P : 0; MTL_KEYS.forEach(k=>{ if (t[k]>0) t[k] *= f; }); side = {up:true, f}; }
  else if (N>P+1e-9){ const f = N>0 ? P/N : 0; MTL_KEYS.forEach(k=>{ if (t[k]<0) t[k] *= f; }); side = {up:false, f}; }
  // 4) 제안 = 기준 + 기울기, 소수 첫째 자리(잔차는 큰 자산군부터 — 하한·상한·최대 기울기 폭을 넘지 않는 쪽으로)
  const lim = k => { const mt = Math.max(0, Number(cfg.maxTilt[k])||0);
    return {lo:Math.max(Math.min(b[k], k==='cash'?cfg.cashFloor:cfg.floor), b[k]-mt), hi:Math.min(Math.max(b[k], cfg.cap), b[k]+mt)}; };
  const sugg = mtlRound1(Object.fromEntries(MTL_KEYS.map(k=>[k, b[k]+t[k]])), (k,v)=>v>=lim(k).lo-1e-9 && v<=lim(k).hi+1e-9);
  const bR = mtlRound1(b);
  const tilt = Object.fromEntries(MTL_KEYS.map(k=>[k, Math.round((sugg[k]-bR[k])*10)/10]));
  // 출처별 몫 — 자산군마다 최종 기울기를 원래 몫 비율대로 나눈다(같은 방향 몫끼리만 정확하다 — 설명용)
  const bySrc = {};
  MTL_KEYS.forEach(k=>{
    bySrc[k] = (parts||[]).map(p=>({src:p.src, label:p.label, v:(Number(p.tilt && p.tilt[k])||0)*f1})).filter(x=>Math.abs(x.v)>=0.05);
  });
  const moved = MTL_KEYS.some(k=>Math.abs(t[k])>1e-9);
  return {ok:true, base:bR, raw, tilt, sugg, bySrc, scaleMax:f1<1 ? {f:f1, ...hitMax} : null, clipped, side, moved};
}

// ── 판정 기록 → 확정 국면(스펙 7.6) ──
// 하루 판정: 그날 저녁(뉴욕 17시 무렵) 기준으로 오래된 카드를 뺀 신호등. day 가 없으면 now(지금) 기준.
function mtlDayVerdict(M, day, now){
  const mc = trdMacro(M, day ? Date.parse(day+'T22:00:00Z') : now);
  const want = mc.light==='g' ? 'g' : 'r';
  const drivers = mc.items.filter(x=>!x.stale && x.light===want).map(x=>x.name).slice(0,3);
  return {day: day || M && M.asOf || null, light:mc.light, G:mc.greens||0, R:mc.reds||0, J:mc.judged||0, staleOut:mc.staleOut||0, drivers};
}
// days(날짜순)에서 확정 국면 — 처음 날은 그대로, 바뀐 판정은 N번 이어져야 확정. 판정 보류(n) 날은 건너뛴다.
function mtlConfirm(days, N){
  let conf = null, at = null, cand = null, run = 0;
  const out = [];
  (days||[]).forEach(d=>{
    if (d.light!=='n'){
      if (conf==null){ conf = d.light; at = d.day; cand = null; run = 0; }
      else if (d.light===conf){ cand = null; run = 0; }
      else { run = d.light===cand ? run+1 : 1; cand = d.light; if (run>=N){ conf = cand; at = d.day; cand = null; run = 0; } }
    }
    out.push({day:d.day, light:d.light, conf, at, cand, run});
  });
  return out;
}

// ── 검토 시점(스펙 7.6) — 매주 월요일(지난주 마지막 거래일 자료) + 그 뒤 경제 이벤트·시장 트리거 직후 ──
function mtlDayKey(t){ return typeof finLocalDateKey==='function' ? finLocalDateKey(new Date(t)) : new Date(t).toISOString().slice(0,10); }
function mtlAddDays(day, n){ const d = new Date(day+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function mtlWeek(now){
  const d = new Date(now); d.setHours(0,0,0,0); d.setDate(d.getDate() - ((d.getDay()+6)%7));
  const monday = mtlDayKey(d.getTime());
  return {monday, cut:mtlAddDays(monday,-3), next:mtlAddDays(monday,7)};
}
// 미국 일정(한국 시간) — 연준 FOMC 성명(둘째 날 14:00 ET)·미국 CPI 발표(08:30 ET, 괄호 = 어느 달 자료).
// 일정은 서버가 날마다 받는다(2026-12-10 사용자 '일정도 트래킹해서 넣으면 되잖아') — 연준 FOMC 일정표·노동통계국 CPI 발표 일정을
// api/macro.ts 가 읽어 /api/macro 의 events 로 준다(mtlEventRows). 이 표는 아직 못 받았거나 받은 목록이 끝난 뒤를 잇는 예비 일정이다.
// 2026-12-10 확인. 2027년 10월 26~27일 회의는 연준이 2026-11-12 에 정책 결정을 발표하지 않는 전략 회의로 정해 뺐다.
const MTL_EVENTS = [
  ['fomc','2026-10-28','2026-10-29T03:00:00+09:00'],
  ['cpi','2026-11-10','2026-11-10T22:30:00+09:00','2026-10'],
  ['fomc','2026-12-09','2026-12-10T04:00:00+09:00'],
  ['cpi','2026-12-10','2026-12-10T22:30:00+09:00','2026-11'],
  ['cpi','2027-01-13','2027-01-13T22:30:00+09:00','2026-12'],
  ['fomc','2027-01-27','2027-01-28T04:00:00+09:00'],
  ['cpi','2027-02-11','2027-02-11T22:30:00+09:00','2027-01'],
  ['cpi','2027-03-10','2027-03-10T22:30:00+09:00','2027-02'],
  ['fomc','2027-03-17','2027-03-18T03:00:00+09:00'],
  ['cpi','2027-04-13','2027-04-13T21:30:00+09:00','2027-03'],
  ['fomc','2027-04-28','2027-04-29T03:00:00+09:00'],
  ['cpi','2027-05-12','2027-05-12T21:30:00+09:00','2027-04'],
  ['fomc','2027-06-09','2027-06-10T03:00:00+09:00'],
  ['cpi','2027-06-10','2027-06-10T21:30:00+09:00','2027-05'],
  ['cpi','2027-07-14','2027-07-14T21:30:00+09:00','2027-06'],
  ['fomc','2027-07-28','2027-07-29T03:00:00+09:00'],
  ['cpi','2027-08-11','2027-08-11T21:30:00+09:00','2027-07'],
  ['cpi','2027-09-14','2027-09-14T21:30:00+09:00','2027-08'],
  ['fomc','2027-09-15','2027-09-16T03:00:00+09:00'],
  ['cpi','2027-10-14','2027-10-14T21:30:00+09:00','2027-09'],
  ['cpi','2027-11-10','2027-11-10T22:30:00+09:00','2027-10'],
  ['fomc','2027-11-17','2027-11-18T04:00:00+09:00'],
  ['cpi','2027-12-10','2027-12-10T22:30:00+09:00','2027-11'],
];
function mtlEventName(e){ return e[0]==='fomc' ? '연준 FOMC 결정' : `미국 CPI 발표(${Number(e[3].slice(5))}월분)`; }
// 이벤트가 자료에 반영됐나 — CPI 는 그 달 값이 들어왔는지, 연준은 결정 다음 날 목표범위가 찍혔는지
function mtlEventReflected(e, M){
  if (e[0]==='cpi') return !!(M && M.cpi && M.cpi.month >= e[3]);
  const ft = M && M.fedTarget; return !!(ft && ft.date > e[1]);
}
// 받은 일정 + 예비 일정 — 종류마다 받은 목록이 있으면 그 기간은 받은 것만 쓰고(옮겨지거나 빠진 회의를 따른다), 그 앞뒤는 예비 일정으로 잇는다.
// 못 받은 종류는 예비 일정 그대로. src[종류] = 받은 시각(못 받았으면 null).
function mtlEventRows(M){
  const ev = M && M.events, got = ev && Array.isArray(ev.list) ? ev.list : [];
  const okRow = r => Array.isArray(r) && /^\d{4}-\d{2}-\d{2}$/.test(String(r[1])) && Number.isFinite(Date.parse(r[2]))
    && (r[0]==='fomc' || (r[0]==='cpi' && /^\d{4}-\d{2}$/.test(String(r[3]))));
  const rows = [], src = {};
  ['fomc','cpi'].forEach(k=>{
    const mine = got.filter(r=>okRow(r) && r[0]===k).sort((p,q)=>p[1]<q[1]?-1:p[1]>q[1]?1:0);
    const fall = MTL_EVENTS.filter(e=>e[0]===k);
    if (!mine.length){ rows.push(...fall); src[k] = null; return; }
    const first = mine[0][1], last = mine[mine.length-1][1], s = ev.sources && ev.sources[k];
    rows.push(...fall.filter(e=>e[1]<first), ...mine, ...fall.filter(e=>e[1]>last));
    src[k] = s && s.fetchedAt || null;
  });
  return {rows: rows.sort((p,q)=>Date.parse(p[2])-Date.parse(q[2])), src};
}
function mtlEvents(M, now){
  const R = mtlEventRows(M);
  const list = R.rows.map(e=>({kind:e[0], day:e[1], at:Date.parse(e[2]), month:e[3]||null, name:mtlEventName(e), reflected:mtlEventReflected(e, M)}));
  const passed = list.filter(e=>e.at<=now), next = list.find(e=>e.at>now) || null;
  const waiting = passed.filter(e=>!e.reflected && now-e.at < 21*86400000);   // 3주 넘게 안 들어오면 표에서 뺀다(오래됨 표시가 맡는다)
  // 일정이 60일 안에 끝나면 알린다 — 받기가 멈춘 채 예비 일정까지 끝나면 이벤트 직후 검토가 조용히 멈춘다
  const last = list[list.length-1], ends = last && last.at - now < 60*86400000 ? {day:last.day} : null;
  return {list, passed, next, waiting, ends, rows:R.rows, src:R.src};
}
// 연준 결정일 — 목표범위가 바뀐 날(적용일)의 바로 앞 FOMC 둘째 날. 일정표에 없으면(긴급 결정) 적용일 전날.
function mtlFedDecisionDay(changedAt, rows){
  if (!changedAt) return null;
  const hit = (rows || MTL_EVENTS).filter(e=>e[0]==='fomc' && e[1]<changedAt && e[1]>=mtlAddDays(changedAt,-4)).pop();
  return hit ? hit[1] : mtlAddDays(changedAt,-1);
}
// 원/달러 일봉(Yahoo KRW=X) → 날짜·종가·하루 변동(%)
function mtlBarDay(t){ return new Date((Number(t)+43200)*1000).toISOString().slice(0,10); }
function mtlFxBars(d){
  if (!d || !d.success || !Array.isArray(d.bars)) return null;
  const by = new Map();
  d.bars.filter(b=>b && b.complete!==false && Number.isFinite(Number(b.c)) && Number(b.c)>0).forEach(b=>by.set(mtlBarDay(b.t), Number(b.c)));
  const days = [...by.keys()].sort(), out = [];
  days.forEach((day,k)=>{ const c = by.get(day), p = k ? by.get(days[k-1]) : null; out.push({day, c, chg: p>0 ? (c/p-1)*100 : null}); });
  return out.length>=2 ? out : null;
}
// 10년물 기준선 — 두 관측 연속 위면 켜짐. 켜진·꺼진 날(그 전환을 확인한 날)도 돌려준다(이벤트 직후 검토).
function mtlT10State(obs, line){
  const xs = (obs||[]).filter(o=>Number.isFinite(o.v));
  const on = k => k>=1 && xs[k].v>line && xs[k-1].v>line;
  let flips = [];
  for (let k=2; k<xs.length; k+=1) if (on(k)!==on(k-1)) flips.push({day:xs[k].day, on:on(k)});
  const last = xs.length-1;
  return {on: last>=1 && on(last), flips, v: last>=0 ? xs[last].v : null, day: last>=0 ? xs[last].day : null};
}

// ── 트리거(스펙 5·7.4 + 고친 곳 ④⑥⑦) — 지금 자료로 켜졌나. cut = 이번 주 정기 검토가 본 마지막 날(지난 금요일) ──
function mtlTriggers(M, fxBars, cut, cfg, now){
  const out = [];
  // 10년물: 최신 두 관측(오래된 자료면 판단 보류)
  const s10 = M && M.series && M.series.DGS10;
  const stale10 = s10 ? (now - Date.parse(s10.date+'T00:00:00Z'))/86400000 > (Number(s10.staleDays)||7) : true;
  const t10 = s10 ? mtlT10State([{day:s10.prevDate, v:Number(s10.prevValue)},{day:s10.date, v:Number(s10.value)}], cfg.t10Line) : {on:false};
  out.push({key:'t10', on:!!t10.on && !stale10, dir:1, label:`10년물 ${cfg.t10Line}% 위`,
    off: !s10 ? '10년물 자료 없음' : stale10 ? '10년물 자료가 오래돼 판단 보류'
      : Number(s10.value)>cfg.t10Line ? `10년물 ${Number(s10.value).toFixed(2)}% — 기준선 위 첫 관측(두 번 이어지면 켜짐)` : `10년물 ${Number(s10.value).toFixed(2)}% — 기준선 ${cfg.t10Line}% 아래`,
    undo:`10년물이 ${cfg.t10Line}% 아래로 오면 빠집니다`});
  // 원/달러: 이번 검토 기간(cut 뒤)의 하루 변동 — 가장 최근 급변의 방향
  if (fxBars === undefined) out.push({key:'fx', on:false, label:'원/달러 급변', off:'원/달러 확인 중'});
  else if (!fxBars) out.push({key:'fx', on:false, label:'원/달러 급변', off:'원/달러 일봉을 받지 못해 판단 보류'});
  else {
    const shock = fxBars.filter(b=>b.day>cut && Number.isFinite(b.chg) && Math.abs(b.chg)>=cfg.fxDayPct).pop();
    out.push({key:'fx', on:!!shock, dir:shock && shock.chg<0 ? -1 : 1, day:shock && shock.day,
      label: shock ? `원/달러 ${shock.chg>0?'급등':'급락'}(${shock.chg>0?'+':'−'}${Math.abs(shock.chg).toFixed(1)}%)` : '원/달러 급변',
      off:`이번 주 하루 변동이 ${cfg.fxDayPct}% 안`, undo:'다음 정기 검토(월요일) 뒤 빠집니다'});
  }
  // 연준: 이번 검토 기간의 결정(인상 +, 인하 −, 동결 0)
  const ft = M && M.fedTarget, dd = ft && ft.dir ? mtlFedDecisionDay(ft.changedAt, mtlEventRows(M).rows) : null;
  const onFed = !!(dd && dd>cut);
  out.push({key:'fed', on:onFed, dir:ft && ft.dir<0 ? -1 : 1, day:dd,
    label: onFed ? `연준 ${ft.dir>0?'인상':'인하'}` : '연준 금리 결정', off: ft ? '이번 주 연준 금리 변화 없음' : '연준 목표범위 자료 없음', undo:'다음 정기 검토(월요일) 뒤 빠집니다'});
  out.push({key:'cpi', on:false, label:'CPI 서프라이즈', off:'예상치 자료가 없어 끔'});
  // 한국은행: 이번 검토 기간에 기준금리 변화가 보였나(ECOS 일 자료에서 값이 바뀐 날 = 금융통화위원회 결정일, 인상 +, 인하 −).
  // 기간은 '결정이 보인 날'(shown)로 잰다 — 일 자료가 2~3일 늦게 들어와 결정일로만 재면 결정 주가 지난 뒤라 늘 꺼진다(2026-12-11 확인)
  const kb = mtlKrRate(M, now), onBok = !!(kb && !kb.stale && kb.dir && kb.shown && kb.shown>cut);
  out.push({key:'bok', on:onBok, dir:kb && kb.dir<0 ? -1 : 1, day:kb && kb.dir ? kb.changedAt : null,
    label: onBok ? `한국은행 ${kb.dir>0?'인상':'인하'}` : '한국은행 금리 결정',
    off: !kb ? '한국은행 기준금리 자료 없음' : kb.stale ? '한국은행 자료가 오래돼 판단 보류' : '이번 주 한국은행 금리 변화 없음', undo:'다음 정기 검토(월요일) 뒤 빠집니다'});
  return out;
}
// 한국은행 기준금리(서버 krRate, ECOS) — 자료 날짜가 MTL_BOK_STALE_DAYS 넘게 지났으면 stale(판단 보류·칸 흐리게). 없거나 꼴이 틀리면 null.
// shown = 결정이 보인 날: 결정일과 서버가 그 변화를 처음 본 날(seenAt, 한국 날짜) 중 늦은 날
function mtlKrRate(M, now){
  const kb = M && M.krRate;
  if (!kb || !Number.isFinite(Number(kb.now)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(kb.date))) return null;
  const changed = /^\d{4}-\d{2}-\d{2}$/.test(String(kb.changedAt)) ? kb.changedAt : null;
  const seen = changed && kb.seenAt && Number.isFinite(Date.parse(kb.seenAt)) ? mtlDayKey(Date.parse(kb.seenAt)) : null;
  return {...kb, now:Number(kb.now), changedAt:changed, shown: seen && seen>changed ? seen : changed,
    stale:(now - Date.parse(kb.date+'T00:00:00Z'))/86400000 > MTL_BOK_STALE_DAYS};
}
// 한 달 자료(YYYY-MM)가 지금(한국 날짜)보다 몇 달 앞인가 — 한국 CPI 는 다음 달 초에 나오니 보통 1~2
function mtlMonthsBehind(month, now){
  const [y, m] = String(month||'').split('-').map(Number), d = new Date(now);
  return y && m ? d.getFullYear()*12 + d.getMonth() + 1 - (y*12 + m) : Infinity;
}

// ── 국면(스펙 7.2·7.6) — 검토 날의 확정 국면·점수·강도 ──
function mtlRegime(M, fxBars, now, cfg){
  const wk = mtlWeek(now);
  const hist = M && Array.isArray(M.hist) ? M.hist.filter(h=>h && /^\d{4}-\d{2}-\d{2}$/.test(String(h.day))) : [];
  const days = hist.length ? hist.map(h=>mtlDayVerdict(h, h.day)) : (M ? [mtlDayVerdict(M, M.asOf)] : []);
  const latest = M ? mtlDayVerdict(M, null, now) : null;   // 지금 기준(오래된 카드 뺌) — 화면의 '지금 판정'
  const dayList = days.map(d=>d.day);
  const upTo = k => { let x = null; dayList.forEach(d=>{ if (d<=k) x = d; }); return x; };
  // 검토 날: 지난 금요일까지의 마지막 거래일 → 그 뒤 경제 이벤트·시장 트리거가 있었으면 그 날
  const regular = upTo(wk.cut) || dayList[0] || null;
  const ev = [];
  const E = mtlEvents(M, now);
  E.passed.forEach(e=>ev.push({day:e.day, name:e.name}));
  if (M && M.fedTarget && M.fedTarget.changedAt) ev.push({day:mtlFedDecisionDay(M.fedTarget.changedAt, E.rows), name:'연준 금리 결정'});
  const kb = mtlKrRate(M, now); if (kb && !kb.stale && kb.dir && kb.shown) ev.push({day:kb.shown, name:'한국은행 금리 결정'});
  (fxBars||[]).forEach(b=>{ if (Number.isFinite(b.chg) && Math.abs(b.chg)>=cfg.fxDayPct) ev.push({day:b.day, name:'원/달러 급변'}); });
  mtlT10State(hist.map(h=>({day:h.day, v:Number(h.t10)})), cfg.t10Line).flips.forEach(f=>ev.push({day:f.day, name:f.on?'10년물 기준선 위로':'10년물 기준선 아래로'}));
  let review = regular, by = null;
  ev.forEach(e=>{ if (!e.day || e.day<=wk.cut) return; const d = upTo(e.day); if (d && (!review || d>review)){ review = d; by = e; } });
  const conf = mtlConfirm(days, cfg.confirmN);
  const atReview = conf.filter(c=>c.day<=review).pop() || null, atLatest = conf[conf.length-1] || null;
  const dv = days.find(d=>d.day===review) || null;
  const regime = atReview && atReview.conf || 'n';
  let s = dv && dv.J ? (dv.G - dv.R)/dv.J : null, k = 0, mismatch = false, hold = null;
  if (!M) hold = '매크로 자료를 받지 못했습니다';
  else if (!latest || latest.light==='n') hold = '매크로 자료가 오래돼(정해진 기한 안에 새 관측 없음) 국면 기울기를 쉬었습니다';
  if (!hold && (regime==='g' || regime==='r') && s!=null){
    if ((regime==='g' && s<=0) || (regime==='r' && s>=0)) mismatch = true;
    else k = Math.min(1, Math.abs(s)/cfg.refScore);
  }
  const table = !hold && !mismatch && (regime==='g' || regime==='r') ? cfg.regime[regime] : null;
  const tilt = Object.fromEntries(MTL_KEYS.map(x=>[x, table ? (Number(table[x])||0)*k : 0]));
  const newConf = atLatest && atLatest.conf && atLatest.conf!==regime ? atLatest.conf : null;
  const pending = atLatest && atLatest.cand ? {to:atLatest.cand, run:atLatest.run, of:cfg.confirmN} : null;
  return {regime, s, k, tilt, mismatch, hold, review, regular, by, week:wk, latest, dayAtReview:dv, newConf, pending, events:E, days};
}

// ── 한 화면 몫 계산(소유주 범위) ──
function mtlScopeOf(ownerF){ return ownerF || '전체'; }
// 기준 비중은 범위(가구 전체·소유주)마다 {at, w} — 나중에 보유가 생긴 사람은 그 사람 몫만 새로 찍는다.
function mtlBaseFor(scope){
  const b = ((window._macroTilt||{}).base||{})[scope];
  return b && b.w ? {at:b.at, w:b.w} : null;
}
function mtlAnalysis(ownerF, now){
  now = Number.isFinite(now) ? now : Date.now();
  const cfg = mtlCfg(), chk = mtlCfgCheck(cfg), cur = mtlCurrent(ownerF);
  const M = typeof _trdMacro==='undefined' ? undefined : _trdMacro, fx = typeof _mtlFx==='undefined' ? undefined : _mtlFx;
  const base = mtlBaseFor(mtlScopeOf(ownerF));
  const reg = mtlRegime(M || null, fx, now, cfg);
  const trig = mtlTriggers(M || null, fx, reg.week.cut, cfg, now);
  const parts = [];
  if (MTL_KEYS.some(k=>Math.abs(reg.tilt[k])>1e-9)) parts.push({src:'regime', label:`${MTL_REGIME_WORD[reg.regime]} 국면`, tilt:reg.tilt});
  trig.filter(t=>t.on && cfg.trig[t.key]).forEach(t=>parts.push({src:t.key, label:t.label, tilt:Object.fromEntries(Object.entries(cfg.trig[t.key]).map(([k,v])=>[k, v*(t.dir||1)]))}));
  const ready = M!==undefined && !!M;
  const sug = base && chk.ok && ready ? mtlSuggest(base.w, parts, cfg) : null;
  const rows = MTL_KEYS.map(k=>{
    const c = cur.w[k], v = cur.val[k];
    const r = {k, label:MTL_LABEL[k], cur:c, val:v, base: base ? Number(base.w[k])||0 : null, sugg:null, tilt:null, judge:null, diff:null, diffKrw:null, src:[]};
    if (sug && sug.ok){
      r.base = sug.base[k]; r.sugg = sug.sugg[k]; r.tilt = sug.tilt[k]; r.src = sug.bySrc[k];
      r.diff = c - r.sugg; r.diffKrw = cur.total*r.diff/100;
      r.judge = Math.abs(r.diff) < cfg.minMove ? 'keep' : r.diff>0 ? 'over' : 'under';
      const cl = sug.clipped.find(x=>x.k===k); if (cl) r.clip = cl;
    }
    return r;
  });
  const flagged = rows.filter(r=>r.judge==='over' || r.judge==='under');
  return {ownerF, scope:mtlScopeOf(ownerF), cfg, chk, cur, base, M, fx, reg, trig, parts, sug, rows, flagged, ready, now};
}

// ── 기준 비중 찍기(고친 곳 ②) — 처음 볼 때 자동(보유가 있는데 기준이 없는 범위만), 그 뒤엔 '다시 찍기'로 모든 범위를 한 번에 ──
function mtlScopes(){ return ['전체', ...(typeof OWNERS!=='undefined' ? OWNERS : [])]; }
function mtlSnapshotAll(only){
  const at = mtlDayKey(Date.now()), out = {};
  (only || mtlScopes()).forEach(s=>{ const c = mtlCurrent(s==='전체' ? null : s); if (c.total>0) out[s] = {at, w:mtlRound1(c.w)}; });
  return out;
}
let _mtlSnapBusy = false, _mtlAutoTried = false, _mtlMsg = '';
function mtlCanWrite(){ return window._kvLoadState?.ext==='ready' && window._kvLoadState?.assets==='ready'; }
async function mtlSaveBase(only){
  if (_mtlSnapBusy || !mtlCanWrite()) return false;
  const snap = mtlSnapshotAll(only); if (!Object.keys(snap).length) return false;
  _mtlSnapBusy = true;
  const prev = window._macroTilt;
  window._macroTilt = {...(prev||{}), base: only ? {...((prev||{}).base||{}), ...snap} : snap};
  let res = {ok:false};
  try { res = await saveExtDataToKV(); } catch(e){ console.error('[macro tilt base]', e); }
  _mtlSnapBusy = false;
  if (!(res && res.ok) && !res.reverted) window._macroTilt = prev;   // 되돌리기는 저장 함수가 맡는다(_extRestore)
  _mtlMsg = res && res.ok ? 'saved' : 'fail';
  return !!(res && res.ok);
}
// 기준 비중이 아직 없으면 한 번 자동으로 찍는다(사용자가 고를 단계를 더하지 않는다 — preferences '추가 단계 싫음').
// 이번 세션에 시세를 한 번 확인하기 전에는 현재가가 없는 종목(0 원)이 있으면 기다린다 — 0 원으로 찍히면 비중이 틀린다.
function mtlAutoBase(){
  if (_mtlAutoTried || _mtlSnapBusy || !mtlCanWrite()) return;
  const held = (typeof pfolioData!=='undefined' && pfolioData || []).filter(i=>i && (i.qty||0)>0);
  const pr = (window._dataFreshness||{}).prices || {};
  const checked = typeof FIN_SESSION_ID!=='undefined' && pr.session===FIN_SESSION_ID && pr.ok;
  if (!held.length || (!checked && held.some(i=>i.grp!=='현금' && !(Number(i.curP)>0)))) return;
  const missing = mtlScopes().filter(s=>!mtlBaseFor(s) && mtlCurrent(s==='전체' ? null : s).total>0);
  if (!missing.length) return;
  _mtlAutoTried = true;
  setTimeout(()=>{ mtlSaveBase(missing).then(ok=>{ if (ok) _mtlAutoTried = false; trdRerender(); }); }, 0);
}
async function mtlRebase(){
  const ok = await mtlSaveBase();
  if (typeof showToast==='function') showToast(ok ? '지금 보유 비중을 기준 비중으로 찍었습니다' : '기준 비중을 저장하지 못했습니다', ok ? 'success' : 'error');
  trdRerender();
}
// 분류 고치기 — 자동(빈 값)이면 지운다
async function mtlSetCls(key, k){
  key = String(key||'').toUpperCase(); if (!key) return;
  const prev = window._macroTilt, cls = {...((prev||{}).cls||{})};
  if (MTL_KEYS.includes(k)) cls[key] = k; else delete cls[key];
  window._macroTilt = {...(prev||{}), cls};
  let res = {ok:false};
  try { res = await saveExtDataToKV(); } catch(e){ console.error('[macro tilt cls]', e); }
  if (!(res && res.ok) && !res.reverted) window._macroTilt = prev;
  trdRerender();
}

// ── 자료 불러오기 — 매크로(/api/macro, 매크로 화면과 같은 캐시)와 원/달러 일봉(/api/price?type=ohlcv, KRW=X) ──
let _mtlFx, _mtlFxBusy = false;
async function mtlLoadFx(){
  if (_mtlFx!==undefined || _mtlFxBusy) return;
  _mtlFxBusy = true;
  try { const r = await authFetch('/api/price?type=ohlcv&tkr=KRW%3DX&range=1mo'); _mtlFx = mtlFxBars(await r.json().catch(()=>null)); }
  catch(e){ _mtlFx = null; }
  finally { _mtlFxBusy = false; }
  trdRerender();
}
function mtlLoad(){ if (typeof trdLoadMacro==='function') trdLoadMacro(); mtlLoadFx(); mtlAutoBase(); }

// ── 화면 ──
function mtlPct(v, d=1){ return Number.isFinite(v) ? v.toFixed(d)+'%' : '—'; }
function mtlPp(v){ if (!Number.isFinite(v)) return '—'; const r = Math.round(v*10)/10; return r===0 ? '0' : `${r>0?'+':'−'}${Math.abs(r).toFixed(1)}%p`; }
function mtlMd(day){ if (!day) return '—'; const [, m, d] = String(day).split('-').map(Number); return `${m}/${d}`; }
function mtlMdw(day){ if (!day) return '—'; const t = new Date(day+'T00:00:00Z'); return `${mtlMd(day)}(${'일월화수목금토'[t.getUTCDay()]})`; }
function mtlKstTime(t){ const d = new Date(t); return `${d.getMonth()+1}/${d.getDate()}(${'일월화수목금토'[d.getDay()]}) ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`; }
const MTL_JUDGE = {over:['과다','is-over'], under:['부족','is-under'], keep:['유지','']};

// 핵심 숫자 여섯(스펙 3절) — 지표마다 자기 날짜·출처·한 줄 설명. 못 받은 값은 '—'.
function mtlNumsHtml(a){
  const M = a.M || null, S = M && M.series || {}, E = a.reg.events;
  const tile = (name, value, meta, extra, what, cls='') => `<div class="mtl-num${cls}"><span class="mtl-num-name">${name}</span><b class="cb-num">${value}</b><small>${meta}</small>${extra?`<small class="mtl-num-x">${extra}</small>`:''}<small class="mtl-num-what">${what}</small></div>`;
  const ft = M && M.fedTarget, fedWait = E.waiting.some(e=>e.kind==='fomc');
  const dd = ft && ft.changedAt ? mtlFedDecisionDay(ft.changedAt, E.rows) : null;
  const fed = ft ? tile('연준 기준금리', `${ft.lo.toFixed(2)}~${ft.hi.toFixed(2)}%`, `중간 ${ft.mid.toFixed(2)}% · ${mtlMd(ft.date)} · FRED 목표범위`,
      fedWait ? '<b class="is-wait">결정 반영 대기</b>' : ft.dir ? `${mtlMd(dd)} ${Math.abs(ft.hi-(ft.prevHi||ft.hi)).toFixed(2)}%p ${ft.dir>0?'인상':'인하'}` : '최근 1년 변화 없음',
      '미국 정책 금리 — 오르면 주식·채권 값에 부담', fedWait?' is-wait':'')
    : tile('연준 기준금리','—','FRED 목표범위','', '미국 정책 금리 — 오르면 주식·채권 값에 부담');
  const s10 = S.DGS10;
  const t10 = s10 ? tile('미 국채 10년물', `${Number(s10.value).toFixed(2)}%`, `${mtlMd(s10.date)} · FRED DGS10`, `기준선 ${a.cfg.t10Line}% ${s10.value>a.cfg.t10Line?'위':'아래'}`, '미국 장기 금리 — 오르면 주식 밸류에이션에 부담')
    : tile('미 국채 10년물','—','FRED DGS10','','미국 장기 금리 — 오르면 주식 밸류에이션에 부담');
  const fxL = a.fx && a.fx[a.fx.length-1];
  const fx = fxL ? tile('원/달러', `${Math.round(fxL.c).toLocaleString()}원`, `${mtlMd(fxL.day)} 종가 · Yahoo KRW=X`, Number.isFinite(fxL.chg) ? `하루 ${fxL.chg>=0?'+':'−'}${Math.abs(fxL.chg).toFixed(1)}%` : '', '오르면 달러 자산의 원화 값이 커짐')
    : tile('원/달러', '—', a.fx===undefined ? '불러오는 중' : 'Yahoo KRW=X 받지 못함', '', '오르면 달러 자산의 원화 값이 커짐');
  const cpi = M && M.cpi, cpiWait = E.waiting.find(e=>e.kind==='cpi');
  const cpiT = cpi && Number.isFinite(cpi.yoy) ? tile('미국 CPI', `${cpi.yoy.toFixed(2)}%`, `${Number(cpi.month.slice(5))}월분 · FRED CPIAUCNS`,
      cpiWait ? `<b class="is-wait">${Number(cpiWait.month.slice(5))}월분 반영 대기</b>` : Number.isFinite(cpi.prevYoy) ? `지난 12개월 · 앞 달 ${cpi.prevYoy.toFixed(2)}%` : '지난 12개월',
      '미국 물가 — 오르면 금리 인상 압력', cpiWait?' is-wait':'')
    : tile('미국 CPI','—','FRED CPIAUCNS','','미국 물가 — 오르면 금리 인상 압력');
  // 한국 CPI·한국은행 기준금리 — 한국은행 ECOS(서버가 GitHub 예약 실행에서 받는다). 새 자료가 안 들어오면 흐리게(통계표가 바뀌었을 수 있다 —
  // 국가데이터처가 2026-12-31 소비자물가 기준을 2025=100 으로 바꾼다). CPI 상승률은 미국 칸처럼 지수로 계산한 소수 둘째 자리.
  const kc = M && M.krCpi, kcOld = !!kc && mtlMonthsBehind(kc.month, a.now) >= 3;
  const krCpiT = kc && Number.isFinite(kc.yoy) ? tile('한국 CPI', `${kc.yoy.toFixed(2)}%`, `${Number(kc.month.slice(5))}월분 · 한국은행 ECOS`,
      kcOld ? '새 달 자료가 들어오지 않음' : Number.isFinite(kc.prevYoy) ? `지난 12개월 · 앞 달 ${kc.prevYoy.toFixed(2)}%` : '지난 12개월',
      '한국 물가 — 오르면 금리 인하가 어려움', kcOld ? ' is-off' : '')
    : tile('한국 CPI','—','한국은행 ECOS','','한국 물가 — 오르면 금리 인하가 어려움');
  const kb = mtlKrRate(M, a.now);
  const krRateT = kb ? tile('한국은행 기준금리', `${kb.now.toFixed(2)}%`, `${mtlMd(kb.date)} · 한국은행 ECOS`,
      kb.stale ? '자료가 오래됨' : kb.dir && kb.changedAt && Number.isFinite(Number(kb.prev)) ? `${mtlMd(kb.changedAt)} ${Math.abs(kb.now-Number(kb.prev)).toFixed(2)}%p ${kb.dir>0?'인상':'인하'}` : '최근 1년 변화 없음',
      '한국 정책 금리 — 오르면 주식에 부담', kb.stale ? ' is-off' : '')
    : tile('한국은행 기준금리','—','한국은행 ECOS','','한국 정책 금리 — 오르면 주식에 부담');
  return `<div class="mtl-nums">${fed}${t10}${fx}${cpiT}${krCpiT}${krRateT}</div>`;
}
// 자산군 한 줄의 근거(어느 몫이 국면·트리거에서 왔나)와 생각이 바뀌는 조건
function mtlWhyHtml(r, a){
  const reg = a.reg, sug = a.sug, cfg = a.cfg;
  const bits = (r.src||[]).map(x=>`${cbEsc(x.label)} ${x.v>0?'+':'−'}${Math.abs(x.v).toFixed(1)}`);
  const drift = Number.isFinite(r.base) ? r.cur - r.base : null;
  if (Number.isFinite(drift) && Math.abs(drift)>=0.5) bits.push(`기준보다 ${drift>0?'+':'−'}${Math.abs(drift).toFixed(1)}%p 움직임`);
  if (r.clip) bits.push(r.clip.why==='zero' ? '보유가 없어 줄이지 않음' : r.clip.why==='cashFloor' ? `현금 하한 ${cfg.cashFloor}%` : r.clip.why==='floor' ? `하한 ${cfg.floor}%` : `상한 ${cfg.cap}%`);
  const ifs = [];
  (r.src||[]).forEach(x=>{
    if (x.src==='regime') ifs.push(`판정이 바뀌어 ${cfg.confirmN}번 이어지면 국면 몫이 바뀝니다`);
    else { const t = a.trig.find(y=>y.key===x.src); if (t && t.undo) ifs.push(`${({fx:'원/달러 몫은 ', fed:'연준 몫은 ', bok:'한국은행 몫은 '})[t.key]||''}${t.undo}`); }
  });
  if (r.k==='etc') ifs.push('기울기 표에 없는 자산이라 매크로로 기울이지 않습니다');
  else if (!ifs.length && r.judge==='keep') ifs.push(`현재와 제안이 ${cfg.minMove}%p 넘게 벌어지면 과다·부족으로 바뀝니다`);
  else if (!ifs.length && Number.isFinite(drift) && Math.abs(drift)>=cfg.minMove) ifs.push('평가액이 기준 쪽으로 돌아오거나 기준 비중을 다시 찍으면 유지로 바뀝니다');
  // 생각이 바뀌는 조건은 문장마다 한 줄(2026-12-10 소연 '근거 설명 문장 줄바꿈') — ' · '로 이으면 칸 끝에서 문장 중간이 끊겼다
  const lines = [...new Set(ifs)];
  return `<b>${bits.length ? bits.join(' · ') : '기울기 없음'}</b>${lines.length ? lines.map(t=>`<small>${cbEsc(t)}</small>`).join('') : '<small>—</small>'}`;
}
// 머리 두 줄 — 확정 국면·지금 판정·점수·강도·트리거(켜짐/꺼짐), 그리고 축소·설정 오류·전환 대기
function mtlHeadHtml(a){
  const reg = a.reg, L = reg.latest, d = reg.dayAtReview, cfg = a.cfg;
  const chip = (txt, cls='') => `<span class="mtl-chip${cls}">${txt}</span>`;
  const word = MTL_REGIME_WORD;
  const tone = x => x==='r' ? ' is-dn' : x==='g' ? ' is-up' : '';
  const on = a.trig.filter(t=>t.on), off = a.trig.filter(t=>!t.on);
  const counts = L ? `유리 ${L.G} · 불리 ${L.R} · 중립 ${Math.max(0,L.J-L.G-L.R)} <span class="mtl-dim">(반영 ${L.J}${L.staleOut?` · 오래돼 뺌 ${L.staleOut}`:''})</span>` : '';
  const line1 = `<div class="mtl-state">
      <span>확정 국면 ${chip(word[reg.regime]||'—', tone(reg.regime))}</span>
      <span>지금 판정 <b>${L ? word[L.light] : '—'}</b>${counts ? ` · ${counts}` : ''}</span>
      ${L && L.drivers.length ? `<span>이끈 지표 ${L.drivers.map(n=>`<b>${cbEsc(n)}</b>`).join(' · ')}</span>` : ''}
      <span>점수 <b class="cb-num">${Number.isFinite(reg.s) ? (reg.s>=0?'+':'−')+Math.abs(reg.s).toFixed(2) : '—'}</b> · 강도 <b class="cb-num">${Number.isFinite(reg.s) && Number.isFinite(reg.k) ? reg.k.toFixed(2) : '—'}</b></span>
      <span>켜진 트리거 ${on.length ? on.map(t=>chip(cbEsc(t.label),' is-on')).join('') : '<span class="mtl-dim">없음</span>'}</span>
    </div>
    <div class="mtl-off">꺼짐: ${off.map(t=>`${cbEsc(MTL_TRIG_WORD[t.key]||t.label)}(${cbEsc(t.off)})`).join(' · ')}</div>`;
  const notes = [];
  if (!a.chk.ok) notes.push(`설정 오류로 제안하지 않았습니다 — ${cbEsc(a.chk.errors.join(' · '))}`);
  // 자료를 통째로 못 받은 건 표 위 안내(mtl-empty)가 말한다 — 머리에서 같은 말을 두 번 하지 않는다(2026-12-10 전면 검수)
  if (reg.hold && a.M) notes.push(cbEsc(reg.hold));
  if (reg.events.ends){ const [y, m, d] = reg.events.ends.day.split('-').map(Number); notes.push(`경제 이벤트 일정(FOMC·미국 CPI)이 ${y}년 ${m}월 ${d}일까지만 있습니다 — 일정 받기(연준·미국 노동통계국)가 멈췄는지 확인이 필요합니다`); }
  if (reg.mismatch) notes.push(`확정 국면(${word[reg.regime]})과 점수 부호가 어긋나 국면 기울기를 0 으로 뒀습니다`);
  if (reg.newConf) notes.push(`판정이 '${word[reg.newConf]}'(으)로 확정됐습니다 — 다음 검토(${mtlMdw(reg.week.next)})에 반영합니다`);
  else if (reg.pending) notes.push(`판정 전환 대기 중 — '${word[reg.pending.to]}' ${reg.pending.run}/${reg.pending.of}번`);
  const sg = a.sug;
  if (sg && sg.ok && sg.scaleMax) notes.push(`한도에 걸려 기울기를 ${Math.round(sg.scaleMax.f*100)}%로 줄였습니다 · ${cbEsc(MTL_LABEL[sg.scaleMax.k])} ${mtlPp(sg.scaleMax.raw)} > 한도 ${sg.scaleMax.max}%p`);
  if (sg && sg.ok && sg.clipped.length) notes.push(`${sg.clipped.map(c=>cbEsc(MTL_LABEL[c.k])+(c.why==='zero'?'은 보유가 없어 줄이지 않았고':c.why==='cap'?` 상한 ${cfg.cap}%`:c.why==='cashFloor'?` 현금 하한 ${cfg.cashFloor}%`:` 하한 ${cfg.floor}%`)).join(' · ')} — 그만큼 반대쪽도 비례로 덜 움직였습니다`);
  return line1 + (notes.length ? `<div class="mtl-notes">${notes.map(n=>`<p>${n}</p>`).join('')}</div>` : '');
}
function mtlTableHtml(a){
  const has = a.sug && a.sug.ok;
  const head = `<div class="mtl-tr mtl-th" aria-hidden="true"><span>자산군</span><span class="r">기준</span><span class="r">현재</span><span class="r">제안</span><span class="r">기울기</span><span>판단</span><span class="r">넣을 돈</span><span>근거 · 생각이 바뀌는 조건</span></div>`;
  const row = r => {
    const j = r.judge ? MTL_JUDGE[r.judge] : null;
    const amt = j && r.judge!=='keep' && Number.isFinite(r.diffKrw) ? `<small title="제안보다 ${cbDisp(Math.abs(r.diffKrw))} ${r.diffKrw>0?'많음':'적음'}">${cbDisp(Math.abs(r.diffKrw))}</small>` : '';
    return `<div class="mtl-tr${r.judge && r.judge!=='keep' ? ' is-flag' : ''}">
      <span class="mtl-name" data-tip="${cbEsc(MTL_TIP[r.k])}"><i style="background:${mtlColor(r.k)}"></i>${cbEsc(r.label)}</span>
      <span class="cb-num r">${mtlPct(r.base)}</span><span class="cb-num r">${mtlPct(r.cur)}</span>
      <span class="cb-num r"><b>${mtlPct(r.sugg)}</b></span><span class="cb-num r">${has ? mtlPp(r.tilt) : '—'}</span>
      <span class="mtl-judge">${j ? `<em class="mtl-j ${j[1]}">${j[0]}</em>${amt}` : '—'}</span>
      <span class="cb-num r" id="fin-nm-${r.k}">—</span>
      <span class="mtl-why">${has ? mtlWhyHtml(r, a) : '<small>—</small>'}</span>
    </div>`;
  };
  return `<div class="mtl-table" role="table" aria-label="자산군별 기준·현재·제안 비중">${head}${a.rows.map(row).join('')}</div>`;
}
// 분류 보기·고치기 — 종목마다 자동 분류와 근거, 바꾸기(자동으로 되돌리기 포함)
let _mtlClsOpen = false;
function mtlClsHtml(a){
  const by = new Map();
  a.cur.items.filter(x=>x.i.grp!=='현금').forEach(x=>{ const key = mtlTkrKey(x.i); const o = by.get(key) || {key, i:x.i, val:0, ks:new Map(), why:x.why, fixed:x.fixed}; o.val += x.val; o.ks.set(x.k, (o.ks.get(x.k)||0)+x.val); by.set(key, o); });
  const list = [...by.values()].sort((p,q)=>q.val-p.val);
  const count = MTL_KEYS.map(k=>[k, list.filter(o=>[...o.ks.keys()].includes(k)).length]).filter(([,n])=>n>0);
  const ro = typeof isMobileLayout==='function' && isMobileLayout();
  const body = list.map(o=>{
    const ks = [...o.ks.entries()].sort((p,q)=>q[1]-p[1]).map(([k,v])=>o.ks.size>1 ? `${MTL_LABEL[k]} ${Math.round(v/o.val*100)}%` : MTL_LABEL[k]).join(' · ');
    const sel = ro ? '' : `<select class="cb-input" aria-label="${cbEsc(o.i.name||o.key)} 분류" onchange="mtlSetCls('${cbEsc(o.key)}',this.value)"><option value="">자동</option>${MTL_KEYS.map(k=>`<option value="${k}"${o.fixed && o.ks.has(k) ? ' selected' : ''}>${MTL_LABEL[k]}</option>`).join('')}</select>`;
    return `<div class="mtl-cls-row"><span class="mtl-cls-nm" title="${cbEsc(o.i.name||o.key)}">${cbEsc(o.i.name||o.key)}<small>${cbEsc(o.key)}</small></span><span class="cb-num r">${cbDisp(o.val)}</span><span>${cbEsc(ks)}<small>${cbEsc(o.why)}</small></span><span>${sel}</span></div>`;
  }).join('');
  return `<details class="mtl-cls"${_mtlClsOpen?' open':''} ontoggle="_mtlClsOpen=this.open"><summary><span>종목 분류 · ${count.map(([k,n])=>`${cbEsc(MTL_LABEL[k])} ${n}`).join(' · ') || '보유 종목 없음'}</span><span class="mtl-link">분류 보기·고치기</span></summary>
    <div class="mtl-cls-head" aria-hidden="true"><span>종목</span><span class="r">평가액</span><span>자산군 · 근거</span><span>${ro?'':'바꾸기'}</span></div>${body}
    <small class="fin-disclaimer">현금은 통화로 정합니다(원화 = 현금·MMF, 외화 = 외화). 섞인 ETF 는 실제 투자 국가 몫대로 나눕니다(다른 화면과 같은 규칙). 바꾼 분류는 가족 모두에게 같습니다.</small></details>`;
}
function mtlCfgHtml(a){
  const c = a.cfg, row = (name, t) => `<tr><th>${name}</th>${MTL_KEYS.map(k=>`<td class="cb-num">${Number(t[k]||0) ? mtlPp(Number(t[k])) : '0'}</td>`).join('')}</tr>`;
  return `<details class="mtl-cfg"><summary><span class="mtl-link">기울기·한도 보기</span></summary><div class="mtl-cfg-scroll"><table class="mtl-cfg-t"><thead><tr><th></th>${MTL_KEYS.map(k=>`<th>${MTL_LABEL[k]}</th>`).join('')}</tr></thead><tbody>
    ${row('유리 국면(최대)', c.regime.g)}${row('불리 국면(최대)', c.regime.r)}${row(`10년물 ${c.t10Line}% 위`, c.trig.t10)}${row('원/달러 급등', c.trig.fx)}${row('연준 인상', c.trig.fed)}${row('한국은행 인상', c.trig.bok)}${row('CPI 예상 상회(꺼짐)', c.trig.cpi)}
    <tr><th>최대 기울기 폭</th>${MTL_KEYS.map(k=>`<td class="cb-num">±${c.maxTilt[k]}%p</td>`).join('')}</tr></tbody></table></div>
    <small class="fin-disclaimer">강도 = |점수| ÷ ${c.refScore}(1 이 최대) · 판정 전환은 ${c.confirmN}번 이어져야 확정 · 현금 하한 ${c.cashFloor}% · 한 자산군 상한 ${c.cap}% · 원/달러 급변 ${c.fxDayPct}% · ${c.minMove}%p 안이면 유지. 반대 방향(급락·인하)은 부호를 뒤집습니다. 기본값은 시작점일 뿐 최적값이라는 근거는 없습니다.</small></details>`;
}
function mtlCardHtml(ownerF){
  mtlLoad();
  const a = mtlAnalysis(ownerF), reg = a.reg;
  const scope = ownerF ? cbEsc(ownerF) : '가구 전체';
  const nextEv = reg.events.next;
  // 조각을 모아 ' · '로 잇는다 — 앞 조각이 비면 맨 앞에 점만 남던 것(2026-12-10 전면 검수)
  const right = [
    reg.review ? `${mtlMdw(reg.review)} 자료로 검토${reg.by ? ` <span class="mtl-dim">(${cbEsc(reg.by.name)} 뒤)</span>` : ''}` : '',
    `다음 검토 ${mtlMdw(reg.week.next)}`,
    nextEv ? `다음 이벤트 ${mtlKstTime(nextEv.at)} ${cbEsc(nextEv.name)}` : '',
    reg.events.waiting.length ? `<b class="is-wait">${cbEsc(reg.events.waiting.map(e=>e.name).join('·'))} 반영 대기</b>` : '',
  ].filter(Boolean).join(' · ');
  // 늘 같은 안내 글은 제목 옆 '읽는 법' 뒤로(사용자 결정 2026-12-10 A안) — 자료 못 받음·기준 없음 같은 상태 글은 카드에 그대로
  const note = cbNoteBtn('mtl', `<p>투자 권유가 아닙니다. 최종 판단은 본인이 합니다.</p><p>제안은 매주 월요일에 지난주 마지막 거래일 자료로 다시 계산합니다. 경제 이벤트나 시장 트리거가 생기면 그 직후에도 다시 계산합니다.</p><p>지금 비중이 제안과 ${a.cfg?a.cfg.minMove:mtlCfg().minMove}%p 넘게 다를 때만 '과다' 또는 '부족'으로 표시합니다.</p><p>판정은 매크로 화면 신호등을 그대로 씁니다. 공격이면 유리, 조심이면 중립, 방어면 불리입니다.</p><p>'넣을 돈' 칸은 아무것도 팔지 않고, 위 줄에 적은 앞으로 넣을 돈을 제안보다 모자란 자산군에 나눈 결과입니다. 지금 가격과 환율로 계산하며 저장하지 않습니다.</p><p>'금·코인 등'은 가상화폐, 금, 그리고 일본처럼 미국·한국 밖 나라 주식입니다. 매크로 신호로 비중을 바꾸지 않습니다.</p>`);
  const head = `<div class="fin-section-head"><span>매크로 비중 제안 <span style="color:var(--dim);font-weight:500">· ${scope}</span>${note}</span><small>${right}</small></div>`;
  if (a.M===undefined) return `<div class="cb-panel fin-section mtl">${head}${cbEmptyHtml('매크로 자료를 불러오는 중…','매크로 화면과 같은 FRED 지표로 국면을 판정합니다.',[])}</div>`;
  const ro = typeof isMobileLayout==='function' && isMobileLayout();
  const baseLine = a.base ? `기준 비중 · ${mtlMd(a.base.at)} 보유 비중을 찍어 둔 값`
    : !(a.cur.total>0) ? '보유 자산이 생기면 기준 비중을 찍습니다'
    : _mtlMsg==='fail' ? '기준 비중을 저장하지 못했습니다'
    : mtlCanWrite() ? '기준 비중을 찍는 중…' : '기준 비중이 아직 없습니다(데이터를 불러온 뒤 자동으로 찍습니다)';
  const canSnap = !ro && a.cur.total>0 && mtlCanWrite() && (a.base || _mtlMsg==='fail');
  const empty = !a.M ? '<p class="mtl-empty">매크로 자료를 받지 못해 제안을 비웠습니다 — 기준·현재 비중만 보입니다.</p>'
    : !a.base && a.cur.total>0 ? '<p class="mtl-empty">기준 비중이 없어 제안·기울기·판단을 비웠습니다.</p>'
    : a.sug && !a.sug.ok && a.sug.why==='base-sum' ? `<p class="mtl-empty">기준 비중 합계가 ${a.sug.sum}%라 제안하지 않았습니다 — 지금 비중으로 다시 찍으면 고쳐집니다.</p>` : '';
  const flagged = a.flagged.length ? `점검 필요 ${a.flagged.length}개 자산군` : (a.sug && a.sug.ok ? '모든 자산군 유지' : '');
  return `<div class="cb-panel fin-section mtl">${head}
    ${mtlHeadHtml(a)}
    ${mtlNumsHtml(a)}
    ${finNewMoneyBarHtml({monthlyDca:typeof finTargetAnalysis==='function' ? finTargetAnalysis(ownerF).monthlyDca : 0})}
    ${empty}${mtlTableHtml(a)}
    <div class="mtl-foot"><span>${baseLine}${canSnap ? ` <button type="button" class="cb-btn" onclick="mtlRebase()"${_mtlSnapBusy?' disabled':''}>${a.base ? '지금 비중으로 다시 찍기' : '지금 비중으로 찍기'}</button>` : ''}</span>${flagged ? `<b class="mtl-sum">${flagged}</b>` : ''}${mtlCfgHtml(a)}</div>
    ${mtlClsHtml(a)}
  </div>`;
}
// 홈 '자산 배분' — 지금 비중 막대 + 제안 눈금(매크로 비중 제안과 같은 값). 제안이 없으면 지금 비중만.
function mtlDashAllocHtml(ownerF){
  mtlLoad();
  const a = mtlAnalysis(ownerF);
  if (!(a.cur.total>0)) return `<p class="pro-empty">보유 자산이 생기면 매크로 제안과 견줘 보여 드립니다.</p>`;
  const has = a.sug && a.sug.ok;
  const list = a.rows.filter(r=>r.cur>0 || (has && r.sugg>0)).sort((p,q)=>q.cur-p.cur);
  const mx = Math.max(1, ...list.map(r=>Math.max(r.cur, has ? r.sugg : 0)));
  const body = list.map((r,k)=>{
    const bad = r.judge==='over' || r.judge==='under';
    const dr = has ? mtlPp(r.diff) : '—';
    return `<tr title="${cbEsc(r.label)} · 지금 ${r.cur.toFixed(1)}%${has?` · 제안 ${r.sugg.toFixed(1)}%`:''}"><td><span class="pro-nm"><i style="background:${mtlColor(r.k)}"></i>${cbEsc(r.label)}</span></td>`
      +`<td class="pro-wcell"><div class="pro-wbar" style="--k:${k}"><i style="width:${(r.cur/mx*100).toFixed(1)}%;background:${mtlColor(r.k)}"></i>${has && r.sugg>0 ? `<b style="left:${(r.sugg/mx*100).toFixed(1)}%"></b>` : ''}</div></td>`
      +`<td class="cb-num">${r.cur.toFixed(1)}%</td><td><span class="pro-chip${bad?' is-warn':''}">${dr}</span><span class="sr-only">${bad?' 점검 필요':''}${has?` 제안 ${r.sugg.toFixed(1)}%`:''}</span></td></tr>`;
  }).join('');
  const note = has ? `세로선 = 매크로 제안(${MTL_REGIME_WORD[a.reg.regime]||'—'} 국면) · ${a.cfg.minMove}%p 넘게 다르면 주황 · 점검 ${a.flagged.length}개`
    : a.M===undefined ? '매크로 자료를 불러오는 중' : !a.M ? '매크로 자료를 받지 못해 지금 비중만' : '기준 비중이 생기면 제안과 견줍니다';
  return `<table class="pro-t pro-alloc"><thead><tr><th>자산군</th><th class="l">지금 · 제안</th><th>지금</th><th>차이</th></tr></thead><tbody>${body}</tbody></table>`
    + `<p class="pro-note">${note} <button type="button" class="pro-link" onclick="switchView('rebal2')">리밸런싱 ›</button></p>`;
}
// 세금 화면 '줄일 때 세금이 적은 순서'(2026-12-10 사용자: 리밸런싱이 아니라 세금 쪽으로) — 매크로 제안에서 '과다'인 자산군만.
// 현금·외화는 팔 종목이 아니라 뺀다. 계산은 finTaxAwareSellPlan(세금 규칙은 세금 화면과 같은 cbTaxSummary) 그대로.
function mtlTaxSellHtml(ownerF){
  mtlLoad();
  const a = mtlAnalysis(ownerF);
  const reduce = a.rows.filter(r=>r.judge==='over' && r.k!=='cash' && r.k!=='fx' && r.diffKrw>=1)
    .map(r=>({key:r.k, label:r.label, color:mtlColor(r.k), amount:r.diffKrw}));
  const rows = a.cur.items.filter(x=>x.k!=='cash' && x.k!=='fx').map(x=>({i:x.i, val:x.val, gain:x.gain, cls:x.k}));
  const why = a.M===undefined ? '매크로 자료를 불러오는 중입니다.' : !a.M ? '매크로 자료를 받지 못해 줄일 자산군을 정하지 못했습니다.'
    : !(a.sug && a.sug.ok) ? '매크로 비중 제안이 아직 없습니다(기준 비중을 찍으면 생깁니다).' : '매크로 비중 제안에서 지금 줄일 쪽(과다)인 자산군이 없습니다.';
  return finTaxAwareSellHtml(reduce, rows, ownerF, why);
}
