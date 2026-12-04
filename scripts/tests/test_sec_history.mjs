#!/usr/bin/env node
// 종목 찾기 상세의 '긴 이력' — SEC 공시 + Yahoo 배당·분할(2026-12-02 사용자 결정 '무료: SEC 공시 + Yahoo 배당')
//  - 분기 실적: 10-Q 의 3개월 값 + 4분기는 '연간 − 9개월 누계'(derived) → 분기 증가율이 여러 개라 가속·Code 33 을 잰다
//  - 액면분할: 공시일 뒤 분할만 나눠 '오늘 주식 수 기준'으로 맞춘다 — 분할 이력을 못 받으면 EPS 를 쓰지 않는다
//  - 증가율은 같은 이름(태그)끼리만 — 매출 이름이 바뀐 해를 섞어 숫자를 만들지 않는다
//  - 그레이엄 10년 흑자(SEC 연간 EPS)·20년 배당(Yahoo 배당 이력 전체)
//  - 연락처(SEC_USER_AGENT)는 환경변수로만, 응답·오류·코드에 남지 않는다. 없으면 SEC 를 부르지 않고 캐시도 하지 않는다
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { readSource } from './_source.mjs'
import { loadApiTs } from './_api_ts.mjs'

const require = createRequire(import.meta.url)
const authHelper = require(fileURLToPath(new URL('../../api/_auth.js', import.meta.url)))
const J = x => JSON.parse(JSON.stringify(x))
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} ≠ ${b}`)
const S = loadApiTs('_sec')

// ── 가상의 회사(달력 회계연도) — 2:1 분할 2024-06-10, 매출 이름은 2023년 공시부터 바뀜 ──
// 숫자는 '오늘 주식 수 기준' EPS(econ). 분할 전에 낸 공시에는 2배로 적혀 있다.
const ECON = {
  2018: { eps: [0.35, 0.35, 0.35, 0.35], rev: [45, 45, 45, 45] },
  2019: { eps: [0.4, 0.4, 0.4, 0.4], rev: [50, 50, 50, 50] },
  2020: { eps: [0.45, 0.45, 0.45, 0.45], rev: [52, 52, 52, 52] },
  2021: { eps: [0.5, 0.5, 0.5, 0.5], rev: [55, 55, 55, 55] },
  2022: { eps: [0.6, 0.6, 0.6, 0.6], rev: [60, 60, 60, 60] },
  2023: { eps: [0.8, 0.8, 0.8, 0.8], rev: [80, 80, 80, 80] },
  2024: { eps: [1.0, 1.0, 1.0, 1.0], rev: [100, 100, 100, 100] },
  2025: { eps: [1.1, 1.1, 1.1, 1.2], rev: [110, 110, 110, 112], margin: [0.15, 0.15, 0.15, 0.20] },
  2026: { eps: [1.43, 1.54, 1.65], rev: [126.5, 132, 140], margin: [0.21, 0.22, 0.23] },
}
const SPLIT = '2024-06-10'
const M = 1e6
const QS = [['01-01', '03-31'], ['04-01', '06-30'], ['07-01', '09-30'], ['10-01', '12-31']]
const sum = a => a.reduce((x, y) => x + y, 0)
const margin = (y, k) => (ECON[y].margin ? ECON[y].margin[k] : 0.15)
const facts = { EarningsPerShareDiluted: [], SalesRevenueNet: [], RevenueFromContractWithCustomerExcludingAssessedTax: [], NetIncomeLoss: [] }
const put = (filed, fy, fp, form, start, end, eps, rev, ni) => {
  const base = { start, end, accn: `acc-${filed}`, fy, fp, form, filed }
  facts.EarningsPerShareDiluted.push({ ...base, val: Math.round(eps * (filed < SPLIT ? 2 : 1) * 1e4) / 1e4 })
  facts[filed < '2023-01-01' ? 'SalesRevenueNet' : 'RevenueFromContractWithCustomerExcludingAssessedTax'].push({ ...base, val: rev * M })
  facts.NetIncomeLoss.push({ ...base, val: ni * M })
}
const q = (y, k) => [ECON[y].eps[k], ECON[y].rev[k], ECON[y].rev[k] * margin(y, k)]
const ytd = (y, n) => [sum(ECON[y].eps.slice(0, n)), sum(ECON[y].rev.slice(0, n)), sum(ECON[y].rev.slice(0, n).map((r, k) => r * margin(y, k)))]
for (let Y = 2020; Y <= 2026; Y += 1) {
  for (let k = 0; k < 3; k += 1) {
    const filed = `${Y}-${['05', '08', '11'][k]}-05`, fp = `Q${k + 1}`
    for (const y of [Y, Y - 1]) put(filed, Y, fp, '10-Q', `${y}-${QS[k][0]}`, `${y}-${QS[k][1]}`, ...q(y, k))
    if (k > 0) for (const y of [Y, Y - 1]) put(filed, Y, fp, '10-Q', `${y}-01-01`, `${y}-${QS[k][1]}`, ...ytd(y, k + 1))
  }
  if (Y <= 2025) for (const y of [Y, Y - 1, Y - 2]) put(`${Y + 1}-02-20`, Y, 'FY', '10-K', `${y}-01-01`, `${y}-12-31`, ...ytd(y, 4))
}
// 실적 발표(8-K)에 붙은 값은 보지 않는다
facts.EarningsPerShareDiluted.push({ start: '2026-07-01', end: '2026-09-30', val: 99, accn: 'x', fy: 2026, fp: 'Q3', form: '8-K', filed: '2026-10-20' })
const wrap = f => ({ cik: 1234, entityName: 'Example Corp', facts: { 'us-gaap': Object.fromEntries(Object.entries(f).map(([t, list]) => [t, { units: { [t.startsWith('Earnings') ? 'USD/shares' : 'USD']: list } }])) } })
const companyFacts = wrap(facts)
const splits = [{ date: SPLIT, ratio: 2 }]

// ── 기간 고르기·분할 맞춤 ──
{
  near(S.splitFactor(splits, '2023-05-05'), 2, '분할 전에 낸 공시 → 2로 나눈다')
  near(S.splitFactor(splits, '2024-08-05'), 1, '분할 뒤에 낸 공시는 이미 고쳐져 있다')
  near(S.splitFactor([{ date: '2021-07-20', ratio: 4 }, { date: '2024-06-10', ratio: 10 }], '2020-02-20'), 40, '분할이 둘이면 곱한다')
  near(S.splitFactor([{ date: '2024-01-01', ratio: 0.1 }], '2023-02-20'), 0.1, '병합(1:10)은 EPS 를 키운다')
  const s = S.secSeries(companyFacts, splits)
  const eq = s.epsQ[0]
  assert.equal(eq[0].end, '2026-09-30', '최근 분기가 앞')
  near(eq[0].val, 1.65, '8-K 값(99)은 보지 않는다')
  const q4 = eq.find(p => p.end === '2025-12-31')
  assert.ok(q4 && q4.derived, '4분기는 연간 − 9개월 누계')
  assert.equal(q4.fp, 'Q4')
  assert.equal(q4.start, '2025-10-01')
  near(q4.val, 1.2, '4분기 EPS')
  const q22 = eq.find(p => p.end === '2022-03-31')
  near(q22.val, 0.6, '분할 전 공시(2배로 적힘)도 오늘 주식 수 기준으로')
  const raw = S.secSeries(companyFacts, [])
  near(raw.epsQ[0].find(p => p.end === '2022-03-31').val, 1.2, '분할을 안 맞추면 2배 — 그래서 분할 이력 없이는 EPS 를 쓰지 않는다')
  assert.equal(s.epsA[0][0].end, '2025-12-31')
  near(s.epsA[0].find(p => p.end === '2021-12-31').val, 2.0, '연간 EPS 도 분할 맞춤')
}

// ── 실적(trdEarnings 가 읽는 모양) ──
const lh = S.buildLongHistory(companyFacts, null, { divDates: [], splits, firstYear: 1990 }, '2026-12-02')
const ea = J(lh.earnings)
assert.equal(ea.success, true)
assert.equal(ea.source, 'SEC')
assert.equal(ea.quarters.length, S.SEC_MAX_QUARTERS)
assert.deepEqual(ea.quarters.slice(0, 5).map(x => x.date), ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30'])
assert.deepEqual(ea.quarters.slice(0, 5).map(x => x.derived), [false, false, false, true, false])
near(ea.quarters[0].epsGrowth, (1.65 / 1.1 - 1) * 100, '같은 분기 전년 대비 EPS')
near(ea.quarters[0].revGrowth, (140 / 110 - 1) * 100, '같은 분기 전년 대비 매출')
near(ea.quarters[0].margin, 23, '순이익률')
near(ea.quarters[3].epsGrowth, (1.2 / 1.0 - 1) * 100, '계산한 4분기끼리도 전년 대비')
near(ea.quarters[11].epsGrowth, (0.8 / 0.6 - 1) * 100, '2023년 4분기 — 2022년 4분기는 분할 전 9개월 누계로 계산')
assert.ok(ea.quarters.slice(0, 8).every(x => Number.isFinite(x.epsGrowth) && Number.isFinite(x.revGrowth)), '최근 8분기 모두 증가율이 있다(가속을 잴 수 있다)')
near(ea.annual.eps3y, (Math.pow(4.5 / 2.4, 1 / 3) - 1) * 100, '3년 연평균 EPS(분할 맞춤)')
near(ea.annual.rev3y, (Math.pow(442 / 240, 1 / 3) - 1) * 100, '3년 연평균 매출 — 매출 이름이 바뀌었어도 같은 이름끼리')

// 매출 이름이 바뀐 해 — 두 시점을 모두 가진 이름으로만 잰다
{
  const s = S.secSeries(companyFacts, splits)
  near(S.secQuarterRow(s, '2022-03-31').revGrowth, (60 / 55 - 1) * 100, '새 이름에는 전년 값이 없어 옛 이름(SalesRevenueNet)으로 잰다')
  const P = (end, val) => ({ start: '', end, val, filed: '2026-01-01', fy: null, fp: 'Q1', form: '10-Q' })
  const mixed = { epsQ: [[P('2025-03-31', 2), P('2024-03-31', 1)]], epsA: [[]], revQ: [[], [P('2025-03-31', 200)], [], [P('2024-03-31', 100)]], revA: [[]], niQ: [[]] }
  assert.equal(S.secQuarterRow(mixed, '2025-03-31').revGrowth, null, '올해는 새 이름·작년은 옛 이름뿐이면 증가율을 만들지 않는다')
  const loss = { ...mixed, epsQ: [[P('2025-03-31', 2), P('2024-03-31', -1)]] }
  assert.equal(S.secQuarterRow(loss, '2025-03-31').epsGrowth, null, '작년 같은 분기가 적자면 증가율 없음')
}

// 매출 이름을 바꾼 회사 — 겹치는 기간 값이 같으면 이어 붙여 3년 전과 맞댄다(알파벳), 다르면 잇지 않는다
{
  const A = (end, val) => ({ start: '', end, val, filed: '2026-02-01', fy: null, fp: 'FY', form: '10-K' })
  const oldTag = [A('2023-12-31', 300), A('2022-12-31', 280), A('2021-12-31', 250)]
  const newTag = [A('2025-12-31', 400), A('2024-12-31', 350), A('2023-12-31', 300)]
  const ch = S.chainAgreeing([newTag, oldTag])
  assert.deepEqual(J(ch[0].map(p => p.end)), ['2025-12-31', '2024-12-31', '2023-12-31', '2022-12-31', '2021-12-31'], '겹치는 해(2023) 값이 같으면 한 줄로 잇는다')
  const s = { epsQ: [[A('2025-12-31', 1)]], epsA: [[A('2025-12-31', 4)]], revQ: [[]], revA: ch, niQ: [[]] }
  near(S.secEarnings(s, '2026-03-01').annual.rev3y, (Math.pow(400 / 280, 1 / 3) - 1) * 100, '이어 붙인 매출로 3년 연평균(2025 ↔ 2022 — 새 이름만으로는 2022 가 없다)')
  const other = [A('2023-12-31', 320), A('2022-12-31', 280), A('2021-12-31', 250)]
  const no = S.chainAgreeing([newTag, other])
  assert.equal(no[0].length, 3, '겹치는 해 값이 다르면(정의가 다름) 잇지 않는다')
  assert.equal(S.secEarnings({ ...s, revA: no }, '2026-03-01').annual.rev3y, null, '그래서 3년 연평균은 비운다(회색)')
  assert.ok(S.REV_TAGS.includes('RevenuesNetOfInterestExpense'), '은행 매출(이자비용 뺀 순영업수익)도 읽는다')
}

// 회계연도 이름 — 1월 첫 주에 끝나면 전년(52·53주 회계연도), 1월 말은 그대로
assert.deepEqual([S.fyLabel('2023-01-01'), S.fyLabel('2021-01-03'), S.fyLabel('2023-12-31'), S.fyLabel('2025-01-26'), S.fyLabel('2026-01-31'), S.fyLabel('2025-09-27')], ['2022', '2020', '2023', '2025', '2026', '2025'])

// 해마다 EPS — 오래된 해가 먼저, 최대 10년
assert.deepEqual(J(lh.years.map(y => y.fy)), ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'])
near(lh.years[3].eps, 2.0, '2021년 EPS(분할 맞춤)')
assert.equal(lh.divYears, 0, '배당 기록이 없으면 확인된 0')
assert.equal(lh.divFrom, null)

// 그 이름으로 더는 공시하지 않는 회사(버크셔 — us-gaap EPS 가 2013년에 멈춤)는 쓰지 않는다
{
  const old = S.buildLongHistory(companyFacts, null, { divDates: [], splits, firstYear: 1990 }, '2027-06-01')
  assert.equal(old.earnings.success, false)
  assert.equal(old.earnings.error, 'sec_stale', '최근 분기(2026-09-30)가 200일 넘게 지났다')
  assert.equal(S.buildLongHistory(companyFacts, null, { divDates: [], splits, firstYear: 1990 }, '2027-03-01').earnings.success, true, '150일은 아직 다음 공시 전')
  assert.equal(S.buildLongHistory(companyFacts, null, { divDates: [], splits, firstYear: 1990 }, '2027-03-20').years.length, 8, '연간은 460일까지')
  assert.equal(S.buildLongHistory(companyFacts, null, { divDates: [], splits, firstYear: 1990 }, '2027-05-01').years, null, '연간도 460일이 넘으면 쓰지 않는다')
}

// 분할 이력(Yahoo)을 못 받으면 EPS 를 쓰지 않는다
{
  const x = S.buildLongHistory(companyFacts, null, null, '2026-12-02')
  assert.equal(x.earnings.success, false)
  assert.equal(x.earnings.error, 'yahoo_splits_unavailable')
  assert.equal(x.years, null)
  assert.equal(x.divYears, null)
  assert.equal(x.ok, false)
  const y = S.buildLongHistory(null, 'sec_no_cik', { divDates: ['2025-03-01'], splits: [], firstYear: 2000 }, '2026-12-02')
  assert.equal(y.earnings.error, 'sec_no_cik', 'SEC 에 회사로 없는 종목(ETF 등)')
  assert.equal(y.divYears, 1, '배당 연수는 SEC 와 상관없이 센다')
}

// ── 배당 연속 연수 ──
{
  const yrs = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `${a + i}-03-15`)
  assert.deepEqual(J(S.divStreak(yrs(2000, 2026), '2026-12-02')), { years: 27, from: 2000 })
  assert.deepEqual(J(S.divStreak(yrs(2000, 2025), '2026-12-02')), { years: 26, from: 2000 }, '올해 아직 안 줬으면 작년부터')
  assert.deepEqual(J(S.divStreak([...yrs(1990, 2009), ...yrs(2011, 2026)], '2026-12-02')), { years: 16, from: 2011 }, '한 해라도 끊기면 그 뒤부터')
  assert.deepEqual(J(S.divStreak(yrs(2000, 2024), '2026-12-02')), { years: 0, from: null }, '작년에도 안 줬으면 0(배당 중단)')
  assert.deepEqual(J(S.divStreak([], '2026-12-02')), { years: 0, from: null })
}
// Yahoo 응답 읽기 — 배당·분할, 값이 없는 응답은 실패
{
  const t = d => Date.parse(d + 'T13:30:00Z') / 1000
  const d = { chart: { result: [{ timestamp: [t('1962-01-02'), t('2026-11-03')], events: {
    dividends: { a: { amount: 0.5, date: t('2026-03-14') }, b: { amount: 0.48, date: t('1990-06-01') }, c: { amount: 0, date: t('1991-01-01') } },
    splits: { s: { date: t('2024-06-10'), numerator: 2, denominator: 1, splitRatio: '2:1' }, r: { date: t('2020-01-02'), numerator: 1, denominator: 10 }, z: { date: t('2019-01-02'), numerator: 1, denominator: 1 } } } }] } }
  const p = J(S.yahooLongParse(d))
  assert.deepEqual(p.divDates, ['1990-06-01', '2026-03-14'], '0원 배당은 버린다')
  assert.deepEqual(p.splits, [{ date: '2020-01-02', ratio: 0.1 }, { date: '2024-06-10', ratio: 2 }], '1:1 은 분할이 아니다')
  assert.equal(p.firstYear, 1962)
  assert.equal(S.yahooLongParse({ chart: { result: [{ timestamp: [] }] } }), null, '시세 기록이 없으면 실패(배당 0 으로 단정하지 않는다)')
  assert.equal(S.yahooLongParse({ chart: { error: { code: 'Not Found' } } }), null)
  const now = Date.parse('2026-12-02T00:00:00Z'), url = new URL(S.yahooLongUrl('BRK.B', now))
  assert.match(url.pathname, /\/chart\/BRK-B$/)
  assert.equal(url.searchParams.get('range'), null, 'range=max 는 오래된 종목에서 2004년 뒤 배당을 빠뜨린다(2026-12-02 실측) — 기간을 정해 받는다')
  assert.equal(url.searchParams.get('interval'), '1mo')
  near(Number(url.searchParams.get('period2')) - Number(url.searchParams.get('period1')), S.YAHOO_DIV_WINDOW_YEARS * 365.25 * 86400, '최근 31년', 1)
  assert.equal(url.searchParams.get('events'), 'div,splits')
}

// 받은 기간(31년) 내내 끊기지 않았으면 'N년 이상' — 1996년부터라고 적으면 1920년부터 준 회사를 틀리게 말한다
{
  const yrs = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `${a + i}-03-15`)
  const ko = S.buildLongHistory(null, 'x', { divDates: yrs(1996, 2026), splits: [], firstYear: 1995, windowFrom: 1995 }, '2026-12-02')
  assert.equal(ko.divYears, 31)
  assert.equal(ko.divCapped, true)
  const ipo = S.buildLongHistory(null, 'x', { divDates: yrs(2005, 2026), splits: [], firstYear: 2004, windowFrom: 1995 }, '2026-12-02')
  assert.equal(ipo.divCapped, false, '받은 기간 안에 상장한 회사는 정확한 연수')
  assert.equal(ipo.divFrom, 2005)
  const brk = S.buildLongHistory(null, 'x', { divDates: yrs(2010, 2026), splits: [], firstYear: 1995, windowFrom: 1995 }, '2026-12-02')
  assert.equal(brk.divCapped, false, '중간부터 준 회사도 정확한 연수')
}

// ── 재무(FMP) 위에 얹기 ──
{
  const fund = { success: true, source: 'FMP', price: 100, divYears: null, years: [2021, 2022, 2023, 2024, 2025].map(y => ({ fy: String(y), end: `${y}-12-28`, eps: 9, roe: 20, opMargin: 30, fcf: 5 })) }
  const hist = { ...lh, divYears: 27, divFrom: 2000 }
  const out = J(S.withLongHistory(fund, hist))
  assert.equal(out.divYears, 27)
  assert.equal(out.divFrom, 2000)
  assert.equal(out.epsSource, 'SEC')
  assert.deepEqual(out.years.map(y => y.fy), ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'], '끝 날짜로 해를 맞춘다(며칠 차이는 같은 해)')
  near(out.years[7].eps, 4.5, '겹치는 해의 EPS 는 SEC(분할 맞춤) 하나로')
  assert.equal(out.years[7].roe, 20, 'ROE·이익률·FCF 는 FMP 그대로')
  assert.equal(out.years[0].roe, null, 'FMP 에 없는 옛 해는 빈칸 — 지어내지 않는다')
  assert.deepEqual(J(S.withLongHistory({ success: false, error: 'fmp_not_configured' }, hist)), { success: false, error: 'fmp_not_configured' }, 'FMP 가 실패하면 그대로(가격·대차대조표가 없다)')
  const noYears = J(S.withLongHistory(fund, { ...hist, years: null }))
  assert.equal(noYears.years.length, 5, 'SEC 가 없으면 FMP 5년 그대로')
  assert.equal(noYears.divYears, 27, '배당 연수는 SEC 와 상관없이 얹는다')
  assert.equal(J(S.withLongHistory(fund, { ...hist, divYears: null })).divYears, null)
  const fmpE = { success: true, source: 'FMP', quarters: [{ epsGrowth: 10 }] }
  assert.equal(S.pickEarnings(ea, fmpE).source, 'SEC', 'SEC 분기가 있으면 SEC')
  assert.equal(S.pickEarnings({ success: false, error: 'sec_no_cik' }, fmpE).source, 'FMP', '없으면 FMP')
  assert.equal(S.pickEarnings({ success: true, source: 'SEC', quarters: [{ epsGrowth: null }] }, fmpE).source, 'FMP', 'SEC 에 증가율이 하나도 없으면 FMP')
}

// ── 화면의 기존 판정에 넣으면 ──
const page = readSource('pages/minervini.js')
const pick = name => { const i = page.indexOf(`function ${name}(`); assert.ok(i >= 0, name); let d = 0, j = page.indexOf('{', i); for (let k = j; k < page.length; k += 1) { if (page[k] === '{') d += 1; else if (page[k] === '}') { d -= 1; if (!d) return page.slice(i, k + 1) } } }
const constLine = name => page.split('\n').find(l => l.startsWith(`const ${name} =`))
const ctx = vm.createContext({ Number, Math, String, Object, Array })
vm.runInContext(['TRD_EPS_MIN', 'TRD_Q', 'TRD_PE_BAND', 'GRH'].map(constLine).join('\n') + '\n' + ['trdAccel3', 'trdEarnings', 'trdEarnSrcTip', 'trdLive', 'trdGraham'].map(pick).join('\n')
  + '\nthis.T={trdEarnings,trdEarnSrcTip,trdGraham};', ctx)
const T = ctx.T
{
  const e = T.trdEarnings(ea)
  assert.equal(e.code33, true, 'EPS 20→30→40→50%, 매출 12→15→20→27%, 이익률 20→21→22→23% — 3분기 연속 가속')
  assert.equal(e.accel, true)
  assert.equal(e.light, 'g')
  assert.equal(e.src, 'SEC')
  assert.match(T.trdEarnSrcTip(e), /SEC 공시/)
  assert.match(T.trdEarnSrcTip({ src: 'FMP' }), /FMP/)
  // 가운데 분기의 증가율이 비면 건너뛰어 맞대지 않는다
  const gap = J(ea); gap.quarters[1].epsGrowth = null
  const eg = T.trdEarnings(gap)
  assert.equal(eg.accel, null, '바로 앞 분기 증가율이 없으면 가속 판정 보류')
  assert.equal(eg.code33, false, '빈 분기를 건너뛴 4개로 Code 33 을 만들지 않는다')
  const slow = J(ea); slow.quarters[0].epsGrowth = 35
  assert.equal(T.trdEarnings(slow).accel, false, '느려지는 중')
}
{
  const fund = { success: true, price: 100, eps: 4.6, bvps: 20, currentRatio: 2.5, ltDebt: 10, workingCapital: 50, divYears: null, years: [2021, 2022, 2023, 2024, 2025].map(y => ({ fy: String(y), end: `${y}-12-31`, eps: 1, roe: 20, opMargin: 30, fcf: 5 })) }
  const tenYears = { ...lh, years: Array.from({ length: 10 }, (_, i) => ({ fy: String(2016 + i), end: `${2016 + i}-12-31`, eps: 1 + i * 0.2 })), divYears: 27, divFrom: 2000 }
  const g = T.trdGraham(J(S.withLongHistory(fund, tenYears)), 60)
  assert.doesNotMatch(g.text, /자료/, '10년이 채워지면 몇 년치라는 말을 붙이지 않는다')
  const div = g.checks.find(c => /배당/.test(c.label))
  assert.equal(div.pass, true, '27년 연속 ≥ 20년')
  assert.match(div.value, /27년 연속 \(2000년부터\)/)
  const capped = T.trdGraham(J(S.withLongHistory(fund, { ...tenYears, divYears: 31, divFrom: 1996, divCapped: true })), 60).checks.find(c => /배당/.test(c.label))
  assert.equal(capped.value, '31년 이상 연속', '받은 기간 내내 이어졌으면 시작 연도를 적지 않는다')
  const none = T.trdGraham(J(S.withLongHistory(fund, { ...tenYears, divYears: 0, divFrom: null })), 60).checks.find(c => /배당/.test(c.label))
  assert.equal(none.pass, false)
  assert.equal(none.value, '배당 없음')
  const loss = T.trdGraham(J(S.withLongHistory(fund, { ...tenYears, years: tenYears.years.map((y, i) => (i === 2 ? { ...y, eps: -0.1 } : y)) })), 60).checks.find(c => /적자/.test(c.label))
  assert.equal(loss.pass, false, '10년 중 한 해 적자')
}
assert.match(page, /SEC 공시/, '출처를 화면에 밝힌다')
assert.match(page, /Yahoo 배당 이력/)

// ── 받기: 연락처는 환경변수만, 하루 한 번, 실패 처리 ──
const secSrc = fs.readFileSync(new URL('../../api/_sec.ts', import.meta.url), 'utf8')
assert.match(secSrc, /process\.env\.SEC_USER_AGENT/)
assert.doesNotMatch(secSrc, /[\w.+-]+@[\w-]+\.[\w.]+/, '연락처(이메일)를 코드에 적지 않는다')
const priceSrc = fs.readFileSync(new URL('../../api/price.ts', import.meta.url), 'utf8')
assert.match(priceSrc, /pickEarnings\(hist\.earnings, bundle\.earnings\)/, '실적은 SEC 먼저, 안 되면 FMP')
assert.match(priceSrc, /withLongHistory\(bundle\.fundamentals, hist\)/, '재무는 SEC 계산이 먼저, 안 되면 FMP 위에 얹는다')

const UA = 'Tester tester-contact-xyz'
const yahooBody = { chart: { result: [{ timestamp: [Date.parse('1980-01-01') / 1000], events: {
  dividends: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [String(i), { amount: 0.1, date: Date.parse(`${1997 + i}-02-01`) / 1000 }])),
  splits: { s: { date: Date.parse(SPLIT + 'T13:30:00Z') / 1000, numerator: 2, denominator: 1 } } } }] } }
const makeEnv = () => {
  const kv = new Map(), calls = [], headers = []
  const fetchImpl = async (url, init = {}) => {
    const u = String(url)
    if (u.startsWith('https://kv.test')) {
      const cmd = JSON.parse(init.body)
      if (cmd[0] === 'GET') return { ok: true, json: async () => ({ result: kv.get(cmd[1]) ?? null }) }
      if (cmd[0] === 'SET') { kv.set(cmd[1], cmd[2]); kv.set('ttl:' + cmd[1], cmd[4]); return { ok: true, json: async () => ({ result: 'OK' }) } }
    }
    calls.push(u.replace(/\?.*/, ''))
    if (u.includes('sec.gov')) headers.push(init.headers && init.headers['User-Agent'])
    if (u === S.SEC_TICKERS_URL) return { ok: true, json: async () => ({ 0: { cik_str: 1234, ticker: 'EXMP', title: 'Example Corp' }, 1: { cik_str: 1067983, ticker: 'BRK-B', title: 'Berkshire' } }) }
    if (u === S.secFactsUrl(1234)) return { ok: true, json: async () => companyFacts }
    if (u.includes('/companyfacts/')) return { ok: false, status: 404, json: async () => ({}) }
    if (u.startsWith('https://query1.finance.yahoo.com/')) return { ok: true, json: async () => yahooBody }
    throw new Error('connect failed ' + u + ' ' + JSON.stringify(init.headers || {}))
  }
  return { kv, calls, headers, fetchImpl }
}
const loadPrice = fetchImpl => {
  const out = ts.transpileModule(priceSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, process, console: { log() {}, warn() {}, error() {} }, Buffer, AbortController, URL, setTimeout, clearTimeout, fetch: fetchImpl,
    require(id) { if (id === './_auth.js') return authHelper; if (id === './_fmp' || id === './_sec' || id === './_nasdaq') return loadApiTs(id.slice(2), { fetch: fetchImpl }); return require(id) } }))
  return mod.exports.default
}
const recorder = () => ({ statusCode: 200, headers: {}, body: undefined, setHeader(k, v) { this.headers[k.toLowerCase()] = v }, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } })
const ENV = ['FMP_API_KEY', 'SEC_USER_AGENT', 'SESSION_SECRET', 'DASHBOARD_PASSWORD', 'INTERNAL_API_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']
const saved = Object.fromEntries(ENV.map(k => [k, process.env[k]]))
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef'
process.env.DASHBOARD_PASSWORD = 'pw'
process.env.INTERNAL_API_TOKEN = 'internal-test-token-0123456789'
process.env.KV_REST_API_URL = 'https://kv.test'
process.env.KV_REST_API_TOKEN = 'kv-token'
delete process.env.FMP_API_KEY
const authHeaders = { authorization: 'Bearer ' + process.env.INTERNAL_API_TOKEN }
const call = async (handler, query) => { const res = recorder(); await handler({ method: 'GET', query, headers: authHeaders, cookies: {} }, res); return res }

// 연락처 없음 → SEC 를 부르지 않고 캐시도 하지 않는다(넣는 즉시 동작)
delete process.env.SEC_USER_AGENT
{
  const env = makeEnv(), h = loadPrice(env.fetchImpl)
  const r = await call(h, { type: 'earnings', tkr: 'EXMP' })
  assert.equal(r.body.success, false)
  assert.ok(!env.calls.some(u => u.includes('sec.gov')), '연락처가 없으면 SEC 를 부르지 않는다')
  assert.ok(![...env.kv.keys()].some(k => k.startsWith('sec:')), '연락처가 없을 때는 캐시하지 않는다')
}
process.env.SEC_USER_AGENT = UA
{
  const env = makeEnv(), h = loadPrice(env.fetchImpl)
  const [re, rf] = await Promise.all([call(h, { type: 'earnings', tkr: 'exmp' }), call(h, { type: 'fundamentals', tkr: 'EXMP' })])
  assert.equal(re.body.success, true)
  assert.equal(re.body.source, 'SEC', 'FMP 키가 없어도 실적은 SEC 로')
  assert.equal(re.body.quarters.length, S.SEC_MAX_QUARTERS)
  assert.deepEqual(J(rf.body), { success: false, error: 'fmp_not_configured' }, '재무는 FMP 가 있어야 얹는다')
  assert.equal(env.calls.filter(u => u.includes('sec.gov')).length, 2, '두 요청이 동시에 와도 SEC 는 한 벌(종목 목록 + 공시 숫자)')
  assert.equal(env.calls.filter(u => u.includes('yahoo')).length, 1, 'Yahoo 도 한 번')
  assert.ok(env.headers.every(x => x === UA), 'SEC 요청에는 환경변수의 연락처를 그대로')
  assert.ok(!JSON.stringify(re.body).includes(UA) && !JSON.stringify(rf.body).includes(UA), '응답에 연락처가 없다')
  assert.equal(env.kv.get('ttl:sec:v2:EXMP'), S.SEC_TTL_OK)
  assert.ok(!env.kv.get('sec:v2:EXMP').includes(UA), '캐시에도 연락처가 없다')
  const before = env.calls.length
  await call(h, { type: 'earnings', tkr: 'EXMP' })
  assert.equal(env.calls.length, before, '하루 안에는 다시 부르지 않는다')
  // SEC 에 회사로 없는 종목(ETF 등) → 실패, 짧게 캐시, 오류에 연락처 없음
  const rs = await call(h, { type: 'earnings', tkr: 'SCHD' })
  assert.equal(rs.body.success, false)
  assert.equal(rs.body.error, 'sec_no_cik')
  assert.equal(env.kv.get('ttl:sec:v2:SCHD'), S.SEC_TTL_FAIL)
}
// 네트워크 오류 문구에 주소·연락처가 섞이지 않는다
await assert.rejects(S.secFetchFacts('EXMP', UA, async (u, init) => { throw new Error('connect failed ' + u + ' ' + JSON.stringify(init.headers)) }), e => e.message === 'sec_fetch_failed')
await assert.rejects(S.secFetchFacts('EXMP', UA, async () => ({ ok: false, status: 403, json: async () => ({}) })), e => e.message === 'sec_http_403')
for (const k of ENV) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }

console.log('test_sec_history: ok')
