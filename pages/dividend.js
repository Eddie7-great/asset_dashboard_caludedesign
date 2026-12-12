// 배당 관리 화면(divm) — cobalt.js 에서 옮겨 온 화면 렌더러(2026-11-23, 동작 변경 없음).
// cobalt.js 보다 먼저 로드한다(CB_VIEWS 가 이 파일의 렌더 함수를 참조한다). 맨 위에서는 함수·상태 선언만 하고,
// cobalt.js 의 상수·상태는 함수 안에서만 쓴다 — 로드 때 쓰면 아직 없는 이름이라 오류가 난다(test_source_split.mjs).

// ───────────────────────── 페이지: 배당 관리 ─────────────────────────
// 배당 종목 표 펼친 줄(2026-11-23) — 자주 보는 칸만 두고 보유 주수·주당 배당·배당성장·배당락은 줄을 누르면 아래에.
// 시가수익률은 '내 매입가 대비' 바로 옆 칸이다(2026-11-25 사용자 요청 — 두 수익률을 나란히 견준다).
// 메모리에만 두고 다른 화면으로 옮기면 접는다(cbResetViewState).
let _cbDivOpen=new Set();
function cbDivRowKey(x){ return `${x.i?.owner||''}|${x.tkr||x.title||''}`; }
function cbDivRowToggle(key){
  if(_cbDivOpen.has(key)) _cbDivOpen.delete(key); else _cbDivOpen.add(key);
  if(typeof cbRenderDiv==='function') cbRenderDiv();
  if(typeof cbRestoreFilterFocus==='function') cbRestoreFilterFocus('cb-divm','data-div-key',key);
}
// 막대 위 짧은 금액 — 단일 구현 shortWon(core/data.js)의 별칭: 26.5만 · 1억 2,500만 · 8,000원
function cbDivShortWon(v){ return shortWon(v); }
function cbAddDivMonthDetail(detailMaps, monthIndex, item, amount){
  if (!detailMaps[monthIndex] || !(amount>0)) return;
  const owner = item.i?.owner || '미지정';
  const assetKey = cbStrip(item.tkr) || item.title || item.i?.name || '미지정';
  const key = `${owner}::${assetKey}`;
  const title = item.title || item.i?.name || assetKey;
  const ticker = cbStrip(item.tkr);
  const prev = detailMaps[monthIndex].get(key) || { owner, title, ticker, amount:0 };
  prev.amount += amount;
  detailMaps[monthIndex].set(key, prev);
}
// 배당 지급월이 API 응답에 없을 때의 폴백. 주기를 알면 주기대로(연 1회는 12월) 잡고,
// 주기까지 미상일 때만 분기 가정으로 내려간다. 월별 막대와 '다가오는 배당'이 서로 다른
// 일정을 그리지 않도록 두 곳이 반드시 이 함수 하나만 쓴다.
function cbDefaultDivMonths(cycle){
  const byCycle = typeof _defaultMonthsForCycle==='function' ? _defaultMonthsForCycle(cycle) : null;
  return (byCycle && byCycle.length) ? byCycle : [2,5,8,11];
}
// 배당 이력에서 특정 연도의 지급액을 월별로 집계 (현재 보유수량·계좌별 세제 기준 환산)
function cbDivMonthlyForYear(list, year, netBasis=false){
  const monthAmt = Array(12).fill(0);
  const detailMaps = Array.from({length:12},()=>new Map());
  const cur = String(new Date().getFullYear());
  if (year===cur){
    // 올해 이후 → 예상: 연 배당을 지급 주기 월에 균등 배분
    list.forEach(x=>{
      // 지급월·1회 금액은 결산·현금 흐름 자동 배당과 같은 단일 출처(core/dividend.js divPayMonthsOf).
      const ms = typeof divPayMonthsOf==='function' ? divPayMonthsOf(x.d) : ((x.d.months && x.d.months.length) ? x.d.months : cbDefaultDivMonths(x.d.cycle));
      const per = x.incomeKRW / ms.length;
      ms.forEach(m=>{
        const mi=((m%12)+12)%12;
        monthAmt[mi]+=per;
        cbAddDivMonthDetail(detailMaps,mi,x,per);
      });
    });
    return {
      monthAmt,
      monthDetails:detailMaps.map(map=>Array.from(map.values()).sort((a,b)=>b.amount-a.amount)),
      actual:false
    };
  }
  // 과거 연도 → 지급 이력(주당 배당 × 현재 계좌별 보유수량). 세후 선택 시
  // 모든 종목을 먼저 연간 합산한 뒤 ISA 공제를 소유주별 한 번만 적용한다.
  const raw = window._divHistoryRawCache || {};
  const taxEntries=[];
  let covered=0;
  list.forEach(x=>{
    const h = raw[cbStrip(x.i.tkr)];
    if (!h || !Array.isArray(h.events)) return;
    const events=h.events.filter(ev=>String(ev.date||'').slice(0,4)===year);
    if(!events.length) return;
    covered++;
    const rate=cbRate(h.cur || x.d?.cur || x.i.cur);
    const lots=(x.taxLots&&x.taxLots.length)
      ? x.taxLots
      : [{owner:x.i.owner,acc:x.i.acc,qty:x.qty||0}];
    lots.forEach(lot=>{
      const qty=Number(lot.qty)||0;
      const gross=events.reduce((sum,ev)=>sum+(Number(ev.amount)||0)*qty*rate,0);
      if(gross>0) taxEntries.push({owner:lot.owner||x.i.owner,acc:lot.acc,us:divUsListed(x.i),gross,ref:{item:x,events,qty,rate}});
    });
  });
  const allocated=cbDivTaxAllocate(taxEntries).list;
  allocated.forEach(entry=>{
    const ref=entry.ref;
    const ratio=netBasis&&entry.gross>0?entry.net/entry.gross:1;
    ref.events.forEach(ev=>{
      const mi=parseInt(String(ev.date).slice(5,7),10)-1;
      if(mi<0||mi>11) return;
      const amount=(Number(ev.amount)||0)*ref.qty*ref.rate*ratio;
      monthAmt[mi]+=amount;
      cbAddDivMonthDetail(detailMaps,mi,ref.item,amount);
    });
  });
  return {
    monthAmt,
    monthDetails:detailMaps.map(map=>Array.from(map.values()).sort((a,b)=>b.amount-a.amount)),
    actual:true,
    coverage:{covered,total:list.length}
  };
}
// '누가 얼마 받나' 한 줄(2026-12-06 시안3 — 옛 소유주별 배당세 카드 넷을 한 판으로). 새 계산 없이
// allocateDividendTax 의 소유주 합(o.gross·o.tax·o.net·o.comprehensivePct)만 그린다. ISA 몫은 연간 현금흐름 참고값이다.
function cbDivOwnerRowHtml(o, max, k){
  const tax=Number(o&&o.tax)||0, pct=Number(o&&o.comprehensivePct)||0, over=(o&&o.comprehensiveOver)>0, near=!over&&pct>=80;
  const mix=`일반 ${cbDisp(o.general||0)}${o.isa>0?` · ISA ${cbDisp(o.isa)}`:''}${o.pension>0?` · 연금 ${cbDisp(o.pension)}`:''}`;
  const tip=`세전 배당에 계좌별 세율을 적용했습니다(${mix}).${o.isa>0?' ISA 몫은 만기 정산 전 연간 현금흐름 참고입니다.':''}${o.pension>0?' 연금은 과세이연이라 0원입니다.':''}`;
  const warn=over?`<span class="cb-divo-warn">입력 배당만으로 기준 초과 ${cbDisp(o.comprehensiveOver)} — 전체 금융소득 확인 필요</span>`:near?'<span class="cb-divo-warn">기준에 근접 — 전체 금융소득을 확인하세요</span>':'';
  return `<div class="cb-divo${over?' is-over':near?' is-near':''}"><span>${cbOwnerTag(o.owner)}</span><span class="pro-wbar"><i style="width:${(max>0?(o.gross||0)/max*100:0).toFixed(1)}%;background:${cbOwnerColor(o.owner)};--k:${k||0}"></i></span><b class="cb-num">${cbDisp(o.gross||0)}</b>
    <small><span><span data-tip="${cbEsc(tip)}">배당세</span> <b class="cb-num${tax>0?' is-tax':''}">${tax>0?'−'+cbDisp(tax):cbDisp(0)}</b></span> <span>세후 <b class="cb-num">${cbDisp(o.net||0)}</b></span> <span>2천만 기준 <b class="cb-num">${pct.toFixed(0)}%</b></span>${warn}</small></div>`;
}
function cbUpcomingDividendSchedule(list, days=90, asOf=null){
  const start=asOf?new Date(asOf):new Date();
  if (Number.isNaN(start.getTime())) return [];
  start.setHours(0,0,0,0);
  const end=new Date(start);
  end.setDate(end.getDate()+Math.max(1,Number(days)||90));
  const events=[];
  (list||[]).forEach(x=>{
    // 지급월은 배당 화면 막대·결산·현금 흐름과 같은 단일 출처(core/dividend.js divPayMonthsOf).
    const months=typeof divPayMonthsOf==='function'?divPayMonthsOf(x.d||{}):Array.from(new Set((x.d?.months&&x.d.months.length?x.d.months:cbDefaultDivMonths(x.d?.cycle))
      .map(Number).filter(m=>Number.isInteger(m)&&m>=0&&m<12)));
    const exactDay=Number(x.d?.payDay);
    const hasExactDay=Number.isInteger(exactDay)&&exactDay>=1&&exactDay<=31;
    const perAmount=months.length?x.incomeKRW/months.length:0;
    if(!Number.isFinite(perAmount)||perAmount<=0)return;
    for(let offset=0;offset<=Math.ceil((end-start)/86400000/28)+1;offset++){
      const cursor=new Date(start.getFullYear(),start.getMonth()+offset,1);
      const month=cursor.getMonth();
      if(!months.includes(month)) continue;
      const lastDay=new Date(cursor.getFullYear(),month+1,0).getDate();
      // 공시된 지급일이 그 달에 있으면 그 날(확정), 없으면 최빈 지급일을 영업일로 맞춘 추정(divPayDateFor — 일정·현금 흐름과 같은 함수)
      const pay=hasExactDay&&typeof divPayDateFor==='function'?divPayDateFor(x.d,cursor.getFullYear(),month):null;
      const date=pay?pay.date:new Date(cursor.getFullYear(),month,hasExactDay?Math.min(exactDay,lastDay):1);
      if(hasExactDay) date.setHours(0,0,0,0);
      const day=date.getDate();
      if(hasExactDay ? date<start||date>end : new Date(cursor.getFullYear(),month,lastDay)<start||date>end) continue;
      events.push({
        date,
        dateLabel:hasExactDay?(pay&&pay.exact?`${month+1}월 ${day}일`:`${month+1}월 ${day}일경`):`${month+1}월 예정`,
        exact:!!(pay&&pay.exact),
        boundary:!hasExactDay&&(date<start||new Date(cursor.getFullYear(),month,lastDay)>end),
        owner:x.i?.owner||'—',
        ticker:cbStrip(x.tkr||x.i?.tkr),
        title:x.title||x.i?.name||x.tkr||'—',
        // 표시 이름 — 미국 주식은 티커, 한국·일본은 종목명(홈 섹터 펼침과 같은 규칙)
        us:x.cls==='us'||x.i?.cur==='USD',
        amount:perAmount
      });
    }
  });
  return events.sort((a,b)=>a.date-b.date||b.amount-a.amount);
}
function cbDivTipEl(){
  let tip=document.getElementById('cb-div-bar-tip');
  if(!tip){
    tip=document.createElement('div');
    tip.id='cb-div-bar-tip';
    tip.className='table-float-tip cb-dividend-tip';
    tip.setAttribute('role','tooltip');
    document.body.appendChild(tip);
  }
  return tip;
}
function cbDivBarHover(ev, monthIndex){
  const data=window._cbDivBarData;
  if(!data) return;
  const details=(data.monthDetails&&data.monthDetails[monthIndex])||[];
  const total=(data.monthAmt&&data.monthAmt[monthIndex])||0;
  const tip=cbDivTipEl();
  const showOwner=!_cbDivOwner||_cbDivOwner==='전체';
  const rows=details.length
    ? details.map(d=>{
        const ticker=d.ticker&&d.ticker!==d.title?` <span class="cb-div-tip-ticker">(${cbEsc(d.ticker)})</span>`:'';
        const owner=showOwner
          ? `<span class="cb-div-tip-owner">${cbEsc(d.owner||'미지정')}</span>`
          : '';
        return `<div class="cb-div-tip-row${showOwner?' has-owner':''}">${owner}<span class="cb-div-tip-name">${cbEsc(d.title)}${ticker}</span><b>${cbKrw(d.amount)}</b></div>`;
      }).join('')
    : '<div style="opacity:.72">종목별 내역이 없습니다.</div>';
  tip.innerHTML=`<div class="cb-div-tip-title">${monthIndex+1}월 · ${cbKrw(total)}</div>${rows}`;
  tip.style.display='block';
  const rect=tip.getBoundingClientRect();
  let left=ev.clientX+12, top=ev.clientY-rect.height-12;
  if(left+rect.width>window.innerWidth-10) left=ev.clientX-rect.width-12;
  if(top<10) top=ev.clientY+12;
  const bnd=(typeof tipBounds==='function')?tipBounds(ev.currentTarget||ev.target):{left:10,right:window.innerWidth-10};
  left=Math.max(bnd.left,Math.min(left,bnd.right-rect.width));
  tip.style.left=Math.max(10,left)+'px';
  tip.style.top=Math.max(10,Math.min(top,window.innerHeight-rect.height-10))+'px';
}
function cbDivBarHide(){
  const tip=document.getElementById('cb-div-bar-tip');
  if(tip) tip.style.display='none';
}
// ── 배당 '12달 달력 한 장'(2026-12-02 재설계, 사용자 결정) ──
// 숫자 카드 6장·월별 막대 그래프·향후 90일 카드를 한 카드로 합친다: 큰 합계 + 사실 네 줄 + 다음 입금, 아래 12달(막대 + 받는 종목).
// 금액은 예전과 같은 cbDivMonthlyForYear·cbUpcomingDividendSchedule 그대로(새 계산 없음). 표는 큰 10종목만 먼저 보이고 펼친다.
const DIV_TABLE_FOLD=10;
let _cbDivShowAll=false;   // 배당 표 '전체 N종목 보기' — 다른 화면에 갔다 오면 접힌다(cbResetViewState)
function cbDivFold(rows, filtered){ return (filtered||_cbDivShowAll)?rows:rows.slice(0,DIV_TABLE_FOLD); }
function cbDivFoldBtn(n, filtered){
  if(filtered||n<=DIV_TABLE_FOLD) return '';
  return `<button type="button" class="cb-div-fold" data-div-more="1" aria-expanded="${_cbDivShowAll}" onclick="cbDivMoreToggle()">${_cbDivShowAll?`처음 ${DIV_TABLE_FOLD}종목만 보기 ▴`:`전체 ${n}종목 보기 ▾`}</button>`;
}
function cbDivMoreToggle(){ _cbDivShowAll=!_cbDivShowAll; cbRenderDiv(); cbRestoreFilterFocus('cb-divm','data-div-more','1'); }
// 달 이름표의 종목 이름 — 미국은 티커, 한국·일본은 이름(90일 목록과 같은 규칙)
// 달 막대 아래 이름표는 한 줄(2026-12-07 Eddie '두 줄이라 보기 싫다'). 미국은 티커, 한국·일본은 이름에서
// 국내 ETF 운용사 상표(KODEX·TIGER 등)를 뗀 짧은 이름 — 상표는 아래 '어느 종목에서 받나' 표에 그대로 있다.
// 그래도 칸보다 길면 말줄임(…)으로 끝내고 전체 이름은 마우스를 올리면 보인다(title).
const CB_DIV_ETF_BRANDS=/^(?:KODEX|TIGER|RISE|ACE|SOL|KIWOOM|PLUS|HANARO|KOSEF|ARIRANG|TIMEFOLIO|TIME|KBSTAR|KINDEX|1Q|WON|BNK|UNICORN|FOCUS|TREX|HK|VITA|ITF|KCGI|DAISHIN343|마이다스|에셋플러스|파워|마이티|히어로즈|HEROES)\s+(?=\S)/i;
// 국내 ETF 는 운용사 이름을 떼서 짧게 — 떼고 숫자만 남으면('KODEX 200' → '200') 무슨 종목인지 모르니 그대로 둔다(2026-12-12)
function cbDivMonthName(d){
  if (d.ticker&&/^[A-Z]/.test(d.ticker)) return d.ticker;
  const full=String(d.title||d.ticker||'—'), short=full.replace(CB_DIV_ETF_BRANDS,'');
  return /^[\d\s.]+$/.test(short)?full:short;
}
// 작년 실제(2026-12-06 사용자 결정) — 현금 흐름 '배당금' 기록(reportDividendYear 그대로, 세후 입금액)을 같은 달 막대 뒤에 점선 테두리로.
// prev = {amt:[12], cmp:bool} — cmp 가 참(세후 기준)일 때만 '작년 같은 달보다 ▲▼%'를 적는다(세전 예상과 세후 입금을 견주지 않는다).
function cbDivMonthsHtml(cal, nowMonth, prev){
  const amt=cal.monthAmt, det=cal.monthDetails, pa=prev&&Array.isArray(prev.amt)?prev.amt:null;
  const mx=Math.max(1,...amt,...(pa||[])), sel=_cbDivMonthFilter;
  const ghost=m=>pa&&pa[m]>0?`<span class="cb-divm-ghost" style="height:${Math.round(pa[m]/mx*96)}px" aria-hidden="true"></span>`:'';
  // 작년 막대가 더 높으면 금액 글자를 그 위로 올린다(점선과 겹치지 않게)
  const lift=m=>{ if(!pa||!(pa[m]>0)) return ''; const d=Math.round(pa[m]/mx*96)-Math.round(amt[m]/mx*96); return d>0?` style="margin-bottom:${d+6}px"`:''; };
  const yoy=m=>pa&&prev.cmp&&pa[m]>0&&amt[m]>0?(()=>{ const r=(amt[m]/pa[m]-1)*100; return `<small class="cb-divm-yoy ${r>=0?'is-up':'is-dn'}">${r>=0?'▲':'▼'}${Math.abs(Math.round(r))}%</small>`; })():'';
  const who=(d,n)=>d.slice(0,n).map(x=>`<span class="cb-divm-who" title="${cbEsc(x.title||x.ticker||'')}">${cbEsc(cbDivMonthName(x))}</span>`).join('')+(d.length>n?`<span class="cb-divm-who is-more">그 밖 ${d.length-n}</span>`:'');
  const cls=m=>`${nowMonth>=0&&m>=nowMonth?' is-future':''}${m===nowMonth?' is-now':''}${sel===m?' is-sel':sel!=null?' is-dim':''}`;
  const lab=m=>`${m+1}월 ${amt[m]>0?'배당 '+cbKrw(amt[m]):'배당 없음'}${pa?`, 작년 실제 ${pa[m]>0?cbKrw(pa[m]):'없음'}`:''}${sel===m?', 선택됨':''}. 누르면 아래 표가 그 달 종목만 보입니다.`;
  // 넓은 화면: 달 막대 아래 이름표 대신 종목 × 달 점 지도(2026-12-09 사용자 결정 '시각화 극한까지' — 12-07 '이름표 한 줄'을 대신한다).
  // 이름표는 휴대폰 세로 목록에만 남는다.
  const rows=cbDivMapRows(det);
  const desk=`<div class="cb-divm-cal${rows.length?' has-map':''}" role="group" aria-label="월별 배당 달력 — 막대는 그 달 받는 배당, 아래 점은 종목마다 그 달 받는 돈. 달을 누르면 아래 표가 그 달 종목만 보입니다.">${rows.length?'<div class="cb-divm-mapkey" aria-hidden="true"><span>점 넓이 = 그 달 받는 돈</span><span>세로 칸 = 위 막대와 같은 달</span></div>':''}${amt.map((v,m)=>`<button type="button" class="cb-divm-m${cls(m)}" style="--k:${m}" data-div-month="${m}" aria-pressed="${sel===m}" aria-label="${cbEsc(lab(m))}"${v>0?` onclick="cbDivMonthPick(${m})" onmousemove="cbDivBarHover(event,${m})" onmouseleave="cbDivBarHide()"`:' disabled'}>
      <span class="cb-divm-bar"><em class="cb-num"${lift(m)}>${v>0?cbDivShortWon(v):''}</em><i style="height:${Math.round(v/mx*96)}px"></i>${ghost(m)}</span>
      <b>${m+1}월</b>${yoy(m)}</button>`).join('')}${cbDivMapHtml(rows, nowMonth, sel)}</div>`;
  const mob=`<div class="cb-divm-list">${amt.map((v,m)=>`<div class="cb-divm-li${cls(m)}"><b>${m+1}월</b><span class="cb-divm-tr" aria-hidden="true"><i style="width:${(v/mx*100).toFixed(1)}%"></i></span><em class="cb-num">${v>0?cbDivShortWon(v):'—'}</em>${(det[m]||[]).length?`<small>${who(det[m],2)}</small>`:''}</div>`).join('')}</div>`;
  return desk+mob;
}
// 종목 × 달 점 지도(2026-12-09 사용자 결정 '시각화 극한까지') — 줄 = 받는 종목(사람 × 종목, 1년 합 큰 순), 칸 = 위 막대와 같은 달,
// 점 넓이 = 그 달 받는 돈(가장 큰 칸 대비 √, 6~22px). 막대와 같은 cal.monthDetails 라 한 달 점을 모두 더하면 그 달 막대다(새 계산 없음).
// 1년 합계는 아래 '어느 종목에서 받나' 표의 연간 수입과 같아 다시 적지 않는다. 숫자는 표·막대 말풍선에 있으므로 지도는 aria-hidden.
function cbDivMapRows(det){
  const map=new Map();
  (det||[]).forEach((list,m)=>(list||[]).forEach(d=>{
    if(!(d&&d.amount>0)) return;
    const k=(d.owner||'')+'::'+(d.ticker||d.title||'');
    const g=map.get(k)||{owner:d.owner||'',title:d.title||d.ticker||'—',ticker:d.ticker||'',amt:Array(12).fill(0),tot:0};
    g.amt[m]+=d.amount; g.tot+=d.amount; map.set(k,g);
  }));
  return [...map.values()].sort((a,b)=>b.tot-a.tot);
}
function cbDivMapHtml(rows, nowMonth, sel){
  if(!rows||!rows.length) return '';
  const pmx=Math.max(...rows.flatMap(r=>r.amt)), showOwner=!_cbDivOwner||_cbDivOwner==='전체';
  const D=v=>Math.round(Math.max(6,22*Math.sqrt(v/pmx)));
  return rows.map(r=>{
    const nm=r.ticker&&/^[A-Z]/.test(r.ticker)?r.ticker:r.title;
    const cells=r.amt.map((v,m)=>{
      const c=`cb-divm-mapc${m===nowMonth?' is-now':''}${sel===m?' is-sel':sel!=null?' is-dim':''}${v>0?'':' is-none'}`;
      return v>0?`<span class="${c}" data-tip="${cbEsc(`${m+1}월 · ${nm}${showOwner&&r.owner?` · ${r.owner}`:''} · ${cbKrw(v)}`)}"><i style="--d:${D(v)}px"></i></span>`:`<span class="${c}"><i></i></span>`;
    }).join('');
    return `<div class="cb-divm-maprow" aria-hidden="true"><span class="cb-divm-mapname" title="${cbEsc([r.title,r.ticker].filter(Boolean).join(' · '))}"><b>${cbEscWrap(nm)}</b>${showOwner&&r.owner?`<small>${cbEsc(r.owner)}</small>`:''}</span>${cells}</div>`;
  }).join('');
}
function cbDivPrevYear(year, nowY, ownerF, net){
  if(year!==nowY||typeof reportDividendYear!=='function') return null;
  const d=reportDividendYear(year-1, ownerF, finLocalDateKey(new Date()));
  if(!d||!d.recorded) return null;
  const amt=d.months.map(m=>Number(m.v)||0), total=amt.reduce((a,b)=>a+b,0);
  return total>0?{amt,total,cmp:!!net}:null;
}
function cbDivHeroHtml(o){
  const {basisLabel,year,nowY,cal,nowMonth,calTotal}=o;
  const calHead=year===nowY
    ? `${year}년 달마다 · ${basisLabel} 예상`
    : `${year}년 달마다 · ${basisLabel} ${cal.actual?`<span data-tip="과거 주당 지급 이력에 현재 보유수량·계좌 세제·현재 환율을 적용한 재구성 값입니다.">지급 이력으로 다시 계산 ${cal.coverage.covered}/${cal.coverage.total}</span>`:'예상'} · 합계 <b class="cb-num">${cbDisp(calTotal)}</b>`;
  // 2026-12-06 시안3: 위쪽 큰 합계·사실 네 줄은 지표 한 줄(cbDivKpis)로 옮기고, 이 판은 12달 막대 '언제 얼마 받나' 하나만.
  const headTip='막대 = 그 달 받는 배당, 아래 점 = 종목마다 그 달 받는 돈(점 넓이). 막대를 누르면 아래 표가 그 달 종목만 보입니다.';
  // 지난 달을 받은 금액으로 오해하지 않게 말풍선이 아니라 보이는 글자로 둔다.
  const headNote=nowMonth>=0?'빗금은 이번 달부터 앞으로 받을 추정(12달 모두 추정)':'막대를 누르면 아래 표가 그 달만';
  return `<section class="cb-panel pro-p pro-c12 cb-div-hero">
    ${cbProHead(`${year===nowY?'':year+'년 '}언제 얼마 받나`,`<span>${year===nowY?headNote:calHead}</span><button type="button" class="pro-link" onclick="cbGoCalendar(_cbDivOwner)">날짜별 일정 ›</button>`,headTip)}
    ${o.prevYear?`<div class="cb-divm-legend"><span><i class="cb-divm-sw"></i>${year}년 ${basisLabel} 예상</span><span><i class="cb-divm-sw is-ghost"></i>${year-1}년 실제 입금 <small>(현금 흐름 '배당금' 기록 · 세후 · 적지 않은 달은 0)</small></span>${o.prevYear.cmp?`<span>▲▼ = 작년 같은 달보다</span>${o.prevYear.total>0?`<span class="cb-divm-legend-tot">작년 합계 대비 <b class="cb-num" style="${cbUpDn(calTotal-o.prevYear.total)}">${calTotal>=o.prevYear.total?'+':'−'}${Math.abs(Math.round((calTotal/o.prevYear.total-1)*100))}%</b></span>`:''}`:'<span>▲▼ 비교는 세후 기준에서 보입니다</span>'}</div>`:''}
    ${cbDivMonthsHtml(cal, nowMonth, o.prevYear)}
  </section>`;
}
// 배당 지표 한 줄(2026-12-06 시안3) — 값은 예전 큰 합계·사실 줄·다음 입금 그대로, 이름은 쉬운 말.
function cbDivKpis(o){
  const {divAnnual,divCost,avgG,basisLabel,next,ownerF}=o;
  // '지금 가격 대비' 분모 = 소유주 필터의 투자자산 평가액(현금 제외, 배당 없는 종목 포함) — 새 계산이 아니라 assetValueKRW 합.
  const own=cbAllRows().filter(r=>r.i.grp!=='현금'&&(!ownerF||r.i.owner===ownerF));
  const valueAll=own.reduce((s,r)=>s+(r.val||0),0);
  // 지표 칸 작은 그림(2026-12-09 사용자 결정 '시각화 극한까지') — 모두 이 화면이 이미 계산한 값(목록·12달·일정)만 쓴다.
  const list=(o.list||[]).filter(x=>x.incomeKRW>0).sort((a,b)=>b.incomeKRW-a.incomeKRW);
  const valueDiv=own.filter(r=>cbDivIncomeKRW(r.i)>0).reduce((s,r)=>s+(r.val||0),0);
  // 한 달 평균 점 띠는 올해 예상 그래프일 때만(12달 합 = 1년 배당 예상). 지난 연도를 고르면 그 해 지급 이력이라 평균선과 다른 값이다.
  const months=o.cal&&o.year===o.nowY&&!o.cal.actual?o.cal.monthAmt:null, mMax=months?Math.max(0,...months):0;
  const yocs=list.map(x=>x.yoc).filter(v=>Number.isFinite(v)&&v>=0), yAll=divCost>0?divAnnual/divCost*100:null;
  const yStep=Math.max(...yocs,yAll||0,4)<=8?1:Math.max(...yocs,yAll||0)<=20?2:5, yTop=Math.max(4,Math.ceil(Math.max(...yocs,yAll||0)/yStep)*yStep);
  const N=30, t0=new Date(); t0.setHours(0,0,0,0);
  const byDay=new Map(); (o.upcoming||[]).filter(e=>!e.boundary).forEach(e=>{ const k=Math.round((new Date(e.date.getFullYear(),e.date.getMonth(),e.date.getDate())-t0)/86400000); if(k>=0&&k<=N) byDay.set(k,(byDay.get(k)||0)+e.amount); });
  const dMax=Math.max(0,...byDay.values()), dFirst=byDay.size?Math.min(...byDay.keys()):null;
  const vizNext=byDay.size?cbVizDots([...byDay].map(([k,v])=>({x:k/N,d:Math.round(Math.max(7,18*Math.sqrt(v/dMax))),op:k===dFirst?1:.4})),{color:'var(--div-bar)',grid:[0,7,14,21,28].map(k=>k/N),now:0}):'';
  const growTip='주당 배당의 연평균 성장률(CAGR)을 배당수입 비중으로 가중평균했습니다. 완결 연도가 2개 미만이면 최근 12개월과 직전 12개월을 비교합니다. '+o.growthHistoryTip;
  const nextTip='과거 지급 패턴 × 현재 보유량 기준 세전 추정입니다. 진한 날짜는 회사 발표일(미국 날짜라 국내 입금은 하루쯤 늦을 수 있음), ‘경’은 추정일입니다.';
  const nextName=next?((next.us?next.ticker:next.title)||next.ticker||next.title):'';
  return cbProKpis([
    {label:'1년 배당 예상', value:cbDisp(divAnnual), wide:true, countUp:true,
      viz:cbVizSeg(list.map((x,k)=>({v:x.incomeKRW,c:'var(--div-bar)',op:k<3?1:.4}))),
      left:`${basisLabel} · 지금 보유 기준`, right:list.length>1?'조각 = 종목(큰 순서)':null},
    {label:'한 달 평균', value:cbDisp(divAnnual/12),
      viz:months&&mMax>0?cbVizDots(months.map(v=>({x:v/mMax})),{color:'var(--div-bar)',mark:divAnnual/12/mMax}):'',
      left:'1년 배당 ÷ 12', right:months&&mMax>0?'점 = 달 · 선 = 평균':null},
    {label:'지금 가격 대비', tip:'연간 배당 ÷ 지금 투자자산 평가액(배당 없는 자산 포함). 막대 = 배당 주는 종목 | 그 밖 투자자산.', value:valueAll>0?(divAnnual/valueAll*100).toFixed(2):'—', unit:valueAll>0?'%':'',
      viz:valueAll>0&&valueDiv>0?cbVizSeg([{v:valueDiv,c:'var(--div-bar)'},{v:valueAll-valueDiv,c:'var(--t3)',op:.32}]):'',
      left:valueAll>0&&valueDiv>0?`배당 주는 종목이 투자자산의 ${Math.round(valueDiv/valueAll*100)}%`:'투자자산 전체에서 나오는 배당률'},
    {label:'산 값 대비', tip:'배당 지급 종목 전체의 매입원가 대비 배당수입 비율(YoC). 점 = 종목마다 내 매입가 대비, 선 = 전체.', value:divCost>0?(divAnnual/divCost*100).toFixed(2):'—', unit:divCost>0?'%':'',
      viz:yocs.length?cbVizDots(yocs.map(v=>({x:v/yTop})),{color:'var(--div-bar)',mark:yAll!=null?yAll/yTop:null,grid:Array.from({length:yTop/yStep+1},(_,k)=>k*yStep/yTop)}):'',
      left:yocs.length?'점 = 종목 · 선 = 전체':'배당 종목을 산 돈에서 나오는 배당률', right:yocs.length?`0~${yTop}%`:null},
    {label:'배당이 느는 속도', tip:growTip, value:avgG==null?'—':(avgG>=0?'+':'')+avgG.toFixed(1)+'%', tone:avgG==null?'color:var(--lab)':cbUpDn(avgG), left:'1년에 평균 몇 %씩 늘었나', right:`<span class="cb-div-history-status">${o.growthLine}</span>`},
    {label:'다음 입금', tip:nextTip, value:next?'+'+shortWon(next.amount):'—', tone:next?'color:var(--up)':'color:var(--lab)', viz:vizNext,
      left:next?`<em class="${next.exact?'':'is-estimated'}">${cbEsc(next.dateLabel)}</em> ${cbEsc(nextName)}`:'90일 안에 예정 없음', right:vizNext?'오늘 → 30일':null},
  ],'is-div is-six is-wrap');
}
function cbRenderDiv(){
  cbEnsureDivHist();
  const el = document.getElementById('cb-divm'); if(!el) return;
  const ownerF = (_cbDivOwner && _cbDivOwner!=='전체') ? _cbDivOwner : null;
  const netBasis = _cbDivBasis==='net';
  const allRows = cbAllRows().filter(r=>cbDivOf(r.i));
  let rows = ownerF ? allRows.filter(r=>r.i.owner===ownerF) : allRows;

  // 세후 계산은 계좌 단위 세율이 필요하므로 다계좌 취합 '전' 행으로 배분한다.
  // 소유주별 금융소득 게이지는 소유주 필터와 무관하게 가구 전체를 보여준다.
  const divKeyOf = r => r.i.owner + '::' + cbStrip(r.i.tkr);
  const alloc = cbDivTaxAllocate(allRows.map(r=>({
    owner:r.i.owner, acc:r.i.acc, us:divUsListed(r.i), gross:cbDivIncomeKRW(r.i), key:divKeyOf(r)
  })));
  const netByKey = new Map();
  alloc.list.forEach(e=>{
    const cur = netByKey.get(e.key) || {gross:0, net:0, tax:0};
    cur.gross+=e.gross; cur.net+=e.net; cur.tax+=e.tax;
    netByKey.set(e.key, cur);
  });

  // 같은 소유주+티커(다계좌) 취합
  const merged = new Map();
  rows.forEach(r=>{
    const key = divKeyOf(r);
    const lot={owner:r.i.owner,acc:r.i.acc,qty:(r.i.qty||0)};
    if (merged.has(key)){ const m = merged.get(key); m.qty += lot.qty; m.cost += r.cost; m.taxLots.push(lot); if(r.i.acc) m.accts.add(r.i.acc); }
    else merged.set(key, { key, i:r.i, cl:r.cl, cls:r.cls, title:r.title, tkr:r.tkr, chip:r.chip, qty:lot.qty, cost:r.cost, idx:r.idx, accts:new Set(r.i.acc?[r.i.acc]:[]), taxLots:[lot] });
  });
  const list = cbSortDividendRows(Array.from(merged.values()).map(m=>{
    const d = cbDivOf(m.i);
    const grossKRW = d.annualDps * m.qty * cbRate(d.cur || m.i.cur);
    const tx = netByKey.get(m.key) || {gross:grossKRW, net:grossKRW, tax:0};
    const netKRW = tx.net;
    const growth = cbDivGrowthInfo(m.i);
    const g = growth.value;
    const rate = cbRate(m.i.cur);
    const avgNative = (m.qty>0 && rate>0) ? m.cost/(m.qty*rate) : cbAvgNative(m.i);
    const accountInfos=Array.from(m.accts.size?m.accts:new Set([m.i.acc])).map(acc=>cbDivTaxInfo(acc, divUsListed(m.i)));
    const taxTip=Array.from(new Set(accountInfos.map(info=>info.label))).join(' · ');
    const taxZeroLabel=Array.from(new Set(accountInfos.map(info=>info.type==='연금'?'과세이연':info.type==='ISA'?'공제 적용':'비과세'))).join('·');
    // incomeKRW 는 현재 표시 기준을 따른다 — 캘린더·TOP3·집중도가 모두 이 값을 쓴다.
    const incomeKRW = netBasis ? netKRW : grossKRW;
    const netRatio = grossKRW>0 ? netKRW/grossKRW : 1;
    return { ...m, d, incomeKRW, grossKRW, netKRW, taxKRW:tx.tax, taxTip, taxZeroLabel, netRatio, g, growth, avgNative,
      yoc: avgNative>0 ? (d.annualDps*(netBasis?netRatio:1))/avgNative*100 : null };
  }));

  const divAnnual = list.reduce((s,x)=>s+x.incomeKRW,0);
  const divCost = list.reduce((s,x)=>s+x.cost,0) || 1;
  // 평균 배당성장률 — 배당 이력으로 CAGR 이 산출된 종목만 배당수입 가중평균한다.
  // (전체 배당수입으로 나누면 이력이 없는 종목이 분모만 키워 0쪽으로 희석된다)
  const gList = list.filter(x=>x.g!=null);
  const rawHistoryList = list.filter(x=>x.growth.status!=='missing');
  const insufficientHistoryList = list.filter(x=>x.growth.status==='insufficient');
  const missingHistoryList = list.filter(x=>x.growth.status==='missing');
  const noneHistoryList = list.filter(x=>x.growth.status==='none');
  const gBase = gList.reduce((s,x)=>s+x.incomeKRW,0);
  const avgG = gBase>0 ? gList.reduce((s,x)=>s+x.g*x.incomeKRW,0)/gBase : null;
  // 종목 이름은 세 개까지만 적고 나머지는 '외 N종목' — 이름을 다 늘어놓으면 설명 상자가 8줄까지 길어졌다(2026-12-08 소연 '설명 요약').
  const histNames=l=>{ const n=l.map(x=>x.title||x.tkr); return n.length>3?`${n.slice(0,3).join(', ')} 외 ${n.length-3}종목`:n.join(', '); };
  const growthHistoryTip = [
    `계산한 종목 ${gList.length}개.`,
    insufficientHistoryList.length
      ? `상장 2년 미만: ${histNames(insufficientHistoryList)}.`
      : '',
    noneHistoryList.length
      ? `지급 이력 없음: ${histNames(noneHistoryList)}.`
      : '',
    missingHistoryList.length
      ? `이력 못 받음: ${histNames(missingHistoryList)}.`
      : ''
  ].filter(Boolean).join(' ');
  const top3Div = [...list].sort((a,b)=>b.incomeKRW-a.incomeKRW).slice(0,3);
  // 표 '배당 비중' 칸 막대(2026-12-09 '시각화 극한까지') — 길이는 가장 큰 종목 대비(달을 골라 줄이 줄어도 같은 눈금)
  const shareMax = Math.max(0,...list.map(x=>x.incomeKRW));
  const top3DivShare = divAnnual>0
    ? top3Div.reduce((s,x)=>s+x.incomeKRW,0)/divAnnual*100
    : 0;

  // 조회 연도 목록 (배당 이력 연도 + 올해)
  const nowY = String(new Date().getFullYear());
  const raw = window._divHistoryRawCache || {};
  const yrSet = new Set([nowY]);
  list.forEach(x=>{ const h=raw[cbStrip(x.i.tkr)]; if(h&&Array.isArray(h.events)) h.events.forEach(ev=>{ const y=String(ev.date||'').slice(0,4); if(/^\d{4}$/.test(y)) yrSet.add(y); }); });
  const years = Array.from(yrSet).sort((a,b)=>b.localeCompare(a));
  const year = (_cbDivYear && years.includes(_cbDivYear)) ? _cbDivYear : nowY;
  const cal = cbDivMonthlyForYear(list, year, netBasis);
  // 올해 예상 그래프에서만 이번 달 위치를 표시한다(지난 연도는 지급 이력 재구성, 내년은 전부 앞으로라 구분할 것이 없다).
  const divNowMonth = (!cal.actual && year===nowY) ? new Date().getMonth() : -1;
  const calTotal = cal.monthAmt.reduce((s,v)=>s+v,0);
  const upcomingDividends=cbUpcomingDividendSchedule(list,90);
  window._cbDivBarData = { monthAmt:cal.monthAmt, monthDetails:cal.monthDetails };
  const selectedDetails = _cbDivMonthFilter==null ? null : (cal.monthDetails[_cbDivMonthFilter]||[]);
  const selectedTickers = selectedDetails ? new Set(selectedDetails.map(d=>cbStrip(d.ticker||d.title))) : null;
  const visibleList = selectedTickers
    ? list.filter(x=>selectedTickers.has(cbStrip(x.tkr||x.title)))
    : list;

  // 소유주 버튼·표시 기준·조회 연도는 메인 제목 라인(글로벌 헤더) 우측으로
  const basisLabel = netBasis ? '세후' : '세전';
  const divRuleRate=_taxRuleValue('dividend.generalWithholdingCombinedRate',0.154,year);
  const isaRuleRate=_taxRuleValue('isa.separateTaxCombinedRate',0.099,year);
  const isaRuleExempt=_taxRuleValue('isa.generalExemptionKrw',2_000_000,year);
  const divTaxTip=`${year}년 규칙: 일반계좌 원천징수 ${(divRuleRate*100).toFixed(1)}%. ISA는 순소득에서 ${Math.round(isaRuleExempt).toLocaleString()}원 공제 후 ${(isaRuleRate*100).toFixed(1)}%(화면 값은 연간 참고치). 연금·IRP는 과세이연입니다.`;
  cbSetHead(
    `지금 보유 기준 · <span data-tip="Yield on Cost(YoC) — 내 평단가 대비 연간 배당금 비율. 배당성장 + 장기보유의 효과를 보여줍니다. 평단가는 가중평균입니다.">내 매입가는 평단가</span>`,
    `<div class="owner-tabs cb-div-basis" style="display:inline-flex;gap:3px">
       <button class="owner-btn${netBasis?'':' active'}" data-div-basis="gross" onclick="cbDivBasis('gross')" aria-pressed="${!netBasis}">세전</button>
       <button class="owner-btn${netBasis?' active':''}" data-div-basis="net" onclick="cbDivBasis('net')" aria-pressed="${netBasis}">세후</button>
     </div>
     ${cbOwnerBtns(_cbDivOwner,'cbDivOwner')}
     <label class="cb-div-year" style="display:flex;align-items:center;gap:6px;font-size:var(--fs-cap);color:var(--lab);font-weight:600">연도
       <select class="cb-input" data-div-year="1" onchange="cbDivYear(this.value)" style="padding:6px 9px">${years.map(y=>`<option value="${y}" ${y===year?'selected':''}>${y}년</option>`).join('')}</select>
     </label>`
  );
  // 배당 이력 요청이 끝났는데(실패·일부만) 이 종목들 이력이 하나도 없으면 '조회 중'으로 멈춰 두지 않는다 — 다음에 이 화면을 열면 다시 받는다.
  const histTried = ['error','partial','complete'].includes(window._divHistoryCoverage?.status);
  const heroArg = {list, divAnnual, divCost, top3Div, top3DivShare, avgG, growthLine:avgG==null&&rawHistoryList.length===0?(histTried?'이력을 받지 못했습니다':'이력 조회 중…'):`산출 ${gList.length}/${list.length} · 원본 ${rawHistoryList.length}/${list.length}`, growthHistoryTip, basisLabel, year, nowY, cal, nowMonth:divNowMonth, calTotal, next:upcomingDividends.find(x=>!x.boundary)||null, upcoming:upcomingDividends, ownerF, prevYear:cbDivPrevYear(year, nowY, ownerF, netBasis)};
  const owners = alloc.owners.filter(o=>o.gross>0).sort((a,b)=>OWNERS.indexOf(a.owner)-OWNERS.indexOf(b.owner));
  const ownerMax = Math.max(1,...owners.map(o=>o.gross||0));
  const taxSum = alloc.owners.reduce((s,o)=>s+(o.tax||0),0);
  const topTip='연간 예상 배당 수입 중 큰 3종목의 몫입니다. 낮을수록 배당원이 잘 나뉘어 있습니다.\n'+top3Div.map((x,k)=>`${k+1}. ${[ownerF?'':x.i.owner,x.title||'종목명 미확인'].filter(Boolean).join(' · ')} ${cbDisp(x.incomeKRW)}`).join('\n');
  const ownersTip=`소유주별 세전 연간 배당과 예상 배당세입니다(소유주 버튼과 상관없이 가족 전체). '2천만 기준'은 입력된 일반계좌 배당 기준 금융소득 근접도(${cbDisp(CB_FIN_INCOME_THRESHOLD)} 대비)라 종합과세 판정이 아닙니다(예적금 이자 빠짐).`;
  el.classList.add('pro','pro-div');
  el.innerHTML = `
    ${cbDivKpis(heroArg)}
    ${cbDivHeroHtml(heroArg)}
    <section class="cb-panel pro-p pro-c12 cb-div-owners">
      ${cbProHead('누가 얼마 받나 · 세전',`<span><span data-tip="${cbEsc(topTip)}">상위 3종목</span>이 <b class="cb-num">${top3DivShare.toFixed(0)}%</b> · 배당세 합계 <b class="cb-num" style="color:var(--dn)">−${cbDisp(taxSum)}</b></span>`,ownersTip)}
      <div class="cb-divo-list" style="--n:${Math.max(1,owners.length)}">${owners.map((o,k)=>cbDivOwnerRowHtml(o,ownerMax,k)).join('') || '<div class="pro-empty">배당 지급 종목이 없습니다.</div>'}</div>
    </section>
    <div class="cb-panel pro-p pro-c12 cb-table-panel cb-div-history-panel">
      <div class="cb-div-table-toolbar">${cbProHead('어느 종목에서 받나',`${_cbDivMonthFilter!=null?`<button type="button" class="cb-btn cb-div-month-clear" onclick="cbDivMonthPick(${_cbDivMonthFilter})">${_cbDivMonthFilter+1}월 ${cal.actual?'지급':'예상'} 종목 · 전체 보기 ×</button>`:'<span>줄을 누르면 수량·주당 배당·배당락</span>'}`)}</div>
      <!-- 칸 폭은 .cb-div-head/.cb-div-row 격자(workspace-ui.css)가 정한다 — 한 칸만 flex:1 이고 나머지가 고정 폭이면
           표가 1110px 를 넘어 오른쪽 세 칸(배당성장·주기·배당락)이 화면 밖으로 밀렸다. 머리글 '종목'은 국기 칸부터 두 칸을 덮는다. -->
      <div class="cb-thead cb-div-head">
        <span>${cbSortBtn('div','owner','소유주','text')}</span><span class="cb-div-c-name">${cbSortBtn('div','name','종목','text')}</span><span class="r">${cbSortBtn('div','income',`연간 수입 · ${basisLabel}`)}</span><span class="r cb-mobile-secondary">${cbSortBtn('div','tax',`<span data-tip="${cbEsc(divTaxTip)}">배당세</span>`)}</span><span class="r">${cbSortBtn('div','share','<span data-tip="현재 선택된 소유주의 연간 예상 배당 수입에서 해당 종목이 차지하는 비중">배당 비중</span>')}</span><span class="r cb-mobile-secondary">${cbSortBtn('div','yoc','<span data-tip="Yield on Cost(YoC) — 내 평단가 대비 연간 배당금 비율">내 매입가 대비</span>')}</span><span class="r cb-mobile-secondary">${cbSortBtn('div','yld','<span data-tip="지금 주가 대비 연간 배당금 비율(세전 — 세전·세후 선택과 상관없음). 내 매입가 대비보다 낮으면 그동안 주가가 올랐다는 뜻입니다.">시가수익률</span>')}</span><span class="r cb-mobile-secondary">${cbSortBtn('div','cycle','주기','text')}</span>
      </div>
      ${cbDivFold(cbSortRows('div',visibleList,{
        owner:x=>cbOwnerRank(x.i.owner), name:x=>x.title||'', income:x=>x.incomeKRW, share:x=>x.incomeKRW, tax:x=>x.taxKRW,
        yoc:x=>x.yoc, yld:x=>x.d.yldNum>0?x.d.yldNum:null, cycle:x=>x.d.cycle&&x.d.cycle!=='-'?x.d.cycle:null,
      }),_cbDivMonthFilter!=null).map(x=>{ const key=cbDivRowKey(x), open=_cbDivOpen.has(key); return `
        <div class="cb-div-row${open?' is-open':''}" role="button" tabindex="0" aria-expanded="${open}" data-div-key="${cbEsc(key)}" onclick="cbDivRowToggle(this.dataset.divKey)">
          <span>${cbOwnerTag(x.i.owner)}</span>
          <span class="cb-div-c-flag">${cbFlagSvg(x,15)}</span>
          <div class="cb-div-c-asset">
            <span class="cb-asset-inline cb-tip-block" data-overflow-tip="${cbEsc([x.title,x.tkr].filter(Boolean).join(' · '))}">
              <span class="cb-asset-name" data-overflow-watch>${cbEsc(x.title)}</span>
              ${x.tkr?`<span class="cb-asset-ticker" data-overflow-watch>${cbEsc(x.tkr)}</span>`:''}
            </span>
          </div>
          <span class="r b">${cbDisp(x.incomeKRW)}</span>
          <span class="cb-num cb-mobile-secondary r cap" style="${x.taxKRW>0?'color:var(--dn)':'color:var(--lab)'}" data-tip="${cbEsc(Array.from(x.accts).join('+')||'계좌 미지정')} · ${cbEsc(x.taxTip)}">${x.taxKRW>0?'−'+cbDisp(x.taxKRW):cbEsc(x.taxZeroLabel)}</span>
          <span class="r b mut">${divAnnual>0?cbBarCell((x.incomeKRW/divAnnual*100).toFixed(1)+'%',shareMax>0?x.incomeKRW/shareMax:0,'var(--div-bar)'):'—'}</span>
          <span class="cb-mobile-secondary r cb-div-c-yoc">${x.yoc!=null?x.yoc.toFixed(2)+'%':'—'}</span>
          <span class="cb-mobile-secondary r cb-div-c-yld">${x.d.yldNum>0?x.d.yldNum.toFixed(2)+'%':'—'}</span>
          <span class="cb-mobile-secondary r cap mut">${x.d.source==='naver'&&(!x.d.cycle||x.d.cycle==='-')?'<span data-tip="네이버 증권에서 연간 배당금만 확인한 종목입니다. 지급 주기·지급월은 받지 못해 분기 지급으로 가정해 나눴습니다.">추정</span>':cbEsc(x.d.cycle||'—')}<i class="cb-div-caret" aria-hidden="true">${open?'▾':'▸'}</i></span>          ${open?`<div class="cb-div-more">보유 <b>${Number(x.qty||0).toLocaleString(undefined,{maximumFractionDigits:4})}주</b> · 주당 배당 <b>${cbFmtNative(x.d.annualDps, x.d.cur||x.i.cur)}</b>/년 · 배당성장 <b>${x.g!=null?`<span data-tip="${cbEsc(cbDivGrowthTip(x.growth))}" style="${cbUpDn(x.g)}">${x.g>=0?'+':''}${x.g.toFixed(1)}%${x.growth.basis==='ttm'?' (12개월)':''}</span>`:`<span data-tip="${cbEsc(cbDivGrowthTip(x.growth))}">${x.growth.status==='none'?'지급 이력 없음':x.growth.status==='insufficient'?'상장 2년 미만':'자료 없음'}</span>`}</b> · <span data-tip="이 날짜 전까지 매수해야 다음 배당을 받을 수 있는 기준일">배당락</span> <b>${cbEsc(x.d.exDiv||'—')}</b></div>`:''}
        </div>`;}).join('') || '<div style="padding:20px;text-align:center;color:var(--dim);font-size:var(--fs-cap)">배당 지급 종목이 없거나 배당 정보를 아직 불러오지 못했습니다.</div>'}
      ${cbDivFoldBtn(visibleList.length,_cbDivMonthFilter!=null)}
    </div>
    ${typeof assetTaxRuleDisclosureHtml==='function'?assetTaxRuleDisclosureHtml('dividend',year):''}`;
}
function cbDivMonthPick(m){
  const month=Number(m);
  _cbDivMonthFilter=(_cbDivMonthFilter===month?null:month);
  cbDivBarHide();
  cbRenderDiv();
  requestAnimationFrame(()=>document.querySelector('#cb-divm .cb-div-history-panel')?.scrollIntoView({behavior:'smooth',block:'start'}));
}
function cbDivOwner(o){ _cbDivOwner=o; _cbDivMonthFilter=null; cbRenderDiv(); cbRestoreFilterFocus('cb-head-widgets','data-owner',o); }
function cbDivYear(y){ _cbDivYear=y; _cbDivMonthFilter=null; cbRenderDiv(); cbRestoreFilterFocus('cb-head-widgets','data-div-year','1'); }
// 세전/세후 전환 — 카드·캘린더·종목표·TOP3 가 모두 같은 기준을 따른다.
function cbDivBasis(b){ _cbDivBasis = (b==='net'?'net':'gross'); cbDivBarHide(); cbRenderDiv(); cbRestoreFilterFocus('cb-head-widgets','data-div-basis',_cbDivBasis); }
