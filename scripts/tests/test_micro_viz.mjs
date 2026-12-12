#!/usr/bin/env node
// 작은 그림(2026-12-09 사용자 결정 '시각화 극한까지' → '4화면 전부 넣기') — 지표 칸 아래 그림(cbViz*), 표 숫자 옆 막대(cbBarCell),
// 홈 '앞으로 2주' 날짜 띠, 배당 종목 × 달 점 지도(test_ui_followups.mjs), 성과 지표 칸(2026-12-10 '성과만 넣기'). 모두 이미 화면에 있는 값만 그린다 — 새 계산·지어낸 값 없음.
// 그림은 aria-hidden 이고 글자(숫자)를 담지 않는다 — 같은 숫자를 두 번 읽히지 않게.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import { readSource } from './_source.mjs'

const cobalt = readSource('cobalt.js')
const script = readSource('script.js')
const css = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
const fnSrc = (src, name) => { const s = src.indexOf(`function ${name}(`); assert.ok(s >= 0, name); let d = 0; const i = src.indexOf('{', src.indexOf(')', s)); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1) } }
const ctx = vm.createContext({ cbEsc: v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])) })
vm.runInContext('var _cbVizUid=0;' + cobalt.match(/const cbVizF=[^;]*;/)[0].replace('const ', 'var '), ctx)
for (const f of ['cbVizBox', 'cbVizLine', 'cbVizCols', 'cbVizDiv', 'cbVizSeg', 'cbVizMeter', 'cbVizDots', 'cbVizPips', 'cbBarCell', 'cbHomeSoonStripHtml'])
  vm.runInContext(fnSrc(cobalt, f), ctx)
const noText = (html, what) => assert.doesNotMatch(html.replace(/<[^>]*>/g, ''), /\S/, what + ': 그림 안에 글자(숫자)가 없다')

// ── 추이 선 ──
{
  assert.equal(ctx.cbVizLine([5]), '', '점 하나면 선이 없다')
  assert.equal(ctx.cbVizLine([1, NaN]), '', '숫자가 둘이 안 되면 없다')
  const l = ctx.cbVizLine([1, 3, 2])
  assert.match(l, /^<span class="pro-viz is-line" aria-hidden="true">/, '그림은 읽지 않는다')
  assert.match(l, /<svg viewBox="0 0 100 100" preserveAspectRatio="none">/, '칸 폭을 따라 늘어나는 좌표')
  assert.match(l, /class="pro-draw" pathLength="1" d="M0,100L50,0L100,50" [^>]*stroke="var\(--acc\)" stroke-width="1\.8"/, '2px 가까운 선, 들어갈 때 그려진다')
  assert.match(l, /vector-effect="non-scaling-stroke"/, '늘어나도 선 굵기는 그대로')
  assert.match(l, /<i class="pro-viz-pt pro-end" style="top:50%;background:var\(--acc\)"><\/i>/, '끝 점은 HTML(늘어나도 둥글다)')
  noText(l, '추이 선')
  // 눈금 고정 — 저축률 0~50%: 작은 변화를 부풀리지 않는다
  assert.match(ctx.cbVizLine([10, 20], { lo: 0, hi: 50, area: false }), /d="M0,80L100,60"/)
  assert.doesNotMatch(ctx.cbVizLine([10, 20], { area: false }), /linearGradient/, 'area:false 면 면 없음')
  // 견줄 선(S&P 500) — 길이가 같을 때만 회색 점선 + 끝 점
  const r = ctx.cbVizLine([0, 0.1, 0.2], { ref: [0, 0.05, 0.1], zero: true, area: false })
  assert.match(r, /stroke="var\(--t3\)" stroke-width="1\.5" stroke-dasharray="0 3\.5"/)
  assert.match(r, /class="pro-viz-pt is-ref"/)
  assert.doesNotMatch(ctx.cbVizLine([0, 0.1, 0.2], { ref: [0, 0.05] }), /stroke-dasharray/, '기간이 다른 견줄 선은 그리지 않는다')
  assert.match(ctx.cbVizLine([-1, 1], { zero: true, area: false }), /d="M0,50H100"[^>]*stroke="var\(--bd2\)"/, '0 을 지나면 0 가는 선')
  assert.doesNotMatch(ctx.cbVizLine([1, 2], { zero: true, area: false }), /H100/, '0 이 범위 밖이면 0 선 없음')
}
// ── 달 막대 ──
{
  assert.equal(ctx.cbVizCols([0, 0]), '', '모두 0 이면 그림 없음(자료 없는 칸)')
  const c = ctx.cbVizCols([0, 2, 4], { hi: [2], color: 'var(--div-bar)' })
  assert.match(c, /^<span class="pro-viz is-cols" style="--viz-c:var\(--div-bar\)" aria-hidden="true">/)
  assert.match(c, /<i class="is-zero is-dim" style="height:0%;--k:0"><\/i><i class=" is-dim" style="height:50%;--k:1"><\/i><i class="" style="height:100%;--k:2"><\/i>/, '가장 큰 달 = 100%, 고른 달만 진하게')
  noText(c, '달 막대')
}
// ── 0 위·아래 막대 ──
{
  assert.equal(ctx.cbVizDiv([0, 0]), '')
  const d = ctx.cbVizDiv([3, -1], { hi: [1], w: 16 })
  assert.match(d, /style="--z:75%;--w:16px"/, '0 선 = 위 몫 75%')
  assert.match(d, /<span class="is-dim"><i style="bottom:25%;height:75%"><\/i><\/span><span><i class="is-dn" style="top:75%;height:25%"><\/i><\/span>/, '오른·남은 것은 위로, 내린·모자란 것은 아래로(--dn)')
  assert.match(ctx.cbVizDiv(Array.from({ length: 41 }, (_, k) => k - 20)), /class="pro-viz is-div is-dense"/, '값이 많으면 틈을 줄인다')
  // 눈금 고정(±max) — 성과 변동성: 조용한 날은 작게 남고, 넘는 날은 끝까지
  const fx = ctx.cbVizDiv([0.0075, -0.03], { max: 0.015 })
  assert.match(fx, /style="--z:50%"/, '눈금 고정이면 0 선이 가운데')
  assert.match(fx, /<span><i style="bottom:50%;height:25%"><\/i><\/span><span><i class="is-dn" style="top:50%;height:50%"><\/i><\/span>/)
}
// ── 나눔 막대 · 눈금 막대 · 점 띠 · 점 ──
{
  assert.equal(ctx.cbVizSeg([{ v: 0, c: 'a' }]), '')
  assert.match(ctx.cbVizSeg([{ v: 1, c: 'var(--t3)', op: 0.32 }, { v: 3, c: 'var(--up)' }]), /<i style="flex-grow:25;background:var\(--t3\);opacity:0\.32"><\/i><i style="flex-grow:75;background:var\(--up\)"><\/i>/)
  assert.equal(ctx.cbVizMeter(NaN, 100), '')
  const m = ctx.cbVizMeter(150, 100, { marks: [50], tick: 27.8, color: 'var(--acc)' })
  assert.match(m, /<span class="pro-viz-track"><i style="width:100%"><\/i><\/span><i class="is-mark" style="left:50%"><\/i><i class="is-tick" style="left:27\.8%"><\/i>/, '넘치면 100% 에서 멈춘다')
  assert.doesNotMatch(m, /is-zero/, 'lo 가 없으면 0 선 없음(예전 그대로)')
  // 0 이 가운데 있는 눈금(o.lo) — 성과 수익률·S&P 500·KOSPI 세 칸이 한 눈금
  assert.match(ctx.cbVizMeter(0.05, 0.1, { lo: -0.05 }), /<span class="pro-viz-track"><i style="left:33\.33%;width:33\.33%"><\/i><\/span><i class="is-zero" style="left:33\.33%"><\/i>/, '0 세로선 + 0 부터 v 까지')
  assert.match(ctx.cbVizMeter(-0.05, 0.1, { lo: -0.05 }), /<i style="left:0%;width:33\.33%"><\/i>/, '음수는 0 왼쪽으로')
  assert.match(ctx.cbVizMeter(-0.02, 0, { lo: -0.04 }), /<i style="left:50%;width:50%"><\/i><\/span><i class="is-zero" style="left:100%">/, '모두 음수면 0 이 오른쪽 끝')
  assert.match(ctx.cbVizMeter(1, 3, { tick: 2, tickColor: 'var(--acc)' }), /<i class="is-tick" style="left:66\.67%;background:var\(--acc\)"><\/i>/, '견줄 값 눈금 색')
  const dots = ctx.cbVizDots([{ x: -0.2 }, { x: 0.5, d: 12, op: 0.4 }], { mark: 0.25, grid: [0, 1], now: 0 })
  assert.match(dots, /<i class="is-dot" style="left:0%"><\/i><i class="is-dot" style="left:50%;--d:12px;opacity:0\.4"><\/i><i class="is-mark" style="left:25%"><\/i>/)
  assert.match(dots, /<i class="is-grid" style="left:100%"><\/i><i class="is-now" style="left:0%"><\/i>/)
  assert.equal(ctx.cbVizDots([]), '')
  assert.match(ctx.cbVizPips([true, false]), /style="--n:2" aria-hidden="true"><i class="is-warn"><\/i><i><\/i><\/span>$/, '시세 못 받은 종목 = 주황 점')
}
// ── 표 숫자 옆 막대 ──
{
  const b = ctx.cbBarCell('12.3%', 0.5, 'var(--up)')
  assert.equal(b, '<span class="pro-barcell"><span class="home-weight-bar" aria-hidden="true"><i style="width:50%;background:var(--up)"></i></span><span>12.3%</span></span>', '숫자는 그대로, 막대는 읽지 않는다')
  assert.match(ctx.cbBarCell('x', 0.001, 'c'), /width:4%/, '아주 작은 값도 보이게 4%')
  assert.match(ctx.cbBarCell('x', 3, 'c'), /width:100%/)
  const n = ctx.cbBarCell('−5.0%', -0.5, 'var(--dn)', true)
  assert.match(n, /<span class="home-weight-bar is-div" aria-hidden="true"><i class="is-neg" style="width:25%;background:var\(--dn\)"><\/i><\/span>/, '음수가 섞이면 0 을 가운데 둔 양쪽 막대')
}
// ── 홈 '앞으로 2주' 날짜 띠 ──
{
  const start = new Date(2026, 11, 30)
  const dayIn = Array(14).fill(0), dayOut = Array(14).fill(0)
  dayIn[2] = 400; dayOut[2] = 100; dayOut[5] = 25
  const s = ctx.cbHomeSoonStripHtml({ start, dayIn, dayOut })
  assert.match(s, /^<div class="cb-home-soon-strip" style="--n:14" aria-hidden="true">/)
  const cols = s.match(/<span[^>]*>.*?<\/span>/g)
  assert.equal(cols.length, 14 + 3, '14일 + 범례 3개')
  assert.match(cols[0], /^<span class="is-now"><b>12\/30<\/b><\/span>$/, '오늘은 월/일')
  assert.match(cols[2], /<i class="is-in" style="--d:20px"><\/i><i class="is-out" style="--d:10px"><\/i><b>1\/1<\/b>/, '새 달 첫날은 월/일, 점 넓이 = 금액의 제곱근')
  assert.match(cols[5], /<i class="is-out" style="--d:7px"><\/i><b>4<\/b>/, '작은 금액도 7px')
  assert.equal(cols[1], '<span class=""></span>', "'월/일' 바로 옆 날짜 글자는 비운다('12/30 31' 이 붙어 읽히지 않게)")
  assert.doesNotMatch(cols[3], /<b>/, '달 첫날(1/1) 다음 날도 비운다')
  assert.equal(ctx.cbHomeSoonStripHtml({ start, dayIn: Array(14).fill(0), dayOut: Array(14).fill(0) }), '', '2주 안에 일정이 없으면 띠 없음')
  assert.match(cobalt, /items\.push\(row\(`\$\{md\(e\.date\)\} <small>\$\{WD\[e\.date\.getDay\(\)\]\}<\/small>`/, "목록 날짜와 요일은 한 줄('12/10 목', 2026-12-09 소연)")
  assert.match(css, /\.cb-home-soon-when\{[^}]*white-space:nowrap/, '날짜 칸은 줄을 바꾸지 않는다')
}
// ── 화면마다 연결 ──
{
  // 홈 지표 6칸 — 칸(key)마다 그 칸의 그림
  const homeKpi = key => { const s = cobalt.indexOf(`{key:'${key}',label:`); assert.ok(s >= 0, key); const e = cobalt.indexOf('\n    {key:', s + 10); return cobalt.slice(s, e > 0 && e - s < 1500 ? e : s + 1500) }
  for (const [key, re] of [['nw', /viz:t30\?cbVizLine\(t30\.pts\.map\(p=>p\.v\)\):''/], ['day', /viz:dayBase>0\?cbVizDiv\(dayList\):''/], ['gain', /viz:costReal>0\?cbVizSeg\(/], ['ytd', /viz:ytd\?cbVizLine\(ytd\.line,\{ref:ytd\.spLine,zero:true,area:false\}\):''/], ['div', /viz:divCal\?cbVizCols\(divCal\.monthAmt,\{color:'var\(--div-bar\)',hi:\[new Date\(\)\.getMonth\(\)\]\}\):''/], ['risk', /viz:cbVizMeter\(risk\.score,100,/]])
    assert.match(homeKpi(key), re, '홈 지표 ' + key)
  assert.match(cobalt, /cbBarCell\(`\$\{nw>0\?\(r\.val\/nw\*100\)\.toFixed\(1\):'0\.0'\}%`,wMax>0\?r\.val\/wMax:0,wColor\(r\)\)/, '홈 보유 상위 비중 막대 = 자산군 색')
  assert.match(cobalt, /el\.innerHTML = kpis\+chart\+alloc\+top\+side;\n  cbTrendFit\(\);\n  cbTopFit\(\);/, '표가 카드보다 넓으면 막대만 접는다 · 추이 그림은 칸 실제 폭으로 다시 그린다')
  assert.match(css, /\.pro-home \.pro-top\.is-tight \.pro-barcell>\.home-weight-bar\{display:none\}/)
  // 자산 관리
  assert.match(script, /holdingsGainBarHtml\(/, '보유 표 수익률 막대')
  // 배당
  assert.match(cobalt, /\$\{cbDivMapHtml\(rows, nowMonth, sel\)\}/, '배당 달 막대 아래 점 지도')
  assert.match(cobalt, /cbBarCell\(pct\+'%', ?x\.incomeKRW\/shareMax, ?'var\(--div-bar\)'\)|cbBarCell\([^\n]*shareMax/, '배당 비중 막대')
  // 현금 흐름
  assert.match(script, /viz:viz\?cbVizCols\(list\.map\(r=>r\.tIn\),\{color:'var\(--flow-in\)',hi\}\):''/, '현금 흐름 들어온 돈 = 6개월 막대')
  assert.match(script, /cbVizLine\(rates,\{lo:0,hi:50,zero:true\}\)/, '저축률 선은 0~50% 고정 눈금')
  assert.match(script, /<!--a:\$\{amount\}:\$\{i\.type==='수입'\?'in':'out'\}-->/, '상세 내역 금액 칸 막대 자리')
  assert.match(css, /#cf-detail-table \.pro-barcell>span:last-child\{min-width:10ch\}/, '금액 길이가 달라도 막대 시작이 같은 자리')
  assert.match(css, /#cf-detail-table col\.cf-col-amt\{width:108px\}/, '금액 칸 폭은 CSS(인라인 폭 아님)')
  assert.doesNotMatch(fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'), /<col class="cf-col-amt" style=/)
}
// ── 성과 지표 칸(2026-12-10 소연 '성과만 넣기') ──
{
  vm.runInContext(cobalt.match(/const CB_PERF_VIZ_DAYS=[^;]*;/)[0].replace('const ', 'var '), ctx)
  for (const f of ['cbPerfWeekday', 'cbPerfKpiViz']) vm.runInContext(fnSrc(cobalt, f), ctx)
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  const days = Array.from({ length: 61 }, (_, k) => ({ date: key(new Date(2026, 9, 1 + k)), r: k % 2 ? 0.01 : -0.005 }))
  const real = { mode: 'daily', days, st: { cum: 0.077, vol: 0.12, sharpe: 1.07, mdd: -0.1, now: -0.014 }, pts: [{ b: {} }, { b: { 'S&P 500': -0.031, KOSPI: 0.029 } }] }
  const v = ctx.cbPerfKpiViz(real)
  // 세 칸 한 눈금 −3.1%~+7.7% → 0 은 28.7% 자리
  assert.match(v.twr, /--viz-c:var\(--acc\)/)
  assert.match(v.twr, /<i style="left:28\.7%;width:71\.3%"><\/i><\/span><i class="is-zero" style="left:28\.7%"><\/i>/, '내 수익률 = 강조색 막대')
  assert.match(v.sp, /<i style="left:0%;width:28\.7%"><\/i>[\s\S]*<i class="is-tick" style="left:100%;background:var\(--acc\)"><\/i>/, '지수 = 회색 막대, 강조색 눈금 = 내 수익률')
  assert.match(v.sp, /--viz-c:var\(--t3\)/)
  assert.match(v.ks, /<i style="left:28\.7%;width:26\.85%"><\/i>/)
  assert.equal((v.vol.match(/<span>/g) || []).length, 30, '변동성 = 최근 거래일 30일(토·일 빼고)')
  assert.match(v.vol, /style="--z:50%"/, '하루 등락 눈금 ±1.5% 고정')
  assert.match(v.vol, /height:33\.33%/)
  assert.match(v.sharpe, /<i style="width:35\.67%"><\/i><\/span><i class="is-tick" style="left:33\.33%"><\/i>/, '샤프 0~3, 눈금 1')
  assert.match(v.mdd, /--viz-c:var\(--dn\)/)
  assert.match(v.mdd, /<i style="width:50%"><\/i><\/span><i class="is-tick" style="left:7%"><\/i>/, '최대 낙폭 0~20% 깊이 막대, 눈금 = 지금 깊이')
  assert.equal(v.flow, undefined, '순입금은 그림 없음(아래 넣은 돈과 값 변동과 같은 내용)')
  assert.match(ctx.cbPerfKpiViz({ ...real, st: { ...real.st, mdd: -0.35 } }).mdd, /<i style="width:100%">/, '20% 보다 깊으면 그 깊이가 끝')
  const mo = ctx.cbPerfKpiViz({ mode: 'monthly', st: { cum: 0.05, mdd: 0, now: 0, vol: null, sharpe: null }, pts: [{ b: { 'S&P 500': 0.02, KOSPI: null } }] })
  assert.ok(mo.twr && mo.sp, '월말 기록이어도 수익률·지수 막대')
  assert.equal(mo.ks, '', '지수 값이 없으면 그 칸 그림 없음')
  assert.equal(mo.vol, undefined, '변동성·샤프는 매일 기록일 때만')
  assert.equal(mo.mdd, undefined, '낙폭이 없으면 그림 없음')
  assert.equal(Object.keys(ctx.cbPerfKpiViz({ mode: 'none' })).length, 0, '기록이 없으면 그림 없음')
  for (const h of Object.values(v)) noText(h, '성과 지표 칸')
  // 지표 줄 연결 — 칸(key)마다 그 칸의 그림
  const perf = cobalt.slice(cobalt.indexOf('const pv=cbPerfKpiViz(real);'), cobalt.indexOf("],'is-perf');"))
  const chunks = Object.fromEntries(perf.split("{key:'").slice(1).map(c => [c.slice(0, c.indexOf("'")), c]))
  for (const k of ['twr', 'sp', 'ks', 'vol', 'sharpe', 'mdd']) assert.match(chunks[k], new RegExp(`viz:pv\\.${k},`), '성과 지표 ' + k)
  assert.doesNotMatch(chunks.flow, /viz:/)
  assert.match(cobalt, /return \{mode:'daily', pts, st, days,/, '일별 수익률을 넘겨 변동성 칸이 다시 계산하지 않는다')
  assert.match(css, /\.pro-viz\.is-meter>\.is-zero\{[^}]*background:var\(--t3\)/, '0 세로선은 옅은 회색')
}
// ── 움직임·테마 ──
{
  assert.doesNotMatch(cobalt + script, /cbProSpark|pro-spark/, '예전 스파크 함수는 cbVizLine 으로 바뀌었다')
  const viz = css.slice(css.indexOf('.pro-viz{'), css.indexOf('.pro-viz{') + 6000)
  assert.doesNotMatch(viz, /#[0-9a-f]{3,8}\b/i, '그림 색은 CSS 변수만')
  for (const m of css.matchAll(/[^}\n]*animation:cbGrowUp[^}]*\}/g)) assert.match(m[0], /\.is-entering/, '자라는 움직임은 들어갈 때만: ' + m[0].slice(0, 80))
  assert.equal((css.match(/@keyframes cbGrowUp/g) || []).length, 1, '같은 움직임 정의는 한 번')
}
console.log('test_micro_viz: ok')
