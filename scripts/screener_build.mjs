#!/usr/bin/env node
// 종목 찾기(투자 분석 > 종목 찾기, pages/minervini.js 의 cbRenderScreen) 목록 자료 — GitHub Actions 배치(.github/workflows/screener.yml)가 부른다.
//
// 무엇을 하나: S&P 500 + 나스닥 100 약 520종목의 마감 일봉으로 추세추종 판정을, 받아 둔 재무로 가치투자 판정을 내려
// data/screener.json 에 쓴다. 화면이 수백 종목을 직접 받으면 너무 느려 배치가 미리 계산한다(ETF 구성종목과 같은 방식).
//
// 판정은 새로 만들지 않는다 — 화면의 함수(pages/minervini.js 의 mnvAnalyze·mnvRisk·trdVerdict·trdQuality·trdPrice·trdGraham·valVerdict)를
// 그 파일에서 그대로 읽어 돌린다. 재무·실적은 화면과 같은 서버 모듈(api/_fmp.ts·api/_sec.ts)을 그대로 쓴다.
//
// 자료와 한도:
//  - 종목 목록·섹터: 위키백과 'List of S&P 500 companies'(GICS)·'List of NASDAQ-100 companies'(ICB). 못 받으면 직전 파일의 목록.
//  - 일봉: Yahoo 차트(2년, 화면의 일봉과 같은 범위) + ^GSPC. 장중 봉은 버린다.
//  - 상대강도 순위: 목록 안에서 같은 가중 식(mnvWeightedPerf — 최근 분기 40%·앞 세 분기 20%씩)으로 1~99점.
//  - 실적(추세추종 후보만): SEC 공시(api/_sec.ts longHistory). 실적은 판정을 '관망'으로 낮출 수만 있어 후보만 본다.
//  - 재무(가치투자): SEC 공시로 계산(api/_sec.ts secFundamentals, 2026-12-04 사용자 결정 — FMP 무료 요금제는 대부분 종목을 402 로 막는다).
//    하루 SCREENER_FUND_PER_RUN(기본 150)종목씩 돌아가며 받고, SEC 가 못 한 종목만 FMP(하루 SCREENER_FMP_PER_RUN 20종목까지).
//    서버 전용 KV `scrfund:v2:<TKR>` 에 SCREENER_FUND_TTL_DAYS(120)일 둔다. 받은 지 SCREENER_FUND_REFRESH_DAYS(7)일 지나면 다시 계산한다(새 분기 공시가 1주 안에 반영 — 평일 5번 × 150 > 512종목).
//    그래서 처음 나흘쯤은 가치투자 탭이 일부 종목만 판정한다(받은 종목 수는 파일의 fundCount).
//  - 시가총액: 재무가 있으면 그 값을 오늘 종가로 다시 잰 것(trdLive), 없으면 SEC 표지 주식 수 × 종가(대략값), 그마저 없으면 빈칸.
//
// 환경변수(리포 시크릿): KV_REST_API_URL·KV_REST_API_TOKEN(재무 보관·10년 국채금리), FMP_API_KEY(재무), SEC_USER_AGENT(실적·주식 수).
// 없으면 그 부분만 건너뛰고 나머지는 그대로 만든다(추세추종 탭은 일봉만으로도 열린다).
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = new URL('../', import.meta.url)
const require = createRequire(fileURLToPath(new URL('package.json', ROOT)))
export const OUT_PATH = fileURLToPath(new URL('data/screener.json', ROOT))
export const PAT_PATH = fileURLToPath(new URL('data/patterns.json', ROOT))
export const UNIVERSE_NAME = 'S&P 500 + 나스닥 100'
const UA_BOT = 'asset-dashboard-screener/1.0 (GitHub Actions; personal dashboard)'
const UA_BROWSER = 'Mozilla/5.0'
const DAY = 86400000
export const WIKI_SP500 = 'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies'
export const WIKI_NDX = 'https://en.wikipedia.org/wiki/List_of_NASDAQ-100_companies'
export const yahooChartUrl = (sym) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=2y`
export const secSharesFrameUrl = (frame) => `https://data.sec.gov/api/xbrl/frames/dei/EntityCommonStockSharesOutstanding/shares/${frame}.json`
export const FUND_PREFIX = 'scrfund:v2:'   // v2 = SEC 공시로 계산한 재무(2026-12-04)
const envNum = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? n : d }

// ── 화면 판정 함수 싣기 ──
// pages/minervini.js 는 선언(함수·상수)뿐이라 파일 통째로 싣는다. 그 파일이 쓰는 다른 파일의 함수 셋(chsSma·chsNum·cbEsc)만 원본에서 꺼낸다.
function fnSrc(src, name) {
  const s = src.indexOf(`function ${name}(`)
  if (s < 0) throw new Error(`${name} 을(를) 찾지 못함`)
  let d = 0
  for (let j = src.indexOf('{', src.indexOf(')', s)); j < src.length; j++) {
    if (src[j] === '{') d++
    else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1)
  }
  throw new Error(`${name} 끝을 찾지 못함`)
}
export function loadRules() {
  const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8')
  const chart = read('pages/chart-study.js'), data = read('core/data.js'), cobalt = read('cobalt.js')
  const ctx = vm.createContext({})
  vm.runInContext([fnSrc(chart, 'chsSma'), fnSrc(chart, 'chsAtr'), fnSrc(chart, 'chsNum'), fnSrc(data, 'escHtml'), fnSrc(cobalt, 'cbEsc')].join('\n'), ctx)
  vm.runInContext(read('pages/minervini.js'), ctx)
  return ctx
}

// 차트 연습 패턴 모드(2026-12-05 사용자 결정) — 차트 공부의 패턴 찾기 함수(chsPatterns·chsPatOutcome)를 그대로 꺼내 같은 일봉에 돌린다.
export function loadPatternRules() {
  const chart = fs.readFileSync(new URL('pages/chart-study.js', ROOT), 'utf8')
  const ctx = vm.createContext({})
  vm.runInContext(['chsPivots', 'chsPatCfg', 'chsPatterns', 'chsPatOutcome'].map(n => fnSrc(chart, n)).join('\n'), ctx)
  return ctx
}
const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10)
// 예시 목록 + 패턴마다 실제로 센 통계 — 화면은 이 파일의 숫자만 보여 준다(교과서 적중률을 지어내지 않는다).
// 예시 = {t:티커, k:패턴, d:문제 시점 날짜}. 모양(점·목선)은 화면이 같은 함수로 다시 찾는다(파일을 작게).
export function buildPatterns(P, barsOf) {
  const stats = {}, items = []
  for (const t of Object.keys(barsOf).sort()) {
    const bars = barsOf[t]
    for (const p of P.chsPatterns(bars)) {
      const o = P.chsPatOutcome(bars, p)
      if (!o) continue
      const s = stats[p.k] || (stats[p.k] = { n: 0, brk: 0, fail: 0, hit: 0 })
      s.n++; if (o.cls === 'brk') s.brk++; if (o.cls === 'fail') s.fail++; if (o.hitAt >= 0) s.hit++
      items.push({ t, k: p.k, d: ymd(bars[p.cut].t) })
    }
  }
  return { stats, items }
}

// api/ 의 TS 모듈(밑줄 파일·macro.ts)을 러너에서 그대로 부른다 — scripts/macro_fred_refresh.mjs 와 같은 방식
export function loadApi(name) {
  const src = fs.readFileSync(new URL(`api/${name}.ts`, ROOT), 'utf8')
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  const apiRequire = createRequire(fileURLToPath(new URL(`api/${name}.ts`, ROOT)))
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, require: apiRequire, process, console, Buffer, AbortController, URL, Intl, Date, setTimeout, clearTimeout, fetch: (...a) => globalThis.fetch(...a) }))
  return mod.exports
}

// ── 종목 목록 ──
// 앱의 섹터 키(core/bubble.js SECTOR_KO)로 — S&P 500 은 GICS, 나스닥 100 은 ICB 산업 이름이다
export const SECTOR_MAP = {
  'Information Technology': 'Technology', Technology: 'Technology',
  Financials: 'Financial Services', 'Health Care': 'Health Care',
  'Consumer Discretionary': 'Consumer Discretionary', 'Consumer Staples': 'Consumer Staples', Energy: 'Energy',
  'Communication Services': 'Communications Services', Telecommunications: 'Communications Services',
  Industrials: 'Industrial Services', Materials: 'Materials & Processing', 'Basic Materials': 'Materials & Processing',
  'Real Estate': 'Real Estate', Utilities: 'Utilities',
}
// 티커는 Yahoo·SEC·FMP 가 함께 쓰는 '-' 모양(BRK.B → BRK-B) — 화면에서 누르면 그 티커로 바로 조회된다
export const normTicker = (t) => String(t || '').trim().toUpperCase().replace(/\./g, '-')
export const TICKER_RE = /^[A-Z][A-Z\-]{0,9}$/
// 위키백과 표(id="constituents")에서 [티커, 회사, 섹터] 칸 — 머리글 이름으로 칸을 찾는다(칸 순서가 바뀌어도)
export function parseWikiTable(html, cols) {
  const cheerio = require('cheerio')
  const $ = cheerio.load(html)
  const table = $('table#constituents').first()
  if (!table.length) return []
  const head = table.find('tr').first().find('th').map((i, e) => $(e).text().replace(/\[\d+\]/g, '').trim()).get()
  const at = cols.map(names => head.findIndex(h => names.includes(h)))
  if (at.some(i => i < 0)) return []
  const out = []
  table.find('tr').slice(1).each((i, r) => {
    const td = $(r).find('td').map((j, e) => $(e).text().trim()).get()
    const t = normTicker(td[at[0]])
    if (!TICKER_RE.test(t)) return
    out.push({ t, name: td[at[1]] || t, sector: SECTOR_MAP[td[at[2]]] || 'Other' })
  })
  return out
}
export const parseSp500 = (html) => parseWikiTable(html, [['Symbol', 'Ticker'], ['Security', 'Company'], ['GICS Sector']])
export const parseNdx = (html) => parseWikiTable(html, [['Ticker', 'Symbol'], ['Company', 'Security'], ['ICB Industry', 'GICS Sector']])
// S&P 500 쪽(GICS)을 먼저 — 두 목록에 모두 있으면 그 섹터를 쓴다
export function mergeUniverse(sp, ndx) {
  const map = new Map()
  for (const r of [...sp, ...ndx]) if (!map.has(r.t)) map.set(r.t, r)
  return [...map.values()].sort((a, b) => (a.t < b.t ? -1 : 1))
}

// ── 일봉 ──
// 화면의 chsFetchBars 와 같은 봉: 네 값이 모두 양수, 장중(오늘 정규장이 끝나지 않은) 봉은 버린다
export function yahooBars(d, nowSec) {
  const r = d && d.chart && d.chart.result && d.chart.result[0]
  if (!r) return null
  const ts = r.timestamp || [], q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {}
  const reg = r.meta && r.meta.currentTradingPeriod && r.meta.currentTradingPeriod.regular
  const bars = []
  for (let i = 0; i < ts.length; i++) {
    const o = q.open && q.open[i], h = q.high && q.high[i], l = q.low && q.low[i], c = q.close && q.close[i], v = q.volume && q.volume[i]
    if (![o, h, l, c].every(x => Number.isFinite(x) && x > 0)) continue
    const live = reg && Number.isFinite(reg.start) && Number.isFinite(reg.end) && ts[i] >= reg.start && nowSec < reg.end
    if (live) continue
    bars.push({ t: ts[i], o, h, l, c, v: Number.isFinite(v) ? v : 0 })
  }
  return { cur: String((r.meta && r.meta.currency) || '').toUpperCase(), bars }
}

// 상대강도 순위 — 같은 가중 수익률을 목록 안에서 줄 세워 1~99점(IBD 식 백분위)
export function rsRanks(perfs) {
  const list = Object.entries(perfs).filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[1] - b[1])
  const n = list.length, out = {}
  list.forEach(([t], i) => { out[t] = n > 1 ? Math.max(1, Math.min(99, Math.round(1 + (i / (n - 1)) * 98))) : 50 })
  return out
}

const r2 = (v, d = 2) => (Number.isFinite(v) ? +v.toFixed(d) : null)

// 실적이 판정을 바꿀 수 있는 종목 — 실적은 8개 통과 + 2단계 종목만 '관망'으로 낮춘다(trdVerdict)
export function needsEarnings(A) { return A.tpl.score === 8 && A.stage && A.stage.stage === 2 }

// 한 종목의 추세추종 줄 — 화면(cbRenderTrend)과 같은 순서로 같은 함수를 부른다
// cur 'KRW' 이면 지수는 KOSPI(mnvBenchKey) — 국내 대형주 배치(screener_kr_build.mjs)가 같은 함수를 쓴다
export function trendOf(R, bars, bench, rsRank, E, cur = 'USD') {
  const A = R.mnvAnalyze({ bars, cur, bench: { [R.mnvBenchKey(cur)]: bench } }, { cur, rsRank })
  const last = bars[bars.length - 1]
  const risk = R.mnvRisk(A.vcp, last.c, 0, null)
  const V = R.trdVerdict(A, last.c, risk, E)
  const ern = R.trdEarnings(E)
  // 거래량 배수·거래대금(사고팔 때 함께 볼 숫자) — 화면 trdHeat 그대로. 거래대금 순위는 목록 전체를 본 뒤 tvRanks 가 매긴다.
  const H = R.trdHeat(A) || {}
  return {
    A, tv: Number.isFinite(H.tv) ? H.tv : null,
    trend: {
      v: V.key, rsRank,
      toPivot: A.vcp.state === 'forming' ? r2(A.vcp.toPivot, 1) : null,
      eps: ern.q && Number.isFinite(ern.q.epsGrowth) ? r2(ern.q.epsGrowth, 0) : null,
      from52: r2(A.tpl.fromHi, 1),
      rvol: r2(H.rvol, 1),
    },
  }
}
// 거래대금(종가 × 거래량) 큰 순서 1위부터 — 값이 없는 종목은 순위 없음
export function tvRanks(tvs) {
  const list = Object.entries(tvs).filter(([, v]) => Number.isFinite(v) && v > 0).sort((a, b) => b[1] - a[1])
  const out = {}
  list.forEach(([t], i) => { out[t] = i + 1 })
  return out
}
// 한 종목의 가치투자 줄 — 화면(cbRenderValue)과 같은 함수, 가격은 오늘 종가로 다시 잰다(trdLive)
export function valueOf(R, F, M, close, kr = false) {
  const Q = R.trdQuality(F), P = R.trdPrice(F, M, close, kr), G = R.trdGraham(F, close, kr), W = R.valVerdict(Q, P, G)
  const L = R.trdLive(F, close) || {}
  const roe = Array.isArray(F.years) ? F.years.slice(-5).map(y => y.roe).filter(Number.isFinite) : []
  return {
    mcap: r2(L.mcap, 1),
    value: { v: W.key, pe: r2(L.pe, 1), peMed: r2(F.peMed5y, 1), fcfY: r2(L.fy, 2), roeMin: roe.length ? r2(Math.min(...roe), 1) : null },
  }
}

// 재무를 받을 차례 — 처음 보는 종목 먼저, 그다음 오래된 순. 실패한 종목은 retryDays 뒤에 다시 시도한다.
export function fundQueue(tickers, cached, today, refreshDays, limit, retryDays = refreshDays) {
  const age = (t) => { const c = cached[t]; return c && c.at ? (Date.parse(today) - Date.parse(c.at)) / DAY : Infinity }
  const due = (t) => age(t) >= (cached[t] && !cached[t].F ? Math.min(retryDays, refreshDays) : refreshDays)
  return tickers.filter(due).sort((a, b) => age(b) - age(a) || (a < b ? -1 : 1)).slice(0, limit)
}

// ── 받기 ──
async function getJson(url, headers, timeoutMs = 15000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { headers, signal: ctl.signal })
    if (!r.ok) { const e = new Error(`http_${r.status}`); e.status = r.status; throw e }
    return await r.json()
  } finally { clearTimeout(timer) }
}
async function getText(url, headers, timeoutMs = 20000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { headers, signal: ctl.signal })
    if (!r.ok) throw new Error(`http_${r.status}`)
    return await r.text()
  } finally { clearTimeout(timer) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
async function retry(fn, tries = 3, wait = 1500) {
  let last
  for (let k = 0; k < tries; k++) {
    try { return await fn() } catch (e) { last = e; if (e && e.status === 404) break; await sleep(wait * (k + 1)) }
  }
  throw last
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k) } }))
  return out
}
async function kv(command) {
  const url = String(process.env.KV_REST_API_URL || '').replace(/\/+$/, ''), token = String(process.env.KV_REST_API_TOKEN || '')
  if (!url || !token) throw new Error('kv_not_configured')
  const r = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(command) })
  if (!r.ok) throw new Error(`kv_http_${r.status}`)
  return (await r.json()).result
}
const kvReady = () => !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN)

// 최근 분기 표지(10-Q·10-K 첫 장)의 발행 주식 수 — 시가총액 대략값용. 한 번에 모든 회사가 담긴 SEC frames 파일 몇 개.
// 종류주가 여럿인 회사(예: GOOGL/GOOG)는 회사 전체 값이 없어 빠진다 — 그러면 시가총액은 빈칸(지어내지 않는다).
export function quarterFrames(now, n = 3) {
  const d = new Date(now), out = []
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) + 1
  for (let k = 0; k < n; k++) { out.push(`CY${y}Q${q}I`); if (--q === 0) { q = 4; y-- } }
  return out
}
async function secShares(sec, ua, tickers) {
  const byCik = new Map()
  for (const f of quarterFrames(Date.now(), 4).reverse()) {   // 오래된 것부터 — 새 값이 덮는다
    try {
      const d = await getJson(secSharesFrameUrl(f), { 'User-Agent': ua, Accept: 'application/json' }, 30000)
      for (const x of (d && d.data) || []) if (Number.isFinite(x.val) && x.val > 0) byCik.set(x.cik, x.val)
    } catch (e) { console.log('[screener] SEC 주식 수', f, '→', e.status ? `http_${e.status}` : 'fetch_failed') }   // 아직 없는 분기는 404
  }
  const out = {}
  console.log('[screener] SEC 주식 수 회사', byCik.size)
  for (const t of tickers) { try { const cik = await sec.secCik(t, ua); if (cik != null && byCik.has(cik)) out[t] = byCik.get(cik) } catch { /* 목록 실패면 시가총액 대략값 없음 */ } }
  return out
}

// ── 한 번 돌리기 ──
export async function build() {
  const R = loadRules()
  const today = new Date().toISOString().slice(0, 10)
  const prev = (() => { try { return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')) } catch { return null } })()
  const log = (...a) => console.log('[screener]', ...a)

  // 1) 종목 목록
  let universe = []
  try {
    const [a, b] = [await getText(WIKI_SP500, { 'User-Agent': UA_BOT }), await getText(WIKI_NDX, { 'User-Agent': UA_BOT })]
    const sp = parseSp500(a), ndx = parseNdx(b)
    if (sp.length < 450 || ndx.length < 90) throw new Error(`목록이 너무 짧음 sp=${sp.length} ndx=${ndx.length}`)
    universe = mergeUniverse(sp, ndx)
  } catch (e) {
    log('종목 목록 받기 실패 →', e.message)
    universe = prev && Array.isArray(prev.rows) ? prev.rows.map(r => ({ t: r.t, name: r.name, sector: r.sector })) : []
  }
  if (universe.length < 400) throw new Error(`종목 목록이 ${universe.length}개뿐 — 이번 실행은 쓰지 않는다`)

  // 2) 일봉 + 지수
  const nowSec = Date.now() / 1000
  const spx = yahooBars(await retry(() => getJson(yahooChartUrl('^GSPC'), { 'User-Agent': UA_BROWSER })), nowSec)
  if (!spx || spx.bars.length < 300) throw new Error('S&P 500 지수 일봉을 받지 못함')
  const bench = spx.bars.map(b => ({ t: b.t, c: b.c }))
  const barsOf = {}, failed = []
  await pool(universe, 6, async (u) => {
    try {
      const d = yahooBars(await retry(() => getJson(yahooChartUrl(u.t), { 'User-Agent': UA_BROWSER })), nowSec)
      if (d && d.cur === 'USD' && d.bars.length >= 260) barsOf[u.t] = d.bars
      else failed.push(u.t)
    } catch { failed.push(u.t) }
    await sleep(120)
  })
  log(`일봉 ${Object.keys(barsOf).length}/${universe.length} (실패 ${failed.length})`)
  if (Object.keys(barsOf).length < universe.length * 0.8) throw new Error(`일봉을 ${failed.length}종목 못 받음 — 이번 실행은 쓰지 않는다`)

  // 3) 상대강도 순위
  const perfs = {}
  for (const [t, bars] of Object.entries(barsOf)) { const c = bars.map(b => b.c); perfs[t] = R.mnvWeightedPerf(c, c.length - 1) }
  const ranks = rsRanks(perfs)

  // 4) 서버 모듈(실적·재무·매크로)
  const sec = loadApi('_sec'), fmp = loadApi('_fmp')
  let ua = sec.secUserAgent()
  // SEC 티커 목록(www.sec.gov)을 한 번 확인 — 거부되면 이번 실행은 SEC 를 쓰지 않는다(종목마다 다시 부르면 429 로 막힌다)
  if (ua) {
    try { await sec.secCik('AAPL', ua) } catch (e) {
      log('SEC 티커 목록 거부 → 이번 실행은 SEC 건너뜀 ·', String(e && e.message || 'sec_fetch_failed'), '(SEC_USER_AGENT 는 "이름 이메일" 모양이어야 한다)')
      ua = ''; delete process.env.SEC_USER_AGENT
    }
  }
  let M = null
  if (kvReady()) { try { const macro = loadApi('macro'); const p = macro.macroPayload(await macro.readCache()); M = p && p.success ? p : null } catch (e) { log('매크로 읽기 실패 →', e.message) } }

  // 5) 재무 보관함 — KV 에서 한 번에 읽고, 오늘 차례인 종목만 FMP 로 받는다
  const tickers = Object.keys(barsOf).sort()
  const fund = {}
  let fundFetched = 0, fundErrors = 0
  const errNames = {}
  let keyOk = null
  const srcN = { SEC: 0, FMP: 0 }
  if (kvReady()) {
    try {
      for (let k = 0; k < tickers.length; k += 100) {
        const part = tickers.slice(k, k + 100), vals = await kv(['MGET', ...part.map(t => FUND_PREFIX + t)])
        part.forEach((t, j) => { try { const v = vals && vals[j] ? JSON.parse(vals[j]) : null; if (v && v.at) fund[t] = v } catch { /* 깨진 값은 없는 것으로 */ } })
      }
    } catch (e) { log('재무 보관함 읽기 실패 →', e.message) }
    // 2026-12-04 사용자 결정 '무료 SEC 공시로 직접 계산' — 재무는 SEC 공시(api/_sec.ts secFundamentals)가 먼저, SEC 가 못 한 종목만 FMP.
    // SEC 는 하루 한도가 없어(초당 10번 규칙만) SCREENER_FUND_PER_RUN(기본 150)종목씩, FMP 는 하루 250번이라 SCREENER_FMP_PER_RUN(20)종목까지만.
    const secOn = !!sec.secUserAgent()
    const budget = secOn ? envNum('SCREENER_FUND_PER_RUN', 150) : process.env.FMP_API_KEY ? envNum('SCREENER_FMP_PER_RUN', 20) : 0
    let fmpLeft = process.env.FMP_API_KEY ? envNum('SCREENER_FMP_PER_RUN', 20) : 0
    let fmpStop = !fmpLeft
    const queue = fundQueue(tickers, fund, today, envNum('SCREENER_FUND_REFRESH_DAYS', 7), budget, envNum('SCREENER_FUND_RETRY_DAYS', 3))
    for (const t of queue) {
      const hist = await sec.longHistory(t)
      let bundle = { fundamentals: { success: false, error: (hist.fund && hist.fund.error) || 'sec_failed' }, earnings: null }
      const secF = !!(hist.fund && hist.fund.success)
      if (!secF && !fmpStop && fmpLeft > 0) {
        fmpLeft--
        bundle = await fmp.fmpBundle(t)
        // 보관된 실패(1시간)가 키 문제였을 수 있다 — 한 번은 보관 없이 바로 받는다
        if (!bundle.fundamentals.success && /fmp_http_(401|402|403)/.test(String(bundle.fundamentals.error))) {
          try { const raw = await fmp.fmpFetchRaw(t); bundle = { fundamentals: fmp.fmpFundamentals(raw), earnings: fmp.fmpEarnings(raw) } } catch { /* 그대로 실패 */ }
        }
        const fe = String(bundle.fundamentals.error || '')
        // 하루 한도(429)·키 문제면 이 실행에서는 FMP 를 더 부르지 않는다(SEC 는 계속). 401·402·403 은 무료 요금제가 그 종목만 막을 때도 온다 — 애플 시세 한 번으로 가른다.
        const keyErr = /fmp_http_(401|402|403)/.test(fe)
        if (keyErr && keyOk === null) {
          try { await fmp.fmpGet('quote-short', { symbol: 'AAPL' }); keyOk = true } catch { keyOk = false }
          log('FMP 키 확인 →', keyOk ? '정상(이 종목만 거부)' : '거부')
        }
        if (/fmp_http_429|fmp_not_configured/.test(fe) || (keyErr && !keyOk)) { log('FMP 한도·키 문제로 이 실행의 FMP 를 멈춤 →', fe); fmpStop = true }
        // FMP 가 그 종목을 막았으면 SEC 의 실패 이유를 남긴다(무엇을 고쳐야 하는지가 SEC 쪽이다)
        if (keyErr) bundle = { fundamentals: { success: false, error: (hist.fund && hist.fund.error) || fe }, earnings: null }
      }
      const F = sec.withLongHistory(bundle.fundamentals, hist)
      const err = F && F.success ? null : String((F && F.error) || 'fund_failed')
      if (!err) srcN[F.source === 'SEC' ? 'SEC' : 'FMP']++
      const E = sec.pickEarnings(hist.earnings, bundle.earnings)
      fund[t] = { at: today, F: err ? null : F, E: E && E.success ? E : null, err }
      try { await kv(['SET', FUND_PREFIX + t, JSON.stringify(fund[t]), 'EX', Math.round(envNum('SCREENER_FUND_TTL_DAYS', 120) * 86400)]) } catch { /* 보관 실패 — 다음에 다시 받는다 */ }
      fundFetched++; if (err) { fundErrors++; (errNames[err] = errNames[err] || []).push(t) }
      await sleep(400)
    }
  }
  log(`재무 새로 받음 ${fundFetched}(실패 ${fundErrors}) · 출처 ${JSON.stringify(srcN)} · 보관 ${Object.values(fund).filter(v => v.F).length}`)
  // 눈으로 맞춰 볼 표본 — 큰 회사 몇 개의 계산값(공개 재무제표와 대조용, 비밀값 없음)
  for (const t of ['AAPL', 'MSFT', 'JNJ', 'JPM']) {
    const F = fund[t] && fund[t].F
    if (F) log('표본', t, JSON.stringify({ src: F.source, asOf: F.asOf, price: F.price, mcap: F.marketCap && Math.round(F.marketCap), eps: F.eps, bvps: F.bvps && +F.bvps.toFixed(2), fcfTtm: F.fcfTtm && Math.round(F.fcfTtm), netDebt: F.netDebt && Math.round(F.netDebt), pe5: F.peMed5y && +F.peMed5y.toFixed(1), cr: F.currentRatio && +F.currentRatio.toFixed(2), lt: F.ltDebt && Math.round(F.ltDebt), wc: F.workingCapital && Math.round(F.workingCapital), last: F.years && F.years.slice(-1)[0] }))
  }
  // 실패 이유는 오류 이름만(fmp_*·sec_* — 키·주소 없음)
  if (fundErrors) log('재무 실패 이유 →', JSON.stringify(Object.fromEntries(Object.entries(errNames).map(([k, v]) => [k, `${v.length} (${v.slice(0, 12).join(' ')})`]))))

  // 6) 시가총액 대략값(재무가 없는 종목)
  const shares = ua ? await secShares(sec, ua, tickers.filter(t => !(fund[t] && fund[t].F))) : {}

  // 7) 판정
  const info = new Map(universe.map(u => [u.t, u]))
  const rows = [], tvs = {}
  let earnFetched = 0
  const earnErr = {}
  for (const t of tickers) {
    const bars = barsOf[t], last = bars[bars.length - 1], prevBar = bars[bars.length - 2]
    const fe = fund[t] && fund[t].F ? fund[t] : null
    let E = fe && fe.E ? fe.E : null
    let res = trendOf(R, bars, bench, ranks[t] ?? null, E)
    // 실적이 판정을 바꿀 수 있는 후보는 SEC 실적을 받아 다시 본다(보관한 실적보다 새 공시가 먼저)
    if (needsEarnings(res.A) && ua) {
      const hist = await sec.longHistory(t); earnFetched++
      if (hist.earnings && !hist.earnings.success) earnErr[hist.earnings.error] = (earnErr[hist.earnings.error] || 0) + 1
      const pick = sec.pickEarnings(hist.earnings, E)
      if (pick && pick.success) { E = pick; res = trendOf(R, bars, bench, ranks[t] ?? null, E) }
    }
    tvs[t] = res.tv
    const row = { t, name: info.get(t).name, sector: info.get(t).sector, price: r2(last.c), chg: prevBar ? r2((last.c / prevBar.c - 1) * 100) : null, mcap: null, trend: res.trend }
    if (fe) { const vv = valueOf(R, fe.F, M, last.c); row.mcap = vv.mcap; row.value = vv.value }
    else if (shares[t]) row.mcap = r2(shares[t] * last.c / 1e8, 1)
    rows.push(row)
  }
  const tvr = tvRanks(tvs)
  for (const row of rows) if (tvr[row.t]) row.trend.tvRank = tvr[row.t]
  log(`실적 확인 ${earnFetched}종목`, Object.keys(earnErr).length ? `· 실패 이유 ${JSON.stringify(earnErr)}` : '')
  const asOf = new Date(spx.bars[spx.bars.length - 1].t * 1000).toISOString().slice(0, 10)
  const doc = {
    asOf, builtAt: new Date().toISOString(), universe: UNIVERSE_NAME,
    fundCount: rows.filter(r => r.value).length, failures: failed.sort(), rows,
  }
  // 패턴 예시는 다른 파일(data/patterns.json)로 — JSON 에 섞이지 않게 열거되지 않는 속성으로 넘긴다
  try {
    const pat = buildPatterns(loadPatternRules(), barsOf)
    Object.defineProperty(doc, 'patterns', { value: { asOf, universe: UNIVERSE_NAME, after: 20, ...pat }, enumerable: false })
    log(`패턴 예시 ${pat.items.length}개`, JSON.stringify(pat.stats))
  } catch (e) { log('패턴 찾기 실패 →', e.message) }
  return doc
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const doc = await build()
  // 빈칸 없이 쓴다(ETF 구성종목 파일과 같은 규칙) — 크기를 줄이고 한 줄 diff 를 피한다
  fs.writeFileSync(OUT_PATH, JSON.stringify(doc) + '\n')
  // 빈 결과(0개)는 쓰지 않는다 — 직전 파일을 그대로 둔다
  if (doc.patterns && doc.patterns.items.length) fs.writeFileSync(PAT_PATH, JSON.stringify(doc.patterns) + '\n')
  const count = (k, vs) => doc.rows.filter(r => r[k] && vs.includes(r[k].v)).length
  console.log(JSON.stringify({ asOf: doc.asOf, rows: doc.rows.length, trend: count('trend', ['buy', 'wait']), value: count('value', ['buy', 'graham', 'both']), fundCount: doc.fundCount, failures: doc.failures.length }))
}
