// 2026-12-06 'AI 티 나는 화면' 점검(Eddie '진행해줘') — 목표 한 줄·ⓘ·머리줄 설명이 템플릿 습관으로 되돌아가지 않게 못박는다.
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

// ── 목표 한 줄(2026-12-08 사용자 결정 A안 — 예전 목표 카드 자리, 카드 때의 '한 번만 말한다'를 그대로) ──
const card = finance.match(/function finGoalRowHtml[\s\S]*?\n\}/)[0];
assert.doesNotMatch(card, /'남은 금액'|'목표 달성'/, "다 모은 목표에 '달성'을 세 번 쓰지 않는다");
assert.match(card, /st\.key==='done'\?'다 모았어요'/, '다 모은 목표는 매달 필요 칸에 한 마디');
assert.match(card, /st\.key==='done'\?`<i>\$\{cbDisp\(r\.target\)\}<\/i>`/, '다 모은 목표는 금액을 한 번만(모은 돈 = 목표 금액)');
assert.match(card, /dateSays\?'':` · \$\{cbEsc\(st\.label\)\}`/, '기한 미정·기한 경과는 기한 칸이 말하므로 판정 글자를 이름 아래에 다시 쓰지 않는다');
assert.match(card, /st\.dca!=null\?`지금 \$\{cbDisp\(st\.dca\)\}`:''/, "값 없는 사실('지금 적립' 없음)은 그리지 않는다");
assert.doesNotMatch(finance, /function finGoalCardHtml|function finGoalChip|function finGoalCardPlace/, '카드·판정 배지·카드 자리 계산은 없앴다');
assert.doesNotMatch(ws, /\.fin-goal-card|\.fin-goal-chip|\.fin-goal-track|\.fin-goal-ti\b/, '목표 카드 CSS 는 남기지 않는다');
assert.match(ws, /\.fin-goal-row-amt>i\{font-style:normal;white-space:nowrap\}/, '금액은 통째로 줄바꿈');
assert.doesNotMatch(ws, /\.trd-hero\{[^}]*border-left/, '판정 카드 왼쪽 색 띠 설정 없음(유리 테두리에 덮여 두꺼운 흰 선만 남았다)');
assert.match(ws, /\.fin-goal-dot\{[^}]*border-radius:50%;background:var\(--c\)\}/, '판정은 알약 배지가 아니라 색 점 + 글자');
assert.match(ws, /\.fin-goal-row:hover>\.fin-row-actions,\.fin-goal-row:focus-within>\.fin-row-actions\{opacity:1\}/, '수정·삭제는 마우스·포커스 때');
assert.match(ws, /@media\(hover:none\)\{\.fin-goal-row>\.fin-row-actions\{opacity:1\}\}/, '터치 화면은 버튼이 늘 보인다');

// ── 머리줄 설명은 기준만 ──
const pageSrc = cobalt + finance + fs.readFileSync('workspace-pages.js','utf8');
const heads = [...pageSrc.matchAll(/cbSetHead\('([^']*)'/g)].map(m => m[1]).concat([...cobalt.matchAll(/^\s+\w+:\s+'([^']*)',$/gm)].map(m => m[1]));
for (const h of heads) assert.doesNotMatch(h, /니다|봅니다|하세요|보여 줍니다/, `머리줄 설명에 안내 문장 금지: ${h}`);
assert.doesNotMatch(finance, /재무 목표와 진행률을 관리합니다/, '목표 머리줄 상투 문구 없음');

// ── 세금 요약: 기록 없는 계좌는 카드 대신 이름 단추 한 줄(2026-12-08 사용자 결정 시안 B) ──
const tax = fs.readFileSync('pages/tax.js', 'utf8');
assert.match(tax, /\{quiet:isaNet===0, card:\{/, 'ISA 순소득 0 이면 아래 단추 줄로');
assert.match(tax, /\{quiet:penNet===0, card:\{/, '연금저축 순이익 0 이면 아래 단추 줄로');
assert.match(tax, /\{quiet:false, card:\{tone:'var\(--dn\)', title:`\$\{year\}년 세액 참고 합계`/, '합계 카드는 늘 위에');
assert.match(tax, /cb-tax-summary-grid is-n\$\{taxLive\.length\}">\$\{taxLive\.map\(c=>cbTaxCardHtml\(c\.card\)\)/, '열 수는 카드 수에 맞춘다');
assert.match(tax, /\$\{cbTaxQuietHtml\(taxQuiet\.map\(c=>c\.card\)\)\}/, '기록 없는 계좌는 같은 카드 값으로 단추 줄');
assert.doesNotMatch(tax, /<details class="cb-tax-quiet">/, '펴면 카드가 나오던 접힌 줄은 없앴다');
{
  const tctx = vm.createContext({ cbEsc: v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;') });
  for (const name of ['cbTaxPlainText', 'cbTaxQuietTip', 'cbTaxQuietHtml']) vm.runInContext(tax.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))[0], tctx);
  const fgn = { tone: 'var(--us)', title: '일반 · 해외주식', sub: '양도소득세', rows: [
    ['실현손익', '₩0', 'color:var(--lab)'],
    ['<span data-tip="일반적인 해외주식 양도차익에서 소유주별 연 ₩2,500,000 공제 — 인별 > 표시">기본공제</span>', '−₩2,500,000'],
    ['<span data-tip="소유주별 실현손익에서 각자의 기본공제를 뺀 과세표준 합계">과세표준</span>', '₩0'],
    ['<span data-tip="양도소득세 20% + 지방소득세 2%">세율</span>', '22%'],
  ] };
  assert.equal(tctx.cbTaxQuietTip(fgn), '양도소득세 · 올해 실현 기록 없음\n기본공제 −₩2,500,000\n세율 22%', "말풍선은 규칙값만 — ₩0 줄(실현손익·과세표준)은 '기록 없음'과 같은 말이라 뺀다");
  const ded = { tone: 'var(--warn)', title: '해외 기본공제', sub: '사용률 · 손실 상계 여력', rows: [['남은 공제', '₩5,000,000'], ['평가손실', '₩0'], ['줄일 세금', '—']], note: '남은 공제 중 자녀1 몫 ₩2,500,000 — 실현하면 부양가족 공제에 영향' };
  assert.equal(tctx.cbTaxQuietTip(ded), '사용률 · 손실 상계 여력 · 올해 실현 기록 없음\n남은 공제 ₩5,000,000\n남은 공제 중 자녀1 몫 ₩2,500,000 — 실현하면 부양가족 공제에 영향', "'—' 줄은 빼고 각주는 끝에 그대로");
  const html = tctx.cbTaxQuietHtml([fgn, ded]);
  assert.equal((html.match(/class="cb-tax-quiet-chip cb-tip-block" tabindex="0"/g) || []).length, 2, '계좌마다 이름 단추 하나(키보드로도 말풍선) — ⓘ 없이');
  assert.doesNotMatch(html, /<button|role="button"/, '누르는 단추가 아니다 — 터치 탭이 말풍선을 연다');
  assert.match(html, /data-tip="양도소득세 · 올해 실현 기록 없음\n기본공제 −₩2,500,000\n세율 22%"/, '말풍선 글은 줄마다(공통 말풍선이 줄바꿈을 지킨다)');
  assert.match(html, /style="--card-tone:var\(--warn\)"/, '단추 색 점은 카드와 같은 색');
  assert.match(html, /마우스를 올리면 세율·공제[\s\S]*누르면 세율·공제/, '안내 글은 마우스·터치 두 벌(CSS 가 하나만 보인다)');
  assert.equal(tctx.cbTaxQuietHtml([]), '', '기록 없는 계좌가 없으면 줄을 그리지 않는다');
}
assert.match(ws, /\.cb-tax-quiet-hint\.is-touch\{display:none\}\n@media\(hover:none\)\{\.cb-tax-quiet-hint\.is-hover\{display:none\}\.cb-tax-quiet-hint\.is-touch\{display:inline\}\}/, '터치 화면은 누르면 안내');

// ── 증여 그래프: 한 색 + 한도 넘는 구간만 경고색 ──
const gift = fs.readFileSync('pages/gift.js', 'utf8');
assert.doesNotMatch(gift, /CB_GIFT_SEG_COLORS|#5b9bff|#4ecdc4|#c084fc/, '구간마다 다른 색(무지개) 없음');
assert.match(gift, /color:\(g\.limit>0&&pv>=g\.limit\)\?'var\(--warn\)':'var\(--acc2\)'/, '공제 한도 이상 구간만 경고색 — 보통 구간은 --acc2(다크의 --acc 는 --warn 과 같은 호박색, 2026-12-12)');
assert.doesNotMatch(gift, /<rect[^>]*fill="\$\{/, 'CSS 변수 색은 fill 속성이 아니라 style 로');

// ── 리밸런싱 '과다·부족'은 판단 칸 배지 한 곳(매크로 비중 제안, 2026-12-10) ──
const tilt = fs.readFileSync('pages/macro-tilt.js', 'utf8');
assert.doesNotMatch(ws, /\.mtl-tr\.is-flag\{[^}]*background/, '점검 필요 줄 색칠 없음');
assert.match(tilt, /<em class="mtl-j \$\{j\[1\]\}">\$\{j\[0\]\}<\/em>/, '배지는 판단 칸 한 곳');

console.log('PASS: AI 티 점검 — ⓘ 는 용어에만·목표 한 줄 한 번 말하기·머리줄 설명은 기준만·세금 기록 없는 계좌 단추·증여 한 색·범위 밖 한 번');
