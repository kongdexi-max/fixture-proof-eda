import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveWiring} from './resolve.mjs'
import {auditCards} from './planner.mjs'
import {header40} from './mirror.mjs'

const pins = n => Array.from({length:n}, (_,i) => ({id:i+1,x:i*2.54,y:0}))
const scan = pairs => ({fullScan:true,pairs})
const projected = (rounds, mapping, missing) => rounds.map(pairs => pairs
  .filter(pair => !pair.includes(missing))
  .map(pair => pair.map(i => mapping[i-1]).sort((a,b) => a-b))
  .sort(([a],[b]) => a-b))

function* permute(ids) {
  if (!ids.length) yield []
  for (const id of ids) {
    for (const tail of permute(ids.filter(x => x !== id))) yield [id,...tail]
  }
}

test('六针逐个生成所有读数，独立核对解释数、失联位置和证人', () => {
  const points = pins(6), ids = points.map(p => p.id)
  const pairs = [[1,2],[3,4],[5,6]]
  const path = [pairs, [[2,3],[4,5]]]
  for (const [rounds,fixed] of [
    [[pairs],[]], [path,[]], [[...path, [[1,6],[2,4]]],[]],
    [[[ [1,2],[3,4] ],[ [1,3],[2,4] ]],[1,5]]
  ]) {
    const groups = new Map()
    for (const mapping of permute(ids)) {
      if (fixed.some(id => mapping[id-1] !== id)) continue
      for (const missing of [null,...ids]) {
        const key = JSON.stringify(projected(rounds,mapping,missing))
        if (!groups.has(key)) groups.set(key,[])
        groups.get(key).push({missing,mapping})
      }
    }
    for (const [key,expected] of groups) {
      const observed = JSON.parse(key).map(scan)
      const {status,count,possibleMissing,examples} = resolveWiring(points,rounds,observed,{fixed})
      assert.equal(status, expected.length === 1 ? 'unique' : 'ambiguous')
      assert.equal(count, String(expected.length))
      assert.deepEqual(possibleMissing,[null,...ids].filter(m => expected.some(e => e.missing === m)))
      assert.equal(examples.length, Math.min(2,expected.length))
      if (examples.length === 2) assert.notDeepEqual(...examples)
      for (const example of examples) {
        assert.ok(expected.some(e => e.missing === example.missing &&
          e.mapping.every((id,i) => example.mapping[i] === id)))
      }
    }
  }
})

// Fixed schedules from TRADEOFF.md. No repetition of the omission search.
const header = header40(), ids = header.map(p => p.id)
const full = [
  Array.from({length:20}, (_,i) => [2*i+1,2*i+2]),
  Array.from({length:19}, (_,i) => [2*i+2,2*i+3])
]
const light = [full[0].filter(([a]) => a !== 5), full[1]]
const robust = [...light, [[1,40],[5,6]]]
const shuffled = ids.map(i => (13*i+7)%40+1)
const mirror = ids.map(i => 41-i)

test('三轮分别还原 40 针整排对调及乱序，逐一找出 40 种失联和无失联', () => {
  for (const mapping of [mirror,shuffled]) for (const missing of [null,...ids]) {
    const readings = projected(robust,mapping,missing)
      .map(r => scan(r.reverse().map(pair => pair.reverse())))
    const result = resolveWiring(header,robust,readings)
    assert.deepEqual(result,{
      status:'unique', count:'1', examples:[{missing,mapping}], possibleMissing:[missing]
    })
    if (missing !== null)
      assert.equal(resolveWiring(header,robust,readings,{allowLoss:false}).status,'contradiction')
  }
})

test('原两轮整排互换仍有两解，改两轮可解健康针序，失联时保留歧义', () => {
  const blind = resolveWiring(header,full,projected(full,mirror,null).map(scan))
  assert.equal(blind.status,'ambiguous')
  assert.equal(blind.count,'2')
  assert.deepEqual(blind.examples,[{missing:null,mapping:ids},{missing:null,mapping:mirror}])
  const normal = resolveWiring(header,light,projected(light,shuffled,null).map(scan),{allowLoss:false})
  assert.deepEqual(normal.examples,[{missing:null,mapping:shuffled}])
  assert.equal(normal.status,'unique')
  const expected = auditCards(header,light).loss.cases
  for (const {missing,permutations} of expected) {
    const observations = projected(light,shuffled,missing)
    const result = resolveWiring(header,light,observations.map(scan))
    assert.equal(result.count,permutations)
    assert.ok(result.possibleMissing.includes(missing))
    for (const e of result.examples) assert.deepEqual(projected(light,e.mapping,e.missing),observations)
  }
})

test('已核准针失联仍保持固定映射，错误的核准条件拒绝放行', () => {
  const rounds = [[[1,2],[3,4],[5,6]],[[2,3],[4,5]],[[1,6],[2,4]]]
  const mapping = [1,6,3,2,4,5], missing = 1
  const readings = projected(rounds,mapping,missing).map(scan)
  const correct = resolveWiring(pins(6),rounds,readings,{fixed:[1,3]})
  assert.deepEqual(correct.examples,[{mapping,missing}])
  assert.equal(correct.status,'unique')
  assert.equal(resolveWiring(pins(6),rounds,readings,{fixed:[2]}).status,'contradiction')
  const dormant = resolveWiring(pins(3),[[[1,2]]],[scan([[1,2]])],{fixed:[1,2]})
  assert.deepEqual(dormant.possibleMissing,[null,3])
  assert.deepEqual(dormant.examples,[{missing:null,mapping:[1,2,3]},{missing:3,mapping:[1,2,3]}])
})

test('不能用未全扫、异常线对、跨轮变化或不可能的缺线数定位', () => {
  const points = pins(4), card = [[1,2],[3,4]]
  const rejected = status => ({status,count:'0',examples:[],possibleMissing:[]})
  for (const r of [[],[{}],[{pairs:card}],[{fullScan:false,pairs:card}],new Array(1)])
    assert.deepEqual(resolveWiring(points,[card],r),rejected('incomplete'))
  for (const invalid of [[],[[2,2]],[[1,5]],[[1,2],[3,1]],[[1,'2']],[[1,2,3]],new Array(1)])
    assert.deepEqual(resolveWiring(points,[card],[scan(invalid)]),rejected('contradiction'))
  for (const changed of [[[1,3],[2,4]], [[1,2]]])
    assert.deepEqual(resolveWiring(points,[card,card],[scan(card),scan(changed)]),rejected('contradiction'))
  assert.throws(() => resolveWiring(points,[[[1,2],[2,3]]],[]))
  assert.throws(() => resolveWiring(points,[],[],{fixed:[2,2]}))
  assert.throws(() => resolveWiring(points,[],[],{fixed:[5]}))
  assert.throws(() => resolveWiring(points,[],[],{allowLoss:'false'}))
  assert.throws(() => resolveWiring(pins(65),[],[]))
  assert.throws(() => resolveWiring(pins(1),[],[]))
})

test('孤点和重复分量使用精确大整数计数，不能枚举大阶乘', () => {
  const factorial = n => n < 2n ? 1n : n*factorial(n-1n)
  const points = pins(64)
  const empty = resolveWiring(points,[],[])
  assert.equal(empty.count,String(factorial(64n)*65n))
  assert.equal(empty.examples.length,2)
  assert.equal(empty.possibleMissing.length,65)
  const pairs = Array.from({length:32},(_,i) => [2*i+1,2*i+2])
  const symmetric = resolveWiring(points,[pairs],[scan(pairs)])
  assert.equal(symmetric.count,String(factorial(32n)*2n**32n))
  assert.equal(resolveWiring(pins(2),[[[1,2]]],[scan([])]).count,'4')
})
