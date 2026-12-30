// Case 3: replay two distinct simulated sweeps on the same KB84 pin mapping.
import assert from 'node:assert/strict'
import {openFive} from './kb84.mjs'
import {previewChecks} from './evidence.mjs'

const {first,again,plan,conflict}=await openFive()
const diagnose=(scan,fixed)=>previewChecks(plan,scan.report,[],fixed)
const counts=[[1,5],[5],[]].map(fixed=>diagnose(first,fixed).count)
assert.deepEqual(counts,['1','2','4'])
assert.deepEqual(diagnose(first,[]).possibleMissing,[3])
assert.equal(conflict.blocked,true)
assert.deepEqual(conflict.repeats[0].changes.map(c=>c.added),[[[3,4]],[[1,3]]])
assert.equal(diagnose(again,[1,5]).count,'0')
const newScan=diagnose(again,[5])
assert.equal(newScan.count,'1')
const mapping=newScan.examples[0].mapping
assert.deepEqual(mapping,[2,1,3,4,5])
const changed=mapping.flatMap((pin,i)=>pin!==i+1?[i+1]:[])
console.log('KB84 五针模拟。逐步撤掉核准，解释数 '+counts.join(' → ')+'。')
console.log('复扫改变，暂停旧结论。保留 1、5 号核准时无解。')
console.log('单看复扫并撤销 1 号核准，指向 '+changed.join('、')+' 号互换。')
console.log('PASS 3')
