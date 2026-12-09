// Menu families use existing view IDs so saved links and browser history stay valid.
const APP_NAV = [
  {menu:'dashboard',title:'홈',views:[['cdash','홈']]},
  {menu:'holdings',title:'자산 관리',views:[['holdings','보유 목록']]},
  {menu:'perf2',title:'투자 분석',views:[['perf2','성과'],['risk2','리스크'],['bubble','구성'],['chart2','차트 공부'],['screen2','종목 찾기']]},
  {menu:'divm',title:'배당',views:[['divm','배당']]},
  {menu:'plan2',title:'투자 계획',views:[['plan2','목표'],['rebal2','리밸런싱']]},
  {menu:'cashflow',title:'현금 흐름',views:[['cashflow','현금 흐름']]},
  {menu:'tax2',title:'세금·증여',views:[['tax2','실현손익·세금'],['gift2','가족 증여']]},
  {menu:'report2',title:'결산 리포트',views:[['report2','결산']]},
];
// 페이지 통폐합(2026-11-19): 세부 메뉴에 따로 없는 화면이 속한 세부 메뉴. 화면 id·#view= 주소는 그대로라 옛 링크도 열린다.
// 적립식 매수(dca2)는 2026-11-23 투자 계획에서 보유 목록의 넷째 보기로 옮겼다(사용자 결정) — 조회 화면과 수정하는 곳(보유 목록 적립식 칸)을 한 메뉴에 둔다.
// 종목 찾기(2026-11-26 사용자 결정): 한 화면 안 탭(추세추종·가치투자·둘 다·매크로). 종목 상세(추세추종·가치투자)는 표에서 티커를 눌러 들어가는 화면이라 세부 메뉴에 따로 두지 않는다.
const NAV_HOST = {trend2:'screen2', value2:'screen2', macro2:'screen2', acct2:'holdings', fam2:'holdings', dca2:'holdings', etf2:'bubble', reporty:'report2', cal2:'cashflow'};
// 한 세부 메뉴 안의 보기 전환(같은 보유·같은 결산을 묶음만 바꿔 본다) — 머리줄 아래 오른쪽 밑줄형 줄(#view-mode-bar).
// 현금 흐름의 월별·고정비·일정은 머리줄의 #cf-header-tabs 가 맡는다.
const NAV_MODES = {
  holdings:[['holdings','종목별'],['acct2','계좌별'],['fam2','구성원별'],['dca2','적립식']],
  bubble:[['bubble','비중 지도'],['etf2','ETF 속 종목']],
  report2:[['report2','월간'],['reporty','연간']],
};
let _navModeLast={}, _navKeepOwner=false, _navAssetQ='';
// 투자 시뮬레이터(sim2)는 리밸런싱·목표로 합쳤다(2026-12-05 사용자 결정) — 예전 주소는 리밸런싱으로
function navResolve(id){ return id==='snap'||id==='dashboard'||id==='balance2'?'cdash':id==='sim2'?'rebal2':id; }
function navHost(id){ id=navResolve(id); return NAV_HOST[id]||id; }
function navGroup(id){ const host=navHost(id); return APP_NAV.find(g=>g.views.some(v=>v[0]===host)); }
// 세부 메뉴를 누르면 그 메뉴에서 마지막으로 본 보기로 간다(메모리에만, 처음엔 첫 보기).
function navModeTarget(view){ const last=_navModeLast[view]; return last&&NAV_HOST[last]===view?last:view; }
function navOwner(id){
  if(id==='etf2')return _etfOwner;
  if(id==='holdings')return currentOwner||'전체';
  if(id==='bubble')return _bubbleOwner||currentOwner||'전체';
  if(id==='cashflow')return _cfOwner;
  if(id==='fam2')return _famKey==='all'?'전체':_famKey;
  if(id==='cdash')return _cdashOwner;
  if(id==='plan2'||id==='rebal2')return _finPlanOwner;
  if(id==='dca2')return _cbDcaOwner;
  if(id==='sim2')return _simOwner;
  if(id==='acct2')return _acctOwner;
  if(id==='cal2')return _calOwner;
  if(id==='report2'||id==='reporty')return _reportOwner;
  if(id==='chart2')return _chsOwner;
  return null;
}
function navPrepare(id){
  const previous=document.querySelector('.view-section.active')?.id.replace('view-','');
  const from=navGroup(previous),to=navGroup(id);
  // Keep an owner's scope when moving between related tabs or following a home action.
  if(from&&to&&(from===to||previous==='cdash')){
    const owner=navOwner(previous); if(!owner)return;
    // 레거시 화면(보유 목록·현금 흐름)은 들어올 때 소유주를 '전체'로 되돌린다 — 이어 준 소유주는 한 번 지키게 표식을 남긴다.
    if(id==='holdings'||id==='bubble'){currentOwner=owner;_navKeepOwner=true;}
    if(id==='bubble')_bubbleOwner=owner;
    if(id==='cashflow'){_cfOwner=CF_OWNERS.includes(owner)?owner:'전체';_navKeepOwner=true;} // 현금 흐름은 부부(본인·아내)만 다룬다
    if(id==='fam2')_famKey=owner==='전체'?'all':owner;
    if(id==='etf2')_etfOwner=owner;
    if(id==='plan2'||id==='rebal2')_finPlanOwner=owner;
    if(id==='dca2')_cbDcaOwner=owner;
    if(id==='sim2')_simOwner=owner;
    if(id==='acct2')_acctOwner=owner;
    if(id==='cal2')_calOwner=owner;
    if(id==='report2'||id==='reporty')_reportOwner=owner;
    if(id==='divm')_cbDivOwner=owner;
    if(id==='risk2')_cbRiskOwner=owner;
    if(id==='chart2')_chsOwner=owner;
    // 보유 목록 ↔ 구성원별은 같은 보유를 보는 두 보기라 검색어도 잇는다(계좌별을 거쳐 가도 마지막 검색어를 지킨다).
    if(previous==='holdings')_navAssetQ=_holdingsQ;
    if(previous==='fam2')_navAssetQ=_famQ;
    if(from.menu==='holdings'&&id==='holdings')_holdingsQ=_navAssetQ;
    if(from.menu==='holdings'&&id==='fam2')_famQ=_navAssetQ;
  }
}
function navSync(id){
  const group=navGroup(id),host=navHost(id),bar=document.getElementById('page-sections');
  document.querySelectorAll('.menu-btn,.footer-status-btn').forEach(b=>{
    const active=b.id==='menu-'+(group?.menu||id);
    b.classList.toggle('active',active);
    if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  if(group){
    document.getElementById('main-title').textContent=group.title;
  }
  if(id==='holdings')document.querySelectorAll('#owner-tabs-container .owner-btn').forEach(b=>{
    const active=b.textContent.trim()===currentOwner;
    b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));
  });
  navModeBar(id);
  navCfTabs(id);
  mobSync(id);
  navSideSync(id);
  if(!bar)return;
  bar.hidden=!group||group.views.length<2;
  bar.setAttribute('aria-label',(group?.title||'화면')+' 세부 메뉴');
  bar.innerHTML=group&&group.views.length>1?group.views.map(([view,label])=>
    `<a href="#view=${view}"${view===host?' aria-current="page"':''} onclick="if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();switchView(navModeTarget('${view}'));">${label}</a>`).join(''):'';
}
// 보기 전환 줄 — 머리줄 아래(스크롤 영역 밖) 오른쪽, 시뮬레이터 탭과 같은 밑줄형. 보기가 둘 이상인 세부 메뉴에서만 보인다.
function navModeBar(id){
  const el=document.getElementById('view-mode-bar'); if(!el) return;
  const host=navHost(id),modes=NAV_MODES[host];
  el.hidden=!modes;
  el.setAttribute('aria-label',(modes?(navGroup(id)?.views.find(v=>v[0]===host)?.[1]||''):'')+' 보기 전환');
  el.innerHTML=modes?modes.map(([view,label])=>
    `<button type="button" class="cb-btn" data-view-mode="${view}" aria-pressed="${view===id}" onclick="navMode('${view}')">${label}</button>`).join(''):'';
  if(modes)_navModeLast[host]=id;
}
function navMode(view){
  const cur=document.querySelector('.view-section.active')?.id.replace('view-','');
  if(cur===view) return;
  switchView(view);
  if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('view-mode-bar','data-view-mode',view);
}
// 현금 흐름 머리줄 탭(월별 | 고정비 | 일정) — 일정(cal2)은 다른 화면이지만 같은 탭 줄에서 오간다.
// 현금 흐름 안의 두 구역 강조는 switchCashFlowSection 이 그대로 맡고, 여기서는 일정 화면일 때만 일정 탭을 켠다.
function navCfTabs(id){
  if(id!=='cal2') return;
  document.querySelectorAll('#cf-header-tabs .cf-section-tab').forEach(b=>{
    const sel=b.id==='cf-section-tab-cal';
    b.classList.toggle('active',sel);b.setAttribute('aria-selected',String(sel));
  });
}
// 월별·고정비 버튼: 일정 화면에서 누르면 현금 흐름을 먼저 연 뒤 구역을 바꾼다(현금 흐름 진입이 구역을 월별로 되돌리므로 그 뒤에).
function cfSectionTab(section){
  if(section==='cal'){ if(document.querySelector('.view-section.active')?.id!=='view-cal2') switchView('cal2'); return; }
  if(document.querySelector('.view-section.active')?.id!=='view-cashflow') switchView('cashflow');
  switchCashFlowSection(section,document.getElementById('cf-section-tab-'+section));
}
// ── 사이드바 하위 메뉴(2026-12-09 사용자 결정 — 디자이너 리뷰 시안 '마음에 들어') ──
// PC(769px 이상)에서는 머리줄의 세부 메뉴(#page-sections)·보기 전환(#view-mode-bar)·현금 흐름 탭(#cf-header-tabs)이 하던 일을
// 사이드바가 맡는다: 지금 화면이 속한 메뉴만 펼치고 그 아래 하위 항목을 둔다(머리줄 세 줄은 CSS 로 PC 에서 숨기고 휴대폰만 쓴다).
// 하위 항목 = APP_NAV 의 세부 메뉴, 보기 전환(NAV_MODES)이 있는 세부 메뉴는 그 보기들로 풀어 쓴다(투자 분석의 '구성' → 비중 지도·ETF 속 종목).
// 현금 흐름은 같은 화면의 두 구역(월별·고정비)과 일정(cal2). 항목이 하나뿐인 메뉴(홈·배당)는 펼치지 않는다.
const NAV_SIDE_CF=[['cashflow','월별 현금흐름','monthly'],['cashflow','고정비 관리','fixed'],['cal2','일정','']];
const NAV_SIDE_CHEV='<span class="sub-chev" aria-hidden="true"><svg viewBox="0 0 12 12" focusable="false"><path d="M4.5 2.5 8 6l-3.5 3.5"/></svg></span>';
function navSideItems(group){
  if(!group) return [];
  const out=[];
  if(group.menu==='cashflow') NAV_SIDE_CF.forEach(([view,label,section])=>out.push({view,label,section}));
  else group.views.forEach(([view,label])=>(NAV_MODES[view]||[[view,label]]).forEach(([v,l])=>out.push({view:v,label:l,section:''})));
  return out.length>1?out:[];
}
// 지금 보고 있는 항목 — 현금 흐름 구역은 _cfSection, 하위 항목에 없는 화면(종목 찾기 안 상세 trend2·value2·macro2)은 그 화면을 품은 항목
function navSideOn(id,item,items){
  if(item.section) return id==='cashflow'&&(typeof _cfSection==='undefined'?'monthly':_cfSection)===item.section;
  return item.view===id||(NAV_HOST[id]===item.view&&!items.some(x=>x.view===id));
}
function navSideKey(item){ return item.section?item.view+':'+item.section:item.view; }
function navSideHtml(group,id){
  const items=navSideItems(group);
  return items.map(item=>{
    const on=navSideOn(id,item,items);
    // 고정비 관리 옆 '확인할 자동이체' 숫자 — 머리줄 탭의 배지(#cf-fixed-pending-badge)와 같은 값(renderFixedCostView 가 둘 다 고친다)
    let badge='';
    if(item.section==='fixed'){
      const hb=document.getElementById('cf-fixed-pending-badge'),n=hb&&hb.style.display!=='none'?hb.textContent:'';
      badge=`<span class="cf-fixed-pending-badge side-sub-badge" data-cf-pending title="확인할 자동이체"${n?'':' hidden'}>${n}</span>`;
    }
    return `<a href="#view=${item.view}" data-side-key="${navSideKey(item)}"${on?' aria-current="page"':''} onclick="return navSideGo(event,'${item.view}','${item.section}')">${item.label}${badge}</a>`;
  }).join('');
}
// 휴대폰(≤768px)은 사이드바가 서랍이고 머리줄 탭을 쓰므로 하위 메뉴를 그리지 않는다 — 폭이 경계를 넘으면 다시 맞춘다
function navSidePc(){ return typeof window==='undefined'||!window.matchMedia||window.matchMedia('(min-width:769px)').matches; }
function navSideSync(id){
  const list=document.getElementById('sidebar-menu'); if(!list) return;
  if(!list._sideMq&&typeof window!=='undefined'&&window.matchMedia){ list._sideMq=true; window.matchMedia('(min-width:769px)').addEventListener('change',()=>navSideSync()); }
  id=id||document.querySelector('.view-section.active')?.id.replace('view-','')||'cdash';
  const pc=navSidePc(),group=navGroup(id),focusKey=document.activeElement?.closest?.('.side-sub')?document.activeElement.getAttribute('data-side-key'):null;
  list.querySelectorAll('.side-sub').forEach(n=>n.remove());
  APP_NAV.forEach(g=>{
    const btn=document.getElementById('menu-'+g.menu); if(!btn) return;
    const has=pc&&navSideItems(g).length>1,open=has&&g===group;
    btn.classList.toggle('has-sub',has); btn.classList.toggle('sub-open',open);
    if(!has){ btn.removeAttribute('aria-expanded'); btn.removeAttribute('aria-controls'); if(btn.getAttribute('aria-current')==='true') btn.setAttribute('aria-current','page'); return; }
    if(!btn.querySelector('.sub-chev')) btn.insertAdjacentHTML('beforeend',NAV_SIDE_CHEV);
    btn.setAttribute('aria-expanded',String(open));
    if(!open){ btn.removeAttribute('aria-controls'); return; }
    // 펼친 부모는 '지금 화면'이 아니라 그 묶음 — 지금 화면 표시는 하위 항목 한 곳(aria-current="page")
    if(btn.getAttribute('aria-current')==='page') btn.setAttribute('aria-current','true');
    btn.setAttribute('aria-controls','side-sub-'+g.menu);
    btn.insertAdjacentHTML('afterend',`<div class="side-sub" id="side-sub-${g.menu}" role="group" aria-label="${g.title} 하위 메뉴">${navSideHtml(g,id)}</div>`);
  });
  // 키보드로 하위 항목을 눌렀으면 다시 그린 뒤에도 그 자리(지금 항목)에 초점을 둔다
  if(focusKey){ const cur=list.querySelector('.side-sub a[aria-current="page"]')||list.querySelector(`.side-sub a[data-side-key="${focusKey}"]`); if(cur) cur.focus({preventScroll:true}); }
  navSideReveal();
}
// 노트북 높이(768px)에서는 메뉴 목록이 스크롤된다 — 펼친 묶음이 보이게 옮기고, 위·아래로 더 있으면 그쪽 끝을 흐리게(fade-top·fade-bottom)
function navSideReveal(){
  const list=document.getElementById('sidebar-menu'); if(!list) return;
  const sub=list.querySelector('.side-sub');
  if(sub&&list.scrollHeight>list.clientHeight){
    const top=sub.previousElementSibling||sub,lr=list.getBoundingClientRect(),tr=top.getBoundingClientRect(),br=sub.getBoundingClientRect();
    if(br.bottom>lr.bottom) list.scrollTop+=Math.min(br.bottom-lr.bottom+8,tr.top-lr.top);
    else if(tr.top<lr.top) list.scrollTop-=lr.top-tr.top;
  }
  navSideFade();
  if(!list._sideFade){ list._sideFade=true; list.addEventListener('scroll',navSideFade,{passive:true}); window.addEventListener('resize',navSideFade); }
}
function navSideFade(){
  const list=document.getElementById('sidebar-menu'); if(!list) return;
  list.classList.toggle('fade-top',list.scrollTop>2);
  list.classList.toggle('fade-bottom',list.scrollHeight-list.scrollTop-list.clientHeight>2);
}
// 하위 항목 누름 — Ctrl·Cmd·Shift·Alt 는 브라우저 기본(새 탭)으로 둔다. 월별·고정비는 현금 흐름을 연 뒤 구역을 바꾼다(cfSectionTab).
function navSideGo(e,view,section){
  if(e&&(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)) return true;
  if(e) e.preventDefault();
  if(section) cfSectionTab(section);
  else if(document.querySelector('.view-section.active')?.id!=='view-'+view) switchView(view);
  return false;
}
let _assetQ='',_assetMobileHead='';
// 휴대폰 보유 목록: renderPortfolio 가 계산한 숫자 카드(head) → 자산군 탭 → 조회 전용 카드 목록.
// 숫자 카드는 보관해 두고 검색으로 다시 그릴 때도 그대로 둔다(검색은 행만 숨기고 합계는 바꾸지 않는다).
// 탭 옆 개수는 이 목록에 실제로 보이는 행(계좌 합침 후) 수다.
function cbAssetMobile(head){
  if(head!==undefined)_assetMobileHead=head;
  const q=_assetQ.trim().toLowerCase();
  const all=cbMergeRows(finRows(finOwnerF(currentOwner)));
  const counts={};all.forEach(r=>{counts[r.i.grp]=(counts[r.i.grp]||0)+1;});
  const rows=all.filter(r=>r.i.grp===_holdingsTab&&(!q||[r.title,r.subTitle,r.i.tkr,r.i.owner].join(' ').toLowerCase().includes(q)));
  const tabs='<div class="holdings-tabs holdings-tabs-mobile" role="tablist" aria-label="자산군">'
    +HOLDINGS_TABS.map(g=>`<button type="button" role="tab" class="holdings-tab" data-grp="${g}" aria-selected="${g===_holdingsTab}" tabindex="${g===_holdingsTab?0:-1}" onclick="setHoldingsTab('${g}')">${g}<span>${counts[g]||0}</span></button>`).join('')
    +'</div>';
  document.getElementById('portfolio-tables').innerHTML=_assetMobileHead+tabs+cbMobileHoldings(cbSortOwnerNameVal(rows),_assetQ,'cbAssetSearch');
}
function cbAssetSearch(value){
  _assetQ=value;cbAssetMobile();
  const input=document.getElementById('cb-mobile-search');input?.focus();
  if(input)input.setSelectionRange(value.length,value.length);
}
// Sticky mobile result summary follows the actual header height, including owner tabs.
if(typeof document!=='undefined'&&typeof ResizeObserver!=='undefined'){
  const head=document.getElementById('page-head'),main=document.querySelector('.content-area');
  if(head&&main)new ResizeObserver(()=>main.style.setProperty('--workspace-head-height',head.offsetHeight+'px')).observe(head);
}

// ===== 휴대폰 아래 탭(2026-11-27 사용자 결정 B안) =====
// 휴대폰(≤768px)은 다섯 곳만 연다 — 홈·보유·배당·현금 흐름 + 더보기(성과·투자자산 추이·리스크·목표·결산·일정).
// 나머지 화면은 PC 전용(휴대폰 예외 없음, 사용자 결정). 화면 id·렌더 함수·PC 화면은 그대로이고,
// 휴대폰에서 덜어 내는 것은 workspace-ui.css '휴대폰 핵심만' 블록이 body[data-mview]·[data-mpart] 로 숨긴다.
const MOB_TABS=['cdash','holdings','divm','cashflow'];
const MOB_MORE=[
  {key:'perf',view:'perf2',part:'perf',label:'성과',sub:'가족 수익률과 S&P 500·KOSPI 비교'},
  {key:'trend',view:'perf2',part:'trend',label:'투자자산 추이',sub:'실제로 기록된 금액의 변화'},
  {key:'risk',view:'risk2',label:'리스크',sub:'먼저 확인할 항목만'},
  {key:'goal',view:'plan2',label:'목표',sub:'목표별 진행률'},
  {key:'report',view:'report2',label:'결산',sub:'한 달을 장으로 넘겨 봅니다'},
  {key:'cal',view:'cal2',label:'일정',sub:'이번 달 배당·자동이체·적립 매수'},
];
const MOB_PC_ONLY=['계좌별·구성원별·적립식','비중 지도·ETF 속 종목','차트 공부','종목 찾기','리밸런싱','세금·증여','고정비','데이터 상태 자세히'];
let _mobPerfPart='perf';
function mobTabOf(id){ return MOB_TABS.includes(id)?id:'more2'; }
function mobMoreItem(id){ return MOB_MORE.find(m=>m.view===id&&(!m.part||m.part===_mobPerfPart))||null; }
function mobSync(id){
  if(typeof document==='undefined'||!document.body) return;
  const body=document.body;
  body.dataset.mview=id;
  if(id==='perf2') body.dataset.mpart=_mobPerfPart; else delete body.dataset.mpart;
  const tab=mobTabOf(id);
  document.querySelectorAll('#mobile-tabbar [data-mtab]').forEach(b=>{
    const on=b.dataset.mtab===tab;
    b.classList.toggle('active',on);
    if(on)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  const back=document.getElementById('mob-back');
  if(back) back.hidden=tab!=='more2'||id==='more2';
  if(typeof isMobileLayout==='function'&&isMobileLayout()){
    const item=mobMoreItem(id),title=document.getElementById('main-title');
    if(item&&title) title.textContent=item.label;
  }
}
function mobTab(view){
  if(view==='more2'||!MOB_TABS.includes(view)) view='more2';
  switchView(view);
  document.querySelector('.content-area')?.scrollTo?.(0,0);
}
function mobOpen(key){
  const item=MOB_MORE.find(m=>m.key===key); if(!item) return;
  if(item.part) _mobPerfPart=item.part;
  switchView(item.view);
}
function mobBack(){ switchView('more2'); }
// 더보기 화면 — 휴대폰에서 여는 여섯 화면 + 화면 설정(서랍 메뉴를 쓰지 않으므로 테마·새로고침·금액 가리기·PC 화면·데이터 상태가 여기 있다).
function cbRenderMore(){
  const el=document.getElementById('cb-more2'); if(!el) return;
  if(typeof cbSetHead==='function') cbSetHead(null,null);
  const esc=typeof escHtml==='function'?escHtml:(s=>String(s));
  const theme=document.body?.dataset.theme||'default';
  const themes=[['default','라이트'],['navy','네이비'],['dark','다크']];
  const priv=typeof _amountPrivacyEnabled!=='undefined'&&_amountPrivacyEnabled;
  const feed=document.getElementById('feed-note')?.textContent||'';
  el.innerHTML=`<div class="mob-more">
    <div class="mob-more-sec">휴대폰에서 보는 화면</div>
    ${MOB_MORE.map(m=>`<button type="button" class="cb-panel mob-more-item" data-mob-more="${m.key}" onclick="mobOpen('${m.key}')"><span><b>${esc(m.label)}</b><small>${esc(m.sub)}</small></span><em aria-hidden="true">›</em></button>`).join('')}
    <div class="mob-more-sec">화면 설정</div>
    <div class="cb-panel mob-more-set">
      <div class="mob-more-row"><span>테마</span><div class="owner-tabs" role="group" aria-label="화면 테마">${themes.map(([k,l])=>`<button type="button" class="owner-btn${k===theme?' active':''}" aria-pressed="${k===theme}" onclick="setTheme('${k}')">${l}</button>`).join('')}</div></div>
      <div class="mob-more-tools">
        <button type="button" class="cb-btn" onclick="manualRefresh()">새로고침</button>
        <button type="button" class="cb-btn" aria-pressed="${priv}" onclick="toggleAmountPrivacy();cbRenderMore()">${priv?'금액 보이기':'금액 가리기'}</button>
        <button type="button" class="cb-btn" onclick="toggleLayoutPreview()">PC 화면</button>
      </div>
      <button type="button" class="mob-more-status" onclick="switchView('data2')"><span>데이터 상태</span><small>${esc(feed)}</small><em aria-hidden="true">›</em></button>
    </div>
    <div class="mob-more-sec">PC에서 보는 화면</div>
    <div class="cb-panel mob-more-pc"><p>표가 넓거나 입력이 필요한 화면은 PC에서 엽니다. 휴대폰은 조회 전용입니다.</p>
      <div class="mob-more-chips">${MOB_PC_ONLY.map(t=>`<span>${esc(t)}</span>`).join('')}</div></div>
  </div>`;
}
