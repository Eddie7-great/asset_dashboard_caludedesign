#!/usr/bin/env node
// 카드 '읽는 법'(사용자 결정 2026-12-10 A안 — 소연 '주석·설명 카드는 팝업 등으로, 페이지 누더기 안 되게').
// 늘 펼쳐 두던 설명·각주는 카드 제목 옆 '읽는 법' 단추(cbNoteBtn) 뒤로 옮기고, 상태에 따라 바뀌는 글
// (잠정 점수·일봉 못 받음·자료 못 받음 등)은 화면에 그대로 둔다. 창은 body 하나, 설명 상자와 같은 불투명 톤.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const read = f => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const cobalt = read('cobalt.js')
const all = readSource('cobalt.js') + read('finance.js') + read('workspace-pages.js')
const css = read('workspace-ui.css')

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1)
  }
  throw new Error(name)
}

// 1) 단추 한 벌: 진짜 button, 글자는 늘 '읽는 법', 글은 template 에(화면에 그려지지 않는다)
const ctx = vm.createContext({})
vm.runInContext('var cbEsc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/"/g,"&quot;");\n' + extractFunction(cobalt, 'cbNoteBtn'), ctx)
const b = ctx.cbNoteBtn('k1', '<p>설명</p>', '판단 방법과 한계')
assert.match(b, /^<button type="button" class="cb-note-btn" data-note="k1" data-note-title="판단 방법과 한계" aria-haspopup="dialog" aria-expanded="false"><span class="cb-note-i" aria-hidden="true">i<\/span>읽는 법<\/button><template class="cb-note-body"><p>설명<\/p><\/template>$/)
assert.match(ctx.cbNoteBtn('k2', 'x'), /data-note-title="읽는 법"/, '제목이 없으면 창 머리도 읽는 법')

// 2) 창: Esc·바깥 누르기·닫기 단추로 닫고, 화면을 옮기면 닫고, 다시 그리면 같은 단추에 다시 붙는다
assert.match(cobalt, /e\.key === 'Escape' && _cbNoteOpen/)
assert.match(cobalt, /switchView = function\(id, btn\)\{\n  if \(_cbNoteOpen\) cbNoteClose\(false\);/)
assert.match(cobalt, /if \(_cbNoteOpen\) cbNotePlace\(\);/, 'cbRerender 뒤 다시 붙이기')
assert.match(cobalt, /window\.innerWidth <= 768\)\{ pop\.classList\.add\('is-sheet'\)/, '휴대폰은 아래에서 올라오는 창')

// 3) 톤: 설명 상자 토큰·불투명, 흐림·움직임 없음
const popCss = css.match(/\.cb-note-pop\{[^}]*\}/)[0]
assert.match(popCss, /background:linear-gradient\(var\(--tipbg\),var\(--tipbg\)\),var\(--bg2\)/)
assert.match(popCss, /box-shadow:var\(--tipshadow\)/)
assert.doesNotMatch(css.match(/\/\* 카드 '읽는 법'[\s\S]*?@media print\{\.cb-note-btn,\.cb-note-pop\{display:none\}\}/)[0], /backdrop-filter|animation|transition/)

// 4) 늘 펼친 설명은 화면에 다시 그리지 않는다(단추 뒤로)
for (const [re, why] of [
  [/<div class="cb-panel chs-guide">/, '차트 공부 읽는 법 카드'],
  [/<div class="cb-panel trd-note">/, '추세·가치·매크로·종목 찾기 판단 방법 카드'],
  [/<p class="cal-foot">/, '일정 각주'],
  [/<p class="acct-foot">/, '계좌별 각주'],
  [/<small class="scr-foot">/, '종목 찾기 표 각주'],
  [/<p class="fin-goal-hero-note">/, '목표 색 설명'],
  [/<p class="fin-mc-note">/, '모의실험 각주'],
  [/<p class="cb-gift-sum-foot">|<p class="cb-gift-ledger-foot">/, '증여 각주'],
  [/<p class="cb-fx-note">엔화는/, '환율 효과 각주'],
  [/<p class="cb-tax-ts-note">막대의/, '연금 세액공제 각주'],
  [/<small class="fin-disclaimer">투자 권유가 아닙니다/, '매크로 비중 제안 안내'],
]) assert.doesNotMatch(all, re, why)
for (const key of ['mtl', 'chs-guide', 'trd-note', 'val-note', 'mac-note', 'scr-note', 'cal-note', 'acct-note', 'goal-note', 'mc-note', 'gift-sum-note', 'gift-ledger-note', 'fx-note', 'tax-ts-note', 'tax-hv-note', 'tsell-note', 'risk-note', 'vc-note'])
  assert.match(all, new RegExp(`cbNoteBtn\\('${key}'`), key)

// 5) 상태 글은 화면에 남긴다
assert.match(all, /<p class="cb-risk-note">\$\{r\.provisional\?'ETF 구성 자료를 다 받기 전이라 잠정 점수입니다/, '잠정 점수')
assert.match(all, /<p class="cb-vc-foot">\$\{\[failed\.length\?`일봉 못 받음/, '일봉 못 받음')
assert.match(all, /<p class="mtl-empty">매크로 자료를 받지 못해/, '매크로 자료 못 받음')

console.log('PASS 카드 읽는 법(늘 펼친 설명은 단추 뒤로, 상태 글은 화면에)')
