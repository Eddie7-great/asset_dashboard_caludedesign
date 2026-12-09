// 미끄러지는 선택 표시(2026-12-09 사용자 결정 — 디자이너 리뷰 인터랙션 시안 '마음에 들어').
// 기간·보기 버튼(.pro-seg)과 머리줄 소유주 버튼의 선택 판이 누른 버튼으로 미끄러진다. 화면을 innerHTML 로 다시 그려도
// 누르기 직전 자리에서 새 자리로 옮기고(FLIP), 누르지 않은 변화(화면 들어가기·시세 갱신·소유주 잇기)는 그 자리에 바로 놓는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const root = new URL('../../', import.meta.url)
const ws = fs.readFileSync(new URL('workspace-ui.css', root), 'utf8')
const cobalt = readSource('cobalt.js')

// ── 가짜 DOM: 묶음(host)·버튼·선택 판 ──
let views = 'view-cdash'
class El {
  constructor(tag, o = {}) {
    this.tagName = tag.toUpperCase(); this.id = o.id || ''; this.attrs = { ...(o.attrs || {}) }; this.cls = new Set(o.cls || [])
    this.children = []; this.parentElement = null; this.style = {}; this.rect = o.rect || { left: 0, top: 0, width: 0, height: 0 }; this.hidden = false
    this.clientLeft = o.border ?? 0; this.clientTop = o.border ?? 0; this.scrollLeft = 0; this.scrollTop = 0; this.host = !!o.host; this.muts = 0
    const self = this
    this.classList = {
      add: c => { self.cls.add(c); self.muts++ }, remove: c => { self.cls.delete(c); self.muts++ }, contains: c => self.cls.has(c),
    }
  }
  get offsetWidth() { return this.rect.width }
  get className() { return [...this.cls].join(' ') }
  set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)) }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null }
  setAttribute(k, v) { this.attrs[k] = String(v) }
  append(...els) { els.forEach(e => { e.parentElement = this; this.children.push(e) }); return this }
  prepend(e) { e.parentElement = this; this.children.unshift(e) }
  remove() { const p = this.parentElement; if (p) p.children.splice(p.children.indexOf(this), 1); this.parentElement = null }
  isHidden() { for (let e = this; e; e = e.parentElement) if (e.hidden) return true; return false }
  getClientRects() { return this.isHidden() ? [] : [this.rect] }
  getBoundingClientRect() {
    if (this.cls.has('seg-ind')) {   // 판은 놓인 자리 그대로(묶음 안쪽 기준 → 화면 기준)
      const p = this.parentElement, m = /translate\(([-\d.]+)px,([-\d.]+)px\)/.exec(this.style.transform || '') || [0, 0, 0]
      return { left: p.rect.left + p.clientLeft + +m[1], top: p.rect.top + p.clientTop + +m[2], width: parseFloat(this.style.width) || 0, height: parseFloat(this.style.height) || 0 }
    }
    return this.rect
  }
  matches(sel) {
    if (sel === '.on,.active') return this.cls.has('on') || this.cls.has('active')
    return this.host   // CB_SEG_SEL
  }
  closest(sel) { for (let e = this; e; e = e.parentElement) if (sel === '#page-head' ? e.id === 'page-head' : false) return e; return null }
  querySelector(sel) {
    if (sel === ':scope>.on,:scope>.active') return this.children.find(c => c.cls.has('on') || c.cls.has('active')) || null
    if (sel === ':scope>.seg-ind') return this.children.find(c => c.cls.has('seg-ind')) || null
    throw new Error('querySelector ' + sel)
  }
}
const all = []
const btn = (label, left, width, on, cls = 'on') => new El('button', { cls: on ? [cls] : [], attrs: { label }, rect: { left, top: 10, width, height: 24 } })
function seg(o) {
  const h = new El('div', { host: true, id: o.id, attrs: o.label ? { 'aria-label': o.label } : {}, rect: { left: o.left, top: 8, width: 300, height: 30 }, border: 1 })
  h.append(...o.btns); o.parent.append(h); all.push(h); return h
}
const head = new El('div', { id: 'page-head' }), body = new El('div', { id: 'view-cdash' })
const ctx = vm.createContext({
  document: {
    querySelectorAll: () => all.filter(h => h.parentElement),
    querySelector: s => (s === '.view-section.active' ? { id: views } : null),
    createElement: t => new El(t),
  },
  Date, Math,
})
const start = cobalt.indexOf('const CB_SEG_SEL'), end = cobalt.indexOf('(function cbSegWatch(){')
assert.ok(start > 0 && end > start, '미끄러지는 선택 표시 코드')
// 맨 위 const/let 은 vm 전역 객체에 안 붙으므로 var 로 바꿔 읽는다(밖에서 누른 기록을 넣고 꺼내 본다)
vm.runInContext(cobalt.slice(start, end).replace(/^const CB_SEG_SEL/m, 'var CB_SEG_SEL').replace(/^let _cbSegPress/m, 'var _cbSegPress'), ctx)
assert.equal(ctx.CB_SEG_SEL, '.pro-seg,#page-head .owner-tabs,#cf-owner-bar,#bubble-owner-bar', '기간·보기 버튼 + 머리줄 소유주 버튼 세 곳')

// ① 처음: 판을 선택 버튼 자리(묶음 안쪽 기준)에 바로 놓는다 — 움직임 없음
let owners = seg({ parent: head, left: 1000, btns: [btn('전체', 1004, 48, true, 'active'), btn('본인', 1054, 48, false), btn('아내', 1104, 48, false)] })
const period = seg({ parent: body, left: 500, label: '기간', btns: [btn('1M', 503, 33, false), btn('1Y', 538, 33, true)] })
ctx.cbSegSync()
const ind = h => h.querySelector(':scope>.seg-ind')
assert.ok(owners.cls.has('seg-slide') && period.cls.has('seg-slide'), '묶음에 .seg-slide(선택 버튼 자신의 바탕을 지운다)')
assert.equal(owners.children[0], ind(owners), '판은 묶음의 첫 자식')
assert.equal(ind(owners).getAttribute('aria-hidden'), 'true')
assert.equal(ind(owners).style.transform, 'translate(3px,1px)', '묶음 테두리 안쪽 기준 자리')
assert.equal(ind(owners).style.width, '48px')
assert.ok(!ind(owners).cls.has('is-moving') && !ind(period).cls.has('is-moving'), '처음 놓을 때는 움직이지 않는다')

// ② 누르지 않은 변화(소유주 잇기·시세 갱신 재렌더): 바로 옮긴다
const pick = (h, label, cls = 'active') => h.children.forEach(c => { if (c.tagName === 'BUTTON') { if (c.attrs.label === label) c.cls.add(cls); else c.cls.delete(cls) } })
pick(owners, '아내')
ctx.cbSegSync()
assert.equal(ind(owners).style.transform, 'translate(103px,1px)')
assert.ok(!ind(owners).cls.has('is-moving'), '누르지 않았으면 움직이지 않는다')

// ③ 누름 → 화면을 통째로 다시 그림(새 묶음) → 누르기 전 자리에서 새 자리로 미끄러진다
const from = ctx.cbSegPos(ind(owners), owners)
ctx._cbSegPress = { key: ctx.cbSegKey(owners), from, t: Date.now() }
owners.remove()
const owners2 = seg({ parent: head, left: 1000, btns: [btn('전체', 1004, 48, false), btn('본인', 1054, 48, true, 'active'), btn('아내', 1104, 48, false)] })
assert.equal(ctx.cbSegKey(owners2), ctx._cbSegPress.key, '다시 그린 묶음도 같은 이름(머리줄·화면·자리)')
const placed = []
const origPlace = ctx.cbSegPlace
ctx.cbSegPlace = (i, p) => { placed.push(`${p.x},${i.cls.has('is-moving')}`); origPlace(i, p) }
ctx.cbSegSync()
assert.deepEqual(placed.filter((x, k) => k < 2), ['103,false', '53,true'], '누르기 전 자리(아내)에 먼저 놓고, 움직임을 켠 뒤 새 자리(본인)로')
assert.equal(ctx._cbSegPress, null, '누른 기록은 한 번 쓰고 지운다')
assert.equal(ind(owners2).style.transform, 'translate(53px,1px)')
ctx.cbSegPlace = origPlace

// ④ 누른 기록이 있어도 아직 다시 그리기 전(선택이 그대로)이면 기록을 남겨 둔다
ctx._cbSegPress = { key: ctx.cbSegKey(period), from: { x: 2, y: 1, w: 33, h: 24 }, t: Date.now() }
ctx.cbSegSync()
assert.ok(ctx._cbSegPress, '선택이 아직 안 바뀌었으면 기다린다')
pick(period, '1M', 'on')
ctx.cbSegSync()
assert.ok(ind(period).cls.has('is-moving') && ind(period).style.transform === 'translate(2px,1px)', '바뀌면 그때 미끄러진다')

// ⑤ 다른 묶음을 누른 기록·오래된 기록은 쓰지 않는다
ctx._cbSegPress = { key: 'head|view-cdash|||9', from: { x: 0, y: 0, w: 1, h: 1 }, t: Date.now() }
pick(period, '1Y', 'on')
ctx.cbSegSync()
assert.ok(!ind(period).cls.has('is-moving'), '다른 묶음의 누름으로 움직이지 않는다')
ctx._cbSegPress = { key: ctx.cbSegKey(period), from: { x: 2, y: 1, w: 33, h: 24 }, t: Date.now() - 5000 }
pick(period, '1M', 'on')
ctx.cbSegSync()
assert.ok(!ind(period).cls.has('is-moving'), '1.5초 지난 누름은 쓰지 않는다')

// ⑥ 숨은 묶음은 재지 않고 판을 걷는다(다시 보일 때 버튼 자신의 바탕이 보이게)
head.hidden = true
ctx.cbSegSync()
assert.ok(!owners2.cls.has('seg-slide') && ind(owners2) === null, '숨으면 판·표시를 걷는다')
head.hidden = false

// ⑦ 묶음 이름: 같은 화면의 이름표가 다른 묶음은 따로, 머리줄과 본문도 따로, 화면이 바뀌면 따로
const mode = seg({ parent: body, left: 900, label: '그래프 기준', btns: [btn('실제', 903, 60, true), btn('가정', 965, 60, false)] })
assert.notEqual(ctx.cbSegKey(mode), ctx.cbSegKey(period))
assert.match(ctx.cbSegKey(period), /^body\|view-cdash\|\|기간\|/)
assert.match(ctx.cbSegKey(owners2), /^head\|view-cdash\|/)
views = 'view-perf2'
assert.notEqual(ctx.cbSegKey(period), 'body|view-cdash||기간|0', '다른 화면이면 다른 묶음(화면을 옮겨 들어올 때 미끄러지지 않는다)')

// ── 이어 붙인 곳 ──
assert.match(cobalt, /mo\.observe\(document\.body, \{ subtree:true, childList:true, attributes:true, attributeFilter:\['class'\] \}\)/, '다시 그리기·선택 클래스 바뀜을 본다')
assert.match(cobalt, /if \(_cbSegPress\) cbSegSync\(\); else \{ cbSegMark\(\); later\(\); \}\n    mo\.takeRecords\(\);/, '누른 직후는 바로, 아니면 표시만 먼저 + 자리는 한 프레임에 한 번, 스스로 낸 변화는 버린다')
assert.match(cobalt, /document\.addEventListener\('click', e => \{[\s\S]*?_cbSegPress = \{ key: cbSegKey\(host\), from: cbSegPos\(ind \|\| on, host\), t: Date\.now\(\) \};\n  \}, true\);/, '누르는 순간(캡처) 판이 보이는 자리를 적는다')
assert.match(cobalt, /window\.addEventListener\('resize', later\);/, '창 폭이 바뀌면 다시 놓는다')

// ── CSS: 판 하나, 움직임은 누를 때만(.is-moving)·토큰, 움직임 줄이기에서 끔, 하드코딩 색 없음 ──
const block = ws.slice(ws.indexOf('/* ===== 미끄러지는 선택 표시(2026-12-09'), ws.indexOf('/* ===== 알림 쌓기(2026-12-09'))
assert.ok(block.length > 200, '미끄러지는 선택 표시 CSS 블록')
const rules = block.replace(/\/\*[\s\S]*?\*\//g, '')
assert.match(rules, /\.seg-slide\{position:relative;isolation:isolate\}/)
assert.match(rules, /\.seg-ind\{position:absolute;left:0;top:0;z-index:-1;border-radius:var\(--r-sm\);background:var\(--seg-on\);pointer-events:none\}/, '판은 선택 버튼과 같은 --seg-on·--r-sm')
assert.match(rules, /\.seg-ind\.is-moving\{transition:transform var\(--dur\) var\(--ease-out\),width var\(--dur\) var\(--ease-out\),height var\(--dur\) var\(--ease-out\)\}/, '움직임은 토큰, 누를 때만')
assert.match(rules, /\.pro-seg\.seg-slide>button\.on,#page-head \.seg-slide>\.owner-btn\.active\{background:transparent;box-shadow:none\}/, '판과 두 겹이 되지 않게')
assert.match(rules, /#page-head \.seg-slide>\.owner-btn\{transition-property:color\}/, '선택 버튼 바탕 바뀜은 판이 맡는다')
assert.match(rules, /@media\(prefers-reduced-motion:reduce\)\{\.seg-ind\.is-moving\{transition:none\}\}/)
assert.doesNotMatch(rules, /#[0-9a-f]{3,6}\b|animation/i, '하드코딩 색·애니메이션 없음')
console.log('PASS: 미끄러지는 선택 표시(처음 놓기·누를 때만 미끄러짐·다시 그린 묶음·숨은 묶음·CSS)')
