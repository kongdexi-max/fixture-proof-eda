import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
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
  const plan=cli(['plan',input,'--map',join(cards,'pinmap.csv'),'--out',next])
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
  assert.equal(scan.scan.source,sample.example.source)
  await writeFile(join(next,'README.txt'),'这是另一张板')
  assert.match(cli(verify,1).error,/README\.txt/)
  assert.deepEqual(await readFile(input),original)
})
