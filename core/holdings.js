// core/holdings.js — 보유 목록 — 소유주 전환, 보유 목록 표, 추가·수정 창, 매수·매도 창
// (2026-11-23 script.js 에서 그대로 옮겨 나눈 조각. 로드 순서는 index.html·scripts/tests/_source.mjs)
// =============================================
// changeOwner - 메인 렌더링
// =============================================
function changeOwner(owner, btn) {
  currentOwner=owner;
  // 메인 owner 탭(#owner-tabs-container)만 갱신 — cashflow/bubble 등 별도 owner 바의 활성 상태는
  // 사용자가 해당 바 버튼을 직접 클릭했을 때만 변경되도록 격리한다 (수동 새로고침 시 소유주 이동 방지)
  if (btn){document.querySelectorAll('#owner-tabs-container .owner-btn').forEach(b=>b.classList.remove('active'));btn.classList.add('active');}
  else{document.querySelectorAll('#owner-tabs-container .owner-btn').forEach(b=>{if(b.innerText===owner)b.classList.add('active');else b.classList.remove('active');});}

  // 소유주명 타이틀 반영 (현재 활성 뷰에 따라 타이틀 업데이트)
  const dispOwnerTitle = owner==='전체' ? '통합' : owner;
  const mainTitleEl = document.getElementById('main-title');
  if (mainTitleEl) {
    const activeViewEl = document.querySelector('.view-section.active');
    if (activeViewEl && activeViewEl.id==='view-holdings') mainTitleEl.textContent = dispOwnerTitle + ' 자산 내역';
  }

  // holdings 소유주 필터 동기화
  const hof = document.getElementById('holdings-owner-filter');
  if (hof) hof.value = owner;

  renderPortfolio(owner);
  syncDivHistory();

  // [프리미엄 개선] 버블 차트 자산 마인드맵 동기화
  _bubbleOwner = owner;
  if(typeof renderBubbleChart==='function'){
    const activeView = document.querySelector('.view-section.active');
    if(activeView && activeView.id==='view-bubble') renderBubbleChart('weight');
  }
}

// =============================================
// 포트폴리오 테이블
// =============================================
function makeEditable(el,owner,tkr,field,isCash=false,itemIdx=-1) {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  if(el.querySelector('input')||el.querySelector('select'))return;
  // 인덱스 기반 조회 우선 (중복 티커 지원)
  const item = (itemIdx >= 0 && pfolioData[itemIdx]) ? pfolioData[itemIdx] : pfolioData.find(i=>i.tkr===tkr&&i.owner===owner);
  if(!item)return;
  const originalHTML=el.innerHTML;
  const originalValue=item[field]; // 원래 값 저장 (ESC 복원용)
  const input=document.createElement('input');
  input.type='text';
  input.setAttribute('inputmode','decimal');   // 입력 중 쉼표(전역 처리가 붙는다) — 저장은 쉼표를 뗀다
  input.className='editable-input';
  input.style.cssText='width:'+(isCash?'110px':'80px')+';min-width:60px;max-width:120px;padding:3px 5px;font-size:var(--fs-cap);border:1px solid var(--acc);border-radius:4px;background:var(--modal-bg);color:var(--t1);font-family:var(--font-num);display:inline-block;box-sizing:border-box';
  if(item.grp==='현금'&&field==='qty') input.style.width='110px';
  // 가상화폐 평단가는 칸에 보이는 그대로 원화로 받는다(2026-12-10) — 예전엔 달러로 저장된 평단(52,000)이 그대로 떠 표의 ₩71,760,000 과 달랐다.
  const cryptoAvg=item.grp==='가상화폐'&&field==='avgP';
  input.value = cryptoAvg ? cryptoAvgKRWValue(item) : item[field];
  let cancelled=false;
  let isSaving=false;
  const save=async()=>{
    if(cancelled||isSaving)return;
    isSaving=true;
    const rawVal=input.value.replace(/,/g,'');
    const newValue=parseFloat(rawVal);
    if(!isNaN(newValue)&&(cryptoAvg?newValue!==cryptoAvgKRWValue(item):newValue!==originalValue)){
      item[field]=newValue;
      if(cryptoAvg) item.avgKRW=true;
      if(isCash){item.curP=1;item.avgP=1;}
      // 수량·매입가를 직접 고쳤으면 그 값이 오늘 기준이다 — 이전 분할을 다시 곱하지 않는다.
      if(field==='qty'||field==='avgP') item.splitCheckedAt=finLocalDateKey(new Date());
      syncDivHistory();changeOwner(currentOwner, null);await saveAssetsToKV();
    } else {el.innerHTML=originalHTML;}
  };
  input.onblur=save;
  input.onkeydown=e=>{
    if(e.key==='Enter'){input.blur();}
    if(e.key==='Escape'){
      cancelled=true;
      el.innerHTML=originalHTML; // 원래 표시로 복원 (blur 이후 save 무시됨)
    }
  };
  el.innerHTML='';el.appendChild(input);input.focus();input.select();
}

// 가상화폐 평단가를 원화로(입력 칸·매수 창에 보이는 값). 100원 아래 코인은 소수 둘째 자리까지.
function cryptoAvgKRWValue(item){
  const v=assetAvgNative(item)*curRate('USD');
  return v>=100?Math.round(v):Math.round(v*100)/100;
}
// 보유 목록 화면 상태 — 자산군 탭·검색·시세 미조회만 보기. 메모리에만 두고 저장하지 않는다.
let _holdingsTab='주식', _holdingsQ='', _holdingsStaleOnly=false;
const HOLDINGS_TABS=['주식','가상화폐','금','현금'];
// 표시 필터 — 행을 숨길 뿐 그룹 합계·숫자 카드 계산에는 영향을 주지 않는다.
function holdingsRowMatches(i){
  if(_holdingsStaleOnly && !i._priceStale) return false;
  const q=(_holdingsQ||'').trim().toLowerCase();
  if(!q) return true;
  return [i.name,i.tkr,i.broker,i.acc,i.owner].some(v=>String(v||'').toLowerCase().includes(q));
}
function setHoldingsTab(g){
  if(!HOLDINGS_TABS.includes(g)) return;
  _holdingsTab=g; renderPortfolio(currentOwner);
  document.querySelector(`#portfolio-tables .holdings-tab[data-grp="${g}"]`)?.focus();
}
function holdingsSearch(v){
  _holdingsQ=String(v||''); renderPortfolio(currentOwner);
  const inp=document.getElementById('holdings-search');
  if(inp){ inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
}
function holdingsToggleStale(on){
  _holdingsStaleOnly=!!on; renderPortfolio(currentOwner);
  document.getElementById('holdings-stale-only')?.focus();
}
// opts.kpisOnly: 숫자 카드 HTML 만 돌려준다(계좌별 보기가 같은 카드를 쓴다, 2026-11-19). DOM·상태를 건드리기 전에 돌아가고 계좌 필터는 '전체'로 본다.
function renderPortfolio(owner, opts) {
  const kpisOnly=!!(opts&&opts.kpisOnly);
  const brokerF=kpisOnly?'전체':_holdingsBrokerFilter;
  const items=getFilteredAssets(owner);
  const groups={'주식':[],'가상화폐':[],'금':[],'현금':[]};
  items.forEach(i=>{if(groups[i.grp])groups[i.grp].push(i);});
  // 주식 증권사·계좌 필터: 옵션은 주식 종목에서만 수집
  const stockCombos=[];
  const _stockSeen=new Set();
  groups['주식'].forEach(i=>{
    const key=(i.broker||'')+_BROKER_ACC_SEP+(i.acc||'');
    if(!_stockSeen.has(key)){_stockSeen.add(key);stockCombos.push({broker:i.broker||'',acc:i.acc||'',key});}
  });
  stockCombos.sort((a,b)=>{const br=a.broker.localeCompare(b.broker);return br!==0?br:a.acc.localeCompare(b.acc);});
  if(!kpisOnly&&_holdingsBrokerFilter!=='전체'&&!_stockSeen.has(_holdingsBrokerFilter))_holdingsBrokerFilter='전체';
  const brokerFilterHtml=`<label class="holdings-broker-filter-inline">`
    +`<span>계좌</span>`
    +`<select id="holdings-broker-filter" class="form-input" onchange="applyHoldingsBrokerFilter()">`
    +`<option value="전체"${_holdingsBrokerFilter==='전체'?' selected':''}>전체</option>`
    +stockCombos.map(c=>`<option value="${holdingsEsc(c.key)}"${_holdingsBrokerFilter===c.key?' selected':''}>${holdingsEsc(c.broker||'(미지정)')} / ${holdingsEsc(c.acc||'(미지정)')}</option>`).join('')
    +`</select></label>`;
  let html='';
  const grpStats={};
  const _mobileHoldings=typeof isMobileLayout==='function'&&isMobileLayout();
  const showOwner=owner==='전체';
  // 평가액·매입금액은 모든 화면이 쓰는 assetValueKRW·assetCostKRW(core/data.js) 하나다. 이 표에서 반올림하는 것은
  // 단가 '표시'뿐이다 — 예전처럼 원화 단가를 먼저 반올림해 수량을 곱하면 코인처럼 수량이 많은 종목은 홈·계좌별과
  // 수천 원씩 달랐고, 금을 '단위 배수 × 1g 시세'로 다시 세면 시세를 못 받은 날 '돈' 단위 금이 3.75배가 됐다.
  ['주식','가상화폐','금','현금'].forEach(grpName=>{
    let grpItems=groups[grpName];
    // 주식 그룹만 선택된 증권사·계좌 조합으로 필터링
    // 휴대폰에는 계좌 필터가 없으므로 PC 에서 고른 필터가 휴대폰 숫자 카드를 몰래 줄이지 않게 '전체'로 본다
    if(grpName==='주식'&&brokerF!=='전체'&&_holdingsBrokerFilter!=='전체'&&!_mobileHoldings){
      const _si=_holdingsBrokerFilter.indexOf(_BROKER_ACC_SEP);
      const fb=_holdingsBrokerFilter.slice(0,_si),fa=_holdingsBrokerFilter.slice(_si+_BROKER_ACC_SEP.length);
      grpItems=grpItems.filter(i=>(i.broker||'')===fb&&(i.acc||'')===fa);
    }
    // 기본 정렬: 소유주 → 증권사 → 계좌 → 국가 → 이름(a-b-c·가-나-다) — 2026-12-10 소연. 자산군은 탭으로 나뉜다.
    grpItems.sort(holdingsDefaultOrder);
    let grpTotal=0,grpInvest=0,grpKnownTotal=0,grpKnownCount=0,rowsHtml='';
    const colspan=grpName==='현금' ? (showOwner?7:6) : (showOwner?12:11);
    if(grpItems.length===0){rowsHtml=`<tr><td colspan="${colspan}" style="text-align:center;padding:30px;color:var(--t3)">등록된 자산 내역이 없습니다.</td></tr>`;}
    else{
      grpItems.forEach(i=>{
        const _rowStart=rowsHtml.length;
        // 비중 막대 색 = 가장 큰 몫의 실제 투자 국가(cbCountryMain) — 위 '어디에 담겨 있나'와 같은 기준. 국기는 거래 통화 그대로.
        const _wCls=x=>typeof cbCountryMain==='function'?cbCountryMain(x):typeof cbCls==='function'?cbCls(x):'';
        const pIdx=pfolioData.indexOf(i); // 중복 티커 대비 인덱스 기반
        let ownerTag=showOwner?`<td class="text-left holdings-owner-cell"><span class="holdings-owner">${holdingsEsc(i.owner||'미지정')}</span></td>`:'';
        const brokerCell=getHoldingsAcctTdsHtml(i); // 증권사 | 계좌 두 칸(2026-12-10 소연 '증권사와 계좌 칼럼을 별개로, 한 줄로')
        let mgmtBtns=`<span class="holdings-actions"><button class="btn-action" type="button" aria-label="${holdingsEsc(i.name||i.tkr||'자산')} 수정" onclick="event.stopPropagation();editItem('','',${pIdx})">✎</button><button class="btn-action holdings-del" type="button" aria-label="${holdingsEsc(i.name||i.tkr||'자산')} 삭제" onclick="event.stopPropagation();deleteItem('','',${pIdx})">✕</button></span>`;

        if(grpName==='현금'){
          // [8] 현금: 정렬, 검정폰트, 클릭편집
          // 환율은 반드시 RATES 를 거친다. 지원 통화가 아니면 1:1 이 되어 평가액이 수백 배 어긋나므로
          // curRateKnown 으로 확인하고, 확인되지 않으면 시세 미확인으로 표시한다.
          i._priceStale=!curRateKnown(i.cur);
          const cashKRW=assetValueKRW(i);
          const symCur=curSymbol(i.cur);
          const fBal=symCur+(Number(i.qty)||0).toLocaleString();
          const fKRW=fmtMoney(cashKRW);
          grpTotal+=cashKRW;grpInvest+=cashKRW;
          // [8] 클릭으로 잔액 수정
          const fBalEdit=`<button type="button" class="editable-val editable-val-button" aria-label="잔액 수정" onclick="makeEditable(this,'','','qty',true,${pIdx})">${fBal}</button>`;
          // [9] 자산명 + 통화 배지 나란히
          rowsHtml+=`<tr ${portfolioSortData({...portfolioSortKeys(i),dca:null,valKRW:cashKRW})}>${ownerTag}${brokerCell}<td class="text-left holdings-tooltip-cell">${getHoldingsAssetCellHtml(i.name,i.cur,i)}</td><td style="text-align:right;font-weight:600;color:var(--t1)">${fBalEdit}</td><td class="holdings-val-cell">${fKRW}<!--w:${cashKRW}:cash--></td><td class="mgmt-cell">${mgmtBtns}</td></tr>`;

        } else if(grpName==='금'){
          // [7] 금: g기준 실시간 원화, 헤더 수정
          // curP 는 이미 단위(g·돈·kg)당 원화다 — 시세를 받을 때 1g 시세 × 단위 배수로 채운다(live-prices.js).
          const curPKRW=Math.round(i.curP||0);
          const avgPKRW=Math.round(i.avgP||0);
          const current=assetValueKRW(i);
          const invest=assetCostKRW(i);
          const {profit, pct:profitPct}=i.costUnknown?{profit:0,pct:0}:calcProfit(current, invest);
          if(!i.costUnknown){grpInvest+=invest;grpKnownTotal+=current;grpKnownCount++;}
          grpTotal+=current;
          const cCls=profit>0?'c-up':(profit<0?'c-dn':''),sign=profit>0?'+':'';
          const fQty=`<button type="button" class="editable-val editable-val-button" aria-label="수량 수정" onclick="makeEditable(this,'','','qty',false,${pIdx})">${(Number(i.qty)||0).toLocaleString()}</button> <span style="font-size:var(--fs-cap);color:var(--t3)">${holdingsEsc(i.unit||'g')}</span>`;
          const fAvg=i.costUnknown?'<span class="cost-unknown-badge">취득가 미상</span>':`₩<button type="button" class="editable-val editable-val-button" aria-label="평균단가 수정" onclick="makeEditable(this,'','','avgP',false,${pIdx})">${avgPKRW.toLocaleString()}</button>`;
          // [7] 현재가 괄호 뒤 제거
          const fCurP='₩'+curPKRW.toLocaleString();
          const fAmt=fmtMoney(current);
          // [7] 수익금에 (₩)
          const fProfit=i.costUnknown?'<span class="cost-unknown-note">산정 제외</span>':(profit<0?'-':'+')+' ₩'+Math.round(Math.abs(profit)).toLocaleString();
          const fProfitPct=i.costUnknown?'<span class="cost-unknown-note">—</span>':sign+profitPct.toFixed(2)+'%';
          rowsHtml+=`<tr ${portfolioSortData({...portfolioSortKeys(i),qty:i.qty,avgP:i.costUnknown?null:avgPKRW,curP:curPKRW,valKRW:current,profit:i.costUnknown?null:profit,profitPct:i.costUnknown?null:profitPct})}>${ownerTag}${brokerCell}<td class="text-left holdings-tooltip-cell">${getHoldingsAssetCellHtml(i.name,'',i,pIdx)}</td><td class="dca-cell">${getDcaMergedCellHtml(i,_mobileHoldings?null:pIdx)}</td><td>${fQty}</td><td>${fAvg}</td><td data-live-key="${liveKeyOf(i)}">${fCurP}</td><td class="holdings-val-cell" data-live-key="${liveKeyOf(i)}">${fAmt}<!--w:${current}:${_wCls(i)}--></td><td class="${cCls}">${fProfit}</td><td class="${cCls}">${fProfitPct}${i.costUnknown?'':`<!--g:${profitPct}-->`}</td><td class="mgmt-cell">${mgmtBtns}</td></tr>`;

        } else if(grpName==='가상화폐'){
          // 가상화폐: avgP/curP를 저장통화 기준으로 KRW 환산
          // cur='USD'이면 USD → KRW 변환 (기존 avgP가 KRW로 저장된 경우와 USD로 저장된 경우 모두 처리)
          // 평단가가 원화(1,000만 이상)로 저장된 경우와 USD 로 저장된 경우를 assetAvgNative 가 함께 처리한다.
          const _cRate = curRate(i.cur);
          const avgPKRW = Math.round(assetAvgNative(i) * _cRate);
          const curPKRW = Math.round((i.curP||0) * _cRate);
          const current=assetValueKRW(i);
          const invest=assetCostKRW(i);
          const {profit, pct:profitPct}=calcProfit(current, invest);
          grpInvest+=invest;grpKnownTotal+=current;grpKnownCount++;grpTotal+=current;
          const cCls=profit>0?'c-up':(profit<0?'c-dn':''),sign=profit>0?'+':'';
          const fQty=`<button type="button" class="editable-val editable-val-button" aria-label="수량 수정" onclick="makeEditable(this,'','','qty',false,${pIdx})">${(Number(i.qty)||0).toLocaleString(undefined,{maximumFractionDigits:6})}</button> <span style="font-size:var(--fs-cap);color:var(--t3)">개</span>`;
          const fAvg=`₩<button type="button" class="editable-val editable-val-button" aria-label="평균단가 수정" onclick="makeEditable(this,'','','avgP',false,${pIdx})">${avgPKRW.toLocaleString()}</button>`;
          const fCurP='₩'+curPKRW.toLocaleString();
          const fAmt=fmtMoney(current);
          const fProfit=(profit<0?'-':'+')+' ₩'+Math.round(Math.abs(profit)).toLocaleString();
          rowsHtml+=`<tr ${portfolioSortData({...portfolioSortKeys(i),qty:i.qty,avgP:avgPKRW,curP:curPKRW,valKRW:current,profit,profitPct})}>${ownerTag}${brokerCell}<td class="text-left holdings-tooltip-cell">${getHoldingsAssetCellHtml(i.name,i.tkr,i,pIdx)}</td><td class="dca-cell">${getDcaMergedCellHtml(i,_mobileHoldings?null:pIdx)}</td><td>${fQty}</td><td>${fAvg}</td><td data-live-key="${liveKeyOf(i)}">${fCurP}${holdingsDayHtml(i)}</td><td class="holdings-val-cell" data-live-key="${liveKeyOf(i)}">${fAmt}<!--w:${current}:${_wCls(i)}--></td><td class="${cCls}">${fProfit}</td><td class="${cCls}">${sign+profitPct.toFixed(2)}%<!--g:${profitPct}--></td><td class="mgmt-cell">${mgmtBtns}</td></tr>`;

        } else {
          // 주식 (국내/해외)
          const rate=curRate(i.cur);
          const dec=i.cur==='JPY'?1:curMeta(i.cur).cashDecimals;
          const sym=curSymbol(i.cur);
          const invest=assetCostKRW(i), current=assetValueKRW(i);
          const {profit, pct:profitPct}=calcProfit(current, invest);
          grpInvest+=invest;grpKnownTotal+=current;grpKnownCount++;grpTotal+=current;
          const cCls=profit>0?'c-up':(profit<0?'c-dn':''),sign=profit>0?'+':'';
          const fQty=`<button type="button" class="editable-val editable-val-button" aria-label="수량 수정" onclick="makeEditable(this,'','','qty',false,${pIdx})">${(Number(i.qty)||0).toLocaleString()}</button> <span style="font-size:var(--fs-cap);color:var(--t3)">주</span>`;
          const fAvg=`${sym}<button type="button" class="editable-val editable-val-button" aria-label="평균단가 수정" onclick="makeEditable(this,'','','avgP',false,${pIdx})">${(Number(i.avgP)||0).toLocaleString(undefined,{minimumFractionDigits:dec,maximumFractionDigits:dec})}</button>`;
          // '미조회' 표식은 현재가 아랫줄(시세를 받으면 '오늘 %'가 서는 자리) — 같은 줄이면 좁은 칸에서 가격·표식이 함께 말줄임으로 잘렸다.
          const staleTag=i._priceStale?`<span class="price-stale-tag" title="현재가 조회 실패 - 평균단가 기준">미조회</span>`:'';
          const fCurP=sym+(Number(i.curP)||0).toLocaleString(undefined,{minimumFractionDigits:dec,maximumFractionDigits:dec})+staleTag;
          const fAmt=fmtMoney(current);
          const fProfit=(profit<0?'-':'+')+' ₩'+Math.round(Math.abs(profit)).toLocaleString();
          // [5] 국내주식 티커에 .KS/.KQ 표시 (숫자 + 알파뉴메릭 6자리 모두 지원)
          const tkrStripped=normTkr(i.tkr);
          const isKR=/^[0-9A-Z]{6}$/.test(tkrStripped)&&i.cur==='KRW';
          const dispTkr=isKR?tkrStripped+(i.market==='KOSDAQ'?'.KQ':'.KS'):i.tkr;
          rowsHtml+=`<tr ${portfolioSortData({...portfolioSortKeys(i),qty:i.qty,avgP:i.avgP*rate,curP:i.curP*rate,valKRW:current,profit,profitPct})}>${ownerTag}${brokerCell}<td class="text-left holdings-tooltip-cell">${getHoldingsAssetCellHtml(i.name,dispTkr,i,pIdx)}</td><td class="dca-cell">${getDcaMergedCellHtml(i,_mobileHoldings?null:pIdx)}</td><td>${fQty}</td><td>${fAvg}</td><td data-live-key="${liveKeyOf(i)}">${fCurP}${holdingsDayHtml(i)}</td><td class="holdings-val-cell" data-live-key="${liveKeyOf(i)}">${fAmt}<!--w:${current}:${_wCls(i)}--></td><td class="${cCls}">${fProfit}</td><td class="${cCls}">${sign+profitPct.toFixed(2)}%<!--g:${profitPct}--></td><td class="mgmt-cell">${mgmtBtns}</td></tr>`;
        }
        // 검색·시세 미조회 필터는 행만 숨긴다(합계는 위에서 이미 더했다). 현금은 이 시점에 _priceStale 이 정해진다.
        if(!holdingsRowMatches(i)) rowsHtml=rowsHtml.slice(0,_rowStart);
      });
      if(!rowsHtml) rowsHtml=`<tr><td colspan="${colspan}" style="text-align:center;padding:30px;color:var(--t3)">검색 조건에 맞는 자산이 없습니다.</td></tr>`;
    }
    grpStats[grpName]={count:grpItems.length,total:grpTotal,invest:grpInvest,known:grpKnownTotal,knownCount:grpKnownCount};
    // 수익률 칸 아랫줄 막대(2026-12-09 '시각화 극한까지') — 평가액 칸 비중 막대와 같은 모양, 길이는 이 탭 표에 보이는 줄의 가장 큰 |수익률| 대비.
    {
      const gv=Array.from(rowsHtml.matchAll(/<!--g:([^>]*)-->/g),m=>Number(m[1])).filter(Number.isFinite);
      const gMax=Math.max(0,...gv.map(Math.abs)), gDiv=gv.some(v=>v<0);
      rowsHtml=rowsHtml.replace(/<!--g:([^>]*)-->/g,(_,v)=>holdingsGainBarHtml(Number(v),gMax,gDiv));
    }
    let grpProfit=grpKnownTotal-grpInvest,grpProfitPct=grpInvest>0?(grpProfit/grpInvest)*100:0;
    let gCls=grpProfit>0?'c-up':(grpProfit<0?'c-dn':''),gSign=grpProfit>0?'+':'';
    if(grpName==='현금'||grpItems.length===0){gCls='';gSign='';}
    // 테이블 헤더: 자산군별로 다르게
    let theadHtml='';
    const ownerTh=showOwner?portfolioSortHeader(grpName,'owner','소유주','text-left holdings-owner-head'):'';
    if(grpName==='현금'){
      theadHtml=`<tr>${ownerTh}${portfolioSortHeader(grpName,'broker','증권사','text-left holdings-broker-head')}${portfolioSortHeader(grpName,'acc','계좌','text-left holdings-acc-head')}${portfolioSortHeader(grpName,'name','종목','text-left holdings-asset-head')}<th>보유금액</th>${portfolioSortHeader(grpName,'valKRW','평가액')}<th class="mgmt-head">관리</th></tr>`;
    } else if(grpName==='금'){
      theadHtml=`<tr>${ownerTh}${portfolioSortHeader(grpName,'broker','거래소','text-left holdings-broker-head')}${portfolioSortHeader(grpName,'acc','계좌','text-left holdings-acc-head')}${portfolioSortHeader(grpName,'name','종목','text-left holdings-asset-head')}${portfolioSortHeader(grpName,'dca','적립식','dca-head')}${portfolioSortHeader(grpName,'qty','수량')}${portfolioSortHeader(grpName,'avgP','평균단가')}${portfolioSortHeader(grpName,'curP','현재가')}${portfolioSortHeader(grpName,'valKRW','평가액')}${portfolioSortHeader(grpName,'profit','평가손익')}${portfolioSortHeader(grpName,'profitPct','수익률')}<th class="mgmt-head">관리</th></tr>`;
    } else {
      const brokerLabel=grpName==='가상화폐'?'거래소':'증권사';
      theadHtml=`<tr>${ownerTh}${portfolioSortHeader(grpName,'broker',brokerLabel,'text-left holdings-broker-head')}${portfolioSortHeader(grpName,'acc','계좌','text-left holdings-acc-head')}${portfolioSortHeader(grpName,'name','종목','text-left holdings-asset-head')}${portfolioSortHeader(grpName,'dca','적립식','dca-head')}${portfolioSortHeader(grpName,'qty','수량')}${portfolioSortHeader(grpName,'avgP','평균단가')}${portfolioSortHeader(grpName,'curP','현재가')}${portfolioSortHeader(grpName,'valKRW','평가액')}${portfolioSortHeader(grpName,'profit','평가손익')}${portfolioSortHeader(grpName,'profitPct','수익률')}<th class="mgmt-head">관리</th></tr>`;
    }
    // 주식/가상화폐/금 표 컬럼 폭 동일화: 동일 colgroup + table-layout:fixed → 세 표가 세로로 줄 맞음
    const _isFixed=grpName!=='현금';
    let colgroupHtml='';
    if(_isFixed){
      const ownerCol=showOwner?'<col class="hc-own" style="width:5.5%">':'';
      // 순서: [소유주] 증권사 · 계좌 · 종목 · 적립식 · 수량 · 평균단가 · 현재가 · 평가액 · 평가손익 · 수익률 · 관리
      // 적립식·평가액·수익률은 두 줄(윗줄·아랫줄). 종목은 1366px 이상에서 이름 옆에 코드 한 줄(2026-12-10 소연) — 그만큼 종목 칸을 넓혔다.
      // 'DCA 주기'·'회당 금액' 두 칸을 '적립식' 한 칸으로 합쳐 얻은 폭을 종목 칸에 준다(15% → 19%).
      // 숫자 글꼴(Manrope)은 한글 글꼴의 숫자보다 넓다 — 평가액 칸은 아랫줄 비중 막대까지 들어가게 둔다.
      // % 폭은 1366px 이상에서만 쓴다 — 더 좁은 창은 칸 이름(hc-*)으로 workspace-ui.css 가 숫자 칸을 내용 폭(px)으로 덮는다.
      // 증권사·계좌는 따로 두 칸, 한 줄씩(2026-12-10 소연).
      const widths=showOwner
        ?['6.5%','6.5%','22%','8%','5.5%','7.5%','7.5%','10%','9%','6.5%','5.5%']
        :['7.5%','7%','23.5%','8%','5.5%','8%','8%','11%','9.5%','6.5%','5.5%'];
      const colCls=['broker','acc','name','dca','qty','avg','cur','val','pl','pct','act'];
      colgroupHtml='<colgroup>'+ownerCol+widths.map((w,k)=>`<col class="hc-${colCls[k]}" style="width:${w}">`).join('')+'</colgroup>';
    }
    const _fixedCls=_isFixed?' pt-table-fixed':'';
    const grpProfitText=grpItems.length===0||grpName==='현금'?'-':(grpKnownCount===0?'산정 제외':gSign+'₩'+Math.abs(Math.round(grpProfit)).toLocaleString()+' ('+gSign+grpProfitPct.toFixed(2)+'%)');
    // 자산군 탭 — 지금 탭의 표만 보인다. 머리 줄은 더 이상 접고 펴지 않는다(탭이 그 역할).
    html+=`<section class="pt-group holdings-group" id="holdings-panel-${grpName}" role="tabpanel" aria-labelledby="holdings-tab-${grpName}"${grpName===_holdingsTab?'':' hidden'}><div class="pt-group-header f-between"><h3 class="sr-only">${grpName} ${grpItems.length}종목</h3><div class="pt-group-stats f-row"><span>${grpName} 합계 · 원화 기준 · 총 평가 <strong>₩${Math.round(grpTotal).toLocaleString()}</strong></span><span class="${gCls}">수익 ${grpProfitText}</span></div></div><div class="pt-table-wrap"><table class="pt-table${_fixedCls}" data-grp="${grpName}">${colgroupHtml}<thead>${theadHtml}</thead><tbody>${rowsHtml}</tbody></table></div></section>`;
  });
  // 숫자 카드 — 위 그룹 합계를 더할 뿐 새 계산은 없다. 현금은 평가액에만 들어가고 손익에서 빠진다.
  const sumOf=k=>HOLDINGS_TABS.reduce((t,g)=>t+(grpStats[g]?.[k]||0),0);
  // 평가액 칸 비중: 분모는 아래 '평가액' 숫자 카드와 같은 합계(검색·필터로 숨기기 전), 막대 길이는 가장 큰 평가액 대비.
  {
    const _wTotal=sumOf('total');
    const _wMax=Math.max(0,...Array.from(html.matchAll(/<!--w:([^:>]*):/g),m=>Number(m[1])||0));
    html=html.replace(/<!--w:([^:>]*):([a-z]*)-->/g,(_,v,cls)=>holdingsWeightHtml(Number(v),_wTotal,_wMax,cls));
  }
  const investNonCash=HOLDINGS_TABS.filter(g=>g!=='현금').reduce((t,g)=>t+(grpStats[g]?.invest||0),0);
  const knownNonCash=HOLDINGS_TABS.filter(g=>g!=='현금').reduce((t,g)=>t+(grpStats[g]?.known||0),0);
  const profitAll=knownNonCash-investNonCash;
  const staleCount=items.filter(i=>i._priceStale).length;
  const money=v=>'₩'+Math.round(Math.abs(v)).toLocaleString();
  // 지표 한 줄(2026-12-06 시안3) — 위 그룹 합계를 더할 뿐 새 계산은 없다. 현금은 지금 가치에만 들어가고 손익에서 빠진다.
  // '오늘 변동'은 홈 지표와 같은 식(시세 연동 주식·코인의 dayP × 수량, 시세 미조회 제외).
  let dayAbs=0, dayBase=0, dayN=0;
  const dayPct=new Map();   // 종목(티커)마다 오늘 등락 — 지표 칸 막대(같은 종목을 여러 계좌에 들고 있어도 하나)
  items.forEach(i=>{ if((i.grp==='주식'||i.grp==='가상화폐')&&i.dayP!=null&&i.prevP>0&&!i._priceStale){ const rt=curRate(i.cur); dayAbs+=(Number(i.qty)||0)*i.dayP*rt; dayBase+=(Number(i.qty)||0)*i.prevP*rt; dayN++; dayPct.set(String(i.tkr||i.name||dayN).toUpperCase(),i.dayP/i.prevP); } });
  const dayList=[...dayPct.values()].sort((a,b)=>b-a);
  // 지표 칸 작은 그림(2026-12-09 사용자 결정 '시각화 극한까지' — 홈과 같은 cbViz* 한 벌). 30일 추이는 소유주 몫 기록이라
  // 계좌 필터를 건 동안(지금 가치가 그 계좌만일 때)은 그리지 않는다.
  const viz=typeof cbVizLine==='function';
  const acctFiltered=!kpisOnly&&!_mobileHoldings&&_holdingsBrokerFilter!=='전체';
  const t30=viz&&!acctFiltered&&typeof cbInvestTrend==='function'?cbInvestTrend(window._netWorthHistory,owner==='전체'?null:owner,new Date(),30):null;
  const costParts=profitAll>=0?[{v:investNonCash,c:'var(--t2)'},{v:profitAll,c:'var(--up)',op:.22}]:[{v:investNonCash+profitAll,c:'var(--t2)'},{v:-profitAll,c:'var(--dn)',op:.22}];
  const gainParts=profitAll>=0?[{v:investNonCash,c:'var(--t3)',op:.32},{v:profitAll,c:'var(--up)'}]:[{v:investNonCash+profitAll,c:'var(--t3)',op:.32},{v:-profitAll,c:'var(--dn)'}];
  const sgn=v=>v>0?'+':v<0?'−':'';
  const tone=v=>v>0?'color:var(--up)':v<0?'color:var(--dn)':'color:var(--lab)';
  // 비율 자릿수는 홈(cbPct)과 같게 — 10% 이상은 소수 한 자리(예전엔 같은 수익률이 보유 +41.76%·홈 +41.8%, 2026-12-10)
  const pctTxt=(a,b)=>{ if(!(b>0)) return '—'; const r=Math.abs(a/b); return `${sgn(a)}${(r*100).toFixed(r<0.01?2:1)}%`; };   // 1% 미만만 두 자리(cbPct 와 같은 규칙)
  const kpiCells=[
    {key:'nw', label:'지금 가치', value:money(sumOf('total')), wide:true, countUp:true, viz:t30?cbVizLine(t30.pts.map(p=>p.v)):'', left:`주식·코인·금·현금 ${items.length}종목`},
    {key:'cost', label:'산 돈', tip:'평균단가 × 수량의 합입니다. 현금과 산 값을 모르는 자산은 뺍니다. 막대 = 산 돈 | 번 돈.', value:money(investNonCash), viz:viz&&investNonCash>0?cbVizSeg(costParts):'', left:'현금·산 값 모르는 것 빼고'},
    {key:'gain', label:'번 돈', value:`${sgn(profitAll)}${money(profitAll)}`, tone:tone(profitAll), viz:viz&&investNonCash>0?cbVizSeg(gainParts):'', left:investNonCash>0?`<b style="${tone(profitAll)}">${pctTxt(profitAll,investNonCash)}</b> · 산 돈 대비`:'산 돈 없음'},
    {key:'day', label:'오늘 변동', tip:'시세를 받는 주식·가상화폐의 전일 종가 대비 변동입니다. 금·현금과 가격을 못 받은 종목은 뺍니다. 막대 하나가 한 종목입니다.', value:dayN?`${sgn(dayAbs)}${money(dayAbs)}`:'—', tone:dayN?tone(dayAbs):'color:var(--lab)', viz:viz&&dayN?cbVizDiv(dayList):'', left:dayN?`<b style="${tone(dayAbs)}">${pctTxt(dayAbs,dayBase)}</b>`:'시세 받기 전', right:dayN?`오른 ${dayList.filter(v=>v>0).length} · 내린 ${dayList.filter(v=>v<0).length}`:null},
    {key:'stale', label:'가격 못 받은 종목', tip:'점 하나가 한 종목입니다(주황 = 가격을 못 받아 직전 가격으로 계산).', value:String(staleCount), unit:'종목', tone:staleCount?'color:var(--warn-tx)':'color:var(--lab)', viz:viz?cbVizPips(items.map(i=>!!i._priceStale).sort((a,b)=>b-a)):'', left:staleCount?'직전 가격으로 계산 중':'모두 오늘 가격'},
  ];
  const kpis=typeof cbProKpis==='function'?cbProKpis(kpiCells,'holdings-kpis is-wrap'):'';
  if(kpisOnly) return kpis;
  const tabs=`<div class="holdings-tabs" role="tablist" aria-label="자산군">`
    +HOLDINGS_TABS.map(g=>`<button type="button" role="tab" class="holdings-tab" id="holdings-tab-${g}" data-grp="${g}" aria-controls="holdings-panel-${g}" aria-selected="${g===_holdingsTab}" tabindex="${g===_holdingsTab?0:-1}" onclick="setHoldingsTab('${g}')">${g}<span>${grpStats[g]?.count||0}</span></button>`).join('')
    +`</div>`;
  const toolbar=`<div class="holdings-toolbar">`
    +`<label class="holdings-search"><span class="sr-only">보유 자산 검색</span><input type="search" id="holdings-search" placeholder="종목명·티커·계좌 검색" value="${holdingsEsc(_holdingsQ)}" oninput="holdingsSearch(this.value)"></label>`
    +(_holdingsTab==='주식'?brokerFilterHtml:'')
    +`<label class="holdings-stale-toggle"><input type="checkbox" id="holdings-stale-only"${_holdingsStaleOnly?' checked':''} onchange="holdingsToggleStale(this.checked)">시세 미조회만</label>`
    +`<button type="button" class="holdings-add-btn" onclick="openAddModal('${_holdingsTab}')">＋ ${_holdingsTab} 추가</button>`
    +`</div>`;
  // 휴대폰은 조회 전용 카드 목록이다 — 같은 숫자 카드를 넘겨 그 위에 두고, 탭·목록은 cbAssetMobile 이 그린다
  if(_mobileHoldings&&typeof cbAssetMobile==='function'){cbAssetMobile(kpis);return;}
  document.getElementById('portfolio-tables').innerHTML=kpis+holdingsMixHtml(items,showOwner)+`<div class="holdings-card"><div class="holdings-head">${tabs}${toolbar}</div>${html}</div>`;
  // 머리글 정렬은 다시 그린 표에도 그대로(상태는 화면을 옮길 때만 지운다).
  Object.entries(_sortState).forEach(([g,st])=>applyPortfolioSort(document.getElementById('holdings-panel-'+g)?.querySelector('table'),st));
}


// =============================================
// 자산 추가/수정/삭제 모달
// =============================================
// 매수 평균 환율 칸(2026-11-25 시안) — 외화 주식에만 보인다. 엔화는 국내 관례대로 100엔당 원으로 받고 1엔당으로 저장한다.
function avgFxUnitOf(cur){ return String(cur||'').toUpperCase()==='JPY'?100:1; }
function updateAvgFxRow(){
  const row=document.getElementById('row-avg-fx'); if(!row) return;
  const grp=document.getElementById('add-grp')?.value||'';
  const cur=document.getElementById('add-currency-stock')?.value||'KRW';
  const show=grp==='주식'&&cur!=='KRW';
  row.style.display=show?'':'none';
  const unit=document.getElementById('add-avgfx-unit');
  if(unit) unit.textContent=cur==='JPY'?'100엔':cur==='AUD'?'1호주달러':'1달러';
}
function openAddModal(grp) {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  document.getElementById('edit-mode-owner').value='';
  document.getElementById('edit-mode-tkr').value='';
  document.getElementById('edit-mode-idx').value='';
  document.getElementById('modal-title').innerText=grp+' 자산 추가';
  const srch=document.getElementById('add-search');
  srch.value='';srch.dataset.tkr='';srch.dataset.name='';
  document.getElementById('search-dropdown').style.display='none';
  // 검색 결과 패널 초기화
  const ssr=document.getElementById('stock-search-result');if(ssr)ssr.style.display='none';
  const sse=document.getElementById('stock-search-error');if(sse)sse.style.display='none';
  const ssl=document.getElementById('stock-search-loading');if(ssl)ssl.style.display='none';
  window._stockSearchResult=null;
  document.getElementById('add-qty').value='';
  document.getElementById('add-avgp').value='';
  const fxIn=document.getElementById('add-avgfx'); if(fxIn) fxIn.value='';
  const unknownCost=document.getElementById('add-cost-unknown');if(unknownCost)unknownCost.checked=false;
  toggleCostUnknown();
  document.getElementById('add-cash-amt').value='';
  const cn=document.getElementById('add-cash-name');if(cn)cn.value='';
  const gn=document.getElementById('add-gold-name');if(gn)gn.value='금';
  document.getElementById('add-dca').checked=false;
  document.getElementById('wrap-dca-detail').style.display='none';
  document.getElementById('add-dca-amt').value='';
  const _amtRdio=document.getElementById('dca-mode-amount');if(_amtRdio)_amtRdio.checked=true;
  const _qtyInp=document.getElementById('add-dca-qty');if(_qtyInp)_qtyInp.value='';
  toggleDcaMode();
  document.getElementById('add-grp').value=grp;
  updateAvgFxRow();
  // [1] 현재 소유주가 특정인이면 소유주 select 고정, 전체면 전체 표시
  const ownerSel=document.getElementById('add-owner');
  if(currentOwner!=='전체'){
    ownerSel.innerHTML=`<option value="${currentOwner}">${currentOwner}</option>`;
  } else {
    ownerSel.innerHTML=OWNERS.map(o=>`<option value="${o}">${o}</option>`).join('');
  }
  const brokerSel=document.getElementById('add-broker'),accSel=document.getElementById('add-account');
  let brokers=[],accs=[];
  if(grp==='주식'){brokers=['증권사 선택','메리츠증권','삼성증권','키움증권','NH투자증권','토스증권','미래에셋증권','기타'];accs=['일반','ISA','연금저축','증여계좌'];}
  else if(grp==='가상화폐'){brokers=['거래소 선택','업비트','빗썸','코인원','바이낸스','기타'];accs=['일반'];}
  else if(grp==='금'){brokers=['기관 선택','KB증권','종로금거래소','한국금거래소','기타'];accs=['금현물','실물보관'];}
  else if(grp==='현금'){brokers=['은행 선택','국민은행','신한은행','하나은행','우리은행','토스뱅크','기타'];accs=['입출금','CMA','파킹통장'];}
  brokerSel.innerHTML=brokers.map(b=>`<option value="${b}">${b}</option>`).join('');
  accSel.innerHTML=accs.map(a=>`<option value="${a}">${a}</option>`).join('');
  const modal=document.getElementById('add-modal');
  window._addModalReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
  modal.classList.add('active');
  modal.setAttribute('aria-hidden','false');
  toggleModalFields();
  requestAnimationFrame(()=>document.getElementById('add-search')?.focus());
}
function closeAddModal(){
  const modal=document.getElementById('add-modal');
  if(!modal?.classList.contains('active')) return;
  modal.classList.remove('active');
  modal.setAttribute('aria-hidden','true');
  const returnFocus=window._addModalReturnFocus;
  window._addModalReturnFocus=null;
  if(returnFocus&&document.contains(returnFocus)) returnFocus.focus();
}

function editItem(owner,tkr,idx=-1) {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  // 인덱스 기반 조회 우선 (중복 티커·다계좌 지원)
  const resolvedIdx=(idx>=0&&pfolioData[idx])?idx:pfolioData.findIndex(i=>i.tkr===tkr&&i.owner===owner);
  const item=pfolioData[resolvedIdx];if(!item)return;
  // [2] broker/acc 먼저 세팅 후 openAddModal 호출
  const savedBroker=item.broker, savedAcc=item.acc;
  openAddModal(item.grp);
  // 수정 표식은 찾은 줄의 소유주·티커로 단다 — 표의 ✎ 는 인덱스만 넘기므로(owner·tkr = '') 인자를 그대로 적으면
  // 저장 때 수정 모드로 읽히지 않아 같은 종목이 한 줄 더 생겼다(2026-12-11 Eddie '수정이 오히려 추가되네').
  document.getElementById('edit-mode-owner').value=item.owner||'';
  document.getElementById('edit-mode-tkr').value=item.tkr||'';
  document.getElementById('edit-mode-idx').value=resolvedIdx;
  document.getElementById('modal-title').innerText='자산 정보 수정';
  // 소유주 복원
  const ownerSel=document.getElementById('add-owner');
  ownerSel.innerHTML=OWNERS.map(o=>`<option value="${o}">${o}</option>`).join('');
  ownerSel.value=item.owner;
  document.getElementById('add-grp').value=item.grp;
  // [2] broker 복원: select에 없으면 option 추가
  const brokerSel=document.getElementById('add-broker');
  if(![...brokerSel.options].find(o=>o.value===savedBroker)){
    const opt=document.createElement('option');opt.value=savedBroker;opt.text=savedBroker;brokerSel.appendChild(opt);
  }
  brokerSel.value=savedBroker;
  // [2] acc 복원
  const accSel=document.getElementById('add-account');
  if(![...accSel.options].find(o=>o.value===savedAcc)){
    const opt=document.createElement('option');opt.value=savedAcc;opt.text=savedAcc;accSel.appendChild(opt);
  }
  accSel.value=savedAcc;
  // 시장 세팅
  const mkt=(item.market==='KOSPI'||item.market==='KOSDAQ')?'KR':(item.market||'US');
  const mktEl=document.getElementById('add-market');if(mktEl)mktEl.value=mkt;
  const curEl=document.getElementById('add-currency-stock');if(curEl)curEl.value=item.cur||'USD';
  updateAvgpDecimalMode();
  const dec = item.cur === 'JPY' ? 1 : curMeta(item.cur).cashDecimals;
  // 쉼표는 전역 처리(commaInputText)가 자릿수 그대로 붙인다 — 예전 toLocaleString() 은 소수 셋째 자리에서 잘라
  // 코인 0.01234567개가 0.012개로 보였고, 그대로 저장하면 수량이 줄었다(2026-12-12).
  document.getElementById('add-qty').value=item.qty;
  const unitSel=document.getElementById('add-unit');
  if(unitSel)unitSel.value=item.unit||'g';
  // 가상화폐는 원화로 보여 주고 원화로 받는다(2026-12-10, 칸 이름 '평균단가 (원)')
  document.getElementById('add-avgp').value=item.grp==='가상화폐'
    ?cryptoAvgKRWValue(item).toLocaleString(undefined,{maximumFractionDigits:2})
    :(Math.round(item.avgP*100)/100||item.avgP).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:dec});
  const fxEl=document.getElementById('add-avgfx'); if(fxEl) fxEl.value=Number(item.avgFx)>0?(Math.round(item.avgFx*avgFxUnitOf(item.cur)*100)/100).toLocaleString(undefined,{maximumFractionDigits:2}):'';
  updateAvgFxRow();
  document.getElementById('add-dca').checked=!!item.dca;
  document.getElementById('add-dca-cycle').value=item.dcaCycle||'매월';
  document.getElementById('add-dca-amt').value=item.dcaAmt||0;
  const dcaCurEl2=document.getElementById('add-dca-cur');
  if(dcaCurEl2)dcaCurEl2.value=item.dcaCur||'KRW';
  // dcaMode / dcaQty 복원
  const savedMode = item.dcaMode || 'amount';
  const modeEl = document.getElementById(savedMode === 'qty' ? 'dca-mode-qty' : 'dca-mode-amount');
  if (modeEl) modeEl.checked = true;
  const qtyEl = document.getElementById('add-dca-qty');
  if (qtyEl) qtyEl.value = item.dcaQty || '';
  // 요일 체크박스 복원
  document.querySelectorAll('.dca-dow').forEach(c=>{
    c.checked=Array.isArray(item.dcaDays)&&item.dcaDays.includes(parseInt(c.value));
  });
  if(document.getElementById('add-dca-day'))document.getElementById('add-dca-day').value=item.dcaDay||1;
  if(item.dca){toggleDcaDay();toggleDcaMode();}
  if(item.grp==='현금'){
    document.getElementById('add-cash-amt').value=item.qty;
    document.getElementById('add-currency').value=item.cur;
    const cashNameEl=document.getElementById('add-cash-name');
    if(cashNameEl)cashNameEl.value=item.name||'';
  }
  toggleModalFields();
  if(item.grp==='금'){
    const goldNameEl=document.getElementById('add-gold-name');
    if(goldNameEl)goldNameEl.value=item.name||'금';
    const unknownCost=document.getElementById('add-cost-unknown');
    if(unknownCost)unknownCost.checked=!!item.costUnknown;
    if(!item.costUnknown) document.getElementById('add-avgp').value=(Math.round(item.avgP*100)/100||item.avgP).toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:dec});
    toggleCostUnknown();
  }
  // [2] 종목명/티커 복원: toggleModalFields → onMarketChange 가 srch 를 초기화하므로 반드시 이후에 복원
  const srch=document.getElementById('add-search');
  const tkrStripped=normTkr(item.tkr);
  const isKrTkr=/^[0-9A-Z]{6}$/i.test(tkrStripped)&&item.cur==='KRW';
  const dispTkrEdit=isKrTkr?tkrStripped+(item.market==='KOSDAQ'?'.KQ':'.KS'):item.tkr;
  if(item.grp!=='금'&&item.grp!=='현금'){
    srch.value=item.name+' ('+dispTkrEdit+')';
    srch.dataset.tkr=item.tkr;srch.dataset.name=item.name;srch.dataset.market=mkt;
  }
  if(item.dca){document.getElementById('wrap-dca-detail').style.display='block';document.getElementById('row-qty-price').style.display='none';}
}

function deleteItem(owner,tkr,idx=-1) {
  if (isMobileLayout()) return; // 모바일은 조회 전용
  // 확인창 없이 바로 지우고 알림의 '되돌리기'로 되살린다(2026-12-09 사용자 결정 — 인터랙션 시안 '알림 쌓기 + 되돌리기')
  // 인덱스 기반 조회 우선 (중복 티커·다계좌 지원)
  if(!(idx>=0&&pfolioData[idx])) idx=pfolioData.findIndex(i=>i.tkr===tkr&&i.owner===owner);
  if(idx<0) return;
  const item=pfolioData.splice(idx,1)[0], json=JSON.stringify(item);
  syncDivHistory();changeOwner(currentOwner, null);saveAssetsToKV();
  if(typeof toastUndo!=='function') return;
  const label=holdingsUndoLabel(item);
  toastUndo(`${label}${josaEulReul(label)} 지웠어요`,[item.owner,item.broker,item.acc].filter(Boolean).join(' · '),()=>{
    if(pfolioData.some(x=>JSON.stringify(x)===json)) return;   // 저장 실패로 이미 되돌아왔다
    pfolioData.splice(Math.min(idx,pfolioData.length),0,item);
    syncDivHistory();changeOwner(currentOwner, null);saveAssetsToKV();
  });
}
// 되돌리기 알림의 이름 — 'SCHD 150주'·'금 37.5g', 현금은 이름만
function holdingsUndoLabel(item){
  const name=String(item.name||item.tkr||'종목');
  if(item.grp==='현금'||!(Number(item.qty)>0)) return name;
  return `${name} ${Number(item.qty).toLocaleString('ko-KR',{maximumFractionDigits:8})}${item.unit||''}`;
}

// 수정 창이 고치는 줄 — 적어 둔 인덱스의 줄이 같은 소유주·티커면 그 줄, 아니면 소유주·티커로 찾은 첫 줄(없으면 -1).
function holdingsEditIndex(idxRaw, owner, tkr){
  if(String(idxRaw??'')==='') return -1;   // 추가 창
  const i=parseInt(idxRaw,10), list=Array.isArray(pfolioData)?pfolioData:[];
  if(Number.isInteger(i)&&list[i]&&list[i].tkr===tkr&&list[i].owner===owner) return i;
  return list.findIndex(x=>x&&x.tkr===tkr&&x.owner===owner);
}
function submitAddModal() {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  const ownerMode=document.getElementById('edit-mode-owner').value;
  const tkrMode=document.getElementById('edit-mode-tkr').value;
  // 수정 중인 줄 — 편집 시작 때 적은 인덱스를 소유주·티커로 다시 확인하고, 어긋나면(그 사이 목록이 바뀜) 소유주·티커로 찾는다.
  const editRaw=document.getElementById('edit-mode-idx').value, isEdit=editRaw!=='';
  const editIdx=holdingsEditIndex(editRaw,ownerMode,tkrMode);
  const owner=document.getElementById('add-owner').value;
  const grp=document.getElementById('add-grp').value;
  const broker=document.getElementById('add-broker').value;
  const acc=document.getElementById('add-account').value;
  // [3] 시장 정보는 hidden input 또는 검색 dataset에서
  const srch=document.getElementById('add-search');
  const market=srch.dataset.market || document.getElementById('add-market').value || 'US';
  let selectedTkr=srch.dataset.tkr||'';
  let selectedName=srch.dataset.name||'';
  const searchRaw=srch.value.trim();
  if(!selectedTkr&&searchRaw){
    const pm=searchRaw.match(/\(([^)]+)\)$/);
    if(pm){selectedTkr=pm[1];selectedName=searchRaw.replace(/\s*\([^)]+\)$/,'').trim();}
    else{selectedTkr=searchRaw.toUpperCase();selectedName=searchRaw;}
  }
  let qty=parseFloat((document.getElementById('add-qty').value||'').replace(/,/g,''))||0;
  // 단위: 금은 select, 주식=주, 코인=개
  let unit='주';
  if(grp==='금'){unit=document.getElementById('add-unit').value||'g';}
  else if(grp==='가상화폐'){unit='개';}
  const costUnknown=grp==='금'&&!!document.getElementById('add-cost-unknown')?.checked;
  let avgPRaw=parseFloat((document.getElementById('add-avgp').value||'').replace(/,/g,''))||0;
  let cur='KRW';
  if(grp==='현금'){cur=document.getElementById('add-currency').value;}
  else if(grp==='금'){cur='KRW';} // 금은 항상 원화 기준 (이중환율 방지)
  else{const cs=document.getElementById('add-currency-stock');cur=cs?cs.value:(market==='US'||market==='CRYPTO'?'USD':'KRW');}
  // [4] 가상화폐 avgP는 원화로 받아 그대로 저장하고 avgKRW 표식을 단다(2026-12-10, assetCryptoAvgKRW) — 금액이 작아도 달러로 읽히지 않는다
  let avgP = avgPRaw;
  if(costUnknown) avgP=0;
  const isDca=document.getElementById('add-dca').checked;
  const dcaCycle=document.getElementById('add-dca-cycle').value;
  const dcaAmt=parseInt((document.getElementById('add-dca-amt').value||'').replace(/,/g,''))||0;
  const dcaCurEl=document.getElementById('add-dca-cur');
  const dcaCur=dcaCurEl?dcaCurEl.value:'KRW';
  const dcaMode=document.querySelector('input[name="dca-mode"]:checked')?.value||'amount';
  const dcaQty=parseFloat((document.getElementById('add-dca-qty').value||'').replace(/,/g,''))||0;
  const dcaDays=dcaCycle==='매주'?Array.from(document.querySelectorAll('.dca-dow:checked')).map(c=>parseInt(c.value)):[];
  const dcaDayVal=dcaCycle==='매월'?parseInt(document.getElementById('add-dca-day').value)||1:undefined;
  if(grp==='현금'){qty=parseFloat((document.getElementById('add-cash-amt').value||'').replace(/,/g,''))||0;unit='';avgP=1;}
  if(!searchRaw&&grp!=='현금'&&grp!=='금'){alert('종목명을 입력하세요.');return;}
  let tkr=selectedTkr||searchRaw.toUpperCase();
  let name=selectedName||searchRaw;
  // 시장 저장: KR → KOSPI로 저장 (price.ts 호환)
  let savedMarket=market;
  if(market==='KR'){savedMarket='KOSPI';}
  if(grp==='현금'){
    tkr=cur+'_'+Date.now();  // 중복 방지용 유니크 키
    // 자산명: 입력값 우선, 없으면 기본값
    const cashName=document.getElementById('add-cash-name');
    name=(cashName&&cashName.value.trim())||name||cur+' 예수금';
    // 수정 모드에서는 기존 tkr 유지
    if(isEdit&&tkrMode)tkr=tkrMode;
  }
  if(grp==='금'){
    tkr=(isEdit&&tkrMode)?tkrMode:'GOLD_'+Date.now();
    const goldName=document.getElementById('add-gold-name');
    name=(goldName&&goldName.value.trim())||'금';
    savedMarket='GOLD';
  }
  const editingItem=editIdx>-1?pfolioData[editIdx]:null;
  const goldUnitFactor=unit==='돈'?3.75:(unit==='kg'?1000:1);
  // 현재가: 같은 종목·같은 화폐를 고치면 받아 둔 시세를 그대로 둔다(예전엔 평균단가로 덮여 새 시세가 올 때까지 손익이 0이었다).
  // 새 종목은 평균단가로 채운다 — 가상화폐 평단은 원화라 지금 환율로 달러로 바꾼다(현재가는 달러).
  const sameQuote=!!(editingItem&&String(editingItem.tkr||'')===tkr&&editingItem.cur===cur&&Number(editingItem.curP)>0);
  const initialCurP=sameQuote?editingItem.curP:costUnknown
    ? ((editingItem&&editingItem.curP>0)?editingItem.curP:(window._GOLD_G_KRW||0)*goldUnitFactor)
    : grp==='가상화폐'?avgP/curRate('USD'):avgP;
  // splitCheckedAt: 사용자가 지금 값을 입력했으므로 오늘이 분할 기준일이다. 빠뜨리면
  // 수정할 때마다 기준일이 사라져 등록 전 분할까지 자동 반영 대상이 된다.
  const newData={grp,owner,broker,acc,name,tkr,qty,unit,avgP,curP:initialCurP,cur,market:savedMarket,costUnknown,dca:isDca,dcaCycle,dcaAmt,dcaCur,dcaMode,dcaQty,dcaDays,dcaDay:dcaDayVal,splitCheckedAt:finLocalDateKey(new Date())};
  if(grp==='가상화폐') newData.avgKRW=true;
  if(sameQuote) ['prevP','dayP','_priceStale'].forEach(k=>{ if(k in editingItem) newData[k]=editingItem[k]; });
  // 매수 평균 환율(선택) — 외화 주식만. 비우면 저장하지 않는다(환율 효과에서 '미입력'으로 센다).
  const avgFxRaw=parseFloat((document.getElementById('add-avgfx')?.value||'').replace(/,/g,''))||0;
  if(grp==='주식'&&cur!=='KRW'&&avgFxRaw>0) newData.avgFx=avgFxRaw/avgFxUnitOf(cur);
  if(isEdit){
    // 수정 모드: 그 줄을 바꾼다. 줄을 못 찾으면(그 사이 지워짐) 새로 더하지 않는다 — 더하면 같은 종목이 두 줄이 된다.
    if(editIdx>-1)pfolioData[editIdx]=newData;
  }
  else pfolioData.push(newData);
  syncDivHistory();changeOwner(currentOwner, null);closeAddModal();saveAssetsToKV();
}



// =============================================
// 매수·매도 입력 — 보유 목록에서 종목명을 누르면 열린다
// =============================================
// 수량·평균단가만 바꾼다(예수금은 건드리지 않는다 — 수수료·세금·환전 때문에 실제 잔액과 어긋난다).
// 주식 매도는 세금·증여 > 실현손익 기록에 한 줄을 남긴다. 가상화폐·금 매도는 남기지 않는다
// (그 화면은 주식 양도세 계산이라 넣으면 해외주식 22%로 잘못 계산된다).
// 해외 종목의 실현손익은 자동 계산하지 않는다 — 매수 당시 환율 기록이 없어 원화 금액을 알 수 없다(사용자 결정).
function tradeApplyPlan(item, t){
  const fail=error=>({ok:false,error});
  if(!item||!['주식','가상화폐','금'].includes(item.grp)) return fail('매수·매도를 입력할 수 없는 자산입니다.');
  const side=t&&t.side==='sell'?'sell':'buy';
  const qty=Number(t&&t.qty), price=Number(t&&t.price);
  const date=String((t&&t.date)||''), today=String((t&&t.today)||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('거래일을 선택하세요.');
  if(today&&date>today) return fail('미래 날짜는 입력할 수 없습니다.');
  if(!Number.isFinite(qty)||qty<=0) return fail('수량을 입력하세요.');
  const held=Number(item.qty)||0, avg=Number(item.avgP)||0;
  const r8=v=>Math.round(v*1e8)/1e8;
  if(side==='buy'){
    if(item.costUnknown) return fail('취득가 미상 자산은 평균단가를 계산할 수 없습니다. ✎ 수정에서 직접 고쳐 주세요.');
    if(!Number.isFinite(price)||price<=0) return fail('매수 단가를 입력하세요.');
    // 가상화폐는 원화 단가로 받아 평단도 원화로 다시 낸다(2026-12-10, avgKRW) — 달러로 남은 예전 평단은 이번 환율(t.usd)로 바꿔 더한다.
    if(item.grp==='가상화폐'){
      const usd=Number(t&&t.usd)||0, krwAvg=assetCryptoAvgKRW(item);
      if(!krwAvg&&held>0&&!(usd>0)) return fail('환율을 몰라 평균단가를 원화로 바꿀 수 없습니다.');
      const base=krwAvg?avg:avg*usd, nextQty=r8(held+qty);
      return {ok:true,side,next:{qty:nextQty,avgP:(held*base+qty*price)/nextQty,avgKRW:true},remove:false,pl:null};
    }
    const nextQty=r8(held+qty), next={qty:nextQty,avgP:(held*avg+qty*price)/nextQty};
    // 매수 평균 환율이 적힌 외화 주식은 매입금액(외화) 가중으로 환율도 평균낸다 — 이번 매수 환율(t.fx)을 모르면 지워 '미입력'으로 돌린다(틀린 값을 남기지 않는다).
    if(item.grp==='주식'&&String(item.cur||'KRW').toUpperCase()!=='KRW'&&Number(item.avgFx)>0){
      const fx=Number(t&&t.fx), base=held*avg, add=qty*price;
      next.avgFx=fx>0&&base+add>0?(base*Number(item.avgFx)+add*fx)/(base+add):null;
    }
    return {ok:true,side,next,remove:false,pl:null};
  }
  if(qty>held+1e-9) return fail('보유 수량보다 많이 팔 수 없습니다.');
  const nextQty=r8(held-qty), remove=nextQty<=1e-9;
  let pl=null;
  // skipPl: 같은 매도를 실현손익 기록에 이미 적어 둔 경우(세금 화면 직접 입력·거래내역 가져오기) — 보유 수량만 줄이고 새 줄을 만들지 않는다
  if(item.grp==='주식'&&!(t&&t.skipPl)){
    const domestic=item.cur==='KRW';
    const typed=(t.realizedKrw===''||t.realizedKrw==null)?NaN:Number(t.realizedKrw);
    let amt;
    if(Number.isFinite(typed)) amt=typed;
    else if(domestic&&Number.isFinite(price)&&price>0) amt=(price-avg)*qty;
    else return fail(domestic?'매도 단가 또는 실현손익을 입력하세요.':'해외 종목은 증권사 앱의 실현손익(원화)을 직접 입력하세요.');
    if(!OWNERS.includes(item.owner)) return fail('소유주가 지정되지 않은 자산입니다.');
    const accType=getAccountDivTaxInfo(item.acc).type;
    const account=!domestic?'일반':accType==='ISA'?'ISA':accType==='연금'?'연금저축':'일반';
    const ruleSetId=typeof assetTaxRulesFor==='function'?(assetTaxRulesFor(date.slice(0,4))?.id||''):'';
    const memo=`${item.name||item.tkr||'종목'} ${qty.toLocaleString(undefined,{maximumFractionDigits:8})}${item.unit||'주'} 매도`
      +(Number.isFinite(price)&&price>0?` @${price.toLocaleString(undefined,{maximumFractionDigits:4})}`:'');
    pl={id:Number(t.id)||Date.now(),month:date.slice(0,7),amt:Math.round(amt),memo:memo.slice(0,240),owner:item.owner,category:domestic?'domestic':'foreign',account,ruleSetId};
  }
  return {ok:true,side,next:{qty:remove?0:nextQty,avgP:avg},remove,pl};
}
let _tradeItem=null,_tradeSide='buy',_tradePlTouched=false;
// 매수·매도 한 건을 내 매매 기록 한 줄로(순수 함수) — 날짜·수량이 없으면 null
function tradeLogEntry(item,t){
  if(!item||!t||!/^\d{4}-\d{2}-\d{2}$/.test(String(t.date||''))||!(Number(t.qty)>0)) return null;
  const price=Number(t.price);
  return {id:'t'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),date:t.date,side:t.side==='sell'?'sell':'buy',
    owner:item.owner,tkr:String(item.tkr||'').trim(),name:item.name||'',acc:item.acc||'',qty:Number(t.qty),
    price:Number.isFinite(price)&&price>0?price:null,cur:item.cur||'KRW',grp:item.grp||'',reason:String(t.reason||'').trim().slice(0,200)};
}
function _tradeNum(id){const raw=String(document.getElementById(id)?.value||'').replace(/,/g,'').trim();return raw===''?NaN:Number(raw);}
function _tradeInput(){
  const plRaw=String(document.getElementById('trade-pl')?.value||'').replace(/,/g,'').trim();
  const foreign=_tradeItem&&_tradeItem.grp==='주식'&&_tradeItem.cur!=='KRW';
  // 국내 종목은 사용자가 손익 칸을 직접 고쳤을 때만 그 값을 쓴다(아니면 단가로 계산).
  return {side:_tradeSide,qty:_tradeNum('trade-qty'),price:_tradeNum('trade-price'),date:document.getElementById('trade-date')?.value||'',
    today:_cfLocalDateKey(new Date()),realizedKrw:(foreign||_tradePlTouched)?plRaw:'',skipPl:!!document.getElementById('trade-pl-skip')?.checked,
    fx:foreign?curRate(_tradeItem.cur):undefined,   // 매수 평균 환율 갱신용 — 입력하는 날의 환율로 가정한다
    usd:_tradeItem&&_tradeItem.grp==='가상화폐'?curRate('USD'):undefined};   // 달러로 남은 예전 코인 평단을 원화로 바꿀 때
}
// 이 종목의 매도가 실현손익 기록에 이미 있는지(같은 소유주 · 메모에 종목명이나 티커). 판정이 아니라 안내용이다.
function tradeExistingPlRows(item, rows){
  if(!item||item.grp!=='주식') return [];
  const keys=[item.name,String(item.tkr||'').replace(/\.(KS|KQ|T)$/i,'')].map(v=>String(v||'').trim().toLowerCase()).filter(v=>v.length>=2);
  return (rows||[]).filter(r=>r&&r.owner===item.owner&&keys.some(k=>String(r.memo||'').toLowerCase().includes(k)));
}
function openTradeModal(idx){
  if(isMobileLayout()) return; // 모바일은 조회 전용
  const item=pfolioData[idx]; if(!item||item.grp==='현금') return;
  closeAddModal();
  _tradeItem=item;_tradePlTouched=false;
  const today=_cfLocalDateKey(new Date());
  const d=document.getElementById('trade-date');d.value=today;d.max=today;
  ['trade-qty','trade-price','trade-pl','trade-reason'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  const skip=document.getElementById('trade-pl-skip'); if(skip) skip.checked=false;
  const unit=item.unit||(item.grp==='가상화폐'?'개':'주');
  document.getElementById('trade-title').textContent=`${item.name||item.tkr} 매수·매도`;
  document.getElementById('trade-qty-label').textContent=`수량 (${unit})`;
  // 단가 단위: 주식은 종목 화폐, 가상화폐·금은 원화(2026-12-10 — 예전 '평균단가와 같은 단위'는 코인 평단이 원화인지 달러인지 알 수 없었다)
  document.getElementById('trade-price-label').textContent=item.grp==='주식'?`단가 (${item.cur||'KRW'})`:'단가 (원)';
  const avgNow=item.grp==='가상화폐'?cryptoAvgKRWValue(item):(Number(item.avgP)||0);
  document.getElementById('trade-now').innerHTML=`<span>${escHtml(item.owner||'')} · ${escHtml(item.broker||'')} / ${escHtml(item.acc||'')}</span>`
    +`<span>보유 <b>${(Number(item.qty)||0).toLocaleString(undefined,{maximumFractionDigits:8})}${escHtml(unit)}</b> · 평균단가 <b>${item.costUnknown?'미상':(item.grp==='주식'?'':'₩')+avgNow.toLocaleString(undefined,{maximumFractionDigits:4})}</b></span>`;
  const modal=document.getElementById('trade-modal');
  window._tradeModalReturnFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
  modal.classList.add('active');modal.setAttribute('aria-hidden','false');
  tradeSetSide('buy');
  requestAnimationFrame(()=>document.getElementById('trade-qty')?.focus());
}
// 창 바깥(어두운 바탕)을 누르면 닫는다 — 안에서 누른 채 끌고 나와 바깥에서 뗀 경우는 닫지 않는다(입력 중 텍스트 선택 보호).
let _tradeDownOutside=false;
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
  document.addEventListener('pointerdown',e=>{_tradeDownOutside=!!e.target&&e.target.id==='trade-modal';},true);
  document.addEventListener('click',e=>{if(e.target&&e.target.id==='trade-modal'&&_tradeDownOutside)closeTradeModal();_tradeDownOutside=false;});
}
function closeTradeModal(){
  const modal=document.getElementById('trade-modal');
  if(!modal?.classList.contains('active')) return;
  modal.classList.remove('active');modal.setAttribute('aria-hidden','true');
  _tradeItem=null;
  const back=window._tradeModalReturnFocus;window._tradeModalReturnFocus=null;
  if(back&&document.contains(back)) back.focus();
}
function tradeSetSide(side){
  _tradeSide=side==='sell'?'sell':'buy';
  document.getElementById('trade-side-buy')?.setAttribute('aria-pressed',_tradeSide==='buy'?'true':'false');
  document.getElementById('trade-side-sell')?.setAttribute('aria-pressed',_tradeSide==='sell'?'true':'false');
  const item=_tradeItem, wrap=document.getElementById('trade-pl-wrap'), note=document.getElementById('trade-pl-note');
  const showPl=!!item&&_tradeSide==='sell'&&item.grp==='주식';
  if(wrap) wrap.hidden=!showPl;
  const match=document.getElementById('trade-pl-match');
  if(match){
    const found=showPl?tradeExistingPlRows(item,typeof monthlyPLData!=='undefined'?monthlyPLData:[]):[];
    match.hidden=!found.length;
    match.textContent=found.length?`실현손익 기록에 이 종목 매도가 ${found.length}건 있습니다(${found.slice(0,2).map(r=>`${String(r.month).slice(0,7)} ${r.memo}`).join(', ')}). 같은 매도라면 위 칸에 체크해 중복 기록을 막으세요.`:'';
  }
  if(note&&item) note.textContent=item.cur==='KRW'
    ?'(매도 단가 − 평균단가) × 수량으로 채웁니다. 수수료·세금을 뺀 실제 금액으로 고칠 수 있습니다. 세금·증여 > 실현손익 기록에 등록됩니다.'
    :'해외 종목은 매수 당시 환율 기록이 없어 자동 계산하지 않습니다. 증권사 앱의 실현손익(원화)을 적어 주세요. 세금·증여 > 실현손익 기록에 등록됩니다.';
  tradePreview();
}
function tradePlTouched(){_tradePlTouched=String(document.getElementById('trade-pl')?.value||'').trim()!=='';tradePreview();}
function tradePreview(){
  const box=document.getElementById('trade-preview'), err=document.getElementById('trade-error');
  if(!box||!_tradeItem) return;
  if(err){err.hidden=true;err.textContent='';}
  const item=_tradeItem, input=_tradeInput();
  const plan=tradeApplyPlan(item,input);
  const fmt=v=>Number(v).toLocaleString(undefined,{maximumFractionDigits:4});
  // 국내 종목 매도: 손익 칸을 직접 고치지 않았으면 계산값을 보여 준다
  const plEl=document.getElementById('trade-pl');
  if(plEl) plEl.disabled=!!input.skipPl;
  if(plEl&&_tradeSide==='sell'&&item.grp==='주식'&&item.cur==='KRW'&&!_tradePlTouched&&!input.skipPl&&document.activeElement!==plEl)
    plEl.value=plan.ok&&plan.pl?plan.pl.amt.toLocaleString():'';
  if(!plan.ok){box.innerHTML=`<span class="trade-preview-wait">${Number.isFinite(input.qty)&&input.qty>0?escHtml(plan.error):'수량과 단가를 입력하면 반영 결과를 미리 보여 줍니다.'}</span>`;return;}
  const unit=escHtml(item.unit||(item.grp==='가상화폐'?'개':'주'));
  let html=plan.remove
    ?`<div><span>반영 후</span><b>전량 매도 — 보유 목록에서 삭제</b></div>`
    :`<div><span>반영 후 수량</span><b>${fmt(item.qty)} → ${fmt(plan.next.qty)}${unit}</b></div><div><span>반영 후 평균단가</span><b>${item.costUnknown?'미상':fmt(item.grp==='가상화폐'?cryptoAvgKRWValue(item):item.avgP)+' → '+fmt(item.grp==='가상화폐'&&plan.next.avgKRW!==true?cryptoAvgKRWValue(item):plan.next.avgP)}</b></div>`;
  if(plan.pl) html+=`<div><span>실현손익 기록</span><b class="${plan.pl.amt>0?'c-up':plan.pl.amt<0?'c-dn':''}">${plan.pl.amt>0?'+':plan.pl.amt<0?'-':''}₩${Math.abs(plan.pl.amt).toLocaleString()} · ${plan.pl.month.slice(5)}월 · ${plan.pl.category==='domestic'?'국내':'해외'} · ${escHtml(plan.pl.account)}</b></div>`;
  else if(_tradeSide==='sell'&&input.skipPl&&item.grp==='주식') html+=`<div><span>실현손익 기록</span><b>추가 안 함 (이미 기록함)</b></div>`;
  else if(_tradeSide==='sell') html+=`<div><span>실현손익 기록</span><b>등록 안 함 (세금 화면은 주식만 다룹니다)</b></div>`;
  box.innerHTML=html;
}
function submitTrade(){
  if(isMobileLayout()) return; // 모바일은 조회 전용
  const err=document.getElementById('trade-error');
  const showErr=m=>{if(err){err.textContent=m;err.hidden=false;}};
  const item=_tradeItem, idx=pfolioData.indexOf(item);
  if(!item||idx<0){closeTradeModal();return;}
  // 원장·재무기록 둘 다 불러온 뒤에만 — 한쪽만 저장되면 수량과 실현손익이 어긋난다
  if(window._kvLoadState?.assets!=='ready'||window._kvLoadState?.ext!=='ready'){showErr('데이터를 아직 불러오지 못해 저장할 수 없습니다. 데이터 상태에서 다시 확인해 주세요.');return;}
  const plan=tradeApplyPlan(item,_tradeInput());
  if(!plan.ok){showErr(plan.error);return;}
  if(plan.remove&&!confirm('전량 매도입니다. 이 종목을 보유 목록에서 삭제할까요?'+(item.dca?'\n(적립식 매수 규칙도 함께 삭제됩니다)':''))) return;
  if(plan.remove) pfolioData.splice(idx,1);
  // splitCheckedAt: 지금 수량·단가를 사용자가 확인했으므로 오늘이 분할 기준일이다
  else {
    pfolioData[idx]={...item,qty:plan.next.qty,avgP:plan.next.avgP,splitCheckedAt:_cfLocalDateKey(new Date())};
    if(plan.next.avgKRW===true) pfolioData[idx].avgKRW=true;
    if('avgFx' in plan.next){ if(plan.next.avgFx>0) pfolioData[idx].avgFx=plan.next.avgFx; else delete pfolioData[idx].avgFx; }
  }
  // 내 매매 기록 — 차트 공부의 산 날·판 날 표시와 복기 표가 읽는다(가상화폐·금 포함, 실현손익 기록과는 별개)
  const t=_tradeInput(), logRow=tradeLogEntry(item,{...t,reason:document.getElementById('trade-reason')?.value||''});
  if(logRow) window._tradeLog=[...(window._tradeLog||[]),logRow];
  if(plan.pl){monthlyPLData.push(plan.pl);saveMonthlyPL();}
  else if(logRow) saveExtDataToKV();
  closeTradeModal();
  syncDivHistory();changeOwner(currentOwner,null);saveAssetsToKV();
}
