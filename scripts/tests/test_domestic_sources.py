#!/usr/bin/env python3
"""국내 ETF 공통·운용사 공식 구성종목 파서 단위 테스트."""

import json
import os
import sys
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import collect_etf_holdings as collector  # noqa: E402
from collect_etf_holdings import (  # noqa: E402
    fetch_sol,
    fetch_tiger,
    fetch_zeroin,
    kr_isin_from_short_code,
    parse_sol_pdf_json,
    parse_etfro_json,
    parse_tiger_pdf_html,
    parse_zeroin_holdings_html,
)

TIGER_SAMPLE = """
<tr data-tot-cnt="5">
  <td>NVDA US EQUITY</td><td>NVIDIA Corp</td><td>501.25</td>
  <td>152,251,950</td><td>8.32</td><td>1.99</td>
</tr>
<tr data-tot-cnt="5">
  <td>BRK/B US EQUITY</td><td>Berkshire Hathaway Inc</td><td>2</td>
  <td>1,000</td><td>1.25</td><td>-</td>
</tr>
<tr data-tot-cnt="5">
  <td>005930 KS EQUITY</td><td>삼성전자</td><td>3</td>
  <td>300,000</td><td>2.50</td><td>0.10</td>
</tr>
<tr data-tot-cnt="5">
  <td>USD CURNCY</td><td>미국 달러</td><td>1</td>
  <td>100</td><td>0.20</td><td>-</td>
</tr>
<tr data-tot-cnt="5">
  <td>NQ1 INDEX</td><td>NASDAQ 100 E-MINI FUTURE</td><td>1</td>
  <td>100</td><td>3.00</td><td>-</td>
</tr>
"""

ZEROIN_SAMPLE = """
<script type="application/ld+json">
{"dateModified": "2026-07-27"}
</script>
<table><tbody>
<tr><td>1</td><td>삼성전자</td><td>005930</td><td>32.78%</td><td>1</td><td>1</td><td>유가증권</td></tr>
<tr><td>2</td><td>NVIDIA Corp</td><td>221NAS@NVDA</td><td>8.33%</td><td>1</td><td>1</td><td>NASDAQ</td></tr>
<tr><td>3</td><td>Berkshire Hathaway</td><td>221NYS@BRK/B</td><td>1.25%</td><td>1</td><td>1</td><td>NYSE</td></tr>
<tr><td>-</td><td>설정현금액</td><td>CASH00000001</td><td>현금성</td><td>1</td><td>1</td><td>-</td></tr>
<tr><td>4</td><td>KRX금현물</td><td>KRD040200002</td><td>100.00%</td><td>1</td><td>1</td><td>일반상품</td></tr>
</tbody></table>
"""

# etfro(ZEROIN) 종목 JSON — NAV 1,000원 × CU 100주 = 100,000원이 순자산 기준.
# weight_pct 는 실물 합계 100% 로 다시 나눈 값이라 쓰지 않는다.
ETFRO_SAMPLE = {
    'quote': {'nav': 1000.0, 'cu_unit': 100},
    'holdings': {
        'as_of': 20261202, 'count': 4,
        'disclosure': {'policy': 'all', 'disclosed': 4},
        'items': [
            {'rank': 1, 'name': '삼성전자', 'name_ko': None, 'code': '005930', 'weight_pct': 40.0, 'evaluation_price': 32000.0},
            {'rank': 2, 'name': 'NVIDIA CORP', 'name_ko': '엔비디아', 'code': 'NVDA', 'weight_pct': 30.0, 'evaluation_price': 24000.0},
            {'rank': 3, 'name': '통안02620-2704-02', 'name_ko': None, 'code': 'KR310101GF43', 'weight_pct': 25.0, 'evaluation_price': 20000.0},
            {'rank': 4, 'name': 'BERKSHIRE HATHAWAY INC-CL B', 'name_ko': None, 'code': 'BRK/B', 'weight_pct': 5.0, 'evaluation_price': 4000.0},
            {'rank': None, 'name': 'NDXP US 12/01/26 C26730 INDEX', 'name_ko': None, 'code': 'NDXPZ6C26730', 'weight_pct': None, 'evaluation_price': -130.0},
        ],
    },
}

SOL_SAMPLE = [
    {'STOCK_CODE': 'US67066G1040', 'SEC_NM': 'NVIDIA', 'WT_DISP': '8.19%'},
    {'STOCK_CODE': 'US0378331005', 'SEC_NM': 'APPLE INC', 'WT_DISP': '6.74%'},
    {'STOCK_CODE': 'KRD010010001', 'SEC_NM': '현금성자산', 'WT_DISP': '-0.07%'},
]

fails = []


def check(cond, label):
    print(('  PASS  ' if cond else '  FAIL  ') + label)
    if not cond:
        fails.append(label)


def main():
    print('\n[한국 ETF ISIN]')
    check(kr_isin_from_short_code('133690') == 'KR7133690008',
          '133690 → KR7133690008')
    check(kr_isin_from_short_code('138530') == 'KR7138530001',
          '138530 → KR7138530001')
    check(kr_isin_from_short_code('0117V0') is None,
          '숫자가 아닌 단축코드는 계산하지 않는다')

    holdings = parse_tiger_pdf_html(TIGER_SAMPLE)
    by = {h['t']: h for h in holdings}

    print('\n[공식 PDF HTML 파싱]')
    check(len(holdings) == 3, '주식 3행만 추출')
    check(by.get('NVDA', {}).get('w') == 8.32, '미국 티커와 비중 유지')
    check(by.get('BRK.B', {}).get('w') == 1.25, 'Bloomberg 클래스 표기 정규화')
    check(by.get('005930', {}).get('w') == 2.50, '국내 단축코드 유지')
    check('USD' not in by and 'NQ1' not in by, '통화·선물 행 제외')
    check(round(sum(h['w'] for h in holdings), 2) == 12.07,
          '비중을 재정규화하지 않는다')

    zeroin, eq, as_of = parse_zeroin_holdings_html(ZEROIN_SAMPLE)
    by = {h['t']: h for h in zeroin}

    print('\n[ZEROIN 공통 구성종목 HTML 파싱]')
    check(len(zeroin) == 3, '국내·해외 주식 3행만 추출')
    check(by.get('005930', {}).get('w') == 32.78, '국내 단축코드 유지')
    check(by.get('NVDA', {}).get('w') == 8.33, '해외 시장접두어 제거')
    check(by.get('BRK.B', {}).get('w') == 1.25, '해외 클래스 표기 정규화')
    check('CASH00000001' not in by and 'KRD040200002' not in by,
          '현금·금 현물 제외')
    check(eq == 42.36, '주식 비중 합계 계산')
    check(as_of == '2026-07-27', '공시 기준일 추출')

    sol = parse_sol_pdf_json(SOL_SAMPLE)
    by = {h['t']: h for h in sol}

    print('\n[SOL 공식 API 파싱]')
    check(len(sol) == 2, '공식 API에서 주식 행만 추출')
    check(by.get('NVDA', {}).get('w') == 8.19, 'SOL ISIN을 미국 티커로 정규화')
    check(by.get('AAPL', {}).get('w') == 6.74, 'SOL 공시 비중 유지')
    check('KRD010010001' not in by, '현금성자산 제외')

    print('\n[SOL 최근 공시일 폴백]')
    sol_requests = []
    original_http_json = collector.http_json

    def fake_sol_json(url, **_):
        sol_requests.append(url)
        return [] if len(sol_requests) == 1 else SOL_SAMPLE

    collector.http_json = fake_sol_json
    try:
        live_sol, sol_as_of = fetch_sol('433330')
    finally:
        collector.http_json = original_http_json
    check(len(sol_requests) == 2, '당일 공시가 비면 직전 영업일 재조회')
    check(len(live_sol) == 2 and bool(sol_as_of), '직전 정상 공시를 반환')

    sol_fail_requests = []

    def fake_sol_timeout(url, **_):
        sol_fail_requests.append(url)
        raise collector.urllib.error.URLError('timed out')

    collector.http_json = fake_sol_timeout
    try:
        failed_sol, failed_sol_as_of = fetch_sol('433330')
    finally:
        collector.http_json = original_http_json
    check(len(sol_fail_requests) == 1, 'SOL 호스트 연결 실패 시 다른 날짜 재시도 중단')
    check(failed_sol == [] and failed_sol_as_of is None, 'SOL 연결 실패 결과를 빈 값으로 반환')

    print('\n[TIGER 세션 기반 전체 목록 요청]')

    class FakeResponse:
        def __init__(self, body):
            self.body = body

        def __enter__(self):
            return self

        def __exit__(self, *_):
            return False

        def read(self, *_):
            return self.body

    class FakeOpener:
        def __init__(self):
            self.requests = []

        def open(self, request, timeout=0):
            self.requests.append(request)
            if len(self.requests) == 1:
                return FakeResponse(b'<html>session ready</html>')
            return FakeResponse(TIGER_SAMPLE.encode('utf-8'))

    fake = FakeOpener()
    original_build_opener = collector.urllib.request.build_opener
    collector.urllib.request.build_opener = lambda *_: fake
    try:
        live_shape, live_as_of = fetch_tiger('133690')
    finally:
        collector.urllib.request.build_opener = original_build_opener
    body = urllib.parse.parse_qs(fake.requests[1].data.decode('utf-8'))
    check(len(fake.requests) == 2, '상세 페이지로 세션을 만든 뒤 목록 API 호출')
    check(body.get('listCnt') == ['500'] and body.get('firstIndex') == ['0'],
          '전체 구성종목을 한 번에 받는 페이징 값 전송')
    check(bool(body.get('fixDate')) and body.get('order') == ['SRD'],
          '기준일과 비중 내림차순 정렬 값 전송')
    check(len(live_shape) == 3, '세션 기반 응답을 기존 공식 PDF 파서로 처리')
    check(bool(live_as_of), '실제 응답 기준일을 함께 반환')

    print('\n[etfro(ZEROIN) 종목 JSON 파싱]')
    etfro, etfro_eq, etfro_as_of = parse_etfro_json(ETFRO_SAMPLE)
    by = {h['t']: h for h in etfro}
    check(sorted(by) == ['005930', 'BRK.B', 'NVDA'], '주식 3행만 · 채권·지수 옵션 제외')
    check(by.get('005930', {}).get('w') == 32.0 and by.get('NVDA', {}).get('w') == 24.0,
          '순자산(NAV × CU) 대비 비중 — 실물 합계 100% 비중을 쓰지 않는다')
    check(etfro_eq == 60.0 and etfro_as_of == '2026-12-02', '주식 비중 합·기준일')
    partial = json.loads(json.dumps(ETFRO_SAMPLE))
    partial['holdings']['disclosure'] = {'policy': 'top', 'disclosed': 2}
    check(parse_etfro_json(partial)[0] == [], '전 종목 공시가 아니면 쓰지 않는다(부분 자료를 전체로 적지 않음)')
    no_nav = json.loads(json.dumps(ETFRO_SAMPLE))
    no_nav['quote'] = {}
    check(parse_etfro_json(no_nav)[0] == [], 'NAV·CU 가 없으면 비중을 만들지 않는다')

    print('\n[ZEROIN 일시 장애 재시도]')
    zeroin_calls = []
    original_urlopen = collector.urllib.request.urlopen
    original_sleep = collector.time.sleep

    def fake_urlopen(request, timeout=0):
        zeroin_calls.append((request, timeout))
        if len(zeroin_calls) == 1:
            raise TimeoutError('temporary timeout')
        return FakeResponse(json.dumps(ETFRO_SAMPLE).encode('utf-8'))

    collector.urllib.request.urlopen = fake_urlopen
    collector.time.sleep = lambda *_: None
    try:
        retried, retried_eq, retried_as_of = fetch_zeroin('433330')
    finally:
        collector.urllib.request.urlopen = original_urlopen
        collector.time.sleep = original_sleep
    check(len(zeroin_calls) == 2, '타임아웃 뒤 재시도')
    check('etfro.com/etf/433330.json' in zeroin_calls[-1][0].full_url, '옮긴 주소(etfro JSON)로 요청')
    check(len(retried) == 3 and retried_eq == 60.0 and retried_as_of == '2026-12-02',
          '재시도 성공 응답 반환')

    print('\n%d개 항목 · 실패 %d건' % (len(holdings) + len(zeroin) + len(etfro), len(fails)))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())
