import test from 'node:test'
import assert from 'node:assert/strict'
import {resilientPlan} from './fallback.mjs'
import {fitResilient, auditCards} from './planner.mjs'
import {buildCard, verifyCard} from './card.mjs'
import {header40} from './mirror.mjs'

const points = rows => rows.map(([x,y],i) => ({id:i+1,x,y}))
const four = points([[0,0],[5,0],[0,-5],[5,-5]])
const five = [...four, {id:5,x:11,y:2}]

// Small independent oracle. For every permissible wiring, remove the
// physically absent contact and record the surviving instrument pairs.
function* permutations(ids) {
  if (!ids.length) yield []
  for (const i of ids) for (const rest of permutations(ids.filter(j => i!==j)))
    yield [i,...rest]
}

function scenarios(ids,fixed) {
  const rows = []
  for (const map of permutations(ids)) {
    if (fixed.some(i => map[i-1] !== i)) continue
    for (const missing of [null,...ids]) rows.push({map,missing})
  }
  return rows
}

function scan(round,{map,missing}) {
  return round.filter(e => !e.includes(missing))
    .map(e => e.map(i => map[i-1]).sort().join('-')).sort().join(',')
}

function check(pts,fixed) {
  const plan = resilientPlan(pts,{fixed})
  const {rounds,audit} = plan
  assert.ok(rounds.length <= 3)
  for (const pairs of rounds) {
    const read = verifyCard(pts,pairs,buildCard(pts,pairs))
    assert.deepEqual(read.pairs,pairs)
  }
  assert.deepEqual(audit,auditCards(pts,rounds,{fixed}))
  const ids = pts.map(p => p.id)
  const readings = row => rounds.map(r => scan(r,row)).join('|')
  const all = scenarios(ids,fixed).map(readings)
  for (const {missing,permutations} of audit.loss.cases) {
    const value = readings({map:ids,missing})
    assert.equal(permutations,String(all.filter(r => r===value).length))
  }
  return plan
}

test('四点已核准上排，补齐接触验证。五点只核准一针也可重排三轮', () => {
  const fixed = Object.freeze([1,2])
  assert.equal(fitResilient(four,{fixed}).audit.loss.unique,false)
  const plan = check(four,fixed)
  assert.equal(plan.rounds.length,2)
  assert.equal(plan.rounds.flat().length,3)
  assert.equal(plan.audit.loss.unique,true)
  assert.equal(plan.audit.total,1)
  assert.equal(check(four,[1]).audit.loss.unique,true)
  assert.equal(check(four,[1,2,3,4]).audit.loss.unique,true)
  assert.equal(check(five,[1]).audit.loss.unique,true)
})

test('未核准时保留部分方案，逐针列出持续失联后的歧义', () => {
  for (const [pts,worst] of [[four,'4'],[five,'2']]) {
    const plan = check(pts,[])
    assert.equal(plan.audit.permutations,'1')
    assert.equal(plan.audit.loss.unique,false)
    const pending = plan.audit.loss.cases.filter(c => c.permutations !== '1')
    assert.equal(pending.length,1)
    assert.equal(pending[0].permutations,worst)
    assert.ok(plan.reason.includes('第'+pending[0].missing+'针失联'))
  }
})

// Generate matchings by deciding whether each next pin is skipped or
// joined to a remaining pin. Deliberately ignore all copper constraints.
function* matchings(ids) {
  if (!ids.length) {
    yield []
    return
  }
  const [first,...tail] = ids
  yield* matchings(tail)
  for (const b of tail) for (const rest of matchings(tail.filter(i => i!==b)))
    yield [[first,b],...rest]
}

test('无核准针，即使允许交叉，四点和五点也没有三轮以内全辨的线对方案', () => {
  for (const [pts,total] of [[four,129],[five,2625]]) {
    const ids = pts.map(p => p.id)
    const rows = scenarios(ids,[])
    const cards = [...matchings(ids)].filter(r => r.length)
    // A column encodes one complete round for every physical scenario.
    const columns = cards.map(card => rows.map(row => scan(card,row)))
    let tried = 0
    function visit(start, chosen) {
      if (chosen.length) {
        const seen = new Set()
        for (let i=0;i<rows.length;i++) {
          const key = chosen.map(c => c[i]).join('|')
          if (seen.has(key)) break
          seen.add(key)
        }
        assert.ok(seen.size < rows.length)
        tried++
      }
      if (chosen.length < 3) for (let j=start;j<columns.length;j++)
        visit(j+1,[...chosen,columns[j]])
    }
    visit(0,[])
    assert.equal(tried,total)
  }
})

test('外部走线限制不能放宽真实铜间距，阻塞时不捏造轮次', () => {
  const tight = points([[0,0],[1.27,0],[0,2.54],[1.27,2.54]])
  for (const plan of [resilientPlan(tight,{canRoute:()=>true}),
    resilientPlan(four,{fixed:[1,2],canRoute:()=>false})]) {
    assert.deepEqual(plan.rounds,[])
    assert.equal(plan.audit.loss.unique,false)
    assert.match(plan.reason,/未找到/)
  }
  const single = resilientPlan(four,{fixed:[1,2],canRoute:(_,r)=>r.length===1})
  assert.equal(single.audit.loss.unique,true)
  assert.ok(single.rounds.every(r=>r.length===1))
  assert.throws(()=>resilientPlan(four,{fixed:[2,2]}))
  assert.throws(()=>resilientPlan(four,{canRoute:null}))
})

test('已通过的 40 针方案原样保留，较大奇数排针只尝试有限的路径', () => {
  const pts = header40()
  assert.deepEqual(resilientPlan(pts),fitResilient(pts))
  const circle = points(Array.from({length:13},(_,i) => {
    const angle = i*2*Math.PI/13
    return [30*Math.cos(angle),30*Math.sin(angle)]
  }))
  const plan = resilientPlan(circle)
  assert.equal(plan.audit.loss.unique,true)
  assert.ok(plan.tested <= 8)
  assert.ok(plan.rounds.length <= 3)
})
