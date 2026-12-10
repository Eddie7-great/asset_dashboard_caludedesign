// 결산 리포트(사이드 메뉴 '결산 리포트' > 월간 report2 · 연간 reporty).
// 조회 전용이며, 지난 달은 배치가 남긴 월말 기록(reportArchive), 이번 달은 같은 계산을 지금 원장에 돌린 값이다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readSource, assetValueSource } from './_source.mjs'

const root = new URL('../../', import.meta.url);
const read = (f) => readSource(f);
const pages = read('workspace-pages.js'), nav = read('navigation.js'), cobalt = read('cobalt.js');
const html = read('index.html'), ws = read('workspace-ui.css'), script = read('script.js');

// ── 배선: 8번째 상위 메뉴, 월간·연간 두 화면(2026-11-19 통폐합 뒤 세부 메뉴 '결산' 하나 + 보기 전환 줄), 같은 소유주 범위 ──
assert.match(nav, /\{menu:'report2',title:'결산 리포트',views:\[\['report2','결산'\]\]\}/);
assert.match(nav, /report2:\[\['report2','월간'\],\['reporty','연간'\]\]/, '월간·연간은 보기 전환 줄로 오간다');
assert.match(nav, /\['perf2','성과'\],\['risk2','리스크'\],\['bubble','구성'\],\['chart2','차트 공부'\],\['screen2','종목 찾기'\]\]\}/, '투자 분석에는 결산이 없다(차트 공부 2026-11-25·종목 찾기 2026-11-26 추가)');
assert.match(nav, /if\(id==='report2'\|\|id==='reporty'\)return _reportOwner;/);
assert.match(nav, /if\(id==='report2'\|\|id==='reporty'\)_reportOwner=owner;/);
assert.match(html, /id="menu-report2" onclick="switchView\('report2',this\)">[\s\S]*?결산 리포트<\/button>/);
assert.match(html, /<div id="view-reporty" class="view-section"><div class="cb-scroll" id="cb-reporty">/);
assert.match(cobalt, /report2:cbRenderReport, reporty:cbRenderReportYear, chart2:cbRenderChart[, }]/);
assert.doesNotMatch(cobalt, /지난달 결산 보기/, '홈의 지난달 결산 보기 링크는 없앴다(2026-11-18 3차, 사용자 결정 — 메뉴로 간다)');

// ── 조회 전용 ──
const section = pages.slice(pages.indexOf('// ───────────────────────── 결산 리포트'));
assert.ok(section.length > 5000, '결산 모듈');
const code = section.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
assert.doesNotMatch(code, /saveAssetsToKV|saveExtDataToKV|setKV\(|localStorage|pfolioData\s*=[^=]|_reportArchive\s*=[^=]/, '저장하지 않는다');
// 배치가 쓰고 앱은 그대로 다시 싣는다 — 빼면 앱 저장이 지난 결산을 지운다
assert.match(script, /reportArchive: window\._reportArchive \|\| \{\} \};/);
assert.match(script, /window\._reportArchive=_normalizeReportArchive\(owns\('reportArchive'\)\?data\.reportArchive:null\);/);
assert.doesNotMatch(script.match(/function _extSnapshot\(\)\{[\s\S]*?\n\}/)[0], /reportArchive/, '되돌리기 대상이 아니다(사용자 입력이 아님)');

// ── 화면 단위 전환 ──
const css = ws.slice(ws.indexOf('/* ===== 결산 리포트(report2'), ws.indexOf('/* ===== 사이드바 접기'));
assert.match(css, /\.rep-scroll\{[^}]*scroll-snap-type:y mandatory/);
assert.match(css, /\.rep-page\{[^}]*min-height:var\(--rep-h[^}]*scroll-snap-align:start/);
assert.match(css, /@media\(max-width:860px\),\(max-height:620px\)\{\s*\.rep-scroll\{scroll-snap-type:none\}/, '좁거나 낮은 화면은 스냅을 끈다');
assert.match(css, /prefers-reduced-motion:reduce\)\{\.rep-scroll\{scroll-behavior:auto\}/);
assert.doesNotMatch(css, /animation-timeline/, '스냅과 겹치는 등장 효과는 뺐다');
assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], '토큰 밖 색을 쓰지 않는다');
assert.doesNotMatch(css, /font-family:\s*'|font:[^;}]*'[A-Z]/, '글꼴은 --font-ui / --font-num');
assert.match(section, /<nav class="rep-dots" aria-label="장 이동">[\s\S]*<button type="button" data-rep-dot=/, '장 표시는 진짜 버튼');
assert.match(section, /addEventListener\('wheel'[\s\S]*passive:false/, '휠 한 칸에 한 장');
assert.match(section, /new ResizeObserver\(\(\)=>\{ if\(el\.classList\.contains\('rep-scroll'\)\) fit\(\); \}\)/, '장 높이를 스크롤 영역에 맞춘다');
assert.match(ws, /\.rep-page\{word-break:keep-all;overflow-wrap:anywhere\}/, '한글을 글자 단위로 끊지 않는다');
assert.match(ws, /\.rep-chapter h2>\.rep-title\{white-space:nowrap\}/, '장 제목은 한 덩어리 — 배지만 다음 줄로');
assert.match(section, /<span class="rep-title">\$\{title\}<\/span>/);

// ── 계산 ──
const grab = (name) => section.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0];
const RATES = { USD: 1400, JPY: 9.5, KRW: 1 };
const ctx = vm.createContext({
  window: {}, RATES, cfData: [], monthlyPLData: [], pfolioData: [], goalData: [],
  finSnapshotInvestment: (e) => (Number.isFinite(e.portfolio) ? e.portfolio : null),
  finSnapshotOwnerInvestment: (e, o) => (e.portfolioByOwner && Number.isFinite(e.portfolioByOwner[o]) ? e.portfolioByOwner[o] : null),
  divHistoryYears: () => ['2025', '2026', '2027'],
  divHistoryOf: (y, o) => (y === '2026' && o === '전체' ? [0, 0, 30, 0, 0, 30, 0, 0, 30, 0, 50, 70] : Array(12).fill(0)),
});
vm.runInContext(assetValueSource(), ctx);
for (const n of ['cbStrip', 'cbCls', 'cbRate', 'cbAvgNative', 'cbValKRW', 'cbCostKRW']) vm.runInContext(cobalt.match(new RegExp(`function ${n}\\([^)]*\\)\\{[\\s\\S]*?\\n?\\}`))[0], ctx);
vm.runInContext(read('finance.js').match(/function finGoalAllocate\(goals, poolOf\)\{[\s\S]*?\n\}/)[0], ctx);
for (const n of ['reportYmNext', 'reportBuildEntry', 'reportMonthEnds', 'reportEntryValue', 'reportTimeline', 'reportDefaultYm', 'reportHoldingDiff', 'reportDividendYear', 'reportRealizedYear']) vm.runInContext(grab(n), ctx);

// reportBuildEntry — 분류·원가 규칙(가상화폐 원화 평단), 현금·취득가 미상은 손익 제외, 목표 연결
const items = [
  { owner: '본인', grp: '주식', cur: 'USD', tkr: 'AAPL', name: '애플', broker: '키움', acc: '일반', qty: 10, avgP: 150, curP: 200 },
  { owner: '아내', grp: '가상화폐', cur: 'USD', tkr: 'BTC', name: '비트코인', broker: '업비트', acc: '일반', qty: 0.5, avgP: 80000000, curP: 90000 },
  { owner: '본인', grp: '현금', cur: 'KRW', tkr: 'KRW_1', name: '예수금', qty: 1000000, avgP: 1, curP: 1 },
  { owner: '본인', grp: '주식', cur: 'KRW', tkr: '005930', name: '삼성전자', qty: 10, avgP: 0, curP: 70000, costUnknown: true },
  { owner: '본인', grp: '주식', cur: 'KRW', tkr: 'GONE', name: '판 종목', qty: 0, avgP: 1, curP: 1 },
];
const goals = [{ name: '은퇴', targetAmount: 1e8, linkClass: 'investment' }, { name: '현금', targetAmount: 1e6, linkClass: 'cash' }, { name: '집', targetAmount: 1e9, linkClass: 'net' }];
const e = ctx.reportBuildEntry(items, { assets: [{ owner: '본인', amount: 5e8 }], liabilities: [{ owner: '본인', amount: 1e8 }] }, goals, '2026-11-11');
assert.equal(e.ym, '2026-11');
assert.equal(e.total, 2800000 + 63000000 + 1000000 + 700000);
assert.equal(e.holdings.length, 4, '수량 0 은 뺀다');
assert.deepEqual(JSON.parse(JSON.stringify(e.cls['전체'])), { crypto: 63000000, us: 2800000, cash: 1000000, kr: 700000 });
assert.equal(e.pl['전체'].cost, 2100000 + 40000000, '가상화폐 원화 평단은 달러로 바꿔 원가 계산, 현금·미상 제외');
assert.equal(e.pl['본인'].gain, 700000);
// 자산군(현금)은 투자자산의 일부 — 현금 목표가 먼저 자기 현금을 가져가고 투자자산 목표는 나머지(같은 현금을 두 번 세지 않는다, 2026-12-10).
// 순자산 목표는 전체 그림이라 따로 센다.
assert.deepEqual(Array.from(e.goals, (g) => g.now), [e.total - 1000000, 1000000, e.total + 4e8]);
{
  // 투자자산 목표의 기한이 더 가까워도 자산군 목표가 먼저 — 비상금 현금이 0 이 되지 않는다. 투자자산이 모자라면 자산군 목표도 그만큼만.
  const nest = [
    { name: '집', targetAmount: 1e9, linkClass: 'investment', targetDate: '2027-01-01' },
    { name: '비상금', targetAmount: 3e6, linkClass: 'cash' },
    { name: '코인', targetAmount: 5e7, linkClass: 'crypto', targetDate: '2030-01-01' },
    { name: '미국', targetAmount: 1e9, linkClass: 'us', targetDate: '2029-01-01' },
  ];
  const n2 = ctx.reportBuildEntry(items, null, nest, '2026-11-11');
  assert.deepEqual(Array.from(n2.goals, (g) => g.now), [e.total - 1000000 - 5e7 - 2800000, 1000000, 5e7, 2800000],
    '자산군 목표는 자기 자산군 안에서(현금 100만·코인 5천만·미국 280만), 투자자산 목표는 그 나머지 — 합이 투자자산을 넘지 않는다');
  assert.equal(Array.from(n2.goals, (g) => g.now).reduce((a, b) => a + b, 0), e.total);
}
// 같은 자산에 연결된 목표는 기한 순서로 나눠 갖는다(2026-11-23) — 합계가 실제 자산을 넘지 않는다
{
  const shared = [
    { name: '은퇴', targetAmount: 5e8, linkClass: 'investment', targetDate: '2040-12-31' },
    { name: '대학', targetAmount: 5e7, linkClass: 'investment', targetDate: '2034-03-01' },
    { name: '언젠가', targetAmount: 1e8, linkClass: 'investment' },
    { name: '직접', targetAmount: 1e7, linkClass: 'manual', currentAmount: 3e6 },
  ];
  const s2 = ctx.reportBuildEntry(items, null, shared, '2026-11-11');
  assert.deepEqual(Array.from(s2.goals, (g) => g.now), [e.total - 5e7, 5e7, 0, 3e6], '가까운 기한부터 목표 금액만큼, 남은 돈이 다음으로, 기한 없는 목표는 맨 뒤')
}

// reportTimeline — 지난 달은 보관 우선, 일별 기록만 있는 달은 총액만, 이번 달은 실시간
ctx.window._reportArchive = { '2026-09': { ym: '2026-09', date: '2026-09-30', total: 900, byOwner: { 본인: 600 }, cls: {}, pl: {}, holdings: [], goals: [] }, '2025-01': { ym: '2025-01', date: '2025-01-31', total: 500, byOwner: {}, cls: {}, pl: {}, goals: [] } };
ctx.window._netWorthHistory = [{ date: '2026-08-31', portfolio: 800 }, { date: '2026-09-15', portfolio: 850 }, { date: '2026-10-31', portfolio: 950 }, { date: '2026-11-05', portfolio: 999 }];
ctx.pfolioData = items; ctx.window._balanceSheet = null;
const tl = ctx.reportTimeline(null, '2026-11-11');
assert.deepEqual(Array.from(tl, (m) => [m.ym, m.src]), [['2025-01', 'archive'], ['2026-08', 'daily'], ['2026-09', 'archive'], ['2026-10', 'daily'], ['2026-11', 'live']], '1년 넘은 달도 보관 값으로 남는다');
assert.equal(tl.find((m) => m.ym === '2026-09').v, 900, '보관이 일별 기록보다 우선');
assert.equal(tl.find((m) => m.ym === '2026-10').entry, null, '보관이 없는 지난 달은 구성을 지어내지 않는다');
assert.equal(tl.find((m) => m.ym === '2026-11').v, e.total, '이번 달은 지금 원장');
assert.equal(ctx.reportDefaultYm(tl, '2026-11-11'), '2026-10');
assert.equal(ctx.reportTimeline('아내', '2026-11-11').find((m) => m.ym === '2025-01'), undefined, '소유주 값이 없는 보관 달은 그 소유주 목록에 넣지 않는다');

// reportHoldingDiff — 새로 담음·더 삼·줄임·모두 팖·분할, 접미사 무시, 원가 흐름 분리
const H = (t, q, c, v, extra = {}) => ({ o: '본인', b: '키움', a: '일반', t, n: t, g: 'kr', q, c, v, u: false, ...extra });
const prev = [H('005930', 10, 700, 800), H('AAA', 5, 500, 600), H('BBB', 3, 300, 300), H('SPL', 10, 1000, 1000), H('KRW_1', 1000, 1000, 1000, { g: 'cash' })];
const cur = [H('005930.KS', 10, 700, 900), H('AAA', 8, 800, 960), H('NEW', 2, 200, 250), H('SPL', 40, 1000, 1100), H('KRW_1', 600, 600, 600, { g: 'cash' })];
const d = ctx.reportHoldingDiff(prev, cur, null);
const kinds = Object.fromEntries(d.rows.map((r) => [r.t, r.kind]));
assert.deepEqual(kinds, { NEW: 'new', AAA: 'more', BBB: 'out', SPL: 'split', KRW_1: 'cash' }, '005930 과 005930.KS 는 같은 종목이다');
assert.equal(d.trades, 3, '분할과 현금 변화는 매매로 세지 않는다');
assert.equal(d.flow, 300 + 200 - 300 - 400);
assert.equal(d.change, (900 + 960 + 250 + 1100 + 600) - (800 + 600 + 300 + 1000 + 1000));
assert.equal(d.market, d.change - d.flow);
assert.equal(ctx.reportHoldingDiff(null, cur, null), null, '앞 달 종목 기록이 없으면 비교하지 않는다');
assert.equal(ctx.reportHoldingDiff(prev, cur, '아내').rows.length, 0, '소유주 범위');
// 넣은 돈(2026-12-10) — 수량이 바뀐 만큼만. 환율만 오르면 0, 팔면 판 값(두 시점 한 주 값의 평균), 외화를 더 사면 앞 달 원가를 그달 환율로 고쳐 뺀다.
{
  const U = (t, q, c, v, x, extra = {}) => H(t, q, c, v, { g: 'us', x, ...extra });
  const fx = ctx.reportHoldingDiff([U('AAPL', 30, 30 * 180 * 1380, 30 * 232 * 1380, 1380)], [U('AAPL', 30, 30 * 180 * 1430, 30 * 232 * 1430, 1430)], null);
  assert.equal(fx.flow, 0, '수량이 그대로면 환율이 올라도 넣은 돈이 아니다(예전엔 원가 차이 270만 원이 넣은 돈)');
  assert.equal(fx.market, fx.change, '환율로 늘어난 몫은 값 변동');
  const sell = ctx.reportHoldingDiff([U('NVDA', 40, 40 * 95 * 1380, 40 * 182 * 1380, 1380), H('KRW_1', 0, 0, 0, { g: 'cash' })],
    [U('NVDA', 20, 20 * 95 * 1380, 20 * 182 * 1380, 1380), H('KRW_1', 20 * 182 * 1380, 20 * 182 * 1380, 20 * 182 * 1380, { g: 'cash' })], null);
  assert.equal(sell.flow, 0, '판 돈이 현금으로 들어오면 넣은 돈은 0(예전엔 판 이익 240만 원이 넣은 돈, 같은 만큼 값이 내린 몫)');
  assert.equal(sell.market, 0, '값이 그대로면 값 변동도 0');
  const more = ctx.reportHoldingDiff([U('SCHD', 100, 100 * 26 * 1380, 100 * 28 * 1380, 1380)], [U('SCHD', 110, (100 * 26 + 10 * 28) * 1430, 110 * 28 * 1430, 1430)], null);
  assert.equal(Math.round(more.flow), 10 * 28 * 1430, '더 산 10주 = 산 값(앞 달 원가는 그달 환율로 고쳐 뺀다)');
  const old = ctx.reportHoldingDiff([H('SCHD', 100, 100 * 26 * 1380, 0, { g: 'us' })], [H('SCHD', 110, (100 * 26 + 10 * 28) * 1430, 0, { g: 'us' })], null);
  assert.equal(old.flow, (100 * 26 + 10 * 28) * 1430 - 100 * 26 * 1380, '원가 환율(x)이 없는 지난 기록은 고치지 않는다');
  const unk = ctx.reportHoldingDiff([H('GOLD', 1, 0, 100, { g: 'gold', u: true })], [H('GOLD', 3, 0, 330, { g: 'gold', u: true })], null);
  assert.equal(unk.flow, 2 * (100 + 110) / 2, '취득가 미상은 늘어난 수량 × 한 단위 값');
  const dup = ctx.reportHoldingDiff([H('A', 1, 100, 100), H('A', 1, 100, 100)], [H('A', 2, 200, 220)], null);
  assert.equal(dup.flow, 0, '같은 줄이 둘이면 더해서 본다');
}

// reportDividendYear — 끝난 달은 현금 흐름 기록, 이번 달부터는 추정
ctx.cfData = [{ date: '2026-03-25', type: '수입', cat: '배당금', amt: 40, owner: '본인' }, { date: '2026-03-26', type: '수입', cat: '급여', amt: 999, owner: '본인' }];
const dv = ctx.reportDividendYear('2026', null, '2026-11-11');
assert.deepEqual(Array.from(dv.months, (m) => m.v), [0, 0, 40, 0, 0, 0, 0, 0, 0, 0, 50, 70]);
assert.deepEqual(Array.from(dv.months, (m) => m.kind).slice(9), ['rec', 'est', 'est']);
ctx.cfData = [];
assert.equal(ctx.reportDividendYear('2026', null, '2026-11-11').months[2].v, null, '기록이 하나도 없으면 0 이 아니라 빈칸');

ctx.monthlyPLData = [{ month: '2026-03', amt: 100, owner: '본인' }, { month: '2026-07', amt: -30, owner: '아내' }, { month: '2025-12', amt: 5, owner: '본인' }];
assert.deepEqual({ ...ctx.reportRealizedYear('2026', null) }, { count: 2, sum: 70 });
assert.deepEqual({ ...ctx.reportRealizedYear('2026', '본인') }, { count: 1, sum: 100 });

// 화면 문구 — 기준 배지와 추정 표시
assert.match(section, /진행 중 · 오늘 기준/);
assert.match(section, /일 종가 기준/);
assert.match(section, /이 달은 총액만 남아 있습니다/, '보관 없는 지난 달은 오늘 값으로 대신하지 않는다');
assert.match(section, /거래 기록이 아니라 두 시점의 보유를 견준 추정입니다/);
assert.match(section, /확정된 지급이 아닙니다/);

// 불러오기 정규화 — 형식이 틀린 달·숫자가 아닌 값은 버린다(화면이 숫자를 지어내지 않도록)
{
  const nctx = vm.createContext({});
  for (const n of ['_safeStoredNumber', '_isStoredDateKey', '_boundedStoredText', '_normalizeHoldingRows']) {
    const m = script.match(new RegExp(`function ${n}\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}`));
    if (m) vm.runInContext(m[0], nctx);
  }
  if (typeof nctx._isStoredDateKey !== 'function') vm.runInContext("function _isStoredDateKey(v){return /^\\d{4}-\\d{2}-\\d{2}$/.test(String(v))}", nctx);
  if (typeof nctx._boundedStoredText !== 'function') vm.runInContext("function _boundedStoredText(v,n){return String(v||'').slice(0,n)}", nctx);
  vm.runInContext(script.match(/function _normalizeReportArchive\(raw\)\{[\s\S]*?\n\}/)[0], nctx);
  const out = JSON.parse(JSON.stringify(nctx._normalizeReportArchive({
    '2026-09': { date: '2026-09-30', total: 100, clsBasis: 'country', byOwner: { 본인: 60, 아내: 'x' }, holdings: [{ o: '본인', t: 'A', q: 1, c: 2, v: 3, x: 1380 }, { t: 'B', q: 'x', c: 1, v: 1 }], goals: [{ name: 'g', now: 1, target: 2 }, { name: 'bad' }] },
    '2026-10': { date: '2026-09-30', total: 1 },
    '2026-13': { date: '2026-13-01', total: 1 },
    '2026-08': { date: '2026-08-31', total: 'NaN?' },
    junk: 1,
  })));
  assert.deepEqual(Object.keys(out), ['2026-09'], '날짜가 달과 다르거나 총액이 숫자가 아니면 그 달을 버린다');
  assert.deepEqual(out['2026-09'].byOwner, { 본인: 60 });
  assert.deepEqual(out['2026-09'].holdings.map((h) => h.t), ['A']);
  assert.equal(out['2026-09'].holdings[0].x, 1380, '원가 환율(x)을 지우지 않는다 — 앱이 저장할 때 배치가 남긴 값이 사라진다');
  assert.equal(out['2026-09'].holdings[0].n, '', '이름이 없으면 빈 글자');
  assert.equal(out['2026-09'].clsBasis, 'country', '자산군 기준을 지우지 않는다(지우면 지난 결산을 지금 ETF 구성으로 다시 나눈다)');
  assert.deepEqual(out['2026-09'].goals.map((g) => g.name), ['g']);
  assert.deepEqual(JSON.parse(JSON.stringify(nctx._normalizeReportArchive(null))), {});
}

// ── 올해 돌아보기(2026-12-06 시안 '굿') — 판 없는 장·장 이름 목차·장 들어오기·올해의 장면·한 장 요약 ──
{
  // 장 들어오기는 처음 본 장만: 본 장 기록(_reportSeen)은 메뉴로 다시 들어오거나(is-entering) 달·해를 바꿀 때(keep=0)만 비운다
  const mount = grab('reportMount');
  assert.match(mount, /if\(keep===0\|\|!_reportSeen\[viewId\]\|\|document\.getElementById\('view-'\+viewId\)\?\.classList\.contains\('is-entering'\)\) _reportSeen\[viewId\]=new Set\(\);/);
  assert.match(mount, /if\(!still&&!seen\.has\(i\)\) p\.classList\.add\('rep-wait'\);/, '본 장은 시세 갱신 재렌더에 다시 돌지 않는다');
  assert.match(mount, /<i class="rep-rail" aria-hidden="true"><i><\/i><\/i>/, '진행 선은 장식');
  assert.match(mount, /nav\.style\.setProperty\('--prog'/);
  assert.match(grab('reportStill'), /prefers-reduced-motion: reduce[\s\S]*_amountPrivacyEnabled/, '움직임 줄이기·금액 가리기는 처음부터 다 보인다');
  assert.match(grab('reportPrint'), /querySelectorAll\('\.rep-page\.rep-wait'\)/, '인쇄는 안 본 장도 다 찍는다');
  assert.match(grab('reportChapter'), /\$\{reportWm\(String\(no\)\.padStart\(2,'0'\)\)\}/, '장 번호 바탕 글자');
  assert.match(grab('reportWm'), /aria-hidden="true"/);
  // CSS: 들어오기는 transition 만(애니메이션 아님), 토큰 시간만, 판 없음
  const story = css.slice(css.indexOf('/* 장 들어오기'), css.indexOf('/* 올해의 장면'));
  assert.ok(story.length > 200);
  assert.doesNotMatch(story, /animation/, '장 들어오기는 transition — is-entering 밖 애니메이션을 만들지 않는다');
  assert.doesNotMatch(story.replace(/var\(--[^)]*\)/g, ''), /\d+ms/, '시간은 토큰만');
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)\{\.rep-scroll\{scroll-behavior:auto\}[^@]*\.rep-in \*\{transition:none!important\}\}/, '움직임 줄이기는 다 끈다');

  // 올해의 장면·한 장 요약 — 앞 장 값만 다시 모은다
  const sctx = vm.createContext({ cbEsc: (x) => String(x), cbDisp: (v) => '₩' + Math.round(v).toLocaleString('en-US'), cbSignDisp: (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + '₩' + Math.abs(Math.round(v)).toLocaleString('en-US') });
  for (const n of ['reportSign', 'reportWm', 'reportYearStory']) vm.runInContext(grab(n), sctx);
  const full = sctx.reportYearStory({ year: '2026', who: '가족 전체', grew: 3e7, flowFull: true, flow: 1e7, market: 2e7, top: { n: 'NVIDIA', pct: 0.92 },
    goals: [{ name: '자녀 대학 자금', p: 100 }, { name: '은퇴', p: 30 }], goalNo: 7, div: { v: 1440000, label: '올해 배당' }, rz: { count: 2, sum: 1500000 } });
  assert.match(full.hi, /data-rep-page="올해의 장면"[\s\S]*2026년을 세 장면으로/);
  assert.equal((full.hi.match(/class="rep-tile"/g) || []).length, 3);
  assert.match(full.hi, /수익률이 가장 높은 종목<\/span><b>NVIDIA<\/b><em class="rep-up">산 값보다 \+92%/);
  assert.match(full.hi, /자녀 대학 자금<\/b><em>2개 중 1개 · 자세히는 7장/);
  assert.match(full.hi, /새로 넣은 돈 \+₩10,000,000 · 값이 오른 몫 \+₩20,000,000/);
  assert.match(full.sum, /data-rep-page="한 장 요약"[\s\S]*<span data-rep-count>₩30,000,000<\/span>[\s\S]*늘었습니다/);
  assert.equal((full.sum.match(/<b class="cb-num [^"]*" data-rep-count>/g) || []).length, 4, '넣은 돈·오른 몫·배당·실현손익');
  assert.match(full.sum, /onclick="reportPrint\(\)">인쇄·PDF로 남기기/);
  // 모르는 값은 그리지 않는다
  const thin = sctx.reportYearStory({ year: '2026', who: '본인', grew: -5e6, flowFull: false, flow: 0, market: 0, top: null, goals: [], goalNo: null, div: null, rz: { count: 0, sum: 0 } });
  assert.match(thin.hi, /2026년을 한 장면으로[\s\S]*한 해 동안 줄어든 투자자산[\s\S]*rep-dn[\s\S]*달마다 나눈 값은 2장에 있습니다/);
  assert.doesNotMatch(thin.sum, /rep-card-grid/, '나눌 수 없고 배당·실현손익 기록도 없으면 칸 없이 큰 숫자만');
  assert.match(thin.sum, /줄었습니다/);
  assert.deepEqual(JSON.parse(JSON.stringify(sctx.reportYearStory({ year: '2026', grew: null }))), { hi: '', sum: '' }, '기록이 한 달뿐이면 두 장 모두 없음');
  // 연간 화면이 표지 바로 뒤·맨 끝에 끼우고, 첫째 종목은 손익 장과 같은 목록(reportPlRank)
  assert.match(section, /if\(story\.hi\) pages\.splice\(1,0,story\.hi\);\n\s*if\(story\.sum\) pages\.push\(story\.sum\);/);
  assert.match(grab('reportPlChapter'), /const hs=reportPlRank\(entry,ownerF\);/);
  assert.match(section, /market:grew-flowTot\.flow/, '값이 오른 몫 = 표지 막대와 같은 식(변화 − 넣은 돈)');
}

console.log('PASS 결산 리포트');
