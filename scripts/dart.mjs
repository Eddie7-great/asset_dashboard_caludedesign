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
export async function dartCompany(key, corp, today, { fetchImpl = fetch, wait = 120, fsHint = null } = {}) {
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

// ── 가치투자 재무(시험 — 시안용) ──
// 재무상태표(BS)·현금흐름표(CF)·손익(IS/CIS)의 줄을 끝 이름(account_id) 먼저, 없으면 계정 이름으로 찾는다.
export const alotUrl = (key, corp, year) => `${DART_API}/alotMatter.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${corp}&bsns_year=${year}&reprt_code=${REPRT.FY}`
export const stockTotUrl = (key, corp, year, reprt) => `${DART_API}/stockTotqySttus.json?crtfc_key=${encodeURIComponent(key)}&corp_code=${corp}&bsns_year=${year}&reprt_code=${reprt}`
const sjRows = (list, divs) => (Array.isArray(list) ? list : []).filter(r => r && divs.includes(String(r.sj_div))).sort((a, b) => Number(a.ord) - Number(b.ord))
const findIn = (list, divs, ids, re) => { const rows = sjRows(list, divs); return rows.find(r => idIs(r, ids)) || (re ? rows.find(r => re.test(String(r.account_nm || '').replace(/\s/g, ''))) : null) || null }
const v3 = (r) => (r ? [amt(r.thstrm_amount), amt(r.frmtrm_amount), amt(r.bfefrmtrm_amount)] : [null, null, null])
// 차입금·사채 — 리스부채는 넣지 않는다(미국 LongTermDebt 와 같게). 이름이 겹치는 합계 줄('차입금' 하나)은 쓰지 않는다.
const DEBT_CUR_RE = /^(단기차입금|단기사채|유동성장기차입금|유동성장기부채|유동성사채|유동성차입금|유동성장기사채)$/
const DEBT_LT_RE = /^(장기차입금|사채|장기사채|비유동차입금|비유동사채)$/
export function fundFacts(list) {
  const bs = (ids, re) => v3(findIn(list, ['BS'], ids, re))
  const sumRe = (re) => { const rows = sjRows(list, ['BS']).filter(r => re.test(String(r.account_nm || '').replace(/\s/g, ''))); return [0, 1, 2].map(i => rows.length ? rows.reduce((a, r) => a + (v3(r)[i] || 0), 0) : null) }
  return {
    ca: bs(['CurrentAssets'], /^유동자산$/), cl: bs(['CurrentLiabilities'], /^유동부채$/),
    eqOwn: bs(['EquityAttributableToOwnersOfParent'], /^지배기업(의)?소유주(에게)?귀속(되는)?자본$|^지배기업소유지분$/),
    eq: bs(['Equity'], /^자본총계$/),
    cash: bs(['CashAndCashEquivalents'], /^현금및현금성자산$/),
    stDep: bs(['ShortTermDepositsNotClassifiedAsCashEquivalents', 'CurrentFinancialAssetsAtAmortisedCost'], /^단기금융상품$/),
    debtCur: sumRe(DEBT_CUR_RE), debtLt: sumRe(DEBT_LT_RE),
    op: v3(findIn(list, ['IS', 'CIS'], ['OperatingIncomeLoss'], /^영업이익(\(손실\))?$/)),
    rev: v3(pickRow(list, REV_IDS, REV_NAMES)),
    niOwn: v3(pickRow(list, NI_OWNER_IDS) || pickRow(list, NI_IDS, NI_NAMES)),
    eps: (() => { const e = pickEps(list); return e ? [e.cur, e.prev, e.prev2] : [null, null, null] })(),
    ocf: v3(findIn(list, ['CF'], ['CashFlowsFromUsedInOperatingActivities'], /^영업활동(으로인한)?현금흐름$/)),
    capex: v3(findIn(list, ['CF'], ['PurchaseOfPropertyPlantAndEquipment'], /^유형자산의취득$/)),
  }
}
