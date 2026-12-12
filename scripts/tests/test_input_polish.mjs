#!/usr/bin/env node
// 입력 다듬기(2026-11-18): 입력 중 쉼표, 목표 기한 미정, 테마 전환 뒤 차트 축 색, 고정비 분포 간격
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const read = f => readSource(f)
const script = read('script.js'), finance = read('finance.js'), style = read('style.css'), index = read('index.html')
function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error(`${name} 닫는 괄호 없음`)
}

// ── 소수 칸: 입력하는 동안 정수부에만 쉼표 ───────────────────────
const ctx = { document: { activeElement: null } }
vm.createContext(ctx)
vm.runInContext(extractFunction(script, 'formatDecimalInput'), ctx)
vm.runInContext(extractFunction(script, 'handleDecimalInput'), ctx)
const f = ctx.formatDecimalInput
assert.equal(f('1234567'), '1,234,567')
assert.equal(f('1234567.5'), '1,234,567.5')
assert.equal(f('1,234,5678'), '12,345,678', '이미 쉼표가 있는 값에 한 자리를 더 쳐도 다시 맞춘다')
assert.equal(f('12.'), '12.', "입력 중인 '12.' 를 지우지 않는다")
assert.equal(f('0.05'), '0.05')
assert.equal(f('1000.000100'), '1,000.000100', '소수점 뒤에는 쉼표를 넣지 않고 0 도 지우지 않는다')
assert.equal(f('1.2.3'), '1.23', '소수점은 하나만')
assert.equal(f('-1234'), '1,234', '음수를 받지 않는 칸은 부호를 버린다')
assert.equal(f('-1234', true), '-1,234', '음수 허용 칸')
assert.equal(f('-', true), '-', "입력 중인 '-' 유지")
assert.equal(f('abc'), '')
// 커서: '1234|5' 에서 6을 쳐 '12346|5' → '123,46|5' — 쉼표가 늘어도 같은 숫자 뒤에 선다
const el = { value: '123465', selectionStart: 5, dataset: {}, setSelectionRange(a) { this.caret = a } }
ctx.document.activeElement = el
ctx.handleDecimalInput(el)
assert.equal(el.value, '123,465')
assert.equal(el.caret, 6, '커서는 쉼표를 건너 같은 숫자 뒤')
assert.match(script, /\? handleDecimalInput\(el\) : handleAmtInput\(el\)/, '소수 칸도 입력 중 쉼표')

// ── 코드가 넣은 값에도 쉼표(2026-12-12) — 수정 창 '1회 매수금액 300000'·'잔액 8000000' 이 쉼표 없이 떴다 ──
vm.runInContext(extractFunction(script, 'commaInputText'), ctx)
vm.runInContext(extractFunction(script, 'handleAmtInput'), ctx)
vm.runInContext(extractFunction(script, 'initGlobalCommaInputs'), ctx)
const c = ctx.commaInputText
assert.equal(c(300000), '300,000')
assert.equal(c('8000000'), '8,000,000')
assert.equal(c(0.01234567), '0.01234567', '코인 수량 소수 자릿수를 자르지 않는다')
assert.equal(c(1234.5678), '1,234.5678')
assert.equal(c(-1500000), '-1,500,000', '부호는 그대로')
assert.equal(c('1,234,567'), '1,234,567', '이미 쉼표가 있으면 그대로')
assert.equal(c(1.5e-7), '0.00000015', '아주 작은 수는 지수 표기 대신 풀어 쓴다')
for (const v of ['', '—', '12.', '-', '.5', 'abc']) assert.equal(c(v), v, `숫자가 아니거나 입력 중인 '${v}' 는 그대로`)
assert.equal(c(null), '')
// 칸을 잡을 때 지금 값을 고치고, 그 뒤 코드가 넣는 값도 바꾼다 — 읽을 때는 쉼표가 붙은 값
class FakeInput {
  constructor(v, im) { this._v = v; this._im = im; this.type = 'text'; this.dataset = {}; this.selectionStart = 0; this.selectionEnd = 0; this.on = {} }
  getAttribute(k) { return k === 'inputmode' ? this._im : null }
  addEventListener(t, fn) { this.on[t] = fn }
  select() { this.selected = true }
}
Object.defineProperty(FakeInput.prototype, 'value', { configurable: true, get() { return this._v }, set(v) { this._v = String(v) } })
const fresh = new FakeInput('300000', 'numeric'), inline = new FakeInput('8000000', 'decimal'), skip = new FakeInput('2026', 'numeric')
inline.selectionEnd = 7; skip.dataset.noComma = '1'
ctx.HTMLInputElement = FakeInput
ctx.document.activeElement = inline
ctx.document.querySelectorAll = () => [fresh, inline, skip]
ctx.initGlobalCommaInputs()
assert.equal(fresh.value, '300,000', '템플릿·붙이기 전에 들어 있던 값')
assert.equal(inline.value, '8,000,000')
assert.equal(inline.selected, true, '표 칸 수정처럼 전체 선택돼 있던 칸은 선택을 되살린다')
assert.equal(skip.value, '2026', 'data-no-comma 칸은 건드리지 않는다')
fresh.value = 1250000
assert.equal(fresh.value, '1,250,000', '그 뒤 코드가 넣는 값(el.value = 숫자)에도 쉼표')
fresh.value = ''
assert.equal(fresh.value, '')
fresh.value = '12345'; fresh.on.input()
assert.equal(fresh.value, '12,345', '직접 칠 때 처리와 겹쳐도 같은 값')
delete ctx.HTMLInputElement; ctx.document.activeElement = null
assert.match(script, /document\.getElementById\('add-qty'\)\.value=item\.qty;/, '수정 창 수량은 toLocaleString(소수 셋째 자리에서 자름)을 쓰지 않는다')
assert.doesNotMatch(script, /el\.addEventListener\('focus', \(\) => \{ el\.value = String\(el\.value\|\|''\)\.replace\(\/,\/g,''\); \}\);/, '포커스 때 쉼표를 떼지 않는다')
assert.match(index, /id="trade-pl"[^>]*data-neg="1"/, '실현손익 칸은 음수 허용')

// ── 금액을 받던 숫자 칸은 쉼표가 들어가는 글자 칸 ───────────────
assert.match(finance, /id="fin-goal-target" type="text" inputmode="numeric"/)
assert.match(finance, /id="fin-goal-current" type="text" inputmode="numeric"/)
assert.match(finance, /targetAmount:finNumInput\('fin-goal-target'\)[\s\S]*currentAmount:finNumInput\('fin-goal-current'\)/, '저장할 때 쉼표를 떼고 읽는다')

// ── 목표: 기한 미정 ─────────────────────────────────────────────
assert.match(finance, /id="fin-goal-nodate" type="checkbox" onchange="finGoalNoDateToggle\(\)"\$\{ge&&!ge\.targetDate\?' checked':''\}>기한 미정/, '기한 없는 목표는 체크된 채로 열린다')
assert.match(finance, /targetDate:document\.getElementById\('fin-goal-nodate'\)\?\.checked\?'':/, '체크하면 빈 목표일로 저장')
const dateEl = { value: '2030-01-01', disabled: false }
const gctx = { document: { getElementById: id => id === 'fin-goal-nodate' ? { checked: true } : id === 'fin-goal-date' ? dateEl : null } }
vm.createContext(gctx)
vm.runInContext(extractFunction(finance, 'finGoalNoDateToggle'), gctx)
gctx.finGoalNoDateToggle()
assert.equal(dateEl.value, '', '체크하면 날짜를 비운다')
assert.equal(dateEl.disabled, true)

// ── Chart.js 는 2026-11-30 걷어냈다(그리는 차트가 없었다) — 테마 전환 축 색 보정도 함께 없앴다 ──
assert.doesNotMatch(script, /applyChartTheme|Chart\.defaults/)

// ── 고정비 분포: 막대와 내역 사이 간격 ──────────────────────────
assert.match(style, /#cf-fixed-dist\{display:flex;flex-direction:column;gap:16px\}/)

console.log('test_input_polish: ok')

// 입력 중 쉼표 누락(2026-11-20) — 예전 화이트리스트 applyCommaFormatting(포커스 때 쉼표 제거·벗어날 때만 쉼표)이
// 현금 흐름 금액·자산 수량/단가·적립 금액 칸에 먼저 commaApplied 를 찍어 입력 중 쉼표가 건너뛰어졌다.
assert.doesNotMatch(script, /applyCommaFormatting/, '벗어날 때만 쉼표를 넣던 옛 처리는 없앴다')
assert.match(script, /el\.addEventListener\('input', \(\) => \(el\.getAttribute\('inputmode'\) === 'decimal' \? handleDecimalInput\(el\) : handleAmtInput\(el\)\)\);/, '모드는 이벤트 때 읽는다')
assert.match(index, /id="add-qty" placeholder="0" inputmode="decimal"/, '소수 수량(모으기)')
assert.match(index, /id="add-avgp" placeholder="0" inputmode="decimal">/, '달러 단가 소수')
// 현금 흐름 금액 칸은 기록 창(2026-11-26)이 그린다 — 전역 처리(MutationObserver)가 새로 그린 칸도 잡는다
for (const id of ['cf-e-amt', 'cf-w-pay', 'cf-w-sent']) assert.match(script, new RegExp(`id="${id}" inputmode="numeric"`), `${id} 입력 중 쉼표`)
assert.match(script, /input\.setAttribute\('inputmode','decimal'\);/, '보유 목록 인라인 수정 칸도 입력 중 쉼표')
console.log('ok - 입력 중 쉼표: 화이트리스트 제거·소수 칸')
