// 사이드바 하위 메뉴(2026-12-09 사용자 결정 — 디자이너 리뷰 시안 '마음에 들어').
// PC 에서는 머리줄의 세부 메뉴(#page-sections)·보기 전환(#view-mode-bar)·현금 흐름 탭(#cf-header-tabs)이 하던 일을
// 사이드바가 맡는다 — 지금 화면의 메뉴만 펼치고, 머리줄 세 줄은 휴대폰만 쓴다.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const nav = readSource('navigation.js'), script = readSource('script.js'), ws = readSource('workspace-ui.css'), html = readSource('index.html');

// ── 가짜 DOM: 메뉴 버튼 8개 + 사이드바 목록 ──
function el(id) {
  const attrs = {}, cls = new Set(), after = [], inner = [];
  return { id, attrs, cls, after, inner, style: {}, textContent: '',
    setAttribute: (k, v) => { attrs[k] = String(v); }, removeAttribute: k => { delete attrs[k]; }, getAttribute: k => (k in attrs ? attrs[k] : null),
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); } },
    querySelector: s => (s === '.sub-chev' && inner.length ? {} : null),
    insertAdjacentHTML: (where, h) => (where === 'afterend' ? after : inner).push(h) };
}
const MENUS = ['dashboard', 'holdings', 'perf2', 'divm', 'plan2', 'cashflow', 'tax2', 'report2'];
const btns = Object.fromEntries(MENUS.map(m => [m, el('menu-' + m)]));
const list = Object.assign(el('sidebar-menu'), { scrollHeight: 300, clientHeight: 300, scrollTop: 0,
  querySelectorAll: () => [], querySelector: () => null, addEventListener: () => {} });
const badge = Object.assign(el('cf-fixed-pending-badge'), { textContent: '2', style: { display: 'inline-flex' } });
let active = 'cdash';
const calls = [];
const ctx = vm.createContext({
  document: {
    getElementById: id => (id === 'sidebar-menu' ? list : id === 'cf-fixed-pending-badge' ? badge : btns[id.replace('menu-', '')] || null),
    querySelector: s => (s === '.view-section.active' ? { id: 'view-' + active } : null),
    querySelectorAll: () => [],
    activeElement: null,
  },
  window: { addEventListener: () => {} },
  switchView: id => { calls.push('view:' + id); active = id; },
  switchCashFlowSection: sec => calls.push('section:' + sec),
  _cfSection: 'monthly',
  currentOwner: '전체',
});
vm.runInContext(nav, ctx);
const groups = JSON.parse(vm.runInContext('JSON.stringify(APP_NAV)', ctx));
const group = m => groups.find(g => g.menu === m);
const labels = m => vm.runInContext(`navSideItems(APP_NAV.find(g=>g.menu==='${m}')).map(i=>i.label)`, ctx);

// ── 하위 항목: 세부 메뉴 + 보기 전환을 풀어 쓴 목록, 하나뿐인 메뉴는 펼치지 않는다 ──
assert.deepEqual([...labels('holdings')], ['보유 종목', '계좌별', '적립식'], '자산 관리 = 보기 셋(구성원별은 2026-12-10 없앰, 머리줄 보기 전환 줄과 같은 순서)');
assert.deepEqual([...labels('perf2')], ['성과', '리스크', '비중 지도', 'ETF 속 종목', '차트 공부', '종목 찾기'], "투자 분석의 '구성'은 비중 지도·ETF 속 종목으로 풀어 쓴다");
assert.deepEqual([...labels('plan2')], ['목표', '리밸런싱']);
assert.deepEqual([...labels('cashflow')], ['월별 현금흐름', '고정비 관리', '일정'], '현금 흐름 = 머리줄 탭 셋(월별·고정비는 같은 화면의 구역)');
assert.deepEqual([...labels('tax2')], ['실현손익·세금', '가족 증여']);
assert.deepEqual([...labels('report2')], ['월간', '연간']);
assert.deepEqual([...labels('dashboard')], [], '홈은 하위 메뉴 없음');
assert.deepEqual([...labels('divm')], [], '배당은 하위 메뉴 없음');

// 머리줄에서 갈 수 있던 화면은 모두 사이드바에서도 간다(종목 상세 trend2·value2·macro2 는 표에서 들어가는 화면이라 제외)
const sideViews = new Set(vm.runInContext('APP_NAV.flatMap(g=>navSideItems(g).map(i=>i.view))', ctx));
const modes = JSON.parse(vm.runInContext('JSON.stringify(NAV_MODES)', ctx));
const headViews = new Set([...groups.filter(g => g.views.length > 1).flatMap(g => g.views.map(v => v[0])), ...Object.values(modes).flat().map(v => v[0]), 'cal2']);
for (const v of headViews) assert.ok(sideViews.has(v), `${v} 는 사이드바 하위 메뉴에 있다`);

// ── 지금 항목: 화면 id, 하위에 없는 화면은 그 화면을 품은 항목, 현금 흐름은 구역 ──
const on = (m, id) => { const h = ctx.navSideHtml(group(m), id); return [...h.matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]+)/g)].map(x => x[1]); };
assert.deepEqual(on('perf2', 'etf2'), ['ETF 속 종목'], 'ETF 속 종목만 켜진다(비중 지도는 아님)');
assert.deepEqual(on('perf2', 'trend2'), ['종목 찾기'], '종목 상세에서는 종목 찾기');
assert.deepEqual(on('holdings', 'dca2'), ['적립식']);
assert.deepEqual(on('cashflow', 'cal2'), ['일정']);
assert.deepEqual(on('cashflow', 'cashflow'), ['월별 현금흐름']);
ctx._cfSection = 'fixed';
assert.deepEqual(on('cashflow', 'cashflow'), ['고정비 관리'], '고정비 구역이면 고정비 관리');
ctx._cfSection = 'monthly';
const cfHtml = ctx.navSideHtml(group('cashflow'), 'cashflow');
assert.match(cfHtml, /고정비 관리<span class="cf-fixed-pending-badge side-sub-badge" data-cf-pending title="확인할 자동이체">2<\/span>/, "고정비 관리 옆 '확인할 자동이체' 숫자는 머리줄 배지와 같은 값");
badge.style.display = 'none';
assert.match(ctx.navSideHtml(group('cashflow'), 'cashflow'), /data-cf-pending title="확인할 자동이체" hidden>/, '확인할 것이 없으면 숨김');
// 링크 = 진짜 주소(#view=, 새 탭 열기) + 누름은 navSideGo 한 곳. 인라인 onkeydown 금지(Enter 는 링크 기본 동작)
assert.match(cfHtml, /<a href="#view=cal2" data-side-key="cal2" onclick="return navSideGo\(event,'cal2',''\)">일정<\/a>/);
assert.match(cfHtml, /<a href="#view=cashflow" data-side-key="cashflow:fixed" onclick="return navSideGo\(event,'cashflow','fixed'\)">/);
assert.doesNotMatch(nav, /onkeydown/);

// ── 펼치기: 지금 화면의 메뉴만, 부모는 aria-expanded, 지금 화면 표시(aria-current="page")는 하위 한 곳 ──
active = 'acct2';
btns.holdings.setAttribute('aria-current', 'page');
ctx.navSideSync('acct2');
const h = btns.holdings;
assert.ok(h.cls.has('has-sub') && h.cls.has('sub-open'), '자산 관리가 펼쳐진다');
assert.equal(h.attrs['aria-expanded'], 'true');
assert.equal(h.attrs['aria-current'], 'true', "펼친 부모는 '묶음' 표시(true) — 'page' 는 하위 항목");
assert.equal(h.attrs['aria-controls'], 'side-sub-holdings');
assert.equal(h.after.length, 1);
assert.match(h.after[0], /^<div class="side-sub" id="side-sub-holdings" role="group" aria-label="자산 관리 하위 메뉴">/);
assert.match(h.after[0], /<a href="#view=acct2" data-side-key="acct2" aria-current="page"[^>]*>계좌별<\/a>/);
assert.equal(h.inner.length, 1, '꺾쇠는 한 번만 붙인다');
for (const m of ['perf2', 'plan2', 'cashflow', 'tax2', 'report2']) {
  assert.ok(btns[m].cls.has('has-sub') && !btns[m].cls.has('sub-open'), `${m} 는 꺾쇠만(접힘)`);
  assert.equal(btns[m].attrs['aria-expanded'], 'false');
  assert.equal(btns[m].after.length, 0);
}
for (const m of ['dashboard', 'divm']) {
  assert.ok(!btns[m].cls.has('has-sub'), `${m} 는 하위 메뉴 없음`);
  assert.equal(btns[m].attrs['aria-expanded'], undefined);
}
ctx.navSideSync('acct2');
assert.equal(h.inner.length, 1, '다시 그려도 꺾쇠는 하나');
// 휴대폰 폭(≤768px): 하위 메뉴를 그리지 않고 부모를 원래 '지금 화면'(page)으로 되돌린다 — 폭이 바뀌면 다시 맞춘다
let mqListeners = 0;
ctx.window.matchMedia = q => ({ matches: q !== '(min-width:769px)', addEventListener: (t, f) => { if (t === 'change' && typeof f === 'function') mqListeners++; } });
h.after.length = 0;
ctx.navSideSync('acct2');
assert.equal(mqListeners, 1, '폭 경계(769px)를 넘으면 다시 그린다');
assert.ok(!h.cls.has('has-sub') && !h.cls.has('sub-open'));
assert.equal(h.attrs['aria-current'], 'page');
assert.equal(h.attrs['aria-expanded'], undefined);
assert.equal(h.after.length, 0, '휴대폰은 하위 메뉴 없음(머리줄 탭을 쓴다)');
ctx.navSideSync('acct2');
assert.equal(mqListeners, 1, '듣는 것은 한 번만');
delete ctx.window.matchMedia;

// ── 누름: 수정키는 브라우저(새 탭)에 맡기고, 현금 흐름 구역은 cfSectionTab 으로 ──
calls.length = 0;
let prevented = 0;
const ev = mods => ({ ...mods, preventDefault: () => { prevented++; } });
assert.equal(ctx.navSideGo(ev({ ctrlKey: true }), 'risk2', ''), true, 'Ctrl+누름은 새 탭');
assert.deepEqual(calls, []);
assert.equal(ctx.navSideGo(ev({}), 'risk2', ''), false);
assert.deepEqual(calls, ['view:risk2']);
assert.equal(prevented, 1);
calls.length = 0; active = 'risk2';
ctx.navSideGo(ev({}), 'cashflow', 'fixed');
assert.deepEqual(calls, ['view:cashflow', 'section:fixed'], '다른 화면에서 고정비 관리 → 현금 흐름을 연 뒤 고정비 구역');

// ── 이어 붙인 곳 ──
assert.match(nav, /navCfTabs\(id\);\n  mobSync\(id\);\n  navSideSync\(id\);/, 'navSync 가 화면을 옮길 때마다 하위 메뉴를 다시 그린다');
assert.match(script, /function switchCashFlowSection[\s\S]*?if \(typeof navSideSync === 'function'\) navSideSync\(\);[^\n]*\n\}/, '월별·고정비 구역을 바꾸면 하위 메뉴 표시도');
assert.match(script, /document\.querySelectorAll\('\.side-sub-badge\[data-cf-pending\]'\)\.forEach\(b=>\{b\.hidden=!pending\.length;b\.textContent=String\(pending\.length\);\}\);/, '확인할 자동이체 숫자를 사이드바에도');
assert.match(html, /<nav class="menu-list compact-menu" id="sidebar-menu" aria-label="주요 화면">/);

// ── CSS: PC 에서만 머리줄 세 줄을 숨기고 사이드바 하위 메뉴를 그린다 ──
const pc = ws.slice(ws.indexOf('/* ===== 사이드바 하위 메뉴(2026-12-09'));
assert.ok(pc.length > 0, '사이드바 하위 메뉴 CSS 블록');
assert.match(pc, /@media\(min-width:769px\)\{\n  #page-sections,#view-mode-bar,#cf-header-tabs\{display:none!important\}/, 'PC 는 머리줄 세부 메뉴·보기 전환·현금 흐름 탭을 숨긴다');
assert.match(pc, /\.side-sub a\[aria-current="page"\]\{color:var\(--nav-on\);font-weight:700\}/, '지금 항목은 --nav-on(세 테마 대비 맞춘 색)');
assert.match(pc, /\.side-sub a\[aria-current="page"\]::before\{[^}]*background:var\(--nav-on\)\}/);
assert.match(pc, /\.menu-col \.menu-btn\.sub-open,\.menu-col \.menu-btn\.sub-open:hover\{background:transparent;/, '펼친 부모는 바탕 강조 없이');
assert.match(pc, /#sidebar-menu\{overscroll-behavior:contain\}/);
assert.match(pc, /#sidebar-menu\.fade-bottom\{[^}]*mask-image:linear-gradient\(#000 calc\(100% - 28px\),transparent\)\}/, '아래로 더 있으면 끝을 흐리게');
assert.match(pc, /@media\(max-width:768px\)\{\.side-sub,\.menu-btn \.sub-chev\{display:none!important\}\}/, '휴대폰은 머리줄 탭 그대로, 서랍에 하위 메뉴 없음');
assert.match(pc, /@media\(prefers-reduced-motion:reduce\)\{\.menu-btn \.sub-chev\{transition:none!important\}\}/);
assert.match(pc, /\.sub-chev\{[^}]*transition:transform var\(--dur\) var\(--ease-out\)\}/, '꺾쇠 회전은 움직임 토큰');
console.log('PASS: 사이드바 하위 메뉴(항목·지금 표시·펼치기·누름·CSS)');
