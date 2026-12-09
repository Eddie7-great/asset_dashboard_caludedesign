// 표 머리글 ↔ 칸 내용 정렬(2026-12-09 소연 '칼럼이랑 내용 정렬해').
// 왼쪽 정렬 칸은 머리글 글자 시작 = 내용 시작, 오른쪽 정렬 칸은 머리글 글자 끝 = 값 끝, 버튼 쌍은 머리글과 같은 가운데.
// 정렬 화살표(↕)는 칸 밖 여백에 건다 — 화살표 자리를 머리글 여백으로 잡으면 칼럼명이 값보다 왼쪽에서 끝난다.
// 화면으로 잰 값(25개 화면 × 860·1180·1440·1920px): 머리글과 내용의 어긋남 1.5px 이하.
import assert from 'node:assert/strict'
import fs from 'node:fs'

const root = new URL('../../', import.meta.url)
const read = (f) => fs.readFileSync(new URL(f, root), 'utf8')
const style = read('style.css')
const ws = read('workspace-ui.css')
const etf = read('etf-explorer.css')

// 자산 관리 표 '관리' — 머리글이 두 버튼(수정·삭제) 한가운데(예전엔 둘째 칸 = 삭제 위, 12px 오른쪽)
{
  const holdings = fs.readFileSync(new URL('core/holdings.js', root), 'utf8')
  assert.equal((holdings.match(/<th class="mgmt-head">관리<\/th>/g) || []).length, 3, "'관리' 머리글은 글자 하나(세 표)")
  assert.doesNotMatch(holdings + style, /mgmt-head-grid|mgmt-head-label/, "'관리' 머리글을 두 칸 격자(둘째 칸 = 삭제 위)로 되돌리지 않는다")
  assert.match(style, /#view-holdings \.pt-table th\.mgmt-head,\s*#view-holdings \.pt-table td\.mgmt-cell\{text-align:center;/, '머리글·버튼 모두 칸 가운데')
}

// 자산 관리 표 소유주 — 좁은 창(1519px 이하)·수정 창 패널에서 머리글과 이름이 같은 6px 에서 시작
{
  const i = ws.indexOf('@media(min-width:769px) and (max-width:1519px){\n  #view-holdings .pt-table td,#view-holdings .pt-table th{font-size:var(--fs-cap)')
  assert.ok(i >= 0, '1519px 아래 보유 표 블록')
  const block = ws.slice(i, ws.indexOf('\n}', i))
  assert.match(block, /#view-holdings \.pt-table th\.holdings-owner-head,#view-holdings \.pt-table td\.holdings-owner-cell\{padding-left:6px!important\}/, '좁은 창: 소유주 머리글 = 이름 시작')
  assert.match(ws, /body:has\(#add-modal\.active\) #view-holdings \.pt-table th\.holdings-owner-head,body:has\(#add-modal\.active\) #view-holdings \.pt-table td\.holdings-owner-cell\{padding-left:6px!important\}/, '수정 창 패널: 소유주 머리글 = 이름 시작')
}

// 수정 창 패널의 숫자 머리글 — 값 칸과 같은 4px(11px 이면 칼럼명이 값 끝보다 7px 왼쪽에서 끝났다), 화살표는 칸 밖
assert.match(ws, /body:has\(#add-modal\.active\) #view-holdings \.pt-table th\.sortable:not\(\.text-left\)\{padding-right:4px\}/, '수정 창 패널: 숫자 머리글 끝 = 값 끝')
assert.match(ws, /body:has\(#add-modal\.active\) #view-holdings \.pt-table th\.sortable:not\(\.text-left\)::after\{right:-8px\}/, '수정 창 패널: 정렬 화살표는 칸 밖')

// 적립식 칸 — 누름 버튼의 여백을 칸 여백 쪽으로 내보내 글자 끝 = '적립식' 머리글 끝
assert.match(ws, /#view-holdings \.pt-table td\.dca-cell \.dca-cell-btn\{width:calc\(100% \+ 8px\);margin:0 -4px\}/, '적립식 글자 끝 = 머리글 끝')

// 현금 흐름 상세 '관리' — 머리글·버튼 모두 가운데
assert.match(style, /#cf-detail-table th:last-child,#cf-detail-table td:last-child\{padding-left:2px;padding-right:2px;text-align:center\}/, "현금 흐름 '관리' 가운데")

assert.match(style, /#cf-fixed-table th:last-child,#cf-fixed-table td\.cf-fixed-actions\{text-align:center\}/, "고정비 '관리' 가운데")

// 성과 기간별 표 'S&P 500 대비' — 칸 최소 72px(머리글 약 71px 보다 좁으면 칸 밖으로 나가 값 끝선과 어긋난다)
assert.match(style, /\.cb-perf-detail-row\{display:grid;grid-template-columns:minmax\(80px,110px\) minmax\(140px,2fr\) repeat\(6,minmax\(46px,1fr\)\) minmax\(72px,1fr\) minmax\(52px,\.9fr\)/, "성과 'S&P 500 대비' 칸 최소 72px")

assert.match(style, /\.cb-perf-value\.is-active\{padding:2px 5px;margin:0 -5px;/, '고른 기간 바탕 상자는 칸 틈으로 번지고 숫자 끝은 머리글과 같은 선')

// ETF 구성종목 '변화' — 칸 56px('+1.16p' 가 오른쪽 여백 14px 를 빼고도 들어간다)
assert.match(etf, /\.etf-table-head,\.etf-table-row\{display:grid;grid-template-columns:minmax\(0,1fr\) 54px 56px;/, "ETF '변화' 칸 56px")

console.log('PASS 표 머리글 ↔ 칸 내용 정렬')
