// 계좌별 보기(acct2)·통합 일정(cal2) — 조회 전용 화면이다. 원장·재무계획·KV 에 쓰지 않는다.
// 새 판정 기준을 만들지 않는다: 평가액·손익은 cbRow, 계좌 세제 구분은 getAccountDivTaxInfo,
// 배당 일정은 cbUpcomingDividendSchedule, 적립 매수는 cbDcaScheduledOn·cbDcaPerOrderKRW,
// 자동이체는 _autoTransferOccursOn·_effectiveAutoTransferAmt 가 이미 정한 값을 모아 보여 줄 뿐이다.
// cobalt.js 의 CB_VIEWS 가 이 파일의 렌더 함수를 참조하므로 cobalt.js 보다 먼저 로드한다.
let _acctOwner='전체';
// 계좌별 보기에서 펼친 계좌(키 = 소유주·증권사·계좌). 화면을 옮기면 접는다(cbResetViewState).
let _acctOpen=new Set(), _acctKeys=[];
let _calOwner='전체', _calYm=null;
// 달력에서 고른 날(1~31, 없으면 null). 고르면 오른쪽 목록이 그 날 일정만 보인다. 다시 누르거나 달·소유주·화면이 바뀌면 해제.
let _calDay=null;
// '이 달의 일정'에서 펼친 묶음(매일 적립·적립 매수·배당 예상·자동이체 지출·수입). 재렌더에도 유지하고 화면을 옮기면 접는다(cbResetViewState).
let _calOpen=new Set();

// ───────────────────────── 계좌별 보기 ─────────────────────────
const ACCT_KINDS=['일반','ISA','연금','증여계좌'];
const ACCT_KIND_NOTE={
  '일반':'배당·매매차익에 일반 과세',
  'ISA':'만기·해지 때 계좌 전체 손익으로 정산',
  '연금':'인출할 때까지 과세이연',
  '증여계좌':'증여받은 돈으로 운용 · 과세는 일반 계좌와 같음',
};
// 증여받은 돈으로 운용하는 소유주 — 가족 증여 계획의 '자녀'(cbGiftOwnerScope 의 자녀 증여 당사자)와 같다.
// 사용자 설명(2026-11-20): 자녀1 의 계좌(메리츠·토스)는 매달 유기정기금으로 증여한 돈으로 주식을 산다.
const ACCT_GIFT_OWNER='자녀1';
// 화면 구분: 계좌 이름에 '증여'가 있으면 증여계좌, 그 밖은 배당세 엔진과 같은 구분(getAccountDivTaxInfo)이고,
// 자녀1 의 일반 계좌도 증여계좌로 본다(ISA·연금은 세제 구분 그대로). 화면 구분일 뿐 — 세금 계산은 getAccountDivTaxInfo 그대로다.
function acctKind(acc, owner){
  const a=String(acc||'');
  if(/증여/.test(a)) return '증여계좌';
  const type=getAccountDivTaxInfo(a).type;
  if(type==='ISA') return 'ISA';
  if(type==='연금') return '연금';
  return owner===ACCT_GIFT_OWNER?'증여계좌':'일반';
}
// 자녀1 증여 계좌 평가액 ↔ 증여 이체 누계(가족 증여 기록장 + 증여로 연결한 자동이체 — cbGiftRecords('child') 그대로).
// 누계는 기록된 이체의 단순 합이다: 연결한 자동이체는 최근 10년·오늘까지만 센다(cbGiftTransferRecords). 증여세 신고가액(유기정기금 평가액)과 다르다.
// 소유주 범위에 자녀1 이 없거나 자녀1 의 증여계좌가 없으면 null.
function acctGiftCompare(groups, ownerF){
  if(ownerF&&ownerF!==ACCT_GIFT_OWNER) return null;
  // 재무 기록(증여 기록장·자동이체)을 아직 못 불러왔으면 '기록이 없다'고 단정하지 않는다.
  if(typeof window!=='undefined'&&window._kvLoadState&&window._kvLoadState.ext!=='ready') return null;
  const mine=(groups||[]).filter(g=>g.owner===ACCT_GIFT_OWNER&&g.kind==='증여계좌');
  if(!mine.length) return null;
  const value=mine.reduce((s,g)=>s+g.value,0);
  const records=typeof cbGiftRecords==='function'?cbGiftRecords('child'):[];
  const gifted=records.reduce((s,r)=>s+(Number(r.amt)||0),0);
  return {value,gifted,diff:value-gifted,count:records.length,accounts:mine.length};
}
function acctGroups(ownerF){
  const rows=finRows(ownerF), total=rows.reduce((s,r)=>s+r.val,0), map=new Map();
  rows.forEach(r=>{
    const owner=r.i.owner||'—', broker=r.i.broker||'미지정', acc=r.i.acc||'미지정';
    const key=[owner,broker,acc].join('\u001f');
    let g=map.get(key);
    if(!g){ g={key,owner,broker,acc,kind:acctKind(r.i.acc,owner),value:0,cost:0,gain:0,dividend:0,stale:0,rows:[]}; map.set(key,g); }
    g.value+=r.val;
    // 현금과 취득가 미상은 손익에서 뺀다(보유 목록 숫자 카드와 같은 기준).
    if(r.i.grp!=='현금'&&!r.i.costUnknown){ g.cost+=r.cost; g.gain+=r.gain; }
    g.dividend+=cbDivIncomeKRW(r.i);
    if(r.i._priceStale===true) g.stale++;
    g.rows.push(r);
  });
  const ownerRank=o=>{ const k=OWNERS.indexOf(o); return k<0?99:k; };
  const groups=Array.from(map.values()).sort((a,b)=>ownerRank(a.owner)-ownerRank(b.owner)||b.value-a.value);
  groups.forEach(g=>{ g.share=total>0?g.value/total*100:0; g.gainPct=g.cost>0?g.gain/g.cost:null; g.rows.sort((a,b)=>b.val-a.val); });
  const kinds=ACCT_KINDS.map(kind=>{
    const list=groups.filter(g=>g.kind===kind), value=list.reduce((s,g)=>s+g.value,0);
    return {kind,value,share:total>0?value/total*100:0,accounts:list.length,holdings:list.reduce((s,g)=>s+g.rows.length,0)};
  });
  return {total,groups,kinds};
}
function acctToggle(idx){
  const key=_acctKeys[idx]; if(key==null) return;
  if(_acctOpen.has(key)) _acctOpen.delete(key); else _acctOpen.add(key);
  cbRenderAccounts(); cbRestoreFilterFocus('cb-acct2','data-acct-idx',String(idx));
}
function acctToggleAll(){
  const allOpen=_acctKeys.length>0&&_acctKeys.every(k=>_acctOpen.has(k));
  _acctOpen=allOpen?new Set():new Set(_acctKeys);
  cbRenderAccounts(); cbRestoreFilterFocus('cb-acct2','data-acct-all','1');
}
function acctOwner(o){ _acctOwner=o; cbRenderAccounts(); cbRestoreFilterFocus('cb-head-widgets','data-owner',o); }
// 빈 화면 한 벌(2026-11-25 시안) — 제목 한 줄 + 왜 비었는지 한 줄 + 다음 할 일 버튼. 화면마다 문구·모양이 달랐다.
// actions: [{label, onclick}] — 첫 버튼이 주 버튼. 휴대폰은 조회 전용이라 등록 버튼을 숨긴다(.cb-empty-state .cb-btn).
// (기본값 매개변수에 {} 를 쓰지 않는다 — 테스트의 함수 추출기가 첫 { 를 본문으로 읽는다.)
function cbEmptyHtml(title, body, actions, opts){
  opts=opts||{};
  const btns=(actions||[]).filter(a=>a&&a.label).map((a,i)=>`<button type="button" class="cb-btn${i===0?' is-main':''}" onclick="${a.onclick}">${a.label}</button>`).join('');
  return `<div class="cb-empty-state${opts.compact?' is-compact':''}" role="status"><b>${title}</b>${body?`<p>${body}</p>`:''}${btns?`<div class="cb-empty-actions">${btns}</div>`:''}</div>`;
}
// 보유 목록으로 가서 추가 창을 연다 — 빈 화면의 '종목 등록하기'가 쓴다.
function cbEmptyAdd(grp){
  switchView('holdings');
  setTimeout(()=>{ if(typeof openAddModal==='function') openAddModal(grp||'주식'); },0);
}
const CB_EMPTY_ADD={label:'＋ 종목 등록하기',onclick:"cbEmptyAdd('주식')"};
function cbRenderAccounts(){
  const el=document.getElementById('cb-acct2'); if(!el) return;
  const ownerF=finOwnerF(_acctOwner), data=acctGroups(ownerF);
  cbSetHead('조회 전용 · 수정은 보유 목록에서',cbOwnerBtns(_acctOwner,'acctOwner'));
  if(!data.groups.length){
    el.innerHTML=`<div class="cb-panel">${cbEmptyHtml(`${ownerF?cbEsc(ownerF)+' 소유의 ':''}보유 자산이 없습니다`,'종목을 등록하면 증권사·계좌별로 묶어 평가액·손익·연 배당을 보여 드립니다.',[CB_EMPTY_ADD])}</div>`;
    return;
  }
  const gift=acctGiftCompare(data.groups,ownerF);
  const giftLine=!gift?'':gift.count
    ? `<span class="acct-gift-line"><span>${ACCT_GIFT_OWNER} 증여 이체 누계 <b class="cb-num">${cbDisp(gift.gifted)}</b></span>
        <span>평가액 ${cbDisp(gift.value)} · <span data-tip="차이 = ${ACCT_GIFT_OWNER} 증여계좌 평가액 − 증여 이체 누계. 투자 손익 외에 기록하지 않은 입출금도 섞입니다. 누계는 가족 증여 기록장과 증여로 연결한 자동이체(최근 10년·오늘까지)의 단순 합이며, 증여세 신고가액(유기정기금 평가액)과 다릅니다.">차이</span> <b class="cb-num" style="${cbGainStyle(gift.diff,false)}">${cbSignDisp(gift.diff)}</b></span></span>`
    : `<span class="acct-gift-line is-empty"><span>증여 이체 기록이 없습니다.</span><button type="button" class="acct-gift-link" onclick="switchView('gift2')">가족 증여에서 자동이체 연결 ›</button></span>`;
  const kindCards=data.kinds.map(k=>`<div class="cb-panel acct-kind-card${k.accounts?'':' is-empty'}">
      <span class="acct-kind-label">${k.kind}</span>
      <b class="acct-kind-value">${k.accounts?cbDisp(k.value):'—'}</b>
      <span class="acct-kind-sub">${k.accounts?`${k.share.toFixed(1)}% · 계좌 ${k.accounts}개 · ${k.holdings}종목`:'해당 계좌 없음'}</span>
      ${k.kind==='증여계좌'?giftLine:''}
      <span class="acct-kind-note">${ACCT_KIND_NOTE[k.kind]}</span>
    </div>`).join('');
  // 소유주 → 증권사 → 계좌 → (펼치면) 종목 트리 — 리밸런싱 '계좌 배치 진단'과 같은 부품(finTreeHtml)이다.
  // 값은 acctGroups 가 이미 구한 것을 그대로 넘기고, 위 단계 소계는 finAccountTree 가 더할 뿐이다(새 계산 없음).
  const treeRows=data.groups.map(g=>({key:g.key,owner:g.owner,broker:g.broker,acc:g.acc,kind:g.kind,
    type:getAccountDivTaxInfo(g.acc).type,value:g.value,dividend:g.dividend,share:g.share,gain:g.gain,cost:g.cost,
    holdings:g.rows.length,stale:g.stale,rows:g.rows,tone:'ok'}));
  // 머리글을 누르면 각 단계 안에서(소유주끼리·증권사끼리·계좌끼리·종목끼리) 그 칸으로 정렬한다(cbSortRows, 화면을 옮기면 기본 순서).
  // 이름 정렬의 소유주 단계는 소유주 순서다. 단계는 모양으로 가른다: 소유주(brokers)·증권사(accounts)·계좌(rows)·종목(i).
  const sortGet={
    name:n=>n.brokers?cbOwnerRank(n.owner):n.accounts?n.broker:n.i?(n.title||''):n.acc,
    value:n=>n.i?n.val:n.value, share:n=>n.i?n.val:n.value,
    gain:n=>n.i?(n.i.grp==='현금'||n.i.costUnknown?null:n.gain):(n.cost>0?n.gain:null),
    dividend:n=>n.i?cbDivIncomeKRW(n.i):n.dividend,
    holdings:n=>n.i?null:n.holdings,
  };
  const tree=cbSortRows('acct',finAccountTree(treeRows),sortGet).map(o=>({...o,
    brokers:cbSortRows('acct',o.brokers,sortGet).map(b=>({...b,accounts:cbSortRows('acct',b.accounts,sortGet)}))}));
  _acctKeys=[]; tree.forEach(o=>o.brokers.forEach(b=>b.accounts.forEach(a=>_acctKeys.push(a.key))));
  const pct=v=>v.toFixed(1)+'%';
  const bar=(share,cls)=>`<span class="fin-tree-bar${cls?' '+cls:''}"><i style="width:${Math.max(0,Math.min(100,share)).toFixed(2)}%"></i></span>`;
  const gainCell=(gain,cost,unknown)=>{
    const p=cost>0?gain/cost:null;
    return unknown||p==null?'<span class="cb-num" style="color:var(--lab)">—</span>'
      :`<span class="cb-num" style="${cbGainStyle(gain,false)}">${cbSignDisp(gain)} · ${cbPct(p)}</span>`;
  };
  const allOpen=_acctKeys.length>0&&_acctKeys.every(k=>_acctOpen.has(k));
  const treeHtml=finTreeHtml(tree,data.total,{
    cls:'is-acct',
    nameHead:cbSortBtn('acct','name','소유주 / 증권사 / 계좌','text'),
    head:[`<span>${cbSortBtn('acct','value','평가액')}</span>`,`<span>${cbSortBtn('acct','share','비중')}</span>`,`<span>${cbSortBtn('acct','gain','평가손익')}</span>`,
      `<span>${cbSortBtn('acct','dividend','<span data-tip="현재 보유 수량 × 최근 1년 주당 배당. 세전 금액이며 확정 지급액이 아닙니다.">연 배당(세전 추정)</span>')}</span>`,`<span>${cbSortBtn('acct','holdings','종목')}</span>`],
    cells:(n,level)=>{
      if(level==='holding'){
        const unknown=n.i.grp==='현금'||n.i.costUnknown, d=cbDivIncomeKRW(n.i);
        return [`<span class="cb-num">${cbDisp(n.val)}</span>`,
          `<span class="fin-tree-share">${bar(data.total>0?n.val/data.total*100:0)}<span class="cb-num">${pct(data.total>0?n.val/data.total*100:0)}</span></span>`,
          gainCell(n.gain,n.cost,unknown),`<span class="cb-num">${d>0?cbDisp(d):'—'}</span>`,'<span></span>'];
      }
      return [`<span class="cb-num">${cbDisp(n.value)}</span>`,
        level==='owner'?`<span class="fin-tree-share">${bar(n.share,'is-owner')}<b class="cb-num">${pct(n.share)}</b></span>`:`<span class="fin-tree-share">${bar(n.share)}<span class="cb-num">${pct(n.share)}</span></span>`,
        gainCell(n.gain,n.cost,false),`<span class="cb-num">${n.dividend>0?cbDisp(n.dividend):'—'}</span>`,`<span class="cb-num">${n.holdings}</span>`];
    },
    accountAttrs:(a,idx)=>` role="button" tabindex="0" data-acct-idx="${idx}" aria-expanded="${_acctOpen.has(a.key)}" onclick="acctToggle(${idx})"`,
    accountName:a=>`<b>${cbEsc(a.acc)}</b>${a.kind==='증여계좌'?'<em class="acct-kind-chip">증여계좌</em>':''}${a.stale?`<em class="acct-stale-chip">시세 미조회 ${a.stale}</em>`:''}<span class="fin-tree-caret" aria-hidden="true">${_acctOpen.has(a.key)?'▾':'▸'}</span>`,
    children:a=>_acctOpen.has(a.key)?cbSortRows('acct',a.rows,sortGet):[],
    holdingName:h=>`<span class="acct-asset" title="${cbEsc([h.title,h.subTitle].filter(Boolean).join(' · '))}">${cbFlagCell(h,24,14)}<b>${cbEsc(h.title)}</b>${h.subTitle?` <small>${cbEsc(h.subTitle)}</small>`:''}</span>`,
    legend:`<span class="fin-acct-note">증여계좌(이름에 '증여'가 있는 계좌·${ACCT_GIFT_OWNER} 의 일반 계좌)는 과세가 일반 계좌와 같아 일반 색입니다 · 계좌 줄을 누르면 보유 종목이 펼쳐집니다</span>`,
  });
  // 위 두 줄(사용자 결정, 2026-11-19): 보유 목록과 같은 숫자 카드(같은 함수가 같은 값으로 만든다 — 새 계산 없음) + 계좌 종류 카드.
  const holdingsKpis=typeof renderPortfolio==='function'?(renderPortfolio(_acctOwner,{kpisOnly:true})||''):'';
  el.innerHTML=`${holdingsKpis}<div class="acct-kind-grid">${kindCards}</div>
    <div class="cb-panel acct-table-panel">
      <div class="acct-tree-head"><span class="cb-panel-title">계좌별 내역 <span style="color:var(--dim)">· ${data.groups.length}개 계좌</span></span><button type="button" class="cb-btn" data-acct-all="1" onclick="acctToggleAll()">${allOpen?'모두 접기':'모두 펼치기'}</button></div>
      ${treeHtml}
      <p class="acct-foot">비중은 ${ownerF?cbEsc(ownerF):'가족 전체'} 투자자산(주식·가상화폐·금·현금) 대비입니다. 현금과 취득가 미상 종목은 평가손익에서 뺍니다. ISA 납입 한도·만기일과 연금 납입 한도는 가입일·납입액 기록이 없어 표시하지 않습니다.</p>
    </div>`;
}

// ───────────────────────── 통합 일정 ─────────────────────────
const CAL_KINDS={
  div:{label:'배당 예상',cls:'div'},
  dca:{label:'적립 매수',cls:'dca'},
  out:{label:'자동이체 지출',cls:'out'},
  in:{label:'자동이체 수입',cls:'in'},
};
function calYm(){ if(!_calYm){ const d=new Date(); _calYm={y:d.getFullYear(),m:d.getMonth()}; } return _calYm; }
// 한 달의 일정. days[일] = 그날의 항목, undated = 지급일을 모르는 배당(달만 안다 — 임의의 날짜에 찍지 않는다).
function calEvents(year, month0, ownerF){
  const last=new Date(year,month0+1,0).getDate();
  const days={}, undated=[], totals={div:0,dca:0,out:0,in:0};
  const push=(day,ev)=>{ (days[day]=days[day]||[]).push(ev); totals[ev.kind]+=ev.amount; };
  const rows=finRows(ownerF);
  // 적립식 매수 · 자동이체: 날짜마다 기존 판정 함수에 묻는다
  const dcaRows=rows.filter(r=>r.i.dca);
  const transfers=(typeof autoTransferData!=='undefined'&&Array.isArray(autoTransferData)?autoTransferData:[]).filter(at=>!ownerF||at.owner===ownerF);
  for(let day=1;day<=last;day++){
    const date=new Date(year,month0,day,12,0,0,0);
    dcaRows.forEach(r=>{
      if(!cbDcaScheduledOn(r.i,date)) return;
      const amount=cbDcaPerOrderKRW(r.i);
      // 매일 적립은 표식(daily)을 단다 — 달력 칸·이 달 목록에서는 한 줄 요약(calDailyRules)으로 접고, 날짜를 고르면 그날 것으로 보인다.
      if(amount>0) push(day,{kind:'dca',title:r.title,owner:r.i.owner||'—',amount,...((r.i.dcaCycle||'매월')==='매일'?{daily:true}:{})});
    });
    transfers.forEach(at=>{
      if(!_autoTransferOccursOn(at,date)) return;
      const amount=_effectiveAutoTransferAmt(at,year,month0+1);
      if(amount>0) push(day,{kind:at.type==='수입'?'in':'out',title:at.desc||at.cat||'자동이체',owner:at.owner||'—',amount,cat:at.cat||''});
    });
  }
  // 배당: 과거 지급 패턴으로 추정한 세전 금액. 지급일을 모르면 '이번 달 예정'으로만 둔다.
  const divList=rows.filter(r=>r.i.grp==='주식'&&cbDivOf(r.i)).map(r=>({i:r.i,tkr:r.tkr,title:r.title,d:cbDivOf(r.i),incomeKRW:cbDivIncomeKRW(r.i)}));
  cbUpcomingDividendSchedule(divList,last-1,new Date(year,month0,1)).forEach(ev=>{
    if(ev.date.getFullYear()!==year||ev.date.getMonth()!==month0) return;
    const item={kind:'div',title:ev.title,owner:ev.owner,amount:ev.amount};
    if(/예정$/.test(ev.dateLabel)){ undated.push(item); totals.div+=item.amount; }
    else push(ev.date.getDate(),item);
  });
  return {year,month0,last,days,undated,totals};
}
// 매일 적립 요약(2026-11-23, 사용자 결정): 매일 사는 규칙 하나가 달력 20칸·목록 20줄을 덮어 월 적립·배당·자동이체가 묻혔다.
// calEvents 의 그날그날 항목을 규칙(종목·소유주)별로 묶어 '1회 금액 × 횟수 = 합계'로만 줄인다 — 새 일정 규칙·합계를 만들지 않는다.
function calDailyRules(data){
  const map=new Map();
  Object.keys(data&&data.days||{}).map(Number).sort((a,b)=>a-b).forEach(day=>data.days[day].forEach(ev=>{
    if(!ev.daily) return;
    const k=ev.owner+'\u001f'+ev.title;
    const g=map.get(k)||{kind:'dca',title:ev.title,owner:ev.owner,count:0,amount:0,per:ev.amount,first:day,last:day};
    g.count++; g.amount+=ev.amount; g.last=day; map.set(k,g);
  }));
  return [...map.values()];
}
// '이 달의 일정' 묶음(2026-12-08 사용자 결정 A안 — '매일 적립만이 아니라 배당·적립 매수도 카테고리로 묶어라').
// 종류마다 한 줄(이름 · 건수 · 합계)로 접고 누르면 그 자리에서 날짜별 줄이 펼쳐진다. 매일 적립은 규칙(종목·소유주)마다 한 줄(calDailyRules).
// 묶음 합계는 calEvents 의 같은 항목을 더할 뿐이다 — 위 카드 합계(totals)와 같다(매일 적립 + 적립 매수 = 적립 매수 카드).
const CAL_GROUPS=[
  {key:'daily',kind:'dca',label:'매일 적립'},
  {key:'dca',kind:'dca'},{key:'div',kind:'div'},{key:'out',kind:'out'},{key:'in',kind:'in'},
];
function calGroups(data){
  const m0=(data&&data.month0)||0, items={daily:[],dca:[],div:[],out:[],in:[]};
  calDailyRules(data).forEach(g=>items.daily.push({kind:'dca',title:g.title,owner:g.owner,amount:g.amount,count:g.count,per:g.per,when:`${g.count}회`}));
  Object.keys((data&&data.days)||{}).map(Number).sort((a,b)=>a-b).forEach(day=>data.days[day].forEach(ev=>{
    if(!ev.daily&&items[ev.kind]) items[ev.kind].push({...ev,count:1,when:`${m0+1}월 ${day}일`});
  }));
  ((data&&data.undated)||[]).forEach(ev=>items.div.push({...ev,count:1,when:`${m0+1}월 중 · 지급일 미정`}));
  return CAL_GROUPS.map(g=>({...g,label:g.label||CAL_KINDS[g.kind].label,items:items[g.key],
    count:items[g.key].reduce((n,x)=>n+x.count,0),amount:items[g.key].reduce((n,x)=>n+x.amount,0)})).filter(g=>g.items.length);
}
function calGroupToggle(key, open){ if(open) _calOpen.add(key); else _calOpen.delete(key); }
// 이 달 예정 순현금 = 배당(세전 추정) + 수입 자동이체 − 자동이체 지출 − 적립 매수 — calEvents 의 합계만 쓴다.
function calNetCash(data){ const t=(data&&data.totals)||{}; return (t.div||0)+(t.in||0)-(t.out||0)-(t.dca||0); }
function calMove(delta){
  const ym=calYm(), d=new Date(ym.y,ym.m+delta,1);
  _calYm={y:d.getFullYear(),m:d.getMonth()}; _calDay=null; cbRenderCalendar();
  cbRestoreFilterFocus('cb-cal2','data-cal-move',String(delta));
}
function calToday(){ _calYm=null; _calDay=null; cbRenderCalendar(); cbRestoreFilterFocus('cb-cal2','data-cal-move','0'); }
// 다른 화면의 일정 카드에서 '달력에서 보기 ›'(2026-11-25 시안) — 그 화면의 소유주를 이어 이번 달 달력을 연다.
function cbGoCalendar(owner){ _calOwner=OWNERS.includes(owner)?owner:'전체'; _calYm=null; switchView('cal2'); }
function calOwner(o){ _calOwner=o; _calDay=null; cbRenderCalendar(); cbRestoreFilterFocus('cb-head-widgets','data-owner',o); }
function calPickDay(day){
  _calDay=_calDay===day?null:day;
  cbRenderCalendar();
  cbRestoreFilterFocus('cb-cal2','data-cal-day',String(day));
}
function cbRenderCalendar(){
  const el=document.getElementById('cb-cal2'); if(!el) return;
  const ym=calYm(), ownerF=finOwnerF(_calOwner), data=calEvents(ym.y,ym.m,ownerF);
  cbSetHead('조회 전용 · 각 화면의 일정 그대로',cbOwnerBtns(_calOwner,'calOwner'));
  const today=new Date(), isThisMonth=today.getFullYear()===ym.y&&today.getMonth()===ym.m;
  const first=new Date(ym.y,ym.m,1).getDay();
  const chip=ev=>`<span class="cal-chip ${CAL_KINDS[ev.kind].cls}" data-tip="${cbEsc(CAL_KINDS[ev.kind].label+' · '+ev.owner+' · '+ev.title+' · '+cbDisp(ev.amount))}"><i></i><span>${cbEsc(ev.title)}</span></span>`;
  let cells='';
  for(let n=0;n<first;n++) cells+='<div class="cal-cell is-blank"></div>';
  for(let day=1;day<=data.last;day++){
    const dayAll=data.days[day]||[], list=dayAll.filter(ev=>!ev.daily), dailyN=dayAll.length-list.length, dow=(first+day-1)%7;
    const picked=_calDay===day;
    cells+=`<div class="cal-cell${isThisMonth&&today.getDate()===day?' is-today':''}${dow===0?' is-sun':dow===6?' is-sat':''}${picked?' is-picked':''}" role="button" tabindex="0" data-cal-day="${day}" aria-pressed="${picked}" aria-label="${ym.m+1}월 ${day}일 · 일정 ${dayAll.length}건${dailyN?` (매일 적립 ${dailyN}건 포함)`:''}${picked?' · 선택됨, 다시 누르면 이 달 전체':''}" onclick="calPickDay(${day})">
      <span class="cal-day">${day}</span>
      ${list.slice(0,3).map(chip).join('')}${list.length>3?`<span class="cal-more">외 ${list.length-3}건</span>`:''}
    </div>`;
  }
  // 고른 날이 이 달에 없으면(달을 넘겨 온 경우) 해제한다
  if(_calDay!=null&&(_calDay<1||_calDay>data.last)) _calDay=null;
  const sign=kind=>kind==='div'||kind==='in'?'+':'−';
  const row=ev=>`<div class="cal-list-row">
      <span class="cal-list-when">${ev.when}</span>
      <span class="cal-kind ${CAL_KINDS[ev.kind].cls}"><i></i>${CAL_KINDS[ev.kind].label}</span>
      <span class="cal-list-title">${cbEsc(ev.title)}<small>${cbEsc(ev.owner)}</small></span>
      <b class="cb-num">${sign(ev.kind)}${cbDisp(ev.amount)}</b>
    </div>`;
  // 묶음 안 줄 — 종류는 묶음 머리가 말하므로 다시 쓰지 않는다. 매일 적립 줄은 '횟수 · 회당 금액'.
  const itemRow=x=>`<div class="cal-list-row cal-group-item">
      <span class="cal-list-when">${x.when}</span>
      <span class="cal-list-title">${cbEsc(x.title)}<small>${cbEsc(x.owner)}</small>${x.per!=null?`<small class="cal-daily-per">회당 ${cbDisp(x.per)}</small>`:''}</span>
      <b class="cb-num">${sign(x.kind)}${cbDisp(x.amount)}</b>
    </div>`;
  const groups=calGroups(data);
  const groupHtml=g=>`<details class="cal-group"${_calOpen.has(g.key)?' open':''} ontoggle="calGroupToggle('${g.key}',this.open)">
      <summary class="cal-group-row"><span class="cal-kind ${CAL_KINDS[g.kind].cls}"><i></i>${g.label}</span><span class="cal-group-n">${g.count}건</span><b class="cb-num">${sign(g.kind)}${cbDisp(g.amount)}</b><i class="cal-group-caret" aria-hidden="true"></i></summary>
      <div class="cal-group-items">${g.items.map(itemRow).join('')}</div>
    </details>`;
  const dayRows=_calDay==null?'':(data.days[_calDay]||[]).map(ev=>row({...ev,when:`${ym.m+1}월 ${_calDay}일`})).join('');
  const listRows=_calDay==null?groups.map(groupHtml).join(''):dayRows;
  const listCount=_calDay==null?groups.reduce((n,g)=>n+g.count,0):(data.days[_calDay]||[]).length;
  const card=(kind,sub)=>`<div class="cb-panel cal-sum-card"><span class="cal-kind ${CAL_KINDS[kind].cls}"><i></i>${CAL_KINDS[kind].label}</span><b>${cbDisp(data.totals[kind])}</b><small>${sub}</small></div>`;
  // 4번째 카드 — 이 달 예정 순현금(2026-11-20 8차, 사용자 결정. 예전 '자동이체 수입' 카드는 수입 자동이체가 없으면 늘 ₩0 이었다).
  // 위 세 카드와 같은 일정 합계를 더하고 뺄 뿐이다(새 판정 없음). 현금 흐름 화면의 실제 순현금흐름이 아니라 일정 기준 추정이라 손익 색을 쓰지 않는다.
  const net=calNetCash(data);
  const savingOut=Object.values(data.days).some(list=>list.some(ev=>ev.kind==='out'&&(typeof FIN_SAVING_CATS!=='undefined'?FIN_SAVING_CATS:['저축/투자']).includes(ev.cat)));
  // 2026-11-24(사용자 요청): '수입 자동이체가 없어 수입은 0원입니다' 문장은 뺐다 — 산식 줄이 이미 '배당 + 수입 − …'을 말한다.
  // 저축 이체·적립 중복 경고는 카드 높이를 늘리지 않게 제목 옆 작은 표식(말풍선)으로 둔다 — 네 카드가 같은 높이.
  const dupWarn=savingOut&&data.totals.dca>0
    ?`<span class="cal-net-warn" data-tip="'저축/투자' 이체와 적립이 같은 돈이면 두 번 빠집니다.">중복 주의</span>`:'';
  const netCard=`<div class="cb-panel cal-sum-card cal-net-card"><span class="cal-kind"><span data-tip="이 달 일정의 배당(세전 추정) + 수입 자동이체 − 자동이체 지출 − 적립 매수입니다. 일정 기준 추정이며 현금 흐름 화면의 실제 순현금흐름과 다릅니다.">이 달 예정 순현금</span>${dupWarn}</span><b class="cb-num">${cbSignDisp(net)}</b><small>배당 + 수입 − 지출 − 적립 매수</small></div>`;
  el.innerHTML=`<div class="cal-toolbar">
      <button type="button" class="cb-btn nav-arrow-btn" data-cal-move="-1" onclick="calMove(-1)" aria-label="이전 달">‹</button>
      <b class="cal-title" aria-live="polite">${ym.y}년 ${ym.m+1}월</b>
      <button type="button" class="cb-btn nav-arrow-btn" data-cal-move="1" onclick="calMove(1)" aria-label="다음 달">›</button>
      <button type="button" class="cb-btn" data-cal-move="0" onclick="calToday()"${isThisMonth?' disabled':''}>이번 달</button>
    </div>
    <div class="cal-sum-grid">
      ${card('div','세전 추정 · 확정 지급액 아님')}
      ${card('dca','활성 규칙 기준 · 실제 체결 아님')}
      ${card('out','등록한 자동이체')}
      ${netCard}
    </div>
    <div class="cal-layout">
      <div class="cb-panel cal-grid-panel">
        <div class="cal-grid" role="group" aria-label="${ym.y}년 ${ym.m+1}월 일정 달력. 날짜를 누르면 옆 목록에 그 날 일정만 보입니다.">
          ${['일','월','화','수','목','금','토'].map(d=>`<div class="cal-dow">${d}</div>`).join('')}${cells}
        </div>
      </div>
      <div class="cb-panel cal-list-panel">
        <div class="cal-list-head"><span class="cb-panel-title">${_calDay==null?'이 달의 일정':`${ym.m+1}월 ${_calDay}일 일정`} <span style="color:var(--dim)">· ${listCount}건</span></span>${_calDay!=null?`<button type="button" class="cb-btn cal-day-clear" data-cal-day="${_calDay}" onclick="calPickDay(${_calDay})">이 달 전체 보기 ×</button>`:''}</div>
        ${listRows?`<div class="cal-list">${listRows}</div>`:(_calDay!=null?`<div class="fin-empty">이 날 일정이 없습니다.</div>`:cbEmptyHtml(`${ownerF?cbEsc(ownerF)+' 소유의 ':''}이 달 일정이 없습니다`,'적립식 규칙·자동이체·배당 종목이 있으면 날짜별로 여기에 모입니다.',[{label:'자동이체 등록하기',onclick:"switchView('cashflow');setTimeout(()=>cfEntryOpen('out','auto'),0)"}],{compact:true}))}
      </div>
    </div>
    <p class="cal-foot">배당은 과거 지급 패턴과 현재 보유 수량으로 추정한 세전 금액이며, 지급일을 모르는 종목은 날짜 칸에 넣지 않고 '지급일 미정'으로 둡니다. 적립 매수는 휴장일을 반영한 예정일이고 실제 체결 기록이 아닙니다. 목록은 종류마다 한 줄로 묶었고 누르면 날짜별로 펼쳐집니다. 매일 사는 적립식은 달력 칸에서 빼고 '매일 적립' 묶음에 모았습니다 — 날짜를 누르면 그날 것도 함께 보입니다. 세금 신고 기한은 세금 규칙 자료에 등록돼 있지 않아 표시하지 않습니다.</p>`;
}

// ───────────────────────── 결산 리포트 (report2 월간 · reporty 연간) ─────────────────────────
// 조회 전용 — 원장·KV·브라우저 저장소에 쓰지 않는다.
// 지난 달은 매일 도는 배치(scripts/net_worth_snapshot.py)가 남긴 월말 기록(window._reportArchive)으로 그리고,
// 이번 달은 같은 계산(reportBuildEntry)을 지금 원장에 돌려 실시간으로 그린다. 기록이 없는 달의 숫자를 지어내지 않는다.
let _reportOwner='전체', _reportYm=null, _reportYear=null;
const _reportScroll={}, _reportObserver={}, _reportSeen={};
const REPORT_CLS_ORDER=['us','kr','jp','crypto','gold','cash'];
function reportOwner(o){ _reportOwner=o; reportRerender(); cbRestoreFilterFocus('cb-head-widgets','data-owner',o); }
function reportMonth(ym){ _reportYm=ym; delete _reportScroll.report2; cbRenderReport(); document.getElementById('rep-month')?.focus(); }
function reportYear(y){ _reportYear=y; delete _reportScroll.reporty; cbRenderReportYear(); document.getElementById('rep-year')?.focus(); }
function reportRerender(){ if(document.getElementById('view-reporty')?.classList.contains('active')) cbRenderReportYear(); else cbRenderReport(); }
function reportYmLabel(ym){ const [y,m]=String(ym).split('-'); return `${y}년 ${Number(m)}월`; }
function reportYmNext(ym){ const [y,m]=ym.split('-').map(Number); return m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`; }

// 한 시점의 요약. 배치의 build_month_entry 와 같은 계산이다 — 한쪽만 고치면 지난 결산과 이번 달 화면의 기준이 갈린다
// (scripts/tests/test_net_worth_snapshot.py 가 같은 입력으로 두 결과를 대조한다).
// 자산군 cls 의 주식은 실제 투자 국가(cbCountrySplitDoc, 2026-12-08 Eddie 결정) — 섞인 ETF 는 여러 칸에 나눠 담는다.
// clsBasis:'country' 가 없는 지난 기록은 상장된 곳 기준이다(구성 장 캡션이 기준을 밝힌다). holdings.g 는 상장된 곳 그대로.
function reportBuildEntry(items, balanceSheet, goals, dateStr, etfDoc){
  const num=v=>{ const n=Number(v); return Number.isFinite(n)?n:0; };
  const rows=(Array.isArray(items)?items:[]).filter(i=>i&&num(i.qty)>0).map(i=>({i,val:cbValKRW(i),cost:cbCostKRW(i)})).sort((a,b)=>b.val-a.val);
  let total=0; const byOwner={}, cls={'전체':{}}, pl={'전체':{cost:0,gain:0}}, holdings=[];
  rows.forEach(({i,val,cost})=>{
    const owner=i.owner||'본인', kind=cbCls(i);
    total+=val; byOwner[owner]=(byOwner[owner]||0)+val;
    const parts=typeof cbCountrySplitDoc==='function'?cbCountrySplitDoc(i, etfDoc).parts:{[kind]:1};
    Object.keys(parts).forEach(c=>{ ['전체',owner].forEach(k=>{ (cls[k]=cls[k]||{})[c]=(cls[k][c]||0)+val*parts[c]; }); });
    if(i.grp!=='현금'&&!i.costUnknown) ['전체',owner].forEach(k=>{ const a=(pl[k]=pl[k]||{cost:0,gain:0}); a.cost+=cost; a.gain+=val-cost; });
    holdings.push({o:owner,b:String(i.broker||''),a:String(i.acc||''),t:String(i.tkr||''),n:String(i.name||i.tkr||''),g:kind,q:num(i.qty),c:Math.round(cost),v:Math.round(val),u:!!i.costUnknown});
  });
  const sumAmt=list=>(Array.isArray(list)?list:[]).reduce((s,r)=>s+(r&&typeof r==='object'?num(r.amount):0),0);
  const bs=balanceSheet&&typeof balanceSheet==='object'?balanceSheet:{};
  const net=total+sumAmt(bs.assets)-sumAmt(bs.liabilities);
  // 같은 자산에 연결된 목표는 기한 순서로 나눠 갖는다 — 목표 화면과 같은 finGoalAllocate(finance.js).
  const goalList=(Array.isArray(goals)?goals:[]).filter(g=>g&&typeof g==='object');
  const goalNow=finGoalAllocate(goalList,g=>{
    const link=g.linkClass||'investment';
    if(link==='manual') return {key:null,value:num(g.currentAmount)};
    return {key:link,value:link==='net'?net:link==='investment'?total:(cls['전체'][link]||0)};
  });
  const goalRows=goalList.map((g,k)=>({name:String(g.name||'목표'),now:Math.round(goalNow[k]),target:Math.round(num(g.targetAmount))}));
  const roundMap=m=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,Math.round(v)]));
  return {ym:String(dateStr).slice(0,7),date:String(dateStr),schemaV:1,clsBasis:'country',total:Math.round(total),byOwner:roundMap(byOwner),
    cls:Object.fromEntries(Object.entries(cls).map(([k,m])=>[k,roundMap(m)])),
    pl:Object.fromEntries(Object.entries(pl).map(([k,v])=>[k,{cost:Math.round(v.cost),gain:Math.round(v.gain)}])),
    holdings,goals:goalRows};
}
// 일별 기록의 월말 값(그달 마지막 유효 기록). 기록이 없는 달은 만들지 않는다.
function reportMonthEnds(history, ownerF){
  const byYm=new Map();
  (Array.isArray(history)?history:[]).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))).forEach(e=>{
    const date=String(e&&e.date||''); if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const v=ownerF?finSnapshotOwnerInvestment(e,ownerF):finSnapshotInvestment(e);
    if(v==null||!Number.isFinite(v)) return;
    byYm.set(date.slice(0,7),{ym:date.slice(0,7),date,v});
  });
  return Array.from(byYm.values());
}
function reportEntryValue(entry, ownerF){
  if(!entry) return null;
  if(!ownerF) return Number.isFinite(entry.total)?entry.total:null;
  const v=(entry.byOwner||{})[ownerF]; return Number.isFinite(v)?v:null;
}
// 달 목록: 월말 보관 ∪ 일별 기록이 있는 달 ∪ 이번 달(실시간). src 로 어디서 온 값인지 남긴다.
function reportTimeline(ownerF, todayKey){
  const curYm=String(todayKey).slice(0,7), archive=window._reportArchive||{}, map=new Map();
  reportMonthEnds(window._netWorthHistory, ownerF).forEach(m=>{ if(m.ym<curYm) map.set(m.ym,{ym:m.ym,date:m.date,v:m.v,entry:null,src:'daily'}); });
  Object.keys(archive).forEach(ym=>{
    if(ym>=curYm) return;
    const v=reportEntryValue(archive[ym],ownerF); if(v==null) return;
    map.set(ym,{ym,date:archive[ym].date,v,entry:archive[ym],src:'archive'});
  });
  const live=reportBuildEntry(typeof pfolioData!=='undefined'?pfolioData:[],window._balanceSheet,typeof goalData!=='undefined'?goalData:[],todayKey,typeof cbEtfDoc==='function'?cbEtfDoc():null);
  const liveV=reportEntryValue(live,ownerF);
  if(liveV!=null&&(live.holdings.length||map.size)) map.set(curYm,{ym:curYm,date:todayKey,v:liveV,entry:live,src:'live'});
  return Array.from(map.values()).sort((a,b)=>a.ym.localeCompare(b.ym));
}
// 기본 달: 이미 끝난 가장 최근 달. 끝난 달이 없으면 이번 달.
function reportDefaultYm(months, todayKey){
  if(!months.length) return null;
  const cur=String(todayKey).slice(0,7), done=months.filter(m=>m.ym<cur);
  return (done.length?done[done.length-1]:months[months.length-1]).ym;
}
// 두 시점의 보유를 소유주·증권사·계좌·티커로 맞대어 무엇이 달라졌는지 본다(거래 기록이 아니라 두 시점의 차이).
// flow = 취득원가 변화의 합(현금 포함 — 현금은 원가=평가액) → 새로 넣거나 뺀 돈의 추정. 나머지가 값이 오르내린 몫이다.
function reportHoldingDiff(prevHoldings, curHoldings, ownerF){
  if(!Array.isArray(prevHoldings)||!Array.isArray(curHoldings)) return null;
  const pick=list=>list.filter(h=>h&&(!ownerF||h.o===ownerF));
  // 티커는 거래소 접미사를 떼고 맞춘다 — 앱은 불러올 때 005930 을 005930.KS 로 고쳐 쓰므로 그대로 비교하면 같은 종목이 '새로 담음'과 '모두 팖'으로 갈린다.
  const key=h=>[h.o,h.b,h.a,cbStrip(h.t)].join('\u001f');
  const prev=new Map(pick(prevHoldings).map(h=>[key(h),h])), cur=new Map(pick(curHoldings).map(h=>[key(h),h]));
  const rows=[]; let flow=0, prevTotal=0, curTotal=0;
  prev.forEach(h=>{ prevTotal+=h.v; }); cur.forEach(h=>{ curTotal+=h.v; });
  new Set([...prev.keys(),...cur.keys()]).forEach(k=>{
    const p=prev.get(k), c=cur.get(k), ref=c||p, pq=p?p.q:0, cq=c?c.q:0, pc=p?p.c:0, cc=c?c.c:0;
    flow+=cc-pc;
    if(Math.abs(cq-pq)<=1e-9*Math.max(1,Math.abs(pq),Math.abs(cq))) return;
    let kind;
    if(ref.g==='cash') kind='cash';
    else if(!p) kind='new';
    else if(!c) kind='out';
    else if(pc>0&&Math.abs(cc-pc)<=Math.max(1,pc*0.005)) kind='split';
    else kind=cq>pq?'more':'less';
    rows.push({kind,o:ref.o,n:ref.n,t:ref.t,g:ref.g,pq,cq,dc:cc-pc,dv:(c?c.v:0)-(p?p.v:0),unknown:!!ref.u});
  });
  const order={new:0,more:1,less:2,out:3,split:4,cash:5};
  rows.sort((a,b)=>(order[a.kind]-order[b.kind])||Math.abs(b.dc||b.dv)-Math.abs(a.dc||a.dv));
  const trades=rows.filter(r=>r.kind!=='cash'&&r.kind!=='split').length;
  return {rows,trades,flow,change:curTotal-prevTotal,market:(curTotal-prevTotal)-flow,prevTotal,curTotal};
}
// 넣은 돈 vs 값이 오른 몫(2026-11-23, 사용자 결정) — 월간 결산 '무엇이 달라졌나'의 나눗셈(reportHoldingDiff)을 달마다 이어 붙인다.
// 새 계산은 없다: flow = 그 달 매입금액(현금 포함) 변화 = 새로 넣거나 뺀 돈, market = 나머지 = 값이 오르내린 몫.
// 앞 달과 그 달 모두 종목 기록(entry)이 있을 때만 나눈다 — 총액만 남은 달은 none(빗금)이고 숫자를 지어내지 않는다.
function reportPrevYm(ym){ const [y,m]=String(ym).split('-').map(Number); return m===1?`${y-1}-12`:`${y}-${String(m-1).padStart(2,'0')}`; }
function reportLastYms(todayKey, n){
  const out=[]; let ym=String(todayKey).slice(0,7);
  for(let i=0;i<n;i++){ out.unshift(ym); ym=reportPrevYm(ym); }
  return out;
}
function reportFlowSeries(tl, ownerF, yms){
  const byYm=new Map((Array.isArray(tl)?tl:[]).map(m=>[m.ym,m]));
  return (yms||[]).map(ym=>{
    const cur=byYm.get(ym), prev=byYm.get(reportPrevYm(ym)), live=!!(cur&&cur.src==='live');
    const d=cur&&prev&&cur.entry&&prev.entry?reportHoldingDiff(prev.entry.holdings,cur.entry.holdings,ownerF):null;
    return d?{ym,flow:d.flow,market:d.market,change:d.change,live}:{ym,none:true,live};
  });
}
// 진짜 내 수익률(2026-11-25 시안) — 달마다 '값이 오르내린 몫 ÷ (월초 금액 + 넣은 돈의 절반)'(수정 디츠 방식 — 넣은 날을 모르니 달 중간에
// 넣었다고 본다)으로 그 달 수익률을 내고 이어 곱한다(시간가중). 넣은 돈이 수익률을 부풀리지 않아 지수와 같은 잣대로 견줄 수 있다.
// 나눗셈은 reportFlowSeries 와 같은 reportHoldingDiff 다 — 새 계산 규칙이 아니다. 종목 기록이 없는 달은 건너뛰고(none) 사슬을 끊지 않는다.
function reportTwrSeries(tl, ownerF, yms){
  const byYm=new Map((Array.isArray(tl)?tl:[]).map(m=>[m.ym,m]));
  let cum=1, n=0;
  return (yms||[]).map(ym=>{
    const cur=byYm.get(ym), prev=byYm.get(reportPrevYm(ym)), live=!!(cur&&cur.src==='live');
    const d=cur&&prev&&cur.entry&&prev.entry?reportHoldingDiff(prev.entry.holdings,cur.entry.holdings,ownerF):null;
    const base=d?d.prevTotal+d.flow/2:0;
    if(!d||!(base>0)) return {ym,none:true,live};
    const r=d.market/base; cum*=1+r; n++;
    return {ym,r,cum:cum-1,months:n,flow:d.flow,market:d.market,start:d.prevTotal,end:d.curTotal,live};
  });
}
function reportFlowTotals(series){
  const ok=(series||[]).filter(m=>!m.none);
  return {months:ok.length,flow:ok.reduce((t,m)=>t+m.flow,0),market:ok.reduce((t,m)=>t+m.market,0),change:ok.reduce((t,m)=>t+m.change,0)};
}
// 막대 하나 = 한 달. 0 선 위로 늘어난 몫(넣은 돈 → 오른 몫), 아래로 줄어든 몫(뺀 돈 → 내린 몫)을 쌓는다. 정확한 금액은 말풍선.
function reportFlowChartHtml(series, opts){
  const o=opts||{}, list=series||[];
  const parts=m=>m.none?[]:[{k:'in',v:m.flow},{k:'mk',v:m.market}];
  const up=m=>parts(m).filter(p=>p.v>0).reduce((t,p)=>t+p.v,0), dn=m=>parts(m).filter(p=>p.v<0).reduce((t,p)=>t-p.v,0);
  const maxUp=Math.max(0,...list.map(up)), maxDn=Math.max(0,...list.map(dn)), span=(maxUp+maxDn)||1;
  const tot=reportFlowTotals(list);
  const seg=(p,base)=>`<i class="rep-flow-seg is-${p.k==='in'?(p.v<0?'out':'in'):(p.v<0?'loss':'gain')}" style="height:${(Math.abs(p.v)/base*100).toFixed(2)}%"></i>`;
  const col=m=>{
    const label=`${Number(m.ym.slice(5))}월${m.live?'(진행 중)':''}`;
    if(m.none) return `<div class="rep-flow-col is-none" role="img" aria-label="${label} · 나눌 기록 없음" data-tip="${label} · 앞 달과 이 달의 종목 기록이 함께 있어야 나눌 수 있습니다"><div class="rep-flow-up"><i class="rep-flow-seg is-none"></i></div><div class="rep-flow-dn"></div></div>`;
    const tip=`${label} · 새로 넣은 돈 ${cbSignDisp(m.flow)} · 값이 오르내린 몫 ${cbSignDisp(m.market)} · 합계 ${cbSignDisp(m.change)}`;
    const ups=parts(m).filter(p=>p.v>0), dns=parts(m).filter(p=>p.v<0);
    return `<div class="rep-flow-col${m.live?' is-live':''}" role="img" aria-label="${cbEsc(tip)}" data-tip="${cbEsc(tip)}"><div class="rep-flow-up">${maxUp>0?ups.map(p=>seg(p,maxUp)).join(''):''}</div><div class="rep-flow-dn">${maxDn>0?dns.map(p=>seg(p,maxDn)).join(''):''}</div></div>`;
  };
  const box=(k,v,cls,sub)=>`<div class="rep-flow-sum ${cls||''}"><small>${k}</small><b class="cb-num">${v}</b>${sub?`<em>${sub}</em>`:''}</div>`;
  const sums=tot.months?`<div class="rep-flow-sums">${box('기간 증감',cbSignDisp(tot.change),'',`나눌 수 있는 ${tot.months}개월`)}<span aria-hidden="true">=</span>${box('새로 넣은 돈',cbSignDisp(tot.flow),'is-in')}<span aria-hidden="true">+</span>${box('값이 오르내린 몫',cbSignDisp(tot.market),tot.market<0?'is-loss':'is-gain')}</div>`:'';
  return `<div class="rep-flow${o.compact?' is-compact':''}">${o.noSums?'':sums}
    <div class="rep-flow-chart" style="--flow-up:${(maxUp/span*100).toFixed(2)}%;--flow-dn:${(maxDn/span*100).toFixed(2)}%">${list.map(col).join('')}</div>
    <div class="rep-flow-labels" aria-hidden="true">${list.map(m=>`<span>${Number(m.ym.slice(5))}월</span>`).join('')}</div>
    <div class="rep-flow-legend"><span><i class="is-in"></i>새로 넣은 돈</span><span><i class="is-gain"></i>값이 오른 몫</span><span><i class="is-loss"></i>값이 내린 몫·뺀 돈</span><span><i class="is-none"></i>나눌 기록 없음</span></div>
  </div>`;
}
// 배당 12칸: 끝난 달은 현금 흐름에 기록된 '배당금' 수입, 이번 달 이후는 배당 엔진의 세후 예상(divHistoryOf).
function reportDividendYear(year, ownerF, todayKey){
  const curYm=String(todayKey).slice(0,7), y=String(year);
  const rec=Array(12).fill(0); let recorded=false;
  (typeof cfData!=='undefined'&&Array.isArray(cfData)?cfData:[]).forEach(e=>{
    if(!e||e.type!=='수입'||e.cat!=='배당금') return;
    const d=String(e.date||''); if(!/^\d{4}-\d{2}/.test(d)||d.slice(0,4)!==y) return;
    if(ownerF&&e.owner!==ownerF) return;
    rec[Number(d.slice(5,7))-1]+=Number(e.amt)||0; recorded=true;
  });
  const est=(typeof divHistoryYears==='function'&&divHistoryYears().map(String).includes(y))?divHistoryOf(y,ownerF||'전체').map(v=>Number(v)||0):null;
  const months=rec.map((v,i)=>{
    const ym=`${y}-${String(i+1).padStart(2,'0')}`;
    if(ym<curYm) return {v:recorded?v:null,kind:'rec'};
    return {v:est?est[i]:null,kind:'est'};
  });
  return {months,recorded,hasEst:!!est};
}
function reportRealizedYear(year, ownerF){
  const rows=(typeof monthlyPLData!=='undefined'&&Array.isArray(monthlyPLData)?monthlyPLData:[]).filter(r=>r&&String(r.month||'').slice(0,4)===String(year)&&(!ownerF||r.owner===ownerF));
  return {count:rows.length,sum:rows.reduce((s,r)=>s+(Number(r.amt)||0),0)};
}

// ── 그리기 도우미 ──
function reportQty(q){ return Number(q).toLocaleString('ko-KR',{maximumFractionDigits:4}); }
function reportBar(label,width,right,color,amount){
  return `<div class="rep-bar"><span>${cbEsc(label)}</span><i style="--p:${Math.max(0,Math.min(100,width)).toFixed(1)}%;--c:${color}"></i><b>${right}</b><em>${amount}</em></div>`;
}
function reportDiffAmt(v){ return `<b class="${v<0?'rep-dn':'rep-up'}">${v>0?'+':''}${cbDisp(v)}</b>`; }
function reportSign(p,d=1){ return (p>0?'+':'')+p.toFixed(d)+'%'; }
function reportTrendSvg(points){
  if(points.length<2) return '';
  const w=520,h=190,pad=14,vals=points.map(m=>m.v),mn=Math.min(...vals),mx=Math.max(...vals),span=mx-mn||1;
  const pts=points.map((m,i)=>[pad+i*(w-2*pad)/(points.length-1),h-30-(m.v-mn)/span*(h-30-pad)]);
  const d=pts.map((p,i)=>(i?'L':'M')+p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' ');
  const a=points[0],z=points[points.length-1];
  return `<svg class="rep-trend" viewBox="0 0 ${w} ${h}" role="img" aria-label="${reportYmLabel(a.ym)}부터 ${reportYmLabel(z.ym)}까지 월말 투자자산 추이">
    <path d="${d}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${pts.map((p,i)=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${i===pts.length-1?5.5:2.8}" fill="currentColor"/>`).join('')}
    <text x="${pts[0][0]}" y="${h-6}" font-size="12" fill="currentColor">${Number(a.ym.slice(5))}월</text>
    <text x="${pts[pts.length-1][0]}" y="${h-6}" font-size="12" fill="currentColor" text-anchor="end">${Number(z.ym.slice(5))}월</text></svg>`;
}
const REPORT_DIFF_LABEL={new:'새로 담음',more:'더 삼',less:'줄임',out:'모두 팖',split:'분할·병합으로 보임',cash:'현금'};
function reportDiffHtml(diff, limit){
  if(!diff.rows.length) return '<p class="rep-note">보유 종목과 현금 잔액에 변화가 없었습니다.</p>';
  const rows=diff.rows.slice(0,limit||12);
  return `<ul class="rep-diff">${rows.map(r=>{
    const qty=r.kind==='cash'?reportDiffAmt(r.dv):`${reportQty(r.pq)} → ${reportQty(r.cq)}`;
    const money=r.kind==='cash'||r.kind==='split'?'':(r.unknown?'<em>취득가 미상</em>':`<em>원가 ${r.dc>0?'+':''}${cbDisp(r.dc)}</em>`);
    return `<li class="is-${r.kind}"><span class="rep-diff-tag">${REPORT_DIFF_LABEL[r.kind]}</span><b>${cbEsc(r.n)}</b><small>${cbEsc(r.o)}</small><span class="rep-diff-qty">${qty}</span>${money}</li>`;
  }).join('')}</ul>${diff.rows.length>rows.length?`<p class="rep-note">그 밖에 ${diff.rows.length-rows.length}건이 더 있습니다.</p>`:''}`;
}
// 표지 한 줄(2026-12-02 재설계, 사용자 결정) — '무엇이 달라졌나'의 나눗셈(reportHoldingDiff)을 표지 맨 위로 올린다:
// 한 줄 문장 + 두 조각 막대(새로 넣은 돈 | 값이 오르내린 몫) + 두 금액. 새 계산은 없다. 예전 3장의 나눗셈 막대(reportSplitBars)는
// 표지와 같은 숫자라 없앴다. change 는 1장 '지난달 말보다'와 같은 총액 차이이고, market = change − flow 라 두 조각의 합이 문장 금액과 같다.
// flow 가 null 이면(넣은 돈을 나눌 수 없는 기간) 문장만 그린다 — 나눌 수 없는 금액을 지어내지 않는다.
function reportCoverSplitHtml(lead, change, flow, note){
  if(flow==null) return `<p class="rep-cover-say">${lead} <span data-rep-count>${cbDisp(Math.abs(change))}</span> ${change<0?'줄었습니다':'늘었습니다'}</p>${note?`<p class="rep-cover-note">${note}</p>`:''}`;
  const market=change-flow, tot=Math.abs(flow)+Math.abs(market), dn=market<0;
  const seg=(cls,v)=>Math.abs(v)>0?`<i class="${cls}" style="flex:${(Math.abs(v)/tot).toFixed(4)}"></i>`:'';
  return `<p class="rep-cover-say">${lead} <span data-rep-count>${cbDisp(Math.abs(change))}</span> ${change<0?'줄었습니다':'늘었습니다'}</p>
    ${tot>0?`<div class="rep-cover-split" role="img" aria-label="새로 넣은 돈 ${cbSignDisp(flow)}, 값이 ${dn?'내린':'오른'} 몫 ${cbSignDisp(market)}">${seg('is-in',flow)}${seg(dn?'is-dn':'is-up',market)}</div>`:''}
    <div class="rep-cover-legend"><div><i class="is-in"></i>${flow<0?'뺀 돈':'새로 넣은 돈'}<b class="cb-num" data-rep-count>${cbSignDisp(flow)}</b></div><div><i class="${dn?'is-dn':'is-up'}"></i>값이 ${dn?'내린':'오른'} 몫<b class="cb-num" data-rep-count style="${cbGainStyle(market,false)}">${cbSignDisp(market)}</b></div></div>
    ${note?`<p class="rep-cover-note">${note}</p>`:''}`;
}
// 장마다 큰 바탕 글자(표지 = 연도·달, 장 = 번호) — 장식이라 읽지 않는다. 스크롤의 30% 속도로 움직인다(reportMount).
function reportWm(t){ return `<span class="rep-wm" aria-hidden="true">${cbEsc(t)}</span>`; }
// 연간 '올해의 장면'·'한 장 요약'(2026-12-06 시안 '굿') — 뒤 장들이 이미 보여 주는 값만 다시 모은다(새 계산 없음).
// o = {year, who, grew, flowFull, flow, market, top:{n,pct}|null, goals:[{name,p}], goalNo, div:{v,label}|null, rz:{count,sum}}
// 값을 모르는 칸은 그리지 않는다. 늘어난 돈이 없으면(기록 한 달) 두 장 모두 빈 문자열.
function reportYearStory(o){
  if(o.grew==null) return {hi:'',sum:''};
  const up=o.grew>=0, word=up?'늘어난':'줄어든', money=v=>`<span data-rep-count>${cbDisp(Math.abs(v))}</span>`;
  const done=(o.goals||[]).filter(g=>g.p>=100);
  const tiles=[`<div class="rep-tile"><span>한 해 동안 ${word} 투자자산</span><b class="cb-num ${up?'rep-up':'rep-dn'}">${money(o.grew)}</b><em>${o.flowFull?`새로 넣은 돈 ${cbSignDisp(o.flow)} · 값이 ${o.market<0?'내린':'오른'} 몫 ${cbSignDisp(o.market)}`:'달마다 나눈 값은 2장에 있습니다'}</em></div>`];
  if(o.top) tiles.push(`<div class="rep-tile"><span>수익률이 가장 높은 종목</span><b>${cbEsc(o.top.n)}</b><em class="${o.top.pct<0?'rep-dn':'rep-up'}">산 값보다 ${reportSign(o.top.pct*100,0)}</em></div>`);
  if(o.goals&&o.goals.length) tiles.push(`<div class="rep-tile"><span>다 채운 목표</span><b>${done.length?cbEsc(done[0].name):'아직 없음'}</b><em>${o.goals.length}개 중 ${done.length}개${o.goalNo?` · 자세히는 ${o.goalNo}장`:''}</em></div>`);
  const hi=`<section class="rep-page rep-chapter rep-hi" data-rep-page="올해의 장면" aria-labelledby="repy-hi"><div class="rep-hi-in">
    <p class="rep-no">올해의 장면</p><h2 id="repy-hi" class="rep-hi-h">${o.year}년을 ${tiles.length===3?'세':tiles.length===2?'두':'한'} 장면으로</h2><div class="rep-tiles">${tiles.join('')}</div></div></section>`;
  const cells=[];
  if(o.flowFull){ cells.push([o.flow<0?'뺀 돈':'새로 넣은 돈',cbSignDisp(o.flow),'']); cells.push([`값이 ${o.market<0?'내린':'오른'} 몫`,cbSignDisp(o.market),o.market<0?'rep-dn':'rep-up']); }
  if(o.div) cells.push([o.div.label,cbDisp(o.div.v),'']);
  if(o.rz&&o.rz.count) cells.push(['실현손익',cbSignDisp(o.rz.sum),o.rz.sum<0?'rep-dn':'rep-up']);
  const sum=`<section class="rep-page rep-chapter rep-sum" data-rep-page="한 장 요약" aria-labelledby="repy-sum"><div class="rep-sum-in">
    <div class="rep-card"><p class="rep-card-k">${o.who} · ${o.year}년 결산</p><b id="repy-sum" class="rep-card-big cb-num ${up?'rep-up':'rep-dn'}">${money(o.grew)}</b><p class="rep-card-s">투자자산이 이만큼 ${up?'늘었습니다':'줄었습니다'}</p>
    ${cells.length?`<div class="rep-card-grid">${cells.map(([k,v,c])=>`<div><span>${k}</span><b class="cb-num ${c}" data-rep-count>${v}</b></div>`).join('')}</div>`:''}
    <p class="rep-card-f">숫자는 모두 앞 장에 나온 값입니다</p></div>
    <button type="button" class="cb-btn rep-sum-print" onclick="reportPrint()">인쇄·PDF로 남기기</button></div></section>`;
  return {hi,sum};
}
function reportChapter(id,no,title,badge,tone,prose,figure,flip){
  return `<section class="rep-page rep-chapter ${tone||''}${flip?' is-flip':''}" data-rep-page="${cbEsc(title)}" aria-labelledby="${id}-h${no}">${reportWm(String(no).padStart(2,'0'))}<div class="rep-inner">
      <div class="rep-prose"><p class="rep-no">${no}장</p><h2 id="${id}-h${no}"><span class="rep-title">${title}</span> ${badge||''}</h2>${prose}</div>
      <div class="rep-figure">${figure}</div></div></section>`;
}
// 화면에 붙이기: 스크롤 위치 유지(시세 갱신 재렌더) + 장 표시(점) + 현재 장 추적.
function reportMount(viewId, pages){
  const el=document.getElementById('cb-'+viewId); if(!el) return;
  const keep=_reportScroll[viewId]===true?el.scrollTop:0;
  // 장 들어오기(2026-12-06 '굿'): 처음 화면에 들어온 장만 글이 떠오르고 막대가 자라고 숫자가 올라간다. 한 번 본 장은
  // 시세 갱신·소유주 바꾸기 재렌더에 다시 돌지 않는다. 메뉴로 다시 들어오거나(is-entering) 달·해를 바꾸면(keep=0) 처음부터.
  if(keep===0||!_reportSeen[viewId]||document.getElementById('view-'+viewId)?.classList.contains('is-entering')) _reportSeen[viewId]=new Set();
  const seen=_reportSeen[viewId], still=reportStill();
  el.classList.add('rep-scroll');
  const titles=[...pages.matchAll(/data-rep-page="([^"]*)"/g)].map(m=>m[1]);
  el.innerHTML=`<nav class="rep-dots" aria-label="장 이동"><i class="rep-rail" aria-hidden="true"><i></i></i>${titles.map((t,i)=>`<button type="button" data-rep-dot="${i}" onclick="reportGo('${viewId}',${i})"${i===0?' aria-current="true"':''}><span>${t}</span></button>`).join('')}</nav>${pages}`;
  el.querySelectorAll('.rep-page').forEach((p,i)=>{
    if(!still&&!seen.has(i)) p.classList.add('rep-wait');
    p.querySelectorAll('.rep-months>i,.rep-flow-col,.rep-bar,.rep-goals>div,.rep-tile,.rep-card-grid>div').forEach((x,k)=>x.style.setProperty('--k',k));
  });
  // 바탕 글자 시차 — 스크롤의 30% 속도. 움직임 줄이기에서는 제자리.
  if(!el._repWm){ el._repWm=true; let raf=0; el.addEventListener('scroll',()=>{ if(raf||reportStill()) return; raf=requestAnimationFrame(()=>{ raf=0; reportWmShift(el); }); },{passive:true}); }
  const fit=()=>{ if(el.clientHeight>200) el.style.setProperty('--rep-h',el.clientHeight+'px'); };
  // 헤더 높이가 바뀌면(소유주 탭 줄바꿈·사이드바 접기) 스크롤 영역 높이도 바뀐다 — 장 높이를 그 값에 다시 맞춘다.
  fit(); if(!el._repFit){ el._repFit=true; if(typeof ResizeObserver==='function') new ResizeObserver(()=>{ if(el.classList.contains('rep-scroll')) fit(); }).observe(el); else window.addEventListener('resize',fit); }
  // 휠 한 칸에 한 장. 스냅만 두면 작은 휠 한 칸은 제자리로 되돌아가 '안 넘어가는' 것처럼 보인다.
  // 장 안에서 스스로 스크롤되는 목록(보유 변화)은 그 목록이 끝까지 갔을 때만 장을 넘긴다. 좁은 화면(스냅 해제)에서는 손대지 않는다.
  if(!el._repWheel){ el._repWheel=true; el.addEventListener('wheel',e=>{
    if(!el.classList.contains('rep-scroll')||getComputedStyle(el).scrollSnapType.indexOf('mandatory')<0||e.ctrlKey||Math.abs(e.deltaY)<4||Math.abs(e.deltaX)>Math.abs(e.deltaY)) return;
    const inner=e.target.closest&&e.target.closest('.rep-diff');
    if(inner&&inner.scrollHeight>inner.clientHeight+1){ const down=e.deltaY>0; if(down?inner.scrollTop+inner.clientHeight<inner.scrollHeight-1:inner.scrollTop>0) return; }
    e.preventDefault();
    if(el._repLock&&Date.now()<el._repLock) return;
    const pages=[...el.querySelectorAll('.rep-page')], top=el.scrollTop;
    let cur=0; pages.forEach((p,i)=>{ if(p.offsetTop<=top+4) cur=i; });
    const next=Math.max(0,Math.min(pages.length-1,cur+(e.deltaY>0?1:-1)));
    el._repLock=Date.now()+650;
    if(next!==cur) reportGo(viewId,next);
  },{passive:false}); }
  el.scrollTop=keep; _reportScroll[viewId]=true;
  if(!still) reportWmShift(el);
  _reportObserver[viewId]?.disconnect?.();
  const all=[...el.querySelectorAll('.rep-page')], nav=el.querySelector('.rep-dots');
  const enter=(p,i)=>{ seen.add(i); if(!p.classList.contains('rep-wait')) return; p.classList.remove('rep-wait'); p.classList.add('rep-in'); reportCountUp(p); };
  if(typeof IntersectionObserver==='function'){
    const io=new IntersectionObserver(es=>es.forEach(e=>{
      if(!e.isIntersecting) return;
      const idx=all.indexOf(e.target);
      el.querySelectorAll('[data-rep-dot]').forEach((b,i)=>{ if(i===idx) b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current'); });
      if(nav) nav.style.setProperty('--prog',all.length>1?(idx/(all.length-1)).toFixed(3):'0');
      enter(e.target,idx);
    }),{root:el,threshold:0.55});
    all.forEach(s=>io.observe(s));
    _reportObserver[viewId]=io;
  } else all.forEach(enter);
}
// 움직임 줄이기·금액 가리기에서는 장 들어오기를 하지 않는다(처음부터 다 보인다).
function reportStill(){
  return (typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches)||(typeof _amountPrivacyEnabled!=='undefined'&&!!_amountPrivacyEnabled);
}
function reportWmShift(el){
  const top=el.scrollTop;
  el.querySelectorAll('.rep-page>.rep-wm').forEach(w=>{ w.style.transform=`translateY(${((w.parentNode.offsetTop-top)*-0.3).toFixed(1)}px)`; });
}
// 장 안의 큰 금액([data-rep-count])을 0 에서 제 값까지 — 홈 카운트업(cbCountUpParts·cbCountUpText)과 같은 글자 처리.
function reportCountUp(page){
  if(reportStill()||typeof requestAnimationFrame!=='function'||typeof cbCountUpParts!=='function') return;
  const items=[...page.querySelectorAll('[data-rep-count]')].map(n=>{
    if(n.childNodes.length!==1||n.firstChild.nodeType!==3) return null;
    const parts=cbCountUpParts(n.textContent); return parts?{n,parts,final:n.textContent}:null;
  }).filter(Boolean);
  if(!items.length) return;
  const t0=performance.now(), D=REPORT_COUNT_MS;
  const tick=now=>{ const q=(now-t0)/D, done=q>=1||reportStill();
    items.forEach(x=>{ if(x.n.isConnected) x.n.textContent=done?x.final:cbCountUpText(x.parts,q); });
    if(!done) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
const REPORT_COUNT_MS=1100;   // 장 하나에 한 번 — 글이 떠오르는 시간(--dur-page)과 막대가 다 자라는 시간 사이
function reportGo(viewId, idx){
  const el=document.getElementById('cb-'+viewId), page=el&&el.querySelectorAll('.rep-page')[idx];
  if(page) el.scrollTo({top:page.offsetTop,behavior:(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)?'auto':'smooth'});
}
function reportHeadPick(id,label,options,current,fn){
  return options.length?`<label class="rep-month-pick" for="${id}">${label}<select id="${id}" onchange="${fn}(this.value)">${options.map(o=>`<option value="${o.value}"${o.value===current?' selected':''}>${cbEsc(o.label)}</option>`).join('')}</select></label>`:'';
}
// 상장된 곳 기준으로 남은 지난 결산(clsBasis 없음)의 자산군 — 보관된 종목(holdings)을 홈 '자산 배분'과 같은
// cbCountrySplitDoc(지금 ETF 구성)로 다시 나눈다(2026-12-08 소연 '미국 주식 비중은 홈 자산 배분과 같은 로직').
// 종목 기록이 없거나 합이 총액과 어긋나면(1원 넘게) null — 그때는 보관된 값을 그대로 쓴다.
function reportCountryCls(entry, doc){
  if(!entry||entry.clsBasis==='country'||!Array.isArray(entry.holdings)||!entry.holdings.length||typeof cbCountrySplitDoc!=='function') return null;
  const cls={'전체':{}}; let sum=0;
  entry.holdings.forEach(h=>{
    if(!h||!(Number(h.v)>0)) return;
    const v=Number(h.v), owner=h.o||'본인';
    const parts=cbCountrySplitDoc({tkr:h.t,name:h.n},doc,h.g).parts;
    Object.keys(parts).forEach(c=>{ ['전체',owner].forEach(k=>{ (cls[k]=cls[k]||{})[c]=(cls[k][c]||0)+v*parts[c]; }); });
    sum+=v;
  });
  if(Math.abs(sum-(Number(entry.total)||0))>Math.max(1,entry.holdings.length)) return null;
  return Object.fromEntries(Object.entries(cls).map(([k,m])=>[k,Object.fromEntries(Object.entries(m).map(([c,v])=>[c,Math.round(v)]))]));
}
// 구성·손익·목표 장(월간·연간 공용). entry 가 없으면 빈 문자열.
function reportEntryChapters(id, startNo, entry, ownerF, basisBadge, flipStart){
  if(!entry) return {html:'',count:0};
  const key=ownerF||'전체', out=[]; let no=startNo, flip=flipStart;
  const redone=reportCountryCls(entry, typeof cbEtfDoc==='function'?cbEtfDoc():null);
  const basis=entry.clsBasis==='country'?'실제 투자 국가':redone?'실제 투자 국가(지금 ETF 구성으로 다시 나눔)':'상장된 곳';
  const cls=(redone||entry.cls||{})[key]||{}, total=reportEntryValue(entry,ownerF)||0;
  const clsRows=REPORT_CLS_ORDER.filter(k=>cls[k]>0).map(k=>({k,v:cls[k],p:total>0?cls[k]/total*100:0})).sort((a,b)=>b.v-a.v);
  if(clsRows.length){
    const mx=Math.max(1,...clsRows.map(x=>x.p)), cash=clsRows.find(x=>x.k==='cash');
    const owners=Object.entries(entry.byOwner||{}).map(([k,v])=>({k,p:entry.total>0?v/entry.total*100:0})).sort((a,b)=>b.p-a.p);
    out.push(reportChapter(id,no++,'어디에 있는가',basisBadge,'',
      `<p>${clsRows.slice(0,2).map(x=>`${cbEsc((CB_CLS[x.k]||{}).label||x.k)} <b>${x.p.toFixed(0)}%</b>`).join(', ')} 순으로 큽니다.${cash?` 현금은 <b>${cash.p.toFixed(0)}%</b>입니다.`:''}</p>${ownerF||!owners.length?'':`<p>소유주별로는 ${owners.map(o=>`${cbEsc(o.k)} <b>${o.p.toFixed(0)}%</b>`).join(', ')}입니다.</p>`}`,
      `<div class="rep-bars">${clsRows.map(x=>reportBar((CB_CLS[x.k]||{}).label||x.k,x.p/mx*100,x.p.toFixed(1)+'%',(CB_CLS[x.k]||{}).color||'var(--acc)',cbDisp(x.v))).join('')}</div><p class="rep-cap">자산군별 비중과 평가액 · 주식은 ${basis} 기준</p>`,flip)); flip=!flip;
  }
  return {html:out.join(''),count:out.length,flip};
}
// 종목 수익률 순서(현금·취득가 모르는 자산 제외) — 손익 장의 막대와 '올해의 장면'의 첫째 종목이 같은 목록을 쓴다.
function reportPlRank(entry,ownerF){
  return ((entry&&entry.holdings)||[]).filter(h=>(!ownerF||h.o===ownerF)&&h.g!=='cash'&&!h.u&&h.c>0).map(h=>({n:h.n,gain:h.v-h.c,pct:(h.v-h.c)/h.c})).sort((a,b)=>b.pct-a.pct);
}
function reportPlChapter(id,no,entry,ownerF,basisBadge,flip,extraProse){
  const pl=((entry&&entry.pl)||{})[ownerF||'전체']; if(!pl) return '';
  const hs=reportPlRank(entry,ownerF);
  const top=hs.slice(0,3), bottom=hs.length>3?hs.slice(-Math.min(3,hs.length-3)):[], rank=[...top,...bottom], mx=Math.max(0.0001,...rank.map(r=>Math.abs(r.pct)));
  return reportChapter(id,no,'얼마나 불었는가',basisBadge,'',
    `<p>넣은 돈 대비 평가손익은 ${reportDiffAmt(pl.gain)}${pl.cost>0?` (<b>${reportSign(pl.gain/pl.cost*100)}</b>)`:''}입니다.</p>${extraProse||''}<p class="rep-note">현금과 취득가를 모르는 자산은 뺐습니다.</p>`,
    rank.length?`<div class="rep-bars">${rank.map(r=>reportBar(r.n,Math.abs(r.pct)/mx*100,`<span class="${r.pct<0?'rep-dn':'rep-up'}">${reportSign(r.pct*100,0)}</span>`,r.pct<0?'var(--dn)':'var(--up)',cbDisp(r.gain))).join('')}</div><p class="rep-cap">수익률 위 ${top.length}종목${bottom.length?`과 아래 ${bottom.length}종목`:''}</p>`:'<p class="rep-note">종목별 기록이 남아 있지 않은 달입니다.</p>',flip);
}
function reportDivChapter(id,no,year,ownerF,todayKey,focusIdx,flip){
  const dv=reportDividendYear(year,ownerF,todayKey), vals=dv.months.map(m=>m.v||0), sum=vals.reduce((s,v)=>s+v,0), mx=Math.max(1,...vals);
  if(!dv.recorded&&!dv.hasEst) return '';
  const f=focusIdx!=null?dv.months[focusIdx]:null;
  const recSum=dv.months.reduce((t,m)=>t+(m.kind==='rec'&&m.v?m.v:0),0), estSum=dv.months.reduce((t,m)=>t+(m.kind==='est'&&m.v?m.v:0),0);
  const yearLine=estSum>0?`${year}년은 기록 <b>${cbDisp(recSum)}</b>에 남은 달 예상 <b>${cbDisp(estSum)}</b>을 더해 <b>${cbDisp(sum)}</b>쯤입니다.`:`${year}년 현금 흐름에 기록된 배당금은 모두 <b>${cbDisp(sum)}</b>입니다.`;
  const lead=f?(f.v==null?`<p>${focusIdx+1}월 배당금은 현금 흐름에 기록이 없습니다. ${yearLine}</p>`
    :`<p>${focusIdx+1}월 배당금은 ${f.kind==='est'?`<b>${cbDisp(f.v)}</b>쯤으로 예상합니다`:`현금 흐름에 <b>${cbDisp(f.v)}</b> 기록돼 있습니다`}. ${yearLine}</p>`):`<p>${yearLine}</p>`;
  return reportChapter(id,no,'배당',`<span class="rep-badge is-now">${year}년</span>`,'',
    `${lead}<p class="rep-note">끝난 달은 현금 흐름에 기록된 배당금 수입이라, 기록하지 않은 달은 0으로 보입니다. 이번 달부터는 과거 지급 주기와 지금 보유 수량으로 계산한 세후 추정이며 확정된 지급이 아닙니다.</p>`,
    `<div class="rep-months" role="img" aria-label="${year}년 월별 배당">${dv.months.map((m,i)=>`<i class="${i===focusIdx?'is-cur ':''}${m.kind==='est'?'is-est':''}" style="--h:${((m.v||0)/mx*100).toFixed(1)}%" title="${i+1}월"></i>`).join('')}</div><div class="rep-months-l" aria-hidden="true">${dv.months.map((_,i)=>`<span class="${i===focusIdx?'is-cur':''}">${i+1}</span>`).join('')}</div><p class="rep-cap">월별 배당 · 빗금은 예상</p>`,flip);
}
function reportGoalChapter(id,no,entry,basisBadge){
  const goals=((entry&&entry.goals)||[]).map(g=>({...g,p:g.target>0?Math.min(100,Math.max(0,g.now)/g.target*100):0}));
  if(!goals.length) return '';
  const done=goals.filter(g=>g.p>=100).length;
  return reportChapter(id,no,'목표까지',basisBadge,'',
    `<p>목표 ${goals.length}개 가운데 <b>${done}개</b>를 채웠습니다.</p><p class="rep-note">목표는 가족이 함께 쓰는 값이라 소유주를 바꿔도 같습니다. 고치려면 투자 계획 &gt; 목표로 갑니다.</p>`,
    `<div class="rep-goals">${goals.map(g=>`<div><h3><span>${cbEsc(g.name)}</span><span>${g.p.toFixed(0)}%</span></h3><i style="--p:${g.p.toFixed(1)}%"></i><p>${g.p>=100?'목표 금액을 채웠습니다.':`${cbDisp(g.now)} / ${cbDisp(g.target)}`}</p></div>`).join('')}</div>`);
}

// 표지 핵심 숫자 4개(2026-11-23) — 뒤 장들이 이미 보여 주는 값을 미리 꺼낼 뿐 새 계산은 없다:
// 월말(오늘) 투자자산 = cur.v, 앞 달 대비 = cur.v - prev.v, 이 달 배당 = reportDividendYear 의 그 달 값(끝난 달은 기록, 이번 달은 추정),
// 목표 = entry.goals 의 달성 개수(reportGoalChapter 와 같은 판정).
// split = 표지 한 줄(reportCoverSplitHtml)을 그렸는지 — 그렸으면 같은 숫자인 '전월 대비' 칸을 빼고, 기준일 글자를 끝에 붙인다.
function reportCoverStats(cur,prev,adjacent,ownerF,todayKey,live,split,basisText){
  const cell=(k,v,sub,style)=>`<div><small>${k}</small><b class="cb-num"${style?` style="${style}"`:''}>${v}</b>${sub?`<em>${sub}</em>`:''}</div>`;
  const out=[cell(live?'오늘 투자자산':'월말 투자자산',cbDisp(cur.v))];
  if(prev&&!split){ const d=cur.v-prev.v; out.push(cell(adjacent?'전월 대비':reportYmLabel(prev.ym)+' 대비',cbSignDisp(d),'입금 포함 · 수익률 아님',cbGainStyle(d,false))); }
  const m=reportDividendYear(cur.ym.slice(0,4),ownerF,todayKey).months[Number(cur.ym.slice(5))-1];
  if(m&&m.v!=null) out.push(cell(m.kind==='est'?'이 달 배당(예상)':'이 달 배당(기록)',cbDisp(m.v)));
  const goals=(cur.entry&&cur.entry.goals)||[];
  if(goals.length) out.push(cell('목표 진행',`${goals.length}개 중 ${goals.filter(g=>g.target>0&&g.now>=g.target).length}개 달성`,'가구 전체'));
  if(basisText) out.push(`<div class="rep-cover-basis">${basisText}</div>`);
  return `<div class="rep-cover-stats">${out.join('')}</div>`;
}
// 연간 표지 핵심 숫자(2026-11-23) — 월간 표지(reportCoverStats)와 같은 방식으로 뒤 장의 값만 꺼낸다:
// 연말(오늘) 투자자산 = last.v, 연초 대비 = last.v - start.v('한 해 동안 얼마나 늘었나' 장과 같은 두 점),
// 올해 배당 = reportDividendYear 의 12달 합(끝난 달 기록 + 남은 달 예상, 배당 장과 같은 값), 실현손익 = reportRealizedYear.
// 올해 배당 한 칸(연간 표지·한 장 요약이 같이 쓴다) — 12달 합(끝난 달 기록 + 남은 달 예상), 값이 하나도 없으면 null.
function reportYearDivCell(year,ownerF,todayKey){
  const vals=reportDividendYear(year,ownerF,todayKey).months.filter(m=>m.v!=null); if(!vals.length) return null;
  const est=vals.some(m=>m.kind==='est'), rec=vals.some(m=>m.kind==='rec');
  return {v:vals.reduce((t,m)=>t+(Number(m.v)||0),0),label:est&&!rec?'올해 배당(예상)':'올해 배당',sub:est&&rec?'기록 + 남은 달 예상':(est?'세후 추정':'현금 흐름 기록')};
}
function reportYearCoverStats(year,start,last,base,ongoing,ownerF,todayKey,split,basisText){
  const cell=(k,v,sub,style)=>`<div><small>${k}</small><b class="cb-num"${style?` style="${style}"`:''}>${v}</b>${sub?`<em>${sub}</em>`:''}</div>`;
  const out=[cell(ongoing?'오늘 투자자산':'연말 투자자산',cbDisp(last.v))];
  if(start&&start!==last&&!split){ const d=last.v-start.v; out.push(cell(base?'연초 대비':reportYmLabel(start.ym)+' 대비',cbSignDisp(d),'입금 포함 · 수익률 아님',cbGainStyle(d,false))); }
  const dc=reportYearDivCell(year,ownerF,todayKey); if(dc) out.push(cell(dc.label,cbDisp(dc.v),dc.sub));
  const rz=reportRealizedYear(year,ownerF);
  if(rz.count) out.push(cell('실현손익',cbSignDisp(rz.sum),`매도 확정 ${rz.count}건`,cbGainStyle(rz.sum,false)));
  if(basisText) out.push(`<div class="rep-cover-basis">${basisText}</div>`);
  return `<div class="rep-cover-stats">${out.join('')}</div>`;
}
// ── 월간 ──
// 인쇄·PDF(2026-11-25 시안) — 장 하나가 종이 한 장(A4 가로). 종이는 흰 바탕이라 지금 테마와 상관없이
// 라이트 토큰으로 찍고(테마 속성만 잠깐 떼고) 인쇄 창이 닫히면 되돌린다. 저장된 테마 설정은 건드리지 않는다.
// PDF 는 인쇄 창의 'PDF로 저장'으로 만든다 — 앱이 파일을 따로 만들지 않는다(서버로 보내지 않는다).
const REPORT_PRINT_BTN='<button type="button" class="cb-btn rep-print-btn" onclick="reportPrint()" title="장마다 한 쪽씩 인쇄합니다. 인쇄 창에서 PDF로 저장할 수 있습니다.">인쇄·PDF</button>';
function reportPrint(){
  // 아직 안 본 장도 종이에는 다 찍혀야 한다 — 들어오기 전 상태(글 숨김·막대 0)를 걷어 낸다.
  document.querySelectorAll('.rep-page.rep-wait').forEach(p=>{ p.classList.remove('rep-wait'); p.classList.add('rep-in'); });
  const theme=document.body.getAttribute('data-theme');
  if(theme) document.body.removeAttribute('data-theme');
  document.body.classList.add('rep-printing');
  const done=()=>{ window.removeEventListener('afterprint',done); document.body.classList.remove('rep-printing'); if(theme) document.body.setAttribute('data-theme',theme); };
  window.addEventListener('afterprint',done);
  window.print();
}
function cbRenderReport(){
  const el=document.getElementById('cb-report2'); if(!el) return;
  const ownerF=finOwnerF(_reportOwner), todayKey=finLocalDateKey(new Date()), curYm=todayKey.slice(0,7);
  const tl=reportTimeline(ownerF,todayKey), who=ownerF?cbEsc(ownerF):'가족 전체';
  const ym=tl.some(m=>m.ym===_reportYm)?_reportYm:reportDefaultYm(tl,todayKey);
  const idx=tl.findIndex(m=>m.ym===ym), cur=idx>=0?tl[idx]:null, prev=idx>0?tl[idx-1]:null;
  // 달 선택 목록에서 보유 변화가 있었던 달에 점을 찍는다.
  const changed=new Set(); tl.forEach((m,i)=>{ const p=tl[i-1]; if(!p||!m.entry||!p.entry) return; const d=reportHoldingDiff(p.entry.holdings,m.entry.holdings,ownerF); if(d&&d.trades) changed.add(m.ym); });
  cbSetHead('조회 전용 · 지난 달은 월말 종가 기록',
    cbOwnerBtns(_reportOwner,'reportOwner')+reportHeadPick('rep-month','결산 달',tl.slice().reverse().map(m=>({value:m.ym,label:reportYmLabel(m.ym)+(m.ym===curYm?' (진행 중)':'')+(changed.has(m.ym)?' ●':'')})),ym,'reportMonth')+(cur?REPORT_PRINT_BTN:''));
  if(!cur){
    el.classList.remove('rep-scroll');
    el.innerHTML=`<div class="cb-panel">${cbEmptyHtml(`${who}의 결산 기록이 아직 없습니다`,'보유 자산을 등록하면 이번 달부터 볼 수 있고, 월말 기록은 매일 자동으로 남습니다.',[CB_EMPTY_ADD])}</div>`;
    return;
  }
  const live=cur.src==='live', mLabel=reportYmLabel(cur.ym), mShort=Number(cur.ym.slice(5))+'월', day=Number(cur.date.slice(8));
  const basis=live?'<span class="rep-badge is-now">진행 중 · 오늘 기준</span>':`<span class="rep-badge">${mShort} ${day}일 종가 기준</span>`;
  const adjacent=prev&&reportYmNext(prev.ym)===cur.ym;
  const prevLine=prev?`${adjacent?(live?'지난달 말':'한 달 전')+'보다':reportYmLabel(prev.ym)+' 말보다'} ${reportDiffAmt(cur.v-prev.v)} ${cur.v-prev.v<0?'줄었습니다':'늘었습니다'}.`:'비교할 앞 달 기록이 없습니다.';
  const yearFirst=tl.find(m=>m.ym.slice(0,4)===cur.ym.slice(0,4));
  const yLine=(yearFirst&&yearFirst.ym!==cur.ym)?` ${cur.ym.slice(0,4)}년 첫 기록(${Number(yearFirst.ym.slice(5))}월)보다는 ${reportDiffAmt(cur.v-yearFirst.v)}입니다.`:'';
  // 무엇이 달라졌나(표지 한 줄과 3장이 함께 쓴다) — 앞 달·이 달 모두 종목 기록이 있을 때만 나눈다.
  const prevEntry=prev&&prev.entry, diff=prevEntry&&cur.entry?reportHoldingDiff(prevEntry.holdings,cur.entry.holdings,ownerF):null;
  const split=diff?reportCoverSplitHtml(`${adjacent?`${mShort} 한 달 동안`:`${reportYmLabel(prev.ym)} 말보다`}`,cur.v-prev.v,diff.flow,'넣은 돈 = 매입금액 변화(현금 포함) · 나머지가 값 변동 · 수익률이 아닙니다'):'';
  const pages=[];
  pages.push(`<section class="rep-page rep-cover" data-rep-page="표지">${reportWm(mShort)}<div class="rep-inner"><p class="rep-kicker">${who} · 월간 결산</p><h1>${mLabel}</h1>
    ${split}${reportCoverStats(cur,prev,adjacent,ownerF,todayKey,live,!!split,live?'진행 중 · 오늘 기준':`${mShort} ${day}일 종가 기준`)}<p class="rep-scroll-hint" aria-hidden="true">아래로 스크롤하면 다음 장으로 넘어갑니다</p></div></section>`);
  let no=1, flip=false;
  pages.push(reportChapter('rep',no++,'얼마인가',basis,'',
    `<p>${live?'오늘':mLabel+' 말'} ${who}의 투자자산은 <b>${cbDisp(cur.v)}</b>입니다. ${prevLine}${yLine}</p><p class="rep-note">새로 넣은 돈과 값이 오른 몫이 함께 들어 있어 수익률이 아닙니다.</p>`,
    `${reportTrendSvg(tl.slice(0,idx+1).slice(-12))||'<p class="rep-note">두 달 이상 쌓이면 추이 선을 그립니다.</p>'}<p class="rep-cap">월말 투자자산 · 기록이 있는 달만</p>`));
  if(!cur.entry){
    pages.push(`<section class="rep-page rep-chapter" data-rep-page="기록 없음"><div class="rep-inner is-single"><div class="rep-prose"><h2>이 달은 총액만 남아 있습니다</h2><p>구성·보유 변화·손익·목표는 월말 기록을 남기기 시작한 뒤의 달부터 볼 수 있습니다. 지난 달의 구성을 오늘 보유로 대신 보여 주지 않습니다.</p></div></div></section>`);
  } else {
    flip=true;
    const comp=reportEntryChapters('rep',no,cur.entry,ownerF,basis,flip); pages.push(comp.html); no+=comp.count; if(comp.count) flip=!flip;
    // 무엇이 달라졌나
    pages.push(reportChapter('rep',no++,'무엇이 달라졌나',diff?`<span class="rep-badge">${reportYmLabel(prev.ym)} 말과 비교</span>`:'','',
      diff?`<p>${diff.trades?`보유 종목 <b>${diff.trades}건</b>이 바뀌었습니다.`:'사고판 종목은 없었습니다.'} 넣은 돈과 값이 오른 몫은 표지에 있습니다.</p><p class="rep-note">거래 기록이 아니라 두 시점의 보유를 견준 추정입니다. 종목 수정은 입력한 달에 잡힙니다. 취득가를 모르는 자산을 더하면 값이 오른 몫으로 잡힙니다.</p>`
          :`<p>비교할 앞 달의 종목 기록이 없어 변화를 계산하지 않았습니다.</p><p class="rep-note">다음 달부터는 이 달과 견주어 새로 담은 종목, 더 사거나 줄인 종목, 모두 판 종목을 보여 줍니다.</p>`,
      diff?reportDiffHtml(diff,10):`<p class="rep-cap">현재 ${(cur.entry.holdings||[]).filter(h=>!ownerF||h.o===ownerF).length}종목 보유</p>`,flip)); flip=!flip;
    const plc=reportPlChapter('rep',no,cur.entry,ownerF,basis,flip,'<p class="rep-note">팔아서 확정한 손익은 세금·증여 화면에 따로 있습니다.</p>'); if(plc){ pages.push(plc); no++; flip=!flip; }
  }
  const dvc=reportDivChapter('rep',no,cur.ym.slice(0,4),ownerF,todayKey,Number(cur.ym.slice(5))-1,flip); if(dvc){ pages.push(dvc); no++; }
  if(cur.entry){ const gc=reportGoalChapter('rep',no,cur.entry,live?'<span class="rep-badge is-now">오늘 기준 · 가구 전체</span>':`<span class="rep-badge">${mShort} ${day}일 기준 · 가구 전체</span>`); if(gc) pages.push(gc); }
  reportMount('report2',pages.join(''));
}

// ── 연간 ──
function cbRenderReportYear(){
  const el=document.getElementById('cb-reporty'); if(!el) return;
  const ownerF=finOwnerF(_reportOwner), todayKey=finLocalDateKey(new Date()), curY=todayKey.slice(0,4);
  const tl=reportTimeline(ownerF,todayKey), who=ownerF?cbEsc(ownerF):'가족 전체';
  const years=[...new Set(tl.map(m=>m.ym.slice(0,4)))].sort();
  // 기본 해: 올해(진행 중). 1월에는 아직 볼 것이 없으므로 지난해.
  const prefer=todayKey.slice(5,7)==='01'?String(Number(curY)-1):curY;
  const year=years.includes(_reportYear)?_reportYear:(years.includes(prefer)?prefer:(years[years.length-1]||null));
  cbSetHead('조회 전용 · 지난 달은 월말 종가 기록',
    cbOwnerBtns(_reportOwner,'reportOwner')+reportHeadPick('rep-year','결산 해',years.slice().reverse().map(y=>({value:y,label:y+'년'+(y===curY?' (진행 중)':'')})),year,'reportYear')+(year?REPORT_PRINT_BTN:''));
  if(!year){
    el.classList.remove('rep-scroll');
    el.innerHTML=`<div class="cb-panel">${cbEmptyHtml(`${who}의 결산 기록이 아직 없습니다`,'보유 자산을 등록하면 올해부터 볼 수 있고, 월말 기록은 매일 자동으로 남습니다.',[CB_EMPTY_ADD])}</div>`;
    return;
  }
  const inYear=tl.filter(m=>m.ym.slice(0,4)===year), last=inYear[inYear.length-1], first=inYear[0];
  const base=tl.filter(m=>m.ym<year+'-01').pop()||null;           // 전년 마지막 기록(있으면 연초 기준)
  const start=base||first, ongoing=year===curY, lastM=Number(last.ym.slice(5));
  const basis=ongoing?`<span class="rep-badge is-now">${lastM}월까지 · 진행 중</span>`:`<span class="rep-badge">${lastM}월 ${Number(last.date.slice(8))}일 종가 기준</span>`;
  const pages=[];
  const byM=new Map(inYear.map(m=>[Number(m.ym.slice(5)),m])), mx=Math.max(1,...inYear.map(m=>m.v));
  const grew=last.v-start.v;
  // 넣은 돈과 값이 오른 몫 — 그해 1월부터 마지막 기록 달까지 달마다 나눈다(reportFlowSeries). 표지 한 줄도 이 합계를 쓰되,
  // 전년 말부터 모든 달이 이어질 때만 막대로 나눈다(빠진 달이 있으면 합계가 '연초 대비'와 달라진다 → 문장만).
  const flowYms=Array.from({length:lastM},(_,i)=>`${year}-${String(i+1).padStart(2,'0')}`), flowSeries=reportFlowSeries(tl,ownerF,flowYms), flowTot=reportFlowTotals(flowSeries);
  const flowFull=!!base&&flowTot.months>0&&flowSeries.every(m=>!m.none);
  const ySplit=start!==last?reportCoverSplitHtml(`${base?(ongoing?'올해 들어':'한 해 동안'):`${reportYmLabel(first.ym)}(그해 첫 기록)보다`}`,grew,flowFull?flowTot.flow:null,flowFull?'넣은 돈 = 매입금액 변화(현금 포함) · 나머지가 값 변동 · 수익률이 아닙니다':'달마다 나눈 넣은 돈과 값 변동은 2장에 있습니다(종목 기록이 있는 달만)'):'';
  pages.push(`<section class="rep-page rep-cover" data-rep-page="표지">${reportWm(year)}<div class="rep-inner"><p class="rep-kicker">${who} · 연간 결산</p><h1>${year}년</h1>
    ${ySplit}${reportYearCoverStats(year,start,last,base,ongoing,ownerF,todayKey,!!ySplit,`${ongoing?`${lastM}월까지 · 진행 중`:`${lastM}월 말 기록까지`} · 기록이 있는 달 ${inYear.length}개`)}<p class="rep-scroll-hint" aria-hidden="true">아래로 스크롤하면 다음 장으로 넘어갑니다</p></div></section>`);
  let no=1, flip=false;
  pages.push(reportChapter('repy',no++,'한 해 동안 얼마나 늘었나',basis,'',
    `<p>${start===last?`기록이 한 달뿐이라 비교할 수 없습니다. ${reportYmLabel(last.ym)} 말 투자자산은 <b>${cbDisp(last.v)}</b>입니다.`:`${base?reportYmLabel(base.ym)+' 말':reportYmLabel(first.ym)+' 말(그해 첫 기록)'} <b>${cbDisp(start.v)}</b>에서 ${reportYmLabel(last.ym)} 말 <b>${cbDisp(last.v)}</b>로, ${reportDiffAmt(grew)} ${grew<0?'줄었습니다':'늘었습니다'}.`}</p><p class="rep-note">새로 넣은 돈과 값이 오른 몫이 함께 들어 있어 수익률이 아닙니다.</p>`,
    `<div class="rep-months is-total" role="img" aria-label="${year}년 월말 투자자산">${Array.from({length:12},(_,i)=>{const m=byM.get(i+1);return `<i class="${m?(m.src==='live'?'is-est':''):'is-none'}" style="--h:${m?(m.v/mx*100).toFixed(1):0}%" title="${i+1}월"></i>`;}).join('')}</div><div class="rep-months-l" aria-hidden="true">${Array.from({length:12},(_,i)=>`<span>${i+1}</span>`).join('')}</div><p class="rep-cap">월말 투자자산 · 빈칸은 기록이 없는 달</p>`));
  pages.push(reportChapter('repy',no++,'넣은 돈과 값이 오른 몫',basis,'',
    flowTot.months?`<p>나눌 수 있는 <b>${flowTot.months}개월</b> 동안 투자자산은 ${reportDiffAmt(flowTot.change)} 달라졌습니다. 그중 새로 넣은 돈이 ${reportDiffAmt(flowTot.flow)}, 값이 오르내린 몫이 ${reportDiffAmt(flowTot.market)}입니다.</p><p class="rep-note">월말 보유의 매입금액 변화(현금 포함)를 '넣은 돈'으로 본 추정입니다. 취득가를 모르는 자산을 더하면 값이 오른 몫으로 잡힙니다. 종목 기록이 없는 달은 빗금입니다.</p>`
      :`<p>앞 달과 이 달의 종목 기록이 함께 있는 달이 아직 없어 나누지 못했습니다.</p><p class="rep-note">종목 기록은 매일 자동 기록이 월말마다 남깁니다. 다음 달부터 막대가 채워집니다.</p>`,
    reportFlowChartHtml(flowSeries,{noSums:true})+'<p class="rep-cap">막대 하나가 한 달 · 정확한 금액은 막대에 손을 올리면 보입니다</p>',true));
  const lastEntry=inYear.slice().reverse().find(m=>m.entry), entry=lastEntry&&lastEntry.entry;
  if(!entry){
    pages.push(`<section class="rep-page rep-chapter" data-rep-page="기록 없음"><div class="rep-inner is-single"><div class="rep-prose"><h2>이 해는 총액만 남아 있습니다</h2><p>구성·보유 변화·손익·목표는 월말 기록을 남기기 시작한 뒤부터 볼 수 있습니다.</p></div></div></section>`);
  } else {
    const eBadge=lastEntry.src==='live'?'<span class="rep-badge is-now">오늘 기준</span>':`<span class="rep-badge">${Number(lastEntry.ym.slice(5))}월 ${Number(lastEntry.date.slice(8))}일 종가 기준</span>`;
    flip=true;
    const comp=reportEntryChapters('repy',no,entry,ownerF,eBadge,flip); pages.push(comp.html.replace(/어디에 있는가/g,'어디에 있었나')); no+=comp.count; if(comp.count) flip=!flip;
    // 무엇이 달라졌나 — 그해 기준 시점(전년 말 또는 그해 첫 종목 기록) 대비 + 달별 변화 건수
    const withEntry=tl.filter(m=>m.entry), baseEntry=(withEntry.filter(m=>m.ym<year+'-01').pop()||withEntry.find(m=>m.ym.slice(0,4)===year));
    const diff=(baseEntry&&baseEntry!==lastEntry)?reportHoldingDiff(baseEntry.entry.holdings,entry.holdings,ownerF):null;
    const perMonth=Array(12).fill(null); withEntry.forEach((m,i)=>{ if(m.ym.slice(0,4)!==year) return; const p=withEntry[i-1]; if(!p) return; const d=reportHoldingDiff(p.entry.holdings,m.entry.holdings,ownerF); perMonth[Number(m.ym.slice(5))-1]=d?d.trades:null; });
    const strip=`<div class="rep-strip" role="img" aria-label="달별 보유 변화 건수">${perMonth.map((n,i)=>`<span class="${n==null?'is-none':n?'is-on':''}"><b>${n==null?'·':n}</b><small>${i+1}월</small></span>`).join('')}</div>`;
    pages.push(reportChapter('repy',no++,'무엇이 달라졌나',diff?`<span class="rep-badge">${reportYmLabel(baseEntry.ym)} 말과 비교</span>`:'','',
      diff?`<p>${reportYmLabel(baseEntry.ym)} 말과 견주면 보유 종목 <b>${diff.trades}건</b>이 달라졌습니다. 넣은 돈과 값이 오른 몫은 2장에 있습니다.</p>${strip}<p class="rep-note">숫자는 그 달에 바뀐 종목 수이고 점은 비교할 기록이 없는 달입니다. 거래 기록이 아니라 월말 보유를 견준 추정입니다.</p>`
          :`<p>비교할 앞선 종목 기록이 없어 변화를 계산하지 않았습니다.</p>${strip}`,
      diff?reportDiffHtml(diff,10):'<p class="rep-cap">다음 달 기록부터 변화가 쌓입니다.</p>',flip)); flip=!flip;
    const rz=reportRealizedYear(year,ownerF);
    const plc=reportPlChapter('repy',no,entry,ownerF,eBadge,flip,`<p>팔아서 확정한 실현손익은 ${rz.count?`${reportDiffAmt(rz.sum)} (기록 ${rz.count}건)`:'기록이 없습니다'}${rz.count?'입니다':''}.</p>`); if(plc){ pages.push(plc.replace(/얼마나 불었는가/g,'평가손익과 실현손익')); no++; flip=!flip; }
  }
  const dvc=reportDivChapter('repy',no,year,ownerF,todayKey,null,flip); if(dvc){ pages.push(dvc); no++; }
  let goalNo=null;
  if(entry){ const gc=reportGoalChapter('repy',no,entry,(lastEntry.src==='live'?'<span class="rep-badge is-now">오늘 기준 · 가구 전체</span>':`<span class="rep-badge">${Number(lastEntry.ym.slice(5))}월 말 기준 · 가구 전체</span>`)); if(gc){ pages.push(gc); goalNo=no; } }
  // 올해의 장면(표지 바로 뒤)·한 장 요약(맨 끝) — 앞 장들의 값만 다시 모은다.
  const top=entry&&((entry.pl||{})[ownerF||'전체'])?reportPlRank(entry,ownerF)[0]||null:null;
  const story=reportYearStory({year,who,grew:start!==last?grew:null,flowFull,flow:flowTot.flow,market:grew-flowTot.flow,top,
    goals:((entry&&entry.goals)||[]).map(g=>({name:g.name,p:g.target>0?Math.min(100,Math.max(0,g.now)/g.target*100):0})),goalNo,
    div:reportYearDivCell(year,ownerF,todayKey),rz:reportRealizedYear(year,ownerF)});
  if(story.hi) pages.splice(1,0,story.hi);
  if(story.sum) pages.push(story.sum);
  reportMount('reporty',pages.join(''));
}
