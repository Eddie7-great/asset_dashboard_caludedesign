#!/usr/bin/env node
// 종목 찾기 '국내' 목록(data/screener-kr.json) — GitHub Actions 배치(.github/workflows/screener-kr.yml)가 부른다.
// 2026-12-06 사용자 결정 '국내 대형주 300' — 코스피·코스닥 시가총액 상위 300종목을 미국 목록과 같은 추세추종 함수로 판정한다.
//
// 판정은 새로 만들지 않는다 — screener_build.mjs 의 loadRules·trendOf(화면 pages/minervini.js 함수 그대로)를 cur 'KRW'(지수 KOSPI)로 부른다.
//
// 자료(모두 네이버 증권 공개 주소, 키 없음 — 앱의 국내 시세 기준과 같은 출처):
//  - 순위: m.stock.naver.com/api/stocks/marketValue/{KOSPI|KOSDAQ} — 보통주만(우선주·스팩·ETF·리츠 제외), 시가총액(억 원) 큰 순 300.
//  - 업종: m.stock.naver.com/api/stocks/industry(업종 79개) → 업종마다 소속 종목. 79개는 300종목에 너무 잘아(한 종목짜리 업종이 수십 개)
//    앱이 정한 큰 묶음 16개(KR_SECTOR_GROUPS)로 모은다 — row.sector = 묶음, row.ind = 네이버 업종 이름 그대로(화면 말풍선).
//  - 일봉: fchart.stock.naver.com/sise.nhn(EUC-KR XML, 'YYYYMMDD|시|고|저|종|거래량') 500봉 + KOSPI 지수. 장중 봉은 버린다.
//  - 상대강도 순위: 300종목 안에서 같은 가중 식으로 1~99점(미국은 약 520종목 안).
//  - 실적(2026-12-07 사용자 결정 'DART 키'): 금감원 OpenDART 분기 보고서(scripts/dart.mjs) — 저장소 비밀값 DART_API_KEY 가 있을 때만.
//    한 종목 8~12번 요청이라 종목마다 7일에 한 번(실패는 3일 뒤) 돌아가며 받고, 받은 실적은 data/screener-kr-earn.json 에 두어
//    다음 실행이 이어 쓴다(KV 없이 — 공시 숫자라 비밀이 아니다). 상세 화면도 이 파일을 읽는다. 키가 없으면 실적은 '자료 없음'.
//  - 가치투자: 아직 하지 않는다(재무 자료 없음). 화면의 국내 모드는 추세추종 탭만.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadRules, rsRanks, trendOf, tvRanks, fundQueue, valueOf } from './screener_build.mjs'
import { dartCorpMap, dartCompany, dartFundCompany, compactFund } from './dart.mjs'

const ROOT = new URL('../', import.meta.url)
export const KR_OUT_PATH = fileURLToPath(new URL('data/screener-kr.json', ROOT))
export const KR_EARN_PATH = fileURLToPath(new URL('data/screener-kr-earn.json', ROOT))
export const KR_UNIVERSE_NAME = '코스피·코스닥 시가총액 상위 300'
export const KR_TOP = 300
const UA = 'asset-dashboard-screener/1.0 (GitHub Actions; personal dashboard)'
const NAVER = 'https://m.stock.naver.com/api/stocks'
export const rankUrl = (mkt, page) => `${NAVER}/marketValue/${mkt}?page=${page}&pageSize=100`
export const industryListUrl = (page) => `${NAVER}/industry?page=${page}&pageSize=100`
export const industryUrl = (no, page) => `${NAVER}/industry/${no}?page=${page}&pageSize=100`
export const fchartUrl = (sym, count = 500, frame = 'day') => `https://fchart.stock.naver.com/sise.nhn?symbol=${encodeURIComponent(sym)}&timeframe=${frame}&count=${count}&requestType=0`
// 한국 국고채 10년(FRED · OECD 장기금리, 월평균) — 가치투자 '국고채보다 나은가'. 공개 CSV, 키 없음(api/macro.ts 와 같은 지표).
export const KR10_SERIES = 'IRLTLT01KRM156N'
export const fredCsvUrl = (id) => `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`
export function lastFredValue(csv) {
  const rows = String(csv || '').trim().split(/\r?\n/).slice(1).map(l => l.split(',')).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Number(v)) && v !== '')
  return rows.length ? { date: rows[rows.length - 1][0], value: Number(rows[rows.length - 1][1]) } : null
}
// 월봉 → [{m:'YYYY-MM', c}] (5년 중앙 PER 의 '12월 종가', 오래된 것이 앞)
export const monthCloses = (xml, nowMs) => fchartBars(xml, nowMs).map(b => ({ m: new Date(b.t * 1000).toISOString().slice(0, 7), c: b.c }))

// 네이버 업종 → 큰 묶음(앱의 분류, 증권사 공식 분류가 아님). 목록에 없는 새 업종은 '기타'.
export const KR_SECTOR_GROUPS = {
  '반도체': ['반도체와반도체장비'],
  'IT 하드웨어': ['전자장비와기기', '전자제품', '디스플레이장비및부품', '디스플레이패널', '컴퓨터와주변기기', '사무용전자제품', '핸드셋', '통신장비'],
  '전기장비·배터리': ['전기장비', '전기제품'],
  '방산·기계': ['우주항공과국방', '기계'],
  '조선': ['조선'],
  '자동차': ['자동차', '자동차부품'],
  '철강·소재': ['철강', '비철금속', '종이와목재', '포장재', '건축자재', '건축제품'],
  '화학·에너지': ['화학', '석유와가스', '에너지장비및서비스'],
  '바이오·헬스케어': ['제약', '생물공학', '생명과학도구및서비스', '건강관리장비와용품', '건강관리업체및서비스', '건강관리기술'],
  '금융': ['은행', '증권', '생명보험', '손해보험', '카드', '기타금융', '창업투자'],
  '지주회사': ['복합기업'],
  '인터넷·게임·미디어': ['양방향미디어와서비스', '게임엔터테인먼트', '방송과엔터테인먼트', '소프트웨어', 'IT서비스', '광고', '출판'],
  '소비재·유통': ['화장품', '식품', '음료', '담배', '섬유,의류,신발,호화품', '가정용기기와용품', '가정용품', '가구', '레저용장비와제품', '문구류', '백화점과일반상점', '전문소매', '식품과기본식료품소매', '인터넷과카탈로그소매', '무역회사와판매업체', '판매업체', '호텔,레스토랑,레저', '교육서비스', '다각화된소비자서비스'],
  '운송': ['해운사', '항공사', '항공화물운송과물류', '도로와철도운송', '운송인프라'],
  '건설·부동산': ['건설', '부동산'],
  '통신·유틸리티': ['다각화된통신서비스', '무선통신서비스', '전기유틸리티', '가스유틸리티', '복합유틸리티'],
}
const KR_GROUP_OF = new Map(Object.entries(KR_SECTOR_GROUPS).flatMap(([g, list]) => list.map(n => [n, g])))
export const krSectorGroup = (ind) => (ind ? KR_GROUP_OF.get(ind) || '기타' : null)

// ── 순위 ──
const num = (s) => { const n = Number(String(s == null ? '' : s).replace(/,/g, '')); return Number.isFinite(n) ? n : null }
// 우선주(이름 끝 '우'·'우B'·'우(전환)' 등)와 스팩은 뺀다 — 같은 회사가 두 번 나오거나 추세 판단이 맞지 않는다
export const KR_PREF_RE = /우[A-Z]?$|우\(전환\)$|[0-9]우[A-Z]?$/
export const KR_SPAC_RE = /스팩|기업인수목적/
export function rankRows(json, mkt) {
  const list = json && Array.isArray(json.stocks) ? json.stocks : []
  return list.filter(s => s && s.stockEndType === 'stock' && /^[0-9A-Z]{6}$/.test(String(s.itemCode || '')))
    .filter(s => !KR_PREF_RE.test(String(s.stockName || '')) && !KR_SPAC_RE.test(String(s.stockName || '')))
    .map(s => ({ t: String(s.itemCode), name: String(s.stockName || '').trim(), mkt, mcap: num(s.marketValue) }))
    .filter(s => s.name && Number.isFinite(s.mcap) && s.mcap > 0)
}
export function topUniverse(rows, n = KR_TOP) {
  const seen = new Set()
  return rows.slice().sort((a, b) => b.mcap - a.mcap || (a.t < b.t ? -1 : 1)).filter(r => !seen.has(r.t) && seen.add(r.t)).slice(0, n)
}

// ── 일봉 ──
// 'YYYYMMDD|시|고|저|종|거래량' → 화면 봉 모양({t 초, o h l c v}). 시각은 그날 UTC 0시(지수와 같은 날로 맞춘다 — mnvAlignBench 는 UTC 일).
// 오늘(한국 날짜) 봉은 장 마감(15:30) 전이면 버린다 — 화면의 '장중 봉 버림'과 같은 규칙.
export function fchartBars(xml, nowMs = Date.now()) {
  const kst = new Date(nowMs + 9 * 3600000)
  const today = kst.toISOString().slice(0, 10).replace(/-/g, '')
  const open = kst.getUTCHours() * 60 + kst.getUTCMinutes() < 15 * 60 + 40
  const bars = []
  for (const m of String(xml || '').matchAll(/data="([0-9]{8})\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^"]*)"/g)) {
    const [, d, o, h, l, c, v] = m
    const vals = [o, h, l, c].map(Number)
    if (!vals.every(x => Number.isFinite(x) && x > 0)) continue
    if (d === today && open) continue
    const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) / 1000
    bars.push({ t, o: vals[0], h: vals[1], l: vals[2], c: vals[3], v: Number.isFinite(+v) && +v > 0 ? +v : 0 })
  }
  return bars.sort((a, b) => a.t - b.t)
}

// ── 받기 ──
async function get(url, asText = false, timeoutMs = 15000) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctl.signal })
    if (!r.ok) throw new Error(`http_${r.status}`)
    if (!asText) return await r.json()
    return new TextDecoder('euc-kr').decode(await r.arrayBuffer())
  } finally { clearTimeout(timer) }
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
async function retry(fn, tries = 3, wait = 1200) {
  let last
  for (let k = 0; k < tries; k++) { try { return await fn() } catch (e) { last = e; await sleep(wait * (k + 1)) } }
  throw last
}
async function pool(items, n, fn) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k) } }))
}

async function fetchRanking() {
  const rows = []
  for (const mkt of ['KOSPI', 'KOSDAQ']) {
    // 코스피는 3쪽(300), 코스닥은 2쪽(200)이면 합친 상위 300을 넉넉히 덮는다
    for (let page = 1; page <= (mkt === 'KOSPI' ? 4 : 2); page++) {
      rows.push(...rankRows(await retry(() => get(rankUrl(mkt, page))), mkt))
      await sleep(150)
    }
  }
  return rows
}
async function fetchIndustries(codes) {
  const want = new Set(codes), out = {}
  const groups = []
  for (let page = 1; page <= 3; page++) {
    const d = await retry(() => get(industryListUrl(page)))
    const g = d && Array.isArray(d.groups) ? d.groups : []
    groups.push(...g)
    if (g.length < 100) break
  }
  await pool(groups, 4, async (g) => {
    for (let page = 1; page <= 10; page++) {
      let d
      try { d = await retry(() => get(industryUrl(g.no, page))) } catch { break }
      const list = d && Array.isArray(d.stocks) ? d.stocks : []
      for (const s of list) if (want.has(s.itemCode) && !out[s.itemCode]) out[s.itemCode] = String(g.name || '').trim()
      if (list.length < 100) break
      await sleep(100)
    }
  })
  return { map: out, groups: groups.length }
}

// 파일에 둘 실적 — 증가율·이익률은 소수 1자리(파일 크기), EPS 는 원 단위 그대로
const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null)
export function compactEarnings(E) {
  if (!E || !E.success) return null
  return {
    success: true, source: 'DART', fs: E.fs,
    quarters: E.quarters.map(q => ({ date: q.date, period: q.period, eps: q.eps, epsGrowth: r1(q.epsGrowth), revGrowth: r1(q.revGrowth), margin: r1(q.margin), derived: !!q.derived })),
    annual: { eps3y: r1(E.annual && E.annual.eps3y), rev3y: r1(E.annual && E.annual.rev3y) },
  }
}
const envNum = (k, d) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? n : d }
// 한국 날짜(공시·보고서 해는 한국 기준)
const kstDate = (ms) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10)

// 실적 보관 파일을 읽고 오늘 차례인 종목만 DART 에서 새로 받는다. 키가 없거나 막히면 보관한 것만 쓴다.
// DART 응답이 GitHub 러너에서 요청당 8초 남짓이라(2026-12-07 시험) 몇 회사를 동시에(SCREENER_KR_EARN_POOL, 기본 5) 받고,
// 한 실행은 SCREENER_KR_EARN_PER_RUN(기본 60)종목까지 — 300종목은 처음 닷새에 채워지고 그 뒤로는 하루 40여 종목(7일 주기).
// 회사 고유번호(cc)는 보관 파일에 남겨, 새 종목이 없으면 회사 목록(zip, 러너에서 4분 걸림)을 받지 않는다.
// 같은 차례에 가치투자 재무(F, dart.mjs dartFundCompany)도 받는다 — 실적이 받은 보고서는 다시 받지 않는다. 재무를 못 받아도 실적은 남긴다.
// deps.closes(t) = 네이버 월봉(5년 중앙 PER), deps.finOf(t) = 금융회사(은행·보험·증권 — 화면이 판정하지 않음).
export async function refreshEarnings(codes, prev, nowMs, log, deps = {}) {
  const key = String(process.env.DART_API_KEY || '').trim()
  const today = kstDate(nowMs)
  const rows = {}
  for (const t of codes) if (prev && prev[t]) rows[t] = prev[t]
  const stat = { fetched: 0, ok: 0, calls: 0, stopped: null, errs: {}, found: {} }
  if (!key) { log('DART_API_KEY 없음 — 실적은 보관한 것만'); return { rows, stat } }
  // fundQueue 는 '재무(F)가 없으면 실패(retryDays 뒤 다시)'로 본다 — 실적과 재무가 둘 다 있어야 성공.
  // 재무 칸(F)이 생기기 전(2026-12-07)에 받은 줄은 처음 보는 종목처럼 맨 앞에 둔다.
  const seen = Object.fromEntries(Object.entries(rows).map(([t, v]) => [t, { at: 'F' in v ? v.at : null, F: v.E && v.F ? v.E : null }]))
  const queue = fundQueue(codes, seen, today, envNum('SCREENER_KR_EARN_REFRESH_DAYS', 7), envNum('SCREENER_KR_EARN_PER_RUN', 60), envNum('SCREENER_KR_EARN_RETRY_DAYS', 3))
  // 확인용: SCREENER_KR_EARN_FIRST='005930,000660' 이면 그 종목을 줄 맨 앞에(시험 실행에서 표본을 먼저 본다)
  const first = String(process.env.SCREENER_KR_EARN_FIRST || '').split(',').filter(t => codes.includes(t))
  if (first.length) { const rest = queue.filter(t => !first.includes(t)); queue.splice(0, queue.length, ...first, ...rest.slice(0, Math.max(0, queue.length - first.length))) }
  const ccOf = (t) => (rows[t] && /^\d{8}$/.test(String(rows[t].cc || '')) ? rows[t].cc : null)
  let corp = null
  if (queue.some(t => !ccOf(t))) {
    try { corp = await (deps.corpMap || dartCorpMap)(key); log(`DART 상장회사 ${corp.size}곳`) } catch (e) {
      stat.stopped = String(e.message || 'dart_failed'); log('DART 회사 목록 실패 →', stat.stopped, '(키를 확인하세요)')
      if (/dart_status_/.test(stat.stopped)) return { rows, stat }
    }
  }
  const company = deps.company || dartCompany, fundCompany = deps.fundCompany || dartFundCompany
  stat.fund = 0
  const note = (t, err) => { (stat.errs[err] = stat.errs[err] || []).push(t) }
  let i = 0, failRun = 0
  const work = async () => {
    while (i < queue.length && !stat.stopped) {
      const t = queue[i++]
      const cc = ccOf(t) || (corp && corp.get(t)) || null
      if (!cc) { if (corp) { rows[t] = { at: today, E: null, err: 'dart_no_corp' }; note(t, 'dart_no_corp') } continue }
      try {
        const cache = new Map()
        const r = await company(key, cc, today, { fsHint: rows[t] && rows[t].E ? rows[t].E.fs : null, cache })
        stat.calls += r.calls; stat.fetched++; failRun = 0
        const E = compactEarnings(r.E)
        // 새로 받지 못했으면(분기 보고서가 아직 없는 등) 직전 실적을 남기지 않는다 — 오래된 실적으로 판정하지 않는다
        rows[t] = { at: today, cc, E, err: E ? null : String((r.E && r.E.error) || 'dart_failed') }
        if (E) stat.ok++; else { note(t, rows[t].err); if (r.found != null) stat.found[t] = r.found }
        // 재무 — 실패해도 실적은 그대로. 키·한도 문제(dart_status_)만 위로 던져 실행을 멈춘다.
        try {
          let closes = []
          try { closes = deps.closes ? await deps.closes(t) : [] } catch { closes = [] }
          const f = await fundCompany(key, cc, today, { fs: r.fs || 'CFS', E: r.E, closes, fin: !!(deps.finOf && deps.finOf(t)), cache })
          stat.calls += f.calls
          const F = compactFund(f.F)
          rows[t].F = F; if (F) stat.fund++; else rows[t].ferr = String((f.F && f.F.error) || 'dart_failed')
        } catch (e) {
          const m = String((e && e.message) || 'dart_failed')
          if (/dart_status_/.test(m)) throw e
          rows[t].F = null; rows[t].ferr = m
        }
      } catch (e) {
        const m = String((e && e.message) || 'dart_failed')
        // 키·하루 한도·점검이면 이 실행의 DART 를 멈춘다. 끊김이 여러 회사 이어지면 서버 문제로 보고 멈춘다.
        if (/dart_status_/.test(m) || ++failRun >= 8) { stat.stopped = m; log('DART 멈춤 →', m, `(이번 실행 ${stat.fetched}종목까지)`); break }
        rows[t] = { ...(rows[t] || {}), at: today, cc, E: null, err: m }; note(t, m)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(envNum('SCREENER_KR_EARN_POOL', 5), queue.length)) }, work))
  return { rows, stat }
}

export async function build(nowMs = Date.now()) {
  const R = loadRules()
  const log = (...a) => console.log('[screener-kr]', ...a)

  // 1) 시가총액 상위 300
  const universe = topUniverse(await fetchRanking())
  if (universe.length < KR_TOP * 0.9) throw new Error(`순위가 ${universe.length}종목뿐 — 이번 실행은 쓰지 않는다`)
  log(`순위 ${universe.length}종목 · 300위 시가총액 ${universe[universe.length - 1].mcap}억`)

  // 2) 업종(못 받아도 판정은 그대로 — 업종 칸·섹터 온도만 빈다)
  let ind = { map: {}, groups: 0 }
  try { ind = await fetchIndustries(universe.map(u => u.t)) } catch (e) { log('업종 받기 실패 →', e.message) }
  log(`업종 ${ind.groups}개 · 업종 찾은 종목 ${Object.keys(ind.map).length}`)

  // 3) 일봉 + KOSPI
  const kospi = fchartBars(await retry(() => get(fchartUrl('KOSPI'), true)), nowMs)
  if (kospi.length < 330) throw new Error('KOSPI 일봉을 받지 못함')
  const bench = kospi.map(b => ({ t: b.t, c: b.c }))
  const barsOf = {}, failed = []
  await pool(universe, 6, async (u) => {
    try {
      const bars = fchartBars(await retry(() => get(fchartUrl(u.t), true)), nowMs)
      if (bars.length >= 260) barsOf[u.t] = bars; else failed.push(u.t)
    } catch { failed.push(u.t) }
    await sleep(80)
  })
  log(`일봉 ${Object.keys(barsOf).length}/${universe.length} (짧거나 실패 ${failed.length})`)
  if (Object.keys(barsOf).length < universe.length * 0.8) throw new Error(`일봉을 ${failed.length}종목 못 받음 — 이번 실행은 쓰지 않는다`)

  // 4) 실적(DART) — 보관 파일 + 오늘 차례인 종목
  const prevEarn = (() => { try { return JSON.parse(fs.readFileSync(KR_EARN_PATH, 'utf8')).rows || {} } catch { return {} } })()
  const finSet = new Set(universe.filter(u => krSectorGroup(ind.map[u.t]) === '금융').map(u => u.t))
  const earn = await refreshEarnings(Object.keys(barsOf).sort(), prevEarn, nowMs, log, {
    closes: async (t) => monthCloses(await retry(() => get(fchartUrl(t, 84, 'month'), true)), nowMs),
    finOf: (t) => finSet.has(t),
  })
  const es = earn.stat
  log(`실적 새로 받음 ${es.fetched}(성공 ${es.ok} · 재무 ${es.fund || 0}) · 요청 ${es.calls}번 · 보관 실적 ${Object.values(earn.rows).filter(v => v.E).length} 재무 ${Object.values(earn.rows).filter(v => v.F).length}${es.stopped ? ' · 멈춤 ' + es.stopped : ''}`)
  const ferrs = {}; for (const [t, v] of Object.entries(earn.rows)) if (v.ferr && v.at === kstDate(nowMs)) (ferrs[v.ferr] = ferrs[v.ferr] || []).push(t)
  if (Object.keys(ferrs).length) log('재무 실패 이유 →', JSON.stringify(Object.fromEntries(Object.entries(ferrs).map(([k, v]) => [k, `${v.length} (${v.slice(0, 10).join(' ')})`]))))
  if (Object.keys(es.errs).length) log('실적 실패 이유 →', JSON.stringify(Object.fromEntries(Object.entries(es.errs).map(([k, v]) => [k, `${v.length} (${v.slice(0, 10).join(' ')})`]))))
  for (const [t, f] of Object.entries(es.found).slice(0, 8)) log('실패 종목이 받은 보고서', t, f || '없음')
  // 눈으로 맞춰 볼 표본(공시 숫자 — 비밀값 없음)
  for (const t of ['005930', '000660', '005380', '105560']) {
    const E = earn.rows[t] && earn.rows[t].E
    if (E) log('표본', t, JSON.stringify({ fs: E.fs, q: E.quarters.slice(0, 5).map(q => [q.date.slice(0, 7), q.eps, q.epsGrowth, q.revGrowth, q.margin]), annual: E.annual }))
    const F = earn.rows[t] && earn.rows[t].F
    if (F) log('재무 표본', t, JSON.stringify({ asOf: F.asOf, eps: F.eps, bvps: F.bvps, fcf: F.fcfTtm, nd: F.netDebt, pe5: F.peMed5y, cr: F.currentRatio, div: F.divYears, fin: !!F.fin, last: F.years.slice(-1)[0] }))
  }
  // 국고채 10년(못 받으면 '국고채보다 나은가'만 판정 보류)
  let M = null
  try { const v = lastFredValue(await retry(() => get(fredCsvUrl(KR10_SERIES), true, 25000))); if (v) { M = { kr10: v.value }; log(`국고채 10년 ${v.value}% (${v.date})`) } } catch (e) { log('국고채 10년 받기 실패 →', e.message) }

  // 5) 상대강도 순위(300 안) → 판정
  const perfs = {}
  for (const [t, bars] of Object.entries(barsOf)) { const c = bars.map(b => b.c); perfs[t] = R.mnvWeightedPerf(c, c.length - 1) }
  const ranks = rsRanks(perfs)
  const r2 = (v, d = 2) => (Number.isFinite(v) ? +v.toFixed(d) : null)
  const rows = [], tvs = {}
  for (const u of universe) {
    const bars = barsOf[u.t]; if (!bars) continue
    const last = bars[bars.length - 1], prevBar = bars[bars.length - 2]
    const er = earn.rows[u.t]
    const res = trendOf(R, bars, bench, ranks[u.t] ?? null, er && er.E ? er.E : null, 'KRW')
    tvs[u.t] = res.tv
    const row = { t: u.t, name: u.name, mkt: u.mkt, sector: krSectorGroup(ind.map[u.t]), ind: ind.map[u.t] || null, price: last.c, chg: prevBar ? r2((last.c / prevBar.c - 1) * 100) : null, mcap: u.mcap, trend: res.trend }
    // 가치투자 — 화면(cbRenderValue)과 같은 함수, 오늘 종가로. 시가총액은 네이버 값 그대로 둔다.
    if (er && er.F) row.value = valueOf(R, er.F, M, last.c, true).value
    rows.push(row)
  }
  const tvr = tvRanks(tvs)
  for (const row of rows) if (tvr[row.t]) row.trend.tvRank = tvr[row.t]
  const asOf = new Date(kospi[kospi.length - 1].t * 1000).toISOString().slice(0, 10)
  const doc = { asOf, builtAt: new Date(nowMs).toISOString(), universe: KR_UNIVERSE_NAME, cur: 'KRW', bench: 'kospi', earnCount: rows.filter(r => earn.rows[r.t] && earn.rows[r.t].E).length, fundCount: rows.filter(r => r.value).length, failures: failed.sort(), rows }
  // 실적 보관 파일(상세 화면도 읽는다) — 목록과 섞이지 않게 열거되지 않는 속성으로 넘긴다
  Object.defineProperty(doc, 'earn', { value: { builtAt: doc.builtAt, source: 'DART', rows: earn.rows }, enumerable: false })
  return doc
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const doc = await build()
  // 확인용 실행(SCREENER_KR_DRY=1)은 파일을 쓰지 않는다 — 브랜치에서 DART 응답을 맞춰 볼 때
  if (process.env.SCREENER_KR_DRY !== '1') {
    fs.writeFileSync(KR_OUT_PATH, JSON.stringify(doc) + '\n')
    if (doc.earn && Object.keys(doc.earn.rows).length) fs.writeFileSync(KR_EARN_PATH, JSON.stringify(doc.earn) + '\n')
  }
  const n = (vs) => doc.rows.filter(r => vs.includes(r.trend.v)).length
  console.log(JSON.stringify({ asOf: doc.asOf, rows: doc.rows.length, buy: n(['buy']), wait: n(['wait']), earn: doc.earnCount, failures: doc.failures.length }))
}
