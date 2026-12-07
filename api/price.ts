import type { ApiRequest, ApiResponse } from './_types';
import { fmpBundle, US_TICKER_RE } from './_fmp';
import { longHistory, withLongHistory, pickEarnings, secEarningsOk } from './_sec';
import { chartEvents } from './_nasdaq';

const { authenticateRequest, sendAuthFailure } = require('./_auth.js');

const MAX_TICKERS = 25;
const MAX_TICKER_LENGTH = 24;
const MAX_CONCURRENCY = 5;
const ALLOWED_TYPES = new Set([
  'price', 'dividend', 'dividend_history', 'splits', 'ohlcv', 'fundamentals', 'earnings', 'chart_events',
]);

function singleQuery(value: string | string[] | undefined): string {
  return Array.isArray(value) ? String(value[0] || '') : String(value || '');
}

function parseTickerList(value: string | string[] | undefined): string[] {
  const raw = singleQuery(value);
  if (raw.length > 1000) throw new Error('invalid_tickers');
  const tickers = Array.from(new Set(raw.split(',').map(t => t.trim().toUpperCase()).filter(Boolean)));
  if (tickers.length > MAX_TICKERS) throw new Error('too_many_tickers');
  if (tickers.some(t => t.length > MAX_TICKER_LENGTH || !/^[A-Z0-9.^=_-]+$/.test(t))) {
    throw new Error('invalid_ticker');
  }
  return tickers;
}

async function mapWithConcurrency<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, items.length) }, run));
}

function trustedInternalOrigin(): string | null {
  const raw = String(
    process.env.INTERNAL_API_ORIGIN
    || process.env.VERCEL_URL
    || process.env.VERCEL_PROJECT_PRODUCTION_URL
    || '',
  ).trim();
  if (!raw) return null;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return parsed.protocol === 'https:' ? parsed.origin : null;
  } catch {
    return null;
  }
}

// 삭제된 API 키: FINNHUB_KEY, KIS_APP_KEY, KIS_APP_SECRET
// 시세 출처(2026-11-23 단일 기준): 해외 주식 = Yahoo, 환율·금 = 네이버 증권, 가상화폐 = 업비트(빗썸) 원화.
// 국내 주식은 Yahoo 값을 /api/stock-price(네이버 직전 종가)가 화면에서 덮는다. 모두 직전 종가(EOD) 기준.

// ── 타임아웃 가드 달린 fetch ──────────────────────────────────
// 외부 API가 응답 없이 멈추면 Vercel maxDuration(30s) 전체를 잡아먹어 504가 난다.
// 넉넉한 기본값(10s)으로 정상 응답엔 영향 없고, 행(hang) 시에만 abort → 기존 catch/폴백으로 흐른다.
async function fetchWithTimeout(url: string, options: any = {}, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// ── Yahoo Finance 마지막 거래일 종가 조회 ─────────────────────
// 장이 열려 있는 동안 마지막 일봉은 '지금 가격'이다 — 직전 종가 기준을 지키려고 그 봉을 버린다
// (meta.currentTradingPeriod.regular 의 start ≤ 마지막 봉, 지금 < end 일 때). 국내 종목은 네이버
// (/api/stock-price)가 같은 규칙으로 덮어쓰고, 이 값은 네이버가 실패했을 때의 폴백이다.
export function yahooCompletedCloses(d: any, nowSec: number): { price: number; prevClose: number } | null {
  const r = d?.chart?.result?.[0];
  const ts: any[] = r?.timestamp || [];
  const raw: any[] = r?.indicators?.quote?.[0]?.close || [];
  let rows = raw.map((c, k) => ({ c, t: Number(ts[k]) || 0 })).filter(x => x.c != null && Number.isFinite(x.c));
  const reg = r?.meta?.currentTradingPeriod?.regular;
  const start = Number(reg?.start), end = Number(reg?.end);
  if (rows.length > 1 && Number.isFinite(start) && Number.isFinite(end) && nowSec < end && rows[rows.length - 1].t >= start) {
    rows = rows.slice(0, -1);
  }
  if (rows.length < 1) return null;
  const price = rows[rows.length - 1].c;
  const prevClose = rows.length >= 2 ? rows[rows.length - 2].c : price;
  return { price: parseFloat(price.toFixed(4)), prevClose: parseFloat(prevClose.toFixed(4)) };
}

async function yahooScrapePrevClose(symbol: string): Promise<{ price: number; prevClose: number } | null> {
  try {
    const encodedSym = encodeURIComponent(symbol);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodedSym}?interval=1d&range=5d`;
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return null;
    const d = await res.json();
    return yahooCompletedCloses(d, Date.now() / 1000);
  } catch (e) { console.error(`[Yahoo Scrape] ${symbol}:`, e); return null; }
}

// ── 네이버 증권 시장지표(환율·국내 금) ────────────────────────
// 환율 = 하나은행 고시 매매기준율, 금 = KRX 금시장 1g(99.99%). api/dashboard.py 의 naver_fx /
// naver_gold_per_g 와 같은 주소·같은 규칙이다(배치도 그쪽을 쓴다).
const NAVER_JSON_HEADERS = { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json', Referer: 'https://m.stock.naver.com/' };
function naverNum(v: any): number | null {
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}
async function naverMarketIndex(category: string, code: string): Promise<any | null> {
  try {
    const res = await fetchWithTimeout(
      `https://m.stock.naver.com/front-api/marketIndex/productDetail?category=${category}&reutersCode=${code}`,
      { headers: NAVER_JSON_HEADERS }, 8000);
    if (!res.ok) return null;
    const d = await res.json();
    return d?.isSuccess && d?.result ? d.result : null;
  } catch (e) { console.error(`[Naver ${code}]`, e); return null; }
}
/** 금: 장중(marketStatus OPEN)에는 '전일' 종가, 장 마감 뒤에는 오늘 종가 — 직전 종가 기준. */
export function naverGoldClose(result: any): number | null {
  if (!result) return null;
  const last = (result.marketIndexTotalInfos || []).find((x: any) => x?.code === 'lastClosePrice');
  if (String(result.marketStatus || '').toUpperCase() === 'OPEN') return naverNum(last?.value);
  return naverNum(result.closePrice);
}

// ── 가상화폐: 업비트 원화 → 빗썸 원화 (api/dashboard.py crypto_krw 와 같은 순서) ──
async function cryptoKrwQuote(sym: string): Promise<{ price: number; prevClose: number; source: string } | null> {
  try {
    const res = await fetchWithTimeout(`https://api.upbit.com/v1/ticker?markets=KRW-${encodeURIComponent(sym)}`, { headers: { Accept: 'application/json' } }, 6000);
    if (res.ok) {
      const d = await res.json();
      const row = Array.isArray(d) ? d[0] : null;
      const price = naverNum(row?.trade_price);
      if (price) return { price, prevClose: naverNum(row?.prev_closing_price) || price, source: 'upbit' };
    }
  } catch (e) { console.warn(`[Upbit] ${sym}:`, (e as any)?.message || e); }
  try {
    const res = await fetchWithTimeout(`https://api.bithumb.com/public/ticker/${encodeURIComponent(sym)}_KRW`, { headers: { Accept: 'application/json' } }, 6000);
    if (res.ok) {
      const d = await res.json();
      const price = d?.status === '0000' ? naverNum(d?.data?.closing_price) : null;
      if (price) return { price, prevClose: naverNum(d?.data?.prev_closing_price) || price, source: 'bithumb' };
    }
  } catch (e) { console.warn(`[Bithumb] ${sym}:`, (e as any)?.message || e); }
  return null;
}

// ── 섹터 → 대표 ETF (추세 분석 어드바이저의 상대강도 비교용) ────
const SECTOR_ETF_MAP: Record<string, string> = {
  // US GICS → US sector ETFs
  'Information Technology':'XLK', 'Communication Services':'XLC', 'Consumer Discretionary':'XLY',
  'Financials':'XLF', 'Health Care':'XLV', 'Energy':'XLE', 'Industrials':'XLI',
  'Materials':'XLB', 'Real Estate':'XLRE', 'Utilities':'XLU', 'Consumer Staples':'XLP',
  'ETF-Broad':'SPY', 'ETF-Tech':'QQQ', 'ETF-Small':'IWM', 'ETF-Dividend':'SCHD',
  'ETF-Income':'JEPI', 'Crypto':'BTC-USD',
  // KR WICS → KR sector/style ETFs (KRX 코드, .KS suffix는 호출 시 부여)
  'IT-반도체':'091160', 'IT-전자부품':'091160', 'IT-소프트웨어':'157490', 'IT-플랫폼':'157490',
  'IT-게임':'157490', '자동차':'091180', '자동차부품':'091180',
  '바이오':'091990', '금융-은행':'140700', '금융-보험':'140700', '금융-증권':'140700',
  '화학':'117460', '화학-배터리':'305720', '소재-비철금속':'117460', '소재-철강':'117460',
  '운송-항공':'140710', '운송-해운':'140710', '통신':'140710',
  '유틸리티':'140710', '필수소비재':'266390', '복합기업':'069500',
  'ETF-해외지수':'SPY', 'ETF-국내지수':'069500', 'ETF-배당':'SCHD',
};

// ── GICS 섹터 매핑 (해외주식) ──────────────────────────────────
const GICS_MAP: Record<string, string> = {
  NVDA:'Information Technology', AAPL:'Information Technology', MSFT:'Information Technology',
  GOOGL:'Communication Services', META:'Communication Services', NFLX:'Communication Services',
  AMZN:'Consumer Discretionary', TSLA:'Consumer Discretionary', NKE:'Consumer Discretionary',
  JPM:'Financials', BAC:'Financials', WFC:'Financials', GS:'Financials', V:'Financials', MA:'Financials',
  JNJ:'Health Care', PFE:'Health Care', UNH:'Health Care', ABBV:'Health Care', MRK:'Health Care',
  XOM:'Energy', CVX:'Energy', COP:'Energy',
  CAT:'Industrials', BA:'Industrials', HON:'Industrials', GE:'Industrials',
  BHP:'Materials', FCX:'Materials', NEM:'Materials',
  AMT:'Real Estate', PLD:'Real Estate', O:'Real Estate', XLRE:'Real Estate',
  NEE:'Utilities', DUK:'Utilities', SO:'Utilities',
  PG:'Consumer Staples', KO:'Consumer Staples', PEP:'Consumer Staples', WMT:'Consumer Staples',
  VOO:'ETF-Broad', SPY:'ETF-Broad', QQQ:'ETF-Tech', IWM:'ETF-Small', VTI:'ETF-Broad',
  SCHD:'ETF-Dividend', VYM:'ETF-Dividend', JEPI:'ETF-Income', JEPQ:'ETF-Income',
  BTC:'Crypto', ETH:'Crypto', XRP:'Crypto', SOL:'Crypto', BNB:'Crypto',
};

// WICS 섹터 매핑 (국내주식, 6자리 코드)
const WICS_MAP: Record<string, string> = {
  '005930':'IT-반도체', '000660':'IT-반도체', '009150':'IT-전자부품',
  '035420':'IT-소프트웨어', '035720':'IT-플랫폼', '251270':'IT-게임', '293490':'IT-게임',
  '005380':'자동차', '000270':'자동차', '012330':'자동차부품', '161390':'자동차부품',
  '068270':'바이오', '207940':'바이오', '196170':'바이오', '145020':'바이오', '214150':'바이오',
  '055550':'금융-은행', '105560':'금융-은행', '086790':'금융-은행',
  '032830':'금융-보험', '000810':'금융-보험',
  '006800':'금융-증권', '039490':'금융-증권', '016360':'금융-증권',
  '051910':'화학', '006400':'화학-배터리', '373220':'화학-배터리', '247540':'화학-배터리',
  '010130':'소재-비철금속', '005490':'소재-철강', '004020':'소재-철강',
  '003490':'운송-항공', '011200':'운송-해운',
  '017670':'통신', '030200':'통신', '032640':'통신',
  '015760':'유틸리티', '033780':'필수소비재', '271560':'필수소비재',
  '028260':'복합기업',
  '360750':'ETF-해외지수', '069500':'ETF-국내지수', '133690':'ETF-해외지수',
  '229200':'ETF-국내지수', '455050':'ETF-배당',
};

// 네이버 증권 종목 요약(m.stock.naver.com/api/stock/{code}/integration)에서 연간 배당을 읽는다 — 국내 배당의 세 번째 출처.
//  - 주식: totalInfos 의 '주당배당금'(dividend, 예: '1,668원')·'배당수익률'(dividendYieldRatio, 예: '0.87%')
//  - ETF : etfKeyIndicator.dividendYieldTtm(최근 1년 분배율 %) × 전일 종가(lastClosePrice)
// 지급월·주기·지급일은 주지 않으므로 비워 두고(화면이 주기 기반 기본값을 쓴다), 형식이 어긋나면 null(지어내지 않는다).
export function parseNaverDividend(d: any): { dps: number; yld: number; cycle: string; months: number[]; cur: string; source: string } | null {
  if (!d || typeof d !== 'object') return null;
  const infos: any[] = Array.isArray(d.totalInfos) ? d.totalInfos : [];
  const num = (v: any): number | null => {
    const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) && String(v ?? '').replace(/[^0-9]/g, '') !== '' ? n : null;
  };
  const info = (code: string) => infos.find(x => x && x.code === code);
  const close = num(info('lastClosePrice')?.value);
  let dps: number | null = null, yld: number | null = null;
  if (d.stockEndType === 'etf') {
    const ttm = Number(d?.etfKeyIndicator?.dividendYieldTtm);
    if (!Number.isFinite(ttm) || ttm < 0 || close == null || !(close > 0)) return null;
    yld = ttm;
    dps = Math.round(close * ttm / 100);
  } else {
    const dv = info('dividend'), dy = info('dividendYieldRatio');
    if (!dv && !dy) return null;
    dps = num(dv?.value);
    yld = num(dy?.value);
    if (dps == null && yld != null && close != null && close > 0) dps = Math.round(close * yld / 100);
    if (dps == null || dps < 0) return null;
    if (yld == null && close != null && close > 0) yld = dps / close * 100;
  }
  // 주기·지급월은 비운다 — 화면이 내장 배당표의 주기를 먼저 쓰고, 그것도 없으면 주기 기본값(분기)으로 나눈다.
  return { dps: Math.round(dps), yld: parseFloat((yld || 0).toFixed(2)), cycle: '', months: [], cur: 'KRW', source: 'naver' };
}

// ── 배당 지급일(2026-11-24 사용자 결정) ─────────────────────────
// Yahoo 의 배당 날짜는 입금일이 아니라 배당락일이다. 그 '일'을 지급일로 쓰면 미국 종목은 2~4주, 국내 ETF 는 달이 하나 어긋난다.
// 미국: stockanalysis.com 공개 배당 페이지의 history:[{dt:배당락일, …, pay:지급일}] — 회사가 공시한 실제 지급일(앞으로 지급될 확정분 포함).
// 국내 ETF: 지급일 공개 출처가 없어(네이버 분배 이력은 배당락일만) 거래소 관행으로 추정 — 배당락일 다음 영업일이 지급기준일,
//   그로부터 통상 2영업일 뒤 지급. 주말만 건너뛰고(공휴일은 화면의 divPayBusinessDay 가 맞춘다) 추정으로 표시한다.
export function parseStockanalysisDividends(html: any): { ex: string; pay: string }[] {
  if (typeof html !== 'string') return [];
  const out: { ex: string; pay: string }[] = [];
  const seen = new Set<string>();
  const re = /\{dt:"(\d{4}-\d{2}-\d{2})"[^{}]{0,200}?pay:"(\d{4}-\d{2}-\d{2})"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 80) {
    const key = m[1] + '|' + m[2];
    if (seen.has(key) || m[2] < m[1]) continue;
    seen.add(key);
    out.push({ ex: m[1], pay: m[2] });
  }
  return out;
}
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function addWeekdays(date: Date, n: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  let left = n;
  while (left > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) left--; }
  return d;
}
// 지급일 목록 → 지급월(최근 1년)·최빈 지급일·지급일 목록(최근 1년 + 앞으로). 지급 기록이 없으면 null.
export function summarizePayDates(pays: string[], now: Date): { months: number[]; payDay: number; payDates: string[] } | null {
  const valid = Array.from(new Set((pays || []).filter(p => /^\d{4}-\d{2}-\d{2}$/.test(String(p))))).sort();
  if (!valid.length) return null;
  const today = isoDay(now);
  const from = isoDay(new Date(now.getTime() - 370 * 86400000));
  const recent = valid.filter(p => p >= from && p <= today);
  const base = recent.length ? recent : valid.filter(p => p > today);
  if (!base.length) return null;
  const freq = new Map<number, number>();
  base.forEach(p => { const d = Number(p.slice(8, 10)); freq.set(d, (freq.get(d) || 0) + 1); });
  const payDay = [...freq.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  const months = Array.from(new Set(base.map(p => Number(p.slice(5, 7)) - 1))).sort((a, b) => a - b);
  const payDates = valid.filter(p => p >= from).slice(-24);
  return { months, payDay, payDates };
}

export function getSectorForTicker(tkr: string): string {
  const t = tkr.replace(/\.(KS|KQ)$/, '').toUpperCase();
  if (WICS_MAP[t]) return WICS_MAP[t];
  if (GICS_MAP[t]) return GICS_MAP[t];
  return '기타';
}

// ── 환율 조회: 네이버(하나은행 고시) → ExchangeRate-API → open.er-api ──
// 반환 모양은 예전과 같다(1달러당 통화: KRW·JPY·AUD). 세 통화를 모두 네이버에서 받았을 때만 네이버 값을 쓴다
// — 한 통화만 다른 출처로 섞으면 같은 화면에서 기준이 갈린다.
async function getExchangeRates(): Promise<Record<string,number>|null> {
  const [usd, jpy, aud] = await Promise.all(['FX_USDKRW', 'FX_JPYKRW', 'FX_AUDKRW'].map(c => naverMarketIndex('exchange', c)));
  const usdKrw = naverNum(usd?.closePrice), jpy100Krw = naverNum(jpy?.closePrice), audKrw = naverNum(aud?.closePrice);
  if (usdKrw && jpy100Krw && audKrw) {
    console.log(`[Rates Naver] USD ${usdKrw} · JPY100 ${jpy100Krw} · AUD ${audKrw}`);
    return { KRW: usdKrw, JPY: usdKrw / (jpy100Krw / 100), AUD: usdKrw / audKrw };
  }
  console.warn('[Rates Naver] 일부 통화 실패 → 다른 출처로');
  const EXCHANGE_KEY = process.env.EXCHANGE_KEY || '';
  if (EXCHANGE_KEY) {
    try {
      const res = await fetchWithTimeout(`https://v6.exchangerate-api.com/v6/${EXCHANGE_KEY}/latest/USD`);
      if (res.ok) {
        const d = await res.json();
        if (d.result === 'success') return d.conversion_rates as Record<string,number>;
      }
    } catch (e) { console.error('[ExchangeRate-API]', e); }
  }
  try {
    const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD');
    if (res.ok) {
      const d = await res.json();
      if (d.result === 'success' && d.rates) return d.rates as Record<string,number>;
    }
  } catch (e) { console.error('[open.er-api fallback]', e); }
  return null;
}

// ── 금 시세: 네이버 국내 금(KRX) → Yahoo GC=F → gold-api.com → open.er-api 폴백 ──
async function getGoldPriceKRW(usdRate: number | null): Promise<number|null> {
  // 1차: 네이버 증권 '국내 금'(KRX 금시장, 원/g) — 환율을 거치지 않는 국내 가격
  const naverGold = naverGoldClose(await naverMarketIndex('metals', 'M04020000'));
  if (naverGold) {
    console.log(`[Gold Naver KRX] ₩${naverGold}/g`);
    return Math.round(naverGold);
  }
  if (!usdRate) return null;   // 아래 폴백은 국제 시세(달러)라 원화로 바꿀 환율이 있어야 한다
  // 2차: Yahoo Finance (GC=F 금 선물, 키 불필요)
  try {
    const res = await fetchWithTimeout(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC%3DF?interval=1d&range=1d',
      { headers: { 'User-Agent': 'Mozilla/5.0' } }
    );
    if (res.ok) {
      const d = await res.json();
      const usdPerOz = d?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (usdPerOz && usdPerOz > 2000) {
        const krwPerG = Math.round((usdPerOz / 31.1034768) * usdRate);
        console.log(`[Gold Yahoo] $${usdPerOz}/oz → ₩${krwPerG}/g`);
        return krwPerG;
      }
    }
  } catch (e) { console.error('[Gold Yahoo]', e); }

  // 2차: gold-api.com
  try {
    const res = await fetchWithTimeout('https://www.gold-api.com/price/XAU', { headers: { Accept: 'application/json' } });
    if (res.ok) {
      const d = await res.json();
      const usdPerOz = d?.price ?? d?.XAU?.price ?? d?.data?.price;
      if (usdPerOz && usdPerOz > 2000) {
        const krwPerG = Math.round((usdPerOz / 31.1034768) * usdRate);
        console.log(`[Gold gold-api.com] $${usdPerOz}/oz → ₩${krwPerG}/g`);
        return krwPerG;
      }
    }
  } catch (e) { console.error('[Gold gold-api.com]', e); }

  // 3차: open.er-api.com XAU 기준 환율
  try {
    const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/XAU');
    if (res.ok) {
      const d = await res.json();
      const usdPerOz = d?.rates?.USD;
      if (usdPerOz && usdPerOz > 2000) {
        const krwPerG = Math.round((usdPerOz / 31.1034768) * usdRate);
        console.log(`[Gold open.er-api] $${usdPerOz}/oz → ₩${krwPerG}/g`);
        return krwPerG;
      }
    }
  } catch (e) { console.error('[Gold open.er-api]', e); }

  console.error('[Gold] 모든 소스 실패');
  return null;
}

// ── 메인 핸들러 ──────────────────────────────────────────────
// ── 튀는 봉 걸러내기(2026-12-07) ──
// Yahoo 일봉에 분할 직후 며칠만 값이 엉뚱하게 찍히는 일이 있다(1629: 2026-03-30·31 종가 0.55엔, 앞뒤는 288엔).
// 그대로 두면 리스크 '실제 변동성'이 886% 로, 차트 공부 봉이 바닥까지 꺼져 보인다.
// 앞뒤 11개 봉 종가 중앙값에서 3배 넘게 벗어난 봉만 뺀다. 같은 규칙: api/dashboard.py drop_bad_ticks.
const BAD_TICK_WINDOW = 11;
const BAD_TICK_RATIO = 3;
export function dropBadTicks<T extends { c: number }>(bars: T[]): T[] {
  if (bars.length < 5) return bars;
  const half = Math.floor(BAD_TICK_WINDOW / 2);
  return bars.filter((b, i) => {
    const win = bars.slice(Math.max(0, i - half), i + half + 1).map(x => x.c).filter(v => v > 0).sort((x, y) => x - y);
    if (win.length < 3) return true;
    const mid = win.length >> 1;
    const med = win.length % 2 ? win[mid] : (win[mid - 1] + win[mid]) / 2;
    const r = b.c / med;
    return r <= BAD_TICK_RATIO && r >= 1 / BAD_TICK_RATIO;
  });
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie, Authorization');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = authenticateRequest(req);
  if (!auth.ok) return sendAuthFailure(res, auth);

  const type = singleQuery(req.query.type) || 'price';
  if (!ALLOWED_TYPES.has(type)) return res.status(400).json({ error: 'Invalid type' });
  let tickers: string[];
  try {
    tickers = parseTickerList(req.query.tickers);
  } catch {
    return res.status(400).json({ error: 'Invalid tickers' });
  }

  try {
    // ── 배당 정보 (Yahoo Finance chart events=div) ─────────────
    //   - KR 단축코드(6자리 알파뉴메릭)는 Python `api/dashboard?type=dividend` (pykrx)로 우회
    //   - US/기타 티커는 Yahoo 사용
    //   - 응답: { success, result:{ [tkr]: { dps, yld, cycle, months, cur } }, usdRate }
    if (type === 'dividend') {
      const divTickers = tickers;
      if (!divTickers.length) return res.status(200).json({ success: true, result: {} });
      const fxRates = await getExchangeRates();
      // 환율을 못 받으면 지어내지 않고 null 로 알린다(화면은 이 값을 쓰지 않는다).
      const usdRate = fxRates?.['KRW'] ?? null;
      const KR_RE = /^[0-9][0-9A-Z]{5}$/i;

      // 월배열에서 cycle/ months 도출
      const deriveCycle = (months: number[]): { cycle: string; months: number[] } => {
        const uniq = Array.from(new Set(months)).sort((a,b)=>a-b);
        if (uniq.length >= 10) return { cycle:'월배당', months:[0,1,2,3,4,5,6,7,8,9,10,11] };
        if (uniq.length >= 3)  return { cycle:'분기',   months: uniq.slice(0,4) };
        if (uniq.length === 2) return { cycle:'반기',   months: uniq };
        if (uniq.length === 1) return { cycle:'연간',   months: uniq };
        return { cycle:'-', months:[] };
      };

      // Yahoo Finance 배당 조회
      async function yahooDiv(rawSym: string) {
        const isKrCode = KR_RE.test(rawSym);
        const sym = isKrCode ? `${rawSym}.KS` : rawSym;
        try {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=2y&events=div`;
          const r = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
          if (!r.ok) return null;
          const d = await r.json();
          const result = d?.chart?.result?.[0];
          if (!result) return null;
          const currency = (result.meta?.currency || (isKrCode ? 'KRW' : 'USD')).toUpperCase();
          const price = Number(result.meta?.regularMarketPrice || 0);
          const divEvents = result.events?.dividends || {};
          const divList = Object.values(divEvents)
            .map((e: any) => ({ date: new Date(e.date*1000), amount: Number(e.amount||0) }))
            .filter(e => e.amount > 0)
            .sort((a,b) => b.date.getTime() - a.date.getTime());
          // 최근 12개월 지급 합
          const cutoff = Date.now() - 370*24*3600*1000;
          const recent = divList.filter(e => e.date.getTime() >= cutoff);
          const annualDps = recent.reduce((s,e)=>s+e.amount, 0) || 0;
          const yld = price > 0 && annualDps > 0 ? (annualDps / price * 100) : 0;
          const instrument = String(result.meta?.instrumentType || '').toUpperCase();
          // 지급일: 미국은 공시된 실제 지급일, 국내 ETF 는 관행 추정. 둘 다 아니면 예전처럼 배당락일의 '일'(추정)이다.
          let pay: { months: number[]; payDay: number; payDates?: string[] } | null = null;
          let paySource = 'ex-date';
          if (!isKrCode && annualDps > 0) {
            pay = await stockanalysisPay(rawSym, instrument === 'ETF' ? 'etf' : 'stocks');
            if (pay) paySource = 'stockanalysis';
          } else if (isKrCode && instrument === 'ETF' && recent.length) {
            const est = summarizePayDates(recent.map(e => isoDay(addWeekdays(e.date, 3))), new Date());
            if (est) { pay = { months: est.months, payDay: est.payDay }; paySource = 'kr-etf-rule'; }
          }
          const months = pay ? pay.months : recent.map(e => e.date.getMonth());
          const { cycle, months: canonicalMonths } = deriveCycle(months);
          // 최빈 지급일(day-of-month) — 지급일 출처가 없으면 배당락일 기준(추정). 이력 없으면 null
          const payDay: number | null = pay ? pay.payDay : (() => {
            if (!divList.length) return null;
            const freq = new Map<number,number>();
            divList.forEach(e => { const d = e.date.getDate(); freq.set(d, (freq.get(d)||0)+1); });
            return [...freq.entries()].sort((a,b)=>b[1]-a[1])[0][0];
          })();
          return {
            dps: currency === 'KRW' ? Math.round(annualDps) : parseFloat(annualDps.toFixed(4)),
            yld: parseFloat(yld.toFixed(2)),
            cycle,
            months: canonicalMonths,
            cur: currency,
            payDay: payDay ?? undefined,
            ...(pay?.payDates?.length ? { payDates: pay.payDates } : {}),
            paySource,
            source: 'yahoo'
          };
        } catch (e) { return null; }
      }

      // 미국 종목 실제 지급일 — stockanalysis 공개 배당 페이지. 실패·형식 불일치면 null(배당락일 기준 추정으로 남는다).
      async function stockanalysisPay(sym: string, kind: 'etf' | 'stocks') {
        if (!/^[A-Z][A-Z0-9.\-]{0,9}$/.test(sym)) return null;
        try {
          const r = await fetchWithTimeout(`https://stockanalysis.com/${kind}/${encodeURIComponent(sym.toLowerCase())}/dividend/`, {
            headers: { 'User-Agent': 'Mozilla/5.0', 'Accept': 'text/html' }
          }, 6000);
          if (!r.ok) return null;
          return summarizePayDates(parseStockanalysisDividends(await r.text()).map(x => x.pay), new Date());
        } catch (e) { return null; }
      }

      // KR 단축코드 배당은 pykrx 기반 백엔드로 우회 (가능한 경우)
      async function pykrxDiv(rawSym: string) {
        try {
          const origin = trustedInternalOrigin();
          const internalToken = String(process.env.INTERNAL_API_TOKEN || '');
          const requestCookie = Array.isArray(req.headers.cookie)
            ? String(req.headers.cookie[0] || '')
            : String(req.headers.cookie || '');
          if (!origin || (!internalToken && !requestCookie)) {
            console.error('[price] internal dashboard origin/auth is not configured');
            return null;
          }
          const internalHeaders: Record<string, string> = { 'User-Agent': 'asset-dashboard/1.0' };
          if (internalToken) internalHeaders.Authorization = `Bearer ${internalToken}`;
          else internalHeaders.Cookie = requestCookie;
          const r = await fetchWithTimeout(`${origin}/api/dashboard?type=dividend&tickers=${encodeURIComponent(rawSym)}`, {
            headers: internalHeaders
          });
          if (!r.ok) return null;
          const d = await r.json();
          if (!d?.success || !d?.result?.[rawSym]) return null;
          const info = d.result[rawSym];
          // 숫자형 dps 가 > 0 인 경우만 유효 (문자열 '미조회'/'N/A' 등은 무효)
          const dpsNum = Number(info.dps);
          if (!Number.isFinite(dpsNum) || dpsNum <= 0) return null;
          return {
            dps: dpsNum,
            yld: Number(info.yld) || 0,
            cycle: info.cycle || '-',
            months: info.months || [],
            cur: info.cur || 'KRW',
            payDay: typeof info.payDay === 'number' ? info.payDay : undefined,
            source: 'pykrx'
          };
        } catch (e) { return null; }
      }

      // 3차: 네이버 증권(국내 주식·ETF). pykrx·Yahoo 가 모두 실패했거나 연간 배당 0 일 때만 부른다.
      async function naverDiv(code: string) {
        try {
          const r = await fetchWithTimeout(`https://m.stock.naver.com/api/stock/${encodeURIComponent(code)}/integration`, {
            headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://m.stock.naver.com/' }
          }, 8000);
          if (!r.ok) return null;
          return parseNaverDividend(await r.json());
        } catch (e) { return null; }
      }

      const result: Record<string, any> = {};
      const verifiedTickers: string[] = [];
      await mapWithConcurrency(divTickers, async (raw) => {
        const tkr = raw.trim().toUpperCase().replace(/\.(KS|KQ)$/, '');
        if (!tkr) return;
        let info: any = null;
        if (KR_RE.test(tkr)) {
          // 1차: pykrx, 2차: Yahoo fallback (ETF 분배금 커버 위해)
          info = await pykrxDiv(tkr);
          if (!info || !(Number(info.dps) > 0)) {
            const yhInfo = await yahooDiv(tkr);
            if (yhInfo) info = yhInfo;
          }
          // 3차: 네이버 — 앞 두 출처가 실패했거나 연간 배당 0 이면. 네이버도 0 이면 무배당으로 확인된 것이다.
          if (!info || !(Number(info.dps) > 0)) {
            const nvInfo = await naverDiv(tkr);
            if (nvInfo && (nvInfo.dps > 0 || !info)) info = nvInfo;
          }
        } else {
          info = await yahooDiv(tkr);
        }
        // 유효한 배당/분배 데이터만 반환
        if (info) {
          verifiedTickers.push(raw);
          if (Number(info.dps) > 0) result[tkr] = info;
        }
      });

      return res.status(200).json({ success: true, result, usdRate, verifiedTickers });
    }

    // ── 배당 이력 (raw events) — YoC/CAGR/DRIP 위젯용 ──────────
    //   Yahoo Finance chart events=div, range=10y 로 종목별 원본 지급 내역 반환
    //   응답: { success, result:{ [tkr]: { events:[{date,amount}], cur } } }
    if (type === 'dividend_history') {
      const histTickers = tickers;
      if (!histTickers.length) return res.status(200).json({ success: true, result: {} });

      async function yahooHist(rawSym: string) {
        const upper = rawSym.trim().toUpperCase();
        const krMatch = upper.match(/^([0-9A-Z]{6})(\.(KS|KQ))?$/i);
        const symbols = krMatch
          ? (krMatch[2] ? [upper] : [`${krMatch[1]}.KS`,`${krMatch[1]}.KQ`])
          : [upper];
        for (const sym of symbols) {
          try {
            const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=10y&events=div`;
            const r = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            if (!r.ok) continue;
            const d = await r.json();
            const result = d?.chart?.result?.[0];
            if (!result) continue;
            const currency = (result.meta?.currency || (krMatch ? 'KRW' : 'USD')).toUpperCase();
            const divEvents = result.events?.dividends || {};
            const events = Object.values(divEvents)
              .map((e: any) => {
                const dt = new Date(e.date * 1000);
                return { date: dt.toISOString().slice(0, 10), amount: Number(e.amount || 0) };
              })
              .filter(e => e.amount > 0)
              .sort((a, b) => a.date.localeCompare(b.date));
            return { events, cur: currency };
          } catch (e) {}
        }
        return null;
      }

      const result: Record<string, any> = {};
      const verifiedTickers: string[] = [];
      await mapWithConcurrency(histTickers, async (raw) => {
        const requested = raw.trim().toUpperCase();
        const tkr = requested.replace(/\.(KS|KQ)$/, '');
        if (!tkr) return;
        const info = await yahooHist(requested);
        if (info) {
          result[tkr] = info;
          verifiedTickers.push(requested);
        }
      });
      return res.status(200).json({ success: true, result, verifiedTickers });
    }

    // ── 액면분할·병합 이력 ─────────────────────────────────────
    //   Yahoo Finance chart events=split, range=5y
    //   응답: { success, result:{ [tkr]: [{date,num,den,ratio}] }, verifiedTickers }
    //
    //   num/den 은 Yahoo 의 numerator/denominator 를 그대로 옮긴 값이다.
    //   2:1 분할이면 num=2,den=1 → 수량 ×2, 단가 ÷2. 1:10 병합이면 num=1,den=10
    //   → 수량 ×0.1, 단가 ×10. 클라이언트가 취득원가(수량×단가)를 보존하는 데 쓴다.
    //   verifiedTickers 는 종목 단위 확인 근거다 — HTTP 200 만으로 확인 완료로 적지
    //   않는다. 응답에 없는 종목은 '분할 없음'이 아니라 '미확인'이다.
    if (type === 'splits') {
      if (!tickers.length) return res.status(200).json({ success: true, result: {}, verifiedTickers: [] });

      async function yahooSplits(rawSym: string) {
        const upper = rawSym.trim().toUpperCase();
        const krMatch = upper.match(/^([0-9A-Z]{6})(\.(KS|KQ))?$/i);
        const symbols = krMatch
          ? (krMatch[2] ? [upper] : [`${krMatch[1]}.KS`, `${krMatch[1]}.KQ`])
          : [upper];
        for (const sym of symbols) {
          try {
            const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=5y&events=split`;
            const r = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
            if (!r.ok) continue;
            const d = await r.json();
            const result = d?.chart?.result?.[0];
            if (!result) continue;
            const splitEvents = result.events?.splits || {};
            const events = Object.values(splitEvents)
              .map((e: any) => {
                const num = Number(e.numerator || 0);
                const den = Number(e.denominator || 0);
                const seconds = Number(e.date || 0);
                if (!(num > 0) || !(den > 0) || !(seconds > 0)) return null;
                return {
                  date: new Date(seconds * 1000).toISOString().slice(0, 10),
                  num,
                  den,
                  ratio: num / den,
                };
              })
              .filter((e: any) => e && e.ratio !== 1)
              .sort((a: any, b: any) => a.date.localeCompare(b.date));
            return events;
          } catch (e) {}
        }
        return null;
      }

      const result: Record<string, any> = {};
      const verifiedTickers: string[] = [];
      await mapWithConcurrency(tickers, async (raw) => {
        const requested = raw.trim().toUpperCase();
        const tkr = requested.replace(/\.(KS|KQ)$/, '');
        if (!tkr) return;
        const events = await yahooSplits(requested);
        // 빈 배열도 '분할 없음'을 서버가 확인한 결과이므로 verified 다. null 만 미확인.
        if (events) {
          result[tkr] = events;
          verifiedTickers.push(requested);
        }
      });
      return res.status(200).json({ success: true, result, verifiedTickers });
    }

    // ── OHLCV 시계열 (추세 분석 어드바이저 전용) ───────────────
    //   ?type=ohlcv&tkr=TSLA&range=1y
    //   - Yahoo Finance v8/chart 에서 OHLCV 전체 + ^GSPC / ^KS11 종가 동봉
    //   - KR 6자 코드는 .KS → .KQ 폴백, JP 4자.T 는 그대로
    //   - 섹터 ETF 심볼도 함께 반환 (클라이언트가 추가 호출하여 상대강도 계산)
    // ── 재무·실적 (종목 찾기 상세 전용) ──
    //   재무는 SEC 공시로 계산한 값(api/_sec.ts secFundamentals, 2026-12-04 사용자 결정)이 먼저 — 안 되면 FMP(api/_fmp.ts, 최근 5년)
    //   위에 SEC 10년 EPS·Yahoo 배당 연속 연수를 얹는다. 실적은 SEC 공시 분기(4분기는 연간 − 9개월 누계)가 먼저, 안 되면 FMP 분기 5개.
    //   SEC 로 되면 FMP 를 부르지 않는다(무료 하루 250번을 아낀다).
    //   미국 개별주만. 그 밖(한국 코드·요금제 밖 종목)은 success:false — 화면은 회색(판정 보류)으로 둔다.
    if (type === 'fundamentals' || type === 'earnings') {
      const tkr = singleQuery(req.query.tkr).trim().toUpperCase();
      if (!US_TICKER_RE.test(tkr)) return res.status(200).json({ success: false, error: 'us_stock_only' });
      const hist = await longHistory(tkr);
      const secOk = type === 'fundamentals' ? !!(hist.fund && hist.fund.success) : secEarningsOk(hist.earnings);
      const bundle = secOk ? { fundamentals: null, earnings: null } : await fmpBundle(tkr);
      return res.status(200).json(type === 'fundamentals' ? withLongHistory(bundle.fundamentals, hist) : pickEarnings(hist.earnings, bundle.earnings));
    }

    // ── 실적 발표일 + 옵션 가격대 (차트 공부 '실적·옵션' 표시 전용) ──
    //   ?type=chart_events&tkr=TSLA — Nasdaq.com 공개 JSON(api/_nasdaq.ts). 미국 종목만.
    if (type === 'chart_events') {
      const tkr = singleQuery(req.query.tkr).trim().toUpperCase();
      if (!US_TICKER_RE.test(tkr)) return res.status(200).json({ success: false, error: 'us_stock_only' });
      return res.status(200).json(await chartEvents(tkr));
    }

    if (type === 'ohlcv') {
      const rawTkr = singleQuery(req.query.tkr).trim().toUpperCase();
      const range = singleQuery(req.query.range) || '1y';
      if (!rawTkr || rawTkr.length > MAX_TICKER_LENGTH || !/^[A-Z0-9.^=_-]+$/.test(rawTkr)) {
        return res.status(400).json({ success: false, error: 'Invalid ticker' });
      }
      if (!new Set(['1mo', '3mo', '6mo', '1y', '2y', '5y', '10y', 'max']).has(range)) {
        return res.status(400).json({ success: false, error: 'Invalid range' });
      }
      // 봉 단위 — 차트 공부의 일봉(기본)·주봉·월봉. 년봉은 화면이 월봉을 해마다 묶는다(Yahoo 에 연 단위 봉이 없다).
      const interval = singleQuery(req.query.interval) || '1d';
      if (!new Set(['1d', '1wk', '1mo']).has(interval)) {
        return res.status(400).json({ success: false, error: 'Invalid interval' });
      }

      const KR_RE = /^[0-9A-Z]{6}$/i;
      // Yahoo 심볼 후보 (KR 단축코드면 .KS 시도, 실패 시 .KQ)
      async function fetchOhlcv(sym: string) {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${encodeURIComponent(range)}`;
        const r = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (!r.ok) return null;
        const d = await r.json();
        const result = d?.chart?.result?.[0];
        if (!result) return null;
        const ts: number[] = result.timestamp || [];
        const q = result.indicators?.quote?.[0] || {};
        const meta = result.meta || {};
        const adj = result.indicators?.adjclose?.[0]?.adjclose || [];
        const session = meta.currentTradingPeriod?.regular;
        const bars: Array<{t:number;o:number;h:number;l:number;c:number;v:number;adj:number|null;complete:boolean}> = [];
        for (let i = 0; i < ts.length; i++) {
          const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
          if (o == null || h == null || l == null || c == null) continue;
          // 주·월봉은 마지막 봉이 진행 중인 기간이다 — 버리지 않고 화면이 '진행 중'으로 표시한다(chsInProgress).
          const complete = interval !== '1d' ? true : Number.isFinite(session?.start) && Number.isFinite(session?.end)
            ? ts[i]<session.start || Date.now()/1000>=session.end
            : ts[i]<Math.floor(Date.now()/86400000)*86400;
          bars.push({ t: ts[i], o, h, l, c, v: v ?? 0, adj: Number.isFinite(adj[i]) && adj[i]>0 ? adj[i] : null, complete });
        }
        return {
          symbol: sym,
          currency: (meta.currency || 'USD').toUpperCase(),
          exchangeName: meta.exchangeName || '',
          regularMarketPrice: Number(meta.regularMarketPrice ?? 0),
          bars: dropBadTicks(bars),
        };
      }

      // 1) 타깃 OHLCV (KR 단축코드는 .KS → .KQ 폴백)
      let primary: Awaited<ReturnType<typeof fetchOhlcv>> = null;
      let normalizedSym = rawTkr;
      if (KR_RE.test(rawTkr)) {
        normalizedSym = rawTkr + '.KS';
        primary = await fetchOhlcv(normalizedSym);
        if (!primary || !primary.bars.length) {
          normalizedSym = rawTkr + '.KQ';
          primary = await fetchOhlcv(normalizedSym);
        }
      } else {
        primary = await fetchOhlcv(rawTkr);
      }
      if (!primary || !primary.bars.length) {
        return res.status(404).json({ success: false, error: 'no data', symbol: rawTkr });
      }

      // 2) 섹터 ETF (가능하면) 결정
      const sectorName = getSectorForTicker(rawTkr);
      let sectorEtf = SECTOR_ETF_MAP[sectorName] || '';
      // 자기 자신이 섹터 ETF면 비교 의미 없음 → 비움
      const bareTkr = rawTkr.replace(/\.(KS|KQ)$/, '');
      if (sectorEtf && sectorEtf === bareTkr) sectorEtf = '';

      // 3) 벤치마크/섹터 ETF 종가는 병렬 호출
      const benchSyms: Array<{key:'spy'|'kospi'|'sector'; sym:string}> = [
        { key:'spy',   sym:'%5EGSPC' },     // ^GSPC (URL 인코딩)
        { key:'kospi', sym:'%5EKS11' },     // ^KS11
      ];
      let sectorEtfYahoo = '';
      if (sectorEtf) {
        // KR 코드면 .KS 부여 (KOSDAQ ETF는 드물어 1차만)
        sectorEtfYahoo = KR_RE.test(sectorEtf) ? sectorEtf + '.KS' : sectorEtf;
        benchSyms.push({ key:'sector', sym: encodeURIComponent(sectorEtfYahoo) });
      }
      const benchRes = await Promise.all(benchSyms.map(async (b) => {
        try {
          const u = `https://query1.finance.yahoo.com/v8/finance/chart/${b.sym}?interval=${interval}&range=${encodeURIComponent(range)}`;
          const r = await fetchWithTimeout(u, { headers: { 'User-Agent':'Mozilla/5.0' } });
          if (!r.ok) return { key: b.key, bars: [] as Array<{t:number;c:number}> };
          const d = await r.json();
          const rr = d?.chart?.result?.[0];
          if (!rr) return { key: b.key, bars: [] };
          const ts: number[] = rr.timestamp || [];
          const cl: (number|null)[] = rr.indicators?.quote?.[0]?.close || [];
          const out: Array<{t:number;c:number}> = [];
          for (let i = 0; i < ts.length; i++) {
            if (cl[i] == null) continue;
            out.push({ t: ts[i], c: cl[i] as number });
          }
          return { key: b.key, bars: out };
        } catch { return { key: b.key, bars: [] as Array<{t:number;c:number}> }; }
      }));
      const benchMap: Record<string, Array<{t:number;c:number}>> = {};
      benchRes.forEach(b => { benchMap[b.key] = b.bars; });

      return res.status(200).json({
        success: true,
        symbol: normalizedSym,
        rawTicker: rawTkr,
        currency: primary.currency,
        exchangeName: primary.exchangeName,
        regularMarketPrice: primary.regularMarketPrice,
        sector: sectorName,
        sectorEtf: sectorEtf || null,
        sectorEtfSymbol: sectorEtfYahoo || null,
        bars: primary.bars,
        benchmarkClose: {
          spy: benchMap['spy'] || [],
          kospi: benchMap['kospi'] || [],
          sector: benchMap['sector'] || [],
        },
      });
    }

    // ── 일반 시세 (마지막 거래일 종가) ───────────────────────
    // 환율 조회
    const fxRates = await getExchangeRates();
    // 조회에 실패한 값은 고정값으로 지어내지 않고 null 로 돌려준다 — 화면은 null 이면 직전 값을 유지하고
    // '시세 미조회'로 드러낸다. 예전엔 1380원·15만원/g 을 실제 시세처럼 내려보내 화면이 그대로 저장했다.
    const posRate = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
    const currentUSD = posRate(fxRates?.['KRW']);
    const currentUSDJPY = posRate(fxRates?.['JPY']);
    const audPerUsd = posRate(fxRates?.['AUD']);
    const currentJPY = currentUSD && currentUSDJPY ? currentUSD / currentUSDJPY : null;
    const currentAUD = currentUSD && audPerUsd ? currentUSD / audPerUsd : null;
    console.log(`[Rates] USD/KRW=${currentUSD}`);

    // 금 시세 — 네이버 국내 금(원화)이 먼저, 국제 시세 폴백은 달러 환율이 있을 때만 쓴다
    const goldPriceG_KRW = await getGoldPriceKRW(currentUSD);
    console.log(`[Gold] ₩${goldPriceG_KRW}/g`);

    // 가상화폐: Yahoo Finance 심볼 (BTC-USD 등)
    const cryptoYahooMap: Record<string,string> = {
      BTC:'BTC-USD', ETH:'ETH-USD', XRP:'XRP-USD',
      SOL:'SOL-USD', BNB:'BNB-USD', DOGE:'DOGE-USD',
      ADA:'ADA-USD', AVAX:'AVAX-USD',
    };

    // KRX 단축코드는 숫자 6자리만이 아니다 — 0117V0 처럼 영숫자도 발급된다.
    // \d{6} 으로 재면 그런 코드가 해외 티커로 분류돼 Yahoo 에 맨코드로 나가 조회가
    // 통째로 실패한다. 판정 형태는 CLAUDE.md 의 KR ticker shape(^[0-9A-Z]{6}$)를 따른다.
    const KR_CODE_RE = /^[0-9A-Z]{6}(\.KS|\.KQ)?$/;
    const krRaw = tickers.filter(t => KR_CODE_RE.test(t));
    const krTickers = krRaw.map(t => t.replace(/\.(KS|KQ)$/, ''));
    const foreignTickers = tickers.filter(t => !KR_CODE_RE.test(t));
    const quoteResults: Record<string,{price:number;prevClose:number;currency?:string;source?:string}> = {};

    // 가상화폐: 업비트 원화가 먼저(빗썸 원화 폴백). 받은 값은 currency:'KRW' 로 표시해 화면이
    // 종목 통화로 바꿔 넣는다. 둘 다 실패하면 아래 Yahoo(달러) 경로로 내려간다.
    const cryptoTickers = foreignTickers.filter(t => cryptoYahooMap[t]);
    await mapWithConcurrency(cryptoTickers, async(sym) => {
      const q = await cryptoKrwQuote(sym);
      if (q) {
        quoteResults[sym] = { price: q.price, prevClose: q.prevClose, currency: 'KRW', source: q.source };
        console.log(`[Crypto ${q.source}] ${sym}: ₩${q.price}`);
      }
    });

    // 해외주식 & (원화 시세를 못 받은) 가상화폐: Yahoo Finance
    await mapWithConcurrency(foreignTickers.filter(t => !quoteResults[t]), async(rawTkr) => {
        const yahooSym = cryptoYahooMap[rawTkr] ?? rawTkr;
        const q = await yahooScrapePrevClose(yahooSym);
        if (q) {
          quoteResults[rawTkr] = cryptoYahooMap[rawTkr]
            ? { price: q.price, prevClose: q.prevClose, currency: 'USD', source: 'yahoo' }
            : { price: q.price, prevClose: q.prevClose };
          console.log(`[Yahoo] ${rawTkr} (${yahooSym}): ${q.price}`);
        } else {
          console.warn(`[Yahoo] ${rawTkr}: 시세 조회 실패`);
        }
    });

    // 국내주식: Yahoo Finance (.KS → .KQ 순서)
    if (krTickers.length > 0) {
      await mapWithConcurrency(krTickers, async(tkr6) => {
          let q = await yahooScrapePrevClose(tkr6 + '.KS');
          if (!q) q = await yahooScrapePrevClose(tkr6 + '.KQ');
          if (q) {
            quoteResults[tkr6] = { price: q.price, prevClose: q.prevClose };
            const original = krRaw.find(t => t.replace(/\.(KS|KQ)$/, '') === tkr6);
            if (original && original !== tkr6) quoteResults[original] = { price: q.price, prevClose: q.prevClose };
            console.log(`[Yahoo KR] ${tkr6}: ₩${q.price}`);
          } else {
            console.warn(`[Yahoo KR] ${tkr6}: 시세 조회 실패`);
          }
      });
    }

    return res.status(200).json({
      success: true,
      rates: { USD: currentUSD, JPY: currentJPY, AUD: currentAUD, USDJPY: currentUSDJPY, GOLD_G_KRW: goldPriceG_KRW },
      quotes: quoteResults,
    });

  } catch (error: any) {
    console.error('[price.ts] Global Error:', error);
    return res.status(500).json({ success: false, error: 'Internal server error' });
  }
}
