// 마우스를 올릴 때 사이드바·배경에 큰 사각 판이 드러나던 문제(2026-12-08 Eddie) 재발 방지.
// 생겼다 사라지는 설명 상자에 뒤 흐림(backdrop-filter)을 걸면 크롬이 다른 유리판의 흐림을 다시 그려 판처럼 보인다.
// 화면 전체를 덮는 입자(body::after)에 mix-blend-mode 를 걸어도 같은 일이 생긴다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const css = readFileSync(resolve(root, 'workspace-ui.css'), 'utf8') + readFileSync(resolve(root, 'style.css'), 'utf8');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2]]);
for (const cls of ['.cb-chart-tip', '.pro-xh-tip', '.cb-trend-tip', '.cf-sk-tip', '.chs-tip', '.table-float-tip', '.cb-dividend-tip']) {
  for (const [sel, body] of rules) {
    if (sel.split(',').some(s => s.trim() === cls)) assert.ok(!/backdrop-filter/.test(body), `${cls} 에 backdrop-filter 금지`);
  }
}
for (const [sel, body] of rules) {
  if (sel.split(',').some(s => s.trim() === 'body::after')) assert.ok(!/mix-blend-mode/.test(body), 'body::after 에 mix-blend-mode 금지');
}
console.log('ok test_no_hover_plates');
