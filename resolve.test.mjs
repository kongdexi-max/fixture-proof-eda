import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveWiring, suggestBridge} from './resolve.mjs'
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

// Independent oracle using the brute-force groups below. Try every legal
// future link and compare the complete (open or conducted) readback lists.
function checkBridge(points,rounds,observed,fixed,solutions) {
  const canRoute = (_,[[a,b]]) => (a+b)%3 !== 0
  const ranked = []
  for (const a of points) for (const b of points) {
    const pair = [a.id,b.id]
    if (a.id >= b.id || !canRoute(points,[pair])) continue
    const bins = Object.groupBy(solutions, ({mapping,missing}) =>
      JSON.stringify(projected([[pair]],mapping,missing)[0][0] ?? []))
    const outcomes = Object.entries(bins).map(([key,group]) => ({pair:JSON.parse(key),count:group.length}))
      .sort((x,y) => x.pair.length-y.pair.length || x.pair[0]-y.pair[0] || x.pair[1]-y.pair[1])
    if (outcomes.length < 2) continue
    const worst = Math.max(...outcomes.map(o => o.count))
    const squares = outcomes.reduce((s,o) => s+o.count**2,0)
    ranked.push({pair,outcomes,worst,squares,distance:b.id-a.id})
  }
  ranked.sort((a,b) => a.worst-b.worst || a.squares-b.squares || a.distance-b.distance ||
    a.pair[0]-b.pair[0] || a.pair[1]-b.pair[1])
  const count = String(solutions.length)
  const actual = suggestBridge(points,rounds,observed,{fixed,canRoute})
  if (!ranked.length) assert.deepEqual(actual,{
    status:'indistinguishable',count,pair:null,worst:null,outcomes:[]
  })
  else {
    const {pair,worst,outcomes} = ranked[0]
    assert.deepEqual(actual,{status:'suggested',count,pair,worst,outcomes})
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
      if (expected.length > 1 && expected.length <= 64)
        checkBridge(points,rounds,observed,fixed,expected)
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

test('四针换线证据与失联证据分开，补测后按各分支重新诊断', () => {
  const points = [[0,0],[5,0],[0,-5],[5,-5]].map(([x,y],i) => ({id:i+1,x,y}))
  const rounds = [[[1,3]]], observations = [scan([[1,4]])], fixed = [1,2]
  const first = suggestBridge(points,rounds,observations,{fixed})
  assert.deepEqual(first,{status:'suggested',count:'3',pair:[1,2],worst:2,
    outcomes:[{pair:[],count:1},{pair:[1,2],count:2}]})
  assert.equal(suggestBridge(points,rounds,observations,{fixed,allowLoss:false}).status,'none')
  const more = [...rounds,[first.pair]]
  const open = resolveWiring(points,more,[...observations,scan([])],{fixed})
  assert.deepEqual(open.examples,[{missing:2,mapping:[1,2,4,3]}])
  const closed = [...observations,scan([[1,2]])]
  const second = suggestBridge(points,more,closed,{fixed})
  assert.equal(second.count,'2')
  assert.ok(second.pair.includes(4))
  assert.equal(second.worst,1)
  for (const outcome of second.outcomes) {
    const observed = scan(outcome.pair.length ? [outcome.pair] : [])
    const result = resolveWiring(points,[...more,[second.pair]],[...closed,observed],{fixed})
    assert.equal(result.count,String(outcome.count))
    assert.deepEqual(result.possibleMissing,[outcome.pair.length ? null : 4])
  }
})

test('独立只接一条线可分开 40 针原两轮的正常与镜像', () => {
  const result = suggestBridge(header,full,full.map(scan))
  assert.deepEqual(result,{status:'suggested',count:'2',pair:[1,2],worst:1,
    outcomes:[{pair:[1,2],count:1},{pair:[39,40],count:1}]})
  for (const mapping of [ids,mirror]) {
    const rounds = [...full,[result.pair]]
    const readings = projected(rounds,mapping,null).map(scan)
    assert.deepEqual(resolveWiring(header,rounds,readings).examples,[{mapping,missing:null}])
  }
})

test('最坏剩余相同时优先减小平方和，再比较长度和针号', () => {
  const points = pins(6), rounds = [[[1,2]],[[1,2],[3,4],[5,6]]]
  const observations = [scan([]),scan([[3,4],[5,6]])]
  const offer = (...pairs) => suggestBridge(points,rounds,observations,{
    canRoute:(_, [p]) => pairs.includes(p.join('-'))
  })
  const short = offer('3-4'), split = offer('3-4','1-3')
  assert.equal(short.worst,16)
  assert.equal(split.worst,16)
  assert.deepEqual(short.outcomes.map(o => o.count),[16,16])
  assert.deepEqual(split.outcomes.map(o => o.count),[16,2,2,2,2,2,2,2,2])
  assert.deepEqual(split.pair,[1,3])
  assert.deepEqual(offer('1-3','2-3').pair,[2,3])
  assert.deepEqual(offer('1-3','2-4').pair,[1,3])
})

test('64 解全部分组，65 解以上不采样，不完整、矛盾和无益补测不提供建议', () => {
  const rounds = [[[1,2],[3,4]], [[5,6],[7,8]]]
  const atLimit = suggestBridge(pins(8),rounds,rounds.map(scan))
  assert.equal(atLimit.count,'64')
  assert.equal(atLimit.status,'suggested')
  assert.equal(atLimit.outcomes.reduce((n,o) => n+o.count,0),64)
  const points = pins(64)
  const noRoute = () => assert.fail('候选超出上限时不应挑选连线')
  const excess = suggestBridge(points,[],[],{fixed:points.map(p => p.id),canRoute:noRoute})
  assert.deepEqual(excess,{status:'too-many',count:'65',pair:null,worst:null,outcomes:[]})
  assert.equal(suggestBridge(points,[],[],{canRoute:noRoute}).status,'too-many')
  assert.deepEqual(suggestBridge(pins(2),[],[]).outcomes,[{pair:[],count:4},{pair:[1,2],count:2}])
  assert.equal(suggestBridge(pins(2),[],[],{allowLoss:false}).status,'indistinguishable')
  assert.equal(suggestBridge(pins(2),[[[1,2]]],[scan([])]).status,'indistinguishable')
  assert.equal(suggestBridge(header,full,full.map(scan),{canRoute:()=>false}).status,'indistinguishable')
  for (const readings of [[],[scan([]),scan([])]])
    assert.deepEqual(suggestBridge(header,full,readings),{
      status:'none',count:'0',pair:null,worst:null,outcomes:[]
    })
})
