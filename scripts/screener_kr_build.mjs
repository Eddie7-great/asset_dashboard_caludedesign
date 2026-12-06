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
//  - 실적: 국내 공시(DART) 키가 없어 받지 않는다 → 실적 신호는 '자료 없음'(판정을 낮추지 않고 화면이 '따로 확인' 문구).
//  - 가치투자: 하지 않는다(재무 자료 없음). 화면의 국내 모드는 추세추종 탭만.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadRules, rsRanks, trendOf, tvRanks } from './screener_build.mjs'

const ROOT = new URL('../', import.meta.url)
export const KR_OUT_PATH = fileURLToPath(new URL('data/screener-kr.json', ROOT))
export const KR_UNIVERSE_NAME = '코스피·코스닥 시가총액 상위 300'
export const KR_TOP = 300
const UA = 'asset-dashboard-screener/1.0 (GitHub Actions; personal dashboard)'
const NAVER = 'https://m.stock.naver.com/api/stocks'
export const rankUrl = (mkt, page) => `${NAVER}/marketValue/${mkt}?page=${page}&pageSize=100`
export const industryListUrl = (page) => `${NAVER}/industry?page=${page}&pageSize=100`
export const industryUrl = (no, page) => `${NAVER}/industry/${no}?page=${page}&pageSize=100`
export const fchartUrl = (sym, count = 500) => `https://fchart.stock.naver.com/sise.nhn?symbol=${encodeURIComponent(sym)}&timeframe=day&count=${count}&requestType=0`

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

  // 4) 상대강도 순위(300 안) → 판정
  const perfs = {}
  for (const [t, bars] of Object.entries(barsOf)) { const c = bars.map(b => b.c); perfs[t] = R.mnvWeightedPerf(c, c.length - 1) }
  const ranks = rsRanks(perfs)
  const r2 = (v, d = 2) => (Number.isFinite(v) ? +v.toFixed(d) : null)
  const rows = [], tvs = {}
  for (const u of universe) {
    const bars = barsOf[u.t]; if (!bars) continue
    const last = bars[bars.length - 1], prevBar = bars[bars.length - 2]
    const res = trendOf(R, bars, bench, ranks[u.t] ?? null, null, 'KRW')
    tvs[u.t] = res.tv
    rows.push({ t: u.t, name: u.name, mkt: u.mkt, sector: krSectorGroup(ind.map[u.t]), ind: ind.map[u.t] || null, price: last.c, chg: prevBar ? r2((last.c / prevBar.c - 1) * 100) : null, mcap: u.mcap, trend: res.trend })
  }
  const tvr = tvRanks(tvs)
  for (const row of rows) if (tvr[row.t]) row.trend.tvRank = tvr[row.t]
  const asOf = new Date(kospi[kospi.length - 1].t * 1000).toISOString().slice(0, 10)
  return { asOf, builtAt: new Date(nowMs).toISOString(), universe: KR_UNIVERSE_NAME, cur: 'KRW', bench: 'kospi', failures: failed.sort(), rows }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const doc = await build()
  fs.writeFileSync(KR_OUT_PATH, JSON.stringify(doc) + '\n')
  const n = (vs) => doc.rows.filter(r => vs.includes(r.trend.v)).length
  console.log(JSON.stringify({ asOf: doc.asOf, rows: doc.rows.length, buy: n(['buy']), wait: n(['wait']), failures: doc.failures.length }))
}
