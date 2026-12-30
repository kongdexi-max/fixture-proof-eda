import test from 'node:test'
import assert from 'node:assert/strict'
import {exampleFile,openSource,pickRows,design,pinCSV,parseMap,analyze} from './workflow.mjs'
import {makeScan,parseCSV,writeCSV} from './scan.mjs'
import {startSeries,simulateTable,acceptStep,stepFiles} from './followup.mjs'
import {stageMap,confirmMap,reviewReadings,previewChecks} from './evidence.mjs'

const src=await openSource(exampleFile('four'))
const makeRows=fixed=>pickRows(src,src.board.pads,fixed)
const rows=makeRows([1])
const edited=parseCSV(pinCSV(src,rows))
;[edited[1][3],edited[4][3]]=[edited[4][3],edited[1][3]]
const changed=writeCSV(edited)

test('可编辑的表格不能把独立核准带给另一个仪表通道，历史复算仍保留原假设',()=>{
  const staged=stageMap(src,changed)
  assert.deepEqual(staged.rows.map(x=>x.verified),[false,false,false,false])
  assert.deepEqual(staged.pending,[{id:1,key:rows[0].key,channel:'CH04'}])
  assert.equal(parseMap(src,changed)[0].verified,true)
  assert.throws(()=>stageMap(src,changed,'bottom'),/板面/)
  assert.throws(()=>confirmMap(staged),/CH04/)
  assert.throws(()=>confirmMap(staged,'1=CH01'),/CH04/)
  assert.deepEqual(confirmMap(staged,'1=CH04'),parseMap(src,changed))
  assert.equal(staged.rows[0].verified,false)
  const all=stageMap(src,pinCSV(src,makeRows([1,2])))
  assert.throws(()=>confirmMap(all,'1=CH01'),/CH02/)
  assert.throws(()=>confirmMap(all,'1=CH01,1=CH01,2=CH02'),/CH02/)
  assert.deepEqual(confirmMap(all,'1=CH01,2=CH02'),makeRows([1,2]))
  const blank=stageMap(src,pinCSV(src,makeRows([])))
  assert.deepEqual(confirmMap(blank),blank.rows)
  assert.throws(()=>confirmMap(blank,'2=CH02'))
})

test('核准错 1 号会错怪 2、3 号，拿掉单项前提给出另一张可核验的接线表',async()=>{
  const plan=await design(src,parseMap(src,changed))
  assert.deepEqual(plan.rounds,[[[1,2],[3,4]],[[2,3]]])
  const report=analyze(plan,makeScan(plan,{simulated:[[[1,3],[2,4]],[[2,3]]]}))
  const original=JSON.stringify([plan,report])
  assert.equal(report.any.status,'unique')
  assert.deepEqual(report.any.examples[0].mapping,[1,3,2,4])
  const audit=reviewReadings(plan,report)
  assert.equal(audit.assumed,'1')
  assert.equal(audit.unlocked,'2')
  assert.deepEqual(audit.sensitive,[{id:1,channel:'CH04',count:'2'}])
  assert.deepEqual(audit.witness,{missing:null,mapping:[4,2,3,1]})
  assert.deepEqual(audit.check,[{id:1,channel:'CH04'}])
  assert.equal(JSON.stringify([plan,report]),original)
})

test('两项核准单独松开无差异，一起松开才多出解释',async()=>{
  const base=await design(src,rows)
  const plan={...base,fixed:[1,4]}
  const audit=reviewReadings(plan,analyze(plan,makeScan(plan,{simulated:plan.rounds})))
  assert.equal(audit.assumed,'1')
  assert.equal(audit.unlocked,'2')
  assert.deepEqual(audit.sensitive,[])
  assert.deepEqual(audit.check,[{id:1,channel:'CH01'}])
  assert.deepEqual(audit.witness.mapping,[4,3,2,1])
})

test('KB84 五个触点的两轮对照，撤掉核准仍然指向 3 号，但线序从 1 变 4',async()=>{
  const points=Array.from({length:5},(_,k)=>({id:k+1,channel:'CH0'+(k+1),x:3*k,y:0}))
  const plan={points,rounds:[[[1,2],[3,4]],[[2,3],[4,5]]],fixed:[1,5],id:'d'.repeat(64)}
  const report=analyze(plan,makeScan(plan,{simulated:[[[1,2]],[[4,5]]]}))
  const original=JSON.stringify({plan,report})
  const audit=reviewReadings(plan,report)
  assert.deepEqual(audit.unlockedLosses,[3])
  assert.deepEqual(audit.witness,{mapping:[2,1,3,4,5],missing:3})
  for(const [kept,count] of [[[1,5],'1'],[[5],'2'],[[1],'2'],[[],'4']]){
    const result=previewChecks(plan,report,[],kept)
    assert.equal(result.count,count)
    assert.deepEqual(result.possibleMissing,[3])
    assert.equal(result.examples.every(t=>kept.every(i=>t.mapping[i-1]===i)),true)
  }
  for(const ids of [[1,4],[5,5],['5'],undefined])assert.throws(()=>previewChecks(plan,report,[],ids),/核准/)
  assert.equal(original,JSON.stringify({plan,report}))
})

test('读数发生矛盾时分开显示核准冲突和接线模型冲突，空表不参与',async()=>{
  const plan=await design(src,makeRows([1,2]))
  const run=observed=>reviewReadings(plan,analyze(plan,makeScan(plan,{simulated:[observed]})))
  const loose=run([[2,3]])
  assert.equal(loose.assumed,'0')
  assert.ok(BigInt(loose.unlocked)>0n)
  assert.equal(run([[1,2],[3,4]]).unlocked,'0')
  assert.equal(reviewReadings(plan,analyze(plan,makeScan(plan))),null)
})

for(const loss of [2,4])test('三轮闭环不排除接触时好时坏，保留同针序反例 '+loss,async()=>{
  const sheet=makeRows([1,2]),plan=await design(src,sheet)
  const fault={ids:[1,2,4,3],bad:loss}
  const map=pinCSV(src,sheet)
  let s=startSeries(plan,simulateTable(plan,fault))
  for(let k=0;k<2;k++)s=await acceptStep(s,map,await stepFiles(s,map,fault))
  const audit=reviewReadings(plan,s.report,s.steps)
  assert.equal(previewChecks(plan,s.report,s.steps,[]).count,audit.unlocked)
  assert.throws(()=>previewChecks(plan,s.report,[],[]),/轮/)
  assert.equal(audit.assumed,'1')
  assert.equal(audit.interruption.missing,loss)
  assert.deepEqual(audit.interruption.losses,loss===2?[null,4,1]:[null,2,null])
  assert.deepEqual(audit.interruption.check,{round:2,pair:[2,4],channels:[2,3]})
  assert.throws(()=>reviewReadings(plan,s.report),/轮/)
})

test('存在稳定解时不把它强说成间歇反例，计数可远大于安全整数',async()=>{
  const points=Array.from({length:64},(_,n)=>({id:n+1,channel:'CH'+(n+1),x:n*10,y:0}))
  const plan={points,rounds:[[[1,2]]],fixed:[1,3],id:'a'.repeat(64)}
  const report=analyze(plan,makeScan(plan,{simulated:plan.rounds}))
  const audit=reviewReadings(plan,report)
  const fact=n=>n>1?BigInt(n)*fact(n-1):1n
  assert.equal(audit.unlocked,String(2n*63n*fact(62)))
  assert.equal(audit.assumed,String(63n*fact(61)))
  assert.equal(audit.interruption,null)
  assert.deepEqual(audit.check,[{id:1,channel:'CH1'},{id:3,channel:'CH3'}])
})
