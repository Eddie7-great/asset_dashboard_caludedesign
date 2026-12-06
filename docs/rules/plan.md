# 투자 계획 화면 규칙

언제 읽나: 목표·리밸런싱·적립식·시뮬레이터·은퇴.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 투자 계획 (목표·리밸런싱·적립식·시뮬레이터)

- **목표:** 세 카드 값은 바닥 정렬(`.fin-goal-context b{margin-top:auto}`). **기한 미정** `#fin-goal-nodate`(`finGoalNoDateToggle`)가 날짜 칸을 비우고 막으며 빈 `targetDate` 로 저장. 폼은 `_finGoalFormOpen` 또는 수정 중(`_finGoalEdit`)일 때만, 목표가 없으면 처음부터 펴고 저장 성공 시 접는다. 월 적립 추정은 0% 가정, 목표끼리 합치지 않는다. `test_entry_collapse.mjs`.
- **같은 자산에 연결된 목표는 기한 순으로 나눠 갖는다(사용자 결정) — `finGoalAllocate(goals, poolOf)` 하나.** 같은 연결 키끼리 `targetDate` 오름차순(미정은 맨 뒤)으로 `min(남은 금액, 목표 금액)`. `manual` 은 자기 값. 목표 화면(`finGoalRows`)·결산(`reportBuildEntry`)·배치(`allocate_goals`)가 같아야 한다(`test_report_page.mjs`·`test_net_worth_snapshot.py`).
- **리밸런싱 입력(`.fin-target-inputs`)은 8칸 한 줄** — `FIN_DEFAULT_TARGET` 6개 + 허용 편차 + 저장(flex-wrap), `.fin-rebal-comparison` **앞**. 1280px 까지 한 줄, 칸 상한 210px, 휴대폰 2열. 규칙은 workspace-ui.css 한 곳, 이름 nowrap. `.fin-rebal-table` 숫자·진단 평가액·비중은 오른쪽 정렬, 휴대폰은 옆으로 밀되 자산군 칸 고정. **범위 밖(`|편차| > 허용`) 행만 옅은 주황 + '범위 밖' 배지**, 편차는 `+`/`−`, 조정액은 '₩… 늘리기/줄이기'(1원 미만 '—'). `finRebalBulletHtml` 은 `finTargetAnalysis` 값 그대로, 범위 밖은 글자로도. 참고 배분은 비교 예시(프리셋 아님). 계좌 배치 진단은 `finAccountTree`·`finAccountTreeHtml`(`finAccountDiagnostics` 그대로), ISA '연간 현금흐름 참고'·이연액 '단순 가정' 유지.
- **목표 달성 확률 `finGoalMcHtml`** — `finGoalMonteCarlo` 가 로그정규 월 수익률 2,000경로. 연 수익률 3·5·7%(`_finMcRet`, 기본 5), 변동성 `finGoalVol`(리스크 '추정 연 변동성'과 같은 식, 순자산 연결은 투자자산 몫만), 월 적립은 `finGoalStatus` 의 `dca`. **씨앗은 목표 id 로 고정**(`finMcRng`). 달성·기한 미정·경과·직접 입력은 돌리지 않고 이유를. 세금·수수료·물가·환율 제외, '예측이 아니다'. `_finMcSel` 은 화면 이동 때 비움.
- **'줄일 때 세금이 적은 순서'(`finTaxAwareSellHtml`·`finTaxAwareSellPlan`)** — 범위 밖으로 커진 자산군만. 종류 `finSellKind`: ISA·연금 → 국내 주식 → 해외 일반 → 판단 안 함(국내 상장 해외 ETF·가상화폐·금). 해외는 소유주별 '올해 해외 실현손익 − 기본공제'(`cbTaxSummary`)를 이어 받아 손실 종목을 먼저 팔면 공제가 넓어진다. 세율·공제는 세금 화면 규칙값, 부양가족(`CB_TAX_DEPENDENT_OWNERS`)은 표시만. 거래비용 제외 문구. 자산군마다 `<details class="fin-tsell-block">`(기본 접힘, `_finTsellOpen`).
- **적립식 상태 `dcaState(i)` 한 벌** — `on`·`paused`·`incomplete`(켜짐 + 금액 0, 활성 수·일정·합계 제외: `cbDcaScheduledOn` 은 규칙 없으면 false)·`none`(`dcaHasRule`). 보유 목록 칸(`getDcaMergedCellHtml`)·적립식 화면·`_fixedCostDcaGroup` 이 이것만. 칸: 진행 = 주기/금액, 미입력 = 주황, **중단·없음은 '—'**(사용자 결정).
- **적립식 설정 창 `#dca-modal`(사용자 결정)** — 보유 목록 칸(`.dca-cell-btn`, 넓은 화면·현금 제외)이 `cbDcaEdit(idx)`. 채우기 `cbDcaEditDefaults`(저장 규칙 그대로, 없으면 켬·금액 비움·소수점 미국 주식 `dcaFractionalUs` 면 매일 아니면 매월), 검사 `cbDcaEditPlan`(켜려면 금액/수량 > 0, 매주는 요일 하나 이상). **저장은 `DCA_EDIT_FIELDS` 만**(수량·평단·`splitCheckedAt` 그대로), `cbDcaCanSave`·`_dcaBusy`·휴대폰 가드 → `saveAssetsToKV`. 행이 바뀌면(`cbDcaEditKey`) 저장 안 함. 409 로 같은 객체가 남은 경우만 직접 되돌린다. `cbDcaEditRefresh` 로 다시 그림.
- **적립식 보기(`dca2`, `cbRenderDca`)는 조회 전용(사용자 결정)** — 켜 둔 규칙(`on`·`incomplete`)만, 수정·토글 없음(`cbDcaToggle`·`.dca-rule-edit`·`.cb-dca-row.is-paused` 를 다시 만들지 않는다; `cbDcaCanSave`·`_dcaBusy` 는 설정 창용으로 남긴다). '보유 목록에서 수정 ›' 링크, 숫자 카드 '진행 중 규칙 n개'. 표 8칸(`62px minmax(170px,2.4fr) …`, 최소 840px), **'월 환산' 칸 없음**. 1560px 이상 표 `minmax(860px,1fr)` + 배분 카드 `minmax(360px,.5fr)`. 빈 목록은 `cbEmptyHtml`. 숫자 카드 5개 폭 `.7fr · 1fr×3 · 1.25fr`, '이번 달 남은 매수'는 회수와 금액을 한 줄(`.cb-dca-summary-amt`). 체결을 만들지 않는다. **'월 환산 매수 배분'은 켜 둔 규칙 전부**(넓은 화면에서 카드 안 스크롤 `contain:size`, 이름 `cbDcaAllocLabel`: 미국 '티커 · 이름', 한국·일본 '이름 · 티커').
- **'앞으로 10일 매수 일정' `cbDcaUpcoming(list, asOf, days=10)`(사용자 결정)** — `cbDcaScheduledOn`·`cbDcaPerOrderKRW`. 규칙 없으면 안 그림. 빈 날까지 같은 폭 10칸(`.cb-dca-upcoming-list` = `repeat(10,minmax(0,1fr))`, 1100px 이하 5칸, 휴대폰 빈 날 숨김·2칸), 첫 칸 '오늘'.
- `test_dca_edit.mjs`·`test_dca_upcoming.mjs`·`test_fixed_cost_dca.mjs`·`test_holdings_dashboard_ui.mjs`.
- **`dcaLastExec` 는 정규화에서 버린다**(다시 읽거나 쓰지 않는다).
- **시뮬레이터**는 메모리 전용(저장·체결 없음): 외부 자금, 가격·환율 고정, 0%, 수수료·세금·배당·매수 단위 제외. 0 이상 유한 입력·비중 100% 검사, 원 단위 배분 합 = 예산. 입력·포커스 유지. 두 탭(`.sim-view-tabs`) 오른쪽 정렬.
- **투자 시뮬레이터는 합쳤다(사용자 결정 2026-12-05)** — 메뉴에서 빼고(`sim2` → `rebal2`), '추가 투자 배분'은 리밸런싱 표 마지막 칸 '새 돈 배분'(`finNewMoneyBarHtml`·`finNewMoneyInput`·`finNewMoneyUpdate` — 월 ○만원 × ○개월, `simCalculate(...,'gap')` 그대로, '목표와의 차이 X%p → Y%p', 메모리 `_finNewMoney`, 옛 '월 DCA 보정안' 칸 자리), 은퇴 자금 예상은 목표 화면 맨 아래 접힌 카드 `finRetireHtml`(`<details class="fin-retire">`, `_finRetOpen`, `retHtml` 그대로, 처음 값은 목표 화면 소유주 `retOwner()`). 입력 중 시세 갱신은 그 칸만 다시 계산(`cbRerender`).
- **은퇴 자금 예상**(`retCalculate`) — 저장 없음, 명목 − 물가 = 실질 수익률로 오늘 돈 가치. 은퇴 시점 자산·월 인출 가능액·±2%p 비교, 제외 문구·'예측이 아니다'. 시세 갱신 때 `cbRerender` 가 `simUpdate();retUpdate();`. `test_retire_sim.mjs`.
- **과거 성과 백테스트는 없앴다(사용자 결정)** — `backtest.js`·`.bt-*` 를 다시 넣지 않는다.
