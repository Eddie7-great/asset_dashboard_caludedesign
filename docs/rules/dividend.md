# 배당 화면 규칙

언제 읽나: 배당 화면·배당 일정·배당 조회.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 배당

- **국내 배당 셋째 출처 네이버(`parseNaverDividend`)** — `m.stock.naver.com/api/stock/{code}/integration` 의 주식 '주당배당금'·'배당수익률', ETF '최근 1년 분배율 × 전일 종가'. pykrx·Yahoo 가 실패·0 일 때만, 해외 아님. `cycle:''`·`months:[]`·`source:'naver'` — 화면은 내장 배당표 주기 먼저, 없으면 기본 지급월. 주기를 모를 때 1회 지급액은 실제 나눌 지급월 수로(`_fetchDivDataOnce` 의 `payMonths`). 주기 칸은 '추정' + 말풍선. 형식이 어긋난 응답은 버린다.
- **배당 표 9칸 격자 — 소유주·국기·종목·연간 수입·배당세·배당 비중·내 매입가 대비·시가수익률·주기(사용자 결정).** 보유 수량·주당 배당·배당성장·배당락은 줄을 누르면 펼친다(`.cb-div-more`, `role="button"`·`aria-expanded`, `_cbDivOpen` — `cbResetViewState` 가 비움, 포커스 `cbRestoreFilterFocus('cb-divm','data-div-key',…)`, `grid-column:3/-1`). 'YoC' 는 '내 매입가 대비 배당률'(약어는 말풍선만). '종목' 머리글 `span 2`. 휴대폰 5칸. 1600px 미만 티커는 이름 아래.
- **배당 = 맨 위 한 카드(`cbDivHeroHtml`, 사용자 결정 2026-12-02) → 종목 표 → 세금 카드들.** 카드 = 큰 합계 '1년 배당 예상 · 세전/세후 · 지금 보유 기준'(`divAnnual`, `data-count-up`) + 사실 네 줄(한 달 평균·내 매입가 대비·상위 3종목 몫·평균 배당성장률 — 값은 예전 숫자 카드 그대로, 근거는 말풍선) + '다음 입금'(`cbUpcomingDividendSchedule` 의 첫 비경계 일정, 확정 날짜는 진하게·'경'은 추정, 미국 날짜 하루 늦을 수 있다는 말풍선) + 12달 막대(`cbDivMonthsHtml`). 옛 숫자 카드 6장(`.cb-div-summary-*`)·TOP 3 카드·'향후 90일 일정' 카드는 다시 넣지 않는다(90일 일정은 '날짜별 일정 보기 ›' = `cbGoCalendar` 로). **종목 표는 처음 `DIV_TABLE_FOLD`(10)줄, '전체 N종목 보기 ▾'(`cbDivFold`·`cbDivFoldBtn`·`_cbDivShowAll`, 달을 골랐으면 그 달 종목 전부, 화면 이동 때 접힘).**
- **소유주별 예상 배당세는 금융소득 근접도 카드 안(사용자 결정)** — `cbDivOwnerTaxHtml(o)` 가 `cbDivTaxAllocate` 합만, 제목 줄에 가구 합계. 별도 카드·소계 줄 금지.
- **배당성장률 `cbDivGrowthFromEvents(events, today)` 하나** — 완결 연도 연평균(5 → 3년 → 확보 구간), 반쪽 첫해 제외, 부족하면 TTM(`basis:'ttm'`, 직전 12개월이 꽉 찬 경우). `insufficient`·`none`·`missing` 은 숫자 없이 `cbDivGrowthTip` 이 이유를.
- **배당 날짜는 `divPayBusinessDay(y,m0,day)`(core/stock-search.js)로 국내 은행 영업일에**(다음 영업일, 달을 넘으면 직전). 그 전에 `divPayDateFor(d,y,m0)` 가 공시 지급일(`payDates`)을 찾고, 있으면 확정(`exact:true`, 'M월 D일'), 없으면 최빈 `payDay` 추정('M월 D일경'). 다음 입금·홈 2주·일정·`_divPayDateStr` 이 모두 거친다.
- **지급월·지급일은 입금일 기준(사용자 결정 '2번').** `yahooDiv` 가 `paySource`: 미국 = stockanalysis 공시 지급일(`stockanalysisPay` → `parseStockanalysisDividends` → `summarizePayDates`, `payDates` 최대 24개, 6초, 실패면 `'ex-date'`), 국내 ETF(`instrumentType==='ETF'`) = 배당락 + 3평일(`addWeekdays`, `'kr-etf-rule'`), 국내 개별주는 배당락 기준. `months` 도 지급월. `_normalizePyDividendInfo` 는 지급일 기준이면 Python 값으로 덮지 않는다. 미국 날짜라 하루 늦을 수 있다는 안내를 '다음 입금' 말풍선에. **Yahoo crumb·쿠키 우회 금지.**
- 배당 카드의 '날짜별 일정 보기'·홈 '앞으로 2주'·적립식 '앞으로 10일' 머리줄의 '일정 보기'는 `cbGoCalendar(owner)` → `cal2`(enum 밖이면 '전체').
- 배당 일정(다음 입금·홈 2주·일정 화면)은 과거 패턴 × 현재 보유의 추정 — 반복 payDay 를 정확하다고 쓰지 않고, 날짜 미상은 걸치는 달로, 15일을 지어내지 않는다. 세전 추정임을 밝힌다.
- **12달 막대 `cbDivMonthsHtml(cal, nowMonth)` 는 HTML 버튼 12개(`.cb-divm-cal`, `role="group"`)** — 막대 높이 = 그 달 금액 ÷ 최대 달 × 96px, **막대 위 금액은 모든 달**(`cbDivShortWon` = `shortWon`, 0 이면 비움·버튼 `disabled`), 달 이름 아래 받는 종목(소유주 색 점 + `cbDivMonthName` — 미국 티커·한국·일본 이름, 3개 + '그 밖 N'). 누르면 `cbDivMonthPick` 으로 표가 그 달 종목만(`aria-pressed`, 다른 달은 옅게), 호버 설명 상자 `cbDivBarHover`. **빗금은 올해 그래프의 이번 달부터만**(`is-future`, 이번 달 `is-now` 강조), 안내 '12달 모두 추정'. **막대 색 `--div-bar`**(라이트 `#3f63c9`·다크 `#7d9bf0`; `--up` 을 빌리지 않는다). 휴대폰은 같은 값의 세로 목록 `.cb-divm-list`. 옛 SVG(`cbDivCalendarSvg`·`cbDivAxisLab`)는 없앴다.
- **작년 실제 입금(사용자 결정 2026-12-06)** — 올해 그래프에서만 `cbDivPrevYear` 가 `reportDividendYear(작년)`(현금 흐름 '배당금' 기록, 세후)을 막대 뒤 점선 테두리(`.cb-divm-ghost`, 같은 눈금)로, 기록이 없으면 안 그림. **▲▼ % 는 세후 기준에서만**(세전에서는 '세후 기준에서 보입니다'). 금액 글자는 더 높은 쪽 위로. 범례 `.cb-divm-legend`(휴대폰 숨김).
- **dashboard.py 의 pykrx 호출은 모두 `_krx_usable()` 관문**(`get_dividends`·`get_prices`·`get_benchmark`·`_update_kr_ticker_cache`). `PYKRX_OK` 아니거나 `KRX_ID`/`KRX_PW` 없으면 KRX 0회(로그 한 줄), 있으면 `KRX_PROBE_TICKER`(005930) 최근 `KRX_PROBE_WINDOW_DAYS`(14일) 시세가 비어 있지 않을 때만, 판정은 `KRX_PROBE_TTL_SECONDS`(10분). **새 pykrx 호출을 `if PYKRX_OK:` 로 두지 않는다**(ast 테스트). 벤치마크는 보완할 국내 종목이 있을 때만 관문을 부른다.
- **`get_dividends` 는 yfinance 를 부르지 않는다** — 국내는 관문이 참일 때만 '수익률 × 직전 종가, 12월 가정', 아니면 미조회. 해외는 늘 미조회, `fetchPyDividends` 는 국내만 보낸다. Vercel 의 `KRX_ID`/`KRX_PW` 는 선택. 배당 조회에 yfinance 를 다시 넣지 않는다(테스트).
- `fetchPyDividends` 는 `PY_DIVIDEND_TICKER_LIMIT`(20)씩. `test_dashboard_krx_gate.py`·`test_ticker_chunking.mjs`.
