# ETF 탐색 화면 규칙

언제 읽나: ETF 속 종목(etf2)·룩스루·etf-explorer.js.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## ETF 탐색

- `etf-explorer.js` 는 `cobalt.js` 앞. 탐색 화면은 재무 기록을 쓰지 않는다.
- **진입·수동 갱신 때** 게시 스냅샷을 재검증하고, 인증된 no-store API 로 **주기상 믿을 수 없는(`etfQuality(...).reliable === false`) 보유 ETF 만** 조회(최신이면 '주기상 최신 · 원본 조회 생략'). 행별 재확인은 그 ETF. 제한된 HTTP 어댑터만(국내 FunETF → 알려진 TIME → Zeroin 한 번, 해외 지원 운용사 → stockanalysis), 긴 KRX·브라우저 재시도 없음. 동시 2개, 이전 진입의 늦은 응답 무시, 대체된 요청이 로딩에 갇히지 않는다. 실패·더 오래된 날짜·기준일 없는/부분 회귀는 마지막 정상 관측을 덮지 않는다. 최근 시도와 구성 asOf 를 따로, 실시간 관측은 세션에만. 출처 시도는 `role="status"` 줄. '자료 다시 확인' 버튼 없음(`CB_VIEWS` 가 `etfRefreshOnOpen()` 호출).
- 국내 FunETF: 상품 ID 는 공개 카탈로그, 페이지 `etfPdfYmd`, 식별자·행 수 대조, NAV 비중 유지, 잘못되거나 매핑 안 된 양수 주식 행 거부. 월간 상위 종목 대체·100% 정규화 금지. 실패하면 운용사/KRX 경로. 미국 기호 KR·KRC 는 주식.
- **구성종목·비중 변화는 한 표 `종목 | 비중 | 변화`**(칸 `minmax(0,1fr) 54px 56px` — '변화'는 오른쪽 여백 14px(정렬 화살표 자리)를 빼고도 '+1.16p' 가 들어가야 머리글 끝과 맞는다, 2026-12-09)(`_etfMode` 없음). 변화는 `etfCompareSnapshots` 결과를 티커 Map 으로, 없으면 `—`. 비중 내림차순. '비교 기준' 드롭다운은 `.etf-filters` 줄(이력 없으면 없음). `편입`·`편출` 라벨만. 가로 비중 차트(3D 교체 금지). 긴 목록은 압축 페이지 나눔.
- **'직접 보유' 판정은 `cbDirectStockMap(ownerFilter)` 하나.** `cbLookThrough`·`etfExposure` 는 리팩터링하지 않는다. 잠정이면 겹침 0 을 '없음'으로 단정하지 않는다.
- **맨 위 = 고르기 카드 `.etf-pick` + 숫자 카드 3장 `.etf-kpi`(평가액·평가손익·보유 수량) 한 줄 `.etf-top`.** 1280px 아래 고르기 카드 한 줄 전체(네 칸 한 줄이면 숫자 카드가 170px 로 줄어 평가손익이 잘렸다 — 2026-12-09), 769~860px 와 휴대폰은 숫자 카드 2열. 그 아래 세 카드 줄(`.etf-layout`)은 1100px 아래 한 단(세 칸이면 '직접 보유 겹침' 티커가 'AA…'로 잘렸다). `etfFundStats`/`etfPortfolioPct`(평균단가 = Σ매입금액/Σ수량 원화, 분모 = `etfExposureHtml` 각주와 같은 소유주 합계). `.etf-toolbar`·`.etf-fund-*` 를 다시 만들지 않는다(`test_mobile_polish.mjs`).
- 점검 ETF 위젯은 하단(`.etf-network` 뒤 `.etf-method` 앞), 행은 이름과 한 줄 사유(`q.label` · 기준일). 경고를 성공으로 바꾸지 않는다.
- 소유주 필터 재클릭 = 전체, 구성종목 재클릭 = 해제. **소유주 노출 카드 전체가 버튼 → '금액·ETF별 계산' 창(`etfExpOpen(owner)`·`etfExpClose`, `.modal-overlay` + `role="dialog"`)을 `#etf-exp-pop-host`(유리판 밖)에 그린다**(`backdrop-filter` 판 안이면 `position:fixed` 가 갇힌다). 닫기 규칙은 다른 창과 같다. 국내·일본은 회사명, 미국은 티커가 주값(`etfIdentityHtml`, `etfIdentity(...).kr`·`.jp`), 회사명은 `title`. 일본(숫자 4자리)은 `stockShortName`(core/data.js `STOCK_SHORT_NAMES`, 짧은 한국어 이름) → 없으면 영어 공시 이름에서 법인 꼬리를 뗀 이름(`etfJpCleanName`)(2026-12-07 Eddie 요청). 이웃 카드 같은 높이.
- **소유주 노출:** 분모 = 그 소유주의 투자 포트폴리오(주식/ETF·가상화폐·금·현금). ETF 값은 한 번만, 간접 = ETF 값 × 공시 주식 비중. 직접/간접 몫을 100% 로 따로. 소유주 안에서만 계좌를 합친다. 불완전/유지/날짜 없음을 확인된 0 과 구분. 리스크의 직접-교집합 규칙은 바꾸지 않는다.
- **주식 비중 합이 100% 를 넘으면 숫자 옆에서 설명**(자르거나 재정규화하지 않음, `etfWeightSum` 단일 출처).
- **자료 품질:** 수집 성공 ≠ 완전·신선. 주식 비중 빠진 KRX 행은 다음 출처로, 현금·MMF·파생은 룩스루 제외. TIME·Invesco 는 실제 구성 기준일, 날짜 없는 상위 종목은 부분, fetchedAt 은 asOf 가 아니다. ETF 마다 스냅샷 최대 30개, 같은 날짜 정정은 교체, 오래된 응답은 새 것을 덮지 않고, 실패는 `retained=true` 로 유지. 같은 출처의 전체 목록만 편입·편출을 증명, 부분 목록은 공통 티커만 비교. 비중 변화는 가격 효과 포함.
- **신선도:** 엔트리의 주기를 따른다 — 월간 공시 35평일, 주간 7평일, 분기는 최근 정착일보다 앞서고 5평일 지났을 때만 지연. 주기 없는 엔트리는 액티브 2·그 외 5평일. 휴일은 모델링하지 않는다. 날짜 미상·부분·유지 자료는 ETF 중복·전체 리스크를 잠정으로. `etfQuality` 가 권위, `snapshot_stale` 이 따른다. 예약 수집은 경고도 확인한다.
- **QLD:** 날짜 있는 완전한 운용사 표의 현물 주식 NAV 비중만(스왑·MMF·자리표시자 제외), 잘린 표는 부분 출처로, 목표 레버리지로 추정하지 않는다. 예외: **단일 기초자산 레버리지 ETF**(`T-REX 2X Long BMNR`) — `cbSyntheticEtfHoldings` 가 그 종목을 배수로 푼다(단일 종목 운용사 + 지수 기호가 아닐 때만, 인버스는 안 풂).
- 정기 수집은 평일 UTC 22:30 한 번, `fetchedAt`·`lastAttempt`·최상위 수집일만 바뀐 실행은 파일을 건드리지 않는다. `vercel.json` 은 그 파일만 바뀐 배포를 건너뛰므로 화면은 GitHub raw 주소를 먼저, 배포 사본을 폴백으로 읽는다(CSP `connect-src` 에 raw 호스트 유지).
- `test_etf_explorer.mjs`·`test_etf_live.mjs`·`test_lookthrough_owner_scope.mjs`.
- **글 속 종목 이름은 표의 주값과 같게(`etfIdentityLabel`, 2026-12-10)** — 국내·일본 = 회사명, 미국 = 티커(제목 'AAPL · 소유주별 포트폴리오 비중'). 예전 제목만 공시 이름(APPLE INC)이었다. 출처 줄 수집·시도 시각은 이 기기 시각 'YYYY-MM-DD HH:MM'(`etfLocalTime`, 날짜만 적힌 값은 그대로). 휴대폰 표 '변화' 칸은 60px(내용이 칸 여백까지 넘쳐 머리글과 8px 어긋났다).
