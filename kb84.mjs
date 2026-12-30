// Five public pad records, two independent self-test boards and simulated
// readings. No keyboard PCB, hardware connection or live EDA session here.
import archive from './kb84-evidence.json' with {type:'json'}
import {digest,verifyExport,dirName} from './workflow.mjs'
import {compareSweep,startSeries,recordFiles} from './followup.mjs'
import {makeScan} from './scan.mjs'
import {remapPairs} from './mirror.mjs'

const id='07974965914eb1358df12500a7eb7541e94500b6cfbdd3ca36badd9a915240d4'
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const need=ok=>{if(!ok)throw Error('五针例题与留存的方案、读数或客户端回执不符，已停止演练。')}

export async function openFive(raw=archive){
  const {checks,credit,origin,change,license}=raw
  const cards=new Map(Object.entries(raw.cards))
  const {binding,points,manifest}=JSON.parse(cards.get('plan.json'))
  need(points.length===5&&checks.length===2&&cards.size===9)
  // Rebuild only the five selected points. Keep their original identifiers
  // and plan digest. Never pass this excerpt off as a readable project.
  const pads=points.map(({key,ref,pin,line,net,side,sourceX:x,sourceY:y})=>({key,ref,pin,line,net,side,x,y}))
  const source={id:await digest(JSON.stringify(binding)),binding,board:{pads}}
  const result=await verifyExport(source,cards)
  const plan=result.plan
  need(plan.id===id&&result.template==='blank'&&plan.rounds.length===2)
  for(const [i,row] of checks.entries()){
    need(row.name===dirName(i,id)&&row.planId===id&&row.ok&&row.native.ok&&
      row.pcbHash===manifest[i].pcbHash&&row.native.sha256===row.pcbHash&&row.projectHash===manifest[i].projectHash&&
      row.drc.state==='passed'&&row.drc.totalCount===0&&row.drc.failedItems===0&&
      row.drc.violations.length===0&&row.padCount===points.length&&row.inventoryCount===points.length&&
      row.lineCount===plan.rounds[i].length&&same(row.pairs,plan.rounds[i])&&
      row.pads.length===points.length&&points.every(p=>row.pads.some(r=>r.ref==='TP'+p.id&&
        Math.hypot(p.x-r.x,p.y-r.y)<0.001)))
  }
  // Explicitly contradict one old approval. This negative control is
  // confined to this lesson. Normal simulation refuses to swap fixed pins.
  const readings=missing=>makeScan(plan,{simulated:plan.rounds.map(r=>
    remapPairs(r.filter(ab=>!ab.includes(missing)),[2,1,3,4,5]))})
  need(raw.first===readings(3)&&raw.again===readings(0))
  const first=startSeries(plan,raw.first),again=startSeries(plan,raw.again)
  const conflict=compareSweep(first,raw.again)
  need(conflict.blocked)
  return {plan,first,again,conflict,cards,checks,source,credit,origin,change,license}
}

export function fiveFiles(k){
  const files=new Map()
  for(const [name,text] of k.cards)files.set('cards/'+name,text)
  for(const [name,text] of recordFiles(k.conflict,k.cards.get('pinmap.csv')))files.set('record/'+name,text)
  for(const row of k.checks)files.set('checks/'+row.name+'.json',JSON.stringify(row,null,2)+'\n')
  files.set('first.csv',k.first.text)
  files.set('again.csv',k.again.text)
  files.set('CERN-OHL-P-2.0.txt',k.license)
  files.set('说明.txt',[
    '先验夹具 · 旧针表还可信吗？','',
    '本题只演示软件判读。不要在键盘原板上跨接这些焊盘。请在电脑上打开自检板工程。',
    '1. 把 cards 中的 A、B 两个 .eprj3 分别放在各自 pcb 文件夹旁打开，检查 1–2、3–4 和 2–3、4–5。',
    '2. 对照 first.csv 与 again.csv，找出后来恢复导通的两对通道。通道号与物理针号是两回事。',
    '3. 想重新计算，可打开候选版 index.html#kb84，逐个撤掉 1、5 号核准。也可在源码目录运行 node --test kb84.test.mjs。',
    '4. record 留存首次读数和复扫冲突。checks 保存两张独立新板的客户端检查回执，截图在完整候选包内。原板未做 DRC。','',
    '旧针表故意将 1 号标成已核准。它不能作为工程接线依据。每组分析假设仅有线序变化及至多一针持续失联。',
    '模拟条件为 1、2 号接反，首次 3 号失联，复扫时恢复。两组不能拼成一次连续测量。','',
    k.credit,k.origin,k.change,'硬件资料见 CERN-OHL-P-2.0.txt。自检板和演练由先验夹具生成，非 KB84 原作者测试。'
  ].join('\n')+'\n')
  return files
}
