// SEC 공시(EDGAR) + Yahoo 배당·분할 — 종목 찾기 상세(trend2·value2)의 '긴 이력' 보충(2026-12-02 사용자 결정 '무료: SEC 공시 + Yahoo 배당').
//  - FMP 무료 요금제는 5줄까지라(api/_fmp.ts) 분기 실적 가속·Code 33(분기 증가율 4개 = 분기 8개)·그레이엄 10년 흑자·20년 배당을 잴 수 없었다.
//  - SEC companyfacts = 회사가 10-K·10-Q 에 붙인 XBRL 숫자(2009년 무렵부터). 분기·연간 EPS·매출·순이익만 읽는다.
//  - 연락처(User-Agent)는 Vercel 환경변수 SEC_USER_AGENT('이름 이메일', SEC 접속 규칙) 하나. 코드·리포·응답·로그에 적지 않는다. 없으면 SEC 를 부르지 않는다.
//  - 4분기를 따로 공시하지 않는 회사가 대부분이라 '연간 − 9개월 누계'로 계산하고 derived 표시를 단다(EPS 는 분기마다 주식 수가 달라 조금 어긋날 수 있다).
//  - 공시의 EPS 는 그때 주식 수 기준이다. Yahoo 분할 이력으로 '오늘 주식 수 기준'으로 맞춘다 — 공시일 뒤에 있었던 분할만 나눈다
//    (분할 뒤에 낸 공시는 이미 고쳐서 낸다). 분할 이력을 못 받은 날은 EPS 를 쓰지 않는다(섞이면 가짜 성장이 된다).
//  - 20년 배당: Yahoo 배당 이력 전체(range=max)에서 끊기지 않은 해 수.
//  - 숫자를 지어내지 않는다 — 없는 칸은 null, 출처마다 실패하면 FMP 값(있으면)이 그대로 남는다.
//  - 2026-12-04 사용자 결정 '무료 SEC 공시로 직접 계산': FMP 무료 요금제가 대부분 종목을 402 로 막아, 가치투자 재무(ROE·영업이익률·FCF·
//    부채·유동비율·주당순자산·5년 중앙 PER)도 같은 companyfacts 로 계산한다(secFundamentals). 가격은 Yahoo 월봉 종가. FMP 는 SEC 가 실패할 때만.
//  - 같은 종목은 하루 한 번만 받는다(KV `sec:v2:<TKR>`, 서버 전용 — api/kv.ts allowlist 밖).

export const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
export const secFactsUrl = (cik: number) => `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`;
// 배당·분할은 최근 31년만 받는다 — range=max 는 오래된 종목(코카콜라·존슨앤드존슨, 1962년~)에서 봉을 169개로 줄이며 2004년 뒤
// 배당을 통째로 빠뜨린다(2026-12-02 Vercel 실측). 기간을 정해 주면 월봉 372개·배당 빠짐 없음. 20년 배당을 재기에 넉넉하다.
export const YAHOO_DIV_WINDOW_YEARS = 31;
export const yahooLongUrl = (tkr: string, nowMs: number = Date.now()) => {
  const p2 = Math.floor(nowMs / 1000), p1 = p2 - Math.round(YAHOO_DIV_WINDOW_YEARS * 365.25 * 86400);
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(tkr.replace(/\./g, '-'))}?interval=1mo&period1=${p1}&period2=${p2}&events=div%2Csplits`;
};
export const SEC_CACHE_PREFIX = 'sec:v2:';   // v2 = 재무(fund)·월봉 종가를 함께 담는다
export const SEC_TTL_OK = 86400;    // 성공 — 하루
export const SEC_TTL_FAIL = 3600;   // 일부 실패 — 한 시간 뒤 다시
export const SEC_MAX_QUARTERS = 12; // 화면은 최근 8개(증가율 4개)면 충분 — 넉넉히
export const SEC_MAX_YEARS = 10;    // 그레이엄 '10년 흑자'
// 최근 분기가 이보다 오래면 쓰지 않는다 — 회사가 그 이름(태그)으로 더는 공시하지 않는다는 뜻(예: 버크셔는 2013년 뒤 EPS 를 자기 이름으로 적어
// us-gaap EPS 가 2013년에 멈춰 있다). 분기 공시는 끝난 뒤 40~90일 안에 나오므로 분기 끝 + 200일, 연간은 끝 + 460일.
export const SEC_STALE_Q_DAYS = 200;
export const SEC_STALE_Y_DAYS = 460;

// 주당순이익은 희석 → 기본·희석 같음 → 기본 순. 매출은 회사·연도마다 쓰는 이름이 달라 여러 개를 본다.
// 증가율은 '같은 이름'끼리만 잰다(이름이 바뀐 해를 맞대면 정의가 달라 가짜 성장이 된다).
export const EPS_TAGS = ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'];
// 은행(JPM 등)은 이자비용을 뺀 순영업수익(RevenuesNetOfInterestExpense)이 매출이다.
export const REV_TAGS = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'];
export const NI_TAGS = ['NetIncomeLoss', 'ProfitLoss'];

// 기간 길이(일) — 분기 13~14주, 9개월 누계, 1년(52·53주)
export const SPAN_Q: [number, number] = [80, 105];
export const SPAN_9M: [number, number] = [255, 290];
export const SPAN_Y: [number, number] = [350, 380];

const DAY = 86400000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const tsOf = (s: string) => Date.parse(s + 'T00:00:00Z');
export const spanDays = (a: string, b: string) => Math.round((tsOf(b) - tsOf(a)) / DAY);
const addDays = (s: string, n: number) => new Date(tsOf(s) + n * DAY).toISOString().slice(0, 10);
const inSpan = (d: number, r: [number, number]) => d >= r[0] && d <= r[1];
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

export type Split = { date: string; ratio: number };
export type Period = { start: string; end: string; val: number; filed: string; fy: number | null; fp: string; form: string; derived?: boolean };

// 공시일 뒤에 있었던 분할을 곱한 값 — 그 공시의 EPS 를 이 값으로 나누면 오늘 주식 수 기준
export function splitFactor(splits: Split[], filed: string): number {
  let f = 1;
  for (const s of splits) if (s.date > filed && s.ratio > 0) f *= s.ratio;
  return f;
}

// 한 이름(태그)의 공시 숫자를 기간마다 하나로 — 같은 기간이 여러 공시에 나오면 가장 늦게 낸 값(정정 반영)을,
// fy·fp 이름표는 처음 낸 공시 것을 쓴다. 10-K·10-Q(정정본 포함)만 본다.
export function secPeriods(facts: any, adjust?: (val: number, filed: string) => number): Period[] {
  const m = new Map<string, Period & { first: string }>();
  for (const f of Array.isArray(facts) ? facts : []) {
    if (!f || !DATE_RE.test(String(f.start)) || !DATE_RE.test(String(f.end)) || !DATE_RE.test(String(f.filed))) continue;
    if (typeof f.val !== 'number' || !Number.isFinite(f.val) || !/^10-[KQ]/.test(String(f.form || ''))) continue;
    const val = adjust ? adjust(f.val, f.filed) : f.val;
    const key = f.start + '|' + f.end, cur = m.get(key);
    const label = { fy: Number.isFinite(Number(f.fy)) ? Number(f.fy) : null, fp: String(f.fp || ''), form: String(f.form) };
    if (!cur) { m.set(key, { start: f.start, end: f.end, val, filed: f.filed, first: f.filed, ...label }); continue; }
    if (f.filed > cur.filed) { cur.val = val; cur.filed = f.filed; }
    if (f.filed < cur.first) { cur.first = f.filed; Object.assign(cur, label); }
  }
  return [...m.values()].map(({ first, ...p }) => p);
}

// 끝 날짜가 10일 안쪽이면 같은 기간으로 본다(시작일만 하루이틀 다르게 붙인 회사가 있다) — 직접 공시 > 계산, 늦게 낸 것
function dedupeByEnd(list: Period[]): Period[] {
  const sorted = list.slice().sort((x, y) => (x.end < y.end ? 1 : x.end > y.end ? -1 : 0));
  const out: Period[] = [];
  for (const x of sorted) {
    const i = out.findIndex(o => Math.abs(spanDays(o.end, x.end)) <= 10);
    if (i < 0) { out.push(x); continue; }
    const o = out[i];
    if ((o.derived && !x.derived) || (!!o.derived === !!x.derived && x.filed > o.filed)) out[i] = x;
  }
  return out;   // 최근이 앞
}

// 분기(3개월) — 4분기를 따로 내지 않았으면 같은 해의 '연간 − 9개월 누계'(derived)
export function secQuarters(periods: Period[]): Period[] {
  const q = periods.filter(p => inSpan(spanDays(p.start, p.end), SPAN_Q));
  const nine = periods.filter(p => inSpan(spanDays(p.start, p.end), SPAN_9M));
  for (const a of periods.filter(p => inSpan(spanDays(p.start, p.end), SPAN_Y))) {
    if (q.some(x => Math.abs(spanDays(x.end, a.end)) <= 10)) continue;
    const n = nine.find(x => Math.abs(spanDays(x.start, a.start)) <= 7 && inSpan(spanDays(x.end, a.end), SPAN_Q));
    if (!n) continue;
    q.push({ start: addDays(n.end, 1), end: a.end, val: a.val - n.val, filed: a.filed > n.filed ? a.filed : n.filed, fy: a.fy, fp: 'Q4', form: a.form, derived: true });
  }
  return dedupeByEnd(q).map(p => (p.fp === 'FY' ? { ...p, fp: 'Q4' } : p));
}
export function secAnnual(periods: Period[]): Period[] {
  return dedupeByEnd(periods.filter(p => inSpan(spanDays(p.start, p.end), SPAN_Y)));
}

const nearEnd = (list: Period[], end: string) => list.find(p => Math.abs(spanDays(p.end, end)) <= 10) || null;
const yearsBefore = (list: Period[], end: string, n: number) => list.find(p => Math.abs(spanDays(p.end, end) - 365.25 * n) <= 20) || null;
const firstAt = (lists: Period[][], end: string) => { for (const l of lists) { const p = nearEnd(l, end); if (p) return p; } return null; };
// 두 시점 모두 있는 첫 이름으로만 잰다 — 이름을 섞어 숫자를 만들지 않는다. 앞 시점이 0 이하(적자)면 증가율 없음.
function sameTagChange(lists: Period[][], end: string, n: number): { a: number; b: number } | null {
  for (const l of lists) { const a = nearEnd(l, end), b = yearsBefore(l, end, n); if (a && b) return { a: a.val, b: b.val }; }
  return null;
}
const growthPct = (c: { a: number; b: number } | null) => (c && c.b > 0 ? (c.a / c.b - 1) * 100 : null);
const cagrPct = (c: { a: number; b: number } | null, n: number) => (c && c.a > 0 && c.b > 0 ? (Math.pow(c.a / c.b, 1 / n) - 1) * 100 : null);
const endsOf = (lists: Period[][]) => dedupeByEnd(lists.flat()).map(p => p.end);

export type SecSeries = { epsQ: Period[][]; epsA: Period[][]; revQ: Period[][]; revA: Period[][]; niQ: Period[][] };

// 매출 이름을 바꾼 회사(알파벳 — 2023년 무렵 RevenueFromContract… → Revenues)는 한 이름만으로는 3년 전과 맞댈 수 없다.
// 두 이름이 겹치는 기간에 같은 값(0.5% 안)을 적었고 다른 값이 하나도 없으면 같은 매출로 보고 이어 붙인다 — 값이 다르면(정의가 다르면) 잇지 않는다.
export function chainAgreeing(lists: Period[][]): Period[][] {
  const live = lists.filter(l => l.length);
  if (live.length < 2) return lists;
  const base = live.slice().sort((a, b) => (a[0].end < b[0].end ? 1 : a[0].end > b[0].end ? -1 : 0))[0];
  const merged = base.slice();
  for (const l of lists) {
    if (l === base || !l.length) continue;
    let same = 0, diff = 0;
    for (const p of l) { const q = nearEnd(merged, p.end); if (!q) continue; if (Math.abs(q.val - p.val) <= Math.abs(q.val) * 0.005) same += 1; else diff += 1; }
    if (same && !diff) for (const p of l) if (!nearEnd(merged, p.end)) merged.push(p);
  }
  merged.sort((x, y) => (x.end < y.end ? 1 : x.end > y.end ? -1 : 0));
  return [merged, ...lists];
}

// companyfacts JSON → 이름별 분기·연간 목록(EPS 는 분할을 맞춘 값)
export function secSeries(facts: any, splits: Split[]): SecSeries {
  const g = (facts && facts.facts && facts.facts['us-gaap']) || {};
  const units = (tag: string, unit: string) => (g[tag] && g[tag].units && g[tag].units[unit]) || [];
  const adj = (v: number, filed: string) => v / splitFactor(splits, filed);
  const eps = EPS_TAGS.map(t => secPeriods(units(t, 'USD/shares'), adj));
  const rev = REV_TAGS.map(t => secPeriods(units(t, 'USD')));
  const ni = NI_TAGS.map(t => secPeriods(units(t, 'USD')));
  return { epsQ: eps.map(secQuarters), epsA: eps.map(secAnnual), revQ: chainAgreeing(rev.map(secQuarters)), revA: chainAgreeing(rev.map(secAnnual)), niQ: ni.map(secQuarters) };
}

// 한 분기 — 전년 같은 분기 대비 EPS·매출 증가율, 순이익률
export function secQuarterRow(s: SecSeries, end: string) {
  const e = firstAt(s.epsQ, end), rev = firstAt(s.revQ, end), ni = firstAt(s.niQ, end);
  return {
    date: end, period: e ? e.fp : '',
    eps: e ? r4(e.val) : null,
    epsGrowth: growthPct(sameTagChange(s.epsQ, end, 1)),
    revGrowth: growthPct(sameTagChange(s.revQ, end, 1)),
    margin: ni && rev && rev.val > 0 ? (ni.val / rev.val) * 100 : null,
    derived: !!(e && e.derived),
  };
}

// 실적 — pages/minervini.js 의 trdEarnings 가 읽는 모양(api/_fmp.ts 의 fmpEarnings 와 같다). 최근 분기가 앞.
export function secEarnings(s: SecSeries, today?: string) {
  const ends = endsOf(s.epsQ).slice(0, SEC_MAX_QUARTERS);
  if (!ends.length) return { success: false, error: 'sec_no_quarters' };
  if (today && spanDays(ends[0], today) > SEC_STALE_Q_DAYS) return { success: false, error: 'sec_stale' };
  const quarters = ends.map(end => secQuarterRow(s, end));
  const a0 = endsOf(s.epsA)[0], r0 = endsOf(s.revA)[0];
  return {
    success: true, source: 'SEC', quarters,
    annual: {
      eps3y: a0 ? cagrPct(sameTagChange(s.epsA, a0, 3), 3) : null,
      rev3y: r0 ? cagrPct(sameTagChange(s.revA, r0, 3), 3) : null,
    },
  };
}

// 회계연도 이름 — 끝난 해. 52·53주 회계연도가 1월 첫 주에 끝나면(존슨앤드존슨 2023-01-01 = 2022 회계연도) 전년.
// 1월 말에 끝나는 회사(엔비디아·월마트)는 끝난 해 그대로 부른다.
export function fyLabel(end: string): string {
  const y = Number(end.slice(0, 4)), md = end.slice(5);
  return String(md <= '01-07' ? y - 1 : y);
}

// 해마다 EPS(그레이엄 10년 흑자·이익 성장) — 오래된 해가 먼저
export function secYears(s: SecSeries, today?: string) {
  const ends = endsOf(s.epsA);
  if (!ends.length || (today && spanDays(ends[0], today) > SEC_STALE_Y_DAYS)) return [];
  return ends.slice(0, SEC_MAX_YEARS).reverse().map(end => {
    const e = firstAt(s.epsA, end)!;
    return { fy: fyLabel(end), end, eps: r4(e.val) };
  });
}

// ── 재무(가치투자) — companyfacts 로 직접 계산(2026-12-04 사용자 결정). pages/minervini.js trdQuality·trdPrice·trdGraham·trdLive 가
//    읽는 모양 그대로(api/_fmp.ts fmpFundamentals 와 같다), 금액은 억 달러, 해는 오래된 것이 먼저. 못 잰 칸은 null(지어내지 않는다).
const EOK = 1e8;
export const EQUITY_TAGS = ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'];
export const OCF_TAGS = ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'];
export const CAPEX_TAGS = ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'];
export const OPINC_TAGS = ['OperatingIncomeLoss'];
export const LTDEBT_TAGS = ['LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermDebt'];
export const CUR_DEBT_TAGS = ['DebtCurrent', 'LongTermDebtCurrent', 'LongTermDebtAndCapitalLeaseObligationsCurrent'];
export const SHORT_BORROW_TAGS = ['ShortTermBorrowings', 'CommercialPaper'];
export const CASH_TAGS = ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'];
export const STINV_TAGS = ['ShortTermInvestments', 'MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent'];
export const SHARES_TAGS = ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasic'];

export type Instant = { end: string; val: number; filed: string };
// 한 시점 값(대차대조표) — 같은 날짜가 여러 공시에 나오면 가장 늦게 낸 값. 최근이 앞.
export function secInstants(facts: any): Instant[] {
  const m = new Map<string, Instant>();
  for (const f of Array.isArray(facts) ? facts : []) {
    if (!f || f.start || !DATE_RE.test(String(f.end)) || !DATE_RE.test(String(f.filed))) continue;
    if (typeof f.val !== 'number' || !Number.isFinite(f.val) || !/^10-[KQ]/.test(String(f.form || ''))) continue;
    const cur = m.get(f.end);
    if (!cur || f.filed > cur.filed) m.set(f.end, { end: f.end, val: f.val, filed: f.filed });
  }
  return [...m.values()].sort((a, b) => (a.end < b.end ? 1 : -1));
}
const instAt = (list: Instant[], end: string) => list.find(x => Math.abs(spanDays(x.end, end)) <= 10) || null;
// 여러 이름 중 그 날짜에 값이 있는 첫 이름
const firstInst = (lists: Instant[][], end: string) => { for (const l of lists) { const x = instAt(l, end); if (x) return x.val; } return null; };

// 최근 12개월(TTM) — 현금흐름표는 10-Q 가 '연초부터 누계'라 '최근 연간 + 올해 누계 − 작년 같은 누계'. 최근이 연간이면 그 값.
export function secTtm(periods: Period[]): { end: string; val: number } | null {
  const a = secAnnual(periods)[0];
  if (!a) return null;
  const ytd = periods.filter(p => Math.abs(spanDays(addDays(a.end, 1), p.start)) <= 7 && p.end > a.end && spanDays(p.start, p.end) < SPAN_Y[0])
    .sort((x, y) => (x.end < y.end ? 1 : -1))[0];
  if (!ytd) return { end: a.end, val: a.val };
  const prev = periods.find(p => Math.abs(spanDays(a.start, p.start)) <= 7 && Math.abs(spanDays(p.end, ytd.end) - 365.25) <= 12);
  return prev ? { end: ytd.end, val: a.val + ytd.val - prev.val } : { end: a.end, val: a.val };
}
const ttmFirst = (lists: Period[][]) => { for (const l of lists) { const t = secTtm(l); if (t) return t; } return null; };

const medianOf = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b), k = Math.floor(s.length / 2);
  return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2;
};
// 회계연도 끝 무렵의 월봉 종가 — 끝난 날이 그 달 15일 전이면(1월 첫 주에 끝나는 해) 전달 종가
export function closeAtEnd(closes: { m: string; c: number }[], end: string): number | null {
  const d = Number(end.slice(8, 10));
  const m = d < 15 ? addDays(end.slice(0, 8) + '01', -1).slice(0, 7) : end.slice(0, 7);
  const x = closes.find(c => c.m === m);
  return x ? x.c : null;
}

export function secFundamentals(facts: any, yahoo: YahooLong | null, today?: string) {
  if (!facts) return { success: false, error: 'sec_fetch_failed' };
  if (!yahoo) return { success: false, error: 'yahoo_splits_unavailable' };
  const g = (facts.facts && facts.facts['us-gaap']) || {};
  const units = (tag: string, unit = 'USD') => (g[tag] && g[tag].units && g[tag].units[unit]) || [];
  const inst = (tags: string[]) => tags.map(t => secInstants(units(t)));
  const dur = (tags: string[]) => tags.map(t => secPeriods(units(t)));
  const s = secSeries(facts, yahoo.splits);
  const yrs = secYears(s, today);
  const eq = inst(EQUITY_TAGS);
  // 자기자본 이름을 바꾼 회사가 있다 — 이름 순서가 아니라 가장 최근 날짜
  const bsEnd = eq.map(l => l[0]).filter(Boolean).sort((a, b) => (a!.end < b!.end ? 1 : -1))[0];
  if (bsEnd && today && spanDays(bsEnd.end, today) > SEC_STALE_Q_DAYS) return { success: false, error: 'sec_stale' };
  if (yrs.length < 3 || !bsEnd) return { success: false, error: 'sec_no_statements' };
  const end = bsEnd.end;
  const equity = firstInst(eq, end);
  const tca = firstInst(inst(['AssetsCurrent']), end), tcl = firstInst(inst(['LiabilitiesCurrent']), end);
  // 부채 = 장기(1년 넘는 몫) + 1년 안 몫 + 단기 차입·기업어음. 장기부채 이름이 하나도 없으면 모른다(null) — 0 으로 두지 않는다.
  const ltDebt = firstInst(inst(LTDEBT_TAGS), end);
  const curDebt = firstInst(inst(CUR_DEBT_TAGS), end);
  const shortB = inst(SHORT_BORROW_TAGS).map(l => { const x = instAt(l, end); return x ? x.val : 0; }).reduce((a, b) => a + b, 0);
  const ltTotal = firstInst(inst(['LongTermDebt']), end);   // 1년 안 몫까지 든 장기부채 — 있으면 이것 + 단기 차입
  const debt = ltTotal != null ? ltTotal + shortB : ltDebt != null ? ltDebt + (curDebt || 0) + shortB : null;
  const cash0 = firstInst(inst(CASH_TAGS), end);
  const stInv = firstInst(inst(STINV_TAGS), end);
  const cash = cash0 == null ? null : cash0 + (stInv || 0);
  // 주식 수 — 최근 기간의 희석 가중평균(분할 맞춤). EPS 와 같은 주식 수라 주당순자산·시가총액이 EPS 와 어긋나지 않는다.
  let shares: number | null = null;
  for (const t of SHARES_TAGS) {
    const list = secPeriods(units(t, 'shares'), (v, filed) => v * splitFactor(yahoo.splits, filed))
      .filter(p => spanDays(p.start, p.end) <= SPAN_Y[1]).sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : spanDays(a.start, a.end) - spanDays(b.start, b.end)));
    if (list.length && spanDays(list[0].end, end) > -120) { shares = list[0].val; break; }
  }
  // EPS TTM — 최근 4분기가 한 해 안에 이어질 때만(같은 이름으로)
  let eps: number | null = null;
  for (const l of s.epsQ) {
    const q = l.slice(0, 4);
    if (q.length === 4 && Math.abs(spanDays(q[3].end, q[0].end) - 273) <= 25) { eps = r4(q.reduce((a, p) => a + p.val, 0)); break; }
  }
  const ocf = dur(OCF_TAGS), capex = dur(CAPEX_TAGS);
  const ocfT = ttmFirst(ocf), capT = ttmFirst(capex);
  const fcfTtm = ocfT && capT && Math.abs(spanDays(ocfT.end, capT.end)) <= 10 ? (ocfT.val - capT.val) / EOK : null;
  // 해마다 — EPS 는 secYears(분할 맞춤), ROE = 순이익 ÷ 그해 말 자기자본, 영업이익률 = 영업이익 ÷ 매출, FCF = 영업현금흐름 − 설비투자
  const niA = NI_TAGS.map(t => secAnnual(secPeriods(units(t)))), opA = OPINC_TAGS.map(t => secAnnual(secPeriods(units(t))));
  const ocfA = ocf.map(secAnnual), capA = capex.map(secAnnual);
  const years = yrs.map(y => {
    const ni = firstAt(niA, y.end), eqY = firstInst(eq, y.end), op = firstAt(opA, y.end), rev = firstAt(s.revA, y.end);
    const o = firstAt(ocfA, y.end), c = firstAt(capA, y.end);
    return {
      fy: y.fy, end: y.end, eps: y.eps,
      roe: ni && eqY != null && eqY > 0 ? (ni.val / eqY) * 100 : null,
      opMargin: op && rev && rev.val > 0 ? (op.val / rev.val) * 100 : null,
      fcf: o && c ? (o.val - c.val) / EOK : null,
    };
  });
  // 5년 중앙 PER — 최근 다섯 해의 '회계연도 끝 달 종가 ÷ 그해 EPS'(흑자 해만)
  const closes = yahoo.closes || [];
  const pes = yrs.slice(-5).map(y => { const c = closeAtEnd(closes, y.end); return c != null && y.eps > 0 ? c / y.eps : null; }).filter((v): v is number => v != null);
  const price = closes.length ? closes[closes.length - 1].c : null;
  return {
    success: true, source: 'SEC', asOf: end,
    price,
    marketCap: price != null && shares ? (price * shares) / EOK : null,
    eps,
    bvps: equity != null && shares ? equity / shares : null,
    fcfTtm,
    netDebt: debt != null && cash != null ? (debt - cash) / EOK : null,
    peMed5y: medianOf(pes),
    currentRatio: tca != null && tcl ? tca / tcl : null,
    ltDebt: ltDebt == null ? null : ltDebt / EOK,
    workingCapital: tca != null && tcl != null ? (tca - tcl) / EOK : null,
    divYears: null,
    years,
    epsSource: 'SEC',
  };
}

// ── Yahoo 배당·분할(월봉 전체 기간) ──
export type YahooLong = { divDates: string[]; splits: Split[]; firstYear: number | null; windowFrom?: number | null; closes?: { m: string; c: number }[] };
export function yahooLongParse(d: any): YahooLong | null {
  const r = d && d.chart && Array.isArray(d.chart.result) ? d.chart.result[0] : null;
  if (!r || !Array.isArray(r.timestamp) || !r.timestamp.length) return null;
  const ev = r.events || {};
  const iso = (sec: number) => new Date(sec * 1000).toISOString().slice(0, 10);
  const divDates = Object.values(ev.dividends || {})
    .filter((e: any) => e && Number(e.amount) > 0 && Number.isFinite(Number(e.date)))   // 1970년 전은 음수 시각
    .map((e: any) => iso(Number(e.date))).sort();
  const splits = Object.values(ev.splits || {}).map((e: any) => {
    const num = Number(e && e.numerator), den = Number(e && e.denominator), sec = Number(e && e.date);
    return num > 0 && den > 0 && Number.isFinite(sec) && num !== den ? { date: iso(sec), ratio: num / den } : null;
  }).filter((x): x is Split => !!x).sort((a, b) => (a.date < b.date ? -1 : 1));
  const t0 = Number(r.timestamp[0]);
  // 월봉 종가(분할 반영 — Yahoo 차트 종가는 분할을 맞춰 준다). 'YYYY-MM' 은 그 달. 5년 중앙 PER·지금 가격에 쓴다.
  const cl = r.indicators && Array.isArray(r.indicators.quote) && r.indicators.quote[0] ? r.indicators.quote[0].close : null;
  const closes = Array.isArray(cl) ? r.timestamp.map((t: any, i: number) => ({ m: iso(Number(t)).slice(0, 7), c: Number(cl[i]) }))
    .filter((x: any) => Number.isFinite(x.c) && x.c > 0) : [];
  return { divDates, splits, firstYear: Number.isFinite(t0) ? new Date(t0 * 1000).getUTCFullYear() : null, closes };
}

// 끊기지 않고 배당을 준 해 수와 그 첫해 — 올해 아직 안 줬으면 작년부터 센다. 배당이 없으면 0(확인된 0).
export function divStreak(dates: string[], today: string): { years: number; from: number | null } {
  const years = new Set(dates.map(d => Number(String(d).slice(0, 4))).filter(Number.isFinite));
  let y = Number(today.slice(0, 4));
  if (!years.has(y)) y -= 1;
  let n = 0;
  while (years.has(y - n)) n += 1;
  return { years: n, from: n ? y - n + 1 : null };
}

// ── 화면이 받는 모양으로 합치기 ──
// divCapped: 받은 기간(31년)의 첫해까지 끊김 없이 이어져 실제로는 더 길 수 있다 — 화면은 'N년 이상'
export type LongHistory = { earnings: any; years: { fy: string; end: string; eps: number }[] | null; divYears: number | null; divFrom: number | null; divCapped?: boolean; fund?: any };

// 재무(FMP) 위에 SEC 10년 EPS·Yahoo 배당 연속 연수를 얹는다. FMP 가 실패했으면 그대로(가격·대차대조표가 없어 판정할 수 없다).
// 해는 기간 끝 날짜로 맞추고, 겹치는 해의 EPS 는 SEC(분할 맞춤) 하나로 쓴다 — 한 줄에 두 출처의 EPS 를 섞지 않는다.
// 2026-12-04: SEC 로 계산한 재무(hist.fund)가 있으면 그것이 먼저 — 목록(배치)과 상세 화면이 같은 출처를 쓴다. 없을 때만 FMP.
export function withLongHistory(fund: any, hist: LongHistory | null) {
  if (hist && hist.fund && hist.fund.success) {
    const out: any = { ...hist.fund };
    if (Number.isFinite(hist.divYears)) { out.divYears = hist.divYears; out.divFrom = hist.divFrom; out.divCapped = !!hist.divCapped; }
    return out;
  }
  if (!fund || !fund.success || !hist) return fund;
  const out: any = { ...fund };
  if (Number.isFinite(hist.divYears)) { out.divYears = hist.divYears; out.divFrom = hist.divFrom; out.divCapped = !!hist.divCapped; }
  const sy = Array.isArray(hist.years) ? hist.years : [];
  if (sy.length >= 3) {
    const fy: any[] = Array.isArray(fund.years) ? fund.years : [];
    const used = new Set<any>();
    const merged: any[] = sy.map(s => {
      const m = fy.find(f => f && f.end && !used.has(f) && Math.abs(spanDays(f.end, s.end)) <= 20);
      if (m) used.add(m);
      return { fy: m ? m.fy : s.fy, end: s.end, eps: s.eps, roe: m ? m.roe : null, opMargin: m ? m.opMargin : null, fcf: m ? m.fcf : null };
    });
    for (const f of fy) if (f && !used.has(f)) merged.push(f);   // SEC 에 없는 해는 FMP 그대로
    out.years = merged.sort((a, b) => (String(a.end || a.fy) < String(b.end || b.fy) ? -1 : 1));
    out.epsSource = 'SEC';
  }
  return out;
}

// 실적은 분기 증가율이 하나라도 있는 쪽 — SEC 가 먼저(분기가 길다), 아니면 FMP(분기 5개)
export const secEarningsOk = (e: any) => !!(e && e.success && Array.isArray(e.quarters) && e.quarters.some((q: any) => q && Number.isFinite(q.epsGrowth)));
export function pickEarnings(secE: any, fmpE: any) {
  if (secEarningsOk(secE)) return secE;
  if (fmpE && fmpE.success) return fmpE;
  // 둘 다 실패 — SEC 의 이유를 보인다(연락처가 없어 부르지 않았을 때만 FMP 의 이유)
  return secE && (secE.success || secE.error !== 'sec_not_configured') ? secE : (fmpE || secE);
}

// ── 받기 ──
export function secUserAgent(): string { return String(process.env.SEC_USER_AGENT || '').trim(); }

async function getJson(url: string, headers: Record<string, string>, timeoutMs: number, prefix: string, fetchImpl: typeof fetch): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: controller.signal, headers });
    if (!r.ok) throw new Error(`${prefix}_http_${r.status}`);
    return await r.json();
  } catch (e: any) {
    // 오류 문구에 주소·머리글(연락처)이 섞이지 않게 이름만 남긴다
    const m = String((e && e.message) || '');
    throw new Error(m.startsWith(prefix + '_') ? m : `${prefix}_fetch_failed`);
  } finally { clearTimeout(timer); }
}

let _cik: { at: number; map: Map<string, number> } | null = null;
export async function secCik(tkr: string, ua: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  if (!_cik || Date.now() - _cik.at > DAY) {
    const d = await getJson(SEC_TICKERS_URL, { 'User-Agent': ua, Accept: 'application/json' }, 8000, 'sec', fetchImpl);
    const map = new Map<string, number>();
    for (const v of Object.values(d || {}) as any[]) {
      const cik = Number(v && v.cik_str);
      if (v && v.ticker && Number.isInteger(cik) && cik > 0) map.set(String(v.ticker).toUpperCase(), cik);
    }
    if (!map.size) throw new Error('sec_bad_tickers');
    _cik = { at: Date.now(), map };
  }
  return _cik.map.get(tkr.replace(/\./g, '-')) ?? null;
}

export async function secFetchFacts(tkr: string, ua: string, fetchImpl: typeof fetch = fetch): Promise<any> {
  const cik = await secCik(tkr, ua, fetchImpl);
  if (cik == null) throw new Error('sec_no_cik');   // ETF·외국 회사 등 — SEC 에 회사로 없는 종목
  return getJson(secFactsUrl(cik), { 'User-Agent': ua, Accept: 'application/json' }, 15000, 'sec', fetchImpl);
}

export async function yahooFetchLong(tkr: string, fetchImpl: typeof fetch = fetch): Promise<YahooLong> {
  const now = Date.now();
  const d = await getJson(yahooLongUrl(tkr, now), { 'User-Agent': 'Mozilla/5.0' }, 10000, 'yahoo', fetchImpl);
  const p = yahooLongParse(d);
  if (!p) throw new Error('yahoo_no_history');
  return { ...p, windowFrom: new Date(now - YAHOO_DIV_WINDOW_YEARS * 365.25 * DAY).getUTCFullYear() };
}

// 서울 날짜가 아니라 뉴욕 날짜(미국 종목의 '올해')
const nyToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// 순수 조립 — 두 출처의 결과로 한 벌을 만든다(테스트가 직접 부른다)
export function buildLongHistory(facts: any, factsErr: string | null, yahoo: YahooLong | null, today: string): LongHistory & { ok: boolean } {
  const st = yahoo ? divStreak(yahoo.divDates, today) : null;
  const divYears = st ? st.years : null, divFrom = st ? st.from : null;
  // 받은 기간의 첫해(또는 그 이듬해 — 첫해는 몇 달만 들어온다)까지 이어지고 그 전에도 상장돼 있었으면 '그 이상'
  const wf = yahoo && Number.isFinite(yahoo.windowFrom) ? Number(yahoo.windowFrom) : null;
  const divCapped = !!(divFrom != null && wf != null && divFrom <= wf + 1 && yahoo && yahoo.firstYear != null && yahoo.firstYear <= wf + 1);
  let earnings: any, years: LongHistory['years'] = null;
  if (!facts) earnings = { success: false, error: factsErr || 'sec_fetch_failed' };
  else if (!yahoo) earnings = { success: false, error: 'yahoo_splits_unavailable' };   // 분할을 못 맞추면 EPS 를 쓰지 않는다
  else {
    const s = secSeries(facts, yahoo.splits);
    earnings = secEarnings(s, today);
    const y = secYears(s, today);
    years = y.length ? y : null;
  }
  const fund = facts ? secFundamentals(facts, yahoo, today) : { success: false, error: factsErr || 'sec_fetch_failed' };
  return { earnings, years, divYears, divFrom, divCapped, fund, ok: !!(earnings.success && divYears != null) };
}

// ── KV(Upstash) — api/_fmp.ts·api/macro.ts 와 같은 방식, 서버만 쓰는 키 ──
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

const _inflight = new Map<string, Promise<LongHistory>>();

// 한 종목의 긴 이력 — 재무·실적 두 요청이 동시에 와도 한 벌만 받는다(같은 인스턴스 안). 던지지 않는다.
export async function longHistory(tkr: string, fetchImpl: typeof fetch = fetch, today: string = nyToday()): Promise<LongHistory> {
  const key = SEC_CACHE_PREFIX + tkr;
  if (_inflight.has(key)) return _inflight.get(key)!;
  const job = (async (): Promise<LongHistory> => {
    const ua = secUserAgent();
    if (ua) {
      try {
        const cached = await kvCommand(['GET', key], fetchImpl);
        if (typeof cached === 'string' && cached) { const c = JSON.parse(cached); if (c && c.earnings) return c; }
      } catch { /* 캐시가 없거나 KV 장애 — 바로 받는다 */ }
    }
    const [f, y] = await Promise.all([
      ua ? secFetchFacts(tkr, ua, fetchImpl).then(v => ({ v, e: null as string | null }), (e: any) => ({ v: null, e: String((e && e.message) || 'sec_fetch_failed') }))
        : Promise.resolve({ v: null, e: 'sec_not_configured' }),
      yahooFetchLong(tkr, fetchImpl).then(v => ({ v, e: null as string | null }), (e: any) => ({ v: null, e: String((e && e.message) || 'yahoo_fetch_failed') })),
    ]);
    const { ok, ...hist } = buildLongHistory(f.v, f.e, y.v, today);
    // 연락처가 없으면 캐시하지 않는다 — 넣는 즉시 동작
    if (ua) { try { await kvCommand(['SET', key, JSON.stringify(hist), 'EX', ok ? SEC_TTL_OK : SEC_TTL_FAIL], fetchImpl); } catch { /* 캐시 실패는 응답에 영향 없음 */ } }
    return hist;
  })().catch((): LongHistory => ({ earnings: { success: false, error: 'sec_fetch_failed' }, years: null, divYears: null, divFrom: null }));
  _inflight.set(key, job);
  try { return await job; } finally { _inflight.delete(key); }
}
