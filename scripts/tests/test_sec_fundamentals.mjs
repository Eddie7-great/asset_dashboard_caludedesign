#!/usr/bin/env node
// 가치투자 재무를 SEC 공시로 직접 계산(2026-12-04 사용자 결정 '무료 SEC 공시로 직접 계산' — FMP 무료 요금제가 대부분 종목을 402 로 막는다)
//  - 화면(pages/minervini.js trdQuality·trdPrice·trdGraham·trdLive)이 읽는 모양 그대로, 금액 억 달러, 해는 오래된 것이 먼저
//  - 현금흐름표 TTM = 최근 연간 + 올해 누계 − 작년 같은 누계(10-Q 는 연초부터 누계)
//  - 부채·현금 이름이 없으면 null — 0 으로 지어내지 않는다
//  - SEC 로 되면 SEC 가 먼저(목록·상세가 같은 출처), 안 되면 FMP
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'
import { loadApiTs } from './_api_ts.mjs'

const S = loadApiTs('_sec')
const J = x => JSON.parse(JSON.stringify(x))
const near = (a, b, msg, eps = 1e-6) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < eps, `${msg}: ${a} ≠ ${b}`)
const M = 1e6

// 가상의 회사(달력 회계연도, 2021~2025 연간 + 2026년 3분기까지)
const dur = (start, end, val, filed, form = '10-K', fp = 'FY') => ({ start, end, val, filed, form, fp, fy: Number(end.slice(0, 4)) })
const at = (end, val, filed, form = '10-K') => ({ end, val, filed, form, fp: 'FY', fy: Number(end.slice(0, 4)) })
const YEARS = [2021, 2022, 2023, 2024, 2025]
const filedOf = y => `${y + 1}-02-10`
const annual = (vals) => YEARS.map((y, i) => dur(`${y}-01-01`, `${y}-12-31`, vals[i], filedOf(y)))
const q10 = (start, end, val, filed = '2026-10-30') => dur(start, end, val, filed, '10-Q', 'Q3')
const usd = (list) => ({ units: { USD: list } })

function makeFacts(over = {}) {
  const g = {
    EarningsPerShareDiluted: { units: { 'USD/shares': [
      ...annual([1, 2, 3, 4, 5]),
      q10('2025-01-01', '2025-03-31', 1.2, '2025-04-30'), q10('2025-04-01', '2025-06-30', 1.2, '2025-07-30'), q10('2025-07-01', '2025-09-30', 1.2, '2025-10-30'),
      q10('2025-01-01', '2025-09-30', 3.6, '2025-10-30'),
      q10('2026-01-01', '2026-03-31', 1.5, '2026-04-30'), q10('2026-04-01', '2026-06-30', 1.5, '2026-07-30'), q10('2026-07-01', '2026-09-30', 1.5),
    ] } },
    Revenues: usd(annual([100, 200, 300, 400, 500].map(v => v * M))),
    OperatingIncomeLoss: usd(annual([20, 40, 60, 80, 100].map(v => v * M))),
    NetIncomeLoss: usd(annual([10, 40, 60, 100, 150].map(v => v * M))),
    StockholdersEquity: usd([...YEARS.map((y, i) => at(`${y}-12-31`, (i + 1) * 100 * M, filedOf(y))), at('2026-09-30', 600 * M, '2026-10-30', '10-Q')]),
    AssetsCurrent: usd([at('2026-09-30', 400 * M, '2026-10-30', '10-Q')]),
    LiabilitiesCurrent: usd([at('2026-09-30', 200 * M, '2026-10-30', '10-Q')]),
    LongTermDebtNoncurrent: usd([at('2026-09-30', 300 * M, '2026-10-30', '10-Q')]),
    LongTermDebtCurrent: usd([at('2026-09-30', 50 * M, '2026-10-30', '10-Q')]),
    CommercialPaper: usd([at('2026-09-30', 20 * M, '2026-10-30', '10-Q')]),
    CashAndCashEquivalentsAtCarryingValue: usd([at('2026-09-30', 100 * M, '2026-10-30', '10-Q')]),
    ShortTermInvestments: usd([at('2026-09-30', 30 * M, '2026-10-30', '10-Q')]),
    NetCashProvidedByUsedInOperatingActivities: usd([...annual([30, 60, 90, 120, 200].map(v => v * M)),
      q10('2025-01-01', '2025-09-30', 140 * M, '2025-10-30'), q10('2026-01-01', '2026-09-30', 180 * M)]),
    PaymentsToAcquirePropertyPlantAndEquipment: usd([...annual([10, 20, 30, 40, 50].map(v => v * M)),
      q10('2025-01-01', '2025-09-30', 30 * M, '2025-10-30'), q10('2026-01-01', '2026-09-30', 40 * M)]),
    WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [
      q10('2026-01-01', '2026-09-30', 99 * M), q10('2026-07-01', '2026-09-30', 100 * M),
      dur('2023-01-01', '2023-12-31', 50 * M, '2024-02-10'),
    ] } },
    ...over,
  }
  for (const k of Object.keys(g)) if (g[k] == null) delete g[k]
  return { facts: { 'us-gaap': g } }
}
const closes = [['2021-12', 20], ['2022-12', 30], ['2023-12', 60], ['2024-12', 100], ['2025-12', 150], ['2026-10', 170], ['2026-11', 177]].map(([m, c]) => ({ m, c }))
const yahoo = { divDates: [], splits: [], firstYear: 2000, windowFrom: 1995, closes }
const TODAY = '2026-12-04'

// ── 한 시점 값·TTM ──
{
  const inst = S.secInstants([at('2025-12-31', 1, '2026-02-01'), at('2025-12-31', 2, '2026-03-01'), { start: '2025-01-01', end: '2025-12-31', val: 9, filed: '2026-02-01', form: '10-K' }, { end: '2024-12-31', val: 5, filed: '2025-02-01', form: '8-K' }])
  assert.deepEqual(J(inst), [{ end: '2025-12-31', val: 2, filed: '2026-03-01' }], '같은 날짜는 늦게 낸 값, 기간 값·8-K 는 뺀다')
  const ocf = S.secPeriods(makeFacts().facts['us-gaap'].NetCashProvidedByUsedInOperatingActivities.units.USD)
  near(S.secTtm(ocf).val, 240 * M, 'TTM = 연간 200 + 올해 누계 180 − 작년 누계 140')
  assert.equal(S.secTtm(ocf).end, '2026-09-30')
  near(S.secTtm(ocf.filter(p => p.start !== '2025-01-01' || p.end === '2025-12-31')).val, 200 * M, '작년 같은 누계가 없으면 연간 그대로(섞지 않는다)')
  assert.equal(S.closeAtEnd(closes, '2025-12-31'), 150)
  assert.equal(S.closeAtEnd([{ m: '2022-12', c: 7 }], '2023-01-01'), 7, '1월 첫 주에 끝난 해는 전달 종가')
}

// ── 한 벌 계산 ──
const F = J(S.secFundamentals(makeFacts(), yahoo, TODAY))
{
  assert.equal(F.success, true)
  assert.equal(F.source, 'SEC')
  assert.equal(F.asOf, '2026-09-30', '최근 대차대조표 날짜')
  assert.equal(F.price, 177, '가격은 Yahoo 최근 월봉 종가(목록은 그날 종가로 다시 잰다)')
  near(F.eps, 5.9, 'EPS TTM = 2026 1~3분기 1.5×3 + 2025 4분기(연간 5 − 9개월 3.6)')
  near(F.bvps, 6, '주당순자산 = 자기자본 600 ÷ 최근 분기 희석 주식 수 100(9개월 누계 99 보다 짧은 기간)')
  near(F.marketCap, 177, '시가총액 = 177 × 1억 주 = 177억 달러')
  near(F.fcfTtm, 1.8, 'FCF TTM = (240 − 60)백만 = 1.8억 달러')
  near(F.netDebt, 2.4, '순부채 = (장기 300 + 1년 안 50 + 기업어음 20) − (현금 100 + 단기투자 30) = 240백만')
  near(F.currentRatio, 2, '유동비율')
  near(F.ltDebt, 3, '장기부채(1년 넘는 몫)')
  near(F.workingCapital, 2, '운전자본')
  near(F.peMed5y, 20, '5년 중앙 PER = 해마다 연말 종가 ÷ EPS (20·15·20·25·30)')
  assert.equal(F.divYears, null, '배당 연수는 withLongHistory 가 얹는다')
  assert.deepEqual(F.years.map(y => y.fy), ['2021', '2022', '2023', '2024', '2025'], '오래된 해가 먼저')
  near(F.years[4].roe, 30, 'ROE = 순이익 150 ÷ 그해 말 자기자본 500')
  near(F.years[0].opMargin, 20, '영업이익률 = 영업이익 ÷ 매출')
  near(F.years[4].fcf, 1.5, '그해 FCF = 영업현금흐름 200 − 설비투자 50')
}

// ── 없는 것은 지어내지 않는다 ──
{
  const noDebt = J(S.secFundamentals(makeFacts({ LongTermDebtNoncurrent: null, LongTermDebtCurrent: null }), yahoo, TODAY))
  assert.equal(noDebt.ltDebt, null, '장기부채 이름이 없으면 모른다')
  assert.equal(noDebt.netDebt, null, '부채를 모르면 순부채도 모른다(0 으로 두지 않는다)')
  const noCapex = J(S.secFundamentals(makeFacts({ PaymentsToAcquirePropertyPlantAndEquipment: null }), yahoo, TODAY))
  assert.equal(noCapex.fcfTtm, null, '설비투자를 모르면 FCF 도 모른다')
  assert.equal(noCapex.years[4].fcf, null)
  const noCur = J(S.secFundamentals(makeFacts({ AssetsCurrent: null }), yahoo, TODAY))
  assert.equal(noCur.currentRatio, null, '은행처럼 유동자산을 안 나누는 회사')
  assert.equal(noCur.workingCapital, null)
  const noShares = J(S.secFundamentals(makeFacts({ WeightedAverageNumberOfDilutedSharesOutstanding: null }), yahoo, TODAY))
  assert.equal(noShares.bvps, null)
  assert.equal(noShares.marketCap, null)
  assert.equal(J(S.secFundamentals(makeFacts(), { ...yahoo, closes: [] }, TODAY)).peMed5y, null, '월봉 종가가 없으면 PER 중앙값 없음')
  assert.equal(S.secFundamentals(makeFacts(), yahoo, '2027-06-30').error, 'sec_stale', '대차대조표가 200일 넘게 멈춘 회사')
  assert.equal(S.secFundamentals(makeFacts({ StockholdersEquity: null }), yahoo, TODAY).error, 'sec_no_statements')
  assert.equal(S.secFundamentals(makeFacts(), null, TODAY).error, 'yahoo_splits_unavailable', '분할을 못 맞추면 쓰지 않는다')
  assert.equal(S.secFundamentals(null, yahoo, TODAY).error, 'sec_fetch_failed')
}

// ── SEC 가 먼저, 안 되면 FMP ──
{
  const fmpFund = { success: true, source: 'FMP', price: 1, years: [] }
  const hist = { earnings: { success: false }, years: null, divYears: 12, divFrom: 2014, divCapped: false, fund: F }
  const out = J(S.withLongHistory(fmpFund, hist))
  assert.equal(out.source, 'SEC', 'SEC 계산이 있으면 FMP 보다 먼저(목록·상세가 같은 출처)')
  assert.equal(out.divYears, 12, '배당 연속 연수를 얹는다')
  assert.equal(J(S.withLongHistory({ success: false, error: 'fmp_http_402' }, hist)).source, 'SEC', 'FMP 가 막혀도 SEC 로')
  assert.equal(J(S.withLongHistory(fmpFund, { ...hist, fund: { success: false, error: 'sec_no_cik' } })).source, 'FMP', 'SEC 가 못 하면 FMP')
  const built = S.buildLongHistory(makeFacts(), null, yahoo, TODAY)
  assert.equal(built.fund.success, true, '긴 이력 한 벌에 재무도 담는다(같은 공시 한 번)')
  assert.equal(S.buildLongHistory(null, 'sec_no_cik', yahoo, TODAY).fund.error, 'sec_no_cik')
  assert.match(S.SEC_CACHE_PREFIX, /^sec:v2:/, '재무를 담은 뒤로 캐시 이름을 바꿨다(옛 캐시는 재무가 없다)')
}

// ── 화면 판정에 넣으면 ──
{
  const page = readSource('pages/minervini.js')
  const pick = name => { const i = page.indexOf(`function ${name}(`); assert.ok(i >= 0, name); let d = 0, j = page.indexOf('{', i); for (let k = j; k < page.length; k += 1) { if (page[k] === '{') d += 1; else if (page[k] === '}') { d -= 1; if (!d) return page.slice(i, k + 1) } } }
  const constLine = name => page.split('\n').find(l => l.startsWith(`const ${name} =`))
  const ctx = vm.createContext({ Number, Math, String, Object, Array, Infinity })
  vm.runInContext(['TRD_Q', 'TRD_PE_BAND', 'GRH', 'TRD_FIN_TEXT'].map(constLine).join('\n') + '\n' + ['trdLive', 'trdRate', 'trdQuality', 'trdPrice', 'trdGraham'].map(pick).join('\n')
    + '\nthis.T={trdQuality,trdPrice,trdGraham};', ctx)
  const full = J(S.withLongHistory(null, { earnings: null, years: null, divYears: 25, divFrom: 2001, fund: F }))
  const q = ctx.T.trdQuality(full), p = ctx.T.trdPrice(full, { t10: 4.2 }, 177), g = ctx.T.trdGraham(full, 177)
  assert.notEqual(q.light, 'n', '버핏 체질 판정이 열린다')
  assert.notEqual(p.light, 'n', '가격 판정이 열린다')
  assert.notEqual(g.light, 'n', '그레이엄 판정이 열린다')
  assert.ok(p.checks[0].pass != null, '5년 중앙 PER 비교가 된다')
  assert.match(page, /SEC 공시\(안 되면 FMP\)/, '출처를 화면에 밝힌다')
}

// ── 받는 쪽: SEC 로 되면 FMP 를 부르지 않는다 ──
{
  const priceSrc = fs.readFileSync(new URL('../../api/price.ts', import.meta.url), 'utf8')
  assert.match(priceSrc, /secOk \? \{ fundamentals: null, earnings: null \} : await fmpBundle\(tkr\)/, 'SEC 로 되면 FMP 무료 한도를 쓰지 않는다')
  const batch = fs.readFileSync(new URL('../screener_build.mjs', import.meta.url), 'utf8')
  assert.match(batch, /SCREENER_FUND_PER_RUN/, '배치는 SEC 로 하루 여러 종목')
  assert.match(batch, /!secF && !fmpStop && fmpLeft > 0/, 'FMP 는 SEC 가 못 한 종목만')
}
console.log('test_sec_fundamentals: ok')
