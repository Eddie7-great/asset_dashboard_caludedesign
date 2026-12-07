#!/usr/bin/env node
// 국내 대형주 300 목록 배치(scripts/screener_kr_build.mjs, 2026-12-06 사용자 결정) — 순위 거르기·일봉 읽기·장중 봉 버림,
// 미국 목록과 같은 판정 함수를 원화·KOSPI 로 쓰는지, 화면(호가 단위·미국|국내 전환)의 약속을 확인한다. 네트워크는 쓰지 않는다.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { rankRows, topUniverse, fchartBars, KR_TOP, KR_PREF_RE, KR_SPAC_RE } from '../screener_kr_build.mjs'
import { loadRules, trendOf } from '../screener_build.mjs'

const read = (rel) => fs.readFileSync(new URL('../../' + rel, import.meta.url), 'utf8')

// ── 순위: 보통주만, 우선주·스팩·ETF 빼고, 시가총액(억 원) 큰 순 ──
const st = (code, name, mv, type = 'stock') => ({ stockEndType: type, itemCode: code, stockName: name, marketValue: mv })
const rows = rankRows({ stocks: [
  st('005930', '삼성전자', '11,160,546'), st('005935', '삼성전자우', '1,200,000'), st('069500', 'KODEX 200', '900,000', 'etf'),
  st('123450', '하나스팩30호', '500'), st('000660', 'SK하이닉스', '9,000,000'), st('00104K', 'CJ4우(전환)', '100'), st('012345', '', '10'),
] }, 'KOSPI')
assert.deepEqual(rows.map(r => r.t), ['005930', '000660'], '우선주·스팩·ETF·이름 없는 줄은 뺀다')
assert.equal(rows[0].mcap, 11160546, '시가총액은 쉼표를 지운 억 원')
assert.equal(rows[0].mkt, 'KOSPI')
assert.ok(KR_PREF_RE.test('현대차2우B') && KR_PREF_RE.test('LG전자우') && !KR_PREF_RE.test('우리금융지주'), '우선주는 이름 끝으로만 가린다(우리금융지주는 보통주)')
assert.ok(KR_SPAC_RE.test('미래에셋비전스팩3호'))
const uni = topUniverse([...rows, { t: '000660', name: 'SK하이닉스', mkt: 'KOSPI', mcap: 9000000 }, { t: '247540', name: '에코프로비엠', mkt: 'KOSDAQ', mcap: 9500000 }], 2)
assert.deepEqual(uni.map(r => r.t), ['005930', '247540'], '코스피·코스닥을 합쳐 시가총액 순, 같은 종목은 한 번, n개까지')
assert.equal(KR_TOP, 300)

// ── 일봉: 'YYYYMMDD|시|고|저|종|거래량', 오늘 장 마감 전 봉은 버린다 ──
const xml = `<chartdata><item data="20261203|195500|202000|194500|200000|14065306" />
<item data="20261204|207500|210500|188400|190900|26062392" />
<item data="20261205|0|0|0|0|0" /></chartdata>`
// 한국 2026-12-04 14:00(장중) → 그날 봉 버림
const during = Date.UTC(2026, 11, 4, 5, 0)
assert.deepEqual(fchartBars(xml, during).map(b => b.c), [200000], '장중이면 오늘 봉을 버린다')
// 한국 2026-12-04 16:40(마감 뒤) → 씀, 값이 0인 봉은 버림
const after = Date.UTC(2026, 11, 4, 7, 40)
const fb = fchartBars(xml, after)
assert.deepEqual(fb.map(b => b.c), [200000, 190900])
assert.equal(fb[1].t, Date.UTC(2026, 11, 4) / 1000, '시각은 그날 UTC 0시(지수와 같은 날로 맞춘다)')
assert.deepEqual([fb[1].o, fb[1].h, fb[1].l, fb[1].v], [207500, 210500, 188400, 26062392])

// ── 판정: 미국과 같은 함수, 원화·KOSPI ──
const R = loadRules()
const day = 86400
const up = Array.from({ length: 500 }, (_, i) => { const c = 50000 * Math.pow(1.002, i) * (1 + 0.03 * Math.sin(i / 9)); return { t: 1.6e9 + i * day, o: c, h: c * 1.01, l: c * 0.99, c, v: 1e6 } })
const bench = up.map(b => ({ t: b.t, c: 2500 + (b.t - 1.6e9) / day }))
const tk = trendOf(R, up, bench, 90, null, 'KRW')
assert.equal(tk.A.bk, 'kospi', '원화 종목은 KOSPI 와 견준다')
assert.ok(tk.A.mkt, 'KOSPI 의 단계를 시장 흐름으로')
const lights = R.trdLights(tk.A, up.at(-1).c, null)
assert.match(lights.find(l => l.key === 'mkt').text, /^KOSPI /, '시장 흐름 글자는 KOSPI')
assert.equal(lights.find(l => l.key === 'earn').text, '국내 실적 자료 없음 · 아직 공시를 받지 못함', '국내 실적을 아직 못 받은 종목은 없다고 밝힌다')
assert.match(lights.find(l => l.key === 'rs').tip, /코스피·코스닥 시가총액 상위 300종목/, '상대강도 순위의 범위는 국내 300')
assert.ok(!/S&P/.test(R.trdVerdict(tk.A, up.at(-1).c, R.mnvRisk(tk.A.vcp, up.at(-1).c, 0, null), null).why), '국내 판단 글에 S&P 500 이 나오지 않는다')
assert.equal(trendOf(R, up, bench, 90, null).A.bk, 'spy', '미국은 그대로 S&P 500')

// ── 호가 단위(한국거래소, 코스피·코스닥 같음) ──
const cases = [[1999, 1], [2000, 5], [4999, 5], [5000, 10], [19990, 10], [20000, 50], [49950, 50], [50000, 100], [199900, 100], [200000, 500], [499500, 500], [500000, 1000]]
for (const [p, k] of cases) assert.equal(R.mnvKrTick(p), k, `${p}원의 호가 단위 ${k}`)
assert.equal(R.mnvTickRound(271945, 'KRW', 'up'), 272000, '살 자리는 그 값 이상 첫 호가')
assert.equal(R.mnvTickRound(260502, 'KRW', 'down'), 260500, '손절은 그 값 이하 호가')
assert.equal(R.mnvTickRound(272000, 'KRW', 'up'), 272000, '이미 호가면 그대로')
assert.equal(R.mnvTickRound(123.456, 'USD', 'up'), 123.456, '달러는 맞추지 않는다')
assert.equal(R.mnvPx(271945, 'KRW', 'up'), '₩272,000')

// ── 화면: 미국 | 국내 전환·국내 목록 주소·국내 표 칸 ──
const mnv = read('pages/minervini.js')
assert.match(mnv, /function scrMktPick\(m\)/, '미국 | 국내 고르기')
assert.match(mnv, /SCR_KR_URLS = SCR_URLS\.map\(u=>u\.replace\('screener\.json','screener-kr\.json'\)\)/, '국내 목록도 GitHub raw 먼저, 배포 사본 다음')
assert.match(mnv, /\[\['t','종목','text'\],\['sector','업종','text'\]/, '국내 표는 종목(이름+코드)·업종 칸')
assert.match(mnv, /const SCR_CAPS_KR = /, '국내 시가총액 범위는 억 원 단위로 따로')
assert.ok(mnv.includes('function trdRate(M, kr){ const v = M && (kr ? M.kr10 : M.t10)'), '국내 종목의 가치투자는 한국 국고채 10년과 비교한다')
assert.ok(mnv.includes("if (F && F.fin) return {light:'n'"), '금융회사(은행·보험·증권)는 판정하지 않는다')
// 배치 파일·워크플로
const wf = read('.github/workflows/screener-kr.yml')
assert.match(wf, /cron: '40 7 \* \* 1-5'/, '평일 한국 16:40(장 마감 뒤)')
assert.match(wf, /node scripts\/screener_kr_build\.mjs/)
for (const line of wf.split('\n')) if (/^\s*run: /.test(line)) assert.ok(!/run: .*: /.test(line), `워크플로 run 값에 ': ' 금지 — ${line.trim()}`)
assert.ok(JSON.parse(read('vercel.json')).ignoreCommand.includes(':(exclude)data/screener-kr.json'), '목록만 바뀐 커밋은 배포하지 않는다')
if (fs.existsSync(new URL('../../data/screener-kr.json', import.meta.url))) {
  const doc = JSON.parse(read('data/screener-kr.json'))
  assert.equal(doc.cur, 'KRW'); assert.equal(doc.bench, 'kospi')
  assert.ok(doc.rows.length >= KR_TOP * 0.8, '목록은 상위 300의 80% 이상')
  for (const r of doc.rows.slice(0, 20)) assert.ok(/^[0-9][0-9A-Z]{5}$/.test(r.t) && r.name && r.trend && ['buy', 'wait', 'hold', 'sell'].includes(r.trend.v), `줄 모양 ${r.t}`)
}
// 화면 함수 그대로 vm 에 실어도 국내 렌더 함수가 정의된다
const ctx = vm.createContext({}); vm.runInContext(mnv, ctx)
assert.equal(typeof ctx.trdIsKr, 'function'); assert.equal(ctx.trdIsKr('005930'), true); assert.equal(ctx.trdIsKr('AAPL'), false); assert.equal(ctx.trdIsKr('0126Z0'), true)
console.log('test_screener_kr: ok')
// 업종 묶음 — 네이버 업종 79개(2026-12 기준)가 모두 묶음에 들어가고, 한 업종은 한 묶음에만
import { KR_SECTOR_GROUPS, krSectorGroup } from '../screener_kr_build.mjs'
const NAVER_79 = '가정용기기와용품|비철금속|다각화된통신서비스|소프트웨어|담배|음료|레저용장비와제품|상업서비스와공급품|해운사|무역회사와판매업체|운송인프라|식품|전문소매|은행|무선통신서비스|도로와철도운송|부동산|가구|건축제품|섬유,의류,신발,호화품|가정용품|손해보험|복합유틸리티|출판|식품과기본식료품소매|교육서비스|종이와목재|포장재|제약|카드|건설|가스유틸리티|컴퓨터와주변기기|건축자재|광고|기타금융|백화점과일반상점|자동차|철강|석유와가스|화장품|사무용전자제품|게임엔터테인먼트|IT서비스|자동차부품|다각화된소비자서비스|기타|항공화물운송과물류|생명보험|호텔,레스토랑,레저|방송과엔터테인먼트|문구류|판매업체|복합기업|증권|양방향미디어와서비스|생명과학도구및서비스|건강관리업체및서비스|디스플레이장비및부품|화학|전기유틸리티|통신장비|창업투자|건강관리장비와용품|전기제품|핸드셋|생물공학|우주항공과국방|에너지장비및서비스|디스플레이패널|반도체와반도체장비|조선|건강관리기술|인터넷과카탈로그소매|전자제품|전자장비와기기|전기장비|기계|항공사'.split('|')
assert.equal(NAVER_79.length, 79)
const mapped = Object.values(KR_SECTOR_GROUPS).flat()
assert.equal(new Set(mapped).size, mapped.length, '한 업종은 한 묶음에만')
for (const n of NAVER_79) if (n !== '상업서비스와공급품' && n !== '기타') assert.ok(mapped.includes(n), `${n} 이 묶음에 있다`)
assert.equal(krSectorGroup('상업서비스와공급품'), '기타'); assert.equal(krSectorGroup('반도체와반도체장비'), '반도체'); assert.equal(krSectorGroup(null), null)
assert.ok(Object.keys(KR_SECTOR_GROUPS).length <= 16, '묶음은 16개 이하')
console.log('test_screener_kr groups: ok')
