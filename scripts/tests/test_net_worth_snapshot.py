#!/usr/bin/env python3
"""순자산 스냅샷 배치 — script.js 원본과 계산이 같은지 대조한다.

이 배치의 유일한 위험은 순자산 정의가 앱(JS)과 갈리는 것이다. 정의가 어긋나면
같은 그래프 위에 서로 다른 기준의 점이 섞여 순자산 변화 분석의 잔차가 통째로
왜곡된다. 그래서 여기서는 같은 입력을 Python 배치와 script.js의
`updateNetWorthSnapshot` 양쪽에 넣고 결과 항목이 완전히 같은지 비교한다.
"""
import json
import re
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, 'scripts'))

import net_worth_snapshot as batch  # noqa: E402

PASS, FAIL = [], []


def check(name, got, expected):
    if got == expected:
        PASS.append(name)
        print('  PASS  %s' % name)
    else:
        FAIL.append(name)
        print('  FAIL  %s\n        got=%r\n        expected=%r' % (name, got, expected))


# ── 픽스처 ──────────────────────────────────────────────────────
RATES = {'USD': 1400.0, 'JPY': 9.5, 'KRW': 1}
ASSETS = [
    {'owner': '본인', 'grp': '주식', 'tkr': 'SCHD', 'cur': 'USD', 'qty': 100, 'curP': 80, 'avgP': 60.5},
    {'owner': '본인', 'grp': '주식', 'tkr': '005930', 'cur': 'KRW', 'qty': 50, 'curP': 70000, 'avgP': 61000},
    # 가상화폐 원화 평단(1천만 이상) — 환율로 나눠 달러로 본 뒤 다시 곱한다(assetAvgNative)
    {'owner': '아내', 'grp': '가상화폐', 'tkr': 'BTC', 'cur': 'USD', 'qty': 0.5, 'curP': 90000, 'avgP': 98000000},
    # 금: curP가 이미 '단위당 원화'라 환율을 곱하면 안 된다 (이중 환산 방지)
    {'owner': '아내', 'grp': '금', 'tkr': 'GOLD', 'cur': 'KRW', 'unit': '돈', 'qty': 10, 'curP': 600000, 'avgP': 450000},
    {'owner': '자녀1', 'grp': '주식', 'tkr': '7203', 'cur': 'JPY', 'qty': 20, 'curP': 3000},
    {'owner': '아버지', 'grp': '현금', 'tkr': 'KRW', 'cur': 'KRW', 'qty': 1, 'curP': 5000000, 'avgP': 5000000},
    # owner 누락 → script.js filterByOwner 와 같이 '본인'으로 본다
    {'grp': '주식', 'tkr': 'AAPL', 'cur': 'USD', 'qty': 10, 'curP': 200},
]
BALANCE_SHEET = {
    'assets': [
        {'owner': '본인', 'category': '부동산', 'amount': 500000000},
        {'owner': '아내', 'category': '예·적금', 'amount': 30000000},
    ],
    'liabilities': [
        {'owner': '본인', 'category': '주택담보대출', 'amount': 200000000},
    ],
}
DATE = '2026-09-02'


# ── 1. JS 원본과 대조 ───────────────────────────────────────────
def extract_js_function(source, name):
    start = source.index('function %s(' % name)
    depth = 0
    for i in range(source.index('{', start), len(source)):
        if source[i] == '{':
            depth += 1
        elif source[i] == '}':
            depth -= 1
            if depth == 0:
                return source[start:i + 1]
    raise AssertionError('%s 함수의 끝을 찾지 못함' % name)


def read_js_source(name):
    """나눈 소스(scripts/tests/_source.mjs 의 SOURCE_PARTS)를 원래 한 파일처럼 이어 읽는다."""
    import re
    spec = open(os.path.join(HERE, '_source.mjs'), encoding='utf-8').read()
    m = re.search(r"'%s':\s*\[(.*?)\]" % re.escape(name), spec, re.S)
    parts = re.findall(r"'([^']+\.js)'", m.group(1)) if m else [name]
    return '\n'.join(open(os.path.join(ROOT, p), encoding='utf-8').read() for p in parts)


def asset_value_js():
    """종목 한 줄의 원화 금액 — 단일 출처(core/data.js)의 함수 묶음(2026-11-25 숫자 일관성 점검)."""
    import re
    data_js = open(os.path.join(ROOT, 'core', 'data.js'), encoding='utf-8').read()
    consts = [re.search(r'const %s = [^;]+;' % n, data_js).group(0) for n in ('CRYPTO_KRW_AVG_THRESHOLD', 'NW_HOLDINGS_KEEP')]
    return '\n'.join(consts + [extract_js_function(data_js, n)
                                for n in ('curRate', 'assetCryptoAvgKRW', 'assetAvgNative', 'assetValueKRW', 'assetCostKRW', 'assetGainKRW',
                                          # 넣은 돈(2026-12-10) — 배치 holding_row·holdings_flow_krw 와 대조한다
                                          'assetCostRate', 'assetHoldingRow', 'holdingRowsByKey', 'holdingRowRate',
                                          'holdingRowSplit', 'holdingRowFlow', 'holdingsFlowKRW')])


def js_entry(assets=None, rates=None, history=None, date=None):
    """script.js의 updateNetWorthSnapshot을 같은 입력으로 실행한 결과.

    history 를 주면 그 기록 뒤에 오늘 기록을 붙인다(앞 기록의 날짜는 오늘보다 이르게 바꿔 넣는다 — 앱은 실행한 날이 오늘이다).
    """
    script_js = read_js_source('script.js')
    cobalt_js = open(os.path.join(ROOT, 'cobalt.js'), encoding='utf-8').read()
    parts = [asset_value_js()] + [extract_js_function(cobalt_js, n) for n in ('cbStrip', 'cbCls')] + [extract_js_function(script_js, n)
             for n in ('filterByOwner', 'getFilteredAssets', '_cfLocalDateKey', 'updateNetWorthSnapshot')]
    harness = """
const RATES = %s;
const OWNERS = %s;
const pfolioData = %s;
const window = { _balanceSheet: %s, _netWorthHistory: %s };
%s
const today = _cfLocalDateKey(new Date());
window._netWorthHistory.forEach((h, k, all) => { h.date = '2000-01-0' + (k + 1); });
const entry = updateNetWorthSnapshot();
// 날짜는 실행 시점(오늘)이라 비교 대상이 아니다 — 배치와 같은 날짜로 맞춘 뒤 나머지를 비교한다.
entry.date = %s;
if (entry.flowFrom) entry.flowFrom = %s;
console.log(JSON.stringify(entry));
""" % (
        json.dumps(rates or RATES), json.dumps(batch.OWNERS, ensure_ascii=False),
        json.dumps(assets or ASSETS, ensure_ascii=False), json.dumps(BALANCE_SHEET, ensure_ascii=False),
        json.dumps(history or [], ensure_ascii=False),
        '\n'.join(parts), json.dumps(date or DATE), json.dumps((history or [{}])[-1].get('date')),
    )
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write(harness)
        path = f.name
    try:
        out = subprocess.run([os.environ.get('NODE_BIN', 'node'), path],
                             capture_output=True, text=True, check=True)
        return json.loads(out.stdout.strip())
    finally:
        os.unlink(path)


print('[JS 원본과 대조]')
py = batch.build_entry(ASSETS, BALANCE_SHEET, RATES, DATE)
try:
    js = js_entry()
except (FileNotFoundError, subprocess.CalledProcessError) as e:
    # CI 에는 node 가 반드시 있다. 거기서까지 조용히 넘어가면 이 파일의 존재 이유인
    # JS↔Python 대조가 사라진 채로 초록이 되어, 정의가 갈린 것을 아무도 모르게 된다
    # (test_benchmark_columns.py 가 같은 이유로 CI 하드페일로 바뀌었다).
    if os.environ.get('CI'):
        print('  FAIL  script.js 대조 불가 — CI 에서 node 실행이 실패했다 (%s)' % type(e).__name__)
        FAIL.append('script.js 대조 실행')
    else:
        print('  SKIP  node 실행 불가 (%s) — 파이썬 단위 검증만 수행' % type(e).__name__)
    js = None
if js is not None:
    check('전체 항목이 script.js updateNetWorthSnapshot 과 동일', py, js)

print('\n[넣은 돈 — 앞 기록과 종목 수량 견주기(2026-12-10)]')
# 예전 정의(이틀의 매입원가 차이)는 환율이 오르면 달러 원가만큼 '넣은 돈'이 되고, 팔면 판 이익만큼 '값이 내린 몫'이 됐다.
FLOW_PREV_RATES = {'USD': 1350.0, 'JPY': 9.5, 'KRW': 1}
FLOW_PREV = [
    {'owner': '본인', 'grp': '주식', 'tkr': 'SCHD', 'cur': 'USD', 'qty': 100, 'curP': 78, 'avgP': 60.5},
    {'owner': '본인', 'grp': '주식', 'tkr': '005930', 'cur': 'KRW', 'qty': 50, 'curP': 70000, 'avgP': 61000},
    {'owner': '본인', 'grp': '주식', 'tkr': 'NVDA', 'cur': 'USD', 'qty': 20, 'curP': 180, 'avgP': 100},
    {'owner': '아내', 'grp': '가상화폐', 'tkr': 'BTC', 'cur': 'USD', 'qty': 0.5, 'curP': 90000, 'avgP': 98000000},
    {'owner': '아버지', 'grp': '현금', 'tkr': 'KRW_1', 'cur': 'KRW', 'qty': 5000000, 'curP': 1, 'avgP': 1},
    {'owner': '자녀1', 'grp': '주식', 'tkr': '360750', 'cur': 'KRW', 'qty': 10, 'curP': 20000, 'avgP': 18000},
]
FLOW_CUR = [
    {'owner': '본인', 'grp': '주식', 'tkr': 'SCHD', 'cur': 'USD', 'qty': 100, 'curP': 80, 'avgP': 60.5},        # 환율만 오름 → 0
    {'owner': '본인', 'grp': '주식', 'tkr': '005930.KS', 'cur': 'KRW', 'qty': 60, 'curP': 72000,
     'avgP': (50 * 61000 + 10 * 72000) / 60},                                                                  # 10주 삼 → 720,000
    {'owner': '본인', 'grp': '현금', 'tkr': 'USD_1', 'cur': 'USD', 'qty': 3600, 'curP': 1, 'avgP': 1},          # NVDA 판 돈 → +5,040,000
    {'owner': '아내', 'grp': '가상화폐', 'tkr': 'BTC', 'cur': 'USD', 'qty': 0.6, 'curP': 95000, 'avgP': 100000000},  # 원화 평단 → +11,000,000
    {'owner': '아버지', 'grp': '현금', 'tkr': 'KRW_1', 'cur': 'KRW', 'qty': 4000000, 'curP': 1, 'avgP': 1},     # 1,000,000 뺌
    {'owner': '자녀1', 'grp': '주식', 'tkr': '360750', 'cur': 'KRW', 'qty': 20, 'curP': 10000, 'avgP': 9000},   # 2:1 분할 → 0
]
flow_prev = batch.build_entry(FLOW_PREV, BALANCE_SHEET, FLOW_PREV_RATES, '2026-09-01')
flow_cur = batch.build_entry(FLOW_CUR, BALANCE_SHEET, RATES, '2026-09-02', [flow_prev])
check('첫 기록은 견줄 앞 기록이 없어 넣은 돈을 남기지 않는다', 'flow' in flow_prev, False)
check('줄마다 수량이 바뀐 만큼만(NVDA 모두 팖 = 20주 × 앞 기록 값)', flow_cur['flowByOwner'],
      {'본인': 720000 - 20 * 180 * 1350 + 3600 * 1400, '아내': 11000000, '자녀1': 0, '아버지': -1000000})
check('전체 넣은 돈 = 소유주 합', flow_cur['flow'], sum(flow_cur['flowByOwner'].values()))
check('견준 기록 날짜', flow_cur['flowFrom'], '2026-09-01')
check('예전 정의(원가 차이)였다면 환율·판 이익이 섞였다', flow_cur['cost'] - flow_prev['cost'] != flow_cur['flow'], True)
try:
    js_flow = js_entry(FLOW_CUR, RATES, [flow_prev], '2026-09-02')
except (FileNotFoundError, subprocess.CalledProcessError) as e:
    if os.environ.get('CI'):
        print('  FAIL  넣은 돈 대조 불가 — CI 에서 node 실행이 실패했다 (%s)' % type(e).__name__)
        FAIL.append('넣은 돈 대조 실행')
    js_flow = None
if js_flow is not None:
    check('넣은 돈·종목 수량이 script.js updateNetWorthSnapshot 과 동일', flow_cur, js_flow)
_h = []
for _i in range(5):
    _h = batch.merge_history(_h, {'date': '2026-09-0%d' % (_i + 1), 'total': _i, 'holdings': [{'o': '본인'}]})
check('종목 수량은 마지막 3건에만 남는다', [('holdings' in h) for h in _h], [False, False, True, True, True])
check('지난 달 보관 줄도 원가 환율(x)을 남긴다', sorted({h.get('x') for h in batch.build_month_entry(
    FLOW_CUR, BALANCE_SHEET, [], RATES, '2026-09-02')['holdings']}), [1.0, 1400.0])


# ── 2. 규칙별 단위 검증 ─────────────────────────────────────────
print('\n[평가액 규칙]')
# 금 10돈 × 600,000원 = 6,000,000원 (환율 곱하지 않음)
check('금은 환율을 곱하지 않는다',
      batch.asset_value_krw({'grp': '금', 'cur': 'KRW', 'qty': 10, 'curP': 600000, 'avgP': 450000}, RATES), 6000000)
check('미국 주식은 USD 환율 적용',
      batch.asset_value_krw({'grp': '주식', 'cur': 'USD', 'qty': 100, 'curP': 80}, RATES), 100 * 80 * 1400)
check('일본 주식은 1엔당 환율 적용',
      batch.asset_value_krw({'grp': '주식', 'cur': 'JPY', 'qty': 20, 'curP': 3000}, RATES), 20 * 3000 * 9.5)
# 앱(`RATES[cur]||1`)과 같은 규칙이라 계산 자체는 바꾸지 않는다. 대신 기록 직전에 막는다.
check('모르는 통화는 1로 본다',
      batch.asset_value_krw({'grp': '주식', 'cur': 'EUR', 'qty': 2, 'curP': 10}, RATES), 20)

print('\n[소유주 분해]')
check('owner 누락은 본인으로', batch.owner_of({'grp': '주식'}), '본인')
# 본인: SCHD 11,200,000 + 삼성전자 3,500,000 + AAPL 2,800,000 = 17,500,000
check('본인 포트폴리오', py['portfolioByOwner']['본인'], 17500000)
# 매입원가(2026-12-06) — SCHD 100×60.5×1400 + 005930 50×61000 = 11,520,000 (AAPL 은 평단 없음 → 0)
check('본인 매입원가', py['costByOwner']['본인'], 11520000)
# 아내: BTC 0.5×98,000,000 + 금 10×450,000 = 53,500,000
check('아내 매입원가', py['costByOwner']['아내'], 53500000)
check('자녀1 매입원가(평단 없음 → 0)', py['costByOwner']['자녀1'], 0)
check('전체 매입원가 = 소유주 합', py['cost'], sum(py['costByOwner'].values()))
# 본인 순자산 = 17,500,000 + 부동산 500,000,000 − 대출 200,000,000
check('본인 순자산(기타자산·부채 반영)', py['netByOwner']['본인'], 317500000)
# 아내: BTC 0.5 × 90,000 × 1,400 = 63,000,000 + 금 6,000,000 = 69,000,000
check('아내 포트폴리오', py['portfolioByOwner']['아내'], 69000000)
check('아내 순자산(예적금 30,000,000 포함)', py['netByOwner']['아내'], 99000000)
check('소유주 목록은 4인 고정', sorted(py['netByOwner'].keys()), sorted(['본인', '아내', '자녀1', '아버지']))

print('\n[합계 · 스키마]')
check('schemaV 는 2', py['schemaV'], 2)
check('기타 자산 합계', py['nonInvestmentAssets'], 530000000)
check('부채 합계', py['liabilities'], 200000000)
check('total = 투자 + 기타 − 부채',
      py['total'], py['portfolio'] + py['nonInvestmentAssets'] - py['liabilities'])

print('\n[이력 병합]')
hist = [{'date': '2026-08-31', 'total': 1}, {'date': '2026-09-02', 'total': 2}]
merged = batch.merge_history(hist, {'date': '2026-09-02', 'total': 99})
check('같은 날짜는 교체', [h['total'] for h in merged], [1, 99])
check('날짜 오름차순 정렬',
      [h['date'] for h in batch.merge_history([{'date': '2026-09-05'}], {'date': '2026-09-01'})],
      ['2026-09-01', '2026-09-05'])
import datetime as _dt  # noqa: E402
_d0 = _dt.date(2025, 1, 1)
big = [{'date': (_d0 + _dt.timedelta(days=i)).isoformat()} for i in range(400)]
capped = batch.merge_history(big, {'date': '2026-09-02'})
check('365건 상한', len(capped), 365)
check('상한 초과 시 오래된 것부터 버린다', capped[-1]['date'], '2026-09-02')
check('날짜 없는 행은 버린다', batch.merge_history([{'total': 1}], {'date': 'x'}), [{'date': 'x'}])

print('\n[KV assets 형태]')
check('배열 형태', len(batch.normalize_assets([{'tkr': 'A'}, 'junk'])), 1)
check('{소유주: [...]} 형태에 owner 주입',
      batch.normalize_assets({'아내': [{'tkr': 'A'}]})[0]['owner'], '아내')
check('알 수 없는 형태는 빈 목록', batch.normalize_assets(None), [])

print('\n[환율 변환]')


class _FakeApi:
    @staticmethod
    def get_rates():
        return {'rates': {'usd_krw': 1400.0, 'jpy100_krw': 950.0}}


check('JPY는 100엔당 시세를 1엔당으로 환산', batch.fetch_rates(_FakeApi())['JPY'], 9.5)
check('KRW는 항상 1', batch.fetch_rates(_FakeApi())['KRW'], 1)

print('\n[환율 누락 차단]')
# A$1 을 ₩1 로 적은 스냅샷이 영구 이력에 남는 것이 가장 나쁘다 — 계산 규칙은 앱과 같이 두고
# 기록 직전에 막는다.
_RATES_OK = {'KRW': 1.0, 'USD': 1400.0, 'JPY': 9.5, 'AUD': 900.0}
_RATES_NO_AUD = {'KRW': 1.0, 'USD': 1400.0, 'JPY': 9.5}
_AUD_CASH = [{'grp': '현금', 'cur': 'AUD', 'qty': 10000, 'curP': 1}]
check('환율이 다 있으면 통과', batch.missing_rate_currencies(_AUD_CASH, _RATES_OK), [])
check('환율 없는 통화를 집어낸다', batch.missing_rate_currencies(_AUD_CASH, _RATES_NO_AUD), ['AUD'])
check('KRW는 환율 조회 대상이 아니다',
      batch.missing_rate_currencies([{'grp': '현금', 'cur': 'KRW', 'qty': 1, 'curP': 1}], _RATES_NO_AUD), [])
check('금은 curP가 이미 원화라 제외',
      batch.missing_rate_currencies([{'grp': '금', 'cur': 'AUD', 'qty': 1, 'curP': 1}], _RATES_NO_AUD), [])
check('엔화 예수금도 환율이 있으면 통과',
      batch.missing_rate_currencies([{'grp': '현금', 'cur': 'JPY', 'qty': 1, 'curP': 1}], _RATES_OK), [])

print('\n[예약 실행 기준일]')
# GitHub 예약 실행은 몇 시간씩 밀린다. 실측 10회(2026-09-06~15)에서 중앙값 약 4시간 56분,
# 최악 6시간 44분이었고, 그날 실행은 KST 23:24 로 자정 경계까지 36분밖에 남지 않았다.
# 실행 시각의 KST 날짜를 그대로 쓰면 경계를 넘기는 순간 하루가 통째로 빈다.
import datetime as _dt  # noqa: E402

_UTC = _dt.timezone.utc


def _anchored(iso):
    now = _dt.datetime.fromisoformat(iso).replace(tzinfo=_UTC)
    return batch.scheduled_kst_date('07:40', now)[0]


check('정시 실행(UTC 07:40)은 그날 KST 날짜', _anchored('2026-09-14T07:40:00'), '2026-09-14')
check('5시간 지연도 같은 날', _anchored('2026-09-14T12:52:00'), '2026-09-14')
check('실측 최악 6h44m 지연도 같은 날', _anchored('2026-09-14T14:24:00'), '2026-09-14')
# 여기가 핵심 — 앵커가 없으면 KST 09-15 로 찍혀 09-14 가 영영 빈다.
check('KST 자정을 넘겨도 예정일로 기록', _anchored('2026-09-14T16:30:00'), '2026-09-14')
check('19시간 지연(다음날 새벽)도 예정일로 기록', _anchored('2026-09-15T03:00:00'), '2026-09-14')
check('다음 예정 시각 직전까지는 이전 예정일', _anchored('2026-09-15T07:39:00'), '2026-09-14')
check('다음 예정 시각이 되면 넘어간다', _anchored('2026-09-15T07:40:00'), '2026-09-15')
check('지연 시간도 함께 돌려준다',
      batch.scheduled_kst_date('07:40', _dt.datetime(2026, 9, 14, 14, 24, tzinfo=_UTC))[1],
      _dt.timedelta(hours=6, minutes=44))


# ── 4. 월간 결산 보관(reportArchive) — 앱 reportBuildEntry 와 대조 ─────────────
print('\n[월간 결산 요약]')
REPORT_ASSETS = ASSETS + [
    # 가상화폐 원화 평단(1천만 이상) → 달러로 바꿔 원가 계산 (cobalt.js cbAvgNative)
    {'owner': '본인', 'grp': '가상화폐', 'tkr': 'ETH', 'cur': 'USD', 'qty': 2, 'curP': 3000, 'avgP': 12000000, 'broker': '업비트', 'acc': '일반', 'name': '이더리움'},
    {'owner': '아내', 'grp': '주식', 'tkr': '000660', 'cur': 'KRW', 'qty': 3, 'curP': 200000, 'avgP': 0, 'costUnknown': True},
    {'owner': '본인', 'grp': '주식', 'tkr': 'ZERO', 'cur': 'KRW', 'qty': 0, 'curP': 1, 'avgP': 1},
    {'owner': '본인', 'grp': '주식', 'tkr': 'HALF', 'cur': 'USD', 'qty': 3, 'curP': 10.5, 'avgP': 7.25},
    # 실제 투자 국가(2026-12-08): 원화 S&P500 → 미국, 섞인 ETF → 비율대로, 자료 없는 원화 미국 ETF → 이름, 미국 상장 일본 ETF → 일본
    {'owner': '본인', 'grp': '주식', 'tkr': '360750.KS', 'cur': 'KRW', 'qty': 7, 'curP': 22400, 'name': 'TIGER 미국S&P500'},
    {'owner': '아내', 'grp': '주식', 'tkr': '442580', 'cur': 'KRW', 'qty': 11, 'curP': 31500, 'name': 'PLUS 글로벌HBM반도체'},
    {'owner': '본인', 'grp': '주식', 'tkr': '133690', 'cur': 'KRW', 'qty': 3, 'curP': 141000, 'name': 'TIGER 미국나스닥100'},
    {'owner': '아내', 'grp': '주식', 'tkr': 'EWJ', 'cur': 'USD', 'qty': 5, 'curP': 70.3, 'name': 'iShares MSCI Japan ETF'},
    # 원화 평단 표식(2026-12-10) — 1,000만 원 아래라도 원화(표식이 없으면 달러로 읽어 1,400배가 된다)
    {'owner': '본인', 'grp': '가상화폐', 'tkr': 'SOL', 'cur': 'USD', 'qty': 3, 'curP': 150, 'avgP': 180000, 'avgKRW': True,
     'broker': '업비트', 'acc': '일반', 'name': '솔라나'},
]
REPORT_ETF_DOC = {'etfs': {
    '360750': {'asOf': '2026-12-03', 'holdings': [{'t': 'AAPL', 'n': 'APPLE', 'w': 61.7}, {'t': 'BRK.B', 'n': 'BERKSHIRE', 'w': 38.65}]},
    '442580': {'asOf': '2026-12-02', 'holdings': [{'t': '000660', 'n': 'SK하이닉스', 'w': 27.55}, {'t': 'MU', 'n': 'MICRON', 'w': 23.4},
                                                  {'t': '285A', 'n': 'KIOXIA', 'w': 2.11}, {'t': 'KRW', 'n': '원화현금', 'w': 3.3},
                                                  {'t': '0167A0', 'n': 'SOL 미국AI', 'w': 1.7}]},
}}
for row in REPORT_ASSETS:
    row.setdefault('avgP', row.get('curP', 0) * 0.8)
REPORT_GOALS = [
    {'name': '은퇴', 'targetAmount': 1e9, 'linkClass': 'investment'},
    {'name': '순자산', 'targetAmount': 2e9, 'linkClass': 'net'},
    {'name': '미국', 'targetAmount': 5e7, 'linkClass': 'us'},
    {'name': '직접', 'targetAmount': 1e7, 'linkClass': 'manual', 'currentAmount': 3500000},
]


def js_month_entry():
    cobalt_js = open(os.path.join(ROOT, 'cobalt.js'), encoding='utf-8').read()
    pages_js = open(os.path.join(ROOT, 'workspace-pages.js'), encoding='utf-8').read()
    etf_js = open(os.path.join(ROOT, 'etf-explorer.js'), encoding='utf-8').read()
    consts = re.findall(r'^const CB_CTY_(?:US|JP) = [^\n]*$', cobalt_js, re.M)
    parts = [asset_value_js()] + consts + [extract_js_function(cobalt_js, n) for n in (
        'cbCls', 'cbRate', 'cbAvgNative', 'cbValKRW', 'cbCostKRW', 'cbStrip', 'cbNameCountry', 'cbTickerCountry', 'cbCountrySplitDoc')]
    parts.append(extract_js_function(etf_js, 'etfStockRows'))
    finance_js = open(os.path.join(ROOT, 'finance.js'), encoding='utf-8').read()
    parts.append(extract_js_function(finance_js, 'finGoalAllocate'))
    parts.append(extract_js_function(pages_js, 'reportBuildEntry'))
    harness = """
const RATES = %s;
%s
console.log(JSON.stringify(reportBuildEntry(%s, %s, %s, %s, %s)));
""" % (json.dumps(RATES), '\n'.join(parts), json.dumps(REPORT_ASSETS, ensure_ascii=False),
       json.dumps(BALANCE_SHEET, ensure_ascii=False), json.dumps(REPORT_GOALS, ensure_ascii=False), json.dumps(DATE),
       json.dumps(REPORT_ETF_DOC, ensure_ascii=False))
    with tempfile.NamedTemporaryFile('w', suffix='.js', delete=False, encoding='utf-8') as f:
        f.write(harness)
        path = f.name
    try:
        out = subprocess.run([os.environ.get('NODE_BIN', 'node'), path], capture_output=True, text=True, check=True)
        return json.loads(out.stdout.strip())
    finally:
        os.unlink(path)


def _norm(entry):
    """JS 는 정수 실수를 2.0 이 아니라 2 로 적는다 — 수량만 숫자 비교로 맞춘다."""
    e = json.loads(json.dumps(entry))
    for h in e.get('holdings', []):
        h['q'] = float(h['q'])
    return e


py_month = batch.build_month_entry(REPORT_ASSETS, BALANCE_SHEET, REPORT_GOALS, RATES, DATE, REPORT_ETF_DOC)
try:
    js_month = js_month_entry()
except (FileNotFoundError, subprocess.CalledProcessError) as e:
    if os.environ.get('CI'):
        print('  FAIL  workspace-pages.js 대조 불가 — CI 에서 node 실행이 실패했다 (%s)' % type(e).__name__)
        FAIL.append('reportBuildEntry 대조 실행')
    else:
        print('  SKIP  node 실행 불가 (%s)' % type(e).__name__)
    js_month = None
if js_month is not None:
    check('월간 요약이 workspace-pages.js reportBuildEntry 와 동일', _norm(py_month), _norm(js_month))
check('수량 0 종목은 빼고, 평가액 큰 순', [h['t'] for h in py_month['holdings']][:2], ['BTC', 'SCHD'])
check('원화 평단 표식이 있으면 1,000만 원 아래도 원화(원가 54만 원, 원가 환율 1)',
      [(h['c'], h['x']) for h in py_month['holdings'] if h['t'] == 'SOL'], [(540000, 1.0)])
check('현금·취득가 미상은 손익에서 뺀다',
      sorted(h['t'] for h in py_month['holdings'] if h['u']), ['000660'])
check('목표: 직접 입력은 그 값', py_month['goals'][3]['now'], 3500000)
check('목표: 자산군(미국) 목표가 먼저 가져간 만큼 투자자산 목표 몫에서 빠진다(같은 돈 두 번 세지 않음)',
      abs(py_month['goals'][0]['now'] + py_month['goals'][2]['now'] - min(py_month['total'], 1e9 + 5e7)) <= 1, True)
_nest = batch.allocate_goals(
    [{'targetAmount': 100, 'linkClass': 'investment', 'targetDate': '2027-01-01'}, {'targetAmount': 30, 'linkClass': 'cash'},
     {'targetAmount': 50, 'linkClass': 'net'}],
    lambda g: {'investment': ('investment', 110), 'cash': ('cash', 40, ('investment', 110)), 'net': ('net', 60)}[g['linkClass']])
check('목표 나누기: 현금 목표 먼저(30), 투자자산 목표는 나머지(80), 순자산은 따로(50)', _nest, [80.0, 30.0, 50.0])
check('결산 자산군은 실제 투자 국가 기준 표시', py_month.get('clsBasis'), 'country')
_sp = batch.country_split({'grp': '주식', 'cur': 'KRW', 'tkr': '360750.KS', 'name': 'TIGER 미국S&P500'}, REPORT_ETF_DOC)
check('원화 S&P500 ETF 는 전부 미국(비중 합 100 초과는 합으로 나눔)', round(_sp.get('us', 0), 9), 1.0)
_hbm = batch.country_split({'grp': '주식', 'cur': 'KRW', 'tkr': '442580', 'name': 'PLUS 글로벌HBM반도체'}, REPORT_ETF_DOC)
check('섞인 ETF 는 비율대로·현금 몫은 상장된 곳', sorted(_hbm), ['jp', 'kr', 'us'])
check('국내 코드로 담은 미국 ETF 는 이름으로 미국', round(_hbm['us'], 6), round(0.234 + 0.017, 6))
check('자료 없으면 이름 → 상장된 곳', [batch.country_split({'grp': '주식', 'cur': 'KRW', 'tkr': '133690', 'name': 'TIGER 미국나스닥100'}, None),
                                    batch.country_split({'grp': '주식', 'cur': 'KRW', 'tkr': '069500', 'name': 'KODEX 200'}, None)], [{'us': 1}, {'kr': 1}])
check('저장소 ETF 구성 파일을 읽는다', isinstance((batch.load_etf_doc() or {}).get('etfs'), dict), True)
check('JS Math.round 와 같은 반올림(.5 올림)', batch._round(2.5), 3)

print('\n[월간 결산 보관 병합]')
e1 = dict(py_month, ym='2026-09', date='2026-09-15')
e2 = dict(py_month, ym='2026-09', date='2026-09-30', total=1)
merged = batch.merge_archive(batch.merge_archive({}, e1), e2)
check('같은 달은 덮어쓴다(달의 마지막 실행분이 남는다)', (list(merged), merged['2026-09']['date']), (['2026-09'], '2026-09-30'))
check('형식이 틀린 키는 버린다', list(batch.merge_archive({'bad': {}, '2026-9': {}, '2026-08': 'x'}, e1)), ['2026-09'])
big = {}
for i in range(250):
    y, m = 2005 + i // 12, i % 12 + 1
    big = batch.merge_archive(big, dict(py_month, ym='%04d-%02d' % (y, m), date='%04d-%02d-01' % (y, m)))
keys = sorted(big)
check('최대 240개월', len(keys), batch.MAX_ARCHIVE_MONTHS)
check('종목 내역은 최근 36개월만', sum(1 for k in keys if 'holdings' in big[k]), batch.ARCHIVE_DETAIL_MONTHS)
check('오래된 달도 총액은 남는다', 'total' in big[keys[0]] and 'holdings' not in big[keys[0]], True)
check('보관 크기가 KV 1MB 한도 안(종목 9개 × 240개월)', len(json.dumps(big, ensure_ascii=False).encode('utf-8')) < 1_000_000, True)


print('\n[run_once — 한 번의 저장에 일별 기록과 월간 요약을 함께, 다른 필드는 보존]')


class _RunApi:
    @staticmethod
    def get_rates():
        return {'rates': {'usd_krw': 1400.0, 'jpy100_krw': 950.0}}


_store = {
    'assets': [{'owner': '본인', 'grp': '주식', 'tkr': 'AAPL', 'cur': 'USD', 'qty': 2, 'curP': 100, 'avgP': 80}],
    'ext_data': {'goalData': [{'name': '은퇴', 'targetAmount': 1e8}], 'cfData': [{'keep': 1}], 'giftActual': {'records': [1]},
                 'netWorthHistory': [], 'reportArchive': {'2026-08': {'ym': '2026-08', 'date': '2026-08-31', 'total': 5}}},
}
_writes = []
_orig = (batch.kv_read, batch.kv_write_cas, batch.fetch_gold_per_gram, batch.refresh_prices)
batch.kv_read = lambda key: (json.loads(json.dumps(_store[key])), 7)
batch.kv_write_cas = lambda key, value, rev: (_writes.append((key, value, rev)) or True)
batch.fetch_gold_per_gram = lambda api: None
batch.refresh_prices = lambda api, assets, rates, gold: []
try:
    batch.run_once(_RunApi(), '2026-09-30')
    batch.run_once(_RunApi(), '2026-09-30', dry_run=True)
finally:
    batch.kv_read, batch.kv_write_cas, batch.fetch_gold_per_gram, batch.refresh_prices = _orig
check('쓰기는 ext_data 한 번(드라이런은 쓰지 않음)', [(k, r) for k, _, r in _writes], [('ext_data', 7)])
_ext = _writes[0][1]
check('다른 필드는 그대로', (_ext['cfData'], _ext['giftActual']), ([{'keep': 1}], {'records': [1]}))
check('지난 보관은 남기고 이번 달을 더한다', sorted(_ext['reportArchive']), ['2026-08', '2026-09'])
check('이번 달 요약 값', (_ext['reportArchive']['2026-09']['total'], _ext['reportArchive']['2026-09']['goals'][0]['now']), (280000, 280000))
check('일별 기록도 같은 저장에', [h['date'] for h in _ext['netWorthHistory']], ['2026-09-30'])

print('\n%d개 항목 · 실패 %d건' % (len(PASS) + len(FAIL), len(FAIL)))
sys.exit(1 if FAIL else 0)
