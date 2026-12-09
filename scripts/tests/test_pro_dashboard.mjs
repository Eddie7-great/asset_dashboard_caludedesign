#!/usr/bin/env node
// 프로 대시보드(2026-12-06 사용자 결정 '전 화면에 같은 규칙으로' + '대신 효과는 하고싶어')
// 공통 틀(지표 한 줄·칸 머리·세그먼트·십자선)과 홈·성과의 계산을 손으로 만든 입력으로 확인한다.
import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import { readSource } from './_source.mjs'

const src = readSource('cobalt.js') + '\n' + readSource('finance.js')
const css = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
const fnSrc = name => { const s = src.indexOf(`function ${name}(`); assert.ok(s >= 0, name); let d = 0, i = src.indexOf('{', src.indexOf(')', s)); for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(s, j + 1) } }
const constSrc = name => { const m = src.match(new RegExp(`const ${name}=[^;]*;`)); assert.ok(m, name); return m[0] }
const plain = x => JSON.parse(JSON.stringify(x))
const ctx = vm.createContext({ cbEsc: v => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), window: {} })
vm.runInContext(constSrc('CB_PERF_DAILY_MIN').replace('const ', 'var '), ctx)
for (const f of ['cbProKpi', 'cbProKpis', 'cbProHead', 'cbProSeg', 'cbProNearest', 'finSnapshotInvestment', 'finSnapshotOwnerInvestment', 'finSnapshotKind', 'finSnapshotNumber', 'cbDailyTwr', 'cbPerfChainStats', 'cbDaySpan', 'cbBenchByDate', 'cbPerfAttribution', 'cbPerfPct', 'cbPerfPp'])
  vm.runInContext(fnSrc(f), ctx)

// ── 공통 틀 ──
{
  const div = ctx.cbProKpi({ key: 'nw', label: '투자자산', value: '₩1,000', countUp: true, wide: true, left: 'a', right: 'b' })
  assert.match(div, /^<div class="pro-kpi is-wide" data-k="nw"><small>투자자산<\/small><span class="pro-kpi-v"><b class="cb-num" data-count-up>₩1,000<\/b><\/span><em><span>a<\/span><span>b<\/span><\/em><\/div>$/, '숫자는 <b> 안의 글자 하나 — 카운트업·금액 가리기가 알아본다')
  const go = ctx.cbProKpi({ key: 'risk', label: '리스크 점수', tip: '설명 "따옴표"', value: '80', unit: '/ 100', from: 100, countUp: true, go: "switchView('risk2')" })
  assert.match(go, /^<button type="button" class="pro-kpi is-go" onclick="switchView\('risk2'\)" data-k="risk">/, '이동 칸은 진짜 button')
  assert.match(go, /<span data-tip="설명 &quot;따옴표&quot;">리스크 점수<\/span>/, '설명은 말풍선(이스케이프)')
  assert.match(go, /data-count-from="100">80<\/b><i>\/ 100<\/i>/, '단위는 숫자 밖 — 카운트업이 숫자만 바꾼다')
  assert.match(ctx.cbProKpis([{ label: 'a', value: '1' }, { label: 'b', value: '2' }], 'is-home'), /^<section class="cb-panel pro-kpis is-home" style="--n:2">/)
  const seg = ctx.cbProSeg([['1M'], ['1Y', '1년']], '1Y', 'cbDashTf', 'tf', '기간')
  assert.match(seg, /<button type="button" class="" data-tf="1M" aria-pressed="false" onclick="cbDashTf\(this\.dataset\.tf\)">1M<\/button>/)
  assert.match(seg, /class="on" data-tf="1Y" aria-pressed="true"[^>]*>1년</)
  assert.match(ctx.cbProSeg([['real', '실제']], 'real', 'cbPerfMode', 'perf-mode'), /onclick="cbPerfMode\(this\.dataset\.perfMode\)"/, 'data-perf-mode → dataset.perfMode')
  assert.match(ctx.cbProHead('제목', '<span>x</span>', '팁'), /^<div class="pro-h"><b><span data-tip="팁">제목<\/span><\/b><div class="pro-h-r"><span>x<\/span><\/div><\/div>$/)
  // 지표 칸 작은 그림(예전 cbProSpark)은 cbViz* — test_micro_viz.mjs
  assert.match(ctx.cbProKpi({ label: 'a', value: '1', viz: '<span class="pro-viz">x</span>', left: 'l' }), /<\/span><span class="pro-viz">x<\/span><em>/, '그림은 숫자 아래, 아래 줄 위')
  assert.deepEqual([ctx.cbProNearest([{ x: 0 }, { x: 10 }], 6), ctx.cbProNearest([], 3)], [1, -1])
}
// 머리줄 소유주 버튼 하나(카드마다 소유주 버튼 금지) — 홈·성과 모두 cbOwnerBtns
assert.match(src, /cbSetHead\(`\$\{ownerF\?cbEsc\(ownerF\)\+' 투자자산':'가족 투자자산'\}[^\n]*cbOwnerBtns\(_cdashOwner,'cbDashOwner'\)\);/, '홈 소유주는 머리줄')
assert.match(src, /cbOwnerBtns\(_cbTwrOwner,'cbTwrOwner'\)\);\n  el\.classList\.add\('pro','pro-perf'\);/, '성과 소유주도 머리줄 하나')
assert.doesNotMatch(src, /data-twr-owner|data-nw-owner="\$\{cbEsc\(o\)\}"[^\n]*cb-perf/, '성과 안 카드별 소유주 버튼은 없다')

// ── 홈 ──
assert.match(src, /el\.innerHTML = kpis\+chart\+alloc\+top\+side;/, '지표 줄 → 추이 | 배분 → 상위 | 확인·일정')
assert.match(src, /const HOME_TOP_N=8;/)
assert.match(src, /\{key:'ytd',label:'올해 수익률'[^\n]*\n[^\n]*go:"switchView\('perf2'\)"/, '올해 수익률 칸은 성과로')
assert.match(src, /reportTwrSeries\(reportTimeline\(ownerF,todayKey\),ownerF,yms\)/, '올해 수익률 = 성과와 같은 reportTwrSeries')
assert.doesNotMatch(src, /cbHomeLedgerGroups|cbHomeBandHtml|cbTrendChartHtml|cbHomeTargetOf|cb-home-band/, '예전 장부·가족 띠·30일 카드는 없앴다')

// ── 성과: 일별 넣은 돈 뺀 수익률 ──
{
  const h = [
    { date: '2026-12-06', schemaV: 2, portfolio: 1000, portfolioByOwner: { 본인: 600 }, cost: 900, costByOwner: { 본인: 500 } },
    { date: '2026-12-07', schemaV: 2, portfolio: 1210, portfolioByOwner: { 본인: 660 }, cost: 1100, costByOwner: { 본인: 500 } },   // 200 넣고 10 오름
    { date: '2026-12-05', schemaV: 2, portfolio: 990, portfolioByOwner: { 본인: 590 } },   // 원가 없는 옛 기록 — 쓰지 않는다
    { date: '2026-12-08', schemaV: 2, portfolio: 1149.5, portfolioByOwner: { 본인: 627 }, cost: 1100, costByOwner: { 본인: 500 } },  // 5% 내림
  ]
  const d = plain(ctx.cbDailyTwr(h, null))
  assert.deepEqual(d.map(x => x.date), ['2026-12-07', '2026-12-08'], '원가가 있는 이틀끼리만')
  assert.equal(d[0].flow, 200)
  assert.ok(Math.abs(d[0].r - 10 / 1100) < 1e-12, '(오늘 − 어제 − 넣은 돈) ÷ (어제 + 넣은 돈의 절반)')
  assert.ok(Math.abs(d[1].r - (-0.05)) < 1e-12)
  const own = plain(ctx.cbDailyTwr(h, '본인'))
  assert.ok(Math.abs(own[0].r - 0.1) < 1e-12 && own[0].flow === 0, '소유주 몫은 costByOwner 로')
  const st = ctx.cbPerfChainStats([0.1, -0.05, 0.02], 3)
  assert.ok(Math.abs(st.cum - (1.1 * 0.95 * 1.02 - 1)) < 1e-12)
  assert.ok(Math.abs(st.mdd - (-0.05)) < 1e-12, '최대 낙폭은 사슬의 고점 대비')
  assert.equal(st.vol, null, `일별 ${ctx.CB_PERF_VOL_MIN}일 전에는 변동성·샤프를 내지 않는다`)
  const many = Array.from({ length: 90 }, (_, k) => (k % 2 ? 0.01 : -0.005))
  const s2 = ctx.cbPerfChainStats(many, 90)
  assert.ok(s2.vol > 0 && Number.isFinite(s2.sharpe), '충분하면 변동성·샤프')
  const mean = many.reduce((a, b) => a + b, 0) / 90, sd = Math.sqrt(many.reduce((a, b) => a + (b - mean) ** 2, 0) / 89)
  assert.ok(Math.abs(s2.vol - sd * Math.sqrt(90 / (90 / 365))) < 1e-12, '연 환산은 달력 날짜 기준(주말 기록 포함)')
}
// 비교 지수 일별 — 'MM/DD' 를 끝에서 거꾸로 읽어 해를 붙인다
{
  const b = plain(ctx.cbBenchByDate({ labels: ['12/30', '12/31', '01/02', '12/05'], data: { 'S&P 500': [1, 2, 3, 4], KOSPI: [null, 1, 1, 1] } }, '2026-12-05'))
  assert.deepEqual(Object.keys(b['S&P 500']), ['2025-12-30', '2025-12-31', '2026-01-02', '2026-12-05'])
  assert.equal(b.KOSPI['2025-12-30'], undefined, '값 없는 날은 비운다')
}
// 손익 기여 — 합 = 홈의 평가손익 %(현금·취득가 미상 제외, 같은 분모)
{
  const r = (cls, gain, cost, extra = {}) => ({ cls, gain, cost, i: { grp: cls === 'cash' ? '현금' : '주식', ...extra } })
  const a = plain(ctx.cbPerfAttribution([r('us', 30, 100), r('kr', -10, 100), r('cash', 0, 50), r('us', 99, 0, { costUnknown: true })]))
  assert.deepEqual(a.list.map(g => [g.key, g.pp]), [['us', 0.15], ['kr', -0.05]])
  assert.equal(a.total, 0.1)
  assert.equal(ctx.cbPerfAttribution([r('cash', 0, 10)]), null)
}
assert.match(src, /el\.innerHTML = kpis\+main\+months\+attr\+flow\+cbMonthStepsHtml\(\)\+cbFxEffectCardHtml\(\)/, '성과: 지표 → 누적 수익률 → 월별 표 | 손익 기여 → 넣은 돈 | 계단 → 환율 효과')
assert.match(src, /const mode=_cbPerfMode\|\|\(real\.mode==='daily'\?'real':'hold'\);/, '일별 기록이 충분하면 실제 기록이 기본, 그 전엔 지금 보유 가정')
assert.doesNotMatch(src, /function cbGrassDays|function cbTwrCardHtml|function cbPerfHeroSay/, '잔디·진짜 내 수익률 카드·결승선 문장은 지표 줄·월별 표로 옮겼다')

// ── 효과(들어갈 때만) ──
for (const re of [/\.is-entering \.pro-kpi\{animation:cbRise/, /\.is-entering \.pro-draw\{stroke-dasharray:1;animation:cbDraw/, /\.is-entering \.pro-wbar>i,\.is-entering \.pro-hbar>i\{transform-origin:left center;animation:cbGrow/])
  assert.match(css, re)
assert.match(css, /\.pro-chart \[hidden\]\{display:none\}/, '십자선 조각은 숨김 속성을 지킨다(display 규칙이 덮지 않게)')
// 휴대폰 — 홈은 지표 4칸·상위 표 숨김, 성과는 지표·누적·월별만
const mob = css.slice(css.indexOf('/* ===== 휴대폰 핵심만'))
assert.match(mob, /#view-cdash \.pro-kpi\[data-k="div"\],#view-cdash \.pro-kpi\[data-k="risk"\],#view-cdash \[data-k="top"\]\{display:none!important\}/)
assert.match(mob, /body\[data-mpart="perf"\] #cb-perf2>:not\(\.pro-kpis\):not\(\[data-k="main"\]\):not\(\[data-k="months"\]\)\{display:none!important\}/)
console.log('test_pro_dashboard: ok')
