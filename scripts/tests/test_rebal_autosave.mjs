// 리밸런싱 목표 비중 자동 저장(2026-12-08 소연 '목표 저장 누르지 않아도 자동저장') — 버튼 없이 칸을 고치면 저장한다.
// 빈 칸·범위 밖·합계 ≠ 100% 는 저장하지 않고, 친 글자는 메모리(_finTargetDraft)에 남겨 다시 그려도 지우지 않는다.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const finance = readSource('finance.js'), cobalt = readSource('cobalt.js'), style = readSource('style.css'), ws = readSource('workspace-ui.css');
function grab(src, name) {
  const at = src.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(at >= 0, `${name} 없음`);
  let i = src.indexOf('{', src.indexOf(')', at)), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) break; }
  return src.slice(at, i + 1);
}

// ── 화면: 저장 버튼 대신 상태 글자, 칸은 글자 칸(다시 그린 뒤 커서 자리를 돌려놓으려고) ──
assert.doesNotMatch(finance, /finSaveTarget|>목표 저장<\/button>/, "'목표 저장' 버튼은 없앴다");
assert.match(finance, /<input id="fin-target-\$\{x\.key\}" type="text" inputmode="decimal" data-no-comma="1" value="\$\{cbEsc\(finTargetDraftVal\(x\.key,x\.targetPct\)\)\}" oninput="finTargetInput\(\)" onchange="finTargetFlush\(\)"\$\{ro\}>/);
assert.match(finance, /<input id="fin-target-threshold" type="text" inputmode="decimal" data-no-comma="1" value="\$\{cbEsc\(finTargetDraftVal\('threshold',ta\.threshold\)\)\}" oninput="finTargetInput\(\)" onchange="finTargetFlush\(\)"\$\{ro\}><em>%p<\/em><\/label><span class="fin-target-status" id="fin-target-status" role="status" aria-live="polite">\$\{finTargetStatusHtml\(\)\}<\/span><\/div><div class="fin-rebal-comparison">/);
assert.match(ws, /\.fin-target-status\{[^}]*color:var\(--dim\)/);
assert.match(style, /\.fin-row-actions,\.fin-target-status,\.cb-tax-import\{display:none!important\}/, '휴대폰은 읽기 전용 — 상태 글자도 숨긴다');
assert.match(cobalt, /else if\(_cobaltActive==='rebal2'&&[^\n]*closest\('\.fin-target-inputs'\)\)\{\}/, '입력 중에는 시세 갱신이 다시 그리지 않는다');

// ── 동작 ──
const els = {};
const keys = ['crypto', 'us', 'kr', 'jp', 'gold', 'cash'];
const ctx = vm.createContext({
  console, Number, Math, Object, String,
  FIN_DEFAULT_TARGET: { crypto: 5, us: 35, kr: 25, jp: 5, gold: 10, cash: 20 },
  window: { _targetAlloc: { groups: { crypto: 5, us: 35, kr: 25, jp: 5, gold: 10, cash: 20 }, threshold: 5 } },
  document: { getElementById: id => els[id] || null, activeElement: null },
  saves: [], renders: 0, timers: [],
  setTimeout: (fn) => { ctx.timers.push(fn); return ctx.timers.length; }, clearTimeout: () => {},
  cbRenderPlan: () => { ctx.renders++; },
});
ctx.saveExtDataToKV = async () => { ctx.saves.push(JSON.parse(JSON.stringify(ctx.window._targetAlloc))); return { ok: true }; };
vm.runInContext(finance.match(/const FIN_TARGET_SAVE_MS=\d+;\nlet [^\n]*\n/)[0].replace(/^const /, 'var ').replace(/\nlet /, '\nvar '), ctx);
vm.runInContext('var _finTargetDraft=null;', ctx);
for (const n of ['finTargetDraftVal', 'finTargetKeepDraft', 'finTargetRead', 'finTargetSame', 'finTargetStatusHtml', 'finTargetPaintStatus', 'finTargetMsgSoon', 'finTargetInput', 'finTargetFlush', 'finTargetAutoSave']) vm.runInContext(grab(finance, n), ctx);
const set = v => { keys.forEach((k, i) => { els['fin-target-' + k] = { value: String(v[i]) }; }); els['fin-target-threshold'] = { value: String(v[6] ?? 5) }; els['fin-target-status'] = { innerHTML: '' }; };
const tick = () => new Promise(r => setImmediate(r));

// 합계 95% — 저장하지 않고, 친 글자는 남기고, 상태에 합계를 적는다
set([5, 30, 25, 5, 10, 20]);
ctx.finTargetInput();
assert.equal(ctx.timers.length, 0, '합계가 100%가 아니면 저장을 걸지 않는다');
assert.equal(ctx.finTargetStatusHtml(), '합계 95% · 100%일 때 저장');
assert.equal(ctx.finTargetDraftVal('us', 35), '30', '다시 그려도 친 값을 쓴다');
// 빈 칸은 범위 검사로 막는다(지우는 중에 0 으로 저장하지 않는다)
set([5, '', 25, 5, 10, 20]); ctx.finTargetInput();
assert.equal(ctx.timers.length, 0); assert.match(ctx.finTargetStatusHtml(), /빈 칸/);
set([5, 35, 25, 5, 10, 20, 0]); ctx.finTargetInput();
assert.equal(ctx.timers.length, 0, '허용 편차 1~20 밖은 저장하지 않는다');
// 저장값과 같아지면 초안을 버린다
set([5, 35, 25, 5, 10, 20, 5]); ctx.finTargetInput();
assert.equal(ctx.timers.length, 0); assert.equal(ctx._finTargetDraft, null); assert.equal(ctx.finTargetStatusHtml(), '자동 저장');

// 100% 가 되면 잠깐 뒤 저장 → 다시 그림
set([10, 30, 25, 5, 10, 20, 6]); ctx.finTargetInput();
assert.equal(ctx.timers.length, 1, '맞춰지는 순간 저장을 건다');
await ctx.timers.shift()(); await tick();
assert.deepEqual(ctx.saves.at(-1), { groups: { crypto: 10, us: 30, kr: 25, jp: 5, gold: 10, cash: 20 }, threshold: 6 });
assert.equal(ctx.renders, 1); assert.equal(ctx._finTargetDraft, null); assert.equal(ctx.finTargetStatusHtml(), '저장됨');

// 칸을 떠나면 기다리지 않고 바로
set([10, 30, 20, 10, 10, 20, 6]); ctx.finTargetInput(); ctx.timers.length = 0;
await ctx.finTargetFlush(); await tick();
assert.equal(ctx.saves.at(-1).groups.jp, 10);

// 저장 실패(되돌림)면 '저장 안 됨'
ctx.saveExtDataToKV = async () => ({ ok: false });
ctx.timers.length = 0; set([0, 40, 20, 10, 10, 20, 6]); ctx.finTargetInput(); await ctx.timers.pop()(); await tick();
assert.match(ctx.finTargetStatusHtml(), /저장 안 됨/);

console.log('ok - rebal autosave');
