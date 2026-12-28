// Run with Node 22.14+ in a fresh checkout. No packages or network needed.
import {summarizeMirror} from './mirror.mjs'
import {planCards,diagnoseCards,fitBudget,fitResilient} from './planner.mjs'
import {header40} from './mirror.mjs'
import {buildCard,canRoute,verifyCard} from './card.mjs'

const points=[[7.62,-6.985],[22.86,-6.985],[7.62,-15.875],[22.86,-15.875]]
  .map(([x,y],i)=>({id:i+1,x,y}))
const options={fixed:[1,2],canRoute}
const blind=diagnoseCards(points,[[[3,4]]],[{fullScan:true,pairs:[[3,4]]}],options)
const {rounds}=planCards(points,options)
const test=read=>diagnoseCards(points,rounds,[{fullScan:true,pairs:read}],options)
const wrong=test([[1,4]]), conflict=test([[2,4]])
if (blind.candidates.length!==2 || wrong.status!=='unique' ||
    wrong.candidates[0].join()!=='3,4' || conflict.status!=='contradiction')
  throw new Error('四点复算未通过')
console.log('四点 · 已独立核准上排 1、2，只考虑正常或一对互换')
console.log('接 3–4，读到 3–4，仍有 '+blind.candidates.length+' 种解释。建议改接 '+blind.next.pair.join('–')+'。')
console.log('接 '+rounds[0][0].join('–')+'，若读到 1–4，复查 '+wrong.candidates[0].join('、')+'。若读到 2–4，记录矛盾。\n')
console.log(summarizeMirror())
const card=buildCard(points,rounds[0],{name:'Check_A'})
const broken={...card,pcbText:card.pcbText.replace('"endY":-625','"endY":-425')}
const before=verifyCard(points,rounds[0],card), after=verifyCard(points,rounds[0],broken)
if (!before.ok || after.ok || !after.issues[0].includes('断线')) throw new Error('断线对照未复现')
console.log('\n四针 PCB · 保留网名，把线端缩回 200 mil。独立回读拒绝该文件。')
console.log(after.issues[0])

const small=fitBudget(header40()), full=fitResilient(header40())
console.log('\n少做一块自检板行吗？按原来的两轮试删一条线，共比较 '+small.tested+' 个方案。')
console.log('第一轮去掉 '+small.edit.omit.join('–')+' 后，接触正常时针序唯一。一处持续失联时最坏还剩 '+small.edit.worst+' 种解释。')
console.log('在此基础上加第三轮 '+full.rounds[2].map(p=>p.join('–')).join('、')+
  '，无失联或单点失联的 '+full.audit.loss.cases.length+' 种情形'+(full.audit.loss.unique?'均可辨认。':'仍有多解。'))
