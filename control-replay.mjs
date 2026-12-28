// The same locally authored four-contact project was inspected in LCEDA Pro
// three times. Replay the recorded files, not a regenerated board with new IDs.
import record from './control-record.json' with {type:'json'}
import {controlBoards} from './control-layout.mjs'
import {digest,dirName,exampleFile,openSource,verifyExport} from './workflow.mjs'

export const controlNotes=[
  '四针自检板 · 三组对照',
  '仅供软件验收。所有工程含相同板号，禁止制板或投产。simulated.csv 是模拟数据，不能作为实测记录。',
  '三个目录使用同一份原工程、针表、计划和原始文件哈希。只改自检板 PCB。请分开打开，以免混淆同名文件。',
  'good 保留 1–3 连线。blind 改接 3–4。gap 将原线末端从 -625 移至 -425 mil。',
  '本次复算只读取文件，不启动嘉立创 EDA。desktop-record.json 是此前用专业版做的格式与 DRC 检查记录。',
  '记录中 pinsMil 各列依次为位号、完整焊盘 ID、网络、X 和 Y。坐标与 lineMil 线宽单位均为 mil。',
  '在工具目录运行下列命令，把“输出目录”换成生成目录的路径。',
  ...['good','blind','gap'].map(name=>
    'node cli.mjs verify "输出目录/'+name+'/source/Contact4.eprj3" --dir "输出目录/'+name+'/cards"'),
  'good 应通过。blind 应报告 WIRING_DIFF 和新增的 3、4 号针互换漏检。',
  'gap 应报告断线位置，无法据此给出另一套完整接法。'
].join('\n')

const check=(test,reason)=>{if(!test)throw Error('对照工程记录不一致 · '+reason)}
export async function replayControls(data=record){
  const {name,version,planId,projectHash,cases,cardFiles}=data
  const sourceFile=exampleFile('four')
  const source=await openSource(sourceFile)
  check(name===dirName(0,planId)&&/^FP_[0-9A-F]{8}_A$/.test(name),'工程号')
  const pcb=name+'/pcb/'+name+'.epcb2',index=name+'/'+name+'.eprj3'
  const paths=['plan.json','pinmap.csv','expected.csv','scan.csv','README.txt','simulated.csv',pcb,index]
  check(paths.every(k=>typeof cardFiles[k]==='string')&&await digest(cardFiles[index])===projectHash,'工程索引')
  const text=controlBoards(cardFiles[pcb])
  const entries=new Map([['README.txt',controlNotes+'\n']])
  const results={}
  let plan
  for(const kind of ['good','blind','gap']){
    const capture=cases[kind]
    const files=new Map(paths.map(k=>[k,k===pcb?text[kind]:cardFiles[k]]))
    check(capture?.format?.sha256===await digest(files.get(pcb)),kind+' PCB 与专业版记录不符')
    let message, difference
    try{
      const verified=await verifyExport(source,files)
      plan=verified.plan
    }catch(e){
      if(!(kind==='blind'&&e.code==='WIRING_DIFF'||kind==='gap'&&!e.difference&&e.message.includes('断线')))throw e
      message=e.message
      difference=e.difference
    }
    check(plan?.id===planId&&Boolean(message)===(kind!=='good'),kind+' 样板未复现')
    const pairs=kind==='good'?plan.rounds[0]:kind==='blind'?difference.changes[0].actual:null
    const {drc}=capture
    check(drc.failedItems===0&&drc.totalCount===drc.violations.length&&
      (drc.state==='passed'&&drc.totalCount===0||drc.state==='failed'&&drc.totalCount>0),kind+' DRC 回执')
    results[kind]={name:kind,accepted:!message,message:message||'原接法 1–3 与计划一致',
      pairs,difference,drc,sha256:capture.format.sha256}
    entries.set(kind+'/source/'+sourceFile.projectName,sourceFile.projectText)
    entries.set(kind+'/source/pcb/'+sourceFile.pcbName,sourceFile.pcbText)
    for(const [key,value]of files)entries.set(kind+'/cards/'+key,value)
  }
  entries.set('desktop-record.json',JSON.stringify({version,planId,projectHash,name,cases},null,2)+'\n')
  return {plan,entries,results,version}
}
