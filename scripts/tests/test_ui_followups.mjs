#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const scriptSource = readSource('script.js')
const cobaltSource = readSource('cobalt.js')
const financeSource = fs.readFileSync(new URL('../../finance.js', import.meta.url), 'utf8')
const styleSource = fs.readFileSync(new URL('../../style.css', import.meta.url), 'utf8')
const workspaceSource = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
const indexSource = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const simulatorSource = fs.readFileSync(new URL('../../simulator.js', import.meta.url), 'utf8')
const dashboardPySource = fs.readFileSync(new URL('../../api/dashboard.py', import.meta.url), 'utf8')
const priceApiSource = fs.readFileSync(new URL('../../api/price.ts', import.meta.url), 'utf8')

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}') {
      depth--
      if (depth === 0) return source.slice(start, i + 1)
    }
  }
  throw new Error(`${name} 함수의 닫는 괄호를 찾을 수 없음`)
}

const sectorContext = {
  pfolioData: [
    { grp: '주식', owner: '본인', qty: 1, value: 331, sector: 'Index ETF' },
    { grp: '주식', owner: '본인', qty: 1, value: 569, sector: 'Technology' },
    { grp: '현금', owner: '본인', qty: 1, value: 100 },
  ],
  RATES: { USD: 1 },
  curRate:()=>1,
  _bubbleItemValueKRW: item => item.value,
  _gicsSector: item => item.sector,
  cbValKRW: item => item.value,
  CB_SEC_PALETTE: { light: ['#1', '#2'], dark: ['#4', '#5'] },
  CB_CLS: { crypto: { color: '#3' } },
}
vm.createContext(sectorContext)
vm.runInContext(extractFunction(cobaltSource, 'cbSectors'), sectorContext)
const sectorResult = sectorContext.cbSectors(true, null)
assert.equal(sectorResult.total, 1_000, '대시보드 섹터 비중 분모에 현금을 포함')
assert.equal(
  sectorResult.list.find(row => row.label === 'Index ETF').pct.toFixed(1),
  '33.1',
  '대시보드 INDEX ETF 비중을 비중 차트와 같은 전체 포트폴리오 분모로 계산',
)

const classificationContext = { window: { _krStocksDB: null } }
vm.createContext(classificationContext)
vm.runInContext(extractFunction(scriptSource, '_gicsSector'), classificationContext)
assert.equal(classificationContext._gicsSector({ name: 'TIME 미국나스닥100액티브', tkr: '426030' }), 'Index ETF', 'TIME 지수 ETF 분류')
assert.equal(classificationContext._gicsSector({ name: '2x Ether ETF', tkr: 'ETHU' }), 'Sector ETF', '가상자산 레버리지 ETF를 섹터 ETF로 분류')
assert.equal(classificationContext._gicsSector({ name: 'Global X Robotics & AI ETF', tkr: 'BOTZ' }), 'Sector ETF', 'GLOBAL 문구만으로 테마 ETF를 지수 ETF로 오인하지 않음')
assert.equal(classificationContext._gicsSector({ name: '와이지엔터테인먼트', tkr: '122870' }), 'Communications Services', '엔터테인먼트 종목을 커뮤니케이션 서비스로 분류')
assert.equal(classificationContext._gicsSector({ name: 'TIME MACHINE CO', tkr: 'TMCO' }), 'Other', '일반 종목명의 TIME 단어를 ETF로 오인하지 않음')

const dividendContext = {
  window: { _divHistoryRawCache: {} },
  cbStrip: ticker => String(ticker || '').toUpperCase(),
  cbRate: () => 1,
  cbNiceStep: () => 100,
  cbTaxAxisLab: value => String(value),
  cbKrw: value => `₩${Math.round(value).toLocaleString('ko-KR')}`,
  cbNoteBtn: (k, h) => `<button class="cb-note-btn">읽는 법</button><template class="cb-note-body">${h}</template>`, cbEsc: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  cbEscWrap: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  cssVar: (_name, fallback) => fallback,
  _cbDivMonthFilter: null,
  _cbDivOwner: '전체',
  cbOwnerColor: () => '#999',
}
vm.createContext(dividendContext)
for (const name of ['cbAmtGridSvg', 'cbAxisTicks', 'cbDefaultDivMonths', 'cbAddDivMonthDetail', 'cbDivMonthlyForYear', 'cbDivShortWon', 'cbDivMonthName', 'cbDivMonthsHtml', 'cbDivMapRows', 'cbDivMapHtml']) {
  vm.runInContext(extractFunction(cobaltSource, name), dividendContext)
}
vm.runInContext(extractFunction(scriptSource, 'shortWon'), dividendContext)
// 짧은 금액 표기는 한 벌(shortWon) — 배당 막대 위 금액과 현금 흐름 구성 목록이 같은 모양이어야 한다
assert.equal(dividendContext.cbDivShortWon(265000), '26.5만')
assert.equal(dividendContext.shortWon(125_000_000), '1억 2,500만')
assert.equal(dividendContext.shortWon(8000), '8,000원')
assert.equal(dividendContext.shortWon(-3_400_000), '−340만')
assert.match(cobaltSource, /function cbDivShortWon\(v\)\{ return shortWon\(v\); \}/)
assert.match(scriptSource, /function cfShortWon\(v\)\{ return shortWon\(v\); \}/)
const dividendList = [
  { i: { owner: '본인', name: 'VOO', cur: 'KRW' }, tkr: 'VOO', title: 'Vanguard S&P 500 ETF', d: { months: [0] }, incomeKRW: 100 },
  { i: { owner: '아내', name: 'VOO', cur: 'KRW' }, tkr: 'VOO', title: 'Vanguard S&P 500 ETF', d: { months: [0] }, incomeKRW: 200 },
]
const divCal = dividendContext.cbDivMonthlyForYear(dividendList, String(new Date().getFullYear()))
assert.equal(divCal.monthAmt[0], 300, '월별 배당 합계 계산')
assert.equal(divCal.monthDetails[0].length, 2, '전체 모드 월별 배당 상세는 같은 종목도 소유주별로 분리')
assert.deepEqual(Array.from(divCal.monthDetails[0], row => [row.owner, row.amount]), [['아내', 200], ['본인', 100]], '월별 종목 배당에 소유주와 금액 보존')
// 12달 달력(2026-12-02 재설계 — 예전 SVG 막대 cbDivCalendarSvg 를 대신한다): 달마다 진짜 버튼(막대 + 금액 + 받는 종목)
const divMonths = dividendContext.cbDivMonthsHtml(divCal, -1)
{
  // 올해 예상: 이번 달부터 남은 달은 빗금(is-future), 이번 달 강조(is-now). 지난 연도(-1)는 구분하지 않는다.
  const amt = Array(12).fill(100)
  const det = Array.from({ length: 12 }, () => [])
  const hatched = dividendContext.cbDivMonthsHtml({ monthAmt: amt, monthDetails: det }, 10)
  const desk = hatched.slice(0, hatched.indexOf('class="cb-divm-list"'))
  assert.equal((desk.match(/class="cb-divm-m[^"]*is-future/g) || []).length, 2, '11·12월(이번 달부터)만 빗금')
  assert.equal((desk.match(/class="cb-divm-m[^"]*is-now/g) || []).length, 1, '이번 달 강조')
  const plain = dividendContext.cbDivMonthsHtml({ monthAmt: amt, monthDetails: det }, -1)
  assert.doesNotMatch(plain, /is-future|is-now/, '지난 연도·내년 그래프는 구분하지 않음')
  assert.match(cobaltSource, /const divNowMonth = \(!cal\.actual && year===nowY\) \? new Date\(\)\.getMonth\(\) : -1;/, '올해 예상 그래프에서만 이번 달을 표시')
  assert.match(cobaltSource, /빗금은 이번 달부터 앞으로 받을 추정\(12달 모두 추정\)/, '지난 달을 받은 금액으로 오해하지 않게 모두 추정이라고 적음')
}
assert.match(divMonths, /onmousemove="cbDivBarHover\(event,0\)"/, '배당 달에 종목별 상세 호버 연결')
assert.match(divMonths, /onclick="cbDivMonthPick\(0\)"/, '배당 달 클릭을 월별 종목 필터에 연결')
assert.match(divMonths, /data-div-month="1" aria-pressed="false"[^>]*disabled>/, '배당 없는 달은 누를 수 없다')
{
  // PC: 달 막대 아래 종목 × 달 점 지도(2026-12-09 '4화면 전부 넣기' — 12-07 달별 이름표 한 줄을 대신한다).
  // 줄 = 사람별 종목(큰 순서), 칸 = 달, 점 넓이 = 그 달 받는 돈. 휴대폰 목록은 이름표 한 줄 그대로.
  const desk = divMonths.slice(0, divMonths.indexOf('class="cb-divm-list"'))
  const mobile = divMonths.slice(divMonths.indexOf('class="cb-divm-list"'))
  assert.match(desk, /class="cb-divm-cal has-map"/, '점 지도가 있으면 달력 격자가 이름 칸 + 12달')
  assert.doesNotMatch(desk, /cb-divm-who/, 'PC 달 막대 아래 이름표 줄은 점 지도로 바뀌었다')
  const rowsHtml = desk.match(/<div class="cb-divm-maprow"[\s\S]*?<\/div>/g) || []
  assert.equal(rowsHtml.length, 2, '같은 종목도 사람마다 한 줄(아내 · 본인)')
  assert.match(rowsHtml[0], /<b>VOO<\/b><small>아내<\/small>/, '큰 줄이 위, 미국 종목은 티커, 가족 전체면 사람 이름 글자')
  assert.equal((rowsHtml[0].match(/class="cb-divm-mapc/g) || []).length, 12, '줄마다 12칸')
  assert.match(rowsHtml[0], /data-tip="1월 · VOO · 아내 · ₩200"><i style="--d:22px">/, '가장 큰 점 22px, 설명은 달 · 종목 · 사람 · 금액')
  assert.match(rowsHtml[1], /<i style="--d:16px">/, '점 넓이 = 금액의 제곱근(100 은 200 의 0.71배 → 16px)')
  assert.match(rowsHtml[0], /aria-hidden="true"/, '점 지도는 그림 — 읽는 값은 막대 버튼·아래 표에 있다')
  assert.match(mobile, /<span class="cb-divm-who" title="[^"]*">VOO<\/span>/, '휴대폰 목록 이름표는 이름만(미국은 티커, 한국·일본은 이름) — 사람 색 점은 없앴다(2026-12-09 소유주 A안)')
  // 달을 고르면 그 달 칸만 진하게
  const picked = dividendContext.cbDivMapHtml(dividendContext.cbDivMapRows(divCal.monthDetails), -1, 0)
  assert.match(picked, /class="cb-divm-mapc is-sel"/)
  assert.match(picked, /class="cb-divm-mapc is-dim is-none"/)
  assert.equal(dividendContext.cbDivMapHtml([], -1, null), '', '받는 종목이 없으면 지도 없음')
}
{
  const amt = [0, 120000, 0, 265000, 0, 80000, 0, 0, 0, 0, 0, 0]
  const html = dividendContext.cbDivMonthsHtml({ monthAmt: amt, monthDetails: Array.from({ length: 12 }, () => []) }, -1)
  assert.match(html, /<em class="cb-num">26\.5만<\/em><i style="height:96px"><\/i>/, '가장 큰 달이 막대 높이 기준')
  assert.match(html, /<em class="cb-num">12만<\/em><i style="height:43px"><\/i>/, '막대 높이는 최대 달 대비')
}
{
  // 작년 실제(2026-12-06) — 점선 테두리는 같은 눈금(둘 중 큰 값이 96px), ▲▼ 비교는 세후 기준(cmp)일 때만
  const amt = [0, 120000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], prev = Array(12).fill(0); prev[1] = 240000
  const det = Array.from({ length: 12 }, () => [])
  const withCmp = dividendContext.cbDivMonthsHtml({ monthAmt: amt, monthDetails: det }, -1, { amt: prev, cmp: true })
  assert.match(withCmp, /<i style="height:48px"><\/i><span class="cb-divm-ghost" style="height:96px"/, '작년이 더 크면 작년이 눈금 기준')
  assert.match(withCmp, /cb-divm-yoy is-dn">▼50%/, '작년 같은 달보다 50% 적음')
  const noCmp = dividendContext.cbDivMonthsHtml({ monthAmt: amt, monthDetails: det }, -1, { amt: prev, cmp: false })
  assert.doesNotMatch(noCmp, /cb-divm-yoy/, '세전 예상과 세후 입금은 % 로 견주지 않는다')
  assert.match(noCmp, /cb-divm-ghost/)
}
assert.match(workspaceSource, /\.cb-divm-bar>i\{[^}]*background:var\(--div-bar\)\}/, '배당 막대는 손익색(--up)이 아닌 배당 전용 색')
assert.match(fs.readFileSync(new URL('../../style.css', import.meta.url), 'utf8'), /--div-bar:#3f7f62[\s\S]*--div-bar:#d8d6d0/, '라이트·다크 배당 막대 색 토큰')

const cashContext = {
  cfDeletedKeys: [],
  autoTransferData: [{ id: 7, skipMonths: [] }],
  saveCfDeletedKeys: () => {},
  saveAutoTransfers: () => {},
}
vm.createContext(cashContext)
for (const name of ['cfDeletionKey', 'rememberCfDeletion']) {
  vm.runInContext(extractFunction(scriptSource, name), cashContext)
}
assert.equal(
  cashContext.rememberCfDeletion({ divKey: 'div_VOO_본인_일반_2026_7' }),
  'div:div_VOO_본인_일반_2026_7',
  '삭제한 자동 배당 키를 기억',
)
cashContext.rememberCfDeletion({ atId: 7, date: '2026-07-15' })
assert.deepEqual(Array.from(cashContext.autoTransferData[0].skipMonths), ['2026-07'], '삭제한 자동이체 월을 건너뛰기로 기록')
assert.match(scriptSource, /cfDeletedKeys\.some\(key=>\{[\s\S]*raw===divKey[\s\S]*_normDivKey\(raw\)===legacyNorm/, '페이지 재진입 시 신규·구형 삭제 키 모두 자동 배당 재생성 차단')
assert.match(scriptSource, /rememberCfDeletion\(item\)[\s\S]*await saveExtDataToKV\(\)/, '삭제 상태를 원격 확장 데이터까지 저장')
assert.match(
  scriptSource,
  /arrayFields\.forEach\(key=>\{normalized\[key\]=owns\(key\)\?data\[key\]:\[\];\}\)[\s\S]*cfData=_normalizeCfRows\(normalized\.cfData\)/,
  '빈 현금 흐름 배열과 누락 필드를 원격 정본 기준으로 복원',
)

assert.match(styleSource, /#owner-tabs-container\.holdings-owner-tabs\{margin-left:auto!important;margin-right:0!important/, '자산 내역 소유주 탭 우측 정렬')
assert.match(styleSource, /\.table-float-tip\{[\s\S]*position:fixed/, '전역 툴팁을 스크롤 컨테이너 밖 고정 레이어로 표시')
assert.match(scriptSource, /closest\?\.\('\[data-tip\]'\)/, '모든 페이지 data-tip을 body 포털 툴팁으로 연결')
assert.doesNotMatch(styleSource, /\[data-tip\]\{[^}]*border-bottom:1px dashed/, "용어 툴팁은 점선 밑줄 대신 ⓘ 표식");
assert.match(styleSource, /:is\(span,small,em\)\[data-tip\][^{]*::after\{content:"ⓘ"/, "글자형 툴팁에 ⓘ 표식");
assert.match(styleSource, /\.cb-thead,\s*\.pt-table th\{[\s\S]*font-family:var\(--font-ui\)/, '페이지별 칼럼명 폰트를 자산 내역과 통일')
// 성과 프로 틀(2026-12-06 사용자 결정) — '한 줄 결승선'·숫자 카드 6장은 없앴다. 자세한 검사는 test_pro_dashboard.mjs
assert.doesNotMatch(cobaltSource + styleSource, /cb-perf-card-grid|cb-perf-card\b|cbPerfHeroHtml|cb-perf-dots/, '예전 숫자 카드·결승선 점 그림은 다시 넣지 않는다')
assert.match(cobaltSource, /지금 보유 종목을 그 기간 내내 들고 있었다고 가정/, '백캐스트(지금 보유를 그 기간 내내 들고 있었다고 가정)임을 밝힌다')
assert.match(cobaltSource, /const entities = \[\s*\{key:'S&P 500'[^\n]*\n\s*\{key:'KOSPI'[^\n]*\n\s*\.\.\.OWNERS\.map/, '비교 지수(S&P 500 → KOSPI)를 소유주보다 앞에 두고, 성과 데이터 유무와 무관하게 모든 소유주 카드·범례 유지(2026-11-25 사용자 결정)')
assert.match(cobaltSource, /if \(id==='perf2'\) cbVerifyPerfOwnersOnOpen\(\)/, '성과 비교 진입 때 누락 소유주 데이터 재검증')
assert.match(styleSource, /\.cb-perf-detail-grid\{display:grid;grid-template-columns:minmax\(0,1fr\)/, '성과 비교 하단은 한 표(2026-11-17 3차 — 좌우 두 표는 순위를 눈으로 맞춰야 했다)')
assert.equal((cobaltSource.match(/<div class="cb-perf-detail-table">/g) || []).length, 1, '수익률 표는 하나')
assert.match(cobaltSource, /const sortedRows = rows\.slice\(\)\.sort\(\(a,b\)=>\{\s*if \(a\.e\.isBench!==b\.e\.isBench\) return a\.e\.isBench\?-1:1;[\s\S]*?return bv-av;/, '수익률 표는 비교 지수 두 줄을 맨 위에 고정하고, 소유주는 선택 기간 수익률 높은 순(값 없는 줄은 끝)')
assert.match(cobaltSource, /\$\{cbPerfBarHtml\(r\.vals\[tfIdx\], perfBarMax, r\.e\.color\)\}/, '선택 기간 수익률 막대 칸')
{
  const perfCtx = {}
  vm.createContext(perfCtx)
  for (const name of ['cbPerfBarHtml', 'cbPerfTickIdx', 'cbSpreadLabels']) vm.runInContext(extractFunction(cobaltSource, name), perfCtx)
  assert.match(perfCtx.cbPerfBarHtml(10, 20, '#5b9bff'), /left:50\.00%;width:25\.00%/, '이익 막대는 0(가운데)에서 오른쪽으로')
  assert.match(perfCtx.cbPerfBarHtml(-20, 20, '#5b9bff'), /left:0\.00%;width:50\.00%/, '손실 막대는 0에서 왼쪽으로, 최대 절댓값이면 끝까지')
  assert.doesNotMatch(perfCtx.cbPerfBarHtml(null, 20, '#000'), /<i /, '값이 없으면 막대를 그리지 않음')
  assert.deepEqual(Array.from(perfCtx.cbPerfTickIdx(250)), [0, 50, 100, 149, 199, 249], '일별 250점에서 날짜 눈금은 6개만 고른 간격으로')
  assert.deepEqual(Array.from(perfCtx.cbPerfTickIdx(5)), [0, 1, 2, 3, 4], '점이 적으면 모두 표시')
  const spread = Array.from(perfCtx.cbSpreadLabels([100, 102, 101, 50], 14, 10, 210))
  const sorted = spread.slice().sort((a, b) => a - b)
  for (let k = 1; k < sorted.length; k++) assert.ok(sorted[k] - sorted[k - 1] >= 13.99, '선 끝 이름표는 최소 간격만큼 벌어짐')
  assert.ok(Array.from(perfCtx.cbSpreadLabels([205, 206, 207], 14, 10, 210)).every(y => y <= 210), '아래쪽 끝을 넘으면 통째로 올림')
}
assert.match(scriptSource, /const indices = Array\.from\(\{length:n\}, \(_,i\)=>i\);/, 'JS 벤치마크 폴백은 모든 거래일을 보낸다(6등분 샘플링 금지)')
assert.doesNotMatch(scriptSource, /Math\.floor\(n\/6\)/, 'JS 폴백에 6등분 샘플링이 남지 않음')
assert.match(dashboardPySource, /\n\s*indices = list\(range\(n\)\)\n/, '서버 벤치마크도 모든 거래일을 보낸다(JS 폴백과 같은 규칙)')
assert.doesNotMatch(dashboardPySource, /n \/\/ 6/, '서버에 6등분 샘플링이 남지 않음')
assert.match(cobaltSource, /cbPerfTickIdx\(N\)\.map/, '날짜 눈금은 고른 간격 몇 개만')
assert.match(cobaltSource, /<div class="cb-chart-scroll"><div class="cb-perf-plot">[\s\S]*?cbMultiLineSvg\(seriesArr, 1100, 220\)[\s\S]*?class="cb-perf-xaxis"[\s\S]*?<\/div><\/div>/, '성과 그래프·날짜 눈금은 휴대폰 가로 스크롤 틀 안에 함께 있다')
assert.match(workspaceSource, /@media\(max-width:768px\)\{\s*\.cb-perf-plot\{min-width:1040px\}\s*\}/, '휴대폰: 성과 그래프는 줄이지 않고 옆으로 밀어 본다')
assert.doesNotMatch(cobaltSource, /rows\.find\(r=>r\.e\.key==='KOSPI'\), rows\.find\(r=>r\.e\.key==='아내'\)/, '좌우 두 표로 나누던 고정 배치를 남기지 않음(선택 기간 수익률 순 한 표)')
assert.match(cobaltSource, /<div class="cb-perf-detail-table">[\s\S]*<div class="cb-perf-detail-row\$\{r\.e\.isBench\?' is-bench':''\}"/, '성과 비교 하단 기존 표 행 구조 유지(벤치마크 줄은 is-bench 표시)')
assert.match(cobaltSource, /<span><span data-tip="같은 기간 S&P 500 수익률과의 차이[\s\S]*>S&amp;P 500 대비<\/span><\/span>/, "성과 비교 초과수익 칼럼은 'S&P 500 대비'(2026-11-25)")
assert.match(cobaltSource, /const isBase = e\.key==='S&P 500';\s*const alpha = \(!isBase && rv!=null && spSel!=null\) \? rv-spSel : null;/, 'KOSPI 줄도 S&P 500 대비 차이를 적는다 — 지수 줄이라고 비우지 않는다')
assert.match(cobaltSource, /r\.isBase\?'기준'/, "S&P 500 자기 줄은 '기준'")
// 홈(2026-12-06 프로 틀): 지표 줄 30일 스파크 · 투자자산 추이(기간 버튼) · 확인할 것 · 앞으로 2주. 기여 TOP·섹터 타일 지도·도넛은 없앴다(사용자 결정).
assert.doesNotMatch(cobaltSource, /cbContribRank|cbTreemapLayout|cbDonutSvg|평가손익 기여 TOP|cbDashSecToggle|cbDashAllocToggle/, '기여 TOP·섹터 지도·도넛은 다시 넣지 않는다')
assert.match(cobaltSource, /const t30=cbInvestTrend\(hist, ownerF, new Date\(\), 30\);[\s\S]*const tr=cbInvestTrend\(hist, ownerF, new Date\(\), days\|\|36600\);/, '추이는 이미 쌓이는 일별 기록을 소유주 필터대로')
{
  const tCtx = { Math, Number, Array, Date, finLocalDateKey: d => d.toISOString().slice(0, 10), finSnapshotInvestment: e => e.portfolio ?? null, finSnapshotOwnerInvestment: (e, o) => e.portfolioByOwner?.[o] ?? null }
  vm.createContext(tCtx)
  vm.runInContext(extractFunction(cobaltSource, 'cbInvestTrend'), tCtx)
  const today = new Date('2026-11-23T03:00:00Z')
  const hist = [{ date: '2026-10-01', portfolio: 1 }, { date: '2026-10-25', portfolio: 100, portfolioByOwner: { 본인: 60 } }, { date: '2026-11-22', portfolio: 103.6, portfolioByOwner: { 본인: 50 } }, { date: '2026-11-10', portfolio: 101 }]
  const t = tCtx.cbInvestTrend(hist, null, today)
  assert.deepEqual([t.first.date, t.last.date, t.pts.length], ['2026-10-25', '2026-11-22', 3], '30일 안의 기록만, 날짜순')
  assert.ok(Math.abs(t.change - 3.6) < 1e-9 && Math.abs(t.pct - 0.036) < 1e-9)
  assert.equal(tCtx.cbInvestTrend(hist, '본인', today).change, -10, '소유주별 기록')
  assert.equal(tCtx.cbInvestTrend([hist[2]], null, today), null, '기록이 하나면 그리지 않는다')
  // 그래프 십자선: 마우스 x 에 가장 가까운 점을 고른다
  vm.runInContext(extractFunction(cobaltSource, 'cbProNearest'), tCtx)
  const hp = [{ x: 0 }, { x: 50 }, { x: 100 }]
  assert.deepEqual([tCtx.cbProNearest(hp, 10), tCtx.cbProNearest(hp, 30), tCtx.cbProNearest(hp, 90), tCtx.cbProNearest([], 50)], [0, 1, 2, -1], '십자선은 가장 가까운 날')
}
assert.match(cobaltSource, /class="pro-chart" data-chart="home" onmousemove="cbProHover\(event,'home'\)" onmouseleave="cbProHover\(null,'home'\)"/, '홈 추이 그래프에 마우스를 올리면 십자선과 날짜·금액 설명')
assert.match(cobaltSource, /tip:k=>\{ const p=pts\[k\][\s\S]*cbDisp\(p\.v\)[\s\S]*전날보다/, '설명 상자: 날짜·금액·전날 대비·첫날 대비(금액 가리기 따르는 cbDisp)')
assert.match(cobaltSource, /if \(id==='divm'\) cbVerifyDividendDataOnOpen\(\)/, '배당 관리 페이지 진입 때마다 데이터 캐시 검증')
assert.match(scriptSource, /divCacheTickers_[\s\S]*tickers\.every\(t=>verified\.includes\(t\)\)/, '현재 보유 티커가 일일 배당 캐시에 모두 검증됐는지 확인')
assert.match(scriptSource, /const normDivTkr = t =>[\s\S]*\(KS\|KQ\|T\)/, '일본 상장 .T 배당 캐시 키도 화면 조회 규칙과 통일')
assert.match(scriptSource, /item\.qty \* epsVal \* curRate\(info\.cur\|\|item\.cur\)/, 'USD뿐 아니라 JPY 배당도 해당 환율로 원화 환산(단일 환율 curRate)')
assert.match(cobaltSource, /onclick="cbTaxMonthPick\(\$\{m\}\)"/, '양도소득세 월별 그래프 클릭을 하단 내역 필터에 연결')
assert.match(cobaltSource, /onmousemove="this\.style\.fill='var\(--accSoft\)'/, '양도소득세 그래프 호버 월 강조')
assert.match(cobaltSource, /cum\[m\]=\{fgn:cf, isa:ci, domProfit:cpDom, fgnProfit:cpFgn, profit:cp, tax\}/, '양도소득세 누적손익을 국내·해외·전체로 분리 집계')
assert.match(cobaltSource, /class="cb-tax-cum-step" d="\$\{step\}"/, '양도소득세 그래프의 선은 해외 누적 계단선 하나')
assert.doesNotMatch(cobaltSource, /cumulativeLine\(|label:'예상 세액'|전체 누적손익<\/span>/, '전체·국내 누적선과 예상 세액선은 그림에 그리지 않는다(설명 상자에만)')
assert.match(cobaltSource, /국내 누적손익', \(r\.cumDomProfit[\s\S]*누적 예상 세액', cbKrw\(r\.tax\)/, '그림에서 뺀 두 값은 마우스 설명 상자에 남긴다')
// 2026-11-23 사용자 결정: 한 칸 두 눈금 겹치기를 두 줄로 나눴다 — 위 ① 해외 누적 vs 공제, 아래 ② 월별 막대, 줄마다 눈금 하나.
assert.match(cobaltSource, /const YC=panel\(fgnProfitVals,DED\*1\.2,top1,bot1\);/, '위 줄은 해외 누적손익 눈금')
assert.match(cobaltSource, /const YB=panel\(vals,40000,top2,bot2\);/, '아래 줄은 월별 실현손익 눈금(양수 바닥 4만 원)')
assert.doesNotMatch(cobaltSource, /cb-tax-axis-right/, '오른쪽 두 번째 눈금은 없다')
assert.match(cobaltSource, /① 해외 누적 실현손익 vs 기본공제[\s\S]*② 월별 실현손익/, '두 줄이 무엇을 재는지 줄마다 제목으로 적는다')
assert.match(cobaltSource, /clip-path="url\(#\$\{clipId\}\)"/, '공제선을 넘은 구간만 면으로 칠한다')
assert.match(cobaltSource, /<div class="cb-tip-fit">[\s\S]*<div class="cb-tip-note">/, '설명 상자의 각주는 폭을 정하지 않는다')
assert.match(workspaceSource, /\.cb-tip-note\{width:0;min-width:100%/, '각주는 줄 폭 안에서 줄바꿈')
const taxAxisContext = {}
vm.createContext(taxAxisContext)
vm.runInContext(extractFunction(cobaltSource, 'cbTaxAxisLab'), taxAxisContext)
assert.equal(taxAxisContext.cbTaxAxisLab(2_500_000), '+250만', '양도소득세 Y축 양수에 + 기호 표시')
assert.equal(taxAxisContext.cbTaxAxisLab(-2_500_000), '−250만', '양도소득세 Y축 음수 기호 유지')
vm.runInContext(extractFunction(cobaltSource, 'cbAmtAxisLab'), taxAxisContext)
assert.equal(taxAxisContext.cbAmtAxisLab(360_000_000), '3.6억', '금액 축(투자자산 추이·배당·증여)은 양수에 + 를 붙이지 않음')
assert.equal(taxAxisContext.cbAmtAxisLab(600_000), '60만', '금액 축 만 단위에도 + 없음')
assert.equal(taxAxisContext.cbAmtAxisLab(0), '0', '금액 축 0')
assert.equal(taxAxisContext.cbAmtAxisLab(105_000_000, 5_000_000), '1억 500만', '500만 간격 눈금은 만 원까지 적어 겹치지 않음')
assert.equal(taxAxisContext.cbAmtAxisLab(110_000_000, 5_000_000), '1억 1,000만', '같은 축의 눈금은 같은 모양')
assert.equal(taxAxisContext.cbAmtAxisLab(115_000_000, 5_000_000), '1억 1,500만', '1.15억이 1.1억으로 반올림되지 않음')
assert.equal(taxAxisContext.cbAmtAxisLab(110_000_000, 10_000_000), '1.1억', '1,000만 간격이면 소수 한 자리 억')
assert.equal(taxAxisContext.cbAmtAxisLab(200_000_000, 5_000_000), '2억', '딱 떨어지는 억은 그대로')
assert.doesNotMatch(financeSource + extractFunction(cobaltSource, 'cbGiftChildChartSvg') + extractFunction(cobaltSource, 'cbGiftSpouseChartSvg') + simulatorSource, /cbTaxAxisLab/, '금액 그래프는 손익용 눈금 함수(cbTaxAxisLab)를 빌려 쓰지 않음')
assert.match(cobaltSource, /const lastV=cum\[maxM\]\.fgnProfit, lx=xR\(maxM\)[\s\S]*class="cb-tax-end-label"/, '마지막 등록 월 끝점에 누적 금액 표시')
assert.match(cobaltSource, /title:'해외 기본공제', sub:'사용률 · 손실 상계 여력'[\s\S]*heroLab:'공제 사용률'[\s\S]*bar:deductionUsePct[\s\S]*rows:\[\[dedNotes\.tip\?`<span data-tip="[^"]*">남은 공제<\/span>`:'남은 공제', cbKrw\(deductionRoom\)\]/, '양도소득세 상단: 기본공제 사용률과 손실 상계 여력을 한 카드로(2026-11-25) — 사람별 남은 공제는 말풍선(2026-12-10)')
assert.match(cobaltSource, /class="cb-tax-hv-row">[\s\S]*?style="color:var\(--dn\)">−\$\{cbKrw\(x\.lossAbs\)\}/, '손실 상계 후보의 평가손실은 하락 색상')
assert.match(styleSource, /\.cb-dividend-tip\{width:max-content;max-width:min\(760px,calc\(100vw - 24px\)\)\}/, '배당 월별 툴팁 폭은 종목명 길이를 따른다(고정 최소 폭 없음)')
assert.match(styleSource, /\.cb-div-tip-name,\.cb-div-tip-ticker,\.cb-div-tip-row b\{white-space:nowrap\}/, '배당 툴팁 종목명·티커 줄바꿈 방지')
assert.match(cobaltSource, /const showOwner=!_cbDivOwner\|\|_cbDivOwner==='전체'[\s\S]*cb-div-tip-owner/, '전체 배당 툴팁에서 소유주를 종목과 별도 필드로 표시')
assert.match(scriptSource, /function formatTableFloatTipText\(text\)[\s\S]*\\n/, '전역 설명 툴팁을 문장부호 뒤에서 우선 줄바꿈')
assert.match(cobaltSource, /const score = Math\.max\(0, Math\.min\(100,/, '리스크 점수를 실제 0~100점 척도로 계산')
assert.match(cobaltSource, /<span class="cb-tax-actions"[\s\S]*class="btn-action"[\s\S]*onclick="cbTaxEdit\([\s\S]*class="btn-action"[\s\S]*onclick="cbTaxDel\(/, '양도소득세 관리 열을 자산 내역과 같은 수정·삭제 버튼으로 구성')
assert.match(styleSource, /\.cb-tax-head-grid\{[\s\S]*grid-template-columns:22px 22px[\s\S]*\.cb-tax-head-grid>span:last-child\{grid-column:2\}/, '양도소득세 관리 제목을 삭제 버튼 위에 정렬')
assert.match(styleSource, /\.cb-tax-bottom-grid\{display:grid;grid-template-columns:minmax\(0,1\.45fr\) minmax\(270px,\.85fr\)/, '실현손익 내역 폭을 줄이고 우측 절세 위젯 공간 확보')
assert.match(cobaltSource, /const harvestRows = cbTaxHarvestRows\(taxSummary\.buckets, harvestCandidates, taxSummary\.foreignRate\);[\s\S]*\$\{cbTaxSellRowHtml\(harvestRows, /, '연말 절세: 손실 상계 후보 종목별 목록(2026-11-25 — 예전 연말 절세 여력 패널을 대신)')
assert.match(extractFunction(cobaltSource, 'cbTaxHarvestCardHtml'), />손실 상계 후보<\/span>[\s\S]*rows\.map\(x=>`<div class="cb-tax-hv-row">/, "손실 상계 후보는 줄일 때 세금 카드와 같은 줄 첫 장(2026-12-10)")
assert.match(cobaltSource, /남은 공제 중 \$\{CB_TAX_DEPENDENT_OWNERS\.map\(cbEsc\)\.join\('·'\)\} 몫/, "'남은 공제'에 든 부양가족 몫을 밝힌다")
assert.match(scriptSource, /holdings-owner-head/, '자산 내역 소유주 열 전용 정렬 클래스 적용')
assert.match(styleSource, /#view-holdings \.pt-table th\.holdings-owner-head,[\s\S]*padding-left:14px!important/, '자산 내역 소유주·관리 열 여백 재균형')
assert.match(scriptSource, /const _BUBBLE_THEME_TONES = \{[\s\S]*light:[\s\S]*dark:/, '비중 차트 색은 라이트·다크 두 벌')
assert.doesNotMatch(scriptSource, /_SECTOR_HUES|_bubbleHsla|_bubbleHslHex/, '섹터마다 다른 색상(hue) 규칙은 없앴다(2026-12-10 — 색 뜻을 단순하게)')
assert.match(scriptSource, /function _bubbleSectorColor\(sector\)\{[\s\S]*sector==='Crypto'\) return CB_CLS\.crypto\.color;[\s\S]*tone\.etf\[sector\][\s\S]*tone\.stock\[i%tone\.stock\.length\]/, '섹터 색: 코인·현금·금 = 자산군 색, ETF = 회색, 개별 주식 = 강조색 계열 단계')
assert.match(scriptSource, /function _bubbleLeafColor\(sector,key\)\{[\s\S]*_bubbleRgba\(_bubbleSectorColor\(sector\),\(tone\.leafAlpha\+\(hash%4\)\*tone\.leafStep\)/, '종목 칸은 섹터 색을 유지한 반투명 유리 타일')
assert.match(scriptSource, /function _bubbleGroupFill\(sector\)\{[\s\S]*tone\.grpAlpha[\s\S]*colors\.push\(_bubbleGroupFill\(sector\)\)/, '섹터 칸은 같은 색의 아주 옅은 유리')
assert.match(scriptSource, /function _bubbleOwnerFill\(\)\{\s*return _bubbleGlass\(\)\.ownerFill;[\s\S]*colors\.push\(_bubbleOwnerFill\(\)\)/, '소유주 칸은 색 없는 흰 유리')
assert.match(scriptSource, /color: _bubbleGlass\(\)\.line,\s*width: 1\.5/, '트리맵 칸 테두리는 테마별 반투명 흰 선')
assert.match(scriptSource, /textfont: \{[\s\S]{0,120}color: textColor\s*\}/, '유리 칸 글자는 모든 칸에서 테마 글자색')
{
  const tones = scriptSource.match(/const _BUBBLE_THEME_TONES = \{[\s\S]*?\n\};/)[0];
  for (const a of [...tones.matchAll(/(?:leaf|grp)Alpha:([.\d]+)/g)].map(m => Number(m[1]))) assert.ok(a > 0 && a <= 0.6, '유리 타일 투명도는 0.6 이하');
}
assert.match(scriptSource, /const trace = \{\n\s*type: 'treemap',[\s\S]*tiling: \{ packing: 'squarify'[\s\S]*pathbar: \{ visible: true, side: 'top', thickness: 30, textfont: \{ family: fontUi, size: 13, color: subColor \} \},[\s\S]*textinfo: 'label\+percent root',[\s\S]*text: labels\.map\(\(label, i\) => customdata\[i\]\.kind === 'leaf' \? _bubbleWrapLabel\(label\) : label\),[\s\S]{0,80}\n\s*texttemplate: customdata\.map\(d => d\.kind !== 'leaf' \? `<span style="color:\$\{subColor\}">%\{text\}<\/span>` : d\.weight < 2 \? '<b>%\{text\}<\/b>' : '<b>%\{text\}<\/b><br>%\{percentRoot:\.1%\}'\)[\s\S]*textfont: \{\s*family: fontUi,\s*size: 13,\s*color: textColor\s*\}/, '비중 분석은 트리맵 — 경로 막대로 드릴다운 위치를 보여 주고, 칸 글자는 앱 글꼴·본문 13px(종목 이름 굵게·비중 보통 굵기, 소유주·섹터 머리글과 경로 막대는 보조 글자색; 2026-12-08 사용자 결정 글꼴 A안, 작은 칸은 이름만)')
assert.match(scriptSource, /const subColor = cssVar\('--t2',[^)]*\);\n\s*const fontUi = cssVar\('--font-ui',/, '트리맵 글꼴·보조색은 테마 토큰에서 꺼낸다(Plotly 는 CSS 변수를 못 읽는다)')
assert.equal((scriptSource.match(/family: "'Manrope'/g) || []).length, 0, '트리맵 글꼴 이름을 칸마다 직접 적지 않는다(--font-ui 한 곳)')
{
  const wrapContext = {}
  vm.createContext(wrapContext)
  vm.runInContext(extractFunction(scriptSource, '_bubbleWrapLabel'), wrapContext)
  assert.equal(wrapContext._bubbleWrapLabel('QQQ'), 'QQQ', '짧은 이름은 그대로')
  assert.equal(wrapContext._bubbleWrapLabel('TIGER 미국S&P500'), 'TIGER<br>미국S&P500', '긴 ETF 이름은 브랜드 뒤에서 줄바꿈')
  assert.equal(wrapContext._bubbleWrapLabel('KODEX 미국AI전력핵심인프라'), 'KODEX<br>미국AI전력핵심<br>인프라', '붙여 쓴 긴 이름은 8자씩 끊어 세 줄 안에 넣음')
  assert.ok(wrapContext._bubbleWrapLabel('가나다라마바사아자차카타파하가나다라마바사아자차카타파하가나다라').split('<br>').length <= 3, '줄 수는 최대 3줄')
}
assert.match(scriptSource, /labels\.push\(displayName\);/, '종목 칸에 이름을 직접 쓴다(바깥 리더라인 라벨 없음)')
assert.match(scriptSource, /uniformtext: \{ minsize: 13, mode: 'hide' \}/, '13px 로도 안 들어가는 칸은 글자를 숨기고 호버로 확인(minsize 가 전체 글자 크기의 바닥)')
assert.doesNotMatch(scriptSource, /_drawBubbleExternalLabels|_repositionBubbleCenter|bubble-center-summary|type: 'sunburst'/, '선버스트 전용 라벨·가운데 라벨 코드는 없앴다')
// 배당 맨 위 한 카드(2026-12-02 재설계): 상위 3종목 몫은 사실 한 줄 + 말풍선(종목명·금액), 성장률은 산출 수·원본 수를 따로
assert.match(cobaltSource, /const top3Div = \[\.\.\.list\]\.sort\(\(a,b\)=>b\.incomeKRW-a\.incomeKRW\)\.slice\(0,3\);/, '상위 3종목 = 배당 수입 큰 순')
assert.match(cobaltSource, /<span data-tip="\$\{cbEsc\(topTip\)\}">상위 3종목<\/span>이 <b class="cb-num">\$\{top3DivShare\.toFixed\(0\)\}%<\/b>/, "상위 3종목 몫은 '누가 얼마 받나' 머리 오른쪽 한 번(2026-12-06 시안3)")
assert.match(cobaltSource, /const topTip=[^;]*top3Div\.map\(\(x,k\)=>`\$\{k\+1\}\. \$\{\[ownerF\?'':x\.i\.owner,x\.title\|\|'종목명 미확인'\]\.filter\(Boolean\)\.join\(' · '\)\} \$\{cbDisp\(x\.incomeKRW\)\}`\)/, '말풍선에 소유주·종목명·금액(티커 없이)')
assert.match(cobaltSource, /growthLine:avgG==null&&rawHistoryList\.length===0\?\(histTried\?'이력을 받지 못했습니다':'이력 조회 중…'\):`산출 \$\{gList\.length\}\/\$\{list\.length\} · 원본 \$\{rawHistoryList\.length\}\/\$\{list\.length\}`/, '배당성장률 산출 수와 원본 이력 확보 수를 분리해 표시 — 요청이 끝났는데 이력이 없으면 조회 중으로 멈추지 않는다')
assert.match(cobaltSource, /const histTried = \['error','partial','complete'\]\.includes\(window\._divHistoryCoverage\?\.status\);/, '배당 이력 요청이 끝났는지는 fetchDividendHistory 의 _divHistoryCoverage 로 본다')
assert.match(cobaltSource, /<span class="cb-div-history-status">\$\{o\.growthLine\}<\/span>/)
assert.match(scriptSource, /const DIV_HIST_CACHE_VERSION = 3[\s\S]*const missingExpected = expectedDividendKeys\.filter[\s\S]*const missingRetryDue = missingExpected\.length>0 && age>=86400000[\s\S]*obj\.version===DIV_HIST_CACHE_VERSION[\s\S]*version:DIV_HIST_CACHE_VERSION/, '누락 이력은 하루 뒤 재검증하고 정상 이력 캐시는 버전·7일 기준으로 재사용')
assert.match(priceApiSource, /const symbols = krMatch[\s\S]*`\$\{krMatch\[1\]\}\.KS`,`\$\{krMatch\[1\]\}\.KQ`[\s\S]*for \(const sym of symbols\)/, '국내 배당 이력은 코스피 조회 실패 시 코스닥 심볼로 재조회')
assert.match(cobaltSource, /cbTaxChartSvg\(1120,320,list,year\)/, '양도소득세 차트는 화면 폭에 가까운 좌표계로 그려 글자가 12px 아래로 줄지 않는다')
assert.match(cobaltSource, /const padL=70, padR=24, gapMid=34;/, '양도소득세 차트 여백 — 두 줄 모두 왼쪽 눈금 하나라 오른쪽은 좁게')
const divGrowthContext = {
  window: {
    _divHistoryRawCache: {
      READY:{events:[
        {date:'2023-03-01',amount:1},
        {date:'2024-03-01',amount:1.1},
        {date:'2025-03-01',amount:1.21},
      ]},
      SHORT:{events:[
        {date:'2026-03-01',amount:1.1},
      ]},
    }
  }
}
vm.createContext(divGrowthContext)
for (const [source,name] of [
  [cobaltSource,'cbStrip'],
  [cobaltSource,'cbDivGrowthFromEvents'],
  [cobaltSource,'cbDivGrowthInfo'],
  [cobaltSource,'cbDivGrowthTip'],
]) vm.runInContext(extractFunction(source,name),divGrowthContext)
// 배당성장률 재점검(2026-11-24) — 실제 Yahoo 이력 모양으로 고정한다
{
  const G = (ev, d) => divGrowthContext.cbDivGrowthFromEvents(ev, new Date(d))
  const monthly = (from, to, amt) => { const out = []; let [y, m] = from.split('-').map(Number); for (;;) { const k = `${y}-${String(m).padStart(2, '0')}`; if (k > to) break; out.push({ date: k + '-28', amount: typeof amt === 'function' ? amt(y, m) : amt }); m++; if (m > 12) { m = 1; y++ } } return out }
  // 10월 상장 월배당(490590 모양): 2024 년 2회는 반쪽 해 — 시작점에서 빼고, 완결 연도가 1개뿐이라 12개월 비교
  let g = G(monthly('2024-11', '2026-10', (y) => y === 2026 ? 110 : 100), '2026-11-24')
  assert.equal(g.status, 'ready', '상장 2년 된 월배당은 최근 12개월 vs 직전 12개월로 산출')
  assert.equal(g.basis, 'ttm')
  assert.ok(Math.abs(g.value - ((110 * 10 + 100 * 2) / 1200 - 1) * 100) < 1e-9, '최근 12개월 1,300 vs 직전 12개월 1,200')
  // 반쪽 첫해를 그대로 쓰면 +500% 가 나온다 — 그러지 않는다
  g = G(monthly('2023-11', '2026-10', 100), '2026-11-24')
  assert.equal(g.status, 'ready'); assert.equal(g.basis, 'cagr')
  assert.equal(g.from, 2024, '2회뿐인 2023년은 시작점에서 뺀다'); assert.ok(Math.abs(g.value) < 1e-9, '매달 같은 금액이면 0%')
  // 연 1회(442580 모양) 2024·2025 → 0%
  g = G([{ date: '2024-04-29', amount: 200 }, { date: '2025-04-29', amount: 200 }, { date: '2026-04-29', amount: 100 }], '2026-11-24')
  assert.equal(g.status, 'ready'); assert.ok(Math.abs(g.value) < 1e-9)
  // 상장 1년 남짓 — 비교할 1년 전이 없다
  g = G([{ date: '2026-04-29', amount: 11 }, { date: '2026-07-30', amount: 26 }, { date: '2026-10-29', amount: 90 }], '2026-11-24')
  assert.equal(g.status, 'insufficient', '상장 2년 미만은 산출하지 않는다')
  assert.match(divGrowthContext.cbDivGrowthTip(g), /상장 2년 미만/)
  // 지급 0건은 '조회 실패'가 아니라 '이력 없음'
  assert.equal(G([], '2026-11-24').status, 'none')
  assert.match(divGrowthContext.cbDivGrowthTip({ status: 'ready', basis: 'cagr', from: 2020, to: 2025 }), /2020년 → 2025년/)
}
assert.equal(divGrowthContext.cbDivGrowthInfo({tkr:'READY'}).status,'ready','완결연도 2개 이상이면 배당성장률 산출')
assert.equal(divGrowthContext.cbDivGrowthInfo({tkr:'SHORT'}).status,'insufficient','원본 이력은 있으나 완결연도가 짧으면 이력 부족으로 구분')
assert.equal(divGrowthContext.cbDivGrowthInfo({tkr:'MISSING'}).status,'missing','원본 배당 이력 조회 실패를 별도 구분')
// 구성원 카드: 인라인 5열 그리드는 CSS 미디어쿼리로 덮을 수 없어 좁은 화면에서 금액이 잘렸다.
assert.doesNotMatch(cobaltSource, /style="display:grid;grid-template-columns:repeat\(\d,1fr\)/, '반응형이 필요한 다중 컬럼 그리드를 인라인 스타일로 두지 않는다')
// 홈 자산 배분·섹터 종목 창(2026-11-23)은 2026-12-02 재설계에서 자산군별 장부가 대신한다 — 창·상태·Esc 처리를 남기지 않는다.
assert.doesNotMatch(cobaltSource + scriptSource, /cb-dash-pop|_cdashAllocOpen|_cdashSecOpen|cbDashPopClose/, '홈 종목 창은 없앴다')
// 모바일에서 화면 밖으로 밀려 잘리던 레이아웃 — 인라인 폭 제약을 클래스로 빼 미디어쿼리가 닿게 한다.
assert.match(cobaltSource, /<div class="cb-panel cb-gift-panel[ "]/, '증여 패널의 min-width 를 CSS 로 이관')
assert.match(styleSource, /@media \(max-width:768px\)[\s\S]*\.cb-gift-panel\{min-width:0;flex-basis:100%\}/, '모바일에서 증여 패널을 한 줄에 하나씩 (금액 잘림 방지)')
assert.match(cobaltSource, /<div class="cb-lt-row">[\s\S]*class="cb-lt-name"[\s\S]*class="cb-lt-bar"/, '종목 집중도 행을 클래스로 노출')
assert.match(styleSource, /@media \(max-width: 720px\)\{[\s\S]*\.cb-lt-detail\{display:none\}/, '좁은 화면에서는 룩스루 직접/ETF 칸을 숨겨 잘림 방지')
assert.match(cobaltSource, /월 환산 매수 배분\$\{[\s\S]*dcaAlloc\.map[\s\S]*cb-dca-allocation-track/, 'DCA 내역 옆 월 환산 매수 배분 — 켜 둔 규칙 전부')
assert.doesNotMatch(cobaltSource, /월 환산 매수 배분 TOP 5|dcaTopAlloc/, '배분 목록을 5개로 자르지 않는다(2026-11-24)')
{
  const ctx = vm.createContext({})
  vm.runInContext(extractFunction(cobaltSource, 'cbDcaAllocLabel'), ctx)
  assert.equal(ctx.cbDcaAllocLabel({ cls: 'us', ticker: 'QQQM', title: 'Invesco NASDAQ 100' }), 'QQQM · Invesco NASDAQ 100', '미국은 티커 먼저')
  assert.equal(ctx.cbDcaAllocLabel({ cls: 'kr', ticker: '005930', title: '삼성전자' }), '삼성전자 · 005930', '한국은 이름 먼저')
  assert.equal(ctx.cbDcaAllocLabel({ cls: 'jp', ticker: '1629', title: 'NEXT FUNDS' }), 'NEXT FUNDS · 1629', '일본은 이름 먼저')
  assert.equal(ctx.cbDcaAllocLabel({ cls: 'crypto', ticker: 'BTC', title: 'BTC' }), 'BTC', '같으면 한 번만')
}
assert.match(cobaltSource, /배당 비중[\s\S]*x\.incomeKRW\/divAnnual\*100/, '배당 종목 내역에 종목별 배당 수입 비중 칼럼 추가')
assert.match(cobaltSource, /const nextTip='과거 지급 패턴 × 현재 보유량 기준 세전 추정입니다\.[\s\S]*\{label:'다음 입금', tip:nextTip,/, '배당 지표 줄에 다음 입금(과거 지급 패턴 기준 추정임을 밝힌다) — 예전 90일 카드 대신(2026-12-02, 2026-12-06 지표 칸)')
assert.match(styleSource, /@media \(min-width:1420px\)\{\s*\.cb-dca-detail-grid\{grid-template-columns:minmax\(0,1fr\) 280px\}/, '넓은 화면에서 DCA 표와 보조 위젯을 좌우 배치')
assert.doesNotMatch(workspaceSource + styleSource, /cb-div-detail-grid|cb-div-upcoming-card|cb-home-allocation-row|\.home-asset\b/, '배당 90일 카드 옆 배치·홈 자산 배분 목록·홈 보유 표 규칙은 화면과 함께 없앴다')
// 좁은 폭(1280~1599px)에서 이름이 잘리던 곳: 배당 표(티커를 이름 아래로)
assert.match(workspaceSource, /@media\(max-width:1599px\)\{\s*\.cb-div-row \.cb-asset-inline\{flex-direction:column;/, '배당 표: 1600px 미만에서는 티커를 이름 아래로')
{
  const divTable = cobaltSource.slice(cobaltSource.indexOf('<div class="cb-thead cb-div-head"'), cobaltSource.indexOf('${cbDivFoldBtn(visibleList.length'))
  assert.doesNotMatch(divTable, /width:\d+px|flex:1|min-width:1110px/, '배당 표 칸 폭은 인라인 고정 폭이 아니라 격자 규칙이 정함')
  const template = workspaceSource.match(/\.cb-div-head,\.cb-div-row\{display:grid;grid-template-columns:([^;]+);/)
  assert.ok(template, '배당 표 격자 틀')
  const tracks = template[1].trim().split(/\s+(?![^(]*\))/)
  assert.equal(tracks.length, 9, '배당 표 9칸(소유주·국기·종목 + 숫자 6칸, 2026-11-25 시가수익률)')
  const cells = (divTable.match(/\n          <(?:span|div)[ >]/g) || []).length
  assert.equal(cells, 9, '행의 칸 수와 격자 칸 수가 같음(펼친 줄은 한 줄 전체)')
}
assert.match(cobaltSource, /cb-div-table-toolbar[\s\S]*어느 종목에서 받나[\s\S]*cb-div-head/, '배당 내역 제목과 칼럼 헤더에 연속 고정 클래스 적용(2026-12-06 시안3 제목)')
assert.match(styleSource, /\.cb-family-table-toolbar,\.cb-div-table-toolbar\{position:sticky;top:0[\s\S]*\.cb-family-table-panel \.cb-family-head,[\s\S]*top:43px/, '표 제목줄 아래 칼럼 헤더가 겹치지 않게 고정')
assert.match(styleSource, /\.cb-family-detail-grid,\.cb-dca-detail-grid\{[^}]*align-items:stretch\}/, '표와 보조 위젯 2열은 바닥선을 맞춘다')
const upcomingContext = { cbStrip: ticker => String(ticker || '').toUpperCase() }
vm.createContext(upcomingContext)
vm.runInContext(extractFunction(scriptSource, '_defaultMonthsForCycle'), upcomingContext)
vm.runInContext(extractFunction(cobaltSource, 'cbDefaultDivMonths'), upcomingContext)
vm.runInContext(extractFunction(cobaltSource, 'cbUpcomingDividendSchedule'), upcomingContext)
const upcoming = upcomingContext.cbUpcomingDividendSchedule([
  { i:{owner:'본인'}, tkr:'SCHD', title:'Schwab Dividend ETF', incomeKRW:120_000, d:{months:[7,8],payDay:null} },
  { i:{owner:'아내'}, tkr:'O', title:'Realty Income', incomeKRW:240_000, d:{months:[8],payDay:5} },
], 90, '2026-07-30T00:00:00')
assert.equal(upcoming[0].dateLabel, '8월 예정', '지급일 미확인 종목은 월 단위 일정으로 표시')
assert.equal(upcoming.find(x => x.ticker === 'O').dateLabel, '9월 5일경', '과거 지급 패턴은 확정일로 표시하지 않음')
assert.equal(upcoming.find(x => x.ticker === 'SCHD').amount, 60_000, '연간 예상 배당을 지급 월수로 나눠 회차 금액 산출')
// 지급월이 응답에 없으면 주기 기반 폴백을 써야 한다 — 월별 막대(cbDivMonthlyForYear)와
// 같은 cbDefaultDivMonths 를 통과하지 않으면 같은 화면에서 두 위젯이 다른 일정을 그린다.
const upcomingAnnual = upcomingContext.cbUpcomingDividendSchedule([
  { i:{owner:'본인'}, tkr:'YEARLY', title:'연배당주', incomeKRW:120_000, d:{cycle:'연간',months:[],payDay:null} },
], 200, '2026-10-01T00:00:00')
assert.equal(upcomingAnnual.length, 1, '연 1회 배당은 예정 일정에도 1건만 잡힌다')
assert.equal(upcomingAnnual[0].dateLabel, '12월 예정', '연간 주기의 기본 지급월은 12월')
assert.equal(upcomingAnnual[0].amount, 120_000, '연 1회 지급은 회차 금액을 분기로 쪼개지 않는다')
assert.match(cobaltSource, /세액 참고 합계[\s\S]*일반 · 해외주식[\s\S]*'해외 기본공제'[\s\S]*일반 · 국내주식[\s\S]*ISA 계좌[\s\S]*연금저축 계좌/, '양도소득세 상단 위젯을 참고합계·해외·공제·국내·ISA·연금 순으로 배치')
{
  // 여섯 장 모두 같은 뼈대 — 대표 숫자·세부 줄이 같은 높이에서 시작한다(2026-11-25)
  // 2026-12-06: 카드 여섯 장은 taxCards 배열로 만들고, 올해 기록 없는 계좌는 아래 한 줄(.cb-tax-quiet)로 내린다
  // 2026-12-08: 그 줄은 카드 대신 이름 단추 + 말풍선(시안 B) — 여섯 장의 값(card)은 같은 뼈대 cbTaxCardHtml 에 그대로 넘긴다
  const top = cobaltSource.slice(cobaltSource.indexOf('const taxCards = ['), cobaltSource.indexOf('${taxSummary.legacy?'))
  assert.equal((top.match(/\{quiet:[^,]+, card:\{tone:/g) || []).length, 6, '세금 상단 카드 값은 6장')
  assert.match(top, /taxLive\.map\(c=>cbTaxCardHtml\(c\.card\)\)/, '위 격자 카드는 모두 cbTaxCardHtml 한 뼈대')
  assert.doesNotMatch(top, /cb-tax-ded-col|cb-tax-half-card|style="display:flex;justify-content:space-between/, '반 높이 카드·인라인 줄 스타일을 다시 쓰지 않는다')
  assert.match(cobaltSource, /heroLab:'연간 현금흐름 참고세액'/, "ISA '연간 현금흐름 참고' 표기는 줄이지 않는다")
  assert.match(workspaceSource, /\.cb-tax-card-row>b\{[^}]*white-space:nowrap/, '세부 줄 값은 줄바꿈하지 않는다')
  assert.match(workspaceSource, /@media\(min-width:769px\) and \(max-width:1439px\)\{#cb-tax2>\.cb-tax-summary-grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\}/, '1440px 미만은 3열')
}
assert.match(cobaltSource, /id="cb-tax-pl"[\s\S]*inputmode="numeric"[\s\S]*data-no-comma="1"[\s\S]*oninput="handlePLAmtInput\(this\)"/, '양도소득세 수정 금액 입력에도 음수 허용 실시간 쉼표 포맷 적용')
assert.match(styleSource, /\.cb-tax-deduction-track\{[^}]*margin-top:6px\}/, '해외 기본공제 사용률 막대를 퍼센티지 바로 아래에 배치')
assert.match(cobaltSource, /cb-tax-hist-head">\s*<span>월<\/span><span>소유주<\/span><span>시장<\/span><span>계좌<\/span><span><span[^>]*>세제 구분<\/span><\/span><span class="cb-tax-memo-head">메모<\/span>/, '양도소득세 세제 구분을 계좌와 메모 사이에 배치')
assert.match(workspaceSource, /\.cb-tax-hist-head,\.cb-tax-hist-row,\.cb-tax-month-sum\{display:grid;grid-template-columns:[^;]*minmax\(160px,2\.6fr\)[^;]*;column-gap:12px/, '실현손익 기록 표는 격자 — 메모 칸만 남는 폭을 독차지하지 않는다')
assert.doesNotMatch(cobaltSource, /cb-tax-memo-(head|cell)" style="flex:1/, '메모 칸에 flex:1 을 다시 쓰지 않는다')
assert.match(styleSource, /#cb-perf2\{display:flex;flex-direction:column;padding-bottom:12px\}[\s\S]*\.cb-perf-detail-panel\{display:flex;flex:1 0 270px/, '성과 비교 하단 위젯이 남은 세로 공간을 채움')
assert.match(cobaltSource, /class="cb-perf-value\$\{CB_PERF_TFS\[k\]===tf\?' is-active':''\}"/, '성과 표 선택 음영을 셀 전체가 아닌 텍스트 크기에 맞춤')
assert.doesNotMatch(cobaltSource, /cb-dash-sector-note|섹터 분산이 양호합니다'/, '홈 섹터 타일 아래 진단 문구는 없앴다(2026-11-18 3차, 사용자 결정)')
assert.match(scriptSource, /function _recordViewHistory\(id\)[\s\S]*history\.pushState/, '페이지 전환을 브라우저 뒤로·앞으로 가기 기록에 연결')
assert.match(scriptSource, /costUnknown[\s\S]*initialCurP/, '취득가 미상 금을 별도 상태로 저장하면서 현재 평가가는 유지')
assert.match(styleSource, /touch-action:pan-x pan-y/, '모바일 표 내부의 좌우 터치 스크롤 허용')
// 점은 비중과 무관하게 모든 소유주 라벨에 붙는다 — 10% 미만(자녀1·아버지)만 점이 빠져 범례가 어긋났다.
assert.doesNotMatch(scriptSource, /showOwnerDot/, '소유주 점을 비중으로 숨기는 조건을 두지 않는다')
assert.match(cobaltSource, /cb-panel pro-p pro-c4 cb-risk-receipt[\s\S]*cb-panel pro-p pro-c8 cb-risk-focus/, '리스크: 점수는 이렇게 c4 | 먼저 손볼 곳 c8(2026-12-06 시안3, 예전 320px 틀 대신 12칸 격자)')
// 현금 흐름 월별 화면(2026-11-26 사용자 결정 → 2026-12-06 시안3): 1행 = 지표 한 줄, 2행 = 생키(가로 전체), 3행 = 상세 내역 | 6개월 누적 막대.
// 예전 월 요약 카드는 지표 줄(cfMonthKpisHtml)이 대신한다 — 들어온 돈·나간 돈·남은 돈·저축률의 유일한 출처.
assert.match(indexSource, /id="cf-kpis" class="cf-kpis-slot"[\s\S]*id="cf-couple-flow" class="glass-panel cf-flow-panel"[\s\S]*class="glass-panel cf-detail-panel"[\s\S]*class="cf-detail-scroll"[\s\S]*class="f-col cf-chart-column"[\s\S]*id="cf-stack"[\s\S]*id="cf-month-extra"/, '지표 → 생키 → 상세 내역 | 6개월 막대')
assert.doesNotMatch(indexSource, /cf-sum-panel|id="cf-month-summary"|id="cf-sum-title"/, '예전 월 요약 카드는 없앴다(지표 줄과 같은 숫자)')
assert.doesNotMatch(indexSource, /id="cf-input-panel"|id="cf-comp-list"|id="cfTrendChart"|id="cf-rate-trend"|id="cf-budget-btn"/, '예전 입력 칸·구성·추이·저축률·예산은 없앴다')
assert.doesNotMatch(indexSource, /id="cf-tot-in"|id="cf-tot-out"|id="cf-tot-net"/, '차트 카드의 총수입·총지출·순현금흐름 중복 표시를 없앤다 — cfMonthKpisHtml 이 유일한 출처')
assert.match(workspaceSource, /#cf-monthly-section \.cf-flow-panel\{grid-column:1\/-1;grid-row:2;/, '생키는 가로 전체')
assert.match(workspaceSource, /#cf-monthly-section \.cf-detail-panel\{grid-column:1;grid-row:3;[^}]*contain:size;/, '상세 내역은 오른쪽 열 높이에 맞추고 카드 안에서만 스크롤(화면을 늘리지 않는다)')
assert.match(workspaceSource, /\.cf-detail-scroll\{flex:1 1 auto;min-height:0;overflow:auto;/)
assert.match(workspaceSource, /#cf-monthly-section \.cf-chart-column\{grid-column:2;grid-row:3;/)
// 저축률은 순현금흐름과 다른 숫자다 — '저축/투자' 지출은 자산 이동이라 소비에서 되돌린다.
// (finMonthlyFixedCost·finNetWorthBridge 가 같은 이유로 제외하는 그 카테고리다)
{
  const summaryContext = {
    cfYear: 2026, cfMonth: 9, _cfOwner: '전체',
    FIN_SAVING_CATS: ['저축/투자'],
    finMonthlyFixedCost: () => ({ monthly: 0, pendingCount: 2, pendingMonthly: 330000 }),
    document: { getElementById: () => null },
  }
  summaryContext._cfEsc = v => String(v == null ? '' : v)
  vm.createContext(summaryContext)
  vm.runInContext(extractFunction(scriptSource, 'cfScopeLabel'), summaryContext)
  summaryContext.cfShortWon = v => Math.round(v / 10000) + '만'
  summaryContext.cbProKpis = cells => cells.map(c => `[${c.label}|${c.value}${c.unit || ''}|${c.left || ''}|${c.right || ''}]`).join('')
  for (const n of ['cfSavingRate', 'cfMonthKpisHtml', 'cfMonthExtraHtml']) vm.runInContext(extractFunction(scriptSource, n), summaryContext)
  const rows = [{ tIn: 5_000_000, kept: 4_000_000 }, { tIn: 5_000_000, kept: 1_000_000 }, { tIn: 0, kept: -100 }]
  const html = summaryContext.cfMonthKpisHtml(5_000_000, 3_000_000, { 식비: 1_000_000, '저축/투자': 2_000_000 }, rows, { 급여: 5_000_000 })
  assert.match(html, /\[남은 돈\|\+₩2,000,000\|/, '남은 돈은 통장에 남은 돈(순현금흐름)')
  assert.match(html, /\[9월 저축률\|80\.0%\|/, "저축률은 '저축/투자' 200만을 소비에서 되돌려 계산 — 이름은 고른 달(예전 '이번 달'은 다른 달을 골라도 그대로였다)")
  assert.match(html, /\[6개월 저축률\|50\.0%\|/, '6개월 저축률 = 수입 있는 달의 남긴 돈 합 ÷ 수입 합')
  assert.match(html, /\[가장 큰 지출\|100만\|식비\|\]/, '가장 큰 지출은 저축/투자를 뺀 소비 카테고리')
  assert.match(html, /\[9월 들어온 돈\|₩5,000,000\|급여 500만/, '선택한 달·수입 구성')
  assert.match(summaryContext.cfMonthExtraHtml(), /자동이체 2건<\/b>이 고정비로 분류되지 않았습니다/, '미분류 자동이체 안내는 남긴다(내용 있을 때만 보이는 카드)')
  const noIncome = summaryContext.cfMonthKpisHtml(0, 120000, { 식비: 120000 }, [], {})
  assert.match(noIncome, /\[\d+월 저축률\|—\|/, '수입이 없으면 저축률을 내지 않는다')
}
// 현금 흐름 지표 줄 금액 글자 크기는 여섯 칸 같다 — 넓은 칸(들어온 돈)도 폭마다 보통 칸(.pro-kpi-v>b)과 같은 토큰.
// 2026-12-08 소연 '폰트 크기를 맞추란 소리' — 1600px 아래(휴대폰 포함)에서 보통 칸은 --fs-sub 로 주는데 넓은 칸만 --fs-title 로 남아 2px 컸다.
assert.match(workspaceSource, /(^|\n)\.pro-kpi-v>b\{font-size:var\(--fs-title\);/, '보통 칸 금액 = --fs-title')
assert.match(workspaceSource, /@media\(max-width:1599px\)\{\.pro-kpi-v>b\{font-size:var\(--fs-sub\)\}\}/, '1600px 아래 보통 칸 금액 = --fs-sub')
assert.match(workspaceSource, /(^|\n)\.pro-kpis\.is-cf\.is-six \.pro-kpi\.is-wide \.pro-kpi-v>b\{font-size:var\(--fs-title\)\}/, '현금 흐름 넓은 칸도 --fs-title')
assert.match(workspaceSource, /@media\(max-width:1599px\)\{\.pro-kpis\.is-cf\.is-six \.pro-kpi\.is-wide \.pro-kpi-v>b\{font-size:var\(--fs-sub\)\}\}/, '1600px 아래 현금 흐름 넓은 칸도 --fs-sub')
assert.doesNotMatch(workspaceSource, /\.pro-kpis\.is-cf \.pro-kpi\.is-wide/, '.is-six 없는 약한 선택자는 넓은 칸 키우기(.pro-kpis.is-six …)에 진다')
assert.match(scriptSource, /cbProKpis\(cells,'is-cf is-six is-wrap'\)/, '현금 흐름 지표 줄은 is-cf·is-six 를 함께 단다')
assert.match(financeSource, /fin-data-card-main[\s\S]*fin-data-card-meta[\s\S]*fin-data-support-grid/, '데이터 상태 카드와 안내 패널을 컴팩트 가로형으로 구성')
assert.match(scriptSource, /표시할 자산이 없습니다\./, '비중 차트 빈 상태도 테마 글꼴과 한글 문구 사용')
assert.match(indexSource, /toggleAmountPrivacy\(\)[\s\S]*id="sidebar-privacy-btn"[\s\S]*금액 가리기/, '좌하단에 전역 금액 가리기 버튼 추가')
assert.match(scriptSource, /AMOUNT_PRIVACY_KEY[\s\S]*MutationObserver[\s\S]*localStorage\.setItem/, '금액 가리기 상태를 저장하고 동적 화면에도 지속 적용')
assert.match(styleSource, /body\.amount-privacy canvas,[\s\S]*body\.amount-privacy \.js-plotly-plot\{pointer-events:none!important\}/, '금액 가리기 중 차트 툴팁으로 금액이 노출되지 않게 차단')
const privacyContext = {}
vm.createContext(privacyContext)
vm.runInContext(extractFunction(scriptSource, '_maskAmountText'), privacyContext)
assert.equal(privacyContext._maskAmountText('평가액 +₩12,345,678원'), '평가액 +₩••••', '원화 금액 마스킹')
assert.equal(privacyContext._maskAmountText('배당 $123.45 · 환산 ¥9,876'), '배당 $•••• · 환산 ¥••••', '외화 금액 마스킹')
// 2026-11-18 4차: 만·억 단위 줄임 금액(타일·그래프 눈금)도 가린다, 만기 같은 낱말은 그대로
assert.equal(privacyContext._maskAmountText('+1,755만'), '+••••만', '기여도 타일 줄임 금액')
assert.equal(privacyContext._maskAmountText('2,000만'), '••••만', '점 그림 세로 눈금')
assert.equal(privacyContext._maskAmountText('−500만'), '−••••만')
assert.equal(privacyContext._maskAmountText('3.6억'), '••••억', '증여 그래프 눈금')
assert.equal(privacyContext._maskAmountText('ISA 3년 만기 · 12개월'), 'ISA 3년 만기 · 12개월', '만기 같은 낱말은 금액이 아니다')
assert.equal(privacyContext._maskAmountText('+50%'), '+50%', '비율은 그대로')

const taxTreatmentContext = { CB_TAX_ACCTS:['일반','연금저축','ISA'], OWNERS:['본인','아내','자녀1','아버지'], _taxRuleValue:(_path,fallback)=>fallback }
vm.createContext(taxTreatmentContext)
for (const name of ['cbTaxAcctOf','cbTaxTreatment','cbSortTaxEntries','cbTaxCumulativeByEntry']) {
  vm.runInContext(extractFunction(cobaltSource, name), taxTreatmentContext)
}
assert.equal(taxTreatmentContext.cbTaxTreatment({account:'일반',category:'domestic'}).label, '비과세', '국내 일반계좌 세제 구분')
assert.equal(taxTreatmentContext.cbTaxTreatment({account:'일반',category:'foreign'}).label, '22% 대상', '해외 일반계좌 세제 구분')
assert.equal(taxTreatmentContext.cbTaxTreatment({account:'ISA',category:'domestic'}).label, '9.9% 참고', 'ISA 세제 구분은 연간 참고임을 표시')
assert.equal(taxTreatmentContext.cbTaxTreatment({account:'연금저축',category:'domestic'}).label, '과세이연', '연금저축 세제 구분')
assert.match(cobaltSource, /계좌<\/span><span><span[^>]*>세제 구분[\s\S]*cb-tax-treatment is-\$\{treatment\.tone\}[\s\S]*t\.memo/, '양도소득세 계좌 다음에 세제 구분, 메모 순으로 배치')
assert.match(cobaltSource, /cb-tax-memo-head[\s\S]*cb-tax-memo-cell/, '양도소득세 메모 칼럼에 별도 여백 클래스 적용')
assert.match(styleSource, /\.cb-tax-treatment\{[^}]*border:0!important[^}]*background:transparent!important/, '세제 구분은 아웃라인 없는 텍스트로 표시')
const cumulativeEntries = [
  { id:3, month:'2026-02', category:'foreign', owner:'본인', amt:-300_000 },
  { id:1, month:'2026-01', category:'foreign', owner:'본인', amt:1_000_000 },
  { id:2, month:'2026-02', category:'domestic', owner:'본인', amt:500_000 },
]
const cumulativeByEntry = taxTreatmentContext.cbTaxCumulativeByEntry(cumulativeEntries,t=>t.owner)
assert.equal(cumulativeByEntry.get(cumulativeEntries[1]), 1_000_000, '연간 누적손익은 월 순서로 시작')
assert.equal(cumulativeByEntry.get(cumulativeEntries[2]), 1_500_000, '같은 월은 국내 기록을 먼저 누적')
assert.equal(cumulativeByEntry.get(cumulativeEntries[0]), 1_200_000, '해외 기록까지 연간 누적손익에 합산')
assert.match(cobaltSource, /annualCumulative = cbTaxCumulativeByEntry\(list, ownerOf\)[\s\S]*연간 누적손익[\s\S]*cumulative=annualCumulative\.get\(t\)\|\|0/, '월 필터와 무관하게 조회 연도 전체 누계를 표에 표시')

const dcaScheduleContext = { cbRate:cur=>cur==='USD'?1400:1 }
vm.createContext(dcaScheduleContext)
vm.runInContext(fs.readFileSync(new URL('../../finance.js', import.meta.url), 'utf8').match(/function finLocalDateKey\([\s\S]*?\n\}/)[0], dcaScheduleContext)
for (const name of [
  'cbDcaPerMonthKRW','cbDcaPerOrderKRW','cbDcaExpectedQty','cbDcaDateAt','cbDcaDateKey',
  'cbDcaMarket','cbDcaIsHoliday','cbDcaScheduledOn','cbDcaScheduleSummary',
  'cbDcaIsUsDst','cbDcaBrokerTiming'
]) {
  vm.runInContext(extractFunction(cobaltSource, name), dcaScheduleContext)
}
const monthlyDca = {
  dca:true,dcaCycle:'매월',dcaDay:31,dcaMode:'amount',dcaAmt:100_000,dcaCur:'KRW',
  cur:'KRW',curP:50_000,grp:'주식'
}
const monthlySchedule = dcaScheduleContext.cbDcaScheduleSummary(monthlyDca, '2026-07-30')
assert.equal(monthlySchedule.nextDate, '2026-07-31', '다음 월간 DCA 매수일 계산')
assert.equal(monthlySchedule.remainingCount, 1, '이번 달 남은 매수 횟수 계산')
assert.equal(monthlySchedule.remainingAmount, 100_000, '이번 달 남은 매수 금액 계산')
assert.equal(monthlySchedule.expectedQty, 2, '현재가 기준 회당 예상 매수 수량 계산')
const usDailyBase = {
  dca:true,dcaCycle:'매일',dcaMode:'amount',dcaAmt:10_000,dcaCur:'KRW',
  cur:'USD',curP:70,grp:'주식'
}
const meritzUsSchedule = dcaScheduleContext.cbDcaScheduleSummary({
  ...usDailyBase,broker:'메리츠증권',dcaLastExec:'2026-08-10'
}, '2026-08-10')
const tossUsSchedule = dcaScheduleContext.cbDcaScheduleSummary({
  ...usDailyBase,broker:'토스증권'
}, '2026-08-10')
assert.equal(meritzUsSchedule.nextDate, '2026-08-10', '과거 내부 체결기록과 무관하게 미국주식 예정일 계산')
assert.equal(tossUsSchedule.nextDate, meritzUsSchedule.nextDate, '같은 미국시장·주기 종목은 증권사가 달라도 예정일 통일')
const meritzSummerTiming = dcaScheduleContext.cbDcaBrokerTiming({ ...usDailyBase,broker:'메리츠증권' }, '2026-08-10')
const meritzWinterTiming = dcaScheduleContext.cbDcaBrokerTiming({ ...usDailyBase,broker:'메리츠증권' }, '2026-12-10')
assert.equal(meritzSummerTiming.label, '21:30 주문', '메리츠 미국주식 서머타임 주문 기준 반영')
assert.equal(meritzWinterTiming.label, '22:30 주문', '메리츠 미국주식 표준시간 주문 기준 반영')
assert.equal(dcaScheduleContext.cbDcaBrokerTiming({ ...usDailyBase,broker:'토스증권' }, '2026-08-10').label, '당일 자동주문', '토스 미국주식은 공개된 확정시각 없이 당일 처리로 표시')
assert.equal(dcaScheduleContext.cbDcaBrokerTiming({ ...usDailyBase,cur:'KRW',broker:'삼성증권' }, '2026-08-10').label, '오전 장중', '삼성 국내주식 장중 처리 반영')
assert.equal(dcaScheduleContext.cbDcaPerMonthKRW({
  dcaCycle:'매주',dcaDays:[1,5],dcaMode:'amount',dcaAmt:10_000,dcaCur:'KRW'
}), 86_600, '복수 요일 주간 DCA 월 환산에 선택 요일 수 반영')
assert.match(cobaltSource, /이번 달 남은 매수[\s\S]*remainingCount[\s\S]*remainingAmount[\s\S]*다음 매수[\s\S]*예상 수량/, 'DCA 상단 잔여 일정 위젯과 내역 신규 칼럼 추가')
assert.match(cobaltSource, /예상 처리[\s\S]*cb-dca-timing-cell[\s\S]*x\.timing\.label[\s\S]*x\.timing\.note/, 'DCA 내역에 증권사별 예상 처리 시점 표시')
assert.doesNotMatch(scriptSource, /i\.dcaLastExec\s*=|i\.qty\s*=\s*newTotalQty/, '페이지 로드시 DCA 체결일·보유수량을 임의 변경하지 않음')
assert.doesNotMatch(styleSource, /\.cb-dca-summary-grid/, 'DCA 상단은 카드 다섯 장이 아니라 지표 한 줄(.pro-kpis)')

const riskInsightRows = [
  {
    i:{owner:'본인',grp:'주식',cur:'USD',name:'Apple Inc.',tkr:'AAPL',dca:true,div:100},
    cls:'us',title:'Apple Inc.',val:400,cost:500,gain:-100,
  },
  {
    i:{owner:'본인',grp:'주식',cur:'KRW',name:'KOSPI 200 ETF',tkr:'069500',div:50},
    cls:'kr',title:'KOSPI 200 ETF',val:300,cost:300,gain:0,
  },
  {
    i:{owner:'본인',grp:'현금',cur:'KRW',name:'원화 예수금',tkr:'KRW'},
    cls:'cash',title:'원화 예수금',val:300,cost:300,gain:0,
  },
]
const riskInsightContext = {
  pfolioData:riskInsightRows.map(row=>row.i),
  // 필수지출은 '고정비로 분류된(isFixedCost===true) 지출'만 — 현금 흐름 화면과 같은 기준
  autoTransferData:[
    {owner:'본인',type:'지출',cat:'주거/통신',cycle:'monthly',amt:100,isFixedCost:true},
    {owner:'본인',type:'지출',cat:'저축/투자',cycle:'monthly',amt:500,isFixedCost:true},   // 자산 이동이라 제외돼야 함
    {owner:'본인',type:'지출',cat:'식비',cycle:'monthly',amt:900},                          // 미분류라 합산되지 않아야 함
  ],
  window:{ _balanceSheet:{assets:[],liabilities:[],cashTargetMonths:6}, _dataFreshness:{} },
  goalData:[],
  cbAllRows:()=>riskInsightRows,
  cbLookThrough:()=>({list:[{via:50}],etfCount:1,loaded:true,etfMiss:[]}),
  // ETF 간 중복도는 실제 구현을 넣어 돌린다 — 이 픽스처에는 ETF 가 없으므로 0% 가 나온다.
  cbEtfDoc:()=>({etfs:{}}),
  etfStockRows:entry=>(entry&&Array.isArray(entry.holdings)?entry.holdings:[]),
  etfQuality:()=>({reliable:true}),
  cbMergeRows:rows=>rows,
  cbSectors:()=>({list:[{label:'Technology',pct:40},{label:'Index ETF',pct:30}]}),
  cbDivIncomeKRW:item=>item.div||0,
  cbStrip:ticker=>String(ticker||'').toUpperCase(),
  cbDcaPerMonthKRW:item=>item.dca?100:0,
  _effectiveAutoTransferAmt:at=>at.amt,
  _autoTransferActiveInMonth:()=>true,
  _autoTransferMonthlyEquivalent:at=>at.amt,
  cbDisp:value=>'₩'+Math.round(value),
}
vm.createContext(riskInsightContext)
// 리스크 페이지의 현금 커버리지는 재무상태표의 현금 안전판과 같은 함수를 써야 한다.
// finance.js 의 실제 구현을 넣어 두 화면이 같은 값을 내는지 여기서 검증한다.
;['FIN_DEFAULT_TARGET','FIN_SAVING_CATS'].forEach(name=>{
  const line = financeSource.split('\n').find(l=>l.startsWith(`const ${name}=`))
  assert.ok(line, `${name} 상수를 찾을 수 없음`)
  vm.runInContext(line, riskInsightContext)
})
;['finNewId','finEnsureState','finOwnerF','finRows','finMonthlyFixedCost','finCashSafety']
  .forEach(name=>vm.runInContext(extractFunction(financeSource, name), riskInsightContext))
// cbRiskInsights 가 부르는 함수는 함께 넣는다 — 하나라도 빠지면 ReferenceError 로 죽는다.
;['cbIsEtf','cbSyntheticEtfHoldings','cbEtfCrossOverlap','cbSectorName']
  .forEach(name=>vm.runInContext(extractFunction(cobaltSource, name), riskInsightContext))
// 섹터 표시 이름은 script.js 의 실제 대응표를 넣어 확인한다(키는 영어, 화면 글자만 한글).
const sectorKoBlock = scriptSource.match(/const SECTOR_KO = \{[\s\S]*?\n\};/)
assert.ok(sectorKoBlock, 'SECTOR_KO 대응표를 찾을 수 없음')
vm.runInContext(sectorKoBlock[0], riskInsightContext)
vm.runInContext(extractFunction(scriptSource, 'sectorKo'), riskInsightContext)
;['CB_SINGLE_STOCK_LEV_ISSUER','CB_NOT_SINGLE_STOCK'].forEach(name=>{
  const start = cobaltSource.indexOf(`const ${name}`)
  assert.notEqual(start, -1, `${name} 상수를 찾을 수 없음`)
  vm.runInContext(cobaltSource.slice(start, cobaltSource.indexOf('\n', cobaltSource.indexOf(';', start))), riskInsightContext)
})
vm.runInContext(extractFunction(cobaltSource, 'cbRiskInsights'), riskInsightContext)

// 필수지출 단일 소스: 미분류(식비 900)와 저축/투자(500)는 빠지고 고정비 100만 남는다
const safetyProbe = riskInsightContext.finCashSafety('본인')
assert.equal(safetyProbe.fixed, 100, '고정비로 분류된 지출만 필수지출에 합산')
assert.equal(safetyProbe.pendingCount, 1, '미분류 자동이체는 합산하지 않고 건수만 보고')
assert.equal(safetyProbe.committed, 200, '월 약정액 = 필수지출 + DCA')
const riskInsights = riskInsightContext.cbRiskInsights('본인',{fxPct:40})
const riskInsightById = Object.fromEntries(Array.from(riskInsights, card=>[card.id,card]))
assert.equal(riskInsights.length, 8, '리스크 보조 진단 위젯 8개 (현금 유동성 커버리지는 투자 계획 > 목표로 이동)')
// 카드가 늘어도 그리드가 조용히 버리지 않아야 한다 — 예전에는 4행 고정이라 9번째가 안 보였다.
assert.match(cobaltSource, /const gridRows=Math\.max\(/, '리스크 카드 행 수는 카드 개수를 따른다')
assert.ok(riskInsights.some(c=>c.id==='etf-cross-overlap'), 'ETF 간 중복도 위젯 존재')
assert.equal(riskInsightById['etf-overlap'].value, '5.0%', 'ETF 직접·간접 중복 노출 계산')
for (const coverage of [
  {list:[],etfCount:1,loaded:false,etfMiss:['VOO']},
  {list:[{via:50}],etfCount:2,loaded:true,etfMiss:['VOO']},
]) {
  riskInsightContext.cbLookThrough=()=>coverage
  const overlap=riskInsightContext.cbRiskInsights('본인',{}).find(c=>c.id==='etf-overlap')
  assert.equal(overlap.value,'—','미조회·부분 조회는 0% 또는 전체 비율로 단정하지 않는다')
  assert.notEqual(overlap.tone,'var(--up)','조회 실패를 안전한 상태로 표시하지 않는다')
}
assert.equal(riskInsightById['effective-holdings'].value, '2.9개', 'HHI 역수 기준 실효 종목 수 계산')
assert.equal(riskInsightById['fx-shock'].value, '−4.0%', '환율 10% 하락 민감도 계산')
assert.equal(riskInsightById['country-concentration'].value, '미국 40.0%', '최대 국가 집중도 계산')
assert.equal(riskInsightById['top2-sectors'].value, '70.0%', '상위 두 섹터 집중도 계산')
assert.match(JSON.stringify(riskInsightById['top2-sectors']), /기술 \+ 지수 ETF/, '리스크 카드의 섹터 이름은 한글로 표시')
assert.doesNotMatch(JSON.stringify(riskInsightById['top2-sectors']), /Technology|Index ETF/, '리스크 카드에 영어 섹터 키가 그대로 나오지 않음')
assert.equal(riskInsightContext.sectorKo('Financial Services'), '금융', '섹터 표시 이름 한글 대응')
assert.equal(riskInsightContext.sectorKo('처음 보는 키'), '처음 보는 키', '대응표에 없는 키는 그대로 돌려줌(빈칸으로 만들지 않음)')
for (const key of ['Technology','Financial Services','Health Care','Consumer Discretionary','Consumer Staples','Energy','Communications Services','Industrial Services','Materials & Processing','Real Estate','Utilities','Index ETF','Sector ETF','Other','Cash','Crypto','Gold']) {
  assert.notEqual(riskInsightContext.sectorKo(key), key, `섹터 키 ${key} 에 한글 이름이 있음`)
}
assert.match(scriptSource, /labels\.push\(sectorKo\(sector\)\)/, '트리맵 섹터 칸 이름은 한글')
assert.match(scriptSource, /data-bubble-sector="\$\{safeSec\}"[\s\S]{0,3000}\$\{_cfEsc\(sectorKo\(sec\)\)\}/, '섹터 목록은 글자만 한글이고 클릭 키(data-bubble-sector)는 영어 키 그대로')
assert.equal(riskInsightById['dividend-dependency'].value, '100.0%', '배당원 TOP3 의존도 계산')
assert.ok(!('liquidity-coverage' in riskInsightById), '현금 유동성 커버리지 카드는 리스크 진단에 없다')
assert.equal(riskInsightById['recovery-return'].value, '14.3%', '평가손실 원금 회복 필요 수익률 계산')
assert.doesNotMatch(cobaltSource, /cbHomeTrend\(ownerF\)|cbHomeTotals\(ownerF\)/, '홈의 중복 요약과 추이 제거')
assert.match(cobaltSource, /const riskGridCards=Array\.from\(\{length:gridRows\}[\s\S]*r\.cards\.slice\(row\*2,row\*2\+2\)[\s\S]*insights\.slice\(row\*2,row\*2\+2\)[\s\S]*class="cb-risk-list" role="list"/, '규칙 카드와 보조 진단을 같은 흐름으로 섞어 한 줄 목록에 그린다(2026-11-24)')
assert.match(cobaltSource, /\.sort\(\(a,b\)=>a\.verdict\.rank-b\.verdict\.rank\|\|a\.idx-b\.idx\)/, '경고·주의 카드가 먼저, 같은 단계는 원래 순서')
assert.match(cobaltSource, /<span class="cb-risk-verdict is-\$\{v\.key\}">\$\{v\.label\}<\/span>/, '목록의 줄마다 판정 한 단어')
assert.doesNotMatch(styleSource+workspaceSource, /cb-risk-card-grid|cb-risk-primary-card|cb-risk-insight-card/, '예전 리스크 카드 격자 CSS 는 없앴다(2026-11-24 한 줄 목록)')
assert.match(styleSource, /\.cb-div-tip-owner\{[^}]*var\(--tiptx\)/, '라이트 테마의 어두운 배당 툴팁에서도 소유주명이 밝게 표시')
assert.match(styleSource, /\.cb-thead\{[^}]*background:var\(--panelSolid\)[\s\S]*\.cb-family-table-panel \.cb-family-head,[\s\S]*\.cb-div-history-panel \.cb-div-head\{[\s\S]*box-shadow:0 -12px 0 12px var\(--panelSolid\)/, '대시보드·가족 자산·배당 관리 고정 헤더는 불투명 배경으로 행 내용 비침 방지')

// ── PC 입력란 폭 상한 · 페이지 컴팩트화 ───────────────────────────
assert.match(styleSource, /\.fin-form-grid\{[^}]*minmax\(148px,192px\)[^}]*align-items:end/, '목표·재무 입력란 폭 상한과 하단 정렬')
assert.match(styleSource, /\.cf-fixed-form\{[^}]*minmax\(160px,300px\)[^}]*justify-content:start\}/, '고정비 항목 입력란이 남은 폭을 전부 흡수하지 않게 상한')
// 실현손익 기록 줄: 라벨을 입력 왼쪽에 두고 한 줄로. 실현손익은 고정 폭, 메모만 남는 폭을 쓴다.
assert.match(workspaceSource, /\.cb-tax-entry-form\{display:flex;flex-wrap:wrap;align-items:center/, '실현손익 기록 입력을 한 줄 flex 로 배치')
assert.match(workspaceSource, /\.cb-tax-entry-form>label\{display:flex;flex-direction:row;align-items:center/, '라벨을 드롭다운 왼쪽에 둔다')
assert.match(workspaceSource, /\.cb-tax-entry-form #cb-tax-pl\{width:120px\}/, '실현손익 입력란 고정 폭')
assert.match(workspaceSource, /\.cb-tax-entry-form>label\.cb-tax-memo-field\{flex:1 1 140px;max-width:340px\}/, '메모 입력은 남는 폭만 쓰고 상한을 둔다')
assert.match(cobaltSource, /<label class="cb-tax-memo-field"><span class="sr-only">메모<\/span><input id="cb-tax-memo" class="cb-input" value="[^"]*" placeholder="메모" \/><\/label>/, '메모 폭은 인라인이 아니라 CSS 클래스로 준다')
assert.doesNotMatch(workspaceSource, /cb-tax-entry-form\{grid-template-columns:65px/, '고정 그리드 템플릿은 flex 로 대체했다')
assert.match(styleSource, /\.cb-gift-field\{max-width:216px\}/, '증여 페이지 입력 라벨 폭 상한')
assert.match(styleSource, /@media \(max-width: 768px\) \{[\s\S]*\.cb-gift-field\{max-width:none\}/, '모바일에서는 증여 입력 라벨 폭 상한 해제')
assert.match(cobaltSource, /const field = \(label, input, cls\) => `<label class="cb-gift-field\$\{cls\?' '\+cls:''\}" style="display:flex;flex-direction:column;gap:5px">/, '증여 입력 라벨이 폭 상한 클래스를 달고, 폭은 인라인 style 에 두지 않는다')
assert.match(styleSource, /\.cb-scroll\{[^}]*padding:0 6px 24px 0\}/, '본문 하단 데드 스페이스 축소')
assert.match(styleSource, /\.fin-section\{padding:13px 16px;margin-top:9px/, '재무 카드 내부·바깥 여백 압축')
// 목표 비중 카드(목표 입력·현재 vs 목표·대표 자산 배분 비교)는 2026-12-10 사용자 결정으로 없앴다 — 매크로 비중 제안(pages/macro-tilt.js)
assert.doesNotMatch(financeSource, /fin-target-inputs|fin-target-actions|fin-rebal-table|finPortfolioReferences/, '목표 비중 입력·조정표·대표 배분 비교는 없다')
assert.doesNotMatch(workspaceSource + styleSource, /\.fin-target-|\.fin-rebal-|\.fin-reference|\.fin-bullet/, '쓰지 않는 CSS 도 함께 걷어 낸다')
assert.match(workspaceSource, /\.mtl-tr\{display:grid;grid-template-columns:minmax\(104px,1\.1fr\) [^}]*\}/, '매크로 제안 표는 클래스 격자(인라인 폭 없음)')
assert.match(workspaceSource, /\.mtl-tr \.r\{text-align:right\}/, '숫자 칸(기준·현재·제안·기울기·새 돈)은 머리글까지 오른쪽 정렬')
// 고정비 등록 줄의 세로 정렬 — 세 값은 항상 같아야 한다
{
  const h = [...styleSource.matchAll(/(?:\.btn-submit\{[^}]*|\.cf-fixed-form \.form-input\{[^}]*|\.cf-fixed-check\{[^}]*)height:(\d+)px/g)].map(m => m[1])
  assert.strictEqual(h.length, 3, '높이를 고정하는 세 규칙이 모두 존재')
  assert.strictEqual(new Set(h).size, 1, `고정비 등록 줄 컨트롤 높이 불일치: ${h.join('/')}`)
}

// 현금 흐름 기록 창(2026-11-26 사용자 결정): ＋ 수입 = [내 수입 | N월 아내 월급·송금], － 지출 = [한 번 | 자동이체 (매달)]
{
  const cashflowSource = readSource('script.js')
  const render = extractFunction(cashflowSource, 'cfEntryRender')
  assert.match(render, /\[\['mine','내 수입'\],\['wife',`\$\{Number\(e\.ym\.slice\(5\)\)\}월 \$\{CF_XFER_FROM\} 월급·송금`\]\]:\[\['once','한 번'\],\['auto','자동이체 \(매달\)'\]\]/, '수입·지출 탭 이름')
  assert.match(render, /aria-pressed="\$\{e\.tab===k\}"/, '탭은 aria-pressed 밑줄형')
  assert.match(render, /tabs\.hidden=editing;/, '수정할 때는 탭을 바꾸지 않는다')
  const fields = extractFunction(cashflowSource, 'cfEntryFieldsHtml')
  assert.match(fields, /id="cf-w-pay"[\s\S]*id="cf-w-sent"[\s\S]*id="cf-w-date"[\s\S]*id="cf-w-result" role="status"/, '아내 탭: 월급·보낸 돈·보낸 날 → 아내 지출(자동)')
  assert.match(fields, /id="cf-e-cycle" onchange="cfEntryCycle\(\)"[\s\S]*id="cf-e-dom-group"[\s\S]*id="cf-e-dow-group" hidden/, '자동이체 탭: 주기에 따라 결제일·요일')
  assert.match(fields, /id="cf-e-fixed" checked> 고정비에 포함/, '자동이체는 기본으로 고정비에 포함')
  assert.match(extractFunction(cashflowSource, 'cfEntryCycle'), /dom\.hidden=c!=='monthly';[\s\S]*dow\.hidden=c!=='weekly';/)
  assert.match(cashflowSource, /addEventListener\('pointerdown',e=>\{_cfEntryDownOutside=[\s\S]*_cfEntryDownOutside\)cfEntryClose\(\)/, '안에서 누른 채 끌고 나오면 닫지 않는다')
}
console.log('PASS 후속 UI·INDEX ETF·현금 흐름·배당 상세')

const lateMonth=upcomingContext.cbUpcomingDividendSchedule([{tkr:"TEST",incomeKRW:120,d:{months:[8],payDay:null}}],90,"2026-09-20T00:00:00");
assert.equal(lateMonth.length,1,"15일이 지나도 날짜 미정 월 배당은 사라지지 않는다");
assert.equal(lateMonth[0].exact,false,"추정 일정은 확정일이 아니다");
assert.equal(lateMonth[0].boundary,true,"90일 경계 월의 불확실성을 보존한다");

// 공시된 지급일이 있으면 '경' 없이 확정으로(2026-11-24)
{
  const ctx = upcomingContext
  ctx.divPayDateFor = (d, y, m0) => (y === 2026 && m0 === 11 ? { date: new Date(2026, 11, 15), exact: true } : { date: new Date(y, m0, d.payDay), exact: false })
  const ev = ctx.cbUpcomingDividendSchedule([{ tkr: 'O', incomeKRW: 1200, d: { months: [10, 11], payDay: 14 } }], 60, '2026-11-01T00:00:00')
  assert.equal(ev.find(x => x.date.getMonth() === 11).dateLabel, '12월 15일'); assert.equal(ev.find(x => x.date.getMonth() === 11).exact, true)
  assert.equal(ev.find(x => x.date.getMonth() === 10).dateLabel, '11월 14일경', '공시가 없는 달은 추정 표시')
  delete ctx.divPayDateFor
}
// 2026-11-11 배당 상단 카드 — 보조 문구는 제목 줄 오른쪽, 연간 카드에는 세전/세후·소유주 표시가 없다
// 2026-11-25 숫자 카드 한 벌 — 보조 문구는 값 아래 줄(다른 화면 숫자 카드와 같은 순서)로 옮겼다
{
  // 2026-12-02 재설계 → 2026-12-06 시안3: 큰 합계·사실 줄은 지표 한 줄(cbDivKpis) 첫 칸 '1년 배당 예상'(기준·지금 보유 기준을 밝힘) 한 번.
  assert.match(cobaltSource, /\{label:'1년 배당 예상', value:cbDisp\(divAnnual\), wide:true, countUp:true,\n\s*viz:cbVizSeg\([^\n]*\n\s*left:`\$\{basisLabel\} · 지금 보유 기준`/, '큰 합계 한 번(아래 작은 그림 = 종목 조각, 2026-12-09)')
  assert.doesNotMatch(cobaltSource + workspaceSource, /cb-divh-total|cb-divh-fact|cb-fin-income-/, '옛 큰 합계·사실 줄·소유주 배당세 카드는 없앴다')
  assert.doesNotMatch(cobaltSource + workspaceSource, /cb-div-summary-|cb-div-top3-/, '예전 숫자 카드·TOP 3 카드는 없앴다')
  assert.match(workspaceSource, /\.cb-dca-head,\.cb-dca-row\{display:grid;grid-template-columns:62px minmax\(170px,2\.4fr\) minmax\(84px,\.8fr\) minmax\(84px,\.8fr\) minmax\(84px,\.8fr\) minmax\(124px,\.9fr\) minmax\(76px,\.7fr\) minmax\(88px,\.8fr\);column-gap:8px;align-items:center;min-width:840px;/, '적립식 규칙 표는 격자 — 종목 칸이 남는 폭을 독차지하지 않는다(월 환산 칸 없음, 2026-11-25)')
  assert.doesNotMatch(cobaltSource, /cbSortBtn\('dca','monthly'/, "적립식 표에 '월 환산' 칸을 다시 넣지 않는다 — 오른쪽 매수 배분 카드와 같은 값")
  assert.match(cobaltSource, /<div class="cb-thead cb-dca-head">\s*<span>\$\{cbSortBtn\('dca','owner','소유주','text'\)\}<\/span><span>\$\{cbSortBtn\('dca','name','종목','text'\)\}<\/span>/, "머리줄 '종목'은 들여쓰지 않아 국기와 같은 선에서 시작한다")
  assert.match(workspaceSource, /\.fin-tree\.is-acct\{grid-template-columns:/, '계좌별 내역은 트리 한 격자 — 계좌 줄과 종목 줄이 같은 칸 틀(subgrid)을 쓴다')
  assert.doesNotMatch(workspaceSource, /\.acct-row|\.acct-holding\{/, '예전 계좌별 표 규칙은 지웠다')
}

// 2026-11-16 2차 — 가족 증여 결과 우선, 버튼·글꼴 한 벌(홈 평면 도넛·섹터 타일은 2026-12-02 재설계에서 장부가 대신)
{
  assert.doesNotMatch(cobaltSource + fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), /AssetAllocation3D|allocation-3d|cb-allocation-visual/, '입체 도넛(비중 왜곡)은 없앴다')
  assert.match(cobaltSource, /\$\{childPvT>0\?`<div class="cb-gift-detail">\$\{childBody\}<\/div>`:giftEmptyNote\}[\s\S]*?\$\{giftEditBox\('child',childSettings,!\(childPvT>0\),childPrior\)\}/, '가족 증여: 결과 → 계획 수정(한 줄로 접힘) 순서, 금액 0 이면 안내')
  assert.match(cobaltSource, /const giftEditBox=[^\n]*<summary><span class="cb-gift-edit-t">계획 수정<\/span><small>[^<]*<\/small><\/summary>\$\{inner\}\$\{priorAmountField\(kind,prior\)\}<\/details>/, "그래프 아래는 '계획 수정' 한 줄 — 실제 증여 확인란 없음(2026-12-08)")
  assert.match(cobaltSource, /const priorAmountField=\(kind,prior\)=>prior\.fromLedger&&prior\.count>0\?'':/, '수기 합계 칸은 기록장이 비었을 때만(기록장 합계는 위 표에 있다)')
  assert.doesNotMatch(cobaltSource, /cbGiftSetPrior\('\$\{kind\}','(confirmed|asOf)'|cb-gift-prior-check|giftEditState/, '확인 체크·기준일 칸을 다시 두지 않는다(2026-12-08 소연)')
  assert.match(cobaltSource, /\$\{spouseT>0\?`<div class="cb-gift-detail">\$\{spouseBody\}<\/div>`:giftEmptyNote\}/, '금액이 0 인 부부 계획은 빈 그래프 대신 안내')
  // 계획 수정 입력칸은 한 줄(2026-12-08 소연 '입력칸이 두 줄이라 보기 싫다') — 설정 칸과 금액 칸이 한 줄(cb-gift-plan-row 하나)
  for (const name of ['childSettings', 'spouseSettings']) {
    const src = cobaltSource.match(new RegExp('const ' + name + '=`[\\s\\S]*?`;\\n'))[0]
    assert.equal((src.match(/<div /g) || []).length, 1, name + ': 입력칸을 두 줄로 나누지 않는다')
    assert.match(src, /^const \w+=`\s*<div class="cb-gift-plan-row"/, name + ': 한 줄 칸')
    assert.doesNotMatch(src, /공제 자동 갱신일이 아닙니다/, name + ': 같은 안내는 탭 위 설명줄에만')
  }
  assert.match(workspaceSource, /\.cb-gift-plan-row\{display:flex;flex-wrap:wrap;/, '좁으면 금액 칸이 다음 줄로(줄바꿈), 넓으면 한 줄')
  assert.match(cobaltSource, /연령대는 공제 자동 갱신일이 아닙니다 · \$\{years\}년 계획/, '탭 설명줄이 연령대 = 공제 갱신일 아님을 밝힌다')
  assert.doesNotMatch(workspaceSource + styleSource, /\.cb-gift-settings/, '예전 설정 칸 격자는 지웠다')
  assert.match(cobaltSource, /ontoggle="_cbGiftEditOpen\.\$\{kind\}=this\.open"/, "'계획 수정' 펼침 상태는 재렌더에도 유지")
}

// 2026-11-17 내역 표 한 벌 — 소유주 이름표·국기·칼럼 이름·손익 색
{
  const pagesSource = fs.readFileSync(new URL('../../workspace-pages.js', import.meta.url), 'utf8')
  const tables = cobaltSource + pagesSource
  assert.match(cobaltSource, /function cbOwnerTag\(owner, fallback\)\{[\s\S]*class="cb-owner-tag/, '소유주 표시는 한 함수가 그린다(2026-12-09 부터 색 점·테두리 없이 이름 글자)')
  assert.doesNotMatch(tables, /width:7px;height:7px;border-radius:50%;background:\$\{(cbOwnerColor|ownerOf)/, '소유주 점을 표마다 인라인으로 복사하지 않는다')
  assert.ok((tables.match(/cbOwnerTag\(/g) || []).length >= 6, '가족·배당·적립식·세금 표가 같은 소유주 표시를 쓴다(계좌별 보기는 트리의 소유주 줄, 홈은 2026-12-02 부터 자산군 장부의 색 점)')
  assert.match(pagesSource, /holdingName:h=>`<span class="acct-asset" title="[^"]*">\$\{cbFlagCell\(h,24,14\)\}/, '계좌별 보기의 종목 줄에도 국기·자산 아이콘')
  // 손익 색: 이익·손실만 색, 0·취득가 미상·현금은 회색
  const gainFn = new Function(cobaltSource.match(/function cbGainStyle\(v, unknown\)\{[\s\S]*?\n\}/)[0] + '; return cbGainStyle;')()
  assert.equal(gainFn(10), 'color:var(--up)')
  assert.equal(gainFn(-10), 'color:var(--dn)')
  assert.equal(gainFn(0), 'color:var(--lab)', '0 은 초록이 아니라 회색')
  assert.equal(gainFn(10, true), 'color:var(--lab)', '취득가 미상·현금은 회색')
  assert.match(workspaceSource, /#view-holdings \.pt-table td\.c-up\{color:var\(--up\)[^}]*\}\s*#view-holdings \.pt-table td\.c-dn\{color:var\(--dn\)/, '보유 목록 손익 칸도 색(기본 칸 색 규칙에 지워지지 않게)')
  // 머리글 이름 한 벌
  assert.doesNotMatch(scriptSource, /<th[^>]*>(종목명\/티커|자산명|은행\/기관)<\/th>|'평가금액\(KRW\)'|'수익금\(KRW\)'/, '보유 목록 머리글은 종목 / 평가액 / 평가손익')
  assert.doesNotMatch(tables, />(종목명|종목명 · 티커|평가금액)<\/(th|span)>/, '코발트 표 머리글에 옛 이름을 남기지 않는다')
  assert.match(scriptSource, /portfolioSortHeader\(grpName,'valKRW','평가액'\)\}\$\{portfolioSortHeader\(grpName,'profit','평가손익'\)\}/)
}

// 2026-11-18 화면 개선: 보유 목록 '종목' 머리글 들여쓰기 제거, 계좌 배치 진단 트리는 subgrid 한 격자
assert.doesNotMatch(styleSource, /th\.holdings-asset-head\{padding-left:39px/, "보유 목록 '종목' 머리글은 국기 칸부터 시작(들여쓰기 없음)")
assert.match(workspaceSource, /\.fin-tree\{min-width:900px;display:grid;grid-template-columns:minmax\(200px,max-content\) [^}]*minmax\(320px,1fr\)/, '계좌 배치 진단: 이름 칸은 가장 긴 이름만큼, 남는 폭은 진단 칸')
assert.match(workspaceSource, /\.fin-tree-row\{display:grid;grid-column:1\/-1;grid-template-columns:subgrid;/, '트리 줄은 부모 격자를 공유(subgrid) — 칸이 줄마다 어긋나지 않게')
assert.match(cobaltSource, /<div class="cb-tax-hist-top">\s*<div class="cb-panel-title">[\s\S]*?<div class="cb-tax-entry-form">[\s\S]*?<span class="cb-tax-hist-tools">[\s\S]*?cb-tax-import/, '실현손익: 제목·입력 줄·거래내역 가져오기를 한 줄에')
assert.doesNotMatch(workspaceSource, /\.cb-tax-hist-row>:nth-child\(5\)\{text-align:center/, '세제 구분은 가운데가 아니라 왼쪽 정렬(계좌와 세제 사이 빈칸 축소)')


// 2026-11-18 표 정렬 — 머리글을 누르면 그 칸으로, 다시 누르면 반대, 값 없음은 끝, 다른 화면으로 옮기면 기본 순서
{
  const ctx = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'], cbRerender() { ctx.rerenders++ }, rerenders: 0, cbRestoreFilterFocus() {}, _cobaltActive: 'cdash' })
  vm.runInContext(['cbSortCompare', 'cbSortRows', 'cbSortDir', 'cbAriaSort', 'cbSortBtn', 'cbTableSortClick', 'cbOwnerRank', 'cbHoldingSortGetters', 'cbResetViewState'].map(n => extractFunction(cobaltSource, n)).join('\n') + '\nvar _cbTableSort={};', ctx)
  const rows = [
    { key: 'a', title: '애플', i: { owner: '아내', grp: '주식', qty: 2 }, qty: 2, val: 300, cost: 200, gain: 100, gainPct: 0.5 },
    { key: 'b', title: '골드바', i: { owner: '본인', grp: '금', qty: 1, costUnknown: true }, qty: 1, val: 900, cost: 0, gain: 0, gainPct: null },
    { key: 'c', title: '삼성전자', i: { owner: '아버지', grp: '주식', qty: 10 }, qty: 10, val: 500, cost: 600, gain: -100, gainPct: -1 / 6 },
    { key: 'd', title: '원화 예수금', i: { owner: '본인', grp: '현금', qty: 1000 }, qty: 1000, val: 1000, cost: 1000, gain: 0, gainPct: null },
  ]
  const order = () => Array.from(ctx.cbSortRows('home', rows, ctx.cbHoldingSortGetters()), r => r.key)
  assert.deepEqual(order(), ['a', 'b', 'c', 'd'], '정렬하지 않으면 화면의 기본 순서 그대로')
  ctx.cbTableSortClick('home', 'gain', 'num')
  assert.deepEqual(order(), ['a', 'c', 'b', 'd'], '숫자 칸은 첫 클릭 내림차순 · 취득가 미상과 현금은 끝')
  assert.equal(ctx.rerenders, 1, '정렬은 렌더 때 적용 — 시세 갱신으로 다시 그려도 유지된다')
  ctx.cbTableSortClick('home', 'gain', 'num')
  assert.deepEqual(order(), ['c', 'a', 'b', 'd'], '다시 누르면 오름차순 · 값 없음은 여전히 끝')
  assert.equal(ctx.cbAriaSort('home', 'gain'), 'ascending')
  ctx.cbTableSortClick('home', 'owner', 'text')
  assert.deepEqual(order(), ['b', 'd', 'a', 'c'], '소유주는 글자 칸 — 첫 클릭 오름차순(소유주 순서), 같은 값끼리는 기본 순서')
  ctx.cbTableSortClick('home', 'avg', 'num')
  assert.deepEqual(order(), ['a', 'c', 'b', 'd'], '평단가는 원화 환산(매입금액 ÷ 수량)으로 비교')
  const btn = ctx.cbSortBtn('home', 'avg', '평단가')
  assert.match(btn, /class="cb-sort-btn is-on" data-sort-btn="home:avg"[^>]*>평단가<i class="cb-sort-ind"/, '켜진 칸 표시 · 화살표는 어느 칸이든 칼럼명 오른쪽')
  assert.doesNotMatch(cobaltSource + workspaceSource, /cb-sort-btn[^"'`]*\bis-r\b|\.cb-sort-btn\.is-r/, '오른쪽 정렬 칸도 화살표를 글자 앞에 두지 않는다(사용자 결정)')
  assert.match(workspaceSource, /\.cb-sort-ind\{position:absolute;top:50%;left:calc\(100% \+ 2px\)/, '화살표는 칼럼명 바로 오른쪽(절대 위치)')
  assert.match(btn, /<span class="sr-only">, 내림차순 정렬됨<\/span>/, '정렬 상태를 화면 낭독기에도 알린다')
  assert.match(ctx.cbSortBtn('home', 'name', '종목', 'text'), /class="cb-sort-btn" data-sort-btn="home:name"[^>]*>종목<i class="cb-sort-ind" aria-hidden="true">↕<\/i><\/button>/)
  vm.runInContext('var _calDay=null,_acctOpen=new Set();cbResetViewState();', ctx)
  assert.deepEqual(order(), ['a', 'b', 'c', 'd'], '다른 화면으로 옮기면(cbResetViewState) 기본 순서')
  // 대상 표: 구성원 비교·배당·적립식·계좌별 보기·ETF 구성종목·보유 목록. 홈은 2026-12-02 부터 정렬 표 대신 자산군 장부(평가액 큰 순 고정).
  for (const t of ['div', 'dca']) assert.match(cobaltSource, new RegExp(`cbSortRows\\('${t}',`), `${t} 표는 렌더 때 정렬한다`)
  assert.doesNotMatch(cobaltSource, /cbSortRows\('home',/, '홈 장부는 머리글 정렬이 없다(자산군·종목 모두 평가액 큰 순)')
  const pages = fs.readFileSync(new URL('../../workspace-pages.js', import.meta.url), 'utf8')
  const etf = fs.readFileSync(new URL('../../etf-explorer.js', import.meta.url), 'utf8')
  assert.match(pages, /cbSortRows\('acct',finAccountTree\(treeRows\),sortGet\)/, '계좌별 보기는 각 단계 안에서 정렬')
  assert.ok(etf.indexOf("cbSortRows('etf'") < etf.indexOf('const pages=Math.max(1,Math.ceil(rows.length/ETF_PAGE_SIZE))'), 'ETF 구성종목은 쪽을 나누기 전에 정렬')
  assert.match(cobaltSource, /if\(table==='etf'&&typeof etfRefreshResults==='function'\)\{ _etfPage=0;/, 'ETF 정렬은 1쪽으로 돌아가고 표만 다시 그린다')
  assert.match(scriptSource, /portfolioSortHeader\(grpName,'name','종목','text-left holdings-asset-head'\)/, '보유 목록 종목·계좌·소유주 칸도 정렬')
  assert.match(scriptSource, /Object\.entries\(_sortState\)\.forEach\(\(\[g,st\]\)=>applyPortfolioSort\(/, '보유 목록은 다시 그린 뒤 정렬을 되살린다')
  assert.match(cobaltSource, /function cbResetViewState\(\)\{[\s\S]*?_cbTableSort=\{\};[\s\S]*?_sortState=\{\}/, '화면을 옮기면 모든 표 정렬을 지운다')
}

// 2026-11-18 2차 — 3층 막대 경계 정렬, 일정·시뮬레이터 오른쪽 정렬
{
  const financeSource = fs.readFileSync(new URL('../../finance.js', import.meta.url), 'utf8')
  const ctx = { Math, cbNoteBtn: (k, h) => `<button class="cb-note-btn">읽는 법</button><template class="cb-note-body">${h}</template>`, cbEsc: v => String(v), cbDisp: v => String(v), cbOwnerColor: () => '#000' }
  vm.createContext(ctx)
  vm.runInContext(extractFunction(financeSource, 'finAccountTree') + '\n' + extractFunction(financeSource, 'finTreeHtml'), ctx)
  const row = (owner, broker, acc, value) => ({ owner, broker, acc, value, dividend: 0, share: value / 10, type: '일반', tone: 'ok' })
  const tree = ctx.finAccountTree([row('본인', 'A', '일반', 50), row('본인', 'A', 'ISA', 7), row('본인', 'B', '연금', 3), row('아내', 'C', '일반', 40)])
  const html = ctx.finTreeHtml(tree, 100, { head: [], cells: () => [] })
  const widths = cls => [...html.matchAll(new RegExp(`fin-ice-seg ${cls}[^"]*" style="flex:0 0 ([0-9.]+)%`, 'g'))].map(m => Number(m[1]))
  const l1 = widths('l1'), l2 = widths('l2'), l3 = widths('l3')
  assert.deepEqual(l1, [60, 40], '소유주 칸 폭 = 평가액 % (flex 몫이 아니라 직접 지정)')
  assert.ok(Math.abs(l2[0] + l2[1] - l1[0]) < 1e-6 && Math.abs(l3[0] + l3[1] + l3[2] - l1[0]) < 1e-6, '본인의 증권사·계좌 칸 합 = 본인 칸 폭 — 경계가 같은 자리')
  assert.match(workspaceSource, /\.fin-ice-seg\{box-sizing:border-box;min-width:0;height:34px;display:flex;align-items:center;padding:0;border:0;box-shadow:/, '칸에 padding·테두리를 두지 않는다(층마다 고정 여백이 몫을 깎아 경계가 어긋났다)')
  // 2026-12-11 Eddie '월과 카드를 한 줄에' — 예전 오른쪽 정렬 한 줄 대신 달 칸 + 요약 카드 네 장이 한 줄
  assert.match(workspaceSource, /\.cal-top\{display:grid;grid-template-columns:auto minmax\(0,1fr\);/, '일정의 달 고르기와 요약 카드는 한 줄')
  assert.match(workspaceSource, /\.sim-view-tabs(?:,\.view-mode-bar)?\{gap:4px;justify-content:flex-end;/, '투자 시뮬레이터 세 탭은 오른쪽 정렬')
}

// ── 2026-11-23 작은 것들 ──
{
  const ctx = vm.createContext({})
  // 점수 고리(cbRingSvg)는 2026-12-02 재설계에서 점수 계산서(cbRiskReceiptHtml)로 바뀌었다 — 잠정 점수는 회색 글자 + 한 줄 안내.
  // 2026-12-06 시안3: 큰 점수는 지표 줄 첫 칸(cbRenderRisk 의 cbProKpis)으로 옮겼다 — 색 규칙은 그 칸에.
  vm.runInContext(extractFunction(cobaltSource, 'cbUpDn'), ctx)
  vm.runInContext('var cbEsc=v=>String(v);var cbNoteBtn=(k,h)=>`<button>읽는 법</button><template>${h}</template>`;var cbProHead=(t,r)=>`<h>${t}</h>${r}`;' + extractFunction(cobaltSource, 'cbRiskReceiptHtml'), ctx)
  const firm = ctx.cbRiskReceiptHtml({ score: 80, grade: '양호', color: 'var(--up)', provisional: false, cards: [{ title: 'a', lvl: 1 }] }, '<dist>')
  const prov = ctx.cbRiskReceiptHtml({ score: 80, grade: '양호', color: 'var(--up)', provisional: true, cards: [{ title: 'a', lvl: 1 }] })
  assert.match(firm, /<h>점수는 이렇게<\/h>[\s\S]*−10[\s\S]*<dist>/, '감점 줄 + 판정 분포')
  assert.doesNotMatch(firm, /data-count-up|잠정 점수/, '큰 점수는 계산서에 두 번 쓰지 않는다')
  assert.match(prov, /<p class="cb-risk-note">ETF 구성 자료를 다 받기 전이라 잠정 점수입니다/, '잠정 점수라고 화면에 그대로 밝힌다(상태 글은 읽는 법 뒤로 숨기지 않는다)')
  assert.doesNotMatch(firm, /cb-risk-note/, '늘 같은 설명은 읽는 법 뒤로(사용자 결정 2026-12-10 A안)')
  assert.match(firm, /<template>[^]*100점에서 시작해 규칙 1개로 깎습니다/)
  assert.match(cobaltSource, /col=r\.provisional\?'var\(--lab\)':r\.color;[\s\S]*\{label:'리스크 점수'[^}]*countUp:true, from:100, tone:`color:\$\{col\}`/, '확정 점수는 판정 색, 잠정 점수는 회색(지표 칸)')
  assert.equal(ctx.cbUpDn(0), 'color:var(--lab)', '0 은 회색')
  assert.equal(ctx.cbUpDn(1), 'color:var(--up)')
  assert.equal(ctx.cbUpDn(-1), 'color:var(--dn)')
}
assert.doesNotMatch(cobaltSource, />=0\?'\+':''\)\+cbKrw\(/, '세금 카드의 0원에 + 를 붙이지 않는다')
assert.match(cobaltSource, /const pos=Math\.max\(minPos,\.\.\.vs\.filter\(v=>v>0\)\)[\s\S]*const YB=panel\(vals,40000,/, '빈 세금 그래프 눈금이 +0만을 반복하지 않게 바닥값(월별 줄 4만 원)')
{
  const ws = fs.readFileSync(new URL('../../workspace-pages.js', import.meta.url), 'utf8')
  assert.match(ws, /\$\{reportCoverStats\(cur,prev,adjacent,ownerF,todayKey,live,!!split,/, '결산 표지에 핵심 숫자(넣은 돈 막대가 있으면 전월 대비 칸은 그 막대가 대신한다)')
  const fn = extractFunction(ws, 'reportCoverStats')
  const ctx = vm.createContext({
    cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'),
    cbSignDisp: v => (v > 0 ? '+' : '') + Math.round(v),
    cbGainStyle: v => v > 0 ? 'color:var(--up)' : 'color:var(--lab)',
    reportYmLabel: ym => ym,
    reportDividendYear: () => ({ months: Array.from({ length: 12 }, (_, i) => ({ v: i === 9 ? 5000 : 0, kind: 'rec' })) }),
  })
  vm.runInContext(fn, ctx)
  const html = ctx.reportCoverStats({ ym: '2026-10', v: 1000000, entry: { goals: [{ target: 100, now: 100 }, { target: 100, now: 50 }] } }, { ym: '2026-09', v: 900000 }, true, null, '2026-11-23', false)
  assert.match(html, /월말 투자자산/)
  assert.match(html, /전월 대비[\s\S]*\+100000/)
  assert.match(html, /이 달 배당\(기록\)[\s\S]*₩5,000/)
  assert.match(html, /2개 중 1개 달성/)
}
{
  // 연간 표지에도 숫자 4칸(2026-11-23) — 뒤 장의 값을 꺼낼 뿐
  const ws = fs.readFileSync(new URL('../../workspace-pages.js', import.meta.url), 'utf8')
  assert.match(ws, /\$\{reportYearCoverStats\(year,start,last,base,ongoing,ownerF,todayKey,!!ySplit,/, '연간 표지에 핵심 숫자')
  const ctx = vm.createContext({
    cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'),
    cbSignDisp: v => (v > 0 ? '+' : '') + Math.round(v),
    cbGainStyle: v => v > 0 ? 'color:var(--up)' : 'color:var(--lab)',
    reportYmLabel: ym => ym,
    reportDividendYear: () => ({ months: Array.from({ length: 12 }, (_, i) => ({ v: i < 10 ? 1000 : 2000, kind: i < 10 ? 'rec' : 'est' })) }),
    reportRealizedYear: () => ({ count: 2, sum: 300000 }),
  })
  vm.runInContext(extractFunction(ws, 'reportYearDivCell'), ctx); vm.runInContext(extractFunction(ws, 'reportYearCoverStats'), ctx)
  const start = { ym: '2025-12', v: 1000000 }, last = { ym: '2026-11', v: 1500000 }
  const html = ctx.reportYearCoverStats('2026', start, last, start, true, null, '2026-11-23')
  assert.match(html, /오늘 투자자산[\s\S]*₩1,500,000/)
  assert.match(html, /연초 대비[\s\S]*\+500000[\s\S]*수익률 아님/)
  assert.match(html, /올해 배당[\s\S]*₩14,000[\s\S]*기록 \+ 남은 달 예상/)
  assert.match(html, /실현손익[\s\S]*\+300000[\s\S]*2건/)
  const one = ctx.reportYearCoverStats('2026', last, last, null, false, null, '2026-11-23')
  assert.doesNotMatch(one, /대비/, '비교할 점이 없으면 대비 칸을 그리지 않는다')
}
{
  // 2026-12-02 결산 표지 — 큰 문장 한 줄 + '넣은 돈 vs 값이 오른 몫' 막대. 두 조각의 합 = 문장의 금액(시장 몫 = 변화 − 넣은 돈).
  const ws = fs.readFileSync(new URL('../../workspace-pages.js', import.meta.url), 'utf8')
  const ctx = vm.createContext({
    cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'),
    cbSignDisp: v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)),
    cbGainStyle: v => v > 0 ? 'color:var(--up)' : v < 0 ? 'color:var(--dn)' : 'color:var(--lab)',
  })
  vm.runInContext(extractFunction(ws, 'reportCoverSplitHtml'), ctx)
  const up = ctx.reportCoverSplitHtml('지난달보다', 1000000, 600000, '')
  assert.match(up, /지난달보다 <span data-rep-count>₩1,000,000<\/span> 늘었습니다/, '금액만 따로 — 장이 들어올 때 0 에서 올라간다')
  assert.match(up, /새로 넣은 돈<b class="cb-num" data-rep-count>\+600000/)
  assert.match(up, /값이 오른 몫<b class="cb-num" data-rep-count style="color:var\(--up\)">\+400000/, '시장 몫 = 변화 − 넣은 돈')
  assert.match(up, /flex:0\.6000[\s\S]*flex:0\.4000/, '막대 조각은 두 몫의 비율')
  const dn = ctx.reportCoverSplitHtml('지난달보다', -200000, 300000, '')
  assert.match(dn, /₩200,000<\/span> 줄었습니다/)
  assert.match(dn, /값이 내린 몫<b class="cb-num" data-rep-count style="color:var\(--dn\)">−500000/, '넣었는데 줄었으면 내린 몫이 더 크다')
  assert.match(dn, /class="is-dn"/)
  const only = ctx.reportCoverSplitHtml('지난달보다', 500000, null, '기록이 없는 달이 있어 나누지 않았습니다.')
  assert.doesNotMatch(only, /rep-cover-split|rep-cover-legend/, '넣은 돈을 모르면 문장만')
  assert.match(only, /rep-cover-note/)
}
console.log('PASS: 2026-11-23 작은 것들·표지·리밸런싱 표')
for (const v of ['totalDue', 'genDue', 'isaDue']) assert.match(cobaltSource, new RegExp(`heroTone:${v}>0\\?'var\\(--dn\\)':'var\\(--lab\\)'`), `${v} 0원은 회색`)

// 2026-12-12 전체 다시 점검 — 그래프 눈금 글자 실제 크기·합계 줄·짧은 이름·조회 중 멈춤
{
  const ctx = {}
  vm.createContext(ctx)
  vm.runInContext(cobaltSource.match(/const CB_DIV_ETF_BRANDS=[^\n]*\n/)[0].replace('const ', 'var '), ctx)
  vm.runInContext(extractFunction(cobaltSource, 'cbDivMonthName'), ctx)
  assert.equal(ctx.cbDivMonthName({ ticker: '360750', title: 'TIGER 미국S&P500' }), '미국S&P500', '국내 ETF 는 운용사 이름을 뗀다')
  assert.equal(ctx.cbDivMonthName({ ticker: '069500', title: 'KODEX 200' }), 'KODEX 200', "떼면 숫자만 남는 이름('200')은 그대로")
  assert.equal(ctx.cbDivMonthName({ ticker: 'SCHD', title: 'Schwab US Dividend' }), 'SCHD', '미국은 티커')
  // 증여 그래프: 그림 좌표 = 칸 폭(px), 높이는 예전 비율·휴대폰 200 아래로 안 낮춤, 마우스 칸 여백은 그래프 여백과 같은 값
  vm.runInContext(cobaltSource.match(/const CB_GIFT_CHART_PAD = [^\n]*\n/)[0].replace('const ', 'var '), ctx)
  vm.runInContext(extractFunction(cobaltSource, 'cbGiftChartSize'), ctx)
  assert.deepEqual({ ...ctx.cbGiftChartSize(507) }, { w: 507, h: 272, l: '11.83', r: '1.97' })
  assert.deepEqual({ ...ctx.cbGiftChartSize(336) }, { w: 336, h: 200, l: '17.86', r: '2.98' })
  assert.equal(ctx.cbGiftChartSize(undefined).w, 560, '처음 그릴 때(칸 없음)는 예전 폭 — 넣은 뒤 cbGiftChartFit 이 다시 잰다')
  assert.doesNotMatch(cobaltSource, /left:9\.64%;right:1\.79%/, '마우스 칸 여백을 숫자로 박지 않는다(그래프 여백 60px 과 어긋났다)')
  assert.match(cobaltSource, /cb-gift-legend/, '증여 그래프 색 뜻(회색·초록·주황)은 범례로')
  // 홈 투자자산 추이: 넣은 뒤 칸 폭을 재서 다르면 그 그림만 다시 그린다
  assert.match(cobaltSource, /function cbDashTrendSvg\(pts, fitW\)\{[\s\S]*?const W=fitW>0\?Math\.round\(fitW\):/, '추이 그림 폭 = 잰 칸 폭')
  assert.match(cobaltSource, /const H=narrow\?200:Math\.round\(236\*W\/820\)/, 'PC 높이는 예전 비율 — 카드 높이 그대로')
  assert.match(workspaceSource, /\.pro-attr-sum\{align-self:stretch;[^}]*border-top:1px solid var\(--bd2\)[^}]*\}\n\.pro-attr-sum~\.pro-attr-sum\{margin-left:-12px;padding-left:12px\}/, '손익 기여 합계 윗선은 세 칸이 한 줄(칸 사이 틈까지)')
  assert.match(cobaltSource, /if \(!\(d && d\.success\)\) throw new Error\('시세 서버가 답하지 않았습니다'\)/, "서버 실패를 '봉 개수 부족'으로 보이지 않는다")
  assert.doesNotMatch(cobaltSource, /<small>최신 조회 미확인 · 화면 가격은 이전 값일 수 있습니다\.<\/small>/, '시세 못 받은 종목마다 같은 문장을 되풀이하지 않는다')
}
console.log('PASS: 2026-12-12 전체 다시 점검')
