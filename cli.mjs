#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises'
import {resolve,dirname,join} from 'node:path'
import {readBoard} from './eda.mjs'
import {openProject,read,outside} from './project-reader.mjs'
import {makeScan} from './scan.mjs'
import {replayRecord,startSeries,compareSweep,sweepSummary} from './followup.mjs'
import {stageMap,confirmMap,reviewReadings} from './evidence.mjs'
import {remapPairs} from './mirror.mjs'
import {openSource,exampleFile,pinCSV,pickRows,design,exportPlan,verifyExport,dirName,analyze,eligible,digest} from './workflow.mjs'
import {checkFormat} from './native.mjs'
import {inspectEditor,locatePad,verifyEditorCard,readEditorSelection} from './editor.mjs'
import {acceptDesktopCopy} from './desktop.mjs'

const usage=`先验夹具   ·   Node.js 22.14+
  node demo.mjs
  node cli.mjs sample four  --out out/four
  node cli.mjs sample forty --out out/forty --goal resilient
  node cli.mjs inspect <工程.eprj3> [--pcb 板名.epcb2]
  node cli.mjs template <工程.eprj3> --lines 21,25,29,33 --out map.csv [--face bottom]
  node cli.mjs plan <工程.eprj3> --map map.csv --out new-dir [--goal auto|one|reference|economy|resilient] [--confirm-fixed 1=CH01,2=CH02]
  node cli.mjs verify <工程.eprj3> --dir new-dir [--native] [--cli 官方路径]
  node cli.mjs scan <工程.eprj3> --dir new-dir --read 实际填写的表.csv [--repeat 复扫.csv]
  node cli.mjs scan <工程.eprj3> --dir new-dir --record 解压的复算记录目录 [--repeat 复扫.csv]
  node cli.mjs format <PCB.epcb2> [--cli 官方路径]
  node cli.mjs doctor
  node cli.mjs desktop <原工程.eprj3> --dir 自检板目录 --out 新验收目录 [--image]
  node cli.mjs selection <工程.eprj3> --session 会话号 --out selection.json
  node link.mjs --current [--open]
  node link.mjs <工程.eprj3> [--pcb 板名.epcb2] [--session 会话号]
  node cli.mjs locate <工程.eprj3> --session 会话号 --line 焊盘行号 [--select]
  node cli.mjs live <原工程.eprj3> --dir new-dir --session 会话号 --round 1

以上输入均按 UTF-8。template 的行号取自 inspect，不是丝印针号。多 PCB 用 --pcb 指定文件名。
背面接触请在 template 和 plan 都指定 --face bottom。只读原工程，不覆盖已有输出。
针表有核准标记时，plan 要求另行确认准确对应关系。scan 返回 0 只表示在原假设下有唯一解释。
--native 做官方文件格式检查。live 另需在桌面打开指定自检板。--select 会移动画布并更改选区。
desktop 在 Windows 专业版中逐轮打开新副本，回读后跑 DRC。--image 另存编辑器画布。`
const print=data=>console.log(JSON.stringify(data,null,2))
const need=(ok,msg)=>{if(!ok)throw Error(msg)}
async function newPath(name,protectedPath,otherDir) {
  need(typeof name==='string'&&name.trim(),'须指定 --out 并使用新路径')
  const path=resolve(name)
  if(protectedPath){
    const base=await realpath(dirname(protectedPath))
    let ancestor=dirname(path)
    for(;;){
      try{ancestor=await realpath(ancestor);break}
      catch(e){if(e.code!=='ENOENT'||ancestor===dirname(ancestor))throw e;ancestor=dirname(ancestor)}
    }
    need(outside(base,path)&&outside(base,ancestor),'输出请放在原工程目录以外')
    if(otherDir){
      const cards=await realpath(otherDir)
      need(outside(cards,path)&&outside(cards,ancestor),'验收输出须使用自检板目录之外的新路径')
    }
  }
  await mkdir(dirname(path),{recursive:true})
  return path
}
async function writeFolder(target,files) {
  await mkdir(target)
  for(const [key,content]of files) {
    const path=resolve(target,key)
    need(!outside(target,path),'输出文件名无效')
    await mkdir(dirname(path),{recursive:true})
    await writeFile(path,content,{encoding:'utf8',flag:'wx'})
  }
}
async function readFolder(source,dir,checkExtras=true){
  need(dir,'缺少 --dir')
  const files=new Map()
  for(const k of ['plan.json','pinmap.csv','expected.csv'])files.set(k,await read(join(dir,k),3e6))
  if(checkExtras)for(const k of ['scan.csv','README.txt'])files.set(k,await read(join(dir,k),12e6))
  const {id,rounds}=JSON.parse(files.get('plan.json'))
  need(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)&&Array.isArray(rounds)&&rounds.length<=8,'方案格式不符')
  for(const [i] of rounds.entries()){
    const name=dirName(i,id)
    for(const k of [name+'/'+name+'.eprj3',name+'/pcb/'+name+'.epcb2'])files.set(k,await read(join(dir,k),2e6))
  }
  return {...await verifyExport(source,files,{checkExtras}),files}
}
function describe(plan){
  const {audit,rounds,points,fixed,face,id,edit}=plan
  return {id,face,fixed,contacts:points.length,rounds,edit,reason:plan.reason,scheduled:rounds.length>0,
    swaps:{total:audit.total,detected:audit.detected,localized:audit.localized,missed:audit.missed},
    compatibleWithNormal:audit.permutations,hiddenWiring:audit.witness,
    uniqueWithOneDropout:audit.loss.unique,scope:'理想全扫，单对互换统计与任意针序解数分列。未实测。'}
}
async function example(which,v){
  const f=exampleFile(which), source=await openSource(f)
  const rows=pickRows(source,source.board.pads,which==='four'?[1,2]:[])
  const goal=v.goal??(which==='forty'?'resilient':'auto')
  const plan=await design(source,rows,{goal})
  const bundle=await exportPlan(source,rows,plan),dir=await newPath(v.out)
  await mkdir(dir)
  await writeFolder(join(dir,'source'),[[''+f.projectName,f.projectText],['pcb/'+f.pcbName,f.pcbText]])
  const changed=which==='four'?[1,2,4,3]:plan.points.map(p=>41-p.id)
  const sample=plan.rounds.map(pairs=>remapPairs(pairs,changed))
  bundle.set('simulated.csv',makeScan(plan,{simulated:sample}))
  await writeFolder(join(dir,'cards'),bundle)
  const disk=await openProject(join(dir,'source',f.projectName))
  const verified=await readFolder(disk,join(dir,'cards'))
  const replay=analyze(verified.plan,await read(join(dir,'cards','simulated.csv')))
  print({...describe(plan),input:'source/'+f.projectName,readback:verified.reports,
    example:{source:replay.scan.source,healthy:replay.healthy,withLoss:replay.any}})
}
async function desktop(source,plan,reports,files,v){
  need(process.platform==='win32','桌面验收目前需要 Windows 版嘉立创 EDA 专业版')
  need(!v.session&&!v.cli&&!v.select,'desktop 只使用当前安装的专业版和自己新开的隐藏会话')
  const into=await newPath(v.out,source.path,v.dir)
  need(outside(await realpath(v.dir),await realpath(dirname(into))),'验收目录不得写入原自检板目录')
  for(const {name} of reports)need(!files.get(name+'/'+name+'.eprj3').endsWith('\n'),
    '旧版工程索引会在专业版打开时被改写。请用当前版本重新生成自检板')
  await mkdir(into)
  const summary=[]
  for(const [index,{name}] of reports.entries()){
    const folder=join(into,name)
    const projectText=files.get(name+'/'+name+'.eprj3')
    const pcbText=files.get(name+'/pcb/'+name+'.epcb2')
    await writeFolder(folder,[[name+'.eprj3',projectText],['pcb/'+name+'.epcb2',pcbText]])
    const target=await openProject(join(folder,name+'.eprj3'))
    const projectHash=await digest(projectText),pcbHash=await digest(pcbText)
    const unchanged=async()=>need(await digest(await readFile(target.path))===projectHash&&
      await digest(await readFile(target.pcbPath))===pcbHash,name+' 副本被改写，不能沿用先前的验收结论')
    await unchanged()
    const native=await checkFormat(target.pcbPath,{uuid:target.board.uuid,hash:pcbHash})
    need(native.ok,name+' 官方格式检查未通过')
    const {picture,...result}=await acceptDesktopCopy({projectPath:target.path,board:target.board,
      pairs:plan.rounds[index],image:v.image===true})
    await unchanged()
    const log={...result,native,planId:plan.id,projectHash,pcbHash}
    if(picture){
      await writeFile(join(into,name+'.png'),picture,{flag:'wx'})
      log.picture={file:name+'.png',sha256:await digest(picture)}
    }
    await writeFile(join(into,name+'.json'),JSON.stringify(log,null,2)+'\n',{flag:'wx'})
    const {ok,version,padCount,inventoryCount,lineCount,drc}=result
    summary.push({name,ok,version,padCount,inventoryCount,lineCount,drc:drc.state,
      violations:drc.totalCount,failedItems:drc.failedItems})
  }
  // Recheck the original input set after the editor's two-way sync has stopped.
  const current=await openProject(source.path,source.binding.pcbName)
  need(current.id===source.id,'验收期间原板文件被改动')
  const again=await readFolder(current,v.dir)
  need(again.plan.id===plan.id&&[...files].every(([k,data])=>again.files.get(k)===data),
    '验收期间自检板或复测表被改动')
  const ok=summary.every(item=>item.ok)
  const receipt={ok,planId:plan.id,originalsUnchanged:true,rounds:summary}
  await writeFile(join(into,'desktop.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
  print(receipt)
  if(!ok)process.exitCode=2
}

async function run() {
  const options=Object.fromEntries(['pcb','lines','line','face','dir','out','goal','map','read','record','repeat','confirm-fixed','session','round','cli']
    .map(k=>[k,{type:'string'}]))
  for(const k of ['native','select','help','image'])options[k]={type:'boolean'}
  const {values:v,positionals:[cmd,path,...more]}=parseArgs({allowPositionals:true,options})
  if(!cmd||v.help){console.log(usage);return}
  need(!more.length,'参数过多，请核对路径引号')
  need(v.record===undefined||cmd==='scan','--record 仅供 scan 复算读数。')
  need(v.repeat===undefined||cmd==='scan'&&v.repeat,'--repeat 仅供 scan 对照复扫表。')
  need(v['confirm-fixed']===undefined||cmd==='plan'&&v['confirm-fixed'],'--confirm-fixed 仅供 plan 确认针号和通道。')
  if(cmd==='doctor'){
    const data=await inspectEditor()
    print(data)
    if(!data.ok)process.exitCode=2
    return
  }
  if(cmd==='format'){
    const data=await checkFormat(path,{cli:v.cli});print(data);if(!data.ok)process.exitCode=2
    return
  }
  if(cmd==='sample')return example(path,v)
  const source=await openProject(path,v.pcb),{board}=source
  const face=v.face??'top'
  need(face==='top'||face==='bottom','接触面须为 top 或 bottom')
  if(cmd==='inspect')return print({binding:source.binding,warnings:board.warnings,
    pads:board.pads.map(({ref,pin,line,net,x,y,side})=>({ref,pin,line,net,x,y,side}))})
  if(cmd==='selection'){
    need(v.out&&/\.json$/i.test(v.out)&&v.session&&!v.select,'请提供会话号和新的 .json 路径。selection 仅读取当前器件选区。')
    const {selection,pads}=await readEditorSelection({session:v.session,projectPath:source.path,board})
    const current=await openProject(source.path,source.binding.pcbName)
    need(current.id===source.id,'读取期间工程文件已变化，请保存后重新导出')
    await writeFile(await newPath(v.out,source.path),JSON.stringify(selection,null,2)+'\n',{flag:'wx'})
    const components=new Set(pads.filter(p=>p.ref!=='@PAD').map(p=>p.ref)).size
    return print({ok:true,contacts:pads.length,components,standalone:pads.filter(p=>p.ref==='@PAD').length,
      next:'在同版原工程中读入 EDA 选区。规划取同一接触面 2 至 64 个点，实际针序请逐一核对。'})
  }
  if(cmd==='locate') {
    const pad=board.pads.find(p=>p.line===Number(v.line))
    need(pad&&v.session,'请提供活动会话与焊盘行号')
    return print(await locatePad({session:v.session,projectPath:source.path,board,pad,select:v.select===true}))
  }
  if(cmd==='template'){
    need(v.lines&&/^\d+(,\d+)+$/.test(v.lines),'请按针号顺序提供逗号分隔的焊盘行号')
    const pads=v.lines.split(',').map(n=>board.pads.find(p=>p.line===Number(n)))
    need(pads.every(p=>p&&eligible(p,face)),'请核对焊盘行号和接触面')
    const text=pinCSV(source,pickRows(source,pads),face)
    await writeFile(await newPath(v.out,source.path),text,{flag:'wx'})
    return print({contacts:pads.length,verified:0,next:'核对方向和通道后再设计。verified 仅用于独立核准的对应。'})
  }
  if(cmd==='plan'){
    const rows=confirmMap(stageMap(source,await read(v.map,1e6),face),v['confirm-fixed'])
    const plan=await design(source,rows,{face,goal:v.goal})
    if(!plan.rounds.length){print(describe(plan));process.exitCode=2;return}
    const files=await exportPlan(source,rows,plan),dir=await newPath(v.out,source.path)
    await writeFolder(dir,files)
    const verified=await readFolder(await openProject(path,v.pcb),dir)
    return print({...describe(plan),readback:verified.reports})
  }
  need(['verify','live','scan','desktop'].includes(cmd),'没有这个命令，请运行 node cli.mjs --help')
  const {plan,reports,files,template}=await readFolder(source,v.dir,cmd==='verify'||cmd==='desktop')
  if(cmd==='desktop')return desktop(source,plan,reports,files,v)
  if(cmd==='scan'){
    need(Boolean(v.read)!==Boolean(v.record),'请选择 --read 读数表或 --record 复算目录，二选一。')
    let series=v.record?await replayRecord(plan,files.get('pinmap.csv'),k=>read(join(v.record,k),6e6)):
      startSeries(plan,await read(v.read,12e6))
    if(v.repeat)series=compareSweep(series,await read(v.repeat,12e6))
    const result=series.report
    const repeat=series.repeats?.length?sweepSummary(series):undefined
    if(series.blocked){
      process.exitCode=2
      return print({planId:plan.id,source:result.scan.source,repeat,
        message:'同一张板前后读数不一致。原判断暂停，请核查接触、板号与接线后重新扫描。'})
    }
    const history=series.steps.map(({pair,observed,before,after})=>({pair,observed,before,after}))
    print({planId:plan.id,...result,history,repeat,review:reviewReadings(plan,result,series.steps)})
    if(result.scan.status!=='complete'||result.any?.status!=='unique')process.exitCode=2
    return
  }
  if(cmd==='live'){
    const index=Number(v.round)-1, name=reports[index]?.name
    need(name&&v.session,'缺少对应的轮次或会话号')
    const file=join(v.dir,name,name+'.eprj3')
    const target=await openProject(file)
    need(target.binding.pcbHash===await digest(files.get(name+'/pcb/'+name+'.epcb2')),'PCB 版本已变化')
    return print(await verifyEditorCard({session:v.session,projectPath:target.path,board:target.board,pairs:plan.rounds[index]}))
  }
  if(v.native){
    for (const report of reports){
      const {name}=report, file=name+'/pcb/'+name+'.epcb2', raw=files.get(file)
      const b=readBoard(raw,{projectText:files.get(name+'/'+name+'.eprj3'),pcbName:name+'.epcb2'})
      report.native=await checkFormat(join(v.dir,file),{cli:v.cli,uuid:b.uuid,hash:await digest(raw)})
      if(!report.native.ok)process.exitCode=2
    }
  }
  print({ok:!process.exitCode,planId:plan.id,readback:reports,scanTable:template})
}
run().catch(e=>{console.error(JSON.stringify({ok:false,error:e.message,code:e.code,difference:e.difference,copy:e.copy,sessionId:e.sessionId},null,2));process.exitCode=1})
