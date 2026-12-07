// 고정비 관리 '한 달 중 언제 빠지나'(2026-11-30 사용자 결정 A안) — 날짜별 고정비 막대 + 월급일 + 월급 전 통장 몫·카드 몫.
// 일정 규칙은 새로 만들지 않고 _autoTransferOccursOn·_effectiveAutoTransferAmt·cbDcaScheduledOn·cbDcaPerOrderKRW 를 그대로 쓴다.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs';

const script = readSource('script.js'), html = readSource('index.html'), css = readSource('workspace-ui.css');
function grab(src, name) {
  const at = src.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} 없음`);
  let i = src.indexOf('{', src.indexOf(')', at)), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}
const autoTransferData = [
  { id: 1, type: '지출', owner: '본인', desc: '대출', cat: '대출납입금', amt: 1000000, cycle: 'monthly', dayOfMonth: 5 },
  { id: 2, type: '지출', owner: '본인', desc: '폰 할부', cat: '통신비', amt: 90000, cycle: 'monthly', dayOfMonth: 5, payCard: true },
  { id: 3, type: '지출', owner: '아내', desc: '보험', cat: '보험', amt: 100000, cycle: 'monthly', dayOfMonth: 26 },
  { id: 4, type: '수입', owner: '본인', desc: '월급', cat: '급여', amt: 5000000, cycle: 'monthly', dayOfMonth: 25 },
];
const cfData = [{ type: '수입', cat: '급여', owner: '아내', amt: 3000000, date: '2026-10-21' }];
const pfolioData = [{ owner: '본인', name: 'QQQ', dca: true, dcaDay: 10 }];
const ctx = vm.createContext({
  autoTransferData, cfData, pfolioData, _cfOwner: '전체', CF_OWNERS: ['본인', '아내'], _cfEsc: (v) => String(v),
  _autoTransferActiveInMonth: () => true,
  _autoTransferOccursOn: (at, d) => d.getDate() === at.dayOfMonth,
  _effectiveAutoTransferAmt: (at) => at.amt,
  cbDcaScheduledOn: (i, d) => d.getDate() === i.dcaDay,
  cbDcaPerOrderKRW: () => 300000,
  _cfRowYm: (r) => String(r.date).slice(0, 7),
});
for (const n of ['_fixedCostPayday', '_fixedCostByDay', '_fixedCostWhenHtml']) vm.runInContext(grab(script, n), ctx);

assert.equal(ctx._fixedCostPayday('본인', 2026, 11), 25, '급여 수입 자동이체가 걸리는 날');
assert.equal(ctx._fixedCostPayday('아내', 2026, 11), 21, '자동이체가 없으면 최근 석 달 급여 기록의 날짜');
assert.equal(ctx._fixedCostPayday('아버지', 2026, 11), null);

const included = autoTransferData.filter((a) => a.type === '지출');
const r = ctx._fixedCostByDay(included, [{ idx: 0, name: 'QQQ', owner: '본인' }], 2026, 11);
assert.equal(r.days.length, 30, '11월은 30칸');
assert.equal(r.days[4].bank, 1000000, '5일 통장');
assert.equal(r.days[4].card, 90000, '5일 카드');
assert.equal(r.days[9].bank, 300000, '적립식은 cbDcaScheduledOn 의 날');
assert.equal(r.total, 1490000);
assert.equal(r.card, 90000);
// 본인 25일 전: 대출 100만 + 적립식 30만(카드 할부는 뺀다). 아내 21일 전: 없음(보험은 26일).
assert.equal(r.beforePay, 1300000, '사람마다 자기 월급일 전 · 카드 결제 제외');
assert.deepEqual(r.paydays.map((p) => p.day), [25, 21]);

const out = ctx._fixedCostWhenHtml(included, [], 2026, 11);
assert.match(out, /월급 전 통장에서/);
assert.match(out, /카드값으로 나가는 몫/);
assert.match(out, /월급 본인 25일 · 아내 21일/, '부부 합계는 사람 이름과 함께(날이 다를 때)');
assert.match(out, /class="cf-when-day is-payday"/, '월급일 점선');
ctx.autoTransferData.splice(3, 1); ctx.cfData.length = 0;
assert.match(ctx._fixedCostWhenHtml(included, [], 2026, 11), /가장 많이 빠지는 날 · 5일/, '월급일을 모르면 가장 몰린 날');
assert.match(ctx._fixedCostWhenHtml([], [], 2026, 11), /나갈 고정비가 없습니다/);

const render = grab(script, 'renderFixedCostView');
assert.match(render, /_fixedCostWhenHtml\(included,dcaGroup\.rows,y,m\)/, '표·분포와 같은 included·적립식 목록');
assert.match(html, /<div class="glass-panel cf-fixed-when-panel">[\s\S]*?<div id="cf-fixed-when"><\/div>/, '분포 카드 아래');
assert.ok(html.indexOf('cf-fixed-when-panel') > html.indexOf('cf-fixed-dist-panel'));
assert.match(css, /\.cf-fixed-side>\.cf-fixed-when-panel\{flex:1 1 auto/, '남는 높이를 채우고, 모자라면 막대부터 줄어든다(2026-12-07)');
assert.match(css, /\.cf-when-bars\{[^}]*min-height:64px/, '막대 최소 높이를 낮춰 오른쪽 열에 스크롤바가 생기지 않게');
console.log('fixed cost when tests passed');
