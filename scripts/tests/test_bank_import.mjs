#!/usr/bin/env node
// 거래내역 올리기(2026-11-30 사용자 결정, pages/bank-import.js) — 급여 통장 PDF·남은 돈 통장 엑셀을 브라우저에서만 읽어
// 달마다 같은 적요끼리 묶은 본인 수입·지출 줄로 바꾼다. 두 통장 사이 이체는 세지 않고, 올린 달의 본인 기록은 '바꾼다'
// (금액이 두 번 들어가지 않게) — 아내 송금 묶음·배당은 남긴다. 숫자는 모두 지어낸 예시다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { readSource } from './_source.mjs'

const src = fs.readFileSync(new URL('../../pages/bank-import.js', import.meta.url), 'utf8')
const script = readSource('script.js')
const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../../workspace-ui.css', import.meta.url), 'utf8')
const vercel = JSON.parse(fs.readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`)
  assert.notEqual(start, -1, `${name} 함수를 찾을 수 없음`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++
    if (source[i] === '}') { depth--; if (depth === 0) return source.slice(start, i + 1) }
  }
  throw new Error(`${name} 닫는 괄호 없음`)
}

const same = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m)
const ctx = {
  console, TextDecoder, Blob, Response, DecompressionStream, Uint8Array, DataView,
  CF_IN_CATS: ['급여', '배당금', '기타'],
  CF_OUT_CATS: ['카드값', '식비', '문화/생활', '교통/차량', '주거/통신', '관리비', '교육', '의료/건강', '대출납입금', '세금', '저축/투자', '기타'],
  escHtml: v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]),
}
ctx.window = ctx
vm.createContext(ctx)
vm.runInContext(extractFunction(script, '_cfRowYm'), ctx)
vm.runInContext(src, ctx)

// ── 글자·날짜·금액 ──
assert.equal(ctx.cfImpNorm('ＣＭＳ  삼성카드 11월'), 'CMS 삼성카드 월', '전각 → 반각, 숫자 지움, 공백 하나')
assert.equal(ctx.cfImpNorm('현대카드(1234)'), ctx.cfImpNorm('현대카드(5678)'), '카드 번호가 달라도 같은 적요')
assert.equal(ctx.cfImpDate('2026-01-1712:34:56'), '2026-01-17', '급여 통장 PDF — 날짜와 시각이 붙어 있다')
assert.equal(ctx.cfImpDate('2026.11.30 08:01:02'), '2026-11-30', '남은 돈 통장 엑셀')
assert.equal(ctx.cfImpDate(45658), '2025-01-01', '엑셀 날짜 숫자')
assert.equal(ctx.cfImpDate('합계'), '')
assert.equal(ctx.cfImpNum('1,234,000'), 1234000)
assert.equal(ctx.cfImpNum('-'), 0, '빈 금액 칸은 0')
assert.equal(ctx.cfImpNum('-50,000'), -50000)
assert.equal(ctx.cfImpNum('abc'), null)

// ── 표 → 거래: 급여 통장 모양(지급·입금 두 칸), 쪽마다 머리줄 반복 ──
const salaryRows = [
  ['계좌번호', '1002-***'],
  ['거래일시', '구분', '적요', '지급금액', '입금금액', '잔액'],
  ['2026-10-2509:00:00', '타행대량', '급여', '-', '4,000,000', '4,100,000'],
  ['2026-10-2610:00:00', 'CMS', '삼성카드', '500,000', '-', '3,600,000'],
  ['2026-10-2610:05:00', 'ＣＭＳ', '현대카드', '1,000,000', '-', '2,600,000'],
  ['계좌번호', '1002-***'],
  ['거래일시', '구분', '적요', '지급금액', '입금금액', '잔액'],
  ['2026-10-2711:00:00', '국고이체', '국세', '300,000', '-', '2,300,000'],
  ['2026-10-2711:10:00', '지로자동', '지방세', '200,000', '-', '2,100,000'],
  ['2026-10-2810:00:00', '모바일', '남은돈통장', '1,000,000', '-', '1,100,000'],
  ['2026-10-3001:00:00', '예금결산', '이자', '-', '0', '1,100,000'],
]
const sal = ctx.cfImpRowsFromTable(salaryRows, 'salary')
assert.equal(sal.header, true)
assert.equal(sal.txs.length, 6, '금액 0(이자 0원) 줄과 머리줄·계좌 정보 줄은 거래가 아니다')
same(sal.txs.map(t => t.amt), [4000000, -500000, -1000000, -300000, -200000, -1000000])
assert.equal(ctx.cfImpBalanceCheck(sal.txs).bad, 0, '잔액 사슬이 맞다')

// 남은 돈 통장 모양(부호 있는 한 칸, A열 비움, 9행째 머리줄)
const spareRows = [
  [], [], ['', '거래내역'], [], [], [], [], [],
  ['', '거래 일시', '적요', '거래 유형', '거래 기관', '계좌번호', '거래 금액', '거래 후 잔액', '메모'],
  ['', '2026.10.28 10:00:30', '급여통장', '입금', '', '', 1000000, 1500000, ''],
  ['', '2026.10.29 12:00:00', 'GS25 역삼점', '체크카드결제', '', '', -8000, 1492000, ''],
  ['', '2026.10.30 09:00:00', 'KT 통신요금', '자동이체', '', '', -60000, 1432000, ''],
  ['', '2026.10.31 20:00:00', '아내', '입금', '', '', 700000, 2132000, ''],
  ['', '2026.11.01 09:00:00', 'GS25 강남점', '체크카드결제', '', '', -5000, 2127000, ''],
]
const spare = ctx.cfImpRowsFromTable(spareRows, 'spare')
assert.equal(spare.txs.length, 5)
assert.equal(ctx.cfImpBalanceCheck(spare.txs).bad, 0)
assert.equal(ctx.cfImpRowsFromTable([['날짜', '메모']], 'x').header, false, '금액 칸이 없으면 머리줄이 아니다')

// ── 두 통장 사이 이체 짝짓기 ──
const all = [...sal.txs, ...spare.txs]
const { internal } = ctx.cfImpPair(all)
assert.equal(internal.size, 2, '급여 통장 −100만(10/28) ↔ 남은 돈 통장 +100만(10/28) 만 짝')
assert.ok(internal.has(5) && internal.has(6))
assert.equal(ctx.cfImpPair([
  { acct: 'salary', date: '2026-10-01', amt: -50000 }, { acct: 'spare', date: '2026-10-05', amt: 50000 },
]).internal.size, 0, '하루를 넘으면 짝이 아니다')
assert.equal(ctx.cfImpPair([
  { acct: 'salary', date: '2026-10-01', amt: -50000 }, { acct: 'salary', date: '2026-10-01', amt: 50000 },
]).internal.size, 0, '같은 통장 안의 출입은 짝이 아니다')

// ── 묶기·짐작·기억 ──
const groups = ctx.cfImpGroups(all, { 'in|아내': { cat: '세지 않음', name: '아내 송금' } }, internal)
const by = Object.fromEntries(groups.map(g => [g.label, g]))
assert.equal(by['삼성카드'].pick.cat, '카드값')
assert.equal(by['국세'].pick.cat, '세금')
assert.equal(by['지방세'].pick.cat, '세금')
assert.equal(by['급여'].pick.cat, '급여')
assert.equal(by['KT 통신요금'].pick.cat, '주거/통신')
assert.equal(by['아내'].known, true, '기억한 항목')
assert.equal(by['아내'].pick.cat, '세지 않음')
assert.equal(by['체크카드결제'].n, 2, '체크카드 결제는 가게가 달라도 한 묶음')
assert.equal(by['체크카드결제'].pick.cat, '식비', '체크카드로 가게에서 바로 낸 돈은 식비로 짐작(통장 종류로 가르지 않는다)')
assert.equal(groups.some(g => g.label === '남은돈통장' || g.label === '급여통장'), false, '두 통장 사이 이체는 묶지 않는다')

// ── 달별 계획 ──
const picks = {}; groups.forEach(g => { picks[g.key] = g.pick })
const plan = ctx.cfImpPlan(all, picks, internal)
same(plan.map(M => M.ym), ['2026-10', '2026-11'])
const oct = plan[0]
assert.equal(oct.inSum, 4000000, '아내 송금은 세지 않음 → 들어온 돈은 급여만')
assert.equal(oct.outSum, 500000 + 1000000 + 300000 + 200000 + 8000 + 60000)
assert.equal(oct.internalN, 2)
assert.equal(oct.skipN, 1)
const tax = oct.rows.filter(r => r.cat === '세금')
same(tax.map(r => r.desc).sort(), ['국세', '지방세'], '세금은 종류(적요)마다 한 줄')
assert.ok(oct.rows.every(r => r.owner === '본인' && r.importMonth === '2026-10'))
assert.equal(oct.rows.find(r => r.desc === '삼성카드').date, '2026-10-26')

// ── 반영: 그 달 본인 기록을 바꾸되 송금 묶음·배당·다른 달·아내 기록은 남긴다 ──
const rows = [
  { date: '2026-10-25', type: '수입', cat: '급여', desc: '월급(손으로)', amt: 3_900_000, owner: '본인' },
  { date: '2026-10-10', type: '지출', cat: '식비', desc: '생활비', amt: 2_000_000, owner: '본인' },
  { date: '2026-10-25', type: '지출', cat: '대출납입금', desc: '[자동] 주담대', amt: 900_000, owner: '본인', isAuto: true, atId: 'a1' },
  { date: '2026-10-15', type: '지출', cat: '저축/투자', desc: '[증여] 자녀', amt: 100_000, owner: '본인', giftRecId: 'g1' },
  { date: '2026-10-31', type: '수입', cat: '부부 송금', desc: '송금', amt: 700_000, owner: '본인', xferMonth: '2026-10', xferRole: 'in' },
  { date: '2026-10-15', type: '수입', cat: '배당금', desc: '[자동배당] SCHD', amt: 50_000, owner: '본인', divKey: 'div_SCHD_본인_일반_2026_10' },
  { date: '2026-10-12', type: '지출', cat: '식비', desc: '아내 장보기', amt: 80_000, owner: '아내' },
  { date: '2026-09-25', type: '수입', cat: '급여', desc: '9월 월급', amt: 3_900_000, owner: '본인' },
]
const state = { map: {}, months: {} }
const res = ctx.cfImpApply(plan, new Set(['2026-10']), rows, state, '2026-11-30')
assert.equal(res.removed, 4, '본인 급여·생활비·자동이체 줄·증여 줄을 지운다')
assert.equal(res.added, oct.rows.length)
assert.ok(rows.some(r => r.xferRole === 'in'), '아내 송금 묶음은 남는다')
assert.ok(rows.some(r => r.divKey), '배당 기록은 남는다(증권 계좌로 들어온다)')
assert.ok(rows.some(r => r.owner === '아내'), '아내 기록은 건드리지 않는다')
assert.ok(rows.some(r => r.desc === '9월 월급'), '고르지 않은 달은 그대로')
assert.equal(rows.filter(r => r.owner === '본인' && r.type === '수입' && r.cat === '급여' && r.date.startsWith('2026-10')).reduce((s, r) => s + r.amt, 0), 4_000_000, '급여가 두 번 들어가지 않는다')
assert.equal(state.months['2026-10'], '2026-11-30')
assert.equal(state.months['2026-11'], undefined)

// 덮어쓴 달은 자동이체·증여 채움이 다시 생기지 않는다
ctx._cfImport = state
assert.equal(ctx.cfImportCovers('본인', '2026-10'), true)
assert.equal(ctx.cfImportCovers('아내', '2026-10'), false, '아내 자동이체는 그대로')
assert.equal(ctx.cfImportCovers('본인', '2026-11'), false)
// 두 번 올려도 같은 결과 — 앞서 만든 줄(importMonth)도 바꾼다
const before = rows.length
const res2 = ctx.cfImpApply(plan, new Set(['2026-10']), rows, state, '2026-11-30')
assert.equal(res2.removed, oct.rows.length)
assert.equal(rows.length, before, '다시 올려도 줄이 늘지 않는다')

// ── PDF 글자 조각 → 행(칸 가운데 기준) ──
const items = []
const put = (page, y, cells) => cells.forEach(([x, str, w = 40]) => items.push({ page, y, x, w, str }))
put(1, 700, [[40, '거래'], [60, '일시', 20], [140, '구분'], [220, '적요'], [330, '지급금액'], [420, '입금금액'], [510, '잔액']])
put(1, 680, [[40, '2026-10-25', 50], [92, '09:00:00', 40], [140, 'CMS'], [215, '삼성카드'], [340, '500,000'], [440, '-', 5], [505, '3,600,000']])
put(2, 700, [[40, '거래일시', 60], [140, '구분'], [220, '적요'], [330, '지급금액'], [420, '입금금액'], [510, '잔액']])
put(2, 680, [[40, '2026-10-26', 50], [92, '10:00:00', 40], [140, '모바일'], [215, '현대카드'], [340, '1,000,000'], [440, '-', 5], [505, '2,600,000']])
const pdfRows = ctx.cfImpPdfRows(items)
const pdfTx = ctx.cfImpRowsFromTable(pdfRows, 'salary').txs
same(pdfTx.map(t => [t.date, t.memo, t.amt]), [['2026-10-25', '삼성카드', -500000], ['2026-10-26', '현대카드', -1000000]], '쪽마다 머리줄을 다시 잡고 칸에 넣는다')

// ── 체크카드 통장 PDF 모양(2026-11-30 3차) — 한 거래가 세 줄(위 날짜 · 가운데 금액·내용 · 아래 시각),
//    머리줄은 첫 쪽에만, 출금 칸에 '-' 부호, 긴 구분은 다음 줄로 넘어가고 날짜 바로 뒤에 붙어 읽힌다, 잔액이 빈 줄(후불 교통) ──
const k3 = []
const kput = (page, y, cells, h = 8) => cells.forEach(([x, str, w]) => k3.push({ page, y, x, w: w ?? str.length * 5, h, str }))
kput(1, 546, [[48, '거래일자', 34], [102, '구분', 17], [154, '입금액', 25], [222, '출금액', 25], [296, '잔액', 17], [348, '받는사람', 34], [415, '상대은행', 33], [504, '내용', 17]], 9)
kput(1, 529, [[43, '2026.11.03', 44]]); kput(1, 524, [[95, '체크결제', 30], [243, '-9,000', 25], [307, '191,000', 32], [491, '구내식당', 30]]); kput(1, 518, [[48, '12:01:02', 34]])
kput(1, 507, [[43, '2026.11.02', 44]]); kput(1, 502, [[95, '전자금융', 30], [169, '200,000', 31], [307, '200,000', 32], [405, '은행', 27], [503, '이체', 19]]); kput(1, 496, [[48, '09:00:00', 34]])
kput(1, 134, [[526, '1/2', 15]], 14)
kput(2, 772, [[43, '2026.11.01타행이체(출', 90], [434, '123456789', 30]]); kput(2, 767, [[234, '-100,000', 34], [307, '0', 5], [354, '받는이', 24], [405, '은행', 27], [495, '코인 업비트', 45]]); kput(2, 763, [[48, '08:00:00', 34], [105, '금)', 10], [459, '012', 12]])
kput(2, 749, [[43, '2026.11.01', 44]]); kput(2, 744, [[95, '후불교통대금', 45], [243, '-5,000', 25], [491, '교통카드', 30]]); kput(2, 738, [[48, '07:00:00', 34]])
const kRows = ctx.cfImpPdfRows(k3)
const kTx = ctx.cfImpRowsFromTable(kRows, 'check').txs
same(kTx.map(t => [t.date, t.kind, t.memo, t.amt, t.bal]), [
  ['2026-11-03', '체크결제', '구내식당', -9000, 191000],
  ['2026-11-02', '전자금융', '이체', 200000, 200000],
  ['2026-11-01', '타행이체(출금)', '코인 업비트', -100000, 0],
  ['2026-11-01', '후불교통대금', '교통카드', -5000, null],
], '세 줄 거래·첫 쪽 머리줄 이어 쓰기·출금 부호·넘어간 구분·빈 잔액')
assert.ok(!kTx.some(t => /받는이/.test(t.memo)), '받는사람 칸은 내용으로 새지 않는다')
same(ctx.cfImpBalanceCheck(kTx), { checked: 2, bad: 0 }, '잔액이 빈 줄의 금액은 다음 잔액 줄과 함께 본다')
// 묶기·짐작: 체크카드 결제는 식비, 비트코인 모으기는 저축/투자, 카드사 대금은 카드값
assert.equal(ctx.cfImpKey(kTx[0]).key, 'out|#체크결제', "'체크결제'도 체크카드 한 묶음")
const kGroups = ctx.cfImpGroups(kTx, {}, new Set())
const kCat = label => kGroups.find(g => g.label === label)?.pick.cat
assert.equal(kCat('체크결제'), '식비')
assert.equal(kCat('코인 업비트'), '저축/투자')
assert.equal(ctx.cfImpSuggest('out', '', '체크카드결제'), '식비')
assert.equal(ctx.cfImpSuggest('out', '현대카드', '자동이체'), '카드값', '카드사로 한 번에 나가는 대금')
// 달 기본 선택(파일 넣는 곳 하나, 2026-11-30 4차) — 올린 파일 모두의 기간이 그 달에 걸쳐야 한다. 통장 종류는 묻지 않는다.
const M = { ym: '2026-11', accts: new Set(['a1']) }
const F = [{ acct: 'a1', label: '통장 1', from: '2026-01-01', to: '2026-11-30' }, { acct: 'a2', label: '통장 2', from: '2026-01-01', to: '2026-11-30' }]
assert.equal(ctx.cfImpMonthCovered(M, F), true)
assert.equal(ctx.cfImpMonthCovered(M, [...F, { acct: 'a3', label: '통장 3', from: '2026-11-01', to: '2026-11-30' }]), true)
same(ctx.cfImpMonthLack(M, [...F, { acct: 'a3', label: '식비 카드', from: '2026-01-01', to: '2026-10-31' }]).map(f => f.label), ['식비 카드'], '기간 밖 파일')
assert.equal(ctx.cfImpMonthCovered({ ym: '2026-12', accts: new Set() }, F), false)
// 계좌 기호 — 머리말 '계좌' 줄의 번호를 짧은 기호로(번호 자체는 남기지 않는다)
const fp = ctx.cfImpAcctFingerprint(['거래내역증명서', '계좌번호 123-456-789012 예금주 ○○○'])
assert.match(fp, /^a[0-9a-z]{1,7}$/)
assert.equal(ctx.cfImpAcctFingerprint(['계좌번호: 123456789012']), fp, '하이픈·띄어쓰기가 달라도 같은 계좌')
assert.notEqual(ctx.cfImpAcctFingerprint(['계좌번호 123-456-789013']), fp)
assert.equal(ctx.cfImpAcctFingerprint(['연락처 010-1234-5678', '조회기간 2026.01.01 ~ 2026.11.30']), null, "'계좌' 줄이 아니면 보지 않는다")
assert.ok(!/123|456|789/.test(fp) || fp.length < 9, '기호에 번호가 그대로 들어가지 않는다')
const fr = ctx.cfImpFileResult(Object.assign([['계좌번호', '123-456-789012'], ['거래일시', '적요', '거래금액', '잔액'], ['2026.11.02', '급여', '1,000', '1,000']], { pre: [] }), 'a.xlsx', 'XLS', 'fX')
assert.equal(fr.acct, fp); assert.equal(fr.known, true); assert.equal(fr.txs[0].acct, fp)
assert.ok(!JSON.stringify(fr).includes('789012'), '읽은 결과에 계좌번호가 남지 않는다')
const fr2 = ctx.cfImpFileResult([['거래일시', '적요', '거래금액', '잔액'], ['2026.11.02', '급여', '1,000', '1,000']], 'b.xlsx', 'XLS', 'fX')
assert.equal(fr2.acct, 'fX', '계좌를 못 찾으면 이번만 쓰는 열쇠'); assert.equal(fr2.known, false)
// 파일 목록 — 이름은 기억한 것 → '통장 N', 같은 통장·같은 파일은 바꾼다
ctx._cfImport = { map: {}, months: {}, accts: { [fp]: '급여 통장' } }
const list = []
assert.equal(ctx.cfImpAddFile(list, fr2), 'added'); assert.equal(list[0].label, '통장 1')
assert.equal(ctx.cfImpAddFile(list, fr), 'added'); assert.equal(list[1].label, '급여 통장', '같은 계좌 파일엔 지난번 이름')
const fr3 = ctx.cfImpFileResult([['계좌번호 123-456-789012'], ['거래일시', '적요', '거래금액', '잔액'], ['2026.12.02', '급여', '2,000', '3,000']], 'c.xlsx', 'XLS', 'fY')
assert.equal(ctx.cfImpAddFile(list, fr3), 'replaced', '같은 통장 파일을 다시 넣으면 앞의 것을 바꾼다')
assert.equal(list.length, 2)
const fr4 = ctx.cfImpFileResult([['거래일시', '적요', '거래금액', '잔액'], ['2026.11.02', '급여', '1,000', '1,000']], 'b.xlsx', 'XLS', 'fZ')
assert.equal(ctx.cfImpAddFile(list, fr4), 'replaced', '같은 파일을 두 번 넣어도 거래가 두 번 들어가지 않는다')
assert.equal(list[0].acct, 'fX'); assert.equal(fr4.txs[0].acct, 'fX')
const nm = { accts: {} }
ctx.cfImpRememberNames(nm, [{ acct: fp, label: '월급 통장' }, { acct: 'fX', label: '통장 1' }])
same(nm.accts, { [fp]: '월급 통장', fX: '통장 1' })
ctx.cfImpRememberNames(nm, Array.from({ length: 45 }, (_, i) => ({ acct: 'k' + i, label: 'n' + i })))
assert.equal(Object.keys(nm.accts).length, 40, '이름은 최근 40개까지')
assert.equal(nm.accts.k44, 'n44')
// 통장별 금액에 체크카드 통장도 남는다
const kPlan = ctx.cfImpPlan(kTx, Object.fromEntries(kGroups.map(g => [g.key, g.pick])), new Set())
assert.equal(kPlan[0].rows.find(r => r.cat === '식비').importAcct.check, 9000)

// ── 엑셀(xlsx) — 압축 해제·공유 문자열·칸 번호 ──
function zip(files) {
  const enc = new TextEncoder(); let off = 0; const locals = []; const centrals = []
  for (const [name, text] of Object.entries(files)) {
    const nb = enc.encode(name), raw = enc.encode(text), data = zlib.deflateRawSync(raw)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42)
    locals.push(lh, nb, data); centrals.push(ch, nb); off += 30 + nb.length + data.length
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, e])
}
const shared = '<sst><si><t>거래 일시</t></si><si><t>적요</t></si><si><t>거래 금액</t></si><si><t>거래 후 잔액</t></si><si><t>2026.10.29 12:00:00</t></si><si><r><t>GS25 </t></r><r><t>역삼점</t></r></si></sst>'
const sheet = '<worksheet><sheetData><row r="9"><c r="B9" t="s"><v>0</v></c><c r="C9" t="s"><v>1</v></c><c r="D9" t="s"><v>2</v></c><c r="E9" t="s"><v>3</v></c></row>'
  + '<row r="10"><c r="B10" t="s"><v>4</v></c><c r="C10" t="s"><v>5</v></c><c r="D10"><v>-8000</v></c><c r="E10"><v>1492000</v></c></row></sheetData></worksheet>'
const buf = zip({ 'xl/sharedStrings.xml': shared, 'xl/worksheets/sheet1.xml': sheet, 'docProps/app.xml': '<x/>' })
const xrows = await ctx.cfImpXlsxRows(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length))
const xtx = ctx.cfImpRowsFromTable(xrows, 'spare').txs
same(xtx.map(t => [t.date, t.memo, t.amt, t.bal]), [['2026-10-29', 'GS25 역삼점', -8000, 1492000]])

// ── 연결: 자동이체 예정·자동 반영·증여 채움·저장 필드·화면 ──
assert.match(script, /function _cfAutoTransferMonthAmount[\s\S]{0,400}cfImportCovers\(at\.owner\|\|'미지정', ymKey\)\) return 0/, '덮어쓴 달은 자동이체 예정을 더하지 않는다')
assert.match(script, /cfImportCovers\(at\.owner\|\|'미지정', ym\)\) return;\n    let shouldApply/, '덮어쓴 달은 자동이체를 다시 적지 않는다')
const gift = fs.readFileSync(new URL('../../pages/gift.js', import.meta.url), 'utf8')
assert.equal((gift.match(/cfImportCovers\(/g) || []).length, 2, '증여 채움 두 곳(연결 자동이체·손으로 적은 기록)')
assert.match(script, /cfImport:window\._cfImport\|\|null,tradeLog:/, '_extSnapshot 에 cfImport')
assert.match(script, /window\._cfImport=d\.cfImport\|\|null;/, '_extRestore')
assert.match(script, /cfImport: window\._cfImport \|\| null,/, '저장 payload')
assert.match(script, /objectFields=\[[^\]]*'taxSaving','cfImport'[,\]]/, '로드 objectFields')
assert.match(script, /window\._cfImport=_normalizeCfImport\(normalized\.cfImport\);/)
assert.match(script, /row\.importMonth=importMonth;row\.importN=/, '_normalizeCfRows 가 묶은 줄 표식을 지킨다')
const normSrc = extractFunction(script, '_normalizeCfImport')
const nctx = { _boundedStoredText: (v, n) => String(v == null ? '' : v).trim().slice(0, n) }
vm.createContext(nctx); vm.runInContext(normSrc, nctx)
same(JSON.parse(JSON.stringify(nctx._normalizeCfImport({ map: { 'out|국세': { cat: '세금', name: '국세' }, 'bad': { cat: 'x' }, 'out|y': { cat: '' } }, months: { '2026-10': '2026-11-30', 'x': 1 }, raw: 'drop' }))),
  { map: { 'out|국세': { cat: '세금', name: '국세' } }, months: { '2026-10': '2026-11-30' }, accts: {} }, '파일 내용 같은 다른 필드는 버린다')
same(nctx._normalizeCfImport({ accts: { a1b2: '  급여  ', 'BAD-KEY': 'x', '123-456-789012': '번호', a3: '' } }).accts, { a1b2: '급여' }, '통장 이름 — 기호 열쇠만, 계좌번호 모양 열쇠는 버린다')
assert.equal(nctx._normalizeCfImport(null), null)
assert.match(script, /onclick="cfImportOpen\('bank'\)">거래내역 올리기<\/button>/, '생키 카드 버튼')
assert.match(script, /'카드값':'#8a948e'[\s\S]*'카드값':'#7a7872'/, '카드값 색(라이트·다크)')
assert.match(script, /const CF_OUT_CATS=\['카드값',/, '카드값 카테고리')
assert.match(html, /id="cf-import-modal"[\s\S]*?role="dialog" aria-modal="true" aria-labelledby="cf-import-title"/)
assert.match(html, /<script defer src="pages\/bank-import\.js\?v=\d+"><\/script>\n(?:<script defer src="pages\/[^"]+"><\/script>\n)*<script defer src="cobalt\.js/, 'cobalt.js 앞에 로드')
const csp = vercel.headers.flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy').value
assert.match(csp, /connect-src[^;]*https:\/\/cdn\.jsdelivr\.net/, 'PDF 글자 표(cmaps)')
assert.match(csp, /script-src[^;]*https:\/\/cdnjs\.cloudflare\.com/, 'pdf.js')
assert.match(src, /integrity = sri/, 'pdf.js 는 SRI 로 고정')
assert.doesNotMatch(src, /fetch\(|authFetch\(|setKV\(/, '파일 내용을 서버로 보내지 않는다(저장은 saveExtDataToKV 의 묶은 줄뿐)')
assert.doesNotMatch(src, /localStorage/, '파일 내용을 브라우저에 남기지 않는다')
assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /우리은행|토스/, '화면에 은행 이름을 쓰지 않는다')
assert.match(css, /\.cf-sk-tip\{[^}]*background:linear-gradient\(var\(--tipbg\),var\(--tipbg\)\),var\(--bg2\)/, '생키 설명 상자는 공통 설명 상자 토큰')
assert.match(fs.readFileSync(new URL('../../core/startup.js', import.meta.url), 'utf8'), /cfImportClose\(\)/, 'Esc 로 닫는다')

// 창 그리기(메모리 상태) — 단계·카드 탭
vm.runInContext("_cfImp = { tab: 'card', step: 1, files: [], seq: 0, picks: {}, showAll: false, months: {}, busy: '', error: '', msg: '' }", ctx)
assert.match(ctx.cfImportBodyHtml(), /카드 명세서 나누기는 준비 중입니다/)
vm.runInContext("_cfImp.tab = 'bank'", ctx)
assert.match(ctx.cfImportBodyHtml(), /<input type="file" multiple /, '파일 넣는 곳 하나 — 여러 개를 한꺼번에')
assert.doesNotMatch(ctx.cfImportBodyHtml(), /급여 통장|남은 돈 통장|체크카드 통장/, '통장 칸이 없다')
assert.match(ctx.cfImportBodyHtml(), /ondrop="cfImportDrop\(event\)"/, '끌어다 놓기')
assert.match(ctx.cfImportBodyHtml(), /onclick="cfImportStep\(2\)" disabled/, '파일이 없으면 다음으로 못 간다')
vm.runInContext("_cfImp.files = [{ acct: 'fX', known: false, label: '통장 1', name: 'a<b>.pdf', kind: 'PDF', txs: [{ acct: 'fX', date: '2026-11-02', amt: 1 }], from: '2026-11-02', to: '2026-11-02', check: { bad: 0 } }]", ctx)
const one = ctx.cfImportBodyHtml()
assert.match(one, /value="통장 1"[^>]*oninput="cfImportName\('fX',this\.value\)"/, '파일마다 이름 칸')
assert.match(one, /onclick="cfImportRemove\('fX'\)"/, '파일 빼기')
assert.match(one, /a&lt;b&gt;\.pdf/, '파일 이름은 이스케이프')
assert.match(one, /파일이 하나뿐입니다/, '파일 하나면 알린다')
assert.match(one, /통장 파일 더 넣기/)

// ── 통장별 금액(2026-11-30 2차) — 줄마다 어느 통장에서 왔는지 ──
same(oct.rows.find(r => r.desc === '삼성카드').importAcct, { salary: 500000 }, '급여 통장에서 나간 카드값')
same(oct.rows.find(r => r.cat === '주거/통신').importAcct, { spare: 60000 }, '남은 돈 통장에서 나간 통신비')
const octApplied = rows.filter(r => r.importMonth === '2026-10')
const accSum = (k, type) => octApplied.filter(r => r.type === type).reduce((s, r) => s + ((r.importAcct || {})[k] || 0), 0)
assert.equal(accSum('salary', '수입') - accSum('salary', '지출'), 2_000_000, '급여 통장 남은 돈 = 급여 − 카드 둘 − 세금 둘(남은 돈 통장으로 옮긴 돈 제외)')
assert.equal(accSum('spare', '수입') - accSum('spare', '지출'), -68_000)

// ── 아내 송금과 같은 입금 — 처음 보는 적요면 '세지 않음'으로 짐작한다 ──
const xk = ctx.cfImpXferKeys(all, internal, [{ date: '2026-10-31', amt: 700000 }])
assert.ok(xk.has(by['아내'].key), '송금과 금액·날짜(3일 안)가 같은 입금')
assert.equal(xk.size, 1, '급여처럼 금액이 다른 입금은 아니다')
assert.equal(ctx.cfImpXferKeys(all, internal, [{ date: '2026-10-20', amt: 700000 }]).size, 0, '날짜가 3일을 넘으면 아니다')

// ── 카드로 내는 고정비(payCard) — 카드값 줄이 있는 달엔 따로 더하지 않는다 ──
const cctx = {
  cfData: [], autoTransferData: [], CF_XFER_TO: '본인', CF_XFER_FROM: '아내',
  _autoTransferMonthlyOccurrences: () => [{ date: new Date(2026, 9, 25) }],
  _effectiveAutoTransferAmt: at => at.amt,
  _autoTransferActiveInMonth: () => true,
  _autoTransferMonthlyEquivalent: at => at.amt,
  _cfEsc: ctx.escHtml, _cfOwner: '본인',
}
vm.createContext(cctx)
;['_cfRowYm', 'cfCardBillCovers', 'cfAutoTransferPaidByCard', '_autoTransferDow', '_autoTransferTimesInMonth', '_cfAutoTransferMonthAmount', '_cfAutoTransferMonthTotals', 'cfPersonMonth', 'cfSankeyItems', 'cfImportRecon', 'cfImportAcctNames', 'cfImportReconHtml']
  .forEach(n => vm.runInContext(extractFunction(script, n), cctx))
vm.runInContext("const CF_CARD_CAT='카드값';", cctx)
const phone = { id: 7, owner: '본인', type: '지출', cat: '주거/통신', desc: '아이폰 할부', amt: 88300, cycle: 'monthly', payCard: true, isFixedCost: true }
const loanAt = { id: 8, owner: '본인', type: '지출', cat: '대출납입금', desc: '보금자리론', amt: 900000, cycle: 'monthly', isFixedCost: true }
vm.runInContext('autoTransferData', cctx).push(phone, loanAt)
assert.equal(cctx._cfAutoTransferMonthAmount(phone, 2026, 10), 88300, '카드값이 아직 없는 달엔 예정으로 보인다')
vm.runInContext('cfData', cctx).push({ date: '2026-10-26', type: '지출', cat: '카드값', desc: '현대카드', amt: 538950, owner: '본인' })
assert.equal(cctx._cfAutoTransferMonthAmount(phone, 2026, 10), 0, '카드값이 있으면 그 안에 들어 있다 — 두 번 세지 않는다')
assert.equal(cctx._cfAutoTransferMonthAmount(loanAt, 2026, 10), 900000, '통장에서 나가는 고정비는 그대로')
assert.equal(cctx._cfAutoTransferMonthAmount({ ...phone, owner: '아내' }, 2026, 10), 88300, '다른 사람의 카드값은 보지 않는다')
const cardItems = cctx.cfSankeyItems('본인', '2026-10', ['카드값'])
same(cardItems.filter(x => !x.sub).map(x => [x.name, x.amt]), [['현대카드', 538950]], '카드값 합계는 그대로')
same(cardItems.filter(x => x.sub).map(x => [x.name, x.amt]), [['아이폰 할부', 88300]], "'그중' 줄로만 보인다")
assert.match(script, /if \(typeof cfAutoTransferPaidByCard === 'function' && cfAutoTransferPaidByCard\(at\)\) return;/, '카드 결제 고정비는 줄로 굳히지 않는다')
assert.match(html, /id="cf-fixed-card"> 카드 결제<\/label>/, '고정비 등록 폼의 카드 결제 체크')
assert.match(script, /id="cf-e-card"> 카드로 결제<\/label>/, '자동이체 기록 창의 카드 결제 체크')
assert.match(script, /payCard:item\.type!=='수입'&&item\.payCard===true/, '저장값 정리가 표식을 지킨다')
assert.match(script, /if\(Object\.keys\(acct\)\.length\) row\.importAcct=acct;/, '저장값 정리가 통장별 금액을 지킨다')

// ── 통장별로 맞춰 보기 — 마지막 줄은 생키의 '남은 돈'과 같다 ──
cctx.cfImportCovers = (o, ym) => o === '본인' && ym === '2026-10'
const cd = vm.runInContext('cfData', cctx); cd.length = 0
cd.push(...octApplied.map(r => JSON.parse(JSON.stringify(r))))
cd.push({ date: '2026-10-31', type: '수입', cat: '부부 송금', desc: '송금', amt: 700000, owner: '본인', xferMonth: '2026-10', xferRole: 'in' })
cd.push({ date: '2026-10-15', type: '수입', cat: '배당금', desc: 'SCHD', amt: 50000, owner: '본인', divKey: 'd' })
const rc = cctx.cfImportRecon('2026-10')
assert.equal(rc.acct.salary.in - rc.acct.salary.out, 2_000_000)
assert.equal(rc.xferIn, 700000)
assert.equal(rc.other, 50000, '파일 밖 기록 = 배당뿐(보금자리론 예정은 파일로 바꾼 달이라 다시 더하지 않는다)')
const me = cctx.cfPersonMonth('본인', '2026-10')
assert.equal(rc.left, me.income + me.dividend + me.xferIn - me.expense, '생키의 남은 돈과 같은 값')
assert.equal(Math.round(rc.acct.salary.in - rc.acct.salary.out + rc.acct.spare.in - rc.acct.spare.out + rc.xferIn + rc.other), Math.round(rc.left), '통장별 + 송금 + 파일 밖 = 남은 돈')
assert.equal(rc.xferDup, false)
assert.ok(!('check' in rc.acct), '올리지 않은 통장 줄은 그리지 않는다')
const reconHtml = cctx.cfImportReconHtml('2026-10')
assert.match(reconHtml, /급여 통장<\/span><b>\+₩2,000,000/)
assert.match(reconHtml, /아내가 보낸 돈/)
cd.push({ date: '2026-10-31', type: '수입', cat: '기타', desc: '아내', amt: 700000, owner: '본인', importMonth: '2026-10', importN: 1, importAcct: { spare: 700000 } })
assert.equal(cctx.cfImportRecon('2026-10').xferDup, true, '파일 입금이 송금과 같은 금액이면 경고')
assert.match(cctx.cfImportReconHtml('2026-10'), /두 번 들어갑니다/)
assert.equal(cctx.cfImportRecon('2026-09'), null, '파일로 바꾸지 않은 달은 그리지 않는다')

console.log('PASS 거래내역 올리기 — 표 읽기·두 통장 이체 제외·묶기·달별 바꾸기·저장 필드')

// ── 통장 이름(2026-11-30 4차) — 올릴 때 붙인 이름 → 예전 칸 이름 → '통장 N', 이름은 이스케이프 ──
cctx.window = { _cfImport: { accts: { a1: '<월급>' } } }
same(cctx.cfImportAcctNames(['a1', 'salary', 'fZ', 'fW']), { a1: '<월급>', salary: '급여 통장', fZ: '통장 1', fW: '통장 2' })
cd.length = 0
cd.push({ date: '2026-10-25', type: '수입', cat: '급여', desc: '급여', amt: 1000, owner: '본인', importMonth: '2026-10', importN: 1, importAcct: { a1: 1000 } })
assert.match(cctx.cfImportReconHtml('2026-10'), /&lt;월급&gt;<\/span><b>\+₩1,000/)
console.log('PASS 파일 넣는 곳 하나 — 계좌 기호·파일 이름·통장별 맞춰 보기')
