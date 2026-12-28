// Offline replay of one preselected public example. Never accepts an operator's
// project, work order, credentials or reply. The film uses this same exchange.
import {openSource,exampleFile,pickRows,design,digest} from './workflow.mjs'
import {prepareOrder} from './workorder.mjs'
import {checkPreference} from './preference.mjs'
import {resolveWiring} from './resolve.mjs'

export function publicCase(rows){
  const found=rows.filter(r=>r.id==='W01' && r.model==='mimo-v2.6-flash')
  if(found.length!==1)throw Error('需要唯一一份 W01 公开答复。')
  return found[0]
}

function ensure(ok){
  if(!ok)throw Error('工单与已录制的示例不一致，已停止回放。')
}

async function recreate(source,rows,choice){
  const {points,rounds,fixed,audit}=await design(source,rows,{goal:choice.goal})
  ensure(rounds.length===choice.rounds && rounds.flat().length===choice.links && choice.eligible)
  const scenarios=audit.loss.cases.map(({missing,permutations})=>{
    // Simulate a known fault with straight wiring, then solve with the
    // wiring AND the contact state unknown, except for the two fixed pins.
    const readings=rounds.map(pairs=>pairs.filter(pair=>!pair.includes(missing)))
    const scans=readings.map(pairs=>({pairs,fullScan:true}))
    const {count,possibleMissing}=resolveWiring(points,rounds,scans,{fixed,allowLoss:true})
    ensure(count===permutations && possibleMissing.includes(missing))
    return {missing,readings,count,possibleMissing}
  })
  ensure(scenarios.filter(s=>s.missing!==null && s.count==='1').length===choice.lossSolved)
  return {rounds,scenarios,lossSolved:choice.lossSolved}
}

export async function replayExample(record){
  // Pin the entire published JSON row, including the original answer and
  // benchmark labels. A later measurement belongs to a different example.
  ensure(await digest(JSON.stringify(record))==='8b945e01a02c30525b929a291defb18d8b948c61540d3fb26e486c8bff0c3dd2')
  const source=await openSource(exampleFile('four'))
  const rows=pickRows(source,source.board.pads,[1,2])
  const order=await prepareOrder(source,rows,{text:'每换一次板都得重新定位，少换板更重要。'})
  ensure(record.http===200 && record.finish==='stop' && record.ticket===JSON.parse(record.raw).ticket)
  ensure(order.prompt.replaceAll(order.ticket,record.ticket)===record.prompt &&
    await digest(record.prompt)===record.promptSha256)
  // Scope the replay to this throwaway four-pin order, as in workorder-replay.
  // No ticket or order escapes this function. Live review stays unchanged.
  const reply=record.raw.replace('"'+record.ticket+'"','"'+order.ticket+'"')
  const corrected=checkPreference(order,reply,1)
  const original=checkPreference(order,reply,corrected.proposed)
  ensure(corrected.status==='corrected' && original.status==='agreed' &&
    corrected.approved.number===record.expected.choice && original.approved.number===record.choice)
  const requested=await recreate(source,rows,corrected.approved)
  const proposed=await recreate(source,rows,original.approved)
  return {requested,proposed}
}
