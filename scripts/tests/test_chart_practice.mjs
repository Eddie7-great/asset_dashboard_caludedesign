#!/usr/bin/env node
// 차트 공부 2026-12-05 사용자 결정 — 관심 종목·내 보유 점검표·내 매매 복기(매수·매도 창 기록)·차트 연습(무작위·패턴)과
// 투자 시뮬레이터 합치기(리밸런싱 '새 돈 배분'·목표 아래 은퇴 자금)의 계산·저장·연결을 고정한다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { readSource } from './_source.mjs'

const src = readSource('cobalt.js'), script = readSource('script.js')
const read = rel => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')
const fnSrc = (s, name) => { const a = s.indexOf(`function ${name}(`); assert.ok(a >= 0, name); let d = 0; for (let j = s.indexOf('{', s.indexOf(')', a)); j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return s.slice(a, j + 1) } }
const constSrc = (s, name) => { const m = s.match(new RegExp(`const ${name} *= *[^\\n]*;`)); assert.ok(m, name); return m[0] }
const plain = x => JSON.parse(JSON.stringify(x))
const ctx = vm.createContext({})
for (const c of ['CHS_MA_N', 'CHS_PRAC', 'CHS_MY_AFTER']) vm.runInContext(constSrc(src, c), ctx)
for (const f of ['chsSma', 'chsEma', 'chsRsi', 'chsMacd', 'chsPivots', 'chsBarAt', 'chsPeriodKey', 'chsApiTkr', 'chsQuickRead', 'chsPatCfg', 'chsPatterns', 'chsPatOutcome',
  'chsPracCalls', 'chsPracDir', 'chsPracGrade', 'chsMyNo', 'chsMyTrades', 'chsMyAfter', 'chsMyLook']) vm.runInContext(fnSrc(src, f), ctx)

// 일봉 만들기 — 종가 배열에서(하루 86400초)
const mk = closes => closes.map((c, i) => ({ t: Date.UTC(2025, 0, 1) / 1000 + i * 86400, o: c, h: c * 1.01, l: c * 0.99, c, v: 1000 }))
const lerp = pts => { const out = []; for (let k = 0; k < pts.length - 1; k++) { const [a, va] = pts[k], [b, vb] = pts[k + 1]; for (let i = a; i < b; i++) out.push(va + (vb - va) * (i - a) / (b - a)) } out.push(pts[pts.length - 1][1]); return out }

// ── 한 줄 읽기 — '읽는 법' 판단 기준 그대로 ──
const up = mk(Array.from({ length: 260 }, (_, i) => 100 + i))
const q = ctx.chsQuickRead(up)
assert.equal(q.trend, 'up', '오르기만 하면 이동평균 넷 모두 위')
assert.ok(q.rsi > 70, '계속 오르면 RSI 과열')
assert.ok(q.ma200 > 0)
assert.deepEqual(plain(ctx.chsPracCalls(q)), { trend: 'up', rsi: 'down', macd: q.macdUp ? 'up' : 'down' }, 'RSI 70 이상은 내림 쪽')
assert.equal(ctx.chsQuickRead(mk([1])), null)
assert.equal(ctx.chsPracDir(3.1), 'up'); assert.equal(ctx.chsPracDir(-3.1), 'down'); assert.equal(ctx.chsPracDir(3), 'flat', '±3% 안은 옆으로')

// ── 무작위 문제 채점 — 가린 20봉 뒤 종가, 지표는 가린 날까지 ──
const g = ctx.chsPracGrade(up, 230, 'up')
assert.equal(g.actual, 'up'); assert.equal(g.ok, true)
assert.ok(Math.abs(g.pct - ((350 / 330 - 1) * 100)) < 1e-9, '가린 날 종가 대비 20봉 뒤 종가')
assert.equal(g.hi.i, 250, '가린 구간 최고가'); assert.equal(g.lo.i, 231)
assert.equal(ctx.chsQuickRead(up.slice(0, 231)).price, 330, '지표는 가린 날까지의 봉으로만')

// ── 패턴 찾기 — 쌍바닥: 내려와서 두 저점(3% 안) 사이 고점이 목선 ──
const db = mk(lerp([[0, 140], [60, 100], [85, 120], [110, 101], [140, 150], [170, 150]]))
const pats = ctx.chsPatterns(db).filter(p => p.k === 'db')
assert.equal(pats.length, 1, '쌍바닥 하나')
const p = pats[0]
assert.deepEqual(plain(p.pts), [60, 110]); assert.equal(p.cut, 115, '문제 시점 = 둘째 저점 + 오른쪽 5봉')
assert.ok(Math.abs(p.neck - 120 * 1.01) < 1e-9, '목선 = 두 저점 사이 고가')
const o = ctx.chsPatOutcome(db, p)
assert.equal(o.cls, 'brk', '20봉 안에 종가가 목선 위')
assert.ok(Math.abs(o.target - (p.neck + (p.neck - p.ext))) < 1e-9, '교과서 목표 = 목선 + 깊이')
assert.equal(ctx.chsPatOutcome(db.slice(0, 130), p), null, '뒤 20봉이 없으면 채점 안 함')
// 거울상 — 쌍봉
const dt = mk(lerp([[0, 60], [60, 100], [85, 80], [110, 99], [140, 50], [170, 50]]))
const pd = ctx.chsPatterns(dt).find(x => x.k === 'dt')
assert.ok(pd && pd.dir === -1); assert.equal(ctx.chsPatOutcome(dt, pd).cls, 'brk')
// 역머리어깨 — 가운데 저점이 양옆보다 낮음
const ihs = mk(lerp([[0, 130], [30, 100], [50, 115], [75, 90], [100, 116], [125, 101], [175, 140]]))
const pi = ctx.chsPatterns(ihs).find(x => x.k === 'ihs')
assert.ok(pi, '역머리어깨'); assert.deepEqual(plain(pi.pts), [30, 75, 125])
// 모양이 없으면 없음
assert.equal(ctx.chsPatterns(up).length, 0)

// ── 내 매매 — 이 종목만, 소유주 범위, 날짜 순 번호, 20거래일 뒤 ──
const log = [
  { id: 'b', date: '2025-02-10', side: 'sell', owner: '아내', tkr: 'NVDA', qty: 1 },
  { id: 'a', date: '2025-01-21', side: 'buy', owner: '본인', tkr: 'nvda ', qty: 2 },
  { id: 'c', date: '2025-01-25', side: 'buy', owner: '본인', tkr: 'AAPL', qty: 1 },
]
const mine = ctx.chsMyTrades('NVDA', null, log)
assert.deepEqual(mine.map(r => r.id + r.no), ['a①', 'b②'], '티커는 대문자·공백 무시, 날짜 순 번호')
assert.deepEqual(ctx.chsMyTrades('NVDA', '아내', log).map(r => r.id), ['b'], '소유주 버튼 범위')
const after = ctx.chsMyAfter(up, '2025-01-21')
assert.equal(after.done, true); assert.equal(after.days, 20)
assert.ok(Math.abs(after.pct - ((140 / 120 - 1) * 100)) < 1e-9, '그날 종가 대비 20거래일 뒤')
assert.equal(ctx.chsMyAfter(up, '2025-09-15').done, false, '아직 20거래일이 안 됨')
assert.equal(ctx.chsMyAfter(up, '2030-01-01'), null)
assert.equal(ctx.chsMyLook({ side: 'sell' }, { done: true, pct: 3 }), '판 뒤 더 오름 — 일찍 판 셈')

// ── 매수·매도 창 → 내 매매 기록 ──
const hold = read('core/holdings.js'), stored = read('core/stored-data.js'), ext = read('core/ext-data.js')
const c2 = vm.createContext({})
vm.runInContext(fnSrc(hold, 'tradeLogEntry'), c2)
const e = c2.tradeLogEntry({ owner: '본인', tkr: 'NVDA', name: 'NVIDIA', acc: '일반', cur: 'USD', grp: '주식' }, { side: 'sell', qty: 3, price: 266.6, date: '2026-10-14', reason: ' RSI 72 ' })
assert.equal(e.side, 'sell'); assert.equal(e.qty, 3); assert.equal(e.price, 266.6); assert.equal(e.reason, 'RSI 72'); assert.equal(e.cur, 'USD')
assert.equal(c2.tradeLogEntry({ owner: '본인', tkr: 'A' }, { side: 'buy', qty: 0, date: '2026-10-14' }), null, '수량 없으면 기록 안 함')
assert.match(hold, /function submitTrade\(\)[\s\S]*tradeLogEntry\(item,[\s\S]*window\._tradeLog=\[\.\.\.\(window\._tradeLog\|\|\[\]\),logRow\][\s\S]*saveMonthlyPL\(\);\}\n  else if\(logRow\) saveExtDataToKV\(\);/, '저장할 때 기록 — 실현손익 저장이 ext 를 함께 싣는다')
assert.match(read('index.html'), /id="trade-reason"[^>]*maxlength="200"/, '매수·매도 창의 이유 칸')
// 정규화 — 잘못된 줄은 버린다
const c3 = vm.createContext({ OWNERS: ['본인', '아내', '자녀1', '아버지'] })
for (const f of ['_boundedStoredText', '_safeStoredNumber', '_normalizeTradeLog', '_normalizeWatchlist']) vm.runInContext(fnSrc(stored, f), c3)
vm.runInContext('const _STORED_TEXT_LIMIT=500;' + constSrc(stored, 'TRADE_LOG_MAX') + constSrc(stored, 'WATCHLIST_MAX'), c3)
const tl = plain(c3._normalizeTradeLog([{ id: 'x', date: '2026-01-02', side: 'buy', owner: '본인', tkr: 'A', qty: 1, price: 5 }, { date: 'bad', side: 'buy', owner: '본인', tkr: 'A', qty: 1 }, { id: 'y', date: '2026-01-01', side: 'hold', owner: '본인', tkr: 'A', qty: 1 }, { id: 'z', date: '2026-01-01', side: 'sell', owner: '남', tkr: 'A', qty: 1 }]))
assert.deepEqual(tl.map(r => r.id), ['x'])
const wl = plain(c3._normalizeWatchlist([{ t: 'nvda', name: 'N', memo: '피벗' }, { t: 'NVDA' }, { t: 'A B' }, { t: '005380' }]))
assert.deepEqual(wl.map(w => w.t), ['NVDA', '005380'], '같은 티커는 하나, 이상한 글자 거부'); assert.equal(wl[0].memo, '피벗')
for (const k of ['tradeLog', 'watchlist']) {
  assert.match(ext, new RegExp(`function _extSnapshot[\\s\\S]*${k}:window\\._${k}`), `_extSnapshot 에 ${k}`)
  assert.match(ext, new RegExp(`window\\._${k}=d\\.${k}`), `_extRestore 에 ${k}`)
  assert.match(ext, new RegExp(`${k}: window\\._${k} \\|\\| \\[\\]`), `저장 payload 에 ${k}`)
  assert.match(ext, new RegExp(`arrayFields=\\[[^\\]]*'${k}'`), `로드 arrayFields 에 ${k}`)
}

// ── 화면 연결 ──
assert.match(src, /el\.innerHTML = `\$\{chsWatchHtml\(\)\}<div class="cb-panel chs-panel\$\{_chsMeasureOn\?/, '지켜보는 종목은 차트 공부 맨 위')
assert.match(src, /\['ev','실적·옵션'\],\['my','내 매매'\]\]/, "겹쳐 그리기에 '내 매매'")
assert.match(src, /function cbRenderChart\(\)\{\n  const el = [^\n]*\n  chsMeasureBind\(\);\n  if \(_chsPrac\)\{ chsPracRender\(el\); chsMeasureDraw\(\); return; \}/, '연습 중에는 연습 화면')
assert.match(src, /if \(typeof _chsPrac!=='undefined'\) _chsPrac=null;/, '다른 화면으로 가면 연습을 끝낸다(cbResetViewState)')
assert.match(src, /chsPracRender[\s\S]*show:\{\.\.\._chsShow, ev:false, my:false\}/, '연습 중에는 오늘 기준 옵션·내 매매를 그리지 않는다(답을 엿보지 않게)')
assert.match(src, /chsWatchHtml[\s\S]*_scr===undefined && !_scrBusy\) scrLoad\(\)/, '종목 찾기 목록을 불러오는 중이면 다시 부르지 않는다(무한 반복 방지)')

// ── 배치 — 같은 함수로 예시·통계 ──
const build = read('scripts/screener_build.mjs')
assert.match(build, /\['chsPivots', 'chsPatCfg', 'chsPatterns', 'chsPatOutcome'\]\.map\(n => fnSrc\(chart, n\)\)/, '배치는 화면의 패턴 함수를 그대로 꺼낸다')
const wf = read('.github/workflows/screener.yml')
assert.match(wf, /git add data\/screener\.json data\/patterns\.json/)
assert.match(wf, /- 'pages\/chart-study\.js'/, '패턴 규칙이 바뀌면 다시 돈다')
const pd2 = JSON.parse(read('data/patterns.json'))
assert.ok(Array.isArray(pd2.items) && pd2.items.length > 100, '예시 목록')
for (const k of ['db', 'dt', 'hs', 'ihs']) { const s = pd2.stats[k]; assert.ok(s && s.n > 0 && s.brk <= s.n && s.hit <= s.brk, `${k} 통계`) }
assert.ok(pd2.items.every(x => /^\d{4}-\d{2}-\d{2}$/.test(x.d) && ['db', 'dt', 'hs', 'ihs'].includes(x.k)))

// ── 투자 시뮬레이터 합치기 ──
const nav = read('navigation.js'), fin = read('finance.js')
assert.doesNotMatch(nav, /\['sim2','투자 시뮬레이터'\]/, '투자 계획 세부 메뉴에서 뺐다')
assert.match(nav, /id==='sim2'\?'rebal2'/, '예전 주소는 리밸런싱으로')
assert.match(fin, /simCalculate\(cur,w,\(Number\(_finNewMoney\.monthly\)\|\|0\)\*10000,_finNewMoney\.months,'gap'\)/, "새 돈 배분은 시뮬레이터의 '부족한 비중 우선' 계산 그대로")
assert.match(fin, /\$\{finRetireHtml\(\)\}/, '목표 화면 아래 은퇴 자금')
assert.match(src, /_cobaltActive==='plan2'&&document\.activeElement[\s\S]{0,80}closest\('\.fin-retire'\)\) retUpdate\(\);/, '입력 중 시세 갱신은 결과만')
console.log('PASS 차트 공부 관심 종목·내 매매·차트 연습 · 시뮬레이터 합치기')
