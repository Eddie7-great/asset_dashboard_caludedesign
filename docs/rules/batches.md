# GitHub Actions 배치 규칙

언제 읽나: scripts/*.py·scripts/*.mjs 배치, .github/workflows, data/etf_holdings.json·data/screener.json·data/patterns.json, 순자산·결산 배치를 고칠 때.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## ETF 구성종목 수집 — GitHub Actions 배치

브라우저 직접 fetch 는 CORS, 서버리스 경유는 KRX 왕복이 시간 제한을 넘는다 — 긴 재시도·영구 이력은 CI 가, 진입 시 조회는 인증 API 의 제한된 HTTP 소스가 맡는다.

- `.github/workflows/etf-holdings.yml` — 평일 KST 07:30(`30 22 * * 1-5` UTC) + 수동. 기준일 확인(`--due`) → 스모크(5행 미만 실패, 30행 미만 경고, 예약 실행에서 받을 ETF 가 없으면 건너뜀) → 파서 단위 테스트 → 수집 → 변경 시에만 커밋. 시크릿 `KV_REST_API_URL`/`KV_REST_API_TOKEN`, KRX 경로는 `KRX_ID`/`KRX_PW` 도(없으면 대체 소스로 조용히 통과할 수 있다).
- `scripts/collect_etf_holdings.py` — KV `assets` 의 보유 ETF. 국내: KRX 내부 JSON(`bld=dbms/MDC/STAT/standard/MDCSTAT05001`, `isuCd`=12자리 ISIN, 단축코드→ISIN `MDCSTAT04601`) → ZEROIN 전체 → 운용사 어댑터(TIGER 공식 PDF AJAX) → 네이버 → Playwright.
  - **ZEROIN 은 etfro.com 종목 JSON(`ZEROIN_JSON_URL`, `parse_etfro_json`)** — 옛 `etf.zeroin.co.kr/etf/<코드>/holdings` 는 표 없는 페이지로 301 된다. JSON 의 `weight_pct` 는 실물 합계 100% 로 다시 나눈 값이라 쓰지 않고 **평가금액 ÷ (NAV × CU 주식 수)** 로 순자산 비중을 낸다(NAV·CU 없으면 안 씀). 전 종목 공시(`policy:'all'`, 공시 수 = 종목 수)가 아니면 쓰지 않는다. FunETF·TIGER 는 GitHub 러너에서 403, KRX 는 계정 비밀번호가 만료되면 '패스워드 변경 필요'로 로그인 실패 — 그때 국내는 이 경로가 받는다. 해외: **stockanalysis(전체 바스켓일 때) → 공식 보유명세 파일 → stockanalysis(부분) → yfinance → 티커 별칭.**
  - **yfinance 를 stockanalysis 앞에 두지 않는다**(`top_holdings` 는 상위 10개뿐인데 먼저 성공하면 체인이 끊긴다). 원칙은 '완전한 출처가 먼저, 부분 출처는 폴백'.
  - **pykrx 래퍼를 쓰지 않는다**(`COMPST_ISU_CD` 를 `[3:9]` 로 잘라 US ISIN 을 망가뜨린다).
  - **파일은 빈칸 없이 쓴다**(`json.dump(..., sort_keys=True, separators=(',', ':'))`, 2026-12-02 — 내용은 예전 indent 판과 같다).
- `scripts/etf_sources.py` + `data/etf_sources/` — 운용사 공식 보유명세 파일 어댑터(1629·SPYM·DRAM). **표준 라이브러리만**(xlsx = `zipfile`+`ElementTree`, CSV = `csv`; openpyxl 금지).
  - 등록 `data/etf_sources/index.json`. 검증 하나라도 실패하면 기존 체인으로 조용히 폴백(식별자 불일치·기준일 파싱 실패·헤더 불일치·비중 합 97~103% 밖·기대 행 수 미달).
  - `coverage='full'` 의 근거는 비중이 순자산 100% 를 설명한다는 것(출처가 파일이라는 사실이 아니다).
  - 반올림 후 `0.0000%` 행은 버린다. `005930 KS` 같은 접미사는 알려진 거래소 목록일 때만 뗀다.
  - 세 상품 모두 다운로드 주소(`url`)가 있다 — `fetch_local_source` 가 새 파일을 받아 같은 검증을 거치고, 실패하면 커밋된 파일로 내려가며 `다운로드 실패 → 커밋된 파일로 폴백` 로그. SPYM = `holdings-daily-us-en-spym.xlsx`, 1629 = 노무라 `1629_brd_data.xlsx`, **DRAM 운용사는 Roundhill** — 전 상품 CSV `FilepointRoundhill.40RU.RU_Holdings_MMDDYYYY.csv` 의 `{MMDDYYYY}` 를 오늘부터 `urlLookbackDays` 일 평일로 거슬러 시도(없는 날은 HTML 404 라 검증에서 걸러짐). CSV `Date` 열은 다음 거래일이라 기준일은 그 직전 평일.
  - **수집 주기는 리밸런싱·공시에 맞춘다(모든 보유 ETF)** — `schedule_for(spec, name)`: `index.json` 값이 우선, 없으면 이름이 `액티브|ACTIVE` 면 `weekly`(그 주 월요일 기준), 그 외 `quarterly`. 한 번도 못 받은 ETF 는 `doc['attempts']` 에 마지막 시도일을 남겨 같은 기준일 안에서 다시 시도하지 않는다. `run()` 은 모든 엔트리에 주기를 찍는다. `collection_due` 가 기준일을 정하고, 그 이후의 완전한 자료(full·retained 아님)가 있으면 네트워크 없이 그대로 둔다(retained 를 켜지 않는다). 분기 상품 기준일 = max(셋째 금요일 + 7일, 전월 마지막 평일), 월간 공시는 전월 마지막 평일.
  - **월 1회 공시 상품은 `disclosure:'monthly'`**(1629) — `run()` 이 엔트리에 옮겨 적고 `etfQuality`(etf-explorer.js)·`snapshot_stale` 이 5평일 대신 `ETF_MONTHLY_DISCLOSURE_LIMIT_WEEKDAYS`(35)를 쓴다. **두 파일의 상수는 같아야 한다**(프런트가 권위).
  - **분기 리밸런싱 상품(`rebalance:'quarterly'`, SPYM·DRAM)의 신선도는 '마지막 리밸런싱 이후 자료인가'** — `asOf` 가 (셋째 금요일 + 7일) 이전이고 그날부터 5평일이 지났을 때만 지연. `ETF_REBALANCE_SETTLE_DAYS`(7)·`ETF_REBALANCE_GRACE_WEEKDAYS`(5)는 두 파일에서 같아야 하고 두 테스트가 같은 날짜표로 고정한다.
- **기초자산이 명시된 스왑(TRS)은 그 종목 노출로 센다 — `_merge_named_swaps`(DRAM `parse_roundhill_csv`) 안에서만.** 근거는 스왑 행 Identifier 첫 토큰(CUSIP/SEDOL)이 같은 표 현물 행 Identifier 와 일치하는 것. 현물에 없는 기초자산은 식별자를 코드로 남긴다. `SWP` 도 스왑. `NON_EQUITY_NAME_RE` 의 `스왑|SWAP` 제외는 그대로, 다른 어댑터로 넓히지 않는다. **총 노출이 100% 를 넘을 수 있고 재정규화하지 않는다.**
- `scripts/etf_common.py` — 코드 정규화·주식 판별·파서. 현금/채권/선물/옵션 행 제외(지수 옵션은 이름이 `INDEX` 로 끝난다), **비중은 재정규화하지 않는다**(`equityWeight` 로 주식 비중 합). 삼성전자/우선주, GOOGL/GOOG 는 합치지 않는다.
- **`coverage` 는 '전부 받았다는 근거'로 정한다** — `collect_one` 의 다섯째 값이 유일한 근거. stockanalysis 는 응답이 밝힌 전체 수 = 읽은 행 수일 때만 full, 기준일도 응답이 줄 때만. 영숫자 없는 코드(`--`)는 주식 행에서 뺀다.
- `data/etf_holdings.json` — 워크플로가 커밋하는 유일한 소스. `{asOf, etfs:{code:{name,asOf,source,equityWeight,holdings:[{t,n,w}]}}, failures:[ETF명]}`. 실패해도 직전 스냅샷 유지(그 `asOf` 가 stale 표시), 없으면 `failures` 에 이름만.
- 프런트(`cbEnsureEtfHoldings` → `cbLookThrough` → `cbLookThroughPanel`)는 이 파일만 읽고 `cache:'no-cache'` 로 재검증한다. 룩스루는 소유주별 `직접 보유 ∩ 그 소유주의 ETF 구성종목` 만(소유주끼리 교차 합산 금지). 각주는 못 받은 ETF 이름만, 전부 성공이면 각주 없음(사유 비노출).

## 종목 찾기 목록 — GitHub Actions 배치

- `.github/workflows/screener.yml` — 평일 UTC 22:45(KST 07:45, ETF 수집 15분 뒤) + 수동 + 스크립트·워크플로를 바꾼 main 푸시. 계산 규칙 테스트(`test_screener.mjs`) → 계산 → `data/screener.json` 이 바뀌었을 때만 커밋(푸시가 밀리면 rebase 후 최대 3회). 시크릿 KV 두 개·`SEC_USER_AGENT`(재무·실적)·`FMP_API_KEY`(예비) — 없으면 그 부분만 건너뛴다(추세추종은 일봉만으로 열린다). 이 파일만 바뀐 커밋은 배포하지 않는다(`vercel.json` ignoreCommand).
- `scripts/screener_build.mjs` — **판정은 화면 함수 그대로**: `pages/minervini.js` 를 통째로 vm 에 싣고(그 파일은 선언뿐이어야 한다) `mnvAnalyze`·`mnvRisk`·`trdVerdict`·`trdQuality`·`trdPrice`·`trdGraham`·`valVerdict` 를 부른다. 재무·실적은 `api/_fmp.ts`·`api/_sec.ts`, 10년 국채는 `api/macro.ts` `macroPayload(readCache())`. 규칙을 배치에 따로 적지 않는다.
  - 목록: 위키백과 `List_of_S&P_500_companies`(GICS)·`List_of_NASDAQ-100_companies`(ICB, 겹치면 S&P 쪽) → 앱 섹터 키(`SECTOR_MAP` ⊂ `SECTOR_KO`). 티커는 `-` 모양(BRK-B). 못 받으면 직전 파일의 목록, 400개 미만이면 실패.
  - 일봉: Yahoo 2년(화면 일봉과 같은 범위), 장중 봉 제외, 260봉 미만·달러 아님은 `failures`. 80% 미만이면 쓰지 않는다. 지수 ^GSPC.
  - 상대강도 순위 = `mnvWeightedPerf` 를 목록 안에서 1~99점(`rsRanks`) — 상세 화면이 `scrRsRank` 로 읽는다.
  - 실적은 '8개 통과 + 2단계' 후보만(`needsEarnings` — 실적은 판정을 관망으로 낮출 뿐) SEC `longHistory` 로.
  - **재무는 SEC 공시 계산으로 하루 `SCREENER_FUND_PER_RUN`(150)종목씩 돌아가며**(`fundQueue`: 처음 보는 종목 → 오래된 순, `SCREENER_FUND_REFRESH_DAYS` 7일(사용자 결정 2026-12-04 — 새 분기 공시가 1주 안에), 실패는 `SCREENER_FUND_RETRY_DAYS` 3일) 서버 전용 KV `scrfund:v2:<TKR>`(`{at,F,E,err}`, 120일)에 둔다. SEC 로 못 한 종목만 FMP(하루 `SCREENER_FMP_PER_RUN` 20종목, 429·키 거부면 그 실행의 FMP 만 멈춘다 — 402 는 애플 시세로 '그 종목만 거부'인지 가른다). 가격 관련 값(PER·현금 수익률·시가총액)은 매일 종가로 다시 잰다(`trdLive`).
  - 시가총액: 재무가 있으면 `trdLive`, 없으면 SEC frames `dei/EntityCommonStockSharesOutstanding` 최근 4분기 × 종가(종류주가 여럿이면 빈칸), 억 달러.
  - 파일: `{asOf(지수 마지막 봉 날짜), builtAt, universe, fundCount, failures, rows:[{t,name,sector,price,chg,mcap,trend:{v,rsRank,toPivot,eps,from52,rvol,tvRank},value?:{v,pe,peMed,fcfY,roeMin}}]}`, 빈칸 없이. 같은 실행이 차트 연습 패턴 예시 `data/patterns.json`(`buildPatterns` — `pages/chart-study.js` 의 `chsPatCfg`·`chsPatterns`·`chsPatOutcome` 를 vm 으로 그대로, `{asOf,stats:{k:{n,brk,fail,hit}},items:[{t,k,d}]}`)도 쓴다(예시가 있을 때만, 이 파일도 배포 안 함). `trend.v` 는 hold·sell 도 남긴다(상대강도 순위 때문에 모든 종목이 줄을 가진다). 매수 대기인데 `toPivot` 이 없으면 '돌파 · 거래량 약함'(VCP weak).
  - `trend.rvol` = 화면 `trdHeat(A).rvol`(소수 1자리), `trend.tvRank` = 직전 거래일 거래대금(종가 × 거래량) 목록 안 순위(`tvRanks`, 1위가 가장 큼, 거래량 없는 종목은 없음). `loadRules` 는 `chsAtr` 도 싣는다.
- **섹터 온도(사용자 결정 2026-12-06)** — 종목 찾기 추세추종 탭 맨 위 `scrHeatHtml`: `scrSectorHeat(rows)` 가 배치의 `trend.v` 를 섹터마다 센다(매수·매수 대기 / 관망 / 매도·피하기, 칸 진하기 = 섹터 안 비중), 줄 순서 = 평균 `rsRank`. 줄을 누르면 `_scrSector`(다시 누르면 전체). 새 판정 없음.

## 종목 찾기 국내 목록 — GitHub Actions 배치(사용자 결정 2026-12-06 '국내 대형주 300')

- `.github/workflows/screener-kr.yml` — 평일 UTC 07:40(KST 16:40, 장 마감 15:30 뒤) + 수동 + 스크립트·워크플로를 바꾼 main 푸시. `test_screener_kr.mjs` → 계산 → `data/screener-kr.json`·`data/screener-kr-earn.json` 이 바뀌었을 때만 커밋(최대 3회 rebase). 비밀값은 `DART_API_KEY`(실적, 없으면 실적만 건너뜀) 하나. 두 파일만 바뀐 커밋은 배포하지 않는다(`vercel.json` ignoreCommand).
- `scripts/screener_kr_build.mjs` — **판정은 미국 배치의 `loadRules`·`trendOf(…, 'KRW')`**(지수 키 `R.mnvBenchKey` → kospi), 규칙을 따로 적지 않는다. 순위 `m.stock.naver.com/api/stocks/marketValue/{KOSPI|KOSDAQ}`(코스피 4쪽·코스닥 2쪽 × 100, `stockEndType==='stock'`, 우선주 `KR_PREF_RE`·스팩 `KR_SPAC_RE` 제외) → 합쳐 시가총액(억 원) 순 300(`topUniverse`, 270 미만이면 실패). 업종 `…/industry` 79개 → 업종별 소속 → `KR_SECTOR_GROUPS` 16묶음(`krSectorGroup`, 없는 업종은 '기타'; 앱의 분류). 일봉 `fchart.stock.naver.com/sise.nhn`(EUC-KR, 500봉, 그날 UTC 0시, **오늘 봉은 KST 15:40 전이면 버림** `fchartBars`) + KOSPI(330봉 미만이면 실패), 260봉 미만은 `failures`(최근 상장), 80% 미만이면 쓰지 않는다. 상대강도는 300 안 `rsRanks`, 거래대금 순위 `tvRanks`.
  - **실적 = OpenDART(사용자 결정 2026-12-07, `scripts/dart.mjs`)** — 회사 고유번호 `corpCode.xml`(zip, 표준 라이브러리로 풂) → 단일회사 전체 재무제표 `fnlttSinglAcntAll`(보고서 하나 = 요청 하나): 올해·작년 1분기·반기·3분기·사업보고서(분기가 5개 안 되면 재작년, 3년 연평균용 한 해 전 사업보고서). 분기 = `thstrm_amount`(이번 3개월) vs `frmtrm_q_amount`(전년 같은 3개월), **4분기 = 연간 − 3분기 누계**(`thstrm_add_amount`·`frmtrm_add_amount`, derived), 3년 연평균 = 최근 사업보고서 당기 vs 한 해 전 사업보고서 `bfefrmtrm_amount`. EPS 는 기본주당이익, 순이익은 지배기업 소유주 몫 먼저, 계정은 `account_id` 끝 이름(접두사 ifrs_·ifrs-full_·dart_ 가 해마다 다름) → 없으면 계정 이름. 연결(CFS) 먼저, 연결이 없으면 별도(OFS). 결산월은 12월로 본다. 화면 모양은 미국 `secEarnings` 와 같고 `source:'DART'`, 최근 분기가 200일보다 오래면 `dart_stale`.
  - 종목마다 `SCREENER_KR_EARN_REFRESH_DAYS`(7)일에 한 번, 실패는 3일 뒤, 한 실행 `SCREENER_KR_EARN_PER_RUN`(60)종목까지(`fundQueue`), `SCREENER_KR_EARN_POOL`(5)회사씩 동시에 — GitHub 러너에서 DART 요청 하나가 평균 8초 남짓, 회사 목록 zip 은 4분(2026-12-07 실측)이라 300종목은 처음 닷새에 채워진다. 끊김·시간 초과(45초)·5xx 는 요청마다 3번까지 다시, 그래도 안 되면 그 회사만 실패(3일 뒤), 8회사 이어 실패하면 멈춤. 보관은 KV 가 아니라 `data/screener-kr-earn.json`(`{builtAt, source, rows:{코드:{at, cc(회사 고유번호 — 있으면 회사 목록을 받지 않는다), E, err}}}`, 증가율·이익률 소수 1자리) — 다음 실행이 이어 쓰고 상세 화면도 읽는다. 상태 010·011·012(키)·020(하루 한도)·800(점검)이면 그 실행의 DART 를 멈추고 나머지는 보관값. **주소에 인증키가 들어가므로 주소·응답을 로그에 남기지 않는다**(오류는 `dart_*` 이름만). 확인용 `SCREENER_KR_DRY=1`(파일 안 씀)·`SCREENER_KR_EARN_FIRST`(표본 먼저).   - **재무(가치투자, 사용자 결정 2026-12-07)** — 실적과 같은 차례에 `dartFundCompany`: 최근 사업연도 L(올해 사업보고서는 다음 해 3월이라 보통 작년) 사업보고서를 L, L−2 … L−10(2015년부터, 빠진 해에서 멈춤) 두 해 걸러 받아 해마다 값 최대 12년(그해를 다룬 가장 최근 보고서 값, **EPS 는 겹치는 해가 1.5배 넘게 다르면 액면분할로 보고 비율을 잇는다**), 실적의 첫 분기가 L 뒤 1~3분기면 그 분기 보고서(재무상태표 = 분기 말, 현금흐름 최근 12개월 = 연간 + 올해 누계 − 작년 누계), 배당 공시 `alotMatter` L·L−3·L−6·L−9(보통주 주당 현금배당, 세 해씩). 실적이 받은 보고서는 `cache` 로 다시 받지 않는다(회사당 많아야 11번 더). 차입금은 끝 이름(`DEBT_CUR_IDS`·`DEBT_LT_IDS`)으로, 표준 계정을 안 쓴 줄만 이름으로, 리스부채 제외. 주식 수 = 지배주주 순이익 ÷ 기본 EPS(최근 흑자 해), EPS 최근 12개월 = 실적 최근 4분기 합, 5년 중앙 PER = 네이버 월봉 12월 종가 ÷ 그해 EPS. 금액 억 원. 종목 찾기 '금융' 묶음은 `fin:true`. 파일 줄에 `F`(못 받으면 `ferr`, 실적은 그대로). 목록 줄 `value` 는 `valueOf(R, F, M, 종가, true)`(화면과 같은 함수), `M.kr10` = FRED `IRLTLT01KRM156N` 공개 CSV 를 배치가 직접(못 받으면 '국고채보다 나은가'만 보류), 시가총액은 네이버 값. 회사당 요청이 두 배쯤이라 워크플로 시간 80분. 차례 = 실적·재무 둘 다 있어야 성공(하나라도 없으면 3일 뒤 다시), `F` 칸이 생기기 전 줄은 맨 앞. `test_dart.mjs`.
  - 파일: `{asOf, builtAt, universe, cur:'KRW', bench:'kospi', earnCount, failures, rows:[{t(6자리), name, mkt, sector(묶음), ind(네이버 업종), price, chg, mcap(억 원), trend:{v,rsRank,toPivot,eps,from52,rvol,tvRank}}]}`. `value` 없음.
  - 이 컨테이너(Claude 세션)에서는 node fetch 가 네이버에 막혀 curl 로 받는 확인용 감싸개로만 돌려 봤다 — GitHub 러너에서는 그대로 fetch.

## 순자산 스냅샷 기록 — GitHub Actions 배치

- `.github/workflows/net-worth-snapshot.yml` — 매일 KST 16:40(`40 7 * * *` UTC) + 수동(dry-run). **이 시각을 늦추지 않는다**(예약 실행 지연이 KST 자정을 넘으면 하루가 빈다). 기록 전에 계산 대조 테스트를 먼저 통과시킨다. 시크릿 KV 두 개. 리포에 커밋하지 않고 운영 KV `ext_data` 를 직접 쓴다(`contents: read`).
- `scripts/net_worth_snapshot.py` — KV `assets`·`ext_data` 를 읽어 시세 갱신 후 오늘 항목 기록.
  - 시세는 `api/dashboard.py` 를 import 해 쓴다(중복 구현 금지). 시장 판정은 저장된 `grp`/`cur`(`isdigit()` 규칙은 `0117V0` 을 오인). 출처는 앱과 같다(`naver_last_close`·`naver_fx`·`naver_gold_close`·`crypto_krw`).
  - 쓰기는 `api/kv.ts` 와 같은 CAS, 충돌 시 최대 3회 재시도.
  - 시세를 못 받은 종목은 저장된 직전 값 유지. USD 환율 실패면 기록하지 않는다.
  - 날짜는 KST. **예약 실행은 직전 예정 시각(UTC 07:40)의 KST 날짜**(`scheduled_kst_date`, 예약 실행에만 `--anchor-utc 07:40`), 수동은 현재 KST 날짜. `build_entry` 는 날짜를 인자로 받는다.
