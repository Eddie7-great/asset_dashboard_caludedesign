// pages/bank-import.js — 현금 흐름 > 거래내역 올리기(2026-11-30 사용자 결정)
//
// 본인은 지출을 하나씩 적지 않는다. 한 달에 한 번 쓰는 통장들의 거래내역 파일(PDF·엑셀)을 '파일 넣는 곳 하나'에
// 한꺼번에 올리면(통장 수·은행 제한 없음 — 2026-11-30 4차 사용자 결정, 은행을 바꿔도 양식을 정해 두지 않는다)
// 이 화면(브라우저) 안에서만 읽어, 달마다 '같은 적요끼리 묶은 줄'로 본인 수입·지출을 만든다.
// 파일은 서버로 보내지 않고 저장하지도 않는다 — 저장되는 것은 묶은 줄과 '적요 → 카테고리' 기억,
// 파일마다 붙인 이름(ext_data.cfImport)뿐이다. 이름은 계좌번호가 아니라 그 번호로 만든 짧은 기호(cfImpAcctFingerprint)에 붙여 기억한다.
//
// 규칙(사용자 결정):
//  - 두 통장 사이를 오간 돈(같은 금액이 한쪽에서 나가고 하루 안에 다른 쪽에 들어옴)은 지출·수입으로 세지 않는다.
//  - 적요마다 카테고리를 한 번만 고르면 다음 달부터 기억한다. '세지 않음'(아내 송금·내 다른 계좌 이체 등)도 고를 수 있다.
//  - 올린 달의 본인 기록은 파일 내용으로 '바꾼다'(파일이 더 정확하다 — 금액이 두 번 들어가지 않게).
//    바꾸지 않는 것: 아내 송금 묶음(xferRole), 배당(divKey·'배당금' — 증권 계좌로 들어온다).
//    그 달 본인 자동이체 예정·증여 이체 채움 줄은 다시 생기지 않는다(cfImportCovers — 통장 파일에 이미 들어 있다).
//  - 은행 이름은 화면에 쓰지 않는다. 파일은 '통장 1·2·3'으로 붙고 사용자가 이름을 바꿀 수 있다(통장별로 맞춰 보기에 쓰인다).
// 카드 명세서 탭은 메뉴만 있다 — 카드사 파일 양식을 받으면 그 카드 줄 안에서 나누기만 하도록 붙인다(합계 불변).

// 예전(칸 셋) 판에서 올린 줄의 통장 열쇠 → 이름. 새로 올리는 파일은 계좌 기호 열쇠를 쓴다.
const CF_IMP_ACCTS = { salary: '급여 통장', spare: '남은 돈 통장', check: '체크카드 통장' };
const CF_IMP_FILES_MAX = 8;          // 한 번에 올릴 수 있는 파일 수
const CF_IMP_NAMES_MAX = 40;         // 기억하는 통장 이름 수
const CF_IMP_SKIP = '세지 않음';
const CF_IMP_PAIR_DAYS = 1;          // 두 통장 사이 이체로 볼 날짜 차이(일)
const CF_IMP_MAP_MAX = 2000;         // 기억하는 적요 수 상한
const CF_IMP_PDFJS = {
  lib: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  libSri: 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
  worker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  workerSri: 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2',
  cmaps: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/',
};
let _cfImp = null;            // 창 상태(메모리만): {tab, step, files:{salary,spare,check}, picks, showAll, months, busy, error, msg}
let _cfImpReturnFocus = null, _cfImpDownOutside = false;

// ── 순수 함수: 글자·숫자·날짜 ──
// 적요 열쇠 — 전각을 반각으로, 공백을 하나로, 숫자는 지운다('카드대금 11월'·'편의점 1234점'이 달마다 갈리지 않게)
function cfImpNorm(s){
  let t = String(s == null ? '' : s);
  try { t = t.normalize('NFKC'); } catch (e) {}
  return t.replace(/[0-9]+/g, '').replace(/[\s()\[\]·.,_\-/*]+/g, ' ').trim().toUpperCase().slice(0, 100);
}
function cfImpNum(v){
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v == null ? '' : v).replace(/[,\s원₩]/g, '');
  if (s === '' || s === '-') return 0;
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}
// '2026-01-1712:34:56' · '2026.01.17 12:34:56' · '2026/01/17' · 엑셀 날짜 숫자 → 'YYYY-MM-DD'
function cfImpDate(v){
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(v) * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  const m = String(v == null ? '' : v).trim().match(/^(\d{4})[.\-/년 ]\s*(\d{1,2})[.\-/월 ]\s*(\d{1,2})/);
  if (!m) return '';
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// 계좌 기호 — 표 머리줄 위(파일 머리말)의 '계좌' 줄에 찍힌 번호를 짧은 기호로 바꾼다. 번호 자체는 어디에도 남기지 않는다.
// 32비트 FNV 해시라 기호에서 번호를 되찾을 수 없다(같은 기호가 되는 번호가 수백 개). 번호를 못 찾으면 null — 그 파일은 이름을 기억하지 않는다.
function cfImpAcctFingerprint(lines){
  for (const raw of (lines || [])) {
    const line = String(raw == null ? '' : raw);
    if (!/계좌/.test(line)) continue;
    const m = line.match(/\d[\d*\-\s]{6,}[\d*]/g);
    const tok = m && m.map(t => t.replace(/[\s-]/g, '')).find(t => (t.match(/\d/g) || []).length >= 6 && t.length >= 9 && t.length <= 20);
    if (!tok) continue;
    let h = 0x811c9dc5;
    for (let i = 0; i < tok.length; i++) { h ^= tok.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'a' + h.toString(36);
  }
  return null;
}
function cfImpDayDiff(a, b){ return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000); }

// ── 표 머리줄 → 칸 번호 ──
// 급여 통장 PDF: 거래일시|구분|적요|지급금액|입금금액|잔액. 남은 돈 통장 엑셀: 거래 일시|적요|거래 유형|거래 기관|계좌번호|거래 금액(부호)|거래 후 잔액|메모.
// 다른 은행으로 바꿔도 흔한 이름이면 그대로 읽힌다(찾으신·맡기신 금액, 출금·입금 금액, 내용 등).
const CF_IMP_HEAD = {
  date: ['거래일시', '거래일자', '거래일', '일시', '날짜', '거래날짜'],
  memo: ['적요', '내용', '기재내용', '거래내용', '받는분', '보낸분/받는분', '거래처'],
  kind: ['구분', '거래유형', '거래구분', '유형'],
  out: ['지급금액', '출금금액', '찾으신금액', '출금액', '출금'],
  inn: ['입금금액', '맡기신금액', '입금액', '입금'],
  amt: ['거래금액', '금액'],
  bal: ['잔액', '거래후잔액', '거래후 잔액'],
};
function cfImpHeaderIndex(cells){
  if (!Array.isArray(cells)) return null;
  const flat = cells.map(c => String(c == null ? '' : c).replace(/\s+/g, ''));
  const find = names => flat.findIndex(c => c && names.some(n => c === n.replace(/\s+/g, '')));
  const h = {}; Object.keys(CF_IMP_HEAD).forEach(k => { h[k] = find(CF_IMP_HEAD[k]); });
  if (h.date < 0 || h.memo < 0) return null;
  if (!((h.out >= 0 && h.inn >= 0) || h.amt >= 0)) return null;
  return h;
}
// 행 배열 → 거래 목록. 머리줄이 쪽마다 다시 나와도 다시 잡는다. 금액 0·날짜 없는 줄은 건너뛴다.
function cfImpRowsFromTable(rows, acct){
  const txs = [], pre = []; let h = null, skipped = 0, seenHead = false;
  (Array.isArray(rows) ? rows : []).forEach(cells => {
    const head = cfImpHeaderIndex(cells);
    if (head) { h = head; seenHead = true; return; }
    if (!seenHead && Array.isArray(cells)) { pre.push(cells.map(c => String(c == null ? '' : c)).join(' ')); return; }   // 머리말(계좌 기호만 뽑고 버린다)
    if (!h || !Array.isArray(cells)) return;
    const date = cfImpDate(cells[h.date]);
    if (!date) return;
    let amt;
    if (h.out >= 0 && h.inn >= 0) {
      const o = cfImpNum(cells[h.out]), i = cfImpNum(cells[h.inn]);
      if (o == null || i == null) { skipped++; return; }
      amt = Math.abs(i) - Math.abs(o);   // 출금 칸에 '-9,999' 처럼 부호를 붙여 찍는 은행도 있다 — 칸이 방향을 정한다
    } else {
      amt = cfImpNum(cells[h.amt]);
      if (amt == null) { skipped++; return; }
    }
    if (!amt) return;
    const memo = String(cells[h.memo] == null ? '' : cells[h.memo]).replace(/\s+/g, ' ').trim().slice(0, 120);
    const kind = h.kind >= 0 ? String(cells[h.kind] == null ? '' : cells[h.kind]).trim().slice(0, 40) : '';
    const bal = h.bal >= 0 && String(cells[h.bal] == null ? '' : cells[h.bal]).trim() !== '' ? cfImpNum(cells[h.bal]) : null;   // 빈 잔액 칸은 0 이 아니라 '없음'
    txs.push({ acct, date, memo, kind, amt: Math.round(amt), bal });
  });
  return { txs, skipped, header: seenHead, pre };
}
// 잔액 대조 — 앞 줄 잔액 + 이번 금액 = 이번 잔액이어야 한다(읽기가 어긋났는지 보는 검사, 순서는 파일 그대로 · 거꾸로 둘 다 본다)
function cfImpBalanceCheck(txs){
  const all = txs || [];
  const rows = all.filter(t => Number.isFinite(t.bal));
  if (rows.length < 2) return { checked: 0, bad: 0 };
  // 잔액 칸이 빈 줄(후불 교통 대금 등)의 금액은 다음 잔액 있는 줄까지 모아 함께 본다
  const bad = list => {
    let n = 0, prev = null, carry = 0;
    list.forEach(t => {
      if (!Number.isFinite(t.bal)) { carry += t.amt; return; }
      if (prev != null && Math.abs(prev + carry + t.amt - t.bal) > 1) n++;
      prev = t.bal; carry = 0;
    });
    return n;
  };
  const fwd0 = bad(all), rev0 = bad(all.slice().reverse());
  return { checked: rows.length - 1, bad: Math.min(fwd0, rev0) };
}

// ── PDF 글자 조각 → 행 ── items: [{str, x, y, w, page}] (pdf.js 좌표, y 는 아래에서 위로)
// 같은 높이의 조각을 한 줄로 모으고, 머리줄(거래일시·적요…)을 찾아 그 아래 줄을 칸에 나눈다(쪽마다 머리줄을 다시 잡는다).
function cfImpPdfRows(items){
  const out = [];
  out.pre = [];      // 첫 머리줄 위의 줄(파일 머리말) — 계좌 기호만 뽑고 버린다
  const pages = new Map();
  (items || []).forEach(it => {
    if (!it || !String(it.str || '').trim()) return;
    if (!pages.has(it.page)) pages.set(it.page, []);
    pages.get(it.page).push(it);
  });
  // 머리줄은 첫 쪽에만 찍고 다음 쪽부터 생략하는 은행도 있다 — 앞 쪽의 칸 위치를 이어 쓴다.
  let cols = null, dateCol = -1;
  [...pages.keys()].sort((a, b) => a - b).forEach(p => {
    const list = pages.get(p).slice().sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    list.forEach(it => {
      const line = lines.find(l => Math.abs(l.y - it.y) <= 3);
      if (line) line.items.push(it); else lines.push({ y: it.y, items: [it] });
    });
    lines.forEach(l => l.items.sort((a, b) => a.x - b.x));
    // 붙어 있는 조각을 한 칸 글자로 잇는다 — 글자 크기의 0.6배보다 가까우면 같은 칸('국세' '종합소득세', 머리줄 '거래' '일시').
    // 칸 사이 여백은 그보다 넓다. 이은 덩어리의 가운데를 가장 가까운 머리줄 칸에 넣는다(조각마다 넣으면 넓은 칸의 앞 낱말이 옆 칸으로 샌다).
    const chunks = l => {
      const w = [];
      l.items.forEach(it => {
        const last = w[w.length - 1], gap = Math.max(2, (it.h || 10) * 0.6);
        if (last && it.x - (last.x + last.w) < gap) {
          const sp = it.x - (last.x + last.w) > (it.h || 10) * 0.15 && !/\s$/.test(last.str) && !/^\s/.test(it.str) ? ' ' : '';
          last.str += sp + it.str; last.w = it.x + (it.w || 0) - last.x;
        } else w.push({ str: it.str, x: it.x, w: it.w || 0 });
      });
      return w;
    };
    // 한 거래를 여러 줄로 찍는 은행도 있다(위 날짜 · 가운데 금액·내용 · 아래 시각, 긴 구분·내용은 두 줄로 넘어감).
    // 날짜 칸에 날짜가 있는 줄부터 다음 날짜 줄 전까지, 줄 간격이 글자 두 줄 높이 안이면 한 거래로 모아 칸별로 잇는다.
    // 한 줄짜리 거래는 예전처럼 처리한다.
    const place = (ws, cells, sep) => ws.forEach(it => {
      const c = it.x + it.w / 2;
      let best = 0, bd = Infinity;
      cols.forEach((col, i) => { const d = Math.abs(col.c - c); if (d < bd) { bd = d; best = i; } });
      cells[best] = cells[best] ? cells[best] + sep + it.str : it.str;
    });
    // 날짜 뒤에 붙어 읽힌 글자('2026.04.27타행이체(출')는 떼어 낸다 — 날짜 칸과 옆 칸이 가까운 서식
    const splitDate = ws => ws.flatMap(w => {
      const m = String(w.str).match(/^(\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2})(?![\d:])(?!\s*\d{1,2}:\d)\s*(\S.*)$/);
      if (!m) return [w];
      const k = m[1].length / w.str.length;
      return [{ str: m[1], x: w.x, w: w.w * k }, { str: m[2], x: w.x + w.w * k, w: w.w * (1 - k) }];
    });
    let band = null;
    const flush = () => {
      if (!band) return;
      if (band.lines.length === 1 && band.lines[0].length === cols.length) out.push(band.lines[0].map(w => w.str.trim()));
      else {
        // 같은 줄 안의 조각은 띄어 쓰고, 다음 줄로 넘어간 글자는 붙여 쓴다(칸 안 줄바꿈). 날짜 칸만 날짜·시각 사이를 띄운다.
        const cells = cols.map(() => '');
        band.lines.forEach(ws => {
          const lc = cols.map(() => '');
          place(ws, lc, ' ');
          lc.forEach((v, i) => { if (v) cells[i] = cells[i] ? cells[i] + (i === dateCol ? ' ' : '') + v : v; });
        });
        out.push(cells.map(s => s.trim()));
      }
      band = null;
    };
    lines.forEach(l => {
      const raw = chunks(l);
      const labels = raw.map(w => w.str.trim());
      const head = cfImpHeaderIndex(labels);
      if (head) {
        flush();
        cols = raw.map(w => ({ label: w.str.trim(), c: w.x + w.w / 2 }));
        dateCol = head.date;
        out.push(cols.map(c => c.label));
        return;
      }
      if (!cols) { out.pre.push(labels.join(' ')); return; }
      const ws = splitDate(raw);
      const lh = Math.max(6, ...l.items.map(it => it.h || 10));
      const first = ws[0], fc = first ? first.x + first.w / 2 : 0;
      const nearDate = first && dateCol >= 0 && cols.reduce((bi, col, i) => Math.abs(col.c - fc) < Math.abs(cols[bi].c - fc) ? i : bi, 0) === dateCol;
      const startsRow = nearDate && cfImpDate(first.str.trim());
      if (startsRow) { flush(); band = { lines: [ws], y: l.y, h: lh }; return; }
      if (band && band.y - l.y > 0 && band.y - l.y <= 2 * Math.max(lh, band.h)) {
        band.lines.push(ws);
        band.y = l.y; band.h = lh;
        return;
      }
      flush();
      // 표 밖 줄(쪽 번호 등)은 날짜가 없어 거래로 읽히지 않는다
      const cells = cols.map(() => '');
      place(ws, cells, ' ');
      out.push(cells.map(s => s.trim()));
    });
    flush();
  });
  return out;
}

// ── 엑셀(xlsx) 읽기 — 표준 압축 해제(DecompressionStream)와 정규식만, 라이브러리 없음 ──
async function cfImpUnzip(buf, wanted){
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('엑셀 파일 형식이 아닙니다');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder('utf-8');
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (!wanted(name)) continue;
    const lnl = dv.getUint16(off + 26, true), lxl = dv.getUint16(off + 28, true);
    const data = u8.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize);
    if (method === 0) files[name] = dec.decode(data);
    else if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const text = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
      files[name] = dec.decode(text);
    }
  }
  return files;
}
function cfImpXmlText(s){
  return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');
}
function cfImpSheetRows(sheetXml, sharedXml){
  const shared = [];
  String(sharedXml || '').replace(/<si>([\s\S]*?)<\/si>/g, (_, si) => {
    let t = ''; si.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (__, x) => { t += x; return ''; });
    shared.push(cfImpXmlText(t)); return '';
  });
  const colIdx = ref => { const L = String(ref).replace(/\d+/g, ''); let n = 0; for (const ch of L) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
  const rows = [];
  String(sheetXml || '').replace(/<row\b[^>]*>([\s\S]*?)<\/row>/g, (_, body) => {
    const cells = [];
    body.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (__, attrs, inner) => {
      const r = (attrs.match(/\br="([A-Z]+\d+)"/) || [])[1]; const t = (attrs.match(/\bt="(\w+)"/) || [])[1] || '';
      const i = r ? colIdx(r) : cells.length;
      const v = ((inner || '').match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      let val = '';
      if (t === 's') val = shared[+v] ?? '';
      else if (t === 'inlineStr') { let x = ''; (inner || '').replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (___, y) => { x += y; return ''; }); val = cfImpXmlText(x); }
      else if (t === 'str' || t === 'b' || t === 'e') val = v == null ? '' : cfImpXmlText(v);
      else val = v == null ? '' : (Number.isFinite(Number(v)) ? Number(v) : cfImpXmlText(v));
      cells[i] = val; return '';
    });
    for (let k = 0; k < cells.length; k++) if (cells[k] === undefined) cells[k] = '';
    rows.push(cells); return '';
  });
  return rows;
}
async function cfImpXlsxRows(buf){
  const files = await cfImpUnzip(buf, n => n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheet = Object.keys(files).filter(n => n.startsWith('xl/worksheets/')).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, '')))[0];
  if (!sheet) throw new Error('엑셀 안에서 표를 찾지 못했습니다');
  return cfImpSheetRows(files[sheet], files['xl/sharedStrings.xml']);
}

// ── PDF 읽기 — pdf.js 를 이 창을 처음 쓸 때만 불러온다(CDN, SRI 고정) ──
function _cfImpLoadScript(src, sri){
  return new Promise((ok, fail) => {
    if ([...document.scripts].some(s => s.src === src)) return ok();
    const s = document.createElement('script');
    s.src = src; s.integrity = sri; s.crossOrigin = 'anonymous';
    s.onload = () => ok(); s.onerror = () => fail(new Error('PDF 읽기 도구를 불러오지 못했습니다'));
    document.head.appendChild(s);
  });
}
async function cfImpPdfItems(buf){
  // 작업 스레드 파일을 먼저 같은 화면에 올려 두면 pdf.js 가 별도 작업자 없이 이 화면에서 읽는다(외부 주소의 작업자는 막혀 있다)
  await _cfImpLoadScript(CF_IMP_PDFJS.worker, CF_IMP_PDFJS.workerSri);
  await _cfImpLoadScript(CF_IMP_PDFJS.lib, CF_IMP_PDFJS.libSri);
  const lib = window.pdfjsLib;
  if (!lib) throw new Error('PDF 읽기 도구를 불러오지 못했습니다');
  lib.GlobalWorkerOptions.workerSrc = CF_IMP_PDFJS.worker;
  const doc = await lib.getDocument({ data: new Uint8Array(buf), cMapUrl: CF_IMP_PDFJS.cmaps, cMapPacked: true, isEvalSupported: false }).promise;
  const items = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    tc.items.forEach(it => { if (it && typeof it.str === 'string') items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0, h: Math.abs(it.transform[3]) || it.height || 10, page: p }); });
  }
  try { doc.destroy(); } catch (e) {}
  return items;
}
// 파일 하나 → { acct(통장 열쇠), known(계좌 기호를 찾았나), name, kind, txs, skipped, from, to, check }.
// 열쇠는 계좌 기호, 못 찾으면 이번에만 쓰는 열쇠(fallback, 'f…') — 같은 열쇠의 거래끼리는 '내 통장끼리 오간 돈'으로 짝짓지 않는다.
function cfImpFileResult(rows, name, kind, fallback){
  const r = cfImpRowsFromTable(rows, '');
  if (!r.header) throw new Error('표 머리줄(거래일시·적요·금액)을 찾지 못했습니다 — 은행 거래내역 파일이 맞는지 확인해 주세요');
  if (!r.txs.length) throw new Error('거래를 하나도 읽지 못했습니다');
  const fp = cfImpAcctFingerprint([...(rows.pre || []), ...r.pre]);
  const acct = fp || fallback;
  r.txs.forEach(t => { t.acct = acct; });
  const dates = r.txs.map(t => t.date).sort();
  return { acct, known: !!fp, name: String(name || '').slice(0, 80), kind, txs: r.txs, skipped: r.skipped, from: dates[0], to: dates[dates.length - 1], check: cfImpBalanceCheck(r.txs) };
}
async function cfImpReadFile(file, fallback){
  const buf = await file.arrayBuffer();
  const isPdf = /\.pdf$/i.test(file.name) || new Uint8Array(buf.slice(0, 4)).every((b, i) => b === [0x25, 0x50, 0x44, 0x46][i]);
  const rows = isPdf ? cfImpPdfRows(await cfImpPdfItems(buf)) : await cfImpXlsxRows(buf);
  return cfImpFileResult(rows, file.name, isPdf ? 'PDF' : 'XLS', fallback);
}

// ── 순수 함수: 두 통장 사이 이체 짝짓기 ──
// 한쪽에서 나간 금액이 다른 쪽에 하루 안에 같은 금액으로 들어오면 짝 — 두 줄 모두 세지 않는다. 한 줄은 한 번만 짝이 된다.
function cfImpPair(txs){
  const list = (txs || []).map((t, i) => ({ t, i }));
  const used = new Set(), pairs = [];
  list.filter(x => x.t.amt < 0).sort((a, b) => a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : 0).forEach(o => {
    let best = null, bd = Infinity;
    list.forEach(x => {
      if (used.has(x.i) || x.t.amt !== -o.t.amt || x.t.acct === o.t.acct) return;
      const d = Math.abs(cfImpDayDiff(x.t.date, o.t.date));
      if (d <= CF_IMP_PAIR_DAYS && d < bd) { bd = d; best = x; }
    });
    if (best && !used.has(o.i)) { used.add(o.i); used.add(best.i); pairs.push([o.i, best.i]); }
  });
  return { internal: used, pairs };
}
// 처음 보는 적요의 카테고리 짐작(사용자가 바꾼다)
const CF_IMP_COIN = /업비트|빗썸|코인원|코빗|두나무|비트코인|코인|UPBIT|BITHUMB|COINONE|KORBIT/;
function cfImpSuggest(dir, memo, kind){
  const s = cfImpNorm(memo) + ' ' + cfImpNorm(kind);
  if (dir === 'in') {
    if (/급여|상여|월급|보너스|PAY/.test(s)) return '급여';
    return '기타';
  }
  if (CF_IMP_COIN.test(s)) return '저축/투자';    // 비트코인 모으기 — 돈이 코인으로 옮겨 간 것(자산 이동)
  // 체크카드로 가게에서 바로 낸 돈은 주로 회사 식비다(사용자 설명) — 카드사로 한 번에 나가는 '카드값'(대금)과 다르다.
  // 통장 종류로 가르지 않는다(통장 칸이 없다). 다르면 한 번 바꾸면 다음부터 기억한다.
  if (CF_IMP_CARD_KIND.test(cfImpNorm(kind))) return '식비';
  if (/카드/.test(s)) return '카드값';
  if (/대출|이자상환|원리금|주담/.test(s)) return '대출납입금';
  if (/국세|지방세|국고|세무|자동차세|재산세|소득세|주민세|건강보험|국민연금/.test(s)) return '세금';
  if (/관리비/.test(s)) return '관리비';
  if (/통신|KT|SKT|LG ?U|인터넷|전기|가스|수도/.test(s)) return '주거/통신';
  if (/보험|병원|약국|의원|치과/.test(s)) return '의료/건강';
  if (/학원|유치원|어린이집|교육|학습/.test(s)) return '교육';
  if (/주유|교통|택시|버스|철도|KTX|하이패스|주차/.test(s)) return '교통/차량';
  if (/증권|적금|펀드|투자|청약/.test(s)) return '저축/투자';
  if (/마트|편의점|식당|배달|카페|커피|베이커리|CU|GS|세븐/.test(s)) return '식비';
  return '기타';
}
// 묶음 열쇠 — 보통은 적요, 체크카드 결제는 가게가 달마다 바뀌므로 '체크카드' 한 묶음(신용카드 대금이 카드사 한 줄인 것과 같게).
// 가게별로 나누는 일은 카드 명세서 탭이 맡는다.
const CF_IMP_CARD_KIND = /체크카드|체크결제|카드결제|카드승인/;
function cfImpKey(t){
  const dir = t.amt > 0 ? 'in' : 'out';
  const kind = cfImpNorm(t.kind);
  if (dir === 'out' && CF_IMP_CARD_KIND.test(kind)) return { key: dir + '|#' + kind, label: String(t.kind || '').trim() };
  return { key: dir + '|' + cfImpNorm(t.memo || t.kind), label: (t.memo || t.kind || '(적요 없음)').trim() };
}
// 같은 방향·같은 적요 열쇠끼리 묶는다(두 통장 사이 이체 제외). 기억(map)에 있으면 그 값을, 없으면 짐작을 붙인다.
function cfImpGroups(txs, map, internal){
  const g = new Map();
  (txs || []).forEach((t, i) => {
    if (internal && internal.has(i)) return;
    const dir = t.amt > 0 ? 'in' : 'out';
    const { key, label: lb } = cfImpKey(t);
    if (!g.has(key)) g.set(key, { key, dir, label: '', labels: new Map(), accts: new Set(), n: 0, total: 0 });
    const x = g.get(key);
    x.n++; x.total += Math.abs(t.amt); x.accts.add(t.acct);
    x.labels.set(lb, (x.labels.get(lb) || 0) + 1);
    if (!x.kind) x.kind = t.kind;
  });
  return [...g.values()].map(x => {
    x.label = [...x.labels.entries()].sort((a, b) => b[1] - a[1])[0][0].slice(0, 60);
    const saved = map && map[x.key];
    x.known = !!saved;
    x.pick = saved ? { cat: saved.cat, name: saved.name || x.label } : { cat: cfImpSuggest(x.dir, x.label, x.kind), name: x.label };
    return x;
  }).sort((a, b) => b.total - a.total);
}
// 아내가 보낸 돈과 같은 입금 — 송금은 '＋ 수입 › 아내 월급·송금'에 따로 적으므로 파일에서 또 세면 두 번 들어간다(2026-11-30 2차).
// 기록된 송금(xferRole 'in')과 금액이 같고 날짜가 3일 안인 입금이 든 묶음 열쇠를 돌려준다.
const CF_IMP_XFER_DAYS = 3;
function cfImpXferKeys(txs, internal, xfers){
  const keys = new Set();
  (txs || []).forEach((t, i) => {
    if (t.amt <= 0 || (internal && internal.has(i))) return;
    if ((xfers || []).some(x => Math.round(x.amt) === Math.round(t.amt) && /^\d{4}-\d{2}-\d{2}$/.test(String(x.date || '')) && Math.abs(cfImpDayDiff(x.date, t.date)) <= CF_IMP_XFER_DAYS)) keys.add(cfImpKey(t).key);
  });
  return keys;
}
// 달마다 cfData 줄을 만든다 — (방향·적요 열쇠) 하나당 한 달 한 줄, 날짜는 그 달 마지막 거래일. '세지 않음'은 줄을 만들지 않는다.
function cfImpPlan(txs, picks, internal){
  const months = new Map();
  const mon = ym => { if (!months.has(ym)) months.set(ym, { ym, rows: new Map(), inSum: 0, outSum: 0, internalN: 0, skipN: 0, accts: new Set() }); return months.get(ym); };
  (txs || []).forEach((t, i) => {
    const ym = t.date.slice(0, 7), M = mon(ym);
    M.accts.add(t.acct);
    if (internal && internal.has(i)) { M.internalN++; return; }
    const dir = t.amt > 0 ? 'in' : 'out';
    const { key } = cfImpKey(t);
    const pick = picks[key];
    if (!pick || pick.cat === CF_IMP_SKIP) { M.skipN++; return; }
    const r = M.rows.get(key) || { date: t.date, type: dir === 'in' ? '수입' : '지출', cat: pick.cat, desc: String(pick.name || '').slice(0, 60) || '(적요 없음)', amt: 0, owner: '본인', importMonth: ym, importN: 0, importAcct: {} };
    r.amt += Math.abs(t.amt); r.importN++;
    if (t.acct) r.importAcct[t.acct] = (r.importAcct[t.acct] || 0) + Math.abs(t.amt);   // 통장별로 맞춰 보기
    if (t.date > r.date) r.date = t.date;
    M.rows.set(key, r);
    if (dir === 'in') M.inSum += Math.abs(t.amt); else M.outSum += Math.abs(t.amt);
  });
  return [...months.values()].sort((a, b) => a.ym < b.ym ? -1 : 1).map(M => Object.assign(M, { rows: [...M.rows.values()].sort((a, b) => b.amt - a.amt) }));
}
// 그 달에 파일로 바꿀 기존 본인 줄인가 — 송금 묶음·배당은 남긴다
function cfImpReplaceable(row, ym){
  return !!row && row.owner === '본인' && _cfRowYm(row) === ym && !row.xferRole && !row.divKey && row.cat !== '배당금';
}
// 고른 달을 실제로 바꾼다(메모리) — {removed, added}. 저장은 부르는 쪽이 한다.
function cfImpApply(plan, chosen, rows, state, today){
  let removed = 0, added = 0;
  plan.filter(M => chosen.has(M.ym)).forEach(M => {
    for (let k = rows.length - 1; k >= 0; k--) if (cfImpReplaceable(rows[k], M.ym)) { rows.splice(k, 1); removed++; }
    M.rows.forEach(r => {
      const acct = {}; Object.entries(r.importAcct || {}).forEach(([k, v]) => { if (v > 0) acct[k] = Math.round(v); });
      const row = Object.assign({}, r, { amt: Math.round(r.amt) });
      if (Object.keys(acct).length) row.importAcct = acct; else delete row.importAcct;
      rows.push(row); added++;
    });
    state.months[M.ym] = today;
  });
  return { removed, added };
}
// 파일로 바꾼 달인가 — 그 달 본인 자동이체 예정·자동 반영·증여 채움 줄을 만들지 않는다(통장 파일에 이미 들어 있다)
function cfImportCovers(owner, ym){
  const st = typeof window !== 'undefined' ? window._cfImport : null;
  return owner === '본인' && !!(st && st.months && st.months[ym]);
}

// ── 창 ──
function cfImportOpen(tab){
  if (typeof isMobileLayout === 'function' && isMobileLayout()) return;
  const modal = document.getElementById('cf-import-modal');
  if (!modal) return;
  if (!modal.classList.contains('active')) _cfImpReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  _cfImp = { tab: tab === 'card' ? 'card' : 'bank', step: 1, files: [], seq: 0, picks: {}, showAll: false, months: {}, busy: '', error: '', msg: '' };
  cfImportRender();
  modal.classList.add('active'); modal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => modal.querySelector('.modal-content')?.focus());
}
function cfImportClose(){
  const modal = document.getElementById('cf-import-modal');
  if (!modal?.classList.contains('active')) return;
  modal.classList.remove('active'); modal.setAttribute('aria-hidden', 'true');
  _cfImp = null;   // 읽은 거래는 창을 닫으면 버린다
  const back = _cfImpReturnFocus; _cfImpReturnFocus = null;
  if (back && document.contains(back)) back.focus();
}
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('pointerdown', e => { _cfImpDownOutside = !!e.target && e.target.id === 'cf-import-modal'; }, true);
  document.addEventListener('click', e => { if (e.target && e.target.id === 'cf-import-modal' && _cfImpDownOutside) cfImportClose(); _cfImpDownOutside = false; });
}
function cfImportTab(tab){ if (!_cfImp) return; _cfImp.tab = tab === 'card' ? 'card' : 'bank'; cfImportRender(); document.querySelector(`#cf-import-tabs [data-tab="${_cfImp.tab}"]`)?.focus(); }
function _cfImpAllTxs(){ return (_cfImp?.files || []).flatMap(f => f.txs || []); }
function _cfImpState(){
  const txs = _cfImpAllTxs();
  const { internal } = cfImpPair(txs);
  const map = (window._cfImport && window._cfImport.map) || {};
  const groups = cfImpGroups(txs, map, internal);
  const xfers = (typeof cfData !== 'undefined' ? cfData : []).filter(r => r && r.xferRole === 'in').map(r => ({ date: r.date, amt: Number(r.amt) || 0 }));
  const xk = cfImpXferKeys(txs, internal, xfers);
  groups.forEach(g => {
    if (xk.has(g.key)) { g.xfer = true; if (!g.known) g.pick = { cat: CF_IMP_SKIP, name: g.pick.name }; }
    if (_cfImp.picks[g.key]) g.pick = _cfImp.picks[g.key];
  });
  const picks = {}; groups.forEach(g => { picks[g.key] = g.pick; });
  return { txs, internal, groups, picks };
}
// 파일 이름 — 기억한 이름(계좌 기호) → '통장 N'(지금 목록에 없는 가장 작은 번호)
function cfImpDefaultLabel(files, acct){
  const saved = acct && window._cfImport && window._cfImport.accts && window._cfImport.accts[acct];
  if (saved) return saved;
  const used = new Set((files || []).map(f => f.label));
  let n = 1; while (used.has('통장 ' + n)) n++;
  return '통장 ' + n;
}
// 새 파일을 목록에 넣는다 — 같은 통장(같은 계좌 기호)이거나 같은 파일을 다시 넣으면 앞의 것을 바꾼다(거래가 두 번 들어가지 않게).
function cfImpAddFile(files, f){
  const same = files.findIndex(x => (f.known && x.acct === f.acct) || (x.name === f.name && x.txs.length === f.txs.length && x.from === f.from && x.to === f.to));
  if (same >= 0) {
    const old = files[same];
    f.label = old.label;
    if (!f.known) { f.acct = old.acct; f.txs.forEach(t => { t.acct = old.acct; }); }
    files.splice(same, 1, f);
    return 'replaced';
  }
  f.label = cfImpDefaultLabel(files, f.known ? f.acct : null);
  files.push(f);
  return 'added';
}
async function cfImportFiles(list){
  if (!_cfImp || _cfImp.busy) return;
  const all = [...(list || [])].filter(Boolean);
  if (!all.length) return;
  _cfImp.error = ''; _cfImp.msg = '';
  const errs = [];
  let replaced = 0;
  for (const f of all) {
    if (!_cfImp) return;
    if (_cfImp.files.length >= CF_IMP_FILES_MAX) { errs.push(`파일은 한 번에 ${CF_IMP_FILES_MAX}개까지 올릴 수 있습니다`); break; }
    if (f.size > 20 * 1024 * 1024) { errs.push(`${String(f.name).slice(0, 40)} — 파일이 너무 큽니다(20MB 이하)`); continue; }
    _cfImp.busy = 'read'; cfImportRender();
    try {
      const r = await cfImpReadFile(f, 'f' + Date.now().toString(36) + (++_cfImp.seq));
      if (!_cfImp) return;
      if (cfImpAddFile(_cfImp.files, r) === 'replaced') replaced++;
    } catch (e) { errs.push(`${String(f.name).slice(0, 40)} 파일을 읽지 못했습니다 — ${e && e.message ? e.message : '형식을 확인해 주세요'}`); }
  }
  if (!_cfImp) return;
  _cfImp.busy = ''; _cfImp.months = {};
  _cfImp.error = errs.join(' · ');
  _cfImp.msg = replaced ? `같은 통장 파일 ${replaced}개는 앞에 올린 것을 바꿨습니다` : '';
  cfImportRender();
}
function cfImportFile(input){
  const files = input && input.files ? [...input.files] : [];
  if (input) input.value = '';
  return cfImportFiles(files);
}
function cfImportDrop(e){
  if (!e) return;
  e.preventDefault();
  e.currentTarget?.classList?.remove('is-over');
  cfImportFiles(e.dataTransfer && e.dataTransfer.files);
}
function cfImportRemove(acct){
  if (!_cfImp || _cfImp.busy) return;
  _cfImp.files = _cfImp.files.filter(f => f.acct !== acct); _cfImp.months = {}; _cfImp.msg = '';
  cfImportRender();
  document.querySelector('#cf-import-body .cf-imp-pick input')?.focus();
}
function cfImportName(acct, value){
  const f = _cfImp && _cfImp.files.find(x => x.acct === acct);
  if (f) f.label = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 20);   // 다시 그리지 않는다(입력 칸 포커스 유지)
}
function cfImportPick(key, field, value){
  if (!_cfImp) return;
  const g = _cfImpState().groups.find(x => x.key === key); if (!g) return;
  const cur = Object.assign({}, g.pick);
  if (field === 'cat') cur.cat = String(value || '기타'); else cur.name = String(value || '').slice(0, 60);
  _cfImp.picks[key] = cur;
  if (field === 'cat') cfImportRender();
}
function cfImportStep(n){
  if (!_cfImp) return;
  if (n >= 2 && !_cfImpAllTxs().length) return;
  _cfImp.step = Math.max(1, Math.min(3, n)); _cfImp.error = '';
  cfImportRender();
  document.querySelector('#cf-import-modal .modal-content')?.focus();
}
function cfImportMonth(ym, on){ if (_cfImp) { _cfImp.months[ym] = !!on; cfImportRender(); } }
function cfImportShowAll(on){ if (_cfImp) { _cfImp.showAll = !!on; cfImportRender(); } }
// 달 기본 선택: 올린 파일 모두의 기간(첫 거래일~마지막 거래일)이 그 달에 걸칠 때만 켠다 — 한 파일이라도 그 달을 덮지 않으면
// 그 통장 기록이 빠지므로 끈 채로 묻는다. 어떤 통장을 올릴지는 사용자가 정한다(칸이 없다).
function cfImpMonthCovered(M, files){ return !cfImpMonthLack(M, files).length; }
function _cfImpMonthDefault(M){ return cfImpMonthCovered(M, _cfImp.files); }
// 그 달을 덮지 않는 파일들
function cfImpMonthLack(M, files){
  return (files || []).filter(f => !(String(f.from || '').slice(0, 7) <= M.ym && String(f.to || '').slice(0, 7) >= M.ym));
}
// 이름 기억 — 반영할 때 파일마다(최근 것부터 상한까지). 계좌 기호를 찾은 파일은 다음에 같은 통장 파일을 올릴 때 이 이름이 붙고,
// 기호를 못 찾은 파일은 이번에만 쓰는 열쇠라 '통장별로 맞춰 보기'에 이름을 보이는 데만 쓴다.
function cfImpRememberNames(state, files){
  const names = Object.assign({}, state.accts || {});
  (files || []).forEach(f => {
    delete names[f.acct];
    if (f.label) names[f.acct] = f.label;
  });
  const keys = Object.keys(names);
  keys.slice(0, Math.max(0, keys.length - CF_IMP_NAMES_MAX)).forEach(k => delete names[k]);
  state.accts = names;
}
async function cfImportApplyNow(){
  if (!_cfImp || _cfImp.busy) return;
  if (window._kvLoadState?.ext !== 'ready') { _cfImp.error = '재무 기록을 아직 불러오지 못해 반영할 수 없습니다. 잠시 뒤 다시 시도해 주세요.'; cfImportRender(); return; }
  const { txs, internal, groups, picks } = _cfImpState();
  const plan = cfImpPlan(txs, picks, internal);
  const chosen = new Set(plan.filter(M => _cfImp.months[M.ym] ?? _cfImpMonthDefault(M)).map(M => M.ym));
  if (!chosen.size) { _cfImp.error = '반영할 달을 하나 이상 고르세요.'; cfImportRender(); return; }
  if (!window._cfImport) window._cfImport = { map: {}, months: {} };
  // 적요 → 카테고리 기억(이번에 본 항목 전부). 상한을 넘으면 오래된 것부터 버린다.
  groups.forEach(g => { window._cfImport.map[g.key] = { cat: g.pick.cat, name: String(g.pick.name || g.label).slice(0, 60) }; });
  _cfImp.files.forEach((f, i) => { if (!f.label) f.label = '통장 ' + (i + 1); });
  cfImpRememberNames(window._cfImport, _cfImp.files);
  const keys = Object.keys(window._cfImport.map); if (keys.length > CF_IMP_MAP_MAX) keys.slice(0, keys.length - CF_IMP_MAP_MAX).forEach(k => delete window._cfImport.map[k]);
  const today = typeof finLocalDateKey === 'function' ? finLocalDateKey(new Date()) : new Date().toISOString().slice(0, 10);
  const res = cfImpApply(plan, chosen, cfData, window._cfImport, today);
  _cfImp.busy = 'save'; cfImportRender();
  if (typeof saveCfData === 'function') saveCfData();
  const r = typeof saveExtDataToKV === 'function' ? await saveExtDataToKV() : { ok: false };
  if (!_cfImp) return;
  _cfImp.busy = '';
  if (!r || !r.ok) { _cfImp.error = '저장하지 못했습니다 — 바꾼 내용은 되돌렸습니다. 잠시 뒤 다시 시도해 주세요.'; cfImportRender(); return; }
  const last = [...chosen].sort().pop();
  if (last) { cfYear = Number(last.slice(0, 4)); cfMonth = Number(last.slice(5, 7)); }
  if (typeof renderCashFlow === 'function') renderCashFlow();
  if (typeof showToast === 'function') showToast(`${chosen.size}달 반영 — 기존 본인 기록 ${res.removed}줄을 파일 내용 ${res.added}줄로 바꿨습니다`);
  cfImportClose();
}

// ── 그리기 ──
function _cfImpWon(v){ return '₩' + Math.round(v || 0).toLocaleString(); }
function _cfImpMd(d){ return d ? `${Number(d.slice(5, 7))}월 ${Number(d.slice(8, 10))}일` : ''; }
const CF_IMP_ACCEPT = '.pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function _cfImpFileRowHtml(f){
  const id = escHtml(f.acct);
  const bad = f.check.bad ? ` · <span class="is-warn" data-tip="잔액이 앞뒤 줄과 맞지 않는 곳이 ${f.check.bad}군데 있습니다. 파일 읽기가 어긋났을 수 있으니 달별 합계를 은행 앱과 견줘 보세요.">잔액 불일치 ${f.check.bad}</span>` : '';
  const saved = f.known && window._cfImport && window._cfImport.accts && window._cfImport.accts[f.acct];
  const tip = f.known ? (saved ? '지난번에 붙인 이름입니다. 같은 계좌 파일이면 다음에도 이 이름이 붙습니다.' : '바꾼 이름은 같은 계좌 파일을 다음에 올릴 때 다시 붙습니다(계좌번호가 아니라 번호로 만든 짧은 기호로 기억).')
    : '파일 머리말에서 계좌를 알아보지 못해 이름을 다음에 기억하지 않습니다. 이번 달 \'통장별로 맞춰 보기\'에는 이 이름이 쓰입니다.';
  return `<div class="cf-imp-file"><span class="cf-imp-ico${f.kind === 'PDF' ? ' is-pdf' : ''}">${f.kind}</span>`
    + `<div><b title="${escHtml(f.name)}">${escHtml(f.name)}</b><small>${f.txs.length}건 · ${_cfImpMd(f.from)} ~ ${_cfImpMd(f.to)}${bad}</small></div>`
    + `<input class="form-input cf-imp-label" value="${escHtml(f.label)}" maxlength="20" placeholder="통장 이름" aria-label="${escHtml(f.name)} 통장 이름" data-tip="${escHtml(tip)}" oninput="cfImportName('${id}',this.value)">`
    + `<span class="cf-imp-ok">읽음 ✓</span>`
    + `<button type="button" class="cf-imp-del" aria-label="${escHtml(f.name)} 빼기" onclick="cfImportRemove('${id}')">✕</button></div>`;
}
function _cfImpDropHtml(){
  const busy = _cfImp.busy === 'read', has = _cfImp.files.length > 0;
  return `<div class="cf-imp-drop${has ? ' is-more' : ''}" ondragover="event.preventDefault();this.classList.add('is-over')" ondragleave="this.classList.remove('is-over')" ondrop="cfImportDrop(event)">`
    + (busy ? `<b role="status">읽는 중…</b>` : `<label class="cf-imp-pick"><b>＋ ${has ? '통장 파일 더 넣기' : '통장 거래내역 파일 넣기'}</b><input type="file" multiple accept="${CF_IMP_ACCEPT}" class="sr-only" onchange="cfImportFile(this)" aria-label="통장 거래내역 파일 고르기"></label>`)
    + `<small>PDF·엑셀 · 여러 개를 한꺼번에 골라도 됩니다 · 은행·통장 수 제한 없음${has ? '' : ' · 여기에 끌어다 놓아도 됩니다'}</small></div>`;
}
function _cfImpStepsHtml(){
  const s = _cfImp.step, lab = ['파일 올리기', '처음 보는 항목 정하기', '확인 후 반영'];
  return `<ol class="cf-imp-steps">${lab.map((t, i) => `<li class="${i + 1 === s ? 'is-on' : i + 1 < s ? 'is-done' : ''}"${i + 1 === s ? ' aria-current="step"' : ''}>${i + 1} ${t}</li>`).join('')}</ol>`;
}
function _cfImpCatOptions(dir, sel){
  const list = dir === 'in' ? [...CF_IN_CATS, CF_IMP_SKIP] : [...CF_OUT_CATS, CF_IMP_SKIP];
  const opts = list.includes(sel) ? list : [...list, sel];
  return opts.map(c => `<option${c === sel ? ' selected' : ''}>${escHtml(c)}</option>`).join('');
}
function cfImportBodyHtml(){
  const st = _cfImp;
  if (st.tab === 'card') {
    return `<div class="cf-imp-card-empty" role="status"><b>카드 명세서 나누기는 준비 중입니다</b><p>카드사 이용내역 파일 양식을 받으면 붙입니다. 그때도 통장에서 나간 카드값 한 줄 <em>안에서</em> 식비·세금처럼 나누기만 하므로, 나간 돈 합계는 달라지지 않습니다.</p></div>`
      + `<div class="cf-entry-foot"><span class="cf-imp-note">지금은 통장 파일만 올릴 수 있습니다</span><button type="button" class="cb-btn" onclick="cfImportTab('bank')">통장 파일 올리기로</button></div>`;
  }
  const err = st.error ? `<p class="trade-error" role="alert">${escHtml(st.error)}</p>` : '';
  const has = !!_cfImpAllTxs().length;
  if (st.step === 1) {
    let sum = '';
    if (has) {
      const { internal } = cfImpPair(_cfImpAllTxs());
      sum = `<div class="cf-imp-sum">${st.files.length > 1 ? `<span>파일 ${st.files.length}개 · 내 통장끼리 오간 돈 <b>${internal.size}건</b>은 지출·수입으로 세지 않습니다(서로 다른 파일 사이에서 찾음)</span>` : `<span class="is-warn">파일이 하나뿐입니다 — 돈을 쓰는 통장이 더 있으면 함께 넣으세요. 빠진 통장의 수입·지출은 셈에 들어가지 않습니다</span>`}</div>`
        + `<p class="cf-imp-note">이름은 '통장별로 맞춰 보기'에 쓰입니다. 처음엔 '통장 1·2·3'으로 붙고, 한 번 바꾸면 같은 계좌 파일을 다음에 올릴 때 기억합니다.</p>`;
    }
    const msg = st.msg ? `<p class="cf-imp-note" role="status">${escHtml(st.msg)}</p>` : '';
    return `${has ? `<div class="cf-imp-files">${st.files.map(_cfImpFileRowHtml).join('')}</div>` : ''}${_cfImpDropHtml()}${sum}${msg}${err}`
      + `<div class="cf-entry-foot"><span class="cf-imp-note">파일은 이 화면에서만 읽고 서버로 보내거나 저장하지 않습니다</span><button type="button" class="cb-btn" onclick="cfImportClose()">취소</button><button type="button" class="btn-submit" onclick="cfImportStep(2)"${has && !st.busy ? '' : ' disabled'}>다음</button></div>`;
  }
  const { groups } = _cfImpState();
  if (st.step === 2) {
    const fresh = groups.filter(g => !g.known || (g.xfer && g.pick.cat !== CF_IMP_SKIP));
    const list = st.showAll ? groups : fresh;
    const rows = list.map(g => `<div class="cf-imp-cat${g.pick.cat === CF_IMP_SKIP ? ' is-skip' : ''}"><div class="cf-imp-cat-name"><input class="form-input" value="${escHtml(g.pick.name)}" aria-label="${escHtml(g.label)} 표시 이름" maxlength="60" oninput="cfImportPick('${escHtml(g.key).replace(/'/g, '&#39;')}','name',this.value)"><small>${g.dir === 'in' ? '들어온 돈' : '나간 돈'} · ${[...g.accts].map(a => escHtml((st.files.find(f => f.acct === a) || {}).label || '통장')).join('·')} · ${g.n}건 · ${_cfImpWon(g.total)}${g.known ? ' · 기억한 항목' : ''}${g.xfer ? ` · <span class="is-warn" data-tip="아내 월급·송금에 적은 송금과 금액·날짜가 같습니다. 송금은 따로 세므로 '${CF_IMP_SKIP}'이어야 두 번 들어가지 않습니다.">아내 송금과 같은 금액</span>` : ''}</small></div>`
      + `<select class="form-input" aria-label="${escHtml(g.label)} 카테고리" onchange="cfImportPick('${escHtml(g.key).replace(/'/g, '&#39;')}','cat',this.value)">${_cfImpCatOptions(g.dir, g.pick.cat)}</select></div>`).join('');
    const empty = list.length ? '' : `<p class="cf-imp-note" role="status">처음 보는 항목이 없습니다 — 모두 지난번에 정한 카테고리로 들어갑니다.</p>`;
    return `<div class="cf-imp-cat-h"><span>${fresh.length ? `처음 보는 적요 <b>${fresh.length}개</b> — 한 번 정하면 다음 달부터 기억합니다` : '모든 적요를 이미 정해 두었습니다'}</span><label class="cf-imp-all"><input type="checkbox"${st.showAll ? ' checked' : ''} onchange="cfImportShowAll(this.checked)"> 이미 정한 항목도 보기(${groups.length})</label></div>`
      + `<div class="cf-imp-cats">${rows}${empty}</div><p class="cf-imp-note">같은 적요는 한 줄로 묶었습니다. 아내가 보낸 돈·내 다른 계좌로 옮긴 돈은 '${CF_IMP_SKIP}'을 고르세요(아내 송금은 따로 적고 있습니다). 증권 계좌로 옮긴 돈은 '저축/투자'.</p>${err}`
      + `<div class="cf-entry-foot"><button type="button" class="cb-btn" onclick="cfImportStep(1)">이전</button><span style="flex:1"></span><button type="button" class="btn-submit" onclick="cfImportStep(3)">다음</button></div>`;
  }
  const { txs, internal, picks } = _cfImpState();
  const plan = cfImpPlan(txs, picks, internal);
  const firsts = st.files;
  const rows = plan.map(M => {
    const on = st.months[M.ym] ?? _cfImpMonthDefault(M);
    const old = cfData.filter(r => cfImpReplaceable(r, M.ym)).length;
    const partial = firsts.some(f => f.from.slice(0, 7) === M.ym && Number(f.from.slice(8)) > 1);
    const left = M.inSum - M.outSum;
    const lack = cfImpMonthLack(M, st.files);
    const lackN = lack.map(f => escHtml(f.label || '통장')).join('·');
    const flag = lack.length ? `<small class="is-warn" data-tip="${lackN} 파일이 이 달을 덮지 않습니다. 반영하면 그 통장 지출이 빠집니다.">${lackN} 없음</small>` : partial ? '<small class="is-warn" data-tip="파일이 이 달 중간부터 시작합니다. 그 전 거래가 있었다면 이 달 합계가 작게 잡힙니다.">달 중간부터</small>' : '';
    return `<tr><td><label class="cf-imp-mon"><input type="checkbox"${on ? ' checked' : ''} onchange="cfImportMonth('${M.ym}',this.checked)"> ${Number(M.ym.slice(0, 4))}년 ${Number(M.ym.slice(5))}월</label>${flag}</td><td class="r">${_cfImpWon(M.inSum)}</td><td class="r">${_cfImpWon(M.outSum)}</td><td class="r" style="color:${left < 0 ? 'var(--dn)' : 'var(--t1)'}">${left < 0 ? '−' : ''}${_cfImpWon(Math.abs(left))}</td><td class="r">${M.rows.length}줄</td><td>${old ? `기존 ${old}줄 바꿈` : '새로 만듦'}</td></tr>`;
  }).join('');
  return `<div class="cf-imp-table-wrap"><table class="cf-imp-table"><thead><tr><th>달</th><th class="r">들어온 돈</th><th class="r">나간 돈</th><th class="r">남은 돈</th><th class="r">만들 줄</th><th>본인 기록</th></tr></thead><tbody>${rows}</tbody></table></div>`
    + `<p class="cf-imp-note">고른 달의 본인 수입·지출 기록은 파일 내용으로 <b>바뀝니다</b>(금액이 두 번 들어가지 않게). 아내 송금·배당 기록은 그대로 두고, 그 달 본인 자동이체 예정도 다시 더하지 않습니다. 남은 돈 = 들어온 돈 − 나간 돈(내 통장끼리 오간 돈 제외).</p>${err}`
    + `<div class="cf-entry-foot"><button type="button" class="cb-btn" onclick="cfImportStep(2)">이전</button><span style="flex:1"></span><button type="button" class="btn-submit" onclick="cfImportApplyNow()"${st.busy ? ' disabled' : ''}>${st.busy === 'save' ? '저장 중…' : '고른 달 반영'}</button></div>`;
}
function cfImportRender(){
  const tabs = document.getElementById('cf-import-tabs'), body = document.getElementById('cf-import-body');
  if (!_cfImp || !tabs || !body) return;
  tabs.innerHTML = [['bank', '통장 파일'], ['card', '카드 명세서']].map(([k, l]) => `<button type="button" class="cb-btn" data-tab="${k}" aria-pressed="${_cfImp.tab === k}" onclick="cfImportTab('${k}')">${l}</button>`).join('');
  body.innerHTML = (_cfImp.tab === 'bank' ? _cfImpStepsHtml() : '') + cfImportBodyHtml();
}
