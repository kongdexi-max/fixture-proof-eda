import test from 'node:test'
import assert from 'node:assert/strict'
import record from './endpoint-record.json' with {type:'json'}
import {replayControls} from './control-replay.mjs'
import {replayEndpoints} from './endpoint-replay.mjs'
import {detailedResult} from './desktop.mjs'

test('按记录重建十份客户端检查文件。缩短 31 与 32 mil 相差一步，原计划都不接收',async()=>{
  const data=await replayControls()
  const rows=await replayEndpoints(data)
  assert.deepEqual(rows.map(r=>r.violations),[0,0,0,0,0,0,2,2,0,0])
  assert.deepEqual(rows.filter(r=>r.accepted).map(r=>r.key),['nominal'])
  assert.deepEqual(rows.filter(r=>r.message.includes('断线')).map(r=>r.key),['32','200'])
  assert.match(rows[1].message,/焊盘内/)
  assert.match(rows[5].message,/31 mil.*边缘/)
  assert.match(rows[6].message,/间隔 1 mil/)
  assert.match(rows[8].message,/经过/)
  assert.equal(rows[9].code,'WIRING_DIFF')
  for(const r of record.cases)assert.equal(detailedResult(r.drc).totalCount,r.drc.totalCount)
})

test('只有原工程、铜线、焊盘和完整客户端记录一致，才显示边界对照',async()=>{
  const controls=await replayControls()
  for(const change of [
    r=>{r.version='other'},r=>{r.pins[2].x++},r=>{r.cases[0].pcbHash='wrong'},
    r=>{r.cases[2].line.width=10},r=>{r.cases[5].offsetMil=30},
    r=>{r.cases[5].drc.failedItems++},r=>{r.cases[6].drc.violations.pop()},
    r=>{r.cases[7].drc.state='passed'},r=>{r.cases[9].pads[3].net='OPEN_4'},
    r=>{r.cases.pop()},r=>{r.cases.reverse()}
  ]){
    const invalid=structuredClone(record)
    change(invalid)
    await assert.rejects(replayEndpoints(controls,invalid),/对照/)
  }
})
