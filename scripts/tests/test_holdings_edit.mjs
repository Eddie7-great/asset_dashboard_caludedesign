// 보유 목록 ✎ 수정(2026-12-11 Eddie '수정 버튼 눌러서 저장했는데 내역이 수정이 안되고 오히려 추가되네').
// 표의 ✎ 는 editItem('', '', 인덱스) 로 부른다. 예전 editItem 은 받은 빈 owner·tkr 를 수정 표식에 그대로 적어
// submitAddModal 이 '추가'로 읽고 같은 종목을 한 줄 더 만들었다. 실제 두 함수를 가짜 DOM 위에서 돌려 확인한다.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const src = readSource('script.js')
function grab(name) {
  const at = src.indexOf(`function ${name}(`)
  assert.ok(at >= 0, `${name} 없음`)
  let i = src.indexOf('{', src.indexOf(')', at)), depth = 0
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break }
  return src.slice(at, i + 1)
}

function makeCtx(items) {
  const els = new Map()
  const el = id => {
    if (!els.has(id)) els.set(id, { id, value: '', checked: false, dataset: {}, options: [], style: {}, innerHTML: '', innerText: '', appendChild(o) { this.options.push(o) } })
    return els.get(id)
  }
  const calls = { save: 0 }
  const ctx = vm.createContext({
    pfolioData: items, OWNERS: ['본인', '아내', '자녀1', '아버지'], currentOwner: '전체', window: {},
    isMobileLayout: () => false, alert: m => { throw new Error('alert: ' + m) },
    // openAddModal 은 실제처럼 수정 표식을 비운다(추가 창 기본값)
    openAddModal: () => { el('edit-mode-owner').value = ''; el('edit-mode-tkr').value = ''; el('edit-mode-idx').value = '' },
    updateAvgpDecimalMode() {}, updateAvgFxRow() {}, toggleDcaDay() {}, toggleDcaMode() {}, toggleModalFields() {}, toggleCostUnknown() {},
    curMeta: () => ({ cashDecimals: 2 }), cryptoAvgKRWValue: i => i.avgP, normTkr: s => String(s || ''),
    finLocalDateKey: () => '2026-12-11', curRate: () => 1400,
    syncDivHistory() {}, changeOwner() {}, closeAddModal() {}, saveAssetsToKV: () => { calls.save++ },
    document: { getElementById: el, createElement: () => ({}), querySelectorAll: () => [], querySelector: () => null },
  })
  for (const n of ['avgFxUnitOf', 'editItem', 'holdingsEditIndex', 'submitAddModal']) vm.runInContext(grab(n), ctx)
  return { ctx, el, calls }
}

const voo = (acc, qty) => ({ grp: '주식', owner: '본인', broker: '토스', acc, name: 'Vanguard S&P 500', tkr: 'VOO', qty, unit: '주', avgP: 500, curP: 600, prevP: 590, dayP: 10, cur: 'USD', market: 'US' })

// ── ✎(인덱스만 넘김) → 수량만 바꿔 저장 = 그 줄이 바뀌고 줄 수는 그대로 ──
{
  const items = [voo('일반', 3), voo('ISA', 7)]
  const { ctx, el, calls } = makeCtx(items)
  ctx.editItem('', '', 1)
  assert.equal(el('edit-mode-owner').value, '본인', '수정 표식은 찾은 줄의 소유주')
  assert.equal(el('edit-mode-tkr').value, 'VOO', '수정 표식은 찾은 줄의 티커')
  assert.equal(String(el('edit-mode-idx').value), '1')
  el('add-qty').value = '9'
  ctx.submitAddModal()
  assert.equal(items.length, 2, '수정은 줄을 더하지 않는다')
  assert.equal(items[1].qty, 9, '고른 줄(ISA)이 바뀐다')
  assert.equal(items[1].acc, 'ISA')
  assert.equal(items[0].qty, 3, '같은 티커의 다른 계좌 줄은 그대로')
  assert.equal(items[1].curP, 600, '같은 종목을 고치면 받아 둔 시세를 그대로 둔다')
  assert.equal(calls.save, 1)
}

// ── 추가 창은 그대로 한 줄 더한다 ──
{
  const items = [voo('일반', 3)]
  const { ctx, el } = makeCtx(items)
  ctx.openAddModal('주식')
  Object.assign(el('add-search'), { value: 'Apple (AAPL)', dataset: { tkr: 'AAPL', name: 'Apple', market: 'US' } })
  Object.assign(el('add-grp'), { value: '주식' }); el('add-owner').value = '아내'; el('add-qty').value = '2'; el('add-avgp').value = '200'; el('add-currency-stock').value = 'USD'
  ctx.submitAddModal()
  assert.equal(items.length, 2, '추가는 한 줄 더한다')
  assert.equal(items[1].tkr, 'AAPL')
}

// ── 수정 중 그 줄이 사라졌으면 새로 더하지 않는다 ──
{
  const items = [voo('일반', 3), voo('ISA', 7)]
  const { ctx, el } = makeCtx(items)
  ctx.editItem('', '', 1)
  items.splice(0, 2, { ...voo('일반', 3), tkr: 'QQQ' })
  el('add-qty').value = '9'
  ctx.submitAddModal()
  assert.equal(items.length, 1, '못 찾은 수정은 추가로 바뀌지 않는다')
}

// ── 인덱스가 밀렸으면 소유주·티커로 다시 찾는다 ──
{
  const { ctx } = makeCtx([voo('일반', 3), { ...voo('일반', 1), tkr: 'QQQ' }])
  assert.equal(ctx.holdingsEditIndex('0', '본인', 'QQQ'), 1)
  assert.equal(ctx.holdingsEditIndex('1', '본인', 'QQQ'), 1)
  assert.equal(ctx.holdingsEditIndex('', '본인', 'QQQ'), -1, '빈 인덱스 = 추가 창')
}

console.log('test_holdings_edit: ok')
