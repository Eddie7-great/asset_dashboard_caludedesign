// 세금·증여 공식 근거 점검 — 잠깐 끊긴 연결로는 빨갛게 하지 않고, 같은 곳을 사흘째 못 읽을 때만 빨갛게.
// 2026-12-08(19곳 중 4곳)·12-09(2곳) 에 law.go.kr 연결이 잠깐 끊겨(network_error) 실행이 빨갛게 끝났다.
// 앞부분은 판정 함수(scripts/tax-rule-streak.mjs)를 직접, 뒷부분은 점검 프로그램을 가짜 fetch 로 띄워 본다.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  dayGap, exitCodeFor, isTransientError, nextSince, parsePreviousState, persistentIds, stateComment,
} from '../tax-rule-streak.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')

// ── 어떤 실패가 '접속 문제'인가 ───────────────────────────────
for (const code of ['network_error', 'timeout', 'http_429', 'http_500', 'http_503']) {
  assert.equal(isTransientError(code), true, `${code} 는 기다리면 풀릴 수 있는 접속 문제`)
}
for (const code of ['http_404', 'http_403', 'http_400', 'invalid_content_type', 'invalid_redirect', 'response_too_large', 'http_error', null, '']) {
  assert.equal(isTransientError(code), false, `${code} 는 접속 문제가 아니다 — 첫날부터 빨강`)
}

// ── 날짜 차이·'사흘째' ────────────────────────────────────────
assert.equal(dayGap('2026-12-08', '2026-12-10'), 2)
assert.equal(dayGap('2026-12-31', '2027-01-01'), 1, '해 넘김')
assert.deepEqual(persistentIds({ a: '2026-12-08' }, '2026-12-09'), [], '이틀째는 아직 경고')
assert.deepEqual(persistentIds({ a: '2026-12-08', b: '2026-12-09' }, '2026-12-10'), ['a'], '사흘째(12-08 → 12-10)만 빨강')

// ── 지난 기억 읽기(검토 이슈 본문) ────────────────────────────
const known = new Set(['a', 'b', 'c'])
const body = `<!-- tax-rule-watch -->\n본문\n\n${stateComment({ a: '2026-12-08', b: '2026-12-09' })}`
assert.deepEqual(parsePreviousState(body, known, '2026-12-10'), { a: '2026-12-08', b: '2026-12-09' }, 'stateComment 를 그대로 되읽는다')
assert.deepEqual(parsePreviousState('', known, '2026-12-10'), {}, '빈 본문 = 기억 없음')
assert.deepEqual(parsePreviousState('<!-- tax-rule-watch-state {깨진 JSON} -->', known, '2026-12-10'), {}, '깨진 JSON 은 버린다')
assert.deepEqual(
  parsePreviousState(stateComment({ a: '2026-12-08', zz: '2026-12-01', b: '12월 8일', c: '2026-12-11' }), known, '2026-12-10'),
  { a: '2026-12-08' },
  '모르는 출처·날짜 꼴이 아닌 값·오늘보다 뒤인 날은 버린다',
)
assert.deepEqual(parsePreviousState('<!-- tax-rule-watch-state {"since":["a"]} -->', known, '2026-12-10'), {}, 'since 가 객체가 아니면 버린다')

// ── 하루하루 이어 세기 ────────────────────────────────────────
const fail = id => ({ id, state: 'unavailable', transient: true })
const ok = id => ({ id, state: 'ok', transient: false })
// 12-08: a·b 못 읽음 → 둘 다 오늘부터.
let since = nextSince({}, [fail('a'), fail('b'), ok('c')], '2026-12-08')
assert.deepEqual(since, { a: '2026-12-08', b: '2026-12-08' })
// 12-09: a 는 읽힘(연속 끊김), b 는 또 못 읽음(처음 날짜 유지), c 는 새로.
since = nextSince(since, [ok('a'), fail('b'), fail('c')], '2026-12-09')
assert.deepEqual(since, { b: '2026-12-08', c: '2026-12-09' })
assert.deepEqual(persistentIds(since, '2026-12-09'), [])
// 12-10: a 가 다시 못 읽혀도 어제 읽혔으니 오늘부터. b 는 사흘째.
since = nextSince(since, [fail('a'), fail('b'), ok('c')], '2026-12-10')
assert.deepEqual(since, { a: '2026-12-10', b: '2026-12-08' })
assert.deepEqual(persistentIds(since, '2026-12-10'), ['b'])
// 문구 바뀜·404 는 기억에 넣지 않는다(그날 바로 빨강이라 셀 필요가 없다).
assert.deepEqual(
  nextSince({ a: '2026-12-08' }, [{ id: 'a', state: 'changed', transient: false }, { id: 'b', state: 'unavailable', transient: false }], '2026-12-09'),
  {},
)

// ── 종료 코드 ─────────────────────────────────────────────────
const nineteen = n => Array.from({ length: n }, (_, i) => ok(`ok${i}`))
assert.equal(exitCodeFor({ manifestErrors: 0, results: nineteen(19), persistent: [] }), 0, '전부 정상')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [...nineteen(15), fail('a'), fail('b'), fail('c'), fail('d')], persistent: [] }), 2,
  '12-08 처럼 일부만 접속 문제 → 경고(예전엔 빨강)')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [fail('a'), fail('b')], persistent: [] }), 2, '전부 접속 문제 → 경고(예전과 같음)')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [...nineteen(18), fail('a')], persistent: ['a'] }), 1, '같은 곳 사흘째 → 빨강')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [...nineteen(18), { id: 'a', state: 'unavailable', transient: false }], persistent: [] }), 1,
  '404 같은 주소 문제 → 첫날부터 빨강(2026-11 법제처 개편 때 이것으로 알았다)')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [...nineteen(18), { id: 'a', state: 'changed', transient: false }], persistent: [] }), 1, '문구 바뀜 → 빨강')
assert.equal(exitCodeFor({ manifestErrors: 1, results: [], persistent: [] }), 1, '매니페스트 오류 → 빨강')
assert.equal(exitCodeFor({ manifestErrors: 0, results: [], persistent: [] }), 0, '오프라인 확인 통과')

// ── 점검 프로그램을 가짜 fetch 로 띄워 보기 ──────────────────
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tax-streak-'))
const mock = pathToFileURL(path.join(here, '_mock_fetch_tax.mjs')).href
const seoulToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const daysBefore = n => new Date(Date.parse(`${seoulToday}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

function runChecker(name, plan, previousBody) {
  const reportPath = path.join(tmp, `${name}.json`)
  const previousPath = path.join(tmp, `${name}.prev.txt`)
  fs.writeFileSync(previousPath, previousBody || '', 'utf8')
  const out = spawnSync(process.execPath, [
    '--import', mock, path.join(root, 'scripts', 'check-tax-rule-sources.mjs'),
    '--network', '--report', reportPath, '--previous', previousPath,
  ], { cwd: root, encoding: 'utf8', env: { ...process.env, MOCK_TAX_PLAN: JSON.stringify(plan), TAX_RULE_SECOND_PASS_MS: '0' } })
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'))
  return { code: out.status, stdout: out.stdout, stderr: out.stderr, report }
}

try {
  // 1) 첫 읽기에서 세 번 다 끊겼다가 둘째 읽기에서 읽힘 → 통과.
  const recovered = runChecker('recovered', {
    'gift-prior-aggregation': ['fail', 'fail', 'fail', 'ok'],
    'financial-income-guide': ['fail', 'fail', 'fail', 'ok'],
  })
  assert.equal(recovered.code, 0, `둘째 읽기에서 읽히면 통과\n${recovered.stdout}${recovered.stderr}`)
  assert.deepEqual(recovered.report.connection.retried, ['gift-prior-aggregation', 'financial-income-guide'])
  assert.equal(recovered.report.summary.ok, 19)
  assert.match(recovered.stdout, /\[RETRY\] 접속 문제로 못 읽은 2곳/)
  assert.match(recovered.report.stateComment, /^<!-- tax-rule-watch-state \{"since":\{\}\} -->$/)

  // 2) 계속 끊김, 첫날 → 경고(2). 진짜 이유(cause.code)와 처음 못 읽은 날이 남는다.
  const firstDay = runChecker('first-day', { 'income-tax-withholding': 'fail' })
  assert.equal(firstDay.code, 2, `첫날 접속 문제는 경고\n${firstDay.stdout}${firstDay.stderr}`)
  const row = firstDay.report.sources.find(source => source.id === 'income-tax-withholding')
  assert.equal(row.errorCode, 'network_error')
  assert.equal(row.errorDetail, 'UND_ERR_CONNECT_TIMEOUT', '연결이 안 된 건지 끊긴 건지 기록에 남는다')
  assert.equal(row.retried, true)
  assert.equal(row.unavailableSince, seoulToday)
  assert.deepEqual(firstDay.report.connection.persistent, [])
  assert.equal(firstDay.report.connection.allUnavailable, false)
  assert.match(firstDay.stdout, /\[UNAVAILABLE\] income-tax-withholding \(network_error · UND_ERR_CONNECT_TIMEOUT · \d{4}-\d{2}-\d{2}부터\)/)
  assert.match(firstDay.stderr, /\[CONNECTION\]/)

  // 3) 어제부터 못 읽음(이틀째) → 아직 경고. 기억은 어제 날짜를 이어 간다.
  const secondDay = runChecker('second-day', { 'income-tax-withholding': 'fail' }, firstDay.report.stateComment.replace(seoulToday, daysBefore(1)))
  assert.equal(secondDay.code, 2, '이틀째는 경고')
  assert.equal(secondDay.report.connection.since['income-tax-withholding'], daysBefore(1))

  // 4) 그저께부터 못 읽음(사흘째) → 빨강(1).
  const thirdDay = runChecker('third-day', { 'income-tax-withholding': 'fail' }, `<!-- tax-rule-watch -->\n${stateComment({ 'income-tax-withholding': daysBefore(2) })}`)
  assert.equal(thirdDay.code, 1, `같은 곳 사흘째는 빨강\n${thirdDay.stdout}${thirdDay.stderr}`)
  assert.deepEqual(thirdDay.report.connection.persistent, ['income-tax-withholding'])
  assert.match(thirdDay.stderr, /\[PERSISTENT\] 같은 곳을 사흘째 못 읽었습니다: income-tax-withholding/)
  assert.match(thirdDay.stdout, /사흘째 못 읽음 1/)

  // 5) 다른 곳이 사흘째였어도 오늘 읽혔으면 연속이 끊겨 통과.
  const healed = runChecker('healed', {}, stateComment({ 'income-tax-withholding': daysBefore(2) }))
  assert.equal(healed.code, 0)
  assert.deepEqual(healed.report.connection.since, {})

  // 6) 404 는 다시 읽지 않고 첫날부터 빨강.
  const gone = runChecker('gone', { 'gift-deduction': '404' })
  assert.equal(gone.code, 1, '없어진 주소는 빨강')
  assert.deepEqual(gone.report.connection.retried, [], '404 는 둘째 읽기 대상이 아니다')
  assert.equal(gone.report.sources.find(source => source.id === 'gift-deduction').errorCode, 'http_404')

  // 7) 문구가 바뀌면 빨강.
  const changed = runChecker('changed', { 'income-tax-stock-rate': 'changed' })
  assert.equal(changed.code, 1, '문구 바뀜은 빨강')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

// ── 워크플로가 기억을 넘기고 되받는지 ─────────────────────────
const workflow = fs.readFileSync(path.join(root, '.github', 'workflows', 'tax-rule-watch.yml'), 'utf8')
assert.match(workflow, /check:[\s\S]*permissions:[\s\S]*issues: read[\s\S]*notify:/, '점검 잡이 열린 검토 이슈를 읽을 수 있다')
assert.match(workflow, /--previous "\$\{\{ runner\.temp \}\}\/tax-rule-previous\.txt"/, '점검 프로그램에 지난 기억을 넘긴다')
assert.match(workflow, /\.user\.login == "github-actions\[bot\]"/, '기억은 봇이 연 이슈에서만 읽는다(공개 저장소)')
assert.match(workflow, /issue\.user\?\.login === 'github-actions\[bot\]'/, '이슈 갱신도 봇이 연 이슈만')
assert.match(workflow, /String\(report\.stateComment \|\| ''\)/, '검토 이슈 본문 끝에 다음 실행의 기억을 남긴다')
assert.match(workflow, /2\)\s*\n\s*echo "::warning/, '종료 코드 2 는 경고')

console.log('test_tax_rule_streak: ok')
