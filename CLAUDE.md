# CLAUDE.md

이 문서는 **모든 작업에 필요한 것만** 담는다(2026-12-06 Eddie '토큰 소모 과하지 않게' — 화면·서버·배치별 자세한 규칙은 `docs/rules/` 로 옮겼다). 일을 시작하면 아래 '어디를 고칠 때 무엇을 읽나' 표에서 해당 파일을 **먼저 읽고** 그 규칙을 따른다 — 이 문서에 없다고 규칙이 없는 것이 아니다. 규칙이 생긴 이유·사고 경위는 `docs/claude-history.md`(날짜별, 맨 위가 최신), 증상 중심 판본은 `docs/invariants.md`, 사용자가 고른 결정은 `docs/decisions.md` 한 표. 나누기 전의 한 파일 판본은 커밋 `692c8fa` 의 `CLAUDE.md`(`git show 692c8fa:CLAUDE.md`).

- 규칙을 바꾸면 `docs/rules/` 의 해당 파일·절을 고치고(날짜 절을 위에 덧붙이지 않는다), 아래 '꼭 지킬 공통 규칙' 요약이 달라지면 이 문서도 고친다. 바뀐 이유는 `docs/claude-history.md` 맨 위에 새 절로, 새 불변조건은 `docs/invariants.md` 도 같은 커밋에서.
- 사용자와 일하는 방식: 화면이 바뀌는 일은 시안(캡처)을 먼저 보여 주고 고르게 하고, 결과는 라이트·다크 두 테마 전후 캡처로 보여 주며(검수 순서·캡처 도구는 스킬 `.claude/skills/screen-review/SKILL.md`), 병합·배포는 사용자가 말할 때만 한다. 사용자가 새로 고른 것은 `docs/decisions.md` 표 맨 위에 한 줄(같은 커밋에서 해당 규칙 파일도).
- '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.
- 이 문서와 `docs/rules/` 는 짧게 유지한다 — 경위·예전 모습은 history 로, 규칙에는 '지금 지킬 것'만.

## Commands

빌드 단계 없는 Vercel 단일 페이지 앱이다.

- `vercel dev` — http://localhost:3000 에서 정적 파일 + `api/` 함수. `start-server.bat` 은 Windows 도우미.
- `npm install` — 함수용(`axios`, `cheerio`)·테스트용(`cheerio`, `typescript`, `@types/node`). `@vercel/node` 없음 — 요청/응답 타입은 `api/_types.ts`(`ApiRequest`/`ApiResponse`). CI 는 `npm ci --ignore-scripts` 라 `package-lock.json` 을 `package.json` 과 맞춘다.
- `npm test` — 품질 게이트(`scripts/tests/run_all.mjs`): 모든 `.js`/`.mjs` `node --check` → `tsc --noEmit` → `scripts/tests/test_*.mjs` → `test_*.py`. **CI(`.github/workflows/quality.yml`, main push·모든 PR)가 이것을 돌리니 푸시 전에 돌린다.** 파일 하나만도 된다(`node scripts/tests/test_risk_page.mjs`). JS 테스트는 소스를 글자로 읽어 함수를 `vm.runInContext` 로 꺼내 손으로 만든 입력으로 값과 HTML 을 검사한다 — 렌더 함수를 고치면 돌리고, 새 함수를 꺼내면 그것이 쓰는 상수도 넣어 준다.
- `pip install -r requirements.txt` — `api/dashboard.py` 용(`yfinance`, `pykrx`, `pandas`). import 실패 시 해당 응답이 `'미조회'`. 배치는 `uv.lock`(`uv sync --frozen`)을 쓴다.
- `vercel.json` 의 함수별 `maxDuration`(auth 5, kv 10, get-stock·stock-price 15, price 30, dashboard.py 60)을 지킨다. 보안 헤더도 여기 있다 — `index.html` 에 CDN 을 더하면 CSP `script-src` 도 고친다.

## 구조

### Frontend — vanilla JS SPA (프레임워크·번들러 없음)

- 스크립트 순서는 아래 줄. `cobalt.js` 는 `switchView`, `changeOwner`, `saveAssetsToKV`, `loadAssetsFromKV`, `loadExtDataFromKV`, `fetchDivData`, `setTheme`, `liveRefresh`, `refreshPyData` 를 감싸 활성 화면을 다시 그리고 신선도를 찍는다. `CB_VIEWS` 가 앞 파일의 렌더 함수를 참조하므로 맨 뒤에 로드한다.
- 화면 = `index.html` 의 `<div id="view-*">` 형제들, `switchView(viewId)` 가 `.active` 를 바꾼다(구성원별 `fam2` 는 2026-12-10 없앴다 — 옛 주소는 보유 종목). 새 화면 = 뷰/컨테이너 + `CB_VIEWS` 렌더러 + `APP_NAV` 가족 항목. 상위 메뉴는 8개를 유지한다. 레거시 화면 설명은 `CB_LEGACY_SUB`.
- 예전 `script.js` 는 `core/*.js` 13개 + `script.js` 로 이어서 잘랐다 — 이 문서의 'script.js 의 X' 는 그 조각들 어딘가를 뜻한다. 공유 전역은 진짜 `window.` 전역(`pfolioData`, `currentOwner`, `_bubbleOwner`, `_divDataCache`, `RATES`, `benchData`, `divHistory`, `_netWorthHistory`, `_balanceSheet`, `_targetAlloc`, `goalData` 등)이고 모듈 시스템이 없어 순서가 중요하다.
- 차트: 차트 라이브러리는 **Plotly 2.26.0(비중 지도 트리맵 `renderBubbleChart`, CDN + SRI)뿐**이다. Chart.js 는 없앴다 — 다시 들이려면 CDN 을 `CDN_GLOBALS`(test_layout_guards.mjs)에 등록하고 사용부를 `typeof` 로 가드한다. 코발트 화면은 인라인 SVG(`cbMultiLineSvg`, `finNwChartSvg` 등)와 HTML 막대만 쓴다(innerHTML 재렌더라 차트 인스턴스 수명 관리를 피한다). 지표 칸 작은 그림은 `cbViz*`, 표 숫자 옆 막대는 `cbBarCell` 한 벌(`docs/rules/ui-common.md`). `cdnjs.cloudflare.com` 은 pdf.js(거래내역 올리기) 때문에 CSP 에 남는다.
- 영구 상태는 Upstash Redis(KV) — `getKV`/`setKV` → 서버 프록시 `api/kv.ts`(자격 증명은 Vercel env `KV_REST_API_URL`·`KV_REST_API_TOKEN`, 클라이언트에 없음). `localStorage` 는 짧은 캐시(`divCache_<YYYY-MM-DD>`, `cfData` 등)만.
- **스크립트 순서:** `tax-rules.js` → `core/data.js` → `core/dividend.js` → `core/stored-data.js` → `core/transfers.js` → `core/ui-shell.js` → `core/stock-search.js` → `core/holdings.js` → `core/cashflow.js` → `core/live-prices.js` → `core/ext-data.js` → `core/auth-boot.js` → `core/startup.js` → `core/bubble.js` → `script.js` → `finance.js` → `navigation.js` → `simulator.js` → `etf-explorer.js` → `workspace-pages.js` → `pages/performance.js` → `pages/risk.js` → `pages/dividend.js` → `pages/gift.js` → `pages/tax.js` → `pages/dca.js` → `pages/chart-study.js` → `pages/minervini.js` → `pages/bank-import.js` → `cobalt.js`. 새 모듈은 코발트가 렌더할 때까지 함수만 정의한다.
- **`core/*.js` + `script.js` 는 예전 한 파일을 순서대로 자른 조각이다** — 이으면 예전 파일과 같다. 나눈 뒤에는 함수가 파일 전체로 끌어올려지지 않으므로 **조각의 함수 밖 코드는 앞 조각이나 자기 조각의 이름만** 쓴다(함수 안은 괜찮다). 조각끼리 같은 이름(function 포함)을 두 번 선언하지 않는다. 테스트는 `readSource('script.js')`(Python 은 `read_js_source`)로 이어 읽는다. 새 조각은 index.html 과 `SOURCE_PARTS['script.js']` 에 같은 순서로. `test_source_split.mjs`.
- **화면 렌더러는 `pages/*.js`**(performance·risk·dividend·gift·tax·dca·chart-study·minervini·bank-import). cobalt.js 에는 공통 상태·헬퍼·ETF 룩스루·SVG·홈·라우팅만. **pages 파일의 함수 밖 코드에서 cobalt.js 의 `let`/`const` 를 쓰지 않고, 파일끼리 같은 `let`/`const` 이름을 선언하지 않는다.** 테스트는 `readSource('cobalt.js')`(scripts/tests/_source.mjs). 새 파일은 index.html 과 `SOURCE_PARTS` 에. CSS 순서 `style.css` → `workspace-ui.css` → `etf-explorer.css`.

### Backend — `api/` 의 Vercel 서버리스 함수(자세히 `docs/rules/backend.md`)

각 파일은 독립 핸들러이고 서로 HTTP 로만 부른다. 밑줄 파일(`_types.ts`·`_fmp.ts`·`_sec.ts`·`_nasdaq.ts`)은 함수가 아니다. `dashboard.py`(시세·배당·벤치마크·ETF, yfinance·pykrx) · `price.ts`(시세·배당·일봉·재무·실적·차트 이벤트) · `get-stock.ts`(검색) · `stock-price.js`(국내 시세, 네이버) · `macro.ts`(FRED 14지표 + 경제 이벤트 일정 + 한국은행 ECOS 기준금리·CPI, 브라우저는 KV 만 읽음) · `kv.ts`(KV 프록시 + CAS, 409/428) · `auth.ts`(세션 쿠키, fail-closed). 배치(GitHub Actions)는 `docs/rules/batches.md` — ETF 구성종목·종목 찾기 목록(미국·국내 대형주 300)·순자산/결산 기록.

## 어디를 고칠 때 무엇을 읽나

| 고치는 것 | 먼저 읽을 파일 |
|---|---|
| CSS·테마·글자·버튼·움직임, 메뉴·보기 전환·사이드바·로그인·로딩, 표·입력·정렬·빈 화면 (화면을 바꾸는 일이면 거의 늘) | `docs/rules/ui-common.md` |
| 금액·환율·배당 계산·세금 엔진·순자산 기록·KV 저장·새로고침·소유주 필터·데이터 상태 판정 | `docs/rules/domain.md` |
| 홈·프로 대시보드 틀(`cbPro*`) | `docs/rules/home.md` |
| 보유 종목·계좌별·적립식 화면·매수/매도 창 | `docs/rules/holdings.md` |
| 성과·리스크·비중 지도·차트 공부·종목 찾기·추세추종·가치투자·매크로 | `docs/rules/analysis.md` |
| ETF 속 종목·룩스루 | `docs/rules/etf.md` |
| 배당 화면·배당 일정 | `docs/rules/dividend.md` |
| 목표·리밸런싱(매크로 비중 제안)·적립식·시뮬레이터·은퇴 | `docs/rules/plan.md` |
| 현금 흐름·기록 창·거래내역 올리기·고정비·대출·일정 | `docs/rules/cashflow.md` |
| 세금·실현손익·연말 절세·가족 증여 | `docs/rules/tax-gift.md` |
| 결산 리포트 | `docs/rules/report.md` |
| 데이터 상태·CSV 내보내기·시세 출처·저장 실패 되돌리기 | `docs/rules/data-status.md` |
| `api/` 서버 함수 | `docs/rules/backend.md` |
| `scripts/` 배치·`.github/workflows`·`data/*.json` | `docs/rules/batches.md` |

## 꼭 지킬 공통 규칙(요약 — 자세한 근거와 예외는 위 파일)

- **소유주** 고정 enum `본인 / 아내 / 자녀1 / 아버지` + 집계 `전체`. **자산군** `item.grp` = `주식 / 가상화폐 / 금 / 현금`(ETF 는 주식). **통화** 단일 출처 `CURRENCY_META`·`CASH_CURRENCIES`, 원화 환산 `curRate(cur)` 하나(`RATES.USD||1380` 같은 숫자 금지).
- **종목 한 줄 원화 평가액·매입금액은 `core/data.js` 의 `assetValueKRW`·`assetCostKRW`·`assetGainKRW`·`assetAvgNative` 한 곳**. 다른 곳에서 다시 계산하지 않는다.
- **앱과 배치가 같은 계산을 두 번 갖는 곳은 한쪽을 고치면 다른 쪽도** — 순자산(`updateNetWorthSnapshot` ↔ `build_entry`), 결산(`reportBuildEntry` ↔ `build_month_entry`), 목표 배분(`finGoalAllocate` ↔ `allocate_goals`), 시세 출처(`pickLastClose` ↔ `pick_last_close` 등). 종목 찾기 배치는 화면 함수(`pages/minervini.js`)를 vm 으로 그대로 부른다 — 규칙을 배치에 따로 적지 않는다.
- **지어낸 숫자 금지** — 못 받은 값은 회색·'—'·판정 보류. 배당 금액은 조회 캐시만, 재무는 공시 계산·예비 출처만, 기록 없는 날은 그리지 않는다.
- **날짜는 로컬 — `finLocalDateKey(date)`, `toISOString()` 금지**(KST 09시 전에 하루 밀린다).
- **KV 쓰기는 `window._kvLoadState` 가 ready 일 때만**, 저장 실패는 `_assetsLastGood`·`_extLastGood` 로 되돌린다. ext_data 새 필드는 정규화·`_extSnapshot`/`_extRestore` 에도.
- **티커 목록은 서버 상한(25, 벤치마크·배당 20)에 맞춰 잘라 보낸다 — 상한을 올리지 않는다.** 시세·배당 응답은 `quoteKey(tkr)` 로 맞춘다.
- **세금·증여 값은 `tax-rules.js` 한 곳**(`assetTaxRuleValue`) — 기준·세율·공제를 인라인으로 두지 않는다.
- **색은 style.css 의 CSS 변수만**(테마 따라 바뀌는 색 하드코딩 금지). 테마는 라이트·다크 두 개, 테마마다 바탕 하나 + 강조색 하나 + 손익 두 색(사용자 결정 2026-12-10). 자산군 `CB_CLS`·섹터·현금 흐름 카테고리 색은 테마마다 한 벌(getter, `docs/rules/domain.md`), 소유주는 색·테두리 상자 없이 이름 글자(`cbOwnerTag`, 사용자 결정 2026-12-09 '소유주 박스 만들지 말자')이고 사람끼리 나누는 막대·선만 회색 단계 토큰 `ownerColors` = `--own-1~4`(사용자 결정 2026-12-09 A안). 표 머리글은 내용과 같은 선(`docs/rules/ui-common.md`).
- **글자·굵기·글꼴·모서리·막대·버튼 값은 `:root` 토큰만**, 가장 작은 글자 12px, 글꼴 이름 직접 적지 않기. 버튼은 중립 톤 한 벌(`--acc` 바탕 버튼 금지).
- **리퀴드 글래스**: 배경은 민무늬 `--app-base` 하나(무늬·빛 덩어리·움직임 없음, 사용자 결정 2026-12-09 F) — 유리는 판의 빛 신호(`--glass-sheen`·`--glass-side`·`--glass-glow`·`--glass-shadow`)로 읽힌다. 유리판에 테마 색을 칠하지 않고 `--glass` 0.4 이하, 효과 규칙은 workspace-ui.css 맨 끝 블록(그 블록들을 중간으로 옮기지 않는다, 선택자를 `:is()` 로 묶지 않는다).
- **움직임은 토큰만, 진입 애니메이션은 `.is-entering` 아래에서만**(시세 갱신·필터 재렌더에는 돌지 않는다; 예외 = 결산 장 처음 들어올 때 transition `docs/rules/report.md`·알림 나타나기/닫히기·누를 때 선택 판 미끄러지기), 움직임 줄이기는 `animation:none`.
- **클릭 요소는 진짜 `button`, 아니면 `role="button" tabindex="0"` — 인라인 `onkeydown` 금지**(Enter·Space 는 문서 위임 한 곳). index.html 에 `div onclick` 금지.
- **반응형 폭 제약을 인라인 `style` 로 두지 않는다**(클래스 + style.css). 표는 클래스 격자 `minmax(최소,fr)`.
- **CDN 라이브러리 사용부는 `typeof X === 'undefined'` 로 가드**, CDN 을 더하면 `vercel.json` CSP 도.
- **UI 글자·주석·라벨은 한국어**, 표 머리글 이름은 한 벌(`docs/rules/ui-common.md`). 상위 메뉴 8개, 화면 id·`#view=` 주소·렌더 함수 이름은 바꾸지 않는다.
- **휴대폰(≤768px)은 아래 탭 5개**, 덜어 내기는 workspace-ui.css '휴대폰 핵심만' 블록의 숨김뿐(계산은 PC 와 같다), 재무 화면은 읽기 전용(`finMobileNote`).
- **워크플로 `run:` 값에 `": "` 금지**(블록 스칼라로). 워크플로 변경은 PR CI 로만 확인된다.
- **가져오기 JSON·원본 거래내역·비밀값은 커밋하지 않는다.** env 비밀값(SEC_USER_AGENT·FMP_API_KEY·KV 등)을 코드·응답·로그·캐시에 남기지 않는다.
