// 성과 비교 화면(perf2) — cobalt.js 에서 옮겨 온 화면 렌더러(2026-11-23, 동작 변경 없음).
// cobalt.js 보다 먼저 로드한다(CB_VIEWS 가 이 파일의 렌더 함수를 참조한다). 맨 위에서는 함수·상태 선언만 하고,
// cobalt.js 의 상수·상태는 함수 안에서만 쓴다 — 로드 때 쓰면 아직 없는 이름이라 오류가 난다(test_source_split.mjs).

// ───────────────────────── 페이지: 성과 비교 ─────────────────────────
function cbLastVal(arr){ if(!Array.isArray(arr)) return null; for(let k=arr.length-1;k>=0;k--){ if(arr[k]!=null) return arr[k]; } return null; }
let _cbPerfVerifyPromise = null;
function cbVerifyPerfOwnersOnOpen(){
  if (_cbPerfVerifyPromise || typeof fetchBenchmarkData !== 'function') return;
  const investedOwners = new Set((pfolioData||[])
    .filter(i=>i && i.qty>0 && (i.grp==='주식' || i.grp==='가상화폐' || i.grp==='금'))
    .map(i=>i.owner));
  const missing = OWNERS.filter(owner=>
    investedOwners.has(owner) &&
    !CB_PERF_TFS.some(tf=>cbLastVal(((benchData[tf]||{}).data||{})[owner])!=null)
  );
  if (!missing.length) return;
  _cbPerfVerifyPromise = Promise.allSettled(missing.map(owner=>fetchBenchmarkData(owner)))
    .finally(()=>{
      _cbPerfVerifyPromise = null;
      if (_cobaltActive==='perf2') cbRenderPerf();
    });
}
// 비교 지수 색 — 테마와 상관없이 읽히는 회색 두 단계.
// 소유주 선도 회색 단계(ownerColors, 2026-12-09 사용자 결정 A안)라 지수는 선 모양으로 가른다:
// 사람 = 실선, S&P 500 = 점선(dash:'dot'), KOSPI = 파선(dash:true). 색만으로 가르지 않는다.
const CB_PERF_BENCH_COLOR = { 'S&P 500':'#9aa3b5', 'KOSPI':'#7d8799' };
// 그래프 선의 점선·파선 무늬 — 범례 견본(cbPerfSwatch)과 같은 모양
const CB_PERF_DOT = 'stroke-dasharray="0.1 4.2" stroke-linecap="round"';
// 범례·카드·설명 상자의 선 모양 견본(그래프의 선 종류와 같다)
function cbPerfSwatch(e, w){
  return e.dash
    ? `<span style="width:${w}px;height:0;border-top:2px ${e.dash==='dot'?'dotted':'dashed'} ${e.color};flex-shrink:0"></span>`
    : `<span style="width:${w}px;height:${e.isBench?2:3}px;border-radius:2px;background:${e.color};flex-shrink:0"></span>`;
}
let _cbPerfMoreOpen=false;   // 기간별 표 펼침 — 다른 화면에 갔다 오면 접힌다(cbResetViewState)
function cbPerfMoreToggle(d){ _cbPerfMoreOpen=!!d.open; const s=d.querySelector('summary'); if(s) s.textContent=`기간별 수익률·최대 낙폭 표 ${d.open?'접기':'펼치기'}`; }
// ── 성과(2026-12-06 사용자 결정 — 프로 대시보드 시안. 예전 '한 줄 결승선'·진짜 내 수익률 카드·잔디를 대신한다) ──
// 머리줄 소유주 → 지표 7칸(수익률·S&P·KOSPI·변동성·샤프·최대 낙폭·순입금) → 누적 수익률(실제 기록 | 지금 보유 가정) + 아래 낙폭
// → 월별 수익률 표 | 손익 기여 → 넣은 돈과 값 변동 | 이번 달 계단 → 환율 효과.
// '실제 기록' 수익률은 넣은 돈을 뺀 시간가중이다. 넣은 돈(flow, 그 전 기록은 매입원가 차이)을 아는 날이 CB_PERF_DAILY_MIN 일을 넘으면 일별로,
// 그 전에는 월말 기록(reportTwrSeries, 수정 디츠)으로 잰다. 변동성·샤프는 일별 기록이 CB_PERF_VOL_MIN 일 쌓여야 낸다(그 전엔 회색 '—').
const CB_PERF_DAILY_MIN=20, CB_PERF_VOL_MIN=60, CB_PERF_RF=0.03;
let _cbPerfMode=null;   // 'real' | 'hold' | null(자동 — 실제 기록 선을 그릴 수 있으면 실제 기록, 2026-12-11)
// 일별 넣은 돈 뺀 수익률 — 그날 넣거나 뺀 돈은 기록의 flow(앞 기록과 종목 수량을 견준 값, holdingsFlowKRW, 2026-12-10 부터)를 쓴다.
// flow 가 없거나 바로 앞 기록과 견준 값이 아니면(flowFrom 이 다르면) 이틀의 매입원가 차이로 대신한다(2026-12-06~09 기록) — 그것도 없으면 그 날은 건너뛴다.
// 그날 수익률 = (오늘 − 어제 − 넣은 돈) ÷ (어제 + 넣은 돈의 절반) — 월말 수익률(reportTwrSeries)과 같은 수정 디츠 식이다.
function cbDailyTwr(history, ownerF){
  const val=e=>ownerF?finSnapshotOwnerInvestment(e,ownerF):finSnapshotInvestment(e);
  const num=v=>{ const n=Number(v); return v==null||v===''||!Number.isFinite(n)?null:n; };
  const cost=e=>num(ownerF?(e.costByOwner&&e.costByOwner[ownerF]):e.cost);
  const flowOf=e=>num(ownerF?(e.flowByOwner&&e.flowByOwner[ownerF]):e.flow);
  const rows=(Array.isArray(history)?history:[]).filter(e=>e&&typeof e.date==='string')
    .map(e=>({date:e.date,v:val(e),c:cost(e),f:flowOf(e),from:e.flowFrom})).filter(p=>Number.isFinite(p.v)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
  const days=[];
  for(let k=1;k<rows.length;k++){
    const a=rows[k-1], b=rows[k];
    const flow=b.f!=null&&b.from===a.date?b.f:a.c!=null&&b.c!=null?b.c-a.c:null;
    if(flow==null||!(a.v>0)) continue;
    const base=a.v+flow/2;
    if(!(base>0)) continue;
    days.push({date:b.date,prev:a.date,r:(b.v-a.v-flow)/base,flow,v:b.v});
  }
  return days;
}
// 수익률 사슬 → 누적·낙폭·변동성·샤프. 연 환산은 달력 날짜로 한다(주말 기록도 하루로 남기 때문에 252 를 쓰면 줄어든다).
function cbPerfChainStats(rs, spanDays){
  const n=rs.length; if(!n) return null;
  let c=1, pk=1, mdd=0; const cum=[], dd=[];
  rs.forEach(r=>{ c*=1+r; pk=Math.max(pk,c); const d=c/pk-1; if(d<mdd) mdd=d; cum.push(c-1); dd.push(d); });
  let vol=null, sharpe=null, annRet=null;
  if(n>=CB_PERF_VOL_MIN&&spanDays>0){
    const mean=rs.reduce((s,r)=>s+r,0)/n, sd=Math.sqrt(rs.reduce((s,r)=>s+(r-mean)**2,0)/(n-1));
    const perYear=n/(spanDays/365);
    vol=sd*Math.sqrt(perYear); annRet=Math.pow(c,365/spanDays)-1;
    sharpe=vol>0?(annRet-CB_PERF_RF)/vol:null;
  }
  return {cum:c-1, mdd, now:dd[dd.length-1], cumArr:cum, ddArr:dd, vol, sharpe, annRet, n};
}
function cbDaySpan(a,b){ return Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000); }
// 비교 지수 일별 — benchData['1Y'] 의 'MM/DD' 를 끝에서 거꾸로 읽어 날짜를 붙인다(cbBenchMonthEnds 와 같은 방식).
function cbBenchByDate(sel, todayKey){
  const labels=(sel&&sel.labels)||[], out={'S&P 500':{},'KOSPI':{}};
  if(!labels.length) return out;
  const today=String(todayKey);
  let y=Number(today.slice(0,4)), m0=Number(String(labels[labels.length-1]).slice(0,2));
  if(m0>Number(today.slice(5,7))) y--;
  const keys=Array(labels.length);
  for(let i=labels.length-1;i>=0;i--){ const [mm,dd]=String(labels[i]).split('/').map(Number); if(mm>m0) y--; m0=mm; keys[i]=`${y}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`; }
  Object.keys(out).forEach(k=>{ const arr=((sel.data||{})[k])||[]; keys.forEach((d,i)=>{ if(Number.isFinite(arr[i])) out[k][d]=arr[i]; }); });
  return out;
}
// 실제 기록 한 줄 — 일별(원가 기록이 충분할 때) 또는 월말. 점: {key,label,c(누적),b:{S&P,KOSPI}(같은 기간 누적)}, flows = 그동안 넣은 돈.
function cbPerfReal(ownerF, todayKey){
  const days=cbDailyTwr(window._netWorthHistory, ownerF);
  const sel=typeof benchData!=='undefined'?benchData['1Y']:null;
  if(days.length>=CB_PERF_DAILY_MIN){
    const bd=cbBenchByDate(sel,todayKey), keys=['S&P 500','KOSPI'];
    const at=(k,date)=>{ const m=bd[k]; if(m[date]!=null) return m[date]; let best=null; Object.keys(m).forEach(d=>{ if(d<=date&&(best==null||d>best)) best=d; }); return best==null?null:m[best]; };
    const b0={}; keys.forEach(k=>{ b0[k]=at(k,days[0].prev); });
    const st=cbPerfChainStats(days.map(d=>d.r), cbDaySpan(days[0].prev,days[days.length-1].date));
    const pts=[{key:days[0].prev,c:0,b:{'S&P 500':b0['S&P 500']!=null?0:null,KOSPI:b0.KOSPI!=null?0:null},dd:0}]
      .concat(days.map((d,i)=>{ const b={}; keys.forEach(k=>{ const v=at(k,d.date); b[k]=v!=null&&b0[k]!=null?(1+v/100)/(1+b0[k]/100)-1:null; }); return {key:d.date,c:st.cumArr[i],b,dd:st.ddArr[i]}; }));
    return {mode:'daily', pts, st, days, flows:days.reduce((s,d)=>s+d.flow,0), n:days.length, from:days[0].prev, costDays:days.length};
  }
  if(typeof reportTwrSeries!=='function') return {mode:'none', costDays:days.length};
  const ok=reportTwrSeries(reportTimeline(ownerF,todayKey),ownerF,reportLastYms(todayKey,12)).filter(m=>!m.none);
  if(!ok.length) return {mode:'none', costDays:days.length};
  const ends=cbBenchMonthEnds(sel,todayKey), bc={'S&P 500':1,KOSPI:1}, ba={'S&P 500':true,KOSPI:true};
  const st=cbPerfChainStats(ok.map(m=>m.r), 0);
  const pts=[{key:reportPrevYm(ok[0].ym),c:0,b:{'S&P 500':0,KOSPI:0},dd:0}].concat(ok.map((m,i)=>{
    const b={}; ['S&P 500','KOSPI'].forEach(k=>{ const r=cbBenchMonthReturn(ends[k],m.ym); if(r==null) ba[k]=false; else bc[k]*=1+r; b[k]=ba[k]?bc[k]-1:null; });
    return {key:m.ym,c:m.cum,b,dd:st.ddArr[i],live:m.live}; }));
  return {mode:'monthly', pts, st, flows:ok.reduce((s,m)=>s+m.flow,0), n:ok.length, from:reportPrevYm(ok[0].ym), costDays:days.length};
}
// 지표 칸 작은 그림(2026-12-10 소연 '성과만 넣기' — 시안 그대로). 값은 cbPerfReal 이 이미 구한 것만 쓴다.
// 수익률·S&P 500·KOSPI = 한 눈금(0 세로선) 막대, 지수 칸의 강조색 눈금 = 내 수익률. 변동성 = 최근 거래일 30일 하루 등락(±1.5% 고정),
// 샤프 = 0~3 막대(눈금 1 = 좋은 편), 최대 낙폭 = 깊이 막대(0~20%, 더 깊으면 그만큼 · 눈금 = 지금 깊이).
// 날짜별 낙폭은 실제 기록 그래프 아랫단이, 달마다 넣은 돈은 '넣은 돈과 값 변동'이 그리므로 같은 그림을 칸에 두지 않는다(순입금 그림 없음).
const CB_PERF_VIZ_DAYS=30, CB_PERF_VIZ_DAY_MAX=0.015, CB_PERF_VIZ_DD_FLOOR=0.2;
function cbPerfWeekday(key){ const w=new Date(String(key)+'T12:00:00').getDay(); return w!==0&&w!==6; }
function cbPerfKpiViz(real){
  const st=real&&real.st, last=real&&real.pts?real.pts[real.pts.length-1]:null, out={};
  if(!st||!last) return out;
  const sp=last.b['S&P 500'], ks=last.b.KOSPI;
  const all=[st.cum,sp,ks].filter(Number.isFinite), lo=Math.min(0,...all), hi=Math.max(0,...all);
  const bar=(v,o)=>Number.isFinite(v)?cbVizMeter(v,hi,Object.assign({lo},o)):'';
  out.twr=bar(st.cum,{color:'var(--acc)'});
  out.sp=bar(sp,{color:'var(--t3)',tick:st.cum,tickColor:'var(--acc)'});
  out.ks=bar(ks,{color:'var(--t3)',tick:st.cum,tickColor:'var(--acc)'});
  if(real.mode==='daily'&&st.vol!=null){
    out.vol=cbVizDiv((real.days||[]).filter(d=>cbPerfWeekday(d.date)).slice(-CB_PERF_VIZ_DAYS).map(d=>d.r),{max:CB_PERF_VIZ_DAY_MAX});
    if(st.sharpe!=null) out.sharpe=cbVizMeter(Math.max(0,st.sharpe),3,{tick:1,color:'var(--acc)'});
  }
  if(st.mdd<0) out.mdd=cbVizMeter(-st.mdd,Math.max(CB_PERF_VIZ_DD_FLOOR,-st.mdd),{tick:Math.max(0,-(st.now||0)),color:'var(--dn)'});
  return out;
}
function cbPerfPct(v){ return v==null||!Number.isFinite(v)?'—':(v>0?'+':v<0?'−':'')+Math.abs(v*100).toFixed(1)+'%'; }
function cbPerfPp(v){ return v==null||!Number.isFinite(v)?'—':(v>0?'+':v<0?'−':'')+Math.abs(v*100).toFixed(1)+'%p'; }
function cbPerfKeyLab(key){ return key.length===7?`${Number(key.slice(5))}월`:cbProMd(key); }
function cbPerfKeyLong(key){ return key.length===7?`${key.slice(0,4)}년 ${Number(key.slice(5))}월 말`:cbProWhen(key); }
// 누적 수익률 그래프(실제 기록) — 위: 가구(또는 고른 사람) 굵은 강조색 선 + S&P 점선 + KOSPI 파선, 끝 이름표. 아래: 고점 대비 낙폭(물에 잠긴 깊이).
function cbPerfRealSvg(real, color, who){
  const pts=real.pts, n=pts.length, W=1160, H1=226, H2=78, pt=12, pl=54, pr=104, gapY=30, H=H1+H2+gapY;
  const X=i=>pl+(n>1?i/(n-1):0)*(W-pl-pr);
  const vals=pts.flatMap(p=>[p.c,p.b['S&P 500'],p.b.KOSPI]).filter(v=>v!=null&&Number.isFinite(v));
  const hi=Math.max(0.02,...vals), lo=Math.min(-0.02,...vals), stepRaw=(hi-lo)/4;
  const step=[0.01,0.02,0.05,0.1,0.2,0.5,1].find(s=>s>=stepRaw)||1;
  const top=Math.ceil(hi/step)*step, bot=Math.floor(lo/step)*step;
  const Y=v=>pt+(top-v)/((top-bot)||1)*(H1-pt-6);
  const ticks=[]; for(let v=bot;v<=top+1e-9;v+=step) ticks.push(Math.round(v*1e6)/1e6);
  const line=(get,attrs,cls)=>{ let d=''; pts.forEach((p,i)=>{ const v=get(p); if(v==null) return; d+=(d?'L':'M')+X(i).toFixed(1)+','+Y(v).toFixed(1); }); return d?`<path${cls?` class="${cls}" pathLength="1"`:''} d="${d}" fill="none" ${attrs}/>`:''; };
  const last=pts[n-1], ends=[last.c,last.b['S&P 500'],last.b.KOSPI], idx=ends.map((v,k)=>v==null?-1:k).filter(k=>k>=0), ys=[];
  cbSpreadLabels(idx.map(k=>Y(ends[k])+4),15,pt+8,H1-4).forEach((y,j)=>{ ys[idx[j]]=y; });
  const endLab=(k,txt,st)=>ends[k]==null?'':`<text x="${X(n-1)+8}" y="${ys[k].toFixed(1)}" class="pro-ax"${st?` style="${st}"`:''}>${txt} ${cbPerfPct(ends[k])}</text>`;
  const ddMin=Math.min(-0.05,Math.floor(Math.min(...pts.map(p=>p.dd||0))*20)/20), y0=H1+gapY, Yd=v=>y0+(-v)/(-ddMin)*(H2-6);
  let dda=`M${X(0).toFixed(1)},${y0}`; pts.forEach((p,i)=>{ dda+=`L${X(i).toFixed(1)},${Yd(p.dd||0).toFixed(1)}`; }); dda+=`L${X(n-1).toFixed(1)},${y0}Z`;
  const xt=cbPerfTickIdx(n,7).map(i=>`<text x="${X(i).toFixed(1)}" y="${H1+14}" text-anchor="${i===0?'start':i===n-1?'end':'middle'}" class="pro-ax">${cbPerfKeyLab(pts[i].key)}</text>`).join('');
  window._cbProCharts.perf={W,H,x1:pl,x2:W-pr,y1:pt,y2:H,color,
    pts:pts.map((p,i)=>({x:X(i),y:Y(p.c)})),
    tip:k=>{ const p=pts[k], row=(sw,lab,v)=>`<span><i><i class="pro-xh-sw" style="${sw}"></i>${lab}</i><b class="cb-num" style="${cbGainStyle(v,v==null)}">${cbPerfPct(v)}</b></span>`;
      return `<em>${cbPerfKeyLong(p.key)}${p.live?' · 진행 중':''}</em>`+row(`background:${color}`,who,p.c)
        +row(`background:${CB_PERF_BENCH_COLOR['S&P 500']}`,'S&amp;P 500',p.b['S&P 500'])+row(`background:${CB_PERF_BENCH_COLOR.KOSPI}`,'KOSPI',p.b.KOSPI)
        +`<span>고점 대비<b class="cb-num" style="${cbGainStyle(p.dd,!p.dd)}">${p.dd?cbPerfPct(p.dd):'0%'}</b></span>`; }};
  return `<div class="pro-chart" data-chart="perf" onmousemove="cbProHover(event,'perf')" onmouseleave="cbProHover(null,'perf')">`
    +`<svg viewBox="0 0 ${W} ${H}" class="pro-svg" role="img" aria-label="${cbEsc(who)} 누적 수익률 ${cbPerfPct(last.c)}, S&amp;P 500 ${cbPerfPct(last.b['S&P 500'])}">`
    +ticks.map(v=>`<line x1="${pl}" x2="${W-pr}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" style="stroke:var(--grid)"${Math.abs(v)<1e-9?' stroke-width="1.6"':''}/><text x="${pl-8}" y="${(Y(v)+4).toFixed(1)}" text-anchor="end" class="pro-ax">${v>0?'+':''}${Math.round(v*100)}%</text>`).join('')
    +xt
    +line(p=>p.b.KOSPI,`stroke="${CB_PERF_BENCH_COLOR.KOSPI}" stroke-width="1.4" stroke-dasharray="5 4"`)
    +line(p=>p.b['S&P 500'],`stroke="${CB_PERF_BENCH_COLOR['S&P 500']}" stroke-width="2.2" ${CB_PERF_DOT}`)
    +line(p=>p.c,`stroke="${color}" stroke-width="2.4" stroke-linejoin="round"`,'pro-draw')
    +`<circle class="pro-end" cx="${X(n-1).toFixed(1)}" cy="${Y(last.c).toFixed(1)}" r="3.5" fill="${color}"/>`
    +endLab(0,cbEsc(who),'fill:var(--acc-tx);font-weight:800')+endLab(1,'S&amp;P')+endLab(2,'KOSPI')
    +`<line x1="${pl}" x2="${W-pr}" y1="${y0}" y2="${y0}" style="stroke:var(--bd2)"/><path class="pro-area" d="${dda}" style="fill:var(--dn);opacity:.26"/>`
    +`<text x="${pl-8}" y="${y0+4}" text-anchor="end" class="pro-ax">0%</text><text x="${pl-8}" y="${(Yd(ddMin)+4).toFixed(1)}" text-anchor="end" class="pro-ax">${Math.round(ddMin*100)}%</text>`
    +`<text x="${W-pr+8}" y="${y0+16}" class="pro-ax">고점 대비</text><text x="${W-pr+8}" y="${y0+32}" class="pro-ax">낙폭</text></svg>`
    +cbProXhHtml('perf')+`</div>`;
}
// 월별 수익률 표 — 연도 × 12달 + 연간(이어 곱함), 연도마다 S&P 500 줄. 값은 reportTwrSeries 그대로(성과 지표·홈 '올해 수익률'과 같은 식).
// 칸 진하기 = |수익률| ÷ 6%(넘으면 가장 진함). 기록 없는 달은 빈칸이다(0 으로 칠하지 않는다).
function cbPerfMonthTable(ownerF, todayKey){
  if(typeof reportTwrSeries!=='function') return null;
  const tl=reportTimeline(ownerF,todayKey); if(!tl.length) return null;
  const first=tl[0].ym, yms=[]; let ym=String(todayKey).slice(0,7);
  for(let i=0;i<60&&ym>=first;i++){ yms.unshift(ym); ym=reportPrevYm(ym); }
  const series=reportTwrSeries(tl,ownerF,yms).filter(m=>!m.none);
  if(!series.length) return null;
  const ends=cbBenchMonthEnds(typeof benchData!=='undefined'?benchData['1Y']:null,todayKey);
  const by=new Map(series.map(m=>[m.ym,m]));
  const years=[...new Set(series.map(m=>m.ym.slice(0,4)))].sort().reverse();
  return years.map(y=>{
    const cells=[], bench=[]; let c=1, bc=1, bAll=true, any=false;
    for(let m=1;m<=12;m++){ const k=`${y}-${String(m).padStart(2,'0')}`, x=by.get(k);
      if(x){ c*=1+x.r; any=true; const b=cbBenchMonthReturn(ends['S&P 500'],k); if(b==null) bAll=false; else bc*=1+b; cells.push({ym:k,r:x.r,live:x.live}); bench.push(b); }
      else { cells.push(null); bench.push(null); } }
    return {y, cells, bench, ytd:any?c-1:null, bytd:any&&bAll&&bench.some(v=>v!=null)?bc-1:null};
  });
}
function cbPerfHeat(v){ if(v==null) return ''; const a=Math.min(1,Math.abs(v)/0.06); return `background:color-mix(in srgb,${v>=0?'var(--up)':'var(--dn)'} ${Math.round(10+a*42)}%,transparent)`; }
function cbPerfMonthTableHtml(rows){
  if(!rows) return `<p class="pro-empty">월말 기록이 두 달 이상 쌓이면 달마다 보여 드립니다.</p>`;
  const td=(v,live)=>`<td class="pro-heat-c${live?' is-live':''}" style="${cbPerfHeat(v)}">${v==null?'':cbPerfPct(v)}</td>`;
  return `<div class="pro-heat-wrap"><table class="pro-t pro-heat"><thead><tr><th>연도</th>${Array.from({length:12},(_,m)=>`<th>${m+1}월</th>`).join('')}<th class="pro-heat-y">연간</th></tr></thead><tbody>`
    +rows.map(r=>`<tr><td>${r.y}</td>${r.cells.map(c=>td(c&&c.r,c&&c.live)).join('')}<td class="pro-heat-c pro-heat-y" style="${cbPerfHeat(r.ytd)}">${r.ytd==null?'':cbPerfPct(r.ytd)}</td></tr>`
      +`<tr class="is-bench"><td>S&amp;P 500</td>${r.bench.map(v=>`<td>${v==null?'':cbPerfPct(v)}</td>`).join('')}<td class="pro-heat-y">${r.bytd==null?'':cbPerfPct(r.bytd)}</td></tr>`).join('')
    +`</tbody></table></div>`;
}
// 손익 기여 — 자산군마다 '매입 이후 평가손익 ÷ 전체 매입금액'. 합 = 홈·보유 목록의 평가손익 %(현금·취득가 미상 제외, 같은 분모).
function cbPerfAttribution(rows){
  // 자산군의 주식은 실제 투자 국가 — 섞인 ETF 의 손익·매입금액은 담은 비율대로 나눈다(합은 그대로).
  rows=typeof cbCountryRows==='function'?cbCountryRows(rows):rows;
  const cost=rows.reduce((s,r)=>s+(r.i.grp==='현금'||r.i.costUnknown?0:r.cost),0);
  if(!(cost>0)) return null;
  const by={}; rows.forEach(r=>{ if(r.i.grp==='현금'||r.i.costUnknown) return; const g=by[r.cls]||{key:r.cls,gain:0,cost:0}; g.gain+=r.gain; g.cost+=r.cost; by[r.cls]=g; });
  const list=Object.values(by).map(g=>({...g,pp:g.gain/cost,pct:g.cost>0?g.gain/g.cost:null})).sort((a,b)=>b.pp-a.pp);
  return {list, total:list.reduce((s,g)=>s+g.gain,0)/cost, cost};
}
function cbPerfAttributionHtml(a){
  if(!a||!a.list.length) return `<p class="pro-empty">매입금액을 아는 종목이 생기면 보여 드립니다.</p>`;
  const mx=Math.max(1e-9,...a.list.map(g=>Math.abs(g.pp)));
  return `<div class="pro-attr">${a.list.map((g,k)=>{ const cl=CB_CLS[g.key]||{label:g.key,color:'var(--acc)'}, w=Math.abs(g.pp)/mx*50;
    return `<span class="pro-nm"><i style="background:${cl.color}"></i>${cbEsc(cl.label)}</span><span class="pro-hbar" style="--k:${k}"><i style="${g.pp>=0?'left:50%':`left:${(50-w).toFixed(1)}%`};width:${w.toFixed(1)}%;background:${cl.color}"></i></span>`
      +`<b class="cb-num" style="${cbGainStyle(g.pp,false)}" title="${cbEsc(cl.label)} 평가손익 ${cbSignDisp(g.gain)} · 자산군 수익률 ${g.pct==null?'—':cbPct(g.pct)}">${cbPerfPp(g.pp)}</b>`; }).join('')}<span class="pro-attr-sum">합계</span><span class="pro-attr-sum"></span><b class="cb-num pro-attr-sum" style="${cbGainStyle(a.total,false)}">${cbPerfPct(a.total)}</b></div>`
    +`<p class="pro-note">자산군 평가손익 ÷ 전체 매입금액 ${shortWon(a.cost)} · 합계 = 홈의 평가손익 %</p>`;
}
function cbPerfMode(m){ _cbPerfMode=m==='hold'?'hold':'real'; cbRenderPerf(); cbRestoreFilterFocus('cb-perf2','data-perf-mode',_cbPerfMode); }
function cbRenderPerf(){
  const el = document.getElementById('cb-perf2'); if(!el) return;
  const fmtR = v => v==null ? '—' : (v>=0?'+':'')+Number(v).toFixed(1)+'%';
  const csR = v => v==null ? 'color:var(--lab)' : cbUpDn(v);
  if (CB_PERF_TFS.indexOf(_cbPerfTf)<0) _cbPerfTf='1Y';
  // 비교 기준(S&P 500·KOSPI)을 소유주보다 먼저 둔다(사용자 결정 2026-11-25) — 카드·범례·말풍선·표가 이 순서를 따른다.
  // 소유주는 앱 공통 소유주 색(회색 단계)의 굵은 실선, 비교 지수는 회색 가는 선 — S&P 500 은 점선, KOSPI 는 파선(2026-12-09 A안).
  // 그래프는 배열 순서대로 그리므로 지수 선이 먼저(아래) 깔리고 소유주 선이 위에 온다.
  const entities = [
    {key:'S&P 500',label:'S&P 500',color:CB_PERF_BENCH_COLOR['S&P 500'],isBench:true,dash:'dot'},
    {key:'KOSPI',label:'KOSPI',color:CB_PERF_BENCH_COLOR.KOSPI,isBench:true,dash:true},
    ...OWNERS.map(o=>({key:o,label:o,color:cbOwnerColor(o),isBench:false,dash:false})),
  ];
  const tf = _cbPerfTf;
  const sel = benchData[tf] || {labels:[],data:{}};
  const spSel = cbLastVal(sel.data['S&P 500']);
  if (_cbPerfSel && !entities.some(e=>e.key===_cbPerfSel)) _cbPerfSel = null;
  // 머리줄에서 사람을 고르면 그 사람 선이 진해진다(선·범례·표를 누르면 그쪽이 먼저)
  const selKey = _cbPerfSel || (_cbTwrOwner!=='전체'?_cbTwrOwner:null);
  const cards = entities.map(e=>({ ...e, ret: cbLastVal(sel.data[e.key]) }));
  // 클릭 강조: 선택된 소유주/벤치마크 라인은 굵게, 나머지는 흐리게
  // 선 종류: 소유주 = 굵은 실선, S&P 500 = 회색 점선, KOSPI = 회색 파선
  const seriesArr = entities.map(e=>({ data:(sel.data[e.key]||[]), color:e.color, isBench:!!e.isBench, label:e.label,
    bold: !e.isBench || e.key===selKey, dash:e.dash||false, dim: !!(selKey && e.key!==selKey) }));
  // 범례·카드·표의 색 스와치도 선 종류를 그대로 반영
  const swatch = (e, w) => cbPerfSwatch(e, w);
  // 차트 hover 데이터 (body 레벨 고정 툴팁 — 위젯 overflow 로 잘리지 않음)
  window._cbPerfHover = { labels: sel.labels||[], entities: entities.map(e=>({key:e.key,label:e.label,color:e.color,isBench:!!e.isBench,dash:e.dash||false})), data: sel.data||{} };
  // MDD (Max Drawdown): 선택 기간 시리즈에서 고점 대비 최대 낙폭
  const mddOf = arr => { let peak=1, mdd=0, seen=false;
    (arr||[]).forEach(v=>{ if(v==null) return; seen=true; const x=1+v/100; if(x>peak) peak=x; const dd=x/peak-1; if(dd<mdd) mdd=dd; });
    return seen ? mdd*100 : null; };
  const rows = entities.map(e=>{
    const g = t => cbLastVal((benchData[t]||{data:{}}).data[e.key]);
    const rv = g(tf);
    // S&P 500 대비 = 이 줄 수익률 − S&P 500 수익률. KOSPI 도 같은 식으로 적는다(2026-11-25 사용자 요청 — 예전엔 지수 줄이 모두 '—').
    // S&P 500 자기 줄은 비교 기준이라 '기준'으로 적는다.
    const isBase = e.key==='S&P 500';
    const alpha = (!isBase && rv!=null && spSel!=null) ? rv-spSel : null;
    return { e, vals: CB_PERF_TFS.map(t=>g(t)), alpha, isBase, mdd: mddOf(sel.data[e.key]) };
  });
  // 하단 표: 비교 지수 두 줄(S&P 500 → KOSPI)을 맨 위에 고정하고, 소유주는 선택 기간 수익률 높은 순(값 없는 줄은 끝).
  // 막대는 그 기간 수익률을 0 기준 좌우로 그린다.
  const tfIdx = CB_PERF_TFS.indexOf(tf);
  const sortedRows = rows.slice().sort((a,b)=>{
    if (a.e.isBench!==b.e.isBench) return a.e.isBench?-1:1;
    if (a.e.isBench) return 0;
    const av=a.vals[tfIdx], bv=b.vals[tfIdx];
    if (av==null) return bv==null?0:1;
    if (bv==null) return -1;
    return bv-av;
  });
  const perfBarMax = Math.max(1, ...rows.map(r=>Math.abs(r.vals[tfIdx]||0)));
  const labels = sel.labels||[];
  const N = labels.length;
  const padLpct = (CB_PERF_PAD.l/1100*100).toFixed(2), padRpct = (CB_PERF_PAD.r/1100*100).toFixed(2);

  // 프로 틀(2026-12-06): 머리줄 소유주 버튼 하나가 화면 전체를 거른다 — 실제 기록·계단·손익 기여는 그 사람 몫, '지금 보유 가정' 그래프는 그 사람 선을 진하게.
  const ownerF=_cbTwrOwner==='전체'?null:_cbTwrOwner, todayKey=finLocalDateKey(new Date());
  const real=cbPerfReal(ownerF,todayKey), st=real.st||null, last=real.pts?real.pts[real.pts.length-1]:null;
  // 기본 그래프 = 위 숫자 카드와 같은 '실제 기록'(2026-12-11 Eddie '카드와 차트가 연동 안 되나') — 예전엔 일별 기록이 20일 쌓이기 전까지
  // '지금 보유 가정'(1년 백캐스트)이 기본이라 카드(실제 기록)와 차트가 다른 계산·다른 기간을 보였다. 선을 못 그리면(점 1개 이하) 가정 보기.
  const mode=_cbPerfMode||(real.mode!=='none'&&real.pts&&real.pts.length>1?'real':'hold');
  // 한 사람(또는 가구)만 그리는 그래프라 사람끼리 나누지 않는다 — 누구를 골라도 강조색 한 줄(2026-12-09 A안: 사람 색은 회색 단계라 주인공 선이 흐려진다)
  const who=ownerF||'가구', color='var(--acc)';
  const has=real.mode!=='none', grey='color:var(--lab)';
  const basis=real.mode==='daily'?`매일 ${real.n}일`:real.mode==='monthly'?`월말 ${real.n}개월`:'기록 쌓는 중';
  const sp=last?last.b['S&P 500']:null, ks=last?last.b.KOSPI:null;
  const volOk=real.mode==='daily'&&st&&st.vol!=null;
  const volWait=`기록 ${real.costDays||0}일 · ${CB_PERF_VOL_MIN}일부터`;
  const pv=cbPerfKpiViz(real);
  const kpis=cbProKpis([
    {key:'twr',label:'수익률',tip:"넣은 돈을 뺀 시간가중 수익률입니다. 매일 기록이 20일 이상 쌓이면 일별로, 그 전에는 월말 기록으로 잽니다. 막대는 S&P 500·KOSPI 칸과 같은 눈금(세로선 = 0%)입니다.",
      value:has?cbPerfPct(st.cum):'—',tone:has?cbGainStyle(st.cum,false):grey,countUp:has,viz:pv.twr,left:basis,right:has?`${cbPerfKeyLab(real.from)}부터`:''},
    {key:'sp',label:'S&amp;P 500',tip:'같은 기간 S&P 500(^GSPC) 수익률입니다. 막대 = 지수, 강조색 눈금 = 내 수익률(막대 끝보다 오른쪽이면 지수보다 높음).',value:cbPerfPct(sp),tone:sp==null?grey:cbGainStyle(sp,false),countUp:sp!=null,viz:pv.sp,left:'초과',right:has&&sp!=null?`<b class="cb-num" style="${cbGainStyle(st.cum-sp,false)}">${cbPerfPp(st.cum-sp)}</b>`:'—'},
    {key:'ks',label:'KOSPI',tip:'같은 기간 KOSPI(^KS11) 수익률입니다. 막대 = 지수, 강조색 눈금 = 내 수익률(막대 끝보다 오른쪽이면 지수보다 높음).',value:cbPerfPct(ks),tone:ks==null?grey:cbGainStyle(ks,false),countUp:ks!=null,viz:pv.ks,left:'초과',right:has&&ks!=null?`<b class="cb-num" style="${cbGainStyle(st.cum-ks,false)}">${cbPerfPp(st.cum-ks)}</b>`:'—'},
    {key:'vol',label:'변동성',tip:`넣은 돈을 뺀 일별 수익률의 표준편차를 1년으로 환산했습니다. 매일 기록의 매입원가가 ${CB_PERF_VOL_MIN}일 쌓여야 의미가 있어 그 전에는 비워 둡니다. 막대 = 최근 거래일 ${CB_PERF_VIZ_DAYS}일 하루 등락(눈금 ±${CB_PERF_VIZ_DAY_MAX*100}% 고정).`,
      value:volOk?(st.vol*100).toFixed(1)+'%':'—',tone:volOk?'':grey,countUp:volOk,viz:pv.vol,left:volOk?`일별 ${real.n}일 · 연 환산`:volWait},
    {key:'sharpe',label:'샤프 지수',tip:'(연 환산 수익률 − 무위험 3%) ÷ 변동성. 흔들림 한 단위당 얼마나 벌었는지입니다. 1 이상이면 좋은 편으로 봅니다. 막대는 0~3, 세로 눈금 = 1.',
      value:volOk&&st.sharpe!=null?st.sharpe.toFixed(2):'—',tone:volOk&&st.sharpe!=null?'':grey,countUp:volOk&&st.sharpe!=null,viz:pv.sharpe,left:volOk?'무위험 3% 가정':volWait},
    {key:'mdd',label:'최대 낙폭',tip:'넣은 돈을 뺀 수익률 사슬에서 고점 대비 가장 깊이 내려간 값입니다(월말 기록이면 달 사이의 하락은 보이지 않습니다). 막대 = 깊이(0~20%), 세로 눈금 = 지금.',
      value:has?cbPerfPct(st.mdd):'—',tone:has&&st.mdd<0?'color:var(--dn)':grey,countUp:has&&st.mdd<0,viz:pv.mdd,left:has?`지금 ${st.now<0?cbPerfPct(st.now):'고점'}`:''},
    {key:'flow',label:'순입금',tip:'같은 기간 산 값·판 값(현금 포함)으로 센 새로 넣은 돈입니다. 수량이 그대로면 0입니다. 위 수익률에서는 이 돈을 뺐습니다.',
      value:has?(real.flows>0?'+':real.flows<0?'−':'')+shortWon(Math.abs(real.flows)).replace(/^−/,''):'—',tone:has?'':grey,countUp:has,left:'수익률에서 뺀 돈'},
  ],'is-perf');
  // 누적 수익률 칸 — 실제 기록(넣은 돈 뺀 시간가중) | 지금 보유 가정(백캐스트, 예전 그래프·기간별 표 그대로)
  const modeSeg=cbProSeg([['real','실제 기록'],['hold','지금 보유 가정']],mode,'cbPerfMode','perf-mode','그래프 기준');
  const legend=`<span class="pro-legend"><span><i style="background:${color}"></i>${cbEsc(ownerF||'가구 전체')}</span><span>${cbPerfSwatch({color:CB_PERF_BENCH_COLOR['S&P 500'],isBench:true,dash:'dot'},14)}S&amp;P 500</span><span>${cbPerfSwatch({color:CB_PERF_BENCH_COLOR.KOSPI,isBench:true,dash:true},14)}KOSPI</span></span>`;
  const tfSeg=cbProSeg(CB_PERF_TFS.map(t=>[t]),tf,'cbPerfTf','perf-tf','기간');
  const holdBody=`
    <div class="cb-perf-chart-panel">
      <div class="cb-perf-legend">
        ${entities.map(p=>`<span class="cb-perf-legend-item" role="button" tabindex="0" onclick="cbPerfSelToggle('${cbEsc(p.key)}')"${selKey&&selKey!==p.key?' style="opacity:.4"':''}>${swatch(p,13)}${cbEsc(p.label)}</span>`).join('')}
        <span class="cb-perf-legend-hint">이름을 누르면 그 선만 진하게 · 그래프를 <span class="cb-hint-mouse">가리키면</span><span class="cb-hint-touch">누르면</span> 그날 수익률</span>
      </div>
      <!-- 휴대폰은 줄이는 대신 옆으로 밀어 본다(.cb-chart-scroll + .cb-perf-plot 최소 폭) — 1100 좌표계를 390px 에 줄이면 눈금·이름표가 4px 가 된다 -->
      <div class="cb-chart-scroll"><div class="cb-perf-plot">
      <div style="position:relative" onmouseleave="cbPerfHide()">
        ${cbMultiLineSvg(seriesArr, 1100, 220)}
        <div style="position:absolute;top:0;bottom:0;left:${padLpct}%;right:${padRpct}%">
          <div id="cb-perf-guide" style="position:absolute;top:0;bottom:0;width:0;border-left:1px dashed var(--acc);display:none;pointer-events:none"></div>
          ${N>0 ? labels.map((_,i)=>{
            const c = N>1 ? i/(N-1)*100 : 50, wc = N>1 ? 100/(N-1) : 100;
            const lft = Math.max(0, c-wc/2), rgt = Math.min(100, c+wc/2);
            return `<div data-chart-hit="perf:${i}" style="position:absolute;top:0;bottom:0;left:${lft}%;width:${(rgt-lft)}%;cursor:crosshair;touch-action:pan-x pan-y" onmousemove="cbPerfHover(event,${i})"></div>`;
          }).join('') : ''}
        </div>
      </div>
      <div class="cb-perf-xaxis" style="margin-left:${padLpct}%;margin-right:${padRpct}%">${cbPerfTickIdx(N).map(i=>`<span style="left:${(N>1?i/(N-1)*100:50).toFixed(2)}%">${cbEsc(labels[i])}</span>`).join('')}</div>
      </div></div>
    </div>
    <details class="cb-perf-more"${_cbPerfMoreOpen?' open':''} ontoggle="cbPerfMoreToggle(this)">
      <summary>기간별 수익률·최대 낙폭 표 ${_cbPerfMoreOpen?'접기':'펼치기'}</summary>
    <div class="cb-perf-detail-panel">
      <div class="cb-perf-detail-grid">
        <!-- 한 표(6줄): 비교 지수 두 줄이 위, 소유주는 선택 기간 수익률 순 — 예전에는 좌우 두 표(S&P·본인·자녀1 | KOSPI·아내·아버지)라 순위를 눈으로 맞춰야 했다 -->
        <div class="cb-perf-detail-table">
          <div class="cb-perf-detail-head">
            <span>구분</span>
            <span class="cb-perf-bar-head">${tf} 수익률</span>
            ${CB_PERF_TFS.map(t=>`<span style="${t===tf?'color:var(--acc-tx);font-weight:800':''}">${t}</span>`).join('')}
            <span><span data-tip="같은 기간 S&P 500 수익률과의 차이 (이 줄 − S&P 500). KOSPI 줄은 두 지수의 차이입니다.">S&amp;P 500 대비</span></span>
            <span><span data-tip="Max Drawdown — 선택 기간 중 고점 대비 최대 하락폭. 낙폭이 작을수록 하락장 방어력이 좋았다는 뜻입니다.">MDD</span></span>
          </div>
          ${sortedRows.map(r=>`
            <div class="cb-perf-detail-row${r.e.isBench?' is-bench':''}" role="button" tabindex="0" onclick="cbPerfSelToggle('${cbEsc(r.e.key)}')" style="${selKey===r.e.key?'background:var(--accSoft)':(selKey?'opacity:.55':'')}">
              <span class="cb-perf-detail-name">${swatch(r.e,11)}${cbEsc(r.e.label)}</span>
              ${cbPerfBarHtml(r.vals[tfIdx], perfBarMax, r.e.color)}
              ${r.vals.map((v,k)=>`<span class="cb-num" style="${csR(v)}"><span class="cb-perf-value${CB_PERF_TFS[k]===tf?' is-active':''}">${fmtR(v)}</span></span>`).join('')}
              <span class="cb-num" style="${r.isBase?'color:var(--lab)':csR(r.alpha)}"><span class="cb-perf-value">${r.isBase?'기준':(r.alpha==null?'—':fmtR(r.alpha))}</span></span>
              <span class="cb-num" style="${r.mdd==null||r.mdd>=0?'color:var(--lab)':'color:var(--dn)'}"><span class="cb-perf-value">${r.mdd==null?'—':r.mdd.toFixed(1)+'%'}</span></span>
            </div>`).join('')}
        </div>
      </div>
      <div class="cb-perf-detail-note">※ 소유주별 라인은 <b>현재 보유 종목·비중을 기간 시작일부터 그대로 들고 있었다고 가정</b>한 가중 수익률(백캐스트)입니다. 기간 중 매수·매도 시점이 반영되지 않으므로 실제 실현 수익률과 다르며, S&amp;P 500 대비·MDD도 같은 가정 위에 있습니다. 데이터가 비어 있으면 사이드바의 "새로고침"을 눌러주세요.</div>
    </div>
    </details>
`;
  const realBody=has&&real.pts.length>1?cbPerfRealSvg(real,color,who)
    +`<p class="pro-note">${real.mode==='daily'?`매일 기록끼리 종목 수량이 바뀐 만큼(산 값·판 값)을 그날 넣은 돈으로 보고 뺐습니다 · ${real.n}일`:`월말 기록끼리 · 넣은 날을 몰라 달 중간에 넣었다고 봅니다(수정 디츠) · 넣은 돈을 아는 매일 기록이 ${CB_PERF_DAILY_MIN}일 쌓이면 일별로 바뀝니다(지금 ${real.costDays||0}일)`}</p>`
    :`<p class="pro-empty">월말 종목 기록이 두 달 이상 쌓이면 보입니다 — 2026년 10월부터 매일 자동 기록이 남기고 있습니다. 그동안은 '지금 보유 가정'을 보세요.</p>`;
  const main=`<section class="cb-panel pro-p pro-c12" data-k="main">${cbProHead(mode==='real'?'누적 수익률 · 넣은 돈 뺀 값':'지금 보유 종목을 그대로 들고 있었다면',
      `${mode==='real'?legend:tfSeg}${modeSeg}`, mode==='real'?'실제로 가졌던 종목·금액의 기록입니다. 넣은 돈은 빼고 잽니다. 위 숫자 카드와 같은 값입니다.':'지금 보유 종목을 그 기간 내내 들고 있었다고 가정한 수익률(백캐스트)입니다. 실제 매매·입금은 반영하지 않습니다. 위 숫자 카드는 실제 기록이라 이 그래프와 다릅니다.')}
    ${mode==='real'?realBody:holdBody}</section>`;
  const mrows=cbPerfMonthTable(ownerF,todayKey);
  const months=`<section class="cb-panel pro-p pro-c8" data-k="months">${cbProHead('월별 수익률','넣은 돈 뺀 값 · 진할수록 크게 움직인 달','달마다 \'값 변동 ÷ (월초 + 넣은 돈의 절반)\'입니다. 연간은 그해 달들을 이어 곱했습니다. 기록 없는 달은 비워 둡니다.')}${cbPerfMonthTableHtml(mrows)}</section>`;
  const prow=ownerF?cbAllRows().filter(r=>r.i.owner===ownerF):cbAllRows();
  const attr=`<section class="cb-panel pro-p pro-c4" data-k="attr">${cbProHead('손익 기여','자산군별 · 매입 이후','어느 자산군이 전체 평가손익을 몇 %p 만들었는지입니다. 막대 길이는 가장 큰 자산군 기준.')}${cbPerfAttributionHtml(cbPerfAttribution(prow))}</section>`;
  const flowSeries=typeof reportFlowSeries==='function'?reportFlowSeries(reportTimeline(ownerF,todayKey),ownerF,reportLastYms(todayKey,6)):[];
  const flow=`<section class="cb-panel pro-p pro-c8" data-k="flow">${cbProHead('넣은 돈과 값 변동','최근 6개월 · 월말 기록','달마다 투자자산 변화를 \'새로 넣은 돈(산 값·판 값)\'과 \'값이 오르내린 몫\'으로 나눴습니다. 수익률이 아닙니다.')}${reportFlowChartHtml(flowSeries,{compact:true})}</section>`;
  // 머리줄은 숫자 카드의 기준만 적는다(카드는 늘 실제 기록) — 그래프 보기를 바꿔도 카드 기준은 그대로다
  cbSetHead(`실제 기록 · 넣은 돈을 뺀 시간가중 · <span data-tip="S&P 500(^GSPC)·KOSPI(^KS11) 실지수와 견줍니다. 전일 확정 종가 기준입니다.">전일 종가 기준</span>`, cbOwnerBtns(_cbTwrOwner,'cbTwrOwner'));
  el.classList.add('pro','pro-perf');
  el.innerHTML = kpis+main+months+attr+flow+cbMonthStepsHtml()+cbFxEffectCardHtml()+(typeof finInvestTrendCard==='function'?finInvestTrendCard():'');
  cbScrollChartsToLatest(el);
}
// ── 환율 효과(2026-11-25 시안) — 외화 주식의 원화 손익 = 평가손익(보유 목록과 같은 값) + 환율 효과 ──
// 보유 목록의 평가손익은 매입금액도 '오늘 환율'로 바꿔 계산해 환율로 번(잃은) 돈이 빠져 있다. 매수 평균 환율(avgFx)을 적은 종목만
// 환율 효과 = 수량 × 평균단가 × (오늘 환율 − 매수 환율) 을 더해 원화로 실제 늘어난 돈을 보인다. 평가손익 숫자 자체는 바꾸지 않는다.
function cbFxEffectRows(items){
  return (items||[]).filter(i=>i&&i.grp==='주식'&&!i.costUnknown&&(Number(i.qty)||0)>0&&String(i.cur||'KRW').toUpperCase()!=='KRW')
    .map(i=>{
      const gain=assetGainKRW(i), fx0=Number(i.avgFx)>0?Number(i.avgFx):null, now=curRate(i.cur);
      const fx=fx0==null?null:(Number(i.qty)||0)*assetAvgNative(i)*(now-fx0);
      return {i, gain, fx0, now, fx, total:fx==null?null:gain+fx};
    })
    .sort((a,b)=>(b.fx!=null)-(a.fx!=null)||Math.abs(b.total??b.gain)-Math.abs(a.total??a.gain));
}
function cbFxEffectCardHtml(){
  const rows=cbFxEffectRows(pfolioData);
  if(!rows.length) return '';
  const known=rows.filter(r=>r.fx!=null), missing=rows.length-known.length;
  const sum=k=>known.reduce((s,r)=>s+r[k],0);
  const g=sum('gain'), f=sum('fx'), t=g+f;
  const sgn=v=>(v>0?'+':v<0?'−':'')+cbKrw(Math.abs(v));
  const fxTxt=(r)=>{ const u=avgFxUnitOf(r.i.cur), fmt=v=>(v*u).toLocaleString('ko-KR',{maximumFractionDigits:u>1?2:1}); return `${fmt(r.fx0)} → ${fmt(r.now)}`; };
  const max=Math.max(1,...known.map(r=>Math.abs(r.gain)+Math.abs(r.fx)));
  const seg=(v,cls)=>v?`<i class="${cls}${v<0?' is-neg':''}" style="width:${(Math.abs(v)/max*100).toFixed(1)}%"></i>`:'';
  return `<div class="cb-panel cb-fx-card">
    <div class="cb-fx-head"><div class="cb-panel-title"><span data-tip="보유 목록 평가손익은 매입금액도 오늘 환율로 바꿔 환율 몫이 빠져 있습니다. 매수 평균 환율을 적은 종목만 그 몫을 따로 셉니다.">환율 효과</span> <small>· 외화 주식 · 원화로 본 손익 = 평가손익 + 환율 효과</small>${cbNoteBtn('fx-note','<p>엔화는 100엔당 원으로 적습니다.</p><p>매수·매도 창으로 더 산 몫은 입력한 날의 환율로 평균을 냅니다.</p><p>해외주식 양도세는 거래한 날의 환율로 계산합니다. 그래서 이 숫자와 다를 수 있습니다.</p>')}</div></div>
    ${known.length?`<div class="cb-fx-sum">
      <div><small>평가손익 <em>보유 목록과 같은 값</em></small><b style="${cbGainStyle(g)}">${sgn(g)}</b></div>
      <span class="cb-fx-op">+</span>
      <div><small>환율 효과 <em>매수 때보다 환율 변화</em></small><b style="${cbGainStyle(f)}">${sgn(f)}</b></div>
      <span class="cb-fx-op">=</span>
      <div><small>원화로 본 손익</small><b style="${cbGainStyle(t)}">${sgn(t)}</b></div>
    </div>
    <div class="cb-fx-list">
      <div class="cb-fx-row cb-fx-rhead" aria-hidden="true"><span>소유주</span><span>종목</span><span>매수 → 오늘 환율</span><span class="cb-fx-bars-h"><i class="price"></i>주가 <i class="fx"></i>환율</span><span class="r">평가손익</span><span class="r">환율 효과</span><span class="r">합계</span></div>
      ${known.map(r=>`<div class="cb-fx-row">
        <span>${cbOwnerTag(r.i.owner)}</span>
        <span class="cb-fx-name" title="${cbEsc(r.i.name||r.i.tkr)}">${cbFlagCell({cls:cbCls(r.i),i:r.i},22,13)}${cbEsc(cbCls(r.i)==='us'?cbStrip(r.i.tkr):(r.i.name||r.i.tkr))}</span>
        <span class="cb-num cb-fx-rate">${fxTxt(r)}</span>
        <span class="cb-fx-bars">${seg(r.gain,'price')}${seg(r.fx,'fx')}</span>
        <span class="cb-num r" style="${cbGainStyle(r.gain)}">${sgn(r.gain)}</span>
        <span class="cb-num r" style="${cbGainStyle(r.fx)}">${sgn(r.fx)}</span>
        <b class="cb-num r" style="${cbGainStyle(r.total)}">${sgn(r.total)}</b>
      </div>`).join('')}
    </div>`:`<p class="cb-fx-empty">매수 평균 환율을 적은 외화 주식이 없습니다${missing?`(미입력 ${missing}종목)`:''}. 보유 목록에서 종목을 ✎ 수정해 '매수 평균 환율'을 적으면 여기서 나눠 보입니다.</p>`}
    ${missing&&known.length?`<p class="cb-fx-note">매수 환율 미입력 ${missing}종목은 합계에서 뺐습니다 — 보유 목록 ✎ 수정에서 적을 수 있습니다.</p>`:''}
  </div>`;
}
// 휴대폰은 그래프를 옆으로 밀어 본다 — 처음에는 가장 궁금한 최신 구간(오른쪽 끝, 선 끝 이름표)을 보여 준다.
// 넓은 화면은 넘치지 않으므로(scrollWidth == clientWidth) 아무 일도 하지 않는다.
function cbScrollChartsToLatest(root){
  (root||document).querySelectorAll('.cb-chart-scroll').forEach(box=>{
    if (box.scrollWidth > box.clientWidth + 1) box.scrollLeft = box.scrollWidth;
  });
}
function cbPerfTf(t){ _cbPerfTf = t; cbRenderPerf(); cbRestoreFilterFocus('cb-perf2','data-perf-tf',t); }
// 소유주/벤치마크 카드·범례·표 행 클릭 → 해당 라인 강조 (재클릭 시 해제)
function cbPerfSelToggle(k){ _cbPerfSel = (_cbPerfSel===k ? null : k); cbRenderPerf(); }
function _cbPerfTipEl(){
  let t = document.getElementById('cb-perf-tip');
  if(!t){
    t = document.createElement('div'); t.id = 'cb-perf-tip'; t.className = 'cb-chart-tip';
    t.style.cssText = 'position:fixed;z-index:9999;display:none;pointer-events:none;color:var(--tiptx);border:1px solid var(--tipbd);border-radius:var(--r-md);font-size:var(--fs-cap);min-width:150px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);overflow:auto;box-sizing:border-box;letter-spacing:0';
    document.body.appendChild(t);
  }
  return t;
}
// 성과 표의 선택 기간 막대 — 가운데가 0, 오른쪽 이익·왼쪽 손실. 길이는 표 안 최대 절댓값 대비(새 계산 없이 표의 값만 쓴다).
function cbPerfBarHtml(v, maxAbs, color){
  if (v==null || !Number.isFinite(Number(v))) return '<span class="cb-perf-bar" aria-hidden="true"></span>';
  const half = Math.min(50, Math.abs(v)/(maxAbs||1)*50);
  const left = v>=0 ? 50 : 50-half;
  return `<span class="cb-perf-bar" aria-hidden="true"><i style="left:${left.toFixed(2)}%;width:${half.toFixed(2)}%;background:${color}"></i></span>`;
}
function cbPerfHover(ev, idx){
  const d = window._cbPerfHover; if(!d) return;
  const t = _cbPerfTipEl();
  const body = d.entities.map(e=>{
    const v = (d.data[e.key]||[])[idx];
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;padding:1.5px 0">
      <span style="display:flex;align-items:center;gap:5px;color:var(--mut)">${cbPerfSwatch(e,13)}${cbEsc(e.label)}</span>
      <span class="cb-num" style="font-weight:700;${v==null?'color:var(--lab)':cbUpDn(v)}">${v==null?'—':(v>=0?'+':'')+Number(v).toFixed(1)+'%'}</span></div>`;
  }).join('');
  t.innerHTML = `<div style="font-size:var(--fs-cap);color:var(--lab);margin-bottom:5px;font-weight:700">${cbEsc(d.labels[idx]||'')}</div>${body}`;
  t.style.display = 'block';
  const r = t.getBoundingClientRect(); const pad = 16;
  let x = ev.clientX + pad, y = ev.clientY + pad;
  if (x + r.width > window.innerWidth - 8) x = ev.clientX - r.width - pad;
  if (y + r.height > window.innerHeight - 8) y = ev.clientY - r.height - pad;
  // 설명 상자가 차트 카드 밖으로 삐져나오지 않게 카드 안쪽에 가둔다(2026-12-07 Eddie '카드 모양보다 더 크게 튀어나온다').
  const card = (document.getElementById('cb-perf-guide')||{}).closest ? document.getElementById('cb-perf-guide').closest('.cb-panel') : null;
  if (card) {
    const c = card.getBoundingClientRect(), m = 8;
    x = Math.min(x, c.right - m - r.width);  x = Math.max(x, c.left + m);
    y = Math.min(y, c.bottom - m - r.height); y = Math.max(y, c.top + m);
  }
  t.style.left = Math.max(8, x) + 'px';
  t.style.top = Math.max(8, y) + 'px';
  const g = document.getElementById('cb-perf-guide');
  if (g){ const N = d.labels.length; g.style.left = (N>1 ? idx/(N-1)*100 : 50) + '%'; g.style.display = 'block'; }
}
function cbPerfHide(){
  const t = document.getElementById('cb-perf-tip'); if(t) t.style.display = 'none';
  const g = document.getElementById('cb-perf-guide'); if(g) g.style.display = 'none';
}

// ── 진짜 내 수익률 카드(2026-11-25 시안) ──
// 계산은 reportTwrSeries(workspace-pages.js). 비교 지수는 같은 달의 월말 값으로 월 수익률을 만든다(benchData['1Y']).
// benchData 의 날짜는 'MM/DD'(연도 없음)라 끝에서부터 거꾸로 읽으며 달이 커지면 한 해 앞으로 본다.
let _cbTwrOwner='전체';
function cbBenchMonthEnds(sel, todayKey){
  const labels=(sel&&sel.labels)||[], out={};
  if(!labels.length) return out;
  const today=String(todayKey||finLocalDateKey(new Date()));
  let y=Number(today.slice(0,4)), lastM=Number(String(labels[labels.length-1]).slice(0,2));
  if(lastM>Number(today.slice(5,7))) y--;
  const yms=Array(labels.length); let m0=lastM;
  for(let i=labels.length-1;i>=0;i--){ const m=Number(String(labels[i]).slice(0,2)); if(m>m0) y--; m0=m; yms[i]=`${y}-${String(m).padStart(2,'0')}`; }
  ['S&P 500','KOSPI'].forEach(k=>{
    const arr=(sel.data||{})[k]||[], ends={};
    yms.forEach((ym,i)=>{ if(Number.isFinite(arr[i])) ends[ym]=arr[i]; });
    out[k]=ends;
  });
  return out;
}
function cbBenchMonthReturn(ends, ym){
  const a=ends&&ends[reportPrevYm(ym)], b=ends&&ends[ym];
  return Number.isFinite(a)&&Number.isFinite(b)?(1+b/100)/(1+a/100)-1:null;
}
function cbTwrOwner(o){ _cbTwrOwner=(o&&o!=='전체'&&_cbTwrOwner!==o)?o:'전체'; _cbPerfSel=null; cbRenderPerf(); cbRestoreFilterFocus('page-head','data-owner',_cbTwrOwner); }
// 이번 달 계단(2026-12-06 사용자 결정) — '넣은 돈 vs 값이 오른 몫' 막대(reportFlowSeries)와 같은 나눗셈(reportHoldingDiff)을
// 이번 달 하나만 계단으로 펼친다: 지난달 말 투자자산 → + 넣은 돈 → + 값 변동 → 오늘. 새 계산 없음 — 합이 오늘 금액과 같다.
// 지난달 말 종목 기록(월말 보관)이 없으면 그리지 않는다(지어내지 않음). 배당은 따로 나누지 않는다(받은 배당은 현금 기록에 섞여 있다).
function cbMonthSteps(ownerF, todayKey){
  if(typeof reportTimeline!=='function'||typeof reportHoldingDiff!=='function') return null;
  const ym=String(todayKey).slice(0,7), prevYm=reportPrevYm(ym), tl=reportTimeline(ownerF,todayKey);
  const cur=tl.find(m=>m.ym===ym), prev=tl.find(m=>m.ym===prevYm);
  const d=cur&&prev&&cur.entry&&prev.entry?reportHoldingDiff(prev.entry.holdings,cur.entry.holdings,ownerF):null;
  if(!d) return {ym, prevYm, none:true};
  return {ym, prevYm, start:d.prevTotal, flow:d.flow, market:d.market, end:d.curTotal};
}
function cbMonthStepsHtml(){
  const ownerF=_cbTwrOwner==='전체'?null:_cbTwrOwner, todayKey=finLocalDateKey(new Date());
  const st=cbMonthSteps(ownerF,todayKey);
  if(!st) return '';
  const m0=Number(st.prevYm.slice(5)), m1=Number(st.ym.slice(5)), who=ownerF?cbEsc(ownerF):'가구 전체';
  const head=cbProHead(`${m1}월 계단`,`${m1}월 1일 ~ 오늘 · ${who}`,'지난달 말 투자자산 → 넣은 돈 → 값 변동 → 오늘. 왼쪽 막대의 이번 달을 계단으로 펼친 것입니다.');
  if(st.none) return `<section class="cb-panel pro-p pro-c4 cb-step-card" data-k="steps">${head}<p class="pro-empty">${m0}월 말 종목 기록이 있어야 나눌 수 있습니다 — 매일 자동 기록이 월말 보관을 남깁니다.</p></section>`;
  const steps=[{k:'base',lab:`${m0}월 말 투자자산`,v:st.start},{k:'in',lab:st.flow>=0?'넣은 돈':'뺀 돈',v:st.flow},{k:'mk',lab:st.market>=0?'값이 오른 몫':'값이 내린 몫',v:st.market},{k:'base',lab:'오늘',v:st.end}];
  let run=0; const bars=steps.map(x=>{ if(x.k==='base'){ run=x.v; return {...x,a:0,b:x.v}; } const a=run; run+=x.v; return {...x,a,b:run}; });
  const vals=bars.flatMap(b=>b.k==='base'?[b.b]:[b.a,b.b]), hi=Math.max(...vals), lo0=Math.min(...vals), span=Math.max(hi-lo0, Math.abs(hi)*0.02, 1);
  const lo=Math.max(0, lo0-span*0.9);   // 막대 바닥은 0원이 아니다 — 변화가 보이게 아래를 잘랐다(그렇게 적는다)
  const W=440, H=230, top=30, bot=H-28, bw=74, gap=(W-40-bw*bars.length)/(bars.length-1);
  const Y=v=>top+(hi+span*0.08-v)/(hi+span*0.08-lo)*(bot-top), X=k=>20+k*(bw+gap);
  const cls=b=>b.k==='base'?'is-base':b.k==='in'?(b.v>=0?'is-in':'is-out'):(b.v>=0?'is-up':'is-dn');
  const lab=b=>b.k==='base'?cbDisp(b.v):`${b.v>=0?'+':'−'}${shortWon(Math.abs(b.v))}`;
  const g=bars.map((b,k)=>{
    const y1=Y(Math.max(b.a,b.b)), y2=b.k==='base'?bot:Y(Math.min(b.a,b.b)), x=X(k);
    const link=k<bars.length-1?`<line x1="${(x+bw).toFixed(1)}" x2="${(x+bw+gap).toFixed(1)}" y1="${Y(b.b).toFixed(1)}" y2="${Y(b.b).toFixed(1)}" class="cb-step-link"/>`:'';
    return `<rect x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw}" height="${Math.max(2,y2-y1).toFixed(1)}" rx="4" class="cb-step-bar ${cls(b)}"><title>${b.lab} ${lab(b)}</title></rect>`
      +`<text x="${(x+bw/2).toFixed(1)}" y="${(y1-8).toFixed(1)}" text-anchor="middle" class="cb-step-val">${lab(b)}</text>`
      +`<text x="${(x+bw/2).toFixed(1)}" y="${H-6}" text-anchor="middle" class="cb-step-lab">${b.lab}</text>`+link;
  }).join('');
  const ch=st.end-st.start, tot=Math.abs(st.flow)+Math.abs(st.market);
  const share=v=>tot>0?Math.round(Math.abs(v)/tot*100):0;
  return `<section class="cb-panel pro-p pro-c4 cb-step-card" data-k="steps">${head}
    <div class="cb-step-grid"><svg viewBox="0 0 ${W} ${H}" class="cb-step-svg" role="img" aria-label="${m0}월 말 ${cbDisp(st.start)}에서 넣은 돈 ${lab(bars[1])}, 값 변동 ${lab(bars[2])}로 오늘 ${cbDisp(st.end)}">${g}</svg>
      <div class="cb-step-side"><div>${ch>=0?'늘어난':'줄어든'} 금액 <b class="cb-num" style="${cbUpDn(ch)}">${cbSignDisp(ch)}</b></div>
        <div>움직임 중 ${st.flow>=0?'넣은 돈':'뺀 돈'} <b class="cb-num">${share(st.flow)}%</b> · ${st.market>=0?'값이 오른 몫':'값이 내린 몫'} <b class="cb-num">${share(st.market)}%</b></div>
        <small>넣은 돈 = 수량이 바뀐 만큼(현금 포함, 받은 배당도 섞임) · 수익률 아님 · 막대 바닥은 0원 아님</small></div></div></section>`;
}
