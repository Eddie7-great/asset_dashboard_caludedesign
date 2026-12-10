// 좁은 PC 창(769~1100px) — 사이드바 칸 폭을 줄이면 안 내용·손잡이·빠른 찾기 창이 같은 값을 따르고, 본문 카드가 잘리지 않는다.
// 2026-12-09: 칸만 180·160px 로 줄고 안 내용은 188px 그대로라 환율 값·메뉴 화살표·다크·모바일 버튼이 잘리고 손잡이가 본문 위에 떠 있었다.
import assert from 'node:assert/strict';
import { readSource } from './_source.mjs'

const style = readSource('style.css'), ws = readSource('workspace-ui.css'), html = readSource('index.html'), cobalt = readSource('cobalt.js');
const script = readSource('script.js'), etfCss = readSource('etf-explorer.css');

// 화면 틀 토큰 — :root 한 곳, 폭별로는 토큰만 바꾼다
assert.match(style, /:root \{[\s\S]*?--side-col:210px;--layout-pad:15px;[\s\S]*?\n    \}/, '넓은 화면 사이드바 칸 210px · 여백 15px');
assert.match(style, /\.layout\{display:grid;grid-template-columns:var\(--side-col\) 1fr;gap:var\(--layout-pad\);padding:var\(--layout-pad\);/, '격자 칸·여백은 토큰으로');
assert.match(style, /@media \(max-width: 1100px\) \{\s*:root \{ --side-col: 190px; --layout-pad: 10px; \}\s*\}/, '1100px 아래 칸 190px(안쪽 168px) — 더 좁으면 상태 줄 시각이 말줄임으로 사라진다');
assert.match(style, /@media \(max-width: 900px\) \{\s*:root \{ --layout-pad: 8px; \}\s*\}/, '900px 아래는 여백만 — 160px 칸은 도구 줄 \'새로고침\'이 들어가지 않는다');
assert.doesNotMatch(style + ws, /\.layout\s*\{\s*grid-template-columns:\s*[1-9]\d*px/, '폭별 규칙에서 칸 폭을 숫자로 다시 적지 않는다(안 내용·손잡이와 어긋난다) — 접힘 0px 만 예외');

// 사이드바 안·손잡이·빠른 찾기 창이 같은 토큰을 따른다
assert.match(ws, /\.menu-col>\*\{box-sizing:border-box;width:calc\(var\(--side-col\) - 22px\);flex-shrink:0\}/);
assert.match(ws, /\.side-collapse-btn\{position:fixed;top:50%;left:calc\(var\(--layout-pad\) \+ var\(--side-col\) - 8px\);/);
assert.match(ws, /\.qf\{[^}]*left:calc\(50% \+ \(var\(--side-col\) \+ var\(--layout-pad\)\) \/ 2\);[^}]*max-width:calc\(100vw - var\(--side-col\) - var\(--layout-pad\) \* 3 - 24px\);/, '빠른 찾기 창은 본문 가운데');
assert.match(ws, /@media\(min-width:769px\) and \(max-width:1100px\)\{\s*\.sidebar-tools\{gap:4px\}\s*\.sidebar-tools \.footer-btn\{padding-left:1px;padding-right:1px\}\s*\.menu-col \.side-rates\{padding-left:10px;padding-right:10px\}\s*\}/, '좁은 칸에서 도구 줄·환율 상자 여백');

// 환율 줄: 넘치면 값만 다음 줄 오른쪽(금 kg 처럼 긴 값) — 잘리지 않는다
assert.match(style, /\.side-rate-row\{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:2px 6px\}/);
assert.match(style, /\.side-rate-val\{margin-left:auto;/);
// 금 단위 고르기: 기본 화살표 대신 글자 색 꺾쇠(폭이 좁아 금 줄이 두 줄이 되지 않게)
assert.match(html, /<span class="side-rate-label side-gold-label" style="white-space:nowrap">GOLD\s*<select id="gold-unit-select"/);
assert.match(style, /#gold-unit-select\{appearance:none;-webkit-appearance:none;[^}]*field-sizing:content;/);
assert.match(style, /\.side-gold-label::after\{content:"";[^}]*border:solid currentColor;[^}]*pointer-events:none\}/, '꺾쇠는 글자 색(테마 토큰)을 따르고 누름을 가로채지 않는다');

// 본문 카드 — 좁은 PC 창에서 잘리던 곳
const narrow = ws.slice(ws.indexOf('@media(min-width:769px) and (max-width:1100px){\n  .pro-h{'));
assert.match(narrow, /^@media\(min-width:769px\) and \(max-width:1100px\)\{\s*\.pro-h\{flex-wrap:wrap;row-gap:6px\}\s*\.pro-h-r\{flex-wrap:wrap\}\s*\/\*[^*]*\*\/\s*\.cb-perf-detail-head,\.cb-perf-detail-row\{grid-template-columns:minmax\(80px,110px\) minmax\(70px,2fr\) repeat\(6,minmax\(46px,1fr\)\) minmax\(72px,1fr\) minmax\(52px,\.9fr\);min-width:min-content\}\s*\.cb-perf-detail-table\{overflow-x:auto\}\s*\}/, '카드 머리 오른쪽은 제목 아래로, 성과 기간별 표는 표 안에서 옆으로');
assert.match(ws, /@media\(min-width:769px\) and \(max-width:900px\)\{\s*\.cb-lt-bar\{min-width:80px\}\s*\}/);
assert.match(ws, /@media\(min-width:769px\) and \(max-width:860px\)\{\s*\.pro-home \.pro-top \.pro-top-wt\{display:none\}\s*\}/);
assert.equal((cobalt.match(/pro-hide-m pro-top-wt/g) || []).length, 3, '홈 상위 종목 표의 비중 칸 셋(머리·줄·합계)');
assert.match(ws, /@media\(max-width:940px\)\{\s*\.cb-risk-list-head\{display:none\}/, '리스크 한 줄 격자(최소 690px)가 안 들어가는 폭에서는 쌓는다');
assert.doesNotMatch(ws, /@media\(max-width:860px\)\{\s*\.cb-risk-list-head/);
assert.match(ws, /\.scr-wrap\{position:relative;max-height:620px;overflow-x:auto\}/, '종목 찾기 결과 표는 넓으면 표 안에서 옆으로(.cb-scroll overflow-x:hidden 에 잘리지 않게)');
// 배당 구성원 목록: 기본 규칙이 폭별 규칙보다 앞(뒤에 있으면 늘 4칸이라 좁은 창에서 금액이 옆 칸으로 넘친다)
const divoBase = ws.indexOf('.cb-divo-list{display:grid;grid-template-columns:repeat(min(var(--n),4),minmax(0,1fr))');
assert.ok(divoBase > 0);
assert.ok(divoBase < ws.indexOf('@media(min-width:769px) and (max-width:1180px){.cb-divo-list{grid-template-columns:repeat(2,minmax(0,1fr))}}'), '2칸 규칙이 기본 뒤');
assert.ok(divoBase < ws.indexOf('  .cb-divo-list{grid-template-columns:1fr}'), '휴대폰 1칸 규칙이 기본 뒤');

// 원래부터 잘리던 곳(2026-12-09 소연 '잘리던거 고쳐야지 당연히')
// 자산 관리 표: 1366px 아래·수정 창을 연 때는 숫자·이름표 칸을 내용 폭(px)으로, 남는 폭은 종목 칸. 1200px 이하는 표 안에서 옆으로
assert.match(script, /const colCls=\['broker','acc','name','dca','qty','avg','cur','val','pl','pct','act'\];/, '칸 이름은 % 폭 배열과 같은 순서');
assert.match(script, /<col class="hc-own" style="width:5\.5%">/);
assert.match(script, /`<col class="hc-\$\{colCls\[k\]\}" style="width:\$\{w\}">`/);
const HC = { own: 70, broker: 84, acc: 74, dca: 76, qty: 48, avg: 86, cur: 92, val: 96, pl: 94, pct: 60, act: 56 };
const hcBlock = ws.slice(ws.indexOf('@media(min-width:769px) and (max-width:1365px){'));
const sideBlock = ws.slice(ws.indexOf('@media(min-width:1101px){\n  body:has(#add-modal.active) #view-holdings .pt-table td'));
for (const [k, w] of Object.entries(HC)) {
  assert.match(hcBlock, new RegExp(`^[^]*?\\n  #view-holdings \\.pt-table-fixed col\\.hc-${k}\\{width:${w}px!important\\}`), `좁은 창 ${k} ${w}px`);
  assert.match(sideBlock, new RegExp(`body:has\\(#add-modal\\.active\\) #view-holdings \\.pt-table-fixed col\\.hc-${k}\\{width:${w}px!important\\}`), `수정 창 ${k} ${w}px`);
}
const hcSum = Object.values(HC).reduce((a, b) => a + b, 0);
{
  const withOwner = Number(hcBlock.match(/#view-holdings \.pt-table-fixed:has\(col\.hc-own\)\{min-width:(\d+)px\}/)?.[1])
  const noOwner = Number(hcBlock.match(/#view-holdings \.pt-table-fixed\{min-width:(\d+)px\}/)?.[1])
  assert.ok(withOwner >= hcSum + 110 && withOwner <= hcSum + 130, '소유주 칸이 있으면 숫자 칸 합 + 종목 110px 남짓')
  assert.ok(noOwner >= hcSum - HC.own + 110 && noOwner <= hcSum - HC.own + 130, '소유주 칸이 없으면 숫자 칸 합 + 종목 110px 남짓')
  assert.match(sideBlock, new RegExp(`:has\\(col\\.hc-own\\)\\{min-width:${withOwner}px\\}`), '수정 창도 같은 최소 폭')
}
assert.match(hcBlock, /col\.hc-name\{width:auto!important\}/, '남는 폭은 종목 칸');
assert.match(hcBlock, /#view-holdings \.pt-table-fixed:not\(\[data-grp="가상화폐"\]\) col\.hc-avg,#view-holdings \.pt-table-fixed:not\(\[data-grp="가상화폐"\]\) col\.hc-cur\{width:74px!important\}/, '주식·금 탭 평균단가·현재가는 74px(코인만 9자리)');
assert.match(sideBlock, /:not\(\[data-grp="가상화폐"\]\) col\.hc-cur\{width:74px!important\}/);
assert.match(ws, /#view-holdings \.holdings-asset-cell>\.holdings-inline-name\{overflow:visible;text-overflow:clip;white-space:normal;word-break:keep-all;overflow-wrap:anywhere\}/, '종목 이름은 두 줄로 — 한글 낱말 가운데서 끊지 않는다');
assert.match(ws, /@media\(min-width:769px\) and \(max-width:1200px\)\{\s*#view-holdings \.pt-table-wrap\{overflow-x:auto;overflow-y:hidden;/, '1200px 이하는 표 안에서 옆으로(1201px 이상은 머리글 sticky 라 overflow visible)');
assert.doesNotMatch(ws, /#view-holdings \.pt-table-fixed\{min-width:960px\}/, '수정 창 % 칸 + 960px 는 1366~1600px 에서 잘렸다');
// 현금 흐름: 1280px 아래 한 단(두 칸이면 내용 칸이 30~110px, 769px 이상 두 칸 규칙이 더 세서 1100px 아래도 오른쪽 칸이 비었다), 상세 내역 긴 내용은 칸 안 말줄임
const cf1100 = ws.slice(ws.indexOf('@media (max-width:1279px){\n  /* 1280px 아래 한 단'));
assert.match(cf1100, /^@media \(max-width:1279px\)\{[^}]*\*\/\s*#cf-monthly-section\.cf-grid\{grid-template-columns:minmax\(0,1fr\)\}/, '1280px 아래 한 단');
assert.match(style, /#cf-detail-table td:nth-child\(4\)\{overflow:hidden;text-overflow:ellipsis\}/, '내용 칸이 금액 칸 위로 겹치지 않는다');
assert.match(cf1100, /#cf-detail-table\{min-width:600px\}/, '좁은 창은 내용 칸이 140px 아래로 줄지 않게 표 안에서 옆으로');
assert.doesNotMatch(style, /#cf-detail-table td:nth-child\(4\)\{word-break/);
// 투자 계획 목표 줄: 최소 폭 합 + 간격이 1101px 창의 줄 폭(약 776px) 안 — 수정·삭제가 카드 밖으로 잘렸다
{
  const m = ws.match(/\.fin-goal-row\{display:grid;grid-template-columns:([^;]+);[^}]*column-gap:(\d+)px/);
  assert.ok(m);
  const mins = [...m[1].matchAll(/minmax\((\d+)px|(?:^|\s)(\d+)px(?=\s|$)/g)].map(x => Number(x[1] || x[2]));
  assert.equal(mins.length, 6);
  assert.ok(mins.reduce((a, b) => a + b, 0) + 5 * Number(m[2]) <= 770, '여섯 칸 최소 폭 + 간격 ≤ 770px');
}
// 종목 찾기 섹터 온도: 960px 이하 표 안에서 옆으로
assert.match(ws, /@media\(max-width:960px\)\{\s*\.scr-heat-grid\{overflow-x:auto;overscroll-behavior-x:contain;padding:0 4px;margin-left:-4px;margin-right:-4px\}\s*\}/);
{
  const m = ws.match(/@media\(min-width:769px\) and \(max-width:960px\)\{\s*\.scr-heat-grid\{grid-template-columns:([^}]+)\}/)
  assert.ok(m, '좁은 PC 창은 섹터 온도 칸 최소 폭을 줄인다')
  const mins = [...m[1].matchAll(/minmax\((\d+)px|(?:^|\s)(\d+)px/g)].map(x => Number(x[1] || x[2]))
  const rep = /repeat\(3,minmax\((\d+)px/.exec(m[1]); const total = mins.reduce((a, b) => a + b, 0) + 2 * Number(rep[1]) + 5 * 10
  assert.ok(total <= 511, `769px 창 카드 안(511px)에 들어간다: ${total}`)
}
// ETF: 1280px 아래 고르기 카드는 위 한 줄, 860px 아래 숫자 카드 두 칸, 1100px 아래 세 카드 한 단
assert.match(etfCss, /@media\(max-width:1279px\)\{\.etf-top\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}\.etf-pick\{grid-column:1\/-1\}\}/);
assert.match(etfCss, /@media\(min-width:769px\) and \(max-width:860px\)\{\.etf-top\{grid-template-columns:1fr 1fr\}/);
assert.match(etfCss, /@media\(max-width:1100px\)\{\.etf-layout\{grid-template-columns:1fr\}/);
// 적립식: 769~860px 지표 두 칸·다가오는 매수 세 칸
assert.match(ws, /@media\(min-width:769px\) and \(max-width:860px\)\{\.cb-dca-kpis\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/);
assert.match(ws, /@media\(min-width:769px\) and \(max-width:860px\)\{\.cb-dca-upcoming-list\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);

console.log('PASS 좁은 PC 창');
