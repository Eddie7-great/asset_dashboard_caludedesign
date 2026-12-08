#!/usr/bin/env node
// 설명 상자(마우스 올림 말풍선) 정리(2026-12-08 소연 '텍스트 박스 정돈 · 텍스트 박스가 글자를 가린다') 재발 방지.
// 1) 상자 바탕은 불투명 — 반투명이면 뒤 카드의 큰 숫자·제목이 설명 글자 사이로 비쳐 겹쳐 읽혔다.
// 2) 위에 자리가 없어 아래로 내릴 때 숫자 카드 이름표면 그 카드 아래로 — 바로 아래 큰 숫자를 덮지 않는다.
// 3) 번호 목록('1. 아내 · SCHD')은 번호 뒤에서 끊지 않는다 — 번호만 한 줄에 남았다.
// 4) 설명은 짧게 — 화면에 늘 보이는 설명 글이 상자 하나에 여러 줄로 길어지지 않게 글자 수 상한을 둔다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const read = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const scriptSource = readSource('script.js')
const cobaltSource = readSource('cobalt.js')

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1)
  }
  throw new Error(`${name} 닫는 괄호 없음`)
}

// ── 1) 불투명 바탕 ──
const ws = read('workspace-ui.css')
for (const cls of ['.cb-chart-tip', '.pro-xh-tip', '.cf-sk-tip', '.chs-tip', '.table-float-tip']) {
  const esc = cls.replace(/[.]/g, '\\.')
  assert.match(ws, new RegExp(`(^|\\n)${esc}\\{[^}]*background:linear-gradient\\(var\\(--tipbg\\),var\\(--tipbg\\)\\),var\\(--bg2\\)`), `${cls} 는 불투명 바탕(--tipbg 를 --bg2 위에)`)
}
assert.doesNotMatch(ws, /background:color-mix\(in srgb,var\(--tipbg\) \d+%,transparent\)/, '설명 상자 바탕을 반투명으로 되돌리지 않는다')

// ── 2) 아래로 내릴 때 숫자 카드를 피한다 ──
{
  const sel = scriptSource.match(/const TIP_TILE_SEL = '([^']+)'/)
  assert.ok(sel && sel[1].split(',').includes('.pro-kpi'), '지표 칸(.pro-kpi)이 숫자 카드 목록에 있다')
  const ctx = { window: { innerWidth: 1440, innerHeight: 1000 }, Math }
  vm.createContext(ctx)
  vm.runInContext(`const TIP_TILE_SEL=${JSON.stringify(sel[1])};${extractFunction(scriptSource, 'tipBounds')}\n${extractFunction(scriptSource, 'positionTableFloatTip')}`, ctx)
  const rect = (top, h, left = 300, w = 120) => ({ top, bottom: top + h, left, right: left + w, width: w, height: h })
  const tile = { getBoundingClientRect: () => rect(90, 110, 280, 240) }
  const mk = inTile => ({ getBoundingClientRect: () => rect(102, 17), closest: s => (inTile && s === sel[1] ? tile : null) })
  const tip = { style: {}, getBoundingClientRect: () => rect(0, 90, 0, 400) }
  ctx.positionTableFloatTip(tip, mk(true))
  assert.equal(tip.style.top, `${90 + 110 + 8}px`, '지표 칸 이름표의 긴 설명은 그 칸 아래로(큰 숫자를 덮지 않는다)')
  ctx.positionTableFloatTip(tip, mk(false))
  assert.equal(tip.style.top, `${102 + 17 + 8}px`, '숫자 카드 밖이면 이름표 바로 아래')
  const tip2 = { style: {}, getBoundingClientRect: () => rect(0, 40, 0, 300) }
  ctx.positionTableFloatTip(tip2, mk(true))
  assert.equal(tip2.style.top, `${102 - 40 - 8}px`, '위에 자리가 있으면 그대로 위')
}

// ── 3) 줄바꿈: 문장 끝에서 끊고, 번호 뒤에서는 끊지 않는다 ──
{
  const ctx = {}
  vm.createContext(ctx)
  vm.runInContext(extractFunction(scriptSource, 'formatTableFloatTipText'), ctx)
  const f = ctx.formatTableFloatTipText
  assert.equal(f('큰 3종목의 몫입니다. 낮을수록 좋습니다.\n1. 아내 · SCHD ₩213,210\n2. 본인 · 삼성전자 ₩173,280'),
    '큰 3종목의 몫입니다.\n낮을수록 좋습니다.\n1. 아내 · SCHD ₩213,210\n2. 본인 · 삼성전자 ₩173,280')
  assert.equal(f('목록: 1. 하나 2. 둘'), '목록: 1. 하나 2. 둘', '번호 뒤 마침표는 문장 끝이 아니다')
  assert.equal(f('Apple Inc. 입니다. 끝'), 'Apple Inc. 입니다.\n끝', '회사명 약어는 그대로')
}
assert.match(cobaltSource, /const topTip='[^']*있습니다\.\\n'\+top3Div\.map\([\s\S]*?\.join\('\\n'\);/, '배당 상위 3종목은 한 줄에 하나씩')
assert.match(cobaltSource, /const histNames=l=>[^\n]*외 \$\{n\.length-3\}종목/, '배당 성장 설명의 종목 이름은 세 개까지 + 외 N종목')

// ── 4) 설명 글자 수 상한 ──
// 고정 글(따옴표 안 글자, 변수 자리 ${…} 는 뺀 길이)이 너무 길면 상자가 4~8줄로 길어져 화면을 덮는다.
// 현금 흐름 흐름 그림 설명은 송금 계산을 바꾸는 작업이 따로 있어 그 작업에서 함께 줄인다(아래 예외).
{
  const files = ['cobalt.js', 'finance.js', 'workspace-pages.js', 'script.js'].map(readSource).join('\n')
  const pat = /data-tip=\\?"([^"\\]*)\\?"|\btip\s*:\s*(['"`])(.*?)\2|[A-Za-z]*Tip\s*=\s*(['"`])(.*?)\4/gs
  const LIMIT = 120
  const SKIP = [/^띠 굵기 = 금액/]
  const long = []
  for (const m of files.matchAll(pat)) {
    const raw = m[1] ?? m[3] ?? m[5] ?? ''
    const text = raw.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '')
    if (text.length > LIMIT && !SKIP.some(r => r.test(raw))) long.push(`${text.length}자: ${text.slice(0, 60)}…`)
  }
  assert.deepEqual(long, [], `설명 상자 글은 ${LIMIT}자 이하로 — 기준만 짧게`)
}
console.log('ok test_tip_text')
