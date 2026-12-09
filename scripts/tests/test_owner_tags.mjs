// 소유주 표시 A안(2026-12-09 사용자 결정 '사람은 이름표') + 같은 날 '소유주 박스 만들지 말자'(테두리 상자도 걷음).
// 사람은 색·테두리 없이 이름 글자, 사람끼리 나누는 막대·선만 회색 진하기 네 단계(--own-1~4), 성과 그래프의 S&P 500 은 점선.
// 예전 네 색(파랑·주황·초록·자주)은 자산군 색(CB_CLS)과 같은 색이라 비중 그래프와 사람 그래프가 섞여 읽혔다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const root = new URL('../../', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, root), 'utf8')
const style = read('style.css')
const ws = read('workspace-ui.css')
const data = read('core/data.js')
const cobalt = readSource('cobalt.js')
const script = readSource('script.js')
const perf = read('pages/performance.js')
const risk = read('pages/risk.js')

// ── 회색 단계 토큰: 세 테마에 네 단계씩(dataviz 서열 램프 검증값) ──
{
  const blockOf = (sel) => { const i = style.indexOf(sel); assert.ok(i >= 0, sel); return style.slice(i, style.indexOf('}', i)) }
  const want = {
    ':root {': ['#2b3650', '#58657f', '#7f8ba2', '#a0aabd'],
    '[data-theme="dark"],[data-theme="navy"] {': ['#e3e7ee', '#aab2c0', '#7a8394', '#5a6272'],
    '    [data-theme="navy"] {': ['#e6eeff', '#a9b8d6', '#7889a9', '#566684'],
  }
  for (const [sel, hex] of Object.entries(want)) {
    const b = blockOf(sel)
    hex.forEach((h, k) => assert.ok(b.includes(`--own-${k + 1}:${h};`), `${sel.trim()} --own-${k + 1}:${h}`))
  }
}

// ── ownerColors 는 토큰만(색 숫자를 다시 적지 않는다) ──
{
  const m = data.match(/const ownerColors = \{([^}]*)\};/)
  assert.ok(m, 'ownerColors 한 벌')
  assert.doesNotMatch(m[1], /#[0-9a-fA-F]{3,6}/, 'ownerColors 에 색 숫자를 적지 않는다')
  for (const [o, k] of [['본인', 1], ['아내', 2], ['자녀1', 3], ['아버지', 4]]) assert.ok(m[1].includes(`'${o}':'var(--own-${k})'`), `${o} = --own-${k}`)
  assert.match(cobalt, /function cbOwnerColor\(o\)\{ return \(typeof ownerColors!=='undefined' && ownerColors\[o\]\) \|\| 'var\(--lab\)'; \}/, '없는 사람은 회색 글자색')
}

// ── 이름표: 색 점 없이 이름만, 모양은 CSS 한 벌 ──
{
  const src = cobalt.match(/function cbOwnerTag\(owner, fallback\)\{[\s\S]*?\n\}/)[0]
  const ctx = vm.createContext({ cbEsc: (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`) })
  vm.runInContext(src, ctx)
  assert.equal(ctx.cbOwnerTag('아내'), '<span class="cb-owner-tag">아내</span>', '이름표는 이름만(색 점·인라인 색 없음)')
  assert.equal(ctx.cbOwnerTag('', '공동'), '<span class="cb-owner-tag is-none">공동</span>', '소유주 없으면 흐린 이름표')
  // 보유 목록·고정비 표·배당 설명 상자·배당 달력·홈 매일 적립도 점 없이 이름만
  assert.match(script, /<span class="holdings-owner">\$\{holdingsEsc\(i\.owner\|\|'미지정'\)\}<\/span>/, '보유 목록 소유주 칸')
  assert.equal((script.match(/<span class="cf-fixed-owner">\$\{_cfEsc\(owner\)\}<\/span>/g) || []).length, 2, '고정비 표 소유주 칸 두 곳')
  assert.match(cobalt, /<span class="cb-div-tip-owner">\$\{cbEsc\(d\.owner\|\|'미지정'\)\}<\/span>/, '배당 설명 상자')
  for (const [name, re] of [['보유 목록', /holdings-owner-dot/], ['어디서나', /cb-owner-dot/], ['고정비 표', /cf-fixed-owner"><i/], ['배당 설명 상자', /cb-div-tip-owner"><i/], ['배당 달력', /cb-divm-who"[^>]*><i/]]) {
    assert.doesNotMatch(script + cobalt, re, `${name}: 사람 색 점을 다시 그리지 않는다`)
  }
  // CSS: 세 곳이 같은 이름 글자 — 테두리·바탕·안쪽 여백 상자 없이 보조 글자색(2026-12-09 '소유주 박스 만들지 말자')
  for (const sel of ['.cb-owner-tag{', '#view-holdings .holdings-owner{', '.cf-fixed-owner{']) {
    const css = (sel.startsWith('.cb-owner-tag') ? ws : style)
    const i = css.indexOf(sel)
    assert.ok(i >= 0, sel)
    const rule = css.slice(i, css.indexOf('}', i))
    assert.doesNotMatch(rule, /border|background|padding|inline-flex/, `${sel} 테두리 상자를 다시 만들지 않는다`)
    assert.match(rule, /color:var\(--t2\)/, `${sel} 보조 글자색(사람 색 아님)`)
    assert.doesNotMatch(rule, /var\(--own-/, `${sel} 사람 색을 칠하지 않는다`)
  }
  assert.match(ws, /\.cb-owner-tag\.is-none\{color:var\(--dim\)\}/, '미지정은 흐린 글자')
  assert.doesNotMatch(style + ws, /\.cb-owner-dot\{|holdings-owner-dot\{|\.cf-fixed-owner i\{|\.cb-div-tip-owner i\{|\.cb-divm-who>i\{|\.cb-owner-tag>i\{/, '없앤 점 규칙이 남지 않는다')
}

// ── 성과·리스크 그래프: 지수는 선 모양으로 가른다(S&P 500 점선 · KOSPI 파선 · 사람 실선) ──
{
  assert.match(perf, /\{key:'S&P 500',label:'S&P 500',color:CB_PERF_BENCH_COLOR\['S&P 500'\],isBench:true,dash:'dot'\}/, '보유 가정 그래프 S&P 500 은 점선')
  assert.match(perf, /\{key:'KOSPI',label:'KOSPI',color:CB_PERF_BENCH_COLOR\.KOSPI,isBench:true,dash:true\}/, 'KOSPI 는 파선')
  assert.match(perf, /const CB_PERF_DOT = 'stroke-dasharray="0\.1 4\.2" stroke-linecap="round"';/, '점선 무늬 한 벌')
  assert.match(perf, /line\(p=>p\.b\['S&P 500'\],`stroke="\$\{CB_PERF_BENCH_COLOR\['S&P 500'\]\}" stroke-width="2\.2" \$\{CB_PERF_DOT\}`\)/, '실제 기록 그래프 S&P 500 점선')
  assert.match(perf, /cbPerfSwatch\(\{color:CB_PERF_BENCH_COLOR\['S&P 500'\],isBench:true,dash:'dot'\},14\)\}S&amp;P 500/, '범례도 점선')
  assert.match(risk, /\[\['S&P 500','dot'\],\['KOSPI',true\]\]/, '리스크 낙폭 그래프도 S&P 500 점선')
  assert.doesNotMatch(perf + risk, /dash:!!e\.dash/, "'dot' 을 true 로 뭉개지 않는다")
  // 견본: 점선 → dotted, 파선 → dashed, 실선 → 막대
  const sw = perf.match(/function cbPerfSwatch\(e, w\)\{[\s\S]*?\n\}/)[0]
  const ctx = vm.createContext({})
  vm.runInContext(sw, ctx)
  assert.match(ctx.cbPerfSwatch({ color: '#9aa3b5', isBench: true, dash: 'dot' }, 14), /border-top:2px dotted #9aa3b5/)
  assert.match(ctx.cbPerfSwatch({ color: '#7d8799', isBench: true, dash: true }, 14), /border-top:2px dashed #7d8799/)
  assert.match(ctx.cbPerfSwatch({ color: 'var(--own-1)', isBench: false, dash: false }, 14), /height:3px;border-radius:2px;background:var\(--own-1\)/)
}
// 여러 선 그래프(cbMultiLineSvg): 점선은 둥근 점, 파선은 5 5, 선 끝 이름은 글자 색(옅은 회색 단계 글자는 대비가 모자란다)
{
  const i = cobalt.indexOf('function cbMultiLineSvg(')
  const src = cobalt.slice(i, cobalt.indexOf('\n}\n', i) + 2)
  const ctx = vm.createContext({
    CB_PERF_PAD: { l: 40, r: 60 }, cbNiceStep: () => 5, cbSmoothPath: (xy) => 'M' + xy.map((p) => p.x + ',' + p.y).join(' L'),
    cbSpreadLabels: (ys) => ys, cbEsc: (s) => String(s),
  })
  vm.runInContext(src, ctx)
  const svg = ctx.cbMultiLineSvg([
    { data: [0, 2, 4], color: '#9aa3b5', isBench: true, label: 'S&P 500', bold: false, dash: 'dot' },
    { data: [0, 1, 3], color: '#7d8799', isBench: true, label: 'KOSPI', bold: false, dash: true },
    { data: [0, 3, 6], color: 'var(--own-1)', isBench: false, label: '본인', bold: true, dash: false },
  ], 600, 200)
  assert.match(svg, /stroke="#9aa3b5" stroke-width="2\.2"[^>]*stroke-dasharray="0\.1 4\.2"/, 'S&P 500 점선')
  assert.match(svg, /stroke="#7d8799" stroke-width="1\.6"[^>]*stroke-dasharray="5 5"/, 'KOSPI 파선')
  assert.match(svg, /stroke="var\(--own-1\)" stroke-width="2\.6"[^>]*class="cb-line-draw"/, '사람은 굵은 실선')
  assert.match(svg, /style="fill:var\(--lab\)"[^>]*>S&P 500</, '지수 이름 글자는 보조 글자색')
  assert.match(svg, /style="fill:var\(--t2\)"[^>]*>본인</, '사람 이름 글자는 글자색(선 색 아님)')
}
// 한 사람만 그리는 그래프(실제 기록 누적·리스크 낙폭)는 사람끼리 나누지 않으니 강조색 하나
{
  assert.match(perf, /const who=ownerF\|\|'가구', color='var\(--acc\)';/, '성과 실제 기록 선은 누구를 골라도 강조색')
  assert.match(perf, /endLab\(0,cbEsc\(who\),'fill:var\(--acc-tx\);font-weight:800'\)/, '그 선 끝 이름은 강조 글자색')
  assert.match(risk, /const color='var\(--acc\)';/, '리스크 낙폭 선도 강조색')
}

console.log('ok - owner tags (A안)')
