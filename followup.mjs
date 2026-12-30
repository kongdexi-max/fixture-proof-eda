// One new independent card at a time. The solver never receives the injected
// fault. Only accepted scans determine the next physical pair and its ID.
import {analyze,digest,evaluateReadings} from './workflow.mjs'
import {makeScan,readScan,parseCSV} from './scan.mjs'
import {remapPairs} from './mirror.mjs'
import {buildCard,verifyCard} from './card.mjs'

const need=(ok,msg)=>{if(!ok)throw Error(msg)}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const json=obj=>JSON.stringify(obj,null,2)+'\n'
const get=(m,k)=>{const t=m.get(k);need(typeof t==='string','缺少 '+k+'。请选解压后的完整目录。');return t}

export function startSeries(plan,text){
  return {plan,text,report:analyze(plan,text),steps:[]}
}

// Compare without appending a new constraint to the solver. Repeating a
// question cannot count as testing a new pair. A changed answer invalidates
// the assumption that the original observations still describe one fixture.
export function compareSweep(series,text){
  const {plan,steps,report:{scan},repeats=[]}=series
  need(!series.blocked,'前后读数不一致。请保留记录，核查后从原计划重新扫描。')
  need(scan.status==='complete','请先读入完整的原计划读数。')
  need(repeats.length<8,'本组已保留 8 份复扫表，请先保存记录。')
  const stamp=parseCSV(text)[1]?.[0]
  const index=steps.findIndex(s=>stamp==='sha256:'+s.id)
  const step=steps[index]
  const target=step?{id:step.id,points:plan.points,rounds:[[step.pair]]}:plan
  const repeat=readScan(target,text)
  need(repeat.status==='complete',repeat.status==='stale'?'方案或补测板号不符。请选本组已经测过的板。':
    '复扫表不完整或无效。'+repeat.issues.join('。'))
  need(repeat.source===scan.source,'读数来源不符，人工填写和软件模拟不能混用。')
  const offset=step?plan.rounds.length+index:0
  const changes=[]
  const diff=(a,b)=>{const keys=new Set(b.map(x=>x.join()));return a.filter(x=>!keys.has(x.join()))}
  for(const [i,{pairs}] of repeat.readings.entries()){
    const previous=scan.readings[offset+i].pairs
    if(!same(previous,pairs))changes.push({round:offset+i+1,added:diff(pairs,previous),removed:diff(previous,pairs)})
  }
  const item={text,afterStep:steps.length,id:target.id,rounds:target.rounds.map((_,i)=>offset+i+1),
    unchanged:!changes.length,identicalText:text===(step?step.files.get('scan.csv'):series.text),changes}
  return {...series,blocked:changes.length>0,repeats:[...repeats,item]}
}

export function sweepSummary({repeats=[],blocked}){
  return {status:blocked?'repeat-conflict':'same-readings',repeats:repeats.map(({text,...row})=>row)}
}

export function simulateTable(plan,{ids,bad}){
  const n=plan.points.length
  need(Array.isArray(ids)&&ids.length===n&&new Set(ids).size===n&&
    ids.every(x=>Number.isInteger(x)&&x>=1&&x<=n)&&
    Number.isInteger(bad)&&bad>=0&&bad<=n,'模拟接法或失联针号无效')
  // Validate the premise before creating a scan. A swapped fixed pin can
  // otherwise produce exactly the readings of a healthy, nominal fixture.
  const changed=(plan.fixed??[]).filter(id=>ids[id-1]!==id)
  need(!changed.length,changed.join('、')+' 号针已核准，交换它可能让错线看起来正常。请改选其他针，或在针表取消相应核准后重新设计。')
  const simulated=plan.rounds.map(r=>remapPairs(r.filter(pair=>!pair.includes(bad)),ids))
  return makeScan(plan,{simulated})
}

function history({plan,steps}){
  return [...plan.rounds,...steps.map(s=>[s.pair])]
}

export async function requestFor(series){
  need(!series.blocked,'前后读数不一致，不能按原结论继续补测。')
  const {plan,report:{scan,next},steps}=series
  const rounds=history(series)
  need(scan.status==='complete'&&next?.pair&&rounds.length<8&&rounds.length===scan.readings.length,
    '当前没有可执行的单线补测。')
  const pair=next.pair
  const id=await digest(JSON.stringify(['fixture-proof-follow/1',plan.id,scan.source,rounds,
    scan.readings.map(r=>r.pairs),pair]))
  const name='FP_'+id.slice(0,8).toUpperCase()+'_X'+(steps.length+1)+'_'+pair.join('_')
  return {id,name,pair,points:plan.points,rounds:[[pair]],source:scan.source,
    index:steps.length+1,root:plan.id}
}

export function stepPaths({name}){
  return ['step.json','pinmap.csv','scan.csv','补测说明.txt',name+'/'+name+'.eprj3',name+'/pcb/'+name+'.epcb2']
}

function instructions(request){
  const {id,root,index,source,pair,name}=request
  return [
    '先验夹具 · 第 '+index+' 次独立补测    '+name,
    '原方案 '+root,'本次补测 '+id,
    source==='simulation'?'本组全为软件模拟，不能混入人工记录。':'本组为人工填表，读数未经独立核实。不能混入模拟表。',
    '取下被测板，切断电源。核实板面、接触、通道、机械定位和连线。不能在被测板上跨接。',
    '独立自检板只接物理针 '+pair.join(' 和 ')+'。其余针保持独立。不可叠加原来的连线。整个过程不调整夹具。',
    '这张板只扫一轮。保留 scan.csv 表头、行序、来源和编号，每对分别填 AB 与 BA，通为 1，断为 0，未测留空。',
    '在原方案的读数结果中点「读回补测目录」，选择含 step.json 的解压目录。换过针表或调过夹具请重新开始。',
    '仅验证文件与通断模型，不代表通过专业版 DRC、制造、定位或实物测试。'
  ].join('\r\n')
}

async function metadata(req,projectText,pcbText){
  const {id,name,index,root,pair,source}=req
  return json({format:'fixture-proof-follow/1',root,id,index,name,pair,source,
    projectHash:await digest(projectText),pcbHash:await digest(pcbText)})
}

// A simulation may reuse an injected wiring only if it predicts every prior
// observation. It is never used for an imported manual scan or for planning.
export async function stepFiles(series,pinMap,fault=null){
  const req=await requestFor(series)
  const {name,points,pair,source}=req
  if(fault){
    need(source==='simulation','人工记录不能接着做模拟。')
    const all={...series.plan,rounds:history(series)}
    const replay=readScan(all,simulateTable(all,fault))
    need(same(replay.readings,series.report.scan.readings),'当前模拟接法与前面的读数不符。')
  }
  const card=buildCard(points,[pair],{name})
  const checked=verifyCard(points,[pair],card)
  need(checked.ok,name+' 补测板回读失败。'+checked.issues.join('，'))
  const {projectText,pcbText}=card
  const table=fault?simulateTable(req,fault):makeScan(req,{simulationTemplate:source==='simulation'})
  const content=[await metadata(req,projectText,pcbText),pinMap,table,instructions(req),projectText,pcbText]
  return new Map(stepPaths(req).map((k,i)=>[k,content[i]]))
}

export async function acceptStep(series,pinMap,files){
  const req=await requestFor(series)
  const {plan,report,steps}=series
  const {name,points,pair,source,id}=req
  const head=JSON.parse(get(files,'step.json'))
  need(head?.id===id&&head.root===plan.id,'补测编号不符。请按当前方案和上一轮读数重新导出。')
  const paths=stepPaths(req)
  const [meta,map,text,guide,projectText,pcbText]=paths.map(k=>get(files,k))
  need(map===pinMap,'补测针表已变，请核准板面、针位与通道。')
  need(guide===instructions(req),'补测说明已变，请用原版目录。')
  const check=verifyCard(points,[pair],{projectText,pcbText,projectName:name+'.eprj3',pcbName:name+'.epcb2'})
  need(check.ok,'补测板与要求的单线不符。'+check.issues.join('，'))
  need(meta===await metadata(req,projectText,pcbText),'补测板或清单的文件版本发生变化。')
  const scan=readScan(req,text)
  need(scan.status==='complete','本次补测未采纳。'+scan.issues.join('，'))
  need(scan.source===source,'前后读数来源不同。人工记录不能与软件模拟合并。')
  const observed=scan.readings[0].pairs
  const outcome=report.next.outcomes.find(x=>same(observed,x.pair.length?[x.pair]:[]))
  need(outcome,'补测与此前记录矛盾。先核对夹具是否变动、板号和双向读数，再重新扫描。')
  const rounds=[...history(series),[pair]]
  const combined={...scan,readings:[...report.scan.readings,...scan.readings]}
  const result=evaluateReadings({...plan,rounds},combined)
  need(result.any.count===String(outcome.count)&&outcome.count<Number(report.any.count),
    '复算与预测不一致，已停止推断。')
  const step={id,pair,observed,before:report.any.count,after:result.any.count,
    files:new Map(paths.map(k=>[k,get(files,k)]))}
  return {...series,report:result,steps:[...steps,step]}
}

const prefix=i=>'step-'+(i+1)+'/'
export function recordFiles(series,pinMap){
  const {plan,text,report,steps}=series
  need(report.any,'请先导入有效读数。')
  const log=steps.map(({id,pair,observed,before,after})=>({id,pair,observed,before,after}))
  const detail=series.repeats?.length?
    {format:'fixture-proof-record/3',id:plan.id,...sweepSummary(series),originalReport:report,steps:log}:
    {format:'fixture-proof-record/2',id:plan.id,...report,steps:log}
  const files=new Map([['analysis.json',json(detail)],['readings.csv',text],['pinmap.csv',pinMap]])
  steps.forEach((s,i)=>{for(const [k,v] of s.files)files.set(prefix(i)+k,v)})
  series.repeats?.forEach((s,i)=>files.set('repeat-'+(i+1)+'.csv',s.text))
  return files
}

// Read only paths derived from our recomputed requests. The saved verdict
// and proposed actions are comparisons, never solver inputs.
export async function replayRecord(plan,pinMap,read){
  const saved=await read('analysis.json')
  const meta=JSON.parse(saved)
  const extra=meta?.format==='fixture-proof-record/3'
  need((extra||meta?.format==='fixture-proof-record/2')&&meta.id===plan.id&&Array.isArray(meta.steps)&&
    meta.steps.length+plan.rounds.length<=8,'记录版本、原方案或轮数不符。')
  const repeats=extra?meta.repeats:[]
  need(!extra||(Array.isArray(repeats)&&repeats.length>0&&repeats.length<=8),'复扫表数量不符。')
  need(await read('pinmap.csv')===pinMap,'复算记录和当前针表不一致。')
  let series=startSeries(plan,await read('readings.csv'))
  let cursor=0
  for(let i=0;i<=meta.steps.length;i++){
    while(cursor<repeats.length&&repeats[cursor]?.afterStep===i){
      const text=await read('repeat-'+(++cursor)+'.csv')
      need(typeof text==='string','记录缺少第 '+cursor+' 份复扫表。')
      series=compareSweep(series,text)
    }
    if(i===meta.steps.length)break
    const request=await requestFor(series)
    const files=new Map()
    for(const k of stepPaths(request))files.set(k,await read(prefix(i)+k))
    series=await acceptStep(series,pinMap,files)
  }
  need(cursor===repeats.length&&recordFiles(series,pinMap).get('analysis.json')===saved,'复算结果与保存的记录不一致。')
  return series
}
