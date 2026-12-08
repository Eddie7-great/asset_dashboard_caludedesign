# 결산 리포트 화면 규칙

언제 읽나: 월간·연간 결산(report2·reporty).

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 결산 리포트

- 메뉴 `menu-report2`, 화면 `report2`(월간 `cbRenderReport`)·`reporty`(연간 `cbRenderReportYear`), `_reportOwner` 공유(workspace-pages.js). **조회 전용.**
- **지난 결산은 매일 배치가 남긴다** — `build_month_entry` 가 같은 실행·같은 저장에 `ext_data.reportArchive['YYYY-MM']`(총액·소유주별·자산군·손익·종목 `holdings`·목표)을 덮어쓴다. 최대 240개월, 종목은 최근 36개월(`merge_archive`). **이 필드를 쓰는 곳은 배치 하나** — 앱은 `_normalizeReportArchive` 로 읽고 `saveExtDataToKV` 가 그대로 다시 싣는다. `_extSnapshot`/`_extRestore` 대상이 아니다.
- **결산 `cls` 의 주식은 실제 투자 국가(2026-12-08)** — `reportBuildEntry(…, etfDoc)` ↔ `build_month_entry(…, etf_doc)`(`country_split`, 저장소 `data/etf_holdings.json`), `clsBasis:'country'`. 그 전 기록은 상장된 곳 기준이라 구성 장 캡션이 기준을 밝힌다(`주식은 … 기준`).
- **계산은 두 곳** — 이번 달 `reportBuildEntry`, 지난 달 `build_month_entry`. 한쪽을 고치면 다른 쪽도(`test_net_worth_snapshot.py` 대조: 가상화폐 원화 평단·현금/미상 손익 제외·목표 연결·JS 반올림).
- **표지 = 큰 문장 + '넣은 돈 vs 값이 오른 몫' 막대 `reportCoverSplitHtml(lead, change, flow, note)`(사용자 결정 2026-12-02) + 사실 한 줄.** 문장 금액 = 1장의 투자자산 변화(`cur.v − prev.v`), 두 조각 = 넣은 돈(`reportHoldingDiff` 의 취득원가 변화, 현금 포함)과 값 변동(= 변화 − 넣은 돈)이라 **합이 문장 금액과 같다**. 넣은 돈을 모르면(월간: 비교 달 보관 없음 / 연간: 전년 말부터 모든 달 보관이 이어지지 않음, `flowFull`) 문장만. 막대가 있으면 사실 줄의 '전월·연초 대비' 칸은 그리지 않는다(`split` 인자). **월간 사실 줄 `reportCoverStats(…, split, basisText)`** — 월말(오늘) 투자자산·전월 대비('입금 포함 · 수익률 아님', 막대 없을 때만)·이 달 배당·목표 'N개 중 M개 달성'(가구 전체) + 기준 배지. **연간 `reportYearCoverStats(…, split, basisText)`** — 오늘/연말 투자자산·연초 대비(막대 없을 때만)·올해 배당(`reportDividendYear`)·실현손익(`reportRealizedYear`, 기록 있을 때만). 새 계산 없음, 값 없는 칸은 안 그림. 1장에는 그림을 따로 두지 않는다(표지가 그 숫자).
- 보관 없는 지난 달(2026-10 이전)은 총액만(오늘 값으로 대신하지 않음). 장마다 '○월 ○일 종가 기준'/'진행 중 · 오늘 기준' 배지.
- **'무엇이 달라졌나' `reportHoldingDiff`** — 소유주·증권사·계좌·`cbStrip(티커)` 로 맞댄다(접미사를 떼야 같은 종목). 원가 그대로 수량만 바뀌면 분할·병합. 평가액 변화 = 넣거나 뺀 돈(취득원가 변화, 현금 포함) + 나머지. 수정은 입력한 달에 잡힌다.
- 배당 장: 끝난 달은 `cfData` '배당금', 이번 달부터 `divHistoryOf` 세후 추정(빗금), 기록 안 한 달이 0 으로 보인다는 사실을 밝힌다. 연간 실현손익 = `monthlyPLData` 합.
- **인쇄·PDF `reportPrint`(`.rep-print-btn`, 기록 있을 때만)** — 테마 속성을 잠깐 떼고 `body.rep-printing` → `window.print()` → `afterprint` 에 되돌림. `@media print`('결산 인쇄·PDF' 블록): A4 가로, 장 하나 한 쪽, 흰 바탕·흐림 없음·`print-color-adjust:exact`, 사이드바·머리줄·점 숨김, 두 단 유지, 바탕 글자·요약의 인쇄 버튼은 숨김. 이 블록은 로딩 블록 뒤라 **hex 색·숫자 글자 크기 금지**(`test_boot_loading.mjs`).
- **'올해 돌아보기' 모양(사용자 결정 2026-12-06 '굿')** — 장(`.rep-page`)은 **판 없이 투명**(앱 배경 위에 글·그래프만), 장마다 바탕 색을 바꾸지 않는다(먹색 `is-ink`·옅은 `is-soft` 없앰 — 스크롤 중 '페이지 색이 다르다'·'큼지막한 사각형'). 유리판은 '올해의 장면' 칸(`.rep-tile`)·요약 카드(`.rep-card`)만. 월별 막대·목표 막대는 `--acc`. 장마다 큰 바탕 글자 `reportWm`(표지 = 연도/달, 장 = 두 자리 번호, `aria-hidden`, `reportWmShift` 가 스크롤 30% 시차, 움직임 줄이기 제자리, 좁은 화면·인쇄 숨김). 오른쪽 `.rep-dots` = 진행 선 `.rep-rail`(`--prog`) + 장 이름 — ≥1281px 이름이 늘 보이고 장 오른쪽 250px 비움, 그보다 좁으면 점 + 말풍선. 점이 보이는 화면(>860px·>620px 높이)에서는 `.rep-scroll` 세로 스크롤바를 숨긴다(2026-12-07 Eddie — 점·휠·키보드로 넘긴다).
- **장 들어오기** — `reportMount` 가 처음 본 장에만 `rep-wait`, `IntersectionObserver` 가 들어올 때 `rep-in` + `reportCountUp`(`[data-rep-count]` 금액, `cbCountUpParts`·`cbCountUpText`, `REPORT_COUNT_MS`). 본 장 기록 `_reportSeen[viewId]` 는 메뉴로 다시 들어올 때(`is-entering`)·달/해 바꿀 때(keep=0)만 비운다 → 시세 갱신·소유주 재렌더에 다시 돌지 않는다. **transition 만**(애니메이션 아님), 시간은 화면 들어가기 토큰(`--dur-page`·`--ease-page`·`--rise-page`·`--stagger-page`). 움직임 줄이기·금액 가리기(`reportStill`)는 처음부터 다 보임. `reportPrint` 는 안 본 장의 `rep-wait` 을 먼저 걷는다.
- **연간 '올해의 장면'·'한 장 요약' `reportYearStory(o)`** — 새 계산 없이 앞 장 값만: 늘어난 투자자산(= 표지 문장, 기록 한 달뿐이면 두 장 모두 없음) · 넣은 돈/값이 오른 몫(`flowFull` 일 때만, 몫 = 변화 − 넣은 돈, 표지 막대와 같은 식) · 수익률 가장 높은 종목(`reportPlRank` 첫째 = 손익 장 막대와 같은 목록) · 다 채운 목표(목표 장 번호 안내) · 올해 배당(`reportYearDivCell` = 표지 칸) · 실현손익(기록 있을 때). 모르는 칸은 그리지 않는다. 올해의 장면은 표지 바로 뒤(번호 없음), 요약은 맨 끝(인쇄·PDF 버튼). 월간에는 없다.
- **화면 단위 전환** — `.rep-scroll` 만 `scroll-snap-type:y mandatory`, 장 높이 `--rep-h`(`reportMount` 의 `ResizeObserver`). 휠 한 칸 한 장, 점(`.rep-dots`, 진짜 버튼), 재렌더에도 위치 유지. 860px 이하·높이 620px 미만은 스냅 끔. `.rep-title` 은 한 덩어리, 배지만 내린다. `test_report_page.mjs`.
