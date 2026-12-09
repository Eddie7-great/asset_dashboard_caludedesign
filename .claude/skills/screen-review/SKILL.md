---
name: screen-review
description: 화면(CSS·렌더 함수·index.html)을 바꾼 뒤, 또는 시안을 보여 주기 전에 쓴다. 예시 데이터로 앱을 띄워 두 테마(숲·밤과 호박) 전후 캡처를 찍고, 점검표로 결함을 걸러 고친 뒤 보고한다.
---

# 화면 검수

화면이 바뀌는 일은 이 순서를 그대로 따른다. 도구는 `scripts/screen-review/review.mjs`(예시 데이터 `fixture.mjs`, 앱 코드 아님).

## 1. 무엇을 볼지 정하기

- 바뀐 화면의 view id 를 모은다(`index.html` 의 `view-*`, 예: `cdash` 홈·`perf2` 성과·`divm` 배당·`holdings`·`cashflow`). 그 화면을 여는 다른 화면(홈 카드 등)도 넣는다.
- 그 화면의 `docs/rules/*.md` 와 `docs/decisions.md` 를 먼저 읽는다. **'사용자 결정'은 검수에서 결함으로 보이더라도 바꾸지 않는다**(예: 자산군 색 한 벌·소유주 이름표). 바꿔야겠으면 시안으로 묻는다.

## 2. 전·후 캡처

```bash
git worktree add /tmp/sr/before-repo origin/main          # 고치기 전 앱
node scripts/screen-review/review.mjs shot --repo /tmp/sr/before-repo --out /tmp/sr/before --views cdash,perf2 --widths 1280,1440,1680
node scripts/screen-review/review.mjs shot --out /tmp/sr/after --views cdash,perf2 --widths 1280,1440,1680
node scripts/screen-review/review.mjs compare --before /tmp/sr/before --after /tmp/sr/after --view cdash --width 1440 \
  --out /mnt/project-files/<주제>/1-<무엇>-전후-세테마.png
```

- 테마는 숲(`light`)·밤과 호박(`dark`) 두 개(기본값), 폭은 1280·1440·1680. 날짜는 예시 데이터에 맞춰 2026-12-02 로 고정된다.
- 창·마우스 올림 같은 상태는 `--inject a.js`(화면을 연 뒤 실행할 스크립트)로 연다. 시안은 `--inject` 로 덮어쓰기 CSS·JS 를 넣어 같은 방법으로 찍는다.
- **라이트는 카드만 잘라 붙이지 않는다** — 유리판이 반투명이라 뒤 배경 빛이 빠지면 색이 달라 보인다. 도구는 화면 전체를 찍는다.
- 결과 그림은 `/mnt/project-files/<주제>/` 에 `번호-무엇-전후-세테마.png` 로. 휴대폰(≤768px)이 바뀌면 `--widths 390` 도 찍는다.
- 출력에 `스크립트 오류` 가 나오면 그것부터 고친다.

## 3. 점검표 — 찍은 그림과 화면을 보며 하나씩

글자·배치
- 글자 잘림·말줄임(…)·겹침·한 글자만 다음 줄로 꺾임이 없는가. **말줄임으로 숨기지 않는다** — 칸을 넓히거나 줄을 바꾼다.
- 표 칸·입력 줄·카드 높이가 어긋나거나 여백이 붙은 곳이 없는가. 숫자 열은 오른쪽 정렬·같은 자릿수인가.
- **나란한 카드의 제목이 같은 높이인가**(여백 클래스·머리줄 높이·세로 가운데 정렬 차이로 몇 px 어긋나기 쉽다 — `docs/rules/ui-common.md`).
- **같은 숫자를 두 번 보여 주지 않는가**(카드와 표, 제목과 본문). 중복은 지우는 쪽이 기본.
- 머리줄·ⓘ 설명은 숫자를 읽는 '기준'만인가('~를 관리합니다' 같은 안내 문장 금지).

색·테마
- 두 테마 모두 글자가 읽히는가. 테마 색은 CSS 변수만(하드코딩 색 금지), 경고 글자는 `--warn-tx`, 강조색 글자는 `--acc-tx`.
- 글자 대비는 `node scripts/screen-review/review.mjs contrast --views cdash,cashflow`(두 테마, 실제 화면 픽셀 — 글자를 투명하게 한 화면의 같은 자리를 바탕으로 잰다)로 4.5:1 미달을 센다. 시안은 `--inject 시안.css` 로 같은 방법. `₿` 배지(9px 아이콘)는 예외.
- 손익 색(`--up`/`--dn`)을 손익이 아닌 곳에 쓰지 않았는가. 못 받은 값은 지어내지 않고 회색 '—'.

[Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md) · [Make Interfaces Feel Better](https://raw.githubusercontent.com/jakubkrehel/make-interfaces-feel-better/main/skills/make-interfaces-feel-better/SKILL.md) 기준(바뀐 부분만)
- 누를 수 있는 것은 진짜 `button` 또는 `role="button" tabindex="0"`, 누름 범위 24px 이상, 이름 없는 아이콘 버튼엔 `aria-label`.
- 숫자는 `tabular-nums`, 말줄임표는 `…`, 세그먼트 안 버튼 모서리는 `--r-sm`, 창 안 스크롤은 `overscroll-behavior: contain`.
- 움직임은 토큰만, 진입 애니메이션은 `.is-entering` 아래에서만, 움직임 줄이기에서 꺼지는가.

자동 검사(가끔, 여러 화면을 크게 바꿨을 때)
```bash
git clone --depth 1 https://github.com/pbakaus/impeccable /tmp/imp      # 저장소에 설치하지 않는다
node scripts/screen-review/review.mjs shot --out /tmp/sr/imp --views cdash,perf2 \
  --impeccable /tmp/imp/crates/live/assets/detect-antipatterns-browser.js   # → /tmp/sr/imp/impeccable.json
```
- 대비(low-contrast) 지적은 대부분 오탐이다 — 유리판 뒤 몸통 그라데이션을 배경으로 잘못 읽는다. 진짜인지 캡처 픽셀로 다시 잰다.
- 제외: `ai-color-palette`(자산군 색 한 벌=사용자 결정), `repeating-stripes`(유리 그레인), `text-occlusion`, 대부분의 `nested-cards`.

## 4. 고치고 보고하기

- **명백한 결함(잘림·겹침·어긋남·중복 숫자)은 묻지 말고 같은 PR 에서 고친다.** 고친 뒤 2~3 단계를 다시 돈다. 시안은 보여 주기 전에 스스로 이 점검표로 걸러 최선안 하나로 낸다.
- 디자인을 바꾸는 판단(색·배치 선택)은 시안으로 먼저 보여 주고 고르게 한다(A안·B안).
- `npm test` 가 통과해야 PR 을 연다. 병합·배포는 Eddie 가 말할 때만.
- 보고는 존댓말·쉬운 한국어로: 무엇이 보였고 왜 바꿨는지, 전후 그림 첨부. 결정이 새로 나오면 `docs/decisions.md` 맨 위 한 줄 + 해당 `docs/rules/` 절.
