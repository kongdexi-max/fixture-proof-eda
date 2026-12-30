// Separate editable claims from observations. A recorded plan still replays
// with its exact old assumptions. Reusing a spreadsheet is a new decision.
import {parseMap} from './workflow.mjs'
import {resolveWiring} from './resolve.mjs'
import {remapPairs} from './mirror.mjs'

export function stageMap(source,text,face='top'){
  const rows=parseMap(source,text,face)
  const pending=rows.flatMap(({key,channel,verified},i)=>verified?[{id:i+1,key,channel}]:[])
  return {rows:rows.map(r=>({...r,verified:false})),pending}
}

export function confirmMap({rows,pending},confirmation){
  const expected=pending.map(x=>x.id+'='+x.channel).join(',')
  if((confirmation??'')!==expected)
    throw Error(expected?'表中有旧核准。请逐项独立核对针号、焊盘和通道。确认后加 --confirm-fixed '+expected+
      '，否则把表中对应的 verified 改为 0。':'针表没有标记核准项，请去掉 --confirm-fixed。')
  const byId=new Map(pending.map(item=>[item.id,item]))
  return rows.map((r,i)=>{
    const item=byId.get(i+1)
    if(item&&(item.key!==r.key||item.channel!==r.channel))throw Error('针表已变，请重新读取。')
    return {...r,verified:!!item}
  })
}

// One constructive counterexample, not an estimate of the probability of
// intermittent contact. Keep the wiring the same, never lose the named pin,
// and replay every observed edge (including all negative observations).
function intermittent(rounds,readings,any){
  if(any.status!=='unique')return null
  const {missing,mapping}=any.examples[0]
  if(!missing)return null
  const losses=[]
  let check=null
  for(const [i,pairs] of rounds.entries()){
    const link=pairs.find(p=>p.includes(missing))
    const other=link?link.find(p=>p!==missing):null
    const observed=remapPairs(pairs.filter(p=>!p.includes(other)),mapping)
    if(JSON.stringify(observed)!==JSON.stringify(readings[i].pairs))return null
    losses.push(other)
    if(link&&!check)check={round:i+1,pair:link.slice(),channels:remapPairs([link],mapping)[0]}
  }
  return check&&new Set(losses).size>1?{missing,losses,check}:null
}

// Adding an independent verified assignment only removes possibilities.
// Equality of the exact counts for nested assignments implies equality of
// the solution sets. Search small sets in order of size. For larger ones
// give a sufficient list, with no claim of minimality.
function necessaryChecks(fixed,sensitive,assumed,solve){
  const required=sensitive.map(x=>x.id)
  if(required.length===fixed.length||solve(required).count===assumed)
    return {ids:required,minimum:true}
  const rest=fixed.filter(id=>!required.includes(id))
  if(rest.length>6)return {ids:fixed,minimum:false}
  const choose=(count,from,list)=>{
    if(!count)return solve(list).count===assumed?list:null
    for(let i=from;i<=rest.length-count;i++){
      const result=choose(count-1,i+1,[...list,rest[i]])
      if(result)return result
    }
    return null
  }
  for(let n=1;n<rest.length;n++){
    const ids=choose(n,0,required)
    if(ids)return {ids:ids.sort((a,b)=>a-b),minimum:true}
  }
  return {ids:fixed,minimum:true}
}

function observations(plan,scan,steps){
  const rounds=[...plan.rounds,...steps.map(s=>[s.pair])].slice(0,scan.readings.length)
  if(rounds.length!==scan.readings.length||
     (scan.status==='complete'&&rounds.length!==plan.rounds.length+steps.length))
    throw Error('补测轮次与读数不一致，无法核查前提。')
  return rounds
}

// Read-only counterfactual. A preview can release an existing claim, never
// introduce one or silently change the electrical design behind a scan.
export function previewChecks(plan,report,steps,keep){
  if(!report.any||!Array.isArray(keep)||new Set(keep).size!==keep.length||
      keep.some(id=>!plan.fixed.includes(id)))throw Error('只能复核本方案已核准的通道。')
  const rounds=observations(plan,report.scan,steps)
  return resolveWiring(plan.points,rounds,report.scan.readings,{fixed:keep,allowLoss:true})
}

export function reviewReadings(plan,report,steps=[]){
  const {any,scan}=report
  if(!any)return null
  const {points}=plan
  const rounds=observations(plan,scan,steps)
  const fixed=[...(plan.fixed??[])].sort((a,b)=>a-b)
  const cache=new Map([[fixed.join(),any]])
  const solve=ids=>{
    const key=ids.join()
    if(!cache.has(key))cache.set(key,resolveWiring(points,rounds,scan.readings,{fixed:ids,allowLoss:true}))
    return cache.get(key)
  }
  const assumed=any.count,free=solve([]),unlocked=free.count
  const contact=id=>({id,channel:points[id-1].channel})
  const audit={assumed,unlocked,unlockedLosses:[...free.possibleMissing],sensitive:[],check:[],minimum:true,witness:null,
    interruption:intermittent(rounds,scan.readings,any)}
  if(assumed===unlocked)return audit
  for(const id of fixed){
    const {count,examples}=solve(fixed.filter(x=>x!==id))
    if(count!==assumed)audit.sensitive.push({...contact(id),count})
    audit.witness??=examples.find(e=>e.mapping[id-1]!==id)??null
  }
  audit.witness??=free.examples.find(e=>fixed.some(id=>e.mapping[id-1]!==id))??null
  const result=necessaryChecks(fixed,audit.sensitive,assumed,solve)
  audit.check=result.ids.map(contact)
  audit.minimum=result.minimum
  return audit
}
