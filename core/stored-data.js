// core/stored-data.js — 저장값 정리 — 불러온 값의 형식 검사(_normalize*), 대출 상환 일정
// (2026-11-23 script.js 에서 그대로 옮겨 나눈 조각. 로드 순서는 index.html·scripts/tests/_source.mjs)
const CF_DEFAULT = [
  {date:'2026-03-27',type:'지출',cat:'식비',desc:'점심식사',amt:24500},
  {date:'2026-03-26',type:'지출',cat:'주거/통신',desc:'인터넷 요금',amt:38000},
  {date:'2026-03-25',type:'수입',cat:'급여',desc:'3월 정기 급여',amt:4500000},
  {date:'2026-03-24',type:'지출',cat:'교통/차량',desc:'주유',amt:70000},
  {date:'2026-02-15',type:'지출',cat:'식비',desc:'회식',amt:50000},
  {date:'2026-01-20',type:'지출',cat:'문화/생활',desc:'가족 나들이',amt:150000},
  {date:'2025-12-25',type:'지출',cat:'기타',desc:'크리스마스 선물',amt:200000},
  {date:'2025-11-15',type:'수입',cat:'기타',desc:'연말정산 환급금',amt:350000}
];
const _STORED_TEXT_LIMIT=160;
function _boundedStoredText(value,max=_STORED_TEXT_LIMIT){
  const text=String(value==null?'':value)
    .replace(/[\u0000-\u001f\u007f<>]/g,' ')
    .replace(/\s+/g,' ')
    .trim()
    .slice(0,Math.max(0,Number(max)||0));
  return /^(?:__proto__|prototype|constructor)$/i.test(text)?'':text;
}
function _safeStoredNumber(value,{min=-Number.MAX_SAFE_INTEGER,max=Number.MAX_SAFE_INTEGER,fallback=0}={}){
  const parsed=Number(value);
  if(!Number.isFinite(parsed))return fallback;
  return Math.min(max,Math.max(min,parsed));
}
function _safeStoredId(value){
  const parsed=Number(value);
  return Number.isSafeInteger(parsed)&&parsed>0?parsed:null;
}
function _isStoredDateKey(value,allowMonth=false){
  const text=String(value||'');
  const match=text.match(allowMonth?/^(\d{4})-(\d{2})$/:/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!match)return false;
  const year=Number(match[1]),month=Number(match[2]),day=allowMonth?1:Number(match[3]);
  const date=new Date(Date.UTC(year,month-1,day));
  return year>=1900&&year<=2200&&date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day;
}
function _normalizeStoredOwner(value,{allowAll=false}={}){
  const owner=_boundedStoredText(value,24);
  return OWNERS.includes(owner)||(allowAll&&owner==='전체')?owner:'미지정';
}
function _normalizeCfRows(rows){
  if(!Array.isArray(rows))return [];
  return rows.slice(0,10000).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const rawDate=String(item.date||'');
    const date=rawDate==='미정'?'미정':(_isStoredDateKey(rawDate)?rawDate:'미정');
    const row={
      date,
      type:item.type==='수입'?'수입':'지출',
      cat:_boundedStoredText(item.cat||'기타',48)||'기타',
      desc:_boundedStoredText(item.desc,240),
      amt:_safeStoredNumber(item.amt,{min:0,max:1_000_000_000_000}),
      owner:_normalizeStoredOwner(item.owner),
    };
    const atId=_safeStoredId(item.atId);
    if(atId!==null)row.atId=atId;
    if(item.isAuto===true)row.isAuto=true;
    const scheduleMonth=String(item.scheduleMonth||'');
    if(_isStoredDateKey(scheduleMonth,true))row.scheduleMonth=scheduleMonth;
    const cycleLabel=_boundedStoredText(item.cycleLabel,48);
    if(cycleLabel)row.cycleLabel=cycleLabel;
    const divKey=_boundedStoredText(item.divKey,220);
    if(divKey)row.divKey=divKey;
    if(item.dateStatus==='pending')row.dateStatus='pending';
    // 증여 연동(2026-11-18 4차): 기록장 수기 기록에서 만든 줄(giftRecId), 증여 연결 자동이체의 지난 달을 채운 줄(giftBackfill)
    const giftRecId=_boundedStoredText(item.giftRecId,60);
    if(giftRecId)row.giftRecId=giftRecId;
    if(item.giftBackfill===true)row.giftBackfill=true;
    // 부부 송금(2026-11-23): 아내 → 본인 송금 한 건이 만드는 줄(in·out)과 아내 지출 추정 줄(est). 같은 달 묶음 키는 xferMonth
    const xferMonth=String(item.xferMonth||'');
    if(/^\d{4}-\d{2}$/.test(xferMonth)&&['in','out','est'].includes(item.xferRole)){row.xferMonth=xferMonth;row.xferRole=item.xferRole;}
    // 거래내역 올리기(2026-11-30): 통장 파일에서 묶어 만든 줄 — 그 달과 묶은 거래 수
    const importMonth=String(item.importMonth||'');
    if(/^\d{4}-\d{2}$/.test(importMonth)){row.importMonth=importMonth;row.importN=_safeStoredNumber(item.importN,{min:1,max:100000,fallback:1});
      // 통장별 금액(2026-11-30 2차) — 이 달 요약의 '통장별로 맞춰 보기'가 쓴다. 예전에 올린 줄에는 없다.
      const ia=item.importAcct;
      if(ia&&typeof ia==='object'&&!Array.isArray(ia)){
        const acct={};
        // 열쇠: 예전 칸 이름(salary·spare·check) 또는 계좌 기호·이번만 쓰는 열쇠(영소문자·숫자 16자 이하, 2026-11-30 4차)
        Object.keys(ia).filter(k=>/^[a-z0-9]{1,16}$/.test(k)).slice(0,12).forEach(k=>{ const v=_safeStoredNumber(ia[k],{min:0,max:1_000_000_000_000}); if(v>0) acct[k]=v; });
        if(Object.keys(acct).length) row.importAcct=acct;
      }
    }
    return row;
  }).filter(Boolean);
}
// ── 대출 상환 일정(2026-11-18 4차) ──
// 고정비의 '대출납입금' 자동이체에 상환 조건(at.loan = {method, principal, rate, months, start})을 붙이면
// 매달 납입액을 이 일정에서 꺼낸다(_effectiveAutoTransferAmt 가 위임 — 금액의 단일 출처는 그대로 하나다).
// 월 이자 = 직전 잔액 × 연 금리 ÷ 12(원 단위 반올림). 은행의 일할 계산과 몇 원~몇 천 원 다를 수 있는 추정값이고,
// 금리가 바뀌면 바뀐 금리로 처음부터 다시 계산한다(변동금리의 과거 이력은 담지 않는다).
const LOAN_METHOD_LABEL={annuity:'원리금균등',principal:'원금균등',bullet:'만기일시'};
const _loanScheduleCache=new Map();
function _loanMonthIndex(loan,y,m){ const [sy,sm]=String(loan&&loan.start||'').split('-').map(Number); return (y-sy)*12+(m-sm); }
function _loanYm(start,i){ const [sy,sm]=String(start).split('-').map(Number); const t=sy*12+(sm-1)+i; return `${Math.floor(t/12)}-${String(t%12+1).padStart(2,'0')}`; }
function loanSchedule(loan){
  const P=Number(loan&&loan.principal), n=Math.round(Number(loan&&loan.months)), rate=Number(loan&&loan.rate);
  if(!loan||!(P>0)||!(n>=1)||n>600||!(rate>=0)||!/^\d{4}-\d{2}$/.test(String(loan.start||''))) return [];
  const method=LOAN_METHOD_LABEL[loan.method]?loan.method:'annuity';
  const key=[method,P,rate,n,loan.start].join('|');
  if(_loanScheduleCache.has(key)) return _loanScheduleCache.get(key);
  const r=rate/100/12;
  const fixed=Math.round(r>0?P*r/(1-Math.pow(1+r,-n)):P/n);   // 원리금균등: 매달 같은 납입액
  const even=Math.round(P/n);                                   // 원금균등: 매달 같은 원금
  const rows=[]; let bal=P;
  for(let i=0;i<n;i++){
    const interest=Math.round(bal*r), last=i===n-1;
    let principal=last?bal:(method==='annuity'?fixed-interest:(method==='principal'?even:0));
    principal=Math.max(0,Math.min(bal,principal));
    bal-=principal;
    rows.push({month:_loanYm(loan.start,i),payment:interest+principal,interest,principal,balance:bal});
  }
  if(_loanScheduleCache.size>200) _loanScheduleCache.clear();
  _loanScheduleCache.set(key,rows);
  return rows;
}
function loanPaymentFor(loan,y,m){ const i=_loanMonthIndex(loan,y,m); if(!(i>=0)) return 0; const row=loanSchedule(loan)[i]; return row?row.payment:0; }
// 그 달 기준 상태 — 납입 전(before)·상환 중(active, 그 달 납입 뒤 잔액·남은 횟수)·상환 끝(done)
function loanStatusFor(loan,y,m){
  const rows=loanSchedule(loan); if(!rows.length) return null;
  const i=_loanMonthIndex(loan,y,m), end=rows[rows.length-1].month;
  if(i<0) return {phase:'before',row:null,remaining:rows.length,balance:Number(loan.principal),end};
  if(i>=rows.length) return {phase:'done',row:null,remaining:0,balance:0,end};
  return {phase:'active',row:rows[i],remaining:rows.length-i-1,balance:rows[i].balance,end};
}
function _normalizeLoanTerms(loan){
  if(!loan||typeof loan!=='object'||Array.isArray(loan)) return null;
  const principal=_safeStoredNumber(loan.principal,{min:0,max:1_000_000_000_000});
  const rate=_safeStoredNumber(loan.rate,{min:0,max:30});
  const months=Math.round(_safeStoredNumber(loan.months,{min:0,max:600}));
  const start=_isStoredDateKey(loan.start,true)?String(loan.start):'';
  if(!(principal>0)||!(months>=1)||!start) return null;
  return {method:LOAN_METHOD_LABEL[loan.method]?loan.method:'annuity',principal,rate,months,start};
}
function _normalizeAutoTransfers(rows){
  if(!Array.isArray(rows))return [];
  const allowedCycles=new Set(['daily','weekly','monthly','month-end','month-start','quarterly','yearly']);
  return rows.slice(0,2000).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const id=_safeStoredId(item.id);
    if(id===null)return null;
    const cycle=allowedCycles.has(item.cycle)?item.cycle:'monthly';
    const row={
      id,
      owner:_normalizeStoredOwner(item.owner),
      type:item.type==='수입'?'수입':'지출',
      cat:_boundedStoredText(item.cat||'기타',48)||'기타',
      desc:_boundedStoredText(item.desc,240),
      amt:_safeStoredNumber(item.amt,{min:0,max:1_000_000_000_000}),
      cycle,
      dayOfMonth:Math.round(_safeStoredNumber(item.dayOfMonth,{min:1,max:31,fallback:1})),
      dayOfWeek:Math.round(_safeStoredNumber(item.dayOfWeek,{min:0,max:6,fallback:1})),
      isFixedCost:typeof item.isFixedCost==='boolean'?item.isFixedCost:undefined,
      businessDayRule:item.businessDayRule==='exact'?'exact':'next',
      lastApplied:_isStoredDateKey(item.lastApplied,true)?String(item.lastApplied):'',
      startMonth:_isStoredDateKey(item.startMonth,true)?String(item.startMonth):'',
      endMonth:_isStoredDateKey(item.endMonth,true)?String(item.endMonth):'',
      amountChanges:Array.isArray(item.amountChanges)?item.amountChanges.slice(0,240).map(change=>{
        if(!change||!_isStoredDateKey(change.from,true))return null;
        return {from:String(change.from),amt:_safeStoredNumber(change.amt,{min:0,max:1_000_000_000_000})};
      }).filter(Boolean):[],
      skipMonths:Array.isArray(item.skipMonths)?[...new Set(item.skipMonths.filter(month=>_isStoredDateKey(month,true)).map(String))].slice(0,240):[],
      // 증여 연결(2026-11-18 3차): 가족 계좌로 보내는 지출 자동이체를 증여로 집계한다. giftFrom(YYYY-MM)부터의 이체만 센다.
      giftKind:item.giftKind==='child'||item.giftKind==='spouse'?item.giftKind:'',
      giftFrom:_isStoredDateKey(item.giftFrom,true)?String(item.giftFrom).slice(0,7):'',
      // '증여 이체' 표식 — 가족 증여 화면의 연결 목록에 나타날 지출. 예전에 연결한 것(giftKind)은 표식이 있는 것으로 본다.
      isGift:item.type!=='수입'&&(item.isGift===true||item.giftKind==='child'||item.giftKind==='spouse'),
      // 대출 상환 조건(2026-11-18 4차) — 있으면 매달 금액을 상환 일정이 정한다
      loan:_normalizeLoanTerms(item.loan),
      // '카드로 결제'(2026-11-30 사용자 지적) — 카드값에 이미 들어 있는 고정비. 카드값 줄이 있는 달엔 따로 더하지 않는다.
      payCard:item.type!=='수입'&&item.payCard===true,
    };
    if(row.isFixedCost===undefined)delete row.isFixedCost;
    if(!row.giftKind){delete row.giftKind;delete row.giftFrom;}
    if(!row.isGift)delete row.isGift;
    if(!row.loan)delete row.loan;
    if(!row.payCard)delete row.payCard;
    return row;
  }).filter(Boolean);
}
function _normalizeMonthlyPLRows(rows){
  if(!Array.isArray(rows))return [];
  return rows.slice(0,5000).map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const id=_safeStoredId(item.id);
    if(id===null||!_isStoredDateKey(item.month,true))return null;
    const storedOwner=_boundedStoredText(item.owner,24);
    const normalizedOwner=OWNERS.includes(storedOwner)||(storedOwner==='전체')?storedOwner:'';
    const row={
      id,
      month:String(item.month),
      amt:_safeStoredNumber(item.amt,{min:-1_000_000_000_000,max:1_000_000_000_000}),
      memo:_boundedStoredText(item.memo,240),
      // 레거시 기록의 소유주 누락은 특정 납세자로 꾸미지 않고 별도 추정 버킷에 남긴다.
      owner:normalizedOwner,
      category:item.category==='domestic'?'domestic':'foreign',
      account:['일반','ISA','연금저축'].includes(item.account)?item.account:'일반',
    };
    const ruleSetId=_safeStoredToken(item.ruleSetId,'');
    if(ruleSetId)row.ruleSetId=ruleSetId;
    return row;
  }).filter(Boolean);
}
function _safeStoredToken(value,fallback=''){
  const token=String(value==null?'':value).trim();
  return /^[A-Za-z0-9._-]{1,80}$/.test(token)?token:fallback;
}
function _normalizeAssetHistoryRows(rows){
  if(!Array.isArray(rows))return [];
  return rows.slice(-240).map(item=>{
    if(!item||typeof item!=='object'||!_isStoredDateKey(item.date,true))return null;
    return {
      date:String(item.date),
      totalAssets:_safeStoredNumber(item.totalAssets,{min:0,max:1_000_000_000_000_000}),
      totalLiab:_safeStoredNumber(item.totalLiab,{min:0,max:1_000_000_000_000_000}),
      netAssets:_safeStoredNumber(item.netAssets,{min:-1_000_000_000_000_000,max:1_000_000_000_000_000}),
    };
  }).filter(Boolean);
}
function _normalizeGoalRows(rows){
  if(!Array.isArray(rows))return [];
  const links=new Set(['investment','net','crypto','us','kr','jp','gold','cash','manual']);
  return rows.slice(0,500).map((item,index)=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const name=_boundedStoredText(item.name,160);
    if(!name)return null;
    return {
      id:_safeStoredToken(item.id,`legacy-goal-${index}`),
      name,
      targetAmount:_safeStoredNumber(item.targetAmount,{min:0,max:1_000_000_000_000_000}),
      targetDate:_isStoredDateKey(item.targetDate)?String(item.targetDate):'',
      linkClass:links.has(item.linkClass)?item.linkClass:'investment',
      currentAmount:_safeStoredNumber(item.currentAmount,{min:0,max:1_000_000_000_000_000}),
    };
  }).filter(Boolean);
}
function _normalizeOwnerAmountMap(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(OWNERS.map(owner=>[
    owner,
    _safeStoredNumber(source[owner],{min:-1_000_000_000_000_000,max:1_000_000_000_000_000}),
  ]));
}
// 월간 결산 보관(reportArchive) — 매일 도는 배치(scripts/net_worth_snapshot.py)만 쓴다. 앱은 읽고, 저장할 때 받은 값을 그대로 다시 싣는다.
// 형식이 어긋난 달은 버린다(화면이 숫자를 지어내지 않도록). 숫자가 아닌 값은 0 이 아니라 그 항목째로 뺀다.
function _normalizeReportArchive(raw){
  const out={};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
  const num=v=>Number.isFinite(Number(v))?Number(v):null;
  const numMap=m=>{const o={};if(m&&typeof m==='object'&&!Array.isArray(m))Object.keys(m).slice(0,12).forEach(k=>{const n=num(m[k]);if(n!==null)o[_boundedStoredText(k,24)]=n;});return o;};
  Object.keys(raw).filter(ym=>/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)).sort().slice(-240).forEach(ym=>{
    const e=raw[ym];
    if(!e||typeof e!=='object'||!_isStoredDateKey(e.date)||String(e.date).slice(0,7)!==ym)return;
    const total=num(e.total); if(total===null)return;
    const row={ym,date:String(e.date),schemaV:1,total,byOwner:numMap(e.byOwner),cls:{},pl:{},goals:[]};
    // 자산군 기준(2026-12-08 실제 투자 국가) — 빼면 지난 결산이 상장된 곳 기준으로 읽혀 지금 ETF 구성으로 다시 나뉘고, 앱이 저장할 때 지워진다.
    if(e.clsBasis==='country')row.clsBasis='country';
    if(e.cls&&typeof e.cls==='object')Object.keys(e.cls).slice(0,8).forEach(k=>{row.cls[_boundedStoredText(k,24)]=numMap(e.cls[k]);});
    if(e.pl&&typeof e.pl==='object')Object.keys(e.pl).slice(0,8).forEach(k=>{const c=num(e.pl[k]?.cost),g=num(e.pl[k]?.gain);if(c!==null&&g!==null)row.pl[_boundedStoredText(k,24)]={cost:c,gain:g};});
    if(Array.isArray(e.holdings))row.holdings=_normalizeHoldingRows(e.holdings).map(h=>Object.assign({n:''},h));
    if(Array.isArray(e.goals))row.goals=e.goals.slice(0,50).map(g=>{
      if(!g||typeof g!=='object')return null;
      const now=num(g.now),target=num(g.target); if(now===null||target===null)return null;
      return {name:_boundedStoredText(g.name,80),now,target};
    }).filter(Boolean);
    out[ym]=row;
  });
  return out;
}
function _normalizeNetWorthRows(rows){
  if(!Array.isArray(rows))return [];
  const out=rows.slice(-1000).map(item=>{
    if(!item||typeof item!=='object'||!_isStoredDateKey(item.date))return null;
    const total=Number(item.total);
    if(!Number.isFinite(total))return null;
    const owns=key=>Object.prototype.hasOwnProperty.call(item,key);
    const row={
      date:String(item.date),
      total:_safeStoredNumber(total,{min:-1_000_000_000_000_000,max:1_000_000_000_000_000}),
    };
    const schemaV=Number(item.schemaV);
    if(owns('schemaV')&&Number.isInteger(schemaV)&&schemaV>=1&&schemaV<=100)row.schemaV=schemaV;
    if(owns('portfolio'))row.portfolio=_safeStoredNumber(item.portfolio,{min:0,max:1_000_000_000_000_000});
    if(owns('nonInvestmentAssets'))row.nonInvestmentAssets=_safeStoredNumber(item.nonInvestmentAssets,{min:0,max:1_000_000_000_000_000});
    if(owns('liabilities'))row.liabilities=_safeStoredNumber(item.liabilities,{min:0,max:1_000_000_000_000_000});
    if(owns('portfolioByOwner'))row.portfolioByOwner=_normalizeOwnerAmountMap(item.portfolioByOwner);
    if(owns('netByOwner'))row.netByOwner=_normalizeOwnerAmountMap(item.netByOwner);
    // 매입원가(2026-12-06) — 이틀의 차이 = 그날 넣거나 뺀 돈. 빠뜨리면 다음 저장 때 배치가 남긴 값까지 지워진다.
    if(owns('cost'))row.cost=_safeStoredNumber(item.cost,{min:0,max:1_000_000_000_000_000});
    if(owns('costByOwner'))row.costByOwner=_normalizeOwnerAmountMap(item.costByOwner);
    // 넣은 돈(2026-12-10) — 앞 기록(flowFrom)과 견준 그날 넣거나 뺀 돈. 뺀 날은 음수다. holdings 는 마지막 몇 건에만 있다.
    if(owns('flow')&&Number.isFinite(Number(item.flow))&&_isStoredDateKey(item.flowFrom)){
      row.flow=_safeStoredNumber(item.flow,{min:-1_000_000_000_000_000,max:1_000_000_000_000_000});
      row.flowFrom=String(item.flowFrom);
      if(owns('flowByOwner'))row.flowByOwner=_normalizeOwnerAmountMap(item.flowByOwner);
    }
    if(Array.isArray(item.holdings))row.holdings=_normalizeHoldingRows(item.holdings);
    return row;
  }).filter(Boolean);
  const keep=new Set(out.map(r=>r.date).sort().slice(-NW_HOLDINGS_KEEP));
  out.forEach(r=>{ if(r.holdings&&!keep.has(r.date)) delete r.holdings; });
  return out;
}
// 보유 줄(월말 보관·매일 기록의 holdings) — {o,b,a,t,n,g,q,c,v,x,u}. 숫자가 아닌 수량·원가·값은 그 줄째로 뺀다.
// x(원가 환율, 2026-12-10)는 있으면 싣는다 — 빼면 앱이 저장할 때 배치가 남긴 값이 지워진다.
function _normalizeHoldingRows(list){
  const num=v=>v!==null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
  return list.slice(0,400).map(h=>{
    if(!h||typeof h!=='object')return null;
    const q=num(h.q),c=num(h.c),v=num(h.v); if(q===null||c===null||v===null)return null;
    const row={o:_boundedStoredText(h.o,24),b:_boundedStoredText(h.b,60),a:_boundedStoredText(h.a,60),t:_boundedStoredText(h.t,40)};
    if(h.n!=null)row.n=_boundedStoredText(h.n,120);
    row.g=_boundedStoredText(h.g,12); row.q=q; row.c=c; row.v=v;
    const x=num(h.x); if(x!==null&&x>0)row.x=x;
    row.u=h.u===true;
    return row;
  }).filter(Boolean);
}
function _normalizeBalanceSheet(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const normalizeRows=(rows,kind)=>Array.isArray(rows)?rows.slice(0,1000).map((item,index)=>{
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const name=_boundedStoredText(item.name,160);
    if(!name)return null;
    return {
      id:_safeStoredToken(item.id,`legacy-${kind}-${index}`),
      owner:_normalizeStoredOwner(item.owner),
      category:_boundedStoredText(item.category||'기타',80)||'기타',
      name,
      amount:_safeStoredNumber(item.amount,{min:0,max:1_000_000_000_000_000}),
      note:_boundedStoredText(item.note,240),
    };
  }).filter(Boolean):[];
  return {
    assets:normalizeRows(source.assets,'asset'),
    liabilities:normalizeRows(source.liabilities,'liability'),
    cashTargetMonths:_safeStoredNumber(source.cashTargetMonths,{min:1,max:36,fallback:6}),
  };
}
function _normalizeTargetAlloc(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const source=value.groups&&typeof value.groups==='object'&&!Array.isArray(value.groups)?value.groups:{};
  const defaults={crypto:5,us:35,kr:25,jp:5,gold:10,cash:20};
  const groups={};
  Object.entries(defaults).forEach(([key,fallback])=>{
    groups[key]=_safeStoredNumber(source[key],{min:0,max:100,fallback});
  });
  return {groups,threshold:_safeStoredNumber(value.threshold,{min:1,max:20,fallback:5})};
}
// 연말 절세 체크(2026-11-23, 사용자 결정) — 소유주별 그해 연금저축·퇴직연금(IRP)·ISA 납입 합계(사람이 입력).
// {years:{'2026':{'본인':{pension,irp,isa}}}}. 알 수 없는 소유주·연도·음수는 버린다. 최근 10개 연도만 둔다.
function _normalizeTaxSaving(value){
  const src=value&&typeof value==='object'&&!Array.isArray(value)&&value.years&&typeof value.years==='object'&&!Array.isArray(value.years)?value.years:null;
  if(!src) return null;
  const owners=typeof OWNERS!=='undefined'?OWNERS:['본인','아내','자녀1','아버지'];
  const years={};
  Object.keys(src).filter(y=>/^\d{4}$/.test(y)).sort().slice(-10).forEach(y=>{
    const byOwner=src[y]; if(!byOwner||typeof byOwner!=='object'||Array.isArray(byOwner)) return;
    const out={};
    owners.forEach(o=>{
      const r=byOwner[o]; if(!r||typeof r!=='object'||Array.isArray(r)) return;
      const row={pension:_safeStoredNumber(r.pension,{min:0,max:10_000_000_000}),irp:_safeStoredNumber(r.irp,{min:0,max:10_000_000_000}),isa:_safeStoredNumber(r.isa,{min:0,max:10_000_000_000})};
      if(row.pension||row.irp||row.isa) out[o]=row;
    });
    if(Object.keys(out).length) years[y]=out;
  });
  return Object.keys(years).length?{years}:null;
}
// 내 매매 기록(2026-12-05, 사용자 결정 '매수·매도 내역과 연동') — 매수·매도 창이 저장할 때 한 줄씩 남긴다.
// [{id,date,side,owner,tkr,name,acc,qty,price,cur,grp,reason}] — 차트 공부의 '내 매매' 표시·복기 표가 읽는다. 최근 2000줄.
const TRADE_LOG_MAX=2000;
function _normalizeTradeLog(value){
  if(!Array.isArray(value)) return [];
  const owners=typeof OWNERS!=='undefined'?OWNERS:['본인','아내','자녀1','아버지'];
  const seen=new Set();
  return value.map(r=>{
    if(!r||typeof r!=='object'||Array.isArray(r)) return null;
    const date=String(r.date||''); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const side=r.side==='sell'?'sell':r.side==='buy'?'buy':''; if(!side) return null;
    const owner=owners.includes(r.owner)?r.owner:''; if(!owner) return null;
    const tkr=_boundedStoredText(r.tkr,24); if(!tkr) return null;
    const qty=_safeStoredNumber(r.qty,{min:0,max:1e12,fallback:0}); if(!(qty>0)) return null;
    const price=r.price==null||r.price===''?null:_safeStoredNumber(r.price,{min:0,max:1e12,fallback:NaN});
    const id=_boundedStoredText(r.id,40)||('t'+date.replace(/-/g,'')+'_'+tkr);
    if(seen.has(id)) return null; seen.add(id);
    return {id,date,side,owner,tkr,name:_boundedStoredText(r.name,80),acc:_boundedStoredText(r.acc,60),qty,
      price:Number.isFinite(price)?price:null,cur:_boundedStoredText(r.cur,6)||'KRW',grp:_boundedStoredText(r.grp,12),reason:_boundedStoredText(r.reason,200)};
  }).filter(Boolean).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0).slice(-TRADE_LOG_MAX);
}
// 지켜보는 종목(2026-12-05, 사용자 결정 '관심 종목') — [{t,name,at,memo}], 같은 티커는 하나, 최대 50개.
const WATCHLIST_MAX=50;
function _normalizeWatchlist(value){
  if(!Array.isArray(value)) return [];
  const seen=new Set(), out=[];
  value.forEach(r=>{
    if(!r||typeof r!=='object'||Array.isArray(r)) return;
    const t=_boundedStoredText(r.t,40).toUpperCase(); if(!t||!/^[0-9A-Z.^=\-\/]+$/.test(t)||seen.has(t)) return;
    seen.add(t);
    const at=/^\d{4}-\d{2}-\d{2}$/.test(String(r.at||''))?String(r.at):'';
    out.push({t,name:_boundedStoredText(r.name,80),at,memo:_boundedStoredText(r.memo,80)});
  });
  return out.slice(0,WATCHLIST_MAX);
}
// 매크로 비중 제안(2026-12-10 사용자 결정, pages/macro-tilt.js) — {base:{범위:{at,w:{자산군:%}}}, cls:{티커:자산군}, cfg:{설정 덮어쓰기}}.
// 범위 = '전체'와 소유주, 자산군은 MTL_KEYS 일곱 칸. 모르는 범위·자산군·글자는 버린다. 설정은 아는 칸의 숫자만.
function _normalizeMacroTilt(value){
  if(!value||typeof value!=='object'||Array.isArray(value)) return null;
  const keys=typeof MTL_KEYS!=='undefined'?MTL_KEYS:['cash','kr','us','ai','bond','fx','etc'];
  const owners=typeof OWNERS!=='undefined'?OWNERS:['본인','아내','자녀1','아버지'];
  const plain=v=>v&&typeof v==='object'&&!Array.isArray(v);
  const table=(src,lo,hi)=>{ if(!plain(src)) return null; const t={}; keys.forEach(k=>{ if(src[k]!=null&&Number.isFinite(Number(src[k]))) t[k]=_safeStoredNumber(src[k],{min:lo,max:hi}); }); return Object.keys(t).length?t:null; };
  let base=null;
  if(plain(value.base)){
    const out={};
    ['전체',...owners].forEach(s=>{ const src=value.base[s]; if(!plain(src)||!plain(src.w)) return; const w={}; keys.forEach(k=>{ w[k]=_safeStoredNumber(src.w[k],{min:0,max:100}); }); out[s]={at:_isStoredDateKey(src.at)?String(src.at):'',w}; });
    if(Object.keys(out).length) base=out;
  }
  const cls={};
  if(plain(value.cls)) Object.keys(value.cls).slice(0,500).forEach(t=>{
    const key=_boundedStoredText(t,40).toUpperCase(), k=String(value.cls[t]||'');
    if(key&&/^[0-9A-Z.^=\-\/]+$/.test(key)&&keys.includes(k)) cls[key]=k;
  });
  let cfg=null;
  if(plain(value.cfg)){
    const c=value.cfg, out={};
    [['confirmN',1,10],['t10Line',0,20],['fxDayPct',0.1,10],['refScore',0.01,1],['minMove',0,20],['floor',0,100],['cashFloor',0,100],['cap',0,100]].forEach(([k,lo,hi])=>{ if(c[k]!=null&&Number.isFinite(Number(c[k]))) out[k]=_safeStoredNumber(c[k],{min:lo,max:hi}); });
    const mt=table(c.maxTilt,0,50); if(mt) out.maxTilt=mt;
    if(plain(c.regime)){ const g=table(c.regime.g,-50,50), r=table(c.regime.r,-50,50); if(g||r) out.regime={...(g?{g}:{}),...(r?{r}:{})}; }
    if(plain(c.trig)){ const tr={}; ['t10','fx','cpi','fed','bok'].forEach(k=>{ const t=table(c.trig[k],-50,50); if(t) tr[k]=t; }); if(Object.keys(tr).length) out.trig=tr; }
    if(Object.keys(out).length) cfg=out;
  }
  return base||Object.keys(cls).length||cfg?{base,cls,cfg}:null;
}
// 거래내역 올리기(2026-11-30) — {map:{'out|적요 열쇠':{cat,name}}, months:{'YYYY-MM':'반영한 날'}}. 파일 내용은 담지 않는다.
function _normalizeCfImport(value){
  if(!value||typeof value!=='object'||Array.isArray(value)) return null;
  const map={}, months={};
  const src=value.map&&typeof value.map==='object'&&!Array.isArray(value.map)?value.map:{};
  Object.keys(src).slice(-2000).forEach(k=>{
    const r=src[k]; if(!/^(in|out)\|/.test(k)||k.length>110||!r||typeof r!=='object') return;
    const cat=_boundedStoredText(r.cat,40); if(!cat) return;
    map[k]={cat,name:_boundedStoredText(r.name,60)};
  });
  const ms=value.months&&typeof value.months==='object'&&!Array.isArray(value.months)?value.months:{};
  Object.keys(ms).filter(k=>/^\d{4}-\d{2}$/.test(k)).sort().slice(-240).forEach(k=>{
    const d=String(ms[k]||''); months[k]=/^\d{4}-\d{2}-\d{2}$/.test(d)?d:k+'-01';
  });
  // 파일마다 붙인 통장 이름(2026-11-30 4차) — 열쇠는 계좌 기호(번호가 아니다), 최근 40개
  const accts={};
  const as=value.accts&&typeof value.accts==='object'&&!Array.isArray(value.accts)?value.accts:{};
  Object.keys(as).filter(k=>/^[a-z0-9]{1,16}$/.test(k)).slice(-40).forEach(k=>{ const n=_boundedStoredText(as[k],20); if(n) accts[k]=n; });
  return Object.keys(map).length||Object.keys(months).length||Object.keys(accts).length?{map,months,accts}:null;
}
function _normalizeGiftActual(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const normalizeAmounts=items=>Array.from({length:4},(_,index)=>
    _safeStoredNumber(Array.isArray(items)?items[index]:0,{min:0,max:1_000_000_000_000})
  );
  const normalizePrior=prior=>{
    const source=prior&&typeof prior==='object'&&!Array.isArray(prior)?prior:{};
    const hasAmount=Object.prototype.hasOwnProperty.call(source,'amount')
      && source.amount!==''&&source.amount!==null
      && Number.isFinite(Number(source.amount))&&Number(source.amount)>=0;
    const amountKnown=source.amountKnown===true||(source.amountKnown!==false&&hasAmount);
    const normalized={
      confirmed:source.confirmed===true,
      asOf:_isStoredDateKey(source.asOf)?String(source.asOf):'',
      amountKnown,
    };
    if(amountKnown)normalized.amount=_safeStoredNumber(source.amount,{min:0,max:1_000_000_000_000});
    return normalized;
  };
  return {
    birth:_isStoredDateKey(value.birth,true)?String(value.birth):'',
    years:_safeStoredNumber(value.years,{min:5,max:60,fallback:40}),
    rate:_safeStoredNumber(value.rate,{min:0,max:20,fallback:3}),
    child:normalizeAmounts(value.child),
    marriage:_isStoredDateKey(value.marriage)?String(value.marriage):'',
    spouse:normalizeAmounts(value.spouse),
    childPrior:normalizePrior(value.childPrior),
    spousePrior:normalizePrior(value.spousePrior),
    // 증여 기록장(2026-11-10): 실제로 한 증여를 건별로 적는다. 형식이 틀린 행은 버린다.
    records:(Array.isArray(value.records)?value.records:[]).slice(0,500).map((item,index)=>{
      if(!item||typeof item!=='object'||Array.isArray(item))return null;
      const amt=Math.round(_safeStoredNumber(item.amt,{min:0,max:1_000_000_000_000}));
      if(!_isStoredDateKey(item.date)||!(amt>0)||!['child','spouse'].includes(item.kind))return null;
      return {id:_safeStoredToken(item.id,`gift-${index}`),kind:item.kind,date:String(item.date),amt,memo:_boundedStoredText(item.memo,120)};
    }).filter(Boolean),
  };
}
