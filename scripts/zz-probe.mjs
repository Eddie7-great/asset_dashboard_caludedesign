// 임시 조회 (지울 것)
const jobs = [
  //['https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=280405&chrClsCd=010202&urlMode=lsInfoP&viewCls=lsInfoP&efYd=20260101&ancYnChk=0', '제104조(양도소득세의 세율)', ['100분의 20', '100분의 22', '100분의 25', '100분의 10']],
  ['https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=284609&chrClsCd=010202&urlMode=lsInfoP&viewCls=lsInfoP&efYd=20260320&ancYnChk=0', '제19조의2', ['1,000분의 30', '1천분의 30', '1,000분의 35', '1,000분의 25']],
  ['https://www.law.go.kr/LSW/lsInfoR.do?lsiSeq=280901&chrClsCd=010202&urlMode=lsInfoP&viewCls=lsInfoP&efYd=20260102&ancYnChk=0', '제5조(', ['1만분의 5', '1만분의 20', '1만분의 15', '1만분의 25']],
]
for (const [u, head, kws] of jobs) {
  let r, html
  for (let t = 0; t < 4; t++) { try { r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'ko' }, signal: AbortSignal.timeout(30000) }); html = await r.text(); break } catch (e) { console.log('retry', t, e.cause?.code || e.message); await new Promise(z => setTimeout(z, 3000)) } }
  if (!html) { console.log('=====', u, 'FAILED'); continue }
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ')
  console.log('=====', u, 'status', r.status, 'bytes', html.length, 'text', text.length)
  console.log('TITLE:', text.slice(0, 300))
  let i = text.indexOf(head)
  // 조문 목록이 아닌 본문 쪽 위치를 찾는다(마지막 등장 직전까지 여러 번 출력)
  let n = 0
  while (i >= 0 && n < 2) { console.log(`--[${head}] @${i}:`, text.slice(i, i + 1500)); i = text.indexOf(head, i + 1); n++ }
  for (const k of kws) { let c = 0, j = text.indexOf(k); while (j >= 0) { c++; j = text.indexOf(k, j + 1) } console.log(`count[${k}]=${c}`) }
}
