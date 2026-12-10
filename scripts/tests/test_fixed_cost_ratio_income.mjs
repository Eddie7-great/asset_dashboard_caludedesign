// 수입 대비 고정비율의 수입 — 지난달(다 끝난 달) 수입 합계(2026-12-10 소연: 이번 달 기준이면 월급날 전에 월급이 빠졌다).
// 지난달 기록이 없을 때만 이번 달 수입. 합계는 cfMonthTotals 한 곳(소유주 탭 범위·송금 제외·예정 자동이체 포함).
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const script = readSource('script.js'), html = readSource('index.html');
function grab(src, name) {
  const at = src.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `${name} 없음`);
  let i = src.indexOf('{', src.indexOf(')', at)), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}
const ctx = vm.createContext({});
vm.runInContext(grab(script, '_fixedCostIncomeBase'), ctx);
// 11월: 월급 4,200,000 + 배당 150,000 / 12월(10일 현재): 배당 150,000 만 적힘
const totals = { '2026-11': 4350000, '2026-12': 150000, '2025-12': 0, '2026-01': 0 };
ctx.cfMonthTotals = (y, m) => ({ tIn: totals[`${y}-${String(m).padStart(2, '0')}`] || 0 });
assert.deepEqual({ ...ctx._fixedCostIncomeBase(2026, 12) }, { income: 4350000, label: '지난달(11월) 수입' }, '월급이 든 지난달 수입으로 나눈다');
totals['2026-12'] = 300000;
assert.deepEqual({ ...ctx._fixedCostIncomeBase(2027, 1) }, { income: 300000, label: '지난달(12월) 수입' }, '1월이면 작년 12월');
assert.deepEqual({ ...ctx._fixedCostIncomeBase(2026, 2) }, { income: 0, label: '이번 달 수입' }, '둘 다 없으면 0 → 비율 —');
totals['2026-02'] = 500000;
assert.deepEqual({ ...ctx._fixedCostIncomeBase(2026, 2) }, { income: 500000, label: '이번 달 수입' }, '지난달 기록이 없을 때만 이번 달');

const render = grab(script, 'renderFixedCostView');
assert.match(render, /const incomeBase=_fixedCostIncomeBase\(y,m\), income=incomeBase\.income;/, '비율은 이 수입을 쓴다');
assert.match(render, /`\$\{incomeBase\.label\} ₩/, '카드 아래에 어느 달 수입인지 적는다');
assert.doesNotMatch(script, /_fixedCostIncomeForMonth/, '이번 달만 더하던 옛 함수는 없앴다');
assert.match(html, /id="cf-fixed-ratio-note" class="cf-fixed-summary-note">지난달 수입 기준</);
console.log('test_fixed_cost_ratio_income ok');
