// 2026-12-07 웹 점검표(Vercel Web Interface Guidelines · Make Interfaces Feel Better) 점검으로 고친 것이 되돌아가지 않게.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readSource } from './_source.mjs'

const style = fs.readFileSync('style.css', 'utf8');
const ws = fs.readFileSync('workspace-ui.css', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const family = fs.readFileSync('pages/family.js', 'utf8');
const allJs = readSource('script.js') + readSource('cobalt.js') + html;

// 숫자는 어디서나 같은 폭 — 시세가 바뀔 때 금액 글자가 흔들리지 않고 세로 자릿수가 맞는다
assert.match(ws, /\nbody\{font-variant-numeric:tabular-nums\}/, '앱 전체 숫자 tabular-nums');

// 작은 누름 글자는 보이는 크기 그대로, 누르는 범위만 위아래로 넓힌다(24px 이상)
for (const sel of ['.cb-sort-btn', '.table-sort-btn', '.pro-link', '.cb-home-link', '.btn-action', '.editable-val-button']) {
  assert.ok(new RegExp(`\\${sel}::before[^{]*\\{content:'';position:absolute;inset:-4px 0\\}|\\${sel}::before,[^{]*\\{content:'';position:absolute;inset:-4px 0\\}`).test(ws), `${sel} 누름 범위 확장`);
}

// 세그먼트(바깥 --r-md, 안쪽 여백 3px) 안 선택 버튼은 한 단계 작은 모서리 — .pro-seg·.trade-side 와 같은 짝
assert.match(style, /\.owner-btn \{\n\s*padding: 5px 13px;\n\s*border-radius:var\(--r-sm\)/, '소유주 버튼 안쪽 모서리 --r-sm');
assert.match(style, /\.side-seg-btn\{[^}]*border-radius:var\(--r-sm\)/, '사이드바 테마 버튼 안쪽 모서리 --r-sm');
assert.match(ws, /#owner-tabs-container \.owner-btn,#cb-head-widgets \.owner-tabs \.owner-btn\{[^}]*border-radius:var\(--r-sm\)/, '머리줄 소유주 버튼도 --r-sm');

// 이름표 없는 입력칸 없음
assert.match(html, /<select id="gold-unit-select" aria-label="금 시세 단위"/, '금 단위 선택 이름표');
assert.match(family, /<label class="cb-fam-search">[\s\S]{0,80}<input type="search" aria-label="보유 종목 검색"/, '구성원별 검색 칸 이름표');
assert.doesNotMatch(family, /border-radius:9px|outline:none/, '구성원별 검색 칸 인라인 모서리·포커스 없앰 금지');

// 로딩 글자는 말줄임표 문자(…) 하나 — 마침표 셋 금지
assert.doesNotMatch(allJs, /중\.\.\./, "'~ 중...' 대신 '~ 중…'");

// 창·서랍 안 스크롤이 뒤 화면으로 번지지 않게
assert.match(style, /\.cf-modal-content\{[^}]*overscroll-behavior:contain/, '현금 흐름 창');
assert.match(ws, /#add-modal \.modal-content\{[^}]*overscroll-behavior:contain/, '종목 추가 창');
console.log('test_web_guidelines OK');
