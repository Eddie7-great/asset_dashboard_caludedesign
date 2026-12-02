// 임시 확인용(병합하지 않는다) — Vercel 에서 SEC·Yahoo 가 실제로 받아지는지, api/_sec.ts 계산 결과가 맞는지 본다. 연락처 값은 내보내지 않는다.
import type { ApiRequest, ApiResponse } from './_types';
import { secFetchFacts, yahooFetchLong, buildLongHistory, secUserAgent } from './_sec';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const list = String((req.query && (req.query as any).t) || 'AAPL').toUpperCase().split(',').slice(0, 4);
  const ua = secUserAgent();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const out: any = { uaSet: !!ua, uaLooksLikeEmail: /\S+@\S+\.\S+/.test(ua), region: process.env.VERCEL_REGION || null, today, results: {} };
  await Promise.all(list.map(async tkr => {
    const t0 = Date.now(); let facts: any = null, fe: string | null = null, y: any = null, ye: string | null = null, tf = 0, ty = 0;
    await Promise.all([
      (async () => { try { facts = await secFetchFacts(tkr, ua); } catch (e: any) { fe = String(e && e.message); } tf = Date.now() - t0; })(),
      (async () => { try { y = await yahooFetchLong(tkr); } catch (e: any) { ye = String(e && e.message); } ty = Date.now() - t0; })(),
    ]);
    const h = buildLongHistory(facts, fe, y, today);
    const tags = facts && facts.facts && facts.facts['us-gaap'] ? Object.keys(facts.facts['us-gaap']).filter(k => /^(EarningsPerShare|Revenue|Revenues|SalesRevenue|NetIncomeLoss|ProfitLoss)/.test(k)) : null;
    const E = h.earnings;
    out.results[tkr] = {
      ms: Date.now() - t0, secMs: tf, yahooMs: ty, factsErr: fe, yahooErr: ye, entity: facts && facts.entityName, tags,
      divByYear: y && Object.entries(y.divDates.reduce((m: any, d: string) => { const k = d.slice(0, 4); m[k] = (m[k] || 0) + 1; return m; }, {})).filter(([k]) => k >= '2015').map(([k, v]) => k + ':' + v).join(' '), divLast: y && y.divDates.slice(-6),
      splits: y && y.splits, divYears: h.divYears, divFrom: h.divFrom, divCapped: h.divCapped, firstYear: y && y.firstYear, divCount: y && y.divDates.length,
      earnErr: E.success ? null : E.error, annual: E.annual,
      quarters: E.success ? E.quarters.slice(0, 9).map((q: any) => [q.date, q.period, q.eps, q.epsGrowth == null ? null : +q.epsGrowth.toFixed(1), q.revGrowth == null ? null : +q.revGrowth.toFixed(1), q.margin == null ? null : +q.margin.toFixed(1), q.derived ? 'D' : '']) : null,
      years: h.years && h.years.map(v => [v.fy, v.end, v.eps]),
    };
  }));
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(out);
}
