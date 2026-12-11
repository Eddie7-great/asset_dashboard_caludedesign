// 세금·증여 공식 근거 점검의 '접속 문제' 판정 — check-tax-rule-sources.mjs 가 쓰고 테스트가 직접 부른다.
//
// 왜 따로 있나: 2026-12-08·09 에 law.go.kr 19곳 중 4곳·2곳이 잠깐 연결이 끊겨(network_error)
// 실행이 빨갛게 끝났다. 못 읽은 곳이 날마다 달랐고, 다음 날은 코드 그대로 19곳 모두 읽혔다 —
// 세금 규칙이 바뀐 신호가 아니었다. 그래서 연결 문제(끊김·시간 초과·429·5xx)는 경고로 두고,
// **같은 곳을 사흘째 못 읽을 때만** 빨갛게 한다. 주소가 없어짐(404 등)·문구 바뀜·매니페스트
// 오류는 첫날부터 빨강 그대로다.
//
// '사흘째'를 세려면 실행 사이의 기억이 필요하다 — 열린 검토 이슈 본문 끝의 숨은 한 줄
// (`<!-- tax-rule-watch-state {...} -->`)에 출처별로 '처음 못 읽은 날(서울 날짜)'을 남긴다.
// 모두 다시 읽히면 이슈가 닫히고 기억도 사라진다.

export const STATE_MARKER = 'tax-rule-watch-state'
// 처음 못 읽은 날과 오늘의 날짜 차이가 이 값 이상이면 '사흘째'(12-08 → 12-10).
export const PERSIST_DAY_GAP = 2

const TRANSIENT_CODES = new Set(['timeout', 'network_error', 'http_429'])
const STATE_RE = new RegExp(`<!-- ${STATE_MARKER} (\\{[^\\n]*?\\}) -->`)

// 기다리면 저절로 풀릴 수 있는 실패인가. 404·403·응답 꼴 오류·리다이렉트 오류는 아니다.
export function isTransientError(code) {
  const text = String(code || '')
  return TRANSIENT_CODES.has(text) || /^http_5\d\d$/.test(text)
}

function isDateKey(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
}

export function dayGap(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

// 이슈 본문에서 지난 기억을 읽는다. 아는 출처 id·올바른 날짜(오늘 이전)만 받아들인다 —
// 공개 저장소의 이슈 글이므로 모양이 틀리면 버리고 오늘부터 센다.
export function parsePreviousState(text, knownIds, today) {
  const match = String(text || '').match(STATE_RE)
  if (!match) return {}
  let parsed
  try { parsed = JSON.parse(match[1]) } catch { return {} }
  const raw = parsed && typeof parsed === 'object' && parsed.since && typeof parsed.since === 'object' ? parsed.since : {}
  const since = {}
  for (const [id, day] of Object.entries(raw)) {
    if (knownIds.has(id) && isDateKey(day) && day <= today) since[id] = day
  }
  return since
}

// 오늘 접속 문제로 못 읽은 곳만 남긴다. 이어서 못 읽은 곳은 처음 날짜를 그대로, 새로 못 읽은 곳은 오늘.
// 오늘 읽힌 곳(또는 문구 바뀜·404 처럼 다른 이유로 빨간 곳)은 빠진다 — 연속이 끊긴다.
export function nextSince(previous, results, today) {
  const since = {}
  for (const result of results) {
    if (result.state === 'unavailable' && result.transient) since[result.id] = previous[result.id] || today
  }
  return since
}

export function persistentIds(since, today) {
  return Object.keys(since).filter(id => dayGap(since[id], today) >= PERSIST_DAY_GAP).sort()
}

export function stateComment(since) {
  return `<!-- ${STATE_MARKER} ${JSON.stringify({ since })} -->`
}

// 0 통과 · 1 확인할 것이 있다(빨강) · 2 접속 문제로만 못 읽었다(경고 + 검토 이슈).
export function exitCodeFor({ manifestErrors, results, persistent }) {
  const realSignal = manifestErrors > 0
    || results.some(result => result.state === 'changed' || (result.state === 'unavailable' && !result.transient))
  if (realSignal || persistent.length > 0) return 1
  if (results.some(result => result.state === 'unavailable')) return 2
  return 0
}
