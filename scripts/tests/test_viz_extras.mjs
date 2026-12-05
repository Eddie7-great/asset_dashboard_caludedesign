#!/usr/bin/env node
// 시각화 추가(2026-12-06 사용자 결정) — 섹터 온도·홈 목표 눈금·이번 달 계단·투자자산 잔디의 계산
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const src = readSource('cobalt.js') + '\n' + readSource('finance.js')
const fnSrc = name => { const s = src.indexOf(`function ${name}(`); assert.ok(s >= 0, name); let d = 0, i = src.indexOf('{', src.indexOf(')', s)); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1) } }
const ctx = vm.createContext({})
for (const f of ['scrSectorHeat', 'cbHomeTargetOf', 'cbGrassDays', 'finLocalDateKey', 'finSnapshotInvestment', 'finSnapshotOwnerInvestment', 'finSnapshotKind', 'finSnapshotNumber']) vm.runInContext(fnSrc(f), ctx)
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
assert.match(src, /\$\{T==='trend' \? scrHeatHtml\(all, asOf\) : ''\}/, '섹터 온도는 추세추종 탭에서만')

// 홈 목표 눈금 — 가장 큰 자산군 = 막대 끝과 같은 눈금, |편차| > 허용이면 범위 밖
{
  const ta = { total: 100, threshold: 5, result: [{ key: 'kr', targetPct: 25, drift: 13 }, { key: 'us', targetPct: 35, drift: -4.6 }, { key: 'jp', targetPct: 0, drift: 0 }] }
  const kr = plain(ctx.cbHomeTargetOf('kr', ta, 1000, 380))
  assert.equal(kr.pos.toFixed(1), (250 / 380 * 100).toFixed(1))
  assert.equal(kr.out, true)
  assert.equal(ctx.cbHomeTargetOf('us', ta, 1000, 380).out, false)
  assert.equal(ctx.cbHomeTargetOf('jp', ta, 1000, 380), null, '목표 0% 는 그리지 않는다')
  const over = plain(ctx.cbHomeTargetOf('us', ta, 1000, 300))
  assert.deepEqual([over.pos, over.over], [100, true], '막대 밖 목표는 끝에 붙이고 표시')
}

// 이번 달 계단 — 새 나눗셈 없이 reportHoldingDiff 그대로
assert.match(src, /reportHoldingDiff\(prev\.entry\.holdings,cur\.entry\.holdings,ownerF\)[^\n]*\n  if\(!d\) return \{ym, prevYm, none:true\};\n  return \{ym, prevYm, start:d\.prevTotal, flow:d\.flow, market:d\.market, end:d\.curTotal\};/)

// 잔디 — 바로 앞 기록과의 차이, 기록 없는 날은 빈칸, 일요일 시작
{
  const h = [
    { date: '2026-11-29', schemaV: 2, portfolio: 100, portfolioByOwner: { 본인: 60 } },
    { date: '2026-11-30', schemaV: 2, portfolio: 110, portfolioByOwner: { 본인: 70 } },
    { date: '2026-12-02', schemaV: 2, portfolio: 90, portfolioByOwner: { 본인: 50 } },
    { date: '2026-12-03', schemaV: 2, portfolio: 90, portfolioByOwner: { 본인: 50 } },
  ]
  const g = plain(ctx.cbGrassDays(h, null, '2026-12-03'))
  assert.equal(g.cells[0].date, '2026-11-29', '첫 변화가 있는 주의 일요일부터')
  assert.equal(g.cells[0].wd, 0)
  const by = Object.fromEntries(g.cells.map(c => [c.date, c.ch]))
  assert.deepEqual([by['2026-11-29'], by['2026-11-30'], by['2026-12-01'], by['2026-12-02'], by['2026-12-03']], [null, 10, null, -20, 0])
  assert.deepEqual([g.days, g.upN, g.dnN, g.best.date, g.worst.date], [3, 1, 1, '2026-11-30', '2026-12-02'])
  assert.equal(g.cells.find(c => c.date === '2026-12-02').lv, 4)
  assert.equal(ctx.cbGrassDays(h, '본인', '2026-12-03').cells.find(c => c.date === '2026-11-30').ch, 10, '소유주 몫')
  assert.equal(ctx.cbGrassDays(h.slice(0, 1), null, '2026-12-03'), null, '기록 하나뿐이면 없음')
  // 1년보다 긴 기록은 최근 53주만
  const long = Array.from({ length: 500 }, (_, k) => { const d = new Date(2025, 0, 1 + k); return { date: ctx.finLocalDateKey(d), schemaV: 2, portfolio: 100 + k } })
  const gl = ctx.cbGrassDays(long, null, long[long.length - 1].date)
  assert.ok(gl.cells.length <= 53 * 7 && gl.cells.length > 52 * 7, '최대 53주')
}
// 매일 기록의 매입원가(2026-12-06) — 불러올 때 지우지 않는다(지우면 다음 저장 때 배치가 남긴 값까지 사라진다)
{
  const sd = readSource('script.js')
  const fs2 = name => { const s0 = sd.indexOf(`function ${name}(`); assert.ok(s0 >= 0, name); let d = 0, i = sd.indexOf('{', sd.indexOf(')', s0)); for (let j = i; j < sd.length; j++) { if (sd[j] === '{') d++; else if (sd[j] === '}' && --d === 0) return sd.slice(s0, j + 1) } }
  const c2 = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'] })
  for (const f of ['_safeStoredNumber', '_isStoredDateKey', '_normalizeOwnerAmountMap', '_normalizeNetWorthRows']) vm.runInContext(fs2(f), c2)
  const [row] = plain(c2._normalizeNetWorthRows([{ date: '2026-12-05', schemaV: 2, total: 100, portfolio: 100, cost: 80, costByOwner: { 본인: 80 } }]))
  assert.equal(row.cost, 80)
  assert.deepEqual(row.costByOwner, { 본인: 80, 아내: 0, 자녀1: 0, 아버지: 0 })
  assert.match(sd, /cost: Math\.round\(sumCost\(getFilteredAssets\('전체'\)\)\), costByOwner \}/, '앱 기록이 매입원가를 남긴다')
}
console.log('test_viz_extras: OK')
