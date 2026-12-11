// api/stock-price.js
// ------------------------------------------------------------------
// 네이버 증권 기반 국내 종목(ETF 포함) 시세 API — 장중에는 지금 가격, 그 밖에는 직전 종가.
//  - 쿼리:
//      /api/stock-price?ticker=069500      → 단일 조회
//      /api/stock-price?tickers=069500,360750,133690  → 복수 조회
//  - 티커는 반드시 6자리 문자열로 처리(앞의 '0' 유지).
//  - 1차: m.stock.naver.com 일별 시세 JSON.
//    · 장중(평일 KST 09:00~15:40, 사용자 결정 2026-12-11)에는 오늘 줄의 '지금 가격'을 price 로, 전 거래일 종가를
//      prevClose 로 주고 live:true 를 붙인다(pickLivePrice) — 화면의 평가액·오늘 손익이 국내 장 흐름을 따라간다.
//    · 그 밖에는 장이 끝난 마지막 거래일의 종가(pickLastClose). 15:40 전 오늘 줄은 건너뛴다.
//    · 종가는 KRX 공식 종가(15:30 장 마감 동시호가)다(사용자 결정 2026-12-12 '공식종가를 기준으로') — 일별 줄의 closePrice 는
//      넥스트레이드(NXT) 시간외(15:40~20:00)까지 섞인 마지막 가격이라 NXT 에서도 거래되는 개별 종목은 공식 종가와 다르다
//      (2026-12-11 SK하이닉스 줄 1,194,000 · KRX 1,165,000). 그래서 그 전 거래일 종가는 '줄 가격 − 전일비'(전일비는 KRX 공식
//      전일 종가와 견준 값)로, 가장 최근에 끝난 날의 종가는 그 날 15:30 분봉(closeBarUrl·pickCloseBar)으로 읽는다.
//    · 매일 기록(배치 scripts/net_worth_snapshot.py → api/dashboard.py naver_last_close)은 장중 값을 쓰지 않고
//      pickLastClose 와 같은 '직전 종가' 규칙만 쓴다 — 두 함수의 '직전 종가' 결과는 test_market_sources.py 가 대조한다.
//  - 2차: finance.naver.com 종목 페이지 스크래핑(같은 시간 규칙으로 현재가/전일종가 중 고른다).
//  - 외부 API 키 불필요 (axios + cheerio).
// ------------------------------------------------------------------

const axios = require('axios');
const cheerio = require('cheerio');
const { authenticateRequest, sendAuthFailure } = require('./_auth.js');

const NAVER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
  'Referer': 'https://finance.naver.com/',
};

// 간단한 메모리 캐시 (서버 인스턴스 기준 20초)
const CACHE = new Map();
const CACHE_TTL_MS = 20 * 1000;
const MAX_CACHE_ENTRIES = 200;
const MAX_TICKERS = 20;
const MAX_CONCURRENCY = 5;

function cacheSet(ticker, value) {
  const now = Date.now();
  for (const [key, entry] of CACHE) {
    if (!entry || now - entry.ts >= CACHE_TTL_MS) CACHE.delete(key);
  }
  CACHE.delete(ticker);
  CACHE.set(ticker, value);
  while (CACHE.size > MAX_CACHE_ENTRIES) {
    const oldest = CACHE.keys().next().value;
    if (oldest == null) break;
    CACHE.delete(oldest);
  }
}

async function mapWithConcurrency(items, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, items.length) }, run));
  return results;
}

/**
 * 티커를 6자리 문자열로 정규화.
 *  - KRX 단축코드는 숫자 6자리(예: 069500) 또는 알파뉴메릭 6자리(예: 0117V0, 00104K).
 *  - 숫자/문자열 모두 허용하며 앞의 '0'을 유지.
 *  - 대소문자는 대문자로 통일.
 *  - 잘못된 형식은 null 반환.
 */
function normalizeTicker(raw) {
  if (raw == null) return null;
  // 숫자 타입으로 들어와도 문자열 처리 (앞 0 유실 방지)
  let s = String(raw).trim().toUpperCase();
  // .KS / .KQ 접미사 제거
  s = s.replace(/\.(KS|KQ)$/i, '');
  // 이미 6자리 알파뉴메릭이면 그대로 반환
  if (/^[0-9A-Z]{6}$/.test(s)) return s;
  // 숫자 1~5자리 → zero-pad
  if (/^\d+$/.test(s) && s.length > 0 && s.length < 6) return s.padStart(6, '0');
  return null;
}

/**
 * 숫자 문자열 → Number. '12,345.67' 같은 쉼표 제거.
 */
function parseNumber(text) {
  if (!text) return 0;
  const cleaned = String(text).replace(/[^0-9.\-]/g, '');
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : 0;
}

// ── '직전 종가' 규칙 (api/dashboard.py 의 naver_last_close 와 같은 값이어야 한다) ──
// 장 마감(15:30) 뒤 종가가 확정돼 내려오기까지 여유를 둔다.
const KRX_CLOSE_SETTLE_MIN = 15 * 60 + 40;
// 정규장 시작(09:00) — 그 전 평일 아침은 오늘 줄이 없거나 확정 전이라 직전 종가를 쓴다.
const KRX_OPEN_MIN = 9 * 60;

function kstParts(now) {
  const d = new Date((now instanceof Date ? now.getTime() : Number(now) || Date.now()) + 9 * 3600 * 1000);
  const date = d.toISOString().slice(0, 10);
  return { date, minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), weekday: d.getUTCDay() };
}

/** 오늘(KST) 줄이 아직 장중 가격인가 — 평일이고 15:40 전이면 그렇다. */
function todayStillTrading(now) {
  const k = kstParts(now);
  return k.weekday >= 1 && k.weekday <= 5 && k.minutes < KRX_CLOSE_SETTLE_MIN;
}

/** 지금이 국내 정규장 시간인가 — 평일 09:00~15:40(KST). 이때만 오늘 줄의 지금 가격을 쓴다. */
function marketOpenNow(now) {
  const k = kstParts(now);
  return todayStillTrading(now) && k.minutes >= KRX_OPEN_MIN;
}

/** 일별 시세 줄 → {date, close, diff} 최신순(날짜·값이 성한 줄만). */
function naverRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map(r => ({ date: String(r && r.localTradedAt || '').slice(0, 10), close: parseNumber(r && r.closePrice), diff: parseNumber(r && r.compareToPreviousClosePrice) }))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.close > 0)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** 그 줄 앞 거래일의 KRX 공식 종가 — 전일비는 공식 전일 종가와 견준 값이라 '줄 가격 − 전일비'(줄 가격이 NXT 시간외라도 맞다). */
function officialPrevClose(row) {
  const v = row ? row.close - row.diff : 0;
  return v > 0 ? v : null;
}

/** 장이 끝난 마지막 거래일(오늘 줄은 15:40 뒤에만). 일별 줄 최신순 목록과 그 위치. */
function lastDoneRow(list, now) {
  const k = kstParts(now);
  const idx = list.findIndex(r => r.date < k.date || (r.date === k.date && !todayStillTrading(now)));
  return idx < 0 ? null : { row: list[idx], newer: idx > 0 ? list[idx - 1] : null, older: list[idx + 1] || null };
}

/**
 * 15:30 분봉이 있어야 공식 종가를 아는 날 — 마지막 거래일 뒤에 줄(다음 거래일·오늘 장중 줄)이 없으면 그 날짜, 있으면 null.
 * 장중·장 열기 전 아침(NXT 프리마켓 줄이 있으면)에는 다음 줄의 전일비로 알 수 있어 분봉을 받지 않는다.
 */
function closeBarDateNeeded(rows, now) {
  const d = lastDoneRow(naverRows(rows), now);
  return d && !d.newer ? d.row.date : null;
}

/** 네이버 분봉 — 그 날 15:20~15:39. */
function closeBarUrl(ticker, date) {
  const ymd = String(date).replace(/-/g, '');
  return `https://api.stock.naver.com/chart/domestic/item/${ticker}/minute?startDateTime=${ymd}1520&endDateTime=${ymd}1539`;
}

/**
 * 분봉 목록에서 그 날 15:30 장 마감 봉의 가격. 15:30 봉이 그 구간의 마지막이어야 한다 —
 * 15:31~15:39 봉이 있으면(수능 날처럼 장이 늦게 끝나는 날) 15:30 은 마감가가 아니라 null(지어낸 값 대신 일별 줄로 돌아간다).
 */
function pickCloseBar(bars, date) {
  const ymd = String(date || '').replace(/-/g, '');
  const list = (Array.isArray(bars) ? bars : [])
    .map(b => ({ t: String(b && b.localDateTime || ''), p: Number(b && b.currentPrice) }))
    .filter(b => b.t.slice(0, 8) === ymd && b.t.slice(8, 12) >= '1520' && b.t.slice(8, 12) <= '1539')
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  const last = list[list.length - 1];
  return last && last.t.slice(8, 12) === '1530' && last.p > 0 ? last.p : null;
}

/**
 * 일별 시세 줄(최신순)에서 '장이 끝난 마지막 거래일'의 KRX 공식 종가를 고른다.
 * closeBars = {날짜: 15:30 분봉 가격} — closeBarDateNeeded 가 준 날짜만 필요하다.
 * 공식 종가 = 다음 줄의 전일비로 되짚은 값 → 15:30 분봉 → (둘 다 없으면) 일별 줄 가격(official:false).
 * 반환: { price, prevClose, change, asOf, official } 또는 null.
 */
function pickLastClose(rows, now, closeBars) {
  const d = lastDoneRow(naverRows(rows), now);
  if (!d) return null;
  const last = d.row;
  const bar = closeBars && Number(closeBars[last.date]);
  let price = d.newer ? officialPrevClose(d.newer) : null;
  if (!(price > 0) && bar > 0) price = bar;
  const official = price > 0;
  if (!official) price = last.close;
  let prevClose = officialPrevClose(last) || (d.older ? d.older.close : null);
  if (!(prevClose > 0)) prevClose = price;
  return { price, prevClose, change: price - prevClose, asOf: last.date, official };
}

/**
 * 화면용 시세 — 장중(평일 09:00~15:40)이고 오늘 줄이 있으면 오늘 줄의 지금 가격과 전 거래일 공식 종가를,
 * 아니면 pickLastClose 와 같은 직전 공식 종가를 준다. 반환에 live:true 가 붙으면 장중 값이다.
 */
function pickLivePrice(rows, now, closeBars) {
  const last = pickLastClose(rows, now, closeBars);
  if (!marketOpenNow(now)) return last;
  const k = kstParts(now);
  const today = naverRows(rows).find(r => r.date === k.date);
  if (!today) return last;   // 휴장일·아직 체결 없음
  const prevClose = officialPrevClose(today) || (last && last.asOf < k.date ? last.price : null);
  if (!(prevClose > 0)) return last;
  return { price: today.close, prevClose, change: today.close - prevClose, asOf: today.date, live: true, official: true };
}

/** 15:30 분봉 가격 — 못 받으면 null(일별 줄 가격으로 돌아간다). */
async function fetchCloseBar(ticker, date) {
  try {
    const { data } = await axios.get(closeBarUrl(ticker, date), {
      headers: { ...NAVER_HEADERS, Accept: 'application/json', Referer: 'https://m.stock.naver.com/' },
      timeout: 5000,
    });
    return pickCloseBar(typeof data === 'string' ? JSON.parse(data) : data, date);
  } catch (e) {
    console.warn('[stock-price] close bar failed', ticker, e && e.message);
    return null;
  }
}

async function fetchNaverDaily(ticker) {
  const url = `https://m.stock.naver.com/api/stock/${ticker}/price?pageSize=5&page=1`;
  const { data } = await axios.get(url, {
    headers: { ...NAVER_HEADERS, Accept: 'application/json', Referer: 'https://m.stock.naver.com/' },
    timeout: 8000,
  });
  const rows = typeof data === 'string' ? JSON.parse(data) : data;
  const barDate = closeBarDateNeeded(rows);
  const bar = barDate ? await fetchCloseBar(ticker, barDate) : null;
  const picked = pickLivePrice(rows, undefined, bar ? { [barDate]: bar } : null);
  if (!picked) return null;
  if (!picked.official) console.warn('[stock-price] official close unknown, using daily row', ticker, picked.asOf);
  return {
    success: true,
    ticker,
    symbol: ticker,
    name: '',
    price: picked.price,          // 장중이면 지금 가격, 아니면 직전 공식 종가 (KRW)
    prevClose: picked.prevClose,  // 그 전 거래일 공식 종가
    live: picked.live === true,
    change: picked.change,
    changeRate: picked.prevClose ? Math.round((picked.change / picked.prevClose) * 10000) / 100 : 0,
    asOf: picked.asOf,
    currency: 'KRW',
    source: 'naver-daily',
    fetchedAt: Date.now(),
  };
}

/**
 * 네이버 금융 종목 상세 페이지에서 현재가/전일종가/등락 정보를 스크래핑.
 * 국내 상장 주식/ETF는 동일한 item/main.naver 페이지 레이아웃을 사용한다.
 */
async function fetchNaverPrice(ticker) {
  const url = `https://finance.naver.com/item/main.naver?code=${ticker}`;
  const { data } = await axios.get(url, {
    headers: NAVER_HEADERS,
    timeout: 8000,
    // 네이버는 euc-kr로 내려주는 페이지가 있으므로 text 그대로 받는다.
    responseType: 'text',
    transformResponse: [(d) => d],
  });

  const $ = cheerio.load(data);

  // 종목명
  let name =
    $('div.wrap_company h2 a').first().text().trim() ||
    $('div.wrap_company h2').first().text().trim() ||
    '';

  // 현재가
  let priceText =
    $('p.no_today .blind').first().text().trim() ||
    $('#_nowVal').first().text().trim() ||
    $('p.no_today em').first().text().trim();
  const price = parseNumber(priceText);

  // 전일 종가 (no_exday 첫번째 blind)
  let prevCloseText = $('table.no_info td').first().find('.blind').first().text().trim();
  if (!prevCloseText) {
    prevCloseText = $('table.no_info td').eq(0).find('span.blind').first().text().trim();
  }
  const prevClose = parseNumber(prevCloseText);

  // 등락액
  const diffText =
    $('p.no_exday em').first().find('.blind').first().text().trim() ||
    $('#_diff').first().text().trim();
  const change = parseNumber(diffText);

  // 등락률
  const rateText =
    $('p.no_exday em').eq(1).find('.blind').first().text().trim() ||
    $('#_rate').first().text().trim();
  const changeRate = parseNumber(rateText);

  if (!price) {
    return {
      success: false,
      ticker,
      error: '현재가를 찾을 수 없습니다.',
    };
  }

  // 이 페이지는 날짜를 주지 않는다 — 정규장(평일 09:00~15:40)에는 현재가가 지금 가격이라 그대로 쓰고(live),
  // 장 열기 전 평일 아침에는 현재가가 확정 전일 수 있어 전일 종가를 직전 종가로 쓴다
  // (그때는 하루 앞선 종가가 될 수 있다 — 1차 JSON 이 실패했을 때만 쓰는 폴백이다).
  const now = Date.now();
  const live = marketOpenNow(now) && prevClose > 0;
  const beforeOpen = !live && todayStillTrading(now) && prevClose > 0;
  return {
    success: true,
    ticker,            // 6자리 문자열 (앞의 '0' 유지)
    symbol: ticker,    // 호환용 필드
    name,
    price: beforeOpen ? prevClose : price,   // 장중이면 지금 가격, 아니면 직전 종가 (KRW)
    prevClose: beforeOpen ? null : (prevClose || null),
    change: beforeOpen ? null : change,
    changeRate: beforeOpen ? null : changeRate,
    live,
    currency: 'KRW',
    source: 'naver-finance',
    fetchedAt: Date.now(),
  };
}

/**
 * 캐시 래퍼 – 동일 티커 20초 내 재조회 차단.
 */
async function fetchWithCache(ticker) {
  const now = Date.now();
  const hit = CACHE.get(ticker);
  if (hit && now - hit.ts < CACHE_TTL_MS) return hit.data;
  if (hit) CACHE.delete(ticker);

  try {
    let data = null;
    try {
      data = await fetchNaverDaily(ticker);
    } catch (e) {
      console.warn('[stock-price] daily json failed', ticker, e && e.message);
    }
    if (!data) data = await fetchNaverPrice(ticker);
    cacheSet(ticker, { ts: now, data });
    return data;
  } catch (e) {
    console.error('[stock-price] scrape failed', ticker, e);
    const errData = {
      success: false,
      ticker,
      error: 'price_unavailable',
    };
    // 오류는 짧게만 캐시 (5초) — 네트워크 일시 오류 감안
    cacheSet(ticker, { ts: now - (CACHE_TTL_MS - 5000), data: errData });
    return errData;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie, Authorization');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const auth = authenticateRequest(req);
  if (!auth.ok) return sendAuthFailure(res, auth);

  try {
    const q = req.query || {};
    // 단일 조회 (ticker=) 또는 복수 조회 (tickers=069500,360750)
    const rawList = [];
    const rawTickers = q.tickers ? String(q.tickers) : '';
    const rawTicker = q.ticker ? String(q.ticker) : '';
    if (rawTickers.length + rawTicker.length > 600) {
      return res.status(400).json({ success: false, error: 'Invalid tickers' });
    }
    if (rawTickers) rawList.push(...rawTickers.split(','));
    if (rawTicker) rawList.push(rawTicker);
    if (rawList.length > MAX_TICKERS) {
      return res.status(400).json({ success: false, error: 'Too many tickers' });
    }

    const normalized = rawList.map(normalizeTicker);
    if (normalized.some(ticker => !ticker)) {
      return res.status(400).json({ success: false, error: 'Invalid tickers' });
    }
    const tickers = Array.from(new Set(normalized));

    if (tickers.length === 0) {
      res.status(400).json({
        success: false,
        error: 'ticker(6자리) 또는 tickers 파라미터가 필요합니다.',
      });
      return;
    }
    if (tickers.length > MAX_TICKERS) {
      return res.status(400).json({ success: false, error: 'Too many tickers' });
    }

    // ticker= 단일 조회만 평탄한 응답이다. tickers= 로 물으면 한 종목이어도 { result: { ticker: data } } 로 준다
    // — 화면이 10개씩 묶어 보내므로 묶음에 한 종목만 남을 때(1·11·21개) 모양이 달라지면 그 종목 시세가 버려진다.
    if (tickers.length === 1 && !rawTickers) {
      const data = await fetchWithCache(tickers[0]);
      res.status(data.success ? 200 : 502).json(data);
      return;
    }

    const results = await mapWithConcurrency(tickers, fetchWithCache);
    const result = {};
    results.forEach((r) => {
      if (r && r.ticker) result[r.ticker] = r;
    });

    res.status(200).json({
      success: true,
      count: tickers.length,
      result,
    });
  } catch (e) {
    console.error('[stock-price] handler failed', e);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
};

module.exports.pickLastClose = pickLastClose;
module.exports.pickLivePrice = pickLivePrice;
module.exports.pickCloseBar = pickCloseBar;
module.exports.closeBarDateNeeded = closeBarDateNeeded;

// Vercel Node.js Serverless Function 설정
module.exports.config = {
  maxDuration: 15,
};
