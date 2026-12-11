#!/usr/bin/env node
// 매크로 신호등 FRED 받기 — GitHub Actions 배치(.github/workflows/macro-fred.yml)가 부른다.
//
// 왜 여기서 받나: Vercel 예약 실행에서는 FRED 가 응답을 주지 않았다(2026-12-01·02 세 번 연속,
// 10개 지표 모두 8초·25초 동안 무응답). 같은 코드가 GitHub 러너에서는 받아졌다(2026-11-26 첫 수집).
//
// 계산·저장 규칙은 api/macro.ts 의 refreshFredCache 그대로다(중복 구현 금지) — 장이 마지막으로 닫힌 뉴욕 평일(closedDay)을
// 이미 받았으면(macro_fred_checked) 건너뛰고(몇 시간 늦게 돌아도 그날을 받는다, 2026-12-10), 최신 관측일이 새로울 때만 KV 를 쓰며,
// 실패한 지표는 마지막 정상 값을 지킨다. Vercel 예약 실행이 먼저 받았으면 여기는 건너뛴다.
// 경제 이벤트 일정(연준 FOMC 일정표·미국 노동통계국 CPI 발표 일정)도 같은 실행이 하루 한 번 받는다(refreshEventCalendar, 2026-12-10).
// `--events-check` 는 일정만 받아 읽은 결과를 찍고 끝난다(KV 를 읽지도 쓰지도 않는다 — 사이트 형식이 바뀌었는지 볼 때).
// 필요한 환경변수: KV_REST_API_URL, KV_REST_API_TOKEN(리포 시크릿). 선택: MACRO_FORCE=true(손으로 돌릴 때).
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const srcUrl = new URL('../api/macro.ts', import.meta.url)
const require = createRequire(fileURLToPath(srcUrl))

export function loadMacro() {
  const src = fs.readFileSync(srcUrl, 'utf8')
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, require, process, console, Buffer, AbortController, URL, Intl, Date, setTimeout, clearTimeout, fetch: (...a) => globalThis.fetch(...a) }))
  return mod.exports
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const M = loadMacro()
  if (process.argv.includes('--events-check')) {
    let bad = 0
    for (const k of ['fomc', 'cpi']) {
      const p = await M.probeEventSource(k, Date.now())
      const span = l => l.length ? `${l.length}개 ${l[0][1]} ~ ${l[l.length - 1][1]}` : '0개'
      console.log(`${k} ${p.url} ${p.bytes}바이트 · 읽은 줄 ${span(p.parsed)} · ${p.error ? `실패 ${p.error}` : `쓸 줄 ${span(p.kept)}`}`)
      for (const r of (p.kept || p.parsed)) console.log('  ' + r.slice(1).join(' '))
      if (p.error) bad += 1
    }
    process.exit(bad ? 1 : 0)
  }
  // MACRO_FORCE 는 손으로 돌릴 때만(workflow_dispatch 의 force) — 이미 받은 날에도 받는다.
  // force 는 최신 관측일이 새로울 때만 바꾸는 규칙은 그대로이고 '이날 확인함'(macro_fred_checked)을 적지 않는다.
  // 일정 받기가 실패해도 FRED 받기에는 영향이 없다(마지막으로 받은 일정·화면 내장 일정이 남는다).
  const events = M.refreshEventCalendar({ force: process.env.MACRO_FORCE === 'true' }).catch(e => ({ ok: false, error: M.errorText(e) }))
  const r = await M.refreshFredCache({ force: process.env.MACRO_FORCE === 'true' })
  const ev = await events
  const failed = r.report ? Object.values(r.report).filter(x => x && x.status === 'failed').length : 0
  console.log(JSON.stringify({ ok: r.ok, skipped: r.skipped || null, day: r.day, cacheUpdated: !!r.cacheUpdated, failed,
    events: ev.skipped || (ev.report ? Object.fromEntries(Object.entries(ev.report).map(([k, x]) => [k, x.error ? `${x.status} ${x.error}` : `${x.status} ${x.count}`])) : ev.error || null) }))
  // 모두 실패한 날은 실행을 빨갛게 — 조용히 넘어가면 아무도 모른다.
  if (r.report && failed === M.FRED_SERIES.length) process.exit(1)
}
