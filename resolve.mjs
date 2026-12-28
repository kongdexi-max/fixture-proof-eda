// Each round is a matching. Position i is observed on channel mapping[i-1].
// Channels are numbered in the nominal coordinate system, even after a loss.
function validate(points, rounds, fixed, allowLoss) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 64)
    throw new Error('支持 2 至 64 个独立测试点')
  const coords = new Set()
  for (const [i,p] of points.entries()) {
    if (p?.id !== i+1 || !Number.isFinite(p.x) || !Number.isFinite(p.y))
      throw new Error('针号应从 1 连续升序，坐标须为有限数值')
    coords.add([p.x,p.y].join(','))
  }
  if (coords.size !== points.length) throw new Error('针位坐标重复')
  if (!Array.isArray(rounds) || rounds.length > 8) throw new Error('支持 0 至 8 轮自检')
  if (!Array.isArray(fixed) || new Set(fixed).size !== fixed.length ||
      Array.from(fixed).some(i => !isId(i,points.length))) throw new Error('已核准针号越界或重复')
  if (typeof allowLoss !== 'boolean') throw new Error('失联选项须为布尔值')
}

const isId = (id,n) => Number.isInteger(id) && id >= 1 && id <= n

// Zero is the absence of a neighbour, not a test channel. A missing position
// remains in the graph as an isolated vertex, so its wire must also be assigned.
function graph(rounds, n, missing = null) {
  const links = Array.from({length:n+1}, () => new Uint8Array(rounds.length))
  for (const [k,pairs] of rounds.entries()) {
    if (!Array.isArray(pairs)) throw new Error('需要线对列表')
    for (const pair of pairs) {
      if (!Array.isArray(pair) || pair.length !== 2) throw new Error('每对需要两个针号')
      const [a,b] = pair
      if (!isId(a,n) || !isId(b,n) || a === b || links[a][k] || links[b][k])
        throw new Error('针号越界、自连或同一轮重复用针')
      if (missing !== a && missing !== b) {
        links[a][k] = b
        links[b][k] = a
      }
    }
  }
  return links
}

// A chosen root image forces the entire connected component. Traverse both
// graphs in lockstep, testing opens as well as closes in every round.
function matchComponent(source, target, fixed, root, image) {
  const forward = new Uint8Array(source.length), inverse = new Uint8Array(source.length)
  const queue = [root]
  forward[root] = image
  inverse[image] = root
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i], b = forward[a]
    if (a !== b && (fixed.has(a) || fixed.has(b))) return null
    for (let k = 0; k < source[a].length; k++) {
      const x = source[a][k], y = target[b][k]
      if (!x && !y) continue
      if (!x || !y || (forward[x] && forward[x] !== y) || (inverse[y] && inverse[y] !== x))
        return null
      if (!forward[x]) {
        forward[x] = y
        inverse[y] = x
        queue.push(x)
      }
    }
  }
  return {queue, forward}
}

// All successful root images consume exactly one equivalent target component.
// The number of completions is the same for each, so multiply their counts and
// continue with one representative. Taking the last instead of the first image
// yields a different witness whenever the total number of solutions exceeds one.
function matchGraphs(source, target, fixed, takeLast = false) {
  const n = source.length-1, mapping = Array(n).fill(0), used = new Set()
  let count = 1n
  for (let root = 1; root <= n; root++) {
    if (mapping[root-1]) continue
    let chosen = null, choices = 0
    for (let image = 1; image <= n; image++) {
      if (used.has(image)) continue
      const match = matchComponent(source, target, fixed, root, image)
      if (!match) continue
      choices++
      if (!chosen || takeLast) chosen = match
    }
    if (!chosen) return null
    count *= BigInt(choices)
    for (const id of chosen.queue) {
      mapping[id-1] = chosen.forward[id]
      used.add(mapping[id-1])
    }
  }
  return {mapping, count}
}

// Re-project against the original pair lists, independently of graph matching.
function verify(rounds, readings, fixed, {mapping, missing}) {
  const key = ([a,b]) => Math.min(a,b)*65 + Math.max(a,b)
  if (new Set(mapping).size !== mapping.length || mapping.some(id => !isId(id,mapping.length)) ||
      fixed.some(i => mapping[i-1] !== i)) return false
  return rounds.every((pairs,k) => {
    const observed = new Set(readings[k].pairs.map(key))
    for (const pair of pairs) {
      if (pair.includes(missing)) continue
      if (!observed.delete(key(pair.map(id => mapping[id-1])))) return false
    }
    return !observed.size
  })
}

// Full scans must have been independently checked for repeatability. This model
// assumes a single unchanged permutation and zero or one persistent open pin.
export function resolveWiring(points, rounds, readings, {fixed = [], allowLoss = true} = {}) {
  validate(points, rounds, fixed, allowLoss)
  const n = points.length, locked = new Set(fixed)
  const design = graph(rounds,n)
  const reject = status => ({status, count:'0', examples:[], possibleMissing:[]})
  if (!Array.isArray(readings) || readings.length !== rounds.length ||
      Array.from(readings).some(r => r?.fullScan !== true || !Array.isArray(r.pairs)))
    return reject('incomplete')
  let target
  try {
    target = graph(readings.map(r => r.pairs),n)
  } catch {
    return reject('contradiction')
  }

  let count = 0n, intact
  const examples = [], possibleMissing = []
  const scenarios = allowLoss ? [null, ...points.map(p => p.id)] : [null]
  for (const missing of scenarios) {
    // Loss removes exactly one pair in each round that used this position.
    if (rounds.some((pairs,k) =>
      pairs.length - (missing && design[missing][k] ? 1 : 0) !== readings[k].pairs.length)) continue
    // Losing an unused pin yields exactly the intact graph. Count each
    // physical hypothesis separately but solve that graph only once.
    const unchanged = missing === null || !design[missing].some(Boolean)
    const source = unchanged ? design : graph(rounds,n,missing)
    if (unchanged && intact === undefined) intact = matchGraphs(design,target,locked)
    const result = unchanged ? intact : matchGraphs(source,target,locked)
    if (!result) continue
    count += result.count
    possibleMissing.push(missing)
    if (examples.length < 2) examples.push({missing, mapping:result.mapping.slice()})
    if (examples.length < 2 && result.count > 1n) {
      const alternate = matchGraphs(source,target,locked,true)
      examples.push({missing, mapping:alternate.mapping})
    }
  }
  if (!count) return reject('contradiction')
  if (!examples.every(example => verify(rounds,readings,fixed,example)) ||
      (count > 1n && new Set(examples.map(e => JSON.stringify(e))).size !== 2))
    throw new Error('针序重算与实测通路不一致')
  return {status:count === 1n ? 'unique' : 'ambiguous',
    count:String(count), examples, possibleMissing}
}
