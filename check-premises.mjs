// SPDX-License-Identifier: MIT
// Exhaustive small-fixture cross-check. The oracle constructs a symmetric
// Boolean table without the production graph matcher, pair remapper or CSV.
// Run from the source directory with: node check-premises.mjs [--six]
import assert from 'node:assert/strict'
import {resolveWiring} from './resolve.mjs'
import {reviewReadings,previewChecks} from './evidence.mjs'

const args=process.argv.slice(2)
assert.ok(args.length===0||args.length===1&&args[0]==='--six')
const fixtures=[
  ['Contact4',4,[[[1,3]],[[2,4]],[[1,2]]]],
  ['Contact4-symmetric',4,[[[1,2],[3,4]],[[2,3]]]],
  ['KB84-top',5,[[[2,3]],[[1,2],[3,4]],[[1,2],[4,5]]]],
  ['KB84-bottom',5,[[[1,2],[3,4]],[[1,2],[3,5]],[[1,5],[2,4]]]],
  ['KB84-top-fixed-1-5',5,[[[1,2],[3,4]],[[2,3],[4,5]]]]
]
if(args.includes('--six'))fixtures.push(['Header6-symmetric',6,[[[1,2],[3,4],[5,6]],[[2,3],[4,5]]]])
const same=assert.deepStrictEqual

function* orderings(rest,prefix=[]){
  if(!rest.length)yield prefix
  for(const pin of rest)yield* orderings(rest.filter(x=>x!==pin),[...prefix,pin])
}

// One bit per unordered pair on a full, symmetric scan of at most six
// channels. The observation can be computed without sorting a list of edges.
function scan(pairs,map,missing){
  let mask=0
  for(const [a,b] of pairs){
    if(a===missing||b===missing)continue
    const x=map[a-1],y=map[b-1],hi=Math.max(x,y)
    mask|=1<<((hi-2)*(hi-1)/2+Math.min(x,y)-1)
  }
  return mask
}
function table(mask,n){
  const pairs=[]
  for(let i=1;i<=n;i++)for(let j=i+1;j<=n;j++){
    if(mask&(1<<((j-2)*(j-1)/2+i-1)))pairs.push([i,j])
  }
  return {fullScan:true,pairs}
}

function examine([name,n,rounds]){
  const ids=Array.from({length:n},(_,i)=>i+1)
  const points=ids.map(id=>({id,x:id*3,y:0,channel:'CH'+String(id).padStart(2,'0')}))
  const masks=Array.from({length:1<<n},(_,m)=>ids.filter(id=>m&(1<<(id-1))))
  const groups=new Map()
  let physical=0
  for(const mapping of orderings(ids))for(const missing of [null,...ids]){
    const outcome=rounds.map(row=>scan(row,mapping,missing))
    const key=outcome.join()
    if(!groups.has(key))groups.set(key,{outcome,states:[]})
    const matches=ids.reduce((bits,id)=>mapping[id-1]===id?bits|1<<(id-1):bits,0)
    groups.get(key).states.push({mapping,missing,matches})
    physical++
  }
  const result={name,n,rounds,physical,observations:groups.size,checks:0,
    conditionalUnique:0,unique:0,conflicts:0,intermittent:0,jointOnly:0}
  for(const {outcome,states} of groups.values()){
    const readings=outcome.map(mask=>table(mask,n))
    const all=masks.map((_,m)=>states.filter(s=>(s.matches&m)===m))
    const alternatives=(mapping,missing)=>rounds.map((row,i)=>
      [null,...ids].filter(x=>x!==missing&&scan(row,mapping,x)===outcome[i]))
    for(const [mask,fixed] of masks.entries()){
      const expected=all[mask]
      const any=resolveWiring(points,rounds,readings,{fixed})
      const audit=reviewReadings({points,rounds,fixed},{any,scan:{readings,status:'complete'}})
      same(audit.assumed,String(expected.length))
      same(audit.unlocked,String(states.length))
      const losses=[null,...ids].filter(v=>states.some(x=>x.missing===v))
      same(audit.unlockedLosses,losses)
      if(mask===masks.length-1){
        const report={any,scan:{readings,status:'complete'}}
        for(const [m,keep] of masks.entries()){
          const result=previewChecks({points,rounds,fixed},report,[],keep)
          same(result.count,String(all[m].length))
          same(result.possibleMissing,[null,...ids].filter(v=>all[m].some(x=>x.missing===v)))
        }
      }
      const sensitive=fixed.flatMap(id=>{
        const count=all[mask^(1<<(id-1))].length
        return count===expected.length?[]:[{id,count:String(count),channel:points[id-1].channel}]
      })
      same(audit.sensitive,sensitive)
      const checkMask=audit.check.reduce((m,x)=>m|(1<<(x.id-1)),0)
      same(checkMask&mask,checkMask)
      same(all[checkMask],expected)
      const minimum=Math.min(...masks.map((subset,m)=>
        (m&mask)===m&&all[m].length===expected.length?subset.length:Infinity))
      same(audit.check.length,minimum)
      same(audit.minimum,true)
      if(!sensitive.length&&minimum>0)result.jointOnly++
      if(!expected.length)result.conflicts++
      if(expected.length===1)result.unique++
      if(expected.length===1&&states.length>1)result.conditionalUnique++
      if(expected.length<=1&&states.length>expected.length)assert.ok(audit.witness)
      if(audit.witness){
        const {mapping,missing}=audit.witness
        assert.ok(fixed.some(id=>id!==mapping[id-1]))
        same(rounds.map(row=>scan(row,mapping,missing)),outcome)
      }
      const one=expected.length===1&&expected[0].missing?expected[0]:null
      if(one){
        const options=alternatives(one.mapping,one.missing)
        const possible=options.every(xs=>xs.length)&&new Set(options.flat()).size>1
        same(Boolean(audit.interruption),possible)
        if(possible){
          const {losses,check,missing}=audit.interruption
          same(missing,one.missing)
          assert.ok(!losses.includes(missing)&&new Set(losses).size>1)
          same(rounds.map((row,k)=>scan(row,one.mapping,losses[k])),outcome)
          const which=check.round-1
          assert.ok(rounds[which].some(x=>x.includes(missing)&&x.join()===check.pair.join()))
          same(check.pair.map(id=>one.mapping[id-1]).sort((a,b)=>a-b),check.channels)
          assert.notEqual(scan(rounds[which],one.mapping,null),outcome[which])
          result.intermittent++
        }
      }else same(audit.interruption,null)
      result.checks++
    }
  }
  same(result.checks,result.observations*(1<<n))
  return result
}

const cases=fixtures.map(examine)
console.log(JSON.stringify({scope:'software-only, all permutations, no loss or one persistent loss, every subset of nominal assignments',
  cases,checks:cases.reduce((n,c)=>n+c.checks,0)},null,2))
