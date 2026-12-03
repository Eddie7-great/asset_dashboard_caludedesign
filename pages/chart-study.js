// ── 투자 분석 > 차트 공부(chart2, 2026-11-25 시안) ──
// 내 종목의 일봉(Yahoo, /api/price?type=ohlcv) 위에 이동평균 20·60·120일·거래량·RSI(14)·MACD(12,26,9)를 그리고,
// 지표마다 '지금 무엇을 말하는지'를 쉬운 말로 적는다. 공부용이다 — 매매 신호로 쓰지 않는다는 문구를 유지한다.
// 계산은 아래 순수 함수(chsSma·chsEma·chsRsi·chsMacd·chsReadings)만 쓰고, 그리는 쪽은 그 결과를 그대로 옮긴다.
// 장중 봉(complete:false)은 버린다 — 앱의 다른 시세와 같은 '직전 종가' 기준이다.
// 2026-11-26 사용자 요청: 보유 종목 목록 대신 종목 검색(미국·국내), 지표 추가 — 가우시안 채널·볼린저(2σ)·RSI 다이버전스.
// 소유주 버튼은 '내 종목' 바로가기와 내 평균 매입가의 범위만 정한다.

let _chsTkr = null, _chsRange = '6M', _chsOwner = '전체', _chsFrame = 'D';
const _chsCache = {}, _chsErr = {};
let _chsLoading = null, _chsView = null;
// 검색한 종목 — {tkr, name, cur}. 검색어·오류·최근 검색은 메모리에만.
let _chsPickInfo = null, _chsQuery = '', _chsSearchErr = null, _chsSearchBusy = false;
const _chsRecent = [];
const CHS_RECENT_MAX = 3; // 최근 조회 3개 — 새로 보면 맨 앞, 가장 오래된 것이 빠진다(2026-11-26 사용자 요청)
// 겹쳐 그릴 지표(켜고 끄기) — 화면을 옮겨도 유지(메모리)
const _chsShow = {ma:true, gc:true, bb:false, div:true, sr:true, sig:true, ev:true};
// 가격 눈금 — 기본 선형, '로그' 버튼으로 바꾼다(2026-11-26 사용자 결정 — 봉 단위와 상관없이 기본 선형). 지표 계산은 그대로, 눈금만 바뀐다.
let _chsLog = false;
function chsLogToggle(){ _chsLog = !_chsLog; cbRenderChart(); cbRestoreFilterFocus('cb-chart2','data-chs-log','1'); }
// 로그 눈금 — 로그 공간에서 고르게 count 개를 잡아 1·1.2·1.5·2·2.5·3·4·5·6·8 ×10ⁿ 중 가까운 값으로 맞춘다(겹치면 하나만)
function chsLogTicks(lo, hi, count){
  const nice = [1,1.2,1.5,2,2.5,3,4,5,6,8,10], a = Math.log(lo), b = Math.log(hi), out = [];
  for (let k = 0; k <= count; k++){
    const v = Math.exp(a + (b-a)*k/count), p = Math.pow(10, Math.floor(Math.log10(v)));
    const r = nice.reduce((best,m)=>Math.abs(Math.log(m*p/v)) < Math.abs(Math.log(best/v)) ? m*p : best, p);
    if (r>=lo && r<=hi && !out.includes(+r.toPrecision(6))) out.push(+r.toPrecision(6));
  }
  return out;
}
const CHS_OVERLAYS = [['ma','이동평균'],['gc','가우시안 채널'],['bb','볼린저 2σ'],['div','다이버전스'],['sr','지지·저항'],['sig','신호'],['ev','실적·옵션']];
// 지지·저항 상자 — 좌우 lb·rb 봉보다 높은 고점(저항)·낮은 저점(지지)에서 시작해 ATR(14) × h 두께로 오른쪽으로 뻗고,
// 종가가 상자를 뚫고 나가면 거기서 끝난다. 아직 안 뚫린 상자는 kind 마다 최근 keep 개, 뚫린 상자는 minLen 봉 이상 버틴 것만.
const CHS_SR = {lb:10, rb:10, h:0.5, keep:3, minLen:15};
// 신호 화살표 — 좌우 lb·rb 봉의 저점(▲)·고점(▼) 가운데 '과하게 밀린·오른' 자리만:
// ▲ = 저가가 볼린저 하단 이하이거나 RSI ≤ rsiLo, ▼ = 고가가 볼린저 상단 이상이거나 RSI ≥ rsiHi.
// '바닥' = ▲ 이면서 (저가가 가우시안 채널 아래 띠 밖 + RSI ≤ rsiBottom)이거나 상승 다이버전스(Bull)가 끝난 봉 ±2.
// 오른쪽 rb 봉이 지나야 확정되므로 화살표는 늘 rb 봉 늦게 생긴다(지나간 자리에만 찍힌다).
const CHS_SIG = {lb:5, rb:5, rsiLo:40, rsiHi:60, rsiBottom:30};
// 옵션 가격대는 지금 가격 ±range% 안의 것만 그린다(트레이딩뷰 스크립트의 opRng 와 같은 뜻)
const CHS_OPT_PADR = 124; // 옵션 이름표가 들어가는 가격 눈금 칸 폭
const CHS_OPT_RANGE = 30;
// 가우시안 채널 기본 설정 — 트레이딩뷰에서 널리 쓰는 DonovanWall 판(Ehlers 가우시안 필터): 4겹 · 144봉 · 띠 배수 1.414
const CHS_GC = {poles:4, per:144, mult:1.414};
// RSI 다이버전스 — 트레이딩뷰 기본 'RSI Divergence' 설정: 고점·저점 좌우 5봉, 두 점 사이 5~60봉
const CHS_DIV = {lb:5, rb:5, min:5, max:60};
// 봉 단위(2026-11-25 사용자 요청) — 일봉·주봉·월봉은 Yahoo 가 그 단위로 준 봉 그대로, 년봉은 월봉을 해마다 묶는다.
// 지표의 '기간'은 봉 개수다: 주봉의 20선 = 20주 평균, RSI(14) = 최근 14주. 일봉 캐시 키는 티커 그대로(리스크 화면과 공유).
// unit = 봉 하나의 이름(일·주·개월·년), perYear = 1년에 봉이 몇 개인지(고점 찾는 구간), ranges = 보이는 봉 수.
const CHS_FRAMES = {
  D:{label:'일봉', unit:'일', interval:'1d', range:'2y', perYear:252, ranges:{'3M':['3개월',63],'6M':['6개월',126],'1Y':['1년',252]}, def:'6M',
     subs:['약 한 달','약 석 달','약 반년','약 10개월']},
  W:{label:'주봉', unit:'주', interval:'1wk', range:'10y', perYear:52, ranges:{'1Y':['1년',52],'3Y':['3년',156],'5Y':['5년',260]}, def:'3Y',
     subs:['약 5개월','약 1년 2개월','약 2년 3개월','약 4년']},
  M:{label:'월봉', unit:'개월', interval:'1mo', range:'max', perYear:12, ranges:{'5Y':['5년',60],'10Y':['10년',120],'ALL':['전체',9999]}, def:'10Y',
     subs:['약 1년 8개월','5년','10년','약 17년']},
  Y:{label:'년봉', unit:'년', interval:'1mo', range:'max', perYear:1, ranges:{'ALL':['전체',9999]}, def:'ALL',
     subs:['','','','']},
};
// 200선(2026-11-25 사용자 요청) — 가장 긴 흐름선. 색은 무채색(--ma-200)이라 오름·내림 봉 색과 겹치지 않는다.
const CHS_MA_N = [20,60,120,200];
function chsFrame(){ return CHS_FRAMES[_chsFrame] || CHS_FRAMES.D; }
// 이동평균 이름표 — 봉 단위를 따른다(20일선·20주선·20개월선·20년선)
function chsMaList(frame){
  const f = CHS_FRAMES[frame] || CHS_FRAMES.D;
  return CHS_MA_N.map((n,k)=>({n, label:`${n}${f.unit}선`, sub:f.subs[k], cls:'ma'+n}));
}
// 예전 이름 그대로 — 일봉 기준(리스크 화면·테스트가 쓰지 않아도 남겨 둔다)
const CHS_MA = chsMaList('D');

// ── 지표 계산(순수 함수) ──
function chsSma(values, n){
  const out = Array(values.length).fill(null); let sum = 0;
  for (let i = 0; i < values.length; i++){
    sum += values[i];
    if (i >= n) sum -= values[i-n];
    if (i >= n-1) out[i] = sum / n;
  }
  return out;
}
// 지수이동평균 — 첫 값은 처음 n개의 단순평균에서 시작한다(일반적인 정의).
function chsEma(values, n){
  const out = Array(values.length).fill(null); const k = 2/(n+1);
  let prev = null, start = values.findIndex(v=>v!=null);
  if (start < 0 || values.length - start < n) return out;
  let seed = 0; for (let i = start; i < start+n; i++) seed += values[i];
  prev = seed / n; out[start+n-1] = prev;
  for (let i = start+n; i < values.length; i++){ prev = values[i]*k + prev*(1-k); out[i] = prev; }
  return out;
}
// RSI(와일더 방식) — 오른 날 폭의 평균 ÷ 내린 날 폭의 평균으로 0~100.
function chsRsi(closes, n=14){
  const out = Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++){ const d = closes[i]-closes[i-1]; if (d>0) gain+=d; else loss-=d; }
  gain/=n; loss/=n;
  out[n] = loss===0 ? 100 : 100 - 100/(1+gain/loss);
  for (let i = n+1; i < closes.length; i++){
    const d = closes[i]-closes[i-1];
    gain = (gain*(n-1) + Math.max(d,0)) / n;
    loss = (loss*(n-1) + Math.max(-d,0)) / n;
    out[i] = loss===0 ? 100 : 100 - 100/(1+gain/loss);
  }
  return out;
}
function chsMacd(closes, fast=12, slow=26, sig=9){
  const ef = chsEma(closes, fast), es = chsEma(closes, slow);
  const macd = closes.map((_,i)=>ef[i]!=null&&es[i]!=null ? ef[i]-es[i] : null);
  const signal = chsEma(macd, sig);
  const hist = macd.map((m,i)=>m!=null&&signal[i]!=null ? m-signal[i] : null);
  return {macd, signal, hist};
}
// 마지막으로 짧은 선(a)이 긴 선(b)을 넘은 곳 — {kind:'golden'|'dead', ago:거래일 수} 또는 null
function chsLastCross(a, b){
  for (let i = a.length-1; i > 0; i--){
    if (a[i]==null||b[i]==null||a[i-1]==null||b[i-1]==null) break;
    const now = a[i]-b[i], before = a[i-1]-b[i-1];
    if (now>0 && before<=0) return {kind:'golden', ago:a.length-1-i, at:i};
    if (now<0 && before>=0) return {kind:'dead', ago:a.length-1-i, at:i};
  }
  return null;
}
// 가우시안 채널 — Ehlers 의 N겹 가우시안 필터를 (고가+저가+종가)/3 과 '하루 실제 움직임 폭(TR)'에 똑같이 걸고,
// 가운데 선 ± 필터한 TR × 배수로 띠를 만든다. 가운데 선이 직전 봉보다 높으면 오름(up).
// 필터는 앞 값을 이어 쓰는 식이라 처음 per 개 봉은 값이 안정되지 않는다 — 그 구간은 비운다(warm).
function chsGaussFilter(x, alpha, poles){
  const out = Array(x.length).fill(null), a1 = 1-alpha, c = [];
  for (let k = 1; k <= poles; k++){ let comb = 1; for (let j = 0; j < k; j++) comb = comb*(poles-j)/(j+1); c.push((k%2 ? 1 : -1)*comb*Math.pow(a1,k)); }
  const f = [];
  for (let i = 0; i < x.length; i++){
    let v = Math.pow(alpha,poles)*x[i];
    for (let k = 1; k <= poles; k++) v += c[k-1]*(i-k>=0 ? f[i-k] : x[0]);
    f.push(v); out[i] = v;
  }
  return out;
}
function chsGaussian(bars, cfg=CHS_GC){
  const n = bars.length, {poles, per, mult} = cfg;
  const empty = {mid:Array(n).fill(null), up:Array(n).fill(null), lo:Array(n).fill(null), rising:Array(n).fill(null), warm:per};
  if (n <= per + 2) return empty;
  const beta = (1-Math.cos(2*Math.PI/per)) / (Math.pow(1.414, 2/poles)-1);
  const alpha = -beta + Math.sqrt(beta*beta + 2*beta);
  const src = bars.map(b=>(b.h+b.l+b.c)/3);
  const tr = bars.map((b,i)=>i ? Math.max(b.h-b.l, Math.abs(b.h-bars[i-1].c), Math.abs(b.l-bars[i-1].c)) : b.h-b.l);
  const fm = chsGaussFilter(src, alpha, poles), ft = chsGaussFilter(tr, alpha, poles);
  const out = {mid:[], up:[], lo:[], rising:[], warm:per};
  for (let i = 0; i < n; i++){
    if (i < per){ out.mid.push(null); out.up.push(null); out.lo.push(null); out.rising.push(null); continue; }
    out.mid.push(fm[i]); out.up.push(fm[i]+ft[i]*mult); out.lo.push(fm[i]-ft[i]*mult); out.rising.push(fm[i] > fm[i-1]);
  }
  return out;
}
// 볼린저 밴드 — 20봉 평균 ± 2 × 표준편차(σ, 모집단 식 — 트레이딩뷰와 같음). z = 지금 가격이 평균에서 몇 σ 떨어졌나.
function chsBollinger(closes, n=20, k=2){
  const mid = chsSma(closes, n), up = [], lo = [], z = [], width = [];
  closes.forEach((c,i)=>{
    if (mid[i]==null){ up.push(null); lo.push(null); z.push(null); width.push(null); return; }
    let ss = 0; for (let j = i-n+1; j <= i; j++) ss += (closes[j]-mid[i])**2;
    const sd = Math.sqrt(ss/n);
    up.push(mid[i]+k*sd); lo.push(mid[i]-k*sd); z.push(sd>0 ? (c-mid[i])/sd : 0); width.push(mid[i]>0 ? 2*k*sd/mid[i]*100 : null);
  });
  return {mid, up, lo, z, width};
}
// 고점·저점(피벗) — i 의 값이 왼쪽 lb 개보다 크고 오른쪽 rb 개 이상(저점은 반대). 오른쪽 rb 개 봉이 지나야 확정된다.
function chsPivots(vals, lb, rb, kind){
  const out = [];
  for (let i = lb; i < vals.length-rb; i++){
    const v = vals[i]; if (v==null) continue;
    let ok = true;
    for (let j = i-lb; j <= i+rb && ok; j++){
      if (j===i) continue; const w = vals[j];
      if (w==null){ ok = false; break; }
      if (kind==='hi' ? (j<i ? w>=v : w>v) : (j<i ? w<=v : w<v)) ok = false;
    }
    if (ok) out.push(i);
  }
  return out;
}
// RSI 다이버전스(정규형) — 이어진 두 RSI 고점에서 가격은 더 높은데 RSI 는 더 낮으면 하락(bear),
// 두 RSI 저점에서 가격은 더 낮은데 RSI 는 더 높으면 상승(bull). 가격은 그 봉의 고가·저가로 잰다.
function chsDivergences(bars, rsi, cfg=CHS_DIV){
  const out = [];
  [['hi','bear'],['lo','bull']].forEach(([kind, word])=>{
    const pv = chsPivots(rsi, cfg.lb, cfg.rb, kind);
    for (let k = 1; k < pv.length; k++){
      const a = pv[k-1], b = pv[k], gap = b-a;
      if (gap < cfg.min || gap > cfg.max) continue;
      if (kind==='hi' && bars[b].h > bars[a].h && rsi[b] < rsi[a]) out.push({kind:word, a, b});
      if (kind==='lo' && bars[b].l < bars[a].l && rsi[b] > rsi[a]) out.push({kind:word, a, b});
    }
  });
  return out.sort((x,y)=>x.b-y.b);
}
// ATR(와일더) — 하루 실제 움직임 폭(TR)의 n봉 평균
function chsAtr(bars, n=14){
  const tr = bars.map((b,i)=>i ? Math.max(b.h-b.l, Math.abs(b.h-bars[i-1].c), Math.abs(b.l-bars[i-1].c)) : b.h-b.l);
  const out = Array(bars.length).fill(null); if (bars.length < n) return out;
  let a = 0; for (let i = 0; i < n; i++) a += tr[i]; a /= n; out[n-1] = a;
  for (let i = n; i < bars.length; i++){ a = (a*(n-1)+tr[i])/n; out[i] = a; }
  return out;
}
// 빈칸(null)을 건너뛰는 단순 평균 — 창 안에 빈칸이 있으면 비운다(RSI 신호선용)
function chsSmaNull(values, n){
  return values.map((v,i)=>{
    if (i < n-1) return null; let s = 0;
    for (let j = i-n+1; j <= i; j++){ if (values[j]==null) return null; s += values[j]; }
    return s/n;
  });
}
// 지지·저항 상자 — [{kind:'res'|'sup', i:시작 봉, top, bot, end:뚫린 봉(없으면 null)}], 시작 순
function chsZones(bars, atr, cfg=CHS_SR){
  const zones = [];
  [['hi','res'],['lo','sup']].forEach(([kind, z])=>{
    chsPivots(bars.map(b=>kind==='hi'?b.h:b.l), cfg.lb, cfg.rb, kind).forEach(i=>{
      const a = atr[i]; if (a==null) return;
      const top = z==='res' ? bars[i].h : bars[i].l + a*cfg.h, bot = z==='res' ? bars[i].h - a*cfg.h : bars[i].l;
      let end = null;
      for (let j = i+cfg.rb+1; j < bars.length; j++){
        if (z==='res' ? bars[j].c > top : bars[j].c < bot){ end = j; break; }
      }
      zones.push({kind:z, i, top, bot, end});
    });
  });
  const live = k => zones.filter(x=>x.kind===k && x.end==null).slice(-cfg.keep);
  const keep = new Set([...live('res'), ...live('sup'), ...zones.filter(x=>x.end!=null && x.end-x.i >= cfg.minLen)]);
  return zones.filter(x=>keep.has(x)).sort((a,b)=>a.i-b.i);
}
// 신호 화살표 — [{i, kind:'buy'|'sell', bottom:bool}], 봉 순
function chsSignals(bars, ind, cfg=CHS_SIG){
  const out = [], {rsi, bb, gc} = ind;
  chsPivots(bars.map(b=>b.l), cfg.lb, cfg.rb, 'lo').forEach(i=>{
    const deep = (bb.lo[i]!=null && bars[i].l <= bb.lo[i]) || (rsi[i]!=null && rsi[i] <= cfg.rsiLo);
    if (!deep) return;
    const outside = gc.lo[i]!=null && bars[i].l < gc.lo[i] && rsi[i]!=null && rsi[i] <= cfg.rsiBottom;
    const bull = (ind.div||[]).some(d=>d.kind==='bull' && Math.abs(d.b-i) <= 2);
    out.push({i, kind:'buy', bottom: outside || bull});
  });
  chsPivots(bars.map(b=>b.h), cfg.lb, cfg.rb, 'hi').forEach(i=>{
    const hot = (bb.up[i]!=null && bars[i].h >= bb.up[i]) || (rsi[i]!=null && rsi[i] >= cfg.rsiHi);
    if (hot) out.push({i, kind:'sell', bottom:false});
  });
  return out.sort((a,b)=>a.i-b.i);
}
// 실적 발표일 'YYYY-MM-DD' → 그 날짜가 들어 있는 봉 번호(없으면 -1). 일봉은 그날 또는 다음 거래일, 주·월봉은 그 기간.
function chsBarAt(bars, date, frame){
  const t = Date.UTC(+date.slice(0,4), +date.slice(5,7)-1, +date.slice(8,10))/1000;
  if (frame==='D') return bars.findIndex(b=>Math.floor(b.t/86400) >= t/86400);
  const key = chsPeriodKey(t, frame); return bars.findIndex(b=>chsPeriodKey(b.t, frame)===key);
}
function chsIndicators(bars){
  const closes = bars.map(b=>b.c);
  const ma = {}; CHS_MA_N.forEach(n=>{ ma[n] = chsSma(closes, n); });
  const rsi = chsRsi(closes,14), atr = chsAtr(bars);
  const ind = {closes, ma, rsi, rsiMa:chsSmaNull(rsi,14), atr, macd:chsMacd(closes), gc:chsGaussian(bars), bb:chsBollinger(closes), div:chsDivergences(bars, rsi)};
  ind.zones = chsZones(bars, atr); ind.sig = chsSignals(bars, ind);
  return ind;
}
// 지금 읽기 — 마지막 봉 기준. 판정 단어는 화면 색(오름 --up · 내림 --dn · 보통 --lab)과 함께 쓴다.
function chsReadings(bars, ind, avg, frame='D', ev=null){
  const i = bars.length-1; if (i < 1) return [];
  const c = bars[i].c, out = [], F = CHS_FRAMES[frame] || CHS_FRAMES.D, u = F.unit, MA = chsMaList(frame);
  const ago = k => k===0 ? ({D:'오늘',W:'이번 주',M:'이번 달',Y:'올해'})[frame] : frame==='D' ? `${k}거래일 전` : `${k}${u} 전`;
  // ① 추세 — 가격이 이동평균선(20·60·120·200) 위·아래 몇 개
  const ab = MA.map(m=>ind.ma[m.n][i]==null ? null : c > ind.ma[m.n][i]);
  const known = ab.filter(v=>v!=null), above = known.filter(Boolean).length;
  const cross = chsLastCross(ind.ma[20], ind.ma[60]);
  const trendTone = known.length && above===known.length ? 'up' : above===0&&known.length ? 'dn' : 'mid';
  const trendWord = trendTone==='up' ? '오름 추세' : trendTone==='dn' ? '내림 추세' : '엇갈림';
  const trendText = known.length
    ? `가격이 ${MA.map((m,k)=>ab[k]==null?null:`${m.label} ${ab[k]?'위':'아래'}`).filter(Boolean).join(' · ')}`
    : '봉이 적어 이동평균을 아직 못 그립니다';
  out.push({key:'trend', title:'추세 · 이동평균', tone:trendTone, word:trendWord, text:trendText,
    note: cross ? `${MA[0].label}이 ${MA[1].label}을 ${cross.kind==='golden'?'위로 뚫음(골든크로스)':'아래로 뚫음(데드크로스)'} · ${ago(cross.ago)}` : `최근 ${MA[0].label}·${MA[1].label} 교차 없음`});
  // ②-1 가우시안 채널 — 가운데 선 방향 + 가격이 띠 위·안·아래
  const gc = ind.gc;
  if (gc && gc.mid[i]!=null){
    const pos = c > gc.up[i] ? 'above' : c < gc.lo[i] ? 'below' : 'in';
    const rising = gc.rising[i];
    let run = 0; for (let j = i; j > 0 && gc.rising[j]===rising; j--) run++;
    out.push({key:'gc', title:'큰 흐름 · 가우시안 채널', tone:rising?'up':'dn', word:rising?'띠 오름':'띠 내림',
      text:`가운데 선이 ${rising?'오르는':'내리는'} 중 · 가격은 띠 ${pos==='above'?'위':pos==='below'?'아래':'안'}`,
      note:`${rising?'오름':'내림'}으로 바뀐 지 ${run}${frame==='D'?'거래일':u} · 띠 ${chsNum(gc.lo[i])}~${chsNum(gc.up[i])}`});
  } else if (gc){
    out.push({key:'gc', title:'큰 흐름 · 가우시안 채널', tone:'mid', word:'계산 못 함', text:`${F.label}이 ${bars.length}개 — 처음 ${gc.warm}개 봉은 값이 안정되지 않아 비웁니다`, note:'일봉·주봉에서 보세요'});
  }
  // ②-2 볼린저 — 평균에서 몇 σ
  const bb = ind.bb;
  if (bb && bb.z[i]!=null){
    const z = bb.z[i], tone = z>=2 ? 'dn' : z<=-2 ? 'up' : 'mid';
    const w = bb.width.slice(Math.max(0,i-F.perYear+1), i+1).filter(v=>v!=null), wMin = w.length ? Math.min(...w) : null;
    out.push({key:'bb', title:'평균에서 거리 · 볼린저 2σ', tone, value:(z>=0?'+':'')+z.toFixed(1)+'σ',
      word: z>=2 ? '띠 위로 벗어남' : z<=-2 ? '띠 아래로 벗어남' : Math.abs(z)<1 ? '평균 근처' : z>0 ? '평균보다 위' : '평균보다 아래',
      text:`20${u} 평균에서 표준편차(σ)의 ${Math.abs(z).toFixed(1)}배 ${z>=0?'위':'아래'} — ±2σ 안에 대개 머뭅니다`,
      note: wMin!=null && bb.width[i] <= wMin*1.1 ? `띠 폭 ${bb.width[i].toFixed(1)}% — 최근 1년 중 가장 좁은 편(큰 움직임 전 조용한 구간일 수 있음)` : `띠 폭 ${bb.width[i]!=null?bb.width[i].toFixed(1):'—'}% (평균 대비)`});
  }
  // ② RSI + 최근 다이버전스
  const r = ind.rsi[i];
  if (r!=null){
    const tone = r>=70 ? 'dn' : r<=30 ? 'up' : 'mid';
    const dv = (ind.div||[]).filter(d=>i-d.b <= CHS_DIV.max).pop();
    out.push({key:'rsi', title:'과열·침체 · RSI(14)', tone, word:r>=70?'과열권':r<=30?'침체권':'보통',
      value:r.toFixed(0), text: r>=70 ? `최근 14${u} 동안 오른 힘이 내린 힘보다 훨씬 셉니다` : r<=30 ? `최근 14${u} 동안 내린 힘이 오른 힘보다 훨씬 셉니다` : '오른 힘과 내린 힘이 비슷한 범위입니다',
      note: dv ? `${dv.kind==='bear'?'하락 다이버전스(Bear)':'상승 다이버전스(Bull)'} · ${ago(i-dv.b)} — ${dv.kind==='bear'?'가격은 더 높은데 RSI 는 낮아짐':'가격은 더 낮은데 RSI 는 높아짐'}` : `최근 ${CHS_DIV.max}${frame==='D'?'거래일':u} 다이버전스 없음 · 70 이상 과열 · 30 이하 침체`});
  }
  // ③ MACD
  const m = ind.macd.macd[i], s = ind.macd.signal[i], h = ind.macd.hist[i], hp = ind.macd.hist[i-1];
  if (m!=null && s!=null){
    const upSide = m > s, growing = hp!=null && Math.abs(h) > Math.abs(hp);
    out.push({key:'macd', title:'힘 · MACD', tone:upSide?'up':'dn', word:upSide?'오름 힘 우세':'내림 힘 우세',
      text:`MACD가 시그널선 ${upSide?'위':'아래'} · 막대가 ${growing?'커지는':'작아지는'} 중`,
      note: m>0 ? `0선 위 — 짧은 평균(12${u})이 긴 평균(26${u})보다 높음` : `0선 아래 — 짧은 평균(12${u})이 긴 평균(26${u})보다 낮음`});
  }
  // ④-1 신호·지지·저항 — 가장 최근 화살표와 지금 가격 바로 위·아래의 안 뚫린 상자
  if (ind.sig){
    const g = ind.sig[ind.sig.length-1];
    const live = (ind.zones||[]).filter(z=>z.end==null);
    const res = live.filter(z=>z.kind==='res' && z.bot > c).sort((a,b)=>a.bot-b.bot)[0];
    const sup = live.filter(z=>z.kind==='sup' && z.top < c).sort((a,b)=>b.top-a.top)[0];
    out.push({key:'sig', title:'신호 · 지지·저항', tone: g ? (g.kind==='buy'?'up':'dn') : 'mid',
      word: g ? (g.kind==='buy' ? (g.bottom?'바닥 ▲':'매수 후보 ▲') : '매도 후보 ▼') : '최근 신호 없음',
      text: g ? `마지막 화살표 ${ago(i-g.i)} · 화살표는 ${CHS_SIG.rb}${frame==='D'?'거래일':u} 뒤에 확정돼 늘 늦게 찍힙니다` : '조건에 맞는 고점·저점이 아직 없습니다',
      note:`위 저항 ${res?chsNum(res.bot):'없음'} · 아래 지지 ${sup?chsNum(sup.top):'없음'}`});
  }
  // ④-2 옵션 가격대 — 화면이 받아 둔 값(ev)이 있을 때만
  const op = ev && ev.options;
  if (op){
    const pct = v => v>0 ? `${v>=c?'+':''}${((v/c-1)*100).toFixed(0)}%` : '';
    const lv = [['콜 벽',op.callWall],['풋 벽',op.putWall],['맥스페인',op.maxPain]].filter(x=>x[1]>0);
    const ex = op.expiry ? `${+op.expiry.slice(5,7)}월 ${+op.expiry.slice(8,10)}일 만기` : '';
    out.push({key:'opt', title:'옵션 가격대', tone:'mid', word: op.putCallRatio!=null ? `풋/콜 ${op.putCallRatio.toFixed(2)}` : ex,
      text: lv.map(([l,v])=>`${l} ${chsNum(v)}(${pct(v)})`).join(' · '),
      note:`${ex} · 미결제약정(전날 마감) 기준 · ±${CHS_OPT_RANGE}% 밖은 그리지 않음`});
  }
  // ④ 내 평균 매입가·고점
  // 고점 — 최근 1년(봉 perYear 개). 년봉은 봉 하나가 1년이라 전체 기간의 최고가를 쓴다.
  const hiSpan = frame==='Y' ? bars : bars.slice(-F.perYear), hiWord = frame==='Y' ? '전체 기간' : '최근 1년';
  const hi = Math.max(...hiSpan.map(b=>b.h));
  const fromHi = hi>0 ? (c/hi-1)*100 : null;
  if (avg && avg.price>0){
    const pct = (c/avg.price-1)*100;
    out.push({key:'avg', title:'내 평균 매입가', tone:pct>=0?'up':'dn', word:(pct>=0?'+':'')+pct.toFixed(1)+'%',
      text:`지금 가격이 내 평균 매입가보다 ${Math.abs(pct).toFixed(1)}% ${pct>=0?'높습니다':'낮습니다'}`,
      note: fromHi!=null ? `${hiWord} 고점보다 ${fromHi.toFixed(1)}%` : ''});
  } else if (fromHi!=null){
    out.push({key:'avg', title:'고점과의 거리', tone:fromHi>-5?'up':'mid', word:fromHi.toFixed(1)+'%', text:`${hiWord} 가장 높았던 가격과의 거리`, note:''});
  }
  return out;
}

// ── 종목 목록·평균 매입가 ──
function chsApiTkr(t){ return String(t||'').trim().toUpperCase().replace(/\.(KS|KQ)$/,''); }
function chsHoldings(ownerF){
  const map = new Map();
  (pfolioData||[]).forEach(i=>{
    if (!i || i.grp!=='주식' || !(Number(i.qty)>0) || !String(i.tkr||'').trim()) return;
    if (ownerF && i.owner!==ownerF) return;
    const k = chsApiTkr(i.tkr);
    const row = map.get(k) || {tkr:k, name:i.name||k, cur:i.cur||'KRW', qty:0, cost:0, val:0, owners:new Set(), ref:i};
    const q = Number(i.qty)||0, avg = assetAvgNative(i);
    if (avg>0 && (i.cur||'KRW')===row.cur){ row.qty += q; row.cost += q*avg; }
    row.val += assetValueKRW(i); row.owners.add(i.owner);
    map.set(k, row);
  });
  return [...map.values()].sort((a,b)=>b.val-a.val);
}
function chsAvg(row){ return row && row.qty>0 && row.cost>0 ? {price:row.cost/row.qty, owners:[...row.owners]} : null; }

// ── 시세 받기 ──
// 2년 일봉 한 종목 — 리스크 화면의 '실제 흔들림' 카드도 같은 캐시(_chsCache)를 함께 쓴다. 끝나지 않은 봉은 버린다.
// 봉의 기간 열쇠 — 같은 주(월요일)·달·해에 든 봉은 같은 열쇠. Yahoo 주·월봉은 이번 기간 봉 뒤에 오늘 줄을
// 하나 더 붙여 줄 때가 있어 같은 열쇠끼리 합친다(시가는 앞, 종가는 뒤, 고가·저가는 넓게, 거래량은 더함).
function chsPeriodKey(t, frame){
  const d = new Date(t*1000), y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (frame==='Y') return String(y);
  if (frame==='M') return y+'-'+m;
  if (frame==='W'){ const dow = (d.getUTCDay()+6)%7; return String(Math.floor(t/86400) - dow); }
  return String(Math.floor(t/86400));
}
function chsMergeBars(bars, frame){
  const out = [];
  bars.forEach(b=>{
    const k = chsPeriodKey(b.t, frame), last = out[out.length-1];
    if (last && last._k===k){ last.h = Math.max(last.h,b.h); last.l = Math.min(last.l,b.l); last.c = b.c; last.v = (last.v||0)+(b.v||0); last.tEnd = b.t; }
    else out.push({_k:k, t:b.t, tEnd:b.t, o:b.o, h:b.h, l:b.l, c:b.c, v:b.v||0});
  });
  return out.map(({_k, ...b})=>b);
}
// 마지막 봉이 아직 끝나지 않은 기간(이번 주·이번 달·올해)인지 — 화면에 '진행 중'으로 적는다. 일봉은 서버가 이미 장중 봉을 뺐다.
function chsInProgress(bar, frame, now=new Date()){
  if (!bar || frame==='D') return false;
  return chsPeriodKey(bar.t, frame) === chsPeriodKey(Math.floor(now.getTime()/1000), frame);
}
// 비율 차트(2026-11-25 사용자 요청 — 'XLK/XLV') — 두 종목의 같은 기간 봉끼리 나눈다. 종가 = 앞 종가 ÷ 뒤 종가,
// 시가도 같은 식, 고가·저가는 고가÷고가·저가÷저가(두 종목의 고점·저점 시각이 달라 근사값 — 시가·종가를 벗어나지 않게 넓힌다).
// 거래량은 뜻이 없어 0. 한쪽에만 있는 날(휴장일이 다른 나라)은 뺀다.
function chsRatioParts(tkr){ const p = String(tkr||'').split('/'); return p.length===2 && p[0] && p[1] ? p : null; }
function chsRatioBars(A, B, frame){
  const byKey = new Map(B.map(b=>[chsPeriodKey(b.t, frame), b]));
  const out = [];
  A.forEach(a=>{
    const b = byKey.get(chsPeriodKey(a.t, frame)); if (!b) return;
    const o = a.o/b.o, c = a.c/b.c;
    out.push({t:a.t, o, c, h:Math.max(a.h/b.h, o, c), l:Math.min(a.l/b.l, o, c), v:0});
  });
  return out.filter(b=>[b.o,b.h,b.l,b.c].every(v=>Number.isFinite(v)&&v>0));
}
// 원화·엔화 등 봉을 달러로 — 같은 기간의 환율 종가(1달러당 그 통화)로 시가·고가·저가·종가를 나눈다. 환율이 없는 날은 뺀다.
function chsToUsd(bars, fxBars, frame){
  const fx = new Map(fxBars.map(b=>[chsPeriodKey(b.t, frame), b.c]));
  return bars.map(b=>{ const r = fx.get(chsPeriodKey(b.t, frame)); return r>0 ? {...b, o:b.o/r, h:b.h/r, l:b.l/r, c:b.c/r} : null; }).filter(Boolean);
}
async function chsFetchBars(tkr, frame='D'){
  const parts = chsRatioParts(tkr);
  if (parts){
    let [a, b] = await Promise.all(parts.map(t=>chsFetchBars(t, frame)));
    // 통화가 다르면 둘 다 달러로 바꿔 나눈다(2026-11-26 사용자 결정 — 환율 반영·달러 기준).
    // 같은 통화로 맞추면 원화든 달러든 비율은 같다. 환율은 Yahoo 'KRW=X'(1달러당 원) 같은 날 종가.
    let fx = null;
    if (a.cur && b.cur && a.cur!==b.cur){
      const toUsd = async d => {
        if (d.cur==='USD') return d;
        const r = await chsFetchBars(d.cur+'=X', frame);
        return {...d, bars:chsToUsd(d.bars, r.bars, frame), cur:'USD'};
      };
      fx = {from:[a.cur, b.cur], base:'USD'};
      [a, b] = await Promise.all([toUsd(a), toUsd(b)]);
    }
    const bars = chsRatioBars(a.bars, b.bars, frame);
    const need = frame==='D' ? 30 : frame==='Y' ? 2 : 10;
    if (bars.length < need) throw new Error(`두 종목이 함께 있는 ${(CHS_FRAMES[frame]||CHS_FRAMES.D).label}이 ${need}개보다 적습니다`);
    return {bars, cur:'RATIO', fx, symbol:tkr, bench:{}, at:Date.now()};
  }
  const F = CHS_FRAMES[frame] || CHS_FRAMES.D;
  const r = await authFetch(`/api/price?type=ohlcv&tkr=${encodeURIComponent(tkr)}&range=${F.range}${F.interval!=='1d'?'&interval='+F.interval:''}`);
  const d = await r.json();
  let bars = (d&&d.success&&Array.isArray(d.bars) ? d.bars : [])
    .filter(b=>b && b.complete!==false && [b.o,b.h,b.l,b.c].every(v=>Number.isFinite(v)&&v>0));
  if (frame!=='D') bars = chsMergeBars(bars, frame);
  const need = frame==='D' ? 30 : frame==='Y' ? 2 : 10;
  if (bars.length < need) throw new Error(`${F.label}이 ${need}개보다 적습니다`);
  // 지수 종가(^GSPC·^KS11)도 함께 둔다 — 추세추종 보기의 RS선·상대강도(pages/minervini.js)가 쓴다
  const bench = d && d.benchmarkClose && typeof d.benchmarkClose==='object' ? {spy:d.benchmarkClose.spy||[], kospi:d.benchmarkClose.kospi||[]} : {};
  return {bars, cur:String(d.currency||'').toUpperCase(), symbol:d.symbol||tkr, bench, at:Date.now()};
}
function chsCacheKey(tkr, frame){ return frame==='D' ? tkr : frame+':'+tkr; }
async function chsLoad(tkr, frame=_chsFrame){
  const key = chsCacheKey(tkr, frame);
  if (!tkr || _chsCache[key] || _chsLoading===key) return;
  _chsLoading = key; delete _chsErr[key];
  // 년봉은 월봉(같은 조회)을 해마다 묶는다 — 월봉 캐시가 있으면 다시 받지 않는다
  try {
    if (frame==='Y'){
      const monthly = _chsCache[chsCacheKey(tkr,'M')] || (_chsCache[chsCacheKey(tkr,'M')] = await chsFetchBars(tkr,'M'));
      const yearly = chsMergeBars(monthly.bars, 'Y');
      if (yearly.length < 2) throw new Error('년봉이 2개보다 적습니다');
      _chsCache[key] = {...monthly, bars:yearly};
    } else _chsCache[key] = await chsFetchBars(tkr, frame);
  }
  catch(e){ _chsErr[key] = (e&&e.message)||'조회 실패'; }
  finally { if (_chsLoading===key) _chsLoading = null; }
  if (_cobaltActive==='chart2') cbRenderChart();
}

// 실적 발표일·옵션 가격대 — 미국 종목만, 종목마다 한 번(세션 메모리). 못 받으면 {success:false} 를 담아 다시 부르지 않는다.
const _chsEv = {}, _chsEvLoading = new Set();
function chsEvWanted(tkr, cur){ return !!tkr && !chsRatioParts(tkr) && cur==='USD' && CHS_US_TKR.test(tkr) && !tkr.startsWith('^'); }
async function chsLoadEvents(tkr){
  if (_chsEv[tkr] || _chsEvLoading.has(tkr)) return;
  _chsEvLoading.add(tkr);
  try { const r = await authFetch(`/api/price?type=chart_events&tkr=${encodeURIComponent(tkr)}`); _chsEv[tkr] = await r.json(); }
  catch(e){ _chsEv[tkr] = {success:false, error:'network'}; }
  finally { _chsEvLoading.delete(tkr); }
  if (_cobaltActive==='chart2' && _chsTkr===tkr) cbRenderChart();
}

// ── 그리기 ──
function chsNum(v, cur){
  if (v==null || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  const dig = cur==='RATIO' ? (a>=100 ? 1 : a>=10 ? 2 : a>=1 ? 3 : 4) : (cur==='KRW'||cur==='JPY') ? 0 : a>=1000 ? 0 : a>=100 ? 1 : 2;
  return v.toLocaleString('ko-KR',{minimumFractionDigits:dig, maximumFractionDigits:dig});
}
function chsNiceStep(raw){
  if (!(raw>0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw/p;
  return (n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*p;
}
function chsTicks(lo, hi, count){
  const step = chsNiceStep((hi-lo)/Math.max(1,count));
  const out = []; for (let v = Math.ceil(lo/step)*step; v <= hi+step*1e-6; v += step) out.push(+v.toFixed(10));
  return out;
}
function chsDate(t){ const d = new Date(t*1000); return {y:d.getUTCFullYear(), m:d.getUTCMonth()+1, d:d.getUTCDate()}; }
function chsPath(vals, X, Y){
  let d = '', pen = false;
  vals.forEach((v,i)=>{ if (v==null){ pen=false; return; } d += (pen?'L':'M') + X(i).toFixed(1) + ',' + Y(v).toFixed(1); pen = true; });
  return d;
}
// 날짜 눈금 — 봉 단위마다 다른 간격: 일봉 = 달이 바뀌는 첫 봉(1년이면 두 달마다), 주봉 = 분기, 월봉·년봉 = 해.
function chsTickKey(d, frame){ return frame==='D' ? d.y*12+d.m : frame==='W' ? d.y*4+Math.floor((d.m-1)/3) : d.y; }
function chsTickLabel(d, frame){ return frame==='D'||frame==='W' ? `${d.m===1||frame==='W'&&d.m<=3?d.y+'년 ':''}${d.m}월` : `${d.y}년`; }
// 날짜 눈금(TradingView 식) — 봉마다 '앞 봉과 무엇이 바뀌었나'로 등급을 매긴다:
//  5 해 · 4 분기 첫 달 · 3 달 · 2 보름(15일 넘김) · 1 주(월요일 시작) · 0 없음.
// 보이는 폭에 들어가는 가장 낮은 등급까지 쓰고, 이름표가 minPx 안으로 붙으면 낮은 등급 쪽을 뺀다.
// 이름표: 해 = '2026년', 달 = '12월', 그 아래 = 날짜 숫자('15').
function chsXTicks(bars, frame, plotW, minPx = 36){
  const n = bars.length; if (n < 2) return [];
  const step = plotW/n, wk = t => Math.floor((t/86400 + 3)/7); // 1970-01-01 은 목요일 → 월요일 시작 주 번호
  const ds = bars.map(b=>chsDate(b.t));
  const lv = ds.map((d,i)=>{
    if (i===0) return 0;
    const p = ds[i-1];
    if (d.y!==p.y) return 5;
    if (d.m!==p.m) return (d.m-1)%3===0 ? 4 : 3;
    if (frame==='D' || frame==='W'){
      if (p.d<15 && d.d>=15) return 2;
      if (frame==='D' && wk(bars[i].t)!==wk(bars[i-1].t)) return 1;
    }
    return 0;
  });
  // 년봉은 해마다 5 — 몇 해 간격으로 찍을지 고른다
  if (frame==='Y'){
    const every = [1,2,5,10,20].find(e=>Math.ceil(n/e)*minPx <= plotW) || 50;
    return ds.map((d,i)=>({i, lv:5, lab:`${d.y}년`})).filter(t=>t.i>0 && ds[t.i].y%every===0);
  }
  let L = 1; while (L < 5 && lv.filter(v=>v>=L).length*minPx > plotW) L++;
  const out = [];
  lv.forEach((v,i)=>{
    if (v < L || !v) return;
    const d = ds[i], lab = v===5 ? `${d.y}년` : v>=3 ? `${d.m}월` : `${d.d}`;
    const t = {i, lv:v, lab}, last = out[out.length-1];
    if (last && (i-last.i)*step < minPx*(v===5||last.lv===5 ? 1.3 : 1)){ if (v > last.lv) out[out.length-1] = t; return; }
    out.push(t);
  });
  return out;
}
function chsChartSvg(view){
  const {bars, ind, off, cur, avg} = view, frame = view.frame || 'D', F = CHS_FRAMES[frame] || CHS_FRAMES.D, CHS_MA = chsMaList(frame);
  // 옵션 가격대가 있으면 가격 눈금 칸을 넓혀 이름표('맥스페인 360.0')를 축 옆에 붙인다(차트 위에 겹치지 않게)
  const show0 = view.show || _chsShow, opt0 = show0.ev && view.ev && view.ev.options, last0 = bars[bars.length-1].c;
  const optAny = !!opt0 && ['callWall','putWall','maxPain'].some(k=>opt0[k]>0 && Math.abs(opt0[k]/last0-1)*100 <= CHS_OPT_RANGE);
  const n = bars.length, W = 1100, padL = 10, padR = optAny ? CHS_OPT_PADR : 66;
  view.padR = padR;
  // 비율 차트는 거래량이 없어 그 자리를 가격 칸이 쓴다
  // 날짜 눈금은 가격(+거래량) 칸 바로 아래 축(axY) — 보조지표(RSI·MACD)는 그 아래
  const P = view.ratio ? {price:{y:14,h:350}, vol:{y:364,h:0}, rsi:{y:424,h:86}, macd:{y:542,h:64}} : {price:{y:14,h:290}, vol:{y:312,h:52}, rsi:{y:424,h:86}, macd:{y:542,h:64}};
  const axY = P.vol.y + P.vol.h + 2;
  const H = 614, plotW = W-padL-padR, step = plotW/n;
  const X = i => padL + (i+0.5)*step;
  const sl = arr => arr.slice(off);
  const ma = CHS_MA.map(m=>({...m, vals:sl(ind.ma[m.n])}));
  // 가격 칸 — 고가·저가와 보이는 이동평균·평균 매입가를 모두 담는 범위
  const show = view.show || _chsShow;
  const gc = {mid:sl(ind.gc.mid), up:sl(ind.gc.up), lo:sl(ind.gc.lo), rising:sl(ind.gc.rising)};
  const bb = {mid:sl(ind.bb.mid), up:sl(ind.bb.up), lo:sl(ind.bb.lo)};
  let lo = Math.min(...bars.map(b=>b.l)), hi = Math.max(...bars.map(b=>b.h));
  const widen = arr => arr.forEach(v=>{ if(v!=null){ lo=Math.min(lo,v); hi=Math.max(hi,v); } });
  if (show.ma) ma.forEach(m=>widen(m.vals));
  if (show.gc){ widen(gc.up); widen(gc.lo); }
  if (show.bb){ widen(bb.up); widen(bb.lo); }
  // 옵션 가격대 — 마지막 종가 ±CHS_OPT_RANGE% 안의 것만(그 밖은 그리지 않고 읽기 카드에만 적는다)
  const opt = show.ev && view.ev && view.ev.options, lastC = bars[n-1].c;
  const optLv = opt ? [['callWall','콜 벽','is-call'],['putWall','풋 벽','is-put'],['maxPain','맥스페인','is-pain']]
      .map(([k,l,cls])=>({v:opt[k], l, cls})).filter(o=>o.v>0 && Math.abs(o.v/lastC-1)*100 <= CHS_OPT_RANGE) : [];
  widen(optLv.map(o=>o.v));
  const avgIn = !!(avg && avg.price>=lo*0.75 && avg.price<=hi*1.25);
  view.avgShown = avgIn;
  if (avgIn){ lo=Math.min(lo,avg.price); hi=Math.max(hi,avg.price); }
  const log = !!view.log && lo > 0;
  let Yp, pTicks;
  if (log){
    const L = Math.log(lo), Hh = Math.log(hi), pad = (Hh-L)*0.06 || 0.02, l2 = L-pad, h2 = Hh+pad;
    Yp = v => P.price.y + (h2-Math.log(Math.max(v, 1e-9)))/(h2-l2)*P.price.h;
    pTicks = chsLogTicks(Math.exp(l2), Math.exp(h2), 6);
  } else {
    const padY = (hi-lo)*0.06 || hi*0.02; lo-=padY; hi+=padY;
    Yp = v => P.price.y + (hi-v)/(hi-lo)*P.price.h;
    pTicks = chsTicks(lo,hi,5);
  }
  const pStep = pTicks.length>1 ? Math.min(...pTicks.slice(1).map((v,k)=>v-pTicks[k])) : 1;
  const pFmt = v => v.toLocaleString('ko-KR',{maximumFractionDigits: pStep>=1 ? 0 : pStep>=0.1 ? 1 : 2});
  const grid = (ticks, Y, fmt) => ticks.map(v=>`<line x1="${padL}" x2="${W-padR}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" class="chs-grid"/><text x="${W-padR+8}" y="${(Y(v)+4).toFixed(1)}" class="chs-ax">${fmt(v)}</text>`).join('');
  const bw = Math.max(1, Math.min(9, step*0.62)), hollow = bw >= 5;
  const candles = bars.map((b,i)=>{
    const up = b.c >= b.o, x = X(i), y1 = Yp(Math.max(b.o,b.c)), y2 = Yp(Math.min(b.o,b.c));
    const cls = up ? 'chs-up' : 'chs-dn';
    return `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${Yp(b.h).toFixed(1)}" y2="${Yp(b.l).toFixed(1)}" class="${cls} chs-wick"/>`
      + `<rect x="${(x-bw/2).toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(1,y2-y1).toFixed(1)}" class="${cls}${up&&hollow?' is-hollow':''}"/>`;
  }).join('');
  const maLines = show.ma ? ma.map(m=>`<path d="${chsPath(m.vals,X,Yp)}" class="chs-ma ${m.cls}"/>`).join('') : '';
  // 가우시안 채널 — 오름(초록)·내림(빨강)이 바뀌는 구간마다 띠를 끊어 칠한다. 이웃 구간과 한 점을 겹쳐 틈이 없게.
  let gcSvg = '';
  if (show.gc){
    const runs = []; let st = null;
    gc.mid.forEach((v,i)=>{
      if (v==null){ if (st!=null){ runs.push([st,i-1]); st=null; } return; }
      if (st==null) st = i; else if (gc.rising[i]!==gc.rising[i-1]){ runs.push([st,i-1]); st = i; }
    });
    if (st!=null) runs.push([st, gc.mid.length-1]);
    gcSvg = runs.map(([a,b])=>{
      const a0 = a>0 && gc.mid[a-1]!=null ? a-1 : a, cls = gc.rising[b] ? 'is-up' : 'is-dn';
      const idx = []; for (let k = a0; k <= b; k++) idx.push(k);
      const top = idx.map(k=>`${X(k).toFixed(1)},${Yp(gc.up[k]).toFixed(1)}`).join(' L');
      const bot = idx.slice().reverse().map(k=>`${X(k).toFixed(1)},${Yp(gc.lo[k]).toFixed(1)}`).join(' L');
      const mid = idx.map(k=>`${X(k).toFixed(1)},${Yp(gc.mid[k]).toFixed(1)}`).join(' L');
      return `<path d="M${top} L${bot} Z" class="chs-gc ${cls}"/><path d="M${mid}" class="chs-gc-mid ${cls}"/>`;
    }).join('');
  }
  // 볼린저 — 위·아래 띠는 가는 점선, 사이는 아주 옅게
  let bbSvg = '';
  if (show.bb){
    const idx = bb.up.map((v,i)=>v==null?null:i).filter(v=>v!=null);
    if (idx.length > 1){
      const top = idx.map(k=>`${X(k).toFixed(1)},${Yp(bb.up[k]).toFixed(1)}`).join(' L');
      const bot = idx.slice().reverse().map(k=>`${X(k).toFixed(1)},${Yp(bb.lo[k]).toFixed(1)}`).join(' L');
      bbSvg = `<path d="M${top} L${bot} Z" class="chs-bb-fill"/><path d="${chsPath(bb.up,X,Yp)}" class="chs-bb"/><path d="${chsPath(bb.lo,X,Yp)}" class="chs-bb"/>`;
    }
  }
  // 지지·저항 상자 — 보이는 기간에 걸친 것만, 가격 칸 밖으로 나가는 상자는 뺀다
  const yTop = P.price.y, yBot = P.price.y+P.price.h;
  const srSvg = show.sr ? (ind.zones||[]).filter(z=>z.end==null || z.end>=off).map(z=>{
    const a = Math.max(0, z.i-off), b = z.end==null ? null : z.end-off;
    const x1 = X(a)-step/2, x2 = b==null ? W-padR : X(b), y1 = Yp(z.top), y2 = Yp(z.bot);
    if (y1 < yTop || y2 > yBot || x2-x1 < 2) return '';
    return `<rect x="${x1.toFixed(1)}" y="${y1.toFixed(1)}" width="${(x2-x1).toFixed(1)}" height="${Math.max(2,y2-y1).toFixed(1)}" class="chs-zone-box is-${z.kind}${b==null?' is-live':''}"/>`
      + `<line x1="${x1.toFixed(1)}" x2="${x2.toFixed(1)}" y1="${(z.kind==='res'?y1:y2).toFixed(1)}" y2="${(z.kind==='res'?y1:y2).toFixed(1)}" class="chs-zone-edge is-${z.kind}"/>`;
  }).join('') : '';
  // 신호 화살표 — ▲ 저가 아래, ▼ 고가 위. '바닥'은 ▲ 아래 글자
  const sigSvg = show.sig ? (ind.sig||[]).filter(g=>g.i>=off).map(g=>{
    const k = g.i-off, x = X(k), s2 = Math.max(4, Math.min(6, step*0.9));
    if (g.kind==='buy'){
      const y = Math.min(yBot-2, Yp(bars[k].l)+5);
      return `<path d="M${x.toFixed(1)},${y.toFixed(1)} l${s2},${(s2*1.6).toFixed(1)} l${-2*s2},0 Z" class="chs-sig is-buy"/>`
        + (g.bottom ? `<text x="${x.toFixed(1)}" y="${(y+s2*1.6+13).toFixed(1)}" text-anchor="middle" class="chs-sig-lab">바닥</text>` : '');
    }
    const y = Math.max(yTop+2, Yp(bars[k].h)-5);
    return `<path d="M${x.toFixed(1)},${y.toFixed(1)} l${s2},${(-s2*1.6).toFixed(1)} l${-2*s2},0 Z" class="chs-sig is-sell"/>`;
  }).join('') : '';
  // 옵션 가격대 — 오른쪽 끝 22% 구간에 점선, 이름표는 가격 눈금 칸(y축 오른쪽)에 색 상자로.
  // 상자끼리 17px 안으로 붙으면 아래 것을 밀어 내린다.
  const optX1 = padL + plotW*0.78;
  let prevY = -Infinity;
  const optSvg = optLv.slice().sort((a,b)=>b.v-a.v).map(o=>{
    const y = Yp(o.v), ty = Math.max(y, prevY+17); prevY = ty;
    return `<line x1="${optX1.toFixed(1)}" x2="${W-padR}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" class="chs-opt ${o.cls}"/>`
      + `<rect x="${W-padR+2}" y="${(ty-8).toFixed(1)}" width="${padR-4}" height="16" rx="3" class="chs-opt-tag ${o.cls}"/>`
      + `<text x="${W-padR+6}" y="${(ty+4).toFixed(1)}" class="chs-opt-lab">${o.l} ${chsNum(o.v,cur)}</text>`;
  }).join('');
  // 실적 발표일 E — 가격 칸 바닥. EPS 가 예상 이상이면 초록, 못 미치면 빨강
  const evSvg = show.ev && view.ev ? (view.ev.earnings||[]).map(e=>{
    const k = chsBarAt(view.allBars, e.date, frame) - off; if (k < 0 || k >= n) return '';
    const cls = e.eps==null||e.est==null ? '' : e.eps >= e.est ? ' is-up' : ' is-dn', x = X(k), y = yBot-15;
    return `<rect x="${(x-7).toFixed(1)}" y="${y}" width="14" height="14" rx="3" class="chs-earn${cls}"/><text x="${x.toFixed(1)}" y="${y+11}" text-anchor="middle" class="chs-earn-lab">E</text>`;
  }).join('') : '';
  view.optShown = optLv;
  const avgLine = avgIn ? `<line x1="${padL}" x2="${W-padR}" y1="${Yp(avg.price).toFixed(1)}" y2="${Yp(avg.price).toFixed(1)}" class="chs-avg"/><text x="${padL+6}" y="${(Yp(avg.price)-6).toFixed(1)}" class="chs-avg-lab">내 평균 매입가 ${chsNum(avg.price,cur)}</text>` : '';
  // 거래량
  const vmax = Math.max(1, ...bars.map(b=>b.v||0));
  const Yv = v => P.vol.y + P.vol.h - (v/vmax)*P.vol.h;
  const vol = bars.map((b,i)=>`<rect x="${(X(i)-bw/2).toFixed(1)}" y="${Yv(b.v||0).toFixed(1)}" width="${bw.toFixed(1)}" height="${(P.vol.y+P.vol.h-Yv(b.v||0)).toFixed(1)}" class="${b.c>=b.o?'chs-up':'chs-dn'} chs-vol"/>`).join('');
  // RSI
  const rsi = sl(ind.rsi), Yr = v => P.rsi.y + (100-v)/100*P.rsi.h;
  const rsiBand = `<rect x="${padL}" y="${Yr(100).toFixed(1)}" width="${plotW}" height="${(Yr(70)-Yr(100)).toFixed(1)}" class="chs-band is-hot"/><rect x="${padL}" y="${Yr(30).toFixed(1)}" width="${plotW}" height="${(Yr(0)-Yr(30)).toFixed(1)}" class="chs-band is-cold"/>`;
  const rsiLines = [70,30].map(v=>`<line x1="${padL}" x2="${W-padR}" y1="${Yr(v)}" y2="${Yr(v)}" class="chs-ref"/><text x="${W-padR+8}" y="${Yr(v)+4}" class="chs-ax">${v}</text>`).join('')
    + `<text x="${W-padR-6}" y="${Yr(100)+13}" class="chs-zone" text-anchor="end">과열</text><text x="${W-padR-6}" y="${Yr(0)-5}" class="chs-zone" text-anchor="end">침체</text>`;
  // 다이버전스 — RSI 칸과 가격 칸에 두 점을 잇는 선 + 'Bear'/'Bull' 이름표(보이는 기간 안의 것만)
  let divSvg = '';
  if (show.div){
    divSvg = (ind.div||[]).filter(d=>d.a>=off).map(d=>{
      const a = d.a-off, b = d.b-off, bear = d.kind==='bear', cls = bear ? 'is-dn' : 'is-up';
      const pa = bear ? bars[a].h : bars[a].l, pb = bear ? bars[b].h : bars[b].l;
      const ry = Yr(ind.rsi[d.b]), lab = bear ? 'Bear' : 'Bull', ly = Math.max(P.rsi.y+1, Math.min(P.rsi.y+P.rsi.h-14, bear ? ry-16 : ry+4));
      return `<line x1="${X(a).toFixed(1)}" x2="${X(b).toFixed(1)}" y1="${Yr(ind.rsi[d.a]).toFixed(1)}" y2="${ry.toFixed(1)}" class="chs-div ${cls}"/>`
        + `<line x1="${X(a).toFixed(1)}" x2="${X(b).toFixed(1)}" y1="${Yp(pa).toFixed(1)}" y2="${Yp(pb).toFixed(1)}" class="chs-div ${cls}"/>`
        + `<rect x="${(X(b)-17).toFixed(1)}" y="${ly.toFixed(1)}" width="34" height="13" rx="3" class="chs-div-tag ${cls}"/><text x="${X(b).toFixed(1)}" y="${(ly+10).toFixed(1)}" text-anchor="middle" class="chs-div-lab">${lab}</text>`;
    }).join('');
  }
  // MACD
  const mc = sl(ind.macd.macd), sg = sl(ind.macd.signal), hs = sl(ind.macd.hist);
  const mAbs = Math.max(1e-9, ...[...mc,...sg,...hs].filter(v=>v!=null).map(Math.abs));
  const Ym = v => P.macd.y + P.macd.h/2 - v/mAbs*(P.macd.h/2)*0.92;
  const hist = hs.map((v,i)=>v==null?'':`<rect x="${(X(i)-bw/2).toFixed(1)}" y="${Math.min(Ym(v),Ym(0)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.abs(Ym(v)-Ym(0)).toFixed(1)}" class="${v>=0?'chs-up':'chs-dn'} chs-hist"/>`).join('');
  // 날짜 눈금 — 세로 점선은 모든 칸을 지나고, 이름표는 가격 칸 아래 축에. 달·해 경계는 진하게.
  const xTicks = chsXTicks(bars, frame, plotW).map(t=>{
    const x = X(t.i).toFixed(1);
    return `<line x1="${x}" x2="${x}" y1="${P.price.y}" y2="${axY}" class="chs-vgrid"/><line x1="${x}" x2="${x}" y1="${P.rsi.y}" y2="${P.macd.y+P.macd.h}" class="chs-vgrid"/><line x1="${x}" x2="${x}" y1="${axY}" y2="${axY+4}" class="chs-axis"/><text x="${x}" y="${axY+17}" class="chs-ax${t.lv>=3?' is-major':''}" text-anchor="middle">${t.lab}</text>`;
  }).join('');
  // 축 선 — 가격 칸 아래 가로선(x축), 오른쪽 가격 눈금 칸을 가르는 세로선(y축)
  const axes = `<line x1="${padL}" x2="${W-padR}" y1="${axY}" y2="${axY}" class="chs-axis"/><line x1="${W-padR}" x2="${W-padR}" y1="${P.price.y}" y2="${P.macd.y+P.macd.h}" class="chs-axis"/>`;
  // 진행 중인 마지막 봉(이번 주·달·해)은 옅은 바탕으로 표시한다
  const prog = view.inProgress ? `<rect x="${(X(n-1)-step/2).toFixed(1)}" y="${P.price.y}" width="${step.toFixed(1)}" height="${P.macd.y+P.macd.h-P.price.y}" class="chs-prog"/>` : '';
  const panelLab = (y, t) => `<text x="${padL+4}" y="${y-8}" class="chs-plab">${t}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="chs-svg" role="img" aria-label="${F.label} 차트(${log?'로그':'선형'} 눈금) — 가격·이동평균·가우시안 채널·볼린저·거래량·RSI·MACD">
    ${prog}${xTicks}
    ${grid(pTicks, Yp, pFmt)}${axes}${optSvg}
    ${srSvg}${gcSvg}${bbSvg}${avgLine}${candles}${maLines}${sigSvg}${evSvg}
    ${view.ratio?'':panelLab(P.vol.y+2,'')+vol}
    ${panelLab(P.rsi.y,'RSI(14) · 노란 선 = 14봉 평균 · 과열·침체')}${rsiBand}${rsiLines}<path d="${chsPath(rsi,X,Yr)}" class="chs-rsi"/>${ind.rsiMa?`<path d="${chsPath(sl(ind.rsiMa),X,Yr)}" class="chs-rsi-ma"/>`:''}${divSvg}
    ${panelLab(P.macd.y,'MACD(12,26,9) · 힘')}<line x1="${padL}" x2="${W-padR}" y1="${Ym(0)}" y2="${Ym(0)}" class="chs-ref"/><text x="${W-padR+8}" y="${Ym(0)+4}" class="chs-ax">0</text>${hist}<path d="${chsPath(mc,X,Ym)}" class="chs-macd"/><path d="${chsPath(sg,X,Ym)}" class="chs-signal"/>
    <line id="chs-cross" x1="0" x2="0" y1="${P.price.y}" y2="${P.macd.y+P.macd.h}" class="chs-cross" style="display:none"/>
    <rect x="${padL}" y="${P.price.y}" width="${plotW}" height="${P.macd.y+P.macd.h-P.price.y}" fill="transparent" onmousemove="chsHover(event)" onmouseleave="chsHover(null)" data-chart-hit="chs"/>
  </svg>`;
}
// pre = 화면 이름표(차트 공부 'chs' · 추세추종 'trd') — 두 화면이 같은 말풍선 함수를 쓰되 요소·상태는 따로 둔다
function chsHover(evt, pre='chs'){
  const v = pre==='trd' ? (typeof _trdView!=='undefined' ? _trdView : null) : _chsView, tip = document.getElementById(pre+'-tip'), line = document.getElementById(pre+'-cross');
  if (!v || !tip || !line) return;
  if (!evt){ tip.hidden = true; line.style.display = 'none'; return; }
  const svg = evt.currentTarget.ownerSVGElement || evt.currentTarget.closest('svg');
  const rect = svg.getBoundingClientRect(), scale = 1100/rect.width;
  const x = (evt.clientX-rect.left)*scale, n = v.bars.length, step = (1100-10-(v.padR||66))/n;
  const i = Math.max(0, Math.min(n-1, Math.floor((x-10)/step)));
  const cx = 10+(i+0.5)*step; line.setAttribute('x1',cx); line.setAttribute('x2',cx); line.style.display='';
  const b = v.bars[i], g = i+v.off, prev = v.allBars[g-1], d = chsDate(b.t), cur = v.cur, frame = v.frame || 'D';
  const dateLab = frame==='Y' ? `${d.y}년` : frame==='M' ? `${d.y}년 ${d.m}월` : frame==='W' ? `${d.y}년 ${d.m}월 ${d.d}일 주` : `${d.y}년 ${d.m}월 ${d.d}일`;
  const progLab = v.inProgress && i===v.bars.length-1 ? ' · 진행 중' : '';
  const chg = prev ? (b.c/prev.c-1)*100 : null;
  const row = (k,val,cls='') => `<div><span>${k}</span><b class="cb-num ${cls}">${val}</b></div>`;
  tip.innerHTML = `<div class="chs-tip-date">${dateLab}${progLab}</div>`
    + row('시가', chsNum(b.o,cur)) + row('고가', chsNum(b.h,cur)) + row('저가', chsNum(b.l,cur))
    + row('종가', chsNum(b.c,cur)+(chg==null?'':` <em class="${chg>=0?'is-up':'is-dn'}">${chg>=0?'+':''}${chg.toFixed(2)}%</em>`))
    + (v.ratio ? '' : row('거래량', (b.v||0).toLocaleString('ko-KR')))
    + (v.maList||chsMaList(frame)).map(m=>row(m.label, chsNum(v.ind.ma[m.n][g],cur))).join('')
    + (v.ind.gc && v.ind.gc.mid[g]!=null ? row('가우시안 가운데', chsNum(v.ind.gc.mid[g],cur), v.ind.gc.rising[g]?'is-up':'is-dn') : '')
    + (v.ind.bb && v.ind.bb.z[g]!=null ? row('평균에서', (v.ind.bb.z[g]>=0?'+':'')+v.ind.bb.z[g].toFixed(1)+'σ') : '')
    + row('RSI', v.ind.rsi[g]==null?'—':v.ind.rsi[g].toFixed(0))
    + ((v.show&&v.show.sig ? (v.ind.sig||[]).filter(x=>x.i===g) : []).map(x=>row('신호', x.kind==='buy'?(x.bottom?'▲ 바닥':'▲ 매수 후보'):'▼ 매도 후보', x.kind==='buy'?'is-up':'is-dn')).join(''))
    + ((v.ev&&v.show&&v.show.ev ? (v.ev.earnings||[]) : []).filter(e=>chsBarAt(v.allBars, e.date, frame)===g).map(e=>row('실적 발표', `EPS ${e.eps??'—'} · 예상 ${e.est??'—'}`, e.eps!=null&&e.est!=null?(e.eps>=e.est?'is-up':'is-dn'):'')).join(''))
    + row('MACD', v.ind.macd.macd[g]==null?'—':chsNum(v.ind.macd.macd[g],cur==='KRW'||cur==='JPY'?'USD':cur));
  tip.hidden = false;
  const box = tip.parentElement.getBoundingClientRect(), px = evt.clientX-box.left;
  tip.style.left = (px > box.width*0.6 ? px - tip.offsetWidth - 14 : px + 14) + 'px';
}
function chsOwner(o){ _chsOwner = o; cbRenderChart(); }
function chsPick(t){ _chsTkr = t; _chsPickInfo = chsInfoFor(t); _chsSearchErr = null; chsRemember(t); cbRenderChart(); }
function chsRemember(t){ const at = _chsRecent.indexOf(t); if (at>=0) _chsRecent.splice(at,1); _chsRecent.unshift(t); _chsRecent.length = Math.min(_chsRecent.length, CHS_RECENT_MAX); }
function chsToggle(k){ if (!(k in _chsShow)) return; _chsShow[k] = !_chsShow[k]; cbRenderChart(); cbRestoreFilterFocus('cb-chart2','data-chs-show',k); }
// 종목 검색 — 내 종목 이름·티커가 맞으면 바로, 국내 6자리 코드·미국 티커 모양이면 그대로 봉을 받아 보고,
// 그 밖(회사 이름)이나 실패하면 앱의 종목 검색(/api/get-stock — 국내 네이버·해외 Yahoo)으로 티커를 찾는다.
const CHS_KR_CODE = /^[0-9][0-9A-Z]{5}$/, CHS_US_TKR = /^[\^A-Z][A-Z0-9.\-=]{0,8}$/;
// 이름표(2026-11-26 사용자 요청 — 검색 뒤 제목·최근 목록은 티커가 아니라 종목명). 비율은 'A 이름 / B 이름'.
const _chsNames = {};
function chsNameOf(t){
  if (_chsNames[t]) return _chsNames[t];
  const rp = chsRatioParts(t);
  if (rp) return rp.map(chsNameOf).join(' / ');
  const row = chsHoldings(null).find(r=>r.tkr===t);
  return row ? row.name : t;
}
// 검색어 하나를 종목으로 — 내 종목 → 티커·코드 모양이면 그 봉을 받아 확인(받은 봉은 캐시에 둔다) → 종목 검색(/api/get-stock).
// 티커로 찾았을 때도 종목 검색으로 이름을 받아 온다(같은 티커일 때만 — 다른 종목 이름을 붙이지 않는다).
async function chsResolve(q){
  const up = q.toUpperCase(), direct = chsApiTkr(up), fr = _chsFrame==='Y' ? 'M' : _chsFrame;
  const hit = chsHoldings(null).find(r=>r.tkr===direct || r.name===q);
  if (hit) return {tkr:hit.tkr, name:hit.name, cur:hit.cur, ref:hit.ref};
  const lookup = async () => {
    const r = await authFetch('/api/get-stock?query=' + encodeURIComponent(q));
    const d = await r.json().catch(()=>null);
    const sym = d && d.success && String(d.symbol||'').trim();
    return sym ? {tkr:chsApiTkr(sym), name:String(d.name||sym), cur:String(d.currency||'').toUpperCase()} : null;
  };
  if (CHS_KR_CODE.test(direct) || (/^[\x20-\x7e]+$/.test(q) && q.length<=6 && CHS_US_TKR.test(direct))){
    let bars = null;
    try { bars = await chsFetchBars(direct, fr); _chsCache[chsCacheKey(direct, fr)] = bars; } catch(e){ bars = null; }
    if (bars){
      let named = null; try { named = await lookup(); } catch(e){ named = null; }
      return {tkr:direct, name:named && named.tkr===direct ? named.name : direct, cur:bars.cur};
    }
  }
  const found = await lookup();
  if (!found) throw new Error(`'${q}' 종목을 찾지 못했습니다 — 회사 이름·티커(AAPL)·6자리 코드(005930)로 찾아 보세요`);
  return found;
}
function chsInfoFor(t){
  if (chsRatioParts(t)) return {tkr:t, name:chsNameOf(t), cur:'RATIO', ratio:true};
  const row = chsHoldings(null).find(r=>r.tkr===t);
  return row ? {tkr:row.tkr, name:row.name, cur:row.cur, ref:row.ref} : {tkr:t, name:chsNameOf(t), cur:''};
}
// 비교(비율 차트) — 검색 줄의 '비교' 체크를 켜면 두 번째 검색칸이 열린다
let _chsCompare = false, _chsQuery2 = '';
function chsCompareToggle(on){
  const q1 = document.getElementById('chs-q'), q2 = document.getElementById('chs-q2');
  if (q1) _chsQuery = q1.value; if (q2) _chsQuery2 = q2.value;
  _chsCompare = !!on; _chsSearchErr = null; cbRenderChart();
  const f = document.getElementById(_chsCompare ? (_chsQuery ? 'chs-q2' : 'chs-q') : 'chs-q'); if (f) f.focus();
}
async function chsSearch(q){
  const el2 = document.getElementById('chs-q2');
  q = String(q==null ? (document.getElementById('chs-q')||{}).value||'' : q).trim();
  let q2 = '';
  if (arguments.length===0 && _chsCompare && el2) q2 = String(el2.value||'').trim();
  _chsQuery = q; _chsQuery2 = q2; _chsSearchErr = null;
  // 'XLK/XLV' 처럼 한 칸에 / 로 넣어도 비교로 본다
  if (!q2 && q.includes('/')){ const p = q.split('/').map(x=>x.trim()); if (p.length===2){ [q, q2] = p; } else { _chsSearchErr = '비교는 두 종목을 / 하나로 이어 넣으세요 — 예: XLK/XLV'; cbRenderChart(); return; } }
  if (_chsCompare && arguments.length===0 && (!q || !q2)){ _chsSearchErr = '비교할 두 종목을 모두 넣으세요'; cbRenderChart(); return; }
  if (!q){ cbRenderChart(); return; }
  _chsSearchBusy = true; cbRenderChart();
  try {
    if (q2){
      const [a, b] = await Promise.all([q, q2].map(chsResolve));
      if (a.tkr===b.tkr) throw new Error('같은 종목끼리는 비교할 수 없습니다');
      const t = a.tkr+'/'+b.tkr, fr = _chsFrame==='Y' ? 'M' : _chsFrame;
      _chsCache[chsCacheKey(t, fr)] = await chsFetchBars(t, fr);
      _chsNames[a.tkr] = a.name; _chsNames[b.tkr] = b.name;
      _chsTkr = t; _chsPickInfo = chsInfoFor(t); _chsQuery = ''; _chsQuery2 = ''; chsRemember(t);
    } else {
      const info = await chsResolve(q);
      _chsNames[info.tkr] = info.name;
      _chsTkr = info.tkr; _chsPickInfo = info; _chsQuery = ''; chsRemember(info.tkr);
    }
  } catch(e){ _chsSearchErr = (e&&e.message)||'검색 실패'; }
  finally { _chsSearchBusy = false; }
  cbRenderChart();
}
function chsRangePick(r){ _chsRange = chsFrame().ranges[r] ? r : chsFrame().def; cbRenderChart(); cbRestoreFilterFocus('cb-chart2','data-chs-range',_chsRange); }
// 봉 단위 바꾸기 — 보이는 기간은 그 단위의 기본값으로 돌린다(일봉 6개월 · 주봉 3년 · 월봉 10년 · 년봉 전체)
function chsFramePick(f){ if (!CHS_FRAMES[f]) return; _chsFrame = f; _chsRange = CHS_FRAMES[f].def; cbRenderChart(); cbRestoreFilterFocus('cb-chart2','data-chs-frame',f); }

// '읽는 법'은 항목마다 한 줄 요약(2026-11-25 사용자 요청 — 예전 두 문단 펼침은 장황했다)
const CHS_GUIDE = [
  ['판단 기준', '추세 = 가격이 이동평균선 넷보다 모두 위면 오름, 모두 아래면 내림, 섞이면 엇갈림 · 과열·침체 = RSI 70 이상·30 이하 · 힘 = MACD 선이 시그널선 위면 오름 우세'],
  ['기간·숫자', '기간은 봉 개수(주봉의 20선 = 20주 평균) · 20·60·120·200, 14, 12·26·9 는 널리 쓰는 기본값'],
  ['봉', '한 봉 = 하루·한 주·한 달·한 해 · 몸통은 시가→종가, 꼬리는 최고·최저 · 빈 막대 오름, 찬 막대 내림'],
  ['이동평균선', '최근 N개 봉 종가의 평균 · 가격이 선 위면 평균보다 비싸게 거래 중 · 짧은 선이 긴 선을 위로 뚫으면 골든크로스, 아래로 뚫으면 데드크로스'],
  ['거래량', '그 봉 동안 거래된 주식 수 · 많을수록 그 움직임에 무게가 실림'],
  ['RSI(14)', '최근 14개 봉의 오른 폭 대 내린 폭(0~100) · 강한 추세에서는 70 위에 오래 머물기도 함'],
  ['MACD', '12개·26개 봉 평균의 차이(MACD)와 그 9개 평균(시그널선) · 막대가 커지면 그쪽 힘이 세지는 중'],
  ['가우시안 채널', '가격을 아주 매끄럽게 만든 가운데 선(144봉, 4겹 필터) ± 하루 움직임 폭 × 1.414 · 가운데 선이 오르면 초록, 내리면 빨강 · 처음 144봉은 값이 안정되지 않아 비움'],
  ['볼린저 2σ', '20봉 평균 ± 표준편차(σ) 2배 · 가격은 대개 이 띠 안에 머묾 · 띠가 아주 좁아지면 큰 움직임 전 조용한 구간인 경우가 많음'],
  ['비율 차트', "검색 줄의 '비교'를 켜고 두 종목을 넣으면(또는 XLK/XLV) 앞 종목 가격 ÷ 뒤 종목 가격 · 오르면 앞 종목이 상대적으로 강함 · 지표도 그 비율에 그대로 적용"],
  ['지지·저항', `좌우 ${CHS_SR.lb}봉 중 가장 높은 고점(주황 저항)·낮은 저점(초록 지지)에서 ATR 절반 두께로 오른쪽으로 뻗음 · 종가가 뚫으면 끝`],
  ['신호 ▲▼', `좌우 ${CHS_SIG.lb}봉 저점이 볼린저 하단 아래·RSI ${CHS_SIG.rsiLo} 이하면 ▲, 고점이 상단 위·RSI ${CHS_SIG.rsiHi} 이상이면 ▼ · 오른쪽 ${CHS_SIG.rb}봉 뒤 확정(늦게 찍힘)`],
  ['바닥', `▲ 이면서 가우시안 띠 아래·RSI ${CHS_SIG.rsiBottom} 이하이거나, 상승 다이버전스(Bull)가 함께 나온 자리`],
  ['실적 E', '실적 발표일 · 초록 = EPS 가 예상 이상, 빨강 = 미달(최근 4분기, Nasdaq.com)'],
  ['옵션 가격대', '가장 가까운 월물 만기 기준 · 콜 벽 = 위쪽 콜 미결제약정 최대, 풋 벽 = 아래쪽 풋 최대, 맥스페인 = 만기에 옵션 매수자가 가장 적게 받는 가격'],
  ['다이버전스', '가격은 더 높은 고점인데 RSI 는 더 낮은 고점 = Bear(오르는 힘이 약해짐), 반대 = Bull · 고점·저점은 오른쪽 5봉이 지나야 확정되므로 늦게 표시됨'],
];

// 국기·자산 아이콘 — 내 종목이면 그 항목 그대로, 검색한 종목은 통화로 나라를 고른다
function chsFlag(info, data){
  if (info.ratio) return '';
  if (info.ref) return cbFlagCell({cls:cbCls(info.ref), i:info.ref},24,14);
  const cur = String((data&&data.cur)||info.cur||'').toUpperCase();
  const pseudo = {tkr:info.tkr, name:info.name, grp:'주식', cur:cur||'USD'};
  return cbFlagCell({cls:cbCls(pseudo), i:pseudo},24,14);
}
function cbRenderChart(){
  const el = document.getElementById('cb-chart2'); if (!el) return;
  if (_chsOwner!=='전체' && OWNERS.indexOf(_chsOwner)<0) _chsOwner = '전체';
  const ownerF = _chsOwner==='전체' ? null : _chsOwner;
  const list = chsHoldings(ownerF), F = chsFrame(), frame = CHS_FRAMES[_chsFrame] ? _chsFrame : 'D';
  if (!F.ranges[_chsRange]) _chsRange = F.def;
  // 처음 들어오면 내 종목 첫째(평가액 순)를 보여 주고, 그 뒤로는 검색한 종목을 유지한다
  if (!_chsTkr && list[0]){ _chsTkr = list[0].tkr; _chsPickInfo = {tkr:list[0].tkr, name:list[0].name, cur:list[0].cur, ref:list[0].ref}; chsRemember(_chsTkr); }
  cbSetHead('미국·국내 종목을 검색해 봉 차트(일·주·월·년)로 추세·과열·힘을 읽는 연습 · 공부용(매매 신호 아님)', cbOwnerBtns(_chsOwner,'chsOwner'));
  // 검색 줄 — 검색 상자 · 보기 · 최근 조회 5개를 한 줄에(2026-11-26 사용자 요청 — '내 종목' 목록은 뺐다)
  const chip = (t, on) => { const nm = chsNameOf(t); return `<button class="trd-chip${on?' is-on':''}" onclick="chsPick('${cbEsc(t)}')" title="${cbEsc(nm)}${nm!==t?' · '+cbEsc(t):''}"${on?' aria-current="true"':''}>${cbEsc(nm)}</button>`; };
  const recent = _chsRecent.slice(0, CHS_RECENT_MAX);
  const search = `<div class="chs-search">
      <form class="chs-form${_chsCompare?' is-compare':''}" onsubmit="event.preventDefault();chsSearch()">
        <label class="sr-only" for="chs-q">${_chsCompare?'기준 종목':'종목 이름·티커·코드'}</label>
        <input id="chs-q" class="cb-input" type="search" autocomplete="off" data-no-comma="1" placeholder="${_chsCompare?'기준 종목 — 예: 애플':'종목 검색 — 애플, AAPL, 삼성전자, 005930'}" value="${cbEsc(_chsQuery)}">
        ${_chsCompare?`<span class="chs-div-sign" aria-hidden="true">÷</span><label class="sr-only" for="chs-q2">비교할 종목</label><input id="chs-q2" class="cb-input" type="search" autocomplete="off" data-no-comma="1" placeholder="비교할 종목 — 예: 삼성전자" value="${cbEsc(_chsQuery2)}">`:''}
        <button class="cb-btn" type="submit"${_chsSearchBusy?' disabled':''}>${_chsSearchBusy?'찾는 중…':'보기'}</button>
        <label class="chs-cmp" title="두 종목의 가격 비율(앞 ÷ 뒤)을 봉 차트로 — 오르면 앞 종목이 상대적으로 강함"><input type="checkbox" data-chs-cmp="1"${_chsCompare?' checked':''} onchange="chsCompareToggle(this.checked)"> 비교</label>
      </form>
      ${recent.length?`<div class="chs-recent" role="group" aria-label="최근 조회"><span>최근</span>${recent.map(t=>chip(t, t===_chsTkr)).join('')}</div>`:''}
      ${_chsSearchErr?`<p class="trd-err chs-err" role="alert">${cbEsc(_chsSearchErr)}</p>`:''}
    </div>`;
  if (!_chsTkr){
    el.innerHTML = `<div class="cb-panel chs-panel">${search}${cbEmptyHtml('볼 종목을 검색하세요','종목 이름이나 티커를 넣으면 그 종목의 봉 차트와 지표를 여기서 봅니다.',[])}</div>`;
    return;
  }
  const info = _chsPickInfo && _chsPickInfo.tkr===_chsTkr ? _chsPickInfo : chsInfoFor(_chsTkr);
  const row = info.ratio ? null : chsHoldings(ownerF).find(r=>r.tkr===_chsTkr) || null;
  const key = chsCacheKey(_chsTkr, frame), data = _chsCache[key];
  if (!data && !_chsErr[key]) chsLoad(_chsTkr, frame);
  const sel = `<div class="owner-tabs chs-show" role="group" aria-label="겹쳐 그릴 지표">${CHS_OVERLAYS.map(([k,l])=>`<button class="owner-btn${_chsShow[k]?' active':''}" data-chs-show="${k}" aria-pressed="${_chsShow[k]}" onclick="chsToggle('${k}')">${l}</button>`).join('')}</div>`;
  const frames = `<div class="owner-tabs chs-frames" role="group" aria-label="봉 단위">${Object.entries(CHS_FRAMES).map(([k,f])=>`<button class="owner-btn${k===frame?' active':''}" data-chs-frame="${k}" aria-pressed="${k===frame}" onclick="chsFramePick('${k}')">${f.label}</button>`).join('')}</div>`;
  const logBtn = `<div class="owner-tabs" role="group" aria-label="가격 눈금"><button class="owner-btn${_chsLog?' active':''}" data-chs-log="1" aria-pressed="${_chsLog}" onclick="chsLogToggle()" title="가격 눈금을 로그로 — 같은 % 움직임이 같은 높이">로그</button></div>`;
  const rangeKeys = Object.keys(F.ranges);
  // 년봉은 '전체' 하나뿐이지만 그대로 그린다. 봉 단위 버튼은 맨 오른쪽에 둔다 — 기간 버튼 수가 바뀌어도 누른 자리에서 움직이지 않게
  const ranges = `<div class="owner-tabs" role="group" aria-label="보이는 기간">${rangeKeys.map(k=>`<button class="owner-btn${k===_chsRange?' active':''}" data-chs-range="${k}" aria-pressed="${k===_chsRange}" onclick="chsRangePick('${k}')">${F.ranges[k][0]}</button>`).join('')}</div>`;
  let body, priceHead = '';
  if (!data){
    body = _chsErr[key]
      ? `<div class="chs-msg">${F.label}을 받지 못했습니다(${cbEsc(_chsErr[key])}). <button class="cb-btn" onclick="delete _chsErr['${cbEsc(key)}'];cbRenderChart()">다시 시도</button></div>`
      : `<div class="chs-msg" role="status">${F.label}을 받는 중…</div>`;
    _chsView = null;
  } else {
    const all = data.bars, ind = chsIndicators(all), keep = Math.min(all.length, F.ranges[_chsRange][1]);
    const off = all.length - keep, bars = all.slice(off), cur = data.cur || info.cur || '';
    const avg = row && row.cur===cur ? chsAvg(row) : null;
    const last = all[all.length-1], prev = all[all.length-2], chg = prev ? (last.c/prev.c-1)*100 : 0, d = chsDate(last.t);
    const inProgress = chsInProgress(last, frame);
    const ratio = cur==='RATIO', rp = ratio ? chsRatioParts(_chsTkr) : null;
    // 실적·옵션은 미국 종목의 일봉·주봉에서만(월·년봉에서는 한 달 뒤 만기 옵션이 뜻이 없다)
    const evOk = _chsShow.ev && (frame==='D'||frame==='W') && chsEvWanted(_chsTkr, cur);
    if (evOk && !_chsEv[_chsTkr]) chsLoadEvents(_chsTkr);
    const ev = evOk && _chsEv[_chsTkr] && _chsEv[_chsTkr].success ? _chsEv[_chsTkr] : null;
    _chsView = {bars, allBars:all, ind, off, cur, avg, frame, inProgress, show:{..._chsShow}, log:_chsLog, ratio, ev};
    const fx = ratio && data.fx && Array.isArray(data.fx.from) ? data.fx.from : null;
    const rn = rp ? rp.map(chsNameOf) : [];
    const ratioNote = ratio ? `${cbEsc(rn[0])} 가격 ÷ ${cbEsc(rn[1])} 가격 — 선이 오르면 ${cbEsc(rn[0])} 쪽이 ${cbEsc(rn[1])}보다 강했다는 뜻입니다. 고가·저가는 근사값이고 거래량은 없습니다.${fx?` 두 종목 통화가 달라(${cbEsc(fx[0])}·${cbEsc(fx[1])}) 날마다의 환율로 둘 다 달러로 바꿔 나눴습니다 — 환율 변화까지 들어간 비교입니다.`:''}` : '';
    const reads = chsReadings(all, ind, avg, frame, ev);
    const svg = chsChartSvg(_chsView);
    const MA = chsMaList(frame);
    const when = frame==='D' ? `${d.m}월 ${d.d}일 종가` : inProgress ? `이번 ${frame==='W'?'주':frame==='M'?'달':'해'} 진행 중 · 전 봉 대비` : '마지막 봉 종가 · 전 봉 대비';
    const fewBars = [...MA.filter(m=>all.length<m.n).map(m=>m.label), ...(all.length<=14?['RSI(14)']:[]), ...(all.length<34?['MACD']:[])];
    priceHead = `<div class="chs-price"><b class="cb-num">${chsNum(last.c,cur)}</b> <span class="chs-cur">${ratio?'비율':cbEsc(cur)}</span> <em class="cb-num ${chg>=0?'is-up':'is-dn'}">${chg>=0?'+':''}${chg.toFixed(2)}%</em><small>${when} · Yahoo ${F.label}</small></div>`;
    body = `<div class="chs-top">
        <div class="chs-legend" aria-label="범례">${_chsShow.ma?MA.map(m=>`<span><i class="chs-sw ${m.cls}"></i>${m.label}${m.sub?` <small>${m.sub}</small>`:''}</span>`).join(''):''}${_chsShow.ma?'<i class="chs-legend-br" aria-hidden="true"></i>':''}${_chsShow.gc?'<span><i class="chs-sw is-gc"></i>가우시안 채널 <small>오름 초록 · 내림 빨강</small></span>':''}${_chsShow.bb?'<span><i class="chs-sw is-bb"></i>볼린저 ±2σ</span>':''}${_chsShow.sr?'<span><i class="chs-sw is-sr"></i>지지·저항 <small>초록 지지 · 주황 저항</small></span>':''}${_chsShow.sig?'<span><i class="chs-sw is-sig"></i>신호 <small>▲ 매수 후보 · ▼ 매도 후보</small></span>':''}${ev?'<span><i class="chs-sw is-earn">E</i>실적 발표</span>':''}${_chsView.optShown&&_chsView.optShown.length?'<span><i class="chs-sw is-opt"></i>옵션 가격대</span>':''}${_chsView.avgShown?'<span><i class="chs-sw is-avg"></i>내 평균 매입가</span>':avg?`<span class="chs-avg-off">내 평균 매입가 ${chsNum(avg.price,cur)} — 이 기간 가격 범위 밖</span>`:''}</div>
      </div>
      ${ratio?`<p class="chs-note">${ratioNote}</p>`:''}
      ${fewBars.length||inProgress?`<p class="chs-note">${inProgress?`마지막 봉(옅은 바탕)은 아직 끝나지 않은 이번 ${frame==='W'?'주':frame==='M'?'달':'해'}입니다 — 끝날 때까지 모양이 바뀝니다. `:''}${fewBars.length?`${F.label}이 ${all.length}개뿐이라 ${fewBars.join('·')}은 그릴 수 없습니다.`:''}</p>`:''}
      <div class="chs-plot cb-chart-scroll"><div class="chs-plot-inner">${svg}<div id="chs-tip" class="chs-tip" hidden></div></div></div>
      <div class="chs-reads" style="--chs-cols:${reads.length<=4?reads.length:Math.ceil(reads.length/2)}">${reads.map(r=>`<div class="chs-read is-${r.tone}"><div class="chs-read-head"><span>${r.title}</span>${r.value?`<b class="cb-num">${r.value}</b>`:''}</div><div class="chs-read-word">${r.word}</div><p>${r.text}</p>${r.note?`<small>${r.note}</small>`:''}</div>`).join('')}</div>`;
  }
  el.innerHTML = `<div class="cb-panel chs-panel">
      ${search}
      <div class="chs-head"><div class="cb-panel-title">${chsFlag(info, data)}<span class="chs-name" title="${cbEsc(info.name)}">${cbEsc(info.name)}</span>${info.name!==info.tkr&&!info.ratio?` <span class="chs-tkr">${cbEsc(info.tkr)}</span>`:''}${row?'<span class="chs-mine">보유</span>':''}${info.ratio?'<span class="chs-mine">비율</span>':''}</div><div class="chs-tools">${ranges}${logBtn}${frames}</div></div>
      <div class="chs-show-row">${priceHead}<div class="chs-show-btns"><span>겹쳐 그리기</span>${sel}</div></div>
      ${body}
    </div>
    <div class="cb-panel chs-guide">
      <div class="cb-panel-title">읽는 법</div>
      <dl class="chs-guide-list">${CHS_GUIDE.map(([t,line])=>`<div><dt>${t}</dt><dd>${line}</dd></div>`).join('')}</dl>
      <small class="fin-callout">공부용 — 지난 가격을 요약한 것이라 매매 신호가 아닙니다. Yahoo Finance 가격(배당·분할 보정 전)이라 증권사 화면과 조금 다를 수 있습니다.</small>
    </div>`;
}
