// 임시 조회 (지울 것)
const urls = process.argv.slice(2)
const kws = ['제104조', '100분의 20', '100분의 22', '100분의 25', '제19조의2', '1,000분의 30', '1천분의 30', '1만분의 5', '1만분의 20', '1만분의 15', '시행', '개정']
for (const u of urls) {
  try {
    const r = await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'ko' }, redirect: 'follow' })
    const html = await r.text()
    const seqs = [...new Set([...html.matchAll(/lsiSeq[=:'" ]+(\d{5,7})/g)].map(m => m[1]))].slice(0, 10)
    const jl = [...new Set([...html.matchAll(/lsJoLnkSeq[=:'" ]+(\d{8,12})/g)].map(m => m[1]))].slice(0, 10)
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
    console.log('=====', u); console.log('status', r.status, 'final', r.url, 'len', text.length, 'lsiSeq', seqs.join(','), 'joLnk', jl.join(','))
    for (const k of kws) { const i = text.indexOf(k); if (i >= 0) console.log(`[${k}]`, text.slice(Math.max(0, i - 150), i + 250)) }
    console.log('HEAD:', text.slice(0, 600))
  } catch (e) { console.log('=====', u, 'ERR', e.message) }
}
