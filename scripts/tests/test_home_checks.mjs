// 홈 '확인 필요' 줄: 이미 계산된 경고를 개수로만 모으고, 없으면 그리지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const cobalt = readSource('cobalt.js');
const src = cobalt.match(/let _cdashChecks=\[\];\nfunction cbDashChecks[\s\S]*?\nfunction cbDashCheckGo\(n\)\{[^\n]*\}/)[0];

function run({ rows = [], flagged = 0, pending = 0, status = [] }) {
  const visits = [];
  const ctx = vm.createContext({
    cbRowPriceStale: (r) => !!r.stale,
    mtlAnalysis: (ownerF) => ({ ownerF, flagged: Array.from({ length: flagged }, () => ({})) }),
    finMonthlyFixedCost: () => ({ pendingCount: pending }),
    finDataStatusRows: () => status,
    switchView: (v) => visits.push(v),
    switchCashFlowSection: (s) => visits.push('cf:' + s),
  });
  vm.runInContext(src + '\nlist = cbDashChecks(null, rows); for (let i = 0; i < list.length; i++) cbDashCheckGo(i);', Object.assign(ctx, { rows }));
  return { list: JSON.parse(JSON.stringify(ctx.list.map((c) => ({ label: c.label })))), visits };
}

// 아무 경고도 없으면 빈 목록 — 홈은 줄 자체를 그리지 않는다
assert.deepEqual(run({}).list.length, 0);

const r = run({
  rows: [
    { i: { grp: '주식' }, stale: true },
    { i: { grp: '현금' }, stale: true }, // 현금은 시세가 없으므로 세지 않는다
    { i: { grp: '주식' }, stale: false },
  ],
  flagged: 2,
  pending: 2,
  status: [{ key: 'prices', state: 'warn' }, { key: 'ext', state: 'warn' }, { key: 'assets', state: 'pending' }],
});
assert.deepEqual(r.list.map((c) => c.label), [
  '시세 미조회 1종목',
  '비중 점검 2개 자산군', // 매크로 비중 제안의 '과다·부족'(현재와 제안이 2%p 넘게 다름) 수 — mtlAnalysis 값 그대로
  '미분류 자동이체 2건',
  '데이터 확인 1건', // 시세 행은 위에서 이미 셌으므로 빼고, '확인 전(pending)'은 경고가 아니다
]);
assert.deepEqual(r.visits, ['holdings', 'rebal2', 'cashflow', 'cf:fixed', 'data2'], '각 항목은 해당 화면으로 이동');

// 제안이 없거나(기준 비중·매크로 자료 없음) 모두 '유지'면 세지 않는다
assert.equal(run({ flagged: 0 }).list.length, 0);

// 렌더(2026-12-06 프로 틀): 경고가 있을 때만 오른쪽 '확인할 것' 카드(개수 칩)를 그리고, 라벨은 이스케이프한다
assert.match(cobalt, /\(checks\.length\?`<section class="cb-panel cb-home-card cb-home-checks" data-k="checks" role="status">[\s\S]*cbEsc\(c\.label\)[\s\S]*onclick="cbDashCheckGo\(\$\{n\}\)"[\s\S]*`:''\)/);
// 지표 줄의 배당·리스크·올해 수익률 칸은 해당 화면으로 가는 진짜 button(cbProKpi) — 예전 숫자와 같은 값
assert.match(cobalt, /const tag=k\.go\?'button':'div';/, '이동 칸은 진짜 button');
assert.match(cobalt, /\{key:'div',label:'12개월 배당'[^\n]*value:divPending\?'확인 중…':cbDisp\(divAnnual\)[^\n]*go:"switchView\('divm'\)"/, '배당 칸은 배당 화면으로');
assert.match(cobalt, /\{key:'risk',label:'리스크 점수'[^\n]*value:String\(risk\.score\)[^\n]*go:"switchView\('risk2'\)"/, '리스크 칸은 리스크 화면으로');
// 평가손익 % 분모는 보유 목록과 같다 — 현금·취득가 미상을 뺀 매입금액
assert.match(cobalt, /const costReal = rows\.reduce\(\(s,r\)=>s\+\(r\.i\.grp==='현금'\|\|r\.i\.costUnknown\?0:r\.cost\),0\), costTot = costReal \|\| 1;[\s\S]*cbPct\(gainAbs\/costTot\)/);

console.log('ok - home checks');
