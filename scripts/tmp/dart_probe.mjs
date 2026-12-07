// 시험: 몇 종목의 가치투자 재무(dartFundamentals) — 계산된 숫자만 찍는다(키·주소는 찍지 않음)
import fs from 'node:fs'
import { dartCorpMap, dartGet, acntAllUrl, alotUrl, REPRT, fundFacts, alotDps, dartFundamentals } from '../dart.mjs'
const key = process.env.DART_API_KEY, T = (process.env.PROBE || '005930').split(',')
const earn = JSON.parse(fs.readFileSync('data/screener-kr-earn.json', 'utf8'))
const map = await dartCorpMap(key)
const closesOf = async (t) => {
  const x = await (await fetch(`https://fchart.stock.naver.com/sise.nhn?symbol=${t}&timeframe=month&count=84&requestType=0`)).text()
  return [...x.matchAll(/data="(\d{4})(\d{2})\d{2}\|[^|]*\|[^|]*\|[^|]*\|([\d.]+)\|/g)].map(m => ({ m: `${m[1]}-${m[2]}`, c: Number(m[3]) }))
}
for (const t of T) {
  const corp = map.get(t), fy = {}; let fsd = 'CFS', calls = 0
  for (const y of [2025, 2023, 2021, 2019, 2017, 2015]) {
    let d = await dartGet(acntAllUrl(key, corp, y, REPRT.FY, fsd)); calls++
    if (d.status === '013' && y === 2025) { fsd = 'OFS'; d = await dartGet(acntAllUrl(key, corp, y, REPRT.FY, fsd)); calls++ }
    if (d.status === '000') fy[y] = fundFacts(d.list)
  }
  const qd = await dartGet(acntAllUrl(key, corp, 2026, REPRT.Q3, fsd)); calls++
  const dps = {}
  for (const y of [2025, 2022, 2019, 2016]) { const d = await dartGet(alotUrl(key, corp, y)); calls++; if (d.status === '000') Object.assign(dps, Object.fromEntries(Object.entries(alotDps(d.list, y)).filter(([k]) => dps[k] == null))) }
  const row = (earn.rows || earn)[t], E = row && row.E
  const closes = await closesOf(t)
  const F = dartFundamentals({ fy, q: qd.status === '000' ? fundFacts(qd.list) : null, qYear: 2026, E, dps, closes, asOfQ: '2026-09-30' })
  console.log('PROBE ' + JSON.stringify({ t, fs: fsd, calls, F, dps, E: E ? { success: E.success, q: (E.quarters || []).slice(0, 4).map(x => x.eps) } : null }))
}
