import test from 'node:test'
import assert from 'node:assert/strict'
import {header40} from './mirror.mjs'
import {planCards, auditCards} from './planner.mjs'
import {buildCard, canRoute, verifyCard} from './card.mjs'

const points = header40()
const base = planCards(points, {canRoute}).rounds.slice(0, 2)
const omit = cut => base.map(round => round.filter(([a]) => a !== cut))

// Independent of the graph solver. Number edges 1..39 in snake order.
// A cut omits one edge. Loss removes both incident edges but retains the pin.
function segments(cut, lost) {
  let start = 1, ways = 1
  const types = [], copies = new Map()
  for (let i = 1; i <= 40; i++) {
    if (i !== 40 && i !== cut && i !== lost && i + 1 !== lost) continue
    const size = i - start + 1
    // Even paths can reverse, but their first edge colour matters. Odd
    // paths have a forced orientation once matched, including singletons.
    const type = size % 2 ? String(size) : size + '/' + (start % 2)
    const multiplicity = 1 + (copies.get(type) ?? 0)
    copies.set(type, multiplicity)
    types.push(type)
    ways *= multiplicity * (size % 2 ? 1 : 2)
    start = i + 1
  }
  return {key:types.sort().join(','), ways}
}

function counts(cut) {
  const rows = Array.from({length:41}, (_, lost) => segments(cut, lost))
  return rows.map(({key, ways}) => ways * rows.filter(r => r.key === key).length)
}

function readBack(rounds) {
  return rounds.map((pairs, i) => {
    assert.ok(canRoute(points, pairs))
    const card = buildCard(points, pairs, {name:'Check_' + (i + 1)})
    const result = verifyCard(points, pairs, card)
    assert.equal(result.ok, true, result.issues.join(' '))
    assert.deepEqual(result.pairs, pairs)
    return result.pairs
  })
}

function check(cut) {
  const rounds = readBack(omit(cut))
  const audit = auditCards(points, rounds)
  const expected = counts(cut)
  assert.deepEqual(audit.loss.cases, expected.map((n, i) => ({
    missing:i || null, permutations:String(n)
  })), '删去的边序号 ' + cut)
  // With a deliberately unused end pin, the nominal scan also agrees
  // with a loss there. Separate known-good contacts from that joint count.
  const healthy = segments(cut, 0).ways
  assert.equal(audit.permutations, String(healthy))
  const lost = expected.slice(1)
  const coverage = new Set(rounds.flat(2)).size
  return {cut, healthy, lost, coverage, worst:Math.max(...lost), audit}
}

test('40 针原两轮及逐条删线，独立核对 39 × 41 种情况', () => {
  assert.deepEqual(base, [1, 2].map(first =>
    Array.from({length:21-first}, (_, j) => [first+2*j, first+2*j+1])))
  const original = check(0)
  assert.equal(original.healthy, 2)
  assert.equal(original.audit.localized, 780)
  assert.equal(original.worst, 8)
  assert.ok(original.lost.every(n => n > 1))

  const rows = Array.from({length:39}, (_, i) => check(i + 1))
  const unique = rows.filter(row => row.healthy === 1)
  assert.deepEqual(unique.map(r => r.cut), Array.from({length:20}, (_, i) => 2*i+1))
  const full = unique.filter(row => row.coverage === 40)
  assert.equal(full.length, 18)
  for (const r of unique) assert.equal(r.audit.loss.cases[0].permutations, r.coverage === 40 ? '1' : '2')
  assert.ok(full.every(row => row.worst >= 4))
  assert.deepEqual(full.filter(r => r.worst === 4).map(r => r.cut),
    [5, 7, 9, 11, 15, 17, 23, 25, 29, 31, 33, 35])
  const selected = rows.find(r => r.cut === 5)
  assert.equal(selected.audit.localized, 780)
  assert.equal(selected.lost.filter(n => n === 2).length, 17)
  assert.equal(selected.lost.filter(n => n === 4).length, 23)
})

test('删 5–6 后，第三轮补 5–6 并加 1–40，独立核对环和断开后的路径', () => {
  const rounds = readBack([...omit(5), [[1,40], [5,6]]])
  const audit = auditCards(points, rounds)
  assert.equal(audit.permutations, '1')
  assert.equal(audit.loss.cases.length, 41)
  assert.ok(audit.loss.cases.every(row => row.permutations === '1'))

  // Healthy: try every starting edge and direction around the cycle.
  // Lost: the two omitted adjacent edges specify the failed pin. Read
  // the 38 surviving edges from either end, retaining their round numbers.
  const colours = Array(40)
  rounds.forEach((round, i) => {
    for (const [a,b] of round) {
      assert.ok(b === a+1 || (a === 1 && b === 40))
      const index = b === a+1 ? a-1 : 39
      assert.equal(colours[index], undefined)
      colours[index] = i+1
    }
  })
  assert.deepEqual([...new Set(colours)].sort(), [1,2,3])
  for (const length of [40, 38]) {
    const words = new Set()
    for (let i = 0; i < 40; i++) {
      const word = colours.concat(colours).slice(i, i+length)
      words.add(word.join(''))
      words.add(word.reverse().join(''))
    }
    assert.equal(words.size, 80)
  }
})
