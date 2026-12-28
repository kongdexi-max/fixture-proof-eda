import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {controlBoards} from './control-layout.mjs'
import {exampleFile,digest} from './workflow.mjs'
import {replayControls} from './control-replay.mjs'
import record from './control-record.json' with {type:'json'}
import {detailedResult} from './desktop.mjs'
import {readBoard} from './eda.mjs'
import {readScan} from './scan.mjs'

function run(script,args,status=0) {
  const entry=fileURLToPath(new URL(script,import.meta.url))
  const result=spawnSync(process.execPath,[entry,...args],{
    encoding:'utf8',windowsHide:true,timeout:30000
  })
  if(result.error)throw result.error
  assert.equal(result.status,status,result.stdout+result.stderr)
  return status===0?result.stdout:result.stderr
}

test('帮助和参数错误不生成样板，专用布局拒绝原板',()=>{
  assert.match(run('controls.mjs',['--help']),/模拟数据.*实测/)
  assert.match(run('controls.mjs',[],1),/--out/)
  assert.throws(()=>controlBoards(exampleFile('four').pcbText),/标准四针样板/)
})

test('三套样板只改指定图元，原计划和模拟表逐字节相同，CLI 分别通过、识别漏检和拒绝断线',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-controls-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const out=join(dir,'四针 对照')
  const report=JSON.parse(run('controls.mjs',['--out',out]))
  assert.equal(report.ok,true)
  assert.deepEqual(report.cases.map(c=>[c.name,c.accepted]),[['good',true],['blind',false],['gap',false]])
  assert.match(report.scope,/未执行 DRC/)
  const read=(name,file)=>readFile(join(out,name,file),'utf8')
  const plan=JSON.parse(await read('good','cards/plan.json'))
  const name='FP_'+plan.id.slice(0,8).toUpperCase()+'_A'
  const pcb='cards/'+name+'/pcb/'+name+'.epcb2'
  const files=['source/Contact4.eprj3','source/pcb/Contact4.epcb2','cards/plan.json',
    'cards/'+name+'/'+name+'.eprj3','cards/README.txt','cards/pinmap.csv','cards/expected.csv',
    'cards/scan.csv','cards/simulated.csv']
  for(const file of files)
    for(const variant of ['blind','gap'])assert.equal(await read(variant,file),await read('good',file))
  assert.equal(readScan(plan,await read('good','cards/simulated.csv')).source,'simulation')
  const rows=(await read('good',pcb)).split('\n')
  for(const [variant,changed] of [['blind',[30,32,39,47,51,52]],['gap',[52]]]){
    const other=(await read(variant,pcb)).split('\n')
    assert.equal(other.length,rows.length)
    assert.deepEqual(other.flatMap((row,i)=>row===rows[i]?[]:[i+1]),changed)
  }
  assert.equal(await read('gap',pcb),(await read('good',pcb)).replace('"endY":-625','"endY":-425'))
  const verify=(variant,status)=>JSON.parse(run('cli.mjs',['verify',join(out,variant,'source','Contact4.eprj3'),
    '--dir',join(out,variant,'cards')],status))
  const good=verify('good',0)
  assert.equal(good.ok,true)
  assert.equal(good.planId,report.planId)
  assert.equal(good.scanTable,'blank')
  const blind=verify('blind',1)
  assert.equal(blind.code,'WIRING_DIFF')
  assert.deepEqual(blind.difference.changes[0].missing,[[1,3]])
  assert.deepEqual(blind.difference.changes[0].extra,[[3,4]])
  assert.deepEqual(blind.difference.newlyMissed,[[3,4]])
  assert.deepEqual(report.cases[1].newlyMissed,blind.difference.newlyMissed)
  assert.deepEqual([blind.difference.detectedBefore,blind.difference.detectedAfter],[1,0])
  const gap=verify('gap',1)
  assert.match(gap.error,/断线.*\(300, -425\) mil/)
  assert.equal(gap.code,undefined)
  assert.equal(gap.difference,undefined)
  assert.match(await readFile(join(out,'README.txt'),'utf8'),/禁止制板.*模拟数据/)
  const before=await read('good',pcb)
  assert.match(run('controls.mjs',['--out',out],1),/已存在/)
  assert.equal(await read('good',pcb),before)
  assert.match(run('controls.mjs',['--out',dir],1),/已存在/)
  assert.deepEqual(await readdir(dir),['四针 对照'])
})

test('三次桌面检查记录逐一对应原 PCB、真实回读和画布文件，复算只接受原版',async()=>{
  const {plan,results,entries}=await replayControls()
  const name=record.name
  assert.equal(plan.id,record.planId)
  for(const [kind,observed]of Object.entries(record.cases)){
    const path=kind+'/cards/'+name
    const projectText=entries.get(path+'/'+name+'.eprj3')
    const pcbText=entries.get(path+'/pcb/'+name+'.epcb2')
    assert.equal(await digest(pcbText),observed.format.sha256)
    assert.equal(await digest(projectText),record.projectHash)
    const board=readBoard(pcbText,{projectText,pcbName:name+'.epcb2'})
    assert.equal(board.uuid,observed.format.uuid)
    assert.equal(board.pads.length,4)
    for(const [ref,id,net,x,y]of observed.pinsMil){
      const p=board.pads.find(v=>v.ref===ref)
      const [,owner,pad]=JSON.parse(p.key)
      assert.equal(owner+pad,id)
      assert.equal(p.net,net)
      assert.ok(Math.abs(p.x-x*.0254)<1e-5&&Math.abs(p.y-y*.0254)<1e-5)
    }
    const copper=JSON.parse(pcbText.trimEnd().split('\n').at(-1).slice(0,-1).split('||')[1])
    const {netName:net,layerId:layer,width,startX,startY,endX,endY}=copper
    assert.deepEqual(observed.lineMil,{net,layer,width,startX,startY,endX,endY})
    const image=await readFile(new URL('./control-'+kind+'.png',import.meta.url))
    assert.equal(await digest(image),observed.imageSha256)
    const drc=detailedResult(observed.drc)
    assert.equal(drc.totalCount,kind==='gap'?2:0)
    assert.equal(results[kind].accepted,kind==='good')
  }
  assert.deepEqual(results.good.pairs,[[1,3]])
  assert.deepEqual(results.blind.pairs,[[3,4]])
  assert.equal(results.gap.pairs,null)
})
test('回放拒绝错版记录或缺失的桌面检查项',async()=>{
  for(const change of [
    r=>{r.cases.blind.format.sha256=r.cases.good.format.sha256},
    r=>{r.cases.gap.drc.failedItems=1},
    r=>{r.cardFiles[r.name+'/'+r.name+'.eprj3']+=' '},
    r=>{r.cardFiles['pinmap.csv']='other'}
  ]){
    const r=structuredClone(record)
    change(r)
    await assert.rejects(replayControls(r))
  }
})

test('四轮桌面正例分别匹配当前的原板、针位、每条线和独立 DRC 执行记录',async()=>{
  const {openSource,design,pickRows}=await import('./workflow.mjs')
  const {runs}=JSON.parse(await readFile(new URL('./native-runs.json',import.meta.url),'utf8'))
  assert.equal(runs.length,2)
  for(const [i,run]of runs.entries()){
    const source=await openSource(exampleFile(i?'forty':'four'))
    const rows=pickRows(source,source.board.pads,i?[]:[1,2])
    const plan=await design(source,rows,{goal:i?'resilient':'auto'})
    assert.equal(run.planId,plan.id)
    assert.equal(run.originalsUnchanged,true)
    assert.deepEqual(run.rounds.map(r=>r.lineCount),i?[19,19,2]:[1])
    for(const [r,clip]of run.rounds.entries()){
      assert.equal(clip.pcbHash,clip.native.sha256)
      assert.equal(clip.uuid,clip.native.uuid)
      assert.equal(clip.native.ok,true)
      assert.equal(clip.native.info,1)
      assert.equal(detailedResult(clip.drc).state,'passed')
      assert.deepEqual(clip.pairs,plan.rounds[r])
      assert.equal(clip.pinsMm.length,plan.points.length)
      assert.equal(clip.padCount,clip.inventoryCount)
      assert.equal(clip.inventoryCount,plan.points.length)
      for(const {id,x,y}of plan.points){
        const pin=clip.pinsMm.find(p=>p.ref==='TP'+id)
        assert.ok(pin&&pin.side==='top'&&Math.hypot(x-pin.x,y-pin.y)<.0001)
      }
      assert.equal(clip.linesMil.length,clip.lineCount)
      for(const [a,b]of clip.pairs){
        const list=clip.linesMil.filter(t=>t.net==='PAIR_'+a+'_'+b)
        assert.equal(list.length,1)
        const [{startX,startY,endX,endY,width,layer}]=list
        assert.equal(width,12)
        assert.equal(layer,1)
        const hits=(x,y,n)=>Math.hypot(x*.0254-plan.points[n-1].x,y*.0254-plan.points[n-1].y)<.0001
        assert.ok(hits(startX,startY,a)&&hits(endX,endY,b)||hits(startX,startY,b)&&hits(endX,endY,a))
      }
    }
  }
})
