#!/usr/bin/env node
// 종목 찾기 > 매크로(시장 신호등) 의 FRED 자료 경로(2026-11-26 사용자 결정)
//  - 공개 CSV 주소만, 지표 14개(2026-12-07 한국 국고채 10년 IRLTLT01KRM156N · 2026-12-10 연준 목표범위 DFEDTARU·DFEDTARL·미국 물가 CPIAUCNS 더함 · 신용은 2026-12-02 사용자 결정으로 BAA10Y → BAMLH0A0HYM2), 지표마다 한 번씩, API 키 없음
//  - 브라우저용 GET 은 KV 만 읽고 FRED 를 부르지 않는다. 새로 받기는 CRON_SECRET 예약 실행만
//  - 최신 관측일이 같으면 KV 를 다시 쓰지 않고, 실패하면 마지막 정상 값을 지킨다
//  - 화면 신호등은 기존 판정 기준(TRD_MACRO)을 그대로 쓰고 카드마다 날짜·직전 대비·출처를 적는다
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { readSource } from './_source.mjs'

const require = createRequire(import.meta.url)
const authHelper = require(fileURLToPath(new URL('../../api/_auth.js', import.meta.url)))
const quiet = { log() {}, warn() {}, error() {} }
const src = fs.readFileSync(new URL('../../api/macro.ts', import.meta.url), 'utf8')
const load = (con = quiet) => {
  const mod = { exports: {} }
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, process, console: con, Buffer, AbortController, URL, Intl, Date, setTimeout, clearTimeout, fetch: (...a) => globalThis.fetch(...a),
    require(id) { if (id === './_auth.js') return authHelper; return require(id) } }))
  return mod.exports
}
const recorder = () => ({ statusCode: 200, headers: {}, body: undefined, setHeader(k, v) { this.headers[k.toLowerCase()] = v }, status(c) { this.statusCode = c; return this }, json(b) { this.body = b; return this } })
const M = load()
const J = x => JSON.parse(JSON.stringify(x))

// ── 키·비밀값이 코드에 없다 ──
assert.doesNotMatch(src, /api\.stlouisfed\.org|api_key=/i, 'FRED 는 API 키가 필요한 주소를 쓰지 않는다(키가 필요한 것은 한국은행 ECOS 뿐 — 아래 절)')
assert.deepEqual([...M.FRED_SERIES], ['DGS10', 'T10Y2Y', 'BAMLH0A0HYM2', 'DTWEXBGS', 'DGS2', 'DFF', 'WALCL', 'SP500', 'SAHMREALTIME', 'VIXCLS', 'IRLTLT01KRM156N', 'DFEDTARU', 'DFEDTARL', 'CPIAUCNS'])
const NS = M.FRED_SERIES.length
// 물가는 월간·한 달 반 늦게 나와 12개월 전 달까지 잡으려면 더 길게 받는다
assert.ok(M.startDate(Date.parse('2026-12-10T00:00:00Z'), 'CPIAUCNS') < '2025-08-01' && M.startDate(Date.parse('2026-12-10T00:00:00Z'), 'DGS10') > '2025-11-01')
assert.equal(M.FRED_CSV_URL, 'https://fred.stlouisfed.org/graph/fredgraph.csv')

// ── CSV 읽기 ──
assert.deepEqual(J(M.parseFredCsv('﻿observation_date,DGS10\r\n2026-11-20,4.10\r\n2026-11-21,\r\n2026-11-24,.\r\n2026-11-25,4.13\r\n', 'DGS10')), [['2026-11-20', 4.1], ['2026-11-25', 4.13]], '빈칸·점은 건너뛴다')
assert.throws(() => M.parseFredCsv('<!DOCTYPE html><html>', 'DGS10'), /fred_bad_header/, 'HTML 은 거부')
assert.throws(() => M.parseFredCsv('observation_date,T10Y2Y\n2026-11-25,0.5', 'DGS10'), /fred_bad_series/, '다른 지표 응답은 거부')
assert.throws(() => M.parseFredCsv('observation_date,DGS10\n2026-11-25,', 'DGS10'), /fred_no_rows/)

// ── 가짜 FRED + 가짜 KV ──
const mkCsv = (id, rows) => `observation_date,${id}\n` + rows.map(([d, v]) => `${d},${v}`).join('\n') + '\n'
const series = (base, step, endDay = '2026-11-25', span = 390) => { const out = []; const end = Date.parse(endDay + 'T00:00:00Z'); for (let i = span; i >= 0; i -= 1) { const t = end - i * 86400000; const wd = new Date(t).getUTCDay(); if (wd === 0 || wd === 6) continue; out.push([new Date(t).toISOString().slice(0, 10), +(base + step * (span - i)).toFixed(4)]) } return out }
// 연준 목표범위는 주말에도 날짜가 찍히는 7일 자료 — 2026-10-30 에 3.75~4.00 → 4.00~4.25 로 올랐다고 가정(가상)
const daily7 = (endDay, f) => { const out = []; const end = Date.parse(endDay + 'T00:00:00Z'); for (let i = 390; i >= 0; i -= 1) { const d = new Date(end - i * 86400000).toISOString().slice(0, 10); out.push([d, f(d)]) } return out }
// 물가 지수(가상) — 2024-10 부터 2026-10 까지 달마다 0.25% 오르고 2025-10 만 0.5%
const cpiRows = (() => { const out = []; let v = 300; for (let y = 2024, m = 10; y < 2026 || m <= 10; m += 1) { if (m > 12) { m = 1; y += 1 } if (y === 2026 && m > 10) break; out.push([`${y}-${String(m).padStart(2, '0')}-01`, +v.toFixed(3)]); v *= (y === 2025 && m === 10) ? 1.005 : 1.0025 } return out })()
let fredData = { DGS10: series(4.0, 0.0004), T10Y2Y: series(0.2, 0.001), BAMLH0A0HYM2: series(3.1, 0.0002), DTWEXBGS: series(118, 0.01), DGS2: series(3.9, 0.0002), DFF: series(3.88, 0), WALCL: series(6700000, -300), SP500: series(6000, 2), SAHMREALTIME: [['2026-09-01', 0.27], ['2026-10-01', 0.3]], VIXCLS: series(18, -0.001), IRLTLT01KRM156N: [['2026-09-01', 4.454], ['2026-10-01', 4.21]],
  DFEDTARU: daily7('2026-11-25', d => d >= '2026-10-30' ? 4.25 : 4.0), DFEDTARL: daily7('2026-11-25', d => d >= '2026-10-30' ? 4.0 : 3.75), CPIAUCNS: cpiRows }
const kv = new Map(); let sets = 0, fredCalls = [], fredFail = new Set(), fredFlaky = new Map(), runSetFail = false
let fedPage = '', blsPage = '', evCalls = []   // 경제 이벤트 일정 페이지(아래 '경제 이벤트 일정' 절에서 채운다)
let ecosRows = {}, ecosCalls = [], ecosFail = new Map()   // 한국은행 ECOS(아래 '한국은행' 절에서 채운다)
const fakeFetch = async (url, init) => {
  const u = String(url)
  if (u.startsWith('https://ecos.bok.or.kr/api/')) {
    // 주소 꼴: /api/{서비스}/{키}/json/kr/{시작}/{끝}/{통계표}/{주기}/{처음}/{마지막}/{항목}
    const [svc, key, fmt, lang, , , stat, cycle, a, b, item] = u.slice('https://ecos.bok.or.kr/api/'.length).split('/')
    ecosCalls.push({ svc, key: decodeURIComponent(key), stat, cycle, a, b, item })
    assert.equal(fmt, 'json'); assert.equal(lang, 'kr')
    assert.equal(init.headers['User-Agent'], 'asset-dashboard/1.0', '개인 정보 없는 일반 이름으로 받는다')
    const id = Object.keys(M.BOK_SERIES).find(k => M.BOK_SERIES[k].stat === stat), fail = ecosFail.get(id)
    if (fail === 'throw') throw Object.assign(new TypeError(`fetch failed ${u}`), { cause: { code: 'ECONNRESET' } })   // 주소(키 포함)가 오류 글에 들어가는 경우
    if (fail === 'once') { ecosFail.delete(id); throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } }) }   // 한 번만 연결 시간 초과(2026-12-11 운영 첫 실행)
    if (typeof fail === 'number') return { ok: false, status: fail, text: async () => 'down' }
    if (svc === 'StatisticItemList') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ StatisticItemList: { list_total_count: 3, row: [
        { STAT_CODE: stat, ITEM_CODE: 'T0', ITEM_NAME: '총지수', CYCLE: 'M', START_TIME: '196501', END_TIME: '202611' },
        { STAT_CODE: stat, ITEM_CODE: 'A', ITEM_NAME: '식료품 및 비주류음료', CYCLE: 'M', START_TIME: '196501', END_TIME: '202611' },
        { STAT_CODE: stat, ITEM_CODE: '0101000', ITEM_NAME: '한국은행 기준금리', CYCLE: 'D', START_TIME: '19990506', END_TIME: '20261120' }] } }) }
    }
    if (fail && typeof fail === 'object') return { ok: true, status: 200, text: async () => JSON.stringify(fail) }
    const s = M.BOK_SERIES[id], key8 = t => s.cycle === 'D' ? t : t.slice(0, 6)
    const rows = (ecosRows[id] || []).filter(([d]) => key8(d.replace(/-/g, '')) >= a && key8(d.replace(/-/g, '')) <= b)
      .map(([d, v]) => ({ STAT_CODE: stat, STAT_NAME: '가상', ITEM_CODE1: item, ITEM_NAME1: s.name, UNIT_NAME: '', TIME: key8(d.replace(/-/g, '')), DATA_VALUE: String(v) }))
    return { ok: true, status: 200, text: async () => JSON.stringify({ StatisticSearch: { list_total_count: rows.length, row: rows } }) }
  }
  if (u.startsWith('https://kv.test')) {
    const cmd = JSON.parse(init.body)
    if (cmd[0] === 'GET') return { ok: true, json: async () => ({ result: kv.has(cmd[1]) ? kv.get(cmd[1]) : null }) }
    if (cmd[0] === 'SET' && cmd[1] === M.RUN_KEY && runSetFail) return { ok: false, status: 500, json: async () => ({}) }
    if (cmd[0] === 'SET') { kv.set(cmd[1], cmd[2]); if (cmd[1] === M.CACHE_KEY) sets += 1; return { ok: true, json: async () => ({ result: 'OK' }) } }
  }
  if (u.startsWith(M.FRED_CSV_URL)) {
    const q = new URL(u).searchParams; fredCalls.push(q.get('id'))
    assert.ok(q.get('cosd') && !q.get('id').includes(','), '한 번에 한 지표, 시작일 포함')
    if (fredFail.has(q.get('id'))) return { ok: false, status: 503, text: async () => 'down' }
    const flaky = fredFlaky.get(q.get('id'))
    if (flaky) { fredFlaky.set(q.get('id'), flaky - 1); throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }) }
    return { ok: true, status: 200, text: async () => mkCsv(q.get('id'), fredData[q.get('id')]) }
  }
  if (u === M.FOMC_CAL_URL || u === M.CPI_CAL_URL) {
    const kind = u === M.FOMC_CAL_URL ? 'fomc' : 'cpi'; evCalls.push(kind)
    assert.equal(init.headers['User-Agent'], 'asset-dashboard/1.0', '개인 정보 없는 일반 이름으로 받는다')
    const page = kind === 'fomc' ? fedPage : blsPage
    if (typeof page === 'number') return { ok: false, status: page, text: async () => 'Access Denied' }
    return { ok: true, status: 200, text: async () => page }
  }
  throw new Error('unexpected ' + u)
}
process.env.KV_REST_API_URL = 'https://kv.test'
process.env.KV_REST_API_TOKEN = 't'

// 확인 날짜 = 장이 마지막으로 닫힌 뉴욕 평일 — 예약 실행이 늦게 돌아도 그 실행이 볼 날짜가 정해진다
// (2026-12-10: 예전에는 뉴욕 '오늘' 16시 전이면 건너뛰어, 다음 날 새벽·아침에 돈 실행이 모두 before_close 로 끝나 12/04 뒤로 멈췄다)
const thuAfter = Date.parse('2026-11-26T22:30:00Z')       // 목 17:30 ET
assert.equal(M.closedDay(thuAfter), '2026-11-26')
assert.equal(M.closedDay(Date.parse('2026-11-26T15:00:00Z')), '2026-11-25', '평일 16시 전은 그 앞 평일')
assert.equal(M.closedDay(Date.parse('2026-11-28T22:30:00Z')), '2026-11-27', '토요일은 금요일')
assert.equal(M.closedDay(Date.parse('2026-11-29T05:00:00Z')), '2026-11-27', '일요일(뉴욕 0시)도 금요일')
assert.equal(M.closedDay(Date.parse('2026-11-30T15:00:00Z')), '2026-11-27', '월요일 장 마감 전은 금요일')
assert.equal(M.closedDay(Date.parse('2026-12-08T07:56:50Z')), '2026-12-07', '실제로 늦게 돈 실행(화 02:56 ET)은 월요일 장을 본다')
assert.equal(M.closedDay(Date.parse('2026-07-01T20:30:00Z')), '2026-07-01', '서머타임(16:30 EDT)')
assert.doesNotMatch(src, /before_close|'weekend'/, '장 마감 전·주말이라고 건너뛰지 않는다(늦은 실행이 할 일을 잃는다)')
assert.equal(fredCalls.length, 0)

// 첫 확인 — 네 지표 모두 저장
let r = await M.refreshFredCache({ now: thuAfter, fetchImpl: fakeFetch })
assert.equal(r.cacheUpdated, true); assert.equal(sets, 1)
assert.deepEqual([...fredCalls].sort(), [...M.FRED_SERIES].sort())
for (const id of M.FRED_SERIES) assert.equal(r.report[id].status, 'updated')
const first = JSON.parse(kv.get(M.CACHE_KEY))
assert.equal(first.series.DGS10.date, '2026-11-25'); assert.ok(first.series.DGS10.fetchedAt)
// 실행마다 서버 전용 기록을 남긴다 — 지표별 결과·FRED 가 준 최신 날짜(값·비밀값 없음)
let run = JSON.parse(kv.get(M.RUN_KEY))
assert.equal(run.day, '2026-11-26'); assert.equal(run.updated, NS); assert.equal(run.failed, 0); assert.equal(run.force, false); assert.deepEqual(run.retried, [])
assert.deepEqual(run.series.DGS10, { status: 'updated', date: '2026-11-25', latest: '2026-11-25' })
assert.doesNotMatch(kv.get(M.RUN_KEY), /kv\.test|"t"|value/, '기록에 저장소 주소·토큰·값을 담지 않는다')
assert.ok(!['assets', 'ext_data', 'data_freshness'].includes(M.RUN_KEY), '화면용 KV allowlist 밖의 키')

// 같은 날 두 번째 확인은 하지 않는다 · 다음 날 장 마감 전에 늦게 돈 실행도 이미 본 날이면 건너뛴다
fredCalls = []
assert.equal((await M.refreshFredCache({ now: thuAfter + 3600000, fetchImpl: fakeFetch })).skipped, 'already_checked')
assert.equal((await M.refreshFredCache({ now: Date.parse('2026-11-27T15:00:00Z'), fetchImpl: fakeFetch })).skipped, 'already_checked')
assert.equal(fredCalls.length, 0)

// 다음 날 — 관측일이 그대로면 KV 를 다시 쓰지 않는다
const friAfter = Date.parse('2026-11-27T22:30:00Z')
r = await M.refreshFredCache({ now: friAfter, fetchImpl: fakeFetch })
assert.equal(r.cacheUpdated, false); assert.equal(sets, 1, '관측일이 같으면 다시 쓰지 않음')
for (const id of M.FRED_SERIES) assert.equal(r.report[id].status, 'unchanged')
run = JSON.parse(kv.get(M.RUN_KEY))
assert.equal(run.unchanged, NS); assert.equal(run.series.DGS10.latest, '2026-11-25', 'FRED 가 옛 날짜를 줬는지 기록으로 보인다')
assert.match(M.runSummary(run), new RegExp(`^day=2026-11-27 updated=0 unchanged=${NS} failed=0 ms=\\d+$`))
// 토요일 새벽에 늦게 돈 실행 — 금요일은 이미 봤으니 건너뛴다
assert.equal((await M.refreshFredCache({ now: Date.parse('2026-11-28T07:00:00Z'), fetchImpl: fakeFetch })).skipped, 'already_checked')

// 한 지표만 새 날짜 + 한 지표 실패 — 새 것만 바뀌고, 실패한 지표는 지난 값·날짜 유지
fredData.DGS10 = [...fredData.DGS10, ['2026-11-27', 4.2]]
fredData.T10Y2Y = [...fredData.T10Y2Y, ['2026-11-27', 0.6]]
fredFail.add('T10Y2Y')
fredCalls = []
r = await M.refreshFredCache({ now: friAfter, force: true, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(fredCalls.filter(x => x === 'T10Y2Y').length, 2, '빨리 실패한 지표는 한 번만 더 받는다')
run = JSON.parse(kv.get(M.RUN_KEY))
assert.equal(run.failed, 1); assert.deepEqual(run.retried, ['T10Y2Y']); assert.equal(run.force, true)
assert.deepEqual(run.series.T10Y2Y, { status: 'failed', date: '2026-11-25', error: 'fred_http_503' })
assert.match(M.runSummary(run), /failed=1 .*retried=T10Y2Y errors=T10Y2Y:fred_http_503$/)
assert.equal(r.cacheUpdated, true); assert.equal(sets, 2)
assert.equal(r.report.DGS10.status, 'updated'); assert.equal(r.report.T10Y2Y.status, 'failed'); assert.equal(r.report.T10Y2Y.date, '2026-11-25')
const second = JSON.parse(kv.get(M.CACHE_KEY))
assert.equal(second.series.DGS10.date, '2026-11-27'); assert.equal(second.series.DGS10.prevDate, '2026-11-25')
assert.equal(second.series.BAMLH0A0HYM2.fetchedAt, first.series.BAMLH0A0HYM2.fetchedAt, '바뀌지 않은 지표의 받은 시각은 그대로')
assert.equal(second.series.T10Y2Y.date, '2026-11-25', '실패한 지표는 마지막 정상 값')

// 더 오래된 응답은 새 자료를 덮지 않는다
fredFail.clear(); fredData.DGS10 = fredData.DGS10.slice(0, -1)
r = await M.refreshFredCache({ now: friAfter, force: true, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(JSON.parse(kv.get(M.CACHE_KEY)).series.DGS10.date, '2026-11-27')
assert.equal(r.report.T10Y2Y.status, 'updated', '다음 확인에서 실패했던 지표가 채워진다')

// 연결이 한 번 끊긴 지표는 다시 받아 채운다 · 두 번 끊기면 원인 코드와 함께 실패로 남는다
fredData.VIXCLS = [...fredData.VIXCLS, ['2026-11-27', 21]]; fredFlaky.set('VIXCLS', 1)
r = await M.refreshFredCache({ now: friAfter, force: true, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(r.report.VIXCLS.status, 'updated'); assert.deepEqual(JSON.parse(kv.get(M.RUN_KEY)).retried, ['VIXCLS'])
fredData.WALCL = [...fredData.WALCL, ['2026-11-27', 6600000]]; fredFlaky.set('WALCL', 2)
r = await M.refreshFredCache({ now: friAfter, force: true, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(r.report.WALCL.status, 'failed'); assert.equal(r.report.WALCL.error, 'fetch failed (ECONNRESET)')
fredData.WALCL = fredData.WALCL.slice(0, -1)
// 기록 쓰기가 실패해도 갱신은 성공으로 끝난다
runSetFail = true; fredData.DGS2 = [...fredData.DGS2, ['2026-11-27', 3.95]]
r = await M.refreshFredCache({ now: friAfter, force: true, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(r.ok, true); assert.equal(r.report.DGS2.status, 'updated'); assert.equal(JSON.parse(kv.get(M.CACHE_KEY)).series.DGS2.date, '2026-11-27')
runSetFail = false
// 시간 초과는 다시 받지 않는다(함수 제한 20초 안에 끝나야 한다)
assert.match(src, /message !== 'fred_timeout'/)
assert.match(src, /throw controller\.signal\.aborted \? new Error\('fred_timeout'\)/)

// 하나도 못 받은 날은 '오늘 확인함'을 적지 않아 같은 날 예비 실행이 다시 받는다
const monAfter = Date.parse('2026-11-30T23:07:00Z')
for (const id of M.FRED_SERIES) fredFail.add(id)
r = await M.refreshFredCache({ now: monAfter, fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.equal(r.cacheUpdated, false); assert.notEqual(kv.get(M.CHECK_KEY), '2026-11-30', '전부 실패면 확인 표시 안 함')
assert.equal(JSON.parse(kv.get(M.RUN_KEY)).failed, NS)
fredFail.clear(); fredCalls = []
r = await M.refreshFredCache({ now: Date.parse('2026-12-01T01:30:00Z'), fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.ok(!r.skipped && fredCalls.length === NS, '예비 실행이 다시 받는다'); assert.equal(kv.get(M.CHECK_KEY), '2026-11-30')
assert.equal((await M.refreshFredCache({ now: Date.parse('2026-12-01T02:30:00Z'), fetchImpl: fakeFetch })).skipped, 'already_checked')
assert.equal((await M.refreshFredCache({ now: Date.parse('2026-12-01T12:54:00Z'), fetchImpl: fakeFetch })).skipped, 'already_checked', '화요일 아침(뉴욕)에 늦게 돈 실행은 월요일을 이미 봤다')
// 실제로 멈췄던 경우: 수요일 새벽(뉴욕)에 늦게 돈 실행 — 화요일 장을 아직 안 봤으니 받는다
fredCalls = []
r = await M.refreshFredCache({ now: Date.parse('2026-12-02T07:16:00Z'), fetchImpl: fakeFetch, retryDelayMs: 0 })
assert.ok(!r.skipped && fredCalls.length === NS, '다음 날 새벽에 돈 실행도 받는다'); assert.equal(r.day, '2026-12-01'); assert.equal(kv.get(M.CHECK_KEY), '2026-12-01')

// ── 화면용 값 ──
const P = M.macroPayload(JSON.parse(kv.get(M.CACHE_KEY)))
assert.equal(P.success, true); assert.equal(P.t10, 4.2); assert.equal(P.series.DGS10.source, 'FRED · DGS10')
assert.equal(P.series.DGS10.change, +(4.2 - P.series.DGS10.prevValue).toFixed(4))
assert.ok(Number.isFinite(P.curve.min12m) && Number.isFinite(P.credit.ago3m) && Number.isFinite(P.dxy.ago3m))
assert.equal(P.kr10, 4.21, '한국 국고채 10년(월평균) — 국내 가치투자 값 비교')
assert.equal(M.macroPayload(null).success, false, '자료가 없으면 지어내지 않는다')
assert.ok(P.spx && P.spx.close > P.spx.ma200 && P.spx.ma200 > P.spx.ma200ago, '200일선은 마지막 200개 평균, 20거래일 전 평균과 비교')
assert.ok(P.bs.ago6m > P.bs.now && P.fed.now === 3.88 && P.sahm.now === 0.3 && Number.isFinite(P.vix.now))
assert.equal(P.series.SAHMREALTIME.staleDays, 75); assert.equal(P.series.WALCL.staleDays, 14); assert.equal(P.series.DGS10.staleDays, 7)
// 연준 목표범위 — 지금 범위·중간값·마지막으로 바뀐 날(FRED 날짜 = 새 범위가 적용된 날)·방향
assert.deepEqual(J(P.fedTarget), { hi: 4.25, lo: 4.0, mid: 4.125, date: '2026-11-25', changedAt: '2026-10-30', prevHi: 4.0, prevLo: 3.75, dir: 1 })
assert.equal(M.fedTargetOf({}), null, '목표범위가 없으면 지어내지 않는다')
// 미국 물가 — 지난 12개월 상승률(BLS 발표 방식, 계절조정 안 한 지수)과 그 앞 달 상승률
{
  const v = m => cpiRows.find(r => r[0] === m + '-01')[1]
  assert.equal(P.cpi.month, '2026-10'); assert.equal(P.cpi.date, '2026-10-01'); assert.equal(P.series.CPIAUCNS.staleDays, 75)
  assert.equal(P.cpi.yoy, +((v('2026-10') / v('2025-10') - 1) * 100).toFixed(2))
  assert.equal(P.cpi.prevYoy, +((v('2026-09') / v('2025-09') - 1) * 100).toFixed(2))
  assert.ok(P.cpi.yoy > P.cpi.prevYoy - 1 && P.cpi.yoy < 4)
  const short = M.cpiOf({ CPIAUCNS: { id: 'CPIAUCNS', date: '2026-10-01', value: 310, obs: [['2026-09-01', 309], ['2026-10-01', 310]] } })
  assert.equal(short.yoy, null, '12개월 전 달이 없으면 상승률을 비운다')
}
// 지나간 판정 — 마지막 20거래일 저녁마다의 신호등 입력(화면이 '판정이 두 번 이어졌나'를 잰다)
assert.equal(P.hist.length, 20)
assert.equal(P.hist.at(-1).day, '2026-11-27'); assert.equal(P.hist.at(-1).t10, 4.2)
assert.equal(P.hist.at(-2).day, '2026-11-25'); assert.equal(P.hist.at(-2).t10, P.series.DGS10.prevValue, '그날까지의 관측만 쓴다')
assert.deepEqual(J(P.hist.at(-1).series.SP500), { id: 'SP500', date: '2026-11-25', staleDays: 7 }, '지표 날짜를 함께 싣는다(그날 기준 오래됨을 가린다)')
assert.deepEqual(J(P.hist.at(-2).spx), J(P.spx))
assert.ok(P.hist.every((h, k) => k === 0 || h.day > P.hist[k - 1].day) && P.hist.every(h => !('obs' in h)), '날짜순 · 관측 목록은 싣지 않는다')
assert.ok(JSON.stringify(P).length < 60000, '화면이 받는 크기')
// 기준 날짜는 신호등 지표만 — 주말에도 날짜가 찍히는 목표범위는 넣지 않는다
{
  const c = JSON.parse(kv.get(M.CACHE_KEY)); c.series.DFEDTARU = { ...c.series.DFEDTARU, date: '2026-11-29' }
  assert.equal(M.macroPayload(c).asOf, '2026-11-27')
}

// ── 경제 이벤트 일정(2026-12-10 사용자 '일정도 트래킹해서 넣으면 되잖아') — 연준 FOMC 일정표·노동통계국 CPI 발표 일정 ──
assert.equal(M.FOMC_CAL_URL, 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')
assert.equal(M.CPI_CAL_URL, 'https://www.bls.gov/schedule/news_release/cpi.htm')
// 뉴욕 시각 → UTC(서머타임 = 3월 둘째 일요일 ~ 11월 첫째 일요일)
assert.equal(M.easternInstant('2026-12-09', 14, 0), '2026-12-09T19:00:00.000Z')
assert.equal(M.easternInstant('2027-03-10', 8, 30), '2027-03-10T13:30:00.000Z', '2027 서머타임은 3/14 부터')
assert.equal(M.easternInstant('2027-03-17', 14, 0), '2027-03-17T18:00:00.000Z')
assert.equal(M.easternInstant('2027-11-05', 8, 30), '2027-11-05T12:30:00.000Z', '11/7 까지 서머타임')
assert.equal(M.easternInstant('2027-11-10', 8, 30), '2027-11-10T13:30:00.000Z')
// 연준 일정표 — 실제 페이지 꼴을 본뜬 조각: 해마다 'YYYY FOMC Meetings' 아래 달 칸 + 날짜 칸, 지난 회의 뒤 자료 링크,
// 경제 전망(*), 서면 의결·임시 회의(결정 일정 아님), 두 달에 걸친 'Apr/May 30-1', 한 줄 'Jan 30-31',
// 2027년 10월 전략 회의(연준 2026-11-12 발표 — 그 회의는 정책 결정을 발표하지 않는다)
const fomcRow = (month, dates, extra = '') => `<div class="row fomc-meeting"><div class="fomc-meeting__month col-xs-5 col-sm-3 col-md-2"><strong>${month}</strong></div><div class="fomc-meeting__date col-xs-4 col-sm-9 col-md-10 col-lg-1">${dates}</div>${extra}</div>`
const PAST = '<div class="col-xs-12 col-md-4 col-lg-4"><strong>Statement:</strong><br><a href="/s.pdf">PDF</a> | <a href="/s.htm">HTML</a><br><a href="/i.htm">Implementation Note</a></div><div class="col-xs-12 col-md-4 col-lg-2"><a href="/pc.htm">Press Conference</a></div><div class="col-xs-12 col-md-4 col-lg-4">Minutes: <a href="/m.pdf">PDF</a> | <a href="/m.htm">HTML</a><br>(Released February 18, 2026)</div>'
const FOMC_HTML = `<!DOCTYPE html><html lang="en"><head><title>The Fed - Meeting calendars and information</title>
<script>window.x = "<h4>2031 FOMC Meetings</h4>";</script><style>.fomc-meeting{color:red}</style></head><body>
<div id="article"><h3 class="title">Meeting calendars and information</h3>
<!-- <h4>2030 FOMC Meetings</h4><strong>March</strong> 1-2 -->
<p>The FOMC holds eight regularly scheduled meetings during the year and other meetings as needed.</p>
<div class="panel panel-default"><div class="panel-heading"><h4><a id="56135">2026 FOMC Meetings</a></h4></div>
${fomcRow('January', '27-28', '<div class="col-xs-12">Longer-Run Goals and Monetary Policy Strategy</div>' + PAST)}
${fomcRow('March', '17-18*', PAST)}${fomcRow('April', '28-29', PAST)}${fomcRow('June', '16-17*', PAST)}${fomcRow('July', '28-29', PAST)}
${fomcRow('August', '21 (notation vote)')}
${fomcRow('September', '15-16*', PAST)}${fomcRow('October', '27-28', PAST)}
${fomcRow('November', '5', '<div class="col-xs-12">Unscheduled</div>')}
${fomcRow('December', '8-9*', '<div class="col-xs-12 col-md-4 col-lg-4"><strong>Statement:</strong><br><a href="/s.pdf">PDF</a> | <a href="/s.htm">HTML</a></div>')}
<p class="footnote">* Meeting associated with a Summary of Economic Projections.</p></div>
<div class="panel panel-default"><div class="panel-heading"><h4><a id="2027">2027 FOMC Meetings</a></h4></div>
${fomcRow('January', '26-27')}${fomcRow('March', '16-17*')}${fomcRow('April', '27-28')}${fomcRow('June', '8-9*')}${fomcRow('July', '27-28')}${fomcRow('September', '14-15*')}
${fomcRow('October', '26-27', '<div class="col-xs-12 col-md-4"><p>Monetary Policy Strategy Meeting</p></div>')}
${fomcRow('November', '16-17*')}
<p>Each meeting date is tentative until confirmed at the meeting immediately preceding it.</p></div>
<div class="panel panel-default"><div class="panel-heading"><h4>2024 FOMC Meetings</h4></div>
<p><strong>Jan</strong> 30-31</p>${fomcRow('Apr/May', '30-1', PAST)}${fomcRow('Dec', '17-18*', PAST)}</div>
<div id="lastUpdate">Last Update: November 12, 2026</div></div></body></html>`
{
  const rows = J(M.parseFomcCalendar(FOMC_HTML))
  assert.deepEqual(rows.map(r => r[1]), ['2024-01-31', '2024-05-01', '2024-12-18',
    '2026-01-28', '2026-03-18', '2026-04-29', '2026-06-17', '2026-07-29', '2026-09-16', '2026-10-28', '2026-12-09',
    '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17'],
  '결정일 = 둘째 날 · 서면 의결·임시 회의·전략 회의는 뺀다 · 1월 성명 링크의 Strategy 에는 걸리지 않는다 · 주석·스크립트 속 글자는 읽지 않는다')
  assert.deepEqual(rows.find(r => r[1] === '2026-12-09'), ['fomc', '2026-12-09', '2026-12-09T19:00:00.000Z'], '결정 발표 14:00(뉴욕)')
  assert.deepEqual(rows.find(r => r[1] === '2027-06-09'), ['fomc', '2027-06-09', '2027-06-09T18:00:00.000Z'])
  assert.deepEqual(J(M.parseFomcCalendar('<h4>2030 FOMC Meetings</h4><div><strong>Dec/Jan</strong></div><div>31-1</div><p><strong>March</strong> 16-17*</p><p>Sept 21-22</p>')).map(r => r[1]),
    ['2030-03-17', '2030-09-22', '2031-01-01'], '해를 넘는 회의(다음 해 1/1) · 한 줄에 달과 날짜 · Sept 줄임 · 결정일 순')
}
// 노동통계국 CPI 발표 일정 — 표(참고 달 | 발표일 | 발표 시각). 취소된 달·각주·다른 표는 건너뛴다.
const cpiTr = (ref, rel, time = '08:30 AM', th = false) => `<tr>${th ? `<th scope="row">${ref}</th>` : `<td>${ref}</td>`}<td>${rel}</td><td>${time}</td></tr>`
const CPI_ROWS = [['October 2026', 'Nov. 10, 2026'], ['November 2026', 'Dec. 10, 2026'], ['December 2026', 'Jan. 13, 2027'], ['January 2027', 'Feb. 11, 2027'], ['February 2027', 'Mar. 10, 2027'], ['March 2027', 'Apr. 13, 2027'], ['April 2027', 'May 12, 2027'],
  ['May 2027', 'June 10, 2027'], ['June 2027', 'Jul. 14, 2027'], ['July 2027', 'Aug. 11, 2027'], ['August 2027', 'Sept. 14, 2027'], ['September 2027', 'Oct. 14, 2027'], ['October 2027', 'Nov. 10, 2027'], ['November 2027', 'Dec. 10, 2027']]
const CPI_HTML = `<!DOCTYPE html><html><head><title>Schedule of Releases for the Consumer Price Index</title></head><body>
<div id="bodytext"><h1>Schedule of Releases for the Consumer Price Index</h1>
<table class="release-list"><thead><tr><th>Reference Month</th><th>Release Date</th><th>Release Time</th></tr></thead><tbody>
${cpiTr('October 2025', 'Cancelled<sup>(1)</sup>', '')}
${CPI_ROWS.map(([ref, rel], k) => cpiTr(ref, rel, ref === 'November 2026' ? '08:30&nbsp;AM' : ref === 'August 2027' ? '8:30 a.m.' : '08:30 AM', k === 1)).join('\n')}
</tbody></table><p>(1) Not published.</p>
<table><tr><td>Last Modified Date: November 20, 2026</td></tr></table></div></body></html>`
{
  const rows = J(M.parseCpiSchedule(CPI_HTML))
  assert.equal(rows.length, 14, '취소된 달은 건너뛴다')
  assert.deepEqual(rows[1], ['cpi', '2026-12-10', '2026-12-10T13:30:00.000Z', '2026-11'], '08:30(뉴욕) · 어느 달 자료인지')
  assert.deepEqual(rows.find(r => r[3] === '2027-03'), ['cpi', '2027-04-13', '2027-04-13T12:30:00.000Z', '2027-03'], '서머타임')
  assert.deepEqual(rows.find(r => r[3] === '2027-08'), ['cpi', '2027-09-14', '2027-09-14T12:30:00.000Z', '2027-08'], 'Sept. · a.m. 꼴')
  assert.deepEqual(rows.at(-1), ['cpi', '2027-12-10', '2027-12-10T13:30:00.000Z', '2027-11'])
}
// 읽은 목록 검사 — 형식이 바뀌어 엉뚱한 줄을 읽으면 저장하지 않는다
{
  const now = Date.parse('2026-12-10T12:00:00Z')
  const fomc = M.checkEventRows('fomc', M.parseFomcCalendar(FOMC_HTML), now)
  assert.deepEqual(J(fomc).map(r => r[1]), ['2026-09-16', '2026-10-28', '2026-12-09', '2027-01-27', '2027-03-17', '2027-04-28', '2027-06-09', '2027-07-28', '2027-09-15', '2027-11-17'], '120일 전부터 3년 뒤까지만')
  assert.throws(() => M.checkEventRows('fomc', M.parseFomcCalendar('<html><body><h1>Access Denied</h1></body></html>'), now), /fomc_too_few/)
  assert.equal(M.checkEventRows('fomc', M.parseFomcCalendar(FOMC_HTML), Date.parse('2027-08-01T00:00:00Z')).length, 5, '다음 해 일정이 아직 없어도 남은 회의가 둘이면 받는다')
  assert.throws(() => M.checkEventRows('fomc', M.parseFomcCalendar(FOMC_HTML), Date.parse('2027-10-01T00:00:00Z')), /fomc_too_few/, '앞으로 남은 회의가 하나면 거부')
  assert.throws(() => M.checkEventRows('fomc', [...fomc, ['fomc', '2026-12-16', '2026-12-16T19:00:00.000Z']].sort((a, b) => a[1] < b[1] ? -1 : 1), now), /fomc_too_close/)
  const cpi = M.parseCpiSchedule(CPI_HTML)
  assert.equal(M.checkEventRows('cpi', cpi, now).length, 14)
  assert.throws(() => M.checkEventRows('cpi', cpi.map(r => [...r.slice(0, 3), '2026-01']), now), /cpi_bad_month/, '참고 달과 발표일이 안 맞으면 거부')
  assert.throws(() => M.checkEventRows('cpi', cpi.slice(0, 3), now), /cpi_too_few/)
}
// 하루 한 번 받아 KV(macro_events)에 — 종류마다 따로, 못 받은 쪽은 마지막 목록을 지키고 다음 실행이 다시 받는다
{
  fedPage = FOMC_HTML; blsPage = CPI_HTML; evCalls = []
  const T0 = Date.parse('2026-12-10T12:00:00Z')
  let er = await M.refreshEventCalendar({ now: T0, fetchImpl: fakeFetch })
  assert.equal(er.ok, true); assert.deepEqual([...evCalls].sort(), ['cpi', 'fomc'])
  assert.deepEqual(J(er.report), { fomc: { status: 'updated', count: 10, last: '2027-11-17' }, cpi: { status: 'updated', count: 14, last: '2027-12-10' } })
  let st = JSON.parse(kv.get(M.EVENTS_KEY))
  assert.equal(st.v, 1); assert.equal(st.fomc.fetchedAt, new Date(T0).toISOString()); assert.ok(!st.fomc.list.some(r => r[1] === '2027-10-27'), '전략 회의는 결정 일정이 아니다')
  assert.ok(!['assets', 'ext_data', 'data_freshness'].includes(M.EVENTS_KEY), '화면용 KV allowlist 밖의 키(브라우저는 /api/macro 로만 받는다)')
  evCalls = []
  assert.equal((await M.refreshEventCalendar({ now: T0 + 3600000, fetchImpl: fakeFetch })).skipped, 'fresh'); assert.equal(evCalls.length, 0, '20시간 안에는 다시 받지 않는다')
  // 다음 날 — 노동통계국이 막으면 CPI 는 지난 목록 그대로 + 오류, 연준은 다시 받아 그대로
  blsPage = 403
  er = await M.refreshEventCalendar({ now: T0 + 21 * 3600000, fetchImpl: fakeFetch })
  assert.equal(er.ok, false); assert.equal(er.report.fomc.status, 'unchanged')
  assert.deepEqual(J(er.report.cpi), { status: 'failed', count: 14, last: '2027-12-10', error: 'http_403' })
  st = JSON.parse(kv.get(M.EVENTS_KEY))
  assert.equal(st.cpi.list.length, 14); assert.equal(st.cpi.fetchedAt, new Date(T0).toISOString()); assert.equal(st.cpi.error, 'http_403')
  assert.equal(st.fomc.fetchedAt, new Date(T0 + 21 * 3600000).toISOString())
  // 한 시간 뒤 다른 예약 실행 — 연준은 방금 받았으니 건너뛰고 CPI 만 다시 받는다
  blsPage = CPI_HTML; evCalls = []
  er = await M.refreshEventCalendar({ now: T0 + 22 * 3600000, fetchImpl: fakeFetch })
  assert.deepEqual(evCalls, ['cpi']); assert.equal(er.ok, true); assert.equal(er.report.fomc.status, 'fresh'); assert.equal(er.report.cpi.status, 'unchanged')
  assert.equal(JSON.parse(kv.get(M.EVENTS_KEY)).cpi.error, undefined, '다시 받으면 오류 표시를 지운다')
  // 연준 페이지 꼴이 바뀌어 읽은 줄이 모자라면 — 저장된 목록을 지킨다
  fedPage = '<html><body><h1>Meeting calendars and information</h1><p>New layout</p></body></html>'
  er = await M.refreshEventCalendar({ now: T0 + 48 * 3600000, fetchImpl: fakeFetch })
  assert.deepEqual(J(er.report.fomc), { status: 'failed', count: 10, last: '2027-11-17', error: 'fomc_too_few' })
  assert.equal(JSON.parse(kv.get(M.EVENTS_KEY)).fomc.list.length, 10)
  fedPage = FOMC_HTML; evCalls = []
  er = await M.refreshEventCalendar({ now: T0 + 48 * 3600000 + 60000, force: true, fetchImpl: fakeFetch })
  assert.deepEqual([...evCalls].sort(), ['cpi', 'fomc'], 'force 는 둘 다 다시 받는다(손으로 돌릴 때)'); assert.equal(er.ok, true)
  // 한 번도 못 받았으면 화면에 주지 않는다(화면이 내장 일정을 쓴다)
  const m0 = M.mergeEvents(null, { fomc: new Error('http_403'), cpi: new Error('timeout') }, '2026-12-10T00:00:00.000Z')
  assert.equal(m0.ok, 0); assert.equal(m0.failed, 2)
  assert.deepEqual(J(m0.store.fomc), { list: [], fetchedAt: null, checkedAt: '2026-12-10T00:00:00.000Z', error: 'http_403' })
  assert.equal(M.eventsPayload(m0.store), null)
  assert.equal(M.eventsPayload(null), null)
  // 화면에 주는 꼴 — 두 종류를 발표 시각 순으로 + 받은 시각
  st = JSON.parse(kv.get(M.EVENTS_KEY))
  const EP = J(M.eventsPayload(st))
  assert.deepEqual(Object.keys(EP).sort(), ['list', 'sources'])
  assert.deepEqual(EP.sources, { fomc: { fetchedAt: st.fomc.fetchedAt, count: 10 }, cpi: { fetchedAt: st.cpi.fetchedAt, count: 14 } })
  assert.equal(EP.list.length, 24); assert.ok(EP.list.every((r, k) => k === 0 || r[2] >= EP.list[k - 1][2]), '발표 시각 순')
  assert.deepEqual(J(M.macroPayload(JSON.parse(kv.get(M.CACHE_KEY)), st).events), EP)
  assert.equal(M.macroPayload(JSON.parse(kv.get(M.CACHE_KEY))).events, null)
  // CPI 하나만 받은 상태 — 받은 종류만 준다
  assert.deepEqual(Object.keys(M.eventsPayload({ v: 1, cpi: st.cpi, fomc: { list: [], fetchedAt: null, checkedAt: 'x', error: 'http_403' } }).sources), ['cpi'])
}

// ── 한국은행 ECOS(2026-12-11 사용자 — 인증키를 리포 시크릿 ECOS_API_KEY 로 넣음): 기준금리·한국 CPI ──
// 키가 주소에 들어가므로 주소·키를 저장본·로그·오류 글·확인 결과에 남기지 않는다. 키가 없는 곳(Vercel 예약 실행)은 건너뛴다.
{
  delete process.env.ECOS_API_KEY   // 테스트는 가짜 키만 — 셸에 진짜 키가 있어도 쓰지 않는다
  const KEY = 'ECOSTESTKEY0123456789'
  const T = Date.parse('2026-11-20T23:00:00Z')   // 한국 11/21(토) 08:00
  assert.deepEqual(J(M.BOK_SERIES.KRBASE), { stat: '722Y001', item: '0101000', cycle: 'D', name: '한국은행 기준금리', min: 0, max: 20, rows: 20 })
  assert.deepEqual(J([M.BOK_SERIES.KRCPI.stat, M.BOK_SERIES.KRCPI.cycle, M.BOK_SERIES.KRCPI.item]), ['901Y009', 'M', '0'])
  // 받을 기간 — 한국 날짜로 일 자료 400일·월 자료 30달(12개월 전 달과 그 앞 달까지)
  assert.deepEqual(J(M.ecosRange('KRBASE', T)), ['20251017', '20261121'])
  assert.deepEqual(J(M.ecosRange('KRCPI', T)), ['202405', '202611'])
  assert.deepEqual(J(M.ecosRange('KRCPI', Date.parse('2027-01-10T00:00:00Z'))), ['202407', '202701'])
  assert.equal(M.ecosUrl('KRBASE', 'a/b c', T), 'https://ecos.bok.or.kr/api/StatisticSearch/a%2Fb%20c/json/kr/1/1000/722Y001/D/20251017/20261121/0101000', '키는 주소 한 칸(인코딩)')
  assert.equal(M.hideKey(`x ${KEY} y`, KEY), 'x *** y'); assert.equal(M.hideKey('a%2Fb and a/b', 'a/b'), '*** and ***'); assert.equal(M.hideKey('x', ''), 'x')
  // 응답 읽기 — RESULT(인증키 오류·자료 없음)는 그 코드로 거부, 다른 통계표·항목·빈 값·꼴이 틀린 날짜는 버리고, 줄 수·값 범위가 이상하면 거부
  const row = (t, v, more = {}) => ({ STAT_CODE: '722Y001', ITEM_CODE1: '0101000', TIME: t, DATA_VALUE: v, ...more })
  const days = n => Array.from({ length: n }, (_, k) => row(`202611${String(k + 1).padStart(2, '0')}`, '2.5'))
  assert.equal(M.parseEcos({ StatisticSearch: { row: days(20) } }, 'KRBASE').length, 20)
  assert.throws(() => M.parseEcos({ RESULT: { CODE: 'INFO-100', MESSAGE: '인증키가 유효하지 않습니다.' } }, 'KRBASE'), /^Error: ecos_INFO-100$/)
  assert.throws(() => M.parseEcos({ foo: 1 }, 'KRBASE'), /ecos_bad_body/)
  assert.throws(() => M.parseEcos({ StatisticSearch: { row: days(19) } }, 'KRBASE'), /ecos_too_few/)
  assert.throws(() => M.parseEcos({ StatisticSearch: { row: [...days(20), row('20261121', '25')] } }, 'KRBASE'), /ecos_bad_value/, '기준금리 25% 같은 값은 거부')
  const mixed = [...days(20), row('20261121', '9', { ITEM_CODE1: '0102000' }), row('20261122', ''), row('20261123', 'x'), row('2026112', '2.5'), row('20261124', '2.5', { STAT_CODE: '817Y002' })]
  assert.deepEqual(J(M.parseEcos({ StatisticSearch: { row: mixed } }, 'KRBASE').slice(-1)), [['2026-11-20', 2.5]])
  const mrows = Array.from({ length: 13 }, (_, k) => ({ STAT_CODE: '901Y009', ITEM_CODE1: '0', TIME: `${2025 + Math.floor(k / 12)}${String(k % 12 + 1).padStart(2, '0')}`, DATA_VALUE: String(110 + k) }))
  assert.deepEqual(J(M.parseEcos({ StatisticSearch: { row: mrows } }, 'KRCPI').map(o => o[0]).slice(0, 2)), ['2025-01-01', '2025-02-01'], '월 자료는 그달 1일')

  // 가상 자료 — 기준금리 2.75% → 2025-11-27 2.50% → 2026-11-19 2.25%(가상 인하), 소비자물가지수 2024-05~2026-10 달마다 0.2씩
  const dayList = (from, to) => { const out = []; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10)); return out }
  ecosRows.KRBASE = dayList('2025-06-01', '2026-11-20').map(d => [d, d >= '2026-11-19' ? 2.25 : d >= '2025-11-27' ? 2.5 : 2.75])
  ecosRows.KRCPI = Array.from({ length: 30 }, (_, k) => [`${2024 + Math.floor((4 + k) / 12)}-${String((4 + k) % 12 + 1).padStart(2, '0')}-01`, +(110 + k * 0.2).toFixed(2)])

  // 키가 없으면 아무것도 부르지 않고 건너뛴다
  assert.deepEqual(J(await M.refreshBokCache({ now: T, fetchImpl: fakeFetch })), { ok: true, skipped: 'no_key' })
  assert.deepEqual(J(await M.refreshBokCache({ now: T, fetchImpl: fakeFetch, key: '  ' })), { ok: true, skipped: 'no_key' })
  assert.equal(ecosCalls.length, 0); assert.equal(kv.has(M.BOK_KEY), false)
  assert.equal((await M.probeBok('KRBASE', T, fakeFetch, '')).error, 'no_key')

  // 첫 받기 — 두 지표 저장, 로그에는 상태·날짜만
  const logs = [], cap = { log: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) }
  const MB = load(cap)
  let br = await MB.refreshBokCache({ now: T, fetchImpl: fakeFetch, key: KEY })
  assert.equal(br.ok, true)
  assert.deepEqual(J(br.report), { KRBASE: { status: 'updated', date: '2026-11-20', value: 2.25 }, KRCPI: { status: 'updated', date: '2026-10-01', value: 115.8 } })
  assert.deepEqual(J(ecosCalls.map(c => [c.svc, c.key, c.stat, c.cycle, c.a, c.b, c.item]).sort()), [['StatisticSearch', KEY, '722Y001', 'D', '20251017', '20261121', '0101000'], ['StatisticSearch', KEY, '901Y009', 'M', '202405', '202611', '0']])
  let bs = JSON.parse(kv.get(M.BOK_KEY))
  assert.equal(bs.series.KRBASE.obs.length, 400); assert.equal(bs.series.KRCPI.obs.length, 30)
  assert.deepEqual(J(MB.krRateOf(bs)), { now: 2.25, date: '2026-11-20', changedAt: '2026-11-19', prev: 2.5, dir: -1, seenAt: '2026-11-19T00:00:00+09:00', fetchedAt: new Date(T).toISOString(), source: '한국은행 ECOS · 722Y001' })
  assert.equal(bs.series.KRCPI.seenAt, undefined, '월 자료에는 처음 본 때를 두지 않는다')
  const kc = J(MB.krCpiOf(bs))
  assert.equal(kc.month, '2026-10'); assert.equal(kc.yoy, +((115.8 / 113.4 - 1) * 100).toFixed(2)); assert.equal(kc.prevYoy, +((115.6 / 113.2 - 1) * 100).toFixed(2)); assert.equal(kc.source, '한국은행 ECOS · 901Y009')
  assert.ok(!kv.get(M.BOK_KEY).includes(KEY), '저장본에 키 없음')
  assert.equal(logs.at(-1), '[Macro BOK refresh] KRBASE=updated(2026-11-20) KRCPI=updated(2026-10-01)')
  // 20시간 안에는 다시 받지 않는다
  ecosCalls = []
  assert.deepEqual(J(await MB.refreshBokCache({ now: T + 3600000, fetchImpl: fakeFetch, key: KEY })), { ok: true, skipped: 'fresh' }); assert.equal(ecosCalls.length, 0)
  // 21시간 뒤 — 금리는 주소가 든 연결 오류(원문을 버린다), 물가는 서버 오류: 둘 다 마지막 정상 값을 지키고 오류만 적는다
  ecosFail.set('KRBASE', 'throw'); ecosFail.set('KRCPI', 500); ecosCalls = []
  br = await MB.refreshBokCache({ now: T + 21 * 3600000, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.equal(br.ok, false)
  assert.equal(ecosCalls.length, 4, '연결 실패·5xx 는 한 번 더 부른다'); assert.deepEqual(J(br.retried), ['KRBASE', 'KRCPI'])
  assert.equal(br.soft, true, '연결 문제뿐이고 사흘 안에 받은 값이 있으면 soft(배치가 빨갛게 하지 않는다)')
  assert.equal(logs.at(-1), '[Macro BOK refresh] KRBASE=failed(2026-11-20 ecos_fetch_failed ECONNRESET) KRCPI=failed(2026-10-01 ecos_http_500) retried=KRBASE,KRCPI soft')
  assert.deepEqual(J(br.report), { KRBASE: { status: 'failed', date: '2026-11-20', error: 'ecos_fetch_failed ECONNRESET' }, KRCPI: { status: 'failed', date: '2026-10-01', error: 'ecos_http_500' } })
  bs = JSON.parse(kv.get(M.BOK_KEY))
  assert.equal(bs.series.KRBASE.obs.length, 400); assert.equal(bs.series.KRBASE.fetchedAt, new Date(T).toISOString()); assert.equal(MB.krRateOf(bs).now, 2.25, '실패해도 화면은 마지막 정상 값')
  // 다음 실행이 다시 받는다(마지막으로 받은 지 20시간이 넘었으므로) — 일 자료는 기간이 하루 밀려 새로 쓰고, 월 자료는 같다
  ecosFail.clear(); ecosCalls = []
  br = await MB.refreshBokCache({ now: T + 22 * 3600000, fetchImpl: fakeFetch, key: KEY })
  assert.equal(br.ok, true); assert.equal(ecosCalls.length, 2); assert.deepEqual(J([br.report.KRBASE.status, br.report.KRCPI.status]), ['updated', 'unchanged'])
  assert.equal(JSON.parse(kv.get(M.BOK_KEY)).series.KRBASE.error, undefined, '받으면 오류를 지운다')
  // 더 오래된 응답(마지막 날짜가 저장본보다 앞)은 덮지 않는다 · 안 받은 지표는 그대로
  const keep = MB.mergeBok(JSON.parse(kv.get(M.BOK_KEY)), { KRBASE: [['2026-11-01', 3.0]] }, '2026-11-23T00:00:00.000Z')
  assert.deepEqual(J([keep.report.KRBASE.status, keep.store.series.KRBASE.date, keep.report.KRCPI.status]), ['unchanged', '2026-11-20', 'fresh'])
  // 손으로 돌릴 때(force) — 20시간 안이어도 받는다
  ecosCalls = []
  br = await MB.refreshBokCache({ now: T + 22 * 3600000 + 60000, force: true, fetchImpl: fakeFetch, key: KEY }); assert.equal(ecosCalls.length, 2); assert.equal(br.ok, true)
  assert.deepEqual(J([br.retried, br.soft]), [[], false])
  // 한 번만 연결 시간 초과(2026-12-11 운영 첫 실행 — 한 러너가 두 통계 모두 10초 안에 연결하지 못했고 다른 러너는 바로 받았다) → 잠깐 뒤 다시 불러 받는다
  const T2 = T + 43 * 3600000
  ecosFail.set('KRBASE', 'once'); ecosFail.set('KRCPI', 'once'); ecosCalls = []
  br = await MB.refreshBokCache({ now: T2, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.equal(br.ok, true); assert.equal(ecosCalls.length, 4); assert.deepEqual(J(br.retried), ['KRBASE', 'KRCPI']); assert.equal(br.soft, false)
  assert.ok(Object.values(br.report).every(x => x.status !== 'failed')); assert.match(logs.at(-1), / retried=KRBASE,KRCPI$/)
  // 인증키·응답 꼴 오류는 다시 부르지 않고, 사흘 안 값이 있어도 soft 가 아니다(빨갛게 드러낸다)
  ecosFail.set('KRBASE', 'throw'); ecosFail.set('KRCPI', { RESULT: { CODE: 'INFO-100', MESSAGE: '인증키가 유효하지 않습니다.' } }); ecosCalls = []
  br = await MB.refreshBokCache({ now: T2 + 21 * 3600000, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.deepEqual(J([ecosCalls.length, br.retried, br.soft]), [3, ['KRBASE'], false])
  // 연결 문제여도 마지막으로 받은 지 사흘이 넘으면 soft 가 아니다(오래 못 받은 것은 드러낸다)
  ecosFail.set('KRCPI', 'throw')
  br = await MB.refreshBokCache({ now: T2 + 73 * 3600000, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.deepEqual(J([br.ok, br.soft]), [false, false])
  br = await MB.refreshBokCache({ now: T2 + 71 * 3600000, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.deepEqual(J([br.ok, br.soft]), [false, true], '사흘 안이면 soft')
  ecosFail.clear()
  // 키가 어디에도 남지 않았다 — 저장본·로그(주소도)
  assert.ok(!kv.get(M.BOK_KEY).includes(KEY)); assert.ok(logs.length >= 4 && logs.every(l => !l.includes(KEY) && !l.includes('ecos.bok.or.kr')), logs.join('\n'))
  // 화면에 주는 꼴 — macroPayload 에 krRate·krCpi, 한국은행 자료가 없으면 null(지어내지 않는다)
  const P5 = J(MB.macroPayload(JSON.parse(kv.get(M.CACHE_KEY)), null, JSON.parse(kv.get(M.BOK_KEY))))
  assert.equal(P5.krRate.now, 2.25); assert.equal(P5.krRate.changedAt, '2026-11-19'); assert.equal(P5.krCpi.month, '2026-10')
  assert.deepEqual(J([M.macroPayload(JSON.parse(kv.get(M.CACHE_KEY))).krRate, M.macroPayload(JSON.parse(kv.get(M.CACHE_KEY))).krCpi]), [null, null])
  // 손으로 돌리는 확인(저장 안 함) — 받은 줄·화면 값, 실패하면 이름이 맞는 항목 목록(항목 코드가 틀렸을 때 고칠 값). 키·주소는 돌려주지 않는다
  const before = kv.get(M.BOK_KEY)
  const pb = J(await MB.probeBok('KRBASE', T, fakeFetch, KEY))
  assert.equal(pb.rows, 400); assert.deepEqual(pb.first, ['2025-10-17', 2.75]); assert.equal(pb.last.length, 3); assert.equal(pb.view.changedAt, '2026-11-19'); assert.equal(pb.error, null); assert.equal(pb.code, '722Y001/D/0101000')
  ecosFail.set('KRCPI', { RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } })
  const pc = J(await MB.probeBok('KRCPI', T, fakeFetch, KEY))
  assert.equal(pc.error, 'ecos_INFO-200'); assert.deepEqual(pc.items, [['T0', '총지수', 'M', '196501', '202611']]); assert.equal(pc.view, null)
  assert.equal(kv.get(M.BOK_KEY), before, '확인은 KV 를 쓰지 않는다'); assert.ok(!JSON.stringify([pb, pc]).includes(KEY))
  // 인증키가 틀리면(INFO-100) 저장본이 없는 첫 실행은 빈 항목 + 오류 — 화면은 '—', 다음 실행이 다시 받는다
  kv.delete(M.BOK_KEY)
  const bad = { RESULT: { CODE: 'INFO-100', MESSAGE: '인증키가 유효하지 않습니다. 인증키를 확인하십시오!' } }
  ecosFail.set('KRBASE', bad); ecosFail.set('KRCPI', bad); ecosCalls = []
  br = await MB.refreshBokCache({ now: T, fetchImpl: fakeFetch, key: KEY })
  assert.equal(br.ok, false); assert.deepEqual(J(Object.values(br.report).map(x => x.error)), ['ecos_INFO-100', 'ecos_INFO-100'])
  assert.deepEqual(J([ecosCalls.length, br.retried, br.soft]), [2, [], false], '인증키 오류는 다시 부르지 않고 빨갛게')
  ecosFail.set('KRBASE', 'throw'); ecosFail.set('KRCPI', 'throw')
  br = await MB.refreshBokCache({ now: T, fetchImpl: fakeFetch, key: KEY, retryDelayMs: 0 })
  assert.deepEqual(J([br.ok, br.soft]), [false, false], '받은 값이 없는 첫 실행의 연결 실패는 soft 가 아니다')
  ecosFail.set('KRBASE', bad); ecosFail.set('KRCPI', bad)
  br = await MB.refreshBokCache({ now: T, fetchImpl: fakeFetch, key: KEY })
  bs = JSON.parse(kv.get(M.BOK_KEY)); assert.deepEqual(J([MB.krRateOf(bs), MB.krCpiOf(bs)]), [null, null])
  ecosFail.clear(); ecosCalls = []
  br = await MB.refreshBokCache({ now: T + 60000, fetchImpl: fakeFetch, key: KEY })
  assert.equal(br.ok, true); assert.equal(ecosCalls.length, 2, '빈 항목은 20시간 안이어도 다시 받는다')
  // 결정을 처음 본 때(seenAt) — ECOS 일 자료는 2~3일 늦게 들어와(2026-12-11 실제 확인) 화면이 '결정이 보인 날'로 트리거 기간을 잰다.
  // 처음 받을 때는 바뀐 날(지난 결정을 새 결정으로 보지 않는다), 같은 변화는 처음 본 때 그대로, 새 변화가 보이면 그때.
  const rate = (from, to, f) => dayList(from, to).map(d => [d, f(d)])
  const s1 = MB.mergeBok(null, { KRBASE: rate('2026-10-01', '2026-11-20', d => d >= '2026-11-19' ? 2.25 : 2.5) }, '2026-11-21T00:00:00.000Z').store
  assert.equal(s1.series.KRBASE.seenAt, '2026-11-19T00:00:00+09:00')
  const s2 = MB.mergeBok(s1, { KRBASE: rate('2026-10-02', '2026-11-21', d => d >= '2026-11-19' ? 2.25 : 2.5) }, '2026-11-22T00:00:00.000Z').store
  assert.equal(s2.series.KRBASE.seenAt, '2026-11-19T00:00:00+09:00', '같은 변화(기간만 밀림)는 그대로')
  const up = rate('2026-10-05', '2026-11-26', d => d >= '2026-11-26' ? 2.5 : d >= '2026-11-19' ? 2.25 : 2.5)
  const s3 = MB.mergeBok(s2, { KRBASE: up }, '2026-11-30T00:30:00.000Z').store
  assert.equal(s3.series.KRBASE.seenAt, '2026-11-30T00:30:00.000Z', '새 변화(11/26 인상)가 보인 때')
  assert.deepEqual(J([MB.krRateOf(s3).changedAt, MB.krRateOf(s3).dir, MB.krRateOf(s3).prev, MB.krRateOf(s3).seenAt]), ['2026-11-26', 1, 2.25, '2026-11-30T00:30:00.000Z'])
  assert.equal(MB.mergeBok(s3, { KRBASE: [['2026-11-01', 9]] }, 'x').store.series.KRBASE.seenAt, '2026-11-30T00:30:00.000Z', '더 오래된 응답은 그대로')
  const empty = { v: 1, series: { KRBASE: { ...s3.series.KRBASE, obs: [], date: null, seenAt: null } } }
  assert.equal(MB.mergeBok(empty, { KRBASE: up }, '2026-12-01T00:00:00.000Z').store.series.KRBASE.seenAt, '2026-11-26T00:00:00+09:00', '빈 항목 뒤 처음 받는 것도 바뀐 날')
  assert.equal(MB.mergeBok(null, { KRBASE: rate('2026-10-01', '2026-11-20', () => 2.5) }, 'x').store.series.KRBASE.seenAt, null, '변화가 없으면 없음')
  assert.equal(MB.krRateOf(MB.mergeBok(null, { KRBASE: rate('2026-10-01', '2026-11-20', () => 2.5) }, 'x').store).seenAt, null)
}

// ── HTTP: 세션 GET 은 KV 만 읽고, 예약 실행만 FRED 를 부른다 ──
process.env.SESSION_SECRET = 'test-session-secret-that-is-long-enough'
process.env.CRON_SECRET = 'cron-test-secret'
const cookie = authHelper.sessionCookie(authHelper.createSessionValue().value).split(';')[0]
const savedFetch = globalThis.fetch
globalThis.fetch = async (u, i) => { if (String(u).startsWith(M.FRED_CSV_URL) || u === M.FOMC_CAL_URL || u === M.CPI_CAL_URL || String(u).startsWith('https://ecos.bok.or.kr')) throw new Error('browser path must not call FRED, event pages or ECOS'); return fakeFetch(u, i) }
try {
  const M2 = load()
  let res = recorder(); await M2.default({ method: 'GET', headers: {}, query: {} }, res); assert.equal(res.statusCode, 401)
  res = recorder(); await M2.default({ method: 'GET', headers: { authorization: 'Bearer wrong' }, query: {} }, res); assert.equal(res.statusCode, 401)
  res = recorder(); await M2.default({ method: 'GET', headers: { cookie }, query: { refresh: '1' } }, res)
  assert.equal(res.statusCode, 200); assert.equal(res.body.success, true); assert.equal(res.body.series.BAMLH0A0HYM2.source, 'FRED · BAMLH0A0HYM2')
  assert.equal(res.body.events.list.length, 24, '받아 둔 경제 이벤트 일정을 함께 준다')
  assert.equal(res.body.krRate.now, 2.25, '받아 둔 한국은행 기준금리를 함께 준다'); assert.equal(res.body.krCpi.month, '2026-10')
  globalThis.fetch = fakeFetch
  res = recorder(); await M2.default({ method: 'GET', headers: { authorization: 'Bearer cron-test-secret' }, query: {} }, res)
  assert.equal(res.statusCode, 200); assert.equal(res.body.ok, true); assert.ok('events' in res.body, '예약 실행이 일정도 받는다')
  assert.deepEqual(J(res.body.bok), { ok: true, skipped: 'no_key' }, '키가 없는 곳(Vercel 예약 실행)은 한국은행을 건너뛴다')
  // 일정 저장소를 못 읽어도 FRED 결과는 그대로 돌려준다
  globalThis.fetch = async (u, i) => { if (String(u).startsWith('https://kv.test') && JSON.parse(i.body)[1] === M.EVENTS_KEY) return { ok: false, status: 500, json: async () => ({}) }; return fakeFetch(u, i) }
  res = recorder(); await M2.default({ method: 'GET', headers: { authorization: 'Bearer cron-test-secret' }, query: {} }, res)
  assert.equal(res.statusCode, 200); assert.equal(res.body.ok, true); assert.deepEqual(J(res.body.events), { ok: false })
  // 세션 GET 도 — 일정만 못 읽으면 일정 없이(화면은 내장 일정)
  delete process.env.CRON_SECRET
  res = recorder(); await M2.default({ method: 'GET', headers: { cookie }, query: {} }, res)
  assert.equal(res.statusCode, 200); assert.equal(res.body.success, true); assert.equal(res.body.events, null)
} finally { globalThis.fetch = savedFetch; delete process.env.CRON_SECRET }

// ── vercel.json: 함수 제한시간·평일 예약 실행(UTC 22:30 = 뉴욕 장 마감 뒤) ──
const vj = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
assert.ok(vj.functions['api/macro.ts'].maxDuration <= 60)
// 두 번째는 같은 뉴욕 날짜 저녁 20:30(EST)의 예비 실행 — 첫 실행이 하나도 못 받았을 때만 실제로 받는다
assert.deepEqual(vj.crons, [{ path: '/api/macro', schedule: '30 22 * * 1-5' }, { path: '/api/macro', schedule: '30 1 * * 2-6' }])
assert.equal(M.easternClock(Date.parse('2026-12-01T01:30:00Z')).day, '2026-11-30', '예비 실행은 첫 실행과 같은 뉴욕 날짜')
assert.equal(M.easternClock(Date.parse('2026-11-28T01:30:00Z')).weekday, 'Fri')

// ── 화면: 기존 판정 기준 그대로, 카드마다 날짜·직전 대비·출처 ──
const page = readSource('pages/minervini.js')
assert.match(page, /trdFetchJson\('\/api\/macro'\)/)
assert.doesNotMatch(page, /fred\.stlouisfed\.org/, '브라우저는 FRED 를 부르지 않는다')
const pick = name => { const i = page.indexOf(`function ${name}(`); assert.ok(i >= 0, name); let d = 0, j = page.indexOf('{', i); for (let k = j; k < page.length; k += 1) { if (page[k] === '{') d += 1; else if (page[k] === '}') { d -= 1; if (!d) return page.slice(i, k + 1) } } }
const constLine = name => page.split('\n').find(l => l.startsWith(`const ${name} =`))
const ctx = vm.createContext({ cbEsc: s => String(s), Date, Number, Math, String, Object, Array })
vm.runInContext([constLine('TRD_MACRO'), constLine('TRD_MACRO_X'), pick('trdMacro'), pick('macSrcHtml'), 'this.trdMacro=trdMacro;this.macSrcHtml=macSrcHtml;'].join('\n'), ctx)
const sat = Date.parse('2026-11-28T12:00:00Z')   // 가짜 자료(11/25~27)를 본 다음 날
const mc = ctx.trdMacro(P, sat)
assert.deepEqual(J(mc.items.map(x => x.key)).sort(), ['bs', 'credit', 'curve', 'dxy', 'fed', 'rate', 'sahm', 'spx', 'vix'])
assert.equal(mc.items.find(x => x.key === 'rate').light, 'n', '10년물은 기존 판정 기준이 없어 참고값')
assert.equal(mc.judged, 8); assert.equal(mc.staleOut, 0); assert.equal(mc.greens + mc.reds + mc.items.filter(x => x.light === 'y').length, 8)
// 오래된 자료는 카드에 남기고 판정에서 뺀다(2026-12-10) — 모두 오래되면 '공격'이 아니라 판정 보류
{
  const old = ctx.trdMacro(P, Date.parse('2027-06-01T00:00:00Z'))
  assert.equal(old.judged, 0); assert.equal(old.light, 'n'); assert.equal(old.word, '판정 보류'); assert.equal(old.staleOut, 8)
  const red = { series: { BAMLH0A0HYM2: { id: 'BAMLH0A0HYM2', date: '2026-11-01', staleDays: 7 }, VIXCLS: { id: 'VIXCLS', date: '2026-11-27', staleDays: 7 } }, credit: { now: 2.0, ago3m: 0.9 }, vix: { now: 31 } }
  const one = ctx.trdMacro(red, sat)
  assert.deepEqual(J(one.items.map(x => [x.key, x.light, !!x.stale])), [['credit', 'r', true], ['vix', 'r', false]], '카드 색은 그대로, 오래됨 표시')
  assert.equal(one.reds, 1); assert.equal(one.judged, 1); assert.equal(one.staleOut, 1); assert.equal(one.light, 'g', '오래된 빨강은 세지 않는다')
  assert.equal(ctx.trdMacro(red, Date.parse('2026-11-05T00:00:00Z')).reds, 2, '그때 기준으로는 둘 다 센다(지나간 날 판정)')
}
assert.equal(mc.items.find(x => x.key === 'fed').src.source, 'FRED · DGS2 · DFF')
for (const lens of ['liq', 'eco', 'val']) assert.equal(mc.items.filter(x => x.lens === lens).length, 3, '세 묶음 모두 3장')
// 기존 기준: 3개월 +1%p 빨강 · 5% 이상 노랑 / 달러 3개월 +5% 빨강 · +2% 노랑 / 금리차 역전 노랑
const L = m => J(ctx.trdMacro({ series: {}, ...m }).items.map(x => x.light))
assert.deepEqual(L({ credit: { now: 2.0, ago3m: 0.9 } }), ['r'])
assert.deepEqual(L({ credit: { now: 5.1, ago3m: 5.0 } }), ['y'])
assert.deepEqual(L({ credit: { now: 1.8, ago3m: 1.7 } }), ['g'])
assert.deepEqual(L({ dxy: { now: 105, ago3m: 100 } }), ['r'])
assert.deepEqual(L({ dxy: { now: 102, ago3m: 100 } }), ['y'])
assert.deepEqual(L({ curve: { now: -0.1, min12m: -0.3 } }), ['y'])
assert.deepEqual(L({ curve: { now: 0.4, min12m: -0.2 } }), ['r'])
assert.deepEqual(L({ curve: { now: 0.4, min12m: 0.1 } }), ['g'])
// 되살린 카드도 기존 기준 그대로: 2년물이 기준금리보다 0.25%p 넘게 높으면 빨강 · 연준 자산 6개월 −3% 이하 빨강 · 200일선 아래 + 내림 빨강
assert.deepEqual(L({ t2: 4.2, fed: { now: 3.9 } }), ['r']); assert.deepEqual(L({ t2: 4.0, fed: { now: 3.9 } }), ['g'])
assert.deepEqual(L({ bs: { now: 96, ago6m: 100 } }), ['r']); assert.deepEqual(L({ bs: { now: 99, ago6m: 100 } }), ['y']); assert.deepEqual(L({ bs: { now: 99, ago6m: null } }), [])
assert.deepEqual(L({ spx: { close: 90, ma200: 100, ma200ago: 101 } }), ['r'])
// 새 두 장: 삼의 법칙 0.5 (원문) · VIX 20/30 (관례)
assert.deepEqual(L({ sahm: { now: 0.5 } }), ['r']); assert.deepEqual(L({ sahm: { now: 0.3 } }), ['g'])
assert.deepEqual(L({ vix: { now: 31 } }), ['r']); assert.deepEqual(L({ vix: { now: 22 } }), ['y']); assert.deepEqual(L({ vix: { now: 15 } }), ['g'])
assert.match(ctx.macSrcHtml({ ...P.series.WALCL }), /직전 대비 [+-]\d+\.\d{2}%</, '연준 자산은 % 로만')
assert.doesNotMatch(ctx.macSrcHtml({ ...P.series.SAHMREALTIME, date: '2026-10-01' }), /오래됨/, '월간 지표는 75일까지 오래됨 아님')
const html = ctx.macSrcHtml(P.series.DTWEXBGS)
assert.match(html, /FRED · DTWEXBGS/); assert.match(html, /\d{4}\.\d{2}\.\d{2} 자료/); assert.match(html, /직전 대비/)
assert.match(ctx.macSrcHtml({ ...P.series.DGS10, date: '2020-01-02' }), /오래됨/)

// 목록에서 빠진 지표(2026-12-02 BAA10Y → 하이일드)는 저장본에서도 걷어 낸다 — 받은 것이 없어도 한 번은 고쳐 쓴다
{
  const old = { v: 1, updatedAt: 'x', series: { BAA10Y: { id: 'BAA10Y', date: '2026-11-25', value: 1.6 }, DGS10: { id: 'DGS10', date: '2026-11-25', value: 4 } } }
  const fails = {}   // 하나도 못 받은 날
  const m = M.mergeCache(old, fails, '2026-12-02T00:00:00Z')
  assert.equal(m.changed, true); assert.deepEqual(Object.keys(m.cache.series), ['DGS10'])
  assert.equal(M.mergeCache(m.cache, fails, '2026-12-02T00:00:00Z').changed, false, '걷어 낸 뒤에는 다시 쓰지 않는다')
}

// ── GitHub Actions 배치(2026-12-02 — Vercel 에서는 FRED 가 응답하지 않았다) ──
{
  const { loadMacro } = await import('../macro_fred_refresh.mjs')
  const B = loadMacro()
  assert.equal(typeof B.refreshFredCache, 'function', '배치는 api/macro.ts 의 refreshFredCache 를 그대로 쓴다')
  const batchSrc = fs.readFileSync(new URL('../macro_fred_refresh.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(batchSrc, /fredgraph|stlouisfed/, '배치는 받는 주소를 따로 적지 않는다(중복 구현 금지)')
  assert.match(batchSrc, /refreshFredCache\(\{ force: process\.env\.MACRO_FORCE === 'true' \}\)/, '예약 실행은 force 없이 — 건너뛰기 규칙을 그대로 따른다(손으로 돌릴 때만 고를 수 있다)')
  assert.match(batchSrc, /refreshEventCalendar\(\{ force: process\.env\.MACRO_FORCE === 'true' \}\)\.catch\(/, '경제 이벤트 일정도 같은 실행이 받고, 실패해도 FRED 받기를 막지 않는다')
  assert.match(batchSrc, /refreshBokCache\(\{ force: process\.env\.MACRO_FORCE === 'true' \}\)\.catch\(/, '한국은행 자료도 같은 실행이 받고, 실패해도 FRED 받기를 막지 않는다')
  assert.match(batchSrc, /bokFailed === Object\.keys\(M\.BOK_SERIES\)\.length && !bk\.soft\) process\.exit\(1\)/, '한국은행 전부 실패는 빨갛게 — 연결 문제뿐이고 사흘 안 값이 있으면(soft) 아니다')
  assert.match(batchSrc, /if \(bk\.soft\) console\.log\(`::warning /, 'soft 실패는 실행에 경고로 남긴다')
  assert.doesNotMatch(batchSrc, /federalreserve|bls\.gov|ecos\.bok/, '일정·한국은행 주소도 따로 적지 않는다')
  const check = batchSrc.slice(batchSrc.indexOf("'--check'"), batchSrc.indexOf('process.exit(bad'))
  assert.ok(check.includes('probeEventSource') && check.includes('probeBok') && !/refresh|kvCommand|SET/.test(check), '읽어 보기는 받아 읽기만 한다(KV 를 쓰지 않는다)')
  assert.doesNotMatch(check, /ECOS_API_KEY|ecosUrl/, '읽어 보기는 키·주소를 찍지 않는다')
  const wf = fs.readFileSync(new URL('../../.github/workflows/macro-fred.yml', import.meta.url), 'utf8')
  assert.match(wf, /cron: '0 23 \* \* 1-5'/); assert.match(wf, /cron: '0 2 \* \* 2-6'/)
  assert.match(wf, /secrets\.KV_REST_API_URL/); assert.match(wf, /secrets\.KV_REST_API_TOKEN/)
  assert.match(wf, /contents: read/, '리포에 쓰지 않는다')
  assert.match(wf, /MACRO_FORCE: \$\{\{ inputs\.force \}\}/, '손으로 돌릴 때만 force 를 켤 수 있다(예약 실행은 inputs 가 비어 false)')
  assert.match(wf, /node scripts\/tests\/test_macro_fred\.mjs[\s\S]*node scripts\/macro_fred_refresh\.mjs/, '테스트를 먼저 통과시킨다')
  // 테스트 단계에는 비밀값이 없다(가짜 키로만 검사)
  assert.doesNotMatch(wf.slice(wf.indexOf('- name: 계산 규칙 테스트'), wf.indexOf('if: ${{ inputs.check }}')), /secrets\./)
  // 손으로 돌릴 때 check 를 켜면 일정·한국은행 자료만 읽어 본다 — 그 단계에는 KV 비밀값을 주지 않는다(한국은행 키만)
  const checkStep = wf.slice(wf.indexOf('if: ${{ inputs.check }}'), wf.indexOf('if: ${{ !inputs.check }}'))
  assert.match(checkStep, /node scripts\/macro_fred_refresh\.mjs --check/); assert.doesNotMatch(checkStep, /secrets\.KV_/)
  assert.match(checkStep, /ECOS_API_KEY: \$\{\{ secrets\.ECOS_API_KEY \}\}/)
  const runStep = wf.slice(wf.indexOf('if: ${{ !inputs.check }}'))
  assert.match(runStep, /ECOS_API_KEY: \$\{\{ secrets\.ECOS_API_KEY \}\}/, '예약 실행이 한국은행 자료도 받는다'); assert.match(runStep, /secrets\.KV_REST_API_TOKEN/)
  assert.match(wf, /\n {6}check:\s*\n\s*description: [^\n]+\n\s*type: boolean\n\s*default: false/)
  assert.doesNotMatch(wf, /events_check|--events-check/, '예전 이름(일정만 읽어 보기)은 남기지 않는다')
}

console.log('test_macro_fred: ok')
