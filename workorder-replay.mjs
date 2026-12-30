// Offline only. Cross-check fixed inputs and all grading fields, without a model or API key.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {questions,score} from './workorder-bench.mjs'
// These 24 historical records pin the original verifier byte for byte.
import {prepareOrder,reviewOrder} from './workorder-v1.mjs'
import {digest} from './workflow.mjs'

const banks=[
  ['workorder-local.jsonl',['Qwen3.5-0.8B-Q8_0.gguf','internlm2_5-1_8b-chat-q4_k_m.gguf']],
  ['workorder-mimo.jsonl',['mimo-v2.6-pro','mimo-v2.6-flash']]
]
const rates=new Map([['mimo-v2.6-pro',[3,6]],['mimo-v2.6-flash',[1,2]]])
const items=await questions(prepareOrder)
const sourceSha256=await digest(await readFile(new URL('./workorder-v1.mjs',import.meta.url)))
let replayed=0,withoutBody=0,microYuan=0
for (const [bank,models] of banks) {
  const parsed=(await readFile(new URL(bank,import.meta.url),'utf8')).trim().split('\n').map(JSON.parse)
  assert.equal(parsed.length,items.length*models.length)
  for (const model of models) {
    let correct=0,explicit=0,accepted=0
    for(const item of items){
      const {id,order}=item
      const rows=parsed.filter(x=>x.id===id && x.model===model)
      assert.equal(rows.length,1)
      const row=rows[0]
      assert.match(row.ticket,/^\d{12}$/)
      assert.equal(row.board,item.board)
      assert.equal(row.sourceSha256,sourceSha256)
      assert.equal(await digest(row.prompt),row.promptSha256)
      assert.equal(row.prompt,order.prompt.replaceAll(order.ticket,row.ticket))
      assert.deepEqual(row.expected,item.expected)
      assert.deepEqual(row.options,order.options)
      assert.deepEqual(row.feasible,order.feasible)
      if (rates.has(model)) {
        assert.equal(row.http,200)
        const [a,b]=rates.get(model)
        assert.equal(row.microYuan,row.inputTokens*a+row.outputTokens*b)
        microYuan+=row.microYuan
      }
      // Only the retained protocol can be re-graded. Rows without a retained
      // body are counted as failures, never reconstructed or called successful.
      if (row.raw===null) {
        assert.equal(row.review,'rejected')
        assert.equal(row.correct,false)
        assert.equal(row.strict,false)
        withoutBody++
        continue
      }
      assert.equal(typeof row.raw,'string')
      if (row.matched) assert.equal(JSON.parse(row.raw).ticket,row.ticket)
      const rebound=row.matched ? row.raw.replace('"'+row.ticket+'"','"'+order.ticket+'"') : row.raw
      const calculated=score(item,rebound,row.finish,reviewOrder)
      for(const [k,value] of Object.entries(calculated)) assert.deepEqual(row[k],value,model+' '+id+' '+k)
      if (calculated.correct) {correct++;if(item.expected.choice!==0)explicit++}
      if (calculated.review==='review') accepted++
      replayed++
    }
    console.log(model,{correct,explicit,accepted})
  }
}
console.log({replayed,withoutBody,microYuan})
