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
// 한국은행 ECOS 기준금리·한국 CPI 도 같은 실행이 하루 한 번 받는다(refreshBokCache, 2026-12-11 — 인증키는 리포 시크릿 ECOS_API_KEY
// 에만 있어 Vercel 예약 실행은 건너뛴다). 키가 주소에 들어가므로 이 스크립트는 주소·키를 찍지 않는다.
// `--check` 는 일정·한국은행 자료를 받아 읽은 결과만 찍고 끝난다(KV 를 읽지도 쓰지도 않는다 — 사이트 형식·통계 코드가 맞는지 볼 때).
// 필요한 환경변수: KV_REST_API_URL, KV_REST_API_TOKEN(리포 시크릿). 선택: ECOS_API_KEY(없으면 한국은행 건너뜀), MACRO_FORCE=true(손으로 돌릴 때).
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
  if (process.argv.includes('--check')) {
    let bad = 0
    for (const k of ['fomc', 'cpi']) {
      const p = await M.probeEventSource(k, Date.now())
      const span = l => l.length ? `${l.length}개 ${l[0][1]} ~ ${l[l.length - 1][1]}` : '0개'
      console.log(`${k} ${p.url} ${p.bytes}바이트 · 읽은 줄 ${span(p.parsed)} · ${p.error ? `실패 ${p.error}` : `쓸 줄 ${span(p.kept)}`}`)
      for (const r of (p.kept || p.parsed)) console.log('  ' + r.slice(1).join(' '))
      if (p.error) bad += 1
    }
    // 한국은행 — 통계 코드(통계표/주기/항목)·받은 줄·화면에 줄 값만(probeBok 은 키·주소를 돌려주지 않는다).
    // 실패하면 같은 통계표에서 이름이 맞는 항목 목록을 찍는다(항목 코드가 틀렸을 때 고칠 값).
    for (const id of Object.keys(M.BOK_SERIES)) {
      const p = await M.probeBok(id, Date.now())
      console.log(`${id} ${p.code} · ${p.error ? `실패 ${p.error}` : `${p.rows}줄 ${p.first[0]} ~ ${p.last[p.last.length - 1][0]}`}`)
      for (const o of p.last) console.log('  ' + o.join(' '))
      if (p.view) console.log('  화면 ' + JSON.stringify(p.view))
      for (const r of (p.items || [])) console.log('  항목 ' + r.join(' '))
      if (p.error) bad += 1
    }
    process.exit(bad ? 1 : 0)
  }
  // MACRO_FORCE 는 손으로 돌릴 때만(workflow_dispatch 의 force) — 이미 받은 날에도 받는다.
  // force 는 최신 관측일이 새로울 때만 바꾸는 규칙은 그대로이고 '이날 확인함'(macro_fred_checked)을 적지 않는다.
  // 일정·한국은행 받기가 실패해도 FRED 받기에는 영향이 없다(마지막으로 받은 값·화면 내장 일정이 남는다).
  const events = M.refreshEventCalendar({ force: process.env.MACRO_FORCE === 'true' }).catch(e => ({ ok: false, error: M.errorText(e) }))
  const bok = M.refreshBokCache({ force: process.env.MACRO_FORCE === 'true' }).catch(() => ({ ok: false, error: 'bok_failed' }))
  const r = await M.refreshFredCache({ force: process.env.MACRO_FORCE === 'true' })
  const ev = await events, bk = await bok
  const failed = r.report ? Object.values(r.report).filter(x => x && x.status === 'failed').length : 0
  const bokFailed = bk.report ? Object.values(bk.report).filter(x => x && x.status === 'failed').length : 0
  console.log(JSON.stringify({ ok: r.ok, skipped: r.skipped || null, day: r.day, cacheUpdated: !!r.cacheUpdated, failed,
    events: ev.skipped || (ev.report ? Object.fromEntries(Object.entries(ev.report).map(([k, x]) => [k, x.error ? `${x.status} ${x.error}` : `${x.status} ${x.count}`])) : ev.error || null),
    bok: bk.skipped || (bk.report ? Object.fromEntries(Object.entries(bk.report).map(([k, x]) => [k, `${x.status} ${x.date || '—'}${x.error ? ` ${x.error}` : ''}`])) : bk.error || null),
    bokRetried: bk.retried && bk.retried.length ? bk.retried : undefined }))
  // 모두 실패한 날은 실행을 빨갛게 — 조용히 넘어가면 아무도 모른다(FRED 전부, 또는 한국은행 전부 — 인증키가 틀렸을 때도 여기서 드러난다).
  // 한국은행이 연결 문제로만 실패했고 사흘 안에 받은 값이 있으면(bk.soft) 경고만 남긴다 — 다음 실행이 다시 받는다('경보는 진짜 신호만',
  // docs/invariants.md. 2026-12-11 운영 첫 실행에서 한 러너만 연결 시간 초과). 인증키 오류·처음 받기 실패·사흘 넘게 못 받은 것은 빨갛게.
  if (r.report && failed === M.FRED_SERIES.length) process.exit(1)
  if (bk.soft) console.log(`::warning title=한국은행 자료::연결이 안 돼 마지막 값을 지킴(다음 실행이 다시 받음) ${Object.entries(bk.report).filter(([, x]) => x.status === 'failed').map(([k, x]) => `${k} ${x.error}`).join(' · ')}`)
  if (bk.report && bokFailed === Object.keys(M.BOK_SERIES).length && !bk.soft) process.exit(1)
}
