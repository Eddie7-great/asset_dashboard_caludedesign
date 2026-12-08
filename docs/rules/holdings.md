# 자산 관리 화면 규칙

언제 읽나: 보유 목록·계좌별·구성원별·매수/매도 창.

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 자산 관리 (보유 목록·계좌별·구성원별)

- 삭제(✕, `.holdings-del`)는 평소 `--lab`, 호버·키보드 때만 `--dn`.
- **보유 맨 위(사용자 결정 2026-12-06 시안3) = 지표 한 줄 5칸(`cbProKpis`, 키 nw·cost·gain·day·stale — 지금 가치 · 산 돈 · 번 돈 · 오늘 변동 · 가격 못 받은 종목) → '어디에 담겨 있나'(자산군 `CB_CLS` 막대 — 주식은 실제 투자 국가 `cbCountrySplit`, 아래 한 줄 `cbCountryNote`, 표 비중 막대 색은 `cbCountryMain` + 1위·상위 5 몫, 같은 티커는 합침) | '누구 몫인가'(전체 + 소유주 둘 이상일 때만, 아니면 `.is-one`) = `holdingsMixHtml(items,showOwner)` → 표.** 오늘 변동 = 홈 '오늘'과 같은 식(`dayP × 수량`, 시세 못 받은 종목 제외). 현재가 칸 아랫줄 `holdingsDayHtml(i)`(그날 등락 %, 새 칸·머리글 없음 — 칸 폭 유지). 계좌별 보기도 같은 지표 줄. 휴대폰은 산 돈·가격 못 받은 종목 칸과 막대 카드를 숨긴다. 옛 숫자 카드 4장을 다시 넣지 않는다.
- **보유 목록 = 자산군 탭(주식/가상화폐/금/현금) + 도구(검색·계좌·시세 미조회만·＋추가)가 한 머리줄 `.holdings-head`.** 상태 `_holdingsTab`/`_holdingsQ`/`_holdingsStaleOnly`(메모리). 표 위 합계 줄은 '주식 합계 · 원화 기준 · 총 평가 · 수익'처럼 탭 이름을 앞에, 오른쪽 정렬(휴대폰 왼쪽). **검색·필터는 행만 숨기고 합계는 숨기기 전에 더한다**(`_rowStart`). 지표 값은 `grpStats` 합, 현금은 손익 제외. `test_holdings_tabs.mjs`.
- 수정 창은 같은 `#add-modal`·같은 저장 함수를 1101px 이상에서만 CSS 로 오른쪽 패널(440px). `#unit-fixed`·`#add-unit` 에 세로 padding 없음.
- **휴대폰은 같은 숫자 카드 → 탭 → 조회 전용 카드 목록(`cbMobileHoldings`)**, `cbAssetMobile(kpis)`, 카드는 `_assetMobileHead`, 탭은 `_holdingsTab`/`setHoldingsTab`. 휴대폰은 `_holdingsBrokerFilter` 를 걸지 않는다.
- **행은 두 줄** — `.holdings-broker-cell`·`.holdings-asset-cell`(국기는 두 줄 걸침)·`getDcaMergedCellHtml`·`holdingsWeightHtml`. 비중 분모 = 평가액 카드 합(`sumOf('total')`, 검색 전·계좌 필터 후), 막대는 표 최대 평가액 대비(자산군 색). 평가액 칸에 `<!--w:값:자산군-->` 자리표시를 두고 나중에 바꾼다. 11칸, colgroup 폭은 `renderPortfolio` 의 `widths`(증권사 11~12%, 1520px 미만 12px 글자) — 바꾸면 1280·1366·1440·1600px × 네 탭에서 넘침이 없는지 확인. 긴 이름은 `data-overflow-tip`.
- **종목명 = 매수·매도 버튼(`openTradeModal(pIdx)`, `#trade-modal`, 주식·가상화폐·금; 현금·휴대폰 제외).** 계산은 순수 함수 `tradeApplyPlan(item,{side,qty,price,date,today,realizedKrw})` 하나: 매수 = 수량 가산 + 가중평균 단가(미상 거부), 매도 = 차감·평단 유지(초과 거부, 전량이면 확인 후 삭제). 저장은 `splitCheckedAt` 을 오늘로, 두 로드 ready 일 때만. **주식 매도만 `monthlyPLData` 한 줄**(귀속 월 = 거래일, `category` 원화 `domestic`·그 외 `foreign`, `account` = `getAccountDivTaxInfo`, `ruleSetId` = `assetTaxRulesFor(연도)`). 국내는 손익을 미리 채우되 고칠 수 있고, **해외는 원화 실현손익을 직접 받는다**(사용자 결정). 가상화폐·금 매도는 기록 안 함, **예수금 연동 없음**(사용자 결정). `skipPl` 과 기존 기록 안내(`tradeExistingPlRows`). **저장 때 매매 기록 한 줄 `ext_data.tradeLog`(사용자 결정 2026-12-05 — 차트 공부 '내 매매')** — 순수 함수 `tradeLogEntry(item,t)`(`{id,date,side,owner,tkr,name,acc,qty,price|null,cur,grp,reason}`, 이유는 창의 `#trade-reason` 선택 칸 200자), 정규화 `_normalizeTradeLog`(최근 `TRADE_LOG_MAX` 2000줄). 실현손익을 저장하지 않는 매매도 `saveExtDataToKV` 로 남긴다. 이 기록을 수량·평단 계산에 쓰지 않는다. `test_trade_entry.mjs`·`test_chart_practice.mjs`.
- **계좌별 보기 = 숫자 카드 4개(`renderPortfolio(owner,{kpisOnly:true})` — DOM·`_assetMobileHead`·필터를 건드리기 전에 반환, 계좌 필터 '전체') + 계좌 종류 카드 4개(사용자 결정).** 새 계산 없음(`cbRow`, `getAccountDivTaxInfo`, `cbDivIncomeKRW`). 현금·미상은 손익 제외, 분모는 소유주 투자자산. **ISA·연금 한도·만기는 표시하지 않는다.** 조회 전용.
- **계좌 종류 `acctKind(acc, owner)`**: 이름에 '증여' → 증여계좌, ISA·연금 그대로, 그 밖에 소유주 `ACCT_GIFT_OWNER='자녀1'` 이면 증여계좌. **화면 구분일 뿐**(배당세·리밸런싱·계좌 칸은 `getAccountDivTaxInfo`). 증여계좌 카드의 `acctGiftCompare`(자녀1 증여계좌 평가액 ↔ `cbGiftRecords('child')` 합)는 범위가 전체·자녀1 일 때만, 기록 없으면 안내, `_kvLoadState.ext!=='ready'` 면 안 그림. 누계는 증여세 신고가액과 다르다는 말풍선 유지.
- **계좌별 보기와 리밸런싱 '계좌 배치 진단'은 같은 트리 `finTreeHtml(tree,total,cfg)`**(계좌별 `cls:'is-acct'` — 평가액·비중·평가손익·연 배당·종목). 값은 `acctGroups`, 소계는 `finAccountTree`. 계좌 줄(`role="button"`, `aria-expanded`) → 종목 줄(`lv3`) 펼침(`acctToggle`·`acctToggleAll`, `_acctOpen`). `.fin-tree` 는 한 격자 + `subgrid`. 휴대폰 `display:block`. **3층 막대 `.fin-ice` 칸 폭은 `flex:0 0 n%`**, 칸에 padding·테두리 없음, 계좌 층 색 `--acct-*`, 점검 대상은 빗금 + 배지, 글자 `--on-acc`.
- **구성원별 소유주 카드(`.cb-fam-card`)는 '색 점 + 이름'(`.cb-fam-card-dot`, 사용자 결정)**, 고른 카드는 강조색 테두리(`aria-pressed`).
- **구성원 비교 표**는 격자(소유주·계좌·종목·수량·평단가·현재가·평가액·평가손익·수익률), 종목은 이름/티커 두 줄. 1600px 미만은 '소유주별 자산군 구성' 카드를 표 위 띠(`order:-1`).
- `test_holdings_dashboard_ui.mjs`·`test_workspace_pages.mjs`·`test_ui_followups.mjs`.
