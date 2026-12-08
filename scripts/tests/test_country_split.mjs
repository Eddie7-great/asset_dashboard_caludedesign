// 비중의 '실제 투자 국가'(2026-12-08 Eddie 결정): ETF 는 담은 회사의 나라로 나누고, 국기·세금은 상장된 곳(cbCls) 그대로.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const cobalt = readSource('cobalt.js');
const block = cobalt.match(/function cbStrip[\s\S]*?\n\}\n/)[0]
  + cobalt.match(/function cbCls\(i\)\{[\s\S]*?\n\}\n/)[0]
  + cobalt.match(/\/\/ ── 실제 투자 국가[\s\S]*?const CB_CTY_TIP = [^\n]*\n/)[0];

const doc = { etfs: {
  '360750': { asOf: '2026-12-03', holdings: [{ t: 'AAPL', w: 60 }, { t: 'BRK.B', w: 45 }] },             // 합 105 → 합으로 나눔
  '442580': { asOf: '2026-12-02', holdings: [{ t: '000660', w: 50 }, { t: 'MU', w: 30 }, { t: '285A', w: 10 }] }, // 나머지 10 → 이름 없음 → 상장(한국)
  '490590': { asOf: '2026-12-03', holdings: [{ t: 'NVDA', w: 80 }, { t: '485690', n: 'RISE 미국AI밸류체인TOP3Plus', w: 10 }] }, // 나머지 10 → 이름(미국)
} };
const etfCodes = new Set(['360750', '442580', '490590', '133690', '069500']);
const ctx = vm.createContext({
  cbEtfDoc: () => doc,
  cbIsEtf: (i) => i.grp === '주식' && etfCodes.has(i.tkr),
  etfStockRows: (e) => (e && e.holdings) || [],
  assetValueKRW: (i) => i.v,
  shortWon: (v) => String(Math.round(v)),
});
vm.runInContext(block + ';this.api={cbCountrySplit,cbCountryRows,cbCountryMain,cbCountryNote,cbCls};', ctx);
const { cbCountrySplit, cbCountryRows, cbCountryMain, cbCountryNote, cbCls } = ctx.api;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);
const S = (o) => ({ grp: '주식', cur: 'KRW', ...o });

// 원화 S&P500 ETF → 전부 미국(비중 합 105% 는 105 로 나눠 몫 1)
const sp = cbCountrySplit(S({ tkr: '360750', name: 'TIGER 미국S&P500' }));
assert.equal(sp.how, 'holdings'); near(sp.parts.us, 1); assert.equal(sp.asOf, '2026-12-03');
// 섞인 ETF → 담은 비율대로, 못 정한 몫은 이름 → 없으면 상장된 곳
const hbm = cbCountrySplit(S({ tkr: '442580', name: 'PLUS 글로벌HBM반도체' }));
near(hbm.parts.kr, 0.6); near(hbm.parts.us, 0.3); near(hbm.parts.jp, 0.1);
// 국내 코드로 담은 국내 상장 미국 ETF 와 나머지 몫은 이름으로 미국
near(cbCountrySplit(S({ tkr: '490590', name: 'RISE 미국AI밸류체인데일리고정커버드콜' })).parts.us, 1);
// 구성 자료 없는 ETF → 이름, 이름도 없으면 상장된 곳
assert.deepEqual({ ...cbCountrySplit(S({ tkr: '133690', name: 'TIGER 미국나스닥100' })) }.how, 'name');
assert.equal(cbCountryMain(S({ tkr: '133690', name: 'TIGER 미국나스닥100' })), 'us');
assert.equal(cbCountrySplit(S({ tkr: '069500', name: 'KODEX 200' })).how, 'listing');
// 개별 종목·코인·현금은 cbCls 그대로, 국기·세금 쪽 cbCls 는 바뀌지 않는다
assert.equal(cbCountryMain(S({ tkr: '005930', name: '삼성전자' })), 'kr');
assert.equal(cbCountryMain({ grp: '가상화폐', tkr: 'BTC', cur: 'USD' }), 'crypto');
assert.equal(cbCls(S({ tkr: '360750', name: 'TIGER 미국S&P500' })), 'kr');

// 몫 줄: 금액·손익을 몫만큼 나누고, 합치면 원래 금액
const rows = cbCountryRows([{ i: S({ tkr: '442580', name: 'PLUS 글로벌HBM반도체' }), val: 1000, cost: 500, gain: 500 }]);
assert.equal(rows.length, 3);
near(rows.reduce((s, r) => s + r.val, 0), 1000); near(rows.reduce((s, r) => s + r.gain, 0), 500);
near(rows.find((r) => r.cls === 'us').val, 300);

// 요약 줄: 상장된 곳과 달라진 금액만 센다(S&P 1000 전부 + HBM 의 미국·일본 400)
const note = cbCountryNote([S({ tkr: '360750', name: 'TIGER 미국S&P500', v: 1000 }), S({ tkr: '442580', name: 'PLUS 글로벌HBM반도체', v: 1000 }), S({ tkr: '005930', v: 999 })]);
assert.match(note, /ETF 2개/); assert.match(note, />1400</); assert.match(note, /구성 12\/02 기준/);
assert.equal(cbCountryNote([S({ tkr: '005930', v: 5 })]), '');

// 쓰는 곳: 비중 표시는 나라별 몫, 세금 종류는 상장된 곳
const fin = readSource('finance.js');
assert.match(fin, /function finTargetAnalysis[\s\S]{0,80}finClsRows\(ownerF\)/, '리밸런싱 현재 비중은 실제 투자 국가');
assert.match(fin, /function finSellKind\(i\)\{\n[^\n]*cbCls\(i\)/, '세금 종류는 상장된 곳 그대로');
assert.match(readSource('core/stock-search.js'), /cbCountrySplit\(i\)\.parts/, "'어디에 담겨 있나'는 실제 투자 국가");
assert.match(readSource('core/holdings.js'), /cbCountryMain\(x\)/, '보유 표 비중 막대 색도 같은 기준');
const pages = readSource('workspace-pages.js');
assert.match(pages, /function reportBuildEntry\(items, balanceSheet, goals, dateStr, etfDoc\)/, '결산도 실제 투자 국가(배치 country_split 과 대조는 test_net_worth_snapshot.py)');
assert.match(pages, /clsBasis:'country'/); assert.match(pages, /주식은 \$\{entry\.clsBasis==='country'\?'실제 투자 국가':'상장된 곳'\} 기준/, '지난 기록은 캡션으로 기준을 밝힌다');
assert.match(readSource('pages/family.js'), /cbCountryRows\(rows\.filter/, '구성원별 자산군 구성도 같은 기준');
assert.match(readSource('pages/performance.js'), /function cbPerfAttribution\(rows\)\{[\s\S]{0,160}cbCountryRows\(rows\)/, '손익 기여도 같은 기준');
console.log('PASS: 실제 투자 국가로 비중 나누기');
