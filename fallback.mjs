import {canRoute as copper} from './card.mjs'
import {auditCards, fitResilient} from './planner.mjs'

const edge = (a,b) => a < b ? [a,b] : [b,a]
const byId = ([a,b],[c,d]) => a-c || b-d

// The complete nonempty matching list has at most 25 entries for 2..5
// contacts. Even a wire between two verified pins can identify a dropout.
function smallCards(ids, allowed) {
  const edges = ids.flatMap(a => ids.filter(b => b>a).map(b => [a,b]))
  const cards = edges.map(e => [e])
  for (const [i,a] of edges.entries()) for (const b of edges.slice(i+1)) {
    if (!a.includes(b[0]) && !a.includes(b[1])) cards.push([a,b])
  }
  return cards.filter(allowed)
}

// Repeating an entire scan or reordering rounds cannot split a class of
// equal readings under persistent loss. Reusing individual edges can help.
function* combinations(cards, size, start=0, prefix=[]) {
  if (!size) {
    yield prefix
    return
  }
  for (let i=start; i<=cards.length-size; i++)
    yield* combinations(cards, size-1, i+1, [...prefix,cards[i]])
}

// Use a bounded set of walks for larger boards. Try an open path, then
// bridge its ends and transfer one inner edge to the third card.
function* walks(points) {
  const ids = points.map(p => p.id), n = ids.length
  yield ids
  const x = points.reduce((s,p) => s+p.x,0)/n
  const y = points.reduce((s,p) => s+p.y,0)/n
  const angle = p => Math.atan2(p.y-y,p.x-x)
  const perimeter = [...points].sort((a,b) => angle(a)-angle(b) || a.id-b.id).map(p => p.id)
  yield perimeter
  if (n>12) return
  for (let i=1; i<n; i++) yield [...perimeter.slice(i),...perimeter.slice(0,i)]
}

function* pathPlans(order) {
  const n = order.length, path = [[],[]]
  for (let i=1; i<n; i++) path[(i-1)%2].push(edge(order[i-1],order[i]))
  for (const round of path) round.sort(byId)
  yield path
  const close = edge(order[0], order.at(-1))
  if (n%2 === 0) yield [[...path[1],close].sort(byId),path[0]]
  yield [...path,[close]]
  const cuts = n>12 ? [n%2 ? 2 : 3] : Array.from({length:n-3}, (_,i) => i+2)
  for (const cut of cuts) {
    const omit = edge(order[cut-1],order[cut])
    const open = path.map(r => r.filter(e => byId(e,omit) !== 0))
    yield [...open,[close,omit].sort(byId)]
  }
}

// Preserve healthy identification first. Then minimize the largest
// surviving joint class, followed by the sum over all loss positions.
function score({rounds,audit}) {
  const counts = audit.loss.cases.map(c => BigInt(c.permutations))
  return [BigInt(audit.permutations), counts.reduce((a,b) => a>b ? a : b),
    counts.reduce((a,b) => a+b), rounds.length, rounds.flat().length]
}

function better(a,b) {
  for (let i=0; i<a.length; i++) if (a[i] !== b[i]) return a[i]<b[i]
  return false
}

export function resilientPlan(points, {fixed=[], canRoute=copper}={}) {
  if (typeof canRoute !== 'function') throw new Error('需要有效的走线检查函数')
  const route = (pts,r) => copper(pts,r) && (canRoute === copper || canRoute(pts,r) === true)
  const allowed = r => route(points,r)
  const options = {fixed,canRoute:route}
  const base = fitResilient(points,options)
  const assess = rounds => auditCards(points,rounds,options)
  const initial = base.rounds.every(allowed) ? base.rounds : []
  let best = {...base,rounds:initial,audit:assess(initial)}
  if (best.audit.loss.unique) return best
  let rank = score(best), tested = base.tested
  const seen = new Set()
  function tryPlan(rounds) {
    const key = JSON.stringify(rounds)
    if (seen.has(key)) return
    seen.add(key)
    tested++
    const trial = {rounds,audit:assess(rounds),edit:null}
    const next = score(trial)
    if (better(next,rank)) {
      best = trial
      rank = next
    }
  }
  const small = points.length <= 5
  if (small) {
    const cards = smallCards(points.map(p => p.id),allowed)
    for (let size=1; size<=3; size++) {
      for (const rounds of combinations(cards,size)) tryPlan(rounds)
      if (best.audit.loss.unique) break
    }
  } else {
    for (const order of walks(points)) for (const rounds of pathPlans(order)) {
      if (rounds.every(allowed)) tryPlan(rounds)
      if (best.audit.loss.unique) return {...best,tested}
    }
  }
  if (best.audit.loss.unique) return {...best,tested}
  const left = best.audit.loss.cases.filter(c => c.permutations !== '1')
  const scope = small ? '已核对三轮内全部可布线的线对组合' : '已在三轮内尝试有限的布线方案'
  const reason = !best.rounds.length ? scope + '，未找到可用的自检连线。'
    : scope + '，仍有多种解释。请复核' +
      left.map(c => c.missing === null ? '正常读数' : '第'+c.missing+'针失联').join('、') + '。'
  return {...best,tested,reason}
}
