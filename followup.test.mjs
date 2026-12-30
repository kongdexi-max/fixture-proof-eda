import test from 'node:test'
import assert from 'node:assert/strict'
import {makeScan,parseCSV,writeCSV} from './scan.mjs'
import {verifyCard} from './card.mjs'
import {openSource,exampleFile,pickRows,pinCSV,design} from './workflow.mjs'
import {startSeries,simulateTable,requestFor,stepFiles,acceptStep,recordFiles,replayRecord} from './followup.mjs'
const source=await openSource(exampleFile())
const rows=pickRows(source,source.board.pads,[1,2])
const map=pinCSV(source,rows)
const plan=await design(source,rows)
const fault={ids:[1,2,4,3],bad:2}
const begin=(defect=fault)=>startSeries(plan,simulateTable(plan,defect))
const advance=async (s,f=fault)=>acceptStep(s,map,await stepFiles(s,map,f))

const corrected={ids:[1,2,3,4],bad:0}
// Artificial data exercising the manual-input parser only, never measurements.
function fill(text,closed){
  const table=parseCSV(text)
  for(const row of table.slice(1)){
    row[6]=row[7]=closed.some(([a,b])=>String(a)===row[2]&&String(b)===row[4])?'1':'0'
  }
  return writeCSV(table)
}
const manual=()=>startSeries(plan,fill(makeScan(plan),[[1,4]]))
const change=(files,k,v)=>new Map(files).set(k,v)

test('故意接错不能推翻核准前提再拿到看似正常的结果，接触失联另算', async()=>{
  assert.throws(()=>begin({ids:[3,2,1,4],bad:0}),/1 号针.*核准.*重新设计/)
  assert.throws(()=>begin({ids:[4,3,2,1],bad:0}),/1、2 号针.*核准/)
  assert.deepEqual(begin({...corrected,bad:1}).report.any.possibleMissing,[1,3])
  assert.deepEqual(begin(fault).report.any.possibleMissing,[null,2,4])
  const free=await design(source,pickRows(source,source.board.pads))
  assert.doesNotThrow(()=>simulateTable(free,{ids:[4,3,2,1],bad:0}))
})

test('人工全断与正常通路的失联候选必须取全集，不能只读前两条例子', async()=>{
  const open=startSeries(plan,fill(makeScan(plan),[])).report
  assert.deepEqual(open.any.possibleMissing,[1,3])
  assert.deepEqual(open.any.examples.map(e=>e.missing),[1,1])
  assert.equal(open.any.count,'4')
  assert.deepEqual(open.next.pair,[1,4])
  const advanceManual=async(s,pairs)=>{
    const f=await stepFiles(s,map)
    return acceptStep(s,map,change(f,'scan.csv',fill(f.get('scan.csv'),pairs)))
  }
  const first=manual()
  const second=await advanceManual(first,[])
  const third=await advanceManual(second,[[1,2]])
  assert.deepEqual([first,second,third].map(s=>s.report.any.possibleMissing),[[null,2,4],[2,4],[4]])
})

test('接反 3、4 且 2 持续失联，自动补线 2–4 和 1–2 后从 3 到 2 到 1',async()=>{
  const a=begin()
  const b=await advance(a)
  const c=await advance(b)
  assert.deepEqual([a,b,c].map(s=>s.report.any.count),['3','2','1'])
  assert.deepEqual(c.steps.map(s=>s.pair),[[2,4],[1,2]])
  assert.deepEqual(c.steps.map(s=>s.observed),[[],[]])
  assert.deepEqual(c.report.any.examples,[{missing:2,mapping:fault.ids}])
  assert.equal(c.report.next,null)
  await assert.rejects(requestFor(c),/没有/)
  assert.equal(a.steps.length,0)
  assert.deepEqual(a.plan.rounds,[[[1,3]]])
  for(const [i,state] of [a,b].entries()){
    const {points,name,pair}=await requestFor(state)
    const files=c.steps[i].files
    const board=verifyCard(points,[pair],{projectText:files.get(name+'/'+name+'.eprj3'),pcbText:files.get(name+'/pcb/'+name+'.epcb2')})
    assert.equal(board.ok,true)
    assert.equal(board.lineCount,1)
    assert.equal(board.padCount,4)
  }
})

test('两种不同故障的前两轮读数相同，建议不偷看模拟答案，末轮真正分流',async()=>{
  const other={...fault,bad:4}
  const b=await advance(begin())
  const alt=await advance(begin(other),other)
  assert.deepEqual(await requestFor(b),await requestFor(alt))
  const c=await advance(alt,other)
  assert.deepEqual(c.report.any.examples,[{missing:4,mapping:fault.ids}])
  assert.deepEqual(c.steps[1].observed,[[1,2]])
  const good=await advance(begin(corrected),corrected)
  assert.equal(good.report.any.status,'unique')
  assert.deepEqual(good.report.any.examples[0].mapping,corrected.ids)
})

test('补测号绑定前序读数、来源和轮次，拒绝错表、旧表、混入人工记录、换接法',async()=>{
  const a=begin(), m=manual(), other=begin(corrected)
  const files=await stepFiles(a,map,fault)
  const req=await requestFor(a)
  assert.deepEqual(req.pair,(await requestFor(other)).pair)
  assert.notEqual(req.id,(await requestFor(other)).id)
  assert.notEqual(req.id,(await requestFor(m)).id)
  await assert.rejects(acceptStep(m,map,files),/编号不符/)
  await assert.rejects(acceptStep(other,map,files),/编号不符/)
  await assert.rejects(acceptStep(await advance(a),map,files),/编号不符/)
  await assert.rejects(acceptStep(a,map,change(files,'scan.csv',a.text)),/编号已变/)
  await assert.rejects(acceptStep(a,map,change(files,'scan.csv',fill(makeScan(req),[]))),/来源不同/)
  await assert.rejects(stepFiles(a,map,corrected),/不符/)
  await assert.rejects(stepFiles(m,map,fault),/人工/)
  assert.throws(()=>simulateTable(plan,{ids:[1,1,3,4],bad:0}),/无效/)
})

test('人工填表接口只收本轮完整双向全表，拒绝空白、半列、反向矛盾和不可能的读数',async()=>{
  const m=manual(), files=await stepFiles(m,map)
  const table=files.get('scan.csv')
  const valid=fill(table,[[2,3]])
  assert.ok(parseCSV(table).slice(1).every(row=>!row[6]&&!row[7]&&row[8]==='人工填写（未核实）'))
  const accept=t=>acceptStep(m,map,change(files,'scan.csv',t))
  await assert.rejects(accept(table),/表为空/)
  await assert.rejects(accept(valid.replace(',1,1,人工',',1,,人工')),/有缺项/)
  await assert.rejects(accept(valid.replace(',1,1,人工',',1,0,人工')),/正反扫描/)
  await assert.rejects(accept(fill(table,[[1,4]])),/与此前记录矛盾/)
  await assert.rejects(accept(fill(table,[[1,4],[2,3]])),/与此前记录矛盾/)
  const result=await accept(valid)
  assert.equal(result.report.scan.source,'manual')
  assert.equal(result.report.any.count,'1')
  assert.equal(result.report.any.examples[0].missing,null)
  const a=begin(), blank=await stepFiles(a,map)
  assert.ok(parseCSV(blank.get('scan.csv')).slice(1).every(row=>!row[6]&&!row[7]&&row[8]==='软件模拟'))
})

test('错误的板、针表、说明、清单或多次回读中篡改的记录都不能沿用',async()=>{
  const a=begin(),files=await stepFiles(a,map,fault)
  const k=[...files.keys()].find(s=>s.endsWith('.epcb2'))
  for(const [key,pattern] of [['pinmap.csv',/针表/],['补测说明.txt',/说明/],['step.json',/版本/],[k,/单线|版本/]]){
    await assert.rejects(acceptStep(a,map,change(files,key,files.get(key)+' ')),pattern)
  }
  const b=await advance(a)
  const c=await advance(b)
  const all=recordFiles(c,map)
  const replay=f=>replayRecord(plan,map,k=>f.get(k))
  assert.deepEqual((await replay(all)).report,c.report)
  await assert.rejects(replay(change(all,'analysis.json',all.get('analysis.json').replace('"after": "1"','"after": "2"'))),/复算结果/)
  await assert.rejects(replay(change(all,'step-2/scan.csv',all.get('step-1/scan.csv'))),/编号已变/)
  await assert.rejects(replay(change(all,'step-1/'+k,'x')),/单线/)
  await assert.rejects(replay(change(all,'pinmap.csv','wrong')),/针表/)
  const wrong=JSON.parse(all.get('analysis.json'))
  wrong.steps.length=9
  await assert.rejects(replay(change(all,'analysis.json',JSON.stringify(wrong))),/轮数不符/)
})

test('部分原始轮次或八轮耗尽时不再开补测板',async()=>{
  const p={...plan,rounds:Array(8).fill(plan.rounds[0])}
  const first=parseCSV(makeScan(p)).map((row,i)=>i&&row[1]==='1'?row.map((x,j)=>j===6||j===7?'0':x):row)
  const part=startSeries(p,writeCSV(first))
  assert.equal(part.report.scan.status,'partial')
  await assert.rejects(requestFor(part),/没有/)
  const full=startSeries(p,simulateTable(p,fault))
  assert.equal(full.report.next.status,'round-limit')
  await assert.rejects(requestFor(full),/没有/)
})
