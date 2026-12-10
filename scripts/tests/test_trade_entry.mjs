#!/usr/bin/env node
// 매수·매도 입력 — 보유 목록의 종목명을 누르면 수량·평균단가를 바꾸고, 주식 매도는 실현손익 기록에 남긴다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const scriptSource = readSource('script.js')
const indexSource = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const styleSource = fs.readFileSync(new URL('../../style.css', import.meta.url), 'utf8')
const workspaceSource = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
const cobaltSource = readSource('cobalt.js')

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error(`${name} 함수의 닫는 괄호를 찾을 수 없음`)
}

const ctx = {
  OWNERS: ['본인', '아내', '자녀1', '아버지'],
  _taxRuleValue: (_k, fallback) => fallback,
  assetTaxRulesFor: year => ({ id: `rules-${year}` }),
}
vm.createContext(ctx)
vm.runInContext(extractFunction(scriptSource, 'divUsListed'), ctx)
vm.runInContext(extractFunction(scriptSource, 'getAccountDivTaxInfo'), ctx)
vm.runInContext(extractFunction(scriptSource, 'tradeApplyPlan'), ctx)
const plan = (item, t) => ctx.tradeApplyPlan(item, { today: '2026-11-17', date: '2026-11-17', ...t })

const kr = { grp: '주식', owner: '본인', acc: 'ISA', name: '삼성전자', tkr: '005930', qty: 120, avgP: 71000, cur: 'KRW', unit: '주' }
const us = { grp: '주식', owner: '아내', acc: '일반', name: 'NVIDIA', tkr: 'NVDA', qty: 40, avgP: 95, cur: 'USD', unit: '주' }
const btc = { grp: '가상화폐', owner: '본인', acc: '일반', name: '비트코인', tkr: 'BTC', qty: 0.21, avgP: 98000000, cur: 'USD', unit: '개' }
const gold = { grp: '금', owner: '아버지', acc: '금현물', name: '금', tkr: 'GOLD_1', qty: 37.5, avgP: 0, costUnknown: true, cur: 'KRW', unit: 'g' }

// ── 매수: 수량을 더하고 평균단가는 가중평균 ─────────────────────
const buy = plan(kr, { side: 'buy', qty: 30, price: 80000 })
assert.equal(buy.ok, true)
assert.equal(buy.next.qty, 150, '매수 수량을 더한다')
assert.equal(buy.next.avgP, 72800, '평균단가 = (120×71000 + 30×80000) ÷ 150')
assert.equal(buy.pl, null, '매수는 실현손익 기록을 만들지 않는다')
assert.equal(plan(kr, { side: 'buy', qty: 30 }).ok, false, '매수는 단가가 필수')
assert.equal(plan(kr, { side: 'buy', qty: 0, price: 1 }).ok, false, '수량 0 거부')
assert.equal(plan(kr, { side: 'buy', qty: 1, price: 1, date: '2026-11-18' }).ok, false, '미래 날짜 거부')
assert.equal(plan(gold, { side: 'buy', qty: 1, price: 180000 }).ok, false, '취득가 미상 자산은 평균을 낼 수 없어 매수 입력을 받지 않는다')
assert.equal(plan({ ...kr, grp: '현금' }, { side: 'buy', qty: 1, price: 1 }).ok, false, '현금은 대상이 아니다')

// ── 매도(국내): 평균단가 유지, 손익 = (매도가 − 평균단가) × 수량 ──
const sell = plan(kr, { side: 'sell', qty: 50, price: 90000, id: 77 })
assert.equal(sell.next.qty, 70)
assert.equal(sell.next.avgP, 71000, '매도는 평균단가를 바꾸지 않는다')
assert.deepEqual(JSON.parse(JSON.stringify(sell.pl)), { id: 77, month: '2026-11', amt: 950000, memo: '삼성전자 50주 매도 @90,000', owner: '본인', category: 'domestic', account: 'ISA', ruleSetId: 'rules-2026' },
  '국내 매도는 계좌 세제 구분·규칙 버전과 함께 실현손익 기록을 만든다')
assert.equal(plan(kr, { side: 'sell', qty: 50, price: 90000, realizedKrw: '900000' }).pl.amt, 900000, '사용자가 고친 실현손익이 계산값보다 우선')
assert.equal(plan({ ...kr, acc: '연금저축' }, { side: 'sell', qty: 1, price: 80000 }).pl.account, '연금저축')
assert.equal(plan(kr, { side: 'sell', qty: 121, price: 90000 }).ok, false, '보유 수량 초과 매도 거부')
assert.equal(plan(kr, { side: 'sell', qty: 10 }).ok, false, '국내 매도는 단가나 실현손익 중 하나가 필요')
assert.equal(plan(kr, { side: 'sell', qty: 10, price: 80000, date: '2025-12-30' }).pl.month, '2025-12', '귀속 월은 거래일을 따른다')
assert.equal(plan(kr, { side: 'sell', qty: 10, price: 80000, date: '2025-12-30' }).pl.ruleSetId, 'rules-2025', '규칙 버전은 거래 연도를 따른다')

// ── 매도(해외): 자동 계산하지 않는다 — 원화 실현손익 직접 입력 필수 ──
assert.equal(plan(us, { side: 'sell', qty: 10, price: 150 }).ok, false, '해외 매도는 단가만으로 실현손익을 지어내지 않는다')
const usSell = plan(us, { side: 'sell', qty: 10, price: 150, realizedKrw: '-123456' })
assert.equal(usSell.pl.amt, -123456)
assert.equal(usSell.pl.category, 'foreign')
assert.equal(usSell.pl.account, '일반', '해외주식은 일반 계좌')
assert.equal(usSell.next.qty, 30)

// ── 전량 매도·가상화폐·금 ───────────────────────────────────────
const all = plan(btc, { side: 'sell', qty: 0.21 })
assert.equal(all.ok, true)
assert.equal(all.remove, true, '전량 매도는 행 삭제 대상')
assert.equal(all.pl, null, '가상화폐 매도는 주식 양도세 화면에 넣지 않는다')
assert.equal(plan(gold, { side: 'sell', qty: 7.5 }).pl, null, '금 매도도 실현손익 기록을 만들지 않는다')
assert.equal(plan(gold, { side: 'sell', qty: 7.5 }).next.qty, 30)

// ── 가상화폐 매수(2026-12-10): 원화 단가로 받고 평단도 원화로(avgKRW) — 예전 '평균단가와 같은 단위'는 원화인지 달러인지 알 수 없었다 ──
{
  const dataSource = fs.readFileSync(new URL('../../core/data.js', import.meta.url), 'utf8')
  vm.runInContext(dataSource.match(/const CRYPTO_KRW_AVG_THRESHOLD = [^;]+;/)[0] + '\n' + extractFunction(dataSource, 'assetCryptoAvgKRW'), ctx)
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`)
  const b = plan(btc, { side: 'buy', qty: 0.09, price: 130000000 })
  assert.equal(b.next.avgKRW, true, '매수하면 원화 평단 표식')
  near(b.next.avgP, (0.21 * 98000000 + 0.09 * 130000000) / 0.3)
  const usdAvg = { ...btc, avgP: 52000 }   // 예전 달러 평단
  near(plan(usdAvg, { side: 'buy', qty: 0.1, price: 130000000, usd: 1380 }).next.avgP, (0.21 * 52000 * 1380 + 0.1 * 130000000) / 0.31)
  assert.equal(plan(usdAvg, { side: 'buy', qty: 0.1, price: 130000000 }).ok, false, '환율을 모르면 달러 평단을 원화와 섞지 않는다')
  const eth = { ...btc, tkr: 'ETH', avgP: 4500000, avgKRW: true }   // 1,000만 원 아래 원화 평단
  near(plan(eth, { side: 'buy', qty: 0.21, price: 5500000 }).next.avgP, 5000000)
  assert.equal(plan(eth, { side: 'sell', qty: 0.1 }).next.avgP, 4500000, '팔면 평단 그대로(단위도 그대로)')
}
assert.match(scriptSource, /'단가 \(원\)'/, '매수 창: 가상화폐·금 단가는 원화')
assert.match(scriptSource, /if\(plan\.next\.avgKRW===true\) pfolioData\[idx\]\.avgKRW=true;/)

// ── 화면 연결 ───────────────────────────────────────────────────
assert.match(scriptSource, /class="holdings-inline-name holdings-trade-link"[^`]*role="button" tabindex="0"[^`]*onclick="openTradeModal\(\$\{tradeIdx\}\)"/, '종목명이 매수·매도 입력을 연다')
assert.doesNotMatch(scriptSource, /holdings-trade-link[^`]*onkeydown/, 'Enter·Space 는 문서 위임이 처리한다')
assert.equal((scriptSource.match(/getHoldingsAssetCellHtml\([^\n]*?,pIdx\)/g) || []).length, 3, '주식·가상화폐·금 행만 연결하고 현금은 연결하지 않는다')
assert.match(scriptSource, /function openTradeModal\(idx\)\{\s*if\(isMobileLayout\(\)\) return;/, '휴대폰은 조회 전용')
assert.match(scriptSource, /function submitTrade\(\)\{[\s\S]*_kvLoadState\?\.assets!=='ready'\|\|window\._kvLoadState\?\.ext!=='ready'[\s\S]*tradeApplyPlan\(item,_tradeInput\(\)\)[\s\S]*splitCheckedAt:_cfLocalDateKey\(new Date\(\)\)[\s\S]*monthlyPLData\.push\(plan\.pl\);saveMonthlyPL\(\);[\s\S]*saveAssetsToKV\(\);/,
  '두 원장을 모두 불러온 뒤에만 저장하고, 분할 기준일을 오늘로 찍고, 실현손익과 자산을 함께 저장한다')
assert.doesNotMatch(extractFunction(scriptSource, 'submitTrade'), /현금|예수금/, '예수금은 연동하지 않는다')
assert.match(indexSource, /id="trade-modal"[\s\S]*id="trade-side-buy" aria-pressed="true"[\s\S]*id="trade-date"[\s\S]*id="trade-qty"[\s\S]*id="trade-price"[\s\S]*id="trade-pl"[\s\S]*onclick="submitTrade\(\)"/, '매수·매도 입력 창')
assert.match(scriptSource, /closeAddModal\(\);\s*closeTradeModal\(\);/, 'Esc 로 닫힌다')

// ── 다크 테마에서 보이지 않던 것들 ─────────────────────────────
assert.match(styleSource, /\.btn-action\{[^}]*color:var\(--mut\)/, '관리 버튼은 글자색을 정한다 — 안 정하면 버튼 기본색(검정)이라 다크에서 안 보인다')
assert.match(workspaceSource, /:where\(a\)\{color:var\(--acc-tx\)\}/, '색을 정하지 않은 링크도 테마 강조색 글자(--acc-tx)를 쓴다')
assert.match(workspaceSource, /\.fin-ice-seg\.l3\{color:var\(--on-acc\)/, '계좌 막대 글자는 바탕(강조색) 위 글자 토큰')
assert.doesNotMatch(scriptSource, /ticks:\{font:\{size:(9|10|11)\}/, '차트 눈금 글자도 12px 아래로 내려가지 않는다')
const dark = styleSource.slice(styleSource.indexOf('--t1:#eeede9'), styleSource.indexOf('--t1:#eeede9') + 60)
assert.match(dark, /--t2:#c8c5be;--t3:#b8b5ae/, '다크 테마의 보조 글자(축 눈금·캡션)는 배경 대비를 높인 값')

console.log('test_trade_entry: ok')
// 2026-11-18 3차: 창 바깥(어두운 바탕)을 누르면 닫힌다 — 안에서 누른 채 끌고 나온 경우는 닫지 않는다
assert.match(scriptSource, /e\.target\.id==='trade-modal'&&_tradeDownOutside\)closeTradeModal\(\)/, '매수·매도 창은 바깥을 누르면 닫힌다(안에서 끌고 나온 경우 제외)')
// 2026-11-18 3차: 실현손익 ↔ 보유 연동
{
  const stock = { grp: '주식', owner: '본인', acc: '일반', cur: 'KRW', qty: 10, avgP: 1000, name: 'SK스퀘어', tkr: '402340.KS' }
  const skipped = plan(stock, { side: 'sell', qty: 4, skipPl: true })
  assert.equal(skipped.ok, true, '이미 기록한 매도는 단가·손익 없이도 수량만 줄인다')
  assert.equal(skipped.pl, null, '실현손익 줄을 새로 만들지 않는다(중복 방지)')
  assert.equal(skipped.next.qty, 6)
  assert.equal(skipped.next.avgP, 1000, '평균단가는 그대로')
  assert.equal(plan(stock, { side: 'sell', qty: 11, skipPl: true }).ok, false, '보유보다 많이 팔 수 없다')
  vm.runInContext(extractFunction(scriptSource, 'tradeExistingPlRows'), ctx)
  const rows = [{ owner: '본인', memo: 'SK스퀘어 10주 매도' }, { owner: '아내', memo: 'SK스퀘어 매도' }, { owner: '본인', memo: '402340 일부 매도' }, { owner: '본인', memo: '삼성전자 매도' }]
  assert.equal(ctx.tradeExistingPlRows(stock, rows).length, 2, '같은 소유주 · 메모에 종목명이나 티커가 있는 줄만 안내')
  assert.match(indexSource, /id="trade-pl-skip"[^>]*>\s*실현손익은 이미 기록함/, '매도 창에 이미 기록함 선택')
  // 보유 반영(2026-11-20): 입력 줄에는 글자 길이만큼의 버튼, 종목·수량은 선택 창(#tax-hold-modal)에서 — 예전 드롭다운은 가장 긴 이름만큼 넓어졌다
  assert.match(cobaltSource, /<button type="button" class="cb-tax-hold-btn\$\{_cbTaxHold\?' is-set':''\}" id="cb-tax-hold-btn" aria-haspopup="dialog" onclick="cbTaxHoldOpen\(\)"/, '실현손익 입력 줄에 보유 반영 버튼')
  assert.doesNotMatch(cobaltSource, /<select id="cb-tax-hold"/, '긴 드롭다운은 없앴다')
  assert.match(indexSource, /<div class="modal-overlay" id="tax-hold-modal" aria-hidden="true">[\s\S]*id="tax-hold-q"[\s\S]*id="tax-hold-list"[\s\S]*id="tax-hold-qty"/, '선택 창: 검색 · 종목 목록 · 수량')
  {
    const grab = n => extractFunction(cobaltSource, n)
    const items = [
      { grp: '주식', owner: '본인', cur: 'KRW', qty: 10, name: '삼성전자', tkr: '005930.KS', broker: '삼성', acc: '일반' },
      { grp: '주식', owner: '본인', cur: 'USD', qty: 2.5, name: 'Tesla', tkr: 'TSLA', broker: '토스', acc: '일반' },
      { grp: '주식', owner: '아내', cur: 'KRW', qty: 5, name: 'KODEX 200', tkr: '069500.KS', broker: '키움', acc: '일반' },
      { grp: '가상화폐', owner: '본인', cur: 'KRW', qty: 1, name: '비트코인', tkr: 'BTC' },
      { grp: '주식', owner: '본인', cur: 'KRW', qty: 0, name: '팔린 종목', tkr: '000001' },
    ]
    const els = { 'cb-tax-owner': { value: '본인' }, 'cb-tax-k': { value: 'domestic' }, 'tax-hold-qty': { value: '' }, 'tax-hold-error': { textContent: '', hidden: true },
      'tax-hold-modal': { classList: { contains: () => false } }, 'cb-tax-hold-btn': null }
    const hctx = vm.createContext({ pfolioData: items, cbEsc: s => String(s ?? ''), document: { getElementById: id => els[id] ?? null, querySelectorAll: () => [] } })
    vm.runInContext('var _cbTaxHold=null,_cbTaxHoldPick=null;', hctx)
    for (const n of ['cbTaxHoldKey', 'cbTaxHoldCandidates', 'cbTaxHoldValidFor', 'cbTaxHoldLabel', 'cbTaxHoldPaint', 'cbTaxHoldRecheck', 'cbTaxHoldPick', 'cbTaxHoldError', 'cbTaxHoldApply', 'cbTaxHoldClose']) vm.runInContext(grab(n), hctx)
    assert.deepEqual(hctx.cbTaxHoldCandidates('본인', 'domestic').map(x => x.i.name), ['삼성전자'], '고른 소유주 · 국내(원화) 보유 주식만')
    assert.deepEqual(hctx.cbTaxHoldCandidates('본인', 'foreign').map(x => x.i.name), ['Tesla'], '해외 = 원화가 아닌 종목')
    hctx.cbTaxHoldApply(); assert.match(els['tax-hold-error'].textContent, /종목을 고르세요/)
    hctx.cbTaxHoldPick(0); els['tax-hold-qty'].value = '11'; hctx.cbTaxHoldApply()
    assert.match(els['tax-hold-error'].textContent, /보유 수량보다 많이/, '보유보다 많이 줄일 수 없다')
    els['tax-hold-qty'].value = '4'; hctx.cbTaxHoldApply()
    assert.equal(vm.runInContext('_cbTaxHold.qty', hctx), 4)
    assert.match(hctx.cbTaxHoldLabel(), /삼성전자 4주/, '버튼에 고른 종목·수량')
    els['cb-tax-k'].value = 'foreign'; hctx.cbTaxHoldRecheck()
    assert.equal(vm.runInContext('_cbTaxHold', hctx), null, '시장을 바꿔 맞지 않으면 선택을 지운다')
    assert.match(hctx.cbTaxHoldLabel(), /안 함/)
  }
  const add = extractFunction(cobaltSource, 'cbTaxAdd')
  assert.match(add, /if\(!item\|\|cbTaxHoldKey\(item\)!==_cbTaxHold\.key\)\{ _cbTaxHold=null;/, '고른 뒤 목록이 바뀌었으면 저장하지 않는다')
  assert.match(add, /_cbTaxHold = null;/, '기록하면 선택을 비운다')
  assert.match(cobaltSource, /if \(_cbTaxHold && !cbTaxHoldValidFor\(draftOwner, _cbTaxDraft\.k\|\|'domestic'\)\) _cbTaxHold=null;/, '다시 그릴 때 소유주·시장이 맞지 않으면 지운다')
  assert.match(extractFunction(cobaltSource, 'cbResetViewState'), /_cbTaxHold=null;/, '다른 화면에 갔다 오면 다시 고른다(나중 기록에 따라붙지 않게)')
  // 입력 줄은 한 줄 — 1440px 이상은 제목·입력 줄·도구 한 줄, 그보다 좁으면 제목·도구 윗줄 + 입력 줄 아랫줄(입력 줄 자체는 줄바꿈 없음)
  const wsSrc = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
  assert.match(wsSrc, /@media\(min-width:1280px\)\{[^\n]*\n\s*\.cb-tax-hist-top \.cb-tax-entry-form\{flex-wrap:nowrap\}/, '1280px 이상만 한 줄 고정(더 좁으면 긴 이름과 기록 버튼이 잘린다)')
  assert.match(wsSrc, /@media\(min-width:769px\) and \(max-width:1439px\)\{\n\s*\.cb-tax-hist-top>\.cb-tax-hist-tools\{order:1;margin-left:auto\}\n\s*\.cb-tax-hist-top>\.cb-tax-entry-form\{order:2;flex-basis:100%\}/)
  assert.match(cobaltSource, /<label><span class="sr-only">귀속 월<\/span><select id="cb-tax-m"/, '값만으로 뜻이 보이는 칸은 이름을 낭독용으로만')
  assert.match(wsSrc, /\.cb-tax-hold-btn\{[^}]*color:var\(--mut\)/, '새 버튼에 글자색')
  assert.match(cobaltSource, /tradeApplyPlan\(item,\{side:'sell',qty,date:finLocalDateKey\(new Date\(\)\),today:finLocalDateKey\(new Date\(\)\),skipPl:true\}\)/, '보유 반영은 매도 창과 같은 계산(새 실현손익 줄 없음)')
}

// ── 불러오기 정규화(fixAssetCurrencies)가 매수 평균 환율·원화 평단 표식을 지우지 않는다(2026-12-10) ──
// 예전엔 avgFx 가 여기서 빠져 불러올 때마다 사라지고, 다음 저장 때 원격에서도 지워졌다.
{
  const nctx = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'], CASH_CURRENCIES: ['KRW', 'USD', 'JPY', 'AUD'], KNOWN_US_TICKERS: new Set(), _KR_CODE_RE: /^\d{6}$/, normTkr: t => t })
  // 매개변수 기본값에 { } 가 있는 함수도 있어 본문은 매개변수 목록이 닫힌 뒤의 { 부터 센다
  const body = n => { const s0 = scriptSource.indexOf(`function ${n}(`); let d = 0; for (let j = scriptSource.indexOf('{', scriptSource.indexOf(')', s0)); j < scriptSource.length; j++) { if (scriptSource[j] === '{') d++; else if (scriptSource[j] === '}' && --d === 0) return scriptSource.slice(s0, j + 1) } }
  for (const n of ['_boundedStoredText', '_safeStoredNumber', '_isStoredDateKey', '_normalizeStoredOwner', 'fixAssetCurrencies']) vm.runInContext(body(n), nctx)
  const [aapl, sol, krw, eth] = JSON.parse(JSON.stringify(nctx.fixAssetCurrencies([
    { grp: '주식', owner: '본인', tkr: 'AAPL', cur: 'USD', qty: 10, avgP: 100, curP: 120, avgFx: 1300 },
    { grp: '가상화폐', owner: '본인', tkr: 'SOL', cur: 'USD', qty: 3, avgP: 180000, curP: 150, avgKRW: true },
    { grp: '주식', owner: '본인', tkr: '005930', cur: 'KRW', qty: 1, avgP: 1, curP: 1, avgFx: 1300, avgKRW: true },
    { grp: '가상화폐', owner: '본인', tkr: 'ETH', cur: 'USD', qty: 1, avgP: 3000, curP: 3000, avgKRW: 'yes' },
  ])))
  assert.equal(aapl.avgFx, 1300, '외화 주식의 매수 평균 환율은 남는다')
  assert.equal(sol.avgKRW, true, '가상화폐 원화 평단 표식은 남는다')
  assert.ok(!('avgFx' in krw) && !('avgKRW' in krw), '원화 주식에는 두 필드 모두 싣지 않는다')
  assert.ok(!('avgKRW' in eth), 'true 가 아닌 값은 버린다')
}
console.log('test_trade_entry: 정규화 OK')
