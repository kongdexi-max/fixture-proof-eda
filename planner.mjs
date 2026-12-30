import {canRoute as checkCopper} from './card.mjs'

// Isolated passive reference cards. IDs 1..n are the nominal instrument channels.
// A round records ALL conducting pairs after a full scan. No other paths exist.
const ordered = (a, b) => a < b ? [a, b] : [b, a]
const byId = ([a, b], [c, d]) => a - c || b - d
const valid = (id, n) => Number.isInteger(id) && id >= 1 && id <= n
const exchange = (id, [a, b]) => id === a ? b : id === b ? a : id

function matching(pairs, n) {
  if (!Array.isArray(pairs)) throw new Error('需要线对列表')
  const used = new Set()
  return Array.from(pairs, pair => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('每对需要两个针号')
    const [a, b] = pair
    if (!valid(a, n) || !valid(b, n) || a === b || used.has(a) || used.has(b))
      throw new Error('针号越界、自连或同一轮重复用针')
    used.add(a).add(b)
    return ordered(a, b)
  }).sort(byId)
}

function predict(pairs, swap) {
  return pairs.map(([a,b]) => ordered(exchange(a, swap), exchange(b, swap))).sort(byId)
}

export function predictPairs(pairs, swap = []) {
  if (!Array.isArray(swap) || swap.length) matching([swap], 64)
  return predict(matching(pairs, 64), swap)
}

function setup(points, {fixed = [], canRoute = checkCopper}) {
  if (!Array.isArray(points) || points.length < 2 || points.length > 64)
    throw new Error('支持 2 至 64 个独立测试点')
  const n = points.length, coords = new Set()
  const ids = Array.from(points, (p, i) => {
    if (p?.id !== i+1 || !Number.isFinite(p.x) || !Number.isFinite(p.y))
      throw new Error('针号应从 1 连续升序，坐标须为有限数值')
    coords.add([p.x,p.y].join(','))
    return p.id
  })
  if (coords.size !== n) throw new Error('针位坐标重复')
  if (!Array.isArray(fixed) || new Set(fixed).size !== fixed.length ||
      Array.from(fixed).some(id => !valid(id, n))) throw new Error('已核准针号越界或重复')
  if (typeof canRoute !== 'function') throw new Error('需要有效的走线检查函数')
  const locked = new Set(fixed)
  const free = ids.filter(i => !locked.has(i))
  const edges = [], swaps = [[]]
  for (const a of ids) for (const b of ids) if (a < b) {
    if (!locked.has(a) && !locked.has(b)) swaps.push([a,b])
    if (!locked.has(a) || !locked.has(b)) edges.push([a,b])
  }
  const length = ([a,b]) => Math.hypot(points[a-1].x-points[b-1].x, points[a-1].y-points[b-1].y)
  edges.sort((p,q) => Math.round(length(p)*1e6) - Math.round(length(q)*1e6) || byId(p,q))
  return {n, ids, locked, free, edges, swaps, route: pairs => canRoute(points, pairs) === true}
}

function checkRounds(rounds, n) {
  if (!Array.isArray(rounds) || rounds.length > 8) throw new Error('支持 0 至 8 轮自检')
  return Array.from(rounds, pairs => matching(pairs, n))
}

// An edge colour is its round number. Once a component's root image is chosen,
// every neighbour is forced, since each vertex has at most one edge per colour.
// Canonical breadth-first codes therefore count exact isomorphisms, even for
// disconnected cards. Distinct fixed IDs are vertex colours that must survive.
function symmetry({ids, locked, n}, rounds, missing = null) {
  const graph = Array.from({length:n+1}, () => new Uint8Array(rounds.length))
  rounds.forEach((pairs, k) => {
    for (const [a,b] of pairs) if (a !== missing && b !== missing)
      graph[a][k] = b, graph[b][k] = a
  })
  function rooted(root) {
    const rank = new Uint8Array(n+1), order = [root], code = []
    rank[root] = 1
    for (let k = 0; k < order.length; k++) {
      const i = order[k]
      code.push(locked.has(i) ? i : 0)
      for (const j of graph[i]) {
        if (j && !rank[j]) rank[j] = order.push(j)
        code.push(rank[j])
      }
    }
    return {order, key:String.fromCharCode(...code)}
  }
  const remaining = new Set(ids), groups = new Map(), keys = []
  let count = 1n, witness = null
  for (const start of remaining) {
    const component = rooted(start)
    let best = component, copies = 1, alt
    for (const id of component.order) {
      remaining.delete(id)
      if (id === start) continue
      const other = rooted(id)
      if (other.key < best.key) {
        best = other
        copies = 1
        alt = null
      } else if (other.key === best.key) {
        copies++
        alt = other.order
      }
    }
    const {key, order} = best
    keys.push(key)
    const group = groups.get(key) ?? {size:0, order}
    // Each further equivalent component contributes the next factorial factor.
    count *= BigInt(copies * ++group.size)
    groups.set(key, group)
    if (!witness && (alt || group.size > 1)) {
      witness = ids.slice()
      order.forEach((id,k) => {
        if (alt) witness[id-1] = alt[k]
        else {
          witness[id-1] = group.order[k]
          witness[group.order[k]-1] = id
        }
      })
    }
  }
  return {key:keys.sort().join('|'), count, witness}
}

function lossCases(ctx, rounds) {
  // Compare every physical dropout scenario to every other scenario, including
  // no loss. Keep isolated instrument vertices. Equivalent graphs have equal
  // automorphism counts, each contributing that many wiring explanations.
  const rows = [null, ...ctx.ids].map(missing => ({missing, ...symmetry(ctx, rounds, missing)}))
  return rows.map(({missing, key, count}) => {
    const possibleMissing = rows.filter(row => row.key === key).map(row => row.missing)
    return {missing, possibleMissing, permutations:String(count * BigInt(possibleMissing.length))}
  })
}

function lossAudit(ctx, rounds) {
  // Preserve the original export schema so previously made cards still verify.
  const cases = lossCases(ctx,rounds).map(({missing,permutations})=>({missing,permutations}))
  return {unique:cases.every(c => c.permutations === '1'), cases}
}

// Knowing which pin is open does not always determine the wiring. Include
// the healthy case as a competitor, but don't count it as a lost position.
export function lossProfile(points, rounds, options={}) {
  const ctx = setup(points, options)
  const cases = lossCases(ctx, checkRounds(rounds, ctx.n))
  const losses = cases.slice(1)
  return {cases, located:losses.filter(c=>c.possibleMissing.length===1).length,
    solved:losses.filter(c=>c.permutations==='1').length}
}

function signature(pairs, swap) {
  return predict(pairs, swap).flat().join(',')
}

function report(ctx, rounds, groups) {
  const {count, witness} = symmetry(ctx, rounds)
  const total = ctx.swaps.length-1, missed = groups[0].slice(1)
  const ambiguous = groups.filter(group => group.length > 1)
  const localized = groups.filter(group => group.length === 1 && group[0].length).length
  return {total, detected:total-missed.length, missed, localized, ambiguous,
    unique:!ambiguous.length, permutations:String(count), witness}
}

// For an alternating path, try each possible one-edge omission. A plan
// qualifies only if all pins still participate, and all permutations are
// distinguishable on healthy contacts. Prefer the smallest worst-case joint
// ambiguity after one dropout. This is not an arbitrary PCB router.
export function fitBudget(points, options = {}) {
  const ctx = setup(points, options)
  const base = planCards(points, {...options, maxRounds:2, loss:false})
  const finish = (rounds, edit, tested) =>
    ({rounds, audit:audit(ctx, rounds, true), edit, tested})
  const initial = base.rounds
  if (initial.length!==2 || ctx.locked.size || initial.flat().length!==ctx.n-1 ||
      base.audit.permutations==='1' || ctx.n<6) return finish(initial,null,0)
  let best=null, tested=0
  for (const [k,pairs] of initial.entries()) for (const [i,omit] of pairs.entries()) {
    const candidate=initial.map((r,j)=>k===j?r.filter((_,t)=>t!==i):r)
    tested++
    if (new Set(candidate.flat(2)).size!==ctx.n ||
        !ctx.route(candidate[k]) || symmetry(ctx,candidate).count!==1n) continue
    const loss=lossAudit(ctx,candidate)
    const worst=loss.cases.reduce((max,c)=>BigInt(c.permutations)>max?BigInt(c.permutations):max,1n)
    if (!best || worst<best.worst) best={rounds:candidate,omit,index:k,worst}
  }
  if (!best) return finish(initial,null,tested)
  return finish(best.rounds, {index:best.index,omit:best.omit,worst:String(best.worst)}, tested)
}

// Try to close both ends and restore the omitted edge in a separate round.
// Only return this revision after checking the actual copper and every dropout.
export function fitResilient(points,options={}) {
  const light=fitBudget(points,options)
  if (light.edit) {
    const ctx=setup(points,options)
    const degrees=Array(ctx.n).fill(0)
    for (const id of light.rounds.flat(2)) degrees[id-1]++
    const ends=ctx.ids.filter(id=>degrees[id-1]===1&&!light.edit.omit.includes(id))
    if (ends.length===2) {
      const extra=[ends,light.edit.omit].sort(byId)
      if (ctx.route(extra)) {
        const rounds=[...light.rounds,extra], check=audit(ctx,rounds,true)
        if(check.loss.unique) return {...light,rounds,audit:check}
      }
    }
  }
  return {...planCards(points,{...options,maxRounds:3,loss:true}),edit:null,tested:light.tested}
}

function audit(ctx, rounds, loss) {
  let groups = [ctx.swaps]
  const perRound = rounds.map((pairs, i) => {
    groups = groups.flatMap(group => {
      if (group.length === 1) return [group]
      const classes = new Map()
      for (const swap of group) {
        const key = signature(pairs, swap)
        if (!classes.has(key)) classes.set(key, [])
        classes.get(key).push(swap)
      }
      return [...classes.values()]
    })
    return report(ctx, rounds.slice(0, i+1), groups)
  })
  const summary = perRound.at(-1) ?? report(ctx, rounds, groups)
  return {...summary, perRound, loss:loss ? lossAudit(ctx, rounds) : null}
}

// Logical audit only. A read-back or a hypothetical comparison need not be
// routable as a new PCB. planCards and next measurements enforce canRoute.
export function auditCards(points, rounds, options = {}) {
  const ctx = setup(points, options)
  return audit(ctx, checkRounds(rounds, ctx.n), options.loss !== false)
}

function selectable([a,b], used) {
  return !used.has(a) && !used.has(b)
}

function pack(ctx, edges, limit) {
  const used = new Set(), pairs = []
  for (const edge of edges) {
    if (pairs.length >= limit) break
    if (selectable(edge, used) && ctx.route([...pairs, edge])) {
      pairs.push(edge)
      used.add(edge[0]).add(edge[1])
    }
  }
  return pairs.sort(byId)
}

function alternating(order) {
  const rounds = [[], []]
  for (let i = 1; i < order.length; i++)
    rounds[(i-1)%2].push(ordered(order[i-1], order[i]))
  return rounds.map(pairs => pairs.sort(byId))
}

function findPath(ctx) {
  // Preserve a useful connector numbering. If it cuts through other pads, try
  // a greedy geometric walk from each starting point, testing both layers of
  // the schedule separately (they are separate one-layer cards).
  if (alternating(ctx.ids).every(ctx.route)) return ctx.ids
  for (const root of ctx.ids) {
    const order = [root], remaining = new Set(ctx.ids), rounds = [[],[]]
    remaining.delete(root)
    while (remaining.size) {
      const last = order.at(-1), round = rounds[(order.length-1)%2]
      const edge = ctx.edges.find(([a,b]) =>
        ((a === last && remaining.has(b)) || (b === last && remaining.has(a))) &&
        ctx.route([...round, [a,b]]))
      if (!edge) break
      const id = edge[0] === last ? edge[1] : edge[0]
      round.push(edge)
      order.push(id)
      remaining.delete(id)
    }
    if (!remaining.size) return order
  }
}

function breaks([a,b], permutation) {
  const [i,j] = ordered(permutation[a-1], permutation[b-1])
  return a !== i || b !== j
}

function design(ctx, maxRounds) {
  if (!maxRounds || ctx.free.length < 2 || ctx.n === 2) return []
  // One known endpoint identifies its partner. The last unknown follows from
  // bijectivity. Try this cheap design before scheduling a full path.
  const bridges = ctx.edges.filter(([a,b]) => ctx.locked.has(a) || ctx.locked.has(b))
  if (ctx.locked.size >= ctx.free.length-1) {
    const pairs = pack(ctx, bridges, ctx.free.length-1)
    if (pairs.length === ctx.free.length-1) return [pairs]
  }
  const path = findPath(ctx)
  const rounds = path ? alternating(path).slice(0,maxRounds) : []
  while (rounds.length < maxRounds) {
    let {witness} = symmetry(ctx, rounds)
    if (!witness) break
    // A reversible path can hide a whole-row interchange. Guard both ends
    // (useful if an adjacent contact is lost) and offset one inner endpoint.
    // Never trust the construction alone: verify the surviving permutations.
    if (path && path.length >= 6 && rounds.length === 2) {
      const extra = [ordered(path[0],path.at(-1)), ordered(path[1],path.at(-3))].sort(byId)
      if (ctx.route(extra) && !symmetry(ctx, [...rounds,extra]).witness) {
        rounds.push(extra)
        break
      }
    }
    // Fallback for blocked or irregular layouts. Every chosen edge breaks
    // a concrete surviving symmetry. Recheck the entire round after adding
    // edges: two asymmetric edges together may form a symmetric matching.
    const used = new Set(), pairs = []
    while (witness) {
      const edge = ctx.edges.find(e => selectable(e, used) && breaks(e, witness) &&
        ctx.route([...pairs,e]))
      if (!edge) break
      pairs.push(edge)
      used.add(edge[0]).add(edge[1])
      witness = symmetry(ctx, [...rounds,pairs]).witness
    }
    if (!pairs.length) {
      // The first witness can be a swap of two inaccessible pins. Still probe
      // the accessible ones, retaining only schedules which remove ambiguity.
      const unused = ctx.edges.filter(e => !rounds.some(r => r.some(p => byId(e,p) === 0)))
      const partial = pack(ctx, unused, Math.floor(ctx.n/2))
      if (!partial.length || symmetry(ctx, [...rounds,partial]).count === symmetry(ctx, rounds).count)
        break
      pairs.push(...partial)
    }
    rounds.push(pairs.sort(byId))
  }
  return rounds
}

export function planCards(points, options = {}) {
  const ctx = setup(points, options)
  const {maxRounds = 3} = options
  if (!Number.isInteger(maxRounds) || maxRounds < 0 || maxRounds > 8)
    throw new Error('设计轮数须为 0 至 8 的整数')
  const rounds = design(ctx, maxRounds)
  return {rounds, audit:audit(ctx, rounds, options.loss !== false)}
}

// Rank ALL feasible single-wire checks by the largest surviving group, then
// the number of still-indistinguishable pairs of explanations, then distance.
function suggest(ctx, candidates) {
  if (candidates.length < 2) return null
  // Exactly one swapped endpoint changes the observed pair. Every changed
  // outcome identifies both the old and new endpoint, hence the swap itself.
  // Only the unchanged outcome can have more than one surviving candidate.
  const degree = new Uint8Array(ctx.n+1), swaps = new Set()
  for (const [a,b] of candidates) if (a) {
    degree[a]++
    degree[b]++
    swaps.add(a*65+b)
  }
  let best = null, worstCase = candidates.length
  for (const pair of ctx.edges) {
    const [a,b] = pair
    const changed = degree[a] + degree[b] - (swaps.has(a*65+b) ? 2 : 0)
    const worst = Math.max(1, candidates.length-changed)
    if (worst >= worstCase || !ctx.route([pair])) continue
    best = pair
    worstCase = worst
    if (worstCase === 1) break
  }
  if (!best) return null
  const bins = new Map()
  for (const swap of candidates) {
    const pair = ordered(exchange(best[0],swap), exchange(best[1],swap))
    const key = pair.join(',')
    if (!bins.has(key)) bins.set(key, {pair, candidates:[]})
    bins.get(key).candidates.push(swap)
  }
  return {pair:best, outcomes:[...bins.values()], worstCase}
}

// Inference here is conditioned on healthy contacts and at most ONE exchanged
// pair. fullScan means the caller verified the complete scan, including opens.
export function diagnoseCards(points, rounds, readings, options = {}) {
  const ctx = setup(points, options)
  const cards = checkRounds(rounds, ctx.n)
  const reject = status => ({status, candidates:[], next:null})
  if (!Array.isArray(readings) || cards.length !== readings.length ||
      Array.from(readings).some(r => r?.fullScan !== true || !Array.isArray(r.pairs)))
    return reject('incomplete')
  let candidates = ctx.swaps
  for (const [i, pairs] of cards.entries()) {
    let observed
    try {
      observed = matching(readings[i].pairs, ctx.n).flat().join(',')
    } catch {
      return reject('contradiction')
    }
    candidates = candidates.filter(swap => signature(pairs, swap) === observed)
    if (!candidates.length) return reject('contradiction')
  }
  return {status:candidates.length === 1 ? 'unique' : 'ambiguous',
    candidates, next:suggest(ctx, candidates)}
}
