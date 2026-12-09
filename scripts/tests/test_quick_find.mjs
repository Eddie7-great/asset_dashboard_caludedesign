// 빠른 찾기 창(2026-12-09 사용자 결정 — 디자이너 리뷰 인터랙션 시안 '마음에 들어').
// Ctrl+K(맥 ⌘K)·사이드바 '찾기'로 열어 화면·종목·계좌·기록·바로 하기를 한 칸에서 찾는다. PC 만, 다른 창이 떠 있으면 열지 않는다.
// 찾는 데이터는 화면이 쓰는 것 그대로(cbAllRows·acctGroups·적립식 일정·autoTransferData·goalData) — 여기서는 그 함수들을 손으로 만든 값으로 바꿔 끼운다.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readSource } from './_source.mjs'

const nav = readSource('navigation.js'), ws = readSource('workspace-ui.css'), html = readSource('index.html');

// ── 가짜 환경 ──
const store = {};
const calls = [];
let active = 'cdash';
const row = (name, tkr, owner, broker, acc, val, gainPct, grp = '주식') => ({
  title: name, subTitle: tkr, tkr, val, gain: val * gainPct, gainPct, sub: `${broker} · 10주`,
  i: { name, tkr, owner, broker, acc, grp, qty: 10 },
});
const ROWS = [
  row('삼성전자', '005930', '본인', '삼성', 'ISA', 8556000, 0.169),
  row('TIGER 미국S&P500', '360750', '본인', '삼성', '연금저축', 6720000, 0.418),
  row('NVIDIA', 'NVDA', '아내', '토스증권', '일반', 10046400, 0.916),
  row('<b>꾸민 이름</b>', 'XSS', '아버지', '키움', '일반', 100, null),
];
const ctx = vm.createContext({
  document: {
    getElementById: () => null,
    querySelector: s => (s === '.view-section.active' ? { id: 'view-' + active } : null),
    querySelectorAll: () => [],
    body: { dataset: {} },
    activeElement: null,
  },
  window: { addEventListener: () => {} },
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
  console,
  switchView: id => { calls.push('view:' + id); active = id; },
  switchCashFlowSection: sec => calls.push('section:' + sec),
  _cfSection: 'monthly',
  currentOwner: '전체',
  cbAllRows: () => ROWS,
  cbAccountLabel: i => [i.broker, i.acc].filter(Boolean).join(' / '),
  cbDisp: v => '₩' + Math.round(v).toLocaleString('en-US'),
  acctGroups: () => ({ groups: [
    { key: '본인\u001f삼성\u001fISA', owner: '본인', broker: '삼성', acc: 'ISA', kind: 'ISA', value: 8556000, rows: [ROWS[0]] },
    { key: '본인\u001f삼성\u001f연금저축', owner: '본인', broker: '삼성', acc: '연금저축', kind: '연금', value: 6720000, rows: [ROWS[1]] },
    { key: '아내\u001f미지정\u001f미지정', owner: '아내', broker: '미지정', acc: '미지정', kind: '일반', value: 5, rows: [] },
  ] }),
  pfolioData: [{ name: '삼성전자', tkr: '005930', owner: '본인', dca: { on: true }, qty: 120 }],
  cbDcaRuleLabel: () => '매월 10일',
  cbDcaScheduleSummary: () => ({ nextDate: '2026-12-10' }),
  cbDcaNextLabel: d => d.slice(5).replace('-', '.'),
  cbDcaPerOrderKRW: () => 300000,
  autoTransferData: [
    { desc: '관리비', owner: '본인', day: 25, amount: 250000, cat: '주거' },
    { desc: '끝난 적금', owner: '본인', day: 1, amount: 10, active: false },
    { desc: '합산 안 함', owner: '본인', day: 1, amount: 10, excluded: true },
  ],
  goalData: [{ name: '내 집 마련', owner: '본인' }],
  _amountPrivacyEnabled: false,
  _holdingsTab: '주식', _holdingsQ: '', HOLDINGS_TABS: ['주식', '가상화폐', '금', '현금'],
  _acctOwner: '전체', _acctOpen: new Set(), _acctKeys: [],
});
vm.runInContext(nav, ctx);
const titles = list => [...list].map(it => it.title);

// ── 화면 목록 = 사이드바 하위 메뉴와 같은 이름 ──
const screens = ctx.navFindScreens();
for (const t of ['홈', '자산 관리 · 종목별', '자산 관리 · 계좌별', '투자 분석 · 비중 지도', '투자 분석 · ETF 속 종목', '현금 흐름 · 월별 현금흐름',
  '현금 흐름 · 고정비 관리', '현금 흐름 · 일정', '세금·증여 · 가족 증여', '결산 리포트 · 연간', '데이터 상태']) {
  assert.ok(titles(screens).includes(t), `화면 목록에 '${t}'`);
}
assert.ok(screens.every(s => typeof s.run === 'function'), '모든 화면 줄에 여는 길이 있다(사이드바 navSideGo 와 같은 길)');
calls.length = 0; active = 'cdash';
screens.find(s => s.title === '현금 흐름 · 고정비 관리').run();
assert.deepEqual(calls, ['view:cashflow', 'section:fixed'], '고정비 관리 → 현금 흐름을 연 뒤 고정비 구역');

// ── 강조: 찾은 글자만 <mark>, 나머지는 이스케이프 ──
assert.equal(ctx.navFindHl('삼성전자', '삼성'), '<mark>삼성</mark>전자');
assert.equal(ctx.navFindHl('Apple', 'app'), '<mark>App</mark>le', '대소문자 무시');
assert.doesNotMatch(ctx.navFindHl('<b>x</b>', 'zz'), /[<>]/, '못 찾으면 통째로 이스케이프');
assert.doesNotMatch(ctx.navFindHl('<img src=x>삼성', '삼성'), /<img/, '찾은 줄도 이스케이프');

// ── 순서: 제목 시작 > 이름 끝 칸 > 제목 어딘가 > 보조 줄·찾는 말 ──
const rank = (list, q) => titles(ctx.navFindRank(list, q, 9).map(x => x.it));
assert.deepEqual(rank(screens, '증여').slice(0, 2), ['세금·증여 · 가족 증여', '세금·증여 · 실현손익·세금'], "'증여' → 가족 증여 먼저(메뉴 이름에만 든 것은 다음)");
assert.equal(rank(screens, '리 스크')[0], '투자 분석 · 리스크', '띄어쓰기 무시');
assert.equal(rank(screens, '가계부')[0], '현금 흐름 · 월별 현금흐름', '찾는 말(NAV_FIND_WORDS)로도 찾는다');
assert.deepEqual(rank(screens, '없는말'), []);

// ── 빈 칸: 최근 본 화면(지금 화면 빼고 4개) + 바로 하기 ──
active = 'perf2';
for (const id of ['risk2', 'cashflow', 'more2', 'rebal2', 'divm', 'gift2', 'perf2']) ctx.navRecentPush(id);
assert.deepEqual(JSON.parse(store.navRecent), ['perf2', 'gift2', 'divm', 'rebal2', 'cashflow', 'risk2'], '최근 것이 앞, 더보기는 넣지 않고 6개까지');
ctx.navRecentPush('divm');
assert.deepEqual(JSON.parse(store.navRecent).slice(0, 3), ['divm', 'perf2', 'gift2'], '같은 화면은 한 번(앞으로 옮긴다)');
let groups = ctx.navFindGroups('');
assert.deepEqual([...groups.map(g => g.label)], ['최근 본 화면', '바로 하기']);
assert.deepEqual(titles(groups[0].items), ['배당', '세금·증여 · 가족 증여', '투자 계획 · 리밸런싱', '현금 흐름 · 월별 현금흐름'], '지금 화면(성과)은 빼고 4개');
assert.deepEqual(titles(groups[1].items), ['주식 추가', '수입·지출 기록', '거래내역 올리기', '금액 가리기', '새로고침', '테마 바꾸기']);
assert.match(groups[1].items.find(a => a.key === 'theme').sub, /^지금 숲 → 밤과 호박$/);
ctx.document.body.dataset.theme = 'dark';
assert.match(ctx.navFindActs().find(a => a.key === 'theme').sub, /^지금 밤과 호박 → 숲$/, '밤과 호박 다음은 숲');
delete ctx.document.body.dataset.theme;
ctx._amountPrivacyEnabled = true;
assert.equal(ctx.navFindActs().find(a => a.key === 'mask').title, '금액 보이기', '가린 상태면 보이기');
ctx._amountPrivacyEnabled = false;

// ── 입력: 화면 · 종목 · 계좌 · 기록에서 · 바로 하기 — 가장 잘 맞는 줄이 있는 묶음이 위 ──
groups = ctx.navFindGroups('삼성');
assert.deepEqual([...groups.map(g => g.label)], ['종목', '계좌', '기록에서']);
const hold = groups[0].items[0];
assert.equal(hold.title, '삼성전자');
assert.equal(hold.sub, '005930 · 본인 · 삼성 / ISA · 10주', '티커 · 사람 · 계좌 · 수량');
assert.match(hold.right, /<b>₩8,556,000<\/b><span style="[^"]*">\+16\.9%<\/span>/, '평가액 + 수익률');
assert.deepEqual(titles(groups[1].items), ['삼성 / ISA', '삼성 / 연금저축'], "계좌는 계좌별 보기와 같은 묶음(소유주·증권사·계좌), 계좌 정보 없는 묶음('미지정')은 빼고");
assert.equal(groups[1].items[0].sub, '본인 · 1종목 · 계좌별 보기로');
assert.equal(groups[2].items[0].title, '삼성전자 적립 매수 — 매월 10일');
assert.equal(groups[2].items[0].sub, '적립식 · 본인 · 다음 12.10 · 회당 ₩300,000');
assert.deepEqual(ctx.navFindGroups('수입').map(g => g.label)[0], '바로 하기', "'수입' → 수입·지출 기록(제목 시작)이 화면(찾는 말)보다 위 — Enter 가 그것을 연다");
assert.deepEqual(titles(ctx.navFindGroups('관리비')[0].items), ['관리비'], '고정비·자동이체');
assert.deepEqual(titles(ctx.navFindRecords()).filter(t => /적금|합산/.test(t)), [], '끈 자동이체·합산하지 않는 것은 빼고');
assert.deepEqual(titles(ctx.navFindGroups('내 집')[0].items), ['내 집 마련'], '목표');
assert.doesNotMatch(ctx.navFindRowHtml(ctx.navFindHoldings()[3], 0, '꾸민'), /<b><b>|<b>꾸민/, '종목 이름은 이스케이프해서 그린다');
const rowHtml = ctx.navFindRowHtml(hold, 3, '삼성');
assert.match(rowHtml, /^<button type="button" class="qf-row" role="option" id="qf-o-3" data-qf="3" tabindex="-1" aria-selected="false">/, '줄은 진짜 button(초점은 입력칸에 두고 aria-activedescendant 로 알린다)');
assert.match(rowHtml, /<b><mark>삼성<\/mark>전자<\/b><small>005930 · 본인 · 삼성 \/ ISA · 10주<\/small>/);

// ── 고르면: 종목 → 보유 목록에서 그 자산군 탭 + 이름 검색, 계좌 → 계좌별 보기에서 그 사람 계좌를 펼친다 ──
calls.length = 0; active = 'cdash'; ctx.currentOwner = '아내';
ctx.changeOwner = o => { calls.push('owner:' + o); ctx.currentOwner = o; };
ctx.renderPortfolio = o => calls.push('render:' + o);
hold.run();
assert.deepEqual(calls, ['view:holdings', 'owner:전체', 'render:전체'], '다른 사람 것이면 소유주를 전체로');
assert.equal(ctx._holdingsQ, '삼성전자'); assert.equal(ctx._holdingsTab, '주식');
calls.length = 0;
ctx.cbRenderAccounts = () => { calls.push('acct:' + ctx._acctOwner); ctx._acctKeys = ['본인\u001f삼성\u001fISA', '본인\u001f삼성\u001f연금저축']; };
ctx.switchView = id => { calls.push('view:' + id); active = id; ctx._acctOwner = '전체'; ctx._acctOpen = new Set(); };   // 화면을 옮기면 앞 화면 소유주·펼침 초기화(navPrepare·cbResetViewState)
groups[1].items[1].run();
assert.deepEqual(calls, ['view:acct2', 'acct:본인'], '옮긴 뒤에 그 계좌의 사람으로 맞춘다');
assert.deepEqual([...ctx._acctOpen], ['본인\u001f삼성\u001f연금저축'], '그 계좌를 펼친다');

// ── 단축키: Ctrl/⌘+K(한글 입력 중이면 e.code), Alt·Shift 와 함께면 아님, 휴대폰·다른 창·로딩 중이면 열지 않는다 ──
let opened = 0, busy = false, pc = true, prevented = 0;
ctx.navFindOpen = () => { opened++; };
ctx.navFindBusy = () => busy;
ctx.navSidePc = () => pc;
const key = o => ({ key: 'k', code: 'KeyK', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o, preventDefault: () => { prevented++; } });
ctx.navFindHotkey(key({ ctrlKey: true })); assert.equal(opened, 1);
ctx.navFindHotkey(key({ metaKey: true, key: 'K' })); assert.equal(opened, 2, '⌘K');
ctx.navFindHotkey(key({ ctrlKey: true, key: 'ㅏ' })); assert.equal(opened, 3, '한글 자판이어도 e.code 로');
ctx.navFindHotkey(key({ ctrlKey: true, shiftKey: true })); ctx.navFindHotkey(key({ ctrlKey: true, altKey: true })); ctx.navFindHotkey(key({}));
assert.equal(opened, 3, 'Shift·Alt 와 함께거나 Ctrl 없이는 아님');
busy = true; ctx.navFindHotkey(key({ ctrlKey: true })); busy = false;
pc = false; ctx.navFindHotkey(key({ ctrlKey: true })); pc = true;
assert.equal(opened, 3, '다른 창·로딩 중·휴대폰 폭이면 열지 않는다(브라우저 기본 동작도 막지 않는다)');
assert.equal(prevented, 3);
assert.match(ctx.navFindKbdLabel(), /^Ctrl K$/, '맥이 아니면 Ctrl K');

// ── 이어 붙인 곳 ──
assert.match(nav, /function navSync\(id\)\{\n[^\n]*\n  navRecentPush\(navResolve\(id\)\);/, '화면을 열 때마다 최근 본 화면에 넣는다');
assert.match(nav, /document\.addEventListener\('keydown',navFindHotkey\)/, '어디서나 단축키');
assert.doesNotMatch(nav, /onkeydown/, '인라인 onkeydown 금지');
assert.match(nav, /role="dialog" aria-modal="true" aria-label="빠른 찾기"/);
assert.match(nav, /role="combobox" aria-expanded="true" aria-controls="qf-list" aria-autocomplete="list"/);
assert.match(nav, /role="listbox"/);
assert.match(nav, /layout\.setAttribute\('inert',''\)/, '창이 떠 있는 동안 뒤 화면은 누를 수 없다');
assert.match(nav, /e\.key==='Enter'&&!e\.isComposing/, '한글 조합 중 Enter 는 고르지 않는다');
assert.match(html, /<button type="button" class="side-find" id="side-find-btn" onclick="navFindOpen\(\)" aria-haspopup="dialog" aria-expanded="false" aria-keyshortcuts="Control\+K Meta\+K">/);
assert.ok(html.indexOf('id="side-find-btn"') < html.indexOf('id="sidebar-menu"'), "사이드바 메뉴 위에 '찾기'");

// ── CSS: 설명 상자 톤 불투명 판, 흐림·움직임·하드코딩 색 없음, 휴대폰은 숨김 ──
const block = ws.slice(ws.indexOf('/* ===== 빠른 찾기 창(2026-12-09'), ws.indexOf('/* ===== 알림 쌓기(2026-12-09'));
assert.ok(block.length > 200, '빠른 찾기 CSS 블록');
const rules = block.replace(/\/\*[\s\S]*?\*\//g, '');
assert.match(rules, /\.qf\{[^}]*background:linear-gradient\(var\(--tipbg\),var\(--tipbg\)\),var\(--bg2\)/, '불투명 판(설명 상자·알림과 같은 틀)');
assert.doesNotMatch(rules, /backdrop-filter|animation|--up\b|--dn\b|#[0-9a-f]{3,6}\b/i, '흐림·움직임·손익 색·하드코딩 색 없음');
assert.match(rules, /\.qf-list\{[^}]*overflow-y:auto;overscroll-behavior:contain/, '창 안 스크롤은 밖으로 번지지 않는다');
assert.match(rules, /\.qf-row\[aria-selected="true"\]\{background:var\(--acc-soft\)\}/);
assert.match(rules, /\.qf-txt b mark\{background:none;color:var\(--acc-tx\)\}/, '찾은 글자는 --acc-tx(세 테마 대비 맞춘 색)');
assert.match(rules, /\.qf-right\{[^}]*font-variant-numeric:tabular-nums/);
assert.match(rules, /body\.side-collapsed \.qf\{left:50%/, '사이드바를 접으면 화면 가운데');
assert.match(rules, /@media\(max-width:768px\)\{\.side-find,\.qf,\.qf-back\{display:none!important\}\}/, '휴대폰은 아래 탭·더보기');
console.log('PASS: 빠른 찾기 창(화면·종목·계좌·기록·바로 하기, 순서, 단축키, CSS)');
