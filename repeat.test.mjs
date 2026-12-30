import {test} from 'node:test'
import assert from 'node:assert/strict'
import {pinCSV,openSource,exampleFile,pickRows,design} from './workflow.mjs'
import {makeScan,parseCSV,writeCSV} from './scan.mjs'
import {startSeries,requestFor,simulateTable,stepFiles,acceptStep,recordFiles,replayRecord,compareSweep} from './followup.mjs'

const source=await openSource(exampleFile('four'))
const rows=pickRows(source,source.board.pads,[1,2]),map=pinCSV(source,rows)
const plan=await design(source,rows)
const fault={ids:[1,2,4,3],bad:4}
const original=simulateTable(plan,fault)
const first=startSeries(plan,original)
const next=await requestFor(first)
const second=await acceptStep(first,map,await stepFiles(first,map,fault))
const third=await acceptStep(second,map,await stepFiles(second,map,fault))
const recovered=simulateTable(next,{...fault,bad:0})
const back=files=>replayRecord(plan,map,k=>files.get(k))

test('复扫同一份表，记录一致但不新增证据、不减少候选、不改变补测板号',async()=>{
  const r=compareSweep(first,original)
  assert.deepEqual(r.report,first.report)
  assert.equal(r.repeats[0].unchanged,true)
  assert.equal(r.repeats[0].identicalText,true)
  assert.equal(r.blocked,false)
  assert.deepEqual(await requestFor(r),next)
  assert.equal(first.repeats,undefined)
  const withStep=await acceptStep(r,map,await stepFiles(r,map,fault))
  const replay=await back(recordFiles(withStep,map))
  assert.deepEqual(replay,withStep)
})

test('保留原记录，复扫发现原计划通路增减，停止基于原报告继续补测',async()=>{
  const other=makeScan(plan,{simulated:[[[1,3]]]})
  const r=compareSweep(first,other)
  assert.equal(r.blocked,true)
  assert.deepEqual(r.repeats[0].changes,[{round:1,added:[[1,3]],removed:[[1,4]]}])
  assert.equal(r.text,original)
  assert.equal(r.repeats[0].text,other)
  assert.throws(()=>compareSweep(r,original),/不一致/)
  await assert.rejects(requestFor(r),/不一致/)
  await assert.rejects(stepFiles(r,map,fault),/不一致/)
  await assert.rejects(acceptStep(r,map,new Map()),/不一致/)
  assert.deepEqual(await back(recordFiles(r,map)),r)
})

test('补测板也能复扫，三轮后的唯一解释被第二轮复扫推翻，记录可复演',async()=>{
  assert.equal(third.report.any.status,'unique')
  const r=compareSweep(third,recovered)
  assert.deepEqual(r.repeats[0].changes,[{round:2,added:[[2,3]],removed:[]}])
  assert.equal(r.blocked,true)
  const files=recordFiles(r,map)
  const meta=JSON.parse(files.get('analysis.json'))
  assert.equal(meta.format,'fixture-proof-record/3')
  assert.equal(meta.status,'repeat-conflict')
  assert.equal(meta.any,undefined)
  assert.equal(meta.next,undefined)
  assert.equal(files.get('repeat-1.csv'),recovered)
  assert.deepEqual(await back(files),r)
  const altered=new Map(files).set('repeat-1.csv',simulateTable(next,fault))
  await assert.rejects(back(altered),/不一致/)
  const omitted=new Map(files);omitted.delete('repeat-1.csv')
  await assert.rejects(back(omitted),/缺少/)
  const misdated=new Map(files)
  meta.repeats[0].afterStep=0
  misdated.set('analysis.json',JSON.stringify(meta,null,2)+'\n')
  await assert.rejects(back(misdated),/方案|板号|补测/)
})

test('不接受未来板、别的方案、空表、局部轮次、矛盾、缺项或来源混用',async()=>{
  assert.throws(()=>compareSweep(first,recovered),/方案|板号|补测/)
  assert.throws(()=>compareSweep(first,makeScan(plan)),/为空|不完整/)
  const tab=parseCSV(original)
  tab[1][7]='1'
  assert.throws(()=>compareSweep(first,writeCSV(tab)),/矛盾/)
  tab[1][7]=''
  assert.throws(()=>compareSweep(first,writeCSV(tab)),/缺项/)
  const manual=original.replaceAll('软件模拟','人工填写（未核实）')
  assert.throws(()=>compareSweep(first,manual),/来源/)
  const hand=startSeries(plan,manual)
  assert.equal(compareSweep(hand,manual).blocked,false)
  assert.throws(()=>compareSweep(hand,original),/来源/)
  assert.throws(()=>compareSweep(startSeries(plan,makeScan(plan)),original),/完整/)
  const two=await design(source,pickRows(source,source.board.pads,[1]))
  const all=makeScan(two,{simulated:two.rounds})
  const partial=writeCSV(parseCSV(all).map(r=>r[1]==='2'?[...r.slice(0,6),'','',r[8]]:r))
  assert.throws(()=>compareSweep(startSeries(two,all),partial),/完整|轮/)
  assert.throws(()=>compareSweep(startSeries(two,partial),all),/完整/)
  assert.throws(()=>compareSweep(startSeries(two,all),original),/方案/)
  assert.equal(first.repeats,undefined)
})

test('先复扫后走两步，再复扫初始板和补测板，读回按原顺序重算',async()=>{
  let s=compareSweep(first,original)
  s=await acceptStep(s,map,await stepFiles(s,map,fault))
  s=compareSweep(s,simulateTable(next,fault))
  s=await acceptStep(s,map,await stepFiles(s,map,fault))
  s=compareSweep(s,original)
  const record=recordFiles(s,map)
  assert.equal(JSON.parse(record.get('analysis.json')).status,'same-readings')
  assert.deepEqual(await back(record),s)
  assert.deepEqual(s.repeats.map(x=>x.afterStep),[0,1,2])
  assert.throws(()=>compareSweep(s,makeScan(plan,{simulated:[[]]}).replaceAll('软件模拟','人工填写（未核实）')),/来源/)
  for(let i=3;i<8;i++)s=compareSweep(s,original)
  assert.throws(()=>compareSweep(s,original),/8|八/)
})

test('不含复扫的原版记录格式不变',async()=>{
  const record=recordFiles(third,map)
  assert.equal(JSON.parse(record.get('analysis.json')).format,'fixture-proof-record/2')
  assert.deepEqual(await back(record),third)
})
