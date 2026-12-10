// 적립식 '앞으로 10일 매수 일정' — 판정은 기존 cbDcaScheduledOn 을 그대로 쓰고 날짜별로 묶기만 한다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const cobalt = readSource('cobalt.js');
const read = (f) => readSource(f);
const pick = (name) => cobalt.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0];
const ctx = vm.createContext({});
vm.runInContext([
  pick('cbDcaDateAt'), pick('cbDcaDateKey'), pick('cbDcaBizDays'), pick('cbDcaUpcoming'),
  fs.readFileSync(new URL('../../finance.js', import.meta.url), 'utf8').match(/function finLocalDateKey\([\s\S]*?\n\}/)[0],
  // 판정·금액은 테스트용 대역 — 이 함수가 새 판정을 만들지 않는다는 것을 확인한다
  "function cbDcaScheduledOn(i,d){ return i.dca && i.days.includes(d.getDate()); }",
  "function cbDcaPerOrderKRW(i){ return i.amt; }",
].join('\n'), ctx);

const list = [
  { i: { dca: true, days: [3, 25], amt: 500000 } },
  { i: { dca: true, days: [3], amt: 200000 } },
  { i: { dca: false, days: [3], amt: 999 } }, // 꺼진 규칙은 판정 함수가 거른다
];
const up = JSON.parse(JSON.stringify(ctx.cbDcaUpcoming(list, '2026-11-01', 30).map((d) => ({ key: d.key, n: d.items.length, amount: d.amount }))));
assert.deepEqual(up, [
  { key: '2026-11-03', n: 2, amount: 700000 },
  { key: '2026-11-25', n: 1, amount: 500000 },
]);
assert.equal(ctx.cbDcaUpcoming(list, '2026-11-01', 2).length, 0, '기간 밖 날짜는 넣지 않는다');
// 렌더: 활성 규칙이 있을 때만 카드, 예정이 없으면 빈 안내
assert.match(cobalt, /const DCA_UP_DAYS=10;/, '적립식 화면은 10영업일(2026-12-10 소연)');
assert.match(cobalt, /const up=cbDcaUpcoming\(active,undefined,DCA_UP_DAYS,true\);\n\s*if\(!active\.length\) return '';/);
assert.match(cobalt, /\$\{DCA_UP_DAYS\}영업일 안에 예정된 매수가 없습니다\./);
// 기본 범위는 10일이다 — 3일 규칙은 잡히고 25일 규칙은 범위 밖
assert.equal(ctx.cbDcaUpcoming(list, '2026-11-01').map((d) => d.key).join(), '2026-11-03', '기본 10일');
assert.match(cobalt, /aria-label="앞으로 \$\{DCA_UP_DAYS\}영업일 매수 일정"/);
// 영업일만(2026-12-07 Eddie) — 11/1(일)부터 10영업일은 11/2(월)~11/13(금), 토·일 칸 없음
const biz = ctx.cbDcaBizDays('2026-11-01').map((d) => ctx.finLocalDateKey(d));
assert.equal(biz.length, 10);
assert.equal(biz[0], '2026-11-02'); assert.equal(biz[9], '2026-11-13');
assert.ok(ctx.cbDcaBizDays('2026-11-01').every((d) => d.getDay() !== 0 && d.getDay() !== 6), '토·일은 빠진다');
// 영업일 모드: 11/14(토)에 걸린 규칙은 나오지 않는다
const sat = [{ i: { dca: true, days: [14], amt: 1 } }];
assert.equal(ctx.cbDcaUpcoming(sat, '2026-11-01', 10, true).length, 0, '영업일 카드에는 토요일이 없다');
assert.equal(ctx.cbDcaUpcoming(sat, '2026-11-01', 14).length, 1, '홈 달력 14일은 그대로 토요일도 센다');
assert.match(read('workspace-ui.css'), /\.cb-dca-upcoming-list\{display:grid;grid-template-columns:repeat\(10,minmax\(0,1fr\)\)/, "10영업일을 카드 10장 한 줄로(2026-12-10 소연)");
assert.match(cobalt, /class="\$\{cls\}" aria-label="\$\{d\.getMonth\(\)\+1\}월 \$\{d\.getDate\(\)\}일 예정 없음"/, '빈 날도 칸으로 그린다');
assert.doesNotMatch(read('workspace-ui.css'), /\.cb-dca-upcoming-list\{[^}]*overflow-x/, '옆으로 미는 스크롤바를 만들지 않는다');
// 카드 압축(2026-12-10 소연) — 자산군 줄만 보이고, 종목·회당 금액은 마우스를 올리면 설명 상자로. 합계는 오른쪽 아래.
{
  const c2 = vm.createContext({ CB_CLS: { us: { label: '미국 주식', color: '#1' }, kr: { label: '한국 주식', color: '#2' }, jp: { label: '일본 주식', color: '#3' }, crypto: { label: '가상화폐', color: '#4' } },
    cbCls: i => i.grp === '가상화폐' ? 'crypto' : i.cur === 'USD' ? 'us' : i.cur === 'JPY' ? 'jp' : 'kr',
    cbEsc: v => String(v ?? ''), cbStrip: v => String(v || ''), cbDisp: v => '₩' + v, cbDcaPerOrderKRW: i => i.amt })
  vm.runInContext(cobalt.match(/const DCA_UP_CLS_ORDER=[^\n]*/)[0] + '\n' + pick('cbDcaUpcomingItemsHtml'), c2)
  const h = c2.cbDcaUpcomingItemsHtml([
    { i: { cur: 'KRW', grp: '주식', owner: '본인', amt: 300 }, r: { title: '삼성전자' } },
    { i: { cur: 'USD', grp: '주식', owner: '본인', amt: 20, tkr: 'NVDA' }, r: { title: 'NVIDIA' } },
    { i: { cur: 'USD', grp: '주식', owner: '아내', amt: 30, tkr: 'SCHD' }, r: { title: 'SCHD' } },
    { i: { cur: 'KRW', grp: '가상화폐', owner: '본인', amt: 10 }, r: { title: '비트코인' } },
  ])
  const cats = h.match(/<span class="cb-dca-upcoming-cats">[\s\S]*?<\/span><span class="cb-dca-upcoming-tip"/)[0]
  assert.deepEqual([...cats.matchAll(/<\/i>([^<]+)<b>(\d+)<\/b>/g)].map(m => m[1] + m[2]), ['미국 주식2', '한국 주식1', '가상화폐1'], '자산군 줄만(미국 → 일본 → 한국 → 가상화폐 순)')
  assert.doesNotMatch(cats, /NVIDIA|삼성전자/, '카드 겉에는 종목 이름이 없다')
  assert.match(h, /<span class="cb-dca-upcoming-tip" role="tooltip"><span class="cb-dca-upcoming-tip-h">미국 주식<\/span><span class="cb-dca-upcoming-tip-row"><span>NVIDIA<small>본인<\/small><\/span><em>₩20<\/em>/, '설명 상자 = 자산군별 종목·회당 금액')
  assert.match(read('workspace-ui.css'), /\.cb-dca-upcoming-list li\.is-hit:hover \.cb-dca-upcoming-tip,\.cb-dca-upcoming-list li\.is-hit:focus-visible \.cb-dca-upcoming-tip\{display:flex/, '마우스·키보드 초점에서 연다')
  assert.match(read('workspace-ui.css'), /\.cb-dca-upcoming-list em\{margin-top:auto;align-self:flex-end/, '매수 합계는 카드 오른쪽 아래')
}
console.log('ok - dca upcoming');
