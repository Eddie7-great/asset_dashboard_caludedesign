// 임시 확인용(병합하지 않는다) — Yahoo 배당 이력 받는 방식 비교
import type { ApiRequest, ApiResponse } from './_types';
export default async function handler(req: ApiRequest, res: ApiResponse) {
  const list = String((req.query && (req.query as any).t) || 'KO').toUpperCase().split(',').slice(0, 3);
  const now = Math.floor(Date.now() / 1000), y30 = now - 31 * 365 * 86400;
  const variants: Record<string, string> = {
    max1mo: 'interval=1mo&range=max&events=div%2Csplits',
    p30_1mo: `interval=1mo&period1=${y30}&period2=${now}&events=div%2Csplits`,
    max3mo: 'interval=3mo&range=max&events=div%2Csplits',
    max1d: 'interval=1d&range=max&events=div%2Csplits',
    p30_1d: `interval=1d&period1=${y30}&period2=${now}&events=div%2Csplits`,
    r30y1mo: 'interval=1mo&range=30y&events=div%2Csplits',
  };
  const out: any = {};
  await Promise.all(list.map(async tkr => {
    out[tkr] = {};
    await Promise.all(Object.entries(variants).map(async ([k, q]) => {
      const t0 = Date.now();
      try {
        const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${tkr.replace(/\./g, '-')}?${q}`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        const txt = await r.text(); const d = JSON.parse(txt); const x = d.chart.result[0];
        const dates = Object.values((x.events && x.events.dividends) || {}).map((e: any) => new Date(e.date * 1000).toISOString().slice(0, 10)).sort();
        const by: any = {}; for (const s of dates) { const yy = s.slice(0, 4); by[yy] = (by[yy] || 0) + 1; }
        const years = Object.keys(by).sort();
        const missing: string[] = []; for (let yy = Number(years[0]); yy <= 2026; yy++) if (!by[yy]) missing.push(String(yy));
        out[tkr][k] = { status: r.status, kb: Math.round(txt.length / 1024), ms: Date.now() - t0, bars: (x.timestamp || []).length, n: dates.length, first: dates[0], last: dates[dates.length - 1], missing: missing.join(' ').slice(0, 200), splits: Object.keys((x.events && x.events.splits) || {}).length };
      } catch (e: any) { out[tkr][k] = { err: String(e && e.message).slice(0, 80) }; }
    }));
  }));
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(out);
}
