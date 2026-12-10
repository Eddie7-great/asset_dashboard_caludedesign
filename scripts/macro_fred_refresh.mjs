#!/usr/bin/env node
// 매크로 신호등 FRED 받기 — GitHub Actions 배치(.github/workflows/macro-fred.yml)가 부른다.
//
// 왜 여기서 받나: Vercel 예약 실행에서는 FRED 가 응답을 주지 않았다(2026-12-01·02 세 번 연속,
// 10개 지표 모두 8초·25초 동안 무응답). 같은 코드가 GitHub 러너에서는 받아졌다(2026-11-26 첫 수집).
//
// 계산·저장 규칙은 api/macro.ts 의 refreshFredCache 그대로다(중복 구현 금지) — 장이 마지막으로 닫힌 뉴욕 평일(closedDay)을
// 이미 받았으면(macro_fred_checked) 건너뛰고(몇 시간 늦게 돌아도 그날을 받는다, 2026-12-10), 최신 관측일이 새로울 때만 KV 를 쓰며,
// 실패한 지표는 마지막 정상 값을 지킨다. Vercel 예약 실행이 먼저 받았으면 여기는 건너뛴다.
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
  // MACRO_FORCE 는 손으로 돌릴 때만(workflow_dispatch 의 force) — 이미 받은 날에도 받는다.
  // force 는 최신 관측일이 새로울 때만 바꾸는 규칙은 그대로이고 '이날 확인함'(macro_fred_checked)을 적지 않는다.
  const r = await M.refreshFredCache({ force: process.env.MACRO_FORCE === 'true' })
  const failed = r.report ? Object.values(r.report).filter(x => x && x.status === 'failed').length : 0
  console.log(JSON.stringify({ ok: r.ok, skipped: r.skipped || null, day: r.day, cacheUpdated: !!r.cacheUpdated, failed }))
  // 모두 실패한 날은 실행을 빨갛게 — 조용히 넘어가면 아무도 모른다.
  if (r.report && failed === M.FRED_SERIES.length) process.exit(1)
}
