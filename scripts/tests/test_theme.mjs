// 테마: 라이트(기본) / 네이비 / 다크 — 모두 리퀴드 글래스(2026-11-24). 예전 판의 저장값은 한 번만 옮긴다(themeV 3).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const root = new URL('../../', import.meta.url);
const script = readSource('script.js');
const style = fs.readFileSync(new URL('style.css', root), 'utf8');
const ws = fs.readFileSync(new URL('workspace-ui.css', root), 'utf8');

const themes = script.match(/const THEMES = \[[^\]]*\];/)[0];
const savedTheme = script.match(/function _savedTheme\(\)\{[\s\S]*?\n\}/)[0];

function run(initial) {
  const store = new Map(Object.entries(initial));
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
  };
  const ctx = vm.createContext({ localStorage });
  vm.runInContext(`${themes}\n${savedTheme}\nresult = _savedTheme();`, ctx);
  return { theme: ctx.result, store: Object.fromEntries(store) };
}

// 예전 저장값 이전
assert.equal(run({}).theme, 'default', '저장값이 없으면 라이트(기본)');
assert.equal(run({ theme: 'light' }).theme, 'default', '그 전 판 라이트는 라이트(기본)로');
assert.equal(run({ theme: 'navy' }).theme, 'navy', '그 전 판 네이비는 네이비로');
assert.equal(run({ theme: 'dark' }).theme, 'dark', '다크는 그대로');
assert.equal(run({ theme: 'navy' }).store.themeV, '3', '이전은 한 번만 — 버전 표식을 남긴다');
// themeV 2(기본/라이트/다크) 사용자: 기본·라이트 → 라이트(기본), 다크 → 다크
assert.equal(run({ theme: 'default', themeV: '2' }).theme, 'default');
assert.equal(run({ theme: 'light', themeV: '2' }).theme, 'default', '사이드바만 밝던 라이트는 새 라이트(기본)로');
assert.equal(run({ theme: 'dark', themeV: '2' }).theme, 'dark');
// 이전 후에는 고른 값을 그대로 쓴다
assert.equal(run({ theme: 'navy', themeV: '3' }).theme, 'navy');
assert.equal(run({ theme: 'light', themeV: '3' }).theme, 'default', '알 수 없는 값은 라이트(기본)');

// 다크·네이비가 어두운 바탕이다 (차트 색 분기)
assert.match(script, /function isDarkTheme\(\) \{\s*const t = document\.body\.getAttribute\('data-theme'\);\s*return t === 'dark' \|\| t === 'navy';/);

// CSS: 라이트는 :root, 다크·네이비는 공통 블록 + 네이비 덮어쓰기. 예전 '라이트(사이드바만)' 블록은 없다
assert.match(style, /:root \{[\s\S]*--side-bg:var\(--glass\);[\s\S]*--fs-title:22px;[\s\S]*--seg-bg:/, '라이트에 사이드바·크기·세그먼트 토큰');
assert.match(style, /\[data-theme="dark"\],\[data-theme="navy"\] \{[^}]*--side-bg:/, '다크·네이비 공통 토큰');
assert.match(style, /\[data-theme="navy"\] \{[^}]*--glass:rgba\(255,255,255,/, '네이비 유리판은 색 없는 흰 투명(2026-11-25)');
assert.match(style, /\[data-theme="navy"\] \{[^}]*--app-base:/, '네이비는 자기 바탕');
assert.match(style, /body\{[^}]*background:var\(--app-base\);background-attachment:fixed/, '바탕 = 민무늬 하나(2026-12-09 F)');
assert.doesNotMatch(style, /\[data-theme="light"\]/, '사이드바만 밝던 라이트 블록은 없앴다');
// 유리 토큰은 세 테마 모두 정의하고, 카드는 반투명 바탕 + 옅은 그림자
for (const tok of ['--glass:rgba(', '--glass-edge:', '--glass-hi:', '--glass-side:', '--glass-rim:', '--glass-glow:', '--glass-shadow:', '--app-base:', '--glass-sheen:', '--gshadow:0 1px 2px']) {
  assert.ok(style.slice(style.indexOf(':root {'), style.indexOf('}', style.indexOf(':root {'))).includes(tok), '라이트 ' + tok);
}
assert.match(style, /\.glass-panel\.menu-col\{background:var\(--side-bg\)/, '사이드바는 --side-* 토큰으로만 칠한다');
// 유리 효과는 workspace-ui.css 끝 블록 한 곳 — :is() 로 묶지 않는다(#view-holdings 우선순위가 전체에 붙는다)
const glass = ws.slice(ws.indexOf('/* ===== 리퀴드 글래스'));
assert.ok(glass.length > 100, '리퀴드 글래스 블록');
assert.match(glass, /backdrop-filter:blur\(var\(--glass-blur\)\) saturate\(var\(--glass-sat\)\)/);
assert.doesNotMatch(glass.split('@media')[0], /:is\(\.glass-panel/, '유리판 선택자를 :is() 로 묶지 않는다');
assert.match(glass, /@media\(max-width:768px\)\{:root,body\{--glass-blur:10px/, '휴대폰은 흐림을 낮춘다');
assert.match(glass, /@media\(prefers-reduced-transparency:reduce\)\{[\s\S]*backdrop-filter:none;background:var\(--panelSolid\)/, '투명도 줄이기는 불투명 판');
assert.match(glass, /#login-overlay,\.boot-splash\{background:var\(--app-base\)\}/, '로그인·로딩도 같은 배경');
assert.match(glass, /background:var\(--glass-sheen\),var\(--glass\)/, '유리판 = 빛 반사 + 색 없는 투명');
for (const th of ['', '[data-theme="dark"],[data-theme="navy"] {', '[data-theme="navy"] {']) {
  const blk = th ? style.slice(style.indexOf(th), style.indexOf('}', style.indexOf(th))) : style.slice(style.indexOf(':root {'), style.indexOf('}', style.indexOf(':root {')));
  const a = Number((blk.match(/--glass:rgba\(255,255,255,([.\d]+)\)/) || [])[1]);
  assert.ok(a > 0 && a <= 0.4, `유리판 불투명도는 0.4 이하여야 뒤가 비친다 (${th || ':root'}: ${a})`);
}

// 세그먼트·전환 탭은 선택 항목을 강조색 바탕으로 칠하지 않는다 — 시뮬레이터 종류 탭은 밑줄형
assert.match(ws, /\.sim-view-tabs>button\.cb-btn\[aria-pressed=true\](?:,\.view-mode-bar>button\.cb-btn\[aria-pressed=true\])?\{background:transparent;[^}]*box-shadow:inset 0 -2px 0 var\(--acc\)/, '시뮬레이터 탭은 밑줄로 선택 표시');

// --on-acc 는 강조색 바탕 위 글자색이다(다크의 밝은 강조색 위에 흰 글자는 읽히지 않는다).
// 시작 버튼(＋추가·＋수입·＋새 목표 추가)은 2026-11-16 부터 파랑 채움이 아니라 일반 버튼과 같은 중립 톤이다.
assert.match(style, /:root \{[^}]*--on-acc:#ffffff;/);
assert.match(style, /\[data-theme="dark"\],\[data-theme="navy"\] \{[^}]*--on-acc:#0b1020;/);
assert.match(style, /\[data-theme="navy"\] \{[^}]*--on-acc:#03222c;/);
for (const sel of ['.holdings-add-btn', '.cf-entry-open', '.fin-goal-add-btn']) {
  const rule = ws.slice(ws.indexOf(sel + '{'), ws.indexOf('}', ws.indexOf(sel + '{')));
  assert.match(rule, /border:1px solid var\(--bd2\);background:var\(--inner\);color:var\(--tx\)/, sel + ' 는 중립 톤 버튼');
  assert.doesNotMatch(rule, /background:var\(--acc\)/, sel + ' 에 파랑 채움을 다시 쓰지 않는다');
}
// 현금 흐름 섹션 전환도 밑줄형
assert.match(ws, /\.cf-section-tabs \.cf-section-tab\.active\{background:transparent;[^}]*box-shadow:inset 0 -2px 0 var\(--acc\)/);

// 테마 맞춤 다듬기(2026-11-25 사용자 요청)
// 지금 화면 표시(세부 메뉴·보기 전환·현금 흐름·자산군 탭)는 --nav-on — 라이트 파랑·네이비 청록·다크 회백색
// 라이트는 --acc 보다 한 단계 진한 파랑 — 유리판 뒤 파란 빛 위에서도 글자 대비 4.5:1(2026-12-07 검사기 점검)
assert.match(style, /:root \{[^}]*--nav-on:#1a52ad;/);
// 경고 글자는 --warn-tx(라이트 진한 주황 #8f4504, 네이비·다크는 --warn 그대로) — 점·막대·바탕은 밝은 --warn(2026-12-07)
assert.match(style, /:root \{[^}]*--warn:#d97706;--warn-tx:#8f4504;/);
assert.match(style, /\[data-theme="dark"\],\[data-theme="navy"\] \{[^}]*--warn-tx:var\(--warn\);/);
for (const [name, src] of [['style.css', style], ['workspace-ui.css', ws]]) assert.doesNotMatch(src, /(^|[^-\w])color:var\(--warn\)/m, `${name}: 경고 글자색은 --warn-tx`);
// 강조색 글자는 --acc-tx(2026-12-09 '제안대로') — 라이트 #2a6fdb 글자는 파란 빛 위에서 3.6:1 이라 --nav-on 과 같은 진한 파랑,
// 다크는 한 단계 밝은 파랑, 네이비는 --acc 그대로. 막대·테두리·바탕·포커스 선은 --acc. 경고 주황(--warn-tx)과 같은 짝.
assert.match(style, /:root \{[^}]*--acc:#2a6fdb;--on-acc:#ffffff;[^}]*--acc-tx:#1a52ad;/);
assert.match(style, /\[data-theme="dark"\],\[data-theme="navy"\] \{[^}]*--acc-tx:#93b4ff;/);
assert.match(style, /\[data-theme="navy"\] \{[^}]*--acc:#5cceea;--on-acc:#03222c;--acc-tx:var\(--acc\);/);
{
  const all = { 'style.css': style, 'workspace-ui.css': ws, 'etf-explorer.css': fs.readFileSync(new URL('etf-explorer.css', root), 'utf8'), 'index.html': fs.readFileSync(new URL('index.html', root), 'utf8') };
  for (const f of ['script.js', 'cobalt.js', 'finance.js', 'workspace-pages.js', 'navigation.js', 'simulator.js', 'etf-explorer.js']) all[f] = readSource(f);
  for (const f of fs.readdirSync(new URL('pages/', root))) if (f.endsWith('.js')) all['pages/' + f] = fs.readFileSync(new URL('pages/' + f, root), 'utf8');
  for (const [name, src] of Object.entries(all)) {
    assert.doesNotMatch(src, /(^|[^-\w])color:\s*var\(--acc\)/m, `${name}: 강조색 글자는 --acc-tx`);
    assert.doesNotMatch(src, /color:\$\{[^}]*'var\(--(acc|warn)\)'/, `${name}: 글자색 삼항식에도 --acc-tx·--warn-tx`);
  }
}
// 라이트 손실 빨강 글자도 파란 빛 위에서 4.5:1(#b8304e 는 4.3:1 인 곳이 있었다), 네이비는 남색 위라 밝은 빨강
assert.match(style, /:root \{[^}]*--dn:#b02c4a;/);
assert.match(style, /\[data-theme="navy"\] \{[^}]*--dn:#ff9696;/);
// 네이비 유리 바탕·왼쪽 위 반사는 낮게(2026-12-09) — 카드 왼쪽 위 제목·이름표 자리가 밝아지면 글자가 묻힌다
{
  const navy = style.slice(style.indexOf('    [data-theme="navy"] {'));
  const block = navy.slice(0, navy.indexOf('}'));
  assert.match(block, /--glass:rgba\(255,255,255,\.06\);/);
  const sheen = Number((block.match(/--glass-sheen:linear-gradient\(135deg,rgba\(255,255,255,([.\d]+)\)/) || [])[1]);
  assert.ok(sheen > 0 && sheen <= 0.1, `네이비 왼쪽 위 반사는 .10 이하 (${sheen})`);
}
// 민무늬 배경 + 카드 유리 질감(2026-12-09 사용자 선택 'F 민무늬로 하되 카드의 유리질감 살리고 싶어').
// 배경은 테마마다 바탕 하나 — 빛 덩어리(--app-mesh)·등고선(--app-contour, img/bg-contour.svg)·움직임을 다시 두지 않는다.
// 뒤에 비칠 무늬가 없으니 유리는 판의 빛 신호로 읽힌다: 위·왼쪽 빛줄 + 위 안쪽 빛 + 두 겹 그림자 + 대각선 반사(오른쪽 아래에 한 번 더).
{
  const blockOf = (sel) => { const i = style.indexOf(sel); assert.ok(i >= 0, sel); return style.slice(i, style.indexOf('}', i)); };
  for (const sel of [':root {', '[data-theme="dark"],[data-theme="navy"] {', '    [data-theme="navy"] {']) {
    const b = blockOf(sel);
    assert.match(b, /--app-base:linear-gradient\(180deg,#[0-9a-f]{6},#[0-9a-f]{6}\);/, `${sel.trim()} 바탕은 위→아래 두 색 민무늬`);
    for (const tok of ['--glass-side:', '--glass-glow:inset ', '--glass-shadow:', '--glass-sheen:']) assert.ok(b.includes(tok), `${sel.trim()} ${tok}`);
    // 반사는 왼쪽 위가 가장 밝고 가운데는 비고 오른쪽 아래에 한 번 더 — 납작한 판이 되지 않게
    const stops = [...(b.match(/--glass-sheen:linear-gradient\(135deg,([^;]*)\);/) || [, ''])[1].matchAll(/rgba\(255,255,255,([.\d]+)\)/g)].map(m => Number(m[1]));
    assert.ok(stops.length >= 4 && stops[0] === Math.max(...stops) && stops.at(-1) > stops.at(-2), `${sel.trim()} 반사 모양 ${stops}`);
  }
  assert.doesNotMatch(style + ws, /--app-mesh|--app-contour|bg-contour/, '빛 덩어리·등고선 토큰과 그림은 없앴다');
  assert.ok(!fs.existsSync(new URL('img/bg-contour.svg', root)), '등고선 그림 파일도 없앴다');
  assert.doesNotMatch(ws, /body::before,#login-overlay::before/, '배경 무늬 층(::before)은 없다');
  const rule = glass.match(/\.glass-panel,\.cb-panel,[^{]*\{[^}]*\}/);
  assert.ok(rule, '유리판 규칙');
  assert.match(rule[0], /box-shadow:inset 0 1px 0 var\(--glass-hi\),inset 1px 0 0 var\(--glass-side\),inset 0 -1px 0 var\(--glass-rim\),var\(--glass-glow\),var\(--glass-shadow\)/, '유리판 빛 신호 한 벌');
  assert.doesNotMatch(style.match(/body\{[^}]*\}/)[0], /animation/, '배경은 움직이지 않는다(테마 바꿀 때 색 옮겨 가기 transition 만 있다)');
}
assert.match(style, /\[data-theme="dark"\],\[data-theme="navy"\] \{[^}]*--nav-on:#f2f4f7;/);
assert.match(style, /\[data-theme="navy"\] \{[^}]*--acc:#5cceea;[^}]*--nav-on:var\(--acc\);/);
assert.match(ws, /#page-sections a\[aria-current\]\{color:var\(--nav-on\);box-shadow:inset 0 -2px 0 var\(--nav-on\)\}/);
assert.match(ws, /\.view-mode-bar>button\.cb-btn\[aria-pressed=true\]\{box-shadow:inset 0 -2px 0 var\(--nav-on\)\}/);
assert.match(ws, /#cf-header-tabs\.cf-section-tabs \.cf-section-tab\.active\{color:var\(--nav-on\)/);
// 브라우저 부품은 테마 밝기를 따르고, 입력란 예시 글씨는 보조 글자색
assert.match(ws, /:root\{color-scheme:light\}\s*\[data-theme="dark"\],\[data-theme="navy"\]\{color-scheme:dark\}/);
assert.match(ws, /::placeholder\{color:var\(--t3\)/);
// 위에 붙는 표 머리줄은 반투명 --sticky-bg + 뒤 흐림(검은 띠 금지)
for (const t of [':root', '[data-theme="dark"],[data-theme="navy"]', '[data-theme="navy"]']) {
  const block = style.slice(style.indexOf(t + ' {'));
  assert.match(block.slice(0, block.indexOf('}')), /--sticky-bg:rgba\(/, t + ' --sticky-bg');
}
assert.match(ws, /#view-holdings \.pt-table th,[^{]*\.cb-thead,[^{]*\{\s*background:transparent;[^}]*backdrop-filter:blur/);
// 머리줄에 바탕색을 다시 칠하지 않는다(2026-12-06 — 네이비·다크에서 진한 띠로 보였다)
assert.doesNotMatch(ws, /\.cb-family-table-panel \.cb-family-head,\.cb-div-history-panel \.cb-div-head\{background:var\(--sticky-bg\)/);
// 보유 목록 표 묶음은 바깥 카드 안에서 유리를 한 번 더 겹치지 않는다
assert.match(ws, /#view-holdings \.holdings-card \.pt-group\{background:transparent;[^}]*backdrop-filter:none\}/);
// 숫자 칸 화살표는 테마 글자색(마스크) — 브라우저 기본 흑백 금지, 리밸런싱 칸은 58px
assert.match(ws, /input\[type=number\]::-webkit-inner-spin-button\{-webkit-appearance:none;[^}]*background-color:var\(--t3\)/);
assert.match(ws, /\.fin-target-inputs input\{flex-basis:58px;width:58px/);
// 화살표 버튼은 테두리 없음
assert.match(ws, /\.nav-arrow-btn,[^{]*\{[^}]*border:0!important;background:transparent!important/);
// 현금 흐름 달 이동 ◀ ▶ 는 2026-12-06 월 요약 카드를 없애며 생키 머리(core/cashflow.js cfFlowCardHtml)로 옮겼다
const cfSrc = fs.readFileSync(new URL('core/cashflow.js', root), 'utf8');
assert.equal((cfSrc.match(/class="tf-btn nav-arrow-btn"/g) || []).length, 2, '현금 흐름 달 이동 ◀ ▶');
const wp = fs.readFileSync(new URL('workspace-pages.js', root), 'utf8');
assert.equal((wp.match(/class="cb-btn nav-arrow-btn" data-cal-move/g) || []).length, 2, '일정 달 이동 ‹ ›');
// 결산 리포트 장은 판 없이 앱 배경 위에(2026-12-06 '큼지막한 사각형은 보기 싫다'), 장마다 바탕 색을 바꾸지 않는다(먹색·옅은 장 없음)
assert.match(ws, /\.rep-page,\.rep-cover\{background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none\}/);
assert.doesNotMatch(ws + wp, /is-ink|is-soft/, '장마다 다른 바탕(먹색·옅은 장)은 없앴다');
assert.match(ws, /\.rep-tile\{[^}]*background:var\(--glass-sheen\),var\(--glass\)/, '올해의 장면 작은 칸만 유리판');
// 보유 목록 자산군 묶음 머리줄에 탭과 같은 자산군 이름을 다시 쓰지 않는다(화면 낭독기용 제목만)
const holdings = fs.readFileSync(new URL('core/holdings.js', root), 'utf8');
assert.doesNotMatch(holdings, /pt-group-title f-row">\$\{grpName\}/);
assert.match(holdings, /<h3 class="sr-only">\$\{grpName\} \$\{grpItems\.length\}종목<\/h3>/);

console.log('ok - theme');
