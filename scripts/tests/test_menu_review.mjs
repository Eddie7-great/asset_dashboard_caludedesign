// 2026-11-23 메뉴·콘텐츠 개편 5가지의 순수 계산 함수 검증
// ① reportFlowSeries/reportFlowTotals(넣은 돈 vs 값 변동) ② calDailyRules·calGroups(일정 매일 적립·종류별 묶음)
// ③ cbRiskMergeVerdict/cbRiskMergeEntries(리스크 카드 합치기) ⑤ cbPensionCreditPlan(연말 절세) + _normalizeTaxSaving
import assert from 'node:assert'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const workspacePages = readSource('workspace-pages.js')
const riskSource = readSource('pages/risk.js')
const taxSource = readSource('pages/tax.js')
const storedSource = readSource('core/stored-data.js')

function extractFunction(source, name) {
  const fs = source.indexOf(`function ${name}(`)
  assert.notEqual(fs, -1, `${name} 함수를 찾을 수 없음`)
  const start = source.slice(Math.max(0, fs - 6), fs) === 'async ' ? fs - 6 : fs
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error(`${name} 닫는 괄호 없음`)
}

const context = { console, Date, Math, JSON, OWNERS: ['본인', '아내', '자녀1', '아버지'] }
vm.createContext(context)

// ───────── ① 넣은 돈 vs 값이 오른 몫 ─────────
// reportFlowSeries 는 reportHoldingDiff 를 재사용하므로, 여기서는 그 결과를 조립하는
// reportFlowTotals 만 떼어 검증한다(reportHoldingDiff 자체는 test_report_page.mjs 가 지킨다).
vm.runInContext(extractFunction(workspacePages, 'reportFlowTotals'), context)
{
  const series = [
    { ym: '2026-08', flow: 1000000, market: 500000, change: 1500000, live: false },
    { ym: '2026-09', none: true },
    { ym: '2026-10', flow: -200000, market: 300000, change: 100000, live: true },
  ]
  const t = context.reportFlowTotals(series)
  assert.equal(t.flow, 800000, 'reportFlowTotals: flow 합은 none 을 건너뛴다')
  assert.equal(t.market, 800000, 'reportFlowTotals: market 합')
  assert.equal(t.months, 2, 'reportFlowTotals: 기록 있는 달만 센다')
}

// reportPrevYm / reportLastYms 는 날짜 유틸이라 함께 확인
vm.runInContext(extractFunction(workspacePages, 'reportPrevYm'), context)
vm.runInContext(extractFunction(workspacePages, 'reportLastYms'), context)
{
  assert.equal(context.reportPrevYm('2026-01'), '2025-12', 'reportPrevYm: 해 넘김')
  const yms = context.reportLastYms('2026-11-10', 3)
  assert.deepEqual(yms, ['2026-09', '2026-10', '2026-11'], 'reportLastYms: 오래된 달부터')
}

// ───────── ② 일정 달력 매일 적립 접기 ─────────
vm.runInContext(extractFunction(workspacePages, 'calDailyRules'), context)
{
  const data = { days: {
    3: [{ title: 'TQQQ 적립', owner: '본인', daily: true, amount: 50000 }],
    20: [{ title: 'TQQQ 적립', owner: '본인', daily: true, amount: 50000 }],
    25: [{ title: '월세', owner: '본인', amount: 800000 }],
  } }
  const rows = context.calDailyRules(data)
  assert.equal(rows.length, 1, 'calDailyRules: 매일 규칙만, 같은 종목은 한 줄')
  assert.equal(rows[0].count, 2, 'calDailyRules: 횟수 합산')
  assert.equal(rows[0].amount, 100000, 'calDailyRules: 금액 합산')
  assert.equal(rows[0].title, 'TQQQ 적립')
  assert.equal(rows[0].first, 3, 'calDailyRules: 첫 날')
  assert.equal(rows[0].last, 20, 'calDailyRules: 마지막 날')
}
// '이 달의 일정' 묶음(2026-12-08 사용자 결정 A안) — 매일 적립만이 아니라 모든 종류를 한 줄씩 묶고, 합계는 위 카드 합계와 같다.
vm.runInContext(workspacePages.match(/const CAL_KINDS=\{[\s\S]*?\n\};/)[0], context)
vm.runInContext(workspacePages.match(/const CAL_GROUPS=\[[\s\S]*?\n\];/)[0], context)
vm.runInContext(extractFunction(workspacePages, 'calGroups'), context)
{
  const data = { month0: 10, days: {
    3: [{ kind: 'dca', title: 'TQQQ 적립', owner: '본인', daily: true, amount: 50000 }, { kind: 'dca', title: 'S&P 적립', owner: '아내', amount: 300000 }],
    20: [{ kind: 'dca', title: 'TQQQ 적립', owner: '본인', daily: true, amount: 50000 }, { kind: 'div', title: '배당주A', owner: '본인', amount: 120000 }],
    25: [{ kind: 'out', title: '월세', owner: '본인', amount: 800000 }],
  }, undated: [{ kind: 'div', title: '배당주B', owner: '본인', amount: 60000 }], totals: { dca: 400000, div: 180000, out: 800000, in: 0 } }
  const g = context.calGroups(data)
  assert.deepEqual(g.map(x => x.key), ['daily', 'dca', 'div', 'out'], 'calGroups: 종류마다 한 묶음(매일 적립 → 적립 매수 → 배당 → 지출 → 수입), 빈 종류는 없다')
  assert.deepEqual(g.map(x => x.label), ['매일 적립', '적립 매수', '배당 예상', '자동이체 지출'], 'calGroups: 묶음 이름은 카드 이름과 같다')
  assert.equal(g[0].count, 2, 'calGroups: 매일 적립 건수 = 횟수 합')
  assert.equal(g[0].items.length, 1, 'calGroups: 매일 적립은 규칙(종목·소유주)마다 한 줄')
  assert.equal(g[0].items[0].when, '2회')
  assert.equal(g[0].items[0].per, 50000, 'calGroups: 매일 적립 줄은 회당 금액도 갖는다')
  assert.equal(g[0].amount + g[1].amount, data.totals.dca, 'calGroups: 매일 적립 + 적립 매수 = 적립 매수 카드 합계')
  assert.equal(g[2].amount, data.totals.div, 'calGroups: 배당 묶음 = 배당 카드 합계(지급일 미정 포함)')
  assert.equal(g[3].amount, data.totals.out)
  assert.deepEqual(g[2].items.map(x => x.when), ['11월 20일', '11월 중 · 지급일 미정'], 'calGroups: 묶음 안은 날짜 순, 지급일 미정은 끝')
  assert.deepEqual(context.calGroups({ month0: 0, days: {}, undated: [] }), [], 'calGroups: 일정이 없으면 묶음도 없다')
}

// ───────── ③ 리스크 카드 합치기 ─────────
vm.runInContext(extractFunction(riskSource, 'cbRiskMergeVerdict'), context)
{
  const mk = k => ({ key: k, rank: { bad: 0, warn: 1, ok: 2, hold: 3 }[k] })
  const V = list => context.cbRiskMergeVerdict(list).key
  assert.equal(V([mk('ok'), mk('warn'), mk('ok')]), 'warn', '주의 하나면 주의')
  assert.equal(V([mk('ok'), mk('bad'), mk('warn')]), 'bad', '경고가 최우선')
  assert.equal(V([mk('ok'), mk('ok')]), 'ok', '모두 양호면 양호')
  assert.equal(V([mk('ok'), mk('hold')]), 'hold', '양호+보류면 보류(확정 아님)')
}

// 리스크 점검 항목 한 줄 목록(2026-11-24 사용자 결정 A안 수정) — 카드 격자(cbRiskFillSpans)는 없앴다
assert.doesNotMatch(riskSource, /cbRiskFillSpans|cbRiskFillGrid|cb-risk-card-grid|cb-risk-ok-fold/, '예전 카드 격자·양호 접기는 없앴다')
{
  const ctx = vm.createContext({
    cbNoteBtn: (k, h) => `<button class="cb-note-btn">읽는 법</button><template class="cb-note-body">${h}</template>`, cbEsc: v => String(v).replace(/</g, '&lt;'),
    cbRiskMeterHtml: (m, u, c) => m ? `<meter u="${u}" c="${c}">` : '',
    cbFxMixHtml: () => '<fx>',
    cbProHead: (t, r) => `<h>${t}</h>${r || ''}`,
  })
  for (const n of ['cbRiskPtHtml', 'cbRiskValTone', 'cbToneText', 'cbRiskSubHtml', 'cbRiskRowHtml', 'cbRiskOkChipHtml', 'cbRiskReceiptHtml']) vm.runInContext(extractFunction(riskSource, n), ctx)
  const warn = { key: 'warn', label: '주의' }, hold = { key: 'hold', label: '보류' }
  const ins = { kind: 'insight', verdict: warn, card: { id: 'effective-holdings', title: '실효 종목 수', value: '5.2개', tone: 'var(--warn)', detail: '실제 10종목', meter: { value: 5 } },
    subs: [{ label: '상위 2개 합계', verdict: hold, card: { value: '55%', tone: 'var(--lab)', detail: '참고' } }] }
  const row = ctx.cbRiskRowHtml(ins)
  assert.match(row, /class="cb-risk-row is-warn"/)
  assert.match(row, /<span class="cb-risk-verdict is-warn">주의<\/span>/, '판정 한 단어')
  assert.match(row, /<b class="cb-risk-row-val cb-num" style="color:var\(--warn-tx\)">5\.2개<\/b>/, '값은 판정 색')
  assert.equal(ctx.cbRiskValTone({key:'bad'}, 'var(--warn)'), 'var(--dn)', "'경고' 판정 옆 숫자는 빨강(합친 카드도)")
  assert.match(row, /<meter u="개"/, '실효 종목 수 게이지 단위는 개')
  assert.match(row, /<\/div><span class="cb-risk-sub-name"[^>]*>└ 상위 2개 합계<\/span><span class="cb-risk-verdict cb-risk-sub-verdict is-hold">보류<\/span><b class="cb-risk-sub-val cb-num"[^>]*>55%<\/b>/, '합친 부 항목은 설명 칸 밖, 항목·판정·값 칼럼에 맞춘 아래 줄')
  const prim = { kind: 'primary', verdict: warn, card: { title: '환노출 (원화 기준)', valFmt: '73.0%', color: '#d97706', msg: '외화 <b>60%</b> 이상', fxMix: [{ cur: 'USD', pct: 73 }], meter: { value: 73 } } }
  const prow = ctx.cbRiskRowHtml(prim)
  assert.match(prow, /<fx>/, '환노출은 통화 구성 막대')
  assert.match(prow, /외화 60% 이상/, '설명의 태그는 벗긴다')
  // 점수에 들어가는 규칙 카드(lvl>0)만 '점수 −N' 표식 — 참고 진단(insight)은 점수에 넣지 않으므로 표식이 없다(2026-12-02)
  assert.doesNotMatch(prow, /점수 −/, 'lvl 이 없으면 감점 표식 없음')
  assert.match(ctx.cbRiskRowHtml({ ...prim, card: { ...prim.card, lvl: 2 } }), /<em class="cb-risk-pt"[^>]*>점수 −20<\/em>/, '경고 규칙은 −20')
  assert.doesNotMatch(row, /cb-risk-pt/, '참고 진단에는 감점 표식이 없다')
  // 점수 계산서: 100 − Σ(lvl×10) 이 그대로 보이고, 감점이 큰 것부터
  const receipt = ctx.cbRiskReceiptHtml({ score: 70, grade: '보통', color: 'var(--warn)', provisional: false,
    cards: [{ title: '환노출', lvl: 1, msg: '외화 <b>60%</b>' }, { title: '단일 종목', lvl: 2 }, { title: '자산군 분산', lvl: 0 }] })
  assert.match(receipt, /기본 점수<\/span><b class="cb-num">100<\/b>[\s\S]*단일 종목 <small>경고<\/small><\/span><b class="cb-num">−20<\/b>[\s\S]*환노출 <small>주의<\/small><\/span><b class="cb-num">−10<\/b>/, '감점 큰 순서')
  assert.doesNotMatch(receipt, /자산군 분산/, '감점 없는 규칙은 계산서에 없다')
  assert.doesNotMatch(receipt, /data-count-from/, '지금 점수는 지표 줄 첫 칸에 한 번만(2026-12-06 시안3) — 계산서에 다시 쓰지 않는다')
  assert.match(riskSource, /\{label:'리스크 점수'[^}]*value:String\(r\.score\)[^}]*countUp:true, from:100/, '지표 칸 점수는 100에서 세어 내려간다')
  assert.match(ctx.cbRiskReceiptHtml({ score: 0, grade: '위험', color: 'red', provisional: true, cards: Array.from({ length: 6 }, (_, k) => ({ title: 'r' + k, lvl: 2 })) }), /잠정 점수[\s\S]*0점에서 멈췄습니다/, '잠정·0점 바닥을 밝힌다')
  const chip = ctx.cbRiskOkChipHtml({ kind: 'primary', verdict: { key: 'ok' }, card: { title: '자산군 분산', valFmt: '5개', msg: '분산 양호' } })
  assert.equal(chip, '<li class="cb-risk-ok-chip" data-tip="분산 양호">자산군 분산 <b class="cb-num">5개</b></li>', '양호는 이름·값 칩, 설명은 말풍선')
}
// 맨 위는 점수 계산서 | 먼저 손볼 곳(최대 3개) 두 칸, 그 아래 나머지 점검 항목(2026-12-02 재설계 — 예전 고정 높이 --risk-h 는 없앴다)
// 2026-12-06 시안3: 두 칸은 12칸 격자(c4 | c8), 그 위에 지표 줄
{
  const ws = readSource('workspace-ui.css')
  assert.match(ws, /#cb-risk2\.pro\{display:grid;grid-template-columns:repeat\(12,minmax\(0,1fr\)\)/)
  assert.doesNotMatch(ws, /--risk-h/, '목록 패널은 내용 높이')
  assert.match(riskSource, /const CB_RISK_FOCUS_MAX=3;/)
  assert.match(riskSource, /\$\{kpis\}\n    \$\{cbRiskReceiptHtml\(r, dist\)\}\$\{cbRiskFocusHtml\(topCards\)\}/, '지표 줄 → 계산서 → 먼저 손볼 곳')
}

// ───────── ⑤ 연말 절세(연금계좌 세액공제) ─────────
vm.runInContext(extractFunction(taxSource, 'cbPensionCreditPlan'), context)
{
  const caps = { pension: 6000000, total: 9000000 }
  // 연금저축만 꽉 채움: 600 공제, 남은 300 은 IRP 로만
  let p = context.cbPensionCreditPlan(6000000, 0, caps)
  assert.equal(p.credited, 6000000)
  assert.equal(p.left, 3000000)
  assert.equal(p.pensionRoom, 0, '연금저축은 한도까지 다 넣어 더 넣어도 공제 안 됨')
  // 연금저축 한도 초과분은 공제 대상에서 제외
  p = context.cbPensionCreditPlan(8000000, 0, caps)
  assert.equal(p.credited, 6000000, '연금저축 800 중 600 만 공제')
  assert.equal(p.overPension, 2000000, '초과 200')
  // 합산 한도 초과
  p = context.cbPensionCreditPlan(6000000, 5000000, caps)
  assert.equal(p.credited, 9000000, '합산 900 까지만')
  assert.equal(p.overTotal, 2000000, '합산 초과 200')
  assert.equal(p.left, 0)
  // 빈 입력
  p = context.cbPensionCreditPlan(0, 0, caps)
  assert.equal(p.credited, 0)
  assert.equal(p.pensionRoom, 6000000, '연금저축으로 최대 600')
  assert.equal(p.irpRoom, 9000000)
}

// _normalizeTaxSaving (core/stored-data.js) — _safeStoredNumber 에 의존.
// (추출기가 구조분해 기본값의 중괄호에 걸려 _safeStoredNumber 는 동작을 그대로 옮겨 쓴다.)
assert.ok(storedSource.includes('function _safeStoredNumber('), 'stored-data.js 에 _safeStoredNumber 가 있어야 함')
vm.runInContext(`function _safeStoredNumber(value,opt){opt=opt||{};const min=opt.min??-Number.MAX_SAFE_INTEGER,max=opt.max??Number.MAX_SAFE_INTEGER,fb=opt.fallback??0;const n=Number(value);if(!Number.isFinite(n))return fb;return Math.min(max,Math.max(min,n));}`, context)
vm.runInContext(extractFunction(storedSource, '_normalizeTaxSaving'), context)
{
  const N = context._normalizeTaxSaving
  assert.equal(N(null), null)
  assert.equal(N('x'), null, '객체 아니면 null')
  const ok = N({ years: { 2026: { 본인: { pension: 6000000, irp: 1000000, isa: 2000000 } } } })
  assert.deepEqual(ok.years['2026']['본인'], { pension: 6000000, irp: 1000000, isa: 2000000 })
  // 모르는 소유주·음수·NaN 정리
  const cleaned = N({ years: { 2026: { 외부인: { pension: 100 }, 아내: { pension: -5, irp: 'x', isa: 300 } } } })
  assert.equal(cleaned.years['2026']['외부인'], undefined, '모르는 소유주 제거')
  assert.deepEqual(cleaned.years['2026']['아내'], { pension: 0, irp: 0, isa: 300 }, '음수·비숫자는 0')
}

// ───────── 2026-11-24 화면 디테일 ─────────
// 연말 절세: 전체 탭은 가족 네 명 모두(자녀가 빠지지 않게), 저장 버튼 없이 입력하면 저장
{
  const ctx = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'], _cbTaxOwner: '전체' })
  vm.runInContext('var _cbTaxOwner=\'전체\';' + extractFunction(taxSource, 'cbTaxSavingOwners'), ctx)
  assert.deepEqual([...ctx.cbTaxSavingOwners('2026')], ['본인', '아내', '자녀1', '아버지'])
  vm.runInContext("_cbTaxOwner='자녀1'", ctx)
  assert.deepEqual([...ctx.cbTaxSavingOwners('2026')], ['자녀1'])
  assert.doesNotMatch(taxSource, /data-ts-save|>저장<\/button>/, '절세 체크에 저장 버튼이 없다')
  assert.match(taxSource, /oninput="cbTaxSavingInput\(this\)" onchange="cbTaxSavingInput\(this,true\)"/, '입력하면(0.8초 뒤)·칸을 벗어나면 저장')
}
// 실현손익 내역: 달마다 묶고, 최근 달이 위, 기본으로 가장 최근 달만 펼친다
{
  const ctx = vm.createContext({})
  vm.runInContext('var _cbTaxEditId=null,_cbTaxMonthFilter=null,_cbTaxMonthOpen=null;' + extractFunction(taxSource, 'cbTaxMonthGroups'), ctx)
  const rows = [
    { id: 1, month: '2026-01', amt: 100, category: 'domestic' },
    { id: 2, month: '2026-01', amt: -30, category: 'foreign' },
    { id: 3, month: '2026-03', amt: 50, category: 'foreign' },
  ]
  const cum = new Map([[rows[0], 100], [rows[1], 70], [rows[2], 120]])
  const g = ctx.cbTaxMonthGroups(rows, cum)
  assert.deepEqual(g.map(x => [x.m, x.rows.length, x.dom, x.frn, x.total, x.cum, x.open]), [[3, 1, 0, 50, 50, 120, true], [1, 2, 100, -30, 70, 70, false]])
  vm.runInContext('_cbTaxMonthFilter=1', ctx)
  assert.equal(ctx.cbTaxMonthGroups(rows, cum)[1].open, true, '차트로 고른 달은 펼친다')
  vm.runInContext('_cbTaxMonthFilter=null;_cbTaxMonthOpen=new Set([1])', ctx)
  assert.deepEqual(ctx.cbTaxMonthGroups(rows, cum).map(x => x.open), [false, true], '사용자가 바꾼 펼침을 지킨다')
}

console.log('test_menu_review: OK')

// 소유주별 예상 배당세(2026-11-24 사용자 결정 A → 2026-12-06 시안3 '누가 얼마 받나' 한 줄) — allocateDividendTax 소유주 합 그대로
{
  const divSrc = readSource('cobalt.js')
  const ctx = vm.createContext({ cbNoteBtn: (k, h) => `<button class="cb-note-btn">읽는 법</button><template class="cb-note-body">${h}</template>`, cbEsc: v => String(v), cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'), cbOwnerTag: o => `<i>${o}</i>`, cbOwnerColor: () => 'var(--o1)' })
  vm.runInContext(extractFunction(divSrc, 'cbDivOwnerRowHtml'), ctx)
  const h = ctx.cbDivOwnerRowHtml({ owner: '본인', gross: 461388, net: 434326, tax: 27062, general: 175728, isa: 285660, pension: 0, comprehensivePct: 9 }, 461388, 0)
  assert.match(h, /<b class="cb-num">₩461,388<\/b>/, '세전 합')
  assert.match(h, /배당세<\/span> <b class="cb-num is-tax">−₩27,062<\/b><\/span> <span>세후 <b class="cb-num">₩434,326<\/b><\/span> <span>2천만 기준 <b class="cb-num">9%<\/b>/)
  assert.match(h, /ISA 몫은 만기 정산 전 연간 현금흐름 참고/, 'ISA 는 참고값이라고 밝힌다')
  assert.match(ctx.cbDivOwnerRowHtml({ owner: '아버지', gross: 62100, net: 62100, tax: 0, pension: 62100, comprehensivePct: 0 }, 461388, 1), /배당세<\/span> <b class="cb-num">₩0<\/b>/, '세금 0 은 회색')
  assert.match(ctx.cbDivOwnerRowHtml({ owner: '본인', gross: 3e7, net: 2.5e7, tax: 5e6, general: 3e7, comprehensivePct: 150, comprehensiveOver: 1e7 }, 3e7, 0), /is-over[\s\S]*기준 초과 ₩10,000,000/, '기준 초과 경고는 남긴다')
  assert.match(divSrc, /owners\.map\(\(o,k\)=>cbDivOwnerRowHtml\(o,ownerMax,k\)\)/, "'누가 얼마 받나' 판 안에 넣는다")
}

// 세금 화면 카드(2026-11-24 사용자 결정): 손실 상계 여력 · 사람별 해외 기본공제(자녀1 = 부양가족 소득 기준)
// 2026-12-10 사용자 결정 '소유주별 해외공제 카드는 상단과 중복' — 사람별 카드는 없애고 위 '해외 기본공제' 카드 각주·말풍선(cbTaxDeductionNotes)으로,
// '손실 상계 후보'와 '줄일 때 세금이 적은 순서'는 같은 줄 두 장(cbTaxSellRowHtml — 한 장으로 합쳤다가 같은 날 '쪼개봐 같은 줄에서')
{
  const taxSrc = readSource('cobalt.js')
  const ctx = vm.createContext({ cbNoteBtn: (k, h) => `<button class="cb-note-btn">읽는 법</button><template class="cb-note-body">${h}</template>`, cbEsc: v => String(v), cbKrw: v => '₩' + Math.round(v).toLocaleString('en-US'), cbOwnerTag: o => o,
    cbFlagCell: () => '', cbCls: () => 'us' })
  vm.runInContext(extractFunction(taxSrc, 'cbTaxHarvestPlan') + ';' + 'var CB_TAX_DEPENDENT_OWNERS=[\'자녀1\'];' + extractFunction(taxSrc, 'cbTaxOwnerDeductionRows') + ';' + extractFunction(taxSrc, 'cbTaxDeductionNotes') + ';' + extractFunction(taxSrc, 'cbTaxHarvestCardHtml') + ';' + extractFunction(taxSrc, 'cbTaxSellRowHtml'), ctx)
  const buckets = [
    { label: '본인', isLegacy: false, genFgn: 7200000, genBase: 4700000, deductionRoom: 0 },
    { label: '아내', isLegacy: false, genFgn: 900000, genBase: 0, deductionRoom: 1600000 },
    { label: '자녀1', isLegacy: false, genFgn: 1300000, genBase: 0, deductionRoom: 1200000 },
  ]
  // 손실은 같은 사람의 과세표준만 줄인다 — 아내 손실은 아내 과세표준 0 이라 절세 0
  const hv = ctx.cbTaxHarvestPlan(buckets, [{ i: { owner: '본인' }, loss: -1000000 }, { i: { owner: '아내' }, loss: -500000 }], 0.22)
  assert.equal(hv.loss, 1500000); assert.equal(hv.count, 2); assert.equal(hv.save, 220000)
  assert.equal(ctx.cbTaxHarvestPlan(buckets, [{ i: { owner: '본인' }, loss: -9000000 }], 0.22).save, Math.round(4700000 * 0.22), '과세표준을 넘는 손실은 절세에 안 센다')
  const rows = ctx.cbTaxOwnerDeductionRows(buckets, ['본인', '아내', '자녀1', '아버지'], 2500000, 1000000, 0.22)
  const kid = rows.find(r => r.owner === '자녀1')
  assert.equal(kid.dependent, true); assert.equal(kid.cap, 1000000); assert.equal(kid.over, 300000, '자녀1 은 250만이 아니라 100만 기준')
  assert.equal(rows.find(r => r.owner === '아내').room, 1600000)
  assert.equal(rows.find(r => r.owner === '아버지').gain, 0)
  assert.equal(typeof ctx.cbTaxOwnerDeductionHtml, 'undefined', '사람별 해외 기본공제 카드는 없앴다')
  // 전체 보기: 기록 있는 본인·아내·자녀1 은 '남은 공제' 말풍선에 사람별로, 기록 없는 아버지는 각주, 자녀1 은 부양가족 기준 넘음 경고
  const n = ctx.cbTaxDeductionNotes(rows, ['본인', '아내', '자녀1'], 2500000, true)
  assert.equal(n.depOver, true)
  assert.deepEqual([...n.lines], ['실현 기록 없는 아버지 ₩2,500,000', '<b style="color:var(--dn)">자녀1 부양가족 소득 기준 ₩300,000 초과</b> — 다음 해 연말정산 부양가족 공제 제외될 수 있음'])
  assert.equal(n.tip, '본인 ₩0 · 아내 ₩1,600,000 · 자녀1 ₩1,200,000(부양가족 기준까지 ₩0)')
  assert.doesNotMatch(n.lines.join(' '), /양도세 0/, '자녀1 에는 "세금 0" 안내를 쓰지 않는다')
  // 기록 없는 사람이 여럿이면 '씩', 부양가족은 기준 금액으로
  const none = ctx.cbTaxDeductionNotes(ctx.cbTaxOwnerDeductionRows([], ['본인', '아내', '자녀1', '아버지'], 2500000, 1000000, 0.22), [], 2500000, true)
  assert.deepEqual([...none.lines], ['실현 기록 없는 본인·아내·아버지 ₩2,500,000씩 · 자녀1\u00a0₩1,000,000(부양가족 기준까지)'])
  assert.equal(none.tip, '', '기록 있는 사람이 둘 미만이면 말풍선 없음')
  // 한 사람 보기는 그 사람 줄만 — 기록 없는 사람 각주를 쓰지 않는다
  assert.deepEqual([...ctx.cbTaxDeductionNotes(rows.filter(r => r.owner === '아버지'), [], 2500000, false).lines], [])
  // 같은 줄 두 장: [손실 상계 후보 | 줄일 때 세금이 적은 순서(finTaxAwareSellHtml 카드)], 손실 상계 후보 안내문은 후보가 있을 때만
  const sellCard = '<div class="cb-panel fin-tsell cb-tax-sell"><details class="fin-tsell-block"></details></div>'
  const row = ctx.cbTaxSellRowHtml([{ owner: '본인', i: { name: '애플', tkr: 'AAPL' }, lossAbs: 500000, save: 110000 }], sellCard, '가구 전체')
  assert.match(row, /^<div class="cb-tax-sell-row"><div class="cb-panel cb-tax-harvest">[\s\S]*>손실 상계 후보<\/span> <span class="cb-tax-sell-scope">· 가구 전체<\/span><button class="cb-note-btn">읽는 법<\/button><template class="cb-note-body"><p>지금 평가손실로 계산했습니다\.<\/p>[\s\S]*class="cb-tax-hv-row"[\s\S]*−₩500,000[\s\S]*₩110,000[\s\S]*<\/div><div class="cb-panel fin-tsell cb-tax-sell">/, '손실 상계 후보가 먼저, 줄일 때 카드가 같은 줄 둘째')
  assert.equal((row.match(/class="cb-panel[ "]/g) || []).length, 2, '카드 두 장')
  assert.doesNotMatch(row, /팔 때 세금/, "합친 '팔 때 세금' 제목은 없다")
  const empty = ctx.cbTaxHarvestCardHtml([], '본인')
  assert.match(empty, /^<div class="cb-panel cb-tax-harvest is-empty">[\s\S]*· 본인<\/span>[\s\S]*<p class="cb-tax-hv-empty">지금 평가손실인 해외 일반계좌 종목이 없습니다\.<\/p>/, '빈 카드는 까닭 한 줄(옆 카드 높이로 늘지 않게 is-empty)')
  assert.doesNotMatch(empty, /fin-disclaimer|cb-tax-hv-head/, '후보가 없으면 머리·안내문 없음')
  assert.equal(ctx.cbTaxSellRowHtml([], '', '본인').match(/class="cb-panel[ "]/g).length, 1, '줄일 때 카드가 없으면(매크로 모듈 없음) 한 장')
  // 규칙값이 없으면 자녀1 도 일반 기본공제로
  assert.equal(ctx.cbTaxOwnerDeductionRows(buckets, ['자녀1'], 2500000, null, 0.22)[0].dependent, false)
  assert.match(taxSrc, /_taxRuleValue\('dependent\.basicDeductionIncomeLimitKrw'/, '기준은 tax-rules.js 에서만')
}
