#!/usr/bin/env python3
"""튀는 종가 걸러내기(api/dashboard.py drop_bad_ticks) — 네트워크 없이 검증한다.

배경(2026-12-07): Yahoo 일봉에 1629.T 의 2026-03-30·31 종가가 0.55엔으로 찍혀 있었다(앞뒤는 288엔, 500:1 분할 직후).
그대로 쓰면 성과 그래프 '본인' 선이 그날만 −70% 로 꺼지고, 리스크 '실제 변동성'이 886% 로 나왔다.
"""
import os
import sys

try:
    import pandas as pd
except ImportError:
    if os.environ.get('CI'):
        print('FAIL 튀는 종가 — CI 에서 pandas 가 설치되지 않았다')
        sys.exit(1)
    print('SKIP 튀는 종가 (pandas 미설치 — 로컬 전용)')
    sys.exit(0)

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(os.path.dirname(os.path.dirname(HERE)), 'api', 'dashboard.py'), encoding='utf-8').read()
start = src.index('BAD_TICK_WINDOW = 11')
end = src.index('def get_benchmark(')
ns = {}
exec(src[start:end], ns)  # noqa: S102 — 검증 대상이 프로덕션 소스 그 자체다
drop = ns['drop_bad_ticks']

idx = pd.date_range('2026-03-20', periods=12, freq='B')
vals = [286, 287, 288, 289, 288.6, 288.6, 0.5676, 0.5498, 288.7, 289, 290, 291]
s = pd.Series(vals, index=idx, dtype=float)
out = drop(s)
assert out.isna().sum() == 2, out
assert out.iloc[6] != out.iloc[6] and out.iloc[7] != out.iloc[7], '0.55엔 두 날만 빈칸'
assert out.dropna().min() > 280, '정상 값은 그대로'
# 보통 움직임(하루 ±10%)은 건드리지 않는다
s2 = pd.Series([100, 110, 99, 108, 97, 105, 101, 111, 100, 109], dtype=float)
assert drop(s2).isna().sum() == 0
# 진짜 계단(분할 뒤 조정 안 된 값처럼 한 번 내려가 계속 머무는 값)은 앞뒤 중앙값이 따라가므로 대부분 남는다
s3 = pd.Series([100] * 8 + [50] * 8, dtype=float)
assert drop(s3).isna().sum() == 0
# 화면 쪽 같은 규칙이 남아 있다
price = open(os.path.join(os.path.dirname(os.path.dirname(HERE)), 'api', 'price.ts'), encoding='utf-8').read()
assert 'bars: dropBadTicks(bars)' in price, 'api/price.ts 일봉도 같은 규칙'
print('PASS 튀는 종가 걸러내기')
