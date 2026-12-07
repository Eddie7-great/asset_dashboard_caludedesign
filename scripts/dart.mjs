// 금감원 전자공시(OpenDART) — 국내 대형주 300 의 분기 실적(2026-12-07 사용자 결정 '국내 실적은 DART 키로').
// scripts/screener_kr_build.mjs 가 부른다. 화면(pages/minervini.js trdEarnings)이 읽는 실적 모양은 미국(api/_sec.ts secEarnings)과 같다:
//   { success, source:'DART', fs:'CFS'|'OFS', quarters:[{date, period, eps, epsGrowth, revGrowth, margin, derived}], annual:{eps3y, rev3y} } — 최근 분기가 앞.
//
// 자료: 단일회사 전체 재무제표(fnlttSinglAcntAll) — 보고서 하나(1분기·반기·3분기·사업보고서)가 한 번의 요청.
//  - 분기 보고서의 손익은 '이번 3개월(thstrm_amount)'과 '전년 같은 3개월(frmtrm_q_amount)', 누계(thstrm_add_amount·frmtrm_add_amount)를 함께 준다
//    → 전년 같은 분기 대비 증가율을 보고서 하나로 잰다(회사가 다시 적은 전년 값이라 기준이 같다).
//  - 4분기는 따로 공시하지 않는다 → 사업보고서(연간) − 3분기 누계(derived, 미국 SEC 와 같은 방식). EPS 는 분기마다 주식 수가 달라 조금 어긋날 수 있다.
//  - 사업보고서는 당기·전기·전전기(bfefrmtrm_amount) 세 해를 준다 → 3년 연평균은 최근 사업보고서 + 한 해 전 사업보고서의 전전기.
//  - EPS 는 기본주당이익(국내 회사는 희석을 따로 안 적는 곳이 많다). 연결(CFS)이 먼저, 연결 재무제표가 없는 회사만 별도(OFS).
//  - 결산월은 12월로 본다(코스피·코스닥 대형주는 거의 12월 결산). 분기 끝 날짜는 3·6·9·12월 말.
//  - 숫자를 지어내지 않는다 — 못 찾은 칸은 null, 증가율은 전년 값이 0 이하(적자)면 없음.
// 인증키(DART_API_KEY)는 GitHub 저장소 비밀값 하나. 주소에 들어가므로 주소·응답 머리를 로그에 남기지 않는다.
import zlib from 'node:zlib'

export const DART_API = 'https://opendart.fss.or.kr/api'
export const REPRT = { Q1: '11013', H1: '11012', Q3: '11014', FY: '11011' }
export const Q_END = { Q1: '03-31', H1: '06-30', Q3: '09-30', FY: '12-31' }
export const DART_STALE_Q_DAYS = 200   // 최근 분기가 이보다 오래면 쓰지 않는다(미국 SEC_STALE_Q_DAYS 와 같다)
export const DART_MAX_QUARTERS = 8
export const corpCodeUrl = (key) => `${DART_API}/corpCode.xml?crtfc_key=${encodeURIComponent(key)}`
export const acntAllUrl = (key, corp, year, reprt, fs) =>
  `${DART_API}/fnlttSinglAcntAll.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${corp}&bsns_year=${year}&reprt_code=${reprt}&fs_div=${fs}`

// ── 회사 고유번호(corp_code) — corpCode.xml 은 zip 한 파일(CORPCODE.xml). 표준 라이브러리로 푼다. ──
export function unzipFirst(buf) {
  const b = Buffer.from(buf)
  // 중앙 디렉터리 끝(EOCD) → 첫 항목의 크기·위치(로컬 머리의 크기 칸은 0 일 수 있다)
  let e = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (b.readUInt32LE(i) === 0x06054b50) { e = i; break }
  if (e < 0) throw new Error('dart_bad_zip')
  const cd = b.readUInt32LE(e + 16)
  if (b.readUInt32LE(cd) !== 0x02014b50) throw new Error('dart_bad_zip')
  const method = b.readUInt16LE(cd + 10), csize = b.readUInt32LE(cd + 20), local = b.readUInt32LE(cd + 42)
  if (b.readUInt32LE(local) !== 0x04034b50) throw new Error('dart_bad_zip')
  const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28)
  const data = b.subarray(start, start + csize)
  return method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data)
}
// 상장 회사만(stock_code 6자리) → Map(종목코드 → 고유번호 8자리)
export function parseCorpCodes(xml) {
  const out = new Map()
  for (const m of String(xml).matchAll(/<list>([\s\S]*?)<\/list>/g)) {
    const g = (k) => { const x = m[1].match(new RegExp(`<${k}>\\s*([^<]*?)\\s*</${k}>`)); return x ? x[1] : '' }
    const stock = g('stock_code'), corp = g('corp_code')
    if (/^[0-9A-Z]{6}$/.test(stock) && /^\d{8}$/.test(corp)) out.set(stock, corp)
  }
  return out
}

// ── 한 보고서에서 필요한 칸 ──
// '1,234' · '-1,234' · '' → 수. 빈칸·'-' 는 null.
export const amt = (s) => {
  const t = String(s == null ? '' : s).replace(/,/g, '').trim()
  if (!t || t === '-') return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}
// account_id 는 해마다 접두사가 다르다(ifrs_ · ifrs-full_ · dart_) — 끝 이름으로 맞춘다
const idIs = (row, names) => { const id = String(row.account_id || ''); return names.some(n => id === n || id.endsWith('_' + n)) }
const nmIs = (row, names) => names.includes(String(row.account_nm || '').replace(/\s/g, ''))
export const EPS_IDS = ['BasicEarningsLossPerShare']
export const EPS_NAMES = ['기본주당이익', '기본주당이익(손실)', '기본주당순이익', '기본주당순이익(손실)', '주당이익', '기본및희석주당이익', '기본및희석주당이익(손실)']
export const REV_IDS = ['Revenue']
export const REV_NAMES = ['매출액', '수익(매출액)', '매출', '영업수익', '매출액(수익)']
export const NI_OWNER_IDS = ['ProfitLossAttributableToOwnersOfParent']
export const NI_IDS = ['ProfitLoss']
export const NI_NAMES = ['당기순이익', '당기순이익(손실)', '분기순이익', '분기순이익(손실)', '반기순이익', '반기순이익(손실)']
const IS_DIV = new Set(['IS', 'CIS'])

// 손익계산서 줄 하나 — 손익계산서(IS)를 먼저, 없으면 포괄손익계산서(CIS). 같은 이름이 여러 줄이면 앞(ord)의 것.
export function pickRow(list, ids, names = []) {
  const rows = (Array.isArray(list) ? list : []).filter(r => r && IS_DIV.has(String(r.sj_div)))
    .sort((a, b) => (a.sj_div === b.sj_div ? Number(a.ord) - Number(b.ord) : a.sj_div === 'IS' ? -1 : 1))
  return rows.find(r => idIs(r, ids)) || (names.length ? rows.find(r => nmIs(r, names)) : null) || null
}
const vals = (r) => (r ? { cur: amt(r.thstrm_amount), add: amt(r.thstrm_add_amount), prevQ: amt(r.frmtrm_q_amount), prevAdd: amt(r.frmtrm_add_amount), prev: amt(r.frmtrm_amount), prev2: amt(r.bfefrmtrm_amount) } : null)
// EPS 를 한 줄로 적지 않는 회사(2026-12-07 시험 실행에서 300종목 중 약 1/8):
//  - 계속영업·중단영업으로 나눠 적음(삼성바이오로직스·KCC·태광산업) → 둘을 더한다(중단영업 칸이 비면 0)
//  - 보통주·우선주로 나눠 적음(한화투자증권 — 보통주 줄이 계속영업 이름표) → 보통주 줄
//  - 표준 계정 이름 없이 '보통주기본/희석주당순이익'(LG) → 계정 이름에 '보통주'와 '기본'
const EPS_FIELDS = ['cur', 'add', 'prevQ', 'prevAdd', 'prev', 'prev2']
export function pickEps(list) {
  const direct = pickRow(list, EPS_IDS, EPS_NAMES)
  if (direct) return vals(direct)
  const rows = (Array.isArray(list) ? list : []).filter(r => r && IS_DIV.has(String(r.sj_div)) && /주당/.test(String(r.account_nm || '')))
  const nm = (r) => String(r.account_nm || '').replace(/\s/g, '')
  const common = rows.filter(r => !/우선주/.test(nm(r)) && !/^희석|[^/]희석/.test(nm(r)))
  const cont = common.find(r => idIs(r, ['BasicEarningsLossPerShareFromContinuingOperations']) && !/중단/.test(nm(r)))
  if (cont) {
    const disc = common.find(r => idIs(r, ['BasicEarningsLossPerShareFromDiscontinuedOperations']))
    const c = vals(cont), d = disc ? vals(disc) : null
    return Object.fromEntries(EPS_FIELDS.map(k => [k, Number.isFinite(c[k]) ? c[k] + (d && Number.isFinite(d[k]) ? d[k] : 0) : null]))
  }
  const byName = common.find(r => /보통주/.test(nm(r)) && /기본/.test(nm(r)) && !/중단/.test(nm(r)))
  return byName ? vals(byName) : null
}
// 보고서 하나 → { eps, rev, ni } 각 칸의 이번·전년·누계 값
export function reportFacts(list) {
  const ni = pickRow(list, NI_OWNER_IDS) || pickRow(list, NI_IDS, NI_NAMES)
  return { eps: pickEps(list), rev: vals(pickRow(list, REV_IDS, REV_NAMES)), ni: vals(ni) }
}

// ── 분기 줄로 맞추기 ──
const r4 = (v) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : null)
const growth = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b > 0 ? (a / b - 1) * 100 : null)
const cagr = (a, b, n) => (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 ? (Math.pow(a / b, 1 / n) - 1) * 100 : null)
const sub = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? a - b : null)
// 분기 보고서(1분기·반기·3분기)의 이번 3개월 / 전년 같은 3개월. 1분기 보고서는 누계 칸이 비거나 이번 값과 같다.
const qNow = (v) => (v ? (Number.isFinite(v.cur) ? v.cur : v.add) : null)
const qPrev = (v) => (v ? (Number.isFinite(v.prevQ) ? v.prevQ : null) : null)
// 4분기 = 연간 − 3분기 누계(이번 해·전년 모두)
const q4Now = (fy, q3) => (fy && q3 ? sub(fy.cur, q3.add) : null)
const q4Prev = (fy, q3) => (fy && q3 ? sub(fy.prev, q3.prevAdd) : null)

// reports: { [year]: { Q1?, H1?, Q3?, FY? } } — 값은 reportFacts 결과. 최근 분기가 앞.
export function dartQuarters(reports) {
  const out = []
  const years = Object.keys(reports || {}).map(Number).filter(Number.isFinite).sort((a, b) => b - a)
  for (const y of years) {
    const R = reports[y] || {}
    const row = (period, end, get) => {
      const e = get('eps'), r = get('rev'), n = get('ni')
      if (!e || !Number.isFinite(e[0])) return
      out.push({
        date: `${y}-${end}`, period, eps: r4(e[0]),
        epsGrowth: growth(e[0], e[1]), revGrowth: r ? growth(r[0], r[1]) : null,
        margin: n && r && Number.isFinite(n[0]) && Number.isFinite(r[0]) && r[0] > 0 ? (n[0] / r[0]) * 100 : null,
        derived: period === 'Q4',
      })
    }
    if (R.FY && R.Q3) row('Q4', Q_END.FY, k => [q4Now(R.FY[k], R.Q3[k]), q4Prev(R.FY[k], R.Q3[k])])
    for (const p of ['Q3', 'H1', 'Q1']) if (R[p]) row(p === 'H1' ? 'Q2' : p, Q_END[p], k => [qNow(R[p][k]), qPrev(R[p][k])])
  }
  return out
}

const DAY = 86400000
const spanDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY)

// 화면이 읽는 실적 한 벌(api/_sec.ts secEarnings 와 같은 모양)
export function dartEarnings(reports, today, fs = 'CFS') {
  const quarters = dartQuarters(reports).slice(0, DART_MAX_QUARTERS)
  if (!quarters.length) return { success: false, error: 'dart_no_quarters' }
  if (today && spanDays(quarters[0].date, today) > DART_STALE_Q_DAYS) return { success: false, error: 'dart_stale' }
  // 3년 연평균 — 최근 사업보고서의 당기 vs 한 해 전 사업보고서의 전전기(= 3년 전)
  const fyYears = Object.keys(reports).map(Number).filter(y => reports[y] && reports[y].FY).sort((a, b) => b - a)
  const a = fyYears[0], A = a != null ? reports[a].FY : null, B = a != null && reports[a - 1] ? reports[a - 1].FY : null
  const three = (k) => (A && B && A[k] && B[k] ? cagr(A[k].cur, B[k].prev2, 3) : null)
  return { success: true, source: 'DART', fs, quarters, annual: { eps3y: three('eps'), rev3y: three('rev') } }
}

// ── 받기 ──
// status: 000 정상 · 013 자료 없음 · 010/011/012 키 문제 · 020 하루 한도 · 800 점검 — 앞의 둘 말고는 이 실행의 DART 를 멈춘다
export const DART_STOP = new Set(['010', '011', '012', '020', '021', '800', '901'])
// GitHub 러너(미국)에서 재 보니 요청 하나가 평균 8초 남짓(2026-12-07 시험 실행) — 넉넉히 기다리고, 끊기면 몇 번 다시
export async function dartGet(url, fetchImpl = fetch, timeoutMs = 45000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetchImpl(url, { signal: ctl.signal, headers: { 'User-Agent': 'asset-dashboard-screener/1.0' } })
    if (!r.ok) throw new Error(`dart_http_${r.status}`)
    const d = await r.json()
    return { status: String((d && d.status) || ''), list: d && Array.isArray(d.list) ? d.list : [] }
  } catch (e) {
    // 오류 문구에 주소(인증키)가 섞이지 않게 이름만
    const m = String((e && e.message) || '')
    throw new Error(m.startsWith('dart_') ? m : 'dart_fetch_failed')
  } finally { clearTimeout(timer) }
}
export async function dartCorpMap(key, fetchImpl = fetch) {
  let r
  try { r = await fetchImpl(corpCodeUrl(key), { headers: { 'User-Agent': 'asset-dashboard-screener/1.0' } }) } catch { throw new Error('dart_fetch_failed') }
  if (!r.ok) throw new Error(`dart_http_${r.status}`)
  const buf = Buffer.from(await r.arrayBuffer())
  // 키가 틀리면 zip 대신 JSON/XML 오류가 온다
  if (buf.readUInt32LE(0) !== 0x04034b50) { const m = buf.toString('utf8').match(/<status>(\d+)<\/status>|"status"\s*:\s*"(\d+)"/); throw new Error(`dart_status_${m ? (m[1] || m[2]) : 'bad_zip'}`) }
  return parseCorpCodes(unzipFirst(buf).toString('utf8'))
}

// 한 회사의 실적 — 올해·작년 보고서 8개(필요하면 재작년), 연결이 없으면 별도. 하루 한도·키 문제는 던진다(실행을 멈춘다).
export async function dartCompany(key, corp, today, { fetchImpl = fetch, wait = 120, fsHint = null, cache = null } = {}) {
  const Y0 = Number(today.slice(0, 4))
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  let fs = fsHint || 'CFS', calls = 0, miss = null
  const reports = {}
  const one = async (y, p) => {
    let d
    for (let k = 0; ; k++) {
      calls++
      try { d = await dartGet(acntAllUrl(key, corp, y, REPRT[p], fs), fetchImpl); break } catch (e) {
        // 끊김·시간 초과·서버 오류만 다시(최대 3번) — 그래도 안 되면 이 회사는 실패로 두고 다음 회사
        if (k >= 2 || !/dart_fetch_failed|dart_http_5\d\d/.test(String(e && e.message))) throw e
        await sleep(2000 * (k + 1))
      }
    }
    if (DART_STOP.has(d.status)) throw new Error(`dart_status_${d.status}`)
    await sleep(wait)
    if (cache) cache.set(`${y}:${p}:${fs}`, d)
    if (!(d.status === '000' && d.list.length)) return null
    const f = reportFacts(d.list)
    // EPS 줄을 못 찾은 보고서 — '주당'이 든 계정 이름·끝 이름을 남긴다(실패 이유를 맞춰 볼 때, 숫자 없음)
    if (!f.eps && !miss) miss = [...new Set(d.list.filter(r => /주당/.test(String(r.account_nm || ''))).map(r => `${r.sj_div}:${String(r.account_nm).replace(/\s/g, '')}:${String(r.account_id || '').split('_').pop()}`))].slice(0, 6).join(' | ') || '주당 계정 없음'
    return f
  }
  const year = async (y) => {
    const R = {}
    for (const p of ['FY', 'Q3', 'H1', 'Q1']) { const f = await one(y, p); if (f) R[p] = f }
    if (Object.keys(R).length) reports[y] = R
  }
  // 연결 재무제표가 있는지 — 최근 보고서 하나를 연결로 물어 없으면 별도로
  await year(Y0)
  if (!reports[Y0] && fs === 'CFS') {
    fs = 'OFS'; await year(Y0)
    if (!reports[Y0]) fs = 'CFS'   // 올해 보고서가 아직 없는 이른 해 — 연결로 다시 본다
  }
  await year(Y0 - 1)
  if (!reports[Y0 - 1] && !reports[Y0] && fs === 'CFS') { fs = 'OFS'; await year(Y0 - 1) }
  if (dartQuarters(reports).length < 5) await year(Y0 - 2)
  // 3년 연평균에 쓰는 '한 해 전 사업보고서'
  const fyYears = Object.keys(reports).map(Number).filter(y => reports[y].FY).sort((a, b) => b - a)
  if (fyYears.length && !(reports[fyYears[0] - 1] && reports[fyYears[0] - 1].FY)) {
    const y = fyYears[0] - 1, f = await one(y, 'FY')
    if (f) reports[y] = { ...(reports[y] || {}), FY: f }
  }
  // 받은 보고서 요약(실패 이유를 맞춰 볼 때 — 숫자·비밀값 없음): '2026:Q3,H1,Q1 2025:FY,Q3,H1,Q1'
  const found = Object.keys(reports).sort().reverse().map(y => `${y}:${Object.keys(reports[y]).join(',')}`).join(' ')
  return { E: dartEarnings(reports, today, fs), fs, calls, found: miss ? `${found} · EPS 줄 없음 → ${miss}` : found }
}

// ── 가치투자 재무 — 화면(trdQuality·trdPrice·trdGraham)이 읽는 모양은 미국(api/_sec.ts secFundamentals)과 같다 ──
// 사업보고서는 당기·전기·전전기 세 해를 준다 → 두 해 걸러 받으면(올해·2년 전·4년 전…) 겹치는 한 해로 액면분할을 맞춘다.
// 금액 단위는 미국과 같은 '억'(원). 금융회사(은행·보험·증권)는 유동자산·매출 줄이 없어 화면이 판정하지 않는다.
export const alotUrl = (key, corp, year) => `${DART_API}/alotMatter.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${corp}&bsns_year=${year}&reprt_code=${REPRT.FY}`
const EOK = 1e8
const sjRows = (list, divs) => (Array.isArray(list) ? list : []).filter(r => r && divs.includes(String(r.sj_div))).sort((a, b) => Number(a.ord) - Number(b.ord))
const findIn = (list, divs, ids, re) => { const rows = sjRows(list, divs); return rows.find(r => idIs(r, ids)) || (re ? rows.find(r => re.test(String(r.account_nm || '').replace(/\s/g, ''))) : null) || null }
const v3 = (r) => (r ? [amt(r.thstrm_amount), amt(r.frmtrm_amount), amt(r.bfefrmtrm_amount)] : [null, null, null])
// 차입금·사채(리스부채는 넣지 않는다 — 미국 LongTermDebt 와 같게). 끝 이름으로 먼저 가르고, 표준 계정을 안 쓴 줄만 이름으로.
const DEBT_CUR_IDS = ['ShorttermBorrowings', 'CurrentPortionOfLongtermBorrowings', 'CurrentBorrowingsAndCurrentPortionOfNoncurrentBorrowings', 'CurrentBondsIssuedAndCurrentPortionOfNoncurrentBondsIssued', 'CurrentBorrowings', 'ShortTermBorrowings']
const DEBT_LT_IDS = ['NoncurrentPortionOfNoncurrentBondsIssued', 'NoncurrentPortionOfNoncurrentLoansReceived', 'LongtermBorrowings', 'LongTermBorrowings', 'NoncurrentBorrowings', 'BondsIssued']
const DEBT_CUR_RE = /^(단기차입금|단기사채|유동성장기차입금|유동성장기부채|유동성사채|유동성차입금)$/
const DEBT_LT_RE = /^(장기차입금|사채|장기사채|비유동차입금)$/
const sumRows = (rows) => [0, 1, 2].map(i => { const xs = rows.map(r => v3(r)[i]).filter(Number.isFinite); return xs.length ? xs.reduce((a, b) => a + b, 0) : null })
export function fundFacts(list) {
  const bs = (ids, re) => v3(findIn(list, ['BS'], ids, re))
  const B = sjRows(list, ['BS']), nm = (r) => String(r.account_nm || '').replace(/\s/g, ''), std = (r) => /^(ifrs|dart)/.test(String(r.account_id || ''))
  const debt = (ids, re) => sumRows(B.filter(r => idIs(r, ids) || (!std(r) && re.test(nm(r)))))
  const e = pickEps(list)
  return {
    ca: bs(['CurrentAssets'], /^유동자산$/), cl: bs(['CurrentLiabilities'], /^유동부채$/),
    eqOwn: bs(['EquityAttributableToOwnersOfParent'], /^지배기업(의)?소유주(에게)?귀속(되는)?자본$|^지배기업소유지분$/),
    cash: bs(['CashAndCashEquivalents'], /^현금및현금성자산$/),
    stDep: bs(['ShortTermDepositsNotClassifiedAsCashEquivalents'], /^단기금융상품$/),
    debtCur: debt(DEBT_CUR_IDS, DEBT_CUR_RE), debtLt: debt(DEBT_LT_IDS, DEBT_LT_RE),
    op: v3(findIn(list, ['IS', 'CIS'], ['OperatingIncomeLoss'], /^영업이익(\(손실\))?$/)),
    rev: v3(pickRow(list, REV_IDS, REV_NAMES)),
    ni: v3(pickRow(list, NI_OWNER_IDS) || pickRow(list, NI_IDS, NI_NAMES)),
    eps: e ? [e.cur, e.prev, e.prev2] : [null, null, null],
    ocf: v3(findIn(list, ['CF'], ['CashFlowsFromUsedInOperatingActivities'], /^영업활동(으로인한)?현금흐름$/)),
    capex: v3(findIn(list, ['CF'], ['PurchaseOfPropertyPlantAndEquipment'], /^유형자산의취득$/)),
  }
}
// 배당 공시(alotMatter) 한 해 → { [연도]: 보통주 주당 현금배당(원) } — 당기·전기·전전기. 종류 칸이 '-'인 옛 공시는 첫 줄.
export function alotDps(list, year) {
  const rows = (Array.isArray(list) ? list : []).filter(r => /주당\s*현금\s*배당/.test(String(r.se || '')))
  const row = rows.find(r => /보통/.test(String(r.stock_knd || ''))) || rows.find(r => !/우선|종류/.test(String(r.stock_knd || '')))
  if (!row) return {}
  return { [year]: amt(row.thstrm), [year - 1]: amt(row.frmtrm), [year - 2]: amt(row.lwfr) }
}
const median = (xs) => { if (!xs.length) return null; const s = xs.slice().sort((a, b) => a - b), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2 }
// fy: { [사업연도]: fundFacts } (두 해 걸러) · q: 가장 최근 분기 보고서 fundFacts(같은 해 사업보고서가 없을 때) · qYear
// E: dartEarnings 결과(최근 4분기 EPS) · dps: { [연도]: 원 } · closes: [{m:'YYYY-MM', c}] 월봉(오래된 것이 앞)
export function dartFundamentals({ fy, q = null, qYear = null, E = null, dps = {}, closes = [], asOfQ = null }) {
  const reps = Object.keys(fy || {}).map(Number).filter(y => fy[y]).sort((a, b) => b - a)
  if (!reps.length) return { success: false, error: 'dart_no_annual' }
  // 해마다 값 — 그해를 다루는 가장 최근 보고서의 값(회사가 다시 적은 값). EPS 는 겹치는 해로 액면분할 비율을 잇는다.
  const Y = {}, K = ['ca', 'cl', 'eqOwn', 'cash', 'stDep', 'debtCur', 'debtLt', 'op', 'rev', 'ni', 'eps', 'ocf', 'capex']
  let factor = 1
  for (const r of reps) {
    const f = fy[r]
    const ov = Y[r] && Number.isFinite(Y[r].eps) && Number.isFinite(f.eps[0]) && f.eps[0] !== 0 ? Y[r].eps / factor / f.eps[0] : null
    // 겹치는 해의 EPS 가 1.5배 넘게 다르면 액면분할·병합으로 본다(다시 적은 값의 작은 차이는 그대로)
    if (ov != null && ov > 0 && (ov >= 1.5 || ov <= 1 / 1.5)) factor *= ov
    for (let i = 0; i < 3; i++) {
      const y = r - i
      if (!Y[y]) Y[y] = {}
      for (const k of K) if (Y[y][k] == null && Number.isFinite(f[k][i])) Y[y][k] = k === 'eps' ? f[k][i] * factor : f[k][i]
    }
  }
  const yrs = Object.keys(Y).map(Number).sort((a, b) => a - b).filter(y => Number.isFinite(Y[y].eps)).slice(-10)
  if (yrs.length < 3) return { success: false, error: 'dart_short_history' }
  const years = yrs.map(y => { const v = Y[y]; return {
    fy: String(y), end: `${y}-12-31`, eps: r4(v.eps),
    roe: Number.isFinite(v.ni) && v.eqOwn > 0 ? (v.ni / v.eqOwn) * 100 : null,
    opMargin: Number.isFinite(v.op) && v.rev > 0 ? (v.op / v.rev) * 100 : null,
    fcf: Number.isFinite(v.ocf) && Number.isFinite(v.capex) ? (v.ocf - v.capex) / EOK : null,
  } })
  const ly = reps[0], L = Y[ly]
  // 재무상태표는 가장 최근 분기 보고서(그해 사업보고서가 아직 없을 때) — 분기 보고서의 당기 칸 = 분기 말
  const useQ = q && qYear > ly
  const bsv = (k) => (useQ ? q[k][0] : L[k])
  const ca = bsv('ca'), cl = bsv('cl'), eqOwn = bsv('eqOwn'), cash = bsv('cash'), stDep = bsv('stDep'), dC = bsv('debtCur'), dL = bsv('debtLt')
  // 잉여현금흐름 최근 12개월 = 지난 사업연도 + 올해 누계 − 작년 같은 기간 누계(분기 현금흐름표는 누계만 준다)
  const ttm = (k) => (useQ && Number.isFinite(L[k]) && Number.isFinite(q[k][0]) && Number.isFinite(q[k][1]) ? L[k] + q[k][0] - q[k][1] : L[k])
  const ocfT = ttm('ocf'), capT = ttm('capex')
  // 주식 수 = 지배주주 순이익 ÷ 기본 EPS(가장 최근 흑자 해) — EPS 와 같은 주식 수라 주당순자산·시가총액이 EPS 와 어긋나지 않는다
  const sy = yrs.slice().reverse().find(y => Y[y].ni > 0 && Y[y].eps > 0)
  const shares = sy != null ? Y[sy].ni / Y[sy].eps : null
  const qs = E && E.success && Array.isArray(E.quarters) ? E.quarters.slice(0, 4) : []
  const eps = qs.length === 4 && qs.every(x => Number.isFinite(x.eps)) ? r4(qs.reduce((a, x) => a + x.eps, 0)) : r4(L.eps)
  const price = closes.length ? closes[closes.length - 1].c : null
  const pes = yrs.slice(-5).map(y => { const c = closes.find(x => x.m === `${y}-12`); return c && Y[y].eps > 0 ? c.c / Y[y].eps : null }).filter(Number.isFinite)
  // 배당 연속 — 가장 최근 해부터 거꾸로, 공시가 닿는 가장 오래된 해까지 이어지면 'N년 이상'
  const dy = Object.keys(dps).map(Number).filter(y => dps[y] != null).sort((a, b) => b - a)
  let divYears = null, divFrom = null, divCapped = false
  if (dy.length) {
    divYears = 0
    for (let y = dy[0]; dps[y] != null; y--) { if (dps[y] > 0) { divYears++; divFrom = y } else break }
    divCapped = divYears > 0 && dps[divFrom - 1] == null
    if (!divYears) divFrom = null
  }
  const debt = Number.isFinite(dC) || Number.isFinite(dL) ? (dC || 0) + (dL || 0) : 0
  return {
    success: true, source: 'DART', asOf: useQ ? asOfQ : `${ly}-12-31`,
    price, marketCap: price != null && shares ? (price * shares) / EOK : null, eps,
    bvps: eqOwn != null && shares ? eqOwn / shares : null,
    fcfTtm: Number.isFinite(ocfT) && Number.isFinite(capT) ? (ocfT - capT) / EOK : null,
    netDebt: Number.isFinite(cash) ? (debt - cash - (stDep || 0)) / EOK : null,
    peMed5y: median(pes),
    currentRatio: ca != null && cl ? ca / cl : null,
    ltDebt: Number.isFinite(dL) ? dL / EOK : Number.isFinite(cl) ? 0 : null,
    workingCapital: ca != null && cl != null ? (ca - cl) / EOK : null,
    divYears, divFrom, divCapped, years, epsSource: 'DART',
  }
}

// 한 회사의 가치투자 재무 — 사업보고서를 두 해 걸러(최근 사업연도 L, L−2 … L−10: 해마다 값 최대 12년, 겹치는 해로 액면분할),
// 가장 최근 분기 보고서(재무상태표·최근 12개월 현금흐름), 배당 공시 4번(세 해씩 → 12년). 실적(dartCompany)이 받은 보고서는 cache 로 다시 쓴다.
// 요청 많아야 11번. 하루 한도·키 문제는 던진다.
const PERIOD_REPRT = { Q1: 'Q1', Q2: 'H1', Q3: 'Q3' }
export async function dartFundCompany(key, corp, today, { fetchImpl = fetch, wait = 120, fs = 'CFS', E = null, closes = [], fin = false, cache = null } = {}) {
  const Y0 = Number(today.slice(0, 4))
  const sleep = (ms) => new Promise(r => setTimeout(r, ms))
  let calls = 0
  const get = async (url, ck) => {
    if (ck && cache && cache.has(ck)) return cache.get(ck)
    let d
    for (let k = 0; ; k++) {
      calls++
      try { d = await dartGet(url, fetchImpl); break } catch (e) {
        if (k >= 2 || !/dart_fetch_failed|dart_http_5\d\d/.test(String(e && e.message))) throw e
        await sleep(2000 * (k + 1))
      }
    }
    if (DART_STOP.has(d.status)) throw new Error(`dart_status_${d.status}`)
    await sleep(wait)
    if (ck && cache) cache.set(ck, d)
    return d
  }
  const fyList = async (y) => { const d = await get(acntAllUrl(key, corp, y, REPRT.FY, fs), `${y}:FY:${fs}`); return d.status === '000' && d.list.length ? d.list : null }
  // 최근 사업연도 — 올해 사업보고서는 다음 해 3월에 나온다
  let L = Y0 - 1, first = await fyList(L)
  if (!first) { L = Y0 - 2; first = await fyList(L) }
  if (!first) return { F: { success: false, error: 'dart_no_annual' }, calls }
  const fy = { [L]: fundFacts(first) }
  for (let y = L - 2; y >= Math.max(2015, L - 10); y -= 2) { const l = await fyList(y); if (l) fy[y] = fundFacts(l); else break }
  // 가장 최근 분기 — 실적의 첫 분기가 사업연도 L 뒤의 1~3분기면 그 보고서
  let q = null, qYear = null, asOfQ = null
  const q0 = E && E.success && E.quarters && E.quarters[0]
  if (q0 && PERIOD_REPRT[q0.period] && Number(q0.date.slice(0, 4)) > L) {
    const y = Number(q0.date.slice(0, 4)), p = PERIOD_REPRT[q0.period]
    const d = await get(acntAllUrl(key, corp, y, REPRT[p], fs), `${y}:${p}:${fs}`)
    if (d.status === '000' && d.list.length) { q = fundFacts(d.list); qYear = y; asOfQ = q0.date }
  }
  const dps = {}
  for (let y = L; y >= L - 9; y -= 3) {
    const d = await get(alotUrl(key, corp, y))
    if (d.status !== '000') break
    for (const [k, v] of Object.entries(alotDps(d.list, y))) if (dps[k] == null && v != null) dps[k] = v
  }
  const F = dartFundamentals({ fy, q, qYear, E, dps, closes, asOfQ })
  if (F.success && fin) F.fin = true
  return { F, calls }
}
// 파일에 둘 재무 — 소수 자리를 줄인다(화면·판정은 이 값으로 다시 잰다)
export function compactFund(F) {
  if (!F || !F.success) return null
  const r = (v, d) => (Number.isFinite(v) ? +v.toFixed(d) : null)
  return {
    success: true, source: 'DART', asOf: F.asOf, price: F.price, marketCap: r(F.marketCap, 1), eps: r(F.eps, 1), bvps: r(F.bvps, 1),
    fcfTtm: r(F.fcfTtm, 1), netDebt: r(F.netDebt, 1), peMed5y: r(F.peMed5y, 2), currentRatio: r(F.currentRatio, 3),
    ltDebt: r(F.ltDebt, 1), workingCapital: r(F.workingCapital, 1), divYears: F.divYears, divFrom: F.divFrom, divCapped: !!F.divCapped,
    ...(F.fin ? { fin: true } : {}),
    years: F.years.map(y => ({ fy: y.fy, end: y.end, eps: r(y.eps, 1), roe: r(y.roe, 1), opMargin: r(y.opMargin, 1), fcf: r(y.fcf, 1) })),
    epsSource: 'DART',
  }
}
