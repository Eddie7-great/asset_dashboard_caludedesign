// test_tax_rule_streak.mjs 가 check-tax-rule-sources.mjs 를 `node --import` 로 띄울 때만 쓰는 가짜 fetch.
// 네트워크 없이 law.go.kr 의 '정상 · 잠깐 끊김 · 계속 끊김 · 404 · 문구 바뀜'을 흉내 낸다.
// MOCK_TAX_PLAN = {"<출처 id>": "fail" | "404" | "changed" | ["fail", "fail", "fail", "ok"]}
// 배열은 부를 때마다 하나씩 쓰고 마지막 값을 계속 쓴다. 계획에 없는 출처는 정상.
import fs from 'node:fs'
import vm from 'node:vm'

const rulesSource = fs.readFileSync(new URL('../../tax-rules.js', import.meta.url), 'utf8')
const context = { console, Date, Intl, Map, Object }
vm.createContext(context)
vm.runInContext(rulesSource, context)
const sources = context.ASSET_TAX_RULES.sources
const plan = JSON.parse(process.env.MOCK_TAX_PLAN || '{}')
const calls = new Map()

globalThis.fetch = async input => {
  const url = input instanceof URL ? input.href : String(input)
  // 같은 조문 페이지를 여러 출처가 함께 본다(소득세법 lsiSeq=280405 는 둘) — 문구는 모두 합쳐 돌려준다.
  const sharing = sources.filter(item => new URL(item.url).href === url)
  if (!sharing.length) throw new TypeError(`unexpected url ${url}`)
  const count = calls.get(url) || 0
  calls.set(url, count + 1)
  const step = sharing.map(item => plan[item.id]).find(Boolean)
  const action = Array.isArray(step) ? step[Math.min(count, step.length - 1)] : (step || 'ok')
  if (action === 'fail') {
    // undici 가 연결 시간 초과를 내는 모양 그대로 — 바깥은 'fetch failed', 진짜 이유는 cause.code.
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) })
  }
  const headers = { 'content-type': 'text/html; charset=utf-8' }
  if (action === '404') return new Response('<html><body>없는 페이지</body></html>', { status: 404, headers })
  const markers = action === 'changed' ? ['전혀 다른 문구'] : sharing.flatMap(item => item.expected)
  return new Response(`<html><body>${markers.map(marker => `<p>${marker}</p>`).join('')}</body></html>`, { status: 200, headers })
}
