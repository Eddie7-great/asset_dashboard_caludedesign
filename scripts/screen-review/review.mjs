#!/usr/bin/env node
// 화면 검수 도구 — 예시 데이터로 앱을 띄워 테마·폭별 캡처를 찍고, 전후를 한 장으로 붙인다.
// 앱 코드가 아니다(배포되는 화면은 이 파일을 읽지 않는다). 쓰는 법은 .claude/skills/screen-review/SKILL.md.
//
//   node scripts/screen-review/review.mjs shot --out <폴더> [--views cdash,perf2] [--themes light,dark]
//        [--widths 1440] [--repo <앱 폴더>] [--inject a.js,b.js] [--impeccable <detect-antipatterns-browser.js>]
//   node scripts/screen-review/review.mjs compare --before <폴더> --after <폴더> --out <그림.png> [--view cdash] [--width 1440]
//   node scripts/screen-review/review.mjs contrast [--views cdash,perf2] [--themes light,dark] [--repo <앱 폴더>] [--inject a.css] [--out 결과.json]
//
// 브라우저 밖으로는 나가지 않는다: /api/* 는 가짜 응답, CDN·글꼴은 npm 꾸러미를 받아 대신 준다(클라우드 프록시가 CDN 을 막는다).
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { assets, ext, benchFor, divFor } from './fixture.mjs'

const require = createRequire(import.meta.url)
const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_DEFAULT = path.resolve(HERE, '../..')
const CACHE = path.join(os.homedir(), '.cache', 'screen-review')
// 앱의 테마 이름은 default/dark — 사람에게는 라이트/다크으로 부른다.
const THEME_KEY = { light: 'default', dark: 'dark' }
const MIME = { '.js': 'application/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' }
const PKGS = {
  plotly: ['plotly.js-dist-min@2.26.0', 'plotly.min.js'],
  nk400: ['@fontsource/noto-sans-kr@5', 'files/noto-sans-kr-korean-400-normal.woff2'],
  nk700: ['@fontsource/noto-sans-kr@5', 'files/noto-sans-kr-korean-700-normal.woff2'],
  m500: ['@fontsource/manrope@5', 'files/manrope-latin-500-normal.woff2'],
  m700: ['@fontsource/manrope@5', 'files/manrope-latin-700-normal.woff2'],
  m800: ['@fontsource/manrope@5', 'files/manrope-latin-800-normal.woff2'],
}
const FONT_CSS = [['Noto Sans KR', '400', 'nk400'], ['Noto Sans KR', '500 900', 'nk700'], ['Manrope', '500 600', 'm500'], ['Manrope', '700', 'm700'], ['Manrope', '800', 'm800']]
  .map(([f, w, k]) => `@font-face{font-family:'${f}';font-weight:${w};src:url(http://app.local/__f/${k}.woff2)}`).join('')
const FIXED_NOW = '2026-12-02T14:40:00+09:00' // 예시 데이터가 이 날짜에 맞춰져 있다 — 날짜가 바뀌어도 전후 캡처가 같은 조건이 되게 고정

function args(argv) {
  const o = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1], i++
    else o._.push(argv[i])
  }
  return o
}
const list = (v, d) => String(v || d).split(',').map(s => s.trim()).filter(Boolean)

// 글꼴·Plotly 꾸러미를 한 번 받아 캐시에 둔다.
function asset(key) {
  const [spec, file] = PKGS[key]
  const dir = path.join(CACHE, spec.replace(/[@/]/g, '_'))
  const full = path.join(dir, 'package', file)
  if (!fs.existsSync(full)) {
    fs.mkdirSync(dir, { recursive: true })
    const tgz = execFileSync('npm', ['pack', spec, '--silent'], { cwd: dir }).toString().trim().split('\n').pop()
    execFileSync('tar', ['xzf', tgz], { cwd: dir })
  }
  return full
}

async function openApp(browser, repo, width) {
  // 앱의 날짜·시각은 브라우저 지역 시간이다 — 컨테이너 기본(UTC)으로 찍으면 FOMC 19:00·'오전 05:40'처럼 한국 시간과 다르게 보인다.
  const p = await browser.newPage({ viewport: { width, height: 1000 }, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul', locale: 'ko-KR' })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  await p.route('**/*', async r => {
    const u = new URL(r.request().url())
    if (u.host.includes('googleapis')) return r.fulfill({ body: FONT_CSS, contentType: 'text/css' })
    if (u.host.includes('plot.ly')) return r.fulfill({ path: asset('plotly'), contentType: 'application/javascript' })
    if (u.host !== 'app.local') return r.abort()
    if (u.pathname.startsWith('/__f/')) return r.fulfill({ path: asset(path.basename(u.pathname, '.woff2')), contentType: 'font/woff2' })
    if (u.pathname === '/api/auth') return r.fulfill({ json: { success: true, authenticated: true } })
    if (u.pathname === '/api/kv') {
      if (r.request().method() === 'POST') return r.fulfill({ json: { result: 'OK', revision: 2 } }) // 저장은 버린다
      const k = u.searchParams.get('key')
      return r.fulfill({ json: { result: JSON.stringify(k === 'assets' ? assets : k === 'ext_data' ? ext : {}), revision: 1 } })
    }
    if (u.pathname === '/api/dashboard' && u.searchParams.get('type') === 'benchmark') return r.fulfill({ json: benchFor(u.href) })
    if (u.pathname === '/api/price' && u.searchParams.get('type') === 'dividend') return r.fulfill({ json: divFor((u.searchParams.get('tickers') || '').split(',')) })
    if (u.pathname.startsWith('/api/')) return r.fulfill({ json: { success: false } }) // 못 받은 값 → 앱이 '—' 로 그린다
    const f = path.join(repo, decodeURIComponent(u.pathname === '/' ? 'index.html' : u.pathname))
    if (!f.startsWith(repo) || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' })
    let body = fs.readFileSync(f)
    if (f.endsWith('index.html')) body = body.toString().replace(/ integrity="[^"]*"/g, '') // 대신 준 Plotly 라 SRI 를 뗀다
    return r.fulfill({ body, contentType: MIME[path.extname(f)] || 'text/plain' })
  })
  await p.clock.install({ time: new Date(FIXED_NOW) })
  await p.goto('http://app.local/')
  await p.fill('#login-pw', 'x')
  await p.press('#login-pw', 'Enter')
  await p.waitForTimeout(4000)
  await p.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important}' })
  return { p, errors }
}

// 스크롤 영역을 펼쳐 화면 전체 높이를 한 장에 담는다(배경 포함 — 라이트 유리판 뒤 빛이 빠지면 색이 달라 보인다).
async function fullShot(p, file, width) {
  await p.evaluate(() => {
    document.querySelectorAll('.content-area').forEach(e => { e.style.overflow = 'visible'; e.style.height = 'auto' })
    document.documentElement.style.height = 'auto'; document.body.style.height = 'auto'
    const l = document.querySelector('.layout'); if (l) { l.style.height = 'auto'; l.style.minHeight = '100vh' }
    document.querySelectorAll('.is-entering').forEach(e => e.classList.remove('is-entering'))
  })
  const h = await p.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, document.querySelector('.layout')?.scrollHeight || 0)))
  await p.setViewportSize({ width, height: Math.min(h + 10, 6000) })
  await p.waitForTimeout(500)
  await p.screenshot({ path: file, fullPage: true, timeout: 20000 })
  await p.evaluate(() => {
    document.querySelectorAll('.content-area').forEach(e => { e.style.overflow = ''; e.style.height = '' })
    const l = document.querySelector('.layout'); if (l) { l.style.height = ''; l.style.minHeight = '' }
  })
  await p.setViewportSize({ width, height: 1000 })
}

async function shot(o) {
  const { chromium } = require('playwright')
  const out = path.resolve(o.out || 'shots')
  const repo = path.resolve(o.repo || REPO_DEFAULT)
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch()
  const report = []
  for (const width of list(o.widths, '1440').map(Number)) {
    const { p, errors } = await openApp(browser, repo, width)
    for (const theme of list(o.themes, 'light,dark')) {
      for (const view of list(o.views, 'cdash')) {
        await p.evaluate(([t, v]) => { setTheme(t); switchView(v) }, [THEME_KEY[theme] || theme, view])
        await p.waitForTimeout(1500)
        for (const f of list(o.inject, '')) await p.addScriptTag({ path: path.resolve(f) })
        const file = path.join(out, `${view}-${theme}-${width}.png`)
        const row = { view, theme, width, file }
        if (o.impeccable) {
          // Impeccable 검사기: 저장소에 설치하지 않고 바깥에서 주입만 한다. 대비 지적은 유리판 뒤 그라데이션을 배경으로 잘못 읽는 오탐이 많다.
          await p.evaluate(() => { window.__IMPECCABLE_CONFIG__ = { autoScan: false } })
          if (!(await p.evaluate(() => typeof window.impeccableDetectAsync === 'function'))) await p.addScriptTag({ path: path.resolve(o.impeccable) })
          row.impeccable = await p.evaluate(() => window.impeccableDetectAsync({ visualContrast: true }))
        }
        // 결산 리포트는 장마다 창 높이를 쓰는 화면이라 펼치면 끝없이 길어진다 — 보이는 창만 찍는다.
        if (/^report/.test(view)) await p.screenshot({ path: file })
        else await fullShot(p, file, width)
        report.push(row)
        console.log('찍음', file)
      }
    }
    if (errors.length) console.log(`스크립트 오류 ${errors.length}건(${width}px):\n  ` + [...new Set(errors)].join('\n  '))
    await p.close()
  }
  await browser.close()
  if (o.impeccable) fs.writeFileSync(path.join(out, 'impeccable.json'), JSON.stringify(report, null, 1))
}

// 글자 대비를 실제 화면 픽셀로 잰다 — 유리판(반투명+흐림) 뒤 그라데이션이 섞인 진짜 바탕을 쓰려고,
// 글자를 투명하게 한 화면을 찍어 글자 상자 안 픽셀 평균을 바탕으로 본다(검사기는 유리판 뒤를 잘못 잰다).
async function contrast(o) {
  const { chromium } = require('playwright')
  const repo = path.resolve(o.repo || REPO_DEFAULT)
  const browser = await chromium.launch()
  const { p, errors } = await openApp(browser, repo, Number(o.width || 1440))
  for (const f of list(o.inject, '')) await p.addStyleTag({ content: fs.readFileSync(path.resolve(f), 'utf8') })
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]) }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
  const rows = []
  for (const theme of list(o.themes, 'light,dark')) for (const view of list(o.views, 'cdash')) {
    await p.evaluate(([t, v]) => { setTheme(t); switchView(v) }, [THEME_KEY[theme] || theme, view])
    await p.waitForTimeout(1500)
    const items = await p.evaluate(() => {
      document.querySelectorAll('.is-entering').forEach(e => e.classList.remove('is-entering'))
      const cs = getComputedStyle(document.body), tok = {}
      for (const t of ['--t1', '--t2', '--t3', '--acc', '--acc-tx', '--nav-on', '--up', '--dn', '--warn', '--warn-tx']) {
        const d = document.createElement('i'); d.style.color = cs.getPropertyValue(t); document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); (tok[c] = tok[c] || []).push(t)
      }
      const res = [], W = innerWidth, H = innerHeight
      for (const el of document.querySelectorAll('body *')) {
        const txt = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('')
        if (!txt || el.closest('.modal,[hidden],#login-overlay,.boot-splash,[aria-hidden="true"]')) continue
        if (el.closest('details:not([open])') && !el.closest('summary')) continue // 접힌 칸 속 글자는 상자는 잡혀도 화면에 없다
        const r = el.getBoundingClientRect(), st = getComputedStyle(el)
        if (r.width < 4 || r.height < 6 || r.bottom < 0 || r.top > H - 10 || r.right < 0 || r.left > W || st.visibility === 'hidden' || +st.opacity < .2) continue
        res.push({ txt: txt.slice(0, 24), color: st.color, tok: (tok[st.color] || []).join('/'), fs: st.fontSize, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) })
      }
      return res
    })
    const st = await p.addStyleTag({ content: '*{color:transparent!important;text-shadow:none!important}svg text{fill:transparent!important}' })
    await p.waitForTimeout(250)
    const shot = (await p.screenshot()).toString('base64')
    await st.evaluate(e => e.remove())
    const bgs = await p.evaluate(async ([b64, boxes]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, c.width, c.height)
      return boxes.map(({ x, y, w, h }) => { const s = [0, 0, 0]; let n = 0
        for (let yy = Math.max(0, y); yy < Math.min(d.height, y + h); yy += 2) for (let xx = Math.max(0, x); xx < Math.min(d.width, x + w); xx += 2) { const i = (yy * d.width + xx) * 4; s[0] += d.data[i]; s[1] += d.data[i + 1]; s[2] += d.data[i + 2]; n++ }
        return n ? s.map(v => Math.round(v / n)) : [255, 255, 255] })
    }, [shot, items])
    items.forEach((it, k) => {
      const fg = it.color.match(/[\d.]+/g).map(Number), a = fg[3] ?? 1, bg = bgs[k]
      rows.push({ theme, view, ...it, bg, cr: +ratio([0, 1, 2].map(i => fg[i] * a + bg[i] * (1 - a)), bg).toFixed(2) })
    })
  }
  await browser.close()
  for (const theme of [...new Set(rows.map(r => r.theme))]) {
    const rs = rows.filter(r => r.theme === theme), bad = rs.filter(r => r.cr < 4.5), min = {}
    for (const r of rs) { const k = r.tok || r.color; min[k] = Math.min(min[k] ?? 99, r.cr) }
    console.log(`${theme}: 4.5:1 미달 ${bad.length}/${rs.length} | 가장 낮은 값 ` + Object.entries(min).sort((a, b) => a[1] - b[1]).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(' · '))
    for (const r of bad.slice(0, 40)) console.log(`   ${r.cr.toFixed(2)} ${r.view} "${r.txt}" ${r.tok || r.color} ${r.fs}`)
  }
  if (errors.length) console.log('스크립트 오류:\n  ' + [...new Set(errors)].join('\n  '))
  if (o.out) fs.writeFileSync(path.resolve(o.out), JSON.stringify(rows, null, 1))
}

// 전(위)·후(아래) × 라이트·다크(가로) 한 장. 이미지 파일 이름은 shot 이 만든 `<view>-<theme>-<width>.png`.
async function compare(o) {
  const { chromium } = require('playwright')
  const view = o.view || 'cdash', width = o.width || '1440'
  const themes = list(o.themes, 'light,dark')
  const img = (dir, t) => {
    const f = path.resolve(dir, `${view}-${t}-${width}.png`)
    return fs.existsSync(f) ? `<img src="data:image/png;base64,${fs.readFileSync(f).toString('base64')}">` : '<div class="none">없음</div>'
  }
  const NAME = { light: '라이트', dark: '다크' }
  const row = (label, dir) => `<div class="lab">${label}</div>` + themes.map(t => `<figure>${img(dir, t)}<figcaption>${NAME[t] || t}</figcaption></figure>`).join('')
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:24px;background:#fff;font:600 22px sans-serif;color:#222}
    .g{display:grid;grid-template-columns:repeat(${themes.length},1fr);gap:16px}.lab{grid-column:1/-1;margin-top:8px}
    figure{margin:0}img{width:100%;border:1px solid #ccc}figcaption{font-size:16px;color:#555;margin-top:4px}.none{padding:40px;border:1px dashed #aaa}</style>
    <div class="g">${row('전', o.before)}${row('후', o.after)}</div>`
  const browser = await chromium.launch()
  const p = await browser.newPage({ viewport: { width: 2400, height: 1000 }, deviceScaleFactor: 1 })
  await p.setContent(html)
  await p.waitForTimeout(300)
  await p.screenshot({ path: path.resolve(o.out || `${view}-전후-세테마.png`), fullPage: true })
  await browser.close()
  console.log('붙임', o.out)
}

const o = args(process.argv.slice(2))
const cmd = o._[0]
if (cmd === 'shot') await shot(o)
else if (cmd === 'compare') await compare(o)
else if (cmd === 'contrast') await contrast(o)
else { console.log('쓰는 법: review.mjs shot --out <폴더> ... | review.mjs compare --before <폴더> --after <폴더> --out <그림.png> | review.mjs contrast --views cdash'); process.exitCode = 1 }
