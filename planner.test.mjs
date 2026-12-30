import test from 'node:test'
import assert from 'node:assert/strict'
import {auditCards, diagnoseCards, planCards, predictPairs, lossProfile} from './planner.mjs'

const points = coords => coords.map(([x,y],i) => ({id:i+1,x,y}))
const square = points([[0,0],[5,0],[0,-5],[5,-5]])
const fixed = [1,2]
const scan = pairs => ({fullScan:true, pairs})
const snake = n => Array.from({length:n},(_,i) => ({
  id:i+1, x:2.54 * Math.min(i,n-1-i), y:i<n/2 ? 0 : -15.24
}))

test('核准上排后，盲线不能放行，推荐的桥接可以区分两种读数', () => {
  const blind = [[[3,4]]]
  const report = auditCards(square, blind, {fixed})
  assert.deepEqual(report.missed, [[3,4]])
  assert.deepEqual(report.ambiguous, [[[],[3,4]]])
  assert.equal(report.detected, 0)
  assert.equal(report.localized, 0)
  assert.equal(report.permutations, '2')
  const observation = [scan([[4,3]])]
  const result = diagnoseCards(square, blind, observation, {fixed})
  assert.equal(result.status, 'ambiguous')
  assert.deepEqual(result.next, {pair:[1,3], worstCase:1, outcomes:[
    {pair:[1,3], candidates:[[]]}, {pair:[1,4], candidates:[[3,4]]}
  ]})
  const {rounds, audit} = planCards(square, {fixed})
  assert.deepEqual(rounds, [[[1,3]]])
  assert.equal(audit.unique, true)
  assert.equal(audit.loss.unique, false)
  const found = diagnoseCards(square, rounds, [scan([[4,1]])], {fixed})
  assert.deepEqual(found, {status:'unique', candidates:[[3,4]], next:null})
  assert.deepEqual(diagnoseCards(square, blind, observation).candidates, [[],[1,2],[3,4]])
  assert.deepEqual(predictPairs([[1,3],[2,4]], [3,4]), [[1,4],[2,3]])
})

test('不完整、矛盾、针号错误及不能区分的测量不能定位', () => {
  const bridge = [[[1,3]]]
  for (const readings of [[], [{}], [{pairs:[[1,3]]}], [{fullScan:false,pairs:[]}], new Array(1)])
    assert.equal(diagnoseCards(square, bridge, readings, {fixed}).status, 'incomplete')
  for (const pairs of [[], [[1,2]], [[1,1]], [[1,3],[3,4]], [[1,5]], [[1,'3']]])
    assert.deepEqual(diagnoseCards(square, bridge, [scan(pairs)], {fixed}),
      {status:'contradiction', candidates:[], next:null})
  const inconsistent = diagnoseCards(square, [...bridge,...bridge],
    [scan([[1,3]]), scan([[1,4]])], {fixed})
  assert.equal(inconsistent.status, 'contradiction')
  const two = square.slice(0,2)
  assert.deepEqual(planCards(two).rounds, [])
  assert.deepEqual(diagnoseCards(two, [], []),
    {status:'ambiguous', candidates:[[],[1,2]], next:null})
  assert.throws(() => planCards(square, {fixed:[1,1]}))
  assert.throws(() => planCards(square, {maxRounds:9}))
  assert.throws(() => planCards([...square, {id:5,x:0,y:0}]))
  assert.throws(() => planCards(square.slice(1)))
  assert.throws(() => planCards(snake(66)))
  assert.throws(() => auditCards(square, [[[1,2],[2,3]]]))
  assert.throws(() => predictPairs([[1,2]], [3,3]))
})

test('发现互换与定位互换分开计算，预算不足时列出仍分不清的针序', () => {
  const {rounds,audit} = planCards(square, {maxRounds:2, loss:false})
  assert.equal(audit.perRound[0].detected, 4)
  assert.equal(audit.perRound[0].localized, 0)
  assert.equal(audit.detected, 6)
  assert.equal(audit.localized, 4)
  assert.equal(audit.unique, false)
  assert.equal(audit.loss, null)
  assert.deepEqual(audit.ambiguous, [[[1,4],[2,3]]])
  const result = diagnoseCards(square, rounds, rounds.map(p => scan(predictPairs(p,[1,4]))))
  assert.equal(result.status, 'ambiguous')
  assert.equal(result.next.worstCase, 1)
  assert.equal(planCards(square).audit.unique, true)
})

test('不规整排布重新选路，走线受限时只交付能实现的检查', () => {
  const pts = points([[0,0],[19,0],[5,0],[9,-8],[1,-3],[15,-6],[23,-7]])
  const plan = planCards(pts)
  assert.ok(!plan.rounds.some(r => r.some(([a,b]) => a === 1 && b === 2)))
  assert.equal(plan.audit.unique, true)
  const canRoute = (p,r) => r.length === 1 && r[0][0] === 3 && r[0][1] === 4
  const limited = planCards(square, {canRoute})
  assert.deepEqual(limited.rounds, [[[3,4]]])
  assert.equal(limited.audit.unique, false)
  assert.equal(diagnoseCards(square, limited.rounds, [scan([[3,4]])], {canRoute}).next, null)
  assert.deepEqual(planCards(square, {canRoute:() => false}).rounds, [])
  assert.deepEqual(planCards(square, {maxRounds:0}).audit.missed.length, 6)
})

test('双排蛇形的单对覆盖与整体翻转独立复核，镜像线对为负对照', () => {
  for (const n of [8,40,64]) {
    const pts = snake(n)
    const {rounds,audit} = planCards(pts)
    const [first,second] = audit.perRound
    assert.equal(first.missed.length, n/2)
    assert.equal(second.detected, n*(n-1)/2)
    assert.equal(second.localized, second.total)
    assert.equal(second.permutations, '2')
    assert.deepEqual(second.witness, pts.map(p => n+1-p.id))
    assert.deepEqual(rounds[2], [[1,n],[2,n-2]])
    assert.equal(audit.permutations, '1')
    assert.equal(audit.loss.cases.length, n+1)
    assert.ok(audit.loss.cases.every(row => row.permutations === '1'))
    const symmetric = [...rounds.slice(0,2), [[1,n],[2,n-1]]]
    assert.equal(auditCards(pts, symmetric, {loss:false}).permutations, '2')
    const one = auditCards(pts, [...rounds.slice(0,2), [[2,n-2]]])
    assert.equal(one.permutations, '1')
    assert.equal(one.loss.unique, false)
    if (n === 40) assert.deepEqual(one.loss.cases.filter(c => c.permutations !== '1')
      .map(c => c.missing), [2,38,39])
  }
})

// Independent small oracle: enumerate permutations and count identical
// complete scans directly, without using the solver's graph or swap helpers.
function* permutations(ids) {
  if (!ids.length) yield []
  for (const id of ids) for (const tail of permutations(ids.filter(x => x !== id)))
    yield [id,...tail]
}
function record(rounds, map, missing) {
  return JSON.stringify(rounds.map(r => r.filter(e => !e.includes(missing))
    .map(e => e.map(id => map[id-1]).sort()).sort()))
}

test('逐一枚举针序和失联位置，核对图算法的计数和反例', () => {
  const pts = snake(6), ids = pts.map(p => p.id)
  for (const rounds of [[], [[[1,2],[3,4]]], [[[1,2],[3,4]],[[2,3],[1,4]]],
    [[[1,3],[2,4],[5,6]],[[1,2],[3,5]],[[1,6],[3,4]]], planCards(pts).rounds]) {
    for (const fixed of [[],[2],[1,5]]) {
      const counts = new Map(), positions = new Map()
      for (const map of permutations(ids)) {
        if (fixed.some(i => map[i-1] !== i)) continue
        for (const missing of [null,...ids]) {
          const key = record(rounds,map,missing)
          counts.set(key, 1+(counts.get(key) ?? 0))
          if (!positions.has(key)) positions.set(key,new Set())
          positions.get(key).add(missing)
        }
      }
      const audit = auditCards(pts,rounds,{fixed})
      const profile = lossProfile(pts,rounds,{fixed})
      for (const row of audit.loss.cases) {
        assert.equal(row.permutations, String(counts.get(record(rounds,ids,row.missing))))
        const i=row.missing??0
        assert.deepEqual(new Set(profile.cases[i].possibleMissing),positions.get(record(rounds,ids,row.missing)))
        assert.deepEqual(row,{missing:profile.cases[i].missing,permutations:profile.cases[i].permutations})
      }
      if (audit.witness) {
        assert.deepEqual([...audit.witness].sort(), ids)
        assert.notDeepEqual(audit.witness, ids)
        assert.ok(fixed.every(i => audit.witness[i-1] === i))
        assert.equal(record(rounds,audit.witness,null), record(rounds,ids,null))
      } else assert.equal(audit.permutations, '1')
    }
  }
})

test('位置能认出、针序仍有多解的五针板，不能报成位置分不清',()=>{
  const five=points([[0,0],[4,0],[8,0],[12,0],[16,0]])
  const top=lossProfile(five,[[[2,3]],[[1,2],[3,4]],[[1,2],[4,5]]])
  const back=lossProfile(five,[[[1,2],[3,4]],[[1,2],[3,5]],[[1,5],[2,4]]])
  assert.deepEqual([top.located,top.solved,back.located,back.solved],[5,2,5,4])
  assert.deepEqual(top.cases[3],{missing:3,possibleMissing:[3],permutations:'4'})
  assert.deepEqual(back.cases[3],{missing:3,possibleMissing:[3],permutations:'2'})
  const four=lossProfile(square,[[[1,3]]],{fixed})
  assert.deepEqual(four.cases[0].possibleMissing,[null,2,4])
  assert.deepEqual(four.cases[3].possibleMissing,[1,3])
  assert.deepEqual([four.located,four.solved],[0,0])
})

test('独立遍历每一种合法单线补测，核对所有候选分组和最坏剩余数', () => {
  const pts = snake(6), ids = pts.map(p => p.id)
  const pairs = ids.flatMap(a => ids.filter(b => b>a).map(b => [a,b]))
  const canRoute = (_, [[a,b]]) => (a+b)%3 !== 0
  for (const fixed of [[], [1,2]]) {
    const swaps = [[], ...pairs.filter(e => e.every(id => !fixed.includes(id)))]
    const maps = swaps.map(([a,b]) => ids.map(i => i === a ? b : i === b ? a : i))
    for (const rounds of [[], ...pairs.map(p => [[p]]), [[[1,2],[3,4],[5,6]]]]) {
      const outcomes = maps.map(m => record(rounds,m,null))
      for (const observed of new Set(outcomes)) {
        const possible = maps.map((_,i) => i).filter(i => outcomes[i] === observed)
        const result = diagnoseCards(pts,rounds,JSON.parse(observed).map(scan),{fixed,canRoute})
        assert.deepEqual(result.candidates, possible.map(i => swaps[i]))
        const worst = pairs.filter(e => canRoute(pts,[e])).map(edge => {
          const readings = possible.map(i => record([[edge]],maps[i],null))
          return Math.max(...readings.map(value => readings.filter(x => x === value).length))
        })
        const optimum = Math.min(...worst)
        if (optimum === possible.length) assert.equal(result.next, null)
        else {
          const {pair, outcomes:groups, worstCase} = result.next
          assert.ok(canRoute(pts,[pair]))
          assert.equal(worstCase, optimum)
          assert.equal(Math.max(...groups.map(g => g.candidates.length)), optimum)
          for (const i of possible) {
            const expected = record([[pair]],maps[i],null)
            const group = groups.find(g => JSON.stringify([[g.pair]]) === expected)
            assert.ok(group?.candidates.some(s => String(s) === String(swaps[i])))
          }
        }
      }
    }
  }
})

test('默认规划与补测拒绝不符合当前焊盘间隙的 1.27 mm 针排',()=>{
  const tight=points([[0,0],[1.27,0],[0,2.54],[1.27,2.54]])
  assert.deepEqual(planCards(tight).rounds,[])
  assert.equal(diagnoseCards(tight,[],[]).next,null)
})

test('40 针预算可选，换一块板对持续失联有实际增益',async()=>{
  const {fitBudget,fitResilient}=await import('./planner.mjs')
  const pts=snake(40), light=fitBudget(pts), full=fitResilient(pts)
  assert.deepEqual(light.edit,{index:0,omit:[5,6],worst:'4'})
  assert.equal(light.tested,39)
  assert.equal(light.audit.permutations,'1')
  assert.equal(light.audit.loss.unique,false)
  assert.equal(light.rounds.flat().length,38)
  assert.deepEqual(full.rounds.slice(0,2),light.rounds)
  assert.deepEqual(full.rounds[2],[[1,40],[5,6]])
  assert.ok(full.audit.loss.unique)
  for(const id of pts.map(p=>p.id))assert.equal(full.rounds.flat(2).filter(n=>n===id).length,2)
  const blocked=fitResilient(pts,{canRoute:()=>false})
  assert.equal(blocked.audit.loss.unique,false)
  assert.deepEqual(blocked.rounds,[])
})
