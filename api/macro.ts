import type { ApiRequest, ApiResponse } from './_types';

const { authenticateRequest, sendAuthFailure, safeEqual } = require('./_auth.js');

// 종목 찾기 > 매크로(시장 신호등) 자료 — 미국 연준 FRED 의 일별 지표 4개(2026-11-26 사용자 결정).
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
export function cpiOf(S: Record<string, SeriesEntry>) {
  const e = S.CPIAUCNS; if (!e || !Array.isArray(e.obs) || !e.obs.length) return null;
  const at = new Map(e.obs.map(o => [o[0].slice(0, 7), o[1]]));
  const yoy = (month: string) => { const [y, m] = month.split('-').map(Number); const a = at.get(month), b = at.get(`${y - 1}-${String(m).padStart(2, '0')}`); return a != null && b ? +((a / b - 1) * 100).toFixed(2) : null; };
  const month = e.date.slice(0, 7), [y, m] = month.split('-').map(Number);
  const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return { month, date: e.date, index: e.value, yoy: yoy(month), prevYoy: yoy(prevMonth) };
}
export function macroPayload(cache: MacroCache | null) {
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
    try { return res.status(200).json(await refreshFredCache()); }
    catch (e: any) { console.error('[Macro FRED refresh]', e && e.message || e); return res.status(502).json({ ok: false, error: 'refresh_failed' }); }
  }

  const auth = authenticateRequest(req);
  if (!auth.ok) return sendAuthFailure(res, auth);
  try { return res.status(200).json(macroPayload(await readCache())); }
  catch (e: any) { console.error('[Macro cache read]', e && e.message || e); return res.status(502).json({ success: false, error: 'cache_unavailable' }); }
}
