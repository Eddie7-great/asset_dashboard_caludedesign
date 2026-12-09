// 알림 쌓기 + 되돌리기(2026-12-09 사용자 결정 — 디자이너 리뷰 인터랙션 시안 '마음에 들어').
// 지우기는 확인창(confirm) 없이 바로 지우고, 오른쪽 아래 알림의 '되돌리기'(또는 Ctrl·Cmd+Z)로 제자리에 되살린다.
// 저장 실패·끝났다는 알림도 같은 자리에 쌓인다.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const script = readSource('script.js'), cobalt = readSource('cobalt.js'), finance = readSource('finance.js'), ws = readSource('workspace-ui.css');
const pick = (src, name) => { const m = src.match(new RegExp(`(?:async )?function ${name}\\([\\s\\S]*?\\n\\}`)); assert.ok(m, name); return m[0]; };
const plain = v => JSON.parse(JSON.stringify(v));

// ── 지우기 7곳: 확인창 없이 바로 지우고 되돌리기 ──
const DELETES = [[script, 'deleteItem'], [finance, 'finGoalDelete'], [script, 'cfXferDelete'], [script, 'deleteCF'], [script, 'deleteAutoTransfer'], [cobalt, 'cbTaxDel'], [cobalt, 'cbGiftDelRecord']];
for (const [src, name] of DELETES) {
  const fn = pick(src, name);
  assert.doesNotMatch(fn, /confirm\(/, `${name} 는 확인창을 띄우지 않는다`);
  assert.match(fn, /toastUndo\(/, `${name} 는 되돌리기 알림을 낸다`);
}
// 선택이 갈리는 확인(덮어쓰기·전량 매도·한꺼번에 바꾸기·연결 풀기)은 확인창 그대로
for (const re of [/송금 기록이 이미 있습니다\. 새 값으로 바꿀까요\?/, /전량 매도입니다\. 이 종목을 보유 목록에서 삭제할까요\?/]) assert.match(script, re);
assert.match(cobalt, /실현손익 기록을 거래내역 기준으로 교체합니다/);

// 자산: 'SCHD 150주를 지웠어요' · '아내 · 키움 · ISA' → 되돌리면 같은 자리
{
  const toasts = [], calls = [];
  const ctx = vm.createContext({
    pfolioData: [{ tkr: 'AAPL', owner: '본인', name: 'Apple', qty: 30, unit: '주', grp: '주식' }, { tkr: 'SCHD', owner: '아내', name: 'SCHD', qty: 150, unit: '주', grp: '주식', broker: '키움', acc: 'ISA' }, { tkr: 'KRW', owner: '본인', name: '원화 예수금', qty: 1000000, grp: '현금' }],
    isMobileLayout: () => false, syncDivHistory: () => calls.push('sync'), changeOwner: () => calls.push('render'), saveAssetsToKV: () => calls.push('save'), currentOwner: '전체',
    toastUndo: (title, sub, undo) => toasts.push({ title, sub, undo }),
  });
  vm.runInContext(pick(script, 'josaEulReul') + pick(script, 'holdingsUndoLabel') + pick(script, 'deleteItem'), ctx);
  ctx.deleteItem('아내', 'SCHD', 1);
  assert.deepEqual(plain(ctx.pfolioData.map(x => x.tkr)), ['AAPL', 'KRW'], '확인 없이 바로 지운다');
  assert.deepEqual(calls, ['sync', 'render', 'save'], '지운 뒤 바로 저장');
  assert.equal(toasts[0].title, 'SCHD 150주를 지웠어요');
  assert.equal(toasts[0].sub, '아내 · 키움 · ISA');
  toasts[0].undo();
  assert.deepEqual(plain(ctx.pfolioData.map(x => x.tkr)), ['AAPL', 'SCHD', 'KRW'], '되돌리면 같은 자리');
  assert.deepEqual(calls.slice(3), ['sync', 'render', 'save'], '되돌린 것도 저장');
  toasts[0].undo();
  assert.equal(ctx.pfolioData.filter(x => x.tkr === 'SCHD').length, 1, '이미 있으면(저장 실패로 되돌아옴) 두 번 넣지 않는다');
  ctx.deleteItem('본인', 'KRW', 2);
  assert.equal(toasts[1].title, '원화 예수금을 지웠어요', '현금은 이름만');
}
// '을/를'
{
  const ctx = vm.createContext({}); vm.runInContext(pick(script, 'josaEulReul'), ctx);
  const cases = { 'SCHD 150주': '를', '금 37.5g': '을', 'BTC 0.5개': '를', '원화 예수금': '을', '달러 예수금 3': '을', 'Apple': '를', 'AAPL': '을', 'QQQM': '을', 'VOO': '를', '삼성전자 10': '을', '현대차 2': '를' };
  for (const [w, j] of Object.entries(cases)) assert.equal(ctx.josaEulReul(w), j, `${w}${j}`);
}
// 목표
{
  const toasts = [], saves = [];
  const ctx = vm.createContext({ goalData: [{ id: 1, name: '비상금' }, { id: 2, name: '집' }], _finGoalEdit: 1, cbRenderPlan: () => {}, finSaveAndRender: () => saves.push(1), toastUndo: (t, s, u) => toasts.push({ t, s, u }) });
  vm.runInContext(pick(finance, 'finGoalFind') + pick(finance, 'finGoalDelete'), ctx);
  ctx.finGoalDelete(1);
  assert.deepEqual(plain(ctx.goalData.map(g => g.name)), ['집']);
  assert.equal(toasts[0].t, "'비상금' 목표를 지웠어요");
  toasts[0].u(); toasts[0].u();
  assert.deepEqual(plain(ctx.goalData.map(g => g.name)), ['비상금', '집'], '되돌리면 첫 자리, 두 번 눌러도 하나');
  assert.equal(saves.length, 2);
}
// 송금 기록(그 달 줄 셋) — 되돌리면 각 줄이 제자리
{
  const toasts = [];
  const rows = [{ d: 'a' }, { d: 'in', xferMonth: '2026-11' }, { d: 'b' }, { d: 'out', xferMonth: '2026-11' }, { d: 'est', xferMonth: '2026-11' }, { d: 'c' }];
  const ctx = vm.createContext({ cfData: rows.slice(), isMobileLayout: () => false, saveCfData() {}, renderCashFlow() {}, saveExtDataToKV: async () => ({ ok: true }), toastUndo: (t, s, u) => toasts.push({ t, s, u }) });
  vm.runInContext(pick(script, 'cfXferDelete'), ctx);
  assert.equal(await ctx.cfXferDelete('2026-11'), true, '부른 곳(기록 창 닫기)은 그대로');
  assert.deepEqual(plain(ctx.cfData.map(r => r.d)), ['a', 'b', 'c']);
  assert.equal(toasts[0].t, '11월 부부 송금 기록을 지웠어요');
  assert.equal(toasts[0].s, '아내 지출 추정 줄도 함께');
  toasts[0].u();
  assert.deepEqual(plain(ctx.cfData.map(r => r.d)), ['a', 'in', 'b', 'out', 'est', 'c']);
  toasts[0].u();
  assert.equal(ctx.cfData.length, 6, '두 번 되돌리지 않는다');
}
// 현금 흐름 내역(증여 기록장 줄) — 기록장 기록·지운 표시까지 되돌린다
{
  const toasts = [], forgot = [];
  const ctx = vm.createContext({
    window: { _giftActual: { records: [{ id: 'g0' }, { id: 'g1', kind: 'child', amt: 1_000_000 }] } }, localStorage: { setItem() {} },
    cfData: [{ date: '2026-11-02', desc: '밥', cat: '식비', amt: 10_000 }, { date: '2026-11-01', type: '지출', cat: '저축/투자', desc: '[증여] 자녀', amt: 1_000_000, giftRecId: 'g1' }],
    isMobileLayout: () => false, rememberCfDeletion() {}, cfDeletionMarks: () => ({ key: 'k' }), forgetCfDeletion: m => forgot.push(m.key), saveCfData() {}, renderCashFlow() {}, saveExtDataToKV: async () => ({ ok: true }),
    toastUndo: (t, s, u) => toasts.push({ t, s, u }),
  });
  vm.runInContext(pick(script, 'deleteCF'), ctx);
  await ctx.deleteCF(1);
  assert.equal(ctx.cfData.length, 1);
  assert.deepEqual(plain(ctx.window._giftActual.records.map(r => r.id)), ['g0'], '기록장 기록도 함께 지운다');
  assert.equal(toasts[0].t, '내역을 지웠어요');
  assert.equal(toasts[0].s, '11/01 · [증여] 자녀 · ₩1,000,000 · 증여 기록장 기록도 함께', '함께 지운 것을 알림에 적는다');
  toasts[0].u();
  assert.deepEqual(plain(ctx.cfData.map(r => r.desc)), ['밥', '[증여] 자녀']);
  assert.deepEqual(plain(ctx.window._giftActual.records.map(r => r.id)), ['g0', 'g1'], '기록장 기록도 제자리');
  assert.deepEqual(forgot, ['k'], '지운 표시(다시 만들지 않게 남긴 키)를 거둔다');
}
// 지운 표시: 그 지우기가 새로 남긴 것만 거둔다
{
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem() {} }, _boundedStoredText: s => s, _normalizeAutoTransfers: a => a });
  const src = script.slice(script.indexOf('let cfDeletedKeys = [];'), script.indexOf('const cfColors = {'));
  vm.runInContext(src.replace('let cfDeletedKeys', 'var cfDeletedKeys') + '\nvar autoTransferData=[{id:7,skipMonths:["2026-09"]}];function saveAutoTransfers(){}', ctx);
  const item = { atId: 7, date: '2026-11-25' };
  const marks = ctx.cfDeletionMarks(item);
  assert.deepEqual(plain(marks), { key: 'auto:7:2026-11', skip: { id: 7, ym: '2026-11' } });
  ctx.rememberCfDeletion(item);
  assert.deepEqual(plain(ctx.autoTransferData[0].skipMonths), ['2026-09', '2026-11']);
  ctx.forgetCfDeletion(marks);
  assert.deepEqual(plain(ctx.cfDeletedKeys), []);
  assert.deepEqual(plain(ctx.autoTransferData[0].skipMonths), ['2026-09'], '예전부터 건너뛰던 달은 그대로');
  ctx.rememberCfDeletion(item);
  assert.deepEqual(plain(ctx.cfDeletionMarks(item)), { key: '', skip: null }, '이미 지운 표시가 있으면 거둘 것도 없다');
}
// 자동이체 설정 — 연결된 [자동] 줄까지 되돌린다
{
  const toasts = [];
  const ctx = vm.createContext({
    autoTransferData: [{ id: 1, desc: '통신비', type: '지출', cat: '주거/통신' }, { id: 2, desc: '적금', type: '지출', cat: '저축/투자' }],
    cfData: [{ isAuto: true, type: '지출', cat: '주거/통신', desc: '[자동] 통신비' }, { desc: '밥' }, { isAuto: true, type: '지출', cat: '주거/통신', desc: '[자동] 통신비' }],
    isMobileLayout: () => false, saveCfData() {}, saveAutoTransfers() {}, saveExtDataToKV() {}, renderCashFlow() {}, toastUndo: (t, s, u) => toasts.push({ t, s, u }),
  });
  vm.runInContext(pick(script, 'deleteAutoTransfer').replace(/^function/, 'function'), ctx);
  ctx.deleteAutoTransfer(1);
  assert.deepEqual(plain(ctx.autoTransferData.map(a => a.id)), [2]);
  assert.deepEqual(plain(ctx.cfData.map(c => c.desc)), ['밥']);
  assert.equal(toasts[0].t, "'통신비' 자동이체를 지웠어요");
  assert.equal(toasts[0].s, '[자동] 내역 2줄도 함께');
  toasts[0].u(); toasts[0].u();
  assert.deepEqual(plain(ctx.autoTransferData.map(a => a.id)), [1, 2]);
  assert.deepEqual(plain(ctx.cfData.map(c => c.desc)), ['[자동] 통신비', '밥', '[자동] 통신비']);
}
// 실현손익 기록·증여 기록
{
  const toasts = [];
  const ctx = vm.createContext({ isMobileLayout: () => false, loadMonthlyPL() {}, saveMonthlyPL() {}, cbRenderTax() {}, _cbTaxEditId: 5, cbKrw: n => '₩' + Number(n).toLocaleString('en-US'),
    monthlyPLData: [{ id: 4, month: '2026-10', amt: 100 }, { id: 5, month: '2026-11', category: 'foreign', amt: -2500 }], toastUndo: (t, s, u) => toasts.push({ t, s, u }) });
  vm.runInContext(pick(cobalt, 'cbTaxDel'), ctx);
  ctx.cbTaxDel(5);
  assert.deepEqual(plain(ctx.monthlyPLData.map(r => r.id)), [4]);
  assert.equal(ctx._cbTaxEditId, null);
  assert.equal(toasts[0].s, '2026-11 · 해외 · ₩-2,500');
  toasts[0].u(); toasts[0].u();
  assert.deepEqual(plain(ctx.monthlyPLData.map(r => r.id)), [4, 5]);
}
{
  const toasts = [], cfg = { records: [{ id: 'a', date: '2026-01-01', amt: 1 }, { id: 'b', date: '2026-02-01', amt: 500000, memo: '생일' }] };
  const ctx = vm.createContext({ isMobileLayout: () => false, cbGiftCfg: () => cfg, cbGiftSyncCashflow() {}, cbGiftSave() {}, cbKrw: n => '₩' + Number(n).toLocaleString('en-US'), toastUndo: (t, s, u) => toasts.push({ t, s, u }) });
  vm.runInContext(pick(cobalt, 'cbGiftDelRecord'), ctx);
  ctx.cbGiftDelRecord('b');
  assert.deepEqual(cfg.records.map(r => r.id), ['a']);
  assert.equal(toasts[0].s, '2026-02-01 · ₩500,000 · 생일');
  toasts[0].u(); toasts[0].u();
  assert.deepEqual(cfg.records.map(r => r.id), ['a', 'b']);
}

// ── 저장 실패: 경고 알림 한 장(key), 원격으로 되돌린 경우엔 열린 '되돌리기'를 닫는다 ──
{
  const shown = [], closed = [];
  const ctx = vm.createContext({ KV_REVERT_MSG: '⚠️ 저장하지 못해 방금 변경을 되돌렸습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.', showToast: (m, o) => shown.push([m, o]), toastCloseAll: k => closed.push(k) });
  vm.runInContext(pick(script, 'saveErrorParts') + pick(script, 'showSaveError'), ctx);
  ctx.showSaveError(ctx.KV_REVERT_MSG);
  assert.deepEqual(closed, ['undo'], '되돌아온 뒤의 되돌리기는 닫는다');
  assert.deepEqual(plain(shown[0]), ['저장하지 못해 방금 변경을 되돌렸습니다', { kind: 'warn', sub: '네트워크 상태를 확인하고 다시 시도해 주세요.', key: 'kv-save' }]);
  ctx.showSaveError();
  assert.equal(shown[1][0], '저장하지 못했어요');
  assert.equal(closed.length, 1, '다른 실패는 되돌리기를 그대로 둔다');
}
assert.doesNotMatch(script, /kv-save-toast/, '예전 빨간 저장 실패 상자(가운데 아래, 색 하드코딩)는 없앴다');

// ── 알림 틀(core/ui-shell.js) ──
const shell = readSource('core/ui-shell.js');
const show = pick(shell, 'showToast');
assert.match(shell, /const TOAST_MS=\{info:4500,warn:8000,undo:6000\};\nconst TOAST_MAX=3;/);
assert.match(show, /el\.querySelector\('b'\)\.textContent=String\(msg==null\?'':msg\);/, '글자는 textContent 로만(종목·메모 이름)');
assert.doesNotMatch(show, /innerHTML=[^;]*(msg|opts\.sub)/, '메시지를 innerHTML 에 넣지 않는다');
assert.match(show, /el\.setAttribute\('role',kind==='warn'\?'alert':'status'\);/);
assert.match(show, /<button type="button" class="toast-x" aria-label="알림 닫기">×<\/button>/, '닫기 버튼은 진짜 button + 이름');
assert.match(show, /addEventListener\('mouseenter',pause\); el\.addEventListener\('mouseleave',resume\);/, '마우스를 올리면 멈춘다');
assert.match(show, /addEventListener\('focusin',pause\)/, '초점이 들어가 있어도 멈춘다');
assert.match(shell, /if\(t&&\(t\.isContentEditable\|\|\/\^\(INPUT\|TEXTAREA\|SELECT\)\$\/\.test\(t\.tagName\|\|''\)\)\) return;/, 'Ctrl+Z 는 입력칸 밖에서만');
assert.doesNotMatch(shell, /onkeydown/);
// 새로고침 버튼(사람이 누른 'all')만 끝을 알린다
assert.match(script, /if\(source==='all'\) _manualRefreshToast\(out\);/);
assert.equal((script.match(/if\(source==='all'\) _manualRefreshToast\(out\);/g) || []).length, 2, '성공·실패 둘 다');
// 끝났다는 알림은 alert 대신 알림으로
assert.match(script, /showToast\(`배당 수입 \$\{added\}건을 자동으로 적었어요`\)/);
assert.doesNotMatch(script, /alert\(`\$\{y\}년 \$\{m\}월부터/);
// bank-import 가 부르던 showToast 가 이제 있다
assert.match(cobalt, /if \(typeof showToast === 'function'\) showToast\(/);

// ── CSS ──
const css = ws.slice(ws.indexOf('/* ===== 알림 쌓기(2026-12-09'));
assert.ok(css.length > 0);
const block = css.slice(0, css.indexOf('@media print{.toast-stack{display:none}}'));
assert.match(block, /\.toast-stack\{position:fixed;right:24px;bottom:24px;z-index:10000;/);
assert.match(block, /\.toast\{[^}]*background:linear-gradient\(var\(--tipbg\),var\(--tipbg\)\),var\(--bg2\);/, '카드 톤 불투명 바탕');
const rules = block.replace(/\/\*[\s\S]*?\*\//g, '');   // 주석(설명 글)은 빼고 규칙만
assert.doesNotMatch(rules, /backdrop-filter|--up\b|--dn\b|#[0-9a-f]{3,6}\b/i, '흐림·손익 색·하드코딩 색 없음');
assert.match(block, /\.toast\.is-warn \.toast-dot\{background:var\(--warn\)\}/);
assert.match(block, /transition:opacity var\(--dur\) var\(--ease-out\),transform var\(--dur\) var\(--ease-out\)/, '움직임은 토큰');
assert.match(block, /@media\(prefers-reduced-motion:reduce\)\{\.toast,\.toast\.is-new,\.toast\.is-out\{transition:none!important;transform:none!important\}\.toast-bar\{display:none\}\}/);
assert.match(block, /@media\(max-width:768px\)\{\.toast-stack\{left:12px;right:12px;width:auto;max-width:none;bottom:calc\(88px \+ env\(safe-area-inset-bottom\)\)\}\}/, '휴대폰은 아래 탭 위');
console.log('PASS: 알림 쌓기 + 되돌리기(지우기 7곳·저장 실패·알림 틀·CSS)');
