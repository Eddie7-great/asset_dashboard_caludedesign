#!/usr/bin/env node
// 차트 공부 — 지지·저항 상자·신호 화살표·실적 E 위치(pages/chart-study.js)와 옵션 가격대 계산(api/_nasdaq.ts)
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readSource } from './_source.mjs'
import { loadApiTs } from './_api_ts.mjs'

const src = readSource('cobalt.js')
const fnSrc = name => { const s = src.indexOf(`function ${name}(`); assert.ok(s >= 0, name); let d = 0, i = src.indexOf('{', src.indexOf(')', s)); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1) } }
const constSrc = name => { const m = src.match(new RegExp(`const ${name} = [^\\n]*;`)); assert.ok(m, name); return m[0] }
const ctx = vm.createContext({})
for (const c of ['CHS_SR', 'CHS_SIG']) vm.runInContext(constSrc(c), ctx)
for (const f of ['chsPivots', 'chsAtr', 'chsSmaNull', 'chsZones', 'chsSignals', 'chsBarAt', 'chsPeriodKey', 'chsDate', 'chsXTicks']) vm.runInContext(fnSrc(f), ctx)
const plain = x => JSON.parse(JSON.stringify(x))

// ATR·빈칸 평균
assert.deepEqual(plain(ctx.chsSmaNull([null, 1, 2, 3], 2)), [null, null, 1.5, 2.5])
const flat = Array.from({ length: 20 }, (_, i) => ({ t: i * 86400, o: 10, h: 11, l: 9, c: 10 }))
assert.equal(ctx.chsAtr(flat, 14)[13], 2)

// 지지·저항 — 가운데 봉 하나가 튀어 오른 뒤 다시 그 위로 마감하면 상자가 끝난다
const bars = Array.from({ length: 60 }, (_, i) => ({ t: i * 86400, o: 10, h: 11, l: 9, c: 10 }))
bars[20] = { ...bars[20], h: 15 }
bars[50] = { ...bars[50], c: 16, h: 16 }
const atr = ctx.chsAtr(bars, 14)
const res = plain(ctx.chsZones(bars, atr, { lb: 5, rb: 5, h: 0.5, keep: 3, minLen: 15 })).filter(z => z.kind === 'res' && z.i === 20)[0]
assert.ok(res, '고점에서 저항 상자')
assert.equal(res.top, 15)
assert.equal(res.end, 50, '종가가 위로 뚫은 봉에서 끝')

// 신호 — 깊게 밀린 저점(RSI 25, 가우시안 아래 띠 밖)은 ▲ 바닥, 얕은 저점은 화살표 없음
const n = 40, sb = Array.from({ length: n }, (_, i) => ({ t: i * 86400, o: 10, h: 11, l: 9, c: 10 }))
sb[15] = { ...sb[15], l: 5 }; sb[30] = { ...sb[30], l: 8.5 }
const ind = { rsi: Array(n).fill(50), bb: { lo: Array(n).fill(7), up: Array(n).fill(13) }, gc: { lo: Array(n).fill(6) }, div: [] }
ind.rsi[15] = 25
const sig = plain(ctx.chsSignals(sb, ind))
assert.deepEqual(sig.filter(s => s.kind === 'buy'), [{ i: 15, kind: 'buy', bottom: true }])

// 실적 날짜 → 그날(또는 다음 거래일) 봉
const days = [Date.UTC(2026, 9, 20, 14, 30), Date.UTC(2026, 9, 21, 14, 30), Date.UTC(2026, 9, 23, 14, 30)].map(t => ({ t: t / 1000 }))
assert.equal(ctx.chsBarAt(days, '2026-10-21', 'D'), 1)
assert.equal(ctx.chsBarAt(days, '2026-10-22', 'D'), 2, '휴장일이면 다음 거래일')

// 옵션 가격대
const N = loadApiTs('_nasdaq')
assert.equal(N.nextMonthlyExpiry('2026-12-02'), '2026-12-18')
assert.equal(N.nextMonthlyExpiry('2026-12-18'), '2027-01-15', '만기 당일은 다음 달')
const rows = N.parseOptionChain({ data: { table: { rows: [
  { strike: null }, { strike: '90.00', c_Openinterest: '10', p_Openinterest: '500' },
  { strike: '100.00', c_Openinterest: '200', p_Openinterest: '200' }, { strike: '110.00', c_Openinterest: '800', p_Openinterest: '5' },
  { strike: '200.00', c_Openinterest: '9,999', p_Openinterest: '--' }] } } })
assert.equal(rows.length, 4)
const lv = plain(N.optionLevels(rows, 101))
assert.equal(lv.callWall, 110, '±25% 밖(200)은 벽이 아님')
assert.equal(lv.putWall, 90)
assert.equal(lv.maxPain, 100)
assert.equal(N.optionLevels([], 100), null)
assert.equal(N.parseLastTrade({ data: { lastTrade: 'LAST TRADE: $1,423.33 (AS OF DEC 2)' } }), 1423.33)
assert.deepEqual(plain(N.parseEarningsDates({ data: { earningsSurpriseTable: { rows: [{ dateReported: '10/21/2026', eps: 0.2, consensusForecast: '0.22' }, { dateReported: '7/2/2026', eps: 1 }] } } })),
  [{ date: '2026-07-02', eps: 1, est: null }, { date: '2026-10-21', eps: 0.2, est: 0.22 }])
// 날짜 눈금 — 일봉 3개월(약 63봉, 폭 1024)은 주 시작일 숫자까지, 1년(약 250봉)은 달 + 15일, 해가 바뀌면 '2026년'
const daily = (from, cnt) => { const out = []; for (let t = Date.UTC(...from) / 1000; out.length < cnt; t += 86400) { const w = new Date(t * 1000).getUTCDay(); if (w && w < 6) out.push({ t }) } return out }
const t3 = plain(ctx.chsXTicks(daily([2026, 8, 1], 63), 'D', 1024))
assert.ok(t3.some(t => t.lv === 1) && t3.some(t => t.lab === '10월'), '3개월은 주 + 달')
const t1 = plain(ctx.chsXTicks(daily([2025, 11, 1], 250), 'D', 1024))
assert.ok(t1.some(t => t.lab === '2026년') && t1.some(t => t.lv === 2) && !t1.some(t => t.lv === 1), '1년은 해·달·15일')
for (const ts of [t3, t1]) ts.slice(1).forEach((t, k) => assert.ok((t.i - ts[k].i) * 1024 / (ts === t3 ? 63 : 250) >= 36, '이름표 36px 간격'))
console.log('test_chart_signals: ok')

// 가격대별 거래량·구간 재기·1년 범위(2026-12-06)
{
  vm.runInContext(constSrc('CHS_VP'), ctx)
  for (const f of ['chsVolProfile', 'chsMeasure', 'chsYearRange']) vm.runInContext(fnSrc(f), ctx)
  // 봉 하나의 거래량은 저가~고가에 고르게 나뉜다 — 합은 그대로
  const vp = plain(ctx.chsVolProfile([{ l: 10, h: 20, v: 100 }, { l: 18, h: 18, v: 50 }], 10, 20, 10))
  assert.equal(Math.round(vp.vol.reduce((a, b) => a + b, 0)), 150, '거래량 합 보존')
  assert.equal(vp.poc, 8, '한 값에 몰린 거래가 가장 많은 칸')
  assert.equal(Math.round(vp.vol[0]), 10)
  assert.equal(ctx.chsVolProfile([{ l: 1, h: 2, v: 0 }], 1, 2), null, '거래량 없으면 그리지 않는다')
  // 구간 재기 — 순서와 상관없이 앞 봉 → 뒤 봉, 날짜 수는 달력 날짜
  const mb = [{ t: 0, c: 100 }, { t: 86400, c: 90 }, { t: 7 * 86400, c: 125 }]
  const m = plain(ctx.chsMeasure(mb, 2, 0))
  assert.deepEqual([m.a, m.b, m.pct, m.diff, m.bars, m.days], [0, 2, 25, 25, 2, 7])
  // 1년 범위 — 최근 n봉의 저가·고가, 지금 자리
  const yb = Array.from({ length: 300 }, (_, i) => ({ l: i < 40 ? 1 : 50, h: 100, c: 75 }))
  const yr = plain(ctx.chsYearRange(yb))
  assert.deepEqual([yr.lo, yr.hi, yr.pos, yr.fromHi, yr.fromLo], [50, 100, 50, -25, 50], '252봉 밖의 옛 저점은 빼고')
  assert.equal(ctx.chsYearRange([{ l: 5, h: 5, c: 5 }, { l: 5, h: 5, c: 5 }]), null, '범위가 없으면 빈칸')
}
console.log('test_chart_signals: 가격대별 거래량·구간 재기·1년 범위 OK')
