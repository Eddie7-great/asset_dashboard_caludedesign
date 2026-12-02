// api/ 의 밑줄 TS 모듈(예: _fmp.ts)을 테스트 vm 안에서 require 할 수 있게 컴파일해 둔다.
// price.ts 를 vm 으로 돌리는 테스트의 require 스텁이 './_fmp' 를 이것으로 넘긴다.
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'

const cache = new Map()
export function loadApiTs(name, globals = {}) {
  const key = name + (globals.fetch ? ':f' : '')
  if (!globals.fetch && cache.has(key)) return cache.get(key)
  const src = fs.readFileSync(new URL(`../../api/${name}.ts`, import.meta.url), 'utf8')
  const out = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const mod = { exports: {} }
  vm.runInContext(out, vm.createContext({ module: mod, exports: mod.exports, process, console, Buffer, AbortController, URL, setTimeout, clearTimeout, fetch: globals.fetch || ((...a) => globalThis.fetch(...a)) }))
  if (!globals.fetch) cache.set(key, mod.exports)
  return mod.exports
}
