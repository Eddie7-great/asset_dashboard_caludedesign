#!/usr/bin/env node
// 국내 실적(OpenDART, scripts/dart.mjs — 2026-12-07 사용자 결정) — 보고서 칸 고르기·분기 맞추기(4분기 = 연간 − 3분기 누계)·
// 3년 연평균·화면 모양, 배치가 실적 파일을 이어 쓰는 규칙, 화면이 그 파일을 읽는지 확인한다. 네트워크는 쓰지 않는다(손으로 만든 응답).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { amt, pickRow, reportFacts, dartQuarters, dartEarnings, unzipFirst, parseCorpCodes, acntAllUrl, DART_STOP } from '../dart.mjs'
import { compactEarnings, refreshEarnings } from '../screener_kr_build.mjs'
import { loadRules } from '../screener_build.mjs'

const read = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')

// ── 금액 ──
assert.equal(amt('1,234,567'), 1234567); assert.equal(amt('-3,210'), -3210); assert.equal(amt(''), null); assert.equal(amt('-'), null); assert.equal(amt(undefined), null)

// ── 보고서 줄(DART 응답 모양) ──
const row = (sj, id, nm, o, ord = 1) => ({ sj_div: sj, account_id: id, account_nm: nm, ord: String(ord), thstrm_amount: o.cur ?? '', thstrm_add_amount: o.add ?? '', frmtrm_q_amount: o.prevQ ?? '', frmtrm_add_amount: o.prevAdd ?? '', frmtrm_amount: o.prev ?? '', bfefrmtrm_amount: o.prev2 ?? '' })
// 분기 보고서: 이번 3개월·누계·전년 같은 3개월·전년 누계
const qRep = (eps, rev, ni) => [
  row('BS', 'ifrs-full_Assets', '자산총계', { cur: '9,999' }),
  row('IS', 'ifrs-full_Revenue', '매출액', rev, 1),
  row('IS', 'ifrs-full_ProfitLoss', '분기순이익', { cur: '1' }, 20),
  row('IS', 'ifrs-full_ProfitLossAttributableToOwnersOfParent', '지배기업 소유주지분', ni, 21),
  row('IS', 'ifrs-full_BasicEarningsLossPerShare', '기본주당이익', eps, 30),
  row('IS', 'ifrs-full_DilutedEarningsLossPerShare', '희석주당이익', { cur: '1' }, 31),
]
const f = reportFacts(qRep({ cur: '1,000', add: '2,500', prevQ: '800', prevAdd: '2,000' }, { cur: '10,000', add: '25,000', prevQ: '9,000', prevAdd: '21,000' }, { cur: '1,200' }))
assert.deepEqual([f.eps.cur, f.eps.add, f.eps.prevQ, f.eps.prevAdd], [1000, 2500, 800, 2000], '기본주당이익 줄(희석이 아니라)')
assert.equal(f.ni.cur, 1200, '순이익은 지배기업 소유주 몫이 먼저')
assert.equal(f.rev.prevQ, 9000)
// 접두사가 다른 해(ifrs_)·이름으로만 찾는 회사·포괄손익계산서만 있는 회사
assert.equal(pickRow([row('CIS', 'ifrs_BasicEarningsLossPerShare', '기본주당이익', { cur: '5' })], ['BasicEarningsLossPerShare']).thstrm_amount, '5', '옛 접두사(ifrs_)와 포괄손익계산서')
assert.equal(pickRow([row('IS', '-표준계정코드 미사용-', '영업수익', { cur: '7' })], ['Revenue'], ['영업수익']).thstrm_amount, '7', '표준 이름이 없으면 계정 이름으로')
assert.equal(pickRow([row('BS', 'ifrs-full_Revenue', '매출액', { cur: '7' })], ['Revenue']), null, '재무상태표 줄은 보지 않는다')
const ownerless = reportFacts([row('IS', 'ifrs-full_ProfitLoss', '당기순이익', { cur: '300' })])
assert.equal(ownerless.ni.cur, 300, '소유주 몫 줄이 없으면 당기순이익')

// EPS 를 나눠 적는 회사 — 계속영업 + 중단영업, 보통주 줄, 표준 이름 없는 '보통주기본/희석주당순이익'
const split = reportFacts([
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromContinuingOperations', '계속영업기본주당이익', { cur: '1,000', prevQ: '900' }, 1),
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromDiscontinuedOperations', '중단영업기본주당이익', { cur: '-100', prevQ: '' }, 2),
  row('CIS', 'ifrs-full_DilutedEarningsLossPerShareFromContinuingOperations', '계속영업희석주당이익', { cur: '1' }, 3),
])
assert.deepEqual([split.eps.cur, split.eps.prevQ], [900, 900], '계속영업 + 중단영업(빈칸은 0)')
const pref = reportFacts([
  row('CIS', 'ifrs-full_BasicEarningsLossPerSharePreferredStockFromContinuingOperations', '구형우선주기본주당이익', { cur: '9' }, 1),
  row('CIS', 'ifrs-full_BasicEarningsLossPerShareFromContinuingOperations', '보통주기본주당이익', { cur: '300' }, 3),
])
assert.equal(pref.eps.cur, 300, '우선주 줄이 아니라 보통주 줄')
const lg = reportFacts([
  row('IS', '-표준계정코드 미사용-', '구형우선주기본/희석주당순이익', { cur: '1' }, 1),
  row('IS', '-표준계정코드 미사용-', '보통주기본/희석주당순이익', { cur: '2,500' }, 2),
])
assert.equal(lg.eps.cur, 2500, "표준 이름이 없으면 '보통주'와 '기본'이 든 계정 이름")
assert.equal(reportFacts([row('IS', 'x', '희석주당이익', { cur: '5' })]).eps, null, '희석만 있으면 고르지 않는다')

// ── 분기 맞추기 ──
const Q = (epsNow, epsPrev, revNow, revPrev, niNow, extra = {}) => reportFacts(qRep({ cur: String(epsNow), prevQ: String(epsPrev), ...(extra.eps || {}) }, { cur: String(revNow), prevQ: String(revPrev), ...(extra.rev || {}) }, { cur: String(niNow) }))
const FY = (eps, rev, ni) => reportFacts([
  row('IS', 'ifrs-full_Revenue', '매출액', rev, 1),
  row('IS', 'ifrs-full_ProfitLossAttributableToOwnersOfParent', '지배기업', ni, 2),
  row('IS', 'ifrs-full_BasicEarningsLossPerShare', '기본주당이익', eps, 3),
])
const reports = {
  2026: { Q1: Q(500, 250, 5000, 4000, 400), H1: Q(600, 300, 6000, 4500, 480), Q3: Q(900, 400, 8000, 5000, 720, { eps: { add: '2,000', prevAdd: '950' }, rev: { add: '19,000', prevAdd: '13,500' } }) },
  2025: {
    Q1: Q(250, 200, 4000, 3800, 200), H1: Q(300, 280, 4500, 4200, 240), Q3: Q(400, 300, 5000, 4400, 320, { eps: { add: '950', prevAdd: '780' }, rev: { add: '13,500', prevAdd: '12,400' } }),
    FY: FY({ cur: '1,400', prev: '1,100', prev2: '900' }, { cur: '19,000', prev: '17,000', prev2: '15,000' }, { cur: '1,100' }),
  },
  2024: { FY: FY({ cur: '1,100', prev: '900', prev2: '700' }, { cur: '17,000', prev: '15,000', prev2: '12,000' }, { cur: '880' }) },
}
const qs = dartQuarters(reports)
assert.deepEqual(qs.map(q => q.date), ['2026-09-30', '2026-06-30', '2026-03-31', '2025-12-31', '2025-09-30', '2025-06-30', '2025-03-31'], '최근 분기가 앞, 4분기 포함')
assert.deepEqual(qs.map(q => q.period), ['Q3', 'Q2', 'Q1', 'Q4', 'Q3', 'Q2', 'Q1'])
assert.equal(qs[0].epsGrowth, 125, '3분기 EPS 900 vs 전년 같은 분기 400 → +125%')
assert.ok(Math.abs(qs[0].revGrowth - 60) < 1e-9)
assert.ok(Math.abs(qs[0].margin - 9) < 1e-9, '순이익 720 ÷ 매출 8000')
const q4 = qs[3]
assert.equal(q4.eps, 450, '4분기 EPS = 연간 1400 − 3분기 누계 950')
assert.equal(q4.epsGrowth, (450 / (1100 - 780) - 1) * 100, '전년 4분기 = 전년 연간 − 전년 3분기 누계')
assert.equal(q4.revGrowth, (5500 / (17000 - 12400) - 1) * 100)
assert.equal(q4.margin, null, '4분기 순이익을 계산할 3분기 누계가 없으면 이익률은 빈칸')
assert.ok(q4.derived && !qs[0].derived, '4분기는 계산값 표시')
// 전년 값이 적자(0 이하)면 증가율 없음
assert.equal(dartQuarters({ 2026: { Q1: Q(100, -50, 10, 5, 1) } })[0].epsGrowth, null)

// ── 화면 모양 ──
const E = dartEarnings(reports, '2026-12-07')
assert.equal(E.success, true); assert.equal(E.source, 'DART'); assert.equal(E.fs, 'CFS')
assert.equal(E.annual.eps3y, (Math.pow(1400 / 700, 1 / 3) - 1) * 100, '3년 연평균 = 최근 사업보고서 당기 vs 한 해 전 사업보고서의 전전기')
assert.equal(E.annual.rev3y, (Math.pow(19000 / 12000, 1 / 3) - 1) * 100)
assert.equal(dartEarnings(reports, '2027-06-01').error, 'dart_stale', '최근 분기가 200일보다 오래되면 쓰지 않는다')
assert.equal(dartEarnings({}, '2026-12-07').error, 'dart_no_quarters')
const R = loadRules()
const ern = R.trdEarnings(E)
assert.equal(ern.src, 'DART', '화면 실적 신호가 출처를 DART 로 안다')
assert.equal(ern.light, 'g', '+125% · 매출 +60% · 3년 연 +26% → 초록')
assert.match(ern.text, /^분기 EPS \+125% · 매출 \+60% · 3년 연 \+26%/)
assert.match(R.trdEarnSrcTip(ern), /DART/)
// 파일에 두는 모양(소수 1자리)도 화면이 같은 판정
const C = compactEarnings(E)
assert.equal(C.quarters[3].epsGrowth, 40.6); assert.equal(R.trdEarnings(C).light, 'g')
assert.equal(compactEarnings({ success: false }), null)

// ── zip·회사 고유번호 ──
const xml = '<?xml version="1.0" encoding="UTF-8"?><result><list><corp_code>00126380</corp_code><corp_name>삼성전자</corp_name><stock_code>005930</stock_code></list><list><corp_code>00999999</corp_code><corp_name>비상장</corp_name><stock_code> </stock_code></list></result>'
const raw = Buffer.from(xml), comp = zlib.deflateRawSync(raw), name = Buffer.from('CORPCODE.xml')
const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt16LE(name.length, 26)
const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(8, 10); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(0, 42)
const cdOff = lh.length + name.length + comp.length
const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt32LE(cd.length + name.length, 12); eo.writeUInt32LE(cdOff, 16)
const zip = Buffer.concat([lh, name, comp, cd, name, eo])
assert.equal(unzipFirst(zip).toString(), xml, 'zip 한 파일을 표준 라이브러리로 푼다')
const m = parseCorpCodes(xml)
assert.equal(m.get('005930'), '00126380'); assert.equal(m.size, 1, '상장 회사만')
assert.match(acntAllUrl('K', '00126380', 2026, '11014', 'CFS'), /fnlttSinglAcntAll\.json\?crtfc_key=K&corp_code=00126380&bsns_year=2026&reprt_code=11014&fs_div=CFS$/)
assert.ok(DART_STOP.has('020') && DART_STOP.has('010') && !DART_STOP.has('013'), '하루 한도·키 문제면 멈추고, 자료 없음(013)은 계속')

// ── 배치: 키가 없으면 보관한 것만, 차례인 종목만 받고, 멈추면 나머지는 보관값 ──
const log = () => {}
const now = Date.UTC(2026, 11, 7, 8, 0)
const prev = { '005930': { at: '2026-12-06', E: C, err: null }, '000660': { at: '2026-11-20', E: C, err: null }, '035420': { at: '2026-12-06', E: null, err: 'dart_no_quarters' } }
delete process.env.DART_API_KEY
let out = await refreshEarnings(['005930', '000660', '035420'], prev, now, log)
assert.equal(out.rows['005930'].E.source, 'DART'); assert.equal(out.stat.fetched, 0, '키가 없으면 받지 않는다')
process.env.DART_API_KEY = 'test-key'
const asked = []
out = await refreshEarnings(['005930', '000660', '035420', '999999'], prev, now, log, {
  corpMap: async () => new Map([['005930', '1'], ['000660', '2'], ['035420', '3']]),
  company: async (key, cc) => { asked.push(cc); return { E, fs: 'CFS', calls: 8 } },
})
assert.deepEqual(asked.sort(), ['2'], '7일 지난 종목만 다시(실패는 3일 뒤라 아직), 처음 보는 999999 는 DART 회사 목록에 없음')
assert.equal(out.rows['999999'].err, 'dart_no_corp')
assert.equal(out.rows['000660'].at, '2026-12-07')
out = await refreshEarnings(['000660', '123456'], {}, now, log, {
  corpMap: async () => new Map([['000660', '2'], ['123456', '4']]),
  company: async () => { throw new Error('dart_status_020') },
})
assert.equal(out.stat.stopped, 'dart_status_020', '하루 한도면 이 실행의 DART 를 멈춘다')
delete process.env.DART_API_KEY

// ── 화면·워크플로 ──
const mnv = read('pages/minervini.js')
assert.match(mnv, /SCR_KR_EARN_URLS = SCR_URLS\.map\(u=>u\.replace\('screener\.json','screener-kr-earn\.json'\)\)/, '실적 파일도 GitHub raw 먼저')
assert.match(mnv, /kr \? trdLoadKrEarn\(\)\.then/, '국내 상세는 실적 파일을 읽는다')
assert.match(mnv, /\['rs','상대강도'\],\['eps','EPS 성장'\],\['from52','52주 고점 대비'\],\['mcap','시가총액'\]\]\n/, '국내 표에도 EPS 성장 칸')
const wf = read('.github/workflows/screener-kr.yml')
assert.match(wf, /DART_API_KEY: \$\{\{ secrets\.DART_API_KEY \}\}/, '인증키는 저장소 비밀값')
assert.match(wf, /git add data\/screener-kr\.json data\/screener-kr-earn\.json/, '실적 파일도 커밋(다음 실행이 이어 쓴다)')
assert.ok(JSON.parse(read('vercel.json')).ignoreCommand.includes(':(exclude)data/screener-kr-earn.json'), '실적 파일만 바뀐 커밋은 배포하지 않는다')
const src = read('scripts/dart.mjs') + read('scripts/screener_kr_build.mjs')
assert.ok(!/console\.log\([^)]*(url|Url|crtfc)/.test(src), '주소(인증키)를 로그에 남기지 않는다')
console.log('test_dart: ok')
