// Offline replay. No API key, network, previous checkout, or npm install required.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {advise, evaluate, cases} from './advise.mjs'

const path=name=>new URL(name,import.meta.url)
const text=name=>readFileSync(path(name),'utf8')
const rows=name=>text(name).trim().split(/\r?\n/).map(line=>JSON.parse(line))
const original=rows('model-results.jsonl').filter(r=>r.version==='37c7252')
const later=['deepseek-flash','deepseek-v4-pro'].flatMap(id=>{
  const obs=rows(id+'.jsonl')
  assert.equal(obs.length,48)
  for(const r of obs) {
    assert.equal(r.provider,'deepseek')
    assert.equal(r.model,id)
    assert.equal(r.served,id)
    assert.equal(r.http,200)
    assert.equal(r.finish,'stop')
    assert.equal(r.raw.trim(),r.replied)
    assert.match(r.replied,/^[A-D]$/)
  }
  return obs
})
assert.equal(original.length,336)
const hashes=new Map()
for(const {id} of cases) for(let rotate=0;rotate<4;rotate++){
  const q=await advise({id,rotate})
  assert.equal(q.status,'preview')
  const hash=createHash('sha256').update(q.prompt).digest('hex')
  assert.equal(hash,q.input_sha256)
  hashes.set(id+'/'+rotate,hash)
}
assert.equal(hashes.size,48)
const all=original.concat(later)
const summary=[]
const models=[...new Set(all.map(r=>r.model))]
assert.equal(models.length,9)
for(const model of models){
  const block=all.filter(r=>r.model===model)
  assert.equal(block.length,48)
  const seen=new Set()
  for(const row of block){
    const {id,rotate,replied:reply}=row
    const k=id+'/'+rotate
    assert.ok(hashes.has(k)&&!seen.has(k))
    seen.add(k)
    assert.equal(row.input_sha256,hashes.get(k))
    const current=evaluate({id,rotate,reply})
    assert.equal(row.pass,current.pass)
    assert.equal(row.expected,current.expected)
    assert.equal(row.status,reply===null?'http_error':current.status)
  }
  const p=spawnSync(process.execPath,[fileURLToPath(path('benchmark.mjs')),'--replay'],{
    input:block.map(r=>JSON.stringify(r)).join('\n')+'\n',encoding:'utf8',timeout:15000,windowsHide:true
  })
  assert.equal(p.status,0,p.stderr)
  const grade=JSON.parse(p.stdout)
  const order=id=>block.filter(r=>r.id===id).sort((a,b)=>a.rotate-b.rotate).map(r=>r.replied??'-').join(' ')
  summary.push({model,correct:grade.correct,valid:grade.valid,all4:grade.allCorrect,M09:order('M09'),M06:order('M06')})
}
const byModel=(a,b)=>a.model<b.model?-1:a.model>b.model?1:0
assert.deepEqual(summary.sort(byModel),JSON.parse(text('joint-expected.json')).sort(byModel))
for(const r of summary) console.log(r.model+'  '+r.correct+'/48  四序全对 '+r.all4+'/12  M09 '+r.M09+'  M06 '+r.M06)
const declared=['mimo-v2.6-pro','Qwen3.5-0.8B-Q8_0','internlm2_5-1_8b-chat-q4_k_m','deepseek-flash','deepseek-v4-pro']
for(const model of declared)assert.equal(summary.find(r=>r.model===model)?.M09,'C B A D')
console.log('已重建 '+hashes.size+' 份题面，复核 '+all.length+' 条历史记录。申报的 4 家厂商均通过 M09 四种顺序。')
console.log('离线回放，未请求任何模型。单题通过不代表整套题全部正确。')
