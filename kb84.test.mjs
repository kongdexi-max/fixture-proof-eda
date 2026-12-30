import {test} from 'node:test'
import assert from 'node:assert/strict'
import archive from './kb84-evidence.json' with {type:'json'}
import {openFive, fiveFiles} from './kb84.mjs'
import {previewChecks} from './evidence.mjs'
import {replayRecord,simulateTable} from './followup.mjs'
import {digest,verifyExport} from './workflow.mjs'

test('KB84 · 只提取五个测试点，生成的两块独立自检板与客户端回执逐份相符',async()=>{
  const k=await openFive()
  assert.equal(k.source.board.pads.length,5)
  assert.equal(k.plan.points[2].pin,'TP_3V3')
  assert.deepEqual(k.plan.rounds,[[[1,2],[3,4]],[[2,3],[4,5]]])
  assert.deepEqual(k.plan.fixed,[1,5])
  assert.equal(k.plan.id,'07974965914eb1358df12500a7eb7541e94500b6cfbdd3ca36badd9a915240d4')
  assert.equal(k.checks.length,2)
  for(const row of k.checks){
    assert.equal(row.version,'4.1.140.8cc86230')
    assert.equal(row.drc.totalCount,0)
    assert.equal(row.native.byCode.REF_UNVERIFIABLE,1)
    assert.equal(row.pcbHash,await digest(k.cards.get(row.name+'/pcb/'+row.name+'.epcb2')))
  }
})
test('KB84 · 错误的针表掩盖对调，不改变 3 号失联这个共同结论',async()=>{
  const {first,plan,again,conflict}=await openFive()
  const select=(s,k)=>previewChecks(plan,s.report,[],k)
  const choices=[[1,5],[5],[1],[]]
  assert.deepEqual(choices.map(k=>select(first,k).count),['1','2','2','4'])
  assert.deepEqual(choices.map(k=>select(first,k).possibleMissing),[[3],[3],[3],[3]])
  assert.deepEqual(select(first,[1,5]).examples[0].mapping,[1,2,3,4,5])
  assert.equal(conflict.blocked,true)
  assert.deepEqual(conflict.repeats[0].changes.map(c=>c.added),[[[3,4]],[[1,3]]])
  assert.deepEqual(choices.map(k=>select(again,k).count),['0','1','0','1'])
  assert.deepEqual(select(again,[]).examples[0].mapping,[2,1,3,4,5])
  assert.deepEqual(select(again,[]).possibleMissing,[null])
  assert.throws(()=>simulateTable(plan,{ids:[2,1,3,4,5],bad:3}),/已核准/)
})
test('KB84 · 下载可离线复算，原表与复扫表都保留',async()=>{
  const k=await openFive(),files=fiveFiles(k)
  const saved=new Map([...files].filter(([x])=>x.startsWith('cards/')).map(([x,t])=>[x.slice(6),t]))
  assert.equal((await verifyExport(k.source,saved)).plan.id,k.plan.id)
  const session=await replayRecord(k.plan,saved.get('pinmap.csv'),name=>files.get('record/'+name))
  assert.deepEqual(session,k.conflict)
  assert.equal(files.get('first.csv'),session.text)
  assert.equal(files.get('again.csv'),session.repeats[0].text)
  assert.match(files.get('说明.txt'),/KB84 contributors/)
  assert.match(files.get('CERN-OHL-P-2.0.txt'),/CERN Open Hardware Licence/)
  assert.ok([...files.keys()].every(k=>!k.includes('..')&&!k.startsWith('/')))
})
test('KB84 · 工程、客户端记录或读数被换过，拒绝按演练脚本显示结论',async()=>{
  for(const edit of [
    a=>a.checks[1].drc.totalCount=4,
    a=>a.checks[0].native.sha256='0'.repeat(64),
    a=>a.checks[1].pairs[0]=[1,2],
    a=>a.again=a.first,
    a=>a.first=a.first.replaceAll('软件模拟','人工填写'),
    a=>a.cards['FP_07974965_B/pcb/FP_07974965_B.epcb2']+='\n',
    a=>a.cards['../more']=''
  ]){
    const edited=structuredClone(archive)
    edit(edited)
    await assert.rejects(openFive(edited))
  }
})
