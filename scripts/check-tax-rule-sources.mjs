#!/usr/bin/env node

import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { load as loadHtml } from 'cheerio'
import {
  exitCodeFor, isTransientError, nextSince, parsePreviousState, persistentIds, stateComment,
} from './tax-rule-streak.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MANIFEST_FILE = path.join(ROOT, 'tax-rules.js')
const ALLOWED_HOSTS = new Set(['law.go.kr', 'www.law.go.kr', 'nts.go.kr', 'www.nts.go.kr'])
const MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 5
// law.go.kr 은 해외(깃허브 러너)에서 느리다. 10초로는 17개 출처가 전부 timeout 났다.
// 상한을 올리되 잡 제한시간(15분) 안에 끝나도록 동시 요청도 함께 올린다:
// 최악 = ceil(19/4) × (3회 시도 × 20초 + 백오프) ≈ 5분, 둘째 읽기까지 ≈ 11분(잡 제한 20분).
const REQUEST_TIMEOUT_MS = 20_000
const RETRIES = 2
const CONCURRENCY = 4
// 첫 읽기에서 접속 문제로 못 읽은 곳만 잠깐 쉬었다가 한 번 더 읽는다. 시도 사이 0.35·0.7초로는
// 잠깐 끊긴 연결이 돌아오기 전에 세 번을 다 써 버렸다(2026-12-08·09).
// 시험(scripts/tests/test_tax_rule_streak.mjs)만 0 으로 줄인다 — 0~60초 밖의 값은 무시.
const SECOND_PASS_DELAY_MS = (() => {
  const raw = Number(process.env.TAX_RULE_SECOND_PASS_MS)
  return process.env.TAX_RULE_SECOND_PASS_MS !== undefined && Number.isFinite(raw) && raw >= 0 && raw <= 60_000 ? raw : 30_000
})()

const args = process.argv.slice(2)
const network = args.includes('--network')
const explicitlyOffline = args.includes('--offline')
const reportAt = args.indexOf('--report')
const reportPath = reportAt >= 0 ? args[reportAt + 1] : null
// 지난 실행의 '처음 못 읽은 날' 기억(열린 검토 이슈 본문). 워크플로가 파일로 넘긴다 — tax-rule-streak.mjs.
const previousAt = args.indexOf('--previous')
const previousPath = previousAt >= 0 ? args[previousAt + 1] : null
if (network && explicitlyOffline) throw new Error('--network와 --offline은 함께 사용할 수 없습니다.')
if (reportAt >= 0 && !reportPath) throw new Error('--report 다음에 파일 경로가 필요합니다.')
if (previousAt >= 0 && !previousPath) throw new Error('--previous 다음에 파일 경로가 필요합니다.')

function loadManifest() {
  const source = fs.readFileSync(MANIFEST_FILE, 'utf8')
  const context = { console, Date, Intl, Map, Object }
  vm.createContext(context)
  vm.runInContext(source, context, { filename: MANIFEST_FILE })
  return context.ASSET_TAX_RULES
}

function invariant(condition, message, errors) {
  if (!condition) errors.push(message)
}

function validOfficialUrl(raw) {
  let url
  try { url = new URL(raw) } catch { return false }
  return url.protocol === 'https:'
    && ALLOWED_HOSTS.has(url.hostname.toLowerCase())
    && !url.username && !url.password
    && (!url.port || url.port === '443')
}

function dateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? String(value) : null
}

function localDateInSeoul(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(date)
}

function validateManifest(manifest) {
  const errors = []
  const warnings = []
  invariant(manifest && typeof manifest === 'object', '매니페스트 객체가 없습니다.', errors)
  invariant(manifest?.schemaVersion === 1, 'schemaVersion은 1이어야 합니다.', errors)
  invariant(/^kr-tax-gift-\d{4}\.\d+$/.test(manifest?.manifestVersion || ''), 'manifestVersion 형식이 잘못됐습니다.', errors)
  invariant(manifest?.jurisdiction === '대한민국', '관할 국가가 대한민국이 아닙니다.', errors)
  invariant(manifest?.timezone === 'Asia/Seoul', '시간대는 Asia/Seoul이어야 합니다.', errors)

  const sources = Array.isArray(manifest?.sources) ? manifest.sources : []
  const sourceIds = new Set()
  for (const source of sources) {
    invariant(/^[a-z0-9-]+$/.test(source?.id || ''), `출처 ID가 잘못됐습니다: ${source?.id || '(없음)'}`, errors)
    invariant(!sourceIds.has(source?.id), `출처 ID가 중복됩니다: ${source?.id}`, errors)
    sourceIds.add(source?.id)
    invariant(validOfficialUrl(source?.url), `공식 출처 URL 허용 범위를 벗어납니다: ${source?.id}`, errors)
    invariant(Array.isArray(source?.expected) && source.expected.length > 0, `출처 확인 문구가 없습니다: ${source?.id}`, errors)
    for (const marker of source?.expected || []) invariant(typeof marker === 'string' && marker.trim().length >= 2, `출처 확인 문구가 너무 짧습니다: ${source?.id}`, errors)
  }

  const periods = Array.isArray(manifest?.periods) ? [...manifest.periods] : []
  periods.sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)))
  invariant(periods.length > 0, '규칙 기간이 없습니다.', errors)
  for (let i = 0; i < periods.length; i++) {
    const period = periods[i]
    invariant(dateKey(period.effectiveFrom) && dateKey(period.effectiveTo), `적용 기간 날짜가 잘못됐습니다: ${period.id}`, errors)
    invariant(period.effectiveFrom <= period.effectiveTo, `적용 기간 시작·종료가 뒤집혔습니다: ${period.id}`, errors)
    if (i > 0) invariant(periods[i - 1].effectiveTo < period.effectiveFrom, `규칙 기간이 겹칩니다: ${periods[i - 1].id} / ${period.id}`, errors)
    invariant(dateKey(period.verifiedAt), `사람 검토일이 없습니다: ${period.id}`, errors)
    if (!period.archived) invariant(dateKey(period.nextReviewAt), `다음 검토일이 없습니다: ${period.id}`, errors)
    for (const sourceId of period.sourceIds || []) invariant(sourceIds.has(sourceId), `없는 출처를 참조합니다: ${period.id} → ${sourceId}`, errors)
    for (const disclosure of Object.values(period.disclosures || {})) {
      for (const sourceId of disclosure.sourceIds || []) invariant(sourceIds.has(sourceId), `없는 공개 출처를 참조합니다: ${period.id} → ${sourceId}`, errors)
      invariant(Array.isArray(disclosure.assumptions) && disclosure.assumptions.length > 0, `계산 가정이 없습니다: ${period.id}`, errors)
      invariant(Array.isArray(disclosure.exclusions) && disclosure.exclusions.length > 0, `제외 항목이 없습니다: ${period.id}`, errors)
    }
  }

  const active = periods.filter(period => !period.archived)
  invariant(active.length === 1, '활성 규칙 기간은 정확히 하나여야 합니다.', errors)
  let reviewState = 'invalid'
  if (active.length === 1 && dateKey(active[0].nextReviewAt)) {
    const today = localDateInSeoul()
    const due = active[0].nextReviewAt
    const remaining = Math.ceil((new Date(`${due}T23:59:59+09:00`) - new Date(`${today}T00:00:00+09:00`)) / 86_400_000)
    reviewState = remaining < 0 ? 'stale' : remaining <= 7 ? 'due' : 'verified'
    if (reviewState === 'stale') errors.push(`사람 검토기한이 지났습니다: ${due}`)
    else if (reviewState === 'due') warnings.push(`사람 검토기한이 ${remaining}일 남았습니다: ${due}`)
  }
  return { errors, warnings, reviewState }
}

function normalizedText(html) {
  const $ = loadHtml(html)
  // 국가법령정보센터의 일부 조문 표는 이미지 대체 텍스트나 SVG 텍스트로만
  // 노출된다. 의미 있는 접근성 텍스트를 본문에 보존한 뒤 장식 요소를 제거한다.
  $('img[alt]').each((_, element) => {
    const alt = $(element).attr('alt')
    if (alt) $(element).after(` ${alt} `)
  })
  $('script,style,noscript,form,nav,header,footer,[aria-hidden="true"],.blind,.sr-only').remove()
  return $.root().text().normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function normalizedMarker(marker) {
  return String(marker).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

function errorCode(error) {
  const name = String(error?.name || '')
  const message = String(error?.message || '')
  if (name === 'AbortError' || /timeout/i.test(message)) return 'timeout'
  if (/maximum response size/i.test(message)) return 'response_too_large'
  if (/content type/i.test(message)) return 'invalid_content_type'
  if (/redirect/i.test(message)) return 'invalid_redirect'
  if (/HTTP \d+/.test(message)) return message.match(/HTTP (\d+)/)?.[1] ? `http_${message.match(/HTTP (\d+)/)[1]}` : 'http_error'
  return 'network_error'
}

// fetch 가 'fetch failed' 하나로 뭉뚱그리는 진짜 이유(UND_ERR_CONNECT_TIMEOUT·ECONNRESET 등).
// 다음에 실패하면 연결이 안 된 건지 끊긴 건지 기록으로 알 수 있게 남긴다. 대문자 코드 꼴만.
function errorDetail(error) {
  const code = error?.cause?.code || error?.code
  return typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code) ? code : null
}

async function readBounded(response) {
  const contentType = String(response.headers.get('content-type') || '').toLowerCase()
  if (!contentType.includes('text/html') && !contentType.includes('text/plain')) throw new Error('invalid content type')
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error('maximum response size exceeded')
  if (!response.body) return ''
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel()
      throw new Error('maximum response size exceeded')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes)
}

async function fetchOfficial(rawUrl) {
  let current = new URL(rawUrl)
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect++) {
    if (!validOfficialUrl(current.href)) throw new Error('invalid redirect target')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let response
    try {
      response = await fetch(current, {
        redirect: 'manual', signal: controller.signal,
        // Accept 계열을 안 보내면 거절하는 국내 공공 사이트가 있다. 신원(user-agent)은
        // 그대로 밝힌다 — 브라우저인 척하지 않는다.
        headers: {
          'user-agent': 'asset-dashboard-tax-rule-watch/1.0 (+https://github.com/Eddie7-great/asset_dashboard_claudedesign)',
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'ko-KR,ko;q=0.9,en;q=0.8',
        },
      })
    } finally {
      clearTimeout(timer)
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location')
      if (!location || redirect === MAX_REDIRECTS) throw new Error('invalid redirect chain')
      current = new URL(location, current)
      continue
    }
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`)
      error.retryable = response.status === 429 || response.status >= 500
      throw error
    }
    return { html: await readBounded(response), finalUrl: current.href }
  }
  throw new Error('invalid redirect chain')
}

async function checkSource(source) {
  let lastError
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const { html, finalUrl } = await fetchOfficial(source.url)
      const text = normalizedText(html)
      const missingExpected = source.expected.filter(marker => !text.includes(normalizedMarker(marker)))
      return {
        id: source.id,
        state: missingExpected.length ? 'changed' : 'ok',
        missingExpected,
        observedDigest: `sha256:${crypto.createHash('sha256').update(text).digest('hex')}`,
        finalHost: new URL(finalUrl).hostname.toLowerCase(),
        errorCode: null,
        errorDetail: null,
        transient: false,
      }
    } catch (error) {
      lastError = error
      const retryable = error?.retryable === true || ['AbortError', 'TypeError'].includes(error?.name)
      if (!retryable || attempt === RETRIES) break
      await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)))
    }
  }
  const code = errorCode(lastError)
  return {
    id: source.id, state: 'unavailable', missingExpected: [], observedDigest: null, finalHost: null,
    errorCode: code, errorDetail: errorDetail(lastError), transient: isTransientError(code),
  }
}

async function mapLimited(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (true) {
      const index = next++
      if (index >= items.length) return
      results[index] = await worker(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

function readPrevious(file) {
  try { return fs.readFileSync(path.resolve(file), 'utf8') } catch { return '' }
}

const manifest = loadManifest()
const validation = validateManifest(manifest)
let sourceResults = network && validation.errors.length === 0
  ? await mapLimited(manifest.sources, CONCURRENCY, checkSource)
  : []
const retriedIds = sourceResults.filter(result => result.state === 'unavailable' && result.transient).map(result => result.id)
if (retriedIds.length) {
  console.log(`[RETRY] 접속 문제로 못 읽은 ${retriedIds.length}곳을 ${SECOND_PASS_DELAY_MS / 1000}초 뒤 한 번 더 읽습니다: ${retriedIds.join(', ')}`)
  await new Promise(resolve => setTimeout(resolve, SECOND_PASS_DELAY_MS))
  const again = await mapLimited(manifest.sources.filter(source => retriedIds.includes(source.id)), CONCURRENCY, checkSource)
  const byId = new Map(again.map(result => [result.id, result]))
  sourceResults = sourceResults.map(result => (byId.has(result.id) ? byId.get(result.id) : result))
}

const today = localDateInSeoul()
const knownIds = new Set((manifest?.sources || []).map(source => source.id))
const previousSince = previousPath ? parsePreviousState(readPrevious(previousPath), knownIds, today) : {}
const since = nextSince(previousSince, sourceResults, today)
const persistent = persistentIds(since, today)
sourceResults = sourceResults.map(result => ({ ...result, retried: retriedIds.includes(result.id), unavailableSince: since[result.id] || null }))

const summary = sourceResults.reduce((out, result) => {
  out[result.state] = (out[result.state] || 0) + 1
  return out
}, { ok: 0, changed: 0, unavailable: 0 })
const exitCode = exitCodeFor({ manifestErrors: validation.errors.length, results: sourceResults, persistent })
const report = {
  schemaVersion: 1,
  manifestVersion: manifest?.manifestVersion || null,
  checkedAt: new Date().toISOString(),
  mode: network ? 'network' : 'offline',
  reviewState: validation.reviewState,
  validation: { errors: validation.errors, warnings: validation.warnings },
  summary,
  exitCode,
  connection: {
    today,
    retried: retriedIds,
    since,
    persistent,
    allUnavailable: sourceResults.length > 0 && summary.ok === 0 && summary.changed === 0,
  },
  // 워크플로(notify)가 검토 이슈 본문 끝에 그대로 붙인다 — 다음 실행의 --previous 가 읽는다.
  stateComment: stateComment(since),
  sources: sourceResults,
}

if (reportPath) {
  const absolute = path.resolve(reportPath)
  fs.mkdirSync(path.dirname(absolute), { recursive: true })
  fs.writeFileSync(absolute, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
}

for (const warning of validation.warnings) console.warn(`[WARN] ${warning}`)
for (const error of validation.errors) console.error(`[ERROR] ${error}`)
if (network) {
  for (const result of sourceResults) {
    const notes = [result.errorCode, result.errorDetail, result.unavailableSince ? `${result.unavailableSince}부터` : null].filter(Boolean)
    console.log(`[${result.state.toUpperCase()}] ${result.id}${notes.length ? ` (${notes.join(' · ')})` : ''}`)
  }
  console.log(`공식 출처 확인: 정상 ${summary.ok} · 변경 의심 ${summary.changed} · 접속 실패 ${summary.unavailable}${persistent.length ? ` · 사흘째 못 읽음 ${persistent.length}` : ''}`)
} else {
  console.log(`규칙 매니페스트 확인: ${manifest.manifestVersion} · ${validation.reviewState}`)
}

// EXIT — '확인해야 할 것'과 '접속이 안 된 것'을 나눈다(docs/invariants.md '경보는 진짜 신호만').
//
// 0  통과.
// 1  진짜 확인해야 할 것이 생겼다: 매니페스트 오류, 본문에서 기대 문구가 사라짐(변경 의심),
//    출처가 없어지거나 거절함(404·403 등 — 2026-11 법제처 개편 때 이것으로 알았다),
//    또는 **같은 출처를 사흘째** 접속 문제로 못 읽음(잠깐 끊긴 게 아닐 수 있다).
// 2  접속 문제(끊김·시간 초과·429·5xx)로만 못 읽었다 — 일부든 전부든. 세금 규칙이 바뀐 신호가
//    아니라 law.go.kr 에 닿지 못한 것이다. 이걸 1과 똑같이 빨갛게 만들면 잠깐 끊긴 날마다 빨간 X 가
//    쌓이고(2026-12-08·09), 그 사이에 낀 '진짜 변경'을 놓치게 된다. 호출부
//    (.github/workflows/tax-rule-watch.yml)가 2를 경고로 낮춰 다루되, 검토 이슈는 그대로 열어
//    사실이 묻히지 않게 하고 '처음 못 읽은 날'을 거기 남긴다.
if (exitCode === 2) {
  console.error(`[CONNECTION] 접속 문제로만 ${summary.unavailable}곳을 못 읽었습니다 — 규칙이 바뀐 것이 아니라 확인을 못 한 상태입니다. 같은 곳을 사흘째 못 읽으면 빨갛게 됩니다.`)
}
if (persistent.length) {
  console.error(`[PERSISTENT] 같은 곳을 사흘째 못 읽었습니다: ${persistent.join(', ')} — 출처 주소가 살아 있는지 직접 확인하세요.`)
}
process.exitCode = exitCode
