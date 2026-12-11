#!/usr/bin/env node
// 매크로 비중 제안(2026-12-10 사용자 결정 — 직접 적던 목표 비중 카드를 없애고 매크로 국면으로 비중을 제안, pages/macro-tilt.js).
// MUSE '매크로 점검 로직 스펙 v2' 9절 수용 테스트를 이 앱에 맞게 고친 규칙(파일 머리 ①~⑦)으로 고정한다.
process.env.TZ = 'Asia/Seoul'   // 소연의 시간대 — 주 시작(월요일)·검토 날짜를 한국 날짜로 잰다
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { readSource } from './_source.mjs'

const read = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')
const tiltSrc = read('pages/macro-tilt.js'), page = read('pages/minervini.js'), fin = read('finance.js'), cobalt = read('cobalt.js')
const fnSrc = (s, name) => { const a = s.indexOf(`function ${name}(`); assert.ok(a >= 0, name); let d = 0; for (let j = s.indexOf('{', s.indexOf(')', a)); j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return s.slice(a, j + 1) } }
const constLine = (s, name) => { const l = s.split('\n').find(x => x.startsWith(`const ${name} =`)); assert.ok(l, name); return l }
const J = x => JSON.parse(JSON.stringify(x))
const OWNERS = ['본인', '아내', '자녀1', '아버지']

function makeCtx (extra = {}) {
  const ctx = vm.createContext({
    console, OWNERS, setTimeout,
    isDarkTheme: () => false,
    cbCountrySplit: i => ({ parts: i.parts || { [i.c || 'us']: 1 } }),
    assetGainKRW: i => Number(i.gain) || 0,
    finRows: ownerF => (ctx.__rows || []).filter(r => !ownerF || r.i.owner === ownerF),
    escHtml: s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'),
    cbEmptyHtml: (t, b) => `<div class="cb-empty-state"><b>${t}</b><p>${b}</p></div>`,
    finNewMoneyBarHtml: () => '<div class="fin-newmoney"></div>',
    trdRerender: () => { ctx.__rerender = (ctx.__rerender || 0) + 1 },
    saveExtDataToKV: async () => { ctx.__saves = (ctx.__saves || 0) + 1; return { ok: true } },
    showToast: () => {},
    authFetch: async () => { throw new Error('no network in tests') },
    ...extra,
  })
  ctx.window = ctx
  vm.runInContext([constLine(page, 'TRD_MACRO'), constLine(page, 'TRD_MACRO_X'), fnSrc(page, 'trdMacro'), fnSrc(fin, 'finLocalDateKey'), fnSrc(cobalt, 'cbStrip'), fnSrc(cobalt, 'cbEsc'), fnSrc(cobalt, 'cbNoteBtn')].join('\n'), ctx)
  vm.runInContext(tiltSrc, ctx)
  return ctx
}
const C = makeCtx()
const KEYS = vm.runInContext('MTL_KEYS', C)
const sum = t => KEYS.reduce((s, k) => s + (Number(t[k]) || 0), 0)
const near = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps

// ── 설정값(스펙 5·7.3·7.4절) — 표마다 합계 0, 미분류는 0, 바꾸면 코드 수정 없이 반영(스펙 9-12) ──
const cfg = C.mtlCfg({})
assert.deepEqual(J(C.mtlCfgCheck(cfg)), { ok: true, errors: [] })
assert.deepEqual(J(cfg.regime.g), { cash: -3, kr: 1.5, us: 2, ai: 2.5, bond: -2, fx: -1, etc: 0 }, '유리 국면 최대 기울기(스펙 7.3)')
assert.deepEqual(J(cfg.regime.r), { cash: 3.5, kr: -1.5, us: -1.5, ai: -3, bond: 1.5, fx: 1, etc: 0 }, '불리 국면 최대 기울기')
assert.deepEqual(J(cfg.trig.t10), { cash: 2.5, kr: 0, us: -0.5, ai: -1.5, bond: -0.5, fx: 0, etc: 0 })
assert.deepEqual(J(cfg.trig.bok), J(cfg.trig.fed), '한국은행 인상 = 연준 인상과 같은 표(스펙 7.4 금리 인상 결정일)')
assert.deepEqual(J(Object.keys(cfg.trig)), ['t10', 'fx', 'cpi', 'fed', 'bok'])
assert.deepEqual(J(C.mtlCfgCheck(C.mtlCfg({ trig: { bok: { cash: 2 } } })).errors), ['한국은행 트리거 기울기 합계 +1%p'])
assert.deepEqual(J(cfg.maxTilt), { cash: 6, kr: 4, us: 4, ai: 5, bond: 4, fx: 3, etc: 0 })
for (const t of [cfg.regime.g, cfg.regime.r, ...Object.values(cfg.trig)]) assert.ok(near(sum(t), 0), '기울기 표 합계 0(스펙 9-7)')
assert.equal(C.mtlCfg({ minMove: 3 }).minMove, 3, '설정을 바꾸면 그대로 쓴다')
assert.deepEqual(J(C.mtlCfgCheck(C.mtlCfg({ regime: { r: { cash: 4 } } })).errors), ['불리 국면 기울기 합계 +0.5%p'], '합계가 0 이 아니면 설정 오류(임의로 맞추지 않는다)')
assert.deepEqual(J(C.mtlCfgCheck(C.mtlCfg({ trig: { fx: { fx: 0, etc: 1 } } })).errors), ['원/달러 트리거 — 금·코인 등은 기울이지 않습니다'])
assert.equal(C.mtlCfgCheck(C.mtlCfg({ refScore: 0 })).ok, false)

// ── 비중 제안(스펙 7.5) ──
const regime = (light, k = 1) => [{ src: 'regime', label: '국면', tilt: Object.fromEntries(KEYS.map(x => [x, cfg.regime[light][x] * k])) }]
const trig = (key, dir = 1) => ({ src: key, label: key, tilt: Object.fromEntries(Object.entries(cfg.trig[key]).map(([x, v]) => [x, v * dir])) })
// 스펙 9-3: 가상 기준 비중 + 불리 국면 k=1 → 13.5/18.5/28.5/17.0/11.5/11.0/0
const base3 = { cash: 10, kr: 20, us: 30, ai: 20, bond: 10, fx: 10, etc: 0 }
const s3 = C.mtlSuggest(base3, regime('r'), cfg)
assert.deepEqual(J(s3.sugg), { cash: 13.5, kr: 18.5, us: 28.5, ai: 17, bond: 11.5, fx: 11, etc: 0 }, '스펙 9-3 숫자')
assert.ok(near(sum(s3.sugg), 100) && near(sum(s3.tilt), 0)); assert.equal(s3.scaleMax, null); assert.deepEqual(J(s3.clipped), [])
assert.deepEqual(J(C.mtlSuggest(base3, regime('g'), cfg).sugg), { cash: 7, kr: 21.5, us: 32, ai: 22.5, bond: 8, fx: 9, etc: 0 }, '유리 국면도 합계 0')
// 스펙 9-2: 국면·트리거 기울기가 없으면 기준 그대로
const s0 = C.mtlSuggest(base3, [], cfg)
assert.deepEqual(J(s0.sugg), base3); assert.equal(s0.moved, false)
// 스펙 9-4: 강도가 반이면 기울기도 반 — 반올림 잔차(스펙 7.5-6: 가장 큰 자산군에서 0.1%p 씩)만큼만 다르다
const sh = C.mtlSuggest(base3, regime('r', 0.5), cfg)
assert.deepEqual(J(sh.sugg), { cash: 11.8, kr: 19.3, us: 29.1, ai: 18.5, bond: 10.8, fx: 10.5, etc: 0 }, '반올림 뒤 100.2 → 가장 큰 미국 주식에서 0.2')
for (const k of KEYS) assert.ok(Math.abs((sh.sugg[k] - base3[k]) - cfg.regime.r[k] * 0.5) <= (k === 'us' ? 0.35 : 0.05) + 1e-9, `강도 반 ${k}`)
// 고친 곳 ③: 보유 0% 인 채권은 줄일 수 없어 건너뛰고, 늘리는 쪽을 비례로 덜 늘린다(스펙대로면 모든 기울기가 0)
const base0 = { cash: 10, kr: 20, us: 40, ai: 20, bond: 0, fx: 10, etc: 0 }
const sz = C.mtlSuggest(base0, regime('g'), cfg)
assert.deepEqual(J(sz.sugg), { cash: 7, kr: 21, us: 41.3, ai: 21.7, bond: 0, fx: 9, etc: 0 })
assert.deepEqual(J(sz.clipped.map(c => [c.k, c.why])), [['bond', 'zero']]); assert.equal(sz.side.up, true); assert.ok(near(sz.side.f, 4 / 6))
// 최대 기울기 폭: 시안의 불리 + 10년물 + 연준 인상 — 현금 +7.0 > 한도 6 → 전체를 6/7(86%)로
const baseM = { cash: 10, kr: 9, us: 33, ai: 26, bond: 0, fx: 2, etc: 20 }
const sm = C.mtlSuggest(baseM, [...regime('r'), trig('t10'), trig('fed')], cfg)
assert.equal(sm.scaleMax.k, 'cash'); assert.equal(sm.scaleMax.raw, 7); assert.equal(sm.scaleMax.max, 6); assert.equal(Math.round(sm.scaleMax.f * 100), 86)
assert.deepEqual(J(sm.sugg), { cash: 16, kr: 7.7, us: 31.3, ai: 22.1, bond: 0, fx: 2.9, etc: 20 }, '시안 카드와 같은 숫자')
// 현금 하한 5%·상한 60% — 움직일 여지만큼만, 반대쪽은 비례로 덜
const sf = C.mtlSuggest({ cash: 6, kr: 20, us: 30, ai: 24, bond: 10, fx: 10, etc: 0 }, regime('g'), cfg)
assert.equal(sf.sugg.cash, 5); assert.deepEqual(J(sf.clipped.map(c => [c.k, c.why])), [['cash', 'cashFloor']]); assert.ok(near(sum(sf.sugg), 100))
const sc = C.mtlSuggest({ cash: 10, kr: 5, us: 59, ai: 10, bond: 8, fx: 8, etc: 0 }, regime('g'), cfg)
assert.equal(sc.sugg.us, 60); assert.deepEqual(J(sc.clipped.map(c => [c.k, c.why])), [['us', 'cap']]); assert.equal(sc.side.up, false)
// 고친 곳 ⑤: 기준이 이미 하한 밖(현금 3%)이면 그 자산군만 더 밖으로 못 간다 — 반대 방향은 움직인다
const sb = C.mtlSuggest({ cash: 3, kr: 25, us: 35, ai: 20, bond: 7, fx: 10, etc: 0 }, regime('g'), cfg)
assert.equal(sb.ok, true); assert.equal(sb.sugg.cash, 3); assert.ok(near(sum(sb.sugg), 100))
assert.equal(C.mtlSuggest({ cash: 3, kr: 25, us: 35, ai: 20, bond: 7, fx: 10, etc: 0 }, regime('r'), cfg).sugg.cash, 6.5)
// 스펙 9-6: 기준 비중이 없거나 합계가 100% 가 아니면 제안하지 않는다
assert.deepEqual(J(C.mtlSuggest(null, regime('r'), cfg)), { ok: false, why: 'base' })
assert.deepEqual(J(C.mtlSuggest({ ...base3, fx: 0 }, regime('r'), cfg)), { ok: false, why: 'base-sum', sum: 90 })
// 스펙 9-1·9-5: 어떤 조합에서도 합계 100.0 · 기울기 합 0 · 하한·상한·최대 폭 안(기준이 이미 밖이면 더 밖으로만 못 감)
{
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let n = 0; n < 400; n++) {
    const raw = KEYS.map(() => rnd() < 0.25 ? 0 : rnd()), tot = raw.reduce((a, b) => a + b, 0) || 1
    const b = C.mtlRound1(Object.fromEntries(KEYS.map((k, i) => [k, raw[i] / tot * 100])))
    const parts = []
    if (rnd() < 0.8) parts.push(...regime(rnd() < 0.5 ? 'g' : 'r', rnd()))
    for (const key of ['t10', 'fx', 'fed', 'cpi', 'bok']) if (rnd() < 0.35) parts.push(trig(key, rnd() < 0.5 ? 1 : -1))
    const s = C.mtlSuggest(b, parts, cfg)
    assert.equal(s.ok, true)
    assert.ok(near(sum(s.sugg), 100, 1e-6), `합계 100 (${n})`); assert.ok(near(sum(s.tilt), 0, 1e-6), `기울기 합 0 (${n})`)
    for (const k of KEYS) {
      const lo = Math.min(b[k], k === 'cash' ? cfg.cashFloor : cfg.floor), hi = Math.max(b[k], cfg.cap)
      assert.ok(s.sugg[k] >= lo - 1e-9 && s.sugg[k] <= hi + 1e-9 && s.sugg[k] >= 0, `범위 ${k} (${n})`)
      assert.ok(Math.abs(s.sugg[k] - b[k]) <= cfg.maxTilt[k] + 1e-9, `최대 폭 ${k} (${n}) ${b[k]}→${s.sugg[k]}`)
      if (b[k] === 0) assert.ok(s.sugg[k] >= 0)
    }
  }
}

// ── 판정 전환 확정(스펙 9-8) — 한 번 바뀐 것으로는 그대로, N번 이어져야 확정. 판정 보류 날은 건너뛴다 ──
{
  const out = C.mtlConfirm(['r', 'g', 'r', 'g', 'g', 'n', 'y'].map((light, i) => ({ day: `d${i + 1}`, light })), 2)
  assert.deepEqual(J(out.map(x => x.conf)), ['r', 'r', 'r', 'r', 'g', 'g', 'g'])
  assert.deepEqual(J(out.at(-1)), { day: 'd7', light: 'y', conf: 'g', at: 'd5', cand: 'y', run: 1 })
  assert.equal(C.mtlConfirm([{ day: 'a', light: 'r' }, { day: 'b', light: 'g' }], 1).at(-1).conf, 'g', 'N=1 이면 바로')
}

// ── 국면·검토 시점(스펙 7.2·7.6) — 지난 20거래일 판정 기록(api/macro.ts hist 와 같은 모양) ──
// 하루 입력: S&P 500 200일선 · VIX · 삼의 법칙 (+ 신용·달러). 지표 날짜 = 그날(오래되지 않음).
const KIND = {
  r: { spx: 'r', vix: 35, sahm: 0.2 },                         // 불리 · 유리1 불리2 → s=−1/3, k=1
  g: { spx: 'g', vix: 15, sahm: 0.2 },                         // 유리 · s=+1
  y: { spx: 'g', vix: 35, sahm: 0.6 },                         // 빨강 둘 → 중립(조심)
  rm: { spx: 'r', vix: 15, sahm: 0.2 },                        // S&P 빨강만으로 불리인데 점수는 + → 어긋남
  rk: { spx: 'r', vix: 35, sahm: 0.6, credit: 'g', dxy: 'g' }, // 불리 · 유리2 불리3 → s=−0.2 → k=2/3
}
const dayM = (day, kind) => {
  const x = KIND[kind], sd = { id: 'X', date: day, staleDays: 7 }
  const M = {
    spx: x.spx === 'r' ? { close: 90, ma200: 100, ma200ago: 101 } : { close: 110, ma200: 100, ma200ago: 99 },
    vix: { now: x.vix }, sahm: { now: x.sahm },
    series: { SP500: { ...sd, id: 'SP500' }, VIXCLS: { ...sd, id: 'VIXCLS' }, SAHMREALTIME: { ...sd, id: 'SAHMREALTIME', staleDays: 75 } },
  }
  if (x.credit) { M.credit = { now: 3, ago3m: 3 }; M.series.BAMLH0A0HYM2 = { ...sd, id: 'BAMLH0A0HYM2' } }
  if (x.dxy) { M.dxy = { now: 100, ago3m: 100 }; M.series.DTWEXBGS = { ...sd, id: 'DTWEXBGS', staleDays: 14 } }
  return M
}
const weekdays = (from, to) => { const out = []; for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10)) } return out }
const DAYS = weekdays('2026-10-21', '2026-11-17')
assert.equal(DAYS.length, 20)
const FED0 = { hi: 4.25, lo: 4.0, mid: 4.125, date: '2026-11-17', changedAt: '2026-10-29', prevHi: 4.0, prevLo: 3.75, dir: 1 }
const mkMacro = (kinds, more = {}) => {
  const hist = DAYS.map((day, i) => ({ day, t10: 4.5, ...dayM(day, typeof kinds === 'string' ? kinds : kinds(day, i)) }))
  const last = hist.at(-1)
  return { success: true, asOf: last.day, ...last, day: undefined, hist,
    series: { ...last.series, DGS10: { id: 'DGS10', date: last.day, value: 4.5, prevDate: DAYS.at(-2), prevValue: 4.49, staleDays: 7 } },
    fedTarget: FED0, cpi: { month: '2026-10', date: '2026-10-01', index: 320, yoy: 2.9, prevYoy: 3.0 }, ...more }
}
const WED = Date.parse('2026-11-18T10:00:00+09:00')   // 수요일 — 이번 주 월요일 11/16, 정기 검토 자료 = 지난 금요일 11/13

// 이벤트 일정이 60일 안에 끝나면 알린다(받기가 멈춘 채 예비 일정까지 끝나 가는 경우)
assert.equal(C.mtlEvents(null, WED).ends, null)
assert.deepEqual(J(C.mtlEvents(null, Date.parse('2027-11-01T09:00:00+09:00')).ends), { day: '2027-12-10' })
assert.match(tiltSrc, /reg\.events\.ends[\s\S]{0,200}경제 이벤트 일정\(FOMC·미국 CPI\)이[^`]*일정 받기\(연준·미국 노동통계국\)가 멈췄는지/)
assert.deepEqual(J(C.mtlWeek(WED)), { monday: '2026-11-16', cut: '2026-11-13', next: '2026-11-23' })
{
  const R = C.mtlRegime(mkMacro('r'), null, WED, cfg)
  assert.equal(R.regime, 'r'); assert.equal(R.review, '2026-11-13'); assert.equal(R.by, null, '이벤트가 없으면 지난 금요일 자료')
  assert.ok(near(R.s, -1 / 3)); assert.equal(R.k, 1); assert.deepEqual(J(R.tilt), J(cfg.regime.r))
  assert.equal(R.latest.light, 'r'); assert.equal(R.hold, null); assert.equal(R.days.length, 20)
  // 한 번 바뀐 판정은 확정이 아니다 — 전환 대기만 알린다(스펙 9-8)
  const P1 = C.mtlRegime(mkMacro(d => d === '2026-11-17' ? 'g' : 'r'), null, WED, cfg)
  assert.equal(P1.regime, 'r'); assert.deepEqual(J(P1.pending), { to: 'g', run: 1, of: 2 }); assert.equal(P1.newConf, null)
  // 두 번 이어진 판정은 확정되지만 제안은 다음 정기 검토에서 — 이번 주 검토(11/13)는 그대로
  const P2 = C.mtlRegime(mkMacro(d => d >= '2026-11-16' ? 'g' : 'r'), null, WED, cfg)
  assert.equal(P2.regime, 'r'); assert.equal(P2.newConf, 'g')
  const P3 = C.mtlRegime(mkMacro(d => d >= '2026-11-12' ? 'g' : 'r'), null, WED, cfg)
  assert.equal(P3.regime, 'g', '검토 날까지 두 번 이어졌으면 확정'); assert.equal(P3.k, 1); assert.deepEqual(J(P3.tilt), J(cfg.regime.g))
  // 스펙 9-4: 판정과 점수 부호가 어긋나면 국면 기울기 0 + 그 사실
  const MM = C.mtlRegime(mkMacro('rm'), null, WED, cfg)
  assert.equal(MM.regime, 'r'); assert.equal(MM.mismatch, true); assert.ok(MM.s > 0); assert.ok(KEYS.every(k => MM.tilt[k] === 0))
  // 강도 = |점수| ÷ 0.30 (최대 1)
  const RK = C.mtlRegime(mkMacro('rk'), null, WED, cfg)
  assert.ok(near(RK.s, -0.2)); assert.ok(near(RK.k, 2 / 3)); assert.ok(near(RK.tilt.cash, 3.5 * 2 / 3))
  // 중립(조심) 국면은 기울기 0 — 스펙 9-2(트리거도 없으면 제안 = 기준)
  const Y = C.mtlRegime(mkMacro('y'), null, WED, cfg)
  assert.equal(Y.regime, 'y'); assert.ok(KEYS.every(k => Y.tilt[k] === 0))
  // 스펙 9-9: 지금 기준으로 모든 지표가 오래되면(기한 안 새 관측 없음) 국면 기울기를 쉰다 — 옛 값을 새 값처럼 쓰지 않는다
  const old = C.mtlRegime(mkMacro('r'), null, Date.parse('2027-02-10T10:00:00+09:00'), cfg)
  assert.equal(old.latest.light, 'n'); assert.match(old.hold, /오래돼/); assert.ok(KEYS.every(k => old.tilt[k] === 0))
  // 오래된 지표 하나는 그날 반영 수(분모)에서 빠진다
  const M1 = mkMacro('r'); M1.hist = M1.hist.map(h => ({ ...h, series: { ...h.series, VIXCLS: { ...h.series.VIXCLS, date: '2026-09-01' } } }))
  const S1 = C.mtlRegime(M1, null, WED, cfg)
  assert.equal(S1.dayAtReview.J, 2); assert.equal(S1.dayAtReview.staleOut, 1); assert.ok(near(S1.s, 0), '빨강 VIX 가 빠져 유리1·불리1')
  assert.equal(C.mtlRegime(null, null, WED, cfg).hold, '매크로 자료를 받지 못했습니다')
}

// ── 트리거(스펙 5·7.4 + 고친 곳 ④⑥⑦) ──
{
  const M = mkMacro('r')
  const on = (MM, fx = null) => J(C.mtlTriggers(MM, fx, '2026-11-13', cfg, WED).filter(t => t.on).map(t => [t.key, t.dir]))
  assert.deepEqual(on(M), [], '10년물 4.5% · 원/달러 자료 없음 · 연준 결정은 지난 검토 전')
  const T10 = { ...M, series: { ...M.series, DGS10: { ...M.series.DGS10, value: 5.01, prevValue: 5.02 } } }
  assert.deepEqual(on(T10), [['t10', 1]], '두 관측 연속 기준선 위')
  const T1 = { ...M, series: { ...M.series, DGS10: { ...M.series.DGS10, value: 5.01, prevValue: 4.98 } } }
  assert.deepEqual(on(T1), [], '첫 관측만 위면 아직')
  assert.match(C.mtlTriggers(T1, null, '2026-11-13', cfg, WED).find(t => t.key === 't10').off, /두 번 이어지면 켜짐/)
  const stale = { ...M, series: { ...M.series, DGS10: { ...T10.series.DGS10, date: '2026-10-01' } } }
  assert.deepEqual(on(stale), [], '오래된 10년물은 판단 보류')
  // 원/달러 하루 변동 1% 이상 — 이번 검토 기간(지난 금요일 뒤)의 가장 최근 급변, 급락은 부호 반대
  const bars = closes => C.mtlFxBars({ success: true, bars: closes.map(([d, c]) => ({ t: Date.parse(d + 'T00:00:00Z') / 1000, c })) })
  const fxUp = bars([['2026-11-12', 1400], ['2026-11-13', 1401], ['2026-11-16', 1418], ['2026-11-17', 1419]])
  assert.ok(near(fxUp[2].chg, (1418 / 1401 - 1) * 100)); assert.equal(fxUp[0].chg, null)
  assert.deepEqual(on(M, fxUp), [['fx', 1]])
  assert.match(C.mtlTriggers(M, fxUp, '2026-11-13', cfg, WED).find(t => t.key === 'fx').label, /^원\/달러 급등\(\+1\.2%\)$/)
  assert.deepEqual(on(M, bars([['2026-11-13', 1420], ['2026-11-16', 1400], ['2026-11-17', 1401]])), [['fx', -1]])
  assert.deepEqual(on(M, bars([['2026-11-12', 1400], ['2026-11-13', 1420], ['2026-11-16', 1421]])), [], '지난 검토 전의 급변은 이미 반영')
  assert.equal(C.mtlFxBars({ success: true, bars: [{ t: 1, c: 1 }] }), null, '두 날 미만이면 판단 보류')
  assert.equal(C.mtlTriggers(M, undefined, '2026-11-13', cfg, WED).find(t => t.key === 'fx').off, '원/달러 확인 중')
  // 연준: 목표범위가 바뀐 날(적용일) 바로 앞 FOMC 가 결정일 — 이번 검토 기간이면 켠다(인하는 부호 반대)
  assert.equal(C.mtlFedDecisionDay('2026-12-10'), '2026-12-09'); assert.equal(C.mtlFedDecisionDay('2026-10-29'), '2026-10-28')
  assert.equal(C.mtlFedDecisionDay('2026-11-16'), '2026-11-15', '일정에 없는 결정은 적용일 전날')
  assert.deepEqual(on({ ...M, fedTarget: { ...FED0, changedAt: '2026-11-16', dir: -1 } }), [['fed', -1]])
  // CPI 서프라이즈는 예상치 자료가 없어 꺼 둔다(추정 숫자를 만들지 않는다)
  const all = C.mtlTriggers(M, fxUp, '2026-11-13', cfg, WED)
  assert.deepEqual(J(all.filter(t => t.key === 'cpi').map(t => [t.key, t.on, t.off])), [['cpi', false, '예상치 자료가 없어 끔']])
  // 한국은행(ECOS 기준금리, 2026-12-11): 값이 바뀐 날 = 결정일 — 이번 검토 기간이면 켠다(인하는 부호 반대).
  // 자료 없음·오래된 자료(10일 넘게)·지난 검토 전 변화는 끈다. 연준과 같은 주면 둘 다 켜져 두 몫을 더한다(스펙)
  const bok = MM => C.mtlTriggers(MM, null, '2026-11-13', cfg, WED).find(t => t.key === 'bok')
  assert.deepEqual(J([bok(M).on, bok(M).off]), [false, '한국은행 기준금리 자료 없음'])
  const KB = { now: 2.25, date: '2026-11-17', changedAt: '2026-11-16', prev: 2.5, dir: -1 }
  assert.deepEqual(on({ ...M, krRate: KB }), [['bok', -1]])
  assert.deepEqual(J([bok({ ...M, krRate: KB }).label, bok({ ...M, krRate: KB }).day, bok({ ...M, krRate: KB }).undo]), ['한국은행 인하', '2026-11-16', '다음 정기 검토(월요일) 뒤 빠집니다'])
  assert.deepEqual(on({ ...M, krRate: { ...KB, now: 2.75, dir: 1 } }), [['bok', 1]]); assert.equal(bok({ ...M, krRate: { ...KB, now: 2.75, dir: 1 } }).label, '한국은행 인상')
  assert.deepEqual(on({ ...M, krRate: { ...KB, changedAt: '2026-11-12' } }), [], '지난 검토 전의 결정은 이미 반영')
  assert.deepEqual(on({ ...M, krRate: { ...KB, changedAt: '2026-11-12', seenAt: '2026-11-12T00:00:00+09:00' } }), [], '처음 받을 때 본 지난 결정도 이미 반영')
  // ECOS 일 자료는 2~3일 늦게 들어온다(2026-12-11 확인) — 지난 주 목요일 결정이 이번 주 월요일에 보였으면 이번 검토 기간의 결정으로 켠다(날짜는 결정일)
  const late = { ...KB, changedAt: '2026-11-12', seenAt: '2026-11-16T00:30:00.000Z' }   // 한국 11/16 09:30 에 처음 봄
  assert.deepEqual(on({ ...M, krRate: late }), [['bok', -1]]); assert.equal(bok({ ...M, krRate: late }).day, '2026-11-12')
  assert.deepEqual(J([C.mtlRegime({ ...M, krRate: late }, null, WED, cfg).review, C.mtlRegime({ ...M, krRate: late }, null, WED, cfg).by.name]), ['2026-11-16', '한국은행 금리 결정'], '검토도 결정이 보인 날 자료로')
  assert.deepEqual(on({ ...M, krRate: { ...late, seenAt: 'x' } }), [], '처음 본 때가 꼴이 틀리면 결정일로만')
  assert.equal(bok({ ...M, krRate: { ...KB, changedAt: null, prev: null, dir: 0 } }).off, '이번 주 한국은행 금리 변화 없음')
  assert.deepEqual(on({ ...M, krRate: { ...KB, date: '2026-11-05' } }), [], '오래된 자료로는 판단하지 않는다')
  assert.equal(bok({ ...M, krRate: { ...KB, date: '2026-11-05' } }).off, '한국은행 자료가 오래돼 판단 보류')
  assert.equal(bok({ ...M, krRate: { ...KB, now: 'x' } }).off, '한국은행 기준금리 자료 없음', '꼴이 틀린 값은 없는 것으로')
  assert.deepEqual(on({ ...M, krRate: KB, fedTarget: { ...FED0, changedAt: '2026-11-16', dir: -1 } }), [['fed', -1], ['bok', -1]])
  // 시장 트리거 직후 다시 검토 — 원/달러 급변 날(11/16) 자료로
  const R = C.mtlRegime(M, fxUp, WED, cfg)
  assert.equal(R.review, '2026-11-16'); assert.equal(R.by.name, '원/달러 급변')
  // 한국은행 결정 직후에도 그날 자료로 다시 검토(오래된 자료면 아님)
  const RB = C.mtlRegime({ ...M, krRate: KB }, null, WED, cfg)
  assert.equal(RB.review, '2026-11-16'); assert.equal(RB.by.name, '한국은행 금리 결정')
  assert.equal(C.mtlRegime({ ...M, krRate: { ...KB, date: '2026-11-05' } }, null, WED, cfg).by, null)
  // 제안에 들어가는 몫 — 한국은행 인하는 현금 −1·채권 +1(연준 인상 표의 부호 반대)
  const X0 = makeCtx(); X0.__rows = [{ i: { owner: '본인', grp: '현금', cur: 'KRW', tkr: 'KRW', name: '원화' }, val: 50_000_000 }, { i: { owner: '본인', grp: '주식', cur: 'KRW', tkr: '148070', name: 'KOSEF 국고채10년', c: 'kr' }, val: 50_000_000 }]
  X0._macroTilt = { base: { 전체: { at: '2026-11-16', w: { cash: 50, kr: 0, us: 0, ai: 0, bond: 50, fx: 0, etc: 0 } } } }
  X0._trdMacro = { ...mkMacro('y'), krRate: KB }; vm.runInContext('_mtlFx = null', X0)
  const p = X0.mtlAnalysis(null, WED).parts.find(x => x.src === 'bok')
  assert.deepEqual(J([p.label, p.tilt.cash, p.tilt.bond]), ['한국은행 인하', -1, 1])
}

// ── 경제 이벤트(FOMC·CPI 발표, 한국 시간) — 지나갔는데 자료에 아직 없으면 '반영 대기'(스펙 9-10) ──
{
  const at = Date.parse('2026-12-11T09:00:00+09:00')
  const E = C.mtlEvents({ cpi: { month: '2026-10' }, fedTarget: { ...FED0, date: '2026-12-10' } }, at)
  assert.deepEqual(J(E.waiting.map(e => [e.kind, e.day])), [['cpi', '2026-12-10']], 'CPI 11월분은 아직 없음 · FOMC 는 목표범위가 찍혀 반영')
  assert.equal(E.next.day, '2027-01-13'); assert.equal(E.next.name, '미국 CPI 발표(12월분)')
  assert.equal(C.mtlEvents({ cpi: { month: '2026-11' }, fedTarget: { ...FED0, date: '2026-12-10' } }, at).waiting.length, 0)
  // 일정표: 날짜순 · 한국 시간 · 서머타임 반영(3~11월 FOMC 03:00, CPI 21:30)
  const EV = vm.runInContext('MTL_EVENTS', C)
  assert.ok(EV.every((e, k) => k === 0 || e[2] > EV[k - 1][2]))
  assert.ok(EV.every(e => e[2].endsWith('+09:00') && (e[0] === 'fomc' ? /T0[34]:00/.test(e[2]) : /T2[12]:30/.test(e[2]))))
  assert.ok(EV.some(e => e[0] === 'fomc' && e[1] === '2026-12-09') && EV.some(e => e[0] === 'cpi' && e[1] === '2026-12-10' && e[3] === '2026-11'))
  // 이벤트 직후 검토 — FOMC(12/09)·CPI(12/10) 뒤에는 그 날 자료로
  const days = weekdays('2026-11-13', '2026-12-10')
  const hist = days.map(day => ({ day, t10: 4.5, ...dayM(day, 'r') }))
  const M = { asOf: '2026-12-10', ...hist.at(-1), hist, series: { ...hist.at(-1).series }, fedTarget: { ...FED0, date: '2026-12-10' }, cpi: { month: '2026-10' } }
  const R = C.mtlRegime(M, null, at, cfg)
  assert.equal(R.week.cut, '2026-12-04'); assert.equal(R.regular, '2026-12-04'); assert.equal(R.review, '2026-12-10'); assert.equal(R.by.name, '미국 CPI 발표(11월분)')
}

// ── 서버 응답(api/macro.ts macroPayload)을 그대로 넣어도 같은 이름으로 읽는다 — hist·fedTarget·cpi ──
{
  const out = ts.transpileModule(read('api/macro.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, process, console, Buffer, URL, Intl, Date, setTimeout, clearTimeout, AbortController, require: id => (id === './_auth.js' ? {} : {}) }))
  const A = mod.exports
  const series = (base, step, end = '2026-11-17', span = 400) => { const o = []; const e = Date.parse(end + 'T00:00:00Z'); for (let i = span; i >= 0; i--) { const t = e - i * 86400000, d = new Date(t); if (d.getUTCDay() % 6) o.push([d.toISOString().slice(0, 10), +(base + step * (span - i)).toFixed(4)]) } return o }
  const daily7 = f => { const o = []; const e = Date.parse('2026-11-17T00:00:00Z'); for (let i = 400; i >= 0; i--) { const d = new Date(e - i * 86400000).toISOString().slice(0, 10); o.push([d, f(d)]) } return o }
  const fetched = { DGS10: series(4.0, 0.001), T10Y2Y: series(0.2, 0.001), BAMLH0A0HYM2: series(3.1, 0), DTWEXBGS: series(118, 0), DGS2: series(3.9, 0), DFF: series(3.88, 0), WALCL: series(6700000, 0), SP500: series(6000, -3), SAHMREALTIME: [['2026-09-01', 0.27], ['2026-10-01', 0.3]], VIXCLS: series(18, 0), IRLTLT01KRM156N: [['2026-10-01', 4.2]],
    DFEDTARU: daily7(d => d >= '2026-10-29' ? 4.25 : 4.0), DFEDTARL: daily7(d => d >= '2026-10-29' ? 4.0 : 3.75), CPIAUCNS: [['2025-10-01', 310], ['2026-09-01', 318], ['2026-10-01', 319]] }
  const P = J(A.macroPayload(A.mergeCache(null, fetched, '2026-11-18T00:00:00Z').cache))
  assert.equal(P.hist.length, 20); assert.equal(P.fedTarget.changedAt, '2026-10-29'); assert.equal(P.cpi.month, '2026-10')
  const R = C.mtlRegime(P, null, WED, cfg)
  assert.deepEqual(J(R.days.map(d => d.light)), J(P.hist.map(h => C.trdMacro(h, Date.parse(h.day + 'T22:00:00Z')).light)), '날마다 매크로 화면 신호등 그대로')
  assert.equal(R.regime, 'r', 'S&P 500 이 200일선 아래로 내리는 가상 자료 → 불리'); assert.equal(R.review, '2026-11-13'); assert.equal(R.hold, null)
  const T = C.mtlTriggers(P, null, R.week.cut, cfg, WED)
  assert.equal(T.find(t => t.key === 'fed').on, false, '10/28 결정은 지난 검토 전')
  assert.equal(C.mtlEvents(P, WED).waiting.length, 0, 'CPI 10월분·10월 FOMC 모두 반영')
  assert.deepEqual(J(C.mtlEvents(P, WED).src), { fomc: null, cpi: null }, '받은 일정이 없으면 예비 일정')
  // 한국은행(ECOS) 저장 꼴 → macroPayload → 화면: 이름(krRate·krCpi)과 꼴이 서로 맞는다. 없으면 null → '—'
  assert.deepEqual(J([P.krRate, P.krCpi]), [null, null]); assert.equal(T.find(t => t.key === 'bok').off, '한국은행 기준금리 자료 없음')
  {
    const kb = daily7(d => d >= '2026-11-16' ? 2.25 : 2.5)   // 가상 인하(11/16)
    const kc = Array.from({ length: 30 }, (_, k) => [`${2024 + Math.floor((4 + k) / 12)}-${String((4 + k) % 12 + 1).padStart(2, '0')}-01`, +(110 + k * 0.2).toFixed(2)])
    const bok = A.mergeBok(null, { KRBASE: kb, KRCPI: kc }, '2026-11-18T00:00:00.000Z').store
    const PB = J(A.macroPayload(A.mergeCache(null, fetched, '2026-11-18T00:00:00Z').cache, null, bok))
    assert.deepEqual(J([PB.krRate.now, PB.krRate.changedAt, PB.krRate.dir, PB.krCpi.month]), [2.25, '2026-11-16', -1, '2026-10'])
    const TB = C.mtlTriggers(PB, null, R.week.cut, cfg, WED).find(t => t.key === 'bok')
    assert.deepEqual(J([TB.on, TB.dir, TB.day, TB.label]), [true, -1, '2026-11-16', '한국은행 인하'])
    const X1 = makeCtx(); X1._trdMacro = PB; vm.runInContext('_mtlFx = null', X1)
    const nums = X1.mtlNumsHtml(X1.mtlAnalysis(null, WED))
    assert.match(nums, /한국 CPI<\/span><b class="cb-num">2\.12%<\/b><small>10월분 · 한국은행 ECOS<\/small><small class="mtl-num-x">지난 12개월 · 앞 달 2\.12%<\/small>/)
    assert.match(nums, /한국은행 기준금리<\/span><b class="cb-num">2\.25%<\/b><small>11\/17 · 한국은행 ECOS<\/small><small class="mtl-num-x">11\/16 0\.25%p 인하<\/small>/)
  }

  // ── 받은 경제 이벤트 일정(2026-12-10 사용자 '일정도 트래킹해서 넣으면 되잖아') — 서버가 연준·노동통계국에서 받은 것을 먼저 쓴다 ──
  const EV = vm.runInContext('MTL_EVENTS', C)
  const clock = e => e[0] === 'fomc' ? [14, 0] : [8, 30]
  // 예비 일정의 한국 시각 = 서버가 뉴욕 시각(서머타임 포함)에서 바꾼 시각 — 손으로 적은 표와 서버 계산이 서로 맞는다
  for (const e of EV) assert.equal(Date.parse(e[2]), Date.parse(A.easternInstant(e[1], ...clock(e))), e.join(' '))
  assert.ok(!EV.some(e => e[0] === 'fomc' && e[1] === '2027-10-27'), '2027년 10월 회의는 정책 결정이 없는 전략 회의(연준 2026-11-12 발표)')
  // 서버 저장 꼴 → macroPayload → 화면: 예비 일정과 같은 일정을 받았으면 화면 결과도 같다
  const toUtc = e => [e[0], e[1], A.easternInstant(e[1], ...clock(e)), ...(e[3] ? [e[3]] : [])]
  const got = k => ({ list: EV.filter(e => e[0] === k).map(toUtc), fetchedAt: '2026-12-10T23:00:00.000Z', checkedAt: '2026-12-10T23:00:00.000Z' })
  const P2 = J(A.macroPayload(A.mergeCache(null, fetched, '2026-11-18T00:00:00Z').cache, { v: 1, fomc: got('fomc'), cpi: got('cpi') }))
  const at = Date.parse('2026-12-11T09:00:00+09:00')
  const Ea = C.mtlEvents(P2, at), Eb = C.mtlEvents(null, at)
  assert.deepEqual(J(Ea.list.map(e => [e.kind, e.day, e.at, e.name])), J(Eb.list.map(e => [e.kind, e.day, e.at, e.name])))
  assert.deepEqual(J(Ea.src), { fomc: '2026-12-10T23:00:00.000Z', cpi: '2026-12-10T23:00:00.000Z' }); assert.deepEqual(J(Eb.src), { fomc: null, cpi: null })
  // 받은 일정이 다르면(회의가 옮겨짐) 그것을 따른다 — 받은 기간의 예비 일정은 버리고, 받은 목록 앞뒤는 예비 일정으로 잇는다. 꼴이 틀린 줄은 버린다
  const moved = { ...P2, events: { sources: { fomc: { fetchedAt: '2026-12-10T23:00:00.000Z', count: 3 } },
    list: [['fomc', '2026-12-09', '2026-12-09T19:00:00.000Z'], ['fomc', '2027-02-03', '2027-02-03T19:00:00.000Z'], ['fomc', '2027-03-17', '2027-03-17T18:00:00.000Z'],
      ['cpi', '2027-01-13', 'not a time', '2026-12'], ['bad', '2027-01-01', '2027-01-01T00:00:00Z'], ['cpi', '2027-01-13', '2027-01-13T13:30:00.000Z'], 'x'] } }
  const R2 = C.mtlEventRows(moved), fomcDays = J(R2.rows.filter(r => r[0] === 'fomc').map(r => r[1]))
  assert.ok(fomcDays.includes('2027-02-03') && !fomcDays.includes('2027-01-27'), '받은 기간은 받은 것만')
  assert.ok(fomcDays.includes('2026-10-28') && fomcDays.includes('2027-04-28') && fomcDays.includes('2027-11-17'), '받은 목록 앞뒤는 예비 일정')
  assert.deepEqual(J(R2.src), { fomc: '2026-12-10T23:00:00.000Z', cpi: null }, 'CPI 는 맞는 줄이 없어 예비 일정')
  assert.deepEqual(J(R2.rows.filter(r => r[0] === 'cpi')), J(EV.filter(e => e[0] === 'cpi')))
  assert.ok(R2.rows.every((r, k) => k === 0 || Date.parse(r[2]) >= Date.parse(R2.rows[k - 1][2])), '시각 순')
  const dec20 = Date.parse('2026-12-20T09:00:00+09:00')
  assert.equal(C.mtlEvents(moved, dec20).next.day, '2027-01-13'); assert.equal(C.mtlEvents(moved, dec20).list.find(e => e.kind === 'fomc' && e.at > dec20).day, '2027-02-03')
  // 연준 결정일도 받은 일정에서 — 2/5 에 바뀐 목표범위는 2/3 회의 결정(예비 일정만 보면 적용일 전날)
  assert.equal(C.mtlFedDecisionDay('2027-02-05', R2.rows), '2027-02-03'); assert.equal(C.mtlFedDecisionDay('2027-02-05'), '2027-02-04')
  {
    const days = weekdays('2027-01-15', '2027-02-05'), hist = days.map(day => ({ day, t10: 4.5, ...dayM(day, 'r') }))
    const M3 = { ...moved, asOf: '2027-02-05', ...hist.at(-1), hist, series: { ...hist.at(-1).series }, fedTarget: { ...FED0, date: '2027-02-06', changedAt: '2027-02-05', dir: 1 }, cpi: { month: '2026-12' } }
    const now3 = Date.parse('2027-02-06T09:00:00+09:00')
    assert.equal(C.mtlTriggers(M3, null, '2027-02-01', cfg, now3).find(t => t.key === 'fed').day, '2027-02-03', '트리거도 받은 일정으로 결정일을 찾는다')
  }
  // 받은 일정이 새해까지 있으면 '일정이 끝나 간다' 알림이 없다
  const longer = { events: { sources: { fomc: { fetchedAt: 'x', count: 1 } }, list: [['fomc', '2028-01-26', '2028-01-26T19:00:00.000Z']] } }
  assert.equal(C.mtlEvents(longer, Date.parse('2027-11-01T09:00:00+09:00')).ends, null)
}

// ── 10년물 기준선 상태(두 관측 연속 위) ──
assert.deepEqual(J(C.mtlT10State([['a', 4.9], ['b', 5.1], ['c', 5.2], ['d', 4.9], ['e', 5.1]].map(([day, v]) => ({ day, v })), 5)),
  { on: false, flips: [{ day: 'c', on: true }, { day: 'd', on: false }], v: 5.1, day: 'e' })

// ── 자산군 분류(스펙 4절 + 앱 규칙) ──
{
  const cls = i => { const c = C.mtlClsOf(i); return Object.keys(c.parts).length > 1 ? J(c.parts) : Object.keys(c.parts)[0] }
  assert.equal(cls({ grp: '현금', cur: 'KRW' }), 'cash'); assert.equal(cls({ grp: '현금', cur: 'USD' }), 'fx', '외화 예수금 = 외화')
  assert.equal(cls({ grp: '가상화폐', tkr: 'BTC' }), 'etc'); assert.equal(cls({ grp: '금', tkr: 'GOLD' }), 'etc')
  assert.equal(cls({ grp: '주식', tkr: 'SGOV' }), 'cash'); assert.equal(cls({ grp: '주식', tkr: '423160.KS', name: 'KODEX KOFR금리액티브' }), 'cash')
  assert.equal(cls({ grp: '주식', tkr: 'TLT' }), 'bond'); assert.equal(cls({ grp: '주식', tkr: '148070.KS', name: 'KOSEF 국고채10년' }), 'bond')
  assert.equal(cls({ grp: '주식', tkr: 'NVDA' }), 'ai'); assert.equal(cls({ grp: '주식', tkr: '005930.KS', name: '삼성전자' }), 'ai')
  assert.equal(cls({ grp: '주식', tkr: '091160.KS', name: 'KODEX 반도체', c: 'kr' }), 'ai'); assert.equal(cls({ grp: '주식', tkr: 'X1', name: 'KODEX 미국AI테크TOP10' }), 'ai')
  assert.equal(cls({ grp: '주식', tkr: 'APD', name: 'Air Products' }), 'us', "'Air' 는 AI 가 아니다")
  assert.equal(cls({ grp: '주식', tkr: '360750.KS', name: 'TIGER 미국S&P500', c: 'us' }), 'us', '국내 상장 미국 ETF 는 미국 주식(실제 투자 국가)')
  assert.equal(cls({ grp: '주식', tkr: '069500.KS', name: 'KODEX 200', c: 'kr' }), 'kr')
  assert.deepEqual(cls({ grp: '주식', tkr: 'MIX', parts: { us: 0.6, kr: 0.4 } }), { us: 0.6, kr: 0.4 }, '섞인 ETF 는 몫대로 — 같은 금액을 두 번 세지 않는다')
  assert.equal(cls({ grp: '주식', tkr: '7203.T', c: 'jp' }), 'etc', '미국·한국 밖 주식은 금·코인 등(etc)')
  // 고친 분류(티커마다 한 자산군)가 자동을 이긴다 — 현금은 통화로만
  C._macroTilt = { cls: { AAPL: 'ai', KRW: 'us' } }
  assert.deepEqual(J(C.mtlClsOf({ grp: '주식', tkr: 'aapl' })), { parts: { ai: 1 }, why: '직접 고침', fixed: true })
  assert.equal(cls({ grp: '현금', cur: 'KRW', tkr: 'KRW' }), 'cash')
  C._macroTilt = null
}

// ── 한 화면 몫(가상 보유) — 현재·제안·판단·새 돈 칸·세금 쪽 '줄일 자산군'·홈 표 ──
const ROWS = [
  { i: { owner: '본인', grp: '현금', cur: 'KRW', tkr: 'KRW', name: '원화' }, val: 10_000_000 },
  { i: { owner: '본인', grp: '주식', cur: 'USD', tkr: 'NVDA', name: '엔비디아', gain: 4_000_000 }, val: 20_000_000 },
  { i: { owner: '본인', grp: '주식', cur: 'USD', tkr: 'AAPL', name: '애플', c: 'us', gain: -1_000_000 }, val: 30_000_000 },
  { i: { owner: '아내', grp: '주식', cur: 'KRW', tkr: '069500.KS', name: 'KODEX 200', c: 'kr' }, val: 20_000_000 },
  { i: { owner: '아내', grp: '현금', cur: 'USD', tkr: 'USD', name: '달러' }, val: 10_000_000 },
  { i: { owner: '아내', grp: '가상화폐', cur: 'KRW', tkr: 'BTC', name: '비트코인' }, val: 10_000_000 },
]
{
  const X = makeCtx(); X.__rows = ROWS
  const cur = X.mtlCurrent(null)
  assert.equal(cur.total, 100_000_000); assert.deepEqual(J(cur.w), { cash: 10, kr: 20, us: 30, ai: 20, bond: 0, fx: 10, etc: 10 })
  assert.deepEqual(J(X.mtlCurrent('아내').w), { cash: 0, kr: 50, us: 0, ai: 0, bond: 0, fx: 25, etc: 25 })
  X._macroTilt = { base: { 전체: { at: '2026-11-16', w: { cash: 10, kr: 20, us: 30, ai: 20, bond: 0, fx: 10, etc: 10 } } } }
  X._trdMacro = mkMacro('r'); vm.runInContext('_mtlFx = null', X)
  const a = X.mtlAnalysis(null, WED)
  assert.equal(a.ready, true); assert.equal(a.reg.regime, 'r')
  assert.deepEqual(J(a.rows.map(r => [r.k, r.sugg, r.judge])), [['cash', 13.5, 'under'], ['kr', 18.5, 'keep'], ['us', 28.5, 'keep'], ['ai', 17, 'over'], ['bond', 1.5, 'keep'], ['fx', 11, 'keep'], ['etc', 10, 'keep']],
    '2%p 안은 유지(스펙 9-8) — 보유 0% 채권도 늘리는 쪽은 제안한다')
  assert.equal(a.flagged.length, 2); assert.ok(near(a.rows.find(r => r.k === 'ai').diffKrw, 3_000_000))
  // 소유주 범위 — 기준 비중이 없는 사람은 제안을 비운다(지어내지 않는다)
  const w = X.mtlAnalysis('아내', WED)
  assert.equal(w.base, null); assert.equal(w.sug, null); assert.ok(w.rows.every(r => r.judge == null && r.sugg == null))
  // 카드(스펙 8절·9-11·9-13): 핵심 숫자 여섯 칸(자기 날짜·출처), 한국은행 자료가 없으면 둘은 '—', 고지 늘, 매수·매도 지시 없음
  const html = X.mtlCardHtml(null)
  for (const s of ['매크로 비중 제안', '가구 전체', '투자 권유가 아닙니다. 최종 판단은 본인이 합니다.', 'id="fin-nm-cash"', '점검 필요 2개 자산군', '기준 비중 · 11/16 보유 비중을 찍어 둔 값', 'FRED DGS10', 'FRED 목표범위', 'FRED CPIAUCNS', 'Yahoo KRW=X'])
    assert.ok(html.includes(s), s)
  assert.equal((html.match(/class="mtl-num[ "]/g) || []).length, 6)
  assert.equal((html.match(/<b class="cb-num">—<\/b><small>한국은행 ECOS<\/small>/g) || []).length, 2, '한국은행 자료가 없으면 지어내지 않는다')
  assert.doesNotMatch(html + tiltSrc, /인증키를 받으면/, '키를 넣었으니 예전 안내는 없다')
  // 한국은행 자료가 오래되면 칸을 흐리게(값은 그대로, 지어내지 않는다) — 금리 10일, CPI 는 지금보다 석 달 넘게 앞선 달
  {
    const X2 = makeCtx(); X2.__rows = ROWS; X2._macroTilt = X._macroTilt; vm.runInContext('_mtlFx = null', X2)
    X2._trdMacro = { ...mkMacro('r'), krRate: { now: 2.5, date: '2026-11-17', changedAt: null, prev: null, dir: 0 }, krCpi: { month: '2026-10', date: '2026-10-01', index: 117.1, yoy: 2.4, prevYoy: 2.1 } }
    const ok = X2.mtlNumsHtml(X2.mtlAnalysis(null, WED))
    assert.match(ok, /<div class="mtl-num"><span class="mtl-num-name">한국은행 기준금리<\/span><b class="cb-num">2\.50%<\/b><small>11\/17 · 한국은행 ECOS<\/small><small class="mtl-num-x">최근 1년 변화 없음<\/small>/)
    assert.match(ok, /<div class="mtl-num"><span class="mtl-num-name">한국 CPI<\/span><b class="cb-num">2\.40%<\/b>/)
    X2._trdMacro = { ...X2._trdMacro, krRate: { ...X2._trdMacro.krRate, date: '2026-11-05' }, krCpi: { ...X2._trdMacro.krCpi, month: '2026-08' } }
    const old = X2.mtlNumsHtml(X2.mtlAnalysis(null, WED))
    assert.match(old, /<div class="mtl-num is-off"><span class="mtl-num-name">한국은행 기준금리<\/span><b class="cb-num">2\.50%<\/b><small>11\/5 · 한국은행 ECOS<\/small><small class="mtl-num-x">자료가 오래됨<\/small>/)
    assert.match(old, /<div class="mtl-num is-off"><span class="mtl-num-name">한국 CPI<\/span><b class="cb-num">2\.40%<\/b><small>8월분 · 한국은행 ECOS<\/small><small class="mtl-num-x">새 달 자료가 들어오지 않음<\/small>/)
    assert.equal(X2.mtlMonthsBehind('2026-10', WED), 1); assert.equal(X2.mtlMonthsBehind('2026-08', WED), 3); assert.equal(X2.mtlMonthsBehind('x', WED), Infinity)
  }
  assert.match(html, /mtl-j is-over">과다<\/em><small title="제안보다 ₩3,000,000 많음">₩3,000,000<\/small>/)
  assert.match(html, /mtl-j is-under">부족/)
  assert.doesNotMatch(html + tiltSrc, /매수하세요|매도하세요|사세요|파세요|사십시오|파십시오/, '지시 문구 없음')
  assert.match(X.mtlCardHtml('아내'), /기준 비중이 없어 제안·기울기·판단을 비웠습니다/)
  // 설정 오류면 제안 없이 이유만
  X._macroTilt = { ...X._macroTilt, cfg: { regime: { r: { cash: 4 } } } }
  const bad = X.mtlAnalysis(null, WED)
  assert.equal(bad.sug, null); assert.match(X.mtlCardHtml(null), /설정 오류로 제안하지 않았습니다 — 불리 국면 기울기 합계 \+0\.5%p/)
  X._macroTilt = { base: X._macroTilt.base }
  // 세금 화면 '줄일 때 세금이 적은 순서' — 제안에서 과다인 자산군만(현금·외화는 뺀다), 금액 = 현재 − 제안
  let got = null; X.finTaxAwareSellHtml = (reduce, rows, ownerF, why) => { got = { reduce, rows, ownerF, why }; return 'TSELL' }
  assert.equal(X.mtlTaxSellHtml(null), 'TSELL')
  assert.deepEqual(J(got.reduce.map(r => [r.key, Math.round(r.amount)])), [['ai', 3_000_000]])
  assert.deepEqual(J(got.rows.map(r => [r.i.tkr, r.cls, r.val, r.gain])), [['NVDA', 'ai', 20_000_000, 4_000_000], ['AAPL', 'us', 30_000_000, -1_000_000], ['069500.KS', 'kr', 20_000_000, 0], ['BTC', 'etc', 10_000_000, 0]])
  X.mtlTaxSellHtml('아내'); assert.deepEqual(J(got.reduce), []); assert.match(got.why, /기준 비중을 찍으면/)
  // 홈 '자산 배분' — 지금 막대 + 제안 눈금, 2%p 넘게 다르면 주황
  const dash = X.mtlDashAllocHtml(null)
  assert.equal((dash.match(/pro-chip is-warn/g) || []).length, 2); assert.match(dash, /세로선 = 매크로 제안\(불리 국면\)[^<]*점검 2개/)
  assert.match(dash, /switchView\('rebal2'\)/)
}

// ── 기준 비중 찍기(고친 곳 ②) — 처음 볼 때 자동(보유가 있는데 기준이 없는 범위만), '다시 찍기'는 모든 범위 ──
{
  const tick = () => new Promise(r => setTimeout(r, 0))
  const X = makeCtx(); X.__rows = ROWS
  X._kvLoadState = { ext: 'ready', assets: 'ready' }; X._dataFreshness = {}
  X.pfolioData = [{ qty: 1, grp: '주식', curP: 0 }, { qty: 1, grp: '현금', curP: 0 }]
  X._macroTilt = { base: { 전체: { at: '2026-11-16', w: { cash: 10, kr: 20, us: 30, ai: 20, bond: 0, fx: 10, etc: 10 } } } }
  X.mtlAutoBase(); await tick(); await tick()
  assert.equal(X.__saves, undefined, '이번 세션에 시세를 확인하기 전 0원 종목이 있으면 기다린다(0원으로 찍히면 비중이 틀린다)')
  X.pfolioData[0].curP = 100
  X.mtlAutoBase(); await tick(); await tick()
  assert.equal(X.__saves, 1)
  assert.deepEqual(Object.keys(X._macroTilt.base).sort(), ['본인', '아내', '전체'].sort(), '없던 범위만 채운다')
  assert.equal(X._macroTilt.base.전체.at, '2026-11-16', '있던 기준은 그대로')
  assert.deepEqual(J(X._macroTilt.base.아내.w), { cash: 0, kr: 50, us: 0, ai: 0, bond: 0, fx: 25, etc: 25 })
  X.mtlAutoBase(); await tick(); await tick(); assert.equal(X.__saves, 1, '빠진 범위가 없으면 저장하지 않는다')
  await X.mtlRebase()
  assert.equal(X.__saves, 2); assert.notEqual(X._macroTilt.base.전체.at, '2026-11-16', '다시 찍기는 모든 범위')
  // 저장 실패면 되돌린다(되돌리기를 저장 함수가 이미 했으면 그대로)
  X.saveExtDataToKV = async () => ({ ok: false }); const before = J(X._macroTilt)
  assert.equal(await X.mtlSaveBase(), false); assert.deepEqual(J(X._macroTilt), before)
  // 불러오기 전에는 쓰지 않는다
  X._kvLoadState = { ext: 'pending', assets: 'ready' }; assert.equal(await X.mtlSaveBase(), false)
}

// ── 저장 형식 정규화(core/stored-data.js) ──
{
  const stored = read('core/stored-data.js')
  const S = vm.createContext({ OWNERS })
  vm.runInContext('const _STORED_TEXT_LIMIT=160;' + ['_boundedStoredText', '_safeStoredNumber', '_isStoredDateKey', '_normalizeMacroTilt'].map(f => fnSrc(stored, f)).join('\n'), S)
  for (const v of [null, [], 'x', {}, { base: [], cls: 'x' }]) assert.equal(S._normalizeMacroTilt(v), null)
  const n = J(S._normalizeMacroTilt({
    base: { 전체: { at: '2026-12-10', w: { cash: '10', kr: 20, us: 30, ai: 20, bond: 10, fx: 10, etc: 0, zzz: 5 } }, 남: { w: { cash: 100 } }, 아내: { at: 'bad', w: { cash: 150 } } },
    cls: { nvda: 'ai', 'A B': 'us', TLT: 'xx', '005930': 'ai' },
    cfg: { minMove: '3', confirmN: 99, regime: { g: { cash: -3, foo: 1 } }, trig: { t10: { cash: '2' } }, bogus: 1 },
  }))
  assert.deepEqual(n.base, { 전체: { at: '2026-12-10', w: { cash: 10, kr: 20, us: 30, ai: 20, bond: 10, fx: 10, etc: 0 } }, 아내: { at: '', w: { cash: 100, kr: 0, us: 0, ai: 0, bond: 0, fx: 0, etc: 0 } } })
  assert.deepEqual(n.cls, { NVDA: 'ai', '005930': 'ai' })
  assert.deepEqual(n.cfg, { confirmN: 10, minMove: 3, regime: { g: { cash: -3 } }, trig: { t10: { cash: 2 } } })
}

// ── 연결 — 저장·화면·순서 ──
{
  const ext = read('core/ext-data.js'), html = read('index.html'), tax = read('pages/tax.js'), all = readSource('cobalt.js')
  assert.match(ext, /function _extSnapshot[\s\S]*macroTilt:window\._macroTilt\|\|null\}\);/, '되돌리기 기준에 macroTilt')
  assert.match(ext, /window\._macroTilt=d\.macroTilt\|\|null;/, '_extRestore')
  assert.match(ext, /macroTilt: window\._macroTilt \|\| null,/, '저장 payload')
  assert.match(ext, /objectFields=\[[^\]]*'macroTilt'/, '불러올 때 형식 검사')
  assert.match(ext, /window\._macroTilt=_normalizeMacroTilt\(normalized\.macroTilt\);/, '불러올 때 정규화')
  assert.match(read('core/startup.js'), /window\._macroTilt = window\._macroTilt \|\| null;/)
  const at = f => html.indexOf(`src="${f}`)
  assert.ok(at('pages/bank-import.js') < at('pages/macro-tilt.js') && at('pages/macro-tilt.js') < at('cobalt.js'), 'cobalt.js 앞에서 로드')
  // 리밸런싱: 목표 비중 카드·대표 자산 배분 비교는 없앴고 매크로 제안 + 계좌 배치 진단
  const code = t => t.split('\n').filter(l => !l.trim().startsWith('//')).join('\n')
  assert.doesNotMatch(code(fin), /목표 비중과 리밸런싱|finPortfolioReferences|finRebalBulletHtml|finTargetAutoSave|fin-target-inputs|fin-bullet/)
  assert.match(fin, /el\.innerHTML=rebalance\?`\$\{finMobileNote\('기준 비중 다시 찍기·분류 고치기'\)\}\s*\$\{typeof mtlCardHtml==='function'\?mtlCardHtml\(ownerF\):''\}[\s\S]*계좌 배치 진단/)
  assert.doesNotMatch(fin.slice(fin.indexOf('function cbRenderPlan('), fin.indexOf('function finNewMoneyBarHtml(')), /finTaxAwareSellHtml/, '줄일 때 세금 순서는 리밸런싱에 없다')
  // 세금 화면으로 옮김(2026-12-10 사용자) — 손실 상계 후보 옆 같은 줄 카드(같은 날 '합치도록해' → '쪼개봐 같은 줄에서')
  assert.match(tax, /\$\{cbTaxSellRowHtml\(harvestRows, typeof mtlTaxSellHtml==='function'\?mtlTaxSellHtml\(_cbTaxOwner==='전체'\?null:_cbTaxOwner\):'', _cbTaxOwner==='전체'\?'가구 전체':_cbTaxOwner\)\}/)
  // 홈: 자산 배분·확인할 것이 매크로 제안 기준
  assert.match(cobalt, /cbProHead\('매크로 자산군','제안 대비'[^)]*\)\}\$\{typeof mtlDashAllocHtml==='function'\?mtlDashAllocHtml\(ownerF\):''\}/)
  assert.match(cobalt, /mtlAnalysis\(ownerF\)\.flagged\.length[\s\S]{0,120}비중 점검 \$\{out\}개 자산군[\s\S]{0,40}switchView\('rebal2'\)/)
  assert.doesNotMatch(cobalt, /function cbDashAllocHtml|fin-target-inputs/)
  // 매크로 자료가 도착하면 이 세 화면도 다시 그린다
  assert.match(all, /function trdRerender\(\)\{[\s\S]{0,400}v==='rebal2'[\s\S]{0,80}v==='cdash'[\s\S]{0,80}v==='tax2'/)
  // 원/달러는 차트 공부와 같은 일봉 경로(Yahoo KRW=X)
  assert.match(tiltSrc, /authFetch\('\/api\/price\?type=ohlcv&tkr=KRW%3DX&range=1mo'\)/)
}
console.log('test_macro_tilt: ok')
