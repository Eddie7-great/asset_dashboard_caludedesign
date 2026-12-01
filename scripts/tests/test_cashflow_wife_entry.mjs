#!/usr/bin/env node
// 아내 탭에서 연 기록 창(2026-12-01): '＋ 수입'은 아내 월급·송금 탭으로 열리고, '－ 지출'은 아내 소유로 적힌다.
// 예전에는 어느 탭에서 열어도 '내 수입'·본인으로 적혀 아내 월급이 본인 수입이 됐다.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const source = readSource('script.js')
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

const fields = {}
const el = id => ({ id, value: fields[id] ?? '', checked: false, hidden: false, textContent: '', classList: { contains: () => false, add() {}, remove() {} }, setAttribute() {} })
const autos = []
const ctx = {
  CF_XFER_FROM: '아내', CF_XFER_TO: '본인', cfYear: 2026, cfMonth: 11, cfData: [], _cfOwner: '전체',
  isMobileLayout: () => false, requestAnimationFrame: () => {}, HTMLElement: class {},
  document: { getElementById: el, querySelector: () => null, activeElement: null },
  cfEntryRender() {}, cfWifeSave() { ctx.wifeSaved = true },
  saveCfData() {}, renderCashFlow() {}, saveExtDataToKV() {},
  addAutoTransfer: v => autos.push(v),
}
vm.createContext(ctx)
vm.runInContext(['let _cfEntry=null; let _cfEntryReturnFocus=null;',
  extractFunction('_cfEntryNum'), extractFunction('_cfEntryVal'), extractFunction('cfEntryOpen'),
  extractFunction('cfEntryClose'), extractFunction('cfEntrySave'), 'this.entry=()=>_cfEntry;'].join('\n'), ctx)

// 부부 합계·본인 탭: 예전 그대로 — 수입은 '내 수입', 지출은 본인
for (const o of ['전체', '본인']) {
  ctx._cfOwner = o
  ctx.cfEntryOpen('in'); assert.equal(ctx.entry().tab, 'mine', `${o}: 수입은 내 수입 탭`)
  ctx.cfEntryOpen('out'); assert.equal(ctx.entry().owner, '본인', `${o}: 지출은 본인`)
}

// 아내 탭: 수입 버튼은 아내 월급·송금 탭으로 연다
ctx._cfOwner = '아내'
ctx.cfEntryOpen('in')
assert.equal(ctx.entry().tab, 'wife', '아내 탭의 ＋ 수입은 아내 월급·송금 탭')
ctx.cfEntrySave(); assert.equal(ctx.wifeSaved, true, '저장은 cfWifeSave(아내 월급 + 송금 묶음)')
// 수입 창 안에서 '내 수입' 탭을 직접 고르면 본인 수입 그대로
ctx.cfEntryOpen('in', 'mine'); assert.equal(ctx.entry().tab, 'mine')

// 아내 탭의 지출(한 번)은 아내 소유
Object.assign(fields, { 'cf-e-cat': '식비', 'cf-e-desc': '장보기', 'cf-e-amt': '30,000', 'cf-e-date': '2026-11-10' })
ctx.cfEntryOpen('out')
ctx.cfEntrySave()
assert.equal(ctx.cfData.at(-1).owner, '아내', '아내 탭의 지출은 아내 기록')
assert.equal(ctx.cfData.at(-1).amt, 30000)
// 아내 탭의 자동이체도 아내 소유(창을 닫은 뒤에도 소유주를 잃지 않는다)
Object.assign(fields, { 'cf-e-cycle': 'monthly', 'cf-e-dom': '25' })
ctx.cfEntryOpen('out', 'auto')
ctx.cfEntrySave()
assert.equal(autos.at(-1).owner, '아내', '아내 탭의 자동이체는 아내 소유')

// 수정은 원래 소유주를 지킨다(본인 기록을 아내 탭에서 고쳐도 본인)
ctx.cfData.push({ date: '2026-11-05', type: '지출', cat: '식비', desc: '점심', amt: 10000, owner: '본인' })
ctx.cfEntryOpen('out', 'once', ctx.cfData.length - 1)
ctx.cfEntrySave()
assert.equal(ctx.cfData.at(-1).owner, '본인', '수정은 원래 소유주 그대로')

console.log('PASS 아내 탭 기록 창 — 수입은 아내 월급·송금, 지출은 아내 소유')
