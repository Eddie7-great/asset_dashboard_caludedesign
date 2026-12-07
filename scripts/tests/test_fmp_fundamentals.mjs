#!/usr/bin/env node
// 종목 찾기 상세의 재무·실적 — FMP(2026-12-02 사용자 결정 '재무·실적만 FMP')
//  - 무료 요금제는 한 번에 5줄까지(연간 5년·분기 5개) — limit 을 5 넘게 보내지 않는다
//  - 금액 단위는 '억 달러', 20년 배당은 지어내지 않는다(divYears null)
//  - 미국 개별주만, 키가 없으면 부르지 않는다, 응답에 키가 섞이지 않는다, 하루 한 번만 받는다(KV)
//  - 결과를 화면의 기존 판정 함수(trdQuality·trdPrice·trdGraham·trdEarnings)에 넣으면 회색이 아니다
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
const F = loadApiTs('_fmp')

// ── 고정 응답(2026-12-02 FMP 실측 모양, 숫자는 계산하기 쉽게 다듬음) ──
const B = 1e9
const incomeA = [
  { fiscalYear: '2026', date: '2026-01-25', revenue: 200 * B, operatingIncome: 120 * B, netIncome: 110 * B, epsDiluted: 4.0 },
  { fiscalYear: '2025', date: '2025-01-26', revenue: 130 * B, operatingIncome: 80 * B, netIncome: 72 * B, epsDiluted: 3.0 },
  { fiscalYear: '2024', date: '2024-01-28', revenue: 60 * B, operatingIncome: 32 * B, netIncome: 30 * B, epsDiluted: 1.2 },
  { fiscalYear: '2023', date: '2023-01-29', revenue: 25 * B, operatingIncome: 4 * B, netIncome: 4 * B, epsDiluted: 0.5 },
  { fiscalYear: '2022', date: '2022-01-30', revenue: 27 * B, operatingIncome: 10 * B, netIncome: 9.7 * B, epsDiluted: 0.4 },
]
const incomeQ = [
  { date: '2026-10-25', period: 'Q3', revenue: 115 * B, netIncome: 65 * B, epsDiluted: 1.5, weightedAverageShsOutDil: 24 * B },
  { date: '2026-07-26', period: 'Q2', revenue: 96 * B, netIncome: 59 * B, epsDiluted: 1.4, weightedAverageShsOutDil: 24.2 * B },
  { date: '2026-04-26', period: 'Q1', revenue: 80 * B, netIncome: 45 * B, epsDiluted: 1.1, weightedAverageShsOutDil: 24.3 * B },
  { date: '2026-01-25', period: 'Q4', revenue: 68 * B, netIncome: 43 * B, epsDiluted: 1.0, weightedAverageShsOutDil: 24.4 * B },
  { date: '2025-10-26', period: 'Q3', revenue: 57 * B, netIncome: 32 * B, epsDiluted: 0.75, weightedAverageShsOutDil: 24.5 * B },
]
const balanceA = [{ fiscalYear: '2026', totalStockholdersEquity: 156 * B, totalCurrentAssets: 125 * B, totalCurrentLiabilities: 32 * B, totalDebt: 11 * B, cashAndShortTermInvestments: 62 * B, cashAndCashEquivalents: 10 * B, longTermDebt: 7.5 * B }]
const cashflowA = incomeA.map((r, i) => ({ fiscalYear: r.fiscalYear, freeCashFlow: [96, 60, 27, 3.8, 8][i] * B }))
const cashflowQ = [30, 25, 22, 20].map(v => ({ freeCashFlow: v * B }))
const ratiosA = incomeA.map((r, i) => ({ fiscalYear: r.fiscalYear, netIncomePerShare: [4.9, 2.97, 1.2, 0.18, 0.39][i], bookValuePerShare: [6.5, 3.2, 1.74, 0.89, 1.07][i], operatingProfitMargin: [0.60, 0.62, 0.54, 0.16, 0.37][i], priceToEarningsRatio: [38, 40, 52, 106, 63][i] }))
const quote = [{ symbol: 'NVDA', price: 180 }]
const raw = { incomeA, incomeQ, balanceA, cashflowA, cashflowQ, ratiosA, quote }

// ── 재무 ──
const fu = J(F.fmpFundamentals(raw))
assert.equal(fu.success, true)
assert.equal(fu.source, 'FMP')
assert.deepEqual(fu.years.map(y => y.fy), ['2022', '2023', '2024', '2025', '2026'], '오래된 해가 먼저(화면이 slice(-5)·slice(-3) 으로 최근을 읽는다)')
near(fu.years[4].roe, 4.9 / 6.5 * 100, 'ROE = 주당순이익 ÷ 주당순자산')
near(fu.years[4].opMargin, 60, '영업이익률 %')
near(fu.years[4].fcf, 960, 'FCF 는 억 달러')
near(fu.eps, 1.5 + 1.4 + 1.1 + 1.0, 'EPS 는 최근 4분기 합')
near(fu.fcfTtm, 970, 'FCF TTM 억 달러')
near(fu.marketCap, 180 * 24 * B / 1e8, '시가총액 = 가격 × 최근 분기 주식 수, 억 달러')
near(fu.netDebt, (11 - 62) * 10, '순부채 = 총부채 − 현금·단기투자 (음수면 순현금)')
near(fu.peMed5y, 52, 'PER 5년 중앙')
near(fu.currentRatio, 125 / 32, '유동비율')
near(fu.ltDebt, 75, '장기부채 억 달러')
near(fu.workingCapital, 930, '운전자본 억 달러')
near(fu.bvps, 156 / 24, '주당순자산')
assert.equal(fu.divYears, null, '20년 배당 이력은 무료 요금제로 받을 수 없으니 지어내지 않는다')
assert.equal(J(F.fmpFundamentals({ ...raw, incomeA: incomeA.slice(0, 2) })).success, false, '연간 3년 미만이면 실패')
assert.equal(J(F.fmpFundamentals({ ...raw, cashflowQ: cashflowQ.slice(0, 3) })).fcfTtm, null, '4분기가 모자라면 TTM 을 만들지 않는다')

// ── 실적 ──
const ea = J(F.fmpEarnings(raw))
assert.equal(ea.success, true)
assert.equal(ea.quarters.length, 5)
near(ea.quarters[0].epsGrowth, (1.5 / 0.75 - 1) * 100, '같은 분기 전년(4분기 전) 대비 EPS')
near(ea.quarters[0].revGrowth, (115 / 57 - 1) * 100, '같은 분기 전년 대비 매출')
assert.ok(ea.quarters.slice(1).every(q => q.epsGrowth === null), '분기 5개로는 증가율이 하나만 나온다 — 나머지는 지어내지 않는다')
near(ea.annual.eps3y, (Math.pow(4.0 / 0.5, 1 / 3) - 1) * 100, '3년 연평균 EPS')
near(ea.annual.rev3y, (Math.pow(200 / 25, 1 / 3) - 1) * 100, '3년 연평균 매출')
const lossYear = J(F.fmpEarnings({ ...raw, incomeQ: incomeQ.map((q, i) => i === 4 ? { ...q, epsDiluted: -0.2 } : q) }))
assert.equal(lossYear.quarters[0].epsGrowth, null, '전년 같은 분기가 적자면 증가율을 내지 않는다')

// ── 화면의 기존 판정에 넣으면 회색이 아니다 ──
const page = readSource('pages/minervini.js')
assert.match(page, /type=fundamentals/)
assert.match(page, /type=earnings/)
const pick = name => { const i = page.indexOf(`function ${name}(`); assert.ok(i >= 0, name); let d = 0, j = page.indexOf('{', i); for (let k = j; k < page.length; k += 1) { if (page[k] === '{') d += 1; else if (page[k] === '}') { d -= 1; if (!d) return page.slice(i, k + 1) } } }
const constLine = name => page.split('\n').find(l => l.startsWith(`const ${name} =`))
const ctx = vm.createContext({ Number, Math, String, Object, Array })
vm.runInContext(['TRD_EPS_MIN', 'TRD_Q', 'TRD_PE_BAND', 'GRH', 'TRD_FIN_TEXT'].map(constLine).join('\n') + '\n' + ['trdAccel3', 'trdEarnings', 'trdQuality', 'trdLive', 'trdRate', 'trdPrice', 'trdGraham'].map(pick).join('\n')
  + '\nthis.T={trdEarnings,trdQuality,trdPrice,trdGraham};', ctx)
const T = ctx.T
const q = T.trdQuality(fu)
assert.notEqual(q.light, 'n', '버핏 조건이 판정된다')
assert.ok(q.checks.every(c => c.pass !== null), '네 조건 모두 값이 있다')
const p = T.trdPrice(fu, { t10: 4.5 }, 180)
assert.notEqual(p.light, 'n')
assert.ok(p.checks.every(c => c.pass !== null), 'PER·주주 이익 수익률 모두 값이 있다')
const g = T.trdGraham(fu, 180)
assert.notEqual(g.light, 'n', '그레이엄은 5년치로 판정')
assert.match(g.text, /자료 5년/, '10년이 안 되면 몇 년치인지 적는다')
assert.equal(g.checks.find(c => /배당/.test(c.label)).pass, null, '20년 배당은 판정 보류')
const e = T.trdEarnings(ea)
assert.notEqual(e.light, 'n', '실적이 판정된다')
assert.equal(e.light, 'g', 'EPS +100% · 매출 +100% · 3년 연 +100%')
assert.equal(e.code33, false, '분기 5개로는 Code 33 을 판정하지 않는다')
assert.equal(e.accel, null, '가속 여부도 판정하지 않는다')
assert.match(page, /출처 FMP/, '실적 말풍선의 출처')
assert.doesNotMatch(page, /stockanalysis/i, '예전 출처 이름이 남지 않는다')

// ── 받기: limit 5 이하, 키 없음, 요금제 밖, 캐시, 키 노출 없음 ──
const priceSrc = fs.readFileSync(new URL('../../api/price.ts', import.meta.url), 'utf8')
const fmpSrc = fs.readFileSync(new URL('../../api/_fmp.ts', import.meta.url), 'utf8')
assert.doesNotMatch(fmpSrc, /apikey=[A-Za-z0-9]{8,}/, '키를 코드에 적지 않는다')
assert.match(fmpSrc, /process\.env\.FMP_API_KEY/)
assert.equal(F.FMP_LIMIT, 5)

const KEY = 'test-secret-key-123'
const makeEnv = () => {
  const kv = new Map(), calls = []
  const fetchImpl = async (url, init) => {
    const u = String(url)
    if (u.startsWith('https://kv.test')) {
      const cmd = JSON.parse(init.body)
      if (cmd[0] === 'GET') return { ok: true, json: async () => ({ result: kv.get(cmd[1]) ?? null }) }
      if (cmd[0] === 'SET') { kv.set(cmd[1], cmd[2]); kv.set('ttl:' + cmd[1], cmd[4]); return { ok: true, json: async () => ({ result: 'OK' }) } }
    }
    if (u.startsWith('https://query1.finance.yahoo.com/')) return { ok: false, status: 404, json: async () => ({}) }   // 긴 이력(api/_sec.ts)은 test_sec_history.mjs 가 본다
    const x = new URL(u)
    assert.equal(x.origin + x.pathname.replace(/\/[^/]+$/, ''), F.FMP_BASE)
    assert.ok(Number(x.searchParams.get('limit') || 1) <= 5, '무료 요금제: limit 5 이하')
    calls.push(x.pathname.split('/').pop() + ':' + (x.searchParams.get('period') || '') + ':' + x.searchParams.get('symbol'))
    const sym = x.searchParams.get('symbol')
    if (sym === 'SCHD') return { ok: true, json: async () => ({ 'Error Message': 'Premium Query Parameter' }) }
    const map = { 'income-statement:annual': incomeA, 'income-statement:quarter': incomeQ, 'balance-sheet-statement:annual': balanceA, 'cash-flow-statement:annual': cashflowA, 'cash-flow-statement:quarter': cashflowQ, 'ratios:annual': ratiosA, 'quote-short:': quote }
    return { ok: true, json: async () => map[x.pathname.split('/').pop() + ':' + (x.searchParams.get('period') || '')] }
  }
  return { kv, calls, fetchImpl }
}
const loadPrice = fetchImpl => {
  const out = ts.transpileModule(priceSrc, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, process, console: { log() {}, warn() {}, error() {} }, Buffer, AbortController, URL, setTimeout, clearTimeout, fetch: fetchImpl,
    require(id) { if (id === './_auth.js') return authHelper; if (id === './_fmp' || id === './_sec' || id === './_nasdaq') return loadApiTs(id.slice(2), { fetch: fetchImpl }); return require(id) } }))
  return mod.exports.default
}
const recorder = () => ({ statusCode: 200, headers: {}, body: undefined, setHeader(k, v) { this.headers[k.toLowerCase()] = v }, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } })
const saved = { ...process.env }
process.env.SESSION_SECRET = 'test-session-secret-0123456789abcdef'
process.env.DASHBOARD_PASSWORD = 'pw'
process.env.INTERNAL_API_TOKEN = 'internal-test-token-0123456789'
process.env.KV_REST_API_URL = 'https://kv.test'
process.env.KV_REST_API_TOKEN = 'kv-token'
delete process.env.SEC_USER_AGENT
const authHeaders = { authorization: 'Bearer ' + process.env.INTERNAL_API_TOKEN }
const call = async (handler, query) => { const res = recorder(); await handler({ method: 'GET', query, headers: authHeaders, cookies: {} }, res); return res }

// 키 없음 → FMP 를 부르지 않고 실패, 캐시도 남기지 않는다
delete process.env.FMP_API_KEY
{
  const env = makeEnv(), h = loadPrice(env.fetchImpl)
  const r = await call(h, { type: 'fundamentals', tkr: 'NVDA' })
  assert.equal(r.statusCode, 200)
  if (r.body && r.body.error === 'unauthorized') throw new Error('auth fixture failed')
  assert.deepEqual(J(r.body), { success: false, error: 'fmp_not_configured' })
  assert.equal(env.calls.length, 0, '키가 없으면 FMP 를 부르지 않는다')
  assert.ok(![...env.kv.keys()].some(k => k.startsWith('fmp:')), '키가 없을 때는 캐시하지 않는다(키를 넣으면 바로 동작)')
}
process.env.FMP_API_KEY = KEY
{
  const env = makeEnv(), h = loadPrice(env.fetchImpl)
  // 한국 종목 → 부르지 않는다
  const kr = await call(h, { type: 'fundamentals', tkr: '005930' })
  assert.deepEqual(J(kr.body), { success: false, error: 'us_stock_only' })
  assert.equal(env.calls.length, 0)
  // 미국 종목 → 재무·실적이 한 벌로 받아지고, 두 번째 요청은 캐시
  const [rf, re] = await Promise.all([call(h, { type: 'fundamentals', tkr: 'nvda' }), call(h, { type: 'earnings', tkr: 'NVDA' })])
  assert.equal(rf.body.success, true); assert.equal(re.body.success, true)
  assert.equal(env.calls.length, 7, '두 요청이 동시에 와도 FMP 는 7번(한 벌)만')
  assert.ok(!JSON.stringify(rf.body).includes(KEY) && !JSON.stringify(re.body).includes(KEY), '응답에 키가 없다')
  assert.equal(env.kv.get('ttl:fmp:v1:NVDA'), F.FMP_TTL_OK)
  await call(h, { type: 'fundamentals', tkr: 'NVDA' })
  assert.equal(env.calls.length, 7, '하루 안에는 다시 부르지 않는다')
  // 요금제 밖 종목 → 실패, 짧게 캐시
  const rs = await call(h, { type: 'earnings', tkr: 'SCHD' })
  assert.equal(rs.body.success, false)
  assert.equal(rs.body.error, 'fmp_denied')
  assert.ok(!JSON.stringify(rs.body).includes(KEY))
  assert.equal(env.kv.get('ttl:fmp:v1:SCHD'), F.FMP_TTL_FAIL)
}
// 네트워크 오류 문구에 주소(키)가 섞이지 않는다
await assert.rejects(F.fmpGet('ratios', { symbol: 'X' }, async u => { throw new Error('connect failed ' + u) }), e => e.message === 'fmp_fetch_failed')
for (const k of ['FMP_API_KEY', 'SEC_USER_AGENT', 'SESSION_SECRET', 'DASHBOARD_PASSWORD', 'INTERNAL_API_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) { if (k in saved) process.env[k] = saved[k]; else delete process.env[k] }

console.log('test_fmp_fundamentals: ok')
