import test from 'node:test'
import assert from 'node:assert/strict'
import {exampleFile,openSource,pickRows} from './workflow.mjs'
import {prepareOrder} from './workorder.mjs'
import {checkPreference} from './preference.mjs'

async function prepare(which='four'){
  const source=await openSource(exampleFile(which))
  const rows=pickRows(source,source.board.pads,which==='four'?[1,2]:[])
  const order=await prepareOrder(source,rows,{text:'每换一次板都得重新定位，少换板更重要。'})
  const reply=(choice,priority)=>JSON.stringify({ticket:order.ticket,choice,priority})
  return {order,rows,reply}
}

test('W01 反例，模型按排查失联选了两块板，操作者确认少换板后独立算回一块',async()=>{
  const {order,reply}=await prepare()
  const advice=reply(2,3)
  for(const k of [null,0,undefined,1.5,4,'3',false]){
    const r=checkPreference(order,advice,k)
    assert.equal(r.status,'confirm')
    assert.equal(r.proposed,3)
    assert.equal(r.approved,null)
  }
  const corrected=checkPreference(order,advice,1)
  assert.equal(corrected.status,'corrected')
  assert.equal(corrected.review.choice.rounds,2)
  assert.equal(corrected.approved.rounds,1)
  assert.equal(corrected.approved.number,1)
  assert.equal(checkPreference(order,advice,3).status,'agreed')
  assert.equal(checkPreference(order,advice,3).approved.number,2)
})

test('同一方案也能有不同偏好，澄清、无效、旧票和针表变化不能转成确认',async()=>{
  const {order,rows,reply}=await prepare('forty')
  const advice=reply(3,1)
  const same=checkPreference(order,advice,2)
  assert.equal(same.status,'corrected')
  assert.equal(same.approved.number,3)
  const stronger=checkPreference(order,advice,3)
  assert.equal(stronger.approved.number,4)
  for(const s of [reply(0,0),reply(0,3),reply(1,1),reply(4,1),
    advice.replace(order.ticket,order.ticket[0]==='0'?'111111111111':'000000000000'),'','{bad json}']){
    assert.equal(checkPreference(order,s,1).approved,null)
  }
  rows[0].channel='new'
  assert.equal(checkPreference(order,advice,1).approved,null)
})
