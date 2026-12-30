// Each example is also a stand-alone CLI. No browser, dependencies or credentials.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

for(const [id,title,expected] of [
  [1,'四针补测和矛盾读数',['3-4 仍有 2 种解释','改接 1-3','读到 1-4','3、4 号互换','读到 2-4','矛盾']],
  [2,'四十针整排反接',['780/780','整排反接漏检','省去 5-6','35-36','失联时最多 4 种解释']],
  [3,'KB84 针表与复扫',['1 → 2 → 4','暂停旧结论','保留 1、5 号核准时无解','1、2 号互换']],
  [4,'回读 PCB 铜线',['原自检板通过','缩短 200 mil','网名未改','拒绝','断线']]
]){
  test('独立测试案例 '+id+' · '+title,()=>{
    const source=fileURLToPath(new URL('./case'+id+'.mjs',import.meta.url))
    const text=execFileSync(process.execPath,[source],{encoding:'utf8',timeout:30000,windowsHide:true})
    for(const phrase of expected) assert.ok(text.includes(phrase),text)
    assert.equal(text.trimEnd().split(/\r?\n/).at(-1),'PASS '+id)
  })
}
