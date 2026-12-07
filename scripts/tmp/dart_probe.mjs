// 시험: 몇 종목의 사업보고서 재무·배당·주식 수 — 숫자만 찍는다(키·주소는 찍지 않음)
import { dartCorpMap, dartGet, acntAllUrl, alotUrl, stockTotUrl, REPRT, fundFacts, amt } from '../scripts/dart.mjs'
const key = process.env.DART_API_KEY, T = (process.env.PROBE || '005930,000660').split(',')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const map = await dartCorpMap(key)
for (const t of T) {
  const corp = map.get(t); const out = { t, fy: {}, alot: {}, stock: null, names: null }
  for (const y of [2025, 2023, 2021, 2019, 2017]) {
    let d = await dartGet(acntAllUrl(key, corp, y, REPRT.FY, 'CFS')); if (d.status !== '000') d = await dartGet(acntAllUrl(key, corp, y, REPRT.FY, 'OFS'))
    out.fy[y] = d.status === '000' ? fundFacts(d.list) : d.status
    if (y === 2025 && d.status === '000') out.names = [...new Set(d.list.filter(r => ['BS','CF'].includes(r.sj_div) && /차입|사채|취득|영업활동|유동|현금및|금융상품/.test(r.account_nm)).map(r => `${r.sj_div}:${r.account_nm.replace(/\s/g,'')}:${String(r.account_id).split('_').slice(-1)[0]}`))].slice(0, 60)
    await sleep(200)
  }
  for (const y of [2025, 2022, 2019, 2016]) { const d = await dartGet(alotUrl(key, corp, y)); out.alot[y] = d.status === '000' ? d.list.filter(r => /주당.*현금배당/.test(r.se)).map(r => ({ se: r.se, k: r.stock_knd, a: [r.thstrm, r.frmtrm, r.lwfr] })) : d.status; await sleep(200) }
  const s = await dartGet(stockTotUrl(key, corp, 2026, REPRT.Q3)); out.stock = s.status === '000' ? s.list.map(r => ({ se: r.se, tot: r.istc_totqy, distb: r.distb_stock_co, tes: r.tesstk_co })) : s.status
  const q = await dartGet(acntAllUrl(key, corp, 2026, REPRT.Q3, out.fy[2025] && typeof out.fy[2025] === 'object' ? 'CFS' : 'OFS')); out.q3 = q.status === '000' ? fundFacts(q.list) : q.status
  console.log('PROBE ' + JSON.stringify(out))
}
