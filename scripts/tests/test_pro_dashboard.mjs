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
assert.match(src, /const HOME_TOP_N=5;/, '보유 상위 5(2026-12-10 소연)')
// 앞으로 2주 — 한 종류(적립 매수·배당)가 5건을 넘으면 한 줄로 묶는다(2026-12-10 소연), 매일 적립은 둘부터(2026-12-03)
{
  const c = vm.createContext({ cbEsc: v => String(v), shortWon: v => String(v), cbHomeSoonStripHtml: () => '', cbOwnerRank: o => ['본인', '아내'].indexOf(o) })
  vm.runInContext(constSrc('HOME_SOON_MAX') + constSrc('HOME_SOON_GROUP') + 'var _cdashSoonOpen={};' + fnSrc('cbHomeSoonHtml'), c)
  const d = n => new Date(2026, 11, n)
  const dca = n => ({ kind: 'dca', date: d(n), title: 'A' + n, owner: '본인', amount: 10 })
  const div = n => ({ kind: 'div', date: d(n), title: 'D' + n, owner: '아내', amount: 5, est: true })
  let h = c.cbHomeSoonHtml({ daily: [], events: [dca(3), dca(4), dca(5), dca(6), dca(7), div(8)] })
  assert.doesNotMatch(h, /cb-home-soon-group/, '5건이면 묶지 않는다')
  h = c.cbHomeSoonHtml({ daily: [], events: [dca(3), dca(4), dca(5), dca(6), dca(7), dca(9), div(8)] })
  assert.match(h, /<li class="cb-home-soon-group" data-g="dca"><button type="button" class="cb-home-soon-row" aria-expanded="false" onclick="cbDashSoonToggle\('dca'\)"><span class="cb-home-soon-when">12\/3 <small>목<\/small><\/span><span class="cb-home-soon-what"><b>적립 매수 6건/, '6건이면 첫 날짜 자리에 한 줄')
  assert.match(h, /본인 · 12\/3~12\/9<\/small><\/span><em class="cb-num">60<\/em>/, '사람 · 기간 · 합계')
  assert.equal((h.match(/cb-home-soon-sub"/g) || []).length, 6, '펼치면(마우스를 올리면) 6건')
  assert.ok(h.indexOf('적립 매수 6건') < h.indexOf('D8'), '배당 한 건은 그대로 날짜 순')
  h = c.cbHomeSoonHtml({ daily: [{ title: 'X', owner: '본인', count: 10, amount: 100, per: 10 }, { title: 'Y', owner: '본인', count: 10, amount: 50, per: 5 }], events: [] })
  assert.match(h, /data-g="daily"[\s\S]*매일 적립 2종목/, '매일 적립은 둘부터 묶는다')
}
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
  // 넣은 돈(2026-12-10) — 기록의 flow(앞 기록과 종목 수량을 견준 값)가 바로 앞 기록 것이면 원가 차이 대신 쓴다
  const f = [
    { date: '2026-12-10', schemaV: 2, portfolio: 1000, cost: 900 },
    // 판 날: 원가는 200 줄었지만(판 이익 섞임) 판 돈은 현금으로 들어와 넣은 돈 0 · 값이 2% 오름
    { date: '2026-12-11', schemaV: 2, portfolio: 1020, cost: 700, flow: 0, flowByOwner: { 본인: 0 }, flowFrom: '2026-12-10' },
    // 견준 기록이 바로 앞이 아니면(그 사이 기록이 끼었으면) 원가 차이로
    { date: '2026-12-12', schemaV: 2, portfolio: 1070, cost: 750, flow: 999, flowFrom: '2026-12-10' },
  ]
  const fd = plain(ctx.cbDailyTwr(f, null))
  assert.deepEqual(fd.map(x => x.flow), [0, 50], '판 날의 넣은 돈은 flow(0), 견준 날짜가 다르면 원가 차이')
  assert.ok(Math.abs(fd[0].r - 0.02) < 1e-12, '판 이익이 \'값이 내린 몫\'으로 새지 않는다(예전 식이면 −16.6%)')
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
assert.match(src, /const mode=_cbPerfMode\|\|\(real\.mode!=='none'&&real\.pts&&real\.pts\.length>1\?'real':'hold'\);/, '실제 기록 선을 그릴 수 있으면(월말이어도) 실제 기록이 기본 — 위 카드와 같은 값(2026-12-11)')
assert.match(src, /cbSetHead\(`실제 기록 · 넣은 돈을 뺀 시간가중 · <span/, '머리줄은 카드 기준만(그래프 보기와 무관)')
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
