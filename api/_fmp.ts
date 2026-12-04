// FMP(Financial Modeling Prep) — 종목 찾기 상세(trend2·value2)의 미국 종목 재무·실적 전용(2026-12-02 사용자 결정 '재무·실적만 FMP').
//  - 시세·환율·금·코인·배당은 쓰지 않는다(시세 단일 기준 — CLAUDE.md).
//  - 키는 Vercel 환경변수 FMP_API_KEY 하나. 응답·로그에 키를 남기지 않는다. 키가 없으면 부르지 않고 실패로 둔다.
//  - 무료 요금제는 한 번에 5줄까지만 준다(연간 5년·분기 5개, 2026-12-02 실측) — limit 을 5 넘게 보내지 않는다.
//  - 한 종목에 하루 1번만 부르도록 KV(서버 전용 키, api/kv.ts allowlist 밖)에 담아 둔다.
//  - 금액 단위는 '억 달러'(1e8) — 화면(pages/minervini.js)이 fcfTtm/marketCap 과 '$…억' 으로 쓴다.

export const FMP_BASE = 'https://financialmodelingprep.com/stable';
export const FMP_LIMIT = 5;
export const FMP_CACHE_PREFIX = 'fmp:v1:';
export const FMP_TTL_OK = 86400;      // 성공 — 하루
export const FMP_TTL_FAIL = 3600;     // 실패(요금제 밖 종목 등) — 한 시간, 호출 한도를 아낀다
const EOK = 1e8;
export const US_TICKER_RE = /^[A-Z][A-Z.\-]{0,9}$/;

const num = (v: any): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const eok = (v: any): number | null => { const n = num(v); return n == null ? null : n / EOK; };
const rows = (v: any): any[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
const pct = (a: number | null, b: number | null): number | null => (a == null || b == null || b <= 0 ? null : (a / b - 1) * 100);
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const yearOf = (r: any): string => String(r.fiscalYear || String(r.date || '').slice(0, 4));
const epsOf = (r: any): number | null => num(r.epsDiluted) ?? num(r.eps);

// 연평균 성장률(%) — 시작·끝이 모두 양수일 때만
function cagr(end: number | null, start: number | null, years: number): number | null {
  if (end == null || start == null || start <= 0 || end <= 0 || years <= 0) return null;
  return (Math.pow(end / start, 1 / years) - 1) * 100;
}

export type FmpRaw = {
  incomeA?: any; incomeQ?: any; balanceA?: any; cashflowA?: any; cashflowQ?: any; ratiosA?: any; quote?: any;
};

// 재무 — pages/minervini.js 의 trdQuality·trdPrice·trdGraham 이 읽는 모양.
export function fmpFundamentals(raw: FmpRaw) {
  const incA = rows(raw.incomeA), incQ = rows(raw.incomeQ), bal = rows(raw.balanceA)[0];
  const cfA = rows(raw.cashflowA), cfQ = rows(raw.cashflowQ), ratA = rows(raw.ratiosA), q = rows(raw.quote)[0];
  if (incA.length < 3 || !bal) return { success: false, error: 'fmp_no_statements' };
  const price = q ? num(q.price) : null;
  // 최근 4분기 합(TTM) — 4개가 모두 있을 때만
  const last4 = (list: any[], pick: (r: any) => number | null) => {
    const vals = list.slice(0, 4).map(pick);
    return vals.length === 4 && vals.every(v => v != null) ? (vals as number[]).reduce((a, b) => a + b, 0) : null;
  };
  const epsTtm = last4(incQ, epsOf);
  const fcfTtmRaw = last4(cfQ, r => num(r.freeCashFlow));
  const shares = incQ.length ? (num(incQ[0].weightedAverageShsOutDil) ?? num(incQ[0].weightedAverageShsOut)) : null;
  const equity = num(bal.totalStockholdersEquity);
  const tca = num(bal.totalCurrentAssets), tcl = num(bal.totalCurrentLiabilities);
  const debt = num(bal.totalDebt), cash = num(bal.cashAndShortTermInvestments) ?? num(bal.cashAndCashEquivalents);
  // 해마다 — 손익(EPS)·비율(ROE·영업이익률·PER)·현금흐름(FCF)을 회계연도로 맞춘다
  const byYear = new Map<string, any>();
  const slot = (y: string) => { if (!byYear.has(y)) byYear.set(y, { fy: y }); return byYear.get(y); };
  for (const r of incA) { const s = slot(yearOf(r)); s.end = String(r.date || '') || null; s.eps = epsOf(r); s.opMarginI = num(r.operatingIncome) != null && num(r.revenue) ? (r.operatingIncome / r.revenue) * 100 : null; }
  for (const r of ratA) {
    const s = slot(yearOf(r)), ni = num(r.netIncomePerShare), bv = num(r.bookValuePerShare);
    s.roe = ni != null && bv != null && bv > 0 ? (ni / bv) * 100 : null;
    s.opMargin = num(r.operatingProfitMargin) != null ? r.operatingProfitMargin * 100 : null;
    s.pe = num(r.priceToEarningsRatio);
  }
  for (const r of cfA) slot(yearOf(r)).fcf = eok(r.freeCashFlow);
  const years = [...byYear.values()].filter(s => s.eps !== undefined).sort((a, b) => (a.fy < b.fy ? -1 : 1))
    .map(s => ({ fy: s.fy, end: s.end ?? null, eps: s.eps ?? null, roe: s.roe ?? null, opMargin: s.opMargin ?? s.opMarginI ?? null, fcf: s.fcf ?? null }));
  const pes = [...byYear.values()].map(s => s.pe).filter((v): v is number => v != null && v > 0);
  return {
    success: true, source: 'FMP',
    asOf: String(incQ.length ? incQ[0].date : incA[0].date || '') || null,
    price,
    marketCap: price != null && shares != null ? (price * shares) / EOK : null,
    eps: epsTtm,
    bvps: equity != null && shares ? equity / shares : null,
    fcfTtm: fcfTtmRaw == null ? null : fcfTtmRaw / EOK,
    netDebt: debt != null && cash != null ? (debt - cash) / EOK : null,
    peMed5y: median(pes),
    currentRatio: tca != null && tcl ? tca / tcl : null,
    ltDebt: eok(bal.longTermDebt),
    workingCapital: tca != null && tcl != null ? (tca - tcl) / EOK : null,
    divYears: null,   // 무료 요금제로는 20년 배당 이력을 받을 수 없다 — 지어내지 않는다(Yahoo 배당 이력으로 채운다 — api/_sec.ts withLongHistory)
    years,
  };
}

// 실적 — trdEarnings 가 읽는 모양. 증가율은 '같은 분기 전년'(4분기 전) 대비라 분기 5개로는 최근 하나만 나온다.
export function fmpEarnings(raw: FmpRaw) {
  const incQ = rows(raw.incomeQ), incA = rows(raw.incomeA);
  if (incQ.length < 1) return { success: false, error: 'fmp_no_quarters' };
  const quarters = incQ.map((r, i) => {
    const prev = incQ[i + 4], eps = epsOf(r), rev = num(r.revenue), ni = num(r.netIncome);
    const pe = prev ? epsOf(prev) : null, pr = prev ? num(prev.revenue) : null;
    return {
      date: String(r.date || ''), period: String(r.period || ''),
      eps, epsGrowth: eps != null && pe != null && pe > 0 ? pct(eps, pe) : null,
      revGrowth: pct(rev, pr),
      margin: ni != null && rev ? (ni / rev) * 100 : null,
    };
  });
  const a0 = incA[0], a3 = incA[3];
  return {
    success: true, source: 'FMP', quarters,
    annual: {
      eps3y: a0 && a3 ? cagr(epsOf(a0), epsOf(a3), 3) : null,
      rev3y: a0 && a3 ? cagr(num(a0.revenue), num(a3.revenue), 3) : null,
    },
  };
}

// ── 받기 ──
export function fmpSymbol(tkr: string): string { return tkr.replace(/\./g, '-'); }

export async function fmpGet(path: string, params: Record<string, string | number>, fetchImpl: typeof fetch = fetch): Promise<any[]> {
  const key = String(process.env.FMP_API_KEY || '').trim();   // 붙여 넣을 때 딸려 온 빈칸·줄바꿈은 뗀다
  if (!key) throw new Error('fmp_not_configured');
  const u = new URL(`${FMP_BASE}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, String(v));
  u.searchParams.set('apikey', key);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const r = await fetchImpl(u.toString(), { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`fmp_http_${r.status}`);
    const d: any = await r.json();
    if (!Array.isArray(d)) throw new Error('fmp_denied');   // 요금제 밖 종목·키 오류는 객체({Error Message})로 온다
    return d;
  } catch (e: any) {
    // 오류 문구에 주소(키 포함)가 섞이지 않게 이름만 남긴다
    throw new Error(e && /^fmp_/.test(String(e.message)) ? e.message : 'fmp_fetch_failed');
  } finally { clearTimeout(timer); }
}

export async function fmpFetchRaw(tkr: string, fetchImpl: typeof fetch = fetch): Promise<FmpRaw> {
  const symbol = fmpSymbol(tkr), L = FMP_LIMIT;
  const call = (path: string, extra: Record<string, string | number>) => fmpGet(path, { symbol, ...extra }, fetchImpl);
  const [incomeA, incomeQ, balanceA, cashflowA, cashflowQ, ratiosA, quote] = await Promise.all([
    call('income-statement', { period: 'annual', limit: L }),
    call('income-statement', { period: 'quarter', limit: L }),
    call('balance-sheet-statement', { period: 'annual', limit: 1 }),
    call('cash-flow-statement', { period: 'annual', limit: L }),
    call('cash-flow-statement', { period: 'quarter', limit: 4 }),
    call('ratios', { period: 'annual', limit: L }),
    call('quote-short', {}),
  ]);
  return { incomeA, incomeQ, balanceA, cashflowA, cashflowQ, ratiosA, quote };
}

// ── KV(Upstash) — api/macro.ts 와 같은 방식, 서버만 쓰는 키 ──
async function kvCommand(command: unknown[], fetchImpl: typeof fetch): Promise<any> {
  const url = String(process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const token = String(process.env.KV_REST_API_TOKEN || '');
  if (!url || !token) throw new Error('kv_not_configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(command), signal: controller.signal });
    if (!r.ok) throw new Error(`kv_upstream_${r.status}`);
    const data: any = await r.json();
    return data ? data.result : null;
  } finally { clearTimeout(timer); }
}

type FmpBundle = { fundamentals: any; earnings: any };
const _inflight = new Map<string, Promise<FmpBundle>>();

// 재무·실적을 한 번에 받아 함께 담는다 — 화면이 두 요청을 동시에 보내도 FMP 는 한 벌만 부른다(같은 인스턴스 안).
export async function fmpBundle(tkr: string, fetchImpl: typeof fetch = fetch): Promise<FmpBundle> {
  const key = FMP_CACHE_PREFIX + tkr;
  if (_inflight.has(key)) return _inflight.get(key)!;
  const job = (async (): Promise<FmpBundle> => {
    try {
      const cached = await kvCommand(['GET', key], fetchImpl);
      if (typeof cached === 'string' && cached) { const c = JSON.parse(cached); if (c && c.fundamentals && c.earnings) return c; }
    } catch { /* 캐시가 없거나 KV 장애 — 바로 받는다 */ }
    let bundle: FmpBundle;
    try {
      const raw = await fmpFetchRaw(tkr, fetchImpl);
      bundle = { fundamentals: fmpFundamentals(raw), earnings: fmpEarnings(raw) };
    } catch (e: any) {
      const err = String((e && e.message) || 'fmp_fetch_failed');
      bundle = { fundamentals: { success: false, error: err }, earnings: { success: false, error: err } };
      if (err === 'fmp_not_configured') return bundle;   // 키가 없으면 캐시하지 않는다 — 키를 넣는 즉시 동작
    }
    const ok = bundle.fundamentals.success || bundle.earnings.success;
    try { await kvCommand(['SET', key, JSON.stringify(bundle), 'EX', ok ? FMP_TTL_OK : FMP_TTL_FAIL], fetchImpl); } catch { /* 캐시 실패는 응답에 영향 없음 */ }
    return bundle;
  })();
  _inflight.set(key, job);
  try { return await job; } finally { _inflight.delete(key); }
}
