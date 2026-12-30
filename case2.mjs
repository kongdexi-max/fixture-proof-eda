// Case 2: a two-row header. Compare entire sets of connections in both rounds.
import assert from 'node:assert/strict'
import {compareMirror,remapPairs} from './mirror.mjs'
import {fitBudget} from './planner.mjs'

const {points,mirror,rounds,two,checked}=compareMirror()
const before=rounds.slice(0,2)
assert.ok(checked)
assert.equal(two.total,40*39/2)
assert.equal(two.localized,two.total)
assert.equal(two.detected,two.total)
assert.equal(two.permutations,'2')
const flip=rows=>rows.map(r=>remapPairs(r,mirror))
assert.deepEqual(flip(before),before)
const small=fitBudget(points)
const remove=(pairs,other)=>pairs.filter(([a,b])=>!other.some(([c,d])=>c===a&&d===b))
const omitted=remove(before[0],small.rounds[0])
const observed=remove(before[0],flip(small.rounds)[0])
assert.deepEqual(omitted,[[5,6]])
assert.deepEqual(observed,[[35,36]])
assert.deepEqual(before[1],small.rounds[1])
assert.equal(small.audit.permutations,'1')
assert.equal(small.edit.worst,'4')
console.log('40 针模拟。单对互换定位 '+two.localized+'/'+two.total+'，整排反接漏检。')
console.log('首轮省去 '+omitted[0].join('-')+'，反接时仪表缺少的是 '+observed[0].join('-')+'。')
console.log('两轮改法，单针持续失联时最多 '+small.edit.worst+' 种解释。')
console.log('PASS 2')
