import test from 'node:test'
import assert from 'node:assert/strict'
import {openSource, pickRows, parseMap, pinCSV, exampleFile, design,exportPlan,verifyExport,analyze,dirName} from './workflow.mjs'
import {makeScan,parseCSV,writeCSV} from './scan.mjs'
import {remapPairs} from './mirror.mjs'
import {assessFormat} from './native.mjs'
import {buildCard} from './card.mjs'

const original=exampleFile('four')
const source=await openSource(original)
const rows=pickRows(source,source.board.pads,[1,2])
const plan=await design(source,rows)
const files=await exportPlan(source,rows,plan)
const card=dirName(0,plan.id)
const pcbFile=card+'/pcb/'+card+'.epcb2'

test('保留源工程绑定，针表、读数和自检板三方能复算',async()=>{
  assert.deepEqual(parseMap(source,pinCSV(source,rows)),rows)
  const result=await verifyExport(source,files)
  assert.deepEqual(result.reports,[{name:card,padCount:4,lineCount:1}])
  assert.deepEqual(plan.rounds,[[[1,3]]])
  assert.equal(analyze(plan,files.get('scan.csv')).scan.status,'incomplete')
  const wrong=analyze(plan,makeScan(plan,{simulated:[[[1,4]]]}))
  assert.equal(wrong.scan.source,'simulation')
  assert.deepEqual(wrong.single.candidates,[[3,4]])
  assert.deepEqual(wrong.healthy.examples[0].mapping,[1,2,4,3])
  assert.deepEqual(exampleFile('four'),original)
})
test('专业版打开时把工程索引保存到最后一个右花括号，出厂字节与之相同',async()=>{
  const path=card+'/'+card+'.eprj3'
  for(const text of [original.projectText,exampleFile('forty').projectText,files.get(path)])
    assert.equal(text,JSON.stringify(JSON.parse(text),null,2))
  for(const suffix of ['\n',' ','\r\n']){
    const changed=new Map(files)
    changed.set(path,files.get(path)+suffix)
    await assert.rejects(verifyExport(source,changed),/文件版本改变/)
  }
})
test('能拦下工程保持原文件名与版本号、焊盘却微移的旧针表',async()=>{
  const altered={...original,pcbText:original.pcbText.replace('"x":300,"y":-275','"x":301,"y":-275')}
  const now=await openSource(altered)
  assert.notEqual(now.id,source.id)
  assert.throws(()=>parseMap(now,files.get('pinmap.csv')),/不同版本/)
  await assert.rejects(verifyExport(now,files),/不同版本/)
  const moved=await design(now,pickRows(now,now.board.pads,[1,2]))
  assert.equal(analyze(moved,files.get('scan.csv')).scan.status,'stale')
})
test('独立核准和针序都是方案的一部分，错误板面、重复针号或通道不能混用',async()=>{
  const noRefs=await design(source,rows.map(r=>({...r,verified:false})))
  assert.notEqual(noRefs.id,plan.id)
  assert.equal(analyze(noRefs,makeScan(plan,{simulated:plan.rounds})).scan.status,'stale')
  await assert.rejects(design(source,rows,{face:'bottom'}),/接触面/)
  assert.throws(()=>parseMap(source,files.get('pinmap.csv'),'bottom'),/接触面/)
  await assert.rejects(design(source,[rows[0],{...rows[1],channel:'ch01'}]),/通道重复/)
  await assert.rejects(design(source,[rows[0],{...rows[0],channel:'CH02'}]),/焊盘/)
  assert.throws(()=>parseMap(source,files.get('pinmap.csv').replace('ref:TP1','ref:TP2')),/不符/)
  const ch=[{...rows[0],channel:'J1.12'},...rows.slice(1)]
  assert.deepEqual(parseMap(source,pinCSV(source,ch)),ch)
  assert.notEqual((await design(source,ch)).id,plan.id)
})
test('过孔的背面只镜像一次，保留原板坐标，正反针表不相通',async()=>{
  const f={...original,pcbText:original.pcbText.replace('"layerId":1,"netName":"","num":"1"','"layerId":12,"netName":"","num":"1"')}
  const both=await openSource(f), list=pickRows(both,both.board.pads)
  const top=await design(both,list), bottom=await design(both,list,{face:'bottom'})
  assert.equal(top.points[0].x,bottom.points[1].x)
  assert.equal(top.points[0].sourceX,bottom.points[0].sourceX)
  assert.deepEqual(bottom.points.map(p=>p.y),top.points.map(p=>p.y))
  assert.notEqual(bottom.id,top.id)
  assert.throws(()=>parseMap(both,pinCSV(both,list,'top'),'bottom'),/接触面/)
})
test('损坏的文件、错网、改判报告或换过的轮次必须重新核对',async()=>{
  for(const [key,bad,pattern] of [
    [pcbFile,files.get(pcbFile).replace('"endY":-625','"endY":-425'),/断线/],
    [pcbFile,files.get(pcbFile).replace('"padNet":"PAIR_1_3"','"padNet":"OPEN_2"'),/错网/],
    ['plan.json',files.get('plan.json').replace('"detected": 1','"detected": 0'),/覆盖/],
    ['plan.json',files.get('plan.json').replace('"version":','"versionX":'),/binding/],
    ['expected.csv','虚假预期',/预期/],
    ['README.txt','换了一份读取说明',/README/],
    ['scan.csv','表头已损坏',/scan/],
    [pcbFile,files.get(pcbFile)+'\n',/版本/]
  ]){
    const modified=new Map(files)
    modified.set(key,bad)
    await assert.rejects(verifyExport(source,modified),pattern)
  }
  const invalid={...plan,id:'旧的编号'}
  await assert.rejects(exportPlan(source,rows,invalid),/过期/)
})
test('官方命令外层成功不等于内部文件合格，不接受缺失的 PCB 文档',()=>{
  const value={ok:true,docs:[{docType:'PCB',uuid:'a'}],summary:{error:0}}
  assert.equal(assessFormat({ok:true,value}).ok,true)
  const problems=[{fileLine:17,line:2,code:'REF_UNVERIFIABLE',severity:'info'}, {line:42,code:'OTHER',severity:'warning'}]
  const report=assessFormat({ok:true,value:{...value,problems}})
  assert.deepEqual(report.problems.map(p=>p.line),[17,42])
  for (const diff of [{ok:false},{docs:[]},{summary:{error:1}}])
    assert.equal(assessFormat({ok:true,value:{...value,...diff}}).ok,false)
  assert.throws(()=>assessFormat({ok:false,value}))
})
test('原两轮的整排互换复算出两个相容针序，不能把单对模型的正常当成放行',async()=>{
  const s=await openSource(exampleFile('forty')), list=pickRows(s,s.board.pads)
  for(const [goal,want] of [['reference','2'],['economy','1'],['resilient','1']]){
    const p=await design(s,list,{goal}), mirror=p.points.map(x=>41-x.id)
    const result=analyze(p,makeScan(p,{simulated:p.rounds.map(r=>remapPairs(r,mirror))}))
    assert.equal(result.healthy.count,want)
    assert.ok(result.healthy.examples.some(e=>e.mapping.join()===mirror.join()))
    if(goal==='reference')assert.deepEqual(result.single.candidates,[[]])
    if(goal==='resilient'){
      const reloaded=await verifyExport(s,await exportPlan(s,list,p))
      assert.deepEqual(reloaded.reports.map(r=>r.lineCount),[19,19,2])
      const drop=analyze(p,makeScan(p,{simulated:p.rounds.map(r=>remapPairs(r.filter(pair=>!pair.includes(6)),mirror))}))
      assert.equal(drop.any.status,'unique')
      assert.deepEqual(drop.any.examples,[{mapping:mirror,missing:6}])
    }
  }
})

test('回读核对模板与方案的绑定，保留已填写的记录，扫描和静态回读分开',async()=>{
  const copy=new Map(files)
  assert.equal((await verifyExport(source,copy)).template,'blank')
  copy.set('scan.csv',makeScan(plan,{simulated:plan.rounds}))
  assert.equal((await verifyExport(source,copy)).template,'complete')
  copy.delete('scan.csv')
  await assert.rejects(verifyExport(source,copy),/缺少 scan/)
  assert.equal((await verifyExport(source,copy,{checkExtras:false})).plan.id,plan.id)
})

test('只完成首轮时先做计划内下一轮，不另开补测板',async()=>{
  const two=await design(source,rows,{goal:'resilient'})
  assert.equal(two.rounds.length,2)
  const table=parseCSV(makeScan(two,{simulated:two.rounds}))
  for(const row of table.slice(1))if(row[1]==='2')row[6]=row[7]=''
  const report=analyze(two,writeCSV(table))
  assert.equal(report.scan.status,'partial')
  assert.equal(report.next,null)
  assert.equal(report.single.next,null)
})


test('同一板名下的完整改线始终拒绝，只有实际新增漏检才给出互换反例',async()=>{
  for(const [a,b,miss] of [[3,4,true],[2,4,false]]){
    const valid=buildCard(plan.points,[[a,b]],{name:card})
    const changed=new Map(files)
    changed.set(card+'/'+card+'.eprj3',valid.projectText)
    changed.set(pcbFile,valid.pcbText)
    await assert.rejects(verifyExport(source,changed),e=>{
      assert.equal(e.code,'WIRING_DIFF')
      assert.equal(e.difference.changes.length,1)
      const {missing,extra}=e.difference.changes[0]
      assert.deepEqual(missing,[[1,3]])
      assert.deepEqual(extra,[[a,b]])
      assert.deepEqual(e.difference.newlyMissed,miss?[[3,4]]:[])
      assert.equal(e.difference.detectedAfter,miss?0:1)
      assert.equal(e.message.includes('接反也会通过'),miss)
      return true
    })
    // A damaged alternative cannot be treated as a known wiring scheme.
    changed.set(pcbFile,valid.pcbText.replace('"width":12}', '"width":13}'))
    assert.notEqual(changed.get(pcbFile),valid.pcbText)
    await assert.rejects(verifyExport(source,changed),e=>e.code!=='WIRING_DIFF')
  }
})
