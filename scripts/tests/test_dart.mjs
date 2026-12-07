#!/usr/bin/env node
// 국내 실적(OpenDART, scripts/dart.mjs — 2026-12-07 사용자 결정) — 보고서 칸 고르기·분기 맞추기(4분기 = 연간 − 3분기 누계)·
// 3년 연평균·화면 모양, 배치가 실적 파일을 이어 쓰는 규칙, 화면이 그 파일을 읽는지 확인한다. 네트워크는 쓰지 않는다(손으로 만든 응답).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { amt, pickRow, reportFacts, dartQuarters, dartEarnings, unzipFirst, parseCorpCodes, acntAllUrl, DART_STOP, fundFacts, alotDps, dartFundamentals, compactFund, dartFundCompany } from '../dart.mjs'
import { compactEarnings, refreshEarnings, lastFredValue, monthCloses } from '../screener_kr_build.mjs'
import { loadRules } from '../screener_build.mjs'

const read = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')

// ── 금액 ──
assert.equal(amt('1,234,567'), 1234567); assert.equal(amt('-3,210'), -3210); assert.equal(amt(''), null); assert.equal(amt('-'), null); assert.equal(amt(undefined), null)

// ── 보고서 줄(DART 응답 모양) ──
const row = (sj, id, nm, o, ord = 1) => ({ sj_div: sj, account_id: id, account_nm: nm, ord: String(ord), thstrm_amount: o.cur ?? '', thstrm_add_amount: o.add ?? '', frmtrm_q_amount: o.prevQ ?? '', frmtrm_add_amount: o.prevAdd ?? '', frmtrm_amount: o.prev ?? '', bfefrmtrm_amount: o.prev2 ?? '' })
// 분기 보고서: 이번 3개월·누계·전년 같은 3개월·전년 누계
const qRep = (eps, rev, ni) => [
  row('BS', 'ifrs-full_Assets', '자산총계', { cur: '9,999' }),
  row('IS', 'ifrs-full_Revenue', '매출액', rev, 1),
  row('IS', 'ifrs-full_ProfitLoss', '분기순이익', { cur: '1' }, 20),
  row('IS', 'ifrs-full_ProfitLossAttributableToOwnersOfParent', '지배기업 소유주지분', ni, 21),
  row('IS', 'ifrs-full_BasicEarningsLossPerShare', '기본주당이익', eps, 30),
  row('IS', 'ifrs-full_DilutedEarningsLossPerShare', '희석주당이익', { cur: '1' }, 31),
]
const f = reportFacts(qRep({ cur: '1,000', add: '2,500', prevQ: '800', prevAdd: '2,000' }, { cur: '10,000', add: '25,000', prevQ: '9,000', prevAdd: '21,000' }, { cur: '1,200' }))
assert.deepEqual([f.eps.cur, f.eps.add, f.eps.prevQ, f.eps.prevAdd], [1000, 2500, 800, 2000], '기본주당이익 줄(희석이 아니라)')
assert.equal(f.ni.cur, 1200, '순이익은 지배기업 소유주 몫이 먼저')
assert.equal(f.rev.prevQ, 9000)
// 접두사가 다른 해(ifrs_)·이름으로만 찾는 회사·포괄손익계산서만 있는 회사
assert.equal(pickRow([row('CIS', 'ifrs_BasicEarningsLossPerShare', '기본주당이익', { cur: '5' })], ['BasicEarningsLossPerShare']).thstrm_amount, '5', '옛 접두사(ifrs_)와 포괄손익계산서')
assert.equal(pickRow([row('IS', '-표준계정코드 미사용-', '영업수익', { cur: '7' })], ['Revenue'], ['영업수익']).thstrm_amount, '7', '표준 이름이 없으면 계정 이름으로')
assert.equal(pickRow([row('BS', 'ifrs-full_Revenue', '매출액', { cur: '7' })], ['Revenue']), null, '재무상태표 줄은 보지 않는다')
const ownerless = reportFacts([row('IS', 'ifrs-full_ProfitLoss', '당기순이익', { cur: '300' })])
assert.equal(ownerless.ni.cur, 300, '소유주 몫 줄이 없으면 당기순이익')

// EPS 를 나눠 적는 회사 — 계속영업 + 중단영업, 보통주 줄, 표준 이름 없는 '보통주기본/희석주당순이익'
const split = reportFacts([
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromContinuingOperations', '계속영업기본주당이익', { cur: '1,000', prevQ: '900' }, 1),
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromDiscontinuedOperations', '중단영업기본주당이익', { cur: '-100', prevQ: '' }, 2),
  row('CIS', 'ifrs-full_DilutedEarningsLossPerShareFromContinuingOperations', '계속영업희석주당이익', { cur: '1' }, 3),
])
assert.deepEqual([split.eps.cur, split.eps.prevQ], [900, 900], '계속영업 + 중단영업(빈칸은 0)')
const pref = reportFacts([
  row('CIS', 'ifrs-full_BasicEarningsLossPerSharePreferredStockFromContinuingOperations', '구형우선주기본주당이익', { cur: '9' }, 1),
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromContinuingOperations', '보통주기본주당이익', { cur: '300' }, 3),
])
assert.equal(pref.eps.cur, 300, '우선주 줄이 아니라 보통주 줄')
const lg = reportFacts([
  row('IS', '-표준계정코드 미사용-', '구형우선주기본/희석주당순이익', { cur: '1' }, 1),
  row('IS', '-표준계정코드 미사용-', '보통주기본/희석주당순이익', { cur: '2,500' }, 2),
])
assert.equal(lg.eps.cur, 2500, "표준 이름이 없으면 '보통주'와 '기본'이 든 계정 이름")
assert.equal(reportFacts([row('IS', 'x', '희석주당이익', { cur: '5' })]).eps, null, '희석만 있으면 고르지 않는다')

// ── 분기 맞추기 ──
const Q = (epsNow, epsPrev, revNow, revPrev, niNow, extra = {}) => reportFacts(qRep({ cur: String(epsNow), prevQ: String(epsPrev), ...(extra.eps || {}) }, { cur: String(revNow), prevQ: String(revPrev), ...(extra.rev || {}) }, { cur: String(niNow) }))
const FY = (eps, rev, ni) => reportFacts([
  row('IS', 'ifrs-full_Revenue', '매출액', rev, 1),
  row('IS', 'ifrs-full_ProfitLossAttributableToOwnersOfParent', '지배기업', ni, 2),
  row('IS', 'ifrs-full_BasicEarningsLossPerShare', '기본주당이익', eps, 3),
])
const reports = {
  2026: { Q1: Q(500, 250, 5000, 4000, 400), H1: Q(600, 300, 6000, 4500, 480), Q3: Q(900, 400, 8000, 5000, 720, { eps: { add: '2,000', prevAdd: '950' }, rev: { add: '19,000', prevAdd: '13,500' } }) },
  2025: {
    Q1: Q(250, 200, 4000, 3800, 200), H1: Q(300, 280, 4500, 4200, 240), Q3: Q(400, 300, 5000, 4400, 320, { eps: { add: '950', prevAdd: '780' }, rev: { add: '13,500', prevAdd: '12,400' } }),
    FY: FY({ cur: '1,400', prev: '1,100', prev2: '900' }, { cur: '19,000', prev: '17,000', prev2: '15,000' }, { cur: '1,100' }),
  },
  2024: { FY: FY({ cur: '1,100', prev: '900', prev2: '700' }, { cur: '17,000', prev: '15,000', prev2: '12,000' }, { cur: '880' }) },
}
const qs = dartQuarters(reports)
assert.deepEqual(qs.map(q => q.date), ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30', '2025-06-30', '2025-03-31'], '최근 분기가 앞, 4분기 포함')
assert.deepEqual(qs.map(q => q.period), ['Q3', 'Q2', 'Q1', 'Q4', 'Q3', 'Q2', 'Q1'])
assert.equal(qs[0].epsGrowth, 125, '3분기 EPS 900 vs 전년 같은 분기 400 → +125%')
assert.ok(Math.abs(qs[0].revGrowth - 60) < 1e-9)
assert.ok(Math.abs(qs[0].margin - 9) < 1e-9, '순이익 720 ÷ 매출 8000')
const q4 = qs[3]
assert.equal(q4.eps, 450, '4분기 EPS = 연간 1400 − 3분기 누계 950')
assert.equal(q4.epsGrowth, (450 / (1100 - 780) - 1) * 100, '전년 4분기 = 전년 연간 − 전년 3분기 누계')
assert.equal(q4.revGrowth, (5500 / (17000 - 12400) - 1) * 100)
assert.equal(q4.margin, null, '4분기 순이익을 계산할 3분기 누계가 없으면 이익률은 빈칸')
assert.ok(q4.derived && !qs[0].derived, '4분기는 계산값 표시')
// 전년 값이 적자(0 이하)면 증가율 없음
assert.equal(dartQuarters({ 2026: { Q1: Q(100, -50, 10, 5, 1) } })[0].epsGrowth, null)

// ── 화면 모양 ──
const E = dartEarnings(reports, '2026-12-07')
assert.equal(E.success, true); assert.equal(E.source, 'DART'); assert.equal(E.fs, 'CFS')
assert.equal(E.annual.eps3y, (Math.pow(1400 / 700, 1 / 3) - 1) * 100, '3년 연평균 = 최근 사업보고서 당기 vs 한 해 전 사업보고서의 전전기')
assert.equal(E.annual.rev3y, (Math.pow(19000 / 12000, 1 / 3) - 1) * 100)
assert.equal(dartEarnings(reports, '2027-06-01').error, 'dart_stale', '최근 분기가 200일보다 오래되면 쓰지 않는다')
assert.equal(dartEarnings({}, '2026-12-07').error, 'dart_no_quarters')
const R = loadRules()
const ern = R.trdEarnings(E)
assert.equal(ern.src, 'DART', '화면 실적 신호가 출처를 DART 로 안다')
assert.equal(ern.light, 'g', '+125% · 매출 +60% · 3년 연 +26% → 초록')
assert.match(ern.text, /^분기 EPS \+125% · 매출 \+60% · 3년 연 \+26%/)
assert.match(R.trdEarnSrcTip(ern), /DART/)
// 파일에 두는 모양(소수 1자리)도 화면이 같은 판정
const C = compactEarnings(E)
assert.equal(C.quarters[3].epsGrowth, 40.6); assert.equal(R.trdEarnings(C).light, 'g')
assert.equal(compactEarnings({ success: false }), null)

// ── zip·회사 고유번호 ──
const xml = '<?xml version="1.0" encoding="UTF-8"?><result><list><corp_code>00126380</corp_code><corp_name>삼성전자</corp_name><stock_code>005930</stock_code></list><list><corp_code>00999999</corp_code><corp_name>비상장</corp_name><stock_code> </stock_code></list></result>'
const raw = Buffer.from(xml), comp = zlib.deflateRawSync(raw), name = Buffer.from('CORPCODE.xml')
const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(name.length, 26)
const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42)
const cdOff = lh.length + name.length + comp.length
const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt32LE(cd.length + name.length, 12); eo.writeUInt32LE(cdOff, 16)
const zip = Buffer.concat([lh, name, comp, cd, name, eo])
assert.equal(unzipFirst(zip).toString(), xml, 'zip 한 파일을 표준 라이브러리로 푼다')
const m = parseCorpCodes(xml)
assert.equal(m.get('005930'), '00126380'); assert.equal(m.size, 1, '상장 회사만')
assert.match(acntAllUrl('K', '00126380', 2026, '11014', 'CFS'), /fnlttSinglAcntAll\.json\?crtfc_key=K&corp_code=00126380&bsns_year=2026&reprt_code=11014&fs_div=CFS$/)
assert.ok(DART_STOP.has('020') && DART_STOP.has('010') && !DART_STOP.has('013'), '하루 한도·키 문제면 멈추고, 자료 없음(013)은 계속')

// ── 배치: 키가 없으면 보관한 것만, 차례인 종목만 받고, 멈추면 나머지는 보관값 ──
const log = () => {}
const now = Date.UTC(2026, 11, 7, 8, 0)
const FX = { success: true, years: [] }
const prev = { '005930': { at: '2026-12-06', E: C, F: FX, err: null }, '000660': { at: '2026-11-20', E: C, F: FX, err: null }, '035420': { at: '2026-12-06', E: null, F: null, err: 'dart_no_quarters' }, '051910': { at: '2026-12-06', E: C, err: null } }
delete process.env.DART_API_KEY
let out = await refreshEarnings(['005930', '000660', '035420'], prev, now, log)
assert.equal(out.rows['005930'].E.source, 'DART'); assert.equal(out.stat.fetched, 0, '키가 없으면 받지 않는다')
process.env.DART_API_KEY = 'test-key'
const asked = []
out = await refreshEarnings(['005930', '000660', '035420', '051910', '999999'], prev, now, log, {
  corpMap: async () => new Map([['005930', '1'], ['000660', '2'], ['035420', '3'], ['051910', '5']]),
  company: async (key, cc) => { asked.push(cc); return { E, fs: 'CFS', calls: 8 } },
  fundCompany: async (key, cc, today, o) => ({ F: { success: true, years: [], fin: o.fin }, calls: 9 }),
  finOf: (t) => t === '000660',
})
assert.deepEqual(asked.sort(), ['2', '5'], '7일 지난 종목 + 재무 칸이 생기기 전에 받은 종목(051910)만 다시(실패는 3일 뒤라 아직), 처음 보는 999999 는 DART 회사 목록에 없음')
assert.equal(out.rows['999999'].err, 'dart_no_corp')
assert.equal(out.rows['000660'].at, '2026-12-07')
assert.equal(out.rows['000660'].F.fin, true, '같은 차례에 재무도 받고, 금융회사 표시를 넘긴다')
assert.equal(out.stat.calls, 34, '두 회사 × (실적 8 + 재무 9)')
// 재무가 실패해도 실적은 남고, 키·한도 문제면 멈춘다
out = await refreshEarnings(['000660'], {}, now, log, {
  corpMap: async () => new Map([['000660', '2']]),
  company: async () => ({ E, fs: 'CFS', calls: 8 }),
  fundCompany: async () => { throw new Error('dart_fetch_failed') },
})
assert.equal(out.rows['000660'].E.source, 'DART'); assert.equal(out.rows['000660'].F, null); assert.equal(out.rows['000660'].ferr, 'dart_fetch_failed')
out = await refreshEarnings(['000660', '123456'], {}, now, log, {
  corpMap: async () => new Map([['000660', '2'], ['123456', '4']]),
  company: async () => { throw new Error('dart_status_020') },
})
assert.equal(out.stat.stopped, 'dart_status_020', '하루 한도면 이 실행의 DART 를 멈춘다')
delete process.env.DART_API_KEY

// ── 가치투자 재무(사업보고서 두 해 걸러, 액면분할, 최근 분기, 배당) ──
// 사업보고서 한 장: 당기·전기·전전기
const fyRep = (v) => {
  const r3 = (sj, id, nm, a, ord) => ({ sj_div: sj, account_id: id, account_nm: nm, ord: String(ord), thstrm_amount: a[0] == null ? '' : String(a[0]), frmtrm_amount: a[1] == null ? '' : String(a[1]), bfefrmtrm_amount: a[2] == null ? '' : String(a[2]) })
  return [
    r3('BS', 'ifrs-full_CurrentAssets', '유동자산', v.ca, 1), r3('BS', 'ifrs-full_CashAndCashEquivalents', '현금및현금성자산', v.cash, 2),
    r3('BS', 'ifrs-full_CurrentLiabilities', '유동부채', v.cl, 10), r3('BS', '-표준계정코드 미사용-', '단기차입금', v.st, 11),
    r3('BS', 'ifrs-full_CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings', '차입금', v.cb || [0, 0, 0], 12),
    r3('BS', 'ifrs-full_LongtermBorrowings', '차입금', v.lt, 20), r3('BS', 'ifrs-full_LeaseLiabilities', '리스부채', [999, 999, 999], 21),
    r3('BS', 'ifrs-full_EquityAttributableToOwnersOfParent', '지배기업 소유주지분', v.eq, 30),
    r3('IS', 'ifrs-full_Revenue', '매출액', v.rev, 1), r3('IS', 'dart_OperatingIncomeLoss', '영업이익', v.op, 2),
    r3('IS', 'ifrs-full_ProfitLossAttributableToOwnersOfParent', '지배기업의 소유주', v.ni, 3), r3('IS', 'ifrs-full_BasicEarningsLossPerShare', '기본주당이익', v.eps, 4),
    r3('CF', 'ifrs-full_CashFlowsFromUsedInOperatingActivities', '영업활동현금흐름', v.ocf, 1), r3('CF', 'ifrs-full_PurchaseOfPropertyPlantAndEquipment', '유형자산의 취득', v.cap, 2),
  ]
}
const E8 = 1e8
const base = (k) => ({ ca: [300 * E8, 280 * E8, 260 * E8], cash: [50 * E8, 40 * E8, 30 * E8], cl: [100 * E8, 100 * E8, 100 * E8], st: [10 * E8, 10 * E8, 10 * E8], lt: [40 * E8, 40 * E8, 40 * E8],
  eq: [1000 * E8, 900 * E8, 800 * E8], rev: [500 * E8, 450 * E8, 400 * E8], op: [100 * E8, 90 * E8, 80 * E8], ni: [150 * E8, 135 * E8, 120 * E8], eps: [1500 * k, 1350 * k, 1200 * k], ocf: [200 * E8, 180 * E8, 160 * E8], cap: [80 * E8, 70 * E8, 60 * E8] })
const ff = fundFacts(fyRep(base(1)))
assert.deepEqual(ff.debtCur, [10 * E8, 10 * E8, 10 * E8], '표준 계정을 안 쓴 단기차입금은 이름으로')
assert.deepEqual(ff.debtLt, [40 * E8, 40 * E8, 40 * E8], "이름이 같은 '차입금' 두 줄은 끝 이름으로 가르고, 리스부채는 넣지 않는다")
// 2025·2023 은 지금 주식 수, 2021 사업보고서는 분할 전(EPS 50배) → 겹치는 2021 년으로 맞춘다
const fyIn = { 2025: fundFacts(fyRep(base(1))), 2023: fundFacts(fyRep({ ...base(1), eps: [1200, 1100, 1000] })), 2021: fundFacts(fyRep({ ...base(1), eps: [50000, 45000, 40000] })) }
const closes = [['2021-12', 20000], ['2022-12', 22000], ['2023-12', 24000], ['2024-12', 27000], ['2025-12', 30000], ['2026-11', 33000]].map(([m, c]) => ({ m, c }))
const FD = dartFundamentals({ fy: fyIn, E: { success: true, quarters: [{ eps: 500 }, { eps: 400 }, { eps: 400 }, { eps: 300 }] }, dps: { 2025: 500, 2024: 450, 2023: 400, 2022: 0, 2021: 300 }, closes })
assert.equal(FD.success, true); assert.equal(FD.source, 'DART')
assert.deepEqual(FD.years.map(y => y.fy), ['2019', '2020', '2021', '2022', '2023', '2024', '2025'])
assert.deepEqual(FD.years.map(y => y.eps), [800, 900, 1000, 1100, 1200, 1350, 1500], '분할 전 해는 겹치는 해의 비율(1/50)로 맞춘다')
assert.equal(FD.eps, 1600, 'EPS 최근 12개월 = 최근 4분기 합')
assert.ok(Math.abs(FD.years[6].roe - 15) < 1e-9 && Math.abs(FD.years[6].opMargin - 20) < 1e-9 && FD.years[6].fcf === 120, 'ROE·영업이익률·잉여현금흐름(억)')
assert.equal(FD.divYears, 3, '배당이 끊긴 해(0원) 앞에서 멈춘다'); assert.equal(FD.divFrom, 2023); assert.equal(FD.divCapped, false)
assert.ok(Math.abs(FD.currentRatio - 3) < 1e-9); assert.equal(FD.workingCapital, 200); assert.equal(FD.ltDebt, 40); assert.equal(FD.netDebt, 0, '빚 50억 − 현금 50억')
assert.equal(FD.price, 33000); assert.ok(Math.abs(FD.bvps - 1000 * E8 / (150 * E8 / 1500)) < 1e-6, '주식 수 = 순이익 ÷ EPS')
assert.ok(FD.peMed5y > 0, '12월 종가 ÷ 그해 EPS 의 중앙')
assert.equal(dartFundamentals({ fy: {} }).success, false)
// 최근 분기: 재무상태표는 분기 말, 현금흐름은 연간 + 올해 누계 − 작년 같은 기간 누계
const qf = fundFacts(fyRep({ ...base(1), ca: [400 * E8, 300 * E8, null], cl: [100 * E8, 100 * E8, null], ocf: [150 * E8, 100 * E8, null], cap: [60 * E8, 50 * E8, null] }))
const FQ = dartFundamentals({ fy: fyIn, q: qf, qYear: 2026, asOfQ: '2026-09-30', closes })
assert.equal(FQ.asOf, '2026-09-30'); assert.ok(Math.abs(FQ.currentRatio - 4) < 1e-9); assert.equal(FQ.fcfTtm, (200 + 150 - 100) - (80 + 60 - 50))
// 배당 공시 — 보통주 줄, 옛 공시는 종류 칸이 '-'
assert.deepEqual(alotDps([{ se: '주당 현금배당금(원)', stock_knd: '보통주', thstrm: '1,444', frmtrm: '1,444', lwfr: '2,994' }, { se: '주당 현금배당금(원)', stock_knd: '우선주', thstrm: '1,445' }], 2022), { 2022: 1444, 2021: 1444, 2020: 2994 })
assert.deepEqual(alotDps([{ se: '주당 현금배당금(원)', stock_knd: '-', thstrm: '600', frmtrm: '500', lwfr: '-' }], 2016), { 2016: 600, 2015: 500, 2014: null })
const CF = compactFund({ ...FD, fin: true })
assert.equal(CF.fin, true); assert.equal(CF.years.length, 7); assert.equal(compactFund({ success: false }), null)
// 받기: 실적이 받은 보고서(cache)는 다시 받지 않는다 · 금융회사 표시
{
  const urls = []
  const fakeFetch = async (url) => { urls.push(url); const u = new URL(url); const y = Number(u.searchParams.get('bsns_year'))
    const body = u.pathname.endsWith('alotMatter.json') ? { status: '000', list: [{ se: '주당 현금배당금(원)', stock_knd: '보통주', thstrm: '100', frmtrm: '100', lwfr: '100' }] }
      : y >= 2019 ? { status: '000', list: fyRep(base(1)) } : { status: '013' }
    return { ok: true, json: async () => body } }
  const cache = new Map([['2025:FY:CFS', { status: '000', list: fyRep(base(1)) }]])
  const r = await dartFundCompany('K', '00126380', '2026-12-07', { fetchImpl: fakeFetch, wait: 0, E: null, closes, fin: true, cache })
  assert.equal(r.F.success, true); assert.equal(r.F.fin, true)
  assert.ok(!urls.some(u => /fnlttSinglAcntAll.*bsns_year=2025&reprt_code=11011/.test(u)), '실적이 받은 2025 사업보고서는 다시 받지 않는다')
  assert.ok(urls.some(u => /bsns_year=2023&reprt_code=11011/.test(u)) && urls.some(u => /bsns_year=2017&reprt_code=11011/.test(u)), '두 해 걸러 받다가 없으면 멈춘다')
  assert.equal(urls.filter(u => /alotMatter/.test(u)).length, 4, '배당 공시 네 번(세 해씩)')
}
// 국고채 10년 CSV · 월봉
assert.deepEqual(lastFredValue('observation_date,IRLTLT01KRM156N\n2026-09-01,4.454\n2026-10-01,4.210\n2026-11-01,\n'), { date: '2026-10-01', value: 4.21 })
assert.equal(lastFredValue('<html>'), null)
assert.deepEqual(monthCloses('<item data="20251230|1|2|1|120000|5" />\n<item data="20260130|1|2|1|130000|5" />', Date.UTC(2026, 11, 7)), [{ m: '2025-12', c: 120000 }, { m: '2026-01', c: 130000 }])

// ── 화면·워크플로 ──
const mnv = read('pages/minervini.js')
assert.match(mnv, /SCR_KR_EARN_URLS = SCR_URLS\.map\(u=>u\.replace\('screener\.json','screener-kr-earn\.json'\)\)/, '실적 파일도 GitHub raw 먼저')
assert.match(mnv, /kr \? trdLoadKrEarn\(\)\.then/, '국내 상세는 실적 파일을 읽는다')
assert.match(mnv, /\['rs','상대강도'\],\['eps','EPS 성장'\],\['from52','52주 고점 대비'\],\['mcap','시가총액'\]\]\n/, '국내 표에도 EPS 성장 칸')
const wf = read('.github/workflows/screener-kr.yml')
assert.match(wf, /DART_API_KEY: \$\{\{ secrets\.DART_API_KEY \}\}/, '인증키는 저장소 비밀값')
assert.match(wf, /git add data\/screener-kr\.json data\/screener-kr-earn\.json/, '실적 파일도 커밋(다음 실행이 이어 쓴다)')
assert.ok(JSON.parse(read('vercel.json')).ignoreCommand.includes(':(exclude)data/screener-kr-earn.json'), '실적 파일만 바뀐 커밋은 배포하지 않는다')
const src = read('scripts/dart.mjs') + read('scripts/screener_kr_build.mjs')
assert.ok(!/console\.log\([^)]*(url|Url|crtfc)/.test(src), '주소(인증키)를 로그에 남기지 않는다')
console.log('test_dart: ok')
