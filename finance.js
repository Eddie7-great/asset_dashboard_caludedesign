// =====================================================================
// finance.js — 목표·리밸런싱·투자자산 추이·데이터 신뢰 기능
// script.js의 저장 엔진과 cobalt.js의 공통 표시 헬퍼를 재사용한다.
// =====================================================================

const FIN_DEFAULT_TARGET={crypto:5,us:35,kr:25,jp:5,gold:10,cash:20};
// 순자산이 줄지 않는 자산 이동 카테고리 — 필수지출·순현금흐름 계산에서 모두 제외한다.
const FIN_SAVING_CATS=['저축/투자'];
let _finGoalEdit=null;
// 목표 입력 폼은 '새 목표 추가'를 누르거나 수정할 때만 편다. 목표가 하나도 없으면 처음부터 펴 둔다.
let _finGoalFormOpen=false;
let _finPlanOwner='전체';
let _finNwTf='6M';
let _finMcRet=5, _finMcSel=null;   // 목표 달성 확률 — 연 수익률 가정(%)·고른 목표 id(메모리, 시안 2026-11-25)
let _finNwOwner='전체';   // 투자자산 추이 카드 전용 소유주 (성과 페이지는 자체 소유주 필터가 없다)

// 같은 밀리초에 두 건을 추가해도 겹치지 않는 id (수정·삭제가 id 로 항목을 찾는다)
function finNewId(){ return Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7); }
// 날짜 키의 형식은 script.js 의 _cfLocalDateKey 와 같아야 한다(둘 다 지역 시간 YYYY-MM-DD). script.js 는 이 파일보다
// 먼저 실행돼 자기 구현이 필요하고, 그 밖의 화면(cbDcaDateKey 등)은 모두 이 함수를 쓴다.
function finLocalDateKey(date=new Date()){
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

function finEnsureState(){
  const bs=window._balanceSheet||{};
  window._balanceSheet={
    assets:Array.isArray(bs.assets)?bs.assets:[],
    liabilities:Array.isArray(bs.liabilities)?bs.liabilities:[],
    cashTargetMonths:Math.max(1,Number(bs.cashTargetMonths)||6)
  };
  // id 없이 저장된 구버전 행에 id 를 채워 넣는다.
  ['assets','liabilities'].forEach(k=>window._balanceSheet[k].forEach(x=>{ if(x&&x.id==null) x.id=finNewId(); }));
  (Array.isArray(goalData)?goalData:[]).forEach(g=>{ if(g&&g.id==null) g.id=finNewId(); });
  const old=window._targetAlloc||{};
  const oldGroups=old.groups&&typeof old.groups==='object'?old.groups:{};
  const groups={};
  Object.keys(FIN_DEFAULT_TARGET).forEach(k=>{ groups[k]=Number.isFinite(Number(oldGroups[k]))?Number(oldGroups[k]):FIN_DEFAULT_TARGET[k]; });
  window._targetAlloc={...old,groups,threshold:Math.max(1,Number(old.threshold)||5)};
  if(!Array.isArray(goalData)) goalData=[];
  if(!window._dataFreshness||typeof window._dataFreshness!=='object') window._dataFreshness={};
}

// 소유주 필터는 전 계산 함수가 같은 규약을 쓴다 — null/'전체' 는 가구 합산.
function finOwnerF(owner){ return (owner&&owner!=='전체')?owner:null; }
function finRows(ownerF){
  const rows=typeof cbAllRows==='function'?cbAllRows():[];
  return ownerF?rows.filter(r=>r.i.owner===ownerF):rows;
}
// 비중·자산군 연결용 줄 — ETF 를 실제 투자 국가로 나눈 몫 줄(cbCountryRows, 2026-12-08). 합계는 finRows 와 같다.
// 계좌·내보내기·일정처럼 종목 한 줄이 필요한 곳은 finRows 그대로 쓴다.
function finClsRows(ownerF){ const rows=finRows(ownerF); return typeof cbCountryRows==='function'?cbCountryRows(rows):rows; }
function finSum(list,ownerF){ return (list||[]).filter(x=>!ownerF||x.owner===ownerF).reduce((s,x)=>s+(Number(x.amount)||0),0); }
function finBalanceTotals(ownerF){
  finEnsureState();
  const investment=finRows(ownerF).reduce((s,r)=>s+r.val,0);
  const otherAssets=finSum(window._balanceSheet.assets,ownerF);
  const liabilities=finSum(window._balanceSheet.liabilities,ownerF);
  return {investment,otherAssets,assets:investment+otherAssets,liabilities,net:investment+otherAssets-liabilities};
}

// 월 필수지출의 단일 소스. 현금 흐름 > 고정비 관리와 같은 기준(isFixedCost===true)을 쓰고,
// '저축/투자'는 순자산이 줄지 않는 자산 이동이므로 지출에서 제외한다(DCA는 별도로 더한다).
// 아직 분류되지 않은(isFixedCost==null) 자동이체는 합산하지 않고 건수만 돌려준다.
function finMonthlyFixedCost(ownerF){
  const d=new Date(),y=d.getFullYear(),m=d.getMonth()+1;
  const monthlyOf=x=>typeof _autoTransferMonthlyEquivalent==='function'?_autoTransferMonthlyEquivalent(x,y,m):(Number(x.amt)||0);
  const activeIn=x=>typeof _autoTransferActiveInMonth!=='function'||_autoTransferActiveInMonth(x,y,m);
  const base=(autoTransferData||[])
    .filter(x=>x&&x.type==='지출'&&!FIN_SAVING_CATS.includes(x.cat))
    .filter(x=>!ownerF||x.owner===ownerF)
    .filter(activeIn);
  const included=base.filter(x=>x.isFixedCost===true);
  const pending=base.filter(x=>x.isFixedCost==null);
  return {
    monthly:included.reduce((s,x)=>s+monthlyOf(x),0),
    pendingCount:pending.length,
    pendingMonthly:pending.reduce((s,x)=>s+monthlyOf(x),0)
  };
}
function finCashSafety(ownerF){
  finEnsureState();
  const cash=finRows(ownerF).filter(r=>r.cls==='cash').reduce((s,r)=>s+r.val,0);
  const fx=finMonthlyFixedCost(ownerF);
  const fixed=fx.monthly;
  const dca=(pfolioData||[]).filter(i=>i&&i.dca&&(!ownerF||i.owner===ownerF)).reduce((s,i)=>s+(typeof cbDcaPerMonthKRW==='function'?cbDcaPerMonthKRW(i):0),0);
  const committed=fixed+dca;
  const targetMonths=window._balanceSheet.cashTargetMonths||6;
  const runway=fixed>0?cash/fixed:null;
  const committedRunway=committed>0?cash/committed:null;
  const shortage=Math.max(0,fixed*targetMonths-cash);
  return {cash,fixed,dca,committed,targetMonths,runway,committedRunway,shortage,
    pendingCount:fx.pendingCount,pendingMonthly:fx.pendingMonthly};
}
function finTargetAnalysis(ownerF){
  finEnsureState();
  const rows=finClsRows(ownerF);
  const total=rows.reduce((s,r)=>s+r.val,0);
  const current={}; rows.forEach(r=>{current[r.cls]=(current[r.cls]||0)+r.val;});
  const groups=window._targetAlloc.groups;
  const monthlyDca=(pfolioData||[]).filter(i=>i&&i.dca&&(!ownerF||i.owner===ownerF)).reduce((s,i)=>s+(typeof cbDcaPerMonthKRW==='function'?cbDcaPerMonthKRW(i):0),0);
  const result=Object.keys(FIN_DEFAULT_TARGET).map(key=>{
    const targetPct=Number(groups[key])||0;
    const currentValue=current[key]||0;
    const currentPct=total?currentValue/total*100:0;
    const targetValue=total*targetPct/100;
    return {key,label:CB_CLS[key]?.label||key,color:CB_CLS[key]?.color||'#94a3b8',currentValue,currentPct,targetPct,targetValue,diff:targetValue-currentValue,drift:currentPct-targetPct};
  });
  const deficits=result.filter(x=>x.diff>0); const deficitTotal=deficits.reduce((s,x)=>s+x.diff,0);
  result.forEach(x=>{x.dcaSuggestion=x.diff>0&&deficitTotal>0?monthlyDca*x.diff/deficitTotal:0;});
  const max=total>0?(result.slice().sort((a,b)=>Math.abs(b.drift)-Math.abs(a.drift))[0]||null):null;
  const note=typeof cbCountryNote==='function'?cbCountryNote(finRows(ownerF).map(r=>r.i),true):'';
  return {total,monthlyDca,result,max,threshold:window._targetAlloc.threshold,note};
}
// 순현금흐름은 순자산 변화를 설명하기 위한 값이므로 '저축/투자'는 제외한다.
// 통장에서 증권계좌로 옮긴 돈은 지출이 아니라 자산 이동이라 순자산이 줄지 않는다.
// 무버전 스냅샷은 두 종류다.
// - 초기 형식: total=투자자산
// - 4b86 이후 형식: nonInvestmentAssets 필드가 있고 total=전체 순자산
// schemaV만으로 모두 v1 취급하면 호환 가능한 직전 형식까지 잃으므로 구조를 함께 판별한다.
function finSnapshotKind(entry){
  if(!entry||typeof entry!=='object') return null;
  if(entry.schemaV!=null&&entry.schemaV!==''){
    const v=Number(entry.schemaV);
    if(v===1) return 'investment';
    if(Number.isFinite(v)&&v>=2) return 'full';
    return null;
  }
  const own=key=>Object.prototype.hasOwnProperty.call(entry,key);
  return own('nonInvestmentAssets')||own('netByOwner')?'full':'investment';
}
function finSnapshotNumber(value){
  if(value==null||value===''||typeof value==='boolean') return null;
  const n=Number(value);
  return Number.isFinite(n)?n:null;
}
// 스냅샷에서 '투자자산'만 뽑는다 — 부동산·부채는 대시보드에서 관리하지 않으므로 추이에서도 뺀다.
// schemaV 1 은 total 자체가 투자자산이던 시절이고, 2 부터 portfolio 가 따로 있다.
// 순자산 기준과 달리 두 형식이 바로 비교되므로 재무상태표 유무로 버릴 기록이 없다 — 커버리지가 더 넓다.
function finSnapshotInvestment(entry){
  const kind=finSnapshotKind(entry);
  if(!kind) return null;
  if(kind==='investment') return finSnapshotNumber(entry?.total);
  const direct=finSnapshotNumber(entry?.portfolio);
  if(direct!=null) return direct;
  // portfolio 를 안 남긴 과거 '전체 순자산' 항목은 구성요소로 되돌린다(정확한 역산이다).
  // 구성요소마저 없으면 total 이 투자자산인지 순자산인지 알 수 없으므로 버린다.
  const total=finSnapshotNumber(entry?.total);
  const other=finSnapshotNumber(entry?.nonInvestmentAssets), debt=finSnapshotNumber(entry?.liabilities);
  if(total==null||(other==null&&debt==null)) return null;
  return total-(other||0)+(debt||0);
}
function finSnapshotOwnerInvestment(entry,owner){
  if(!finSnapshotKind(entry)||!owner) return null;
  return finSnapshotNumber((entry.portfolioByOwner||{})[owner]);
}
// 데이터 상태는 ext_data 전체 저장과 분리한다. 상태 변경만으로 현금흐름·목표 같은 큰 객체의
// revision 충돌을 만들지 않도록 data_freshness 키만 짧게 디바운스해 갱신한다.
// 이번 접속에서 직접 확인한 건지 구분해야 "3시간 전 확인"이 내 확인인지 알 수 있다.
const FIN_FRESHNESS_KV_KEY='data_freshness';
const FIN_FRESHNESS_SAVE_DELAY=500;
const FIN_SESSION_ID=finNewId();
function finFreshnessSnapshot(value=window._dataFreshness){
  const src=value&&typeof value==='object'?value:{};
  const out={};
  Object.keys(src).forEach(key=>{
    const row=src[key]; if(!row||typeof row!=='object') return;
    out[key]={
      label:String(row.label||'').slice(0,80),
      source:String(row.source||'').slice(0,120),
      ok:row.ok===true,
      detail:String(row.detail||'').slice(0,240),
      updatedAt:String(row.updatedAt||''),
      session:String(row.session||'').slice(0,80)
    };
  });
  return out;
}
function finFreshnessTime(row){
  const n=Date.parse(row?.updatedAt||'');
  return Number.isFinite(n)?n:0;
}
function finMergeFreshness(base,incoming){
  const merged=finFreshnessSnapshot(base), next=finFreshnessSnapshot(incoming);
  Object.keys(next).forEach(key=>{
    if(!merged[key]||finFreshnessTime(next[key])>=finFreshnessTime(merged[key])) merged[key]=next[key];
  });
  return merged;
}
async function finSaveFreshnessNow(){
  if(typeof setKV!=='function') return {ok:false,skipped:true,error:'KV 저장 함수 없음'};
  if(window._finFreshnessSaveTimer){ clearTimeout(window._finFreshnessSaveTimer); window._finFreshnessSaveTimer=null; }
  let payload=finFreshnessSnapshot();
  let result=await setKV(FIN_FRESHNESS_KV_KEY,payload);
  // 상태 표시는 서로 독립적인 키가 대부분이므로 충돌 시 최신 시각 기준으로 한 번 안전하게 병합한다.
  if(result?.conflict&&typeof getKV==='function'){
    const remote=await getKV(FIN_FRESHNESS_KV_KEY);
    payload=finMergeFreshness(remote,payload);
    window._dataFreshness=payload;
    result=await setKV(FIN_FRESHNESS_KV_KEY,payload);
  }
  const ok=!!(result&&result.result==='OK');
  window._finFreshnessSaveState={ok,updatedAt:new Date().toISOString(),status:result?.status||null};
  return {ok,status:result?.status||null};
}
function finScheduleFreshnessSave(){
  if(typeof setKV!=='function') return;
  if(window._finFreshnessSaveTimer) clearTimeout(window._finFreshnessSaveTimer);
  window._finFreshnessSaveTimer=setTimeout(()=>{
    window._finFreshnessSaveTimer=null;
    finSaveFreshnessNow().catch(e=>{
      window._finFreshnessSaveState={ok:false,updatedAt:new Date().toISOString(),error:e?.message||'저장 실패'};
      console.warn('[data freshness save]',e);
    });
  },FIN_FRESHNESS_SAVE_DELAY);
}
async function finLoadFreshnessFromKV(){
  if(typeof getKV!=='function') return {ok:false,skipped:true,error:'KV 조회 함수 없음'};
  let remote;
  try{ remote=await getKV(FIN_FRESHNESS_KV_KEY); }
  catch(e){ return {ok:false,error:e?.message||'데이터 상태 로드 실패'}; }
  finEnsureState();
  const clean=finFreshnessSnapshot(remote);
  window._dataFreshness=finMergeFreshness(clean,window._dataFreshness);
  if(typeof cbRenderDataStatus==='function'&&typeof document!=='undefined'&&document.getElementById('view-data2')?.classList.contains('active')) cbRenderDataStatus();
  if(typeof cbSyncFeedStatus==='function') cbSyncFeedStatus();
  return {ok:true,count:Object.keys(clean).length};
}
function finMarkFresh(key,label,source,ok=true,detail=''){
  finEnsureState();
  window._dataFreshness[key]={label,source,ok:!!ok,detail:String(detail||''),updatedAt:new Date().toISOString(),session:FIN_SESSION_ID};
  finScheduleFreshnessSave();
  if(typeof cbRenderDataStatus==='function'&&typeof document!=='undefined'&&document.getElementById('view-data2')?.classList.contains('active')) cbRenderDataStatus();
  if(typeof cbSyncFeedStatus==='function') cbSyncFeedStatus();
}
function finFreshAge(iso){
  if(!iso) return '확인 전';
  const ms=Date.now()-new Date(iso).getTime(); if(!Number.isFinite(ms)) return '확인 전';
  const min=Math.max(0,Math.floor(ms/60000));
  if(min<1) return '방금 전'; if(min<60) return `${min}분 전`; if(min<1440) return `${Math.floor(min/60)}시간 전`;
  return `${Math.floor(min/1440)}일 전`;
}

// 모바일에서는 입력 폼을 감추므로(스타일시트 768px 규칙) 왜 안 보이는지 화면에서 알려준다.
function finMobileNote(what){
  return `<div class="fin-mobile-note">모바일에서는 조회만 가능합니다. ${cbEsc(what)} 추가·수정은 PC 화면에서 해주세요.</div>`;
}

// 투자 계획(목표·리밸런싱·현금 안전판) 변경을 확장 데이터에 한 번 저장하고 다시 그린다.
async function finSaveAndRender(renderFn){
  let result={ok:false,error:'저장 함수를 찾을 수 없습니다.'};
  try{ result=await saveExtDataToKV(); }catch(e){ result={ok:false,error:e?.message||'저장 실패'};console.error('[finance save]',e); }
  if(typeof renderFn==='function') renderFn();
  if(typeof cbRerender==='function'&&!document.getElementById('view-plan2')?.classList.contains('active')) cbRerender();
  return result;
}
// 목록이 소유주 필터로 걸러지므로 수정·삭제는 배열 인덱스가 아니라 id 로 찾는다.
// 목표 개월수는 리스크 진단의 '현금 유동성 커버리지' 카드에서 바꾼다.
// (재무상태표 화면이 사라지면서 이 값만 바꿀 수 있는 자리가 없어졌었다.)
// 1~36 범위로 조이고, 값이 비어 있거나 숫자가 아니면 기본 6개월로 되돌린다.
// 현금 안전판 목표 개월수를 바꾸는 유일한 자리는 투자 계획 > 목표다.
// (리스크 진단의 '현금 유동성 커버리지' 카드에 있었지만, 목표 화면이 이미 같은 값을
//  '현금 안전판 · 월 필수지출 기준'으로 보여주고 있어 바로 옆이 제자리다)
function finSaveCashTarget(){ const n=Math.max(1,Math.min(36,Number(document.getElementById('fin-cash-target')?.value)||6)); window._balanceSheet.cashTargetMonths=n; finSaveAndRender(typeof cbRenderPlan==='function'?cbRenderPlan:null); }
// 투자자산 추이 카드는 투자 분석 > 성과 페이지 안에 있다. 이 페이지에는 소유주 필터가 없으므로
// (소유주별 수익률을 라인으로 동시에 보여주는 화면이다) 카드가 자기 소유주 상태를 따로 기억한다.
function finNwTf(tf){ _finNwTf=tf; if(typeof cbRenderPerf==='function') cbRenderPerf(); if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-perf2','data-nw-tf',tf); }
function finNwOwner(o){ _finNwOwner=o; if(typeof cbRenderPerf==='function') cbRenderPerf(); if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-perf2','data-nw-owner',o); }

// ── 순자산 추이 ─────────────────────────────────────────
// _netWorthHistory 는 앱을 열 때마다 하루 1건씩 쌓이고 있었지만 그리는 화면이 없었다.
// 소유주 필터는 netByOwner(스키마 v2) → portfolioByOwner(v1 폴백) 순으로 읽는다.
const FIN_NW_TFS={'1M':30,'3M':90,'6M':180,'1Y':365,'전체':null};
// tf 를 넘기면 그 기간으로, 넘기지 않으면 재무상태표가 고른 기간(_finNwTf)으로 자른다.
// (한눈에 보기 페이지는 자기 기간을 따로 기억하므로 재무상태표 선택을 건드리지 않는다)
function finNwSeries(ownerF,tf){
  const hist=(window._netWorthHistory||[]).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
  const tfKey=tf===undefined?_finNwTf:tf;
  const days=FIN_NW_TFS[tfKey]!==undefined?FIN_NW_TFS[tfKey]:180;
  // 'YYYY-MM-DD' 만 넘기면 UTC 로 읽혀 KST 에서 하루 밀린다 — 기간 경계에서 하루가 들쭉날쭉해진다.
  const cutoff=days?Date.now()-days*86400000:null;
  const picked=hist.filter(h=>!cutoff||new Date(String(h.date)+'T00:00:00').getTime()>=cutoff);
  return picked.map(h=>{
    const v=ownerF?finSnapshotOwnerInvestment(h,ownerF):finSnapshotInvestment(h);
    return {date:h.date,v};
  }).filter(p=>p.v!=null);
}
// 선택한 기간과 실제로 그려진 구간은 다를 수 있다 — 스냅샷은 앱을 연 날과
// 자동 기록 배치가 도는 날에만 쌓이므로, 기록이 기간을 못 채우면 1M 이든 1Y 든
// 같은 구간을 그리게 된다. 그때 MDD·기간증감이 버튼을 눌러도 안 변하는 것처럼 보이므로
// 화면이 그 사실을 밝혀야 한다.
function finNwCoverage(series,tfKey){
  const requested=FIN_NW_TFS[tfKey];
  const requestedDays=requested===undefined?null:requested;
  if(!Array.isArray(series)||series.length<2) return {requestedDays,actualDays:0,from:null,to:null,short:false};
  const from=series[0].date, to=series[series.length-1].date;
  // 로컬 시간으로 파싱한다 — 'YYYY-MM-DD' 만 넘기면 UTC 로 읽혀 KST 에서 하루 밀린다.
  const ms=new Date(String(to)+'T00:00:00').getTime()-new Date(String(from)+'T00:00:00').getTime();
  const actualDays=Number.isFinite(ms)?Math.round(ms/86400000)+1:0;
  return {requestedDays,actualDays,from,to,short:requestedDays!=null&&actualDays<requestedDays};
}
// 기록이 기간을 못 채울 때만 한 줄 띄운다 — 정상일 때는 아무것도 렌더하지 않는다.
function finNwCoverageNote(cov){
  if(!cov||!cov.short) return '';
  const range=`${String(cov.from).slice(5).replace('-','/')}~${String(cov.to).slice(5).replace('-','/')}`;
  return `<small class="fin-callout">선택한 기간(${cov.requestedDays}일)보다 기록이 짧습니다 · 실제 표시 구간 ${cbEsc(range)} (${cov.actualDays}일) · 더 긴 기간을 눌러도 같은 구간이 보입니다</small>`;
}
function finNwStats(series){
  if(series.length<2) return null;
  const values=series.map(p=>Number(p.v));
  if(values.some(v=>!Number.isFinite(v))) return null;
  const first=values[0], last=values[values.length-1];
  // MDD는 양수 자산의 고점 대비 비율이다. 0원 이하 구간을 0%로 보이는 것은
  // 실제 하락이 없었다는 뜻으로 오해되므로 해당 시리즈에서는 산정 불가로 둔다.
  let mdd=null;
  if(values.every(v=>v>0)){
    let peak=-Infinity, worst=0;
    values.forEach(v=>{ if(v>peak) peak=v; const dd=v/peak-1; if(dd<worst) worst=dd; });
    mdd=worst*100;
  }
  return {first,last,change:last-first,pct:first>0?(last/first-1)*100:null,mdd,
    min:Math.min(...values), max:Math.max(...values)};
}
function finNwChartSvg(series,w,h){
  if(series.length<2) return `<div class="fin-empty">추이를 그리려면 스냅샷이 2일치 이상 필요합니다. 앱을 열 때와 매일 자동 기록 배치가 하루 1건씩 쌓습니다. (현재 ${series.length}건)</div>`;
  const vals=series.map(p=>p.v);
  const mn=Math.min(...vals), mx=Math.max(...vals), span=(mx-mn)||Math.abs(mx)||1;
  const step=cbNiceStep(span*1.2/6);   // 눈금 6단계 — 4단계는 한 칸이 너무 굵어 금액을 읽기 어려웠다
  const rawLo=Math.floor((mn-span*0.1)/step)*step;
  const lo=mn>=0?Math.max(0,rawLo):rawLo, hi=Math.ceil((mx+span*0.1)/step)*step;
  const yTicks=cbAxisTicks(lo,hi,step);
  // 왼쪽 여백은 가장 긴 눈금 라벨에 맞춘다(1억 넘는 5백만 단위 눈금 '1억 2,500만'이 잘리지 않게).
  const padL=cbAmtAxisPad(yTicks, CB_LINE_PAD.l), padR=CB_LINE_PAD.r, plotW=w-padL-padR;
  const y=v=>h-8-((v-lo)/((hi-lo)||1))*(h-16);
  const dx=plotW/(series.length-1);
  // 금액 축이라 + 를 붙이지 않는다(cbAmtAxisLab). 눈금선·라벨은 금액 그래프 공통 뼈대를 쓴다.
  const grid=cbAmtGridSvg(yTicks, y, padL, w-padR);
  const pts=series.map((p,i)=>({x:padL+i*dx, y:y(p.v)}));
  const line=cbSmoothPath(pts);
  const up=series[series.length-1].v>=series[0].v;
  const stroke=up?'var(--up)':'var(--dn)';
  const area=`${line} L${(padL+(series.length-1)*dx).toFixed(1)},${(h-8).toFixed(1)} L${padL.toFixed(1)},${(h-8).toFixed(1)} Z`;
  const every=Math.max(1,Math.ceil(series.length/6));
  const ticks=series.map((p,i)=>({p,i})).filter(x=>x.i%every===0||x.i===series.length-1)
    .map(x=>`<text x="${(padL+x.i*dx).toFixed(1)}" y="${h+11}" style="fill:var(--dim)" font-size="12" text-anchor="middle">${cbEsc(String(x.p.date||'').slice(5).replace('-','/'))}</text>`).join('');
  const hit=series.map((p,i)=>{
    const left=Math.max(0,padL+i*dx-dx/2), width=Math.min(dx,w-left);
    return `<rect data-chart-hit="finNw:${i}" x="${left.toFixed(1)}" y="0" width="${width.toFixed(1)}" height="${h}" fill="transparent" style="cursor:crosshair;touch-action:pan-x pan-y" onmousemove="finNwHover(event,${i})"></rect>`;
  }).join('');
  window._finNwHover=series; window._finNwPts=pts;
  // 가이드선·마커는 SVG 안에 둔다 — 성과 차트처럼 HTML 오버레이로 하면 viewBox 의
  // padL/padR 을 퍼센트로 다시 계산해야 하는데, 여기서는 이미 정확한 좌표를 알고 있다.
  const guide=`<line id="fin-nw-guide" x1="0" x2="0" y1="0" y2="${h}" style="stroke:var(--acc);stroke-dasharray:3 3;display:none" stroke-width="1"></line>`
    +`<circle id="fin-nw-marker" r="4" fill="${stroke}" stroke="var(--inner-bg)" stroke-width="1.5" style="display:none"></circle>`;
  const chartLabel=`투자자산 추이. ${series[0].date} ${cbDisp(series[0].v)}에서 ${series[series.length-1].date} ${cbDisp(series[series.length-1].v)}까지`;
  return `<div class="fin-nw-chart-scroll"><div class="fin-nw-chart-canvas"><svg viewBox="0 0 ${w} ${h+18}" width="100%" preserveAspectRatio="none" style="display:block;overflow:visible" role="img" aria-label="${cbEsc(chartLabel)}" onmouseleave="finNwHide()">
    <title>${cbEsc(chartLabel)}</title>
    ${grid}
    <path class="fin-nw-area" d="${area}" fill="${stroke}" fill-opacity=".10"></path>
    <path class="fin-nw-line" pathLength="1" d="${line}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"></path>
    <circle cx="${pts[pts.length-1].x.toFixed(1)}" cy="${pts[pts.length-1].y.toFixed(1)}" r="3.4" fill="${stroke}"></circle>
    ${guide}${ticks}${hit}
  </svg></div></div>`;
}
function finNwHover(ev,idx){
  const series=window._finNwHover; if(!series||!series[idx]) return;
  const t=(typeof _cbPerfTipEl==='function')?_cbPerfTipEl():null; if(!t) return;
  const p=series[idx], prev=series[idx-1];
  const delta=prev?p.v-prev.v:null;
  t.innerHTML=`<div style="font-size:var(--fs-cap);color:var(--lab);margin-bottom:5px;font-weight:700">${cbEsc(p.date)}</div>
    <div style="display:flex;justify-content:space-between;gap:18px"><span style="color:var(--mut)">투자자산</span><b class="cb-num">${cbDisp(p.v)}</b></div>
    ${delta!=null?`<div style="display:flex;justify-content:space-between;gap:18px"><span style="color:var(--mut)">전일 대비</span><b class="cb-num" style="${cbUpDn(delta)}">${cbSignDisp(delta)}</b></div>`:''}`;
  t.style.display='block';
  const r=t.getBoundingClientRect(), pad=16;
  let x=ev.clientX+pad, yy=ev.clientY+pad;
  if(x+r.width>window.innerWidth-8) x=ev.clientX-r.width-pad;
  if(yy+r.height>window.innerHeight-8) yy=ev.clientY-r.height-pad;
  t.style.left=Math.max(8,x)+'px'; t.style.top=Math.max(8,yy)+'px';
  finNwGuide(idx);
}
// 마우스를 올린 지점이 그래프의 어디인지 세로 점선과 마커로 드러낸다.
// 터치는 기존 data-chart-hit="finNw:<i>" 문서 위임이 이 함수까지 그대로 이어진다.
function finNwGuide(idx){
  const g=document.getElementById('fin-nw-guide'), m=document.getElementById('fin-nw-marker');
  const pt=(window._finNwPts||[])[idx];
  if(!g||!m) return;
  if(!pt){ g.style.display='none'; m.style.display='none'; return; }
  g.setAttribute('x1',pt.x.toFixed(1)); g.setAttribute('x2',pt.x.toFixed(1)); g.style.display='';
  m.setAttribute('cx',pt.x.toFixed(1)); m.setAttribute('cy',pt.y.toFixed(1)); m.style.display='';
}
function finNwHide(){ const t=document.getElementById('cb-perf-tip'); if(t) t.style.display='none'; finNwGuide(-1); }

// 투자자산 추이 카드 — 성과 비교 페이지(perf2)에 들어간다.
// 같은 페이지 위쪽의 수익률 차트는 '지금 비중을 과거에 소급한 백캐스트'라 실제 금액 추이가 아니다.
// 이 카드가 그 각주가 가리키는 대상이다: 매일 기록된 스냅샷의 실제 평가액.
// 부동산·부채는 대시보드에서 관리하지 않으므로 순자산이 아니라 투자자산만 그린다.
function finInvestTrendCard(){
  finEnsureState();
  const ownerF=finOwnerF(_finNwOwner);
  const scope=ownerF?cbEsc(ownerF):'가구 전체';
  const series=finNwSeries(ownerF);
  const st=finNwStats(series);
  const cov=finNwCoverage(series,_finNwTf);
  const tfBtns=Object.keys(FIN_NW_TFS).map(tf=>`<button class="owner-btn${tf===_finNwTf?' active':''}" data-nw-tf="${cbEsc(tf)}" onclick="finNwTf('${cbEsc(tf)}')" aria-pressed="${tf===_finNwTf}">${cbEsc(tf)}</button>`).join('');
  const ownerBtns=['전체',...OWNERS].map(o=>`<button class="owner-btn${_finNwOwner===o?' active':''}" data-nw-owner="${cbEsc(o)}" onclick="finNwOwner('${cbEsc(o)}')" aria-pressed="${_finNwOwner===o}">${cbEsc(o)}</button>`).join('');
  return `<div class="cb-panel fin-section fin-trend-card" style="margin-top:12px">
    <div class="fin-section-head">
      <span>투자자산 추이 <span style="color:var(--dim);font-weight:500">· ${scope} · <span data-tip="위 수익률 차트와 달리 소급 가정이 없습니다. 매일 기록된 실제 평가액이라 그 사이의 매수·매도·입금이 그대로 반영됩니다.">실제 기록 금액</span></span></span>
      <div class="fin-trend-tabs"><div class="owner-tabs" role="group" aria-label="소유주 선택">${ownerBtns}</div><span class="fin-trend-tabs-sep" aria-hidden="true"></span><span class="fin-trend-tf-label" aria-hidden="true">이 그래프 기간</span><div class="owner-tabs" role="group" aria-label="이 그래프 기간">${tfBtns}</div></div>
    </div>
    ${st?`<div class="fin-nw-stats">
      <div><small>기간 증감</small><b class="${st.change>=0?'up':'down'}">${cbSignDisp(st.change)}${st.pct!=null?` <em>${(st.pct>=0?'+':'')+st.pct.toFixed(1)}%</em>`:''}</b></div>
      <div><small><span data-tip="선택 기간 중 고점 대비 최대 하락폭입니다. 수익률이 아니라 실제 평가액 기준이므로 추가 입금·출금도 함께 반영됩니다.">최대 낙폭(MDD)</span></small><b class="${st.mdd!=null&&st.mdd<0?'down':''}">${st.mdd==null?'—':st.mdd.toFixed(1)+'%'}</b></div>
      <div><small>기간 최고 / 최저</small><b>${cbDisp(st.max)} / ${cbDisp(st.min)}</b></div>
      <div><small>스냅샷</small><b>${series.length}일</b></div>
    </div>`:''}
    ${finNwCoverageNote(cov)}
    ${finNwChartSvg(series,1100,200)}
    ${typeof finInvestFlowHtml==='function'?finInvestFlowHtml(ownerF):''}
    <small class="fin-callout">주식·ETF·가상화폐·금·현금 평가액 합계입니다. 부동산·부채는 포함하지 않습니다 · 증감에는 시세 변동과 추가 입금이 함께 섞여 있어 수익률이 아닙니다 · 기록은 앱을 연 날과 매일 자동 기록 배치(평일·주말 KST 16:40)가 남깁니다</small>
  </div>`;
}

// 투자자산 추이 카드 아래 '넣은 돈 vs 값이 오른 몫'(2026-11-23, 사용자 결정) — 최근 6개월, 월말 기록 기준.
// 계산은 결산 리포트의 reportFlowSeries(= 월간 결산 '무엇이 달라졌나')를 그대로 쓴다. 위 그래프의 기간 버튼과는 별개다.
function finInvestFlowHtml(ownerF){
  if(typeof reportFlowSeries!=='function'||typeof reportTimeline!=='function') return '';
  const todayKey=finLocalDateKey(new Date());
  const series=reportFlowSeries(reportTimeline(ownerF,todayKey),ownerF,reportLastYms(todayKey,6));
  return `<div class="fin-flow-block"><div class="fin-flow-head"><b>넣은 돈과 값이 오른 몫</b><span>최근 6개월 · 월말 기록 기준 · 위 기간 버튼과 별개</span></div>${reportFlowChartHtml(series,{compact:true})}</div>`;
}

function finGoalCurrent(g){
  const link=g.linkClass||'investment'; const t=finBalanceTotals();
  if(link==='net')return t.net; if(link==='investment')return t.investment;
  if(link==='manual')return Number(g.currentAmount)||0;
  return finClsRows().filter(r=>r.cls===link).reduce((s,r)=>s+r.val,0);
}
// 같은 자산에 연결된 목표끼리 돈을 나눠 갖는다(2026-11-23, 사용자 결정: 기한 순서로 배정).
// 연결 대상(투자자산·순자산·자산군)이 같은 목표들은 기한이 가까운 것부터 목표 금액만큼 가져가고 남은 돈이 다음 목표로 간다
// — 예전에는 목표마다 같은 투자자산 전액을 자기 몫으로 세어, 1.18억으로 1억·5억 목표가 '100% + 23.6%'처럼 보였다.
// 기한 없는 목표는 맨 뒤, 같은 기한은 등록 순. 직접 입력(manual)은 나누지 않는다.
// 자산군(미국 주식·현금 등)은 투자자산의 일부다(2026-12-10, 점검 보고 '전부 고치는게 맞다') — 자산군 목표가 가져간 돈은 투자자산에서도 빠진다.
// 예전에는 현금에 연결한 비상금과 투자자산에 연결한 목표가 같은 현금을 두 번 셌다. 자산군 목표(좁은 연결)가 먼저 자기 자산군에서 가져가고,
// 투자자산 목표는 그 나머지를 나눈다(비상금 현금을 집 마련 목표가 먼저 가져가 비상금이 0 이 되지 않게). 순자산은 부동산·부채까지 보는 전체 그림이라 따로 센다.
// 결산 보관(workspace-pages.js reportBuildEntry · scripts/net_worth_snapshot.py allocate_goals)도 이 함수와 같은 규칙이다.
// poolOf(g) → {key, value, within} — key 가 null 이면 나누지 않고 value 그대로. within = {key, value} 는 이 연결 대상을 품은 큰 대상(자산군 → 투자자산).
function finGoalAllocate(goals, poolOf){
  const list=Array.isArray(goals)?goals:[];
  const out=list.map(()=>0), left={};
  const due=g=>(g&&typeof g.targetDate==='string'&&g.targetDate)?g.targetDate:'9999-99-99';
  const open=p=>{ if(!(p.key in left)) left[p.key]=Math.max(0,Number(p.value)||0); return p.key; };
  const inner=p=>!!(p.within&&p.within.key!=null&&p.within.key!==p.key);
  list.map((g,k)=>({g,k,p:poolOf(g)||{key:null,value:0}})).sort((a,b)=>{
    const ia=inner(a.p), ib=inner(b.p); if(ia!==ib) return ia?-1:1;
    const da=due(a.g),db=due(b.g); return da<db?-1:da>db?1:a.k-b.k;
  }).forEach(({g,k,p})=>{
    if(p.key==null){out[k]=Number(p.value)||0;return;}
    const keys=inner(p)?[open(p),open(p.within)]:[open(p)];
    const take=Math.min(...keys.map(x=>left[x]),Math.max(0,Number(g.targetAmount)||0));
    out[k]=take; keys.forEach(x=>{left[x]-=take;});
  });
  return out;
}
function finGoalFind(id){ return (goalData||[]).findIndex(g=>String(g.id)===String(id)); }
function finGoalEdit(id){_finGoalEdit=id;cbRenderPlan();document.getElementById('fin-goal-form')?.scrollIntoView({behavior:'smooth',block:'center'});}
function finGoalCancel(){_finGoalEdit=null;_finGoalFormOpen=false;cbRenderPlan();}
function finGoalOpenForm(){_finGoalFormOpen=true;cbRenderPlan();document.getElementById('fin-goal-name')?.focus();}
// 확인창 없이 바로 지우고 '되돌리기'(2026-12-09 사용자 결정 — 인터랙션 시안)
function finGoalDelete(id){
  const idx=finGoalFind(id); if(idx<0) return;
  const g=goalData.splice(idx,1)[0], json=JSON.stringify(g);
  _finGoalEdit=null;finSaveAndRender(cbRenderPlan);
  if(typeof toastUndo==='function') toastUndo(`'${g.name}' 목표를 지웠어요`,'',()=>{
    if((goalData||[]).some(x=>JSON.stringify(x)===json)) return;   // 저장 실패로 이미 되돌아왔다
    goalData.splice(Math.min(idx,goalData.length),0,g);finSaveAndRender(cbRenderPlan);
  });
}
function finGoalSubmit(){
  const idx=_finGoalEdit!=null?finGoalFind(_finGoalEdit):-1;
  const g={id:idx>=0?_finGoalEdit:finNewId(),name:(document.getElementById('fin-goal-name')?.value||'').trim(),targetAmount:finNumInput('fin-goal-target'),targetDate:document.getElementById('fin-goal-nodate')?.checked?'':(document.getElementById('fin-goal-date')?.value||''),linkClass:document.getElementById('fin-goal-link')?.value||'investment',currentAmount:finNumInput('fin-goal-current')};
  if(!g.name||g.targetAmount<=0){alert('목표명과 목표 금액을 입력해 주세요.');return;}
  if(idx>=0)goalData.splice(idx,1,g);else goalData.push(g);_finGoalEdit=null;_finGoalFormOpen=false;finSaveAndRender(cbRenderPlan);
}
// 쉼표가 들어간 금액 칸을 숫자로 읽는다
function finNumInput(id){ return Number(String(document.getElementById(id)?.value||'').replace(/,/g,''))||0; }
// 기한 미정 — 날짜 칸은 한 번 채우면 비우기 어려워 체크칸으로 받는다. 저장값은 빈 targetDate 다.
function finGoalNoDateToggle(){ const on=!!document.getElementById('fin-goal-nodate')?.checked, d=document.getElementById('fin-goal-date'); if(!d)return; d.disabled=on; if(on)d.value=''; }
function finGoalLinkChange(){ const manual=document.getElementById('fin-goal-link')?.value==='manual'; const f=document.getElementById('fin-goal-current-wrap'); if(f)f.style.display=manual?'flex':'none'; }
// 목표 비중 자동 저장(2026-12-08 소연 '목표 저장 누르지 않아도') — 칸을 고치면 잠깐(FIN_TARGET_SAVE_MS) 쉰 뒤 저장한다.
// 빈 칸·범위 밖 값·합계가 100%가 아닐 때는 저장하지 않는다(맞춰지는 순간 저장). 칸을 떠나면(change) 기다리지 않고 바로.
// 입력 중에 다시 그리면 커서가 맨 앞으로 가므로 칸은 type=text 이고, 다시 그린 뒤 같은 칸·같은 커서 자리로 돌려놓는다.
// 저장하는 동안 또 고치면 그 저장 뒤에 다시 그리지 않는다(새로 친 글자를 저장값으로 덮지 않게) — 다음 저장이 그린다.
const FIN_TARGET_SAVE_MS=700;
let _finTargetTimer=null,_finTargetSaving=false,_finTargetAgain=false,_finTargetMsg='',_finTargetMsgTimer=null;
// 아직 저장하지 못한 칸 글자(합계가 100%가 아닐 때 등, 메모리) — 시세 갱신·화면 이동으로 다시 그려도 친 값을 지우지 않는다.
let _finTargetDraft=null;
function finTargetDraftVal(key,saved){ return _finTargetDraft&&key in _finTargetDraft?_finTargetDraft[key]:saved; }
function finTargetKeepDraft(){
  const d={}; [...Object.keys(FIN_DEFAULT_TARGET),'threshold'].forEach(k=>{ const el=document.getElementById('fin-target-'+k); if(el) d[k]=String(el.value); });
  _finTargetDraft=d;
}
// src = {키: 칸 글자} — 없으면 화면의 칸에서 읽는다
function finTargetRead(src){
  const num=k=>{ const t=String((src?src[k]:document.getElementById('fin-target-'+k)?.value)??'').trim(); return t===''?NaN:Number(t); };
  const groups={}, badKeys=[]; let empty=false;
  Object.keys(FIN_DEFAULT_TARGET).forEach(k=>{ const v=num(k); if(Number.isNaN(v)&&String((src?src[k]:document.getElementById('fin-target-'+k)?.value)??'').trim()==='') empty=true; if(!Number.isFinite(v)||v<0||v>100) badKeys.push(k); groups[k]=Number.isFinite(v)?v:0; });
  const th=num('threshold'); if(!Number.isFinite(th)||th<1||th>20){ badKeys.push('threshold'); if(Number.isNaN(th)&&String((src?src.threshold:document.getElementById('fin-target-threshold')?.value)??'').trim()==='') empty=true; }
  const sum=Math.round(Object.values(groups).reduce((s,x)=>s+x,0)*100)/100, bad=badKeys.length>0;
  return {groups,threshold:th,sum,bad,badKeys,empty,ok:!bad&&Math.abs(sum-100)<=.01};
}
// 지금 칸 값이 이미 저장된 값과 같은가(같으면 저장하지 않는다)
function finTargetSame(r){
  const t=window._targetAlloc||{}; if(Number(t.threshold)!==r.threshold) return false;
  return Object.keys(FIN_DEFAULT_TARGET).every(k=>Number(t.groups?.[k])===r.groups[k]);
}
// 저장하지 못한 초안의 검사 결과(없으면 null) — 상태 칩·칸 테두리가 같은 것을 본다
function finTargetWarn(){
  if(_finTargetMsg!=='wait'||!_finTargetDraft) return null;
  const r=finTargetRead(_finTargetDraft); return r.ok?null:r;
}
// 합계가 100%가 아니면 입력 줄 끝에 주황 칩(사용자 결정 2026-12-08 A안) — '합계 95% · 5%p 모자람' / '… 넘침'
function finTargetStatus(){
  const m=_finTargetMsg; if(m==='saving') return {html:'저장 중…'}; if(m==='saved') return {html:'저장됨'}; if(m==='fail') return {html:'<b class="is-fail">저장 안 됨</b>'};
  const r=finTargetWarn(); if(!r) return {html:'자동 저장'};
  if(r.empty) return {warn:true,html:'빈 칸이 있어요'};
  if(r.badKeys.some(k=>k!=='threshold')) return {warn:true,html:'0~100% 사이로 적어 주세요'};
  if(r.bad) return {warn:true,html:'허용 편차는 1~20%p'};
  const d=Math.round(Math.abs(100-r.sum)*100)/100;
  return {warn:true,html:`합계 ${r.sum}% · ${d}%p ${r.sum<100?'모자람':'넘침'}`};
}
const FIN_TARGET_WARN_TITLE='맞추면 자동으로 저장합니다 · 그때까지 아래 막대와 표는 마지막으로 저장한 비중';
function finTargetStatusHtml(){ const st=finTargetStatus(); return `<span class="fin-target-status${st.warn?' is-warn':''}" id="fin-target-status" role="status" aria-live="polite"${st.warn?` title="${FIN_TARGET_WARN_TITLE}"`:''}>${st.html}</span>`; }
// 칸 테두리 — 합계가 틀리면 자산군 여섯 칸, 값이 틀리면 그 칸만
function finTargetRowCls(){ const w=finTargetWarn(); return w&&!w.bad?' is-off':''; }
function finTargetBadCls(key){ const w=finTargetWarn(); return w&&w.badKeys.includes(key)?' is-bad':''; }
function finTargetPaintStatus(){
  const el=document.getElementById('fin-target-status'); if(!el) return;
  const st=finTargetStatus(); el.innerHTML=st.html; el.classList.toggle('is-warn',!!st.warn);
  if(st.warn) el.setAttribute('title',FIN_TARGET_WARN_TITLE); else el.removeAttribute('title');
  const row=el.closest&&el.closest('.fin-target-inputs'); if(!row) return;
  row.classList.toggle('is-off',!!finTargetRowCls());
  [...Object.keys(FIN_DEFAULT_TARGET),'threshold'].forEach(k=>{ const lab=document.getElementById('fin-target-'+k)?.closest('label'); if(lab) lab.classList.toggle('is-bad',!!finTargetBadCls(k)); });
}
// '저장됨'은 잠깐만 — 뒤에는 다시 '자동 저장'
function finTargetMsgSoon(){ if(_finTargetMsgTimer) clearTimeout(_finTargetMsgTimer); _finTargetMsgTimer=setTimeout(()=>{ _finTargetMsgTimer=null; if(_finTargetMsg==='saved'){ _finTargetMsg=''; finTargetPaintStatus(); } },2500); }
function finTargetInput(){
  if(_finTargetTimer) clearTimeout(_finTargetTimer);
  const r=finTargetRead(); _finTargetMsg=r.ok?'':'wait';
  if(r.ok&&finTargetSame(r)) _finTargetDraft=null; else finTargetKeepDraft();
  finTargetPaintStatus();
  _finTargetTimer=r.ok&&!finTargetSame(r)?setTimeout(finTargetAutoSave,FIN_TARGET_SAVE_MS):null;
}
function finTargetFlush(){ if(_finTargetTimer){ clearTimeout(_finTargetTimer); finTargetAutoSave(); } }
async function finTargetAutoSave(){
  _finTargetTimer=null;
  const r=finTargetRead(); if(!r.ok){ _finTargetMsg='wait'; finTargetPaintStatus(); return; }
  if(finTargetSame(r)){ _finTargetDraft=null; return; }
  if(_finTargetSaving){ _finTargetAgain=true; return; }
  _finTargetSaving=true; _finTargetMsg='saving'; finTargetPaintStatus();
  window._targetAlloc={...(window._targetAlloc||{}),groups:r.groups,threshold:r.threshold};
  let res={ok:false};
  try{ res=await saveExtDataToKV(); }catch(e){ console.error('[target autosave]',e); }
  _finTargetSaving=false; _finTargetMsg=res&&res.ok?'saved':'fail'; if(res&&res.ok) finTargetMsgSoon();
  if(!_finTargetTimer&&!_finTargetAgain) _finTargetDraft=null;   // 저장했거나(성공) 되돌렸다(실패) — 칸은 저장값으로
  if(_finTargetAgain){ _finTargetAgain=false; finTargetAutoSave(); return; }
  if(_finTargetTimer){ finTargetPaintStatus(); return; }   // 저장하는 동안 또 고쳤다 — 다음 저장이 그린다
  // 실패해 되돌렸으면(_extRestore) 칸도 되돌린 값으로 다시 그린다
  const a=document.activeElement, keep=a&&a.closest&&a.closest('.fin-target-inputs')?{id:a.id,s:a.selectionStart,e:a.selectionEnd}:null;
  cbRenderPlan();
  if(keep){ const el=document.getElementById(keep.id); if(el){ el.focus(); try{ el.setSelectionRange(keep.s,keep.e); }catch(_){} } }
}
function finPlanOwner(o){ _finPlanOwner=o; _finGoalEdit=null; if(typeof _retState!=='undefined'&&_retState&&_retState.currentAuto) _retState=null; cbRenderPlan(); if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-head-widgets','data-owner',o); }

// 계좌 배치 진단은 script.js 의 실제 배당 원천징수 규칙(getAccountDivTaxInfo)을 그대로 쓴다.
// 일반계좌에 있는 배당을 절세계좌로 옮겼을 때 아낄 수 있는 세금을 금액으로 제시한다.
function finAccountDiagnostics(ownerF){
  const rows=finRows(ownerF),total=rows.reduce((s,r)=>s+r.val,0)||1,map={};
  rows.forEach(r=>{
    const acc=r.i.acc||'미지정';
    const key=[r.i.owner,r.i.broker||'미지정',acc].join(' · ');
    if(!map[key])map[key]={key,owner:r.i.owner,broker:r.i.broker||'미지정',acc,value:0,dividend:0,divUs:0,count:0};
    const dv=cbDivIncomeKRW(r.i);
    map[key].value+=r.val;map[key].dividend+=dv;if(typeof divUsListed==='function'&&divUsListed(r.i))map[key].divUs+=dv;map[key].count++;
  });
  const groups=Object.values(map).sort((a,b)=>b.value-a.value);
  const taxEngineReady=typeof allocateDividendTax==='function';
  const allocated=taxEngineReady
    ? allocateDividendTax(groups.flatMap(x=>[{owner:x.owner,acc:x.acc,gross:x.dividend-x.divUs,key:x.key},{owner:x.owner,acc:x.acc,us:true,gross:x.divUs,key:x.key}].filter(e=>e.gross>0))).list
    : [];
  // 한 계좌의 미국 상장(15%)·그 밖(15.4%) 배당을 따로 넘겼으니 세액은 계좌마다 더한다
  const taxByKey=new Map();
  allocated.forEach(x=>{ const t=taxByKey.get(x.key)||{tax:0}; t.tax+=x.tax; taxByKey.set(x.key,t); });
  const generalRate=_taxRuleValue('dividend.generalWithholdingCombinedRate',0.154);
  const isaRate=_taxRuleValue('isa.separateTaxCombinedRate',0.099);
  const isaExemption=_taxRuleValue('isa.generalExemptionKrw',2_000_000);
  const taxInfo=acc=>typeof getAccountDivTaxInfo==='function'?getAccountDivTaxInfo(acc):{type:'일반',normalRate:generalRate,label:`일반, ${(generalRate*100).toFixed(1)}%`};
  return groups.map(x=>{
    const info=taxInfo(x.acc);
    const gift=/증여/.test(x.acc);
    const withheld=taxEngineReady?(taxByKey.get(x.key)?.tax??0):null;
    let status=info.type==='일반'?'일반 과세':(info.type==='ISA'?'ISA 절세':'연금 과세이연');
    // tone·saving 은 카드 표시용이다(배지 색·요약 줄). saving 은 아래 문장에 쓰는 식과 같은 값이다.
    let finding,tone=info.type==='일반'?'neutral':'ok',saving=0;
    if(info.type==='연금') finding=x.dividend>0?`배당 ${cbDisp(x.dividend)} 전액 과세이연 — 배당 자산을 두기 좋은 계좌입니다.`:'인출 시점까지 과세이연됩니다.';
    else if(info.type==='ISA') finding=x.dividend>0?`배당 ${cbDisp(x.dividend)} · 유지기간 전체 일반형 ${cbDisp(isaExemption)} 비과세 후 ${(isaRate*100).toFixed(1)}% 분리과세. 표시 세액은 ${withheld==null?'계산 불가':'연간 현금흐름 참고 '+cbDisp(withheld)}`:'손익통산·분리과세 혜택 계좌입니다. 실제 세금은 만기·해지 때 정산합니다.';
    else if(x.dividend>0){
      // 현재 일반계좌 원천징수액(미국 상장 15%·그 밖 15.4%) → 연금 과세이연 가정의 연간 이연액
      saving=withheld!=null?withheld:x.dividend*generalRate;
      status='배당 과세 점검';tone='warn';
      finding=`배당 ${cbDisp(x.dividend)} · ${withheld==null?'원천징수 계산 불가':`원천징수 ${cbDisp(withheld)}(${(withheld/x.dividend*100).toFixed(1)}%)`}. 연금 과세이연 계좌로 옮긴 단순 가정상 연 최대 ${cbDisp(saving)} 이연`;
    }
    else finding=gift?'증여 계좌 — 증여 원금·취득가 기록을 함께 확인하세요.':'배당이 없어 계좌 위치에 따른 과세 차이가 작습니다.';
    if(gift&&info.type==='일반'){status='증여 계좌';if(tone!=='warn')tone='info';}
    return{...x,share:x.value/total*100,status,finding,taxLabel:info.label,withheld,type:info.type,tone,saving};
  });
}
// 계좌 배치 진단 행(소유주·증권사·계좌)을 소유주 → 증권사 → 계좌로 묶는다. 합계는 행 값을 더할 뿐 새 계산이 없다.
// 소유주는 고정 순서(OWNERS), 증권사·계좌는 평가액 큰 순이다.
function finAccountTree(rows){
  const owners=new Map();
  // 위 단계 소계는 아래 줄 값을 더할 뿐이다(새 계산 없음). gain·cost·holdings 는 계좌별 보기가 넘길 때만 있다.
  const add=(n,x)=>{n.value+=x.value;n.dividend+=x.dividend;n.share+=x.share;n.gain+=x.gain||0;n.cost+=x.cost||0;n.holdings+=x.holdings||0;n.stale+=x.stale||0;};
  (rows||[]).forEach(x=>{
    if(!owners.has(x.owner))owners.set(x.owner,{owner:x.owner,value:0,dividend:0,share:0,gain:0,cost:0,holdings:0,stale:0,count:0,warn:0,brokers:new Map()});
    const o=owners.get(x.owner);
    if(!o.brokers.has(x.broker))o.brokers.set(x.broker,{broker:x.broker,value:0,dividend:0,share:0,gain:0,cost:0,holdings:0,stale:0,accounts:[]});
    const b=o.brokers.get(x.broker);
    b.accounts.push(x);
    add(o,x); add(b,x);
    o.count++; if(x.tone==='warn')o.warn++;
  });
  const order=typeof OWNERS!=='undefined'?OWNERS:[];
  const rank=name=>{const i=order.indexOf(name);return i<0?order.length:i;};
  return [...owners.values()].sort((a,b)=>rank(a.owner)-rank(b.owner)||b.value-a.value).map(o=>({...o,
    brokers:[...o.brokers.values()].sort((a,b)=>b.value-a.value).map(b=>({...b,accounts:b.accounts.slice().sort((x,y)=>y.value-x.value)}))}));
}
// 소유주 → 증권사 → 계좌(→ 종목) 트리 공용 부품. 3층 면적 막대(폭 = 평가액) + 가지선 목록이고, 이름 칸 뒤의 열은 cfg 가 정한다.
// 리밸런싱 '계좌 배치 진단'(finAccountTreeHtml)과 자산 관리 '계좌별 보기'(cbRenderAccounts)가 함께 쓴다 — 두 화면이
// 같은 소유주·증권사·계좌 구조로 읽히게 한다. 계좌 층 색은 세제 유형(일반·ISA·연금)이다.
function finTreeHtml(tree,total,cfg){
  if(!tree.length)return '<div class="fin-empty">계좌 정보가 있는 투자자산을 등록해 주세요.</div>';
  const typeCls=t=>t==='ISA'?'isa':(t==='연금'?'pen':'gen');
  const pct=v=>v.toFixed(1)+'%';
  // 칸 폭은 세 층 모두 같은 합계(소유주 평가액 합) 대비 % 로 직접 준다 — 예전처럼 flex 몫(flex:값 0 0)에
  // 칸마다 padding·테두리가 붙으면 칸이 많은 층(계좌)일수록 고정 여백이 몫을 깎아 위층 경계와 어긋났다.
  // 칸에는 padding·border 를 두지 않고(구분선은 box-shadow, 글자 여백은 안쪽 span) 누적 % 가 층마다 같게 한다.
  const iceSum=tree.reduce((s,o)=>s+Math.max(o.value,0),0)||1;
  const seg=(value,cls,label,tip,style)=>`<span class="fin-ice-seg ${cls}" style="flex:0 0 ${(Math.max(value,0)/iceSum*100).toFixed(4)}%${style?';'+style:''}" data-tip="${cbEsc(tip)}">${total>0&&value/total>=0.055?`<span>${cbEsc(label)}</span>`:''}</span>`;
  let l1='',l2='',l3='';
  tree.forEach(o=>{
    l1+=seg(o.value,'l1',`${o.owner} ${pct(o.share)}`,`${o.owner} · ${cbDisp(o.value)} · ${pct(o.share)}`,`--own:${cbOwnerColor(o.owner)}`);
    o.brokers.forEach(b=>{
      l2+=seg(b.value,'l2',b.broker,`${o.owner} · ${b.broker} · ${cbDisp(b.value)} · ${pct(b.share)}`);
      b.accounts.forEach(a=>{l3+=seg(a.value,`l3 ${typeCls(a.type)}${a.tone==='warn'?' is-warn':''}`,a.acc,`${o.owner} · ${b.broker} · ${a.acc} · ${cbDisp(a.value)} · ${pct(a.share)}${a.status?' · '+a.status:''}`);});
    });
  });
  const branch=last=>`<i class="fin-tree-br${last?' is-last':''}"></i>`;
  const pass=on=>`<i class="fin-tree-br is-pass${on?'':' is-none'}"></i>`;
  const cells=(node,level)=>cfg.cells(node,level).join('');
  let rowsHtml='', accIdx=0;
  tree.forEach(o=>{
    rowsHtml+=`<div class="fin-tree-row lv0"><span class="fin-tree-name"><i class="fin-tree-dot" style="background:${cbOwnerColor(o.owner)}"></i><b>${cbEsc(o.owner)}</b><small>계좌 ${o.count}개</small></span>${cells(o,'owner')}</div>`;
    o.brokers.forEach((b,bi)=>{
      const lastB=bi===o.brokers.length-1;
      rowsHtml+=`<div class="fin-tree-row lv1"><span class="fin-tree-name">${branch(lastB)}<span>${cbEsc(b.broker)}</span></span>${cells(b,'broker')}</div>`;
      b.accounts.forEach((a,ai)=>{
        const lastA=ai===b.accounts.length-1, idx=accIdx++;
        const kids=cfg.children?cfg.children(a,idx):[];
        rowsHtml+=`<div class="fin-tree-row lv2"${cfg.accountAttrs?cfg.accountAttrs(a,idx):''}><span class="fin-tree-name">${pass(!lastB)}${branch(lastA&&!kids.length)}<i class="fin-tree-kind ${typeCls(a.type)}"></i>${cfg.accountName?cfg.accountName(a,idx):`<b>${cbEsc(a.acc)}</b>`}</span>${cells(a,'account')}</div>`;
        kids.forEach((h,hi)=>{
          rowsHtml+=`<div class="fin-tree-row lv3"><span class="fin-tree-name">${pass(!lastB)}${pass(!lastA)}${branch(hi===kids.length-1)}${cfg.holdingName(h)}</span>${cells(h,'holding')}</div>`;
        });
      });
    });
  });
  if(typeof requestAnimationFrame==='function') requestAnimationFrame(()=>finIceFit());
  return `<div class="fin-ice" role="img" aria-label="소유주, 증권사, 계좌 순으로 나눈 평가액 구성"><div>${l1}</div><div>${l2}</div><div>${l3}</div></div>
    <div class="fin-acct-legend"><span><i style="background:var(--acct-gen)"></i>일반</span><span><i style="background:var(--acct-isa)"></i>ISA</span><span><i style="background:var(--acct-pen)"></i>연금</span>${cfg.legend||''}</div>
    <div class="fin-tree-wrap"><div class="fin-tree${cfg.cls?' '+cfg.cls:''}"><div class="fin-tree-row head"><span>${cfg.nameHead||'소유주 / 증권사 / 계좌'}</span>${cfg.head.join('')}</div>${rowsHtml}</div></div>`;
}
// 계좌 배치 띠의 칸 글자는 한 줄에 다 들어갈 때만 보인다 — 칸이 좁으면 숨기고 칸 말풍선(data-tip)으로 읽는다
// (2026-12-06 '글자는 잘리면 안 돼' — 예전엔 휴대폰·좁은 창에서 글자가 세로로 쪼개져 잘렸다, 2026-12-10). 칸 폭은 창 폭을 따르므로 그린 뒤·창 크기가 바뀔 때 다시 잰다.
function finIceFit(){
  if(typeof document==='undefined'||typeof document.querySelectorAll!=='function') return;
  document.querySelectorAll('.fin-ice-seg>span').forEach(s=>{ s.classList.remove('is-unfit'); if(s.scrollWidth>s.clientWidth+0.5) s.classList.add('is-unfit'); });
  if(!finIceFit._on&&typeof window!=='undefined'&&typeof window.addEventListener==='function'){
    finIceFit._on=true; let q=0;
    window.addEventListener('resize',()=>{ if(!q) q=requestAnimationFrame(()=>{ q=0; finIceFit(); }); });
    document.fonts?.ready?.then(()=>finIceFit());
  }
}
// 리밸런싱 '계좌 배치 진단' — 열: 평가액 · 비중 · 연 배당(세전 추정) · 상태·진단. 점검 대상은 색이 아니라 빗금과 배지 글자로도 알린다.
function finAccountTreeHtml(tree,total){
  const pct=v=>v.toFixed(1)+'%';
  const bar=(share,cls)=>`<span class="fin-tree-bar${cls?' '+cls:''}"><i style="width:${Math.max(0,Math.min(100,share)).toFixed(2)}%"></i></span>`;
  const warn=tree.reduce((n,o)=>n+o.warn,0);
  const saving=tree.reduce((sum,o)=>sum+o.brokers.reduce((s2,b)=>s2+b.accounts.reduce((s3,a)=>s3+(a.tone==='warn'?a.saving:0),0),0),0);
  return finTreeHtml(tree,total,{
    head:['<span>평가액</span>','<span>비중</span>','<span>연 배당(세전 추정)</span>','<span>상태 · 진단 <small>ISA 세액은 연간 현금흐름 참고</small></span>'],
    cells:(n,level)=>{
      const share=level==='owner'?`<span class="fin-tree-share">${bar(n.share,'is-owner')}<b class="cb-num">${pct(n.share)}</b></span>`:`<span class="fin-tree-share">${bar(n.share)}<span class="cb-num">${pct(n.share)}</span></span>`;
      const note=level==='account'?(n.tone==='warn'?`연금 과세이연 계좌로 옮긴 단순 가정상 연 최대 ${cbDisp(n.saving)} 이연`:cbEsc(n.finding)):'';
      return [`<span class="cb-num">${cbDisp(n.value)}</span>`,share,`<span class="cb-num">${n.dividend>0?cbDisp(n.dividend):'—'}</span>`,
        level==='account'?`<span class="fin-tree-diag"><em class="fin-acct-chip is-${n.tone}">${cbEsc(n.status)}</em><span>${note}</span></span>`:'<span></span>'];
    },
    legend:`<span><i class="fin-ice-hatch"></i>배당 과세 점검</span><span class="fin-acct-note${warn?' is-warn':''}">${warn?`배당 과세 점검 ${warn}개 계좌 · 연금 과세이연 계좌로 옮긴 단순 가정상 연 최대 ${cbDisp(saving)} 이연`:'일반계좌에 배당 과세 점검 대상이 없습니다'}</span>`,
  });
}
function finPortfolioReferences(){
  const models=[['전통적 균형형 · 60/40',60,'글로벌 주식 60% · 채권 40%','성장과 채권 소득을 함께 추구하는 구성.','https://workplace.vanguard.com/assets/corp/fund_communications/pdf_publish/us-products/fact-sheet/F0914.pdf'],['Vanguard 성장형 · 80/20',80,'글로벌 주식 80% · 채권 20%','주식 비중을 높여 장기 성장에 무게를 둔 구성.','https://advisors.vanguard.com/investments/products/vasgx/vanguard-lifestrategy-8020-fund'],['Buffett의 신탁 지침 · 90/10',90,'S&P 500 90% · 단기 국채 10%','2013년 주주서한의 가족 신탁 지침. 주식 변동에 크게 노출됩니다.','https://www.berkshirehathaway.com/letters/2013ltr.pdf']];
  return `<aside class="fin-reference"><h4>대표 자산 배분 비교</h4>${models.map(([name,w,mix,desc,url])=>`<article><b>${name}</b><div class="sim-stack" role="img" aria-label="${mix}"><span style="width:${w}%;background:var(--acc)"></span><span style="width:${100-w}%;background:var(--acc2)"></span></div><p>${mix}<br>${desc}</p><a href="${url}" target="_blank" rel="noopener noreferrer">원문 기준 ↗</a></article>`).join('')}<p>비교용 예시이며 맞춤 추천이 아닙니다.<br>왼쪽은 실제 투자 국가별 분류이고 채권 ETF도 주식 칸에 들어갈 수 있어, 이 배분을 목표값에 자동 대입하지 않습니다.</p></aside>`;
}
// 목표에 연결된 자산으로 들어가는 월 적립식 매수액. 적립식 규칙이 닿지 않는 연결(직접 입력·현금)은
// 비교할 값이 없으므로 null 이다 — 0 으로 돌려주면 '적립이 부족하다'는 틀린 판정이 된다.
function finGoalMonthlyDca(goal){
  const link=goal.linkClass||'investment';
  if(link==='manual'||link==='cash')return null;
  return finClsRows().filter(r=>r&&r.i&&r.i.dca&&(link==='investment'||link==='net'||r.cls===link))
    .reduce((s,r)=>s+(typeof cbDcaPerMonthKRW==='function'?cbDcaPerMonthKRW(r.i)*(r.frac==null?1:r.frac):0),0);
}
// 목표 속도 판정 — 새 계산이 아니라 '남은 금액 ÷ 남은 개월'(수익률 0% 가정)과 위의 월 적립액을 견줄 뿐이다.
// 여러 목표가 같은 자산·같은 적립액에 연결될 수 있어 목표마다 따로 본 참고값이다(합쳐서 배분하지 않는다).
// key: done 달성 · over 기한 경과 · ok 여유 · short 부족 · hold 판정 보류(기한 없음·비교할 적립 없음·금액 오류)
function finGoalStatus(goal,current,now=new Date()){
  const target=Number(goal.targetAmount)||0;
  const gap=Math.max(0,target-(Number(current)||0));
  const dca=finGoalMonthlyDca(goal);
  const out={key:'hold',label:'판정 보류',gap,dca,need:null,months:null,arrive:''};
  if(!(target>0)||!Number.isFinite(gap)){out.label='금액 확인';return out;}
  if(gap===0){out.key='done';out.label='달성';return out;}
  if(dca>0){
    const n=Math.ceil(gap/dca);
    if(n<=1200){const d=new Date(now.getFullYear(),now.getMonth()+n,1);out.arrive=`${d.getFullYear()}년 ${d.getMonth()+1}월`;}
  }
  if(!goal.targetDate){out.label='기한 미정';return out;}
  const days=(new Date(goal.targetDate+'T00:00:00')-now)/86400000;
  if(!Number.isFinite(days)){out.label='기한 미정';return out;}
  if(days<=0){out.key='over';out.label='기한 경과';return out;}
  out.months=Math.max(1,Math.ceil(days/30.4375));
  out.need=gap/out.months;
  if(dca==null)return out;
  out.key=dca>=out.need?'ok':'short';
  out.label=dca>=out.need?'여유':'부족';
  return out;
}
// 목표 화면(시간 길·카드·달성 확률)과 결산이 함께 쓰는 행. 금액은 finGoalCurrent 를 finGoalAllocate 로 나눈 몫이다.
function finGoalRows(now=new Date()){
  const goals=goalData||[];
  const inv={key:'investment',value:Number(finGoalCurrent({linkClass:'investment'}))||0};
  const alloc=finGoalAllocate(goals,g=>{
    const link=g.linkClass||'investment', value=Number(finGoalCurrent(g))||0;
    if(link==='manual') return {key:null,value};
    return link==='investment'||link==='net'?{key:link,value}:{key:link,value,within:inv};
  });
  return goals.map((g,k)=>{
    const cur=alloc[k];
    const target=Number(g.targetAmount)||0;
    const pct=Math.max(0,Math.min(100,target?cur/target*100:0));
    const due=g.targetDate?new Date(g.targetDate+'T00:00:00'):null;
    const days=due&&Number.isFinite(due.getTime())?Math.ceil((due-now)/86400000):null;
    return {g,cur,target,pct,due:days==null?null:due,days,st:finGoalStatus(g,cur,now)};
  });
}
// 남은 기간 — 1년 미만은 D-day, 그보다 멀면 'N년 M개월 남음'(D-2,655 는 얼마나 먼지 바로 안 읽힌다).
function finGoalDday(row, now=new Date()){
  if(row.days==null) return '기한 미정';
  if(row.days<0) return '기한 경과';
  if(row.days<365||!row.due||typeof row.due.getFullYear!=='function') return 'D-'+row.days.toLocaleString();
  const d=row.due;
  let months=(d.getFullYear()-now.getFullYear())*12+(d.getMonth()-now.getMonth());
  if(d.getDate()<now.getDate()) months--;
  const y=Math.floor(months/12), m=months%12;
  return `${y}년${m?` ${m}개월`:''} 남음`;
}
// ── 목표 '시간 길'(2026-12-02 재설계, 사용자 결정) + 한 줄 목록(2026-12-08 사용자 결정 A안) ──
// 예전 '목표별 진행 비교'·'목표 일정'·목표 카드 세 곳에 같은 달성률이 세 번 나왔다 → 오늘부터 가장 먼 목표일까지의 길 하나에 목표를 올린다.
// 길 아래는 카드 대신 목표마다 한 줄(목표 · 기한 · 모은 비율 · 모은 돈/목표 · 매달 필요) — 목표가 늘어도 화면이 길어지지 않는다.
// 길에는 앞으로 기한이 있는 목표만 오르고, 다섯 이상이면 길에는 번호만 찍고 목록 이름 앞에 같은 번호를 단다.
// 기한이 지났거나 정하지 않은 목표는 목록 맨 아래(길에는 없다). 금액·판정은 finGoalRows 그대로(새 계산 없음).
const FIN_GOAL_ROAD_FEW=4;
// 줄·핀 색 = 판정과 같은 뜻(달성·여유 초록, 부족·기한 경과 주황, 판정 보류 회색)
function finGoalTone(st){ return st.key==='done'||st.key==='ok'?'var(--up)':st.key==='short'||st.key==='over'?'var(--warn)':'var(--lab)'; }
function finGoalLinkLabel(g){ return g.linkClass==='manual'?'직접 입력':(g.linkClass==='net'?'전체 순자산':((typeof CB_CLS!=='undefined'&&CB_CLS[g.linkClass]&&CB_CLS[g.linkClass].label)||'가족 투자자산')); }
function finGoalHeroHtml(rows, showForm, now=new Date()){
  const dated=rows.filter(r=>r.days!=null&&r.days>=0).sort((a,b)=>a.due-b.due);
  const rest=rows.filter(r=>r.days==null||r.days<0).sort((a,b)=>(a.days==null)-(b.days==null)||(a.due||0)-(b.due||0));
  const many=dated.length>FIN_GOAL_ROAD_FEW, done=rows.filter(r=>r.st.key==='done').length;
  let road='';
  if(dated.length){
    const t0=now.getTime(), last=dated[dated.length-1].due.getTime(), t1=Math.max(last+(last-t0)*0.06, t0+86400000*60);
    const at=t=>Math.max(0,Math.min(100,(t-t0)/(t1-t0)*100));
    const span=new Date(t1).getFullYear()-now.getFullYear(), step=span<=7?1:span<=14?2:5;
    const xs=dated.map(r=>at(r.due.getTime()));
    // 연도 눈금은 핀·줄기와 겹치는 자리(3% 안)는 건너뛴다
    let ticks=''; for(let y=Math.ceil((now.getFullYear()+1)/step)*step;y<=new Date(t1).getFullYear();y+=step){ const p=at(new Date(y,0,1).getTime()); if(p>5&&p<96&&!xs.some(x=>Math.abs(x-p)<3)) ticks+=`<span class="fin-road-yr" style="left:${p.toFixed(2)}%">${y}</span>`; }
    let lastX=-99, stack=0;
    const pins=dated.map((r,k)=>{ const x=xs[k]; stack=(x-lastX<2.6)?stack+1:0; lastX=x;
      return many
        ? `<span class="fin-road-num" style="left:${x.toFixed(2)}%;--c:${finGoalTone(r.st)};--s:${stack};--k:${k}">${k+1}</span>`
        : `<span class="fin-road-pin" style="left:${x.toFixed(2)}%;--c:${finGoalTone(r.st)};--k:${k}"></span><span class="fin-road-stem" style="left:${x.toFixed(2)}%;--c:${finGoalTone(r.st)};--k:${k}"></span>`; }).join('');
    road=`<div class="fin-road ${many?'is-many':'is-few'}" aria-hidden="true"><span class="fin-road-line"></span><span class="fin-road-today">오늘</span>${ticks}${pins}</div>`;
  }
  const soon=dated[0];
  return `<section class="cb-panel fin-goal-hero">
    <div class="fin-goal-hero-head"><div><p class="fin-goal-hero-lead">가족 목표 ${rows.length}개${done?` · 달성 ${done}개`:''}</p>
      <p class="fin-goal-hero-say">${soon?`가까운 목표는 ${cbEsc(soon.g.name)}, ${finGoalDday(soon,now)}`:'날짜를 정한 앞으로의 목표가 없어요'}</p></div>
      ${showForm?'':'<button type="button" class="fin-goal-add-btn" onclick="finGoalOpenForm()">＋ 새 목표 추가</button>'}</div>
    ${road}
    <div class="fin-goal-list" role="list">
      <div class="fin-goal-row is-head" aria-hidden="true"><span>목표</span><span>기한</span><span>모은 비율</span><span class="r">모은 돈 / 목표</span><span class="r">매달 필요</span><span></span></div>
      ${dated.map((r,k)=>finGoalRowHtml(r, many?k+1:0, k, now)).join('')}${rest.map((r,k)=>finGoalRowHtml(r, 0, dated.length+k, now)).join('')}
    </div>
    <p class="fin-goal-hero-note">${many?'번호는 길 위 순서와 같습니다 · ':''}색은 지금 속도로 닿는지입니다(초록 닿음 · 주황 모자람·기한 경과 · 회색 판정 보류) · 속도 판정은 연결 자산의 월 적립식 매수액과 견준 목표별 참고값(수익률 0% 가정) · <span data-tip="같은 자산에 연결된 목표는 기한이 가까운 목표부터 목표 금액만큼 채우고 남은 돈을 다음 목표에 넘깁니다. 그래서 목표별 금액의 합이 실제 자산을 넘지 않습니다.">같은 자산은 기한 순서로 나눔</span> · 가구 공통</p>
  </section>`;
}
// 목표 한 줄(2026-12-08 사용자 결정 A안 — 예전 목표 카드 finGoalCardHtml 자리). 'AI 티' 점검(2026-12-06)의 '한 번만 말한다'를 그대로:
// 판정은 이름 앞 색 점 + 글자 한 번(기한 미정·기한 경과는 기한 칸이 말하므로 이름 아래에 다시 쓰지 않는다), 다 모은 목표는 금액 한 번.
// 1100px 이하는 기한 칸을 숨기고 이름 아래 한 줄(.fin-goal-row-due)로 옮긴다. 수정·삭제는 마우스·포커스 때만(CSS).
function finGoalRowHtml(r, n=0, k=0, now=new Date()){
  const g=r.g, st=r.st, safeId=cbEsc(String(g.id||'')), name=cbEsc(g.name);
  const dated=!!(r.due&&typeof r.due.getFullYear==='function');
  const when=dated?`${r.due.getFullYear()}년 ${r.due.getMonth()+1}월`:'기한 미정';
  const left=!dated?'날짜를 정하면 길에 올라갑니다':finGoalDday(r,now);
  const dateSays=!dated||r.days<0;
  const arrive=st.key!=='done'&&st.arrive?st.arrive:'';
  const amount=st.key==='done'?`<i>${cbDisp(r.target)}</i>`:`<i>${cbDisp(r.cur)}</i> / <i>${cbDisp(r.target)}</i>`;
  const need=st.key==='done'?'다 모았어요':st.need==null?'—':cbDisp(st.need);
  const needSub=st.key==='done'?'':[st.months?`${st.months}개월`:'',st.dca!=null?`지금 ${cbDisp(st.dca)}`:''].filter(Boolean).join(' · ');
  const due=dated?`${when} · ${finGoalDday(r,now)}`:when;
  return `<div class="fin-goal-row" role="listitem" style="--c:${finGoalTone(st)};--k:${k}">
    <div class="fin-goal-row-name"><b>${n?`<i class="fin-goal-n">${n}</i>`:''}<i class="fin-goal-dot" aria-hidden="true"></i>${name}</b><small>${cbEsc(finGoalLinkLabel(g))}${dateSays?'':` · ${cbEsc(st.label)}`}<span class="fin-goal-row-due"> · ${due}${arrive?` · 이 속도면 ${arrive}`:''}</span></small></div>
    <div class="fin-goal-row-when">${when}<small>${left}</small>${arrive?`<small>이 속도면 ${arrive}</small>`:''}</div>
    <div class="fin-goal-row-pct"><div class="fin-meter"><i class="is-${st.key}" style="width:${r.pct}%"></i></div><b>${r.pct.toFixed(0)}%</b></div>
    <div class="fin-goal-row-amt">${amount}</div>
    <div class="fin-goal-row-need">${need}${needSub?`<small>${needSub}</small>`:''}</div>
    <div class="fin-row-actions"><button type="button" data-id="${safeId}" onclick="finGoalEdit(this.dataset.id)" aria-label="${name} 수정">수정</button><button type="button" data-id="${safeId}" onclick="finGoalDelete(this.dataset.id)" aria-label="${name} 삭제">삭제</button></div>
  </div>`;
}
// ── 목표 달성 확률(2026-11-25 시안) — 몬테카를로 모의실험 ──
// 가정: 가운데 경우가 연 mu 로 자라는 로그정규 월 수익률, 연 변동성 sigma 는 리스크 화면 '추정 연 변동성'과 같은 식
// (자산군 상수 CB_VOL 의 평가액 가중평균, 레버리지·인버스는 배수만큼). 매달 말 monthly 를 더한다. 씨앗이 같아 다시 그려도 숫자가 같다.
// 세금·수수료·물가·환율은 넣지 않는다. 예측이 아니라 '이 가정이면 이런 범위'를 보여 주는 참고값이다.
function finMcRng(seed){ let s=(seed>>>0)||1; return ()=>{ s=(s*1664525+1013904223)>>>0; return (s+0.5)/4294967296; }; }
function finGoalMonteCarlo(o){
  const n=Math.max(100,o.n||2000), months=Math.max(1,Math.round(Number(o.months)||0));
  const start=Math.max(0,Number(o.start)||0), monthly=Math.max(0,Number(o.monthly)||0), target=Number(o.target)||0;
  const sg=Math.max(0,Number(o.sigma)||0), mu=Number(o.mu)||0;
  const m0=Math.log(1+mu)/12, s0=sg/Math.sqrt(12), rnd=finMcRng(o.seed||1);
  // 그림용 점은 60개 안팎만 — 30년 목표(360개월)도 가볍게.
  const every=Math.max(1,Math.ceil(months/60)), marks=[];
  for(let m=0;m<=months;m+=every) marks.push(m);
  if(marks[marks.length-1]!==months) marks.push(months);
  const at=marks.map(()=>new Float64Array(n));
  let hit=0;
  for(let k=0;k<n;k++){
    let v=start, j=0;
    if(marks[0]===0){ at[0][k]=v; j=1; }
    for(let m=1;m<=months;m++){
      const u1=rnd(), u2=rnd(), z=Math.sqrt(-2*Math.log(u1))*Math.cos(2*Math.PI*u2);
      v=v*Math.exp(m0+s0*z)+monthly;
      if(m===marks[j]){ at[j][k]=v; j++; }
    }
    if(v>=target) hit++;
  }
  const q=(arr,p)=>{ const a=Array.from(arr).sort((x,y)=>x-y); return a[Math.min(a.length-1,Math.max(0,Math.floor(p*(a.length-1))))]; };
  const pts=marks.map((m,i)=>({m,p10:q(at[i],.1),p50:q(at[i],.5),p90:q(at[i],.9),paid:start+monthly*m}));
  return {prob:target>0?hit/n:null, months, pts, final:pts[pts.length-1], n};
}
// 목표에 연결된 자산의 추정 연 변동성(0~) — 리스크 화면과 같은 식. 직접 입력은 알 수 없어 null, 현금은 0.
function finGoalVol(goal){
  const link=goal.linkClass||'investment';
  if(link==='manual')return null; if(link==='cash')return 0;
  const rows=finClsRows().filter(r=>link==='investment'||link==='net'||r.cls===link);
  const tot=rows.reduce((s,r)=>s+r.val,0); if(!(tot>0))return null;
  const vol=rows.reduce((s,r)=>{ const lev=typeof cbLeveragedInverseMeta==='function'?cbLeveragedInverseMeta(r.i):null; return s+r.val/tot*((typeof CB_VOL!=='undefined'&&CB_VOL[r.cls])||0)*(lev?lev.mult:1); },0);
  // 전체 순자산 연결은 부동산 등 투자 밖 자산이 흔들리지 않는다고 보고 투자자산 몫만큼만 흔든다.
  if(link==='net'){ const t=finBalanceTotals(); return t.net>0?vol*Math.min(1,t.investment/t.net):vol; }
  return vol;
}
// 목표마다 모의실험 — 기한이 있고, 아직 달성 전이며, 연결 자산의 변동성을 아는 목표만. 나머지는 이유를 붙여 돌려준다.
function finGoalMcRows(rows, muPct, now=new Date()){
  return (rows||[]).map(r=>{
    const g=r.g, st=r.st;
    if(st.key==='done') return {r, skip:'이미 달성'};
    if(!g.targetDate||r.days==null) return {r, skip:'기한 미정'};
    if(r.days<=0) return {r, skip:'기한 경과'};
    const sigma=finGoalVol(g); if(sigma==null) return {r, skip:'직접 입력 — 변동성 모름'};
    const months=Math.max(1,Math.round(r.days/30.4375));
    const seed=[...String(g.id||g.name||'')].reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7);
    const mc=finGoalMonteCarlo({start:r.cur, monthly:st.dca||0, months, mu:muPct/100, sigma, target:r.target, seed});
    return {r, mc, sigma, monthly:st.dca||0};
  });
}
function finMcTone(p){ return p>=.8?'is-good':p>=.5?'is-mid':'is-low'; }
function finGoalMcChartSvg(x){
  const W=560,H=230,T=12,B=26,R=14, mc=x.mc, pts=mc.pts, target=x.r.target;
  const top=Math.max(target, ...pts.map(p=>p.p90))*1.05;
  const step=(()=>{ const raw=top/4, mag=Math.pow(10,Math.floor(Math.log10(raw))); const n=raw/mag; return (n<=1?1:n<=2?2:n<=2.5?2.5:n<=5?5:10)*mag; })();
  const ticks=cbAxisTicks(0, Math.ceil(top/step)*step, step);
  const max=ticks[ticks.length-1]||1;
  const L=cbAmtAxisPad(ticks, 48);
  const X=m=>L+(W-L-R)*m/mc.months, Y=v=>T+(H-T-B)*(1-v/max);
  const line=k=>pts.map((p,i)=>`${i?'L':'M'}${X(p.m).toFixed(1)},${Y(p[k]).toFixed(1)}`).join(' ');
  const band=pts.map((p,i)=>`${i?'L':'M'}${X(p.m).toFixed(1)},${Y(p.p90).toFixed(1)}`).join(' ')+' '+pts.slice().reverse().map(p=>`L${X(p.m).toFixed(1)},${Y(p.p10).toFixed(1)}`).join(' ')+' Z';
  const now=new Date(), ym=m=>{ const d=new Date(now.getFullYear(),now.getMonth()+m,1); return `${d.getFullYear()}.${String(d.getMonth()+1).padStart(2,'0')}`; };
  const xl=[0,Math.round(mc.months/2),mc.months].map((m,i)=>`<text x="${X(m).toFixed(1)}" y="${H-7}" font-size="12" style="fill:var(--lab)" text-anchor="${i===0?'start':i===2?'end':'middle'}">${i===0?'지금':ym(m)}</text>`).join('');
  return `<svg class="fin-mc-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${cbEsc(x.r.g.name)} 모의실험 범위. 목표일 가운데 경우 ${cbDisp(mc.final.p50)}, 나쁜 10% ${cbDisp(mc.final.p10)}, 좋은 10% ${cbDisp(mc.final.p90)}">
    ${cbAmtGridSvg(ticks, Y, L, W-R)}
    <path d="${band}" style="fill:var(--acc)" fill-opacity=".14"></path>
    <path d="${line('paid')}" fill="none" style="stroke:var(--lab)" stroke-width="1.5" stroke-dasharray="4 4"></path>
    <path d="${line('p50')}" fill="none" style="stroke:var(--acc)" stroke-width="2"></path>
    <line x1="${L}" x2="${W-R}" y1="${Y(target).toFixed(1)}" y2="${Y(target).toFixed(1)}" style="stroke:var(--warn)" stroke-width="1.5" stroke-dasharray="6 4"></line>
    <text x="${(W-R).toFixed(1)}" y="${(Y(target)-6).toFixed(1)}" font-size="12" text-anchor="end" style="fill:var(--warn)">목표 ${cbAmtAxisLab(target)}</text>
    ${xl}</svg>`;
}
function finGoalMcHtml(rows){
  const list=finGoalMcRows(rows,_finMcRet).filter(x=>x.mc||x.skip!=='이미 달성');
  if(!list.length) return '';
  const live=list.filter(x=>x.mc);
  const sel=live.find(x=>String(x.r.g.id)===String(_finMcSel))||live[0]||null;
  const pct=p=>(p*100).toFixed(0)+'%';
  return `<div class="cb-panel fin-mc">
    <div class="fin-section-head"><span><span data-tip="같은 가정으로 가상의 시장을 2,000번 돌려, 목표일에 목표 금액 이상이 된 비율입니다. 수익률·변동성 가정이 바뀌면 크게 달라지는 참고값이며 예측이 아닙니다.">목표 달성 확률 · 모의실험</span></span>
      <small>연결 자산 변동성 · 연결 자산 월 적립 · 세금·수수료·물가 제외</small>
      <span class="fin-mc-ret"><em>연 수익률 가정</em><span class="owner-tabs" role="group" aria-label="연 수익률 가정">${[3,5,7].map(v=>`<button type="button" class="owner-btn${_finMcRet===v?' active':''}" data-mc-ret="${v}" aria-pressed="${_finMcRet===v}" onclick="finMcSetRet(${v})">${v}%</button>`).join('')}</span></span></div>
    <div class="fin-mc-body">
      <div class="fin-mc-list">${list.map(x=>x.mc?`<button type="button" class="fin-mc-row${sel===x?' is-sel':''}" data-mc-goal="${cbEsc(String(x.r.g.id))}" aria-pressed="${sel===x}" onclick="finMcPick(this.dataset.mcGoal)">
          <span class="fin-mc-name">${cbEsc(x.r.g.name)}<small>${cbEsc(x.r.g.targetDate)} · ${finGoalDday(x.r)}</small></span>
          <b class="fin-mc-prob ${finMcTone(x.mc.prob)}">${pct(x.mc.prob)}</b>
          <span class="fin-mc-track"><i class="${finMcTone(x.mc.prob)}" style="width:${(x.mc.prob*100).toFixed(1)}%"></i></span>
          <small class="fin-mc-sub">가운데 ${cbDisp(x.mc.final.p50)} · 나쁜 10% ${cbDisp(x.mc.final.p10)}</small>
        </button>`:`<div class="fin-mc-row is-skip"><span class="fin-mc-name">${cbEsc(x.r.g.name)}</span><b class="fin-mc-prob">—</b><small class="fin-mc-sub">${cbEsc(x.skip)}</small></div>`).join('')}</div>
      ${sel?`<div class="fin-mc-chart"><div class="fin-mc-chart-head"><b>${cbEsc(sel.r.g.name)}</b><span>변동성 연 ${(sel.sigma*100).toFixed(0)}% · 월 적립 ${cbDisp(sel.monthly)}</span></div>
        ${finGoalMcChartSvg(sel)}
        <div class="fin-mc-legend"><span><i class="band"></i>10~90% 범위</span><span><i class="mid"></i>가운데 경우</span><span><i class="paid"></i>넣은 돈만(수익 0%)</span><span><i class="goal"></i>목표 금액</span></div></div>`:''}
    </div>
    <p class="fin-mc-note">수익률이 해마다 고르게 나오지 않는다는 점만 반영한 참고값입니다. 여러 목표가 같은 적립액을 함께 쓰면 목표마다 따로 본 값이라 실제보다 높게 나옵니다.</p>
  </div>`;
}
function finMcSetRet(v){ _finMcRet=v; cbRenderPlan(); if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-plan2','data-mc-ret',String(v)); }
function finMcPick(id){ _finMcSel=id; cbRenderPlan(); if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-plan2','data-mc-goal',id); }
function finGoalContext(ownerF){
  const a=finTargetAnalysis(ownerF),cash=finCashSafety(ownerF);
  // 모바일은 재무 입력이 읽기 전용이라 저장 버튼 대신 현재 목표만 보여준다.
  const ro=(typeof isMobileLayout==='function'&&isMobileLayout());
  // 목표 개월 입력은 라벨 줄 오른쪽에 둔다 — 값(<b>) 아래에 두면 옆 두 패널엔 없는 층이 생겨 값 줄 높이가 어긋난다.
  const ctl=ro
    ? `<div class="fin-cash-target"><span>목표 ${cash.targetMonths}개월</span></div>`
    : `<div class="fin-cash-target"><label for="fin-cash-target">목표 개월</label>`
      + `<input id="fin-cash-target" type="number" min="1" max="36" step="1" value="${cash.targetMonths}" aria-label="현금 안전판 목표 개월수">`
      + `<button onclick="finSaveCashTarget()">저장</button></div>`;
  const cashSub=cash.runway==null?'자동이체에서 고정비를 표시하면 계산합니다':(cash.shortage>0?`<span class="warn">목표까지 ${cbDisp(cash.shortage)} 부족</span>`:`목표 ${cash.targetMonths}개월 충족`);
  // 지표 한 줄(2026-12-06 Eddie '카드 압축' — 홈과 같은 .pro-kpis 틀). 목표 개월 입력은 셋째 칸 오른쪽 위(칸 높이를 늘리지 않게).
  const note=ro&&typeof finMobileNote==='function'?finMobileNote('현금 안전판 목표'):'';
  return cbProKpis([
    {label:`목표에 연결할 투자자산 · ${cbEsc(ownerF||'가구 전체')}`, value:cbDisp(a.total), left:'주식·가상화폐·금·현금 평가액'},
    {label:'현재 월 적립식 매수액', value:cbDisp(a.monthlyDca), left:'활성 적립식 규칙의 월 환산 합계'},
    {label:'현금 안전판 · 월 필수지출 기준', value:cash.runway==null?'고정비 등록 필요':cash.runway.toFixed(1)+'개월', left:cashSub+note},
  ],'fin-goal-kpis').replace(/<\/div><\/section>$/,ctl+'</div></section>');
}
// 리밸런싱 '현재 vs 목표' 막대 — 자산군마다 한 줄: 현재 비중 막대(자산군 색), 목표 위치 눈금,
// 허용 편차 구간(연한 띠). 값은 finTargetAnalysis 가 이미 계산한 current/target/threshold 그대로다.
// 막대 색은 자산군 식별용. '범위 밖'은 바로 아래 표의 배지 한 곳에서만 알린다(2026-12-06 'AI 티' 점검 — 예전엔 막대 옆 글자·표 줄 색칠·배지로 세 번).
// 막대가 허용 띠를 벗어난 것 자체가 그림으로 보이고, 줄의 aria-label·말풍선에는 '범위 밖'을 남긴다.
function finRebalBulletHtml(ta){
  const rows=(ta&&ta.result)||[];
  if(!rows.length||!(ta.total>0)) return '';
  const th=Number(ta.threshold)||0;
  const top=Math.max(10,...rows.map(x=>Math.max(x.currentPct,x.targetPct+th)));
  const max=Math.min(100,Math.ceil(top/10)*10);
  const at=v=>Math.max(0,Math.min(100,v/max*100)).toFixed(2);
  const pct=v=>v.toFixed(1)+'%';
  const line=x=>{
    const out=Math.abs(x.drift)>th;
    const lo=Math.max(0,x.targetPct-th), hi=Math.min(max,x.targetPct+th);
    const desc=`${x.label} 현재 ${pct(x.currentPct)} · 목표 ${pct(x.targetPct)} · 허용 ±${th}%p${out?' · 범위 밖':''}`;
    return `<div class="fin-bullet-row${out?' out':''}" role="img" aria-label="${cbEsc(desc)}" data-tip="${cbEsc(desc)}">`
      +`<span class="fin-bullet-label"><i style="background:${x.color}"></i>${cbEsc(x.label)}</span>`
      +`<span class="fin-bullet-track"><span class="fin-bullet-band" style="left:${at(lo)}%;width:${(at(hi)-at(lo)).toFixed(2)}%"></span>`
      +`<span class="fin-bullet-bar" style="width:${at(x.currentPct)}%;background:${x.color}"></span>`
      +`<span class="fin-bullet-target" style="left:${at(x.targetPct)}%"></span></span>`
      +`</div>`;
  };
  return `<div class="fin-bullet" aria-label="자산군별 현재 비중과 목표 비중">`
    +`<div class="fin-bullet-head"><span>현재 비중 vs 목표</span><small><i class="fin-bullet-key bar"></i>현재 <i class="fin-bullet-key target"></i>목표 <i class="fin-bullet-key band"></i>허용 ±${th}%p · 눈금 0–${max}%</small></div>`
    +rows.map(line).join('')+`</div>`;
}
// ── 세금 고려 매도 순서(2026-11-25 시안) ──
// 줄여야 할 자산군에서 '지금 팔면 그해 바로 생기는 세금'이 적은 종목부터 고른다. 세율·공제는 cbTaxSummary(tax-rules.js) 값만 쓴다.
// - ISA·연금 계좌 안 매도: 그 자리에서 내는 세금 없음(만기·인출 때 정산 — 이 계산 밖)
// - 일반계좌 국내 주식(원화·국내 자산군): 세금 화면과 같은 소액주주 장내 비과세
// - 일반계좌 해외 주식: 손실 종목부터(그 사람의 공제 여력을 늘린다), 이익은 그해 남은 기본공제를 먼저 쓰고 넘는 몫 × 세율
// - 국내 상장 해외 ETF·가상화폐·금: 규칙값이 없어 세금을 판단하지 않는다(맨 뒤, '판단 안 함')
function finSellKind(i){
  const acc=getAccountDivTaxInfo(i.acc).type, cls=typeof cbCls==='function'?cbCls(i):'';
  if(i.grp!=='주식') return 'unknown';
  if(acc==='ISA'||acc==='연금') return 'shelter';
  const krw=String(i.cur||'KRW').toUpperCase()==='KRW';
  if(krw&&cls==='kr') return 'kr-exempt';
  if(!krw) return 'foreign';
  return 'unknown';
}
// ctx.excess: 소유주별 '올해 해외 실현손익 − 기본공제'(음수면 남은 공제). 팔 때마다 그 사람의 값이 움직이고,
// 세금 변화 = (max(0, 뒤) − max(0, 앞)) × 세율 — 공제를 넘은 사람의 손실 매도는 세금을 줄인다(음수).
// 순서는 매번 '이 종목을 지금 팔면 1원당 세금'이 가장 적은 것부터(같으면 손실이 큰 것부터) 고른다.
function finTaxAwareSellPlan(rows, need, ctx){
  const rate=Number(ctx&&ctx.rate)||0, ded=Number(ctx&&ctx.deduction)||0;
  const excess=new Map(ctx&&ctx.excess||[]);
  const exOf=o=>excess.has(o)?excess.get(o):-ded;
  const rank={shelter:0,'kr-exempt':0,foreign:1,unknown:2};
  let pool=(rows||[]).filter(r=>r&&r.val>0).map(r=>({...r,kind:finSellKind(r.i),ratio:r.gain/r.val}));
  let left=Math.max(0,Number(need)||0);
  const out=[];
  const taxDelta=(c,sell)=>{ if(c.kind!=='foreign') return 0; const a=exOf(c.i.owner), b=a+c.ratio*sell; return (Math.max(0,b)-Math.max(0,a))*rate; };
  while(left>=1&&pool.length){
    const scored=pool.map(c=>{ const sell=Math.min(c.val,left); return {c,sell,per:taxDelta(c,sell)/sell}; })
      .sort((x,y)=>rank[x.c.kind]-rank[y.c.kind]||x.per-y.per||x.c.ratio-y.c.ratio||y.c.val-x.c.val);
    const {c,sell}=scored[0];
    const realized=c.ratio*sell;
    let tax=0, used=0;
    if(c.kind==='foreign'){
      const a=exOf(c.i.owner), b=a+realized;
      tax=Math.round((Math.max(0,b)-Math.max(0,a))*rate);
      if(realized>0) used=Math.max(0,Math.min(realized,-a));
      excess.set(c.i.owner,b);
    }
    // 부양가족(세금 화면 CB_TAX_DEPENDENT_OWNERS)은 세금이 0 이어도 소득 기준을 넘으면 본인 연말정산 부양가족 공제에 영향 — 표시만 한다.
    const depLimit=ctx&&ctx.depLimit, dep=depLimit>0&&(ctx.dependents||[]).includes(c.i.owner)&&c.kind==='foreign'&&exOf(c.i.owner)+ded>depLimit;
    out.push({i:c.i,kind:c.kind,sell,realized,used,tax,dep});
    left-=sell; pool=pool.filter(x=>x!==c);
  }
  return {rows:out, left, tax:out.reduce((s,x)=>s+x.tax,0), unknown:out.filter(x=>x.kind==='unknown').length};
}
// 자산군마다 접는 묶음(2026-11-25 사용자 요청) — 기본은 접힘, 펼친 자산군은 재렌더(시세 갱신·소유주 변경)에도 유지하고
// 다른 화면으로 옮기면 cbResetViewState 가 비운다.
const _finTsellOpen=new Set();
function finTsellToggle(el){ const k=el?.dataset?.tsell; if(!k) return; if(el.open) _finTsellOpen.add(k); else _finTsellOpen.delete(k); }
function finTaxAwareSellHtml(ta, ownerF){
  const th=Number(ta.threshold)||0;
  const reduce=ta.result.filter(x=>x.diff<-1&&Math.abs(x.drift)>th&&x.key!=='cash');
  if(!reduce.length) return '';
  const year=String(new Date().getFullYear());
  const list=(monthlyPLData||[]).filter(t=>String(t.month||'').startsWith(year));
  const sum=typeof cbTaxSummary==='function'?cbTaxSummary(list,null,OWNERS,year):null;
  const ctx={rate:sum?sum.foreignRate:0, deduction:sum?sum.foreignDeduction:0, excess:sum?sum.buckets.filter(b=>!b.isLegacy).map(b=>[b.label,b.genFgn-sum.foreignDeduction]):[],
    depLimit:_taxRuleValue('dependent.basicDeductionIncomeLimitKrw',null,year), dependents:typeof CB_TAX_DEPENDENT_OWNERS!=='undefined'?CB_TAX_DEPENDENT_OWNERS:[]};
  const label={shelter:'ISA·연금 안 — 지금 세금 없음','kr-exempt':'국내 주식 — 비과세',foreign:'해외 주식 — 양도세 대상',unknown:'세금 판단 안 함'};
  // 자산군 = 실제 투자 국가 몫(finClsRows) — 섞인 ETF 는 그 나라 몫만큼만 판다. 세금 종류는 상장된 곳(finSellKind).
  const rows=finClsRows(ownerF).filter(r=>r.cls!=='cash').map(r=>({i:r.i,val:r.val,gain:r.i.costUnknown?0:assetGainKRW(r.i)*(r.frac==null?1:r.frac),cls:r.cls}));
  const blocks=reduce.map(x=>{
    const plan=finTaxAwareSellPlan(rows.filter(r=>r.cls===x.key), -x.diff, ctx);
    return `<details class="fin-tsell-block" data-tsell="${cbEsc(x.key)}"${_finTsellOpen.has(x.key)?' open':''} ontoggle="finTsellToggle(this)"><summary class="fin-tsell-title"><i style="background:${x.color}"></i><b>${cbEsc(x.label)}</b> ${cbDisp(-x.diff)} 줄이기 <em class="fin-tsell-count">${plan.rows.length}종목</em><span>예상 세금 <b class="${plan.tax>0?'is-tax':plan.tax<0?'is-save':''}">${plan.tax<0?'−'+cbDisp(-plan.tax)+' (줄어듦)':cbDisp(plan.tax)}</b>${plan.unknown?` · 판단 안 함 ${plan.unknown}종목`:''}</span><span class="fin-tsell-caret" aria-hidden="true"></span></summary>
      <div class="fin-tsell-head" aria-hidden="true"><span></span><span>소유주</span><span>종목</span><span class="r">매도</span><span class="r">실현 손익</span><span class="r">예상 세금</span></div>
      <ol class="fin-tsell-list">${plan.rows.map((r,k)=>`<li><span class="fin-tsell-n">${k+1}</span>${cbOwnerTag(r.i.owner)}<span class="fin-tsell-name" title="${cbEsc(r.i.name||r.i.tkr)}">${cbEsc(r.i.name||r.i.tkr)}<small>${cbEsc(r.i.acc||'일반')} · ${label[r.kind]}</small></span>
        <span class="cb-num">${cbDisp(r.sell)}</span>
        <span class="cb-num fin-tsell-gain" style="${cbGainStyle(r.realized)}">${r.realized>0?'+':r.realized<0?'−':''}${cbDisp(Math.abs(r.realized))}</span>
        <span class="cb-num fin-tsell-tax">${r.kind==='unknown'?'—':r.tax>0?`<b class="is-tax">${cbDisp(r.tax)}</b>`:r.tax<0?`<b class="is-save">−${cbDisp(-r.tax)}</b><small>올해 이익과 상계</small>`:r.used>0?`0 <small${r.dep?' class="is-warn" data-tip="부양가족은 해외 실현이익이 소득 기준을 넘으면 본인 연말정산에서 부양가족 공제를 못 받을 수 있습니다(세금 화면 오른쪽 카드와 같은 기준)."':''}>공제 ${cbDisp(r.used)} 사용${r.dep?' · 부양가족 기준 넘음':''}</small>`:'0'}</span></li>`).join('')}</ol>
      ${plan.left>=1?`<p class="fin-tsell-left">팔 수 있는 종목을 다 써도 ${cbDisp(plan.left)} 모자랍니다.</p>`:''}</details>`;
  }).join('');
  return `<div class="cb-panel fin-section fin-tsell"><div class="fin-section-head"><span><span data-tip="범위 밖으로 커진 자산군을 줄일 때 그해 세금이 적은 종목부터 고른 참고 순서입니다. 세율·공제와 올해 실현한 해외 손익은 세금 화면 기준입니다.">줄일 때 세금이 적은 순서</span> <span style="color:var(--dim);font-weight:500">· ${ownerF?cbEsc(ownerF):'가구 전체'}</span></span><small>매도 금액 · 실현될 손익 · 예상 세금(해외 양도세)</small></div>
    ${blocks}
    <small class="fin-disclaimer">지금 평가액 기준 참고값입니다. ISA·연금은 만기·인출 때 정산되는 세금이 따로 있고, 국내 상장 해외 ETF·가상화폐·금은 규칙값이 없어 세금을 계산하지 않았습니다. 거래비용·증권거래세는 빠져 있습니다.</small></div>`;
}
function cbRenderPlan(){
  finEnsureState();const rebalance=document.getElementById('view-rebal2')?.classList.contains('active');
  const el=document.getElementById(rebalance?'cb-rebal2':'cb-plan2');if(!el)return;
  // 목표 화면은 가구 공통이라 소유주 탭이 없다(2026-12-08 사용자 결정) — 소유주는 리밸런싱에서만 고른다.
  const ownerF=rebalance?finOwnerF(_finPlanOwner):null;
  const scope=ownerF?cbEsc(ownerF):'가구 전체';
  const ta=finTargetAnalysis(ownerF),accounts=finAccountDiagnostics(ownerF);
  cbSetHead(rebalance?'목표 비중 대비 · 허용 편차 안은 그대로':'가구 공통 · 수익률 0% 가정',
    rebalance?cbOwnerBtns(_finPlanOwner,'finPlanOwner'):'');
  const geIdx=_finGoalEdit!=null?finGoalFind(_finGoalEdit):-1;
  const ge=geIdx>=0?goalData[geIdx]:null;
  const showGoalForm=!!ge||_finGoalFormOpen||!(goalData||[]).length;
  // 목표 비중 입력은 모바일에서 저장 버튼이 숨겨지므로 readonly 로 내려 오해를 줄인다.
  const ro=(typeof isMobileLayout==='function'&&isMobileLayout())?' readonly':'';
  const goalRows=rebalance?[]:finGoalRows();
  // 목표가 없으면 시간 길 대신 빈 화면 한 벌(목표가 없을 때는 입력 폼이 처음부터 펴져 있다)
  const goalEmpty='<div class="cb-panel">'+cbEmptyHtml('아직 목표가 없습니다','목표를 추가하면 지금 자산과 자동으로 연결해 진행률과 달성 속도를 보여 드립니다.',showGoalForm?[]:[{label:'＋ 첫 목표 추가하기',onclick:'finGoalOpenForm()'}])+'</div>';
  const acctTree=finAccountTree(accounts);
  el.innerHTML=rebalance?`${finMobileNote('목표 비중')}    <div class="cb-panel fin-section"><div class="fin-section-head"><span>목표 비중과 리밸런싱 <span style="color:var(--dim);font-weight:500">· ${scope}</span></span><small>투자자산 ${cbDisp(ta.total)} · 월 DCA ${cbDisp(ta.monthlyDca)}${ownerF?' · 목표 비중값은 가구 공통':''}</small></div><div class="fin-target-inputs${finTargetRowCls()}">${ta.result.map(x=>`<label class="fin-target-field${finTargetBadCls(x.key)}"><span><i style="background:${x.color}"></i>${cbEsc(x.label)}</span><input id="fin-target-${x.key}" type="text" inputmode="decimal" data-no-comma="1" value="${cbEsc(finTargetDraftVal(x.key,x.targetPct))}" oninput="finTargetInput()" onchange="finTargetFlush()"${ro}><em>%</em></label>`).join('')}<label class="threshold${finTargetBadCls('threshold')}"><span>허용 편차</span><input id="fin-target-threshold" type="text" inputmode="decimal" data-no-comma="1" value="${cbEsc(finTargetDraftVal('threshold',ta.threshold))}" oninput="finTargetInput()" onchange="finTargetFlush()"${ro}><em>%p</em></label>${finTargetStatusHtml()}</div><div class="fin-rebal-comparison"><div class="fin-rebal-main">${finRebalBulletHtml(ta)}${finNewMoneyBarHtml(ta)}<div class="fin-rebal-table"><div class="head"><span>자산군</span><span>현재</span><span>목표</span><span>편차</span><span>필요 조정액</span><span>새 돈 배분</span></div>${ta.result.map(x=>{const out=Math.abs(x.drift)>ta.threshold;return `<div class="${out?'warn':''}"><span><i style="background:${x.color}"></i>${cbEsc(x.label)}${out?'<em class="fin-rebal-out">범위 밖</em>':''}</span><span>${x.currentPct.toFixed(1)}%</span><span>${x.targetPct.toFixed(1)}%</span><span>${x.drift>=0?'+':'−'}${Math.abs(x.drift).toFixed(1)}%p</span><span>${Math.abs(x.diff)<1?'—':cbDisp(Math.abs(x.diff))+(x.diff>0?' 늘리기':' 줄이기')}</span><span id="fin-nm-${x.key}">—</span></div>`;}).join('')}</div><small class="fin-disclaimer">조정액은 현재 평가액 기준의 단순 계산이며 매도·세금·거래비용을 반영하지 않습니다. 새 돈 배분은 팔지 않고 위에 적은 새 돈을 목표보다 모자란 자산군에 나눈 결과입니다(예전 투자 시뮬레이터의 '부족한 비중 우선' 계산 그대로 · 가격·환율 고정, 수익률 0% · 저장하지 않음).${ta.note?`<br>${ta.note}.`:''}</small></div>${finPortfolioReferences()}</div></div>
    ${finTaxAwareSellHtml(ta,ownerF)}
    <div class="cb-panel fin-section"><div class="fin-section-head"><span>계좌 배치 진단 <span style="color:var(--dim);font-weight:500">· ${scope}</span></span><small>현재 규칙 버전 기준 · ISA 표시는 연간 현금흐름 참고 · 실행 전 증권사·세무 확인 필요</small></div>${finAccountTreeHtml(acctTree,accounts.reduce((sum,x)=>sum+x.value,0))}</div>`:`
    ${goalRows.length?finGoalHeroHtml(goalRows,showGoalForm):goalEmpty}${finGoalContext(ownerF)}${goalRows.length?finGoalMcHtml(goalRows):''}
    ${finRetireHtml()}
    ${finMobileNote('목표·목표 비중')}
    ${showGoalForm?`<div class="cb-panel fin-section" id="fin-goal-form"><div class="fin-section-head"><span>${ge?'목표 수정':'새 목표 추가'}</span><small>전체 순자산·투자자산·자산군과 연결 가능</small></div><div class="fin-form-grid">
      <label>목표명<input id="fin-goal-name" value="${cbEsc(ge?.name||'')}" placeholder="예: 자녀 교육자금"></label><label>목표 금액(원)<input id="fin-goal-target" type="text" inputmode="numeric" placeholder="0" value="${Number(ge?.targetAmount)>0?Math.round(Number(ge.targetAmount)).toLocaleString():''}"></label><label class="fin-goal-date-field">목표일<span class="fin-goal-date-row"><input id="fin-goal-date" type="date" value="${cbEsc(ge?.targetDate||'')}"${ge&&!ge.targetDate?' disabled':''}><span class="fin-goal-nodate"><input id="fin-goal-nodate" type="checkbox" onchange="finGoalNoDateToggle()"${ge&&!ge.targetDate?' checked':''}>기한 미정</span></span></label>
      <label>현재 금액 연결<select id="fin-goal-link" onchange="finGoalLinkChange()"><option value="investment" ${ge?.linkClass==='investment'?'selected':''}>가족 투자자산</option><option value="net" ${ge?.linkClass==='net'?'selected':''}>전체 순자산</option>${Object.keys(FIN_DEFAULT_TARGET).map(k=>`<option value="${k}" ${ge?.linkClass===k?'selected':''}>${cbEsc(CB_CLS[k].label)}</option>`).join('')}<option value="manual" ${ge?.linkClass==='manual'?'selected':''}>직접 입력</option></select></label>
      <label id="fin-goal-current-wrap" style="display:${ge?.linkClass==='manual'?'flex':'none'}">현재 금액(원)<input id="fin-goal-current" type="text" inputmode="numeric" placeholder="0" value="${Number(ge?.currentAmount)>0?Math.round(Number(ge.currentAmount)).toLocaleString():''}"></label>
    <div class="fin-form-actions"><button class="primary" onclick="finGoalSubmit()">${ge?'수정 저장':'목표 추가'}</button><button onclick="finGoalCancel()">${ge?'취소':'닫기'}</button></div></div></div>`:''}
`;  if(rebalance) finNewMoneyUpdate();
  else if(_finRetOpen&&typeof retUpdate==='function') retUpdate();
}
// 새 돈으로만 맞추기(2026-12-05 사용자 결정 — 투자 시뮬레이터의 '추가 투자 배분'을 리밸런싱 안으로 합쳤다).
// 계산은 simCalculate(…,'gap') 그대로: 팔지 않고 월 ○만원 × ○개월의 새 돈을 목표보다 모자란 자산군에 나눈다. 값은 메모리에만.
let _finNewMoney=null;
function finNewMoneyBarHtml(ta){
  if(!_finNewMoney) _finNewMoney={monthly:ta.monthlyDca>0?Math.min(10000,Math.round(ta.monthlyDca/1000)/10):100,months:12};
  const s=_finNewMoney;
  return `<div class="fin-newmoney"><span class="fin-newmoney-lab">새 돈으로만 맞추면</span>
    <label for="fin-nm-monthly">월 <input id="fin-nm-monthly" type="text" inputmode="decimal" value="${simAmtText(s.monthly)}" oninput="finNewMoneyInput('monthly',this.value)"> 만원</label>
    <label for="fin-nm-months">× <input id="fin-nm-months" type="number" data-no-comma="1" min="1" max="120" step="1" value="${s.months}" oninput="finNewMoneyInput('months',this.value)"> 개월</label>
    <span class="fin-newmoney-gap" id="fin-nm-gap" role="status"></span></div>`;
}
function finNewMoneyInput(key,value){ if(!_finNewMoney) return; _finNewMoney[key]=key==='months'?Math.round(Number(value)):simValue(value); finNewMoneyUpdate(); }
function finNewMoneyUpdate(){
  const gap=document.getElementById('fin-nm-gap'); if(!gap||!_finNewMoney) return;
  const ta=finTargetAnalysis(finOwnerF(_finPlanOwner)), cur={}, w={};
  ta.result.forEach(x=>{cur[x.key]=Math.max(0,Math.round(x.currentValue)); w[x.key]=Number(x.targetPct);});
  const r=simCalculate(cur,w,(Number(_finNewMoney.monthly)||0)*10000,_finNewMoney.months,'gap');
  ta.result.forEach(x=>{ const cell=document.getElementById('fin-nm-'+x.key); if(!cell) return; const row=r.error?null:r.rows.find(y=>y.key===x.key); cell.innerHTML=row&&row.buy>0?`<b>${cbDisp(row.buy)}</b>`:'—'; });
  gap.innerHTML=r.error?`<span class="sim-error">${cbEsc(r.error)}</span>`:`합계 ${cbDisp(r.budget)} · 목표와의 차이 <b>${r.beforeGap==null?'—':r.beforeGap.toFixed(1)+'%p'}</b> → <b>${r.afterGap==null?'—':r.afterGap.toFixed(1)+'%p'}</b>`;
}
// 은퇴 자금 예상(2026-12-05 사용자 결정 — 투자 시뮬레이터에서 목표 화면 아래로 옮겼다). 계산·입력은 simulator.js 의 retHtml·retUpdate 그대로, 기본 접힘.
let _finRetOpen=false;
function finRetireHtml(){
  if(typeof retHtml!=='function') return '';
  return `<details class="cb-panel fin-retire"${_finRetOpen?' open':''} ontoggle="_finRetOpen=this.open;if(this.open)retUpdate()"><summary><span class="cb-panel-title">은퇴 자금 예상</span><small>저장하지 않는 가상 계산 · 오늘 돈의 가치</small></summary>${retHtml()}</details>`;
}

function finDataStatusRows(){
  finEnsureState();
  const stale=(pfolioData||[]).filter(i=>i&&i._priceStale).length;
  const defaults={
    assets:{label:'투자자산 원장',source:'Vercel KV'},
    ext:{label:'재무계획·현금흐름',source:'Vercel KV'},
    prices:{label:'시장 시세',source:'국내 네이버 직전 종가 · 해외 Yahoo · 코인 업비트'},
    dividends:{label:'배당 데이터',source:'KRX · Yahoo · 네이버 증권'},
    rates:{label:'환율·금 시세',source:'네이버(하나은행 고시) · KRX 금시장'},
    benchmark:{label:'성과 벤치마크',source:'시장 지수 데이터'}
  };
  return Object.entries(defaults).map(([key,meta])=>{
    const explicit=window._dataFreshness[key];
    const has=explicit&&typeof explicit==='object';
    const row={key,...meta,ok:false,detail:'아직 확인하지 않음',...(has?explicit:{})};
    // 출처 이름은 지금 코드의 정의를 쓴다 — KV 에 남은 예전 기록의 출처(예: 'Yahoo Finance · COMEX')가 따라오지 않게.
    row.source=meta.source;
    // 과거 성공 기록이 남아 있어도 현재 시세가 누락된 자산이 있으면 정상으로 표시하지 않는다.
    // 조회 기록이 없더라도 시세가 빈 자산이 실재하면 '확인 전'이 아니라 '확인 필요'다.
    const staleKnown=key==='prices'&&stale>0;
    if(staleKnown){row.ok=false;row.detail=`${stale}개 최신 시세 확인 필요`;}
    // 아직 한 번도 확인하지 않은 것과 확인해서 실패한 것은 다르다.
    // 부팅 직후 전자를 '오류'로 표시하면 실제 오류가 묻힌다.
    row.state=row.ok?'ok':((has||staleKnown)?'warn':'pending');
    row.sameSession=has&&explicit.session===FIN_SESSION_ID;
    return row;
  });
}
// ── 내보내기(CSV) ─────────────────────────────────────────────
// 지금 메모리에 있는 기록을 표 파일로 내려받는다(백업·엑셀 확인용). 서버로 보내지 않고 원장도 바꾸지 않는다.
// 평가액·손익은 화면과 같은 cbRow 값이고 새로 계산하지 않는다.
function finCsvCell(value){
  let text=String(value==null?'':value);
  // 엑셀이 수식으로 실행하지 않도록 =,+,-,@ 로 시작하는 '글자' 칸은 작은따옴표를 앞에 붙인다(숫자 칸은 그대로).
  if(typeof value!=='number'&&/^[=+\-@\t\r]/.test(text)) text="'"+text;
  return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;
}
function finCsv(header,rows){
  // 맨 앞 BOM 이 없으면 엑셀이 한글을 깨뜨린다.
  return '\ufeff'+[header,...rows].map(r=>r.map(finCsvCell).join(',')).join('\r\n')+'\r\n';
}
function finExportSets(){
  const num=v=>{ const n=Number(v); return Number.isFinite(n)?n:''; };
  const krw=v=>{ const n=Number(v); return Number.isFinite(n)?Math.round(n):''; };
  const list=v=>Array.isArray(v)?v:[];
  const gift=list(window._giftActual&&window._giftActual.records);
  return {
    holdings:{label:'보유 종목',header:['소유주','자산군','증권사','계좌','종목명','티커','수량','단위','통화','평균단가','현재가','평가액(원)','매입금액(원)','평가손익(원)','시세 상태'],
      rows:()=>finRows(null).map(r=>[r.i.owner,r.i.grp,r.i.broker,r.i.acc,r.name,r.i.tkr,num(r.i.qty),r.i.unit,r.i.cur,r.i.costUnknown?'':num(cbAvgNative(r.i)),num(r.i.curP),krw(r.val),r.i.costUnknown?'':krw(r.cost),(r.i.grp==='현금'||r.i.costUnknown)?'':krw(r.gain),r.i._priceStale?'미조회':'정상'])},
    cashflow:{label:'현금 흐름 기록',header:['날짜','구분','분류','내용','금액(원)','소유주'],
      rows:()=>list(typeof cfData!=='undefined'?cfData:[]).map(x=>[x.date,x.type,x.cat,x.desc,krw(x.amt),x.owner])},
    realized:{label:'실현손익 기록',header:['월','구분','계좌','소유주','실현손익(원)','메모','규칙 버전'],
      rows:()=>list(typeof monthlyPLData!=='undefined'?monthlyPLData:[]).map(x=>[x.month,x.category==='domestic'?'국내':'해외',x.account,x.owner,krw(x.amt),x.memo,x.ruleSetId])},
    networth:{label:'투자자산 일별 기록',header:['날짜','투자자산(원)',...OWNERS.map(o=>o+'(원)')],
      rows:()=>list(window._netWorthHistory).map(e=>[e.date,krw(finSnapshotInvestment(e)),...OWNERS.map(o=>krw(finSnapshotOwnerInvestment(e,o)))])},
    gifts:{label:'증여 기록장',header:['증여일','구분','금액(원)','메모'],
      rows:()=>gift.map(x=>[x.date,x.kind==='spouse'?'부부 증여':'자녀 증여',krw(x.amt),x.memo])},
    taxFiling:{label:'양도세 확인표',header:['연도','소유주','항목','월','계좌','메모','금액(원)','비고'],
      rows:()=>finTaxFilingRows(list(typeof monthlyPLData!=='undefined'?monthlyPLData:[])),
      count:rows=>rows.filter(r=>r[2]==='해외 매도').length},
  };
}
// 양도세 확인표(2026-11-25 시안) — 해외 주식 양도소득 신고(다음 해 5월) 때 증권사 '신고용 자료'와 대조할 표.
// 대상은 일반 계좌의 해외 매도 기록뿐이다(국내 상장 주식 소액주주·ISA·연금은 양도소득세 신고 대상이 아니다).
// 합계·공제·과세표준·세액은 세금 화면과 같은 cbTaxSummary 한 곳에서 온다 — 여기서 세율·공제를 다시 적지 않는다.
// 앱 기록은 월 단위 실현손익이라 거래별 양도가액·취득가액이 없다. 그래서 신고서 자체가 아니라 대조용이다.
function finTaxFilingRows(pl){
  if(typeof cbTaxSummary!=='function'||typeof cbTaxAcctOf!=='function') return [];
  const krw=v=>{ const n=Number(v); return Number.isFinite(n)?Math.round(n):''; };
  const target=pl.filter(x=>x&&/^\d{4}-\d{2}/.test(String(x.month||''))&&x.category!=='domestic'&&cbTaxAcctOf(x)==='일반');
  const years=[...new Set(target.map(x=>String(x.month).slice(0,4)))].sort().reverse();
  const deps=typeof CB_TAX_DEPENDENT_OWNERS!=='undefined'?CB_TAX_DEPENDENT_OWNERS:[];
  const out=[];
  years.forEach(y=>{
    const yr=target.filter(x=>String(x.month).startsWith(y));
    const owners=[...new Set(yr.map(x=>x.owner||'소유주 미지정'))].sort((a,b)=>(OWNERS.indexOf(a)+99)%99-(OWNERS.indexOf(b)+99)%99);
    const sum=cbTaxSummary(yr,null,[],y+'-12');
    owners.forEach(o=>{
      yr.filter(x=>(x.owner||'소유주 미지정')===o).sort((a,b)=>String(a.month).localeCompare(String(b.month)))
        .forEach(x=>out.push([y,o,'해외 매도',x.month,x.account||'일반',x.memo||'',krw(x.amt),'']));
      const b=sum.buckets.find(r=>r.label===o)||{genFgn:0,genBase:0,genDue:0};
      const dep=deps.includes(o);
      const depLimit=dep&&typeof _taxRuleValue==='function'?_taxRuleValue('dependent.basicDeductionIncomeLimitKrw',null,y+'-12'):null;
      out.push([y,o,'해외 실현손익 합계','','','',krw(b.genFgn),'']);
      out.push([y,o,'기본공제(1인)','','','',krw(sum.foreignDeduction),'사람마다 따로 적용']);
      out.push([y,o,'과세표준','','','',krw(b.genBase),'합계 − 기본공제, 0 미만은 0']);
      out.push([y,o,'예상 세액(지방세 포함)','','','',krw(b.genDue),`세율 ${(sum.foreignRate*100).toFixed(0)}% · 앱 기록 기준 추정`]);
      if(dep&&depLimit) out.push([y,o,'부양가족 소득금액 확인','','','',krw(Math.max(0,b.genFgn)),`기준 ${Math.round(depLimit).toLocaleString()}원 — 넘으면 본인 연말정산 부양가족 공제에서 빠질 수 있음`]);
    });
  });
  return out;
}
function finExport(key){
  const set=finExportSets()[key], msg=document.getElementById('fin-export-msg');
  const say=text=>{ if(msg){ msg.textContent=text; msg.hidden=false; } };
  if(!set) return;
  // 금액을 가린 채 화면을 공유하는 중일 수 있다 — 그 상태에서 금액이 담긴 파일을 내려받지 않는다.
  if(typeof _amountPrivacyEnabled!=='undefined'&&_amountPrivacyEnabled) return say('금액 가리기를 켠 동안에는 내보낼 수 없습니다. 금액 보이기로 바꾼 뒤 다시 눌러 주세요.');
  const rows=set.rows();
  if(!rows.length) return say(`${set.label}: 내보낼 기록이 없습니다.`);
  const name=`asset-dashboard-${key}-${finLocalDateKey(new Date())}.csv`;
  try{
    const url=URL.createObjectURL(new Blob([finCsv(set.header,rows)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a'); a.href=url; a.download=name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    say(`${set.label} ${set.count?set.count(rows):rows.length}건을 ${name} 파일로 내려받았습니다.`);
  }catch(e){ console.error('[export]',e); say('파일을 만들지 못했습니다. 다른 브라우저에서 다시 시도해 주세요.'); }
}
function finExportPanelHtml(){
  const sets=finExportSets();
  return `<div class="cb-panel fin-section fin-export"><div class="fin-section-head"><span>내보내기(CSV)</span><small>엑셀에서 열 수 있는 표 파일 · 지금 화면에 불러온 기록 그대로</small></div>
    <div class="fin-export-buttons">${Object.entries(sets).map(([key,set])=>{ let n=0; try{ const rows=set.rows(); n=set.count?set.count(rows):rows.length; }catch(e){ n=0; }
      return `<button type="button" class="cb-btn" onclick="finExport('${key}')"${n?'':' disabled'}>${set.label} <span>${n}건</span></button>`; }).join('')}</div>
    <p id="fin-export-msg" class="fin-export-msg" role="status" hidden></p>
    <p class="fin-export-note">파일에는 금액과 계좌 정보가 그대로 담깁니다. 다른 사람과 공유하거나 공용 기기에 남기지 않도록 주의해 주세요. 내보내기는 기록을 바꾸지 않으며, 이 파일을 다시 불러오는 기능은 없습니다.<br><b>양도세 확인표</b>는 일반 계좌의 해외 매도 기록을 세금 화면과 같은 계산(합계·기본공제·과세표준·예상 세액)으로 묶은 대조용 표입니다. 신고는 증권사가 주는 '양도소득세 신고용 자료'를 기준으로 하세요.</p></div>`;
}
function cbRenderDataStatus(){
  const el=document.getElementById('cb-data2');if(!el)return;
  const rows=finDataStatusRows();
  const ok=rows.filter(x=>x.state==='ok').length;
  const warn=rows.filter(x=>x.state==='warn').length;
  const pending=rows.filter(x=>x.state==='pending').length;
  const STATE={ok:{cls:'ok',label:'정상'},warn:{cls:'warn',label:'확인 필요'},pending:{cls:'pending',label:'확인 전'}};
  cbSetHead('출처 · 최근 확인 시각 · 오류·지연');
  const heroNote=warn?`${warn}건은 확인이 필요합니다.`:(pending?`${pending}건은 아직 확인하지 않았습니다.`:'모든 데이터가 최근 요청에 성공했습니다.');
  el.innerHTML=`<div class="fin-data-hero cb-panel"><div><small>데이터 신뢰 점검</small><strong>${ok}/${rows.length} 정상</strong><span>${cbEsc(heroNote)} 값이 비어 있거나 오래된 경우 먼저 이 화면에서 상태를 확인하세요.</span></div><button onclick="manualRefresh('all')">전체 데이터 새로고침</button></div><div class="fin-data-grid">${rows.map(x=>{
    const st=STATE[x.state]||STATE.pending;
    const when=x.state==='pending'
      ? '이번 접속에서 아직 확인하지 않음'
      : `최근 확인 · ${finFreshAge(x.updatedAt)}${x.sameSession?'':' <span data-tip="다른 기기나 이전 접속에서 확인한 기록입니다. 지금 값이 최신인지 보장하지 않습니다.">· 다른 접속 기록</span>'}`;
    const metaTip=`출처 · ${x.source||'내부 데이터'} · ${x.state==='pending'?'이번 접속에서 아직 확인하지 않음':`최근 확인 · ${finFreshAge(x.updatedAt)}${x.sameSession?'':' · 다른 접속 기록'}`}`;
    return `<div class="cb-panel fin-data-card ${st.cls}"><div class="fin-data-card-main"><div class="fin-data-card-head"><span class="fin-status-dot"></span><b>${cbEsc(x.label)}</b><em>${st.label}</em></div><strong class="cb-tip-block" data-overflow-tip="${cbEsc(x.detail||'상태 정보 없음')}" data-overflow-watch>${cbEsc(x.detail||'상태 정보 없음')}</strong><small class="fin-data-card-meta cb-tip-block" data-overflow-tip="${cbEsc(metaTip)}"><span data-overflow-watch>출처 · ${cbEsc(x.source||'내부 데이터')}</span><i aria-hidden="true">·</i><span data-overflow-watch>${when}</span></small></div><button onclick="manualRefresh('${x.key}')">다시 확인</button></div>`;
  }).join('')}</div><div class="fin-data-support-grid"><div class="cb-panel fin-section fin-price-help"><div class="fin-section-head"><span>시장 시세 확인 방법</span><div class="fin-price-actions"><button class="cb-btn" onclick="manualRefresh('prices')">시장 시세 재조회</button><button class="cb-btn" onclick="switchView('holdings')">보유 종목 확인</button></div></div><div class="fin-price-steps"><span><b>1. 재조회</b>미확인 종목이 사라지는지 확인</span><span><b>2. 종목 정보</b>티커·거래소·통화 대조</span><span><b>3. 증권사 비교</b>현재가 또는 전일 종가 확인</span></div><div class="fin-price-bottom"><div class="fin-price-issues">${(pfolioData||[]).filter(i=>i&&i._priceStale).map(i=>`<div><b>${cbEsc(i.name||i.tkr)}</b><span>${cbEsc(i.tkr)} · ${cbEsc(i.owner)} · ${cbEsc(i.cur||'통화 미확인')}</span><small>최신 조회 미확인 · 화면 가격은 이전 값일 수 있습니다.</small></div>`).join('')||'<p>현재 미확인 종목 없음 · 상태가 계속 ‘확인 필요’이면 재조회하세요.</p>'}</div><p class="fin-price-note">한국은 6자리 코드, 일본은 거래소 코드가 필요합니다. ‘정상’은 조회 성공이며 실시간 체결가를 보장하지 않습니다.</p></div></div><div class="cb-panel fin-section"><div class="fin-section-head"><span>상태 해석</span><small>투자 판단 전에 데이터 시점을 확인하세요.</small></div><div class="fin-guidance"><p><b>정상</b> · 마지막 요청이 성공했습니다.</p><p><b>확인 필요</b> · 요청이 실패했거나 시세가 빠진 자산이 있습니다.</p><p><b>확인 전</b> · 아직 조회하지 않았습니다(오류 아님).</p><p>확인 시각은 기기끼리 공유됩니다.<br><b>다른 접속 기록</b> 표시는 다시 확인하세요.</p><p>외부 시세는 늦을 수 있습니다.<br>주문 전 증권사 시세를 확인하세요.</p></div></div></div>${finExportPanelHtml()}`;
}

