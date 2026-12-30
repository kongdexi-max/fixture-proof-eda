// Case 1: a full, ideal scan. Only 3 and 4 can be interchanged.
import assert from 'node:assert/strict'
import {diagnoseCards,planCards} from './planner.mjs'
import {canRoute} from './card.mjs'

const points=[[7.62,-6.985],[22.86,-6.985],[7.62,-15.875],[22.86,-15.875]]
  .map(([x,y],i)=>({id:i+1,x,y}))
const constraints={fixed:[1,2],canRoute}
const read=(rounds,pair)=>diagnoseCards(points,rounds,[{fullScan:true,pairs:[pair]}],constraints)
const blind=read([[[3,4]]],[3,4])
const {rounds}=planCards(points,constraints)
assert.equal(blind.candidates.length,2)
assert.deepEqual(blind.next.pair,[1,3])
assert.deepEqual(rounds,[[[1,3]]])
const wrong=read(rounds,[1,4]), conflict=read(rounds,[2,4])
assert.equal(wrong.status,'unique')
assert.deepEqual(wrong.candidates,[[3,4]])
assert.equal(conflict.status,'contradiction')
assert.equal(conflict.candidates.length,0)
console.log('四针模拟，1、2 已核准。只测 3-4 仍有 '+blind.candidates.length+' 种解释。')
console.log('改接 '+blind.next.pair.join('-')+'。读到 1-4，指向 '+wrong.candidates[0].join('、')+' 号互换。')
console.log('若读到 2-4，记录矛盾，不能按原假设放行。')
console.log('PASS 1')
