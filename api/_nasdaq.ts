// 차트 공부의 '실적·옵션' 표시 전용 — Nasdaq.com 공개 JSON(키 없음, 미국 상장 종목만).
//  - 옵션 가격대: 가장 가까운 월물 만기(셋째 금요일)의 행사가별 미결제약정(OI, 전날 장 마감 기준 — OPRA 집계)으로
//      콜 벽 = 지금 가격 이상 행사가 중 콜 OI 가 가장 많은 곳, 풋 벽 = 지금 가격 이하 중 풋 OI 가 가장 많은 곳,
//      맥스페인 = 그 가격에서 만기를 맞으면 옵션 매수자가 받을 돈의 합이 가장 작은 행사가.
//  - 실적 발표일: 최근 4분기 발표일·EPS·예상치(Zacks 집계).
//  - 공식 API 가 아니다(사이트가 쓰는 JSON). 형식이 바뀌거나 막히면 success:false — 화면은 그 표시만 뺀다.
//  - 시세·배당·환율에는 쓰지 않는다(시세 단일 기준 — CLAUDE.md).

export const NASDAQ_BASE = 'https://api.nasdaq.com/api';
export const NASDAQ_TTL_MS = 60 * 60 * 1000; // 한 시간 — OI 는 하루 한 번 바뀐다

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: any): number | null => {
  if (v == null) return null;
  const n = Number(String(v).replace(/[$,%\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

// 그 달 셋째 금요일(UTC 날짜)
export function thirdFriday(y: number, m0: number): Date {
  const first = new Date(Date.UTC(y, m0, 1));
  const add = (5 - first.getUTCDay() + 7) % 7;
  return new Date(Date.UTC(y, m0, 1 + add + 14));
}
// 오늘(뉴욕 날짜 'YYYY-MM-DD') 뒤의 가장 가까운 월물 만기 — 만기 당일은 다음 달로 넘긴다(그날 OI 는 곧 사라진다)
export function nextMonthlyExpiry(today: string): string {
  const [y, m] = today.split('-').map(Number);
  for (let k = 0; k < 3; k++) {
    const d = thirdFriday(y, m - 1 + k);
    if (ymd(d) > today) return ymd(d);
  }
  return ymd(thirdFriday(y, m + 2));
}

export type OiRow = { strike: number; callOI: number; putOI: number };
export function parseOptionChain(json: any): OiRow[] {
  const rows = json && json.data && json.data.table && Array.isArray(json.data.table.rows) ? json.data.table.rows : [];
  const out: OiRow[] = [];
  for (const r of rows) {
    const strike = num(r && r.strike);
    if (strike == null || strike <= 0) continue; // 만기 묶음 머리줄(strike 없음)
    out.push({ strike, callOI: num(r.c_Openinterest) || 0, putOI: num(r.p_Openinterest) || 0 });
  }
  return out.sort((a, b) => a.strike - b.strike);
}
// 콜 벽·풋 벽·맥스페인 — OI 가 하나도 없으면 null.
// 벽은 지금 가격 ±band(기본 25%) 안에서만 찾는다 — 멀리 떨어진 보험용 풋(예: SPY −35%)이 '벽'으로 잡히지 않게.
export const WALL_BAND = 0.25;
export function optionLevels(rows: OiRow[], spot: number, band = WALL_BAND) {
  const callOI = rows.reduce((s, r) => s + r.callOI, 0), putOI = rows.reduce((s, r) => s + r.putOI, 0);
  if (!rows.length || callOI + putOI <= 0) return null;
  const best = (list: OiRow[], k: 'callOI' | 'putOI') => list.reduce<OiRow | null>((b, r) => (r[k] > 0 && (!b || r[k] > b[k]) ? r : b), null);
  const cw = best(rows.filter(r => r.strike >= spot && r.strike <= spot * (1 + band)), 'callOI');
  const pw = best(rows.filter(r => r.strike <= spot && r.strike >= spot * (1 - band)), 'putOI');
  let mp: number | null = null, low = Infinity;
  for (const k of rows) {
    let pay = 0;
    for (const r of rows) pay += r.callOI * Math.max(0, k.strike - r.strike) + r.putOI * Math.max(0, r.strike - k.strike);
    if (pay < low) { low = pay; mp = k.strike; }
  }
  return {
    callWall: cw ? cw.strike : null, callWallOI: cw ? cw.callOI : null,
    putWall: pw ? pw.strike : null, putWallOI: pw ? pw.putOI : null,
    maxPain: mp, callOI, putOI, putCallRatio: callOI > 0 ? putOI / callOI : null,
  };
}
// 'LAST TRADE: $423.33 (AS OF DEC 2, 2026 11:15 AM ET)' → 423.33
export function parseLastTrade(json: any): number | null {
  const t = String((json && json.data && json.data.lastTrade) || '');
  const m = t.match(/\$\s*([0-9][0-9,]*\.?[0-9]*)/);
  return m ? num(m[1]) : null;
}
// 실적 발표일 — 'M/D/YYYY' → 'YYYY-MM-DD', 오래된 것이 먼저
export function parseEarningsDates(json: any) {
  const rows = json && json.data && json.data.earningsSurpriseTable && Array.isArray(json.data.earningsSurpriseTable.rows)
    ? json.data.earningsSurpriseTable.rows : [];
  const out: { date: string; eps: number | null; est: number | null }[] = [];
  for (const r of rows) {
    const m = String((r && r.dateReported) || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) continue;
    out.push({ date: `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`, eps: num(r.eps), est: num(r.consensusForecast) });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function getJson(url: string): Promise<any> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' } });
    if (!r.ok) throw new Error('nasdaq_http_' + r.status);
    return await r.json();
  } finally { clearTimeout(timer); }
}

const cache = new Map<string, { at: number; value: any }>();
// 한 종목의 실적 발표일 + 옵션 가격대. 둘 중 하나만 받아도 성공(못 받은 쪽은 null).
export async function chartEvents(tkr: string, now = new Date()) {
  const hit = cache.get(tkr);
  if (hit && now.getTime() - hit.at < NASDAQ_TTL_MS) return hit.value;
  const today = new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10); // 뉴욕 날짜(서머타임 무시 근사)
  const expiry = nextMonthlyExpiry(today), sym = encodeURIComponent(tkr.toLowerCase());
  // ETF(SPY·QQQ 등)는 assetclass=etf 로만 준다 — 주식으로 먼저 묻고 행이 없으면 ETF 로 한 번 더
  const chainOf = async () => {
    const q = (cls: string) => getJson(`${NASDAQ_BASE}/quote/${sym}/option-chain?assetclass=${cls}&limit=2000&money=all&type=all&fromdate=${expiry}&todate=${expiry}`);
    const a = await q('stocks').catch(() => null);
    return a && parseOptionChain(a).length ? a : q('etf');
  };
  const [chain, earn] = await Promise.allSettled([chainOf(), getJson(`${NASDAQ_BASE}/company/${sym}/earnings-surprise`)]);
  let options = null;
  if (chain.status === 'fulfilled') {
    const spot = parseLastTrade(chain.value), lv = spot ? optionLevels(parseOptionChain(chain.value), spot) : null;
    if (lv) options = { expiry, spot, ...lv };
  }
  const earnings = earn.status === 'fulfilled' ? parseEarningsDates(earn.value) : [];
  const value = options || earnings.length
    ? { success: true, source: 'Nasdaq.com', asOf: today, options, earnings }
    : { success: false, error: 'nasdaq_unavailable' };
  cache.set(tkr, { at: now.getTime(), value });
  return value;
}
