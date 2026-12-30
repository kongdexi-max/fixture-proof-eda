import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {publicCase,replayExample} from './case-replay.mjs'
import {exampleFile,openSource,pickRows,digest} from './workflow.mjs'
import {prepareOrder,reviewOrder} from './workorder.mjs'

const records=(await readFile(new URL('./workorder-mimo.jsonl',import.meta.url),'utf8')).trim().split('\n').map(JSON.parse)
const row=publicCase(records)

test('only the single published W01 Flash exchange can be replayed',async()=>{
  assert.equal(row.ticket,'942123361861')
  assert.equal(row.sourceSha256,await digest(await readFile(new URL('./workorder-v1.mjs',import.meta.url))))
  assert.throws(()=>publicCase(records.filter(x=>x!==row)))
  assert.throws(()=>publicCase([...records,row]))
  const prompt=row.prompt.replace('少换板更重要','少接线更重要')
  for(const patch of [
    {prompt,promptSha256:await digest(prompt)},{raw:row.raw.replace('2,','1,')},
    {board:'forty'},{ticket:'941000000000'},{raw:row.raw+'<b>'},{http:429},{finish:'length'},
    {model:'mimo-v2.6-pro'},{options:{...row.options,requireLoss:true}}
  ])await assert.rejects(replayExample({...row,...patch}))
})

test('replay uses the same planner, and never authorizes a current order',async()=>{
  const s=await openSource(exampleFile('four'))
  const order=await prepareOrder(s,pickRows(s,s.board.pads,[1,2]),{text:row.options.text})
  const before=JSON.stringify(row)
  const {requested,proposed}=await replayExample(row)
  assert.equal(JSON.stringify(row),before)
  assert.equal(reviewOrder(order,row.raw).status,'rejected')
  assert.equal(reviewOrder(order,JSON.stringify({ticket:order.ticket,choice:1,priority:1})).status,'review')
  assert.deepEqual(requested.rounds,[[[1,3]]])
  assert.deepEqual(proposed.rounds,[[[1,2]],[[1,3],[2,4]]])
  assert.equal(requested.lossSolved,0)
  assert.equal(proposed.lossSolved,4)
})

test('all five contact states match a separate enumeration of the 10 physical hypotheses',async()=>{
  const {requested,proposed}=await replayExample(row)
  for(const {rounds,scenarios} of [requested,proposed]){
    const positions=[null,1,2,3,4]
    assert.deepEqual(scenarios.map(c=>c.missing),positions)
    for(const {missing,readings,count,possibleMissing} of scenarios){
      const read=(lost,map)=>rounds.map(pairs=>pairs.filter(([a,b])=>a!==lost&&b!==lost)
        .map(([a,b])=>[map[a-1],map[b-1]].sort().join('-')).sort().join(','))
      const normal=[1,2,3,4],target=read(missing,normal)
      assert.deepEqual(readings.map(r=>r.map(p=>p.join('-')).join(',')),target)
      const matches=[]
      for(const lost of positions)for(const map of [normal,[1,2,4,3]])
        if(JSON.stringify(read(lost,map))===JSON.stringify(target))matches.push(lost)
      assert.equal(String(matches.length),count)
      assert.deepEqual([...new Set(matches)],possibleMissing)
    }
  }
  assert.deepEqual(requested.scenarios[3],{missing:3,readings:[[]],count:'4',possibleMissing:[1,3]})
  assert.deepEqual(proposed.scenarios[3],{missing:3,readings:[[[1,2]],[[2,4]]],count:'1',possibleMissing:[3]})
})
