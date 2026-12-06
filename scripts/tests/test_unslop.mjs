// 2026-12-06 'AI 티 나는 화면' 점검(Eddie '진행해줘') — 목표 카드·ⓘ·머리줄 설명이 템플릿 습관으로 되돌아가지 않게 못박는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const cobalt = readSource('cobalt.js');
const finance = fs.readFileSync('finance.js', 'utf8');
const style = fs.readFileSync('style.css', 'utf8');
const ws = fs.readFileSync('workspace-ui.css', 'utf8');

// ── ⓘ 는 용어에만 ──
const termSrc = cobalt.match(/const CB_TIP_TERMS = [^\n]*\nfunction cbTipIconPlain[\s\S]*?\n\}/)[0];
const ctx = vm.createContext({});
vm.runInContext(termSrc + '\nthis.plain = cbTipIconPlain;', ctx);
for (const t of ['투자자산', '오늘 손익', 'S&P 500', '다음 입금', '전일 종가 기준 · 원화']) assert.equal(ctx.plain(t, false), true, `뜻이 뻔한 '${t}' 은 아이콘 없음`);
for (const t of ['샤프 지수', '변동성', '최대 낙폭', '올해 수익률', '기본공제', '과세표준', '배당세']) assert.equal(ctx.plain(t, false), false, `용어 '${t}' 은 ⓘ 유지`);
assert.equal(ctx.plain('-₩11,119', true), true, '표 줄 안 금액 옆은 아이콘 없음');
assert.equal(ctx.plain('공제 적용', true), true, "표 줄 안 '공제 적용' 은 아이콘 없음");
assert.equal(ctx.plain('기본공제', true), false, '카드 줄 안이어도 용어 이름은 ⓘ 유지');
assert.match(style, /:not\(\.tip-plain\)::after\{content:"ⓘ"/, '.tip-plain 은 ⓘ 를 그리지 않는다(말풍선은 그대로)');
assert.match(cobalt, /new MutationObserver\([\s\S]{0,120}cbTipIconSweep|cbTipIconSweep\(\);\s*\n\s*new MutationObserver/, '다시 그린 화면에도 판정을 건다');

// ── 목표 카드 ──
const card = finance.match(/function finGoalCardHtml[\s\S]*?\n\}/)[0];
assert.doesNotMatch(card, /'남은 금액'|'목표 달성'/, "다 모은 목표에 '달성'을 세 번 쓰지 않는다");
assert.match(card, /fin-goal-done/, '다 모은 목표는 한 줄 문장');
assert.match(card, /st\.dca==null\?'':/, "값 없는 사실 줄('해당 없음')은 그리지 않는다");
assert.doesNotMatch(ws, /\.fin-goal-card\{[^}]*border-top:3px/, '목표 카드 윗면 색 띠 없음');
assert.match(ws, /\.fin-goal-card \.fin-goal-chip\{[^}]*background:none/, '판정은 알약 배지가 아니라 색 점 + 글자');
assert.match(ws, /\.fin-goal-card:hover>\.fin-row-actions,\.fin-goal-card:focus-within>\.fin-row-actions\{opacity:1\}/, '수정·삭제는 마우스·포커스 때');
assert.match(ws, /@media\(hover:none\)\{\.fin-goal-card>\.fin-row-actions\{opacity:1\}\}/, '터치 화면은 버튼이 늘 보인다');

// ── 머리줄 설명은 기준만 ──
const pageSrc = cobalt + finance + fs.readFileSync('workspace-pages.js','utf8');
const heads = [...pageSrc.matchAll(/cbSetHead\('([^']*)'/g)].map(m => m[1]).concat([...cobalt.matchAll(/^\s+\w+:\s+'([^']*)',$/gm)].map(m => m[1]));
for (const h of heads) assert.doesNotMatch(h, /니다|봅니다|하세요|보여 줍니다/, `머리줄 설명에 안내 문장 금지: ${h}`);
assert.doesNotMatch(finance, /재무 목표와 진행률을 관리합니다/, '목표 머리줄 상투 문구 없음');

console.log('PASS: AI 티 점검 — ⓘ 는 용어에만·목표 카드 한 번 말하기·머리줄 설명은 기준만');
