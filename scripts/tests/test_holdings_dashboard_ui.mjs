#!/usr/bin/env node

import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const scriptSource = readSource('script.js')
const cobaltSource = readSource('cobalt.js')
const indexSource = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const styleSource = fs.readFileSync(new URL('../../style.css', import.meta.url), 'utf8')
const workspaceSource = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')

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

const dcaContext = { _taxRuleValue: (_path, fallback) => fallback }
vm.createContext(dcaContext)
// 통화 기호는 CURRENCY_META 단일 출처에서 온다 — 정의부를 그대로 가져온다.
vm.runInContext(scriptSource.slice(scriptSource.indexOf('const CURRENCY_META'), scriptSource.indexOf('function curRateKnown(')), dcaContext)
vm.runInContext(scriptSource.match(/const DCA_STATE_LABEL=\{[^}]*\};/)[0].replace('const ', 'var '), dcaContext)
for (const name of [
  'dcaHasRule',
  'dcaState',
  'getDcaCycleLabel',
  'getDcaCellHtml',
  'getDcaAmountText',
  'getDcaAmountCellHtml',
  'getDcaMergedCellHtml',
  'divUsListed',
  'getAccountDivTaxInfo',
  'holdingsWeightHtml',
  'escHtml',
  'holdingsEsc',
  'updateOverflowTooltip',
  'getHoldingsAcctTdsHtml',
  'holdingsCountryRank',
  'holdingsDefaultOrder',
  'getHoldingsAssetCellHtml',
]) {
  vm.runInContext(extractFunction(scriptSource, name), dcaContext)
}

const weeklyDca = {
  dca: true,
  dcaCycle: '매주',
  dcaDays: [1, 3],
  dcaMode: 'amount',
  dcaAmt: 500_000,
  dcaCur: 'KRW',
  grp: '주식',
}
assert.match(dcaContext.getDcaCellHtml(weeklyDca), /매주 월·수/, 'DCA 칼럼에는 주기만 표시')
assert.doesNotMatch(dcaContext.getDcaCellHtml(weeklyDca), /dca-tag|>DCA<|₩500,000/, 'DCA 배지와 금액을 주기 칼럼에서 제거')
assert.match(dcaContext.getDcaAmountCellHtml(weeklyDca), /₩500,000/, '회당 금액을 별도 칼럼에 표시')
// 2026-11-17 3차: 'DCA 주기'·'회당 금액' 두 칸을 '적립식' 한 칸(윗줄 주기·아랫줄 금액)으로 합쳤다
assert.match(dcaContext.getDcaMergedCellHtml(weeklyDca), /<span class="dca-cycle">매주 월·수<\/span><span class="dca-amount">₩500,000<\/span>/, '적립식 한 칸에 주기와 회당 금액을 두 줄로 표시')
assert.equal((dcaContext.getDcaMergedCellHtml({ dca: false }).match(/—/g) || []).length, 1, '적립식이 아니면 대시 하나만 표시')
assert.doesNotMatch(scriptSource, /DCA 주기<\/th>|회당 금액<\/th>|dca-cycle-cell|dca-amount-cell/, '보유 목록에 옛 두 칸(DCA 주기·회당 금액)을 남기지 않음')
assert.equal((scriptSource.match(/portfolioSortHeader\(grpName,'dca','적립식','dca-head'\)/g) || []).length, 2, '주식·금 표 머리글은 적립식 한 칸(2026-11-18 부터 정렬 머리글)')
assert.match(scriptSource, /const colspan=grpName==='현금' \? \(showOwner\?7:6\) : \(showOwner\?12:11\);/, '증권사·계좌 두 칸이라 빈 행도 12칸(소유주 포함)을 덮음')
{
  const widths = scriptSource.match(/const widths=showOwner\s*\?(\[[^\]]*\])\s*:(\[[^\]]*\]);/)
  assert.ok(widths, 'colgroup 폭 배열을 찾을 수 없음')
  const withOwner = JSON.parse(widths[1].replace(/'/g, '"')).map(parseFloat)
  const noOwner = JSON.parse(widths[2].replace(/'/g, '"')).map(parseFloat)
  assert.equal(withOwner.length, 11, '소유주 칸 제외 11칸(증권사·계좌 따로)')
  assert.equal(noOwner.length, 11, '소유주 칸 없는 표도 11칸')
  assert.equal(Math.round((withOwner.reduce((a, b) => a + b, 0) + 5.5) * 10) / 10, 100, '소유주 칸(5.5%)을 더하면 100%')
  assert.equal(Math.round(noOwner.reduce((a, b) => a + b, 0) * 10) / 10, 100, '소유주 칸 없는 표도 100%')
  assert.ok(withOwner[2] >= 16, '종목 칸이 가장 넓다(종목명이 잘리지 않게)')
}
// 증권사 | 계좌 두 칸, 한 줄씩(2026-12-10 소연)
{
  const tds = dcaContext.getHoldingsAcctTdsHtml({ broker: '미래에셋증권', acc: '연금저축' })
  assert.match(tds, /^<td class="text-left holdings-tooltip-cell holdings-broker-td"><span class="broker-txt cb-tip-block" data-overflow-tip="미래에셋증권" data-overflow-watch>미래에셋증권<\/span><\/td><td class="text-left holdings-tooltip-cell holdings-acc-td">/, '증권사 칸 하나')
  assert.match(tds, /<span class="holdings-account cb-tip-block" data-overflow-tip="연금저축" data-overflow-watch><i class="fin-tree-kind pen" aria-hidden="true"><\/i>연금저축<\/span><\/td>$/, '계좌 칸 하나 — 세제 유형 색 네모(연금)')
  assert.match(dcaContext.getHoldingsAcctTdsHtml({ broker: 'A', acc: '중개형 ISA' }), /fin-tree-kind isa/, 'ISA 계좌 색')
  assert.match(dcaContext.getHoldingsAcctTdsHtml({ broker: 'A', acc: '일반' }), /fin-tree-kind gen/, '일반 계좌 색')
  assert.match(workspaceSource, /#view-holdings \.pt-table td\.holdings-broker-td>span,#view-holdings \.pt-table td\.holdings-acc-td>span\{display:block;[^}]*white-space:nowrap/, '두 칸 모두 한 줄')
  // 기본 정렬: 소유주 → 증권사 → 계좌 → 국가(한국·미국·일본) → 이름
  dcaContext.OWNERS = ['본인', '아내', '자녀1', '아버지']
  const curMeta0 = dcaContext.curMeta
  dcaContext.curMeta = c => ({ flag: { KRW: 'KR', USD: 'US', JPY: 'JP' }[c] || '' })
  vm.runInContext("var HOLDINGS_COUNTRY_ORDER=['KR','US','JP'];", dcaContext)
  const rows = [
    { owner: '아내', broker: '키움', acc: '일반', cur: 'KRW', name: '가' },
    { owner: '본인', broker: '토스', acc: '일반', cur: 'USD', name: 'Apple' },
    { owner: '본인', broker: '토스', acc: '일반', cur: 'KRW', name: '하이닉스' },
    { owner: '본인', broker: '삼성', acc: 'ISA', cur: 'KRW', name: '나' },
    { owner: '본인', broker: '토스', acc: '일반', cur: 'USD', name: 'AMD' },
    { owner: '본인', broker: '토스', acc: '일반', cur: 'JPY', name: '도요타' },
  ]
  assert.deepEqual(rows.sort(dcaContext.holdingsDefaultOrder).map(r => r.name), ['나', '하이닉스', 'AMD', 'Apple', '도요타', '가'])
  assert.match(scriptSource, /grpItems\.sort\(holdingsDefaultOrder\);/, '표는 이 순서로 그린다')
  dcaContext.curMeta = curMeta0
}
assert.match(workspaceSource, /#view-holdings \.holdings-inline-cell\.holdings-asset-cell\{display:grid;/, '종목 칸은 이름·티커 두 줄 격자')
// 평가액 칸 비중: 숫자는 합계 대비, 막대 길이는 가장 큰 평가액 대비
{
  const w = dcaContext.holdingsWeightHtml(25, 200, 50, 'us')
  assert.match(w, /<span class="holdings-weight-pct">12\.5%<\/span>/, '비중 숫자는 평가액 합계 대비')
  assert.match(w, /width:50\.0%/, '막대 길이는 표에서 가장 큰 평가액 대비')
  assert.match(dcaContext.holdingsWeightHtml(0, 0, 0, 'us'), /0\.0%/, '합계 0 이어도 NaN 을 찍지 않음')
  assert.match(scriptSource, /const _wTotal=sumOf\('total'\);/, '비중 분모는 평가액 숫자 카드와 같은 합계')
  assert.equal((scriptSource.match(/<!--w:\$\{(current|cashKRW)\}:/g) || []).length, 4, '네 자산군 표 모두 평가액 칸에 비중을 단다')
}
assert.match(dcaContext.getDcaAmountCellHtml({ ...weeklyDca, dcaCur: 'JPY', dcaAmt: 30_000 }), /¥30,000/, '엔화 적립식 금액은 ₩ 가 아니라 ¥ 로 표시')
assert.match(dcaContext.getDcaAmountCellHtml({ ...weeklyDca, dcaCur: 'USD', dcaAmt: 100 }), /\$100/, '달러 적립식 금액은 $ 로 표시')
assert.match(
  dcaContext.getDcaAmountCellHtml({ ...weeklyDca, dcaMode: 'qty', dcaQty: 0.5 }),
  /0\.5주/,
  '수량 기준 DCA도 별도 회당 칼럼에 표시',
)
const assetCell = dcaContext.getHoldingsAssetCellHtml('Vanguard S&P 500 ETF', 'VOO')
assert.doesNotMatch(assetCell, /<br>/, '자산 내역 종목명과 티커를 한 줄로 표시')
assert.match(assetCell, /data-overflow-tip="Vanguard S&amp;P 500 ETF · VOO"/, '잘린 종목 셀용 전체 문구 보관')
assert.doesNotMatch(assetCell, /\sdata-tip=/, '잘리지 않은 종목에는 툴팁을 미리 생성하지 않음')
const brokerCell = dcaContext.getHoldingsAcctTdsHtml({ broker: '토스증권', acc: 'ISA' })
assert.match(brokerCell, /data-overflow-tip="토스증권"/, '잘린 증권사 셀용 전체 문구 보관')
assert.doesNotMatch(brokerCell, /\sdata-tip=/, '잘리지 않은 증권사·계좌에는 툴팁을 미리 생성하지 않음')

function overflowFixture(scrollWidth, clientWidth) {
  const attrs = new Map([['data-overflow-tip', '전체 문구']])
  return {
    attrs,
    querySelectorAll: () => [{ scrollWidth, clientWidth }],
    setAttribute: (name, value) => attrs.set(name, value),
    removeAttribute: name => attrs.delete(name),
    getAttribute: name => attrs.get(name),
  }
}
const fullCell = overflowFixture(90, 100)
assert.equal(dcaContext.updateOverflowTooltip(fullCell), false, '문구가 다 보이면 오버플로 툴팁 비활성')
assert.equal(fullCell.attrs.has('data-tip'), false, '문구가 다 보이면 data-tip 없음')
const clippedCell = overflowFixture(130, 100)
assert.equal(dcaContext.updateOverflowTooltip(clippedCell), true, '문구가 잘리면 오버플로 툴팁 활성')
assert.equal(clippedCell.attrs.get('data-tip'), '전체 문구', '잘린 경우에만 전체 문구 노출')

const mergeContext = {
  cbStrip: ticker => String(ticker || '').toUpperCase(),
  cbRate: () => 1,
  cbAvgNative: () => 0,
}
vm.createContext(mergeContext)
for (const name of ['cbAccountLabel', 'cbBrokerLabel', 'cbMergeRows']) {
  vm.runInContext(extractFunction(cobaltSource, name), mergeContext)
}

const base = {
  owner: '본인',
  grp: '주식',
  tkr: 'VOO',
  name: 'Vanguard S&P 500 ETF',
  cur: 'USD',
  qty: 1,
}
const rows = [
  { i: { ...base, broker: '미래에셋증권', acc: '일반' }, cls: 'us', val: 100, cost: 80, gain: 20 },
  { i: { ...base, broker: '삼성증권', acc: '일반' }, cls: 'us', val: 100, cost: 80, gain: 20 },
  { i: { ...base, broker: '미래에셋증권', acc: '연금저축' }, cls: 'us', val: 100, cost: 80, gain: 20 },
  { i: { ...base, broker: '미래에셋증권', acc: '연금저축' }, cls: 'us', val: 100, cost: 80, gain: 20 },
].map((row, idx) => ({
  ...row,
  idx,
  cl: { label: '미국주식' },
  title: base.name,
  name: base.name,
  tkr: base.tkr,
  subTitle: base.tkr,
  chip: '',
}))

const merged = mergeContext.cbMergeRows(rows)
assert.equal(merged.length, 1, '동일 소유주·종목을 한 행으로 합산')
assert.equal(merged[0].accountCount, 3, '증권사와 계좌 조합 기준 실제 계좌 수 집계')
assert.deepEqual(
  Array.from(merged[0].acctList),
  ['미래에셋증권 / 일반', '삼성증권 / 일반', '미래에셋증권 / 연금저축'],
  '같은 계좌 유형도 증권사가 다르면 별도 계좌로 처리',
)
assert.deepEqual(
  Array.from(merged[0].brokerWeights, x => [x.broker, x.pct]),
  [['미래에셋증권', 75], ['삼성증권', 25]],
  '같은 증권사의 여러 계좌를 합쳐 종목 내 증권사별 비중 계산',
)

const flagContext = {
  CB_CLS: {
    crypto: { color: '#f2a33c' },
    gold: { color: '#d4b24a' },
    cash: { color: '#56c596' },
  },
}
vm.createContext(flagContext)
vm.runInContext(extractFunction(scriptSource, '_assetIconSvg'), flagContext)
for (const name of ['cbFlagMarket', 'cbGoldBarSvg', 'cbFlagSvg']) {
  vm.runInContext(extractFunction(cobaltSource, name), flagContext)
}
// 비트코인·금 아이콘은 모든 화면이 한 벌(2026-12-11 Eddie '비트코인 이모지 통일') — 보유 목록도 같은 함수를 부른다.
assert.equal(flagContext.cbFlagSvg({ cls: 'crypto' }, 15), flagContext._assetIconSvg('BTC', 15), '홈·배당 등의 비트코인 = 공통 아이콘')
assert.match(flagContext._assetIconSvg('BTC', 15), /fill="#f7931a"/, '비트코인은 테마와 상관없이 같은 주황 동전')
assert.match(scriptSource, /aria-label="가상화폐">\$\{_assetIconSvg\('BTC',15\)\}/, '보유 목록 비트코인 = 공통 아이콘')
assert.match(scriptSource, /aria-label="금">\$\{_assetIconSvg\('GOLD',15\)\}/, '보유 목록 금 = 공통 아이콘')
assert.doesNotMatch(scriptSource + cobaltSource, /holdings-crypto-flag|t:'₿'/, '예전 두 가지 비트코인 배지는 남기지 않는다')
assert.match(flagContext.cbFlagSvg({ cls: 'gold' }, 16), /<polygon/, '금 아이콘을 입체 금괴 SVG로 표시')
assert.doesNotMatch(flagContext.cbFlagSvg({ cls: 'gold' }, 16), /🪙|>Au</, '금 아이콘에 동전 이모지나 Au를 노출하지 않음')

const taxContext = { OWNERS: ['본인', '아내', '자녀1', '아버지'] }
vm.createContext(taxContext)
vm.runInContext(extractFunction(cobaltSource, 'cbSortTaxEntries'), taxContext)
const taxRows = [
  { category: 'foreign', owner: '본인', month: '2026-01' },
  { category: 'domestic', owner: '아내', month: '2026-02' },
  { category: 'domestic', owner: '본인', month: '2026-03' },
  { category: 'foreign', owner: '아버지', month: '2026-01' },
]
const sortedTax = taxContext.cbSortTaxEntries(taxRows, row => row.owner)
assert.deepEqual(
  Array.from(sortedTax, row => [row.category, row.owner]),
  [['foreign', '본인'], ['foreign', '아버지'], ['domestic', '아내'], ['domestic', '본인']],
  '양도소득세 내역을 월 우선, 같은 월에서는 국내 → 해외·소유주 순으로 정렬',
)

assert.match(
  scriptSource,
  /row-market-search'\)\.style\.display = \(isCash \|\| isGold\) \? 'none' : 'block'/,
  '금 입력 시 종목 검색 행 숨김',
)
assert.match(indexSource, /id="row-gold-name"[\s\S]*id="add-gold-name"/, '금 전용 자산명 입력 메뉴 제공')
assert.match(scriptSource, /name=\(goldName&&goldName\.value\.trim\(\)\)\|\|'금'/, '입력한 금 자산명을 저장')
assert.doesNotMatch(indexSource, /class="login-logo"/, '로그인 창의 의미 없는 가 로고 제거')
assert.match(indexSource, /class="sidebar-tools" role="group"[\s\S]*id="sidebar-refresh-btn"[\s\S]*?class="footer-btn-label">새로고침<\/span>[\s\S]*id="sidebar-privacy-btn"[\s\S]*id="sidebar-layout-btn"/, '좌하단 도구 셋은 한 줄 3칸(새로고침 · 금액 가리기 · 모바일)')
assert.match(styleSource, /\.sidebar-tools\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/, '사이드바 도구는 3칸 격자')
assert.match(indexSource, /id="sidebar-layout-btn"[\s\S]*id="sidebar-layout-label"[^>]*>모바일<\/span>/, '새로고침 아래 PC·모바일 전환 버튼 배치')
assert.match(scriptSource, /function toggleLayoutPreview\(\)[\s\S]*openLayoutPreview\(isMobileLayout\(\)\?'desktop':'mobile'\)/, '현재 화면 폭에 맞춰 반대 버전 미리보기 전환')
assert.match(scriptSource, /mobilePreview[\s\S]*desktopPreview[\s\S]*sidebar-layout-label/, '미리보기 안에서는 전환 버튼 문구를 반대 버전으로 변경')
assert.match(scriptSource, /초기 대시보드 렌더가 그 해시를 덮어쓰지 않게[\s\S]*navResolve\(requestedView\):requestedView\)!==normalized/, '기존 별칭을 해석한 뒤 모바일 미리보기의 페이지 해시를 유지')
assert.match(styleSource, /\.layout-preview-overlay\.mode-mobile \.layout-preview-stage\{width:390px[\s\S]*\.mode-desktop \.layout-preview-stage\{width:1280px/, '미리보기 iframe에 실제 모바일·PC 반응형 폭 적용')
assert.match(cobaltSource, /<div class="cb-thead cb-div-head">\s*<span>\$\{cbSortBtn\('div','owner','소유주','text'\)\}<\/span><span class="cb-div-c-name">\$\{cbSortBtn\('div','name','종목','text'\)\}<\/span>[\s\S]*<span class="cb-div-c-flag">\$\{cbFlagSvg\(x,15\)\}<\/span>/, "배당 관리: 머리글 '종목'은 국기 칸부터 시작하고 행의 국기 칸은 유지")
assert.match(workspaceSource, /\.cb-div-head>\.cb-div-c-name\{grid-column:span 2\}/, "배당 머리글 '종목'이 국기·이름 두 칸을 덮음")
assert.match(cobaltSource, /cbSortBtn\('div','income',`연간 수입 · \$\{basisLabel\}`\)[\s\S]{0,200}?cbSortBtn\('div','tax',[\s\S]{0,200}?배당세<\/span>`\)\}<\/span><span[^>]*>\$\{cbSortBtn\('div','share',[\s\S]{0,200}?cbSortBtn\('div','yoc',[\s\S]{0,160}?내 매입가 대비<\/span>'\)\}<\/span><span[^>]*>\$\{cbSortBtn\('div','yld',[\s\S]{0,200}?시가수익률[\s\S]{0,120}?cbSortBtn\('div','cycle','주기'/, '배당 내역은 연간 수입 → 배당세 → 배당 비중 → 내 매입가 대비 → 시가수익률 → 주기(2026-11-25 시가수익률을 나란히)')
assert.doesNotMatch(cobaltSource, /cbSortBtn\('div','(qty|dps|growth|ex)'/, '보유 주수·주당 배당·배당성장·배당락은 머리글에서 빼고 펼친 줄로')
assert.match(cobaltSource, /class="cb-div-more">보유 <b>[\s\S]*주당 배당[\s\S]*배당성장[\s\S]*배당락/, '줄을 누르면 나머지 네 값')
assert.doesNotMatch(cobaltSource.slice(cobaltSource.indexOf('class="cb-div-more">')).split('\n')[0], /시가수익률/, '시가수익률은 칸으로 꺼냈으므로 펼친 줄에 다시 적지 않는다')
assert.match(cobaltSource, /_cbDivOpen=new Set\(\);\s*\/\/ 배당 표 펼친 줄/, '다른 화면으로 가면 배당 표 펼침을 접는다')
assert.match(scriptSource, /holdings-asset-flag/, '자산 내역 종목명 왼쪽에 국기·자산 아이콘 슬롯 추가')
assert.doesNotMatch(cobaltSource, /function cbDcaDel\(/, '자산 내역에서 불러오는 DCA 페이지의 별도 삭제 기능 제거')
assert.doesNotMatch(cobaltSource, /width:44px;text-align:right">관리<\/span>/, 'DCA 페이지 관리 칼럼 제거')
assert.match(scriptSource, /holdings-broker-filter-inline/, '주식 종목 수 옆에 증권사·계좌 필터 배치')
assert.match(scriptSource, /classList\.toggle\('holdings-owner-tabs', viewId==='holdings'\)/, '자산 내역 소유주 탭 전용 여백 적용')
assert.match(styleSource, /#view-holdings \.pt-table th\.sortable\{position:sticky\}/, '수량부터 수익률까지 정렬 헤더도 스크롤 중 고정')
// 홈 프로 틀(2026-12-06 사용자 결정) — 자세한 검사는 test_pro_dashboard.mjs. 예전 보유 표·종목 창은 다시 넣지 않는다.
assert.match(cobaltSource, /data-live-key="\$\{liveKeyOf\(r\.i,true\)\}"/, '홈 평가액 칸은 시세 바뀜 표시 키를 그대로 단다')
assert.doesNotMatch(cobaltSource, /home-table-column|home-stock-summary|cbDashPick|cb-dash-pop|cbHomeLedgerGroups|cbHomeBandHtml/, '예전 보유 표·종목 요약·자산 배분 창·가족 장부·가족 띠는 없앴다')
console.log('PASS 자산 DCA 칼럼 분리·대시보드 실제 계좌 수 집계')
