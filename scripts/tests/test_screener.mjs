#!/usr/bin/env node
// 종목 찾기 목록 배치(scripts/screener_build.mjs) — 목록 읽기·일봉 정리·상대강도 순위·재무 순서와
// '화면과 같은 판정 함수를 쓴다'는 약속을 확인한다. 네트워크는 쓰지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  parseSp500, parseNdx, mergeUniverse, normTicker, yahooBars, rsRanks, fundQueue, quarterFrames,
  loadRules, loadApi, trendOf, valueOf, needsEarnings, tvRanks, SECTOR_MAP,
} from '../screener_build.mjs'

// ── 위키백과 표 ──
const table = (head, rows) => `<table class="wikitable" id="constituents"><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`
const sp = parseSp500(table(['Symbol', 'Security', 'GICS Sector', 'GICS Sub-Industry'], [
  ['<a>MMM</a>', '3M', 'Industrials', 'x'], ['BRK.B', 'Berkshire Hathaway', 'Financials', 'x'], ['AAPL', 'Apple Inc.', 'Information Technology', 'x'], ['??', 'bad', 'Energy', 'x'],
]))
assert.deepEqual(sp.map(r => r.t), ['MMM', 'BRK-B', 'AAPL'], "티커는 '-' 모양, 티커가 아닌 줄은 뺀다")
assert.equal(sp[2].sector, 'Technology', 'GICS 이름을 앱 섹터 키로')
assert.equal(sp[1].sector, 'Financial Services')
const ndx = parseNdx(table(['Ticker', 'Company', 'ISIN', 'ICB Industry[2]', 'ICB Subsector[2]'], [
  ['AAPL', 'Apple', 'US0378331005', 'Technology', 'x'], ['ARM', 'Arm Holdings', 'US0420682058', 'Technology', 'x'], ['LIN', 'Linde', 'IE000S9YS762', 'Basic Materials', 'x'],
]))
assert.deepEqual(ndx.map(r => [r.t, r.sector]), [['AAPL', 'Technology'], ['ARM', 'Technology'], ['LIN', 'Materials & Processing']], '각주 번호가 붙은 머리글도 찾는다')
const uni = mergeUniverse(sp, ndx)
assert.deepEqual(uni.map(r => r.t), ['AAPL', 'ARM', 'BRK-B', 'LIN', 'MMM'], '겹치는 종목은 한 번, 티커 순')
assert.equal(uni.find(r => r.t === 'AAPL').name, 'Apple Inc.', '두 목록에 다 있으면 S&P 500 쪽(GICS)')
assert.deepEqual(parseSp500('<table id="other"></table>'), [], '표가 없으면 빈 목록(직전 파일로 대신)')
assert.equal(normTicker(' brk.b '), 'BRK-B')
// 섹터 키는 앱이 아는 이름만(core/bubble.js SECTOR_KO)
const bubble = fs.readFileSync(new URL('../../core/bubble.js', import.meta.url), 'utf8')
for (const k of new Set(Object.values(SECTOR_MAP))) assert.ok(bubble.includes(`'${k}':`), `SECTOR_KO 에 ${k}`)

// ── 일봉 — 장중 봉·빈 값은 버린다 ──
const chart = (ts, closes, reg) => ({ chart: { result: [{ meta: { currency: 'USD', currentTradingPeriod: { regular: reg } }, timestamp: ts, indicators: { quote: [{ open: closes, high: closes.map(c => c && c + 1), low: closes.map(c => c && c - 1), close: closes, volume: closes.map(() => 100) }] } }] } })
const yb = yahooBars(chart([100, 200, 300, 400], [10, null, 12, 13], { start: 390, end: 500 }), 450)
assert.deepEqual(yb.bars.map(b => b.c), [10, 12], '빈 봉·오늘 장중 봉 제외')
assert.equal(yahooBars(chart([100, 400], [10, 13], { start: 390, end: 500 }), 600).bars.length, 2, '장이 끝났으면 마지막 봉을 쓴다')
assert.equal(yb.cur, 'USD')
assert.equal(yahooBars({ chart: { result: null } }, 0), null)

// ── 상대강도 순위 1~99 ──
const rk = rsRanks({ A: 0.5, B: -0.2, C: 0.1, D: null })
assert.deepEqual(rk, { B: 1, C: 50, A: 99 }, '가장 강한 종목 99점, 약한 종목 1점, 값 없는 종목은 순위 없음')

// ── 재무 받을 차례 — 처음 보는 종목 먼저, 그다음 오래된 순, 하루 몫만 ──
const cached = { A: { at: '2026-11-01' }, B: { at: '2026-12-01' }, C: { at: '2026-09-01' } }
assert.deepEqual(fundQueue(['A', 'B', 'C', 'D', 'E'], cached, '2026-12-03', 30, 3), ['D', 'E', 'C'])
assert.deepEqual(fundQueue(['B'], cached, '2026-12-03', 30, 5), [], '받은 지 얼마 안 된 종목은 건너뛴다')
// 실패한 종목(F 없음)은 짧은 간격으로 다시
const failed = { A: { at: '2026-11-29', F: null, err: 'fmp_denied' }, B: { at: '2026-11-29', F: {} } }
assert.deepEqual(fundQueue(['A', 'B'], failed, '2026-12-03', 45, 5, 3), ['A'], '실패한 종목은 3일 뒤 다시, 받은 종목은 45일 뒤')
assert.deepEqual(quarterFrames(Date.UTC(2026, 11, 3), 3), ['CY2026Q4I', 'CY2026Q3I', 'CY2026Q2I'])
assert.deepEqual(quarterFrames(Date.UTC(2026, 1, 3), 2), ['CY2026Q1I', 'CY2025Q4I'])

// ── 화면과 같은 판정 함수 ──
// api 모듈은 api/ 기준으로 require 한다(macro.ts 의 './_auth.js')
assert.equal(typeof loadApi('macro').macroPayload, 'function', 'macro.ts 를 불러온다')
const R = loadRules()
for (const f of ['mnvAnalyze', 'mnvRisk', 'trdVerdict', 'trdEarnings', 'trdQuality', 'trdPrice', 'trdGraham', 'trdLive', 'valVerdict', 'mnvWeightedPerf']) assert.equal(typeof R[f], 'function', `${f} 를 pages/minervini.js 에서 읽는다`)
const day = 86400
// 꾸준히 오르는 종목 — 추세 조건은 통과, 판정 단어는 화면의 네 가지 중 하나
const up = Array.from({ length: 520 }, (_, i) => { const c = 50 * Math.pow(1.002, i) * (1 + 0.03 * Math.sin(i / 9)); return { t: 1.6e9 + i * day, o: c, h: c * 1.01, l: c * 0.99, c, v: 1e6 } })
const bench = up.map(b => ({ t: b.t, c: 100 + (b.t - 1.6e9) / day * 0.05 }))
const tu = trendOf(R, up, bench, 90, null)
assert.ok(['buy', 'wait', 'hold', 'sell'].includes(tu.trend.v))
assert.equal(tu.trend.rsRank, 90)
assert.ok(tu.A.tpl.score >= 7, `오르는 종목은 추세 조건 대부분 통과 (score=${tu.A.tpl.score})`)
// 내리는 종목은 4단계 → 매도·피하기
const dn = up.map((b, i) => ({ ...b, c: 200 * Math.pow(0.997, i), o: 200 * Math.pow(0.997, i), h: 201 * Math.pow(0.997, i), l: 199 * Math.pow(0.997, i) }))
const td = trendOf(R, dn, bench, 5, null)
assert.equal(td.trend.v, 'sell')
assert.equal(needsEarnings(td.A), false, '실적은 8개 통과 + 2단계 후보만 받는다')
// 실적이 줄면 후보도 '관망' — 같은 trdVerdict 를 쓰므로 화면과 같은 결과
const bad = { success: true, source: 'SEC', quarters: [{ eps: 1, epsGrowth: -20, revGrowth: 5 }, { eps: 1.2, epsGrowth: 10 }] }
if (needsEarnings(tu.A)) assert.equal(trendOf(R, up, bench, 90, bad).trend.v, 'hold')

// ── 사고팔 때 함께 볼 숫자(2026-12-06) — 배치와 화면이 같은 trdHeat ──
assert.equal(typeof R.trdHeat, 'function', 'trdHeat 를 pages/minervini.js 에서 읽는다(chsAtr 포함)')
// 마지막 날 거래량 2배·고가/저가 폭 2% — 거래량 배수는 돌파 판정과 같은 50일 평균(오늘 포함)으로
const hv = up.map((b, i) => ({ ...b, h: b.c * 1.01, l: b.c / 1.01, v: i === up.length - 1 ? 2e6 : 1e6 }))
const th = trendOf(R, hv, bench, 90, null)
assert.equal(th.trend.rvol, +(2e6 / ((49e6 + 2e6) / 50)).toFixed(1), '거래량 배수 = 오늘 ÷ 50일 평균(A.ma.vol50)')
assert.equal(th.tv, hv.at(-1).c * 2e6, '거래대금 = 종가 × 거래량')
const H = R.trdHeat(th.A)
assert.ok(Math.abs(H.adr - (1.01 * 1.01 - 1) * 100) < 1e-9, 'ADR = 최근 20봉 (고가÷저가 − 1) 평균')
assert.ok(Number.isFinite(H.atrX), 'ATR 배수 = (종가 − 50일선) ÷ ATR')
assert.equal(R.trdHeat({ bars: up.slice(0, 40), ma: {} }), null, '봉이 51개보다 적으면 계산하지 않는다')
const noVol = trendOf(R, up.map(b => ({ ...b, v: 0 })), bench, 90, null)
assert.equal(noVol.trend.rvol, null, '거래량이 없으면 빈칸(0배로 만들지 않는다)')
assert.equal(noVol.tv, null)
assert.deepEqual(tvRanks({ A: 5, B: 9, C: null, D: 0, E: 7 }), { B: 1, E: 2, A: 3 }, '거래대금 큰 순서 1위부터, 값 없는 종목은 순위 없음')
// 판정 단어 — 기준값 경계(vm 쪽 배열이라 이쪽 배열로 옮겨 비교)
const hw = (k, v) => [...R.trdHeatWord(k, v)]
assert.deepEqual(hw('atr', 7.9), ['아직 여유', 'ok'])
assert.deepEqual(hw('atr', 8), ['일부 익절 고려', 'warn'])
assert.deepEqual(hw('atr', 10), ['과열', 'bad'])
assert.deepEqual(hw('atr', -1), ['50일선 아래', 'mid'])
assert.deepEqual(hw('vol', 1.4), ['힘이 실림', 'ok'], '거래량은 돌파 기준(MNV_BREAKOUT_VOL)과 같은 1.4배')
assert.deepEqual(hw('adr', 1.4), ['손절이 너무 좁음', 'warn'])
assert.deepEqual(hw('adr', 2.3), ['손절 폭 적당', 'ok'])
assert.deepEqual(hw('adr', 4.2), ['손절이 넓음', 'warn'])
assert.deepEqual(hw('peer', 0.6), ['업종이 함께 오름', 'ok'])
assert.deepEqual(hw('peer', 0.4), ['혼자 오름', 'warn'])
assert.equal(R.trdHeatWord('atr', null), null)
// 같은 업종 — 자기 자신과 등락 없는 종목은 빼고 센다
const prow = [{ t: 'X', sector: 'Tech', chg: 1 }, { t: 'A', sector: 'Tech', chg: 2 }, { t: 'B', sector: 'Tech', chg: -1 }, { t: 'C', sector: 'Tech', chg: 0 }, { t: 'D', sector: 'Tech', chg: null }, { t: 'E', sector: 'Health', chg: 5 }, { t: 'F', sector: 'Tech', chg: 3 }]
const pr = R.trdPeers(prow, 'X')
assert.deepEqual([pr.n, pr.up, pr.dn, pr.flat], [4, 2, 1, 1])
assert.deepEqual([...pr.top].map(x => x.t), ['F', 'A'], '많이 오른 순, 오른 종목만')
assert.equal(R.trdPeers(prow, 'ZZZ'), null, '목록에 없는 종목은 셀 수 없다')

// 가치 — 훌륭한 회사가 싼 값이면 '버핏 기준', 숫자는 오늘 종가로 다시 잰다
const F = {
  success: true, price: 100, marketCap: 1000, eps: 10, peMed5y: 15, fcfTtm: 80, netDebt: -5, bvps: 40, currentRatio: 2.5, ltDebt: 10, workingCapital: 50, divYears: 25,
  years: [1, 2, 3, 4, 5].map(k => ({ fy: String(2020 + k), roe: 20 + k, opMargin: 30, fcf: 50 + k, eps: 6 + k })),
}
const vv = valueOf(R, F, { t10: 4 }, 120)
assert.equal(vv.mcap, 1200, '시가총액은 오늘 종가 비율로')
assert.equal(vv.value.pe, 12, 'PER 은 오늘 종가 ÷ EPS')
assert.equal(vv.value.roeMin, 21)
assert.equal(vv.value.v, R.valVerdict(R.trdQuality(F), R.trdPrice(F, { t10: 4 }, 120), R.trdGraham(F, 120)).key)
assert.ok(['buy', 'both'].includes(vv.value.v), vv.value.v)

// ── 화면이 읽는 모양 — 배치가 만든 파일이 있으면 필드를 확인한다 ──
const outUrl = new URL('../../data/screener.json', import.meta.url)
if (fs.existsSync(outUrl)) {
  const doc = JSON.parse(fs.readFileSync(outUrl, 'utf8'))
  assert.match(doc.asOf, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(Array.isArray(doc.rows) && doc.rows.length > 0)
  for (const r of doc.rows.slice(0, 50)) {
    assert.match(r.t, /^[A-Z][A-Z-]{0,9}$/)
    assert.ok(r.trend && ['buy', 'wait', 'hold', 'sell'].includes(r.trend.v))
    assert.ok(r.value === undefined || typeof r.value.v === 'string')
  }
}
// 화면은 raw 주소 → 배포 사본 순으로 읽고, 그 파일만 바뀐 커밋은 배포하지 않는다
const page = fs.readFileSync(new URL('../../pages/minervini.js', import.meta.url), 'utf8')
assert.match(page, /raw\.githubusercontent\.com\/Eddie7-great\/asset_dashboard_caludedesign\/main\/data\/screener\.json/)
const vercel = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
assert.ok(vercel.ignoreCommand.includes(':(exclude)data/screener.json'))

console.log('test_screener: ok')
