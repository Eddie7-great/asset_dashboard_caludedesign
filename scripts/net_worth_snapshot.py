#!/usr/bin/env python3
"""순자산 일별 스냅샷 기록 배치 (GitHub Actions).

앱(script.js `updateNetWorthSnapshot`)은 브라우저를 열어야만 그날 스냅샷을 남긴다.
며칠 들어가지 않으면 그 날짜는 영구히 빈칸이 되고, 순자산 추이의 기간 버튼
(1M/3M/6M/1Y/전체)이 전부 같은 구간을 보여주게 된다. 이 배치가 매일 같은 계산을
대신 수행해 기록의 공백을 없앤다.

**계산 규칙은 `script.js`의 `updateNetWorthSnapshot`과 어긋나면 안 된다.**
정의가 갈리면 순자산 변화 분석의 잔차가 통째로 왜곡된다(과거 schemaV 사고와 같은 종류).
`scripts/tests/test_net_worth_snapshot.py`가 아래 규칙을 JS 원본과 대조해 고정한다:

  - 평가액 = qty × curP × RATES[cur]. 단 금(`grp=='금'`)은 환율을 곱하지 않는다
    (curP가 이미 '단위당 원화'이므로 곱하면 이중 환산이 된다)
  - total = 투자자산 + 기타자산(balanceSheet.assets) − 부채(balanceSheet.liabilities)
  - 소유주 판정은 `owner or '본인'` (script.js `filterByOwner`와 동일)
  - schemaV=2를 찍고 portfolioByOwner·netByOwner를 함께 남긴다
  - 같은 날짜 항목이 있으면 교체하고, 365건을 넘으면 오래된 것부터 버린다

시세 조회는 `api/dashboard.py`의 함수를 그대로 import해서 쓴다(중복 구현 금지).
다만 종목의 시장 판정은 `get_prices()`의 `isdigit()` 규칙 대신 자산에 저장된
`grp`/`cur`를 따른다 — KRX 단축코드에는 `0117V0` 같은 영숫자 코드가 있어서
숫자 여부로 판정하면 미국 주식으로 오인한다(docs/rules/domain.md 의 'KR 티커 모양' 규칙).

KV 쓰기는 `api/kv.ts`와 같은 낙관적 동시성(CAS) 프로토콜을 쓴다. 개정번호가 어긋나면
다시 읽어 재시도하며, 사용자가 앱에서 저장 중이어도 그 저장을 덮어쓰지 않는다.
"""
import datetime
import importlib.util
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# script.js의 OWNERS와 같은 순서·같은 목록이어야 한다 (script.js:209).
OWNERS = ['본인', '아내', '자녀1', '아버지']
MAX_HISTORY = 365
# 월간 결산 보관(reportArchive): 전체 240개월, 종목 내역은 최근 36개월만 남긴다(KV 값 1MB 한도).
MAX_ARCHIVE_MONTHS = 240
ARCHIVE_DETAIL_MONTHS = 36
CRYPTO_KRW_AVG_THRESHOLD = 10000000   # cobalt.js cbAvgNative 와 같은 임계값
NW_HOLDINGS_KEEP = 3                  # 매일 기록에 종목 수량을 남기는 마지막 기록 수(core/data.js 와 같은 값)
KST = datetime.timezone(datetime.timedelta(hours=9))

# api/kv.ts의 쓰기 Lua 스크립트와 동일 — 개정번호가 기대값과 같을 때만 쓰고 1 올린다.
CAS_WRITE_SCRIPT = "\n".join([
    "local current = redis.call('GET', KEYS[2])",
    "if not current then current = '0' end",
    "if current ~= ARGV[1] then return {0, current} end",
    "local next_revision = tostring(tonumber(current) + 1)",
    "redis.call('SET', KEYS[1], ARGV[2])",
    "redis.call('SET', KEYS[2], next_revision)",
    "return {1, next_revision}",
])
CAS_READ_SCRIPT = "\n".join([
    "local value = redis.call('GET', KEYS[1])",
    "local revision = redis.call('GET', KEYS[2])",
    "if not revision then revision = '0' end",
    "return {value, revision}",
])


def log(msg):
    print('[net-worth] ' + msg, flush=True)


# ── api/dashboard.py 재사용 ─────────────────────────────────────
def load_dashboard_module():
    """api/dashboard.py를 모듈로 로드한다 (시세 조회 로직의 단일 소스)."""
    path = os.path.join(ROOT, 'api', 'dashboard.py')
    spec = importlib.util.spec_from_file_location('dashboard_api', path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# ── KV (Upstash REST 직접 호출) ─────────────────────────────────
def kv_env():
    url = os.environ.get('KV_REST_API_URL', '').rstrip('/')
    token = os.environ.get('KV_REST_API_TOKEN', '')
    if not url or not token:
        raise RuntimeError('KV_REST_API_URL / KV_REST_API_TOKEN 미설정')
    return url, token


def kv_command(command, timeout=20):
    url, token = kv_env()
    req = urllib.request.Request(
        url,
        data=json.dumps(command).encode('utf-8'),
        headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'},
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        body = json.loads(r.read().decode('utf-8', 'replace'))
    if not isinstance(body, dict) or 'result' not in body:
        raise RuntimeError('KV 응답 형식 오류')
    return body['result']


def kv_read(key):
    """값과 개정번호를 한 번에 읽는다 (api/kv.ts GET과 같은 스크립트)."""
    result = kv_command(['EVAL', CAS_READ_SCRIPT, '2', key, '__revision__:' + key])
    if not isinstance(result, list) or len(result) < 2:
        raise RuntimeError('KV 읽기 형식 오류: ' + repr(result)[:120])
    raw, revision = result[0], str(result[1])
    if not re.fullmatch(r'(0|[1-9][0-9]*)', revision):
        raise RuntimeError('KV 개정번호 형식 오류: ' + revision[:40])
    value = None
    if isinstance(raw, str) and raw:
        value = json.loads(raw)
    elif isinstance(raw, (dict, list)):
        value = raw
    return value, int(revision)


def kv_write_cas(key, value, expected_revision):
    """개정번호가 맞을 때만 쓴다. 성공하면 True, 충돌하면 False."""
    payload = json.dumps(value, ensure_ascii=False, separators=(',', ':'))
    result = kv_command([
        'EVAL', CAS_WRITE_SCRIPT, '2', key, '__revision__:' + key,
        str(expected_revision), payload,
    ])
    ok = isinstance(result, list) and len(result) >= 1 and str(result[0]) == '1'
    if not ok:
        log('KV 개정번호 충돌 — 현재 %s, 기대 %s' % (
            (result[1] if isinstance(result, list) and len(result) > 1 else '?'), expected_revision))
    return ok


def normalize_assets(raw):
    """KV assets는 배열 또는 {소유주: [...]} 두 형태를 모두 허용한다 (ETF 배치와 동일)."""
    if isinstance(raw, list):
        return [x for x in raw if isinstance(x, dict)]
    if isinstance(raw, dict):
        flat = []
        for owner, items in raw.items():
            if isinstance(items, list):
                for item in items:
                    if isinstance(item, dict):
                        item.setdefault('owner', owner)
                        flat.append(item)
        return flat
    return []


# ── 시세 ────────────────────────────────────────────────────────
def strip_ticker(t):
    return re.sub(r'\.(KS|KQ|T)$', '', str(t or '').strip().upper())


def fetch_rates(api):
    """RATES = {USD, JPY, AUD, KRW:1}. script.js가 /api/dashboard?type=rates로 받는 값과 같다."""
    rates = {'KRW': 1.0}
    payload = api.get_rates().get('rates', {})
    usd = payload.get('usd_krw')
    jpy100 = payload.get('jpy100_krw')
    aud = payload.get('aud_krw')
    if isinstance(usd, (int, float)) and usd > 0:
        rates['USD'] = float(usd)
    if isinstance(jpy100, (int, float)) and jpy100 > 0:
        rates['JPY'] = float(jpy100) / 100.0   # 프런트의 RATES.JPY는 1엔당 원화
    if isinstance(aud, (int, float)) and aud > 0:
        rates['AUD'] = float(aud)
    return rates


def missing_rate_currencies(assets, rates):
    """보유 자산이 실제로 쓰는 통화 중 환율을 못 받은 것.

    asset_value_krw 는 모르는 통화를 1 로 본다(앱의 `RATES[cur]||1` 과 같은 규칙이라
    여기서 바꾸면 양쪽 계산이 갈린다). 그래서 계산 규칙은 그대로 두고, 기록 직전에
    이 함수로 막는다 — A$1 을 ₩1 로 적은 스냅샷이 영구 이력에 남는 것이 더 나쁘다.
    금은 curP 가 이미 원화라 환율을 쓰지 않으므로 제외한다.
    """
    missing = set()
    for item in assets or []:
        if item.get('grp') == '금':
            continue
        cur = (item.get('cur') or 'KRW').upper()
        if cur != 'KRW' and cur not in rates:
            missing.add(cur)
    return sorted(missing)


def fetch_gold_per_gram(api):
    info = api.get_gold('g').get('gold', {})
    ppg = info.get('price_per_g')
    return float(ppg) if isinstance(ppg, (int, float)) and ppg > 0 else None


def crypto_price_in_item_cur(krw_price, cur, rates):
    """원화 시세를 종목 통화로. 앱 script.js _quoteToItemCur 와 같은 계산 — 표시 원화가 업비트 원화가와 같아진다."""
    if cur == 'KRW':
        return krw_price
    rate = (rates or {}).get(cur)
    return krw_price / rate if rate and rate > 0 else None


def market_price(api, item, rates=None):
    """자산 한 건의 현재가(종목 통화 기준). 실패하면 None.

    시장 판정은 저장된 grp/cur를 따른다 — 티커가 숫자인지로 나누면
    KRX 영숫자 단축코드(0117V0 등)를 미국 주식으로 오인한다.
    출처는 앱과 같다: 국내 = 네이버 직전 종가, 가상화폐 = 업비트 원화(빗썸 폴백).
    """
    tkr = strip_ticker(item.get('tkr'))
    if not tkr:
        return None
    grp = item.get('grp')
    cur = (item.get('cur') or 'KRW').upper()

    if grp == '가상화폐':
        ck = api.crypto_krw(tkr) if hasattr(api, 'crypto_krw') else None
        if ck:
            price = crypto_price_in_item_cur(ck[0], cur, rates)
            if price:
                return price
        return api.safe_last_close(tkr + '-USD') if cur == 'USD' else None

    if cur == 'KRW':
        # 국내 주식·ETF — 네이버 직전 종가 → pykrx → .KS → .KQ (api/dashboard.py get_prices 와 같은 순서)
        nv = api.naver_last_close(tkr) if hasattr(api, 'naver_last_close') else None
        if nv and nv.get('price'):
            return float(nv['price'])
        if getattr(api, 'PYKRX_OK', False):
            try:
                day = api.prev_biz_day_str()
                df = api.krx.get_market_ohlcv_by_date(day, day, tkr)
                if df is not None and not df.empty:
                    return float(df['종가'].iloc[-1])
            except Exception:
                pass
        return api.safe_last_close(tkr + '.KS') or api.safe_last_close(tkr + '.KQ')

    if cur == 'JPY':
        return api.safe_last_close(tkr + '.T')

    return api.safe_last_close(tkr)


def refresh_prices(api, assets, rates, gold_per_gram):
    """자산의 curP를 최신 종가로 채운다. 조회 실패 종목은 KV에 저장된 값을 그대로 쓴다.

    실패분을 0으로 만들면 그날 순자산이 통째로 꺼져 추이에 가짜 급락이 생긴다.
    저장된 값(직전 종가)을 유지하고 실패 건수만 돌려준다.
    """
    stale = []
    for item in assets:
        grp = item.get('grp')
        if grp == '현금':
            continue                      # 예수금은 curP가 곧 잔액이라 조회 대상이 아니다
        if grp == '금':
            if gold_per_gram:
                unit = item.get('unit') or 'g'
                factor = 3.75 if unit == '돈' else (1000.0 if unit == 'kg' else 1.0)
                item['curP'] = gold_per_gram * factor
            else:
                stale.append(item.get('name') or item.get('tkr') or '금')
            continue
        price = None
        try:
            price = market_price(api, item, rates)
        except Exception as e:
            log('시세 조회 실패 %s: %s' % (item.get('tkr'), type(e).__name__))
        if price and price > 0:
            item['curP'] = float(price)
        else:
            stale.append(item.get('name') or item.get('tkr') or '?')
    return stale


# ── 순자산 계산 (script.js updateNetWorthSnapshot 과 동일 규칙) ──
def asset_value_krw(item, rates):
    qty = float(item.get('qty') or 0)
    cur_price = float(item.get('curP') or 0)
    if item.get('grp') == '금':
        return qty * cur_price          # 금의 curP는 이미 단위당 원화 — 환율을 곱하지 않는다
    rate = rates.get((item.get('cur') or 'KRW').upper(), 1)
    return qty * cur_price * float(rate)


def owner_of(item):
    return item.get('owner') or '본인'   # script.js filterByOwner 와 같은 기본값


def sum_amounts(rows, owner=None):
    total = 0.0
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        if owner is not None and (row.get('owner') or '본인') != owner:
            continue
        try:
            total += float(row.get('amount') or 0)
        except (TypeError, ValueError):
            continue
    return total


def build_entry(assets, balance_sheet, rates, date_str, history=None):
    bs = balance_sheet if isinstance(balance_sheet, dict) else {}
    portfolio = sum(asset_value_krw(a, rates) for a in assets)
    non_investment = sum_amounts(bs.get('assets'))
    liabilities = sum_amounts(bs.get('liabilities'))

    portfolio_by_owner = {}
    cost_by_owner = {}
    net_by_owner = {}
    # 매입원가(현금 포함) — 앱 updateNetWorthSnapshot 의 cost/costByOwner 와 같은 값(JS Math.round 와 같게 _round).
    for owner in OWNERS:
        owned = sum(asset_value_krw(a, rates) for a in assets if owner_of(a) == owner)
        portfolio_by_owner[owner] = round(owned)
        cost_by_owner[owner] = _round(sum(report_cost_krw(a, rates) for a in assets if owner_of(a) == owner))
        net_by_owner[owner] = round(
            portfolio_by_owner[owner]
            + sum_amounts(bs.get('assets'), owner)
            - sum_amounts(bs.get('liabilities'), owner)
        )
    entry = {
        'date': date_str,
        'schemaV': 2,
        'total': round(portfolio + non_investment - liabilities),
        'portfolio': round(portfolio),
        'nonInvestmentAssets': round(non_investment),
        'liabilities': round(liabilities),
        'portfolioByOwner': portfolio_by_owner,
        'netByOwner': net_by_owner,
        'cost': _round(sum(report_cost_krw(a, rates) for a in assets)),
        'costByOwner': cost_by_owner,
    }
    # 넣은 돈(2026-12-10) — 앱 updateNetWorthSnapshot 과 같은 규칙: 앞 기록(날짜가 더 이른 마지막 기록)의 종목 수량과 견준다.
    rows = [holding_row(a, rates) for a in assets if _num(a.get('qty')) > 0]
    earlier = [h for h in (history or []) if isinstance(h, dict) and str(h.get('date') or '') < date_str]
    earlier.sort(key=lambda h: str(h.get('date')))
    prev = earlier[-1] if earlier else None
    if prev is not None and isinstance(prev.get('holdings'), list):
        entry['flow'] = _round(holdings_flow_krw(prev['holdings'], rows, None))
        entry['flowByOwner'] = {o: _round(holdings_flow_krw(prev['holdings'], rows, o)) for o in OWNERS}
        entry['flowFrom'] = prev['date']
    entry['holdings'] = rows
    return entry


def merge_history(history, entry):
    """같은 날짜는 교체, 나머지는 날짜 오름차순 + 최근 365건만 유지."""
    rows = [h for h in (history or []) if isinstance(h, dict) and h.get('date')]
    rows = [h for h in rows if h.get('date') != entry['date']]
    rows.append(entry)
    rows.sort(key=lambda h: str(h.get('date')))
    if len(rows) > MAX_HISTORY:
        rows = rows[-MAX_HISTORY:]
    # 종목 수량(holdings)은 넣은 돈을 셀 앞 기록에만 필요하다 — 마지막 NW_HOLDINGS_KEEP 건에만 남긴다(앱과 같은 규칙).
    for k, h in enumerate(rows):
        if k < len(rows) - NW_HOLDINGS_KEEP and 'holdings' in h:
            rows[k] = {key: v for key, v in h.items() if key != 'holdings'}
    return rows


# ── 월간 결산 보관 ──────────────────────────────────────────────
# 앱의 reportBuildEntry(workspace-pages.js)와 같은 계산이다. 한쪽만 고치면 지난 결산(배치 기록)과
# 이번 달 화면(앱 실시간 계산)의 기준이 갈린다 — test_net_worth_snapshot.py 가 같은 입력으로 대조한다.
def _num(value):
    try:
        n = float(value)
    except (TypeError, ValueError):
        return 0.0
    return n if n == n and n not in (float('inf'), float('-inf')) else 0.0


def _round(value):
    """JS Math.round 와 같은 반올림(.5 는 올림). 파이썬 round 는 짝수로 맞춰 1원씩 어긋난다."""
    return int(math.floor(value + 0.5))


def cls_of(item):
    grp = item.get('grp')
    if grp == '가상화폐':
        return 'crypto'
    if grp == '금':
        return 'gold'
    if grp == '현금':
        return 'cash'
    if item.get('cur') == 'JPY':
        return 'jp'
    if item.get('cur') == 'USD':
        return 'us'
    return 'kr'


# ── 실제 투자 국가(앱 cobalt.js cbCountrySplitDoc 과 같은 규칙, 2026-12-08) ──
# 결산의 자산군 cls 에서 주식은 ETF 가 담은 회사의 나라 비율대로 나눈다. 한쪽만 고치면 지난 결산과 이번 달 화면이 갈린다
# (scripts/tests/test_net_worth_snapshot.py 가 같은 입력으로 대조한다).
ETF_HOLDINGS_PATH = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'etf_holdings.json')
_CTY_US = re.compile(r'미국|S&P|나스닥|NASDAQ|다우존스|필라델피아', re.I)
_CTY_JP = re.compile(r'일본|닛케이|니케이|TOPIX|JAPAN', re.I)
# etf-explorer.js etfStockRows 의 제외 목록(선물·스왑·현금·채권 등) 그대로
_ETF_NON_STOCK = re.compile(r'선물|\bFUT(?:URES?)?\b|E[ -]?MINI|스왑|\bSWAP\b|옵션|\bOPTION\b|MONEY\s*MARKET|GOVERNMENT\s*OBLIG|TREASURY|현금|예금|국고채|통안채|회사채|국채|\bBONDS?\b|머니마켓', re.I)


def load_etf_doc(path=ETF_HOLDINGS_PATH):
    """저장소의 ETF 구성 스냅샷. 없거나 깨졌으면 None — 그때는 이름·상장된 곳으로만 나눈다."""
    try:
        with open(path, encoding='utf-8') as f:
            doc = json.load(f)
        return doc if isinstance(doc, dict) and isinstance(doc.get('etfs'), dict) else None
    except (OSError, ValueError):
        return None


def _strip_tkr(t):
    s = re.sub(r'\.(KS|KQ|T)$', '', str(t or '').upper())
    return 'BRK.B' if re.fullmatch(r'BRK[/.-]?B', s) else s


def _name_country(name):
    n = str(name or '')
    return 'us' if _CTY_US.search(n) else 'jp' if _CTY_JP.search(n) else None


def _ticker_country(t, n):
    s = re.sub(r'\.(KS|KQ|T)$', '', str(t or '').upper())
    if re.fullmatch(r'[0-9][0-9A-Z]{5}', s):
        return _name_country(n) or 'kr'
    if re.fullmatch(r'[0-9]{3}[0-9A-Z]', s):
        return 'jp'
    if re.fullmatch(r'[A-Z][A-Z.\-]*', s):
        return 'us'
    return None


def _etf_stock_rows(entry):
    out = []
    for h in (entry.get('holdings') if isinstance(entry, dict) and isinstance(entry.get('holdings'), list) else []):
        if not isinstance(h, dict) or not h.get('t'):
            continue
        w = h.get('w')
        if isinstance(w, bool) or not isinstance(w, (int, float)) or not math.isfinite(w) or not w > 0:
            continue
        if _ETF_NON_STOCK.search(str(h.get('n') or '')):
            continue
        out.append(h)
    return out


def country_split(item, doc):
    """한 종목 → {나라: 몫(합 1)}. 구성 자료 → 이름 → 상장된 곳."""
    base = cls_of(item)
    if base not in ('us', 'kr', 'jp'):
        return {base: 1}
    etfs = doc.get('etfs') if isinstance(doc, dict) else None
    ent = etfs.get(_strip_tkr(item.get('tkr'))) if isinstance(etfs, dict) else None
    rows = _etf_stock_rows(ent) if ent else []
    by_name = _name_country(item.get('name'))
    if rows:
        den = max(100, sum(float(h['w']) for h in rows))
        parts, known = {}, 0.0
        for h in rows:
            c = _ticker_country(h.get('t'), h.get('n'))
            if not c:
                continue
            f = float(h['w']) / den
            parts[c] = parts.get(c, 0) + f
            known += f
        if known < 1:
            rest = by_name or base
            parts[rest] = parts.get(rest, 0) + (1 - known)
        return parts
    return {by_name: 1} if by_name and by_name != base else {base: 1}


def _rate(item, rates):
    rate = rates.get(item.get('cur'))
    return 1.0 if rate is None else float(rate)


def report_value_krw(item, rates):
    return _num(item.get('qty')) * _num(item.get('curP')) * _rate(item, rates)


def crypto_avg_krw(item):
    """가상화폐 평단가가 원화인지 — core/data.js assetCryptoAvgKRW(avgKRW 표식 또는 1,000만 이상)."""
    return (item.get('grp') == '가상화폐' and item.get('cur') == 'USD'
            and (item.get('avgKRW') is True or _num(item.get('avgP')) >= CRYPTO_KRW_AVG_THRESHOLD))


def report_cost_krw(item, rates):
    if item.get('costUnknown'):
        return 0.0
    avg = _num(item.get('avgP'))
    if crypto_avg_krw(item):
        usd = rates.get('USD')
        avg = avg / (1.0 if usd is None else float(usd))
    return _num(item.get('qty')) * avg * _rate(item, rates)


def asset_cost_rate(item, rates):
    """원가 환율 — 매입원가를 원화로 바꾼 환율(core/data.js assetCostRate). 가상화폐 원화 평단은 원가가 이미 원화라 1."""
    if crypto_avg_krw(item):
        return 1.0
    return _rate(item, rates)


def holding_row(item, rates):
    """매일 기록의 종목 한 줄(core/data.js assetHoldingRow) — 넣은 돈을 셀 때만 쓴다."""
    return {
        'o': owner_of(item), 'b': str(item.get('broker') or ''), 'a': str(item.get('acc') or ''),
        't': str(item.get('tkr') or ''), 'g': cls_of(item), 'q': _num(item.get('qty')),
        'c': _round(report_cost_krw(item, rates)), 'v': _round(report_value_krw(item, rates)),
        'x': asset_cost_rate(item, rates), 'u': bool(item.get('costUnknown')),
    }


def holding_rows_by_key(rows, owner=None):
    """같은 줄(소유주·증권사·계좌·티커, 접미사 뗌)은 더한다 — core/data.js holdingRowsByKey."""
    out = {}
    for h in rows or []:
        if not isinstance(h, dict) or (owner and h.get('o') != owner):
            continue
        key = (h.get('o'), h.get('b'), h.get('a'), _strip_tkr(h.get('t')))
        if key not in out:
            out[key] = dict(h, q=_num(h.get('q')), c=_num(h.get('c')), v=_num(h.get('v')))
            continue
        s = out[key]
        s['q'] += _num(h.get('q'))
        s['c'] += _num(h.get('c'))
        s['v'] += _num(h.get('v'))
        s['u'] = bool(s.get('u') or h.get('u'))
    return out


def _row_rate(p, c):
    px, cx = (_num(p.get('x')) if p else 0), (_num(c.get('x')) if c else 0)
    return cx / px if p and c and px > 0 and cx > 0 else 1.0


def _row_split(p, c):
    if not p or not c or p.get('u') or c.get('u') or p.get('g') == 'cash':
        return False
    pc, r = _num(p.get('c')), _row_rate(p, c)
    return pc > 0 and abs(_num(c.get('c')) - pc * r) <= max(1, pc * r * 0.005)


def holding_row_flow(p, c):
    """한 줄의 넣은 돈 — core/data.js holdingRowFlow 와 같은 규칙(수량이 바뀐 만큼만)."""
    pq = _num(p.get('q')) if p else 0.0
    cq = _num(c.get('q')) if c else 0.0
    if abs(cq - pq) <= 1e-9 * max(1, abs(pq), abs(cq)) or _row_split(p, c):
        return 0.0
    ref = p or c
    cash = ref.get('g') == 'cash'
    unknown = bool((p and p.get('u')) or (c and c.get('u')))
    if (cq > pq or cash) and not unknown:
        return (_num(c.get('c')) if c else 0.0) - ((_num(p.get('c')) * _row_rate(p, c)) if p else 0.0)

    def unit(h):
        return _num(h.get('v')) / _num(h.get('q')) if h and _num(h.get('q')) > 0 else None
    pu, cu = unit(p), unit(c)
    u = (pu + cu) / 2 if pu is not None and cu is not None else cu if cu is not None else pu if pu is not None else 0.0
    return (cq - pq) * u


def holdings_flow_krw(prev_rows, cur_rows, owner=None):
    prev, cur = holding_rows_by_key(prev_rows, owner), holding_rows_by_key(cur_rows, owner)
    keys = list(prev) + [k for k in cur if k not in prev]
    return sum(holding_row_flow(prev.get(k), cur.get(k)) for k in keys)


def allocate_goals(goals, pool_of):
    """같은 연결 대상의 목표는 기한 순서로 나눠 갖는다. finance.js finGoalAllocate 와 같은 규칙.

    pool_of(goal) → (key, value) 또는 (key, value, (큰 key, 큰 value)). key 가 None 이면 나누지 않고 value 그대로.
    세 번째 값은 이 연결 대상을 품은 큰 대상(자산군 → 투자자산) — 가져간 만큼 큰 쪽에서도 뺀다.
    자산군 목표(좁은 연결)가 먼저, 그다음 나머지. 그 안에서 기한 없는 목표는 맨 뒤, 같은 기한은 등록 순.
    """
    out = [0.0] * len(goals)
    left = {}

    def due(g):
        d = g.get('targetDate')
        return d if isinstance(d, str) and d else '9999-99-99'

    def open_pool(key, value):
        if key not in left:
            left[key] = max(0.0, float(value or 0))
        return key

    def inner(pool):
        return len(pool) > 2 and pool[2] is not None and pool[2][0] is not None and pool[2][0] != pool[0]

    pools = [pool_of(g) for g in goals]
    for k in sorted(range(len(goals)), key=lambda k: (0 if inner(pools[k]) else 1, due(goals[k]), k)):
        pool = pools[k]
        key, value = pool[0], pool[1]
        if key is None:
            out[k] = float(value or 0)
            continue
        keys = [open_pool(key, value)]
        if inner(pool):
            keys.append(open_pool(pool[2][0], pool[2][1]))
        take = min(min(left[x] for x in keys), max(0.0, _num(goals[k].get('targetAmount'))))
        out[k] = take
        for x in keys:
            left[x] -= take
    return out


def build_month_entry(assets, balance_sheet, goals, rates, date_str, etf_doc=None):
    """그날 기준 한 달 요약. 달의 마지막 실행분이 월말 결산으로 남는다."""
    rows = []
    for item in assets:
        if not _num(item.get('qty')) > 0:
            continue
        rows.append((item, report_value_krw(item, rates), report_cost_krw(item, rates)))
    rows.sort(key=lambda r: -r[1])

    total = 0.0
    by_owner, cls, pl = {}, {'전체': {}}, {'전체': {'cost': 0.0, 'gain': 0.0}}
    holdings = []
    for item, val, cost in rows:
        owner, kind = owner_of(item), cls_of(item)
        total += val
        by_owner[owner] = by_owner.get(owner, 0.0) + val
        parts = country_split(item, etf_doc)
        for c, f in parts.items():
            for key in ('전체', owner):
                bucket = cls.setdefault(key, {})
                bucket[c] = bucket.get(c, 0.0) + val * f
        counted = item.get('grp') != '현금' and not item.get('costUnknown')
        if counted:
            for key in ('전체', owner):
                agg = pl.setdefault(key, {'cost': 0.0, 'gain': 0.0})
                agg['cost'] += cost
                agg['gain'] += val - cost
        holdings.append({
            'o': owner, 'b': str(item.get('broker') or ''), 'a': str(item.get('acc') or ''),
            't': str(item.get('tkr') or ''), 'n': str(item.get('name') or item.get('tkr') or ''),
            'g': kind, 'q': _num(item.get('qty')), 'c': _round(cost), 'v': _round(val),
            'x': asset_cost_rate(item, rates), 'u': bool(item.get('costUnknown')),
        })

    bs = balance_sheet if isinstance(balance_sheet, dict) else {}
    net = total + sum_amounts(bs.get('assets')) - sum_amounts(bs.get('liabilities'))
    goal_list = [g for g in (goals if isinstance(goals, list) else []) if isinstance(g, dict)]

    def pool_of(goal):
        link = goal.get('linkClass') or 'investment'
        if link == 'manual':
            return None, _num(goal.get('currentAmount'))
        if link == 'net':
            return link, net
        if link == 'investment':
            return link, total
        # 자산군은 투자자산의 일부 — 자산군 목표가 먼저 가져간 만큼 투자자산 목표 몫에서 빠진다
        return link, cls['전체'].get(link, 0.0), ('investment', total)

    goal_now = allocate_goals(goal_list, pool_of)
    goal_rows = [{'name': str(g.get('name') or '목표'), 'now': _round(goal_now[k]),
                  'target': _round(_num(g.get('targetAmount')))} for k, g in enumerate(goal_list)]

    return {
        'ym': date_str[:7], 'date': date_str, 'schemaV': 1, 'clsBasis': 'country',
        'total': _round(total),
        'byOwner': {k: _round(v) for k, v in by_owner.items()},
        'cls': {k: {c: _round(v) for c, v in b.items()} for k, b in cls.items()},
        'pl': {k: {'cost': _round(v['cost']), 'gain': _round(v['gain'])} for k, v in pl.items()},
        'holdings': holdings,
        'goals': goal_rows,
    }


def merge_archive(archive, entry):
    """같은 달은 덮어쓴다(달의 마지막 실행분이 남는다). 오래된 달은 종목 내역을 덜고, 240개월만 유지."""
    out = {}
    for ym, row in (archive.items() if isinstance(archive, dict) else []):
        if isinstance(row, dict) and isinstance(ym, str) and len(ym) == 7 and ym[4] == '-':
            out[ym] = row
    out[entry['ym']] = entry
    keys = sorted(out)
    for ym in keys[:-MAX_ARCHIVE_MONTHS] if len(keys) > MAX_ARCHIVE_MONTHS else []:
        del out[ym]
    keys = sorted(out)
    for ym in keys[:-ARCHIVE_DETAIL_MONTHS] if len(keys) > ARCHIVE_DETAIL_MONTHS else []:
        if 'holdings' in out[ym]:
            out[ym] = {k: v for k, v in out[ym].items() if k != 'holdings'}
    return {ym: out[ym] for ym in sorted(out)}


# ── 실행 ────────────────────────────────────────────────────────
def run_once(api, date_str, dry_run=False):
    assets_raw, _ = kv_read('assets')
    assets = normalize_assets(assets_raw)
    if not assets:
        raise RuntimeError('KV assets가 비어 있습니다 — 스냅샷을 남기지 않습니다')

    rates = fetch_rates(api)
    if 'USD' not in rates:
        raise RuntimeError('USD 환율 조회 실패 — 평가액을 신뢰할 수 없어 중단합니다')
    missing = missing_rate_currencies(assets, rates)
    if missing:
        raise RuntimeError('환율 조회 실패(%s) — 1:1로 환산된 값을 기록하지 않습니다' % ', '.join(missing))
    gold_per_gram = fetch_gold_per_gram(api)
    etf_doc = load_etf_doc()
    if etf_doc is None:
        log('ETF 구성 자료 없음 — 결산 자산군은 이름·상장된 곳으로만 나눕니다')
    stale = refresh_prices(api, assets, rates, gold_per_gram)
    if stale:
        log('시세 미확보 %d종목(저장된 직전 값 사용): %s' % (len(stale), ', '.join(stale[:8])))

    # ext_data는 읽고-계산하고-쓰는 사이에 사용자가 바꿀 수 있다. CAS로 재시도한다.
    for attempt in range(1, 4):
        ext, revision = kv_read('ext_data')
        if not isinstance(ext, dict):
            raise RuntimeError('KV ext_data 형식 오류 — 스냅샷을 남기지 않습니다')
        entry = build_entry(assets, ext.get('balanceSheet'), rates, date_str, ext.get('netWorthHistory'))
        ext['netWorthHistory'] = merge_history(ext.get('netWorthHistory'), entry)
        month = build_month_entry(assets, ext.get('balanceSheet'), ext.get('goalData'), rates, date_str, etf_doc)
        ext['reportArchive'] = merge_archive(ext.get('reportArchive'), month)
        if dry_run:
            log('[dry-run] 기록하지 않음 · %s 순자산 %s원' % (entry['date'], f"{entry['total']:,}"))
            log('[dry-run] %s 결산 요약 · 투자자산 %s원 · %d종목 · 목표 %d개 · 보관 %d개월' % (
                month['ym'], f"{month['total']:,}", len(month['holdings']), len(month['goals']),
                len(ext['reportArchive'])))
            return entry
        if kv_write_cas('ext_data', ext, revision):
            log('기록 완료 %s · 순자산 %s원 (투자 %s / 기타 %s / 부채 %s) · 이력 %d건' % (
                entry['date'], f"{entry['total']:,}", f"{entry['portfolio']:,}",
                f"{entry['nonInvestmentAssets']:,}", f"{entry['liabilities']:,}",
                len(ext['netWorthHistory'])))
            log('결산 요약 %s · %s종목 · 보관 %d개월' % (month['ym'], len(month['holdings']), len(ext['reportArchive'])))
            return entry
        if attempt < 3:
            time.sleep(2 * attempt)
    raise RuntimeError('KV 개정번호 충돌이 3회 반복돼 기록하지 못했습니다')


def scheduled_kst_date(anchor_utc, now_utc=None):
    """예약 시각 기준 KST 날짜. anchor_utc 는 'HH:MM'(워크플로 cron 과 같은 UTC 시각).

    GitHub 의 예약 실행은 공용 스케줄러라 몇 시간씩 밀린다. 실측 10회에서 중앙값 약 4시간 56분,
    최악 6시간 44분(2026-09-14, UTC 14:24 = KST 23:24)이었다. 실행 시각의 KST 날짜를 그대로 쓰면
    지연이 KST 자정(UTC 15:00)을 넘기는 순간 그날 항목이 다음 날짜로 찍히고, 다음 날 실행이
    그것을 덮어써 **하루가 통째로 빈다** — 이 배치가 없애려던 공백이 그대로 생긴다.

    그래서 '지금 시각 이하의 가장 최근 예정 시각'을 기준으로 삼는다. 20시간이 밀려도 날짜가 맞는다.
    수동 실행은 이 함수를 쓰지 않는다 — 손으로 돌렸는데 어제 날짜가 찍히면 더 혼란스럽다.
    """
    hour, minute = (int(x) for x in str(anchor_utc).split(':'))
    now = now_utc or datetime.datetime.now(datetime.timezone.utc)
    anchor = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if anchor > now:
        anchor -= datetime.timedelta(days=1)
    return anchor.astimezone(KST).strftime('%Y-%m-%d'), now - anchor


def _arg_value(name):
    for i, a in enumerate(sys.argv):
        if a == name and i + 1 < len(sys.argv):
            return sys.argv[i + 1]
        if a.startswith(name + '='):
            return a.split('=', 1)[1]
    return None


def main():
    dry_run = '--dry-run' in sys.argv
    # 날짜는 반드시 KST 기준 — 러너는 UTC라서 그대로 쓰면 하루 밀린다
    # (script.js `_cfLocalDateKey`가 남기는 로컬 날짜와 어긋나면 같은 날이 두 건이 된다).
    anchor = _arg_value('--anchor-utc')
    delay = None
    if anchor:
        date_str, delay = scheduled_kst_date(anchor)
    else:
        date_str = datetime.datetime.now(KST).strftime('%Y-%m-%d')
    log('시작 · 기준일 %s (KST)%s%s' % (
        date_str,
        (' · 예정 %s UTC 기준 · 지연 %s' % (anchor, str(delay).split('.')[0])) if anchor else '',
        ' · dry-run' if dry_run else ''))
    # 지연이 커지면 앵커가 없을 때 날짜가 밀릴 위험 구간이므로 로그에 드러낸다.
    if delay is not None and delay > datetime.timedelta(hours=6):
        log('경고: 예약 실행이 6시간 넘게 밀렸습니다 — 앵커가 없었다면 날짜가 어긋날 수 있는 구간입니다')
    api = load_dashboard_module()
    if not getattr(api, 'YF_OK', False):
        log('yfinance를 불러오지 못했습니다')
        return 1
    try:
        run_once(api, date_str, dry_run=dry_run)
    except Exception as e:
        log('실패: %s: %s' % (type(e).__name__, e))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
