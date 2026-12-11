import type { ApiRequest, ApiResponse } from './_types';

const { authenticateRequest, sendAuthFailure, safeEqual } = require('./_auth.js');

// 종목 찾기 > 매크로(시장 신호등) 자료 — 미국 연준 FRED 의 일별 지표 4개(2026-11-26 사용자 결정).
// (경제 이벤트 일정·한국은행 ECOS 기준금리·한국 CPI 도 같은 예약 실행이 받는다 — 아래 각 절. ECOS 만 인증키가 필요하다.)
//  - 받는 곳은 공개 CSV 다운로드 주소 하나뿐이다(API 키 없음, HTML 을 읽지 않음, 지표마다 한 번씩 — 여러 개를 한 번에 부르면 zip 이 온다).
//  - 브라우저는 FRED 를 부르지 않는다. 화면은 이 함수의 GET(로그인 세션)으로 KV 에 저장된 값만 읽는다.
//  - 새로 받는 일은 예약 실행만 한다 — Vercel crons(Authorization: Bearer CRON_SECRET)와 GitHub Actions(macro-fred.yml, Vercel 에서 FRED 가 응답하지 않아 2026-12-02 더함).
//  - 받은 최신 관측일이 저장된 날짜와 같으면 KV 를 다시 쓰지 않는다. 받기에 실패하면 마지막 정상 값을 그대로 둔다.
// 처음 네 개(2026-11-26 사용자 지정) + 빈칸 채우기 다섯 카드용 여섯 개(같은 날 사용자 선택): 2년물·기준금리(앞으로의 금리),
// 연준 총자산(주 1회), S&P 500(200일선), 삼의 법칙(월 1회), VIX.
// 한국 국고채 10년(IRLTLT01KRM156N, 월 1회·한 달 늦음)은 2026-12-07 국내 가치투자 화면의 값 비교에만 쓴다(신호등 아님).
// 신용은 2026-12-02 사용자 결정으로 Baa 회사채(BAA10Y) → 하이일드 회사채 가산금리(BAMLH0A0HYM2, ICE BofA) — 신호등 기준(3개월 +1%p·5%)이 원래 하이일드용이다.
// 2026-12-10 리밸런싱 '매크로 비중 제안'(사용자 결정)의 핵심 숫자용 셋: 연준 목표범위 위·아래(DFEDTARU·DFEDTARL, 결정 방향·날짜),
// 미국 소비자물가(CPIAUCNS, 계절조정 안 한 지수 — BLS 가 발표하는 '지난 12개월' 상승률이 이 지수로 잰 값이다).
export const FRED_SERIES = ['DGS10', 'T10Y2Y', 'BAMLH0A0HYM2', 'DTWEXBGS', 'DGS2', 'DFF', 'WALCL', 'SP500', 'SAHMREALTIME', 'VIXCLS', 'IRLTLT01KRM156N', 'DFEDTARU', 'DFEDTARL', 'CPIAUCNS'] as const;
// 자료가 '오래됐다'고 볼 날 수 — 공표 주기가 다르다(달러 지수·연준 자산은 주 1회, 삼의 법칙·물가는 다음 달 중순에 지난달 값).
export const STALE_DAYS: Record<string, number> = { DTWEXBGS: 14, WALCL: 14, SAHMREALTIME: 75, IRLTLT01KRM156N: 75, CPIAUCNS: 75 };
export const FRED_CSV_URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv';
export const CACHE_KEY = 'macro_fred';
export const CHECK_KEY = 'macro_fred_checked';
// 마지막 실행 기록(서버 전용) — 지표마다 받았는지·FRED 가 준 최신 날짜·오류. Hobby 로그는 1시간만 남고 성공 실행은 흔적이 없어
// 2026-11-27·28 두 번의 예약 실행이 왜 아무것도 바꾸지 않았는지 알 수 없었다.
export const RUN_KEY = 'macro_fred_lastrun';
const HISTORY_DAYS = 400;          // 12개월 최저·3개월 전 값을 재려고 13개월 남짓 보관
// 물가는 한 달 반 늦게 나오는 월간 값이라 '12개월 전'과 그 앞 달까지 잡으려면 더 길게 받는다(400일이면 12개월 전 달이 빠진다).
const HISTORY_DAYS_BY: Record<string, number> = { CPIAUCNS: 520 };
function historyDays(id?: string): number { return (id && HISTORY_DAYS_BY[id]) || HISTORY_DAYS; }
// 2026-12-01 예약 실행에서 10개 모두 8초 시간 초과(같은 코드가 다른 때는 0.1~0.3초) — FRED 가 장 마감 뒤 갱신하는 동안 느려진다고 보고 넉넉히 기다린다(함수 제한 60초).
const FETCH_TIMEOUT_MS = 25000;
// 빨리 실패한 지표(5xx·연결 끊김)만 1초 뒤 한 번 더 받는다 — 첫 시도가 이 시간 안에 끝났을 때만(함수 제한 20초 안에 들도록).
const RETRY_WITHIN_MS = 30000, RETRY_DELAY_MS = 1000;
const CLOSE_HOUR_ET = 16;          // 뉴욕 시간 16시(장 마감) — 확인 날짜는 이 시각이 지난 가장 최근 평일(closedDay)

type Obs = [string, number];
export interface SeriesEntry { id: string; date: string; value: number; prevDate: string | null; prevValue: number | null; fetchedAt: string; obs: Obs[] }
export interface MacroCache { v: 1; series: Record<string, SeriesEntry>; updatedAt: string }

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// CSV 한 장을 [날짜, 값] 목록으로. 머리줄이 observation_date 로 시작하지 않으면(HTML 오류 페이지 등) 거부한다.
// 값이 빈칸이거나 '.'(휴일)인 줄은 건너뛴다.
export function parseFredCsv(text: string, id: string): Obs[] {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/);
  const head = (lines[0] || '').trim().split(',');
  if (head[0] !== 'observation_date') throw new Error('fred_bad_header');
  if (head.length !== 2 || head[1] !== id) throw new Error('fred_bad_series');
  const out: Obs[] = [];
  for (const line of lines.slice(1)) {
    const [d, raw] = line.trim().split(',');
    if (!d || !DATE_RE.test(d)) continue;
    const s = String(raw ?? '').trim();
    if (!s || s === '.') continue;
    const v = Number(s);
    if (!Number.isFinite(v)) continue;
    out.push([d, v]);
  }
  out.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  if (!out.length) throw new Error('fred_no_rows');
  return out;
}

function isoDay(t: number): string { return new Date(t).toISOString().slice(0, 10); }

export function startDate(now: number, id?: string): string { return isoDay(now - historyDays(id) * 86400000); }

export async function fetchSeries(id: string, now: number, fetchImpl: typeof fetch = fetch): Promise<Obs[]> {
  const url = `${FRED_CSV_URL}?id=${encodeURIComponent(id)}&cosd=${startDate(now, id)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { headers: { 'User-Agent': 'asset-dashboard/1.0', Accept: 'text/csv' }, signal: controller.signal });
    if (!r.ok) throw new Error(`fred_http_${r.status}`);
    return parseFredCsv(await r.text(), id);
  } catch (e: any) {
    throw controller.signal.aborted ? new Error('fred_timeout') : e;
  } finally { clearTimeout(timer); }
}

// 오류를 기록에 남길 짧은 글로 — 네트워크 오류는 원인 코드(ECONNRESET 등)를 붙인다.
export function errorText(e: any): string {
  const msg = String(e && e.message || e || 'error');
  const c = e && e.cause && (e.cause.code || e.cause.message);
  return (c ? `${msg} (${c})` : msg).slice(0, 160);
}

// 뉴욕 기준 날짜·요일·시각.
export function easternClock(now: number): { day: string; weekday: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(now)).map(p => [p.type, p.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, weekday: String(parts.weekday), hour: Number(parts.hour) };
}
function addDays(day: string, n: number): string { return isoDay(Date.parse(day + 'T00:00:00Z') + n * 86400000); }
// 장이 마지막으로 닫힌 뉴욕 평일 — 토·일은 금요일, 평일 16시 전은 그 앞 평일(월요일이면 금요일).
// 예약 실행이 몇 시간 늦게 돌아도(GitHub 은 다음 날 새벽·아침에 돌기도 한다) 그 실행이 볼 날짜가 정해진다.
// 2026-12-10: 예전에는 '오늘(뉴욕) 16시 전'이면 건너뛰어, 늦게 돈 실행이 모두 '장 마감 전'으로 끝나 12/04 뒤로 자료가 멈췄다.
export function closedDay(now: number): string {
  const c = easternClock(now);
  const back = c.weekday === 'Sat' ? 1 : c.weekday === 'Sun' ? 2 : c.hour < CLOSE_HOUR_ET ? (c.weekday === 'Mon' ? 3 : 1) : 0;
  return addDays(c.day, -back);
}

export function entryFrom(id: string, obs: Obs[], fetchedAt: string): SeriesEntry {
  const last = obs[obs.length - 1], prev = obs.length > 1 ? obs[obs.length - 2] : null;
  const cut = isoDay(Date.parse(last[0] + 'T00:00:00Z') - historyDays(id) * 86400000);
  return { id, date: last[0], value: last[1], prevDate: prev ? prev[0] : null, prevValue: prev ? prev[1] : null, fetchedAt, obs: obs.filter(o => o[0] >= cut) };
}

// 저장된 자료와 새로 받은 자료를 합친다 — 최신 관측일이 더 새로울 때만 그 지표를 바꾼다(같으면 그대로, 더 오래된 응답은 무시).
export function mergeCache(cache: MacroCache | null, fetched: Record<string, Obs[] | Error>, nowIso: string) {
  // 목록에서 빠진 지표(예: 2026-12-02 에 바꾼 BAA10Y)는 저장본에서도 걷어 낸다.
  const old0 = cache && cache.series || {};
  const series: Record<string, SeriesEntry> = {};
  for (const id of FRED_SERIES) if (old0[id]) series[id] = old0[id];
  const report: Record<string, { status: 'updated' | 'unchanged' | 'failed'; date: string | null; value: number | null; latest?: string; error?: string }> = {};
  let changed = Object.keys(old0).some(id => !(FRED_SERIES as readonly string[]).includes(id));
  for (const id of FRED_SERIES) {
    const got = fetched[id], old = series[id];
    if (!got || got instanceof Error) {
      report[id] = { status: 'failed', date: old ? old.date : null, value: old ? old.value : null, error: got instanceof Error ? got.message : 'missing' };
      continue;
    }
    const latest = got[got.length - 1][0];
    if (old && old.date >= latest) { report[id] = { status: 'unchanged', date: old.date, value: old.value, latest }; continue; }
    series[id] = entryFrom(id, got, nowIso);
    report[id] = { status: 'updated', date: series[id].date, value: series[id].value, latest };
    changed = true;
  }
  return { changed, cache: { v: 1, series, updatedAt: changed ? nowIso : (cache ? cache.updatedAt : nowIso) } as MacroCache, report };
}

// ── KV(Upstash) — api/kv.ts 와 같은 저장소. 화면용 allowlist 키가 아니라 서버만 쓰는 별도 키다. ──
async function kvCommand(command: unknown[], fetchImpl: typeof fetch = fetch): Promise<any> {
  const url = String(process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const token = String(process.env.KV_REST_API_TOKEN || '');
  if (!url || !token) throw new Error('kv_not_configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(command), signal: controller.signal });
    if (!r.ok) throw new Error(`kv_upstream_${r.status}`);
    const data: any = await r.json();
    if (!data || !Object.prototype.hasOwnProperty.call(data, 'result')) throw new Error('kv_upstream_invalid');
    return data.result;
  } finally { clearTimeout(timer); }
}

export async function readCache(fetchImpl: typeof fetch = fetch): Promise<MacroCache | null> {
  const raw = await kvCommand(['GET', CACHE_KEY], fetchImpl);
  if (typeof raw !== 'string' || !raw) return null;
  try { const c = JSON.parse(raw); return c && c.series && typeof c.series === 'object' ? c : null; } catch { return null; }
}

// 한 번 확인 — 예약 실행이 부른다. force 는 검증 스크립트용(HTTP 로는 켤 수 없다).
export async function refreshFredCache(opts: { now?: number; force?: boolean; fetchImpl?: typeof fetch; retryDelayMs?: number } = {}) {
  const now = opts.now ?? Date.now(), f = opts.fetchImpl || fetch;
  // 확인 날짜 = 장이 마지막으로 닫힌 뉴욕 평일. 그날(또는 더 뒤)을 이미 확인했을 때만 건너뛴다.
  const day = closedDay(now);
  if (!opts.force) {
    const last = await kvCommand(['GET', CHECK_KEY], f);
    if (typeof last === 'string' && DATE_RE.test(last) && last >= day) return { ok: true, skipped: 'already_checked', day };
  }
  const cache = await readCache(f);
  const fetched: Record<string, Obs[] | Error> = {};
  const t0 = Date.now(), wait = opts.retryDelayMs ?? RETRY_DELAY_MS;
  const fetchAll = (ids: readonly string[]) => Promise.all(ids.map(async id => {
    try { fetched[id] = await fetchSeries(id, now, f); } catch (e: any) { fetched[id] = new Error(errorText(e)); }
  }));
  await fetchAll(FRED_SERIES);
  const retry = FRED_SERIES.filter(id => fetched[id] instanceof Error && (fetched[id] as Error).message !== 'fred_timeout');
  const retried = retry.length > 0 && Date.now() - t0 < RETRY_WITHIN_MS;
  if (retried) { await new Promise(r => setTimeout(r, wait)); await fetchAll(retry); }
  const nowIso = new Date(now).toISOString();
  const merged = mergeCache(cache, fetched, nowIso);
  if (merged.changed) await kvCommand(['SET', CACHE_KEY, JSON.stringify(merged.cache)], f);
  // 하나도 못 받았으면 '이날 확인함'을 적지 않는다 — 늦은 예비 실행(vercel.json 두 번째 crons·GitHub 두 번째 예약)이 다시 받는다.
  const allFailed = FRED_SERIES.every(id => merged.report[id] && merged.report[id].status === 'failed');
  if (!opts.force && !allFailed) await kvCommand(['SET', CHECK_KEY, day], f);
  const run = runRecord(merged.report, { at: new Date().toISOString(), day, force: !!opts.force, ms: Date.now() - t0, cacheUpdated: merged.changed, retried: retried ? retry : [] });
  console.log('[Macro FRED refresh]', runSummary(run));
  // 기록 쓰기가 실패해도 자료 갱신은 끝난 것으로 본다(기록은 원인 찾기용일 뿐).
  try { await kvCommand(['SET', RUN_KEY, JSON.stringify(run)], f); } catch (e: any) { console.warn('[Macro FRED run record]', errorText(e)); }
  return { ok: true, day, cacheUpdated: merged.changed, report: merged.report };
}

type Report = ReturnType<typeof mergeCache>['report'];
// 실행 기록 — 지표마다 결과·저장된 날짜·FRED 가 준 최신 날짜·오류만(값·비밀값은 담지 않는다).
export function runRecord(report: Report, meta: { at: string; day: string; force: boolean; ms: number; cacheUpdated: boolean; retried: string[] }) {
  const counts = { updated: 0, unchanged: 0, failed: 0 };
  const series: Record<string, { status: string; date: string | null; latest?: string; error?: string }> = {};
  for (const id of FRED_SERIES) {
    const x = report[id]; if (!x) continue;
    counts[x.status] += 1;
    series[id] = { status: x.status, date: x.date, ...(x.latest ? { latest: x.latest } : {}), ...(x.error ? { error: x.error } : {}) };
  }
  return { v: 1, ...meta, ...counts, series };
}

// 로그 한 줄 — '갱신 3 · 그대로 7 · 실패 0' 과 실패한 지표의 오류.
export function runSummary(run: ReturnType<typeof runRecord>): string {
  const fails = Object.entries(run.series).filter(([, x]) => x.status === 'failed').map(([id, x]) => `${id}:${x.error}`);
  return `day=${run.day} updated=${run.updated} unchanged=${run.unchanged} failed=${run.failed} ms=${run.ms}`
    + (run.retried.length ? ` retried=${run.retried.join(',')}` : '') + (fails.length ? ` errors=${fails.join(' ')}` : '');
}

// ── 화면에 줄 모양 — 신호등 판정에 필요한 값만 미리 계산한다(판정 기준은 화면의 trdMacro 그대로). ──
function valueOnOrBefore(obs: Obs[], day: string): number | null {
  let v: number | null = null;
  for (const o of obs) { if (o[0] <= day) v = o[1]; else break; }
  return v;
}
function monthsBefore(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - n); return isoDay(d.getTime());
}
// S&P 500 200일선 — 마지막 200개 관측(거래일) 평균과, 20거래일 전의 같은 평균(오르는 중인지).
const MA_DAYS = 200, MA_LOOKBACK = 20;
function spx200(e: SeriesEntry | undefined) {
  const xs = e && Array.isArray(e.obs) ? e.obs.map(o => o[1]) : [];
  if (xs.length < MA_DAYS + MA_LOOKBACK) return null;
  const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { close: xs[xs.length - 1], ma200: avg(xs.slice(-MA_DAYS)), ma200ago: avg(xs.slice(-MA_DAYS - MA_LOOKBACK, -MA_LOOKBACK)) };
}
// 신호등 판정(화면 trdMacro)에 넣는 값 — S 는 지표별 자료(날짜·값·관측 목록). 지나간 날의 판정(hist)도 같은 함수로 잰다.
function signalInputs(S: Record<string, SeriesEntry>) {
  const has = (id: string) => { const e = S[id]; return !!(e && DATE_RE.test(e.date) && Number.isFinite(e.value)); };
  const ago3m = (id: string) => { const e = S[id]; return e ? valueOnOrBefore(e.obs || [], monthsBefore(e.date, 3)) : null; };
  const min12m = (id: string) => { const e = S[id]; if (!e) return null; const cut = monthsBefore(e.date, 12); const xs = (e.obs || []).filter(o => o[0] >= cut && o[0] <= e.date).map(o => o[1]); return xs.length ? Math.min(...xs) : null; };
  return {
    t10: has('DGS10') ? S.DGS10.value : null,
    curve: has('T10Y2Y') ? { now: S.T10Y2Y.value, min12m: min12m('T10Y2Y') } : null,
    credit: has('BAMLH0A0HYM2') ? { now: S.BAMLH0A0HYM2.value, ago3m: ago3m('BAMLH0A0HYM2') } : null,
    dxy: has('DTWEXBGS') ? { now: S.DTWEXBGS.value, ago3m: ago3m('DTWEXBGS') } : null,
    t2: has('DGS2') ? S.DGS2.value : null,
    fed: has('DFF') ? { now: S.DFF.value } : null,
    bs: has('WALCL') ? { now: S.WALCL.value, ago6m: valueOnOrBefore(S.WALCL.obs || [], monthsBefore(S.WALCL.date, 6)) } : null,
    spx: spx200(S.SP500),
    sahm: has('SAHMREALTIME') ? { now: S.SAHMREALTIME.value } : null,
    vix: has('VIXCLS') ? { now: S.VIXCLS.value } : null,
  };
}
// 그날까지의 관측만 남긴 자료 — 그날 저녁에 봤다면 보였을 값.
function seriesAsOf(S: Record<string, SeriesEntry>, day: string): Record<string, SeriesEntry> {
  const out: Record<string, SeriesEntry> = {};
  for (const id of Object.keys(S)) {
    const e = S[id], obs = (e && e.obs || []).filter(o => o[0] <= day);
    if (!obs.length) continue;
    const last = obs[obs.length - 1], prev = obs.length > 1 ? obs[obs.length - 2] : null;
    out[id] = { ...e, date: last[0], value: last[1], prevDate: prev ? prev[0] : null, prevValue: prev ? prev[1] : null, obs };
  }
  return out;
}
// 지나간 판정 — 마지막 HIST_DAYS 거래일(10년물·S&P 500 관측일) 저녁마다의 신호등 입력. 화면이 trdMacro 를 날마다 돌려
// '판정이 두 번 이어졌나'(매크로 비중 제안의 확정 국면)를 잰다. 지표 날짜는 그날 기준으로 '오래됨'을 가릴 수 있게 함께 싣는다.
const HIST_DAYS = 20;
const SIGNAL_IDS = ['DGS10', 'T10Y2Y', 'BAMLH0A0HYM2', 'DTWEXBGS', 'DGS2', 'DFF', 'WALCL', 'SP500', 'SAHMREALTIME', 'VIXCLS'];
export function signalHistory(S: Record<string, SeriesEntry>, n: number = HIST_DAYS) {
  const days = [...new Set([...(S.DGS10 && S.DGS10.obs || []), ...(S.SP500 && S.SP500.obs || [])].map(o => o[0]))].sort().slice(-n);
  return days.map(day => {
    const A = seriesAsOf(S, day), series: Record<string, { id: string; date: string; staleDays: number }> = {};
    for (const id of SIGNAL_IDS) if (A[id]) series[id] = { id, date: A[id].date, staleDays: STALE_DAYS[id] || 7 };
    return { day, series, ...signalInputs(A) };
  });
}
// 연준 목표범위 — 지금 범위·중간값과 마지막으로 바뀐 날(FRED 날짜 = 바뀐 범위가 적용된 날, 보통 FOMC 발표 다음 날)·방향.
export function fedTargetOf(S: Record<string, SeriesEntry>) {
  const U = S.DFEDTARU, L = S.DFEDTARL;
  if (!U || !L || !Number.isFinite(U.value) || !Number.isFinite(L.value)) return null;
  const obs = U.obs || [];
  let changedAt: string | null = null, prevHi: number | null = null, prevLo: number | null = null;
  for (let i = obs.length - 1; i > 0; i -= 1) if (obs[i][1] !== obs[i - 1][1]) { changedAt = obs[i][0]; prevHi = obs[i - 1][1]; break; }
  if (changedAt) prevLo = valueOnOrBefore((L.obs || []), addDays(changedAt, -1));
  const dir = prevHi == null ? 0 : U.value > prevHi ? 1 : U.value < prevHi ? -1 : 0;
  return { hi: U.value, lo: L.value, mid: +((U.value + L.value) / 2).toFixed(4), date: U.date < L.date ? U.date : L.date, changedAt, prevHi, prevLo, dir };
}
// 미국 소비자물가 — 지난 12개월 상승률(%)과 그 앞 달 상승률. 12개월 전 값이 없으면 지어내지 않는다.
export function cpiOf(S: Record<string, { date: string | null; value: number; obs: Obs[] }>, id = 'CPIAUCNS') {
  const e = S && S[id]; if (!e || !e.date || !Array.isArray(e.obs) || !e.obs.length) return null;
  const at = new Map(e.obs.map(o => [o[0].slice(0, 7), o[1]]));
  const yoy = (month: string) => { const [y, m] = month.split('-').map(Number); const a = at.get(month), b = at.get(`${y - 1}-${String(m).padStart(2, '0')}`); return a != null && b ? +((a / b - 1) * 100).toFixed(2) : null; };
  const month = e.date.slice(0, 7), [y, m] = month.split('-').map(Number);
  const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return { month, date: e.date, index: e.value, yoy: yoy(month), prevYoy: yoy(prevMonth) };
}
// ── 경제 이벤트 일정(2026-12-10 사용자 '일정도 트래킹해서 넣으면 되잖아') ──
// 매크로 비중 제안의 '이벤트 직후 검토'에 쓰는 연준 FOMC 결정일과 미국 CPI 발표일을 발표 기관 페이지에서 받는다.
//  - FOMC: 연준 회의 일정표(해마다 '2027 FOMC Meetings' 아래 달 + 날짜 줄). 결정 발표는 둘째 날 14:00(뉴욕). 정책 결정이 없는
//    회의(2027년 10월 같은 전략 회의)와 서면 의결·임시 회의·취소는 뺀다 — 임시 결정은 화면이 목표범위 변화로 따로 잡는다.
//  - CPI: 미국 노동통계국 CPI 발표 일정 표(참고 달 | 발표일 | 발표 시각, 다음 해까지).
//  - FRED 받기와 같은 예약 실행이 함께 부르고, 종류마다 마지막으로 받은 지 EVENTS_REFRESH_HOURS 안이면 건너뛴다(하루 한 번).
//    못 받은 쪽은 마지막으로 받은 목록을 지키고 다음 실행이 다시 받는다. 한 번도 못 받았으면 화면이 내장 일정
//    (pages/macro-tilt.js MTL_EVENTS)을 쓴다. 형식이 바뀌어 읽은 줄이 이상하면(checkEventRows) 저장하지 않는다.
export const EVENTS_KEY = 'macro_events';
export const FOMC_CAL_URL = 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
export const CPI_CAL_URL = 'https://www.bls.gov/schedule/news_release/cpi.htm';
const EVENTS_REFRESH_HOURS = 20, EVENTS_KEEP_DAYS = 120, EVENTS_TIMEOUT_MS = 20000;
export type EventRow = [string, string, string] | [string, string, string, string];   // [종류, 미국 날짜, 발표 시각(UTC ISO), CPI 참고 달]
// fetchedAt = 마지막으로 받은 시각(못 받았으면 그대로), checkedAt = 마지막으로 받아 본 시각, error = 마지막 시도의 실패 이유
interface EventSource { list: EventRow[]; fetchedAt: string | null; checkedAt: string; error?: string }
export interface EventStore { v: 1; fomc?: EventSource; cpi?: EventSource }
const EVENT_KINDS = ['fomc', 'cpi'] as const;

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
function monthIndex(s: string): number {
  const t = String(s || '').toLowerCase().replace(/\.$/, '');
  if (t.length < 3) return -1;
  return MONTH_NAMES.findIndex(m => m === t || m.slice(0, 3) === t || (t === 'sept' && m === 'september'));
}
const ENTITIES: Record<string, string> = { amp: '&', nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—' };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, k) => {
    const key = String(k).toLowerCase();
    if (ENTITIES[key] != null) return ENTITIES[key];
    if (key[0] !== '#') return m;
    const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
  });
}
// HTML → 보이는 글자 줄(블록 요소마다 한 줄). 꼴(클래스 이름)이 아니라 보이는 순서로 읽어 페이지 꾸밈이 바뀌어도 버틴다.
export function htmlLines(html: string): string[] {
  return decodeEntities(String(html || '')
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(div|p|h[1-6]|li|ul|ol|tr|td|th|table|tbody|thead|section|article|header|footer|nav|main|aside)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split('\n').map(l => l.replace(/[\s ]+/g, ' ').trim()).filter(Boolean);
}
// 뉴욕 시각 → UTC ISO. 서머타임 = 3월 둘째 일요일 ~ 11월 첫째 일요일(발표 시각 08:30·14:00 은 바뀌는 새벽 2시와 겹치지 않는다).
export function easternInstant(day: string, hh: number, mm: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const sunday = (month: number, n: number) => 1 + ((7 - new Date(Date.UTC(y, month, 1)).getUTCDay()) % 7) + (n - 1) * 7;
  const t = Date.UTC(y, m - 1, d), dst = t >= Date.UTC(y, 2, sunday(2, 2)) && t < Date.UTC(y, 10, sunday(10, 1));
  return new Date(Date.UTC(y, m - 1, d, hh + (dst ? 4 : 5), mm)).toISOString();
}
function realDay(y: number, m: number, d: number): string | null {
  const t = Date.UTC(y, m, d), x = new Date(t);
  return x.getUTCFullYear() === y && x.getUTCMonth() === m && x.getUTCDate() === d ? isoDay(t) : null;
}
const FOMC_YEAR = /^(\d{4}) FOMC Meetings\b/i;
const FOMC_MONTH = /^([A-Za-z]{3,9})\.?(?:\s*\/\s*([A-Za-z]{3,9})\.?)?$/;
const FOMC_DATES = /^(\d{1,2})(?:\s*[-–]\s*(\d{1,2}))?\s*\*?\s*(?:\(([^)]*)\))?\s*\*?$/;
// 정책 결정이 없는 회의 표시. 1월 회의 줄의 'Statement on Longer-Run Goals and Monetary Policy Strategy' 링크에 걸리지 않게 'strategy meeting' 으로만.
const FOMC_NO_DECISION = /strategy meeting|notation vote|unscheduled|conference call|cancel/i;
// 지난 회의 줄 뒤에 붙는 자료 링크(성명·의사록·기자회견) — 여기서 메모 읽기를 멈춘다.
const FOMC_LINKS = /statement|minutes|press conference|implementation note|projection|materials|\bpdf\b|\bhtml\b/i;
function fomcMonth(line: string): [number, number] | null {
  const m = FOMC_MONTH.exec(line); if (!m) return null;
  const a = monthIndex(m[1]), b = m[2] ? monthIndex(m[2]) : a;
  return a >= 0 && b >= 0 ? [a, b] : null;
}
export function parseFomcCalendar(html: string): EventRow[] {
  const lines = htmlLines(html), out = new Map<string, EventRow>();
  let year: number | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const yh = FOMC_YEAR.exec(lines[i]);
    if (yh) { year = Number(yh[1]); continue; }
    if (year == null) continue;
    let months = fomcMonth(lines[i]), datePart = '', next = i + 1;
    if (months) { datePart = lines[i + 1] || ''; next = i + 2; }
    else {
      const both = /^([A-Za-z]{3,9}\.?(?:\s*\/\s*[A-Za-z]{3,9}\.?)?)\s+(\d.*)$/.exec(lines[i]);
      if (!both || !(months = fomcMonth(both[1]))) continue;
      datePart = both[2];
    }
    const d = FOMC_DATES.exec(datePart); if (!d) continue;
    const notes = [d[3] || ''];
    for (let j = next; j < lines.length && j < next + 4; j += 1) {
      const L = lines[j];
      if (FOMC_YEAR.test(L) || fomcMonth(L) || /^[A-Za-z]{3,9}\.?(?:\s*\/\s*[A-Za-z]{3,9}\.?)?\s+\d/.test(L) || FOMC_LINKS.test(L)) break;
      notes.push(L);
    }
    if (notes.some(n => FOMC_NO_DECISION.test(n))) continue;
    const [m1, m2] = months, start = Number(d[1]), end = Number(d[2] || d[1]);
    let endMonth = m2, endYear = year;
    if (m2 < m1) endYear += 1;                          // 'Dec/Jan' 처럼 해를 넘는 회의
    if (m1 === m2 && end < start) endMonth += 1;        // 달 하나에 '30-1' 이면 다음 달
    if (endMonth > 11) { endMonth -= 12; endYear += 1; }
    const day = realDay(endYear, endMonth, end); if (!day) continue;
    out.set(day, ['fomc', day, easternInstant(day, 14, 0)]);
  }
  return [...out.values()].sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
}
export function parseCpiSchedule(html: string): EventRow[] {
  const out = new Map<string, EventRow>();
  for (const row of String(html || '').match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
    const cells = (row.match(/<t[hd]\b[^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map(c => decodeEntities(c.replace(/<[^>]+>/g, ' ')).replace(/[\s ]+/g, ' ').trim());
    if (cells.length < 3) continue;
    const ref = /^([A-Za-z]{3,9})\.?\s+(\d{4})\b/.exec(cells[0]);
    const rel = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),\s*(\d{4})\b/.exec(cells[1]);
    const tm = /^(\d{1,2}):(\d{2})\s*([AaPp])\.?\s*[Mm]\b/.exec(cells[2]);
    if (!ref || !rel || !tm) continue;
    const rm = monthIndex(ref[1]), lm = monthIndex(rel[1]);
    if (rm < 0 || lm < 0) continue;
    const day = realDay(Number(rel[3]), lm, Number(rel[2])); if (!day) continue;
    const hh = Number(tm[1]) % 12 + (/p/i.test(tm[3]) ? 12 : 0);
    const month = `${ref[2]}-${String(rm + 1).padStart(2, '0')}`;
    out.set(month, ['cpi', day, easternInstant(day, hh, Number(tm[2])), month]);
  }
  return [...out.values()].sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0);
}
// 읽은 목록이 말이 되나 — 형식이 바뀌어 엉뚱한 줄을 읽었으면 저장하지 않는다(마지막 정상 목록을 지킨다).
export function checkEventRows(kind: string, rows: EventRow[], now: number): EventRow[] {
  const from = isoDay(now - EVENTS_KEEP_DAYS * 86400000), to = isoDay(now + 3 * 366 * 86400000);
  const keep = rows.filter(r => r[1] >= from && r[1] <= to);
  const ahead = keep.filter(r => Date.parse(r[2]) > now).length;
  // 다음 해 일정이 아직 안 올라온 철(CPI 는 가을)에도 받게 — 앞으로 남은 줄 2개 + 지난 것 포함 4개면 된다(엉뚱한 페이지는 0개)
  if (ahead < 2 || keep.length < 4) throw new Error(`${kind}_too_few`);
  for (let k = 1; k < keep.length; k += 1) {
    const gap = (Date.parse(keep[k][1]) - Date.parse(keep[k - 1][1])) / 86400000;
    if (gap < (kind === 'fomc' ? 21 : 7)) throw new Error(`${kind}_too_close`);   // CPI 는 셧다운 뒤 몰아서 낼 때도 일주일은 띄웠다
  }
  if (kind === 'cpi') for (const r of keep) {
    const [ry, rm] = String(r[3]).split('-').map(Number), [y, m] = r[1].split('-').map(Number), lag = (y - ry) * 12 + (m - rm);
    if (lag < 1 || lag > 3) throw new Error('cpi_bad_month');
  }
  return keep;
}
async function fetchPage(url: string, fetchImpl: typeof fetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EVENTS_TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { headers: { 'User-Agent': 'asset-dashboard/1.0', Accept: 'text/html', 'Accept-Language': 'en-US' }, signal: controller.signal });
    if (!r.ok) throw new Error(`http_${r.status}`);
    return await r.text();
  } catch (e: any) {
    throw controller.signal.aborted ? new Error('timeout') : e;
  } finally { clearTimeout(timer); }
}
const EVENT_SOURCES: Record<string, { url: string; parse: (html: string) => EventRow[] }> = {
  fomc: { url: FOMC_CAL_URL, parse: parseFomcCalendar },
  cpi: { url: CPI_CAL_URL, parse: parseCpiSchedule },
};
// 한 종류를 받아 읽고 검사한다(저장 안 함) — 받은 크기·읽은 줄·검사 결과를 그대로 돌려준다.
// 손으로 돌리는 확인(scripts/macro_fred_refresh.mjs --events-check)이 이것을 찍어 사이트 형식이 바뀌었는지 본다.
export async function probeEventSource(kind: string, now: number, fetchImpl: typeof fetch = fetch) {
  const src = EVENT_SOURCES[kind];
  const out: { kind: string; url: string; bytes: number; parsed: EventRow[]; kept: EventRow[] | null; error: string | null } = { kind, url: src.url, bytes: 0, parsed: [], kept: null, error: null };
  try {
    const html = await fetchPage(src.url, fetchImpl);
    out.bytes = html.length;
    out.parsed = src.parse(html);
    out.kept = checkEventRows(kind, out.parsed, now);
  } catch (e: any) { out.error = errorText(e); }
  return out;
}
export async function fetchEventSources(now: number, fetchImpl: typeof fetch = fetch, kinds: readonly string[] = EVENT_KINDS): Promise<Record<string, EventRow[] | Error>> {
  const got: Record<string, EventRow[] | Error> = {};
  await Promise.all(kinds.map(async k => {
    const p = await probeEventSource(k, now, fetchImpl);
    got[k] = p.error || !p.kept ? new Error(p.error || 'missing') : p.kept;
  }));
  return got;
}
// 저장된 일정과 새로 받은 일정을 합친다 — 받은 종류는 새 목록으로, 못 받은 종류는 예전 목록 + 오류, 이번에 안 받은 종류는 그대로.
export function mergeEvents(prev: EventStore | null, got: Record<string, EventRow[] | Error>, nowIso: string) {
  const out: EventStore = { v: 1 };
  const report: Record<string, { status: 'updated' | 'unchanged' | 'failed' | 'fresh'; count: number; last: string | null; error?: string }> = {};
  const tail = (l: EventRow[] | undefined) => l && l.length ? l[l.length - 1][1] : null;
  let ok = 0, failed = 0;
  for (const k of EVENT_KINDS) {
    const old = prev && prev[k], g = got[k];
    if (!(k in got)) {
      if (old) out[k] = old;
      report[k] = { status: 'fresh', count: old ? old.list.length : 0, last: tail(old && old.list) };
      continue;
    }
    if (!Array.isArray(g)) {   // 실패(Error) — instanceof 는 배치가 vm 으로 불러올 때 영역이 달라 쓰지 않는다
      const error = g && g.message ? String(g.message) : 'missing';
      failed += 1;
      out[k] = old ? { ...old, error, checkedAt: nowIso } : { list: [], fetchedAt: null, checkedAt: nowIso, error };
      report[k] = { status: 'failed', count: old ? old.list.length : 0, last: tail(old && old.list), error };
      continue;
    }
    ok += 1;
    const same = !!old && JSON.stringify(old.list) === JSON.stringify(g);
    out[k] = { list: g, fetchedAt: nowIso, checkedAt: nowIso };
    report[k] = { status: same ? 'unchanged' : 'updated', count: g.length, last: tail(g) };
  }
  return { store: out, report, ok, failed };
}
export async function readEvents(fetchImpl: typeof fetch = fetch): Promise<EventStore | null> {
  const raw = await kvCommand(['GET', EVENTS_KEY], fetchImpl);
  if (typeof raw !== 'string' || !raw) return null;
  try { const e = JSON.parse(raw); return e && e.v === 1 ? e : null; } catch { return null; }
}
// 종류마다 하루 한 번 — 마지막으로 받은 지 EVENTS_REFRESH_HOURS 안이면 건너뛴다(force 는 손으로 돌릴 때).
// 실패한 종류는 다음 실행이 다시 받는다(Vercel·GitHub 예약 실행 중 한쪽만 막혀도 다른 쪽이 채운다).
export async function refreshEventCalendar(opts: { now?: number; force?: boolean; fetchImpl?: typeof fetch } = {}) {
  const now = opts.now ?? Date.now(), f = opts.fetchImpl || fetch;
  const prev = await readEvents(f);
  const fresh = (k: string) => { const s = prev && prev[k as 'fomc' | 'cpi']; return !!(s && s.fetchedAt && s.list.length && now - Date.parse(s.fetchedAt) < EVENTS_REFRESH_HOURS * 3600000); };
  const due = EVENT_KINDS.filter(k => opts.force || !fresh(k));
  if (!due.length) return { ok: true, skipped: 'fresh' };
  const merged = mergeEvents(prev, await fetchEventSources(now, f, due), new Date(now).toISOString());
  await kvCommand(['SET', EVENTS_KEY, JSON.stringify(merged.store)], f);
  console.log('[Macro events refresh]', EVENT_KINDS.map(k => { const x = merged.report[k]; return `${k}=${x.status}(${x.count}${x.last ? `~${x.last}` : ''}${x.error ? ` ${x.error}` : ''})`; }).join(' '));
  return { ok: merged.failed === 0, report: merged.report };
}
// 화면에 줄 일정 — 받은 종류만(못 받은 종류는 화면이 내장 일정을 쓴다), 발표 시각 순.
export function eventsPayload(store: EventStore | null) {
  if (!store) return null;
  const list: EventRow[] = [], sources: Record<string, { fetchedAt: string | null; count: number }> = {};
  for (const k of EVENT_KINDS) {
    const s = store[k]; if (!s || !Array.isArray(s.list) || !s.list.length) continue;
    list.push(...s.list); sources[k] = { fetchedAt: s.fetchedAt, count: s.list.length };
  }
  if (!list.length) return null;
  list.sort((a, b) => a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
  return { sources, list };
}
// ── 한국은행 ECOS(2026-12-11 사용자 — 인증키를 GitHub 리포 시크릿 ECOS_API_KEY 로 넣음) ──
// 매크로 비중 제안의 한국은행 기준금리·한국 CPI 칸과 '한국은행 금리 결정' 트리거. 한국은행 경제통계시스템 Open API(StatisticSearch):
//  - 기준금리: 722Y001(한국은행 기준금리 및 여수신금리)·항목 0101000, 일(D) — 값이 바뀐 날 = 금융통화위원회 결정일
//  - 소비자물가지수: 901Y009(2020=100)·항목 0(총지수), 월(M) — 지난 12개월 상승률은 지수로 계산(미국 CPI 와 같은 cpiOf)
//  - 인증키가 주소에 들어가므로 주소·응답 원문을 로그·KV·오류 글에 남기지 않는다(오류는 ecos_* 이름만, 키는 *** 로 가림).
//  - 키는 GitHub 시크릿에만 있다 — 키가 없는 곳(Vercel 예약 실행)은 건너뛰고 GitHub `macro-fred.yml` 이 받는다.
//  - 종류마다 받은 지 BOK_REFRESH_HOURS 안이면 건너뛰고, 실패하면 마지막 정상 값을 지킨다. 한 달 호출 한도(1만 번)의 1% 도 안 쓴다.
export const BOK_KEY = 'macro_bok';
export const ECOS_URL = 'https://ecos.bok.or.kr/api/StatisticSearch';
const ECOS_ITEMS_URL = 'https://ecos.bok.or.kr/api/StatisticItemList';
export const BOK_SERIES: Record<string, { stat: string; item: string; cycle: 'D' | 'M'; name: string; min: number; max: number; rows: number }> = {
  KRBASE: { stat: '722Y001', item: '0101000', cycle: 'D', name: '한국은행 기준금리', min: 0, max: 20, rows: 20 },
  KRCPI: { stat: '901Y009', item: '0', cycle: 'M', name: '총지수', min: 50, max: 300, rows: 13 },
};
const BOK_REFRESH_HOURS = 20, BOK_TIMEOUT_MS = 20000, BOK_DAILY_BACK = 400, BOK_MONTHLY_BACK = 30;
// 연결 문제 — 연결 실패·5xx 는 BOK_RETRY_DELAY_MS 뒤 한 번 더 부르고(우리 시간 초과는 다시 부르지 않는다 — FRED 와 같음),
// 연결 문제(시간 초과 포함)로만 실패했고 실패한 지표마다 BOK_SOFT_HOURS 안에 받은 값이 있으면 soft — 배치가 실행을 빨갛게 하지 않는다.
// 2026-12-11 운영 첫 실행에서 한 러너가 두 통계 모두 10초 안에 연결하지 못했고(UND_ERR_CONNECT_TIMEOUT) 다른 러너는 바로 받았다.
const BOK_RETRY_DELAY_MS = 5000, BOK_SOFT_HOURS = 72;
const BOK_RETRY_RE = /^ecos_(fetch_failed|http_5\d\d)\b/, BOK_NET_RE = /^ecos_(fetch_failed|http_5\d\d|timeout)\b/;
// seenAt(일 자료만) = 마지막으로 값이 바뀐 날을 이 서버가 처음 본 때. ECOS 일 자료는 2~3일 늦게 들어와(2026-12-11 실제 확인 —
// 금요일 아침에 화요일까지) 결정 주가 지난 뒤에야 보일 수 있어, 화면이 '결정이 보인 날'로 트리거 기간을 잰다. 처음 받을 때는 바뀐 날 그대로.
interface BokEntry { id: string; date: string | null; value: number; obs: Obs[]; fetchedAt: string | null; checkedAt: string; error?: string; seenAt?: string | null }
export interface BokStore { v: 1; series: Record<string, BokEntry> }
const kstDayOf = (t: number) => isoDay(t + 9 * 3600000);
export const hideKey = (text: string, key: string) => key ? String(text).split(key).join('***').split(encodeURIComponent(key)).join('***') : String(text);
// 오류 글 — 키를 먼저 가리고 자른다(자른 뒤 가리면 잘린 키 앞부분이 남을 수 있다)
const ecosErr = (e: any, key: string) => hideKey(String(e && e.message || e || 'error'), key).slice(0, 80);
// 받을 기간(한국 날짜) — 일 자료 400일, 월 자료 30달(12개월 전 달과 그 앞 달까지)
export function ecosRange(id: string, now: number): [string, string] {
  const s = BOK_SERIES[id], end = kstDayOf(now);
  if (s.cycle === 'D') return [kstDayOf(now - BOK_DAILY_BACK * 86400000).replace(/-/g, ''), end.replace(/-/g, '')];
  const [y, m] = end.split('-').map(Number), k = y * 12 + (m - 1) - BOK_MONTHLY_BACK;
  return [`${Math.floor(k / 12)}${String(k % 12 + 1).padStart(2, '0')}`, `${y}${String(m).padStart(2, '0')}`];
}
export function ecosUrl(id: string, key: string, now: number): string {
  const s = BOK_SERIES[id], [a, b] = ecosRange(id, now);
  return `${ECOS_URL}/${encodeURIComponent(key)}/json/kr/1/1000/${s.stat}/${s.cycle}/${a}/${b}/${s.item}`;
}
// 응답 → [날짜, 값]. RESULT(인증키 오류·자료 없음 등)면 그 코드로 거부하고, 다른 통계표·항목 줄은 버리고, 줄 수·값 범위가 이상하면 거부.
export function parseEcos(body: any, id: string): Obs[] {
  const s = BOK_SERIES[id];
  if (body && body.RESULT) throw new Error(`ecos_${String(body.RESULT.CODE || 'error').replace(/[^A-Za-z0-9-]/g, '').slice(0, 20)}`);
  const rows = body && body.StatisticSearch && Array.isArray(body.StatisticSearch.row) ? body.StatisticSearch.row : null;
  if (!rows) throw new Error('ecos_bad_body');
  const out = new Map<string, number>();
  for (const r of rows) {
    if (!r || (r.STAT_CODE && String(r.STAT_CODE) !== s.stat) || (r.ITEM_CODE1 != null && String(r.ITEM_CODE1) !== s.item)) continue;
    const t = String(r.TIME || ''), raw = r.DATA_VALUE, v = Number(raw);
    const day = s.cycle === 'D' && /^\d{8}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`
      : s.cycle === 'M' && /^\d{6}$/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-01` : '';
    if (!DATE_RE.test(day) || raw == null || String(raw).trim() === '' || !Number.isFinite(v)) continue;
    out.set(day, v);
  }
  const obs: Obs[] = [...out.entries()].sort((p, q) => p[0] < q[0] ? -1 : p[0] > q[0] ? 1 : 0);
  if (obs.length < s.rows) throw new Error('ecos_too_few');
  if (obs.some(o => o[1] < s.min || o[1] > s.max)) throw new Error('ecos_bad_value');
  return obs;
}
async function fetchEcosJson(url: string, key: string, fetchImpl: typeof fetch): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BOK_TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { headers: { 'User-Agent': 'asset-dashboard/1.0', Accept: 'application/json' }, signal: controller.signal });
    if (!r.ok) throw new Error(`ecos_http_${r.status}`);
    const text = await r.text();
    try { return JSON.parse(text); } catch { throw new Error('ecos_bad_json'); }
  } catch (e: any) {
    // 우리 오류(ecos_*)는 그대로, 그 밖(연결 오류 등 — 주소가 글에 들어갈 수 있다)은 원문을 버리고 이름·연결 오류 코드만
    if (controller.signal.aborted) throw new Error('ecos_timeout');
    const msg = String(e && e.message || ''), code = String(e && e.cause && e.cause.code || '');
    if (/^ecos_[A-Za-z0-9_-]+$/.test(msg)) throw new Error(msg);
    throw new Error(/^[A-Z][A-Z0-9_]{1,40}$/.test(code) ? `ecos_fetch_failed ${code}` : 'ecos_fetch_failed');
  } finally { clearTimeout(timer); }
}
export async function readBok(fetchImpl: typeof fetch = fetch): Promise<BokStore | null> {
  const raw = await kvCommand(['GET', BOK_KEY], fetchImpl);
  if (typeof raw !== 'string' || !raw) return null;
  try { const b = JSON.parse(raw); return b && b.v === 1 && b.series && typeof b.series === 'object' ? b : null; } catch { return null; }
}
// 저장본과 새로 받은 것을 합친다 — 받은 지표는 새 관측으로(더 오래된 응답은 덮지 않음), 실패는 마지막 정상 값 + 오류, 안 받은 지표는 그대로.
export function mergeBok(prev: BokStore | null, got: Record<string, Obs[] | Error>, nowIso: string) {
  const out: BokStore = { v: 1, series: {} };
  const report: Record<string, { status: 'updated' | 'unchanged' | 'failed' | 'fresh'; date: string | null; value?: number; error?: string }> = {};
  let ok = 0, failed = 0;
  for (const id of Object.keys(BOK_SERIES)) {
    const old = prev && prev.series && prev.series[id], g = got[id];
    if (!(id in got)) { if (old) out.series[id] = old; report[id] = { status: 'fresh', date: old ? old.date : null }; continue; }
    if (!Array.isArray(g)) {
      const error = g && (g as Error).message ? String((g as Error).message) : 'missing';
      failed += 1;
      out.series[id] = old ? { ...old, error, checkedAt: nowIso } : { id, date: null, value: NaN, obs: [], fetchedAt: null, checkedAt: nowIso, error };
      report[id] = { status: 'failed', date: old ? old.date : null, error };
      continue;
    }
    ok += 1;
    const last = g[g.length - 1];
    if (old && old.date && last[0] < old.date) { out.series[id] = { ...old, fetchedAt: nowIso, checkedAt: nowIso, error: undefined }; report[id] = { status: 'unchanged', date: old.date, value: old.value }; continue; }
    const same = !!old && JSON.stringify(old.obs) === JSON.stringify(g);
    const entry: BokEntry = { id, date: last[0], value: last[1], obs: g, fetchedAt: nowIso, checkedAt: nowIso };
    if (BOK_SERIES[id].cycle === 'D') {
      // 새로 보인 변화면 지금, 같은 변화면 처음 본 때 그대로, 처음 받는 것(저장본 없음·빈 항목)은 바뀐 날(한국 0시) — 지난 결정을 새 결정으로 보지 않는다
      const c = lastChangeDay(g), had = !!(old && Array.isArray(old.obs) && old.obs.length), oc = had ? lastChangeDay(old!.obs) : null;
      entry.seenAt = !c ? null : had && c !== oc ? nowIso : had && old!.seenAt ? old!.seenAt : `${c}T00:00:00+09:00`;
    }
    out.series[id] = entry;
    report[id] = { status: same ? 'unchanged' : 'updated', date: last[0], value: last[1] };
  }
  return { store: out, report, ok, failed };
}
export async function refreshBokCache(opts: { now?: number; force?: boolean; fetchImpl?: typeof fetch; key?: string; retryDelayMs?: number } = {}) {
  const key = String(opts.key ?? process.env.ECOS_API_KEY ?? '').trim();
  if (!key) return { ok: true, skipped: 'no_key' };
  const now = opts.now ?? Date.now(), f = opts.fetchImpl || fetch;
  const prev = await readBok(f);
  const fresh = (id: string) => { const e = prev && prev.series && prev.series[id]; return !!(e && e.fetchedAt && e.obs && e.obs.length && now - Date.parse(e.fetchedAt) < BOK_REFRESH_HOURS * 3600000); };
  const due = Object.keys(BOK_SERIES).filter(id => opts.force || !fresh(id));
  if (!due.length) return { ok: true, skipped: 'fresh' };
  const got: Record<string, Obs[] | Error> = {};
  const fetchAll = (ids: string[]) => Promise.all(ids.map(async id => {
    try { got[id] = parseEcos(await fetchEcosJson(ecosUrl(id, key, now), key, f), id); }
    catch (e: any) { got[id] = new Error(ecosErr(e, key)); }
  }));
  await fetchAll(due);
  const retried = due.filter(id => got[id] instanceof Error && BOK_RETRY_RE.test((got[id] as Error).message));
  if (retried.length) { await new Promise(r => setTimeout(r, opts.retryDelayMs ?? BOK_RETRY_DELAY_MS)); await fetchAll(retried); }
  const merged = mergeBok(prev, got, new Date(now).toISOString());
  await kvCommand(['SET', BOK_KEY, JSON.stringify(merged.store)], f);
  // soft = 연결 문제로만 실패했고 실패한 지표마다 BOK_SOFT_HOURS 안에 받은 값이 있다(다음 실행이 다시 받는다). 인증키·응답 꼴 오류, 처음 받기 실패,
  // 사흘 넘게 못 받은 것은 soft 가 아니다 — 배치가 실행을 빨갛게 해 드러낸다('경보는 진짜 신호만', docs/invariants.md).
  const failedIds = Object.keys(merged.report).filter(id => merged.report[id].status === 'failed');
  const soft = failedIds.length > 0 && failedIds.every(id => {
    const e = prev && prev.series && prev.series[id];
    return BOK_NET_RE.test(merged.report[id].error || '') && !!(e && e.fetchedAt && e.obs && e.obs.length && now - Date.parse(e.fetchedAt) < BOK_SOFT_HOURS * 3600000);
  });
  console.log('[Macro BOK refresh]', Object.keys(BOK_SERIES).map(id => { const x = merged.report[id]; return `${id}=${x.status}(${x.date || '—'}${x.error ? ` ${x.error}` : ''})`; }).join(' ')
    + (retried.length ? ` retried=${retried.join(',')}` : '') + (soft ? ' soft' : ''));
  return { ok: merged.failed === 0, report: merged.report, retried, soft };
}
// 손으로 돌리는 확인용 — 받은 줄 수·처음·끝과 화면에 줄 값(저장 안 함). 받기에 실패하면 같은 통계표의 항목 목록에서 이름이 맞는
// 항목을 찾아 돌려준다(항목 코드가 바뀌었을 때 고치기 쉽게). 키·주소는 돌려주지 않는다.
export async function probeBok(id: string, now: number, fetchImpl: typeof fetch = fetch, key = String(process.env.ECOS_API_KEY || '').trim()) {
  const s = BOK_SERIES[id];
  const out: { id: string; code: string; rows: number; first: Obs | null; last: Obs[]; view: any; error: string | null; items: string[][] | null } = { id, code: `${s.stat}/${s.cycle}/${s.item}`, rows: 0, first: null, last: [], view: null, error: null, items: null };
  if (!key) { out.error = 'no_key'; return out; }
  try {
    const obs = parseEcos(await fetchEcosJson(ecosUrl(id, key, now), key, fetchImpl), id);
    out.rows = obs.length; out.first = obs[0]; out.last = obs.slice(-3);
    const one = mergeBok(null, { [id]: obs }, new Date(now).toISOString()).store;
    out.view = id === 'KRBASE' ? krRateOf(one) : krCpiOf(one);
  } catch (e: any) {
    out.error = ecosErr(e, key);
    try {
      const b = await fetchEcosJson(`${ECOS_ITEMS_URL}/${encodeURIComponent(key)}/json/kr/1/2000/${s.stat}`, key, fetchImpl);
      const rows = b && b.StatisticItemList && Array.isArray(b.StatisticItemList.row) ? b.StatisticItemList.row : [];
      out.items = rows.filter((r: any) => String(r && r.ITEM_NAME || '').includes(s.name)).slice(0, 10)
        .map((r: any) => [r.ITEM_CODE, r.ITEM_NAME, r.CYCLE, r.START_TIME, r.END_TIME].map(x => String(x == null ? '' : x)));
    } catch { /* 항목 목록도 못 받으면 오류만 */ }
  }
  return out;
}
// 값이 마지막으로 바뀐 날(없으면 null)
function lastChangeDay(obs: Obs[]): string | null {
  for (let i = obs.length - 1; i > 0; i -= 1) if (obs[i][1] !== obs[i - 1][1]) return obs[i][0];
  return null;
}
// 화면에 줄 값 — 기준금리(지금·날짜·마지막으로 바뀐 날·그 앞 값·방향·그 변화를 처음 본 때)와 한국 CPI(미국 CPI 와 같은 꼴). 못 받았으면 null(지어내지 않는다).
export function krRateOf(store: BokStore | null) {
  const e = store && store.series && store.series.KRBASE;
  if (!e || !e.date || !Number.isFinite(e.value) || !Array.isArray(e.obs) || !e.obs.length) return null;
  const changedAt = lastChangeDay(e.obs), at = changedAt ? e.obs.findIndex(o => o[0] === changedAt) : -1;
  const prev = at > 0 ? e.obs[at - 1][1] : null;
  const dir = prev == null ? 0 : e.value > prev ? 1 : e.value < prev ? -1 : 0;
  return { now: e.value, date: e.date, changedAt, prev, dir, seenAt: changedAt ? e.seenAt || null : null, fetchedAt: e.fetchedAt, source: '한국은행 ECOS · 722Y001' };
}
export function krCpiOf(store: BokStore | null) {
  const c = store && store.series ? cpiOf(store.series, 'KRCPI') : null;
  return c ? { ...c, fetchedAt: store!.series.KRCPI.fetchedAt, source: '한국은행 ECOS · 901Y009' } : null;
}
export function macroPayload(cache: MacroCache | null, events: EventStore | null = null, bok: BokStore | null = null) {
  const S = cache && cache.series || {};
  const pub = (id: string) => {
    const e = S[id]; if (!e || !DATE_RE.test(e.date) || !Number.isFinite(e.value)) return null;
    return { id, date: e.date, value: e.value, prevDate: e.prevDate, prevValue: e.prevValue,
      change: Number.isFinite(e.prevValue as number) ? +(e.value - (e.prevValue as number)).toFixed(4) : null,
      fetchedAt: e.fetchedAt, source: `FRED · ${id}`, staleDays: STALE_DAYS[id] || 7 };
  };
  const series: Record<string, any> = {};
  for (const id of FRED_SERIES) { const p = pub(id); if (p) series[id] = p; }
  const ids = Object.keys(series);
  if (!ids.length) return { success: false, error: 'no_cache' };
  // 기준 날짜는 신호등 지표의 가장 늦은 날 — 연준 목표범위는 주말에도 날짜가 찍히는 7일 자료라 넣지 않는다.
  const sig = ids.filter(id => SIGNAL_IDS.includes(id));
  return {
    success: true, source: 'FRED', asOf: (sig.length ? sig : ids).map(id => series[id].date).sort().pop(), updatedAt: cache!.updatedAt, series,
    ...signalInputs(S),
    kr10: series.IRLTLT01KRM156N ? series.IRLTLT01KRM156N.value : null,   // 한국 국고채 10년(OECD 장기금리, 월평균) — 국내 가치투자 '국고채보다 나은가'
    fedTarget: fedTargetOf(S),
    cpi: cpiOf(S),
    hist: signalHistory(S),
    events: eventsPayload(events),   // 경제 이벤트 일정(연준·노동통계국에서 받은 것, 없으면 null → 화면 내장 일정)
    krRate: krRateOf(bok),           // 한국은행 기준금리(ECOS, 없으면 null)
    krCpi: krCpiOf(bok),             // 한국 소비자물가(ECOS, 없으면 null)
  };
}

function isCronRequest(req: ApiRequest): boolean {
  const expected = String(process.env.CRON_SECRET || '');
  if (!expected) return false;
  const h = req.headers && req.headers.authorization;
  const auth = Array.isArray(h) ? String(h[0] || '') : String(h || '');
  return auth.startsWith('Bearer ') && safeEqual(auth.slice(7), expected);
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Vary', 'Cookie, Authorization');
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }

  if (isCronRequest(req)) {
    // 이벤트 일정·한국은행 자료는 FRED 와 함께(따로 실패해도 FRED 결과는 그대로 돌려준다). 한국은행은 키가 없으면 건너뛴다.
    const events = refreshEventCalendar().catch((e: any) => { console.error('[Macro events refresh]', errorText(e)); return { ok: false }; });
    const bok = refreshBokCache().catch((e: any) => { console.error('[Macro BOK refresh]', ecosErr(e, String(process.env.ECOS_API_KEY || '').trim())); return { ok: false }; });
    try { const r = await refreshFredCache(); return res.status(200).json({ ...r, events: await events, bok: await bok }); }
    catch (e: any) { console.error('[Macro FRED refresh]', e && e.message || e); await Promise.all([events, bok]); return res.status(502).json({ ok: false, error: 'refresh_failed' }); }
  }

  const auth = authenticateRequest(req);
  if (!auth.ok) return sendAuthFailure(res, auth);
  try {
    const [cache, events, bok] = await Promise.all([readCache(), readEvents().catch(() => null), readBok().catch(() => null)]);
    return res.status(200).json(macroPayload(cache, events, bok));
  }
  catch (e: any) { console.error('[Macro cache read]', e && e.message || e); return res.status(502).json({ success: false, error: 'cache_unavailable' }); }
}
