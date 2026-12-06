# 결산 리포트 화면 규칙

언제 읽나: 월간·연간 결산(report2·reporty).

CLAUDE.md 의 '꼭 지킬 공통 규칙'과 함께 본다. 규칙을 바꾸면 이 파일의 해당 절을 고치고, 바뀐 이유는 `docs/claude-history.md` 맨 위에 적는다. 'cobalt.js 의 `cbXxx`' 라고 적힌 화면 함수는 해당 `pages/*.js` 에 있다. '사용자 결정'이라고 적힌 것은 임의로 되돌리지 않는다.

## 결산 리포트

- 메뉴 `menu-report2`, 화면 `report2`(월간 `cbRenderReport`)·`reporty`(연간 `cbRenderReportYear`), `_reportOwner` 공유(workspace-pages.js). **조회 전용.**
- **지난 결산은 매일 배치가 남긴다** — `build_month_entry` 가 같은 실행·같은 저장에 `ext_data.reportArchive['YYYY-MM']`(총액·소유주별·자산군·손익·종목 `holdings`·목표)을 덮어쓴다. 최대 240개월, 종목은 최근 36개월(`merge_archive`). **이 필드를 쓰는 곳은 배치 하나** — 앱은 `_normalizeReportArchive` 로 읽고 `saveExtDataToKV` 가 그대로 다시 싣는다. `_extSnapshot`/`_extRestore` 대상이 아니다.
- **계산은 두 곳** — 이번 달 `reportBuildEntry`, 지난 달 `build_month_entry`. 한쪽을 고치면 다른 쪽도(`test_net_worth_snapshot.py` 대조: 가상화폐 원화 평단·현금/미상 손익 제외·목표 연결·JS 반올림).
- **표지 = 큰 문장 + '넣은 돈 vs 값이 오른 몫' 막대 `reportCoverSplitHtml(lead, change, flow, note)`(사용자 결정 2026-12-02) + 사실 한 줄.** 문장 금액 = 1장의 투자자산 변화(`cur.v − prev.v`), 두 조각 = 넣은 돈(`reportHoldingDiff` 의 취득원가 변화, 현금 포함)과 값 변동(= 변화 − 넣은 돈)이라 **합이 문장 금액과 같다**. 넣은 돈을 모르면(월간: 비교 달 보관 없음 / 연간: 전년 말부터 모든 달 보관이 이어지지 않음, `flowFull`) 문장만. 막대가 있으면 사실 줄의 '전월·연초 대비' 칸은 그리지 않는다(`split` 인자). **월간 사실 줄 `reportCoverStats(…, split, basisText)`** — 월말(오늘) 투자자산·전월 대비('입금 포함 · 수익률 아님', 막대 없을 때만)·이 달 배당·목표 'N개 중 M개 달성'(가구 전체) + 기준 배지. **연간 `reportYearCoverStats(…, split, basisText)`** — 오늘/연말 투자자산·연초 대비(막대 없을 때만)·올해 배당(`reportDividendYear`)·실현손익(`reportRealizedYear`, 기록 있을 때만). 새 계산 없음, 값 없는 칸은 안 그림. 1장에는 그림을 따로 두지 않는다(표지가 그 숫자).
- 보관 없는 지난 달(2026-10 이전)은 총액만(오늘 값으로 대신하지 않음). 장마다 '○월 ○일 종가 기준'/'진행 중 · 오늘 기준' 배지.
- **'무엇이 달라졌나' `reportHoldingDiff`** — 소유주·증권사·계좌·`cbStrip(티커)` 로 맞댄다(접미사를 떼야 같은 종목). 원가 그대로 수량만 바뀌면 분할·병합. 평가액 변화 = 넣거나 뺀 돈(취득원가 변화, 현금 포함) + 나머지. 수정은 입력한 달에 잡힌다.
- 배당 장: 끝난 달은 `cfData` '배당금', 이번 달부터 `divHistoryOf` 세후 추정(빗금), 기록 안 한 달이 0 으로 보인다는 사실을 밝힌다. 연간 실현손익 = `monthlyPLData` 합.
- **인쇄·PDF `reportPrint`(`.rep-print-btn`, 기록 있을 때만)** — 테마 속성을 잠깐 떼고 `body.rep-printing` → `window.print()` → `afterprint` 에 되돌림. `@media print`('결산 인쇄·PDF' 블록): A4 가로, 장 하나 한 쪽, 흰 바탕·흐림 없음·`print-color-adjust:exact`, 사이드바·머리줄·점 숨김, 두 단 유지, 먹색 장은 토큰 `inherit`. 이 블록은 로딩 블록 뒤라 **hex 색·숫자 글자 크기 금지**(`test_boot_loading.mjs`).
- **화면 단위 전환** — `.rep-scroll` 만 `scroll-snap-type:y mandatory`, 장 높이 `--rep-h`(`reportMount` 의 `ResizeObserver`). 휠 한 칸 한 장, 점(`.rep-dots`, 진짜 버튼), 재렌더에도 위치 유지. 860px 이하·높이 620px 미만은 스냅 끔. `.rep-title` 은 한 덩어리, 배지만 내린다. `test_report_page.mjs`.
