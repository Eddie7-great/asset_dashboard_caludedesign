#!/usr/bin/env node
// 현금 흐름 달 초 착시 막기(2026-12-03 사용자 결정 A안):
// 이번 달에 본인 급여가 아직 없고 지난달에는 있으면 화면에 들어올 때 지난달을 먼저 연다.
// 새 줄(띠)은 더하지 않고 생키 제목 옆 작은 버튼만 — 누르면 이번 달로, 사용자가 달을 옮기면 자동 고르기를 끈다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const source = readSource('script.js')
const css = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')

function extractFunction(name) {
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

const ctx = {
  cfData: [], autoTransferData: [], renders: 0,
  _autoTransferMonthlyOccurrences: () => [],
  _effectiveAutoTransferAmt: at => at.amt,
  _cfLocalDateKey: d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
}
vm.createContext(ctx)
vm.runInContext("const CF_XFER_FROM = '아내', CF_XFER_TO = '본인'; var cfYear = 2026, cfMonth = 12; var _cfAutoYm = null, _cfOpenEarly = null;", ctx)
for (const n of ['_cfRowYm', '_cfAutoTransferMonthAmount', '_cfAutoTransferMonthTotals', '_cfPersonByCat',
  'cfMonthHasPay', 'cfOpenMonth', 'cfOpenMonthReset', 'cfApplyOpenMonth', 'cfEarlyBadgeHtml'])
  vm.runInContext(extractFunction(n), ctx)
vm.runInContext('function renderCashFlow(){ renders++; }', ctx)
vm.runInContext(extractFunction('cfShowCurrentMonth').replace('const n=new Date();', 'const n=new Date(2026,11,2);'), ctx)
const run = code => vm.runInContext(code, ctx)
const state = () => run('({y:cfYear, m:cfMonth, auto:_cfAutoYm, early:_cfOpenEarly})')
const DEC2 = 'new Date(2026,11,2)'

// 11월: 본인 급여 기록, 12월: 예정 배당뿐 — 지난달(11월)을 먼저 연다
ctx.cfData.push(
  { date: '2026-11-25', type: '수입', cat: '급여', desc: '월급', amt: 4_200_000, owner: '본인' },
  { date: '2026-11-20', type: '지출', cat: '식비', desc: '장보기', amt: 850_000, owner: '본인' },
  { date: '2026-12-21', type: '수입', cat: '배당금', desc: '분기배당', amt: 43_320, owner: '본인' },
  { date: '2026-12-15', type: '수입', cat: '급여', desc: '아내 월급', amt: 3_800_000, owner: '아내' },
)
assert.equal(run("cfMonthHasPay(2026,11)"), true, '11월 본인 급여 있음')
assert.equal(run("cfMonthHasPay(2026,12)"), false, '아내 급여·배당만으로는 본인 급여가 아니다')
assert.deepEqual(JSON.parse(JSON.stringify(run(`cfOpenMonth(${DEC2})`))), { y: 2026, m: 11, early: { y: 2026, m: 12 } })

// 자동 고르기가 꺼져 있으면(화면에 들어오기 전) 달을 건드리지 않는다
run(`cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 12, auto: null, early: null })

// 화면에 들어오면 지난달로, 제목 옆 버튼이 붙는다
run(`cfOpenMonthReset(); cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 11, auto: '2026-11', early: { y: 2026, m: 12 } })
const badge = run('cfEarlyBadgeHtml(2026,11)')
assert.match(badge, /^<button type="button" class="cf-flow-early" onclick="cfShowCurrentMonth\(\)"/)
assert.match(badge, />12월은 아직 급여 기록 전 <b>12월 보기 ›<\/b><\/button>$/)
assert.equal(run('cfEarlyBadgeHtml(2026,10)'), '', '다른 달 카드에는 버튼이 없다')
// 휴대폰 요약 카드 제목 줄은 한 줄 — '12월 보기 ›'만, 까닭은 aria-label 에
const shortBadge = run('cfEarlyBadgeHtml(2026,11,true)')
assert.match(shortBadge, /class="cf-flow-early is-short"/)
assert.match(shortBadge, /aria-label="12월 보기 — 12월은 아직 급여가 기록되지 않아/)
assert.match(shortBadge, /"><b>12월 보기 ›<\/b><\/button>$/)
assert.doesNotMatch(shortBadge, />12월은 아직 급여 기록 전 /)

// 같은 달로 다시 그리면 그대로(데이터가 늦게 와도 다시 고른다)
run(`cfApplyOpenMonth(${DEC2})`)
assert.equal(state().m, 11)

// 사용자가 달을 옮기면(◀) 자동 고르기를 끄고 버튼도 없다
run(`cfMonth = 10; cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 10, auto: null, early: null })
assert.equal(run('cfEarlyBadgeHtml(2026,10)'), '')

// 버튼을 누르면 이번 달로 가고 자동 고르기를 끈다
run(`cfOpenMonthReset(); cfApplyOpenMonth(${DEC2}); cfShowCurrentMonth()`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 12, auto: null, early: null })
assert.equal(ctx.renders, 1)

// 데이터가 아직 없을 때 들어오면 이번 달, 뒤늦게 기록이 오면 다음 그리기에서 지난달로
const saved = ctx.cfData.splice(0)
run(`cfOpenMonthReset(); cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 12, auto: '2026-12', early: null })
ctx.cfData.push(...saved)
run(`cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 11, auto: '2026-11', early: { y: 2026, m: 12 } })

// 이번 달 급여가 기록되면 이번 달을 연다
ctx.cfData.push({ date: '2026-12-25', type: '수입', cat: '급여', desc: '월급', amt: 4_200_000, owner: '본인' })
run(`cfOpenMonthReset(); cfApplyOpenMonth(${DEC2})`)
assert.deepEqual(JSON.parse(JSON.stringify(state())), { y: 2026, m: 12, auto: '2026-12', early: null })
assert.equal(run('cfEarlyBadgeHtml(2026,12)'), '')
ctx.cfData.pop()

// 지난달에도 급여가 없으면(처음 쓰는 사람) 이번 달 그대로
ctx.cfData.splice(0, 1)
assert.deepEqual(JSON.parse(JSON.stringify(run(`cfOpenMonth(${DEC2})`))), { y: 2026, m: 12, early: null })

// 1월이면 지난해 12월을 본다
ctx.cfData.push({ date: '2026-12-25', type: '수입', cat: '급여', desc: '월급', amt: 4_200_000, owner: '본인' })
assert.deepEqual(JSON.parse(JSON.stringify(run('cfOpenMonth(new Date(2027,0,3))'))), { y: 2026, m: 12, early: { y: 2027, m: 1 } })

// 배선: 화면에 들어올 때 고르기를 켜고, 그리기 첫머리에서 고른다. 새 줄 없이 제목 옆에만.
const uiShell = fs.readFileSync(new URL('../../core/ui-shell.js', import.meta.url), 'utf8')
assert.match(uiShell, /if \(viewId==='cashflow'\) \{[\s\S]{0,200}cfOpenMonthReset\(\)/, 'switchView 가 현금 흐름에 들어올 때 고르기를 켠다')
assert.match(extractFunction('renderCashFlow'), /^function renderCashFlow\(\) \{\n  cfSpouseSyncAndSave\(\);\n  cfApplyOpenMonth\(\);/, '그리기 첫머리에서 달을 고른다')
assert.match(extractFunction('cfFlowCardHtml'), /<span class="cf-flow-title"><span class="cb-label">\$\{m\}월 우리 집 돈의 흐름<\/span>\$\{mobile\?'':cfEarlyBadgeHtml\(y,m\)\}<\/span>\$\{btns\}/)
assert.match(extractFunction('renderCashFlow'), /if\(isMobileLayout\(\)\) sumTitle\.insertAdjacentHTML\('beforeend',cfEarlyBadgeHtml\(cfYear,cfMonth,true\)\)/, '휴대폰은 맨 위 요약 카드 제목 옆')
assert.match(css, /\.cf-flow-early\{[^}]*white-space:nowrap/)
assert.match(css, /#cf-sum-title\{[^}]*flex-wrap:nowrap[^}]*white-space:nowrap/, '휴대폰 요약 제목 줄은 줄바꿈하지 않는다(◀ ▶ 와 높이 맞춤)')
assert.doesNotMatch(source, /mk-note|12월 보기 ›<\/a>/, '첫 시안의 띠(안내 줄)는 넣지 않는다')
console.log('test_cashflow_open_month: ok')
