// Case 4: make a new board in memory, change a single endpoint, keep the net.
import assert from 'node:assert/strict'
import {buildCard,verifyCard} from './card.mjs'

const points=[[7.62,-6.985],[22.86,-6.985],[7.62,-15.875],[22.86,-15.875]]
  .map(([x,y],i)=>({id:i+1,x,y}))
const pairs=[[1,3]]
const card=buildCard(points,pairs,{name:'Check_A'})
const from=-625, to=-425
const pattern='"endY":'+from
assert.equal(card.pcbText.split(pattern).length,2)
const broken={...card,pcbText:card.pcbText.replace(pattern,'"endY":'+to)}
assert.notEqual(card.pcbText,broken.pcbText)
const nets=c=>c.pcbText.match(/"netName"\s*:\s*"[^"]+"/g)
assert.deepEqual(nets(card),['"netName":"PAIR_1_3"'])
assert.deepEqual(nets(card),nets(broken))
const before=verifyCard(points,pairs,card)
const after=verifyCard(points,pairs,broken)
assert.equal(before.ok,true)
assert.deepEqual(before.pairs,pairs)
assert.equal(after.ok,false)
const issue=after.issues.find(t=>t.includes('断线'))
assert.ok(issue)
console.log('四针 PCB 回读。原自检板通过，1-3 相连。')
console.log('线端缩短 '+(to-from)+' mil，网名未改。回读拒绝。')
console.log(issue)
console.log('PASS 4')
