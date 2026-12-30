// SPDX-License-Identifier: MIT
// A checked selection may contain far more copper pads than one test fixture.
import {eligible,pickRows} from './workflow.mjs'

const natural=new Intl.Collator('zh-CN',{numeric:true}).compare
const byNumber=(a,b)=>natural(a.ref,b.ref)||natural(a.pin,b.pin)||a.line-b.line
export const otherSide=face=>face==='top'?'bottom':'top'
const label=pad=>(pad.ref+'.'+pad.pin).toLowerCase()

// Use the complete set of locations. The first two wiring examples can
// both describe the same missing pin even when others remain possible.
export function lossLabel(possibleMissing){
  if(!possibleMissing.length)return '没有相容的接法'
  const pins=possibleMissing.filter(id=>id!==null)
  if(!pins.length)return '未见失联'
  const open=pins.length>2?pins.join('、')+' 号针中有一针失联':pins.join(' 号或 ')+' 号针失联'
  return possibleMissing.includes(null)?'可能没有失联，也可能是 '+open:open
}

export function channelChanges(points,mapping){
  return mapping.map((m,j)=>m===j+1?'':'针 '+(j+1)+' → 通道 '+points[m-1].channel)
    .filter(Boolean).join('，')||'针序与标称相同。'
}

export function contactSet(source,pads){
  if(!pads.length)throw Error('选区为空。请重新选择器件或测试焊盘。')
  const count=face=>pads.filter(x=>eligible(x,face)).length
  const top=count('top'),bottom=count('bottom')
  const face=bottom>top?'bottom':'top'
  const direct=pads.length<=64&&Math.max(top,bottom)===pads.length
  return {face,rows:direct?pickRows(source,pads):[],
    pool:new Set(pads.map(p=>p.key)),onlyPool:!direct}
}

// Keep previous work on the other side, never carry its analysis or its
// assumptions into a first visit to the reverse face. No circular snapshots.
export function switchFace(current,face){
  if(face===current.face)return current
  if(face!==otherSide(current.face))throw Error('未知接触面')
  const {other,...previous}=current
  const {source,pcbText,link,which,search,sort,pool,onlyPool,goal}=current
  const keys=new Set(source.board.pads.filter(p=>eligible(p,face)).map(p=>p.key))
  const rows=current.rows.filter(r=>keys.has(r.key)).map(r=>({...r,verified:false}))
  if(previous.rejection?.pending)previous.rejection={message:'核验时切换了板面，请重新回读。'}
  previous.trace=null;previous.inspect=null
  return {...(other?.face===face?other:{rows,goal,round:0}),source,face,pcbText,link,which,layers:current.layers,referenceError:current.referenceError,
    search,sort,pool,onlyPool,other:previous,trace:null}
}

export function visiblePads({source,pool,onlyPool}){
  const pads=source.board.pads
  return onlyPool&&pool?pads.filter(p=>pool.has(p.key)):pads
}

// A single query may be a net, reference or partial name. Pasted lists are
// exact and ordered. A duplicate physical label must be resolved by source line.
export function findContacts(p){
  const q=p.search.trim().toLowerCase(),pads=visiblePads(p)
  const tokens=q.split(/[\s,;，；、]+/).filter(Boolean)
  const batch=/[,;，；、]/.test(q)||tokens.length>1&&tokens.some(t=>t.includes('.'))
  const other=otherSide(p.face)
  const here=pad=>eligible(pad,p.face)
  const across=pad=>!here(pad)&&eligible(pad,other)
  const matches=[],issues=[]
  let reverse=0
  if(batch){
    const index=new Map(),refs=new Map()
    for(const pad of pads){
      const k=label(pad)
      if(!index.has(k))index.set(k,[])
      index.get(k).push(pad)
      const ref=pad.ref.toLowerCase(),sample=refs.get(ref)
      if(!sample||here(pad)&&(!here(sample)||byNumber(pad,sample)<0))refs.set(ref,pad)
    }
    const seen=new Set()
    for(const name of tokens){
      if(seen.has(name)){issues.push(name+' 重复');continue}
      seen.add(name)
      const candidates=index.get(name)||[]
      const chosen=candidates.filter(here)
      const n=candidates.filter(across).length
      reverse+=n
      if(!chosen.length){
        const example=!candidates.length&&refs.get(name)
        if(example&&here(example))issues.push(example.ref+' 缺脚号，请核对后填写，如 '+example.ref+'.'+example.pin)
        else issues.push(name+(n||example&&across(example)?' 在另一面':' 未找到'))
      }
      if(chosen.length>1)issues.push(name+' 有多个位置，请按来源行选取')
      matches.push(...chosen)
    }
    if(!tokens.length)issues.push('请填写位号和脚号')
  }else{
    const exact=q&&pads.some(x=>label(x)===q)
    for(const pad of pads){
      if(exact?label(pad)!==q:!(label(pad)+' '+(pad.net||'').toLowerCase()).includes(q))continue
      if(here(pad))matches.push(pad)
      else if(across(pad))reverse++
    }
    if(exact&&matches.length>1)issues.push(q+' 有多个位置，请按来源行选取')
    if(p.sort==='number')matches.sort(byNumber)
  }
  return {matches,reverse,batch,issues}
}

// Match the existing ⇅ controls: the instrument channel stays in its slot.
// A new assignment cannot inherit an earlier independent verification.
export function byPin(p){
  const index=new Map(p.source.board.pads.map(x=>[x.key,x]))
  const sorted=p.rows.map(r=>index.get(r.key)).sort(byNumber)
  return p.rows.map((row,i)=>row.key===sorted[i].key?{...row}:
    {...row,key:sorted[i].key,verified:false})
}

export function emptyDesign(plan){
  if(plan.fixed.length>=plan.points.length-1)
    return '按已核准的一一对应关系，剩余针序已经确定。没有生成自检板。'
  if(plan.points.length===2)
    return '只有两针时，把它们互换仍然导通。请再选一个独立触点。'
  return '这个接法没有可用连线。请核对针距、核准条件或尝试其他设计目标。'
}


// A convenience for an imported row of identical components. Do not suggest
// dropping verified points or changing an existing channel assignment.
export function commonPins(p){
  if(!p.spacing?.length||p.rows.some(r=>r.verified))return []
  const index=new Map(p.source.board.pads.map(x=>[x.key,x]))
  const refs=new Map()
  for(const row of p.rows){
    const pad=index.get(row.key)
    if(!pad||pad.ref==='@PAD')return []
    if(!refs.has(pad.ref))refs.set(pad.ref,new Map())
    const group=refs.get(pad.ref)
    if(group.has(pad.pin))return []
    group.set(pad.pin,row)
  }
  if(refs.size<2)return []
  const first=refs.values().next().value
  if(first.size<2||first.size>8)return []
  if([...refs.values()].some(g=>g.size!==first.size||[...first.keys()].some(k=>!g.has(k))))return []
  return [...first.keys()].sort(natural).flatMap(pin=>{
    const kept=p.rows.filter(r=>index.get(r.key).pin===pin)
    if(p.spacing.some(x=>x.ids.every(id=>kept.includes(p.rows[id-1]))))return []
    return [{pin,kept}]
  })
}
