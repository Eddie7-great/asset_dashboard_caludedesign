#!/usr/bin/env node
// 시각화 추가(2026-12-06 사용자 결정) — 섹터 온도·홈 목표 눈금·이번 달 계단·투자자산 잔디의 계산
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const src = readSource('cobalt.js') + '\n' + readSource('finance.js')
const fnSrc = name => { const s = src.indexOf(`function ${name}(`); assert.ok(s >= 0, name); let d = 0, i = src.indexOf('{', src.indexOf(')', s)); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1) } }
const ctx = vm.createContext({})
for (const f of ['scrSectorHeat', 'finLocalDateKey', 'finSnapshotInvestment', 'finSnapshotOwnerInvestment', 'finSnapshotKind', 'finSnapshotNumber']) vm.runInContext(fnSrc(f), ctx)
const plain = x => JSON.parse(JSON.stringify(x))

// 섹터 온도 — 매수·매수 대기를 한 칸, 평균 상대강도 높은 순
{
  const rows = [
    { sector: 'Tech', trend: { v: 'buy', rsRank: 90 } }, { sector: 'Tech', trend: { v: 'sell', rsRank: 70 } },
    { sector: 'Energy', trend: { v: 'wait', rsRank: 95 } }, { sector: 'Energy', trend: { v: 'hold', rsRank: 85 } },
    { sector: 'Utilities', trend: { v: 'hold' } }, { sector: null, trend: { v: 'buy' } },
  ]
  const h = plain(ctx.scrSectorHeat(rows))
  assert.deepEqual(h.map(o => o.k), ['Energy', 'Tech', 'Utilities'], '강한 순, 순위 없는 섹터는 끝')
  assert.deepEqual([h[1].n, h[1].sig, h[1].hold, h[1].sell, h[1].rs], [2, 1, 0, 1, 80])
  assert.equal(h[2].rs, null)
}
assert.match(src, /\$\{T==='trend' \? scrHeatHtml\(all, asOf, KR\) : ''\}/, '섹터 온도는 추세추종 탭에서만')

// 이번 달 계단 — 새 나눗셈 없이 reportHoldingDiff 그대로
assert.match(src, /reportHoldingDiff\(prev\.entry\.holdings,cur\.entry\.holdings,ownerF\)[^\n]*\n  if\(!d\) return \{ym, prevYm, none:true\};\n  return \{ym, prevYm, start:d\.prevTotal, flow:d\.flow, market:d\.market, end:d\.curTotal\};/)

// 매일 기록의 매입원가(2026-12-06) — 불러올 때 지우지 않는다(지우면 다음 저장 때 배치가 남긴 값까지 사라진다)
{
  const sd = readSource('script.js')
  const fs2 = name => { const s0 = sd.indexOf(`function ${name}(`); assert.ok(s0 >= 0, name); let d = 0, i = sd.indexOf('{', sd.indexOf(')', s0)); for (let j = i; j < sd.length; j++) { if (sd[j] === '{') d++; else if (sd[j] === '}' && --d === 0) return sd.slice(s0, j + 1) } }
  const c2 = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'], NW_HOLDINGS_KEEP: 3 })
  for (const f of ['_safeStoredNumber', '_isStoredDateKey', '_boundedStoredText', '_normalizeOwnerAmountMap', '_normalizeHoldingRows', '_normalizeNetWorthRows']) vm.runInContext(fs2(f), c2)
  const [row] = plain(c2._normalizeNetWorthRows([{ date: '2026-12-05', schemaV: 2, total: 100, portfolio: 100, cost: 80, costByOwner: { 본인: 80 } }]))
  assert.equal(row.cost, 80)
  assert.deepEqual(row.costByOwner, { 본인: 80, 아내: 0, 자녀1: 0, 아버지: 0 })
  assert.match(sd, /cost: Math\.round\(sumCost\(getFilteredAssets\('전체'\)\)\), costByOwner \}/, '앱 기록이 매입원가를 남긴다')
  // 넣은 돈(2026-12-10) — flow·flowByOwner(음수 가능)·flowFrom·종목 수량(마지막 3건만)을 지우지 않는다
  const H = [{ o: '본인', b: '', a: '', t: 'A', g: 'us', q: 1, c: 1380, v: 1500, x: 1380, u: false }]
  const rows = plain(c2._normalizeNetWorthRows(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map((date, k) => (
    { date, total: 100, flow: -5 * k, flowByOwner: { 본인: -5 * k }, flowFrom: k ? `2026-12-0${5 + k}` : 'bad', holdings: H })))
  )
  assert.deepEqual(rows.map(r => r.flow), [undefined, -5, -10, -15], '견준 날짜가 없는 넣은 돈은 버린다')
  assert.deepEqual(rows[3].flowByOwner, { 본인: -15, 아내: 0, 자녀1: 0, 아버지: 0 })
  assert.deepEqual(rows.map(r => !!r.holdings), [false, true, true, true], '종목 수량은 마지막 3건에만')
  assert.deepEqual(rows[3].holdings, H)
  assert.match(sd, /entry\.flow = Math\.round\(holdingsFlowKRW\(prev\.holdings, rows, null\)\);/, '앱 기록이 넣은 돈을 남긴다')
}
console.log('test_viz_extras: OK')
