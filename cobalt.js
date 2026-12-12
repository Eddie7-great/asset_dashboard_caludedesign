// =====================================================================
// cobalt.js — 메인 페이지 렌더러
// script.js(데이터 엔진)를 그대로 사용하고, 시안 레이아웃으로 렌더링한다.
// 페이지: 대시보드 / 한눈에 보기 / 성과 비교 / 가족 자산 / 리스크 진단 / 배당 관리
//        / 가족 증여 / 양도소득세 / DCA 자동매수
// =====================================================================

/* global pfolioData, RATES, OWNERS, ownerColors, monthlyPLData, benchData,
   _gicsSector, loadMonthlyPL,
   saveMonthlyPL, saveAssetsToKV, loadAssetsFromKV, saveExtDataToKV, cssVar,
   openAddModal, editItem, closeSidebar, fetchDivData, fetchDividendHistory,
   switchView, changeOwner, setTheme, isMobileLayout, authFetch */

// ───────────────────────── 상태 ─────────────────────────
// 평가금액 표시 통화는 KRW 고정 (표시 통화 선택 UI 제거됨).
// 매수 단가·현재가 등 종목 단위 가격은 cbFmtNative로 해당 종목 통화(USD/JPY/KRW) 그대로 노출한다.
const _dispCur = 'KRW';
let _cobaltActive = null;
let _cdashOwner = '전체';      // 홈 소유주 필터 ('전체' 또는 소유주명) — 머리줄 소유주 버튼이 바꾼다
let _cbDivHistRequested = false;
let _cbDivVerifyPromise = null;
let _cbDivOwner = '전체';      // 배당 관리 소유주 필터
let _cbDivYear = null;         // 배당 캘린더 조회 연도 (null=올해)
let _cbDivMonthFilter = null;  // 캘린더 클릭으로 하단 내역을 거르는 월(0~11)
let _cbDivBasis = 'gross';     // 배당 표시 기준: 'gross'(세전) | 'net'(세후, 계좌별 원천징수 반영)
let _cbRiskOwner = '전체';     // 리스크 진단 소유주 필터
let _cbDcaOwner = '전체';      // DCA 자동매수 소유주 필터
let _cbPerfTf = '1Y';         // 성과 비교 선택 기간 (5D/1M/3M/6M/YTD/1Y)
let _cbPerfSel = null;        // 성과 비교 강조 대상 (소유주/벤치마크 키, null=전체 표시)
const CB_PERF_TFS = ['5D','1M','3M','6M','YTD','1Y'];

// ───────────────────────── 상수 (시안 팔레트) ─────────────────────────
// 자산군 색(2026-11-23 개편) — 다섯 색이 라이트·다크 모두에서 서로 구별되도록 색 차이 검증 도구로 맞춘 한 벌이다.
// 예전 금(#d4b24a)↔가상화폐(#f2a33c), 한국 주식(#4ecdc4)↔현금(#56c596)은 색이 정상인 사람도 헷갈리는 수준이었다.
// 소유주(ownerColors, core/data.js)는 2026-12-09 부터 회색 단계 토큰이라 자산군 색과 겹치지 않는다. 바꿀 때는 docs/invariants.md 의 색 절을 같이 고친다.
// 자산군 색 — 테마마다 한 벌(2026-12-10 사용자 결정 '라이트·다크'). 라이트 = 초록 진하기 + 회색 + 금, 다크 = 호박색 + 회색 단계 + 금.
// color 는 그릴 때마다 지금 테마의 값을 돌려준다(테마를 바꾸면 cobalt 가 화면을 다시 그린다). 현금은 대기 자금이라 늘 무채색.
const CB_CLS = (()=>{
  const C = {
    crypto:['가상화폐','#5b6660','#7a7872'],
    us:    ['미국 주식','#1f4d38','#e0a44a'],
    kr:    ['한국 주식','#3f7f62','#d8d6d0'],
    jp:    ['일본 주식','#7aa892','#a8a59e'],
    gold:  ['금',      '#b8862e','#f3dcae'],
    cash:  ['현금',    '#aab3ad','#55534f'],
  };
  const o = {};
  for (const k in C) o[k] = { label:C[k][0], get color(){ return (typeof isDarkTheme==='function' && isDarkTheme()) ? C[k][2] : C[k][1]; } };
  return o;
})();
const CB_VOL = { crypto:0.65, us:0.22, kr:0.26, jp:0.20, gold:0.15, cash:0 };
// 섹터 나눔 색 — 테마 강조색 계열 + 회색 단계(2026-12-10 '라이트·다크')
const CB_SEC_PALETTE = {
  light:['#1f4d38','#3f7f62','#7aa892','#5b6660','#aecbbb','#8a948e','#2d6a4f','#5e9479','#93b9a5','#b9c2bc','#b8862e','#d3c08f'],
  dark: ['#e0a44a','#d8d6d0','#b07d33','#a8a59e','#f3dcae','#7a7872','#c99545','#eeede9','#8e6a2c','#bdb9b0','#e8c88a','#5d5c58']
};

const CB_VIEWS  = { etf2:cbRenderEtfExplorer, cdash:cbRenderDash, perf2:cbRenderPerf, risk2:cbRenderRisk, divm:cbRenderDiv, plan2:cbRenderPlan, rebal2:cbRenderPlan, sim2:cbRenderSimulator, gift2:cbRenderGift, tax2:cbRenderTax, dca2:cbRenderDca, data2:cbRenderDataStatus, acct2:cbRenderAccounts, cal2:cbRenderCalendar, report2:cbRenderReport, reporty:cbRenderReportYear, chart2:cbRenderChart, trend2:cbRenderTrend, value2:cbRenderValue, macro2:cbRenderMacro, screen2:cbRenderScreen, more2:cbRenderMore };
const CB_TITLES = { etf2:'ETF 탐색', cdash:'대시보드', perf2:'성과 비교', risk2:'리스크 진단', divm:'배당 관리', plan2:'목표·리밸런싱', gift2:'가족 증여', tax2:'양도소득세', dca2:'적립식 매수 계획', data2:'데이터 상태', acct2:'계좌별 보기', cal2:'일정', report2:'월간 결산', reporty:'연간 결산', chart2:'차트 공부', trend2:'추세추종', value2:'가치투자', macro2:'매크로', screen2:'종목 찾기', more2:'더보기' };
// cobalt.js 가 렌더하지 않는 기존 화면의 소제목 — 헤더가 페이지마다 비었다 채웠다 하지 않도록 함께 관리한다.
// 머리줄 설명은 숫자를 읽는 데 필요한 '기준'만 적는다 — '~를 관리합니다'·사용 안내 문장 금지(2026-12-06 'AI 티' 점검 시안 3)
const CB_LEGACY_SUB = {
  get holdings(){ return cbPriceBasis('원화 환산'); },
  cashflow: '부부 맞벌이 합산 · 원화',
  bubble:   '칸을 누르면 ETF 속 종목',
};

// ───────────────────────── 헬퍼 ─────────────────────────
// 머리줄 시세 기준 — 국내 종목을 장중 지금 가격으로 받았으면 그렇게 적는다(사용자 결정 2026-12-11), 아니면 전일 종가.
const CB_PRICE_TIP='국내 종목은 평일 9시~15시 40분에 지금 가격, 그 밖에는 마지막 종가입니다. 해외 종목은 마지막으로 끝난 거래일의 종가입니다.';
function cbPriceBasis(tail){
  const live=(typeof pfolioData!=='undefined'&&Array.isArray(pfolioData)?pfolioData:[]).some(i=>i&&i._priceLive&&!i._priceStale);
  return `${live?'국내 장중 지금 가격 · 해외 전일 종가':'전일 종가 기준'} · ${tail||'원화'}`;
}
function cbStrip(t){ return String(t||'').toUpperCase().replace(/\.(KS|KQ|T)$/,'').replace(/^BRK[\/.-]?B$/,'BRK.B'); }
function cbCls(i){
  if (i.grp === '가상화폐') return 'crypto';
  if (i.grp === '금') return 'gold';
  if (i.grp === '현금') return 'cash';
  if (i.cur === 'JPY') return 'jp';
  if (i.cur === 'USD') return 'us';
  return 'kr';
}
// ── 실제 투자 국가(2026-12-08 Eddie 결정) ──
// 비중을 보여 주는 곳(자산 관리 '어디에 담겨 있나'·홈 자산 배분·리밸런싱·목표의 자산군 연결·시뮬레이터)은
// 상장된 곳(cbCls)이 아니라 ETF 가 실제로 담은 회사의 나라로 나눈다. 원화로 산 S&P500 ETF 는 미국 주식.
// 결산 기록(reportBuildEntry ↔ build_month_entry)과 리스크 스트레스 테스트(cbStressRun, 2026-12-10)도 실제 투자 국가다.
// 국기(거래 통화)·세금(finSellKind — 국내 상장 해외 ETF 는 세법상 국내 상품)은 cbCls(상장된 곳) 그대로다.
// 순서: ① 구성 자료가 있으면 담은 종목 비율대로(티커 모양 6자리=한국, 4자리=일본, 영문=미국 — 미국 상장 ADR 은 미국)
//       ② 채권·현금·못 정한 몫과 자료 없는 ETF 는 이름(미국·S&P·나스닥 / 일본·닛케이·TOPIX) ③ 그래도 모르면 상장된 곳.
const CB_CTY_US = /미국|S&P|나스닥|NASDAQ|다우존스|필라델피아/i;
const CB_CTY_JP = /일본|닛케이|니케이|TOPIX|JAPAN/i;
function cbNameCountry(name){ const n=String(name||''); return CB_CTY_US.test(n)?'us':CB_CTY_JP.test(n)?'jp':null; }
function cbTickerCountry(t, n){
  const s=String(t||'').toUpperCase().replace(/\.(KS|KQ|T)$/,'');
  if (/^[0-9][0-9A-Z]{5}$/.test(s)) return cbNameCountry(n)||'kr';   // 국내 코드 — 국내 상장 해외 ETF 를 담았으면 그 이름으로
  if (/^[0-9]{3}[0-9A-Z]$/.test(s)) return 'jp';
  if (/^[A-Z][A-Z.\-]*$/.test(s)) return 'us';
  return null;
}
// 한 종목 → { parts:{나라:몫(합 1)}, how:'holdings'|'name'|'listing', asOf }
// 구성 자료(doc.etfs)에 있으면 ETF, 없으면 이름만 본다 — 결산 배치(country_split, scripts/net_worth_snapshot.py)가
// 같은 파일(data/etf_holdings.json)로 똑같이 계산하도록 cbIsEtf(종목 사전·섹터 추정)에 기대지 않는다.
// listing = 상장된 곳을 이미 아는 경우(결산 보관 종목 h.g)에 넘긴다 — 없으면 cbCls(i).
function cbCountrySplitDoc(i, doc, listing){
  const base=listing||cbCls(i);
  if (base!=='us'&&base!=='kr'&&base!=='jp') return { parts:{[base]:1}, how:'listing' };
  const ent=doc&&doc.etfs?doc.etfs[cbStrip(i.tkr)]:null;
  const rows=ent?etfStockRows(ent):[];
  const byName=cbNameCountry(i.name);
  if (rows.length){
    // 주식 비중 합이 100% 를 넘는 공시도 있다(etfWeightSum) — 그때는 합으로 나눠 몫이 1 을 넘지 않게 한다.
    const den=Math.max(100, rows.reduce((s,h)=>s+(Number(h.w)||0),0)), parts={};
    let known=0;
    rows.forEach(h=>{ const c=cbTickerCountry(h.t,h.n); if(!c) return; const f=(Number(h.w)||0)/den; parts[c]=(parts[c]||0)+f; known+=f; });
    if (known<1){ const rest=byName||base; parts[rest]=(parts[rest]||0)+(1-known); }
    return { parts, how:'holdings', asOf:ent.asOf||'' };
  }
  return byName&&byName!==base ? { parts:{[byName]:1}, how:'name' } : { parts:{[base]:1}, how:'listing' };
}
function cbCountrySplit(i){ return cbCountrySplitDoc(i, cbEtfDoc()); }
// 가장 큰 몫의 나라 — 보유 표 평가액 칸 비중 막대 색
function cbCountryMain(i){ const p=cbCountrySplit(i).parts; return Object.keys(p).sort((a,b)=>p[b]-p[a])[0]; }
// 종목 줄(cbRow 모양) → 나라별 몫 줄. 금액은 몫만큼 나누고 frac 에 몫을 남긴다(합치면 원래 금액).
function cbCountryRows(rows){
  const out=[];
  (rows||[]).forEach(r=>{
    const parts=cbCountrySplit(r.i).parts;
    Object.keys(parts).forEach(c=>{ const f=parts[c]; if(!(f>0)) return;
      out.push(f===1?{...r,cls:c,frac:1}:{...r,cls:c,frac:f,val:r.val*f,cost:(r.cost||0)*f,gain:(r.gain||0)*f}); });
  });
  return out;
}
// 상장된 곳과 달라진 몫 요약 한 줄(없으면 ''). short = 좁은 카드(홈)용.
function cbCountryNote(items, short){
  let moved=0, n=0, byName=0; const dates=[];
  (items||[]).forEach(i=>{ const s=cbCountrySplit(i); if(s.how==='listing') return;
    const m=(assetValueKRW(i)||0)*(1-(s.parts[cbCls(i)]||0)); if(!(m>0)) return;
    moved+=m; n++; if(s.how==='name') byName++; if(s.asOf) dates.push(s.asOf); });
  if (!n) return '';
  // 한 덩어리 <span> — .pro-note 는 flex 라 글자와 <b> 사이가 벌어진다.
  if (short) return `<span>ETF ${n}개는 담은 회사의 나라로 나눔 · <b class="cb-num">${shortWon(moved)}</b> 이동</span>`;
  dates.sort();
  return `<span>ETF ${n}개는 담은 회사의 나라로 나눔 · 상장된 곳과 달라진 금액 <b class="cb-num">${shortWon(moved)}</b>`
    +(dates.length?` · 구성 ${dates[0].slice(5).replace('-','/')} 기준`:'')+(byName?` · 자료 없는 ${byName}개는 이름으로`:'')+'</span>';
}
const CB_CTY_TIP = '주식 나라는 실제로 담은 회사 기준입니다(섞인 ETF 는 비율대로, 구성 자료가 없으면 이름·상장된 곳으로).';
// 환율·평가액·매입금액의 단일 출처는 core/data.js(curRate·assetValueKRW·assetCostKRW·assetGainKRW·assetAvgNative)다.
// 여기 cb* 는 이름만 남긴 별칭 — 식을 다시 적지 않는다(2026-11-25 숫자 일관성 점검).
function cbRate(cur){ return curRate(cur); }
function cbAvgNative(i){ return assetAvgNative(i); }
function cbValKRW(i){ return assetValueKRW(i); }
function cbCostKRW(i){ return assetCostKRW(i); }
function cbGainKRW(i){ return assetGainKRW(i); }

function cbDisp(vKrw){
  const c = _dispCur, v = vKrw / cbRate(c);
  return (v<0?'-':'') + curSymbol(c) + Math.abs(Math.round(v)).toLocaleString(c==='USD'?'en-US':'ko-KR');
}
function cbSignDisp(vKrw){ return (Math.round(vKrw)>0?'+':'') + cbDisp(vKrw); }
function cbKrw(n){ return (n<0?'-':'') + '₩' + Math.abs(Math.round(n)).toLocaleString('ko-KR'); }
// 소수 둘째 자리는 1% 미만만(오늘 변동 +0.42% 같은 작은 값) — 예전엔 10% 미만이 모두 두 자리라 같은 열에서 +12.8% 옆에 +8.08% 가 섞였다(2026-12-10 전면 검수)
function cbPct(r){ return (r>=0?'+':'') + (r*100).toFixed(Math.abs(r)<0.01?2:1) + '%'; }
// 통화 기호·소수 자릿수는 script.js 의 CURRENCY_META 하나만 따른다.
// 예전에는 여기서도 USD/JPY 를 따로 분기해, 통화를 늘릴 때마다 한쪽만 고쳐지곤 했다.
function cbFmtNative(n, cur){
  const meta = curMeta(cur);
  const loc = cur==='JPY' ? 'ja-JP' : cur==='KRW' ? 'ko-KR' : 'en-US';
  return meta.symbol + Number(n).toLocaleString(loc,{minimumFractionDigits:0,maximumFractionDigits:meta.cashDecimals});
}
function cbEsc(s){ return escHtml(s); }   // 단일 구현은 script.js 의 escHtml
// 좁은 칸의 긴 이름: 글자를 자르지 않고, 한글↔영문·숫자가 바뀌는 곳에서만 줄을 바꿀 수 있게 한다(예: 미국<wbr>S&P500). 칸 CSS 는 word-break:keep-all.
function cbEscWrap(s){ return cbEsc(s).replace(/([가-힣])(?=[A-Za-z0-9])|([A-Za-z0-9;])(?=[가-힣])/g,'$1$2<wbr>'); }
// 0 은 이익도 손실도 아니라 회색이다(2026-11-23) — 예전엔 0 도 초록이라 세금 요약에 '+₩0' 이 초록으로 칠해졌다.
function cbUpDn(v){ return 'color:' + (v>0 ? 'var(--up)' : v<0 ? 'var(--dn)' : 'var(--lab)'); }
// 내역 표 한 벌(2026-11-17) — 소유주는 어느 표에서나 같은 모양, 손익은 이익·손실만 색이고
// 0·취득가 미상·현금은 회색이다. 화면마다 소유주 표시를 따로 만들거나 0 을 초록으로 칠하지 않는다.
// 소유주는 이름 글자만 — 색·점·테두리 상자 없음(2026-12-09 사용자 결정: A안 '사람은 이름표'로 색 점을 걷고, 같은 날 '소유주 박스 만들지 말자'로 테두리도 걷음).
function cbOwnerTag(owner, fallback){
  const name = owner || fallback || '미지정';
  return `<span class="cb-owner-tag${owner?'':' is-none'}">${cbEsc(name)}</span>`;
}
function cbGainStyle(v, unknown){
  const n = Number(v);
  if (unknown || !Number.isFinite(n) || n === 0) return 'color:var(--lab)';
  return 'color:' + (n > 0 ? 'var(--up)' : 'var(--dn)');
}
function cbOwnerColor(o){ return (typeof ownerColors!=='undefined' && ownerColors[o]) || 'var(--lab)'; }

// 배당 정보 (script.js의 _divDataCache 사용)
function cbDivOf(i){
  const c = (window._divDataCache || {})[cbStrip(i.tkr)];
  if (!c || !(Number(c.annualDps) > 0)) return null;
  return c; // {eps, annualDps, yldNum, yld, cycle, months(0-index), cur, exDiv}
}
function cbDivIncomeKRW(i){
  const d = cbDivOf(i); if (!d) return 0;
  return d.annualDps * (i.qty||0) * cbRate(d.cur || i.cur);
}

// ── 배당 세후 계산 ───────────────────────────────────────
// 세율 규칙은 script.js의 getAccountDivTaxInfo와 tax-rules.js만 쓴다.
// ISA 공제는 소유주·연도 단위라서 종목별로 나눠 계산할 수 없다 —
// 소유주별 ISA 배당 총액에서 공제를 먼저 뺀 뒤 세금을 종목에 배당수입 비례로 나눈다.
const CB_FIN_INCOME_THRESHOLD = _taxRuleValue('dividend.comprehensiveIncomeThresholdKrw',20_000_000);
function cbDivTaxInfo(acc, usListed){
  return (typeof getAccountDivTaxInfo==='function')
    ? getAccountDivTaxInfo(acc, usListed)
    : { type:'일반', normalRate:_taxRuleValue('dividend.generalWithholdingCombinedRate',0.154), exempt:0, label:'일반계좌' };
}
// entries: [{owner, acc, gross, ref}] → script.js의 단일 세금 엔진을 사용한다.
function cbDivTaxAllocate(entries){
  if(typeof allocateDividendTax!=='function') throw new Error('배당세 계산 엔진을 불러오지 못했습니다.');
  return allocateDividendTax(entries,CB_FIN_INCOME_THRESHOLD);
}
// 배당성장률(2026-11-24 재점검) — 원본 지급 이력 하나로 고른다.
//  ① 완결 연도 연평균(5년 → 3년 → 확보된 전 구간). 상장 첫해처럼 지급 횟수가 뒤 해들의 중앙값보다 적은
//     '반쪽 해'는 시작점에서 뺀다 — 넣으면 10월 상장 월배당 ETF 가 2회분 → 12회분을 '+500%' 로 읽었다.
//  ② 완결 연도가 모자라면 최근 12개월 vs 직전 12개월 — 직전 12개월이 지급 간격 안에서 꽉 차 있을 때만.
//  둘 다 안 되면 산출하지 않는다(상장 2년 미만·지급 0건). 숫자를 지어내지 않는다.
function cbDivGrowthFromEvents(events, today){
  const ev=(Array.isArray(events)?events:[])
    .filter(e=>e&&/^\d{4}-\d{2}-\d{2}/.test(String(e.date||''))&&Number(e.amount)>0)
    .map(e=>({date:String(e.date).slice(0,10),amount:Number(e.amount)}))
    .sort((a,b)=>a.date.localeCompare(b.date));
  if(!ev.length) return {value:null,status:'none',basis:null,years:0,events:0};
  // 테스트 vm 처럼 다른 실행 환경의 Date 도 받는다(instanceof 는 실행 환경마다 달라 실제 오늘로 떨어졌다)
  const now=(today&&typeof today.getFullYear==='function'&&!isNaN(today.getTime()))?today:new Date(), curY=now.getFullYear();
  const key=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const sum={}, cnt={};
  ev.forEach(e=>{const y=+e.date.slice(0,4); sum[y]=(sum[y]||0)+e.amount; cnt[y]=(cnt[y]||0)+1;});
  let yrs=Object.keys(sum).map(Number).filter(y=>y<curY).sort((a,b)=>a-b);
  if(yrs.length>=2){
    const later=yrs.slice(1).map(y=>cnt[y]).sort((a,b)=>a-b), med=later[Math.floor(later.length/2)];
    if(cnt[yrs[0]]<med) yrs=yrs.slice(1);
  }
  const base={years:yrs.length,events:ev.length,first:ev[0].date};
  if(yrs.length>=2){
    const lastY=yrs[yrs.length-1];
    const cagr=y0=>sum[y0]>0&&lastY>y0?(Math.pow(sum[lastY]/sum[y0],1/(lastY-y0))-1)*100:null;
    for(const k of [5,3]){
      if(!yrs.includes(lastY-k)) continue;
      const v=cagr(lastY-k); if(v!=null) return {...base,value:v,status:'ready',basis:'cagr',from:lastY-k,to:lastY};
    }
    const v=cagr(yrs[0]); if(v!=null) return {...base,value:v,status:'ready',basis:'cagr',from:yrs[0],to:lastY};
  }
  if(ev.length>=2){
    const gaps=[]; for(let k=1;k<ev.length;k++) gaps.push((Date.parse(ev[k].date)-Date.parse(ev[k-1].date))/86400000);
    gaps.sort((a,b)=>a-b);
    const gap=gaps[Math.floor(gaps.length/2)];
    const back=m=>{const d=new Date(now.getFullYear(),now.getMonth()-m,now.getDate()); return key(d);};
    const t12=back(12), t24=back(24), t0=key(now);
    const covered=(Date.parse(ev[0].date)-Date.parse(t24))/86400000 < gap;
    const recent=ev.filter(e=>e.date>=t12&&e.date<=t0).reduce((a,e)=>a+e.amount,0);
    const prior=ev.filter(e=>e.date>=t24&&e.date<t12).reduce((a,e)=>a+e.amount,0);
    if(covered&&recent>0&&prior>0) return {...base,value:(recent/prior-1)*100,status:'ready',basis:'ttm'};
  }
  return {...base,value:null,status:'insufficient',basis:null};
}
function cbDivGrowthInfo(i){
  try{
    const raw = (window._divHistoryRawCache || {})[cbStrip(i.tkr)];
    if (!raw || !Array.isArray(raw.events)) return { value:null, status:'missing', years:0, events:0 };
    return cbDivGrowthFromEvents(raw.events);
  }catch(e){ return { value:null, status:'missing', years:0, events:0 }; }
}
// 성장률 칸의 말풍선 — 무엇과 무엇을 비교했는지, 못 냈으면 왜인지
function cbDivGrowthTip(g){
  if(!g) return '';
  if(g.status==='ready') return g.basis==='ttm'
    ? '최근 12개월 지급액 vs 직전 12개월 지급액 (완결 연도가 2개 미만이라 12개월 단위로 비교)'
    : `${g.from}년 → ${g.to}년 연간 주당 배당금의 연평균 성장률(CAGR)`;
  if(g.status==='none') return '배당 지급 기록이 없습니다(분배금을 재투자하는 상품이거나 아직 지급 전).';
  if(g.status==='insufficient') return `지급 기록 ${g.events}건(${g.first}부터) — 1년 전과 비교할 자료가 아직 없습니다(상장 2년 미만).`;
  return '배당 원본 이력을 아직 받지 못했습니다.';
}
// 배당 raw 이력(_divHistoryRawCache) 확보 — 배당성장률(CAGR) 계산의 유일한 소스.
// 첫 렌더 시점에는 pfolioData 가 아직 KV 에서 로드되기 전일 수 있고, 그때 요청하면
// fetchDividendHistory 가 티커 0개로 즉시 return 해 캐시가 영영 비게 된다.
// → 보유 주식이 생긴 뒤에만 요청하고, 캐시가 실제로 채워졌을 때만 가드를 세운다.
function cbEnsureDivHist(){
  if (_cbDivHistRequested) return;
  if (typeof fetchDividendHistory !== 'function') return;
  const hasStock = (pfolioData||[]).some(i=>i.grp==='주식' && (i.qty||0)>0);
  if (!hasStock) return;
  _cbDivHistRequested = true;
  try{
    fetchDividendHistory().then(()=>{
      // 실패해도 같은 화면 렌더 안에서 연속 재시도하지 않는다.
      // 다음 배당 관리 페이지 진입 때 cbVerifyDividendDataOnOpen 이 다시 검증한다.
      cbRerender();
    }).catch(()=>{});
  }catch(e){}
}

// 종목 행 공통 뷰모델
// 표기 원칙(요구사항): 종목명은 볼드(=title), 티커는 작게(=subTitle). 통화 배지는 표기하지 않는다.
function cbRow(i, idx){
  const cls = cbCls(i), cl = CB_CLS[cls];
  const name = i.name || i.tkr || '?';
  const tkr = cbStrip(i.tkr);
  const qtyFmt = i.grp==='현금' ? '예수금'
    : (Number(i.qty||0).toLocaleString(undefined,{maximumFractionDigits:4}) + (i.grp==='가상화폐'?'개':i.unit||'주'));
  const val = cbValKRW(i), cost = cbCostKRW(i), gain = cbGainKRW(i);
  const subTkr = (i.grp==='현금'||i.grp==='금') ? '' : tkr;
  return {
    i, idx, cls, cl,
    title: name,               // 볼드 = 종목명 (정렬·검색 공통 키)
    name, tkr,
    subTitle: subTkr,          // 작은 글씨 = 티커
    sub: (subTkr ? subTkr + ' · ' : '') + qtyFmt,
    chip: (cls==='kr'||cls==='jp'||i.grp==='금'||i.grp==='현금')
      ? String(name).slice(0,2) : String(i.tkr||name||'?').slice(0,4),
    val, cost, gain,
    gainPct: (i.grp!=='현금' && cost>0) ? gain/cost : null,
  };
}
function cbAllRows(){ return (pfolioData||[]).filter(i=>(i.qty||0)>0).map((i,idx)=>cbRow(i,idx)).sort((a,b)=>b.val-a.val); }

// 상장 국가 국기(또는 자산군 아이콘) — 내역의 티커 박스를 대체한다.
// 주식은 상장 시장(KR/US/JP) 국기, 그 외 자산군은 자산군 색 아이콘.
function cbFlagMarket(cls){ return cls==='kr' ? 'KR' : cls==='jp' ? 'JP' : cls==='us' ? 'US' : null; }
function cbGoldBarSvg(h){ return _assetIconSvg('GOLD', h || 16); }
// 배당 관리 페이지에 들어올 때마다 현재 보유 티커와 오늘/7일 캐시의 검증 목록을 대조한다.
// 캐시가 보유 종목을 모두 포함하면 네트워크를 쓰지 않고, 신규 종목·구형 캐시일 때만 다시 조회한다.
function cbVerifyDividendDataOnOpen(){
  if (_cbDivVerifyPromise) return _cbDivVerifyPromise;
  const hasStock = (pfolioData||[]).some(i=>i.grp==='주식' && (i.qty||0)>0);
  if (!hasStock) return Promise.resolve();
  _cbDivHistRequested = true;
  _cbDivVerifyPromise = Promise.all([
    typeof fetchDivData==='function' ? fetchDivData() : Promise.resolve(),
    typeof fetchDividendHistory==='function' ? fetchDividendHistory(false) : Promise.resolve(),
  ]).finally(()=>{
    // 현재 방문에서는 성공·실패와 무관하게 추가 렌더 재시도를 막는다.
    // 검증 함수 자체는 다음 페이지 진입 때 다시 호출된다.
    _cbDivHistRequested = true;
    _cbDivVerifyPromise = null;
    if (_cobaltActive==='divm') cbRenderDiv();
  });
  return _cbDivVerifyPromise;
}
function cbFlagSvg(r, h){
  h = h || 16;
  const mkt = cbFlagMarket(r.cls);
  if (mkt && typeof _mktFlagSvg==='function') return _mktFlagSvg(mkt, h);
  if (r.cls==='gold') return cbGoldBarSvg(h);
  // 현금 배지는 보유 통화의 기호를 쓴다 — 예전에는 통화와 무관하게 항상 ₩ 이었다.
  if (r.cls==='crypto') return _assetIconSvg('BTC', h);   // 보유 목록과 같은 아이콘 한 벌(core/startup.js)
  const icon = {
    cash:{c:CB_CLS.cash.color, t:(typeof curSymbol==='function'?curSymbol(r.i&&r.i.cur):'₩')} }[r.cls]
    || { c:(r.cl&&r.cl.color)||'#8a97b0', t:'•' };
  const w = Math.round(h*1.5);
  return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${w}px;height:${h}px;border-radius:3px;font-size:${Math.round(h*0.66)}px;font-weight:800;background:${icon.c}22;color:${icon.c};vertical-align:-2px">${icon.t}</span>`;
}
// 국기 슬롯(고정폭, 세로 중앙) — 표 행 좌측 아이콘 칸
function cbFlagCell(r, slot, h){
  return `<span style="width:${slot||30}px;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0">${cbFlagSvg(r, h||16)}</span>`;
}
function cbAccountLabel(i){
  const broker = String((i&&i.broker)||'').trim();
  const account = String((i&&i.acc)||'').trim();
  return [broker,account].filter(Boolean).join(' / ');
}
function cbBrokerLabel(i){ return String((i&&i.broker)||'미지정').trim() || '미지정'; }

// 동일 소유주 + 동일 종목(다계좌)을 한 행으로 합산 (대시보드 내역·상세 공통)
// 가중 평단가는 KRW 총원가 ÷ (합산수량 × 환율)로 역산해 종목 통화 기준으로 되돌린다.
function cbMergeRows(rows){
  const m = new Map();
  rows.forEach(r=>{
    // 티커가 없는 현금은 통화별, 금은 단위별로 나눈다 — 예전엔 소유주마다 한 줄이 되어 '원화 150만 + 달러 1,234'가
    // 수량 1,501,234 로, '3돈 + 17.5g' 이 20.5돈으로 보였다(금액 합은 맞았다). 주식·코인은 같은 티커면 그대로 합친다.
    const unitKey = r.cls==='cash' ? '::' + String(r.i.cur||'KRW') : r.cls==='gold' ? '::' + String(r.i.unit||'g') : '';
    const key = (r.i.owner||'') + '::' + cbStrip(r.i.tkr) + '::' + r.cls + unitKey;
    if (m.has(key)){
      const g = m.get(key);
      g.qty += (r.i.qty||0); g.val += r.val; g.cost += r.cost; g.gain += r.gain;
      g._items.push(r.i);
      const accountLabel = cbAccountLabel(r.i); if (accountLabel) g.accts.add(accountLabel);
      const brokerLabel = cbBrokerLabel(r.i);
      g.brokers.set(brokerLabel, (g.brokers.get(brokerLabel)||0) + r.val);
    } else {
      const accountLabel = cbAccountLabel(r.i);
      const brokerLabel = cbBrokerLabel(r.i);
      m.set(key, { key, i:r.i, idx:r.idx, cls:r.cls, cl:r.cl, title:r.title, name:r.name,
        tkr:r.tkr, subTitle:r.subTitle, chip:r.chip,
        qty:(r.i.qty||0), val:r.val, cost:r.cost, gain:r.gain,
        _items:[r.i], accts:new Set(accountLabel?[accountLabel]:[]),
        brokers:new Map([[brokerLabel,r.val]]) });
    }
  });
  return Array.from(m.values()).map(g=>{
    const rate = cbRate(g.i.cur);
    const acctList = Array.from(g.accts);
    const brokerWeights = Array.from(g.brokers, ([broker,val])=>({
      broker, val, pct:g.val>0 ? val/g.val*100 : 0,
    })).sort((a,b)=>b.val-a.val);
    return { ...g,
      merged: g._items.length>1,
      acctList,
      accountCount: acctList.length,
      brokerWeights,
      gainPct: (g.i.grp!=='현금' && g.cost>0) ? g.gain/g.cost : null,
      avgNative: (g.qty>0 && rate>0) ? g.cost/(g.qty*rate) : cbAvgNative(g.i),
    };
  });
}

// 시세를 못 받은 행 판정. 병합된 행은 원본 계좌 중 하나라도 미조회면 미조회다.
// 시세가 없으면 script.js 의 정규화가 현재가를 매입가로 메우므로 평가손익이 정확히
// 0 이 된다 — 그 상태를 '변동 없음'으로 순위에 흘려보내면 종목이 조용히 사라진다.
function cbRowPriceStale(r){
  return (r&&Array.isArray(r._items)?r._items:[r&&r.i]).some(i=>i&&i._priceStale===true);
}

// 보유 자산 내역 공통 정렬: 소유주 → 자산군 → 국가 → 종목명 오름차순 (대시보드·가족 자산 등 전 페이지 공통)
function cbCtryLabel(r){ return r.cls==='kr' ? '한국' : r.cls==='us' ? '미국' : r.cls==='jp' ? '일본' : ''; }
function cbSortOwnerNameVal(rows){
  const oi = o => { const k = OWNERS.indexOf(o); return k<0 ? 99 : k; };
  return rows.slice().sort((a,b)=>
    (oi(a.i.owner) - oi(b.i.owner))
    || String(a.i.grp||'').localeCompare(String(b.i.grp||''), 'ko')
    || cbCtryLabel(a).localeCompare(cbCtryLabel(b), 'ko')
    || String(a.title||'').localeCompare(String(b.title||''), 'ko'));
}
function cbSortDividendRows(rows){
  const ownerRank = o => { const k=OWNERS.indexOf(o); return k<0 ? 99 : k; };
  const countryRank = r => ({kr:0,us:1,jp:2})[r.cls] ?? 9;
  return rows.slice().sort((a,b)=>
    (ownerRank(a.i.owner)-ownerRank(b.i.owner))
    || (countryRank(a)-countryRank(b))
    || String(a.title||'').localeCompare(String(b.title||''), 'ko')
    || ((Number(b.incomeKRW)||0)-(Number(a.incomeKRW)||0)));
}

// 페이지 소제목(작은 글씨)·페이지 컨트롤을 글로벌 헤더(메인 제목 옆)로 올린다.
// sub/widgets 모두 null 이면 헤더 부속 요소를 비활성화(레거시 뷰 전환 시).
function cbSetHead(sub, widgets){
  const s = document.getElementById('main-title-sub');
  if (s) {s.innerHTML = sub || '';s.title=s.textContent||'';}
  const w = document.getElementById('cb-head-widgets');
  if (w){ w.innerHTML = widgets || ''; w.style.display = widgets ? 'flex' : 'none'; }
  // 모바일은 헤더 폭이 없어 소제목을 접어 두므로 'ⓘ' 토글이 유일한 통로다.
  // 설명이 없는 화면에서는 버튼도 숨기고, 화면을 옮기면 이전 설명이 열린 채 남지 않게 접는다.
  const t = document.getElementById('page-sub-toggle');
  if (t) t.style.display = sub ? '' : 'none';
  cbHeadSubOpen(false);
}
function cbHeadSubOpen(open){
  if (typeof document==='undefined' || !document.body) return;
  document.body.classList.toggle('head-sub-open', !!open);
  const t = document.getElementById('page-sub-toggle');
  if (t) t.setAttribute('aria-expanded', open ? 'true' : 'false');
}
function toggleHeadSub(){
  const open = !!(typeof document!=='undefined' && document.body && document.body.classList.contains('head-sub-open'));
  cbHeadSubOpen(!open);
}
// 필터 버튼을 누르면 페이지가 innerHTML 로 통째로 다시 그려져 눌렀던 버튼이 사라진다.
// 키보드·스크린리더 사용자는 그때마다 포커스가 문서 맨 앞으로 튀므로, 다시 그린 뒤
// 같은 표식(attr=value)을 가진 버튼을 찾아 포커스를 되돌려준다.
// rootId 는 그 버튼이 다시 그려지는 컨테이너다 (헤더 위젯이면 'cb-head-widgets').
function cbRestoreFilterFocus(rootId, attr, value){
  const run=()=>{
    const root=document.getElementById(rootId);
    if(!root || typeof root.querySelectorAll!=='function') return;
    const hit=Array.from(root.querySelectorAll(`[${attr}]`)).find(b=>b.getAttribute(attr)===String(value));
    if(hit && typeof hit.focus==='function') hit.focus();
  };
  if(typeof requestAnimationFrame==='function') requestAnimationFrame(run); else run();
}
// ── 표 정렬(2026-11-18) ── 종목이 나오는 내역 표의 머리글을 누르면 그 칸으로 정렬한다.
// 상태는 표마다 {key,dir} 하나이고 렌더 때 행 배열에 적용한다 — 그래서 시세 갱신·소유주 변경으로 다시 그려도
// 순서가 유지되고, 다른 화면으로 옮길 때만 지운다(cbResetViewState). 첫 클릭은 숫자 내림차순·글자 오름차순,
// 같은 칸을 다시 누르면 반대. 값이 없는 행(취득가 미상·시세 없음 등)은 어느 방향에서도 끝이다.
let _cbTableSort={};
function cbSortCompare(av,bv,dir){
  const none=v=>v==null||v===''||(typeof v==='number'&&!Number.isFinite(v));
  if(none(av)) return none(bv)?0:1;
  if(none(bv)) return -1;
  if(typeof av==='number'&&typeof bv==='number') return (av-bv)*dir;
  return String(av).localeCompare(String(bv),'ko')*dir;
}
// 정렬 상태가 없으면 받은 순서(각 화면의 기본 순서) 그대로. 같은 값끼리는 기본 순서를 지킨다.
function cbSortRows(table,rows,getters){
  const st=_cbTableSort[table], get=st&&getters?getters[st.key]:null;
  if(!get) return rows;
  return rows.map((r,i)=>({r,i,v:get(r)})).sort((a,b)=>cbSortCompare(a.v,b.v,st.dir)||a.i-b.i).map(x=>x.r);
}
function cbSortDir(table,key){ const st=_cbTableSort[table]; return st&&st.key===key?st.dir:0; }
function cbAriaSort(table,key){ const d=cbSortDir(table,key); return d===1?'ascending':d===-1?'descending':'none'; }
// 머리글 버튼. type 'text' 는 첫 클릭 오름차순, 그 밖은 내림차순. 상태는 화살표와 화면 낭독용 글자로 함께 알린다.
// 화살표는 어느 칸이든 칼럼명 오른쪽이다(.cb-sort-ind, 절대 위치라 머리글 폭은 그대로).
function cbSortBtn(table,key,label,type){
  const d=cbSortDir(table,key);
  return `<button type="button" class="cb-sort-btn${d?' is-on':''}" data-sort-btn="${table}:${key}" onclick="cbTableSortClick('${table}','${key}','${type==='text'?'text':'num'}')">${label}<i class="cb-sort-ind" aria-hidden="true">${d===1?'▲':d===-1?'▼':'↕'}</i>${d?`<span class="sr-only">, ${d===1?'오름차순':'내림차순'} 정렬됨</span>`:''}</button>`;
}
function cbTableSortClick(table,key,type){
  const st=_cbTableSort[table];
  if(st&&st.key===key) st.dir=-st.dir; else _cbTableSort[table]={key,dir:type==='text'?1:-1};
  // ETF 구성종목은 표만 다시 그린다(화면 전체를 다시 그리면 구성종목 조회가 다시 돈다). 정렬하면 1쪽으로.
  if(table==='etf'&&typeof etfRefreshResults==='function'){ _etfPage=0; etfRefreshResults(); cbRestoreFilterFocus('etf-results','data-sort-btn',`${table}:${key}`); return; }
  cbRerender();
  cbRestoreFilterFocus('cb-'+_cobaltActive,'data-sort-btn',`${table}:${key}`);
}
// 소유주 필터 버튼 행 (전체 + 소유주 4인). onclick 은 소유주명을 인자로 받는 전역 함수명.
// 여러 문장인 안내문은 마침표 뒤에서 줄을 바꾼다 — 좁은 카드에서 다음 문장이 줄 끝에 한두 글자만 걸리지 않게(2026-11-18 3차).
function cbSentenceHtml(text){
  return String(text==null?'':text).split(/(?<=[.。])\s+(?=\S)/).map(x=>cbEsc(x)).join('<br>');
}
function cbOwnerBtns(current, fnName){
  return `<div class="owner-tabs" style="display:inline-flex;gap:3px;flex-wrap:wrap">
    ${['전체', ...OWNERS].map(o=>`<button class="owner-btn${String(current)===o?' active':''}" data-owner="${cbEsc(o)}" onclick="${fnName}('${cbEsc(o)}')" aria-pressed="${String(current)===o}">${cbEsc(o)}</button>`).join('')}
  </div>`;
}

// 섹터 집계 (주식 기준. includeCrypto=true면 가상화폐를 'Crypto'로 별도 분류해 포함)
// 섹터 표시 이름 — 한글 대응표는 script.js 의 sectorKo 하나다. 집계 키(label)는 영어 그대로 둔다.
function cbSectorName(key){ return typeof sectorKo==='function' ? sectorKo(key) : String(key==null?'':key); }
function cbSectors(includeCrypto, ownerFilter){
  const base = (pfolioData||[]).filter(i=>i && i.grp!=='부동산' && (i.qty||0)>0
    && (!ownerFilter || i.owner===ownerFilter));
  const itemValue = i => cbValKRW(i);
  // 대시보드와 비중 차트 모두 현금·금까지 포함한 전체 포트폴리오를 분모로 사용한다.
  // 표시 목록은 섹터 집중도 성격에 맞게 주식(+선택 시 가상화폐)만 유지한다.
  const total = base.reduce((sum,i)=>sum+Math.max(0,itemValue(i)),0);
  const eq = base.filter(i=>i.grp==='주식' || (includeCrypto && i.grp==='가상화폐'));
  const totals = {};
  eq.forEach(i=>{ const v = itemValue(i); if(v<=0) return;
    const s = i.grp==='가상화폐' ? 'Crypto'
      : ((typeof _gicsSector==='function' ? _gicsSector(i) : '기타') || '기타');
    totals[s] = (totals[s]||0) + v; });
  const list = Object.keys(totals).map(s=>({label:s, v:totals[s], pct:total? totals[s]/total*100 : 0}))
    .sort((a,b)=>b.v-a.v);
  let n=0; // Crypto는 자산군 고정색, 나머지 섹터만 팔레트 순번 배정
  const pal = (typeof isDarkTheme==='function' && isDarkTheme()) ? CB_SEC_PALETTE.dark : CB_SEC_PALETTE.light;
  list.forEach(s=>{ s.color = s.label==='Crypto' ? CB_CLS.crypto.color : pal[(n++) % pal.length]; });
  return { list, total };
}

// ───────────────────────── ETF 룩스루 (구성종목 합산) ─────────────────────────
// 구성종목은 GitHub Actions 배치가 미국 장 마감 뒤 평일 1회 수집해 저장소에 커밋한다.
// 데이터 전용 커밋은 Vercel 배포를 만들지 않으므로 GitHub 원본을 우선 읽고, 실패할 때
// 배포 당시의 로컬 사본으로 폴백한다. ETF 페이지 진입 시 인증 API로 원본도 조회한다.
// 서버리스에서는 제한 시간이 긴 KRX·브라우저 재시도 없이 HTTP 어댑터만 사용한다.
// 개별 주식으로 직접 보유하지 않은 구성종목은 계산하지 않는다(요구사항).
let _cbEtfLoading = false;

function cbEtfDoc(){
  const doc=window._etfHoldings;
  if(!doc)return doc||null;
  const etfs={...doc.etfs};
  for(const [code,entry] of Object.entries(window._etfLiveEntries||{})){
    if(!etfs[code]?.asOf || entry.asOf>=etfs[code].asOf)etfs[code]=entry;
  }
  return {...doc,etfs};
}

let _cbEtfPromise=null;
const CB_ETF_SNAPSHOT_URLS = [
  'https://raw.githubusercontent.com/Eddie7-great/asset_dashboard_claudedesign/main/data/etf_holdings.json',
  'data/etf_holdings.json'
];
function cbEnsureEtfHoldings(force=false){
  if(_cbEtfPromise)return _cbEtfPromise;
  if(!force&&window._etfHoldings!==undefined)return Promise.resolve();
  _cbEtfPromise=cbLoadEtfHoldings(force).finally(()=>{_cbEtfPromise=null;});
  return _cbEtfPromise;
}
async function cbLoadEtfHoldings(force=false){
  if (_cbEtfLoading || (!force && window._etfHoldings !== undefined)) return;
  _cbEtfLoading = true;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{
    let doc=null,lastError=null;
    for(const url of CB_ETF_SNAPSHOT_URLS){
      try{
        const r=await fetch(url,{cache:'no-store',signal:controller.signal});
        if(!r.ok)throw new Error('ETF '+r.status);
        const candidate=await r.json();
        if(!candidate||!candidate.etfs||typeof candidate.etfs!=='object'||Array.isArray(candidate.etfs))throw new Error('ETF schema');
        doc=candidate;break;
      }catch(e){lastError=e;}
    }
    if(!doc)throw lastError||new Error('ETF snapshot unavailable');
    window._etfHoldings=doc;window._etfLoadError=false;
  }catch(e){ if(!window._etfHoldings)window._etfHoldings=null;window._etfLoadError=true; }
  finally{ clearTimeout(timer);_cbEtfLoading = false; }
  cbRerender();
}

function cbIsEtf(i){
  if (!i || i.grp!=='주식') return false;
  const market = String(i.market || i.marketType || i.type || '').toUpperCase();
  if (market === 'ETF' || market.endsWith(' ETF')) return true;
  const code = cbStrip(i.tkr);
  if(window._etfHoldings?.etfs?.[code])return true;
  const db = window._krStocksDB;
  const meta = db && db.byCode && typeof db.byCode.get==='function' ? db.byCode.get(code) : null;
  if (meta && String(meta.market || '').toUpperCase()==='ETF') return true;
  // 구성종목 수집이 실패한 단일종목 레버리지 ETF는 위 어느 경로에도 걸리지 않는다
  // (market 정규화 allow-list 에 'ETF' 가 없고, _etfHoldings.etfs 에도 없다).
  // 상품명만으로 기초자산·배수가 확정되는 상품은 그 해석 성공을 ETF 근거로 쓴다 —
  // 이게 없으면 룩스루와 레버리지·인버스 노출도가 둘 다 이 종목을 통째로 놓친다.
  // cbSyntheticEtfHoldings 는 cbIsEtf 를 부르지 않으므로 순환 호출이 아니다.
  if (typeof cbSyntheticEtfHoldings==='function' && cbSyntheticEtfHoldings(i)) return true;
  return typeof _gicsSector==='function' && /ETF$/.test(_gicsSector(i)||'');
}

// 단일 기초자산 레버리지 ETF는 일반 구성종목 목록 대신 기초자산·노출배수를 해석한다.
// 회사 집중도는 직접 보유한 개별 회사와의 교집합만 표시하므로 ETHU 같은 가상화폐
// 파생 ETF는 회사 행으로 나오지 않고, 이미 해석된 상품이므로 미조회 각주에도 표시하지 않는다.
//
// 이것은 QLD 처럼 '레버리지 배수로 스왑 바스켓을 추론'하는 것과 다르다 — 단일 종목 ETF는
// 기초자산이 상품명에 하나로 명시돼 있어 추론이 아니라 정의다. 그래서 지수형 상품에는
// 절대 적용하지 않도록, 단일 종목 상품만 내는 발행사와 기초자산 토큰을 함께 요구한다.
const CB_SINGLE_STOCK_LEV_ISSUER = /(T-?REX|DEFIANCE|GRANITESHARES|TRADR|LEVERAGE\s*SHARES|YIELDMAX)/;
// 아래 심볼은 지수·섹터 추종이라 '단일 회사'로 해석하면 안 된다.
const CB_NOT_SINGLE_STOCK = new Set([
  'QQQ','SPY','IWM','DIA','SOXX','SMH','XLK','XLF','XLE','TLT','IEF','EEM','EFA','VOO','VTI',
  'NDX','SPX','RUT','DJIA','KOSPI','KOSDAQ','GLD','SLV','USO','ARKK','BITO',
]);
function cbSyntheticEtfHoldings(i){
  const ticker = cbStrip(i && i.tkr);
  const name = String(i && i.name || '').toUpperCase();
  if (ticker==='ETHU' || (/(2X|ULTRA)/.test(name) && /(ETHER|ETHEREUM|이더리움)/.test(name))){
    return [{ t:'ETH', n:'이더리움', w:200 }];
  }
  // 예: 'T-REX 2X Long BMNR Daily Target' → BMNR 에 200% 노출.
  // 인버스(SHORT)는 음수 노출이라 룩스루 합산 규칙과 맞지 않으므로 해석하지 않는다
  // — 그쪽은 리스크 진단의 '레버리지·인버스 노출도' 카드가 이미 담당한다.
  if (CB_SINGLE_STOCK_LEV_ISSUER.test(name)){
    const m = name.match(/(\d(?:\.\d)?)\s*X\s+LONG\s+([A-Z]{1,5})\b/);
    const under = m && cbStrip(m[2]);
    if (under && !CB_NOT_SINGLE_STOCK.has(under)){
      const mult = Number(m[1]);
      if (Number.isFinite(mult) && mult > 0 && mult <= 5) return [{ t:under, n:under, w:mult*100 }];
    }
  }
  return null;
}

// 레버리지·인버스 노출은 ETF 평가액 자체를 투자자산과 비교한다.
// 국내 상품명 규칙과 해외 대표 티커/영문 상품명 규칙을 함께 사용해 특정 ETF에 한정하지 않는다.
// 상품명에 배수가 드러나지 않는 대표 티커의 노출 배수.
const CB_LEV_MULT = {
  TQQQ:3, UPRO:3, SPXU:3, SQQQ:3, SOXL:3, SOXS:3, LABU:3, LABD:3, TECL:3, TECS:3,
  TNA:3, TZA:3, UDOW:3, SDOW:3, FNGU:3, NAIL:3, WANT:3,
  QLD:2, SSO:2, SDS:2, QID:2, USD:2, BITU:2, ETHU:2,
  SH:1, PSQ:1, DOG:1, RWM:1,
};
function cbLeveragedInverseMeta(i){
  if (!cbIsEtf(i)) return null;
  const ticker = cbStrip(i && i.tkr);
  const name = String(i && i.name || '').toUpperCase();
  const inverseTickers = new Set([
    'SH','PSQ','DOG','RWM','SQQQ','QID','SPXU','SDS','SOXS','LABD','TECS','TZA','SDOW',
  ]);
  const leveragedTickers = new Set([
    'QLD','TQQQ','UPRO','SSO','SOXL','LABU','TECL','TNA','UDOW','FNGU','NAIL','WANT',
    'USD','BITU','ETHU',
  ]);
  const inverse = inverseTickers.has(ticker)
    || /인버스|곱버스|INVERSE|ULTRASHORT|SHORT|BEAR/.test(name);
  const leveraged = leveragedTickers.has(ticker)
    || /레버리지|LEVERAG|ULTRAPRO|(?:^|[\s(])ULTRA(?:[\s)]|$)|(?:^|[\s(+-])[23](?:\.\d+)?\s*(?:X|배)(?:[\s)]|$)|BULL\s*[23](?:\.\d+)?X/.test(name);
  if (!inverse && !leveraged) return null;
  // 노출 배수 — 변동성 가중에 쓴다. 상품명에 적힌 배수를 우선하고, 없으면 알려진 티커 표를 본다.
  // 그래도 모르면 레버리지는 2배, 단순 인버스는 1배로 본다(가장 흔한 형태).
  // 변동 '폭'만 필요하므로 방향(인버스의 음수)은 쓰지 않는다.
  const named = name.match(/(?:^|[\s(+-])([23](?:\.\d+)?)\s*(?:X|배)(?:[\s)]|$)/);
  const mult = named ? Number(named[1])
    : (CB_LEV_MULT[ticker] || (leveraged ? 2 : 1));
  return { kind: inverse ? '인버스' : '레버리지', ticker, mult };
}

// ETF 간 중복도 — 같은 소유주가 가진 서로 다른 ETF 가 같은 회사를 동시에 담고 있는 정도.
//
// cbLookThrough 는 '직접 보유한 회사와 겹치는 부분'만 센다(그 규칙은 그대로 둔다).
// 그래서 NVDA 를 직접 안 들고 두 ETF 로만 담고 있으면 중복도가 0 으로 보인다.
// 테마가 몰린 포트폴리오에서 실제 편중이 통째로 과소평가되므로 별도 지표로 따로 낸다.
//
// 소유주 경계는 룩스루와 같다 — 서로 다른 소유주의 ETF 를 한 종목으로 합치지 않는다.
function cbEtfCrossOverlap(ownerFilter){
  const doc = cbEtfDoc();
  const rows = cbAllRows().filter(r=>!ownerFilter || r.i.owner===ownerFilter);
  const nw = rows.reduce((s,r)=>s+r.val,0) || 1;
  // key = 소유주::티커 → { val, funds:Set, name }
  const byOwnerTicker = new Map();
  let etfCount = 0; const unknown = [];
  rows.forEach(r=>{
    if (!cbIsEtf(r.i)) return;
    etfCount++;
    const ent = doc && doc.etfs ? doc.etfs[cbStrip(r.i.tkr)] : null;
    const collected = typeof etfStockRows==='function' ? etfStockRows(ent) : (ent && Array.isArray(ent.holdings)) ? ent.holdings : null;
    const holdings = (collected && collected.length) ? collected : cbSyntheticEtfHoldings(r.i);
    // 구성종목을 못 받았거나 잠정인 ETF 는 이름만 남기고 합산에서 뺀다 — 확인된 자료만 센다.
    if (!holdings || !holdings.length){ if (unknown.indexOf(r.title)<0) unknown.push(r.title); return; }
    if (ent && typeof etfQuality==='function' && !etfQuality(ent).reliable && unknown.indexOf(r.title)<0) unknown.push(r.title);
    holdings.forEach(h=>{
      const t = cbStrip(h.t); if(!t) return;
      const w = Number(h.w)||0; if(!Number.isFinite(w)||w<=0) return;
      const key = String(r.i.owner||'') + '::' + t;
      const cur = byOwnerTicker.get(key) || { val:0, funds:new Set(), name:h.n||t, tkr:t };
      cur.val += r.val * w / 100;
      cur.funds.add(r.title);
      byOwnerTicker.set(key, cur);
    });
  });
  // 두 개 이상의 ETF 에 동시에 들어 있는 종목만 '중복'이다.
  const shared = [...byOwnerTicker.values()].filter(x=>x.funds.size>=2).sort((a,b)=>b.val-a.val);
  const val = shared.reduce((s,x)=>s+x.val,0);
  return {
    pct: val/nw*100, val, etfCount, count: shared.length,
    top: shared[0] ? { name:shared[0].name, tkr:shared[0].tkr, funds:shared[0].funds.size, pct:shared[0].val/nw*100 } : null,
    unknown, provisional: etfCount>0 && (!doc || unknown.length>0),
  };
}

// 직접 보유 중인 개별 주식(ETF 제외)을 정규화 티커로 찾아보는 표.
// ownerFilter 가 없거나 '전체' 면 가구 전체, 아니면 그 소유주 것만 센다.
//
// cbLookThrough 와 etfExposure 는 이 표로 대체하지 않는다 — 둘은 '소유주별 누적 금액'이
// 필요해 모양이 다르고, 기존 테스트가 그 동작을 고정하고 있다. 이 함수는 ETF 탐색의
// '직접 보유만 보기' 필터와 '직접 보유 겹침' 카드가 **함께 쓰는 하나의 출처**다.
function cbDirectStockMap(ownerFilter){
  const scope = (!ownerFilter || ownerFilter==='전체') ? null : ownerFilter;
  const map = new Map();
  cbAllRows().forEach(r=>{
    if (scope && r.i.owner!==scope) return;
    if (r.i.grp!=='주식' || cbIsEtf(r.i)) return;     // 개별 주식만. ETF 는 겹침의 대상이 아니라 경로다
    const t = cbStrip(r.i.tkr); if(!t) return;
    const cur = map.get(t) || { tkr:t, title:r.title, val:0 };
    cur.val += r.val;
    map.set(t, cur);
  });
  return map;
}

function cbLookThrough(ownerFilter){
  const doc = cbEtfDoc();
  const rows = cbAllRows().filter(r=>!ownerFilter || r.i.owner===ownerFilter);
  const nw = rows.reduce((s,r)=>s+r.val,0) || 1;
  // 직접 보유한 개별 종목(주식만, ETF 제외).
  // 화면 표시는 티커별로 합산하되, ETF 간접 보유는 반드시 같은 소유주의 직접 종목에만 더한다.
  const direct = new Map();
  const directByOwner = new Map();
  rows.forEach(r=>{
    if (r.i.grp!=='주식' || cbIsEtf(r.i)) return;
    const s = cbStrip(r.i.tkr); if(!s) return;
    const ownerKey = String(r.i.owner||'') + '::' + s;
    const od = directByOwner.get(ownerKey) || { val:0 };
    od.val += r.val; directByOwner.set(ownerKey, od);
    const d = direct.get(s) || { tkr:s, title:r.title, val:0, via:0, etfs:[], owners:new Set() };
    d.val += r.val;
    d.owners.add(r.i.owner||'미지정');
    direct.set(s, d);
  });
  let etfCount = 0; const etfMiss = [], etfUncertain=[];
  rows.forEach(r=>{
    if (!cbIsEtf(r.i)) return;
    etfCount++;
    const strip = cbStrip(r.i.tkr);
    const ent = doc && doc.etfs ? doc.etfs[strip] : null;
    const collected = typeof etfStockRows==='function' ? etfStockRows(ent) : (ent && Array.isArray(ent.holdings)) ? ent.holdings : null;
    if(ent&&typeof etfQuality==='function'&&!etfQuality(ent).reliable&&!etfUncertain.includes(r.title))etfUncertain.push(r.title);
    const holdings = (collected && collected.length) ? collected : cbSyntheticEtfHoldings(r.i);
    // 수집 데이터가 없는 ETF는 간접 보유분 없이 넘어가고 각주에 이름만 남긴다
    if (!holdings || !holdings.length){
      if (doc && etfMiss.indexOf(r.title)<0) etfMiss.push(r.title);
      return;
    }
    holdings.forEach(h=>{
      const ticker = cbStrip(h.t);
      const ownerKey = String(r.i.owner||'') + '::' + ticker;
      if (!directByOwner.has(ownerKey)) return; // 같은 소유주의 직접 보유가 없으면 계산 제외
      const d = direct.get(ticker);
      if (!d) return;
      const w = Number(h.w)||0;if(!Number.isFinite(w))return;
      const add = r.val * w / 100;
      if (add<=0) return;
      d.via += add;
      d.etfs.push({ owner:r.i.owner||'', etf:r.title, w: w, val:add });
    });
  });
  const list = Array.from(direct.values())
    .map(d=>({ ...d, tot:d.val+d.via, pct:(d.val+d.via)/nw*100, dPct:d.val/nw*100, vPct:d.via/nw*100 }))
    .sort((a,b)=>b.tot-a.tot);
  return { list, nw, etfCount, etfMiss, etfUncertain, loaded: !!doc };
}

// 리스크 규칙 진단 (시안 로직 이식)
function cbRisk(ownerFilter){
  const rows = cbAllRows().filter(r=>!ownerFilter || r.i.owner===ownerFilter);
  const nw = rows.reduce((s,r)=>s+r.val,0) || 1;
  const byCls = {}; rows.forEach(r=>{ byCls[r.cls]=(byCls[r.cls]||0)+r.val; });
  const secs0 = cbSectors(false, ownerFilter).list;
  const pctOf = v => v/nw*100;
  // 단일 종목 집중도 역시 개별 회사만 대상으로 하며 ETF 자체·가상화폐·금은 제외한다.
  // ETF 간접 보유분은 cbLookThrough에서 같은 소유주의 직접 보유 회사와 겹치는 부분만 합산된다.
  const look=cbLookThrough(ownerFilter),top = look.list[0];
  const provisional=look.etfCount>0&&(!look.loaded||look.etfMiss.length>0||(look.etfUncertain||[]).length>0);
  const topPct = top ? top.pct : 0;
  const cryptoPct = pctOf(byCls.crypto||0), cashPct = pctOf(byCls.cash||0);
  const fxPct = pctOf(rows.filter(r=>r.i.cur && r.i.cur!=='KRW').reduce((s,r)=>s+r.val,0));
  // 환노출 카드의 통화 구성 막대용 — 같은 분모(nw)·같은 판정(cur!=='KRW')을 통화별로 나눈 것뿐이다.
  const fxMixMap = {};
  rows.forEach(r=>{ const c=String(r.i.cur||'KRW').toUpperCase(); fxMixMap[c]=(fxMixMap[c]||0)+r.val; });
  const fxMix = Object.entries(fxMixMap).map(([cur,val])=>({cur,pct:pctOf(val)})).filter(x=>x.pct>0);
  const leveragedInverse = rows
    .map(r=>({ r, meta:cbLeveragedInverseMeta(r.i) }))
    .filter(x=>x.meta)
    .sort((a,b)=>b.r.val-a.r.val);
  const leveragedInverseVal = leveragedInverse.reduce((s,x)=>s+x.r.val,0);
  const leveragedInversePct = pctOf(leveragedInverseVal);
  const leveragedInverseTop = leveragedInverse[0] || null;
  // 자산군 상수만 쓰면 QLD(2배 QQQ)도 일반 미국 ETF와 똑같이 22% 로 잡혀 위험이 과소평가된다.
  // cbLeveragedInverseMeta 가 이미 배수를 알고 있으므로 그만큼 기여분을 키운다.
  const vol = rows.reduce((s,r)=>{
    const lev = cbLeveragedInverseMeta(r.i);
    return s + (r.val/nw)*(CB_VOL[r.cls]||0)*(lev ? lev.mult : 1);
  },0)*100;
  const secs = secs0;
  const topSec = secs[0] || {label:'—', pct:0};
  const clsCount = Object.keys(byCls).length;
  // 테마별 CSS 토큰을 실제 hex로 해석 — 라이트/다크/네이비 모두에서 가시성 확보 (+'26' 알파 결합 가능)
  const upC=(typeof cssVar==='function'?cssVar('--up','#178a52'):'#178a52'),
        wnC=(typeof cssVar==='function'?cssVar('--warn','#d97706'):'#d97706'),
        dnC=(typeof cssVar==='function'?cssVar('--dn','#cf3d5c'):'#cf3d5c');
  const mk=(title,val,valFmt,thWarn,thBad,msgs,invert)=>{
    let lvl=0;
    if(invert){ if(val<thBad) lvl=2; else if(val<thWarn) lvl=1; }
    else { if(val>thBad) lvl=2; else if(val>thWarn) lvl=1; }
    const color=[upC,wnC,dnC][lvl];
    const fillRaw = invert ? Math.min(100, val/(thWarn*2)*100) : val;
    return { title, valFmt, status:['양호','주의','경고'][lvl], color,
      // 0% 항목에 최소 너비를 강제로 칠하지 않는다. 소유주별 실제 비중과 막대 길이를 일치시킨다.
      fill: Math.max(0, Math.min(100, Math.round(fillRaw))),
      // 게이지는 판정에 쓴 같은 기준값을 그린다(새 기준을 만들지 않는다). 눈금 끝은 막대 길이와 같은 척도.
      meter: { value:val, warnAt:thWarn, badAt:thBad, invert:!!invert, max: invert ? thWarn*2 : 100 },
      msg: msgs[lvl], lvl };
  };
  const topName = top ? top.title : '—';
  const cards = [
    mk('단일 종목 집중도', topPct, topPct.toFixed(1)+'%', 20, 30,
      ['최대 종목 비중 20% 이하로 분산이 잘 되어 있습니다.','최대 종목 '+topName+' 비중이 20%를 넘습니다. 부분 익절을 고려하세요.','단일 종목 의존도가 30%를 초과합니다. 급락 시 타격이 큽니다.']),
    mk('가상화폐 비중', cryptoPct, cryptoPct.toFixed(1)+'%', 20, 35,
      ['가상화폐 비중이 적정합니다.','가상화폐가 20%를 넘습니다. 일반 권고(5–15%)보다 높습니다.','가상화폐가 35%를 초과해 변동성을 지배합니다.']),
    mk('섹터 집중도', topSec.pct, Math.round(topSec.pct)+'%', 35, 50,
      ['주식 섹터 분산이 양호합니다.','최대 섹터 '+cbSectorName(topSec.label)+' 비중이 35%를 넘습니다.',cbSectorName(topSec.label)+' 편중이 50%를 초과합니다. 섹터 분산이 시급합니다.']),
    mk('추정 연 변동성', vol, vol.toFixed(1)+'%', 22, 32,
      ['전체 변동성이 균형 잡힌 범위입니다.','변동성이 다소 높습니다. 안전자산 확대를 검토하세요.','변동성이 매우 높습니다. 하락장 손실 폭이 클 수 있습니다.']),
    mk('현금 완충 비중', cashPct, cashPct.toFixed(1)+'%', 5, 3,
      ['비상 대응 현금이 충분합니다.','현금이 5% 미만입니다. 조정장 매수 여력이 제한적입니다.','현금 3% 미만 — 유동성 리스크가 있습니다.'], true),
    mk('환노출 (원화 기준)', fxPct, fxPct.toFixed(1)+'%', 60, 80,
      ['외화 노출이 적정 범위입니다.','자산의 60% 이상이 외화입니다. 환율 하락 리스크에 유의하세요.','외화 편중이 심합니다. 환헤지나 원화 자산 확대를 검토하세요.']),
    mk('자산군 분산', clsCount, clsCount+'개', 3, 2,
      [clsCount+'개 자산군에 분산되어 있습니다.','자산군이 3개 이하입니다. 분산 폭을 넓혀보세요.','자산군 다양성이 부족합니다.'], true),
    mk('레버리지·인버스 노출도', leveragedInversePct, leveragedInversePct.toFixed(1)+'%', 5, 10,
      leveragedInverseTop
        ? [
            leveragedInverse.length+'개 상품을 보유 중이며 최대 기여 상품은 '+leveragedInverseTop.r.title+'입니다.',
            '투자자산의 5%를 넘습니다. 최대 기여 상품 '+leveragedInverseTop.r.title+'의 변동성에 유의하세요.',
            '투자자산의 10%를 초과합니다. 최대 기여 상품 '+leveragedInverseTop.r.title+'의 비중 축소를 검토하세요.',
          ]
        : [
            '보유 중인 레버리지·인버스 상품이 없습니다.',
            '레버리지·인버스 상품 비중을 점검하세요.',
            '레버리지·인버스 상품 비중 축소를 검토하세요.',
          ]),
  ];
  // 항목 이름 말풍선 — 예전 점수 카드 아래 세 줄(변동성·환노출·현금)이 하던 설명을 그 항목 이름에 붙인다(2026-12-02 재설계에서 세 줄은 목록과 같은 숫자라 없앴다).
  const tipOf={'추정 연 변동성':'자산군별 역사적 변동성을 보유 비중으로 가중평균한 1년 추정치입니다(레버리지·인버스는 배수만큼). 종목별 실제 변동성·상관관계는 반영하지 않습니다.',
    '환노출 (원화 기준)':'원화가 아닌 통화(USD·JPY·AUD)로 표시된 자산의 비중. 환율 변동에 노출됩니다.'};
  cards.forEach(c=>{ if(tipOf[c.title]) c.tip=tipOf[c.title]; });
  const fxCard=cards.find(c=>c.title.startsWith('환노출'));
  if(fxCard) fxCard.fxMix=fxMix;
  cards[cards.length-1].tip = '레버리지·인버스 ETF의 현재 평가액 합계를 선택한 소유주의 투자자산으로 나눈 비중입니다. 5% 초과는 주의, 10% 초과는 경고로 표시합니다.';
  const company=cards.find(c=>c.title.includes('단일 종목'));
  if(provisional&&company){company.msg='일부 ETF 구성비가 미확인·지연 상태입니다. 확인된 직접·간접 노출만 반영한 잠정 수치입니다.';if(company.lvl===0)company.status='확인 필요';}
  const score = Math.max(0, Math.min(100, 100 - cards.reduce((s,c)=>s+c.lvl*10,0)));
  return { score, provisional, grade: provisional?'자료 확인 필요':score>=75?'안정적':score>=50?'주의 필요':'고위험',
    color: score>=75?upC:score>=50?wnC:dnC,
    warns: cards.filter(c=>c.lvl>0).length,
    vol, cryptoPct, fxPct, cashPct, leveragedInversePct,
    leveragedInverseCount: leveragedInverse.length,
    leveragedInverseTop: leveragedInverseTop ? leveragedInverseTop.r.title : '',
    cards };
}

// 리스크 보조 진단 8종 — 기존 0~100점 감점 규칙과 분리해 중복 감점을 피한다.
// 각 지표는 현재 선택한 소유주 범위를 그대로 따르며, 전체 모드에서는 가구 합산 기준이다.
function cbRiskInsights(ownerFilter, baseRisk){
  const rows = cbAllRows().filter(r=>!ownerFilter || r.i.owner===ownerFilter);
  const nw = rows.reduce((s,r)=>s+r.val,0) || 1;
  const up='var(--up)', warn='var(--warn)', down='var(--dn)';
  const toneHigh=(value,warnAt,badAt)=>value>badAt?down:value>warnAt?warn:up;
  const toneLow=(value,warnAt,badAt)=>value<badAt?down:value<warnAt?warn:up;

  // 직접 보유 회사와 ETF 편입 종목이 겹쳐 생긴 간접 보유분의 투자자산 대비 비중.
  const look=cbLookThrough(ownerFilter);
  // ETF 끼리 같은 회사를 담고 있는 정도 — 위 지표가 못 보는 부분을 따로 낸다.
  const crossOverlap=cbEtfCrossOverlap(ownerFilter);
  // 최다 중복 종목명은 ETF 구성종목 자료에서 온 외부 문자열이다. 카드 렌더러가 detail 을
  // cbEsc 로 감싸 출력하므로 여기서는 지역 변수로만 받아 둔다(이중 이스케이프 방지).
  const crossTopLabel=crossOverlap.top?String(crossOverlap.top.name||crossOverlap.top.tkr||''):'';
  const overlapVal=look.list.reduce((s,x)=>s+(Number(x.via)||0),0);
  const overlapPct=overlapVal/nw*100;
  const overlapUnknown=look.etfCount>0 && (!look.loaded || (look.etfMiss||[]).length>0 || (look.etfUncertain||[]).length>0);
  const overlapPending=overlapUnknown && window._etfHoldings===undefined;

  // HHI 역수: 동일 소유주·종목의 여러 계좌를 합친 뒤 실제 비중으로 환산한다.
  const merged=cbMergeRows(rows);
  const hhi=merged.reduce((s,x)=>s+Math.pow((Number(x.val)||0)/nw,2),0);
  const effectiveCount=hhi>0?1/hhi:0;

  // 환율이 일괄 10% 하락한다고 가정한 단순 민감도(가격 변동·환헤지 효과는 제외).
  const fxPct=Number(baseRisk?.fxPct)||0;
  const fxShockPct=fxPct*0.10;
  const fxShockVal=nw*fxShockPct/100;

  // 상장통화와 상품명으로 투자 지역을 추정한다. 광역·글로벌 ETF는 별도 지역으로 남긴다.
  const countryOf=r=>{
    if(r.i.grp!=='주식') return null;
    const text=`${r.i.name||''} ${r.i.tkr||''}`.toUpperCase();
    if(/미국|NASDAQ|S&P|DOW\s*JONES|RUSSELL/.test(text)) return '미국';
    if(/일본|NIKKEI|TOPIX/.test(text)) return '일본';
    if(/중국|CHINA|CSI\s*\d|HANG\s*SENG/.test(text)) return '중국';
    if(/유럽|EUROPE|EURO\s*STOXX|STOXX\s*EUROPE/.test(text)) return '유럽';
    if(/글로벌|GLOBAL|WORLD|ACWI/.test(text)) return '글로벌';
    if(r.cls==='us'||r.i.cur==='USD') return '미국';
    if(r.cls==='jp'||r.i.cur==='JPY') return '일본';
    return '한국';
  };
  const countries={};
  rows.forEach(r=>{
    const country=countryOf(r);
    if(country) countries[country]=(countries[country]||0)+r.val;
  });
  const topCountry=Object.entries(countries).sort((a,b)=>b[1]-a[1])[0]||['주식 없음',0];
  const topCountryPct=topCountry[1]/nw*100;

  const sectors=cbSectors(false,ownerFilter).list;
  const topTwoSectors=sectors.slice(0,2);
  const topTwoSectorPct=topTwoSectors.reduce((s,x)=>s+x.pct,0);
  const topTwoSectorNames=topTwoSectors.map(x=>cbSectorName(x.label)).join(' + ')||'섹터 없음';

  // 같은 티커라도 소유주가 다르면 별도 배당원으로 유지한다.
  const dividendMap=new Map();
  rows.forEach(r=>{
    const amount=cbDivIncomeKRW(r.i);
    if(!(amount>0)) return;
    const key=`${r.i.owner||''}::${cbStrip(r.i.tkr)||r.title}`;
    dividendMap.set(key,(dividendMap.get(key)||0)+amount);
  });
  const dividendSources=Array.from(dividendMap.values()).sort((a,b)=>b-a);
  const dividendAnnual=dividendSources.reduce((s,x)=>s+x,0);
  const dividendTop3=dividendSources.slice(0,3).reduce((s,x)=>s+x,0);
  const dividendTop3Pct=dividendAnnual>0?dividendTop3/dividendAnnual*100:0;

  // 취득가를 아는 투자자산만 사용해 현재 평가손실에서 원금까지 필요한 반등률을 계산한다.
  const recoveryRows=rows.filter(r=>r.i.grp!=='현금'&&!r.i.costUnknown&&r.cost>0);
  const recoveryValue=recoveryRows.reduce((s,r)=>s+r.val,0);
  const recoveryCost=recoveryRows.reduce((s,r)=>s+r.cost,0);
  const recoveryPct=recoveryCost>recoveryValue&&recoveryValue>0
    ? (recoveryCost-recoveryValue)/recoveryValue*100 : 0;

  return [
    {
      id:'etf-overlap', title:'ETF 중복 노출률', value:overlapUnknown?'—':overlapPct.toFixed(1)+'%',
      detail:overlapUnknown?(overlapPending?'구성종목 확인 중…':'구성종목을 받지 못함 · 확인 필요'):(overlapPct>0?`간접 중복 ${cbDisp(overlapVal)}`:'직접·간접 중복 없음'),
      tone:overlapUnknown?(overlapPending?'var(--lab)':warn):toneHigh(overlapPct,5,15),
      meter:overlapUnknown?null:{value:overlapPct,warnAt:5,badAt:15,max:30},
      tip:'직접 보유한 회사가 ETF 안에도 있어 더해진 간접 보유분 ÷ 투자자산입니다. ETF끼리 겹치는 몫은 ETF 간 중복도에서 봅니다.',
    },
    {
      // 위 카드가 못 보는 부분 — 직접 보유가 없어도 여러 ETF 가 같은 회사를 담고 있으면 편중이다.
      id:'etf-cross-overlap', title:'ETF 간 중복도',
      value:crossOverlap.etfCount===0?'ETF 없음':(crossOverlap.provisional&&crossOverlap.count===0?'—':crossOverlap.pct.toFixed(1)+'%'),
      detail:crossOverlap.etfCount===0?'보유 ETF가 없습니다'
        :crossOverlap.count===0?(crossOverlap.provisional?'구성종목 확인 전 · 판정 보류':'겹치는 종목 없음')
        :`${crossOverlap.count}종목 겹침${crossOverlap.top?` · 최다 ${crossTopLabel} ${crossOverlap.top.funds}개 펀드`:''}${crossOverlap.provisional?' · 일부 미확인':''}`,
      tone:crossOverlap.etfCount===0?up
        :crossOverlap.provisional&&crossOverlap.count===0?'var(--lab)'
        :toneHigh(crossOverlap.pct,15,30),
      meter:crossOverlap.etfCount===0||(crossOverlap.provisional&&crossOverlap.count===0)?null:{value:crossOverlap.pct,warnAt:15,badAt:30,max:60},
      tip:'같은 소유주의 서로 다른 ETF 가 함께 담은 회사의 간접 보유분 ÷ 투자자산입니다(직접 보유와 상관없이). 구성종목을 못 받은 ETF 는 빼고 그 사실을 표시합니다.',
    },
    {
      id:'effective-holdings', title:'실효 종목 수', value:effectiveCount.toFixed(1)+'개',
      detail:`실제 ${merged.length}종목 · HHI 역수`,
      tone:toneLow(effectiveCount,10,6),
      meter:merged.length?{value:effectiveCount,warnAt:10,badAt:6,invert:true,max:20}:null,
      tip:'각 종목 비중 제곱합(HHI)의 역수입니다. 종목 수가 많아도 일부에 쏠리면 실효 종목 수는 작아집니다.',
    },
    {
      id:'fx-shock', title:'환율 -10% 충격', value:'−'+fxShockPct.toFixed(1)+'%',
      detail:fxShockVal>0?`예상 감소 ${cbDisp(fxShockVal)}`:'외화 자산 없음',
      tone:toneHigh(fxShockPct,5,8),
      meter:{value:fxShockPct,warnAt:5,badAt:8,max:12},
      tip:'외화 표시 자산의 환율만 10% 하락하고 자산 가격은 그대로라고 가정한 단순 민감도입니다.',
    },
    {
      id:'country-concentration', title:'국가별 최대 집중도',
      value:topCountry[1]>0?`${topCountry[0]} ${topCountryPct.toFixed(1)}%`:'주식 없음',
      detail:'상장통화·상품명 기준 추정',
      tone:toneHigh(topCountryPct,45,65),
      meter:topCountry[1]>0?{value:topCountryPct,warnAt:45,badAt:65,max:100}:null,
      tip:'주식과 ETF의 상장통화 및 상품명으로 투자 지역을 추정한 뒤 전체 투자자산 대비 최대 지역 비중을 표시합니다.',
    },
    {
      id:'top2-sectors', title:'상위 2개 섹터 집중도', value:topTwoSectorPct.toFixed(1)+'%',
      detail:topTwoSectorNames,
      tone:toneHigh(topTwoSectorPct,50,70),
      meter:sectors.length?{value:topTwoSectorPct,warnAt:50,badAt:70,max:100}:null,
      tip:'가장 큰 두 주식 섹터의 비중을 합산합니다. 비중 분모에는 현금·금·가상화폐를 포함한 전체 투자자산을 사용합니다.',
    },
    {
      id:'dividend-dependency', title:'배당원 TOP3 의존도',
      value:dividendAnnual>0?dividendTop3Pct.toFixed(1)+'%':'배당 없음',
      detail:dividendAnnual>0?`연 배당 ${cbDisp(dividendAnnual)}`:'배당 데이터 없음',
      tone:dividendAnnual>0?toneHigh(dividendTop3Pct,45,70):warn,
      meter:dividendAnnual>0?{value:dividendTop3Pct,warnAt:45,badAt:70,max:100}:null,
      tip:'연간 예상 배당수입 중 가장 큰 세 개 배당원이 차지하는 비중입니다. 소유주가 다르면 같은 종목도 별도로 계산합니다.',
    },
    {
      id:'recovery-return', title:'손실 회복 필요 수익률',
      value:recoveryRows.length?recoveryPct.toFixed(1)+'%':'산정 제외',
      detail:recoveryPct>0?'현재 평가손실에서 원금 기준':'평가손실 없음',
      tone:toneHigh(recoveryPct,10,25),
      meter:recoveryRows.length?{value:recoveryPct,warnAt:10,badAt:25,max:50}:null,
      tip:'취득가를 아는 투자자산의 현재 평가액이 매입원가로 회복하려면 필요한 상승률입니다. 취득가 미상 자산과 현금은 제외합니다.',
    },
  ];
}

// 리스크 기준 게이지 — 양호·주의·위험 3구간 띠 위에 현재 값까지 채운 막대.
// 구간 경계는 카드 판정(mk / toneHigh·toneLow)에 쓴 기준값 그대로다. 값이 없으면(판정 보류) 그리지 않는다.
// invert: 값이 '작을수록' 위험한 지표(현금 비중·자산군 수·실효 종목 수). unit: 표시 단위.
// 리스크 카드 게이지(2026-11-23 개편, 사용자 결정) — 회색 한 줄 + 판정 기준 눈금 두 개(숫자) + 지금 값 동그라미(판정색).
// 예전에는 16개 카드 모두 초록·노랑·분홍 구간 바탕 위에 색 막대를 덮어, 화면 전체가 알록달록하고 '어디까지 안전한지'가 오히려 안 보였다.
// 이제 색은 판정 배지와 동그라미에만 쓴다. 기준값은 판정에 쓴 같은 숫자(warnAt·badAt)이고, 방향(낮을수록/높을수록 안전)을 글자로 적는다.
function cbRiskMeterHtml(m, unit, color){
  if(!m||!Number.isFinite(Number(m.value))||!(m.max>0)) return '';
  const u=unit==null?'%':unit;
  const clamp=v=>Math.max(0,Math.min(100,v/m.max*100));
  const fmt=v=>(Math.round(v*10)/10).toLocaleString()+u;
  const v=Number(m.value);
  const desc=m.invert
    ? `현재 ${fmt(v)} · ${fmt(m.warnAt)} 미만 주의 · ${fmt(m.badAt)} 미만 위험`
    : `현재 ${fmt(v)} · ${fmt(m.warnAt)} 초과 주의 · ${fmt(m.badAt)} 초과 위험`;
  // 눈금 글자는 막대 아래. 끝에 붙은 눈금은 글자를 안쪽으로 맞추고, 두 눈금이 가까우면(14% 미만) 글자 하나로 합친다
  // — 따로 적으면 '22%32%' 처럼 겹친다. 정확한 기준은 aria-label·말풍선(desc)에 그대로 있다.
  const lab=(pos,text,kind)=>{
    const edge=pos<8?' is-start':(pos>92?' is-end':'');
    return `<span class="cb-meter-tick-lab ${kind}${edge}" style="left:${pos.toFixed(2)}%">${cbEsc(text)}</span>`;
  };
  const pw=clamp(m.warnAt), pb=clamp(m.badAt);
  const tickLine=(pos,kind)=>`<span class="cb-meter-tick ${kind}" style="left:${pos.toFixed(2)}%"></span>`;
  let ticks=tickLine(pw,'warn')+tickLine(pb,'bad');
  if(Math.abs(pw-pb)<14){
    const mid=Math.max(20,Math.min(80,(pw+pb)/2));
    ticks+=lab(mid,`${fmt(m.warnAt)} · ${fmt(m.badAt)}`,'pair');
  } else {
    ticks+=lab(pw,fmt(m.warnAt),'warn')+lab(pb,fmt(m.badAt),'bad');
  }
  // '낮을수록 안전' 글자는 눈금 글자와 같은 줄에 둔다 — 눈금이 왼쪽에 몰리면 오른쪽 끝, 오른쪽에 몰리면 왼쪽 끝,
  // 양쪽에 걸치면 막대 위 오른쪽(겹침 방지). 예전엔 눈금 아래 따로 한 줄이라 카드 안에서 떠 보였다.
  const dirPos=Math.max(pw,pb)<=58?'is-right':(Math.min(pw,pb)>=42?'is-left':'is-top');
  return `<div class="cb-meter-wrap ${dirPos}"><div class="cb-meter" role="img" aria-label="${cbEsc(desc)}" data-tip="${cbEsc(desc)}">`
    + ticks
    + `<span class="cb-meter-mark" style="left:${clamp(v).toFixed(2)}%;background:${color||'var(--acc)'}"></span></div>`
    + `<span class="cb-meter-dir">${m.invert?'높을수록 안전':'낮을수록 안전'}</span></div>`;
}

// 통화 구성 100% 누적 막대 — 외화(USD·JPY·AUD·기타)를 왼쪽부터 쌓고 원화는 회색으로 끝에 둔다.
// 그래서 외화 부분의 길이가 곧 환노출 비중이고, 판정 기준(주의·경고) 눈금을 그대로 얹을 수 있다.
// 색은 검증한 범주 팔레트(--fx-*), 글자는 텍스트 토큰. 대비가 낮은 색이 있어 비중을 글자로도 적는다.
const CB_FX_ORDER=['USD','JPY','AUD'];
function cbFxMixHtml(mix, meter){
  const list=(mix||[]).filter(x=>x.pct>0);
  if(!list.length) return '';
  const known=CB_FX_ORDER.map(c=>list.find(x=>x.cur===c)).filter(Boolean);
  const other=list.filter(x=>x.cur!=='KRW'&&!CB_FX_ORDER.includes(x.cur));
  const otherPct=other.reduce((s,x)=>s+x.pct,0);
  const krw=list.find(x=>x.cur==='KRW');
  const segs=[...known.map(x=>({key:x.cur.toLowerCase(),label:x.cur,pct:x.pct})),
    ...(otherPct>0?[{key:'other',label:other.map(x=>x.cur).join('·'),pct:otherPct}]:[]),
    ...(krw?[{key:'krw',label:'KRW',pct:krw.pct}]:[])];
  const total=segs.reduce((s,x)=>s+x.pct,0)||1;
  const pct=v=>(Math.round(v*10)/10).toFixed(1)+'%';
  const ticks=meter?[meter.warnAt,meter.badAt].filter(v=>v>0&&v<100):[];
  const desc=segs.map(x=>`${x.label} ${pct(x.pct)}`).join(' · ');
  return `<div class="cb-fx-mix" role="img" aria-label="통화 구성 ${cbEsc(desc)}">`
    + `<div class="cb-fx-bar" data-tip="${cbEsc(desc+(ticks.length?` · 외화 ${ticks.join('%·')}% 초과 시 주의·경고`:''))}">`
    + segs.map(x=>`<span class="cb-fx-seg ${x.key}" style="width:${(x.pct/total*100).toFixed(2)}%"></span>`).join('')
    + ticks.map(t=>`<i class="cb-fx-tick" style="left:${t}%"></i>`).join('')
    + `</div><div class="cb-fx-legend">${segs.map(x=>`<span><i class="cb-fx-seg ${x.key}"></i>${cbEsc(x.label)} ${pct(x.pct)}</span>`).join('')}</div></div>`;
}

// ───────────────────────── SVG 빌더 ─────────────────────────
// 라인 차트 플롯 영역 좌우 패딩 (Y축 라벨 공간) — hover 히트영역 계산에도 사용
const CB_LINE_PAD = { l: 48, r: 12 };
// 성과 비교 선 그래프는 오른쪽 끝에 선 이름표를 달므로 오른쪽 여백을 따로 둔다(투자자산 추이는 CB_LINE_PAD 그대로).
const CB_PERF_PAD = { l: 48, r: 70 };
// Catmull-Rom → cubic bezier: 포인트를 지나는 부드러운 곡선 경로
function cbSmoothPath(pts){
  if (pts.length < 3) return 'M' + pts.map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' L');
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i=0; i<pts.length-1; i++){
    const p0=pts[i-1]||pts[i], p1=pts[i], p2=pts[i+1], p3=pts[i+2]||p2;
    const c1x=p1.x+(p2.x-p0.x)/6, c1y=p1.y+(p2.y-p0.y)/6;
    const c2x=p2.x-(p3.x-p1.x)/6, c2y=p2.y-(p3.y-p1.y)/6;
    d += `C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}
// 날짜 눈금으로 쓸 점 번호 — 점이 많아도(일별 ≈ 250점) 6개 안팎만 고른 간격으로 고른다.
function cbPerfTickIdx(n, count=6){
  if (n<=0) return [];
  if (n<=count) return Array.from({length:n},(_,i)=>i);
  return [...new Set(Array.from({length:count},(_,j)=>Math.round(j*(n-1)/(count-1))))];
}
// 선 끝 이름표 세로 위치 — 가까운 이름표끼리 겹치지 않게 최소 간격(gap)만큼 벌리고, 그림 영역을 넘으면 통째로 올린다.
function cbSpreadLabels(ys, gap, top, bottom){
  const order = ys.map((y,i)=>({y,i})).sort((a,b)=>a.y-b.y);
  for (let k=0;k<order.length;k++) order[k].y = Math.max(order[k].y, k?order[k-1].y+gap:top);
  const over = order.length ? order[order.length-1].y - bottom : 0;
  if (over>0) order.forEach(o=>{ o.y -= over; });
  for (let k=order.length-2;k>=0;k--) order[k].y = Math.min(order[k].y, order[k+1].y-gap);
  const out = Array(ys.length); order.forEach(o=>{ out[o.i]=o.y; }); return out;
}
function cbMultiLineSvg(seriesArr, w, h){
  const valid = seriesArr.filter(s=>s.data.some(v=>v!=null));
  const all = valid.flatMap(s=>s.data).filter(v=>v!=null);
  if (!all.length) return `<div style="height:${h}px;display:flex;align-items:center;justify-content:center;color:var(--dim);font-size:var(--fs-cap)">벤치마크 데이터 로딩 중… (전일 종가 갱신을 눌러주세요)</div>`;
  const mn=Math.min(...all,0), mx=Math.max(...all,0), padV=(mx-mn)*0.08||1;
  // Y축 세분화: nice-step 눈금 + 전 눈금 금액 라벨
  const step = cbNiceStep((mx-mn+padV*2)/6);
  const lo = Math.floor((mn-padV)/step)*step, hi = Math.ceil((mx+padV)/step)*step;
  const padL=CB_PERF_PAD.l, padR=CB_PERF_PAD.r, plotW=w-padL-padR;
  const y=v=>h-8-((v-lo)/(hi-lo))*(h-16);
  let out='';
  for (let v=lo; v<=hi+step*0.01; v+=step){
    const yy=y(v).toFixed(1);
    out+=`<line x1="${padL}" x2="${w-padR}" y1="${yy}" y2="${yy}" style="stroke:var(--grid)" stroke-width="1"></line>`;
    out+=`<text x="${padL-7}" y="${(y(v)+3.4).toFixed(1)}" style="fill:var(--lab)" font-size="12" text-anchor="end">${v>0?'+':''}${Number(v.toFixed(2))}%</text>`;
  }
  if (lo<0 && hi>0) out+=`<line x1="${padL}" x2="${w-padR}" y1="${y(0)}" y2="${y(0)}" style="stroke:var(--bd2)" stroke-width="1.3" stroke-dasharray="4 4"></line>`;
  valid.forEach(s=>{
    const pts=s.data.map((v,i)=>({v,i})).filter(p=>p.v!=null);
    if(pts.length<2) return;
    const dx=plotW/(s.data.length-1);
    const xy=pts.map(p=>({x:padL+p.i*dx, y:y(p.v)}));
    // 일별 점(수십~수백 개)은 곡선 보정을 하면 실제 등락이 뭉개진다 — 점이 많으면 직선으로 잇는다.
    const d=xy.length>40 ? 'M'+xy.map(p=>p.x.toFixed(1)+','+p.y.toFixed(1)).join(' L') : cbSmoothPath(xy);
    s._end = { x:xy[xy.length-1].x, y:xy[xy.length-1].y };
    const dimmed = !!s.dim;
    const op = dimmed ? 0.16 : (s.bold ? 1 : 0.85);
    // 렌더 애니메이션: 실선은 드로잉, 점선(S&P 500)·파선(KOSPI)은 목표 불투명도까지 페이드 인(드로잉이 무늬 간격을 덮어쓰므로)
    // 점선은 둥근 끝 점이라 조금 굵게 그려야 파선만큼 보인다(2026-12-09 A안 — 사람 선이 회색 단계라 지수는 선 모양으로 가른다)
    const anim = !s.dash ? 'class="cb-line-draw" pathLength="1"' : `class="cb-line-fade" style="--o:${op}"`;
    const sw = s.dash==='dot' ? (s.bold?3:2.2) : (s.bold?2.6:1.6);
    out+=`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round" opacity="${op}" ${s.dash==='dot'?'stroke-dasharray="0.1 4.2"':s.dash?'stroke-dasharray="5 5"':''} ${anim}></path>`;
  });
  // 선 끝 이름표 — 범례를 오가며 색을 맞춰 보지 않아도 어느 선이 누구인지 바로 읽힌다.
  const ends = valid.filter(s=>s._end && s.label);
  const ly = cbSpreadLabels(ends.map(s=>s._end.y), 14, 10, h-6);
  ends.forEach((s,k)=>{
    const op = s.dim ? 0.3 : 1;
    // 이름 글자는 글자 색(선 색 아님) — 사람 선이 회색 단계라 옅은 단계 글자는 바탕과 대비가 모자란다(2026-12-09). 어느 선인지는 끝 위치로 읽는다.
    out+=`<text class="cb-perf-end-label" x="${(s._end.x+6).toFixed(1)}" y="${(ly[k]+4).toFixed(1)}" font-size="12" font-weight="700" style="fill:${s.isBench?'var(--lab)':'var(--t2)'}" opacity="${op}">${cbEsc(s.label)}</text>`;
  });
  // 균일 스케일(meet) + width:100%/height:auto 로 종횡비 유지 → 텍스트가 가로로 늘어나지 않는다.
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" style="display:block;width:100%;height:auto">${out}</svg>`;
}

// 홈 '투자자산 · 최근 30일' — 매일 쌓이는 투자자산 일별 기록(finSnapshotInvestment / 소유주별)을 그대로 쓴다. 새 계산 없음.
// 기록이 둘 미만이면 null(카드가 안내 문구를 그린다).
function cbInvestTrend(history, ownerF, today=new Date(), days=30){
  const key=typeof finLocalDateKey==='function'?finLocalDateKey:(d=>d.toISOString().slice(0,10));
  const from=key(new Date(today.getTime()-days*86400000));
  const val=e=>ownerF?(typeof finSnapshotOwnerInvestment==='function'?finSnapshotOwnerInvestment(e,ownerF):null)
    :(typeof finSnapshotInvestment==='function'?finSnapshotInvestment(e):null);
  const pts=(Array.isArray(history)?history:[]).filter(e=>e&&typeof e.date==='string'&&e.date>=from)
    .map(e=>({date:e.date,v:val(e)})).filter(p=>Number.isFinite(p.v)).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
  if(pts.length<2) return null;
  const first=pts[0], last=pts[pts.length-1];
  return {pts,first,last,change:last.v-first.v,pct:first.v>0?(last.v-first.v)/first.v:null};
}
// 홈 '앞으로 2주' — 일정 화면과 같은 판정만 쓴다(적립 cbDcaUpcoming·cbDcaPerOrderKRW, 배당 cbUpcomingDividendSchedule). 새 규칙 없음.
// 매일 적립은 날마다 늘어놓지 않고 규칙마다 한 줄로 접는다(일정 화면 calDailyRules 와 같은 방식, 2026-11-23 사용자 결정).
// 같은 날·같은 사람·같은 종목의 배당(계좌만 다른 줄)은 한 줄로 더한다. rows 는 병합 전 행이다(배당 금액이 계좌 수량 기준이라서).
function cbHomeSoon(rows, asOf, days=14){
  const list=rows||[], daily=new Map(), evs=new Map();
  // 날짜 띠(2026-12-09 '시각화 극한까지') — 아래 목록과 같은 일정을 날마다 더한 금액(들어올 배당 · 나갈 적립, 매일 적립 포함)
  const d0=new Date(asOf.getFullYear(),asOf.getMonth(),asOf.getDate()), dayIn=Array(days).fill(0), dayOut=Array(days).fill(0);
  const dayIdx=dt=>Math.round((new Date(dt.getFullYear(),dt.getMonth(),dt.getDate())-d0)/86400000);
  // 적립 줄도 배당 줄처럼 미국 종목은 티커 — 같은 목록에서 'NVIDIA'(적립)와 'AAPL'(배당)이 섞였다(2026-12-10 전면 검수)
  const dcaRows=list.filter(r=>typeof dcaState==='function'&&dcaState(r.i)==='on').map(r=>({i:r.i,title:r.cls==='us'&&typeof cbStrip==='function'?cbStrip(r.i.tkr):r.title}));
  (typeof cbDcaUpcoming==='function'?cbDcaUpcoming(dcaRows,asOf,days):[]).forEach(d=>d.items.forEach(x=>{
    const amount=cbDcaPerOrderKRW(x.i), owner=x.i.owner||'—', di=dayIdx(d.date);
    if(di>=0&&di<days) dayOut[di]+=amount;
    if((x.i.dcaCycle||'매월')==='매일'){
      const k=owner+'\u001f'+x.title, g=daily.get(k)||{kind:'daily',title:x.title,owner,count:0,amount:0,per:amount};
      g.count++; g.amount+=amount; daily.set(k,g); return;
    }
    const k=d.key+'\u001fdca\u001f'+owner+'\u001f'+x.title, e=evs.get(k)||{kind:'dca',date:d.date,title:x.title,owner,amount:0,est:false};
    e.amount+=amount; evs.set(k,e);
  }));
  const divList=list.filter(r=>r.i.grp==='주식').map(r=>({i:r.i,d:cbDivOf(r.i),incomeKRW:cbDivIncomeKRW(r.i),tkr:r.i.tkr,cls:r.cls,title:r.title})).filter(x=>x.d&&x.incomeKRW>0);
  (typeof cbUpcomingDividendSchedule==='function'?cbUpcomingDividendSchedule(divList,days,asOf):[]).filter(e=>!e.boundary).forEach(e=>{
    const title=e.us?e.ticker:e.title, k=cbDcaDateKey(e.date)+'\u001fdiv\u001f'+e.owner+'\u001f'+title;
    const g=evs.get(k)||{kind:'div',date:e.date,title,owner:e.owner,amount:0,est:!e.exact};
    g.amount+=e.amount; evs.set(k,g);
    const di=dayIdx(e.date); if(di>=0&&di<days) dayIn[di]+=e.amount;
  });
  return {daily:[...daily.values()],events:[...evs.values()].sort((a,b)=>a.date-b.date||b.amount-a.amount),start:d0,dayIn,dayOut};
}
// 앞으로 2주 날짜 띠 — 칸 = 하루(14칸 격자), 위 점 = 들어올 배당(--div-bar), 아래 점 = 적립 매수(회색), 점 넓이 = 금액(두 줄 같은 눈금).
// 날짜 글자는 오늘·달 첫날만 '월/일', 나머지는 일만. 숫자는 아래 목록에 있으므로 띠는 aria-hidden.
// '월/일'은 칸(1280px 창 21px)보다 넓어 바로 옆 날짜와 붙어 '12/2 3'이 '12/23'으로 읽혔다(2026-12-12) — 그 양옆 날짜 글자는 비운다.
function cbHomeSoonStripHtml(soon){
  const inA=soon.dayIn||[], outA=soon.dayOut||[], n=inA.length;
  const mx=Math.max(0,...inA,...outA); if(!n||!(mx>0)) return '';
  const D=v=>v>0?Math.round(Math.max(7,20*Math.sqrt(v/mx))):0;
  const dts=inA.map((_,k)=>new Date(soon.start.getFullYear(),soon.start.getMonth(),soon.start.getDate()+k));
  const wide=dts.map((dt,k)=>k===0||dt.getDate()===1);
  const lab=k=>wide[k]?`${dts[k].getMonth()+1}/${dts[k].getDate()}`:(wide[k-1]||wide[k+1])?'':String(dts[k].getDate());
  const cols=inA.map((v,k)=>{ const o=outA[k], t=lab(k);
    return `<span class="${k===0?'is-now':''}">${v>0?`<i class="is-in" style="--d:${D(v)}px"></i>`:''}${o>0?`<i class="is-out" style="--d:${D(o)}px"></i>`:''}${t?`<b>${t}</b>`:''}</span>`; }).join('');
  return `<div class="cb-home-soon-strip" style="--n:${n}" aria-hidden="true">${cols}</div>`
    +`<div class="cb-home-soon-key" aria-hidden="true">${inA.some(v=>v>0)?'<span><i class="is-in"></i>배당 들어옴</span>':''}${outA.some(v=>v>0)?'<span><i class="is-out"></i>적립 매수</span>':''}<span>점 넓이 = 금액</span></div>`;
}
const HOME_SOON_MAX=6;
// 한 종류(적립 매수·배당)가 이만큼을 넘으면 한 줄로 묶는다(2026-12-10 소연 '카테고리별 5개가 넘어가면 묶자'). 매일 적립은 둘부터 묶는다(사용자 결정 2026-12-03).
const HOME_SOON_GROUP=5;
let _cdashSoonOpen = {}; // 홈 '앞으로 2주'의 묶은 줄 펼침 — 종류(daily·dca·div)마다, 다른 화면으로 가면 접힌다(cbResetViewState)
function cbDashSoonToggle(kind){
  _cdashSoonOpen[kind]=!_cdashSoonOpen[kind];
  const li=document.querySelector(`#cb-cdash .cb-home-soon-group[data-g="${kind}"]`); if(!li) return;
  li.classList.toggle('is-open',!!_cdashSoonOpen[kind]); li.querySelector('button')?.setAttribute('aria-expanded',String(!!_cdashSoonOpen[kind]));
}
function cbHomeSoonHtml(soon, ownerF){
  const WD='일월화수목금토', md=d=>`${d.getMonth()+1}/${d.getDate()}`;
  const row=(when,sub,e)=>`<li class="cb-home-soon-row"><span class="cb-home-soon-when">${when}</span><span class="cb-home-soon-what"><b>${cbEsc(e.title)}</b><small>${sub}</small></span><em class="cb-num${e.kind==='div'?' is-in':''}">${e.kind==='div'?'+':''}${shortWon(e.amount)}</em></li>`;
  const dRow=g=>row('매일',`${cbEsc(g.owner)} 적립 · 2주 ${g.count}회 · 회당 ${shortWon(g.per)}`,g);
  // 묶은 줄 — 누르면 펼치고, 접힌 채 마우스를 올리면 같은 내역을 설명 상자로.
  const group=(kind,when,title,sub,total,subs)=>`<li class="cb-home-soon-group${_cdashSoonOpen[kind]?' is-open':''}" data-g="${kind}"><button type="button" class="cb-home-soon-row" aria-expanded="${!!_cdashSoonOpen[kind]}" onclick="cbDashSoonToggle('${kind}')"><span class="cb-home-soon-when">${when}</span><span class="cb-home-soon-what"><b>${title}<i class="cb-home-soon-caret" aria-hidden="true">▾</i></b><small>${sub}</small></span><em class="cb-num${kind==='div'?' is-in':''}">${kind==='div'?'+':''}${shortWon(total)}</em></button>`
    +`<ul class="cb-home-soon-subs">${subs.join('')}</ul></li>`;
  const subRow=(title,sub,amount)=>`<li class="cb-home-soon-sub"><span><b title="${cbEsc(title)}">${cbEsc(title)}</b><small>${sub}</small></span><em class="cb-num">${shortWon(amount)}</em></li>`;
  const owners=list=>[...new Set(list.map(x=>x.owner))].sort((a,b)=>cbOwnerRank(a)-cbOwnerRank(b)).map(cbEsc).join('·');
  // 매일 적립이 둘 이상이면 한 줄로 합친다(사용자 결정 2026-12-03).
  const dTot=soon.daily.reduce((s,g)=>s+g.amount,0), dDay=soon.daily.reduce((s,g)=>s+g.per,0);
  const daily=soon.daily.length<2?soon.daily.map(dRow):[group('daily','매일',`매일 적립 ${soon.daily.length}종목`,`하루 약 ${shortWon(dDay)} · 2주 합계`,dTot,
    soon.daily.slice().sort((a,b)=>b.amount-a.amount).map(g=>subRow(g.title,`${cbEsc(g.owner)} · ${g.count}회 · 회당 ${shortWon(g.per)}`,g.amount)))];
  // 날짜와 요일은 한 줄(2026-12-09 소연 '날짜 요일 줄바꿈 없도록') — '12/10 목'. 묶은 줄은 그 종류의 첫 날짜 자리에 선다.
  const KIND={dca:'적립 매수',div:'배당 받음'}, byKind={dca:[],div:[]};
  soon.events.forEach(e=>byKind[e.kind]?.push(e));
  const items=[];
  soon.events.forEach(e=>{
    const same=byKind[e.kind]||[e];
    if(same.length<=HOME_SOON_GROUP){ items.push(row(`${md(e.date)} <small>${WD[e.date.getDay()]}</small>`,`${cbEsc(e.owner)} ${e.kind==='div'?'배당 받음'+(e.est?' (추정)':''):'적립 매수'}`,e)); return; }
    if(same[0]!==e) return;
    const last=same[same.length-1].date, est=e.kind==='div'&&same.some(x=>x.est);
    items.push(group(e.kind,`${md(e.date)} <small>${WD[e.date.getDay()]}</small>`,`${KIND[e.kind]} ${same.length}건`,
      `${owners(same)} · ${md(e.date)}~${md(last)}${est?' · 추정 포함':''}`,same.reduce((s,x)=>s+x.amount,0),
      same.map(x=>subRow(x.title,`${md(x.date)} ${WD[x.date.getDay()]} · ${cbEsc(x.owner)}${x.est?' · 추정':''}`,x.amount))));
  });
  const evs=items.slice(0,HOME_SOON_MAX);
  const more=items.length-evs.length;
  return `<section class="cb-panel cb-home-card cb-home-soon" data-k="soon"><div class="cb-home-card-head"><b>앞으로 2주</b>
      <button type="button" class="cb-home-link" onclick="cbGoCalendar(_cdashOwner)">일정 보기 ›</button></div>
    ${cbHomeSoonStripHtml(soon)}
    ${daily.length||evs.length?`<ul class="cb-home-soon-list">${daily.join('')}${evs.join('')}</ul>`:'<p class="cb-home-empty">2주 안에 예정된 적립·배당이 없습니다.</p>'}
    <p class="cb-home-note">${more>0?`그 밖 ${more}건은 일정에서 · `:''}배당은 세전 추정, 적립은 규칙상 예정일입니다.</p></section>`;
}
// ───────── 프로 대시보드 공통 틀(2026-12-06 사용자 결정 '전 화면에 같은 규칙으로') ─────────
// 규칙: 머리줄 한 줄(소유주 · 기준 시각) → 지표 한 줄(칸을 선으로만 나눈 한 판) → 큰 그래프 → 표. 12칸 격자, 짧은 지표 이름, 설명은 말풍선.
// 계산은 하지 않는다 — 각 화면이 이미 쓰는 값을 칸에 넣을 뿐이다.
// 지표 칸 하나: {label, tip, value, tone, viz, left, right, go, countUp, from, wide}. go 가 있으면 칸 전체가 그 화면으로 가는 버튼이다.
// viz = 숫자 아래 작은 그림 한 줄(cbVizLine·cbVizCols 등, 2026-12-09 '시각화 극한까지'), 없으면 그 칸은 그림 없음.
function cbProKpi(k){
  const tag=k.go?'button':'div';
  const attrs=k.go?` type="button" class="pro-kpi is-go${k.wide?' is-wide':''}" onclick="${k.go}"`:` class="pro-kpi${k.wide?' is-wide':''}"`;
  const lab=k.tip?`<span data-tip="${cbEsc(k.tip)}">${k.label}</span>`:k.label;
  return `<${tag}${attrs}${k.key?` data-k="${k.key}"`:''}><small>${lab}</small>`
    +`<span class="pro-kpi-v"><b class="cb-num"${k.tone?` style="${k.tone}"`:''}${k.countUp?' data-count-up':''}${k.from!=null?` data-count-from="${k.from}"`:''}>${k.value}</b>${k.unit?`<i>${k.unit}</i>`:''}</span>`
    +(k.viz||'')+`<em>${k.left!=null?`<span>${k.left}</span>`:''}${k.right!=null?`<span>${k.right}</span>`:''}</em></${tag}>`;
}
function cbProKpis(cells, cls){ return `<section class="cb-panel pro-kpis${cls?' '+cls:''}" style="--n:${cells.length}">${cells.map(cbProKpi).join('')}</section>`; }
// 칸 머리: 짧은 제목 + 오른쪽(보조 글자·버튼). 제목 설명은 말풍선으로만.
function cbProHead(title, right, tip){ return `<div class="pro-h"><b>${tip?`<span data-tip="${cbEsc(tip)}">${title}</span>`:title}</b>${right?`<div class="pro-h-r">${right}</div>`:''}</div>`; }
// ───── 카드 '읽는 법' — 늘 펼쳐 두던 설명·각주를 카드 제목 옆 단추 뒤로(사용자 결정 2026-12-10 A안) ─────
// cbNoteBtn(key, html) 은 단추와 숨은 <template> 를 함께 돌려준다. 누르면 body 의 창 하나(#cb-note-pop)가
// 단추 아래(휴대폰은 아래에서 올라오는 창)에 그 글을 보여 준다. 상태에 따라 바뀌는 경고(자료 못 받음·잠정 점수 등)는
// 화면에 그대로 두고, 늘 같은 설명만 여기로 옮긴다. key 는 화면 안에서 하나 — 다시 그려도 같은 단추를 찾는다.
function cbNoteBtn(key, html, title){
  // 단추 글자는 늘 '읽는 법'(한 벌), title 은 창 머리(없으면 '읽는 법')
  return `<button type="button" class="cb-note-btn" data-note="${cbEsc(key)}" data-note-title="${cbEsc(title||'읽는 법')}" aria-haspopup="dialog" aria-expanded="false"><span class="cb-note-i" aria-hidden="true">i</span>읽는 법</button><template class="cb-note-body">${html}</template>`;
}
let _cbNoteOpen = null;   // {key, btn}
function cbNoteClose(focusBack){
  const pop = document.getElementById('cb-note-pop'); if (pop) pop.remove();
  const o = _cbNoteOpen; _cbNoteOpen = null;
  if (o && o.btn && o.btn.isConnected){ o.btn.setAttribute('aria-expanded','false'); if (focusBack) o.btn.focus(); }
}
function cbNotePlace(){
  const o = _cbNoteOpen, pop = document.getElementById('cb-note-pop'); if (!o || !pop) return;
  if (!o.btn.isConnected){
    const again = document.querySelector(`.view-section.active .cb-note-btn[data-note="${CSS.escape(o.key)}"]`);
    if (!again){ cbNoteClose(false); return; }
    o.btn = again; again.setAttribute('aria-expanded','true');
  }
  if (window.innerWidth <= 768){ pop.classList.add('is-sheet'); pop.style.left = pop.style.top = ''; return; }
  pop.classList.remove('is-sheet');
  const r = o.btn.getBoundingClientRect(), b = typeof tipBounds === 'function' ? tipBounds(o.btn) : {left:12, right:window.innerWidth-12};
  const w = pop.offsetWidth, h = pop.offsetHeight, gap = 8;
  const left = Math.max(b.left, Math.min(r.left, b.right - w));
  let top = r.bottom + gap;
  if (top + h > window.innerHeight - 12 && r.top - gap - h > 12) top = r.top - gap - h;
  pop.style.left = Math.round(left) + 'px'; pop.style.top = Math.round(Math.max(12, top)) + 'px';
}
function cbNoteOpen(btn){
  const key = btn.dataset.note, same = _cbNoteOpen && _cbNoteOpen.key === key;
  cbNoteClose(false); if (same) return;
  const tpl = btn.nextElementSibling && btn.nextElementSibling.matches('template.cb-note-body') ? btn.nextElementSibling : null; if (!tpl) return;
  const label = btn.dataset.noteTitle || '읽는 법';
  const pop = document.createElement('div');
  pop.id = 'cb-note-pop'; pop.className = 'cb-note-pop'; pop.setAttribute('role','dialog'); pop.setAttribute('aria-label', label);
  pop.innerHTML = `<div class="cb-note-pop-h"><b>${cbEsc(label)}</b><button type="button" class="cb-note-x" aria-label="닫기">✕</button></div><div class="cb-note-pop-b"></div>`;
  pop.querySelector('.cb-note-pop-b').appendChild(tpl.content.cloneNode(true));
  document.body.appendChild(pop);
  _cbNoteOpen = {key, btn}; btn.setAttribute('aria-expanded','true');
  cbNotePlace(); pop.querySelector('.cb-note-x').focus({preventScroll:true});   // 키보드로 열면 닫기 단추에서 시작(Esc·Tab)
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function'){
  document.addEventListener('click', e => {
    const t = e.target;
    const btn = t && t.closest ? t.closest('.cb-note-btn') : null;
    if (btn){ e.preventDefault(); cbNoteOpen(btn); return; }
    if (!_cbNoteOpen) return;
    if (t && t.closest && t.closest('.cb-note-x')){ cbNoteClose(true); return; }
    if (!(t && t.closest && t.closest('#cb-note-pop'))) cbNoteClose(false);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && _cbNoteOpen){ e.stopPropagation(); cbNoteClose(true); } }, true);
  window.addEventListener('resize', () => cbNotePlace());
  document.addEventListener('scroll', () => cbNotePlace(), true);
}
// 작은 세그먼트 버튼(기간·보기 전환). data 속성으로 포커스를 돌려받는다.
function cbProSeg(list, cur, fn, attr, label){
  return `<div class="pro-seg" role="group"${label?` aria-label="${cbEsc(label)}"`:''}>${list.map(([v,t])=>`<button type="button" class="${v===cur?'on':''}" data-${attr}="${cbEsc(v)}" aria-pressed="${v===cur}" onclick="${fn}(this.dataset.${attr.replace(/-([a-z])/g,(m,c)=>c.toUpperCase())})">${t||v}</button>`).join('')}</div>`;
}
// ───────── 지표 칸 작은 그림(2026-12-09 사용자 결정 '시각화 극한까지' — 4화면 전부 넣기) ─────────
// 지표 칸 숫자 아래 한 줄(28px)에 그 숫자의 모양을 그린다(cbProKpi 의 viz). 칸 폭을 %로 따라 늘고 줄어 재지 않는다 —
// 막대·점·눈금은 HTML, 선만 SVG(preserveAspectRatio none + non-scaling-stroke; 끝점은 HTML 이라 찌그러지지 않는다).
// 색은 뜻이 있을 때만: 손익 --up/--dn, 배당 --div-bar, 들어온 돈 --flow-in, 그 밖 --acc·회색. 값은 각 화면이 이미 계산한 것만 받고,
// 자료가 없으면 '' 를 돌려 그리지 않는다(지어내지 않는다). 숫자는 칸 글자에 있으므로 그림은 aria-hidden.
let _cbVizUid=0;
const cbVizF=v=>(Math.round(v*100)/100).toString();
function cbVizBox(kind, inner, style){ return `<span class="pro-viz is-${kind}"${style?` style="${style}"`:''} aria-hidden="true">${inner}</span>`; }
// 추이 선 — 2px 가까운 선 + 옅은 면 + 끝 점. o.ref = 같은 눈금의 견줄 선(회색 점선), o.zero = 0 가는 선,
// o.lo/o.hi = 눈금 고정(작은 변화를 부풀리지 않게 — 저축률 0~50%), o.area = false 면 면 없음.
function cbVizLine(vals, o={}){
  const a=(vals||[]).filter(Number.isFinite); if(a.length<2) return '';
  const ref=Array.isArray(o.ref)&&o.ref.filter(Number.isFinite).length===a.length?o.ref:null, color=o.color||'var(--acc)';
  const all=[...a,...(ref||[]),...(o.zero?[0]:[])];
  const lo=Math.min(o.lo??Infinity,...all), hi=Math.max(o.hi??-Infinity,...all), sp=(hi-lo)||1;
  const X=k=>k/(a.length-1)*100, Y=v=>(hi-v)/sp*100;
  const path=arr=>arr.map((v,k)=>(k?'L':'M')+cbVizF(X(k))+','+cbVizF(Y(v))).join('');
  const id='pro-viz-g'+(++_cbVizUid), ln='vector-effect="non-scaling-stroke" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  let svg=`<svg viewBox="0 0 100 100" preserveAspectRatio="none">`;
  if(o.zero&&lo<0&&hi>0) svg+=`<path d="M0,${cbVizF(Y(0))}H100" ${ln} stroke="var(--bd2)" stroke-width="1"/>`;
  if(o.area!==false) svg+=`<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".2"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path class="pro-area" d="${path(a)}L100,100L0,100Z" fill="url(#${id})"/>`;
  if(ref) svg+=`<path d="${path(ref)}" ${ln} stroke="var(--t3)" stroke-width="1.5" stroke-dasharray="0 3.5"/>`;
  svg+=`<path class="pro-draw" pathLength="1" d="${path(a)}" ${ln} stroke="${color}" stroke-width="1.8"/></svg>`;
  const pt=(v,cls,c)=>`<i class="pro-viz-pt${cls}" style="top:${cbVizF(Y(v))}%${c?`;background:${c}`:''}"></i>`;
  return cbVizBox('line',`<span class="pro-viz-plot">${svg}${ref?pt(ref[ref.length-1],' is-ref'):''}${pt(a[a.length-1],' pro-end',color)}</span>`);
}
// 작은 세로 막대(0 에서 위로). o.hi = 진하게 둘 칸 번호들(나머지는 옅게), o.color.
function cbVizCols(vals, o={}){
  const a=(vals||[]).map(v=>Number.isFinite(v)&&v>0?v:0), mx=Math.max(0,...a); if(!(mx>0)) return '';
  const hi=Array.isArray(o.hi)?o.hi:null;
  return cbVizBox('cols',a.map((v,k)=>`<i class="${v>0?'':'is-zero'}${hi&&!hi.includes(k)?' is-dim':''}" style="height:${cbVizF(v/mx*100)}%;--k:${k}"></i>`).join(''),`--viz-c:${o.color||'var(--acc)'}`);
}
// 0 을 가로선으로 둔 위·아래 막대(오른 것·남은 것 --up 위로, 내린 것·모자란 것 --dn 아래로). 값이 많으면 틈을 줄인다.
// o.hi = 진하게 둘 칸 번호들(나머지는 옅게), o.w = 막대 폭 px(기본 9 — 달 6개처럼 적으면 넓게).
// o.max = 위아래 눈금 고정(±max, 넘는 값은 끝까지) — 조용한 날을 부풀리지 않는다(성과 변동성). 없으면 가장 큰 값에 맞춘다.
function cbVizDiv(vals, o={}){
  const a=(vals||[]).filter(Number.isFinite); if(!a.length) return '';
  const fx=o.max>0?o.max:0, mp=fx||Math.max(0,...a), mn=fx||Math.max(0,...a.map(v=>-v)), tot=mp+mn; if(!(tot>0)) return '';
  const z=mp/tot*100, hi=Array.isArray(o.hi)?o.hi:null;
  return cbVizBox('div'+(a.length>40?' is-dense':''),a.map((v,k)=>`<span${hi&&!hi.includes(k)?' class="is-dim"':''}>${v>0?`<i style="bottom:${cbVizF(100-z)}%;height:${cbVizF(Math.min(z,v/tot*100))}%"></i>`:v<0?`<i class="is-dn" style="top:${cbVizF(z)}%;height:${cbVizF(Math.min(100-z,-v/tot*100))}%"></i>`:''}</span>`).join(''),`--z:${cbVizF(z)}%${o.w?`;--w:${o.w}px`:''}`);
}
// 얇은 나눔 막대 — 조각 사이 2px 틈, 양 끝만 둥글게. parts: [{v, c, op}]
function cbVizSeg(parts){
  const p=(parts||[]).filter(x=>x&&Number.isFinite(x.v)&&x.v>0), tot=p.reduce((s,x)=>s+x.v,0); if(!(tot>0)) return '';
  return cbVizBox('seg',`<span class="pro-viz-seg">${p.map(x=>`<i style="flex-grow:${cbVizF(x.v/tot*100)};background:${x.c}${x.op!=null?`;opacity:${x.op}`:''}"></i>`).join('')}</span>`);
}
// 눈금 막대 — 같은 색 옅은 바탕 위 채움. o.marks = 아래 작은 눈금(경계), o.tick = 견줄 값 세로 눈금(o.tickColor 로 색), o.color.
// o.lo(음수) = 왼쪽 끝 값 — 0 세로선을 긋고 0 부터 v 까지 칠한다(성과 수익률·S&P 500·KOSPI 처럼 음수가 섞인 칸끼리 한 눈금).
function cbVizMeter(v, max, o={}){
  const lo=Number.isFinite(o.lo)&&o.lo<0?o.lo:0;
  if(!Number.isFinite(v)||!(max>lo)) return '';
  const P=t=>Math.max(0,Math.min(100,(t-lo)/(max-lo)*100)), X=t=>cbVizF(P(t));
  const fill=lo<0?`<i style="left:${X(Math.min(0,v))}%;width:${cbVizF(P(Math.max(0,v))-P(Math.min(0,v)))}%"></i>`:`<i style="width:${X(v)}%"></i>`;
  return cbVizBox('meter',`<span class="pro-viz-track">${fill}</span>`+(lo<0?`<i class="is-zero" style="left:${X(0)}%"></i>`:'')
    +(o.marks||[]).map(t=>`<i class="is-mark" style="left:${X(t)}%"></i>`).join('')
    +(Number.isFinite(o.tick)?`<i class="is-tick" style="left:${X(o.tick)}%${o.tickColor?`;background:${o.tickColor}`:''}"></i>`:''),`--viz-c:${o.color||'var(--acc)'}`);
}
// 점 띠 — 한 줄 위 값마다 점. pts: [{x 0~1, d 지름 px, op}], o.mark = 굵은 세로 눈금(평균·전체), o.grid = 작은 눈금, o.now = 오늘 점.
function cbVizDots(pts, o={}){
  const p=(pts||[]).filter(q=>q&&Number.isFinite(q.x)); if(!p.length) return '';
  const L=x=>cbVizF(Math.max(0,Math.min(1,x))*100);
  return cbVizBox('dots',`<span class="pro-viz-plot">${(o.grid||[]).map(x=>`<i class="is-grid" style="left:${L(x)}%"></i>`).join('')}`
    +(Number.isFinite(o.now)?`<i class="is-now" style="left:${L(o.now)}%"></i>`:'')
    +p.map(q=>`<i class="is-dot" style="left:${L(q.x)}%${q.d?`;--d:${q.d}px`:''}${q.op!=null?`;opacity:${q.op}`:''}"></i>`).join('')
    +(Number.isFinite(o.mark)?`<i class="is-mark" style="left:${L(o.mark)}%"></i>`:'')+`</span>`,`--viz-c:${o.color||'var(--acc)'}`);
}
// 종목마다 점 하나(받음 = 옅은 회색, 못 받음 = 주황) — 칸이 좁으면 점이 작아진다.
function cbVizPips(flags){
  const a=flags||[]; if(!a.length) return '';
  return cbVizBox('pips',a.map(f=>`<i${f?' class="is-warn"':''}></i>`).join(''),`--n:${a.length}`);
}
// 표 숫자 칸 옆 작은 막대(홈 보유 상위 비중·수익률, 배당 비중, 현금 흐름 상세 금액). frac 0~1(div 면 −1~1, 0 을 가운데).
// 막대는 보유 목록 평가액 칸과 같은 .home-weight-bar 한 벌.
function cbBarCell(text, frac, color, div){
  const f=Number.isFinite(frac)?frac:0;
  const bar=div
    ?`<span class="home-weight-bar is-div" aria-hidden="true"><i class="${f<0?'is-neg':''}" style="width:${cbVizF(Math.min(50,Math.abs(f)*50))}%;background:${color}"></i></span>`
    :`<span class="home-weight-bar" aria-hidden="true"><i style="width:${cbVizF(Math.max(4,Math.min(100,f*100)))}%;background:${color}"></i></span>`;
  return `<span class="pro-barcell">${bar}<span>${text}</span></span>`;
}
// 그래프 십자선(효과, 2026-12-06) — 그래프마다 점 목록을 window._cbProCharts[key] 에 두고, 마우스 x 에 가장 가까운 점에
// 세로·가로 점선 + 점 + 설명 상자를 띄운다. 좌표는 SVG viewBox 기준이고, SVG 가 칸 폭에 맞춰 같은 비율로 늘어나므로 % 로 옮긴다.
window._cbProCharts=window._cbProCharts||{};
function cbProXhHtml(key){
  return `<i class="pro-xh-v" hidden></i><i class="pro-xh-h" hidden></i><i class="pro-xh-dot" hidden></i><div class="pro-xh-tip" role="status" hidden></div>`;
}
function cbProNearest(pts, xv){
  let best=-1, bd=Infinity;
  (pts||[]).forEach((p,k)=>{ const d=Math.abs(p.x-xv); if(d<bd){ bd=d; best=k; } });
  return best;
}
function cbProHover(ev, key){
  const c=window._cbProCharts[key], box=ev?ev.currentTarget:document.querySelector(`.pro-chart[data-chart="${key}"]`);
  if(!box) return;
  const v=box.querySelector('.pro-xh-v'), h=box.querySelector('.pro-xh-h'), dot=box.querySelector('.pro-xh-dot'), tip=box.querySelector('.pro-xh-tip');
  if(!v||!tip) return;
  const hide=()=>[v,h,dot,tip].forEach(n=>n&&(n.hidden=true));
  if(!ev||!c||!c.pts||!c.pts.length){ hide(); return; }
  const r=box.getBoundingClientRect(); if(!r.width){ hide(); return; }
  const xv=(ev.clientX-r.left)/r.width*c.W;
  if(xv<c.x1-8||xv>c.x2+8){ hide(); return; }
  const k=cbProNearest(c.pts, xv), p=c.pts[k];
  const xp=p.x/c.W*100, yp=p.y/c.H*100;
  v.style.left=xp+'%'; v.style.top=(c.y1/c.H*100)+'%'; v.style.height=((c.y2-c.y1)/c.H*100)+'%';
  h.style.top=yp+'%'; h.style.left=(c.x1/c.W*100)+'%'; h.style.width=((c.x2-c.x1)/c.W*100)+'%';
  dot.style.left=xp+'%'; dot.style.top=yp+'%'; if(c.color) dot.style.background=c.color;
  tip.innerHTML=c.tip(k);
  [v,h,dot,tip].forEach(n=>n.hidden=false);
  const tw=tip.offsetWidth, th=tip.offsetHeight, px=xp/100*r.width, py=yp/100*r.height;
  let left=px+14; if(left+tw>r.width) left=px-14-tw;
  tip.style.left=Math.max(0,Math.min(r.width-tw,left))+'px';
  tip.style.top=Math.max(0,Math.min(r.height-th,py-th-10))+'px';
}
// 날짜 'YYYY-MM-DD' → '12/4'. 해가 바뀌는 눈금은 'YYYY'.
function cbProMd(date){ const [,m,d]=String(date).split('-'); return `${+m}/${+d}`; }
function cbProWhen(date){ const [y,m,d]=String(date).split('-'); return `${y}년 ${+m}월 ${+d}일`; }

// ───────── 홈(2026-12-06 사용자 결정 — 프로 대시보드 시안. 예전 '가족 장부 한 장'·가족 띠를 대신한다) ─────────
// 머리줄 소유주 → 지표 6칸(투자자산·오늘 손익·평가손익·올해 수익률·12개월 배당·리스크) → 투자자산 추이 | 자산 배분 vs 목표
// → 보유 상위 5 | 확인할 것 · 앞으로 2주. 숫자는 모두 예전 홈·다른 화면과 같은 식이다(새 계산 없음).
let _cdashTf='1Y';
const CB_DASH_TF=[['1M',31],['3M',92],['6M',183],['1Y',366],['전체',0]];
const HOME_TOP_N=5; // 2026-12-10 소연 '상위 8개 → 5개'
// 올해 수익률(넣은 돈을 뺀 시간가중) — 성과 화면 '진짜 내 수익률'과 같은 reportTwrSeries 를 1월~이번 달로만. 같은 달들의 S&P 500 도.
function cbHomeYtd(ownerF, todayKey){
  if(typeof reportTwrSeries!=='function'||typeof reportTimeline!=='function') return null;
  const y=String(todayKey).slice(0,4), m=Number(String(todayKey).slice(5,7));
  const yms=Array.from({length:m},(_,k)=>`${y}-${String(k+1).padStart(2,'0')}`);
  const ok=reportTwrSeries(reportTimeline(ownerF,todayKey),ownerF,yms).filter(x=>!x.none);
  if(!ok.length) return null;
  const ends=typeof cbBenchMonthEnds==='function'&&typeof benchData!=='undefined'?cbBenchMonthEnds(benchData['1Y'],todayKey):{};
  let c=1, any=false;
  // 지표 칸 선(2026-12-09) — 달마다 쌓인 값. 첫 달 앞 0 에서 시작하고, S&P 500 은 같은 달들로만 이어 곱한다(값 없는 달은 그대로).
  const spCum=ok.map(x=>{ const r=cbBenchMonthReturn(ends['S&P 500'],x.ym); if(r!=null){ c*=1+r; any=true; } return c-1; });
  return {cum:ok[ok.length-1].cum, months:ok.length, from:ok[0].ym, sp:any?c-1:null,
    line:[0,...ok.map(x=>x.cum)], spLine:any?[0,...spCum]:null};
}
// 투자자산 추이 그래프 — 매일 기록(cbInvestTrend)을 면 그래프로. 들어갈 때 선이 왼쪽부터 그려지고, 마우스를 올리면 십자선.
function cbDashTrendSvg(pts, fitW){
  // 휴대폰(≤768px)은 그림 폭을 화면 폭에 맞춰 그린다 — 820 폭 그림을 340px 남짓으로 줄이면 눈금 글자가 5px 쯤으로 작아졌다(2026-12-10).
  // PC 도 칸이 820 보다 좁으면(1280px 창 634px) 눈금 글자가 9px 로 줄었다(2026-12-12) — cbTrendFit 이 잰 실제 폭(fitW)으로 다시 그린다.
  // 높이는 예전 비율(236/820)을 지켜 카드 높이가 그대로다.
  const narrow=typeof window!=='undefined'&&typeof window.matchMedia==='function'&&window.matchMedia('(max-width:768px)').matches;
  const W=fitW>0?Math.round(fitW):narrow?Math.max(300,Math.min(728,(Number(window.innerWidth)||390)-40)):820;
  const H=narrow?200:Math.round(236*W/820), pt=12, pb=26, pr=14;
  const vs=pts.map(p=>p.v), mn=Math.min(...vs), mx=Math.max(...vs);
  const span=(mx-mn)||Math.max(Math.abs(mx)*0.02,10000);
  const step=cbNiceStep(span*1.25/4);
  const lo=Math.floor((mn-span*0.1)/step)*step, hi=Math.ceil((mx+span*0.1)/step)*step;
  const ticks=cbAxisTicks(lo,hi,step), pl=cbAmtAxisPad(ticks,CB_LINE_PAD.l);
  const X=k=>pl+(pts.length>1?k/(pts.length-1):0)*(W-pl-pr), Y=v=>pt+(hi-v)/((hi-lo)||1)*(H-pt-pb);
  const line=pts.map((p,k)=>(k?'L':'M')+X(k).toFixed(1)+','+Y(p.v).toFixed(1)).join('');
  const xt=cbPerfTickIdx(pts.length,narrow?4:6).map(k=>`<text x="${X(k).toFixed(1)}" y="${H-6}" text-anchor="${k===0?'start':k===pts.length-1?'end':'middle'}" class="pro-ax">${cbProMd(pts[k].date)}</text>`).join('');
  const last=pts[pts.length-1], first=pts[0];
  window._cbProCharts.home={W,H,src:pts,x1:pl,x2:W-pr,y1:pt,y2:H-pb,color:'var(--acc)',
    pts:pts.map((p,k)=>({x:X(k),y:Y(p.v)})),
    tip:k=>{ const p=pts[k], prev=k?pts[k-1]:null;
      return `<em>${cbProWhen(p.date)}</em><b class="cb-num">${cbDisp(p.v)}</b>`
        +(prev?`<span>전날보다 <b class="cb-num" style="${cbGainStyle(p.v-prev.v,false)}">${cbSignDisp(p.v-prev.v)}</b></span>`:'')
        +(k>1?`<span>${cbProMd(first.date)}보다 <b class="cb-num" style="${cbGainStyle(p.v-first.v,false)}">${cbSignDisp(p.v-first.v)}</b></span>`:''); }};
  return `<div class="pro-chart" data-chart="home" onmousemove="cbProHover(event,'home')" onmouseleave="cbProHover(null,'home')">`
    +`<svg viewBox="0 0 ${W} ${H}" class="pro-svg" role="img" aria-label="투자자산 추이 ${cbProMd(first.date)} ${cbDisp(first.v)}에서 ${cbProMd(last.date)} ${cbDisp(last.v)}">`
    +cbAmtGridSvg(ticks,Y,pl,W-pr)+xt
    +`<defs><linearGradient id="pro-home-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--acc)" stop-opacity=".22"/><stop offset="1" stop-color="var(--acc)" stop-opacity="0"/></linearGradient></defs>`
    +`<path class="pro-area" d="${line}L${X(pts.length-1).toFixed(1)},${H-pb}L${pl},${H-pb}Z" fill="url(#pro-home-fill)"/>`
    +`<path class="pro-draw" pathLength="1" d="${line}" fill="none" stroke="var(--acc)" stroke-width="1.8" stroke-linejoin="round"/>`
    +`<circle class="pro-end" cx="${X(pts.length-1).toFixed(1)}" cy="${Y(last.v).toFixed(1)}" r="3.5" fill="var(--acc)"/></svg>`
    +cbProXhHtml('home')+`</div>`;
}
function cbDashTf(tf){ _cdashTf=CB_DASH_TF.some(x=>x[0]===tf)?tf:'1Y'; cbRenderDash(); cbRestoreFilterFocus('cb-cdash','data-tf',_cdashTf); }
// 보유 상위 5 — 같은 사람의 같은 종목은 계좌를 합친 한 줄(cbMergeRows). 현금은 뺀다. '오늘' = 시세 연동 주식·코인의 전일 대비(시세 미조회면 —).
function cbDashTopHtml(merged, nw, ownerF){
  const list=merged.filter(r=>r.i.grp!=='현금').sort((a,b)=>b.val-a.val), top=list.slice(0,HOME_TOP_N);
  if(!top.length) return cbEmptyHtml('보유 종목이 없습니다','종목을 등록하면 큰 순서로 보여 드립니다.',[CB_EMPTY_ADD],{compact:true});
  const day=r=>{ const i=r.i; return (i.grp==='주식'||i.grp==='가상화폐')&&i.dayP!=null&&i.prevP>0&&!cbRowPriceStale(r)?i.dayP/i.prevP:null; };
  const sum=top.reduce((s,r)=>s+r.val,0), gsum=top.filter(r=>!r.i.costUnknown).reduce((s,r)=>s+r.gain,0);
  const ownCol=!ownerF;
  // 비중·수익률 칸 막대(2026-12-09 '시각화 극한까지') — 비중은 자산군 색(주식은 실제 투자 국가, 보유 목록 평가액 칸 막대와 같음),
  // 길이는 이 표의 가장 큰 값 대비. 수익률은 손익 색, 음수가 섞이면 0 을 가운데 둔 양쪽 막대.
  const wMax=Math.max(0,...top.map(r=>r.val)), gs=top.filter(r=>!r.i.costUnknown&&Number.isFinite(r.gainPct)).map(r=>r.gainPct);
  const gMax=Math.max(0,...gs.map(Math.abs)), gDiv=gs.some(v=>v<0);
  const wColor=r=>(typeof CB_CLS!=='undefined'&&CB_CLS[typeof cbCountryMain==='function'?cbCountryMain(r.i):r.cls]?.color)||'var(--acc)';
  return `<table class="pro-t pro-top"><thead><tr><th>종목</th>${ownCol?'<th class="l pro-hide-m">소유주</th>':''}<th class="pro-hide-m pro-top-wt">비중</th><th>평가액</th><th>오늘</th><th class="pro-hide-m">평가손익</th><th>수익률</th></tr></thead><tbody>`
    +top.map(r=>{ const d=day(r), off=r.i.costUnknown, stale=cbRowPriceStale(r), noG=off||!Number.isFinite(r.gainPct);
      return `<tr><td><span class="pro-nm is-item" title="${cbEsc([r.title,cbStrip(r.i.tkr)].filter(Boolean).join(' · '))}">${cbFlagCell(r,22,14)}<b>${cbEsc(r.title)}</b>${stale?'<span class="cb-home-stale" title="시세 미조회 · 직전 값으로 계산"></span><span class="sr-only">시세 미조회</span>':''}</span></td>`
        +(ownCol?`<td class="l pro-hide-m">${cbOwnerTag(r.i.owner)}</td>`:'')
        +`<td class="pro-hide-m pro-top-wt cb-num">${cbBarCell(`${nw>0?(r.val/nw*100).toFixed(1):'0.0'}%`,wMax>0?r.val/wMax:0,wColor(r))}</td>`
        +`<td class="cb-num" data-live-key="${liveKeyOf(r.i,true)}">${cbDisp(r.val)}</td>`
        +`<td class="cb-num" style="${cbGainStyle(d,d==null)}">${d==null?'—':cbPct(d)}</td>`
        +`<td class="pro-hide-m cb-num" style="${cbGainStyle(r.gain,off)}">${off?'—':cbSignDisp(r.gain)}</td>`
        +`<td class="cb-num pro-top-ret" style="${cbGainStyle(r.gainPct,noG)}">${noG?'—':gMax>0?cbBarCell(cbPct(r.gainPct),r.gainPct/gMax,r.gainPct<0?'var(--dn)':'var(--up)',gDiv):cbPct(r.gainPct)}</td></tr>`; }).join('')
    +`</tbody><tfoot><tr><td>상위 ${top.length}종목</td>${ownCol?'<td class="pro-hide-m"></td>':''}<td class="pro-hide-m pro-top-wt cb-num">${nw>0?(sum/nw*100).toFixed(1):'0.0'}%</td><td class="cb-num">${cbDisp(sum)}</td><td></td><td class="pro-hide-m cb-num" style="${cbGainStyle(gsum,false)}">${cbSignDisp(gsum)}</td><td></td></tr></tfoot></table>`;
}
function cbRenderDash(){
  cbEnsureDivHist();
  const el = document.getElementById('cb-cdash'); if(!el) return;
  const ownerF = (_cdashOwner && _cdashOwner!=='전체') ? _cdashOwner : null;
  const rows = ownerF ? cbAllRows().filter(r=>r.i.owner===ownerF) : cbAllRows();
  const nw = rows.reduce((s,r)=>s+r.val,0);
  const gainAbs = rows.reduce((s,r)=>s+r.gain,0);
  // 평가손익 % 의 분모는 보유 목록 숫자 카드와 같은 '매입금액(현금·취득가 미상 제외)'이다.
  const costReal = rows.reduce((s,r)=>s+(r.i.grp==='현금'||r.i.costUnknown?0:r.cost),0), costTot = costReal || 1;
  const divAnnual = rows.reduce((s,r)=>s+cbDivIncomeKRW(r.i),0);
  // 배당 '수익률' 분모 = 현금을 뺀 투자자산(배당 화면 cbDivKpis '지금 가격 대비'와 같은 값 — 예전 홈은 현금까지 넣어 더 낮게 보였다, 2026-12-10).
  // 이름표는 짧게 '수익률' — '지금 가격 대비'는 1366~1599px 여섯 칸 폭에서 두 줄이 되어 지표 줄 전체가 높아진다.
  const divBase = rows.filter(r=>r.i.grp!=='현금').reduce((s,r)=>s+r.val,0);
  // 로딩 화면이 시세까지만 기다리므로 배당 조회가 끝나기 전에 홈이 보일 수 있다 — 그동안은 '확인 중'이라고 밝힌다.
  const divPending = cbSnapDivCoverage(rows).status==='pending';
  const risk = cbRisk(ownerF);
  const mergedRows = cbMergeRows(rows);
  let dayAbs=0, dayBase=0, dayN=0;
  const dayPct=new Map();   // 종목(티커)마다 오늘 등락 — 같은 종목을 여러 계좌에 들고 있어도 막대 하나
  rows.forEach(r=>{ const i=r.i;
    if((i.grp==='주식'||i.grp==='가상화폐') && i.dayP!=null && i.prevP>0 && !i._priceStale){
      const rt=cbRate(i.cur); dayAbs+=(i.qty||0)*i.dayP*rt; dayBase+=(i.qty||0)*i.prevP*rt; dayN++;
      dayPct.set(cbStrip(i.tkr)||i.name||String(r.idx), i.dayP/i.prevP);
    }
  });
  const dayList=[...dayPct.values()].sort((a,b)=>b-a), dayUp=dayList.filter(v=>v>0).length, dayDn=dayList.filter(v=>v<0).length;
  // 12개월 배당을 받는 달 — 배당 화면 12달 막대와 같은 cbDivMonthlyForYear(올해 예상, 세전)
  const divCal=!divPending&&divAnnual>0&&typeof cbDivMonthlyForYear==='function'
    ?cbDivMonthlyForYear(rows.filter(r=>cbDivOf(r.i)).map(r=>({i:r.i,d:cbDivOf(r.i),incomeKRW:cbDivIncomeKRW(r.i),tkr:r.i.tkr,title:r.title,cls:r.cls})),String(new Date().getFullYear()),false):null;
  const todayKey=finLocalDateKey(new Date());
  const totalTip='주식·가상화폐·금·현금 평가액 합계입니다. 부동산·기타 자산과 부채는 포함하지 않습니다.';
  cbSetHead(`${ownerF?cbEsc(ownerF)+' 투자자산':'가족 투자자산'} · <span data-tip="${totalTip} ${CB_PRICE_TIP}">${cbPriceBasis()}</span>`, cbOwnerBtns(_cdashOwner,'cbDashOwner'));
  const checks=cbDashChecks(ownerF, mergedRows);
  const hist=window._netWorthHistory;
  const t30=cbInvestTrend(hist, ownerF, new Date(), 30);
  const ytd=cbHomeYtd(ownerF, todayKey);
  const warnN=(risk.cards||[]).filter(c=>c.lvl===2).length, cautN=(risk.cards||[]).filter(c=>c.lvl===1).length;
  const kpis=cbProKpis([
    // 칸마다 숫자 아래 작은 그림(2026-12-09 사용자 결정 '시각화 극한까지'): 30일 추이 · 종목별 오늘 등락 · 산 돈 | 번 돈 ·
    // 나 vs S&P 500(1월부터) · 달마다 받을 배당(이번 달 진하게) · 점수 눈금(50·75 = 주의·안정 경계). 자료 없는 칸은 그림 없음.
    {key:'nw',label:'투자자산',tip:totalTip,value:cbDisp(nw),countUp:true,wide:true,viz:t30?cbVizLine(t30.pts.map(p=>p.v)):'',
      left:t30?`30일 <b class="cb-num" style="${cbGainStyle(t30.change,false)}">${cbSignDisp(t30.change)}</b>`:'기록 쌓는 중'},
    {key:'day',label:'오늘 손익',tip:'전일 종가 대비 오늘 하루 평가액 변동입니다(시세 연동된 주식·가상화폐만). 막대 하나가 한 종목의 오늘 등락입니다.',value:dayBase>0?cbSignDisp(dayAbs):'—',tone:dayBase>0?cbGainStyle(dayAbs,false):'color:var(--lab)',countUp:dayBase>0,
      viz:dayBase>0?cbVizDiv(dayList):'',
      left:dayBase>0?`<b class="cb-num" style="${cbGainStyle(dayAbs,false)}">${cbPct(dayAbs/dayBase)}</b>`:'시세 연동 종목 없음',right:dayN?`오른 ${dayUp} · 내린 ${dayDn}`:''},
    {key:'gain',label:'평가손익',tip:'현재 평가액 − 매입금액. 현금과 취득가 미상 자산은 빼고 계산합니다(보유 목록과 같은 기준). 막대 = 산 돈(회색) | 번 돈.',value:cbSignDisp(gainAbs),tone:cbGainStyle(gainAbs,false),countUp:true,
      viz:costReal>0?cbVizSeg(gainAbs>=0?[{v:costReal,c:'var(--t3)',op:.32},{v:gainAbs,c:'var(--up)'}]:[{v:costReal+gainAbs,c:'var(--t3)',op:.32},{v:-gainAbs,c:'var(--dn)'}]):'',
      left:`<b class="cb-num" style="${cbGainStyle(gainAbs,false)}">${cbPct(gainAbs/costTot)}</b>`,right:`매입 ${shortWon(costTot)}`},
    {key:'ytd',label:'올해 수익률',tip:"넣은 돈을 뺀 시간가중 수익률입니다(성과 화면과 같은 계산). 달마다 '값 변동 ÷ (월초 + 넣은 돈의 절반)'을 이어 곱했고, 월말 기록이 있는 달만 셉니다.",
      value:ytd?cbPct(ytd.cum):'—',tone:ytd?cbGainStyle(ytd.cum,false):'color:var(--lab)',countUp:!!ytd,go:"switchView('perf2')",
      viz:ytd?cbVizLine(ytd.line,{ref:ytd.spLine,zero:true,area:false}):'',
      left:ytd?`S&amp;P <b class="cb-num">${ytd.sp!=null?cbPct(ytd.sp):'—'}</b>`:'월말 기록 2달부터',
      right:ytd?`${Number(ytd.from.slice(5))}월부터`:''},
    {key:'div',label:'12개월 배당',tip:'지금 보유를 1년 들고 있으면 받을 세전 배당 추정입니다(배당 화면과 같은 값). 수익률 = 배당 ÷ 현금 뺀 투자자산(배당 화면 \'지금 가격 대비\'). 막대 = 달마다 받을 배당.',value:divPending?'확인 중…':cbDisp(divAnnual),countUp:!divPending,go:"switchView('divm')",
      viz:divCal?cbVizCols(divCal.monthAmt,{color:'var(--div-bar)',hi:[new Date().getMonth()]}):'',
      left:divPending?'':`월 ${shortWon(divAnnual/12)}`,right:!divPending&&divBase>0?`수익률 ${(divAnnual/divBase*100).toFixed(2)}%`:''},
    {key:'risk',label:'리스크 점수',tip:'기본 100점에서 경고 −20 · 주의 −10을 뺀 점수입니다(리스크 화면과 같은 값). 눈금은 50·75점(주의·안정 경계).',value:String(risk.score),unit:'/ 100',countUp:true,from:100,go:"switchView('risk2')",
      tone:risk.provisional?'color:var(--lab)':`color:${risk.color||'var(--tx)'}`,
      viz:cbVizMeter(risk.score,100,{color:risk.provisional?'var(--t3)':(risk.color||'var(--acc)'),marks:[50,75]}),
      left:risk.provisional?'잠정 점수':`경고 ${warnN} · 주의 ${cautN}`,right:'보기 ›'},
  ],'is-home');
  // 투자자산 추이 — 기간 버튼은 이 칸만 바꾼다(머리줄에 두지 않는다)
  const days=(CB_DASH_TF.find(x=>x[0]===_cdashTf)||[0,366])[1];
  const tr=cbInvestTrend(hist, ownerF, new Date(), days||36600);
  const vs=tr?tr.pts.map(p=>p.v):[];
  const chart=`<section class="cb-panel pro-p pro-c8" data-k="trend">${cbProHead('투자자산 추이',cbProSeg(CB_DASH_TF.map(x=>[x[0]]),_cdashTf,'cbDashTf','tf','기간'),'매일 오후 남는 투자자산 기록입니다. 넣은 돈이 섞인 금액이라 수익률이 아닙니다 — 넣은 돈을 뺀 수익률은 성과 화면에 있습니다.')}`
    +(tr?cbDashTrendSvg(tr.pts)
      +`<div class="pro-stats"><span>기간 변화 <b class="cb-num" style="${cbGainStyle(tr.change,false)}">${cbSignDisp(tr.change)}</b></span><span>최고 <b class="cb-num">${cbDisp(Math.max(...vs))}</b></span><span>최저 <b class="cb-num">${cbDisp(Math.min(...vs))}</b></span><span class="pro-stats-r">${tr.pts.length}일 기록 · 입금 포함 금액 <button type="button" class="pro-link" onclick="switchView('perf2')">수익률 ›</button></span></div>`
      :`<p class="pro-empty">기록이 이틀 이상 쌓이면 추이를 보여 드립니다.</p>`)+`</section>`;
  // 자산 배분 — 지금 비중 vs 매크로 비중 제안(2026-12-10 사용자 결정: 직접 적던 목표 비중 대신, pages/macro-tilt.js 의 mtlDashAllocHtml)
  const alloc=`<section class="cb-panel pro-p pro-c4" data-k="alloc">${cbProHead('매크로 자산군','제안 대비','리밸런싱 화면의 매크로 분류로 나눈 지금 비중과 제안입니다. AI·반도체·채권·외화를 따로 세어 보유 종목 화면의 나라별 비중과 숫자가 다릅니다. 2%p 넘게 다르면 주황입니다.')}${typeof mtlDashAllocHtml==='function'?mtlDashAllocHtml(ownerF):''}</section>`;
  const top=`<section class="cb-panel pro-p pro-c8" data-k="top">${cbProHead(`보유 상위 ${HOME_TOP_N}`,`<span>전체 ${mergedRows.length}종목</span><button type="button" class="pro-link" onclick="switchView('holdings')">보유 목록 ›</button>`,'평가액 큰 순입니다. 같은 사람의 같은 종목은 계좌를 합친 한 줄이고, 현금은 뺐습니다.')}${cbDashTopHtml(mergedRows,nw,ownerF)}</section>`;
  const side=`<div class="pro-c4 pro-col">`
    +(checks.length?`<section class="cb-panel cb-home-card cb-home-checks" data-k="checks" role="status"><div class="cb-home-card-head"><b>확인할 것</b><span class="pro-chip is-warn">${checks.length}</span></div>
        <ul>${checks.map((c,n)=>`<li><span>${cbEsc(c.label)}</span><button type="button" class="cb-home-link" onclick="cbDashCheckGo(${n})">보기 ›</button></li>`).join('')}</ul></section>`:'')
    +cbHomeSoonHtml(cbHomeSoon(rows,new Date(),14),ownerF)+`</div>`;
  el.classList.remove('cb-home'); el.classList.add('pro','pro-home');
  el.innerHTML = kpis+chart+alloc+top+side;
  cbTrendFit();
  cbTopFit();
}
// 투자자산 추이 그림을 칸의 실제 폭으로 다시 그린다 — viewBox 를 칸보다 넓게 잡으면 CSS 가 줄이면서 눈금 글자도 12px 아래로 작아진다.
// 칸 폭은 창 폭·사이드바 접힘에 따라 달라 그리기 전에 알 수 없어, 넣은 뒤 재고 다르면 그 그림만 바꾼다(창 크기가 바뀌면 cbTopFit 이 다시 부른다).
function cbTrendFit(){
  if(typeof document==='undefined'||typeof document.querySelector!=='function') return;
  const box=document.querySelector('#cb-cdash .pro-chart[data-chart="home"]'), c=window._cbProCharts&&window._cbProCharts.home;
  if(!box||!c||!Array.isArray(c.src)) return;
  const w=box.clientWidth;
  if(w>0&&Math.abs(w-c.W)>=2) box.outerHTML=cbDashTrendSvg(c.src,w);
}
// 보유 상위 표 칸 막대(비중·수익률) — 표가 카드보다 넓어지면 막대만 접고 숫자는 그대로 둔다.
// 표 폭은 종목 이름 길이·소유주 칸·'오늘' 값에 따라 달라 창 폭 하나로 정할 수 없다
// (2026-12-09: 1280·1366px 창에서 막대 때문에 표가 카드 밖으로 84·27px 밀렸다). 창 크기·글꼴이 바뀌면 다시 잰다.
function cbTopFit(){
  if(typeof document==='undefined'||typeof document.querySelector!=='function') return;
  const t=document.querySelector('#cb-cdash table.pro-top'), box=t&&t.parentElement;
  if(box){
    t.classList.remove('is-tight');
    const cs=getComputedStyle(box), room=box.clientWidth-parseFloat(cs.paddingLeft||0)-parseFloat(cs.paddingRight||0);
    if(t.offsetWidth>room+0.5) t.classList.add('is-tight');
  }
  if(!cbTopFit._on&&typeof window!=='undefined'&&typeof window.addEventListener==='function'){
    cbTopFit._on=true; let q=0;
    window.addEventListener('resize',()=>{ if(!q) q=requestAnimationFrame(()=>{ q=0; cbTrendFit(); cbTopFit(); }); });
    document.fonts?.ready?.then(()=>cbTopFit());
  }
}
// 머리줄 소유주 버튼 — 같은 사람을 다시 누르면 가족 전체(다른 화면의 소유주 버튼과 같은 모양).
function cbDashOwner(o){
  _cdashOwner=(o&&o!=='전체'&&_cdashOwner!==o)?o:'전체';
  cbRenderDash();
  cbRestoreFilterFocus('page-head','data-owner',_cdashOwner);
}
// Mobile summaries keep the important values visible; details expand in place.
function cbMobileHoldings(rows,query='',onSearch='cbAssetSearch'){
  return '<section class="cb-mobile-holdings cb-panel"><h3>보유 자산 내역 <small>'+rows.length+'종목</small></h3><label class="sr-only" for="cb-mobile-search">보유 종목 검색</label><input id="cb-mobile-search" type="search" placeholder="티커·종목명 검색…" value="'+cbEsc(query)+'" oninput="'+onSearch+'(this.value)"><div class="cb-mobile-holdings-labels"><span>종목</span><span>평가액 · 수익률</span></div>'+rows.map(r=>{
    const qty=r.i.grp==='현금'?'예수금':Number(r.qty||0).toLocaleString('ko-KR',{maximumFractionDigits:6})+(r.i.grp==='가상화폐'?'개':r.i.unit||'주');
    return `<details class="cb-mobile-holding"><summary><span class="cb-mobile-asset"><b>${cbEsc(r.title)}</b><small>${cbEsc(r.i.owner)} · ${cbEsc(r.subTitle||r.cl.label)}</small></span><span class="cb-mobile-value"><b>${cbDisp(r.val)}</b><small style="${cbGainStyle(r.gainPct,r.gainPct==null)}">${r.gainPct==null?'—':cbPct(r.gainPct)} <span aria-hidden="true">⌄</span></small></span></summary><dl><div><dt>보유수량</dt><dd>${cbEsc(qty)}</dd></div><div><dt>평균단가</dt><dd>${r.i.grp==='현금'?'—':r.i.costUnknown?'취득가 미상':cbFmtNative(r.avgNative,r.i.cur)}</dd></div><div><dt>현재가</dt><dd>${r.i.grp==='현금'?'—':cbFmtNative(r.i.curP,r.i.cur)}</dd></div><div><dt>평가손익</dt><dd style="${cbGainStyle(r.gain,r.i.costUnknown||r.i.grp==='현금')}">${r.i.grp==='현금'?'—':r.i.costUnknown?'산정 제외':cbSignDisp(r.gain)}</dd></div></dl></details>`;
  }).join('')+(rows.length?'':'<p class="fin-empty">검색 결과가 없습니다.</p>')+'</section>';
}
// 홈·구성원 비교 표가 함께 쓰는 정렬 값. 단가는 통화가 섞이므로 원화 환산(평가액·매입금액 ÷ 수량)으로 비교한다.
function cbOwnerRank(o){ const k=OWNERS.indexOf(o); return k<0?OWNERS.length:k; }
function cbHoldingSortGetters(){
  const unknown=r=>r.i.costUnknown||r.i.grp==='현금';
  const qty=r=>Number(r.qty??r.i.qty)||0;
  return {
    owner:r=>cbOwnerRank(r.i.owner), name:r=>r.title||r.i.name||r.i.tkr||'',
    acct:r=>[r.i.broker||'',r.i.acc||''].join(' '),
    qty:r=>r.i.grp==='현금'?null:qty(r),
    avg:r=>unknown(r)||!(qty(r)>0)?null:r.cost/qty(r),
    cur:r=>r.i.grp==='현금'||!(qty(r)>0)?null:r.val/qty(r),
    cost:r=>r.i.costUnknown?null:r.cost, val:r=>r.val, share:r=>r.val,
    gain:r=>unknown(r)?null:r.gain, pct:r=>r.gainPct==null?null:r.gainPct,
  };
}
// 홈 '확인 필요' 줄 — 이미 다른 화면이 계산하는 경고를 개수로만 모은다(새 판정을 만들지 않는다).
// 할 일 목록이 아니다: 해당 경고가 하나도 없으면 줄 자체를 그리지 않는다.
// 소유주로 나눌 수 있는 항목(시세·비중 점검·고정비)은 선택한 소유주 기준이고, 데이터 상태는 가구 공통이다.
let _cdashChecks=[];
function cbDashChecks(ownerF, mergedRows){
  const list=[];
  const stale=(mergedRows||[]).filter(r=>r.i.grp!=='현금' && cbRowPriceStale(r)).length;
  if(stale) list.push({key:'stale',label:`시세 미조회 ${stale}종목`,go:()=>switchView('holdings')});
  try{
    // 리밸런싱 화면 매크로 비중 제안의 '과다·부족'(현재와 제안이 2%p 넘게 다름)과 같은 기준 — mtlAnalysis 값 그대로
    const out=typeof mtlAnalysis==='function'?mtlAnalysis(ownerF).flagged.length:0;
    if(out) list.push({key:'rebal',label:`비중 점검 ${out}개 자산군`,go:()=>switchView('rebal2')});
  }catch(e){}
  try{
    const pending=typeof finMonthlyFixedCost==='function'?finMonthlyFixedCost(ownerF).pendingCount:0;
    if(pending) list.push({key:'fixed',label:`미분류 자동이체 ${pending}건`,go:()=>{ switchView('cashflow'); if(typeof switchCashFlowSection==='function') switchCashFlowSection('fixed'); }});
  }catch(e){}
  try{
    // 시세 행은 위 '시세 미조회'가 이미 세므로 뺀다 — 같은 문제를 두 번 세지 않는다.
    // 다만 미조회 종목이 없는데 시세 행이 경고면(요청 일부 실패 등) 여기서 센다 — 사이드바 '데이터 확인 필요 N건'과 건수가 어긋나지 않게(2026-12-10).
    const warn=typeof finDataStatusRows==='function'?finDataStatusRows().filter(x=>x.state==='warn'&&(x.key!=='prices'||!stale)).length:0;
    if(warn) list.push({key:'data',label:`데이터 확인 ${warn}건`,go:()=>switchView('data2')});
  }catch(e){}
  _cdashChecks=list;
  return list;
}
function cbDashCheckGo(n){ const c=_cdashChecks[n]; if(c) c.go(); }

// ───────────────────────── 배당 조회 완결성 ─────────────────────────
// API가 무배당 종목도 "조회 완료"로 기록하므로 데이터 행 수가 아니라 verified 목록으로
// 현재 소유주 범위의 배당 요약이 완전한지 판정한다.
function cbSnapDivCoverage(rows){
  const tickers=[...new Set((rows||[])
    .filter(r=>r.i?.grp==='주식' && (r.i.qty||0)>0)
    .map(r=>cbStrip(r.i.tkr)).filter(Boolean))];
  if(!tickers.length) return {total:0,covered:0,missing:[],status:'complete',error:''};
  const live=window._divFetchCoverage||{};
  const announced=new Set([...(live.verified||[]),...(live.missing||[])].map(cbStrip));
  // 조회 범위가 현재 화면의 티커를 전부 다루지 못하면(예: 방금 추가한 종목) 완결성을
  // 판정할 근거가 없다. 이때 _divDataCache 키로 대신 세면 안 된다 — 그 캐시에는 배당이
  // 있는 종목만 들어 있어 무배당 종목이 통째로 '미확인'으로 잡히고, 이 함수가 애초에
  // 없애려던 오판(데이터 행 수로 판정)을 그대로 되풀이한다. 아직 모르면 '확인 중'이다.
  if(!live.status || live.status==='idle' || !tickers.every(t=>announced.has(t))){
    return {total:tickers.length,covered:0,missing:[],status:'pending',error:''};
  }
  const verified=new Set((live.verified||[]).map(cbStrip));
  const missing=tickers.filter(t=>!verified.has(t));
  return {
    total:tickers.length,
    covered:tickers.length-missing.length,
    missing,
    status:live.status,
    error:String(live.error||''),
  };
}
// 월별 배당 막대 — 요약 화면이라 읽기 전용이다.

// ───────────────────────── 화면 렌더러는 pages/*.js ─────────────────────────
// 성과·구성원별·리스크·배당·증여·세금·적립식 화면은 pages/ 폴더로 옮겼다(2026-11-23, 동작 변경 없음).
// 아래 창 닫기 리스너는 적립식 설정 창과 보유 반영 창이 함께 쓰므로, 등록 순서를 지키려고 여기 그대로 둔다.
// 창 바깥(어두운 바탕)을 누르면 닫는다 — 안에서 누른 채 끌고 나온 경우는 닫지 않는다(매수·매도 창과 같은 방식).
let _cbModalDownOutside=null;
if(typeof document!=='undefined'&&typeof document.addEventListener==='function'){
  document.addEventListener('pointerdown',e=>{ const id=e.target&&e.target.id; _cbModalDownOutside=(id==='dca-modal'||id==='tax-hold-modal')?id:null; },true);
  document.addEventListener('click',e=>{
    const id=e.target&&e.target.id;
    if(id&&id===_cbModalDownOutside){ if(id==='dca-modal') cbDcaEditClose(); else if(typeof cbTaxHoldClose==='function') cbTaxHoldClose(); }
    _cbModalDownOutside=null;
  });
}
// ───────────────────────── 라우팅 통합 ─────────────────────────
function cbRerender(){
  // 오늘 투자자산 기록(메모리)을 지금 시세로 맞춘 뒤 그린다 — 홈 '최근 30일' 추이·성과 '투자자산 추이'의 마지막 점이
  // 홈 총액 카드와 같은 금액이어야 한다. 예전엔 자동 새로고침(10분)·환율 갱신 뒤에 기록이 그대로라 둘이 달랐다.
  // 저장은 하지 않는다(KV 의 오늘 값은 전체 새로고침·다음 접속 때 saveNetWorthSnapshot 이 같은 계산으로 덮는다).
  if (window._kvLoadState?.assets==='ready' && window._kvLoadState?.ext==='ready' && typeof updateNetWorthSnapshot==='function'){
    try{ updateNetWorthSnapshot(); }catch(e){ console.warn('[snapshot sync]', e); }
  }
  if (_cobaltActive && CB_VIEWS[_cobaltActive]){
    try{
      if(_cobaltActive==='sim2'&&document.getElementById('sim-result')){simUpdate();retUpdate();}
      // 목표 아래 은퇴 자금·리밸런싱 '새 돈으로만' 칸에 입력하는 중이면 화면을 다시 그리지 않고 결과만(입력·포커스 유지)
      else if(_cobaltActive==='plan2'&&document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.fin-retire')) retUpdate();
      else if(_cobaltActive==='rebal2'&&document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.fin-newmoney')) finNewMoneyUpdate();
      // 매크로 비중 제안의 종목 분류 목록을 고르는 중이면 다시 그리지 않는다(열린 목록 유지 — 고르면 mtlSetCls 가 저장 뒤 그린다)
      else if(_cobaltActive==='rebal2'&&document.activeElement&&document.activeElement.closest&&document.activeElement.closest('.mtl-cls')){}
      else CB_VIEWS[_cobaltActive]();
    }catch(e){ console.error('[cobalt render]', e); }
  } else if (document.getElementById('view-holdings')?.classList.contains('active')){
    // 보유 종목(레거시 화면) 머리줄의 시세 기준도 새 시세에 맞춘다 — 장이 열리고 닫히면 글이 바뀐다
    const s=document.getElementById('main-title-sub'); if(s){ s.innerHTML=CB_LEGACY_SUB.holdings; s.title=s.textContent||''; }
  }
  cbSyncFeedStatus();
  if (_cbNoteOpen) cbNotePlace();   // 다시 그린 화면의 같은 '읽는 법' 단추에 창을 다시 붙인다(없어졌으면 닫는다)
}
// 사이드바 푸터 상태 줄 — 데이터 상태 페이지의 요약을 그대로 보여준다.
// 확인이 필요한 항목이 있으면 점을 붉게 바꿔 페이지를 열어보게 만든다.
function cbSyncFeedStatus(){
  const fn=document.getElementById('feed-note'); if(!fn) return;
  const btn=document.getElementById('menu-data2');
  let warn=0, pending=0;
  if (typeof finDataStatusRows==='function'){
    try{
      const rows=finDataStatusRows();
      warn=rows.filter(x=>x.state==='warn').length;
      pending=rows.filter(x=>x.state==='pending').length;
    }catch(e){ warn=0; pending=0; }
  }
  // 아직 조회하지 않은 것(pending)은 오류가 아니다 — 부팅 직후 전부 붉게 켜지면
  // 진짜 오류가 묻히므로 실패(warn)일 때만 경고색을 쓴다.
  fn.textContent = warn ? `데이터 확인 필요 ${warn}건`
    : pending ? `데이터 확인 중 · ${pending}건 대기`
    : '전일 종가 연동 · ' + new Date().toLocaleTimeString('ko-KR',{hour:'numeric',minute:'2-digit'});
  if (btn){
    btn.classList.toggle('has-warning', warn>0);
    btn.classList.toggle('is-pending', warn===0&&pending>0);
  }
}

const _cbOrigSwitchView = switchView;
// 페이지에 '들어갈 때만' 순차 등장·막대 채움이 돌도록 잠깐 is-entering 을 붙인다.
// 시세 갱신(cbRerender)·필터·탭 전환은 이 클래스가 없을 때 다시 그려지므로 움직이지 않는다.
// 카드가 한 장씩 살짝 떠오르는 '화면 들어가기'(B안, 2026-12-04)는 마지막 카드 지연 0.28초 + 0.6초라 1초 동안 붙여 둔다.
const CB_ENTER_MS=1000;
let _cbEnterTimer=null;
function cbMarkEntering(id){
  document.querySelectorAll('.view-section.is-entering').forEach(e=>e.classList.remove('is-entering'));
  document.body.classList.remove('cb-page-entering');
  const v=document.getElementById('view-'+id); if(!v) return;
  void v.offsetWidth; v.classList.add('is-entering'); document.body.classList.add('cb-page-entering');
  clearTimeout(_cbEnterTimer); _cbEnterTimer=setTimeout(()=>{v.classList.remove('is-entering');document.body.classList.remove('cb-page-entering');},CB_ENTER_MS);
}
// 숫자 카드의 큰 숫자를 0 에서 최종값까지 올린다(들어갈 때만). 통화 기호와 숫자는 같은 텍스트 노드에
// 둔 채 통째로 바꾼다 — 기호를 다른 요소로 떼면 금액 가리기(_maskAmountText)가 금액을 못 알아본다.
function cbCountUpParts(text){
  const m=String(text==null?'':text).match(/^(\D*?)(\d[\d,]*)(\.\d+)?(\D*)$/);
  if(!m) return null;
  const dec=m[3]?m[3].length-1:0, num=Number(m[2].replace(/,/g,'')+(m[3]||''));
  if(!Number.isFinite(num)||num===0) return null;
  return {pre:m[1], num, dec, post:m[4]};
}
function cbCountUpText(parts,p){
  const eased=1-Math.pow(1-Math.min(1,Math.max(0,p)),4), from=Number(parts.from)||0;
  return parts.pre+(from+(parts.num-from)*eased).toLocaleString('en-US',{minimumFractionDigits:parts.dec,maximumFractionDigits:parts.dec})+parts.post;
}
const CB_COUNT_UP_MS=600;   // is-entering(CB_ENTER_MS) 안에 끝난다
function cbCountUp(id){
  if(typeof requestAnimationFrame!=='function') return;
  if(typeof _amountPrivacyEnabled!=='undefined'&&_amountPrivacyEnabled) return;
  if(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const v=document.getElementById('view-'+id); if(!v) return;
  const items=[];
  // [data-count-up] 은 홈 총액·배당 합계 같은 큰 숫자, data-count-from 이 있으면 그 값에서 시작한다(리스크 점수 100 → 지금 점수).
  v.querySelectorAll('.holdings-kpi>b,[data-count-up]').forEach(el=>{
    if(el.childNodes.length!==1||el.firstChild.nodeType!==3) return;
    const parts=cbCountUpParts(el.textContent); if(!parts) return;
    const from=Number(el.dataset&&el.dataset.countFrom); if(Number.isFinite(from)&&from>0) parts.from=from;
    items.push({el,parts,final:el.textContent});
  });
  if(!items.length) return;
  const t0=performance.now();
  const tick=now=>{
    const p=(now-t0)/CB_COUNT_UP_MS, done=p>=1||_amountPrivacyEnabled;
    let alive=false;
    items.forEach(x=>{ if(!x.el.isConnected) return; alive=true; x.el.textContent=done?x.final:cbCountUpText(x.parts,p); });
    if(alive&&!done) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
// 화면을 옮길 때만 지우는 화면 안 상태(표 정렬·달력에서 고른 날·펼친 계좌 등).
// 같은 화면을 다시 그릴 때(시세 갱신·소유주 변경)는 유지된다.
function cbResetViewState(){
  if (typeof _cbTaxHold!=='undefined') _cbTaxHold=null;   // 실현손익 '보유 반영' 선택 — 다른 화면에 갔다 오면 다시 고른다
  if (typeof _calDay!=='undefined') _calDay=null;
  if (typeof _calOpen!=='undefined') _calOpen.clear();   // 일정 '이 달의 일정' 펼친 묶음
  if (typeof _acctOpen!=='undefined') _acctOpen=new Set();
  if (typeof _cbDivOpen!=='undefined') _cbDivOpen=new Set();   // 배당 표 펼친 줄
  if (typeof _cbGiftTab!=='undefined') _cbGiftTab='child';   // 가족 증여 자세히 보기 탭
  if (typeof _cbTaxMonthOpen!=='undefined') _cbTaxMonthOpen=null;   // 실현손익 내역 달 묶음 펼침
  if (typeof _finMcSel!=='undefined') _finMcSel=null;   // 목표 달성 확률 — 고른 목표(가정 수익률은 설정이라 둔다)
  if (typeof _finTsellOpen!=='undefined') _finTsellOpen.clear();   // 리밸런싱 '세금이 적은 순서' 펼친 자산군
  if (typeof _etfExpOwner!=='undefined') _etfExpOwner=null;   // ETF 속 종목 — 소유주 비중 창
  if (typeof _chsPrac!=='undefined') _chsPrac=null;   // 차트 연습 — 다른 화면에 가면 끝낸다(점수는 저장하지 않는다)
  _cdashSoonOpen={};        // 홈 '앞으로 2주' 묶은 줄 펼침
  if (typeof _cbPerfMoreOpen!=='undefined') _cbPerfMoreOpen=false;   // 성과 기간별 표 펼침
  if (typeof _cbDivShowAll!=='undefined') _cbDivShowAll=false;   // 배당 표 '전체 N종목 보기'
  _cbTableSort={};
  if (typeof _sortState!=='undefined') _sortState={};   // 보유 목록 표 정렬(script.js)
}
switchView = function(id, btn){
  if (_cbNoteOpen) cbNoteClose(false);
  id=navResolve(id);
  // 로딩 중 다른 화면으로 가면 뼈대만 걷는다(진행 줄은 남는다). initDashboard 가 처음 여는 홈(cdash)은 제외.
  if (id!=='cdash' && typeof bootReveal==='function') bootReveal();
  const _prevView=document.querySelector('.view-section.active')?.id?.replace('view-','');
  if (_prevView && _prevView!==id) cbResetViewState();
  navPrepare(id);
  ['cb-perf-tip','cb-div-bar-tip','table-float-tip'].forEach(tipId=>{
    const tip=document.getElementById(tipId);
    if(tip){ tip.style.display='none'; tip._anchor=null; }
  });
  if (!CB_VIEWS[id]){
    // 레거시 화면도 Cobalt 페이지와 같이 제목 옆 소제목을 채운다 — 비어 있으면 헤더가 페이지마다 들쭉날쭉해 보인다.
    _cobaltActive=null; cbSetHead(CB_LEGACY_SUB[id] || null, null);
    _cbOrigSwitchView(id, btn);
    navSync(id);
    cbMarkEntering(id);
    cbCountUp(id);
    return;
  }
  _cobaltActive = id;
  try{ if (typeof closeSidebar==='function') closeSidebar(); }catch(e){}
  // 데이터 상태는 사이드바 푸터 버튼에서 열리므로 활성 표시 초기화 대상에 함께 넣는다.
  document.querySelectorAll('.menu-btn,.footer-status-btn').forEach(b=>{
    b.classList.remove('active');
    b.removeAttribute('aria-current');
  });
  const mbtn = btn || document.getElementById('menu-' + (id==='cdash' ? 'dashboard' : id));
  if (mbtn && mbtn.classList){ mbtn.classList.add('active'); mbtn.setAttribute('aria-current','page'); }
  document.querySelectorAll('.view-section').forEach(v=>v.classList.remove('active'));
  const v = document.getElementById('view-'+id); if(v) v.classList.add('active');
  cbMarkEntering(id);
  const title = document.getElementById('main-title'); if (title) title.textContent = CB_TITLES[id];
  ['owner-tabs-container','cf-owner-bar','bubble-owner-bar'].forEach(x=>{
    const e=document.getElementById(x); if(e) e.style.display='none';
  });
  if (id==='divm') cbVerifyDividendDataOnOpen();
  if (id==='perf2') cbVerifyPerfOwnersOnOpen();
  try{ CB_VIEWS[id](); }catch(e){ console.error('[cobalt render]', e); }
  cbCountUp(id);
  if(id==='etf2')etfRefreshOnOpen();
  navSync(id);
  if(typeof _recordViewHistory==='function') _recordViewHistory(id);
};

// 데이터 변경/갱신 시 활성 페이지 재렌더
const _cbOrigChangeOwner = changeOwner;
changeOwner = function(owner, btn){
  _cbOrigChangeOwner(owner, btn);
  cbRerender();
  const active=document.querySelector('.view-section.active')?.id.replace('view-','');
  const group=navGroup(active);if(group)document.getElementById('main-title').textContent=group.title;
};
// 자산 내역에서 추가/수정/삭제 → KV 저장이 일어나면 활성 페이지(대시보드 등)에 즉시 반영
const _cbOrigSaveAssets = saveAssetsToKV;
saveAssetsToKV = async function(){
  const r = await _cbOrigSaveAssets();
  // 자산 원장 저장 직후 오늘 스냅샷도 메모리에서 다시 계산해 요약 KPI와
  // 순자산 차트의 마지막 점이 서로 다른 금액을 가리키지 않게 한다.
  // 일부러 메모리만 갱신한다(saveNetWorthSnapshot 아님) — 자산을 고칠 때마다 ext_data 를
  // 쓰면 KV 개정번호가 불필요하게 튄다. KV 의 오늘 값은 다음 접속 때 initDashboard 의
  // saveNetWorthSnapshot() 이 원장에서 다시 계산해 덮으므로 스스로 맞춰진다.
  if(r?.ok && window._kvLoadState?.ext==='ready' && typeof updateNetWorthSnapshot==='function'){
    updateNetWorthSnapshot();
  }
  cbRerender();
  return r;
};
// 초기 KV 로드 완료 시에도 대시보드 재렌더 (시세 갱신 실패 시에도 보유 자산은 표시)
const _cbOrigLoadAssets = loadAssetsFromKV;
loadAssetsFromKV = async function(){
  let r;
  try{ r=await _cbOrigLoadAssets(); }
  catch(e){ r={ok:false,error:e?.message||'투자자산 원장 로드 실패'}; }
  if(typeof finMarkFresh==='function') finMarkFresh('assets','투자자산 원장','Vercel KV',r?.ok===true,r?.ok?(r.detail||`${(pfolioData||[]).length}개 항목 로드`):(r?.error||'로드 실패'));
  cbRerender();
  return r;
};
const _cbOrigLoadExt = loadExtDataFromKV;
loadExtDataFromKV = async function(){
  let r;
  try{ r=await _cbOrigLoadExt(); }
  catch(e){ r={ok:false,error:e?.message||'확장 데이터 로드 실패'}; }
  // 데이터 상태는 ext_data와 분리된 작은 KV 키에서 읽는다. 실패해도 핵심 재무 데이터 로드는 유지한다.
  if(typeof finLoadFreshnessFromKV==='function'){
    try{ await finLoadFreshnessFromKV(); }
    catch(e){ console.warn('[data freshness load]',e); }
  }
  if(typeof finMarkFresh==='function') finMarkFresh('ext','재무계획·현금흐름','Vercel KV',r?.ok===true,r?.ok?(r.detail||'확장 데이터 로드 완료'):(r?.error||'로드 실패'));
  cbRerender();
  return r;
};
const _cbOrigFetchDivData = fetchDivData;
fetchDivData = async function(...args){
  let r;
  try{ r=await _cbOrigFetchDivData(...args); }
  catch(e){ r={ok:false,error:e?.message||'배당 데이터 조회 실패'}; }
  if(typeof finMarkFresh==='function') finMarkFresh('dividends','배당 데이터','KRX · Yahoo · 네이버 증권',r?.ok===true,r?.ok?(r.detail||`${r?.count??Object.keys(window._divDataCache||{}).length}개 티커 캐시`):(r?.error||'조회 실패'));
  cbRerender();
  return r;
};
const _cbOrigFetchBenchmarkData = fetchBenchmarkData;
fetchBenchmarkData = async function(...args){
  let r;
  try{ r=await _cbOrigFetchBenchmarkData(...args); }
  catch(e){ r={ok:false,error:e?.message||'벤치마크 조회 실패'}; }
  if(typeof finMarkFresh==='function') finMarkFresh('benchmark','성과 벤치마크','시장 지수 데이터',r?.ok===true,r?.ok?(r.detail||'기간별 데이터 로드'):(r?.error||'조회 실패'));
  if(_cobaltActive==='perf2') cbRerender();
  return r;
};
// 테마 전환 시 활성 페이지 재렌더 — 인라인으로 해석된 테마 색(hex)을 새 테마 기준으로 다시 계산
const _cbOrigSetTheme = setTheme;
setTheme = function(mode){
  _cbOrigSetTheme(mode);
  cbRerender();
};

// 새로고침 결과를 데이터 상태 센터와 연결한다.
const _cbOrigLiveRefresh = liveRefresh;
liveRefresh = async function(...args){
  let r;
  try{ r=await _cbOrigLiveRefresh(...args); }
  catch(e){ r={ok:false,error:e?.message||'시세 조회 실패'}; }
  const stale=Number(r?.stale??(pfolioData||[]).filter(i=>i&&i._priceStale).length);
  if(typeof finMarkFresh==='function') finMarkFresh('prices','시장 시세','국내 네이버(장중 지금 가격) · 해외 Yahoo 직전 종가 · 코인 업비트',r?.ok===true,r?.ok?(r.detail||'등록 자산 최신 상태'):(r?.error||(stale?`${stale}개 최신 확인 필요`:'조회 실패')));
  return r;
};
const _cbOrigRefreshPyData = refreshPyData;
refreshPyData = async function(...args){
  let r;
  try{ r=await _cbOrigRefreshPyData(...args); }
  catch(e){ r={ok:false,error:e?.message||'환율·금 시세 조회 실패'}; }
  if(typeof finMarkFresh==='function') finMarkFresh('rates','환율·금 시세','네이버(하나은행 고시) · KRX 금시장',r?.ok===true,r?.ok?(r.detail||'환율·금 시세 로드'):(r?.error||r?.detail||'조회 실패'));
  return r;
};

// 리스크 페이지에 들어갈 때까지 기다리지 않고 앱을 열자마자 최신 ETF 스냅샷을 확인한다.
cbEnsureEtfHoldings();

// ── ⓘ 는 '용어'에만(2026-12-06 Eddie 'AI 티' 점검 시안 2 '진행해줘') ──
// 예전엔 말풍선이 달린 글자마다 ⓘ 가 붙어 한 화면에 26개까지 보였다. 이제 계산법을 알아야 읽히는 용어(CB_TIP_TERMS)에만 남기고,
// '투자자산'·'오늘 손익'처럼 뜻이 뻔한 이름과 표 줄 안 값 옆(금액·'공제 적용' 등)은 아이콘을 뺀다(.tip-plain).
// 아이콘만 빼는 것이라 마우스를 올리면 나오는 설명은 그대로다. 화면 함수마다 손대지 않고 여기 한 곳에서 판정한다.
const CB_TIP_TERMS = /샤프|변동성|낙폭|상관|기본공제|과세|배당세|ISA|연금|상대강도|피벗|ATR|ADR|PV|세액|공제|시가수익률|매입가 대비|순입금|평단|올해 수익률|리스크 점수|느는 속도|환율 효과|기여|세제|장내 차익|거래세|과세표준|참고율|손실 상계|평가손실|줄일 때 세금/;
function cbTipIconPlain(text, inRow){
  const t = String(text || '').trim();
  if (inRow && /[0-9₩]|적용|과세이연/.test(t)) return true;
  return !CB_TIP_TERMS.test(t);
}
function cbTipIconSweep(){
  document.querySelectorAll('span[data-tip],small[data-tip],em[data-tip]').forEach(e => {
    const inRow = !!e.closest('tbody tr,[class*="-row"],li') && !e.closest('[class*="head"],thead');
    e.classList.toggle('tip-plain', cbTipIconPlain(e.textContent, inRow));
  });
}
(function cbTipIconWatch(){
  if (typeof MutationObserver === 'undefined' || !document.body) return;
  let queued = false;
  const run = () => { queued = false; cbTipIconSweep(); };
  cbTipIconSweep();
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } })
    .observe(document.body, { subtree:true, childList:true });
})();
// ── 미끄러지는 선택 표시(2026-12-09 사용자 결정 — 디자이너 리뷰 인터랙션 시안 '마음에 들어') ──
// 기간·보기 버튼(.pro-seg)과 머리줄 소유주 버튼(.owner-tabs·#cf-owner-bar·#bubble-owner-bar)의 선택 판이 누른 버튼으로 미끄러진다(--dur, --ease-out, 튕김 없음).
// 선택 판은 묶음의 첫 자식 <i class="seg-ind"> 하나이고, 묶음에 .seg-slide 가 붙으면 선택 버튼 자신의 바탕은 지운다(workspace-ui.css).
// 화면은 innerHTML 로 통째로 다시 그려지므로 누르는 순간(클릭 캡처) 판이 있던 자리를 적어 두었다가, 다시 그린 묶음에서 그 자리 → 새 자리로 옮긴다(FLIP).
// 움직이는 건 누를 때만이다 — 화면 들어가기·시세 갱신·소유주 잇기(navPrepare)처럼 누르지 않은 변화는 그 자리에 바로 놓는다.
// 숨은 묶음(코발트 화면의 #owner-tabs-container 등)은 재지 않고 판을 걷는다(다시 보일 때 버튼 자신의 바탕이 그대로 보이게).
const CB_SEG_SEL = '.pro-seg,#page-head .owner-tabs,#cf-owner-bar,#bubble-owner-bar';
let _cbSegPress = null;   // {key, from:{x,y,w,h}, t} — 누른 순간 판(없으면 선택 버튼)의 자리
// 묶음 이름 — 같은 화면의 같은 자리(머리줄/본문 · 화면 id · id · 이름표 · 몇째 묶음)면 다시 그려도 같은 묶음으로 본다
function cbSegKey(host){
  const view = document.querySelector('.view-section.active')?.id || '';
  const sib = host.parentElement ? [...host.parentElement.children].filter(c => c.matches(CB_SEG_SEL)).indexOf(host) : 0;
  return [host.closest('#page-head') ? 'head' : 'body', view, host.id || '', host.getAttribute('aria-label') || '', sib].join('|');
}
function cbSegOn(host){ return host.querySelector(':scope>.on,:scope>.active'); }
// 묶음 안쪽(테두리 안) 기준 자리 — 변형(움직이는 중의 판)도 보이는 그대로 잰다
function cbSegPos(el, host){
  const r = el.getBoundingClientRect(), h = host.getBoundingClientRect();
  return { x: r.left - h.left - host.clientLeft + host.scrollLeft, y: r.top - h.top - host.clientTop + host.scrollTop, w: r.width, h: r.height };
}
function cbSegPlace(ind, p){ ind.style.transform = `translate(${p.x}px,${p.y}px)`; ind.style.width = p.w + 'px'; ind.style.height = p.h + 'px'; ind._p = p; }
// 1단계(자리를 재지 않는다): 선택 버튼이 있는 묶음에 .seg-slide — 선택 버튼 자신의 바탕을 그리기 전에 붙여 판이 두 겹으로 보이지 않게
function cbSegMark(){
  document.querySelectorAll(CB_SEG_SEL).forEach(host => { if (cbSegOn(host) && !host.classList.contains('seg-slide')) host.classList.add('seg-slide'); });
}
// 2단계: 판을 선택 버튼 자리로. 누른 묶음이면 누르기 전 자리에서 미끄러지고, 아니면 바로 놓는다
function cbSegSync(){
  cbSegMark();
  const press = _cbSegPress && Date.now() - _cbSegPress.t < 1500 ? _cbSegPress : null;
  document.querySelectorAll(CB_SEG_SEL).forEach(host => {
    const on = cbSegOn(host);
    let ind = host.querySelector(':scope>.seg-ind');
    if (!on || !on.getClientRects().length) {   // 숨은 묶음 — 판을 걷어 다시 보일 때 버튼 자신의 바탕이 보이게
      if (ind) ind.remove();
      if (host.classList.contains('seg-slide')) host.classList.remove('seg-slide');
      return;
    }
    const to = cbSegPos(on, host), slide = !!press && press.key === cbSegKey(host);
    if (!ind) { ind = document.createElement('i'); ind.className = 'seg-ind'; ind.setAttribute('aria-hidden', 'true'); host.prepend(ind); cbSegPlace(ind, slide ? press.from : to); }
    const p = ind._p, same = p && Math.abs(p.x - to.x) < .5 && Math.abs(p.y - to.y) < .5 && Math.abs(p.w - to.w) < .5 && Math.abs(p.h - to.h) < .5;
    if (same) return;   // 아직 다시 그리기 전이면 누른 기록은 남겨 둔다
    if (slide) { _cbSegPress = null; ind.classList.remove('is-moving'); void ind.offsetWidth; ind.classList.add('is-moving'); }
    else ind.classList.remove('is-moving');
    cbSegPlace(ind, to);
  });
}
(function cbSegWatch(){
  if (typeof MutationObserver === 'undefined' || !document.body) return;
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; cbSegSync(); mo.takeRecords(); }); } };
  const mo = new MutationObserver(() => {
    // 누른 직후면 바로(다시 그린 묶음이 한 번도 그려지기 전에), 아니면 표시만 먼저 붙이고 자리는 한 프레임에 한 번
    if (_cbSegPress) cbSegSync(); else { cbSegMark(); later(); }
    mo.takeRecords();
  });
  mo.observe(document.body, { subtree:true, childList:true, attributes:true, attributeFilter:['class'] });
  document.addEventListener('click', e => {
    const b = e.target.closest?.('button'), host = b?.parentElement;
    if (!host || !host.matches(CB_SEG_SEL) || b.matches('.on,.active')) return;
    const on = cbSegOn(host); if (!on) return;
    const ind = host.querySelector(':scope>.seg-ind');
    _cbSegPress = { key: cbSegKey(host), from: cbSegPos(ind || on, host), t: Date.now() };
  }, true);
  // 창 폭·글꼴이 바뀌면 버튼 자리가 바뀐다 — 그 자리에 바로 다시 놓는다
  window.addEventListener('resize', later);
  document.fonts?.ready?.then(() => cbSegSync());
  cbSegSync();
})();
