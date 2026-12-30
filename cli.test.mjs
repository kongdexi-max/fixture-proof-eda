import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {openSource,pickRows,pinCSV,exampleFile,design} from './workflow.mjs'
import {acceptStep,stepFiles,startSeries,simulateTable,recordFiles,compareSweep} from './followup.mjs'
import {mkdir,mkdtemp, readFile, rm, writeFile, symlink, lstat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'

const entry = fileURLToPath(new URL('./cli.mjs', import.meta.url))
function cli(args, code=0) {
  const {status,stdout,stderr,error}=spawnSync(process.execPath,[entry,...args],{
    encoding:'utf8', windowsHide:true, timeout:30000, maxBuffer:8*1024*1024
  })
  if(error) throw error
  assert.equal(status,code,stdout.slice(0,240)+stderr.slice(0,240))
  return JSON.parse(code===1?stderr:stdout)
}

test('从空目录执行 sample → plan → verify → scan，检查磁盘文件并拒绝错版说明', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-cli-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const demo=join(dir,'四针 样板'), next=join(dir,'重新生成')
  const sample=cli(['sample','four','--out',demo])
  assert.equal(sample.contacts,4)
  assert.equal(sample.readback.length,1)
  const input=join(demo,sample.input), cards=join(demo,'cards')
  const original=await readFile(input)
  const args=['plan',input,'--map',join(cards,'pinmap.csv'),'--out',next]
  assert.match(cli(args,1).error,/--confirm-fixed 1=CH01,2=CH02/)
  assert.match(cli([...args,'--confirm-fixed','1=CH04,2=CH02'],1).error,/CH01/)
  const plan=cli([...args,'--confirm-fixed','1=CH01,2=CH02'])
  assert.equal(plan.id,sample.id)
  const verify=['verify',input,'--dir',next]
  const receipt=cli(verify)
  assert.equal(receipt.scanTable,'blank')
  assert.equal(receipt.ok,true)
  assert.deepEqual(receipt.readback,plan.readback)
  const scan=cli(['scan',input,'--dir',next,'--read',join(cards,'simulated.csv')],2)
  assert.equal(scan.healthy.status,'unique')
  assert.equal(scan.any.status,'ambiguous')
  assert.equal(scan.any.count,'3')
  assert.equal(scan.planId,plan.id)
  assert.equal(scan.review.assumed,'3')
  assert.deepEqual(cli(['scan',input,'--dir',next,'--read',join(cards,'simulated.csv'),
    '--repeat',join(cards,'simulated.csv')],2).repeat.status,'same-readings')
  assert.equal(scan.scan.source,sample.example.source)
  await writeFile(join(next,'README.txt'),'这是另一张板')
  assert.match(cli(verify,1).error,/README\.txt/)
  assert.deepEqual(await readFile(input),original)
})

test('scan --record 从原方案重算两次补测，报告和链条不一致时拒绝',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-replay-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const demo=join(dir,'四针')
  const info=cli(['sample','four','--out',demo])
  const source=await openSource(exampleFile())
  const rows=pickRows(source,source.board.pads,[1,2])
  const plan=await design(source,rows),map=pinCSV(source,rows)
  const fault={ids:[1,2,4,3],bad:2}
  let series=startSeries(plan,simulateTable(plan,fault))
  for(let i=0;i<2;i++)series=await acceptStep(series,map,await stepFiles(series,map,fault))
  const record=join(dir,'记录')
  const files=recordFiles(series,map)
  for(const [path,data]of files){
    await mkdir(dirname(join(record,path)),{recursive:true})
    await writeFile(join(record,path),data)
  }
  const args=['scan',join(demo,info.input),'--dir',join(demo,'cards'),'--record',record]
  const result=cli(args)
  assert.deepEqual(result.history.map(s=>s.after),['2','1'])
  assert.equal(result.any.examples[0].missing,2)
  assert.deepEqual(result.review.interruption.losses,[null,4,1])
  const changed=simulateTable(plan,{...fault,bad:1})
  for(const [path,data] of recordFiles(compareSweep(series,changed),map)){
    await writeFile(join(record,path),data)
  }
  const rejected=cli(args,2)
  assert.equal(rejected.repeat.status,'repeat-conflict')
  assert.equal(rejected.any,undefined)
  assert.equal(rejected.next,undefined)
  assert.equal(rejected.review,undefined)
  assert.match(cli([...args,'--repeat',join(record,'readings.csv')],1).error,/不一致/)
  assert.match(cli(['inspect',join(demo,info.input),'--repeat','file'],1).error,/--repeat/)
  assert.match(cli([...args,'--read','x'],1).error,/二选一/)
  await writeFile(join(record,'step-2','scan.csv'),files.get('step-1/scan.csv'))
  assert.match(cli(args,1).error,/编号已变/)
})

test('desktop 先校验原计划，不能把输出放进原工程、原自检板或指向它们的目录联接',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-path-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const demo=join(dir,'样板')
  const sample=cli(['sample','four','--out',demo])
  const input=join(demo,sample.input), cards=join(demo,'cards')
  const request=['desktop',input,'--dir',cards]
  if(process.platform==='win32'){
    for(const [i,protectedDir]of [join(demo,'source'),cards].entries()){
      const alias=join(dir,'junction-'+i)
      await symlink(protectedDir,alias,'junction')
      for(const base of [protectedDir,alias]){
        const folder=join(base,'禁止写入')
        const response=cli([...request,'--out',join(folder,'验收')],1)
        assert.match(response.error,/原工程目录以外|自检板目录之外/)
        await assert.rejects(lstat(folder),{code:'ENOENT'})
      }
    }
    for(const opt of [['--session','1'],['--select'],['--cli','other']])
      assert.match(cli([...request,'--out',join(dir,'不新建'),...opt],1).error,/自己新开的隐藏会话/)
  }
  const meta=JSON.parse(await readFile(join(cards,'plan.json'),'utf8'))
  meta.detected=42
  await writeFile(join(cards,'plan.json'),JSON.stringify(meta))
  const target=join(dir,'禁止写入')
  assert.match(cli([...request,'--out',target],1).error,/覆盖结果/)
  await assert.rejects(lstat(target),{code:'ENOENT'})
})
