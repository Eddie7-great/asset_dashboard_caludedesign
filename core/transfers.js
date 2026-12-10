// core/transfers.js — 자동이체·고정비 — 현금 흐름 원장, 자동이체 일정·금액, 고정비 관리 화면
// (2026-11-23 script.js 에서 그대로 옮겨 나눈 조각. 로드 순서는 index.html·scripts/tests/_source.mjs)
let cfData = _normalizeCfRows(CF_DEFAULT);
try { const _s=localStorage.getItem('cfData'); if(_s){const _d=JSON.parse(_s);if(Array.isArray(_d))cfData=_normalizeCfRows(_d);} } catch(e){}
function saveCfData(){try{localStorage.setItem('cfData',JSON.stringify(cfData));}catch(e){}}
let cfDeletedKeys = [];
try {
  const _s=localStorage.getItem('cfDeletedKeys');
  if(_s){const _d=JSON.parse(_s);if(Array.isArray(_d))cfDeletedKeys=[...new Set(_d.map(key=>_boundedStoredText(key,220)).filter(Boolean))].slice(0,5000);}
} catch(e){}
function saveCfDeletedKeys(){try{localStorage.setItem('cfDeletedKeys',JSON.stringify(cfDeletedKeys));}catch(e){}}
function cfDeletionKey(item){
  if (!item) return '';
  if (item.divKey) return `div:${item.divKey}`;
  if (item.atId && item.date && item.date!=='미정') return `auto:${item.atId}:${String(item.date).slice(0,7)}`;
  return '';
}
function rememberCfDeletion(item){
  const key = cfDeletionKey(item);
  if (key && !cfDeletedKeys.includes(key)){
    cfDeletedKeys.push(key);
    saveCfDeletedKeys();
  }
  if (item && item.atId && item.date && item.date!=='미정'){
    const ym = String(item.date).slice(0,7);
    const at = autoTransferData.find(x=>x.id===item.atId);
    if (at){
      if (!Array.isArray(at.skipMonths)) at.skipMonths=[];
      if (!at.skipMonths.includes(ym)) at.skipMonths.push(ym);
      saveAutoTransfers(false);
    }
  }
  return key;
}
// 지운 줄을 되돌릴 때(되돌리기 알림) rememberCfDeletion 이 남긴 표시를 거둔다 — 그 지우기가 새로 남긴 것만(지우기 전에 cfDeletionMarks 로 잰다)
function cfDeletionMarks(item){
  const key = cfDeletionKey(item);
  const ym = item && item.atId && item.date && item.date!=='미정' ? String(item.date).slice(0,7) : '';
  const at = ym ? autoTransferData.find(x=>x.id===item.atId) : null;
  return { key: key && !cfDeletedKeys.includes(key) ? key : '', skip: at && !(Array.isArray(at.skipMonths) && at.skipMonths.includes(ym)) ? { id: at.id, ym } : null };
}
function forgetCfDeletion(marks){
  if (!marks) return;
  if (marks.key){ cfDeletedKeys = cfDeletedKeys.filter(k=>k!==marks.key); saveCfDeletedKeys(); }
  if (marks.skip){
    const at = autoTransferData.find(x=>x.id===marks.skip.id);
    if (at && Array.isArray(at.skipMonths)){ at.skipMonths = at.skipMonths.filter(m=>m!==marks.skip.ym); saveAutoTransfers(false); }
  }
}
// 현금 흐름 카테고리 색 — 테마마다 한 벌(2026-12-10 '라이트·다크'): 저축·적립 = 강조색, 들어온 돈 = 진한 글자색 계열, 지출 = 강조 계열 옅은 단계 + 회색.
// 값은 그릴 때마다 지금 테마의 hex 를 돌려준다(SVG fill 속성·그라데이션은 CSS 변수를 못 읽는다).
const cfColors = ((L,D)=>{ const o={}; for (const k in L) Object.defineProperty(o,k,{enumerable:true,get(){ return (typeof isDarkTheme==='function' && isDarkTheme()) ? D[k] : L[k]; }}); return o; })({'교통/차량':'#93a59b','교육':'#aecbbb','급여':'#2d3a33','기타':'#b9c2bc','문화/생활':'#7aa892','식비':'#5e9479','의료/건강':'#a3ada7','저축/투자':'#2d6a4f','주거/통신':'#6f7d75','배당금':'#3f7f62','대출납입금':'#8a948e','관리비':'#6f7d75','세금':'#b8862e','부부 송금':'#b9c2bc','아내 지출(추정)':'#93b9a5','적립식':'#2d6a4f','카드값':'#8a948e'},{'교통/차량':'#8e8c86','교육':'#bdb9b0','급여':'#eeede9','기타':'#6f6d68','문화/생활':'#c99545','식비':'#e8c88a','의료/건강':'#a8a59e','저축/투자':'#e0a44a','주거/통신':'#b07d33','배당금':'#7cc79a','대출납입금':'#7a7872','관리비':'#b07d33','세금':'#d8d6d0','부부 송금':'#6f6d68','아내 지출(추정)':'#f3dcae','적립식':'#e0a44a','카드값':'#7a7872'});
// 자동이체 등록 데이터: {id, owner, type, cat, desc, amt, cycle, dayOfWeek, dayOfMonth,
// isFixedCost:true|false|undefined(기존 데이터 검토 필요), startMonth, endMonth, lastApplied}
let autoTransferData = [];
try { const s=localStorage.getItem('autoTransferData'); if(s) autoTransferData=_normalizeAutoTransfers(JSON.parse(s)); } catch(e){}

function _cfLocalDateKey(date){
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
}

// 공휴일은 _krHolidaySet(연도) 하나로만 판정한다. 예전에는 2026년 목록을 따로
// 하드코딩했지만 계산기가 그 22일을 모두 산출했고, 오히려 하드코딩 쪽이 추석
// 대체공휴일(2026-09-28)을 빠뜨리고 있었다. 연도가 바뀌어도 손댈 필요가 없다.
function _isKrBankBusinessDay(date){
  const dow=date.getDay();
  return dow!==0 && dow!==6 && !_isKrPublicHoliday(date);
}

function _nextKrBankBusinessDay(date){
  const result=new Date(date.getFullYear(),date.getMonth(),date.getDate());
  for(let guard=0;guard<14&&!_isKrBankBusinessDay(result);guard++) result.setDate(result.getDate()+1);
  return result;
}

function _normalizeAutoTransferSchedules(list=autoTransferData){
  let changed=false;
  (Array.isArray(list)?list:[]).forEach(at=>{
    if(at&&at.cycle==='month-start'){
      at.cycle='monthly';
      at.dayOfMonth=1;
      changed=true;
    }
  });
  return changed;
}

function _autoTransferScheduledDate(at,y,m){
  const lastDay=new Date(y,m,0).getDate();
  const day=at&&at.cycle==='month-end' ? lastDay : Math.min(Math.max(1,Number(at&&at.dayOfMonth)||1),lastDay);
  const nominal=new Date(y,m-1,day);
  return at&&at.businessDayRule==='exact' ? nominal : _nextKrBankBusinessDay(nominal);
}

function _autoTransferMonthlyOccurrences(at,y,m){
  if(!at||!['monthly','month-end','month-start'].includes(at.cycle))return [];
  const result=[];
  for(const offset of [0,-1]){
    const nominal=new Date(y,m-1+offset,1);
    const ny=nominal.getFullYear(),nm=nominal.getMonth()+1;
    if(!_autoTransferActiveInMonth(at,ny,nm))continue;
    const actual=_autoTransferScheduledDate(at,ny,nm);
    if(actual.getFullYear()===y&&actual.getMonth()+1===m)result.push({date:actual,scheduleMonth:`${ny}-${String(nm).padStart(2,'0')}`});
  }
  return result;
}

_normalizeAutoTransferSchedules();

function saveAutoTransfers(syncRemote=true){
  try{localStorage.setItem('autoTransferData',JSON.stringify(autoTransferData));}catch(e){}
  if(syncRemote && typeof saveExtDataToKV==='function') saveExtDataToKV();
}

/** 월별 유효 자동이체 금액 – amountChanges 타임라인을 반영 */
function _effectiveAutoTransferAmt(at, y, m) {
  if (!at) return 0;
  // 대출 상환 조건이 있으면 그 달 납입액(원리금균등·원금균등·만기일시)이 금액이다
  if (at.loan) return loanPaymentFor(at.loan, y, m);
  let amt = at.amt || 0;
  if (Array.isArray(at.amountChanges) && at.amountChanges.length) {
    // from 이 (y,m) 이하인 최신 변경분 적용
    const sorted = at.amountChanges.slice().sort((a,b)=>{
      const [ay,amo] = (a.from||'0-0').split('-').map(Number);
      const [by,bmo] = (b.from||'0-0').split('-').map(Number);
      return ay!==by ? ay-by : amo-bmo;
    });
    for (const ch of sorted) {
      if (!ch || !ch.from) continue;
      const [cy, cm] = ch.from.split('-').map(Number);
      if (y > cy || (y === cy && m >= cm)) amt = ch.amt;
    }
  }
  return amt;
}

function applyAutoTransfers() {
  const today = new Date();
  const ym = today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0');
  let changed = false;
  autoTransferData.forEach(at => {
    const monthlyCycle=['monthly','month-end','month-start'].includes(at.cycle);
    const scheduledDate=monthlyCycle?_autoTransferScheduledDate(at,today.getFullYear(),today.getMonth()+1):today;
    const scheduledKey=_cfLocalDateKey(scheduledDate);
    if (at.lastApplied === ym) {
      // 구버전이 월초·지정일 자동이체를 페이지를 연 날짜로 저장한 경우,
      // 연결된 현재 월 행을 실제 예정일로 1회 교정한다.
      if(monthlyCycle){
        const legacy=cfData.find(item=>item.atId===at.id&&item.isAuto===true&&String(item.date||'').slice(0,7)===ym);
        if(legacy&&legacy.date!==scheduledKey){legacy.date=scheduledKey;legacy.scheduleMonth=ym;changed=true;}
      }
      return;
    }
    // 시작 월 이전이면 적용 금지 (4월 등록 자동이체가 3월 이하로 소급되지 않도록)
    if (at.startMonth) {
      const [sy, sm] = at.startMonth.split('-').map(Number);
      if (today.getFullYear() < sy || (today.getFullYear() === sy && (today.getMonth()+1) < sm)) return;
    }
    // 종료 월 이후면 적용 금지
    if (at.endMonth) {
      const [ey, em] = at.endMonth.split('-').map(Number);
      if (today.getFullYear() > ey || (today.getFullYear() === ey && (today.getMonth()+1) > em)) return;
    }
    // 카드로 내는 고정비는 줄로 굳히지 않는다 — 통장에서는 카드값 한 줄로 빠진다(예정으로만 보이고, 카드값이 생기면 사라진다)
    if (typeof cfAutoTransferPaidByCard === 'function' && cfAutoTransferPaidByCard(at)) return;
    // 통장 파일로 바꾼 달은 그 사람 자동이체를 다시 더하지 않는다(파일에 이미 들어 있다 — pages/bank-import.js)
    if (typeof cfImportCovers === 'function' && cfImportCovers(at.owner||'미지정', ym)) return;
    let shouldApply = false;
    if (monthlyCycle && _cfLocalDateKey(today)>=scheduledKey) shouldApply = true;
    else if (at.cycle === 'weekly' || at.cycle === 'daily') shouldApply = true;
    if (shouldApply) {
      const dateStr = monthlyCycle?scheduledKey:_cfLocalDateKey(today);
      // 매주·매일은 한 달에 한 줄로 굳히므로 그달 횟수만큼(예정 행 _cfAutoTransferMonthAmount 와 같은 값) — 예전엔 한 번 치만 남아 그달 합계가 모자랐다
      const effAmt = _effectiveAutoTransferAmt(at, today.getFullYear(), today.getMonth()+1) * (monthlyCycle?1:_autoTransferTimesInMonth(at, today.getFullYear(), today.getMonth()+1));
      cfData.push({date:dateStr, type:at.type, cat:at.cat, desc:'[자동] '+at.desc, amt:effAmt, owner:at.owner||'미지정', isAuto:true, atId:at.id, scheduleMonth:ym, cycleLabel:_getCycleLabel(at)});
      at.lastApplied = ym;
      changed = true;
    }
  });
  if (changed) { saveAutoTransfers(false); saveCfData(); renderCashFlow(); saveExtDataToKV(); }
}

function _getCycleLabel(at) {
  let s = CYCLE_LABEL[at.cycle]||at.cycle||'자동';
  if (at.cycle==='weekly') s += ' '+DOW_LABELS[_autoTransferDow(at)]+'요일';
  if (at.cycle==='monthly') s += ' '+at.dayOfMonth+'일';
  return s;
}

// 자동이체 등록 — 현금 흐름 기록 창의 '지출 > 자동이체 (매달)' 탭이 값을 넘긴다(2026-11-26: 입력 칸 대신 창).
// v = {type, cat, desc, amt, cycle, dom, dow, owner, isFixedCost, isGift, payCard}
function addAutoTransfer(v) {
  if (isMobileLayout()) return; // 모바일은 조회 전용
  v = v || {};
  const type = v.type === '수입' ? '수입' : '지출';
  const cat = v.cat || '기타';
  const desc = String(v.desc || '').trim();
  const amt = Number(v.amt) || 0;
  const cycle = ['daily','weekly','monthly','month-end'].includes(v.cycle) ? v.cycle : 'monthly';
  const dom = parseInt(v.dom) || 1;
  const dow = Number.isInteger(v.dow) ? v.dow : 1;
  const owner = v.owner;
  const isFixedCost = !!v.isFixedCost;
  // '증여 이체' 체크 — 가족 증여 화면의 '자동이체를 증여로 연결' 목록에는 이 표식이 있는 지출만 나타난다
  const isGift = type==='지출' && !!v.isGift;
  if (!desc||!amt) { alert('내용과 금액을 입력하세요.'); return; }
  if (!OWNERS.includes(owner)) { alert('소유주를 선택하세요.'); return; }
  const today = new Date();
  const ym = today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0');
  const at = {id:Date.now(), owner, type, cat, desc, amt, cycle, dayOfMonth:dom, dayOfWeek:dow, isFixedCost, businessDayRule:'next', lastApplied:'', startMonth: ym};
  if (isGift) at.isGift = true;
  if (type==='지출' && v.payCard) at.payCard = true;
  autoTransferData.push(at);
  saveAutoTransfers(false);
  // 이미 도래한 월간 일정만 실제 예정일로 상세 내역에 추가한다.
  const monthlyCycle=['monthly','month-end'].includes(cycle);
  const scheduledDate=monthlyCycle?_autoTransferScheduledDate(at,today.getFullYear(),today.getMonth()+1):today;
  if(!at.payCard&&(!monthlyCycle||_cfLocalDateKey(today)>=_cfLocalDateKey(scheduledDate))){
    const dateStr=monthlyCycle?_cfLocalDateKey(scheduledDate):_cfLocalDateKey(today);
    cfData.push({date:dateStr, type, cat, desc: '[자동] ' + desc, amt, owner, isAuto:true, atId:at.id, scheduleMonth:ym, cycleLabel:_getCycleLabel(at)});
    at.lastApplied=ym;
  }
  saveCfData();
  saveExtDataToKV();
  renderCashFlow();
  renderFixedCostView();
}

function deleteAutoTransfer(id) {
  if (isMobileLayout()) return; // 모바일은 조회 전용
  // 확인창 없이 바로 지우고 알림의 '되돌리기'로 되살린다(2026-12-09 사용자 결정 — 인터랙션 시안).
  // 연결된 [자동] 내역도 함께 사라진다는 것은 알림 설명 줄에 적는다.
  const atIdx = autoTransferData.findIndex(a => a.id === id);
  const at = atIdx > -1 ? autoTransferData[atIdx] : null;
  autoTransferData = autoTransferData.filter(a => a.id !== id);
  const removed = [];
  if (at) {
    // desc/cat/type이 일치하는 [자동] cfData 제거 (동일 설명으로 생성된 과거 자동 기록 제거)
    const linked = c => c.isAuto === true && c.type === at.type && c.cat === at.cat && typeof c.desc === 'string' && c.desc.includes(at.desc);
    cfData.forEach((c, k) => { if (linked(c)) removed.push([k, c]); });
    cfData = cfData.filter(c => !linked(c));
    saveCfData();
  }
  saveAutoTransfers(false);
  saveExtDataToKV();
  if (typeof renderCashFlow === 'function') renderCashFlow();
  if (!at || typeof toastUndo !== 'function') return;
  toastUndo(`'${at.desc || at.cat || '자동이체'}' 자동이체를 지웠어요`, removed.length ? `[자동] 내역 ${removed.length}줄도 함께` : '', () => {
    if (autoTransferData.some(a => a.id === id)) return;   // 저장 실패로 이미 되돌아왔다
    autoTransferData.splice(Math.min(atIdx, autoTransferData.length), 0, at);
    removed.forEach(([k, c]) => cfData.splice(Math.min(k, cfData.length), 0, c));
    saveCfData();
    saveAutoTransfers(false);
    saveExtDataToKV();
    if (typeof renderCashFlow === 'function') renderCashFlow();
  });
}

/** 자동이체 취소 (현재 달까지는 유지, 다음 달부터 중단) */

/** 특정 달의 자동이체 예상 행을 실체화하여 수정 폼 열기 (해당 월만) */
function editAutoTransferMonth(atId, y, m) {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  const at = autoTransferData.find(x => x.id === atId);
  if (!at) return;
  // 사용자에게 적용 범위 확인 – 기본: "이 달부터 이후 전부"
  const choice = confirm(
    `이 자동이체의 금액/내용을 수정합니다.\n\n` +
    `[확인] → ${y}년 ${m}월부터 이후 모든 달에 반영\n` +
    `[취소] → ${y}년 ${m}월에만 예외적으로 반영\n`
  );
  if (choice) { editAutoTransferFromMonth(atId, y, m); return; }
  // 단일월 예외 수정: 해당 월 행을 실체화 후 편집 폼 오픈
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthlyCycle=['monthly','month-end','month-start'].includes(at.cycle);
  const monthlyOccurrences=monthlyCycle?_autoTransferMonthlyOccurrences(at,y,m):[];
  const times=_autoTransferTimesInMonth(at,y,m);
  const effAmt = _effectiveAutoTransferAmt(at, y, m);
  const total = effAmt * times;
  let day = 1;
  if (at.cycle==='monthly') day = Math.min(at.dayOfMonth||1, daysInMonth);
  else if (at.cycle==='month-end') day = daysInMonth;
  const dateStr = monthlyOccurrences.length
    ? _cfLocalDateKey(monthlyOccurrences[0].date)
    : `${y}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  const newEntry = {
    date: dateStr, type: at.type, cat: at.cat,
    desc: '[자동] ' + (at.desc||''), amt: total, owner:at.owner||'미지정',
    isAuto: true, atId: at.id, cycleLabel: _getCycleLabel(at)
  };
  cfData.push(newEntry);
  saveCfData();
  renderCashFlow();
  const newIdx = cfData.length - 1;
  if (typeof editCF === 'function') editCF(newIdx);
}

/** 특정 달부터 금액을 변경 (이후 모든 달에 자동 반영) */
function editAutoTransferFromMonth(atId, y, m) {
  const at = autoTransferData.find(x => x.id === atId);
  if (!at) return;
  if (at.loan) { alert('대출 상환 조건으로 금액을 계산하는 항목입니다. 현금 흐름 > 고정비 관리에서 ✎ 로 조건을 고치세요.'); return; }
  const curAmt = _effectiveAutoTransferAmt(at, y, m);
  const input = prompt(
    `${y}년 ${m}월부터 적용할 새로운 금액(원)을 입력하세요.\n현재 금액: ₩${curAmt.toLocaleString()}`,
    String(curAmt)
  );
  if (input === null) return;
  const newAmt = parseFloat((input||'').replace(/[^0-9.]/g,''));
  if (isNaN(newAmt) || newAmt < 0) { alert('유효한 숫자를 입력하세요.'); return; }
  if (!Array.isArray(at.amountChanges)) at.amountChanges = [];
  const fromKey = `${y}-${String(m).padStart(2,'0')}`;
  // 같은 from 키가 이미 있으면 덮어쓰기
  const existing = at.amountChanges.find(c=>c.from===fromKey);
  if (existing) existing.amt = newAmt;
  else at.amountChanges.push({from:fromKey, amt:newAmt});
  // (y,m) 이후로 이미 실체화된 cfData 항목의 금액도 업데이트 (해당 at.id 기준)
  cfData.forEach(c=>{
    if (c.atId !== atId) return;
    const cd = new Date(c.date);
    if (cd.getFullYear() > y || (cd.getFullYear()===y && cd.getMonth()+1 >= m)) {
      c.amt = newAmt;
    }
  });
  saveAutoTransfers(false);
  saveCfData();
  saveExtDataToKV();
  renderCashFlow();
  showToast(`${y}년 ${m}월부터 ₩${newAmt.toLocaleString()}로 바꿨어요`);   // 끝났다는 알림은 알림 쌓기로(2026-12-09)
}

/** 특정 달만 자동이체 적용 건너뛰기 (skipMonths) */
function skipAutoTransferMonth(atId, y, m) {
  if (isMobileLayout()) return; // 모바일은 조회 전용

  // 이 달만 vs 이 달부터 전부 선택
  const choice = confirm(
    `이 자동이체를 삭제합니다.\n\n` +
    `[확인] → ${y}년 ${m}월부터 이후 전부 삭제 (영구 중단)\n` +
    `[취소] → ${y}년 ${m}월에만 이번 한 달 건너뛰기\n`
  );
  if (choice) { deleteAutoTransferFromMonth(atId, y, m); return; }
  const at = autoTransferData.find(x => x.id === atId);
  if (!at) return;
  if (!Array.isArray(at.skipMonths)) at.skipMonths = [];
  const ymKey = `${y}-${String(m).padStart(2,'0')}`;
  if (!at.skipMonths.includes(ymKey)) at.skipMonths.push(ymKey);
  cfData = cfData.filter(c => !(
    c.atId === atId &&
    new Date(c.date).getFullYear() === y &&
    new Date(c.date).getMonth()+1 === m
  ));
  saveAutoTransfers(false);
  saveCfData();
  saveExtDataToKV();
  renderCashFlow();
}

/** 특정 달부터 자동이체 완전 중단 (이후 모든 달 삭제/미표시) */
function deleteAutoTransferFromMonth(atId, y, m) {
  const at = autoTransferData.find(x => x.id === atId);
  if (!at) return;
  // 시작월 이전을 끝으로 설정하면 전체 삭제
  const [sy, sm] = (at.startMonth||'').split('-').map(Number);
  if (sy && (y < sy || (y===sy && m <= sm))) {
    autoTransferData = autoTransferData.filter(x=>x.id!==atId);
    cfData = cfData.filter(c=>c.atId !== atId);
  } else {
    // endMonth = (y,m-1) → (y,m) 부터는 표시/적용 안됨
    const em = m - 1;
    if (em <= 0) at.endMonth = `${y-1}-12`;
    else at.endMonth = `${y}-${String(em).padStart(2,'0')}`;
    // (y,m) 이후 실체화된 cfData 제거
    cfData = cfData.filter(c=>{
      if (c.atId !== atId) return true;
      const cd = new Date(c.date);
      return !(cd.getFullYear() > y || (cd.getFullYear()===y && cd.getMonth()+1 >= m));
    });
  }
  saveAutoTransfers(false);
  saveCfData();
  saveExtDataToKV();
  renderCashFlow();
  showToast(`${y}년 ${m}월부터 이 자동이체를 멈춰요`);   // 끝났다는 알림은 알림 쌓기로(2026-12-09)
}

function renderAutoTransfers() {
  const tbody = document.getElementById('at-table-body'); if (!tbody) return;
  if (!autoTransferData.length) { tbody.innerHTML='<tr><td colspan="6" style="text-align:center;padding:16px;color:var(--t3)">등록된 자동이체가 없습니다.</td></tr>'; return; }
  const _now = new Date();
  tbody.innerHTML = autoTransferData.map(at => {
    let cycleStr = CYCLE_LABEL[at.cycle]||at.cycle;
    if (at.cycle==='weekly') cycleStr += ' '+DOW_LABELS[_autoTransferDow(at)]+'요일';
    if (at.cycle==='monthly') cycleStr += ' '+at.dayOfMonth+'일';
    return `<tr>
      <td class="text-left">${at.type==='수입'?'<span style="color:var(--up)">수입</span>':'<span style="color:var(--dn)">지출</span>'}</td>
      <td class="text-left">${_cfEsc(at.cat)}</td>
      <td class="text-left">${_cfEsc(at.desc)}</td>
      <td style="text-align:right;font-family:var(--font-num)">₩${Math.round(_effectiveAutoTransferAmt(at,_now.getFullYear(),_now.getMonth()+1)).toLocaleString()}</td>
      <td class="text-left">${_cfEsc(cycleStr)}</td>
      <td><button class="btn-action" type="button" aria-label="${_cfEsc(at.desc)} 자동이체 삭제" onclick="deleteAutoTransfer(${Number(at.id)||0})">✕</button></td>
    </tr>`;
  }).join('');
}

function _cfEsc(value) { return escHtml(value); }

function _cfMonthKey(date=new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
}

function switchCashFlowSection(section, btn) {
  _cfSection = section === 'fixed' ? 'fixed' : 'monthly';
  const monthly = document.getElementById('cf-monthly-section');
  const fixed = document.getElementById('cf-fixed-section');
  if (monthly) { monthly.style.display = _cfSection === 'monthly' ? '' : 'none'; monthly.classList.toggle('cf-section-hidden', _cfSection !== 'monthly'); }
  if (fixed) fixed.style.display = _cfSection === 'fixed' ? 'flex' : 'none';
  document.querySelectorAll('.cf-section-tab').forEach(tab => {
    const active = tab === btn || tab.id === `cf-section-tab-${_cfSection}`;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  if (_cfSection === 'fixed') renderFixedCostView();
  else requestAnimationFrame(()=>{ if(typeof cfFlowRender==='function') cfFlowRender(); });   // 숨어 있던 동안 폭이 0 이었다
  if (typeof navSideSync === 'function') navSideSync();   // PC 사이드바 하위 메뉴(월별·고정비)의 지금 표시
}

function _autoTransferActiveInMonth(at, y, m) {
  if (!at) return false;
  const ym = `${y}-${String(m).padStart(2,'0')}`;
  if (at.startMonth && ym < at.startMonth) return false;
  if (at.endMonth && ym > at.endMonth) return false;
  if (Array.isArray(at.skipMonths) && at.skipMonths.includes(ym)) return false;
  return true;
}

function _autoTransferMonthlyEquivalent(at, y, m) {
  const amount = _effectiveAutoTransferAmt(at, y, m);
  if (at.cycle === 'daily') return amount * 365 / 12;
  if (at.cycle === 'weekly') return amount * 52 / 12;
  if (at.cycle === 'quarterly') return amount / 3;
  if (at.cycle === 'yearly') return amount / 12;
  return amount;
}

function _fixedCostCycleText(at) {
  if (at.cycle === 'weekly') return `매주 ${DOW_LABELS[_autoTransferDow(at)]}요일`;
  if (at.cycle === 'month-start') return '매월초';
  if (at.cycle === 'month-end') return '매월말';
  if (at.cycle === 'daily') return '매일';
  if (at.cycle === 'quarterly') return '분기';
  if (at.cycle === 'yearly') return '매년';
  return `매월 ${Math.max(1,Math.min(31,Number(at.dayOfMonth)||1))}일`;
}

// 매주 자동이체의 요일(0 = 일요일). 저장값 정규화(_normalizeAutoTransfers)의 기본값 1(월요일)과 같다 —
// 예전 'at.dayOfWeek||1' 은 일요일(0)을 월요일로 읽었다(2026-12-10).
function _autoTransferDow(at){ const d=Number(at&&at.dayOfWeek); return Number.isInteger(d)&&d>=0&&d<=6?d:1; }
// 한 달에 몇 번 나가나 — 매월은 _autoTransferMonthlyOccurrences, 매주는 그달에 그 요일이 실제로 몇 번 있나(4~5번),
// 매일은 그달 날 수. 예전에는 매주를 늘 4번(⌊날 수 ÷ 7⌋)으로 셌다(2026-12-10 점검). 분기·매년은 0(화면에서 만들 수 없는 옛 값).
function _autoTransferTimesInMonth(at, y, m){
  if (!at) return 0;
  if (['monthly','month-end','month-start'].includes(at.cycle)) return _autoTransferMonthlyOccurrences(at,y,m).length;
  const days=new Date(y,m,0).getDate();
  if (at.cycle==='daily') return days;
  if (at.cycle==='weekly') { const first=(_autoTransferDow(at)-new Date(y,m-1,1).getDay()+7)%7; return Math.floor((days-1-first)/7)+1; }
  return 0;
}
function _autoTransferOccursOn(at, date) {
  const y=date.getFullYear(),m=date.getMonth()+1,day=date.getDate();
  if (['monthly','month-end','month-start'].includes(at.cycle)) {
    const wanted=_cfLocalDateKey(date);
    return _autoTransferMonthlyOccurrences(at,y,m).some(row=>_cfLocalDateKey(row.date)===wanted);
  }
  if (!_autoTransferActiveInMonth(at,y,m)) return false;
  if (at.cycle === 'daily') return true;
  if (at.cycle === 'weekly') return date.getDay() === _autoTransferDow(at);
  if (at.cycle === 'yearly') {
    const startMonth=Number(String(at.startMonth||'').slice(5,7))||1;
    return m===startMonth && day===Math.min(Number(at.dayOfMonth)||1,new Date(y,m,0).getDate());
  }
  if (at.cycle === 'quarterly') {
    const startMonth=Number(String(at.startMonth||'').slice(5,7))||1;
    return ((m-startMonth+12)%3===0) && day===Math.min(Number(at.dayOfMonth)||1,new Date(y,m,0).getDate());
  }
  return day === Math.min(Number(at.dayOfMonth)||1,new Date(y,m,0).getDate());
}

function _nextFixedCostDate(at, fromDate=new Date()) {
  const cursor=new Date(fromDate.getFullYear(),fromDate.getMonth(),fromDate.getDate());
  for(let offset=0;offset<=370;offset++){
    const d=new Date(cursor);d.setDate(cursor.getDate()+offset);
    if(_autoTransferOccursOn(at,d)) return d;
  }
  return null;
}

function _fixedCostOwnerMatches(at) {
  return cfInScope(at && at.owner);
}

// 수입 대비 고정비율의 수입 — 다 끝난 지난달 수입 합계(cfMonthTotals 한 곳, 소유주 탭 범위 그대로).
// 이번 달 수입은 월급날 전에는 월급이 빠져 비율이 부풀었다(2026-12-10 소연 '월급은 포함 안 되어있는 것 같은데').
// 지난달 기록이 없을 때만 이번 달에 적힌 수입을 쓴다.
function _fixedCostIncomeBase(y,m) {
  const p=new Date(y,m-2,1), py=p.getFullYear(), pm=p.getMonth()+1;
  const prev=cfMonthTotals(py,pm).tIn;
  // 이름은 'N월 수입'(짧게) — 예전 '지난달(11월) 수입 ₩8,150,000 기준'은 1180~1280px 에서 금액 끝이 말줄임으로 잘렸다(2026-12-10)
  if(prev>0) return {income:prev,label:`${pm}월 수입`};
  const cur=cfMonthTotals(y,m).tIn;
  return {income:cur>0?cur:0,label:`${m}월 수입`};
}

// 합산된(included) 고정비를 카테고리로 접어 비중을 낸다. 이미 표에서 도는
// _autoTransferMonthlyEquivalent 를 그대로 가중치로 쓴다 — 새 계산 없음.
function _fixedCostDistribution(included, y, m, dcaTotal = 0) {
  const byCat = new Map();
  included.forEach(at => {
    const cat = at.cat || '기타';
    const amt = _autoTransferMonthlyEquivalent(at, y, m);
    byCat.set(cat, (byCat.get(cat) || 0) + amt);
  });
  // 부부 적립식 매수(2026-11-24) — '적립식' 한 칸. 값은 _fixedCostDcaGroup 의 월 환산 합 그대로.
  if (dcaTotal > 0) byCat.set('적립식', (byCat.get('적립식') || 0) + dcaTotal);
  const total = [...byCat.values()].reduce((s, v) => s + v, 0);
  return [...byCat.entries()]
    .map(([cat, amount]) => ({ cat, amount, pct: total > 0 ? amount / total * 100 : 0 }))
    .sort((a, b) => b.amount - a.amount);
}
// 색은 cfColors(월별 현금흐름 차트와 같은 정의) 를 그대로 쓴다 — 카테고리별 색이
// 화면마다 달라지지 않는다. 차트 라이브러리 없이 .sim-stack(100% 누적 막대) 패턴을
// 재사용한다.
function _fixedCostDistributionHtml(included, y, m, dcaTotal = 0) {
  const dist = _fixedCostDistribution(included, y, m, dcaTotal);
  if (!dist.length) return '<p class="cf-fixed-dist-empty">합산된 고정비가 없어 분포를 표시할 수 없습니다.</p>';
  const bar = `<div class="sim-stack" role="img" aria-label="카테고리별 고정비 비중">${dist.map(d =>
    `<span style="width:${d.pct.toFixed(2)}%;background:${cfColors[d.cat] || '#94a3c8'}" title="${_cfEsc(d.cat)} ${d.pct.toFixed(1)}%"></span>`
  ).join('')}</div>`;
  const legend = `<div class="cf-fixed-dist-legend">${dist.map(d =>
    `<div class="cf-fixed-dist-item"><i style="background:${cfColors[d.cat] || '#94a3c8'}"></i><span>${_cfEsc(d.cat)}</span><b>₩${Math.round(d.amount).toLocaleString()}</b><small>${d.pct.toFixed(1)}%</small></div>`
  ).join('')}</div>`;
  return bar + legend;
}
// ── 한 달 중 언제 빠지나(2026-11-30 사용자 결정 A안) — 분포 카드 아래 ──
// 이번 달 날짜마다 고정비가 얼마 나가는지를 막대로 보이고, 월급일(점선)과 견준다.
// 새 일정 규칙을 만들지 않는다: 자동이체는 _autoTransferOccursOn·_effectiveAutoTransferAmt(일정 화면과 같다),
// 적립식은 cbDcaScheduledOn·cbDcaPerOrderKRW. 그래서 매주 항목은 이 달에 실제로 걸리는 횟수만큼 잡히고,
// 막대 합은 월 환산 합계(위 카드)와 조금 다를 수 있다 — 카드 설명에 '이번 달 날짜 기준'이라고 적는다.
// 월급일은 그 사람의 '급여' 수입 자동이체가 이 달에 걸리는 날, 없으면 최근 석 달 '급여' 기록 중 가장 큰 줄의 날짜.
function _fixedCostPayday(owner, y, m){
  const days=new Date(y,m,0).getDate();
  const at=(autoTransferData||[]).find(a=>a&&a.type==='수입'&&a.cat==='급여'&&a.owner===owner&&_autoTransferActiveInMonth(a,y,m));
  if(at){for(let d=1;d<=days;d++){if(_autoTransferOccursOn(at,new Date(y,m-1,d)))return d;}}
  for(let k=0;k<3;k++){
    const t=new Date(y,m-1-k,1), ym=`${t.getFullYear()}-${String(t.getMonth()+1).padStart(2,'0')}`;
    const best=(cfData||[]).filter(r=>r&&r.type==='수입'&&r.cat==='급여'&&r.owner===owner&&!r.xferRole&&_cfRowYm(r)===ym&&/^\d{4}-\d{2}-\d{2}/.test(String(r.date)))
      .sort((a,b)=>(Number(b.amt)||0)-(Number(a.amt)||0))[0];
    if(best) return Math.min(Number(String(best.date).slice(8,10))||1,days);
  }
  return null;
}
function _fixedCostByDay(included, dcaRows, y, m){
  const n=new Date(y,m,0).getDate();
  const days=Array.from({length:n},(_,k)=>({d:k+1,bank:0,card:0,items:[]}));
  const add=(d,amt,item)=>{if(!(amt>0))return;const s=days[d-1];if(item.card)s.card+=amt;else s.bank+=amt;s.items.push({...item,amt});};
  (included||[]).forEach(at=>{
    const amt=_effectiveAutoTransferAmt(at,y,m);
    for(let d=1;d<=n;d++) if(_autoTransferOccursOn(at,new Date(y,m-1,d))) add(d,amt,{name:at.desc||at.cat||'',owner:at.owner||'',card:at.payCard===true});
  });
  (dcaRows||[]).forEach(r=>{
    const i=(pfolioData||[])[r.idx]; if(!i||typeof cbDcaScheduledOn!=='function') return;
    const amt=cbDcaPerOrderKRW(i);
    for(let d=1;d<=n;d++) if(cbDcaScheduledOn(i,new Date(y,m-1,d,12))) add(d,amt,{name:`${r.name} 적립식`,owner:r.owner,card:false});
  });
  const owners=_cfOwner==='전체'?(typeof CF_OWNERS!=='undefined'?CF_OWNERS:['본인','아내']):[_cfOwner];
  const paydays=owners.map(o=>({owner:o,day:_fixedCostPayday(o,y,m)})).filter(p=>p.day);
  // 월급 전 통장에서: 사람마다 자기 월급일 전에 통장에서 나가는 몫(카드 결제는 카드값 날 빠지므로 뺀다)
  let beforePay=0;
  paydays.forEach(p=>days.forEach(s=>{if(s.d<p.day)s.items.forEach(it=>{if(!it.card&&it.owner===p.owner)beforePay+=it.amt;});}));
  const total=days.reduce((a,s)=>a+s.bank+s.card,0), card=days.reduce((a,s)=>a+s.card,0);
  const peak=days.reduce((b,s)=>(s.bank+s.card)>(b?b.bank+b.card:0)?s:b,null);
  return {days,paydays,beforePay,total,card,peak};
}
function _fixedCostWhenHtml(included, dcaRows, y, m){
  const r=_fixedCostByDay(included,dcaRows,y,m);
  if(!(r.total>0)) return '<p class="cf-fixed-dist-empty">이번 달에 나갈 고정비가 없습니다.</p>';
  const won=v=>`₩${Math.round(v).toLocaleString()}`;
  const max=Math.max(...r.days.map(s=>s.bank+s.card));
  const payAt=new Map(); r.paydays.forEach(p=>payAt.set(p.day,[...(payAt.get(p.day)||[]),p.owner]));
  const bars=r.days.map(s=>{
    const t=s.bank+s.card;
    const pay=payAt.get(s.d);
    const tip=t>0?`${m}월 ${s.d}일 · ${won(t)}\n`+s.items.map(it=>`${it.owner?it.owner+' · ':''}${it.name}${it.card?' (카드)':''} ${won(it.amt)}`).join('\n'):'';
    return `<div class="cf-when-day${pay?' is-payday':''}"${tip?` data-tip="${_cfEsc(tip)}"`:''}>${pay?`<span class="cf-when-pay" aria-hidden="true"><em>월급</em></span>`:''}`+
      (s.card>0?`<i class="is-card" style="height:${(s.card/max*100).toFixed(1)}%"></i>`:'')+
      (s.bank>0?`<i style="height:${(s.bank/max*100).toFixed(1)}%"></i>`:'')+`</div>`;
  }).join('');
  const n=r.days.length;
  const ticks=[1,10,20,n].map(d=>`<span style="left:${((d-.5)/n*100).toFixed(2)}%">${d}일</span>`).join('');
  const payText=!r.paydays.length?'':(new Set(r.paydays.map(p=>p.day)).size===1?`${r.paydays[0].day}일`:r.paydays.map(p=>`${p.owner} ${p.day}일`).join(' · '));
  const left=r.paydays.length
    ?`<div class="cf-when-stat" data-tip="${_cfEsc(`월급이 들어오기 전(${r.paydays.map(p=>`${p.owner} ${p.day}일 전`).join(', ')})에 통장에서 나가는 고정비입니다. 카드 결제는 카드값 날 빠지므로 뺐습니다. 이만큼은 통장에 남아 있어야 합니다.`)}"><small>월급 전 통장에서</small><b>${won(r.beforePay)}</b></div>`
    :`<div class="cf-when-stat"><small>가장 많이 빠지는 날 · ${r.peak.d}일</small><b>${won(r.peak.bank+r.peak.card)}</b></div>`;
  const right=`<div class="cf-when-stat" data-tip="카드로 결제 표시한 고정비입니다. 그 날 통장에서 빠지지 않고 카드값 날 한꺼번에 빠집니다."><small>카드값으로 나가는 몫</small><b>${won(r.card)}</b></div>`;
  return `<p class="cf-when-note">이번 달 날짜 기준 · <i class="cf-when-key"></i>통장에서 · <i class="cf-when-key is-card"></i>카드로${payText?` · <i class="cf-when-key is-pay"></i>월급 ${payText}`:''}</p>`+
    `<div class="cf-when-bars" role="img" aria-label="${m}월 날짜별 고정비. 합계 ${won(r.total)}${payText?`, 월급 ${payText}`:''}">${bars}</div>`+
    `<div class="cf-when-axis" aria-hidden="true">${ticks}</div>`+
    `<div class="cf-when-stats">${left}${right}</div>`;
}
// ── 적립식 매수(2026-11-24 사용자 결정: 부부 적립식을 고정비에 포함) ──
// 부부 월급에서 나가는 돈이라 본인·아내 적립식만 고정비 내역·합계·분포·수입 대비 비율에 넣는다.
// 자녀1·아버지 적립식은 뺀다 — 자녀1 은 이미 고정비에 있는 증여 이체로 사므로 넣으면 같은 돈이 두 번 빠진다.
// 금액은 켜 둔(dcaState 'on') 규칙의 월 환산(cbDcaPerMonthKRW) 그대로다. 현금 안전판의 '월 필수지출'(finMonthlyFixedCost)에는 넣지 않는다.
function _fixedCostDcaGroup(ownerF){
  const couple=typeof CF_OWNERS!=='undefined'?CF_OWNERS:['본인','아내'];
  const inScope=o=>(!ownerF||ownerF==='전체')?couple.includes(o):o===ownerF;
  const perMonth=i=>typeof cbDcaPerMonthKRW==='function'?cbDcaPerMonthKRW(i):0;
  const rows=(pfolioData||[]).map((i,idx)=>({i,idx})).filter(({i})=>i&&dcaHasRule(i)&&dcaState(i)==='on'&&inScope(i.owner))
    .map(({i,idx})=>({idx,owner:i.owner||'',name:i.name||i.tkr||'',tkr:i.tkr||'',
      label:typeof cbDcaRuleLabel==='function'?cbDcaRuleLabel(i):(i.dcaCycle||''),monthly:perMonth(i)}))
    .sort((a,b)=>b.monthly-a.monthly||String(a.name).localeCompare(String(b.name),'ko'));
  return {rows,total:rows.reduce((s,r)=>s+r.monthly,0)};
}
// 고정비 표의 적립식 줄 — 수정은 같은 적립식 설정 창(cbDcaEdit)
function _fixedCostDcaRowHtml(r){
  const owner=r.owner||'미지정';
  const edit=Number.isSafeInteger(r.idx)?`<button class="btn-action" onclick="cbDcaEdit(${r.idx})" title="적립식 설정 수정">✎</button>`:'';
  return `<tr class="cf-fixed-row-dca"><td class="text-left"><span class="cf-fixed-owner">${_cfEsc(owner)}</span></td><td class="text-left cf-fixed-secondary">적립식</td><td class="text-left"><span class="cf-fixed-item"><span class="cf-fixed-item-name" title="${_cfEsc(r.name)}">${_cfEsc(r.name)}</span></span></td><td class="text-left">${_cfEsc(r.label)}</td><td class="text-right">₩${Math.round(r.monthly).toLocaleString()}</td><td class="text-right cf-fixed-secondary">₩${Math.round(r.monthly*12).toLocaleString()}</td><td class="text-right cf-fixed-actions">${edit}</td></tr>`;
}
function renderFixedCostView() {
  const body=document.getElementById('cf-fixed-table-body');
  if(!body) return;
  const now=new Date(), y=now.getFullYear(),m=now.getMonth()+1;
  const ownerExpenses=autoTransferData.filter(at=>at.type==='지출'&&_fixedCostOwnerMatches(at));
  const excluded=ownerExpenses.filter(at=>at.isFixedCost===false);
  const visible=ownerExpenses.filter(at=>at.isFixedCost!==false||_cfShowExcluded);
  const included=visible.filter(at=>at.isFixedCost===true&&_autoTransferActiveInMonth(at,y,m));
  const pending=visible.filter(at=>at.isFixedCost==null);
  const fixedMonthly=included.reduce((sum,at)=>sum+_autoTransferMonthlyEquivalent(at,y,m),0);
  // 부부 적립식 매수도 고정비 합계에 넣는다(2026-11-24 사용자 결정) — 월 고정비·연간·수입 대비 비율·분포가 같은 합계를 쓴다
  const dcaGroup=_fixedCostDcaGroup(_cfOwner);
  const monthly=fixedMonthly+dcaGroup.total;
  const annual=monthly*12;
  const incomeBase=_fixedCostIncomeBase(y,m), income=incomeBase.income;
  const ratio=income>0?monthly/income*100:null;
  const nextList=included.map(at=>({at,date:_nextFixedCostDate(at,now)})).filter(x=>x.date).sort((a,b)=>a.date-b.date);
  const next=nextList[0];
  const monthlyEl=document.getElementById('cf-fixed-monthly');if(monthlyEl)monthlyEl.textContent=`₩${Math.round(monthly).toLocaleString()}`;
  const annualEl=document.getElementById('cf-fixed-annual');if(annualEl)annualEl.textContent=`₩${Math.round(annual).toLocaleString()}`;
  const ratioEl=document.getElementById('cf-fixed-ratio');if(ratioEl)ratioEl.textContent=ratio==null?'-':`${ratio.toFixed(1)}%`;
  const ratioNote=document.getElementById('cf-fixed-ratio-note');if(ratioNote)ratioNote.textContent=income>0?`${incomeBase.label} ₩${Math.round(income).toLocaleString()}`:'지난달·이번 달 수입 내역이 없습니다';
  const nextEl=document.getElementById('cf-fixed-next');if(nextEl)nextEl.textContent=next?`₩${Math.round(_effectiveAutoTransferAmt(next.at,next.date.getFullYear(),next.date.getMonth()+1)).toLocaleString()}`:'-';
  const nextNote=document.getElementById('cf-fixed-next-note');if(nextNote)nextNote.textContent=next?`${next.date.getMonth()+1}월 ${next.date.getDate()}일 · ${next.at.owner||'미지정'} · ${next.at.desc}`:'예정된 결제가 없습니다';
  const monthNote=document.getElementById('cf-fixed-monthly-note');if(monthNote)monthNote.textContent=`${cfScopeLabel()} · ${included.length+dcaGroup.rows.length}개 항목`;
  const review=document.getElementById('cf-fixed-review-note');if(review)review.textContent=pending.length?`기존 자동이체 ${pending.length}건은 소유주와 고정비 여부를 확인해야 합계에 반영됩니다.`:'분류가 완료된 고정비만 합산합니다.';
  const badge=document.getElementById('cf-fixed-pending-badge');if(badge){badge.style.display=pending.length?'inline-flex':'none';badge.textContent=String(pending.length);}
  // PC 사이드바 하위 메뉴 '고정비 관리' 옆 같은 숫자(navSideHtml 이 그릴 때는 위 배지를 읽는다)
  document.querySelectorAll('.side-sub-badge[data-cf-pending]').forEach(b=>{b.hidden=!pending.length;b.textContent=String(pending.length);});
  const excludedToggle=document.getElementById('cf-fixed-excluded-toggle');if(excludedToggle){excludedToggle.style.display=excluded.length?'':'none';excludedToggle.textContent=_cfShowExcluded?`제외 항목 숨기기`:`제외 항목 ${excluded.length}건`;excludedToggle.classList.toggle('active',_cfShowExcluded);}
  const distEl=document.getElementById('cf-fixed-dist');if(distEl)distEl.innerHTML=_fixedCostDistributionHtml(included,y,m,dcaGroup.total);
  const whenEl=document.getElementById('cf-fixed-when');if(whenEl)whenEl.innerHTML=_fixedCostWhenHtml(included,dcaGroup.rows,y,m);
  // 카드 아래 한 줄: 그중 적립식이 얼마인지. '저축/투자' 고정비가 같이 있으면 증권계좌 이체와 적립식이 같은 돈일 수 있어 '중복 주의'.
  // 증여 이체는 자녀 계좌로 가는 돈이라(그 적립식은 이 합계에 없다) 겹침 대상에서 뺀다.
  const savingCount=included.filter(at=>(typeof FIN_SAVING_CATS!=='undefined'?FIN_SAVING_CATS:['저축/투자']).includes(at.cat)&&!_autoTransferIsGift(at)).length;
  const dcaSum=document.getElementById('cf-fixed-dca-sum');
  // 카드로 내는 고정비 — 고정비 합계에는 넣되(실제로 매달 나가는 돈이다), 현금 흐름에서는 카드값 안에 있으므로 한 번만 센다
  const cardMonthly=included.filter(at=>at.payCard===true).reduce((sum,at)=>sum+_autoTransferMonthlyEquivalent(at,y,m),0);
  if(dcaSum){
    const parts=[];
    if(dcaGroup.rows.length) parts.push(`그중 적립식 ₩${Math.round(dcaGroup.total).toLocaleString()}${savingCount?` <span class="cal-net-warn" tabindex="0" data-tip="고정비에 '저축/투자' 자동이체가 ${savingCount}건 있습니다. 증권계좌로 보내는 그 돈으로 적립식 매수를 한다면 같은 돈이 두 번 들어갑니다.">중복 주의</span>`:''}`);
    if(cardMonthly>0) parts.push(`<span data-tip="카드로 결제 표시한 고정비입니다. 통장에서는 카드값 한 줄로 빠지므로, 현금 흐름에서는 카드값이 있는 달에 따로 더하지 않습니다.">그중 카드 결제 ₩${Math.round(cardMonthly).toLocaleString()}</span>`);
    dcaSum.hidden=!parts.length;
    dcaSum.innerHTML=parts.join(' · ');
  }

  const rows=visible.slice().sort((a,b)=>{
    const ap=a.isFixedCost===true?0:(a.isFixedCost==null?1:2),bp=b.isFixedCost===true?0:(b.isFixedCost==null?1:2);
    return ap-bp||String(a.owner||'').localeCompare(String(b.owner||''),'ko')||String(a.desc||'').localeCompare(String(b.desc||''),'ko');
  });
  body.innerHTML=rows.length?rows.map(at=>{
    const isPending=at.isFixedCost==null;
    const isExcluded=at.isFixedCost===false;
    const active=_autoTransferActiveInMonth(at,y,m);
    const monthlyAmt=_autoTransferMonthlyEquivalent(at,y,m);
    const owner=at.owner||'미지정';
    const safeId=Number.isSafeInteger(Number(at.id))?Number(at.id):0;
    const ownerCell=isPending&&!OWNERS.includes(at.owner)
      ?`<select class="cf-fixed-inline-owner" aria-label="${_cfEsc(at.desc)} 소유주" onchange="setAutoTransferOwner(${safeId},this.value)"><option value="">미지정</option>${OWNERS.map(o=>`<option value="${o}">${o}</option>`).join('')}</select>`
      :`<span class="cf-fixed-owner">${_cfEsc(owner)}</span>`;
    const state=isExcluded?'<span class="cf-fixed-state is-ended">제외</span>':(isPending?'<span class="cf-fixed-state is-pending">분류 필요</span>':(!active?'<span class="cf-fixed-state is-ended">종료</span>':'<span class="cf-fixed-state is-included">합산</span>'));
    // 증여 이체 표식은 그 줄에만 작은 글자로 보인다(2026-11-24, 사용자 요청) — 표에서 켜고 끄는 버튼은 없앴다.
    // 표식은 고정비 등록·수정 폼의 '증여 이체' 체크로 붙이고 뗀다(✎ 수정).
    const giftTag=_autoTransferIsGift(at)?'<span class="cf-fixed-state is-gift" title="증여 이체 — 가족 증여 화면에서 연결할 수 있습니다">증여</span>':'';
    const cardTag=(at.payCard===true&&at.type==='지출'?'<span class="cf-fixed-state is-card" title="카드로 결제 — 통장에서는 카드값 한 줄로 빠집니다. 현금 흐름에서 카드값이 있는 달에는 따로 더하지 않습니다.">카드</span>':'');
    const actions=(isExcluded
      ?`<button class="btn-action" onclick="restoreFixedCost(${safeId})" title="고정비 검토 대상으로 복원">↺</button>`
      :isPending
      ?`<button class="btn-action" onclick="includeFixedCost(${safeId})" title="고정비로 포함">✓</button><button class="btn-action" onclick="editFixedCost(${safeId})" title="확인 후 수정">✎</button><button class="btn-action" onclick="excludeFixedCost(${safeId})" title="고정비에서 제외">✕</button>`
      :`<button class="btn-action" onclick="editFixedCost(${safeId})" title="수정">✎</button><button class="btn-action" onclick="excludeFixedCost(${safeId})" title="고정비에서 제외">✕</button>`);
    // 대출 상환 조건이 있으면 바로 아래 줄(항목 칸부터 끝까지)에 방식·금리·잔여·잔액 — 좁은 항목 칸에 넣으면 잘린다
    const loanRow=at.loan?`<tr class="cf-fixed-loan-row"><td colspan="2"></td><td colspan="5" class="text-left"><small class="cf-fixed-loan-note">${_cfEsc(_loanStatusText(at.loan,y,m))}</small></td></tr>`:'';
    return `<tr class="${isPending?'cf-fixed-row-pending':''}${isExcluded?' cf-fixed-row-excluded':''}${at.loan?' has-loan':''}"><td class="text-left">${ownerCell}</td><td class="text-left cf-fixed-secondary">${_cfEsc(at.cat||'-')}</td><td class="text-left"><span class="cf-fixed-item"><span class="cf-fixed-item-name" title="${_cfEsc(at.desc||'')}">${_cfEsc(at.desc||'-')}</span>${state}${giftTag}${cardTag}</span></td><td class="text-left">${_cfEsc(_fixedCostCycleText(at))}</td><td class="text-right">${isPending?'-':`₩${Math.round(monthlyAmt).toLocaleString()}`}</td><td class="text-right cf-fixed-secondary">${isPending?'-':`₩${Math.round(monthlyAmt*12).toLocaleString()}`}</td><td class="text-right cf-fixed-actions">${actions}</td></tr>${loanRow}`;
  }).join('')+dcaGroup.rows.map(_fixedCostDcaRowHtml).join('')
  :(dcaGroup.rows.length?dcaGroup.rows.map(_fixedCostDcaRowHtml).join(''):'<tr><td colspan="7" class="cf-fixed-empty">등록된 고정비가 없습니다.</td></tr>');
}

function toggleFixedCostScheduleFields() {
  const cycle=document.getElementById('cf-fixed-cycle')?.value;
  const day=document.getElementById('cf-fixed-day-group');
  const dow=document.getElementById('cf-fixed-dow-group');
  if(day)day.style.display=cycle==='monthly'?'':'none';
  if(dow)dow.style.display=cycle==='weekly'?'':'none';
}

// ── 고정비 등록 폼의 대출 상환 조건(2026-11-18 4차) ──
// 카테고리가 '대출납입금'이면 조건 칸이 보이고, 원금을 적으면 금액 칸은 이번 달 계산 납입액(읽기 전용)이 된다.
// 첫 납입 월은 연도·월 선택 목록이다(오래된 대출은 브라우저 월 달력으로 과거 이동이 어렵다 — 증여 시작 월과 같은 이유).
function _fixedLoanFillMonthPickers(ym){
  const ySel=document.getElementById('cf-fixed-loan-y'), mSel=document.getElementById('cf-fixed-loan-m');
  if(!ySel||!mSel) return;
  const now=new Date(), [vy,vm]=String(ym||_cfMonthKey()).split('-').map(Number);
  const years=[]; for(let yy=now.getFullYear()+2;yy>=now.getFullYear()-40;yy--) years.push(yy);
  if(vy&&!years.includes(vy)) years.push(vy);
  ySel.innerHTML=years.map(yy=>`<option value="${yy}"${yy===vy?' selected':''}>${yy}년</option>`).join('');
  mSel.innerHTML=Array.from({length:12},(_,i)=>i+1).map(mm=>`<option value="${mm}"${mm===vm?' selected':''}>${mm}월</option>`).join('');
}
// 폼 값 → {loan|null, error}. 원금이 비어 있으면 대출 조건 없이(금액 칸 그대로) 저장한다.
function _fixedLoanFromForm(){
  if(document.getElementById('cf-fixed-cat')?.value!=='대출납입금') return {loan:null};
  const raw=String(document.getElementById('cf-fixed-loan-principal')?.value||'').replace(/,/g,'').trim();
  if(!raw) return {loan:null};
  const principal=Number(raw);
  const rate=Number(document.getElementById('cf-fixed-loan-rate')?.value);
  const term=Number(document.getElementById('cf-fixed-loan-term')?.value);
  const unit=Number(document.getElementById('cf-fixed-loan-term-unit')?.value)||12;
  const months=Math.round(term*unit);
  const yy=Number(document.getElementById('cf-fixed-loan-y')?.value), mm=Number(document.getElementById('cf-fixed-loan-m')?.value);
  if(!(principal>0)) return {loan:null,error:'대출 원금을 숫자로 입력하세요.'};
  if(!Number.isFinite(rate)||rate<0||rate>30||String(document.getElementById('cf-fixed-loan-rate')?.value||'').trim()==='') return {loan:null,error:'연 금리를 0~30% 사이로 입력하세요.'};
  if(!(months>=1&&months<=600)) return {loan:null,error:'대출 기간을 1개월~50년 사이로 입력하세요.'};
  if(!(yy>=1900&&mm>=1&&mm<=12)) return {loan:null,error:'첫 납입 월을 고르세요.'};
  const method=document.getElementById('cf-fixed-loan-method')?.value;
  return {loan:_normalizeLoanTerms({method,principal,rate,months,start:`${yy}-${String(mm).padStart(2,'0')}`})};
}
function _loanYmKo(ym){ const [yy,mm]=String(ym||'').split('-').map(Number); return yy&&mm?`${yy}년 ${mm}월`:''; }
function _loanStatusText(loan,y,m){
  const st=loanStatusFor(loan,y,m); if(!st) return '';
  const head=`${LOAN_METHOD_LABEL[loan.method]||''} · 연 ${Number(loan.rate).toLocaleString(undefined,{maximumFractionDigits:2})}%`;
  if(st.phase==='before') return `${head} · ${_loanYmKo(loan.start)} 납입 시작 · ${loan.months}개월`;
  if(st.phase==='done') return `${head} · 상환 끝(${_loanYmKo(st.end)})`;
  return `${head} · 잔여 ${st.remaining}개월 · 잔액 ₩${Math.round(st.balance).toLocaleString()}`;
}
function fixedCostLoanPreview(){
  const out=document.getElementById('cf-fixed-loan-preview'), amt=document.getElementById('cf-fixed-amt');
  const {loan,error}=_fixedLoanFromForm();
  const usesLoan=!!loan;
  if(amt){ amt.readOnly=usesLoan; amt.classList.toggle('is-computed',usesLoan); }
  if(!out) return;
  if(!loan){ out.textContent=error&&String(document.getElementById('cf-fixed-loan-principal')?.value||'').trim()?error:'원금을 비워 두면 금액 칸에 적은 값으로 매달 같은 금액을 기록합니다.'; return; }
  const now=new Date(), y=now.getFullYear(), m=now.getMonth()+1;
  const rows=loanSchedule(loan), st=loanStatusFor(loan,y,m);
  const shown=st.phase==='active'?st.row:(st.phase==='before'?rows[0]:null);
  if(amt) amt.value=shown?Math.round(shown.payment).toLocaleString():'0';
  const label=st.phase==='active'?'이번 달 납입':(st.phase==='before'?'첫 달 납입':'상환 끝');
  out.textContent=shown
    ?`${label} ₩${shown.payment.toLocaleString()} (이자 ₩${shown.interest.toLocaleString()} · 원금 ₩${shown.principal.toLocaleString()}) · 만기 ${_loanYmKo(st.end)} · ${_loanStatusText(loan,y,m).split(' · ').slice(2).join(' · ')} — 월 이자 = 잔액 × 연 금리 ÷ 12 로 계산한 추정값입니다.`
    :`${_loanYmKo(st.end)}에 상환이 끝난 대출입니다. 이후 달에는 기록하지 않습니다.`;
}
function toggleFixedCostLoanFields(){
  const isLoan=document.getElementById('cf-fixed-cat')?.value==='대출납입금';
  const box=document.getElementById('cf-fixed-loan'); if(box) box.hidden=!isLoan;
  const ySel=document.getElementById('cf-fixed-loan-y'); if(isLoan&&ySel&&!ySel.options.length) _fixedLoanFillMonthPickers();
  const cycle=document.getElementById('cf-fixed-cycle');
  if(cycle){ if(isLoan) cycle.value='monthly'; cycle.disabled=isLoan; toggleFixedCostScheduleFields(); }
  if(isLoan) fixedCostLoanPreview();
  else { const amt=document.getElementById('cf-fixed-amt'); if(amt){ amt.readOnly=false; amt.classList.remove('is-computed'); } }
}
function _fixedLoanFillForm(loan){
  const set=(id,v)=>{const el=document.getElementById(id); if(el) el.value=v;};
  set('cf-fixed-loan-method',loan?loan.method:'annuity');
  set('cf-fixed-loan-principal',loan?Math.round(loan.principal).toLocaleString():'');
  set('cf-fixed-loan-rate',loan?String(loan.rate):'');
  const byYears=loan&&loan.months%12===0;
  set('cf-fixed-loan-term',loan?String(byYears?loan.months/12:loan.months):'');
  set('cf-fixed-loan-term-unit',loan&&!byYears?'1':'12');
  _fixedLoanFillMonthPickers(loan?loan.start:_cfMonthKey());
}

function resetFixedCostForm() {
  const edit=document.getElementById('cf-fixed-edit-id');if(edit)edit.value='';
  const title=document.getElementById('cf-fixed-form-title');if(title)title.textContent='고정비 등록';
  const submit=document.getElementById('cf-fixed-submit');if(submit)submit.textContent='등록';
  const cancel=document.getElementById('cf-fixed-cancel');if(cancel)cancel.style.display='none';
  const desc=document.getElementById('cf-fixed-desc');if(desc)desc.value='';
  const amt=document.getElementById('cf-fixed-amt');if(amt)amt.value='';
  const cycle=document.getElementById('cf-fixed-cycle');if(cycle)cycle.value='monthly';
  const day=document.getElementById('cf-fixed-day');if(day)day.value='25';
  const start=document.getElementById('cf-fixed-start');if(start)start.value=_cfMonthKey();
  const owner=document.getElementById('cf-fixed-owner');if(owner)owner.value=_cfOwner==='전체'?'본인':_cfOwner;
  const gift=document.getElementById('cf-fixed-gift');if(gift)gift.checked=false;
  const card=document.getElementById('cf-fixed-card');if(card)card.checked=false;
  const catSel=document.getElementById('cf-fixed-cat');
  if(catSel){catSel.querySelectorAll('option[data-temp]').forEach(o=>o.remove());if(catSel.selectedIndex<0)catSel.selectedIndex=0;}
  _fixedLoanFillForm(null);
  toggleFixedCostLoanFields();
  toggleFixedCostScheduleFields();
}

function submitFixedCost() {
  if(isMobileLayout())return;
  const id=Number(document.getElementById('cf-fixed-edit-id')?.value)||0;
  const owner=document.getElementById('cf-fixed-owner')?.value;
  const cat=document.getElementById('cf-fixed-cat')?.value||'기타';
  const desc=document.getElementById('cf-fixed-desc')?.value.trim();
  const {loan,error:loanError}=_fixedLoanFromForm();
  if(loanError){alert(loanError);return;}
  const now=new Date(), nowY=now.getFullYear(), nowM=now.getMonth()+1;
  const loanRows=loan?loanSchedule(loan):[];
  // 대출이면 금액은 상환 일정이 정한다(이번 달, 아직 시작 전이면 첫 달 납입액) — 다른 경로의 `!at.amt` 확인을 통과하도록 같이 적어 둔다
  const amt=loan?(loanPaymentFor(loan,nowY,nowM)||(loanRows[0]?loanRows[0].payment:0)):Number((document.getElementById('cf-fixed-amt')?.value||'').replace(/,/g,''));
  const cycle=loan?'monthly':(document.getElementById('cf-fixed-cycle')?.value||'monthly');
  const day=Math.max(1,Math.min(31,Number(document.getElementById('cf-fixed-day')?.value)||1));
  const dow=Number(document.getElementById('cf-fixed-dow')?.value)||0;
  let start=document.getElementById('cf-fixed-start')?.value||_cfMonthKey();
  const isGift=!!document.getElementById('cf-fixed-gift')?.checked;
  const payCard=!!document.getElementById('cf-fixed-card')?.checked;
  if(!OWNERS.includes(owner)){alert('소유주를 선택하세요.');return;}
  if(!desc||(!loan&&(!amt||amt<0))){alert('항목과 금액을 입력하세요.');return;}
  // 첫 납입이 앱 시작 월보다 늦으면 그 달부터 센다. 만기 뒤에는 기록하지 않는다.
  const maturity=loanRows.length?loanRows[loanRows.length-1].month:'';
  if(loan&&loan.start>start) start=loan.start;
  const existing=autoTransferData.find(at=>at.id===id);
  if(existing){
    const changeFrom=_cfMonthKey();
    const oldMaturity=existing.loan?(loanSchedule(existing.loan).slice(-1)[0]||{}).month:'';
    Object.assign(existing,{owner,type:'지출',cat,desc,cycle,dayOfMonth:day,dayOfWeek:dow,startMonth:start,isFixedCost:true,businessDayRule:existing.businessDayRule||'next'});
    _setAutoTransferGift(existing,isGift);
    if(typeof _setAutoTransferPayCard==='function') _setAutoTransferPayCard(existing,payCard);
    if(loan){
      existing.loan=loan; existing.amt=amt; existing.endMonth=maturity;
      // 이번 달부터 이미 기록된 이 자동이체의 현금 흐름 줄을 상환 일정 값으로 맞춘다(지난 달 기록은 그대로)
      let cfChanged=false;
      cfData.forEach(c=>{
        if(c.atId!==id||!c.isAuto) return;
        const k=String(c.date||'').slice(0,7); if(k<changeFrom) return;
        const [cy,cm]=k.split('-').map(Number); const v=loanPaymentFor(loan,cy,cm);
        if(c.amt!==v){ c.amt=v; cfChanged=true; }
      });
      if(cfChanged) saveCfData();
    }else{
      // 대출 조건을 지우면 그 만기로 잡아 둔 종료 월도 푼다
      if(existing.loan&&existing.endMonth===oldMaturity) existing.endMonth='';
      delete existing.loan;
      if(start>changeFrom){
        existing.amt=amt;
        existing.amountChanges=(existing.amountChanges||[]).filter(ch=>ch.from<start);
      }else{
        existing.amountChanges=(existing.amountChanges||[]).filter(ch=>ch.from<changeFrom);
        existing.amountChanges.push({from:changeFrom,amt});
      }
    }
  }else{
    const row={id:Date.now(),owner,type:'지출',cat,desc,amt,cycle,dayOfMonth:day,dayOfWeek:dow,startMonth:start,endMonth:maturity,lastApplied:'',isFixedCost:true,businessDayRule:'next'};
    if(loan) row.loan=loan;
    if(isGift) row.isGift=true;
    if(payCard) row.payCard=true;
    autoTransferData.push(row);
  }
  saveAutoTransfers();
  resetFixedCostForm();
  renderFixedCostView();
  renderCashFlow();
}

function editFixedCost(id) {
  if(isMobileLayout())return;
  const at=autoTransferData.find(x=>x.id===id);if(!at)return;
  document.getElementById('cf-fixed-edit-id').value=String(id);
  document.getElementById('cf-fixed-owner').value=OWNERS.includes(at.owner)?at.owner:(_cfOwner==='전체'?'본인':_cfOwner);
  // 목록에 없는 카테고리(예: 월별 화면에서 등록한 '저축/투자')는 선택지를 잠시 더해 그대로 보존한다 — 없으면 '기타'로 바뀌어 저장된다
  const catSel=document.getElementById('cf-fixed-cat');
  if(at.cat&&![...catSel.options].some(o=>o.value===at.cat)){const o=document.createElement('option');o.textContent=at.cat;o.dataset.temp='1';catSel.appendChild(o);}
  catSel.value=at.cat||'기타';
  document.getElementById('cf-fixed-desc').value=at.desc||'';
  const now=new Date();
  document.getElementById('cf-fixed-amt').value=Number(_effectiveAutoTransferAmt(at,now.getFullYear(),now.getMonth()+1)||0).toLocaleString();
  document.getElementById('cf-fixed-cycle').value=['monthly','month-end','weekly'].includes(at.cycle)?at.cycle:'monthly';
  document.getElementById('cf-fixed-day').value=at.dayOfMonth||1;
  document.getElementById('cf-fixed-dow').value=String(at.dayOfWeek||0);
  document.getElementById('cf-fixed-start').value=at.startMonth||_cfMonthKey();
  const giftEl=document.getElementById('cf-fixed-gift');if(giftEl)giftEl.checked=_autoTransferIsGift(at);
  const cardEl=document.getElementById('cf-fixed-card');if(cardEl)cardEl.checked=at.payCard===true;
  // 대출 상환 조건이 있으면 채우고, 없으면 빈 칸 — 기존 대출납입금은 여기서 조건을 적어 다시 등록한다(같은 자동이체 id)
  _fixedLoanFillForm(at.loan||null);
  toggleFixedCostLoanFields();
  document.getElementById('cf-fixed-form-title').textContent='고정비 수정';
  document.getElementById('cf-fixed-submit').textContent='수정';
  document.getElementById('cf-fixed-cancel').style.display='';
  toggleFixedCostScheduleFields();
  document.getElementById('cf-fixed-desc').focus();
}

// '증여 이체' 표식(isGift) — 가족 증여 화면의 연결 목록은 이 표식이 있는 지출 자동이체만 보여 준다.
// 예전에 증여로 연결해 둔 것(giftKind)은 표식이 없어도 증여 이체로 본다(저장값 정리도 같은 규칙, _normalizeAutoTransfers).
function _autoTransferIsGift(at){ return !!at&&at.type==='지출'&&(at.isGift===true||at.giftKind==='child'||at.giftKind==='spouse'); }
// 표식을 끄면 증여 연결(giftKind·giftFrom)도 함께 푼다 — 목록에서 사라진 이체가 기록장에 계속 더해지지 않게.
function _setAutoTransferGift(at,on){
  if(!at) return;
  if(on&&at.type==='지출'){ at.isGift=true; return; }
  delete at.isGift; delete at.giftKind; delete at.giftFrom;
}
// '카드로 결제' 표식(payCard) — 켜면 카드값 줄이 이미 있는 달에 굳혀 둔 이 고정비 줄을 지운다(카드값과 두 번 세지 않게).
// 카드값이 아직 없는 달의 줄은 남긴다 — 그 달 카드값을 기록(또는 통장 파일로 바꾸기)하면 그때 한 번만 남는다.
function _setAutoTransferPayCard(at,on){
  if(!at) return;
  if(!(on&&at.type==='지출')){ delete at.payCard; return; }
  at.payCard=true;
  let removed=0;
  for(let k=cfData.length-1;k>=0;k--){
    const c=cfData[k];
    if(c&&c.atId===at.id&&c.isAuto&&c.owner===at.owner&&cfCardBillCovers(at.owner,_cfRowYm(c))){ cfData.splice(k,1); removed++; }
  }
  if(removed) saveCfData();
}
function setAutoTransferOwner(id,owner) {
  if(isMobileLayout())return;
  const at=autoTransferData.find(x=>x.id===id);if(!at||!OWNERS.includes(owner))return;
  at.owner=owner;
  saveAutoTransfers();
  renderFixedCostView();
}

function includeFixedCost(id) {
  if(isMobileLayout())return;
  const at=autoTransferData.find(x=>x.id===id);if(!at)return;
  if(!OWNERS.includes(at.owner)){alert('먼저 소유주를 선택하세요.');return;}
  at.isFixedCost=true;
  saveAutoTransfers();
  renderFixedCostView();
}

function excludeFixedCost(id) {
  if(isMobileLayout())return;
  const at=autoTransferData.find(x=>x.id===id);if(!at)return;
  at.isFixedCost=false;
  saveAutoTransfers();
  resetFixedCostForm();
  renderFixedCostView();
}

function restoreFixedCost(id) {
  if(isMobileLayout())return;
  const at=autoTransferData.find(x=>x.id===id);if(!at)return;
  delete at.isFixedCost;
  saveAutoTransfers();
  renderFixedCostView();
}

function toggleExcludedFixedCosts() {
  _cfShowExcluded=!_cfShowExcluded;
  renderFixedCostView();
}

// 경제 캘린더/뉴스 데이터는 제거됨 (메뉴 삭제)
