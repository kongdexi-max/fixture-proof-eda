// A fully synthetic header, independent of any third-party project.
// Only the numbering convention matters. The mirrors are checked on every pair.
import {auditCards, planCards} from './planner.mjs'
import {buildCard, canRoute, verifyCard} from './card.mjs'

export function header40() {
  return Array.from({length:40}, (_,i) => ({
    id:i+1, x:Math.min(i,39-i)*2.54, y:i<20?0:-15.24
  }))
}

export function remapPairs(pairs, ids) {
  return pairs.map(pair=>pair.map(i=>ids[i-1]).sort((a,b)=>a-b))
    .sort(([a,b],[c,d])=>a-c || b-d)
}

export function compareMirror() {
  const points=header40(), mirror=points.map(p=>41-p.id)
  const {rounds,audit}=planCards(points,{canRoute})
  const two=rounds.slice(0,2), straight=[[1,40],[2,39]]
  const read=pairs=>remapPairs(pairs,mirror)
  const observed=rounds.map(read)
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const correct=rounds.every((r,i)=>{
    const card=buildCard(points,r,{name:'Check_'+String.fromCharCode(65+i)})
    const result=verifyCard(points,r,card)
    return result.ok && same(result.pairs,r)
  })
  return {points,rounds,mirror,observed,straight,straightRead:read(straight),
    two:auditCards(points,two,{loss:false}), audit,
    passes:rounds.map((pairs,i)=>same(pairs,observed[i])),
    sameOnStraight:same(straight,read(straight)),checked:correct}
}

export function summarizeMirror() {
  const {rounds,observed,two,audit,passes,sameOnStraight,checked}=compareMirror()
  const describe=pairs=>pairs.map(p=>p.join('–')).join('、')
  if (!checked || passes.join()!=='true,true,false' || !sameOnStraight ||
      two.total!==780 || two.detected!==780 || two.permutations!=='2' ||
      audit.permutations!=='1') throw new Error('对照未复现，请检查接线、轮次与回读')
  return [
    '双排 40 针 · 理想通断计算，未接实物',
    '前两轮检出 '+two.detected+' / '+two.total+' 种单对互换。与正常读数相同的针序还有 '+(Number(two.permutations)-1)+' 种。',
    '整排互换，前两轮读数不变。第三轮竖着接 1–40、2–39，仍然漏检。',
    '改接 '+describe(rounds[2])+' 后，整排互换读到 '+describe(observed[2])+'。',
    '核对三轮独立 PCB 成功。与正常读数相符的针序数为 '+audit.permutations+'（含正常）。'
  ].join('\n')
}
