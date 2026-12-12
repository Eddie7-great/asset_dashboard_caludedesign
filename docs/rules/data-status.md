# 데이터 상태·내보내기·시세/저장 경로 규칙

언제 읽나: 데이터 상태 창·CSV 내보내기·시세 출처·저장 실패 되돌리기.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 데이터 상태·내보내기·시세/저장 경로

- **`/api/stock-price?tickers=` 는 한 종목이어도 `{result:{…}}`**(평탄한 응답은 `ticker=` 만). 화면도 평탄한 응답을 버리지 않는다.
- **시세 단일 기준(사용자 결정) — 앱과 배치가 같은 출처·규칙.** 국내 = 네이버 일별 시세의 직전 **KRX 공식 종가**(`pickLastClose` ↔ `pick_last_close`, 평일 KST 15:40 전 오늘 제외 — 아래 '공식 종가'). 환율 = 네이버 하나은행 매매기준율 USD·JPY(100엔)·AUD(`getExchangeRates` ↔ `naver_fx`) — **셋 다 받았을 때만**, 아니면 통째로 예전 출처(ExchangeRate-API/open.er-api, Python yfinance). 금 = 네이버 국내 금(KRX 99.99%, 원/g, `M04020000`), 장중에는 전일 종가(`naverGoldClose` ↔ `naver_gold_close`), 실패면 GC=F × 환율. 가상화폐 = 업비트 원화(`KRW-<심볼>`) → 빗썸 원화 → Yahoo 달러(`cryptoKrwQuote` ↔ `crypto_krw`); 원화 시세는 `currency:'KRW'` 로 오고 화면(`_quoteToItemCur`)·배치(`crypto_price_in_item_cur`)가 **같은 환율로 나눠** 종목 통화로 넣는다. 해외 주식 Yahoo, 장중 봉 버림(`yahooCompletedCloses`, `meta.currentTradingPeriod.regular`). GitHub 러너에서는 업비트 DNS 가 안 풀려 배치 코인은 빗썸이 된다. 15:40·날짜표는 `test_price_fallbacks.mjs`·`test_market_sources.py`.
- **새로고침 도중의 중간 시세를 그리지 않는다** — ready 상태 재로드(`loadAssetsFromKV`)는 같은 행의 세션 시세(`curP`·`prevP`·`dayP`·`_priceStale`)를 `_carryLivePriceFields` 로 이어 싣고, 국내 시세가 뒤따르면 `liveRefresh({render:false})` 로 첫 그리기를 건너뛴다.
- **`/api/price` 는 환율·금 실패를 `null` 로**(`rates.USD/JPY/AUD/USDJPY/GOLD_G_KRW`), 폴백 상수(`1380`·`150_000`)를 넣지 않는다. `_applyLiveRates` 는 유한 양수만 반영, 금 시세를 못 받으면 금 행 `_priceStale`(다음 수신에 끔). **시세 요청이 통째로 실패해도**(모든 묶음 실패 → `liveRefresh` catch) 주식·코인·금에 `_priceStale` 을 붙인다(2026-12-10 — 안 붙이면 보유 '모두 오늘 가격'·홈 확인할 것에서 빠짐), 국내 종목은 뒤따르는 네이버 시세가 끈다.
- **KRX 단축코드 `^[0-9][0-9A-Z]{5}$`**(`confirmManualStock`, `KR_SHORT_CODE_RE`).
- **단일 구현:** 원화 환산 `curRate(cur)`, 가격 표기 `fmtPriceNative(price,cur)`, 이스케이프 `escHtml`(`_cfEsc`·`holdingsEsc`·`cbEsc` 는 별칭). 호출부에 `RATES.USD||1380` 같은 숫자 금지. 날짜 키는 `finLocalDateKey`(script.js 내부 `_cfLocalDateKey`) 둘뿐.
- **저장 실패는 '마지막으로 원격과 같았던 상태'로 되돌린다** — `_assetsLastGood`·`_extLastGood` → 메모리·localStorage 복원 → `_rerenderAfterRevert()`·경고 알림(`showSaveError` → `showToast(…,{kind:'warn',key:'kv-save'})`, 떠 있는 되돌리기 알림은 닫는다 — 되돌린 뒤 '되돌리기'를 누르면 옛 상태를 다시 쓴다. 이미 되돌렸으므로 '다시 시도' 버튼은 두지 않는다). 호출부마다 백업을 뜨지 않는다. 되돌리지 않는 경우: 409·로드 전 차단, 같은 키의 더 새 저장 대기(`_kvWriteQueues`), 원격이 빈 경우. **시세 필드와 `_netWorthHistory` 는 되돌리지 않는다.** ext_data 새 필드는 `_extSnapshot`/`_extRestore` 에도.
- 인증 필요한 API 는 `authFetch`.
- **내보내기(CSV)는 데이터 상태 하단 `finExportPanelHtml`** — `finExportSets` 여섯 묶음(보유 종목·현금 흐름·실현손익·투자자산 일별·증여 기록장·양도세 확인표), 메모리에서 바로 파일(서버 안 감). 값은 `cbRow`·`finSnapshotInvestment`, 미상·없음은 빈칸. `finCsvCell` 은 `= + - @` 로 시작하는 **글자** 칸에 작은따옴표, 파일 앞 BOM. **금액 가리기 중에는 내보내지 않는다.** `test_export_csv.mjs`.
- **양도세 확인표 `finTaxFilingRows`** — 신고서가 아니라 대조용. 일반 계좌 해외 기록만, 연도(최근 먼저) × 소유주(`OWNERS` 순): '해외 매도' 줄 → 합계 · 기본공제 · 과세표준 · 예상 세액, **합계는 `cbTaxSummary(그해 기록, null, [], 'YYYY-12')` 그대로**. 부양가족은 '부양가족 소득금액 확인' 줄. 버튼 건수 = 매도 줄 수. 세금 함수 없으면 빈 표.
- 데이터 상태는 시세 미조회 종목을 나열하고 재시도·티커/통화 확인·증권사 대조를 안내한다. 요청 성공을 실시간 거래소 자료로 해석하지 않는다. 안내는 짧게. **출처 이름은 시세 단일 기준과 맞춘다**(시세 '국내 네이버(장중 지금 가격) · 해외 Yahoo 직전 종가 · 코인 업비트', 배당 'KRX · Yahoo · 네이버 증권', 환율·금 '네이버(하나은행 고시) · KRX 금시장') — `finDataStatusRows` 는 출처를 코드의 `defaults` 에서 가져온다.
- **상승·하락 색을 빨강·파랑으로 바꾸는 옵션은 없다** — `--up`/`--dn` 이 상태색이기도 하다. 하려면 토큰부터 나눈다.
- 휴대폰 다듬기는 workspace-ui.css '휴대폰 화면 다듬기' 블록(공통 블록 앞). `test_mobile_polish.mjs`.
- `test_price_fallbacks.mjs`·`test_data_loading_state.mjs`·`test_xss_contracts.mjs`·`test_ticker_chunking.mjs`.
- **국내 시세 시간 규칙(사용자 결정 2026-12-11)** — `api/stock-price.js` 는 장중(평일 KST 09:00~15:40, `marketOpenNow`)이고 네이버 일별 시세에 오늘 줄이 있으면 오늘 줄의 지금 가격을 `price`, 전 거래일 종가를 `prevClose` 로 주고 `live:true`(`pickLivePrice`). 그 밖(09:00 전·15:40 뒤·주말·휴장)은 직전 종가 `pickLastClose` — 배치 `naver_last_close` 와 같은 결과여야 하므로 `pickLastClose` 는 장중 값을 쓰지 않는다. 화면은 `i._priceLive` 로 머리줄을 '국내 장중 지금 가격 · 해외 전일 종가'(`cbPriceBasis`)로 바꾼다. 해외(Yahoo)는 장중 값을 쓰지 않는다(완료된 봉). 매일 기록의 오늘 값은 앱이 장중 값으로 미리 써도 16:40 배치가 종가로 덮는다.
- **국내 공식 종가(사용자 결정 2026-12-12 '공식종가를 기준으로')** — 네이버 일별 줄의 `closePrice` 는 넥스트레이드 시간외(15:40~20:00)까지 섞인 마지막 가격이라 NXT 에서도 거래되는 개별 종목은 KRX 종가와 다르다(ETF 는 같다). **그 가격을 종가로 쓰지 않는다.** 전일비(`compareToPreviousClosePrice`)는 KRX 공식 전일 종가와 견준 값이므로 그 전 거래일 종가 = '줄 가격 − 전일비'(`officialPrevClose` ↔ `_official_prev_close`, 장중 `prevClose` 도 이것 — 네이버 화면 등락과 같다). 마지막 거래일 뒤에 줄이 없으면(마감 뒤·주말·휴장) 그 날 15:30 분봉 하나를 더 받는다(`closeBarDateNeeded`·`pickCloseBar` ↔ `close_bar_date_needed`·`pick_close_bar`, `api.stock.naver.com/chart/domestic/item/{code}/minute` 15:20~15:39). 15:30 봉이 그 구간의 마지막일 때만 쓴다(수능 날처럼 늦게 끝나면 null). 둘 다 못 구하면 줄 가격 + `official:false` 와 로그(지어내지 않는다).
