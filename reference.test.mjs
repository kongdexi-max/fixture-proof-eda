// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openSource,exampleFile,pickRows,design,exportPlan} from './workflow.mjs'
import {datumHTML} from './datum.mjs'
import {sceneSheet,readReference,traceGeometry,containsPad,hitPads} from './reference.mjs'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' vs '+y)
const segment={startX:0,startY:0,endX:100,endY:100,width:12,netName:'TEST_NET',layerId:1}
const line=(type,data,id=type,ticket=2000)=>JSON.stringify({type,ticket,id})+'||'+JSON.stringify(data)+'|\n'
async function setup(){
  const f=exampleFile('four')
  f.pcbText+=line('LINE',segment)+line('LINE',{...segment,layerId:16},'mechanical')+
    line('ARC',{...segment,angle:-45,layerId:2})+line('ARC',{...segment,angle:0},'bad')+
    line('LINE',{...segment,endX:500},'retired')+line('LINE',null,'retired',2001)+
    line('VIA',{centerX:100,centerY:50,viaType:'NORMAL',holeDiameter:12,viaDiameter:20})+
    line('VIA',{centerX:200,centerY:50,viaType:'BLIND',holeDiameter:12,viaDiameter:20},'hidden')
  const source=await openSource(f)
  const layers=await readReference(source,f.pcbText)
  return {source,layers,text:f.pcbText}
}

test('同面走线遵循最新票据，跳过机械层、无效弧和盲孔',async()=>{
  const {source,layers,text}=await setup()
  const top=layers.top.paths.filter(t=>t.net==='TEST_NET')
  assert.equal(top.length,1)
  assert.equal(layers.bottom.paths.length,1)
  assert.equal(layers.top.vias.length,1)
  near(top[0].w,12*.0254)
  near(top[0].u,2.54)
  near(layers.bottom.paths[0].sweep,-Math.PI/4)
  near(layers.top.vias[0].inner,6*.0254)
  await assert.rejects(readReference(source,text+'\n'),/当前工程不符/)
})

test('圆弧在工程坐标中逆时针为正，跨越半圆仍精确终止，不虚连退化弧',()=>{
  for(const angle of [-315,-180,-90,45,90,180,315]){
    const t=traceGeometry({...segment,angle},true)
    near(t.cx+t.r*Math.cos(t.start),t.x)
    near(t.cy+t.r*Math.sin(t.start),t.y)
    near(t.cx+t.r*Math.cos(t.start+t.sweep),t.u)
    near(t.cy+t.r*Math.sin(t.start+t.sweep),t.v)
    if(angle===90){near(t.cx,0);near(t.cy,2.54)}
  }
  for(const angle of [undefined,0,.009,360,-360,Infinity])
    assert.equal(traceGeometry({...segment,angle},true),undefined)
  assert.equal(traceGeometry({...segment,startY:NaN}),undefined)
})

test('定位图和自检板不包含原工程背景走线数据',async()=>{
  const {source,layers,text}=await setup()
  const pads=source.board.pads
  const pins=pads.map((x,i)=>({...x,id:i+1}))
  const sheet=sceneSheet(layers.top,pins)
  assert.equal(sheet.pins.length,4)
  assert.throws(()=>sceneSheet(layers.top,[{...pins[0],x:30}]),/坐标不符/)
  const rows=pickRows(source,pads,[1,2]),plan=await design(source,rows,{face:'top'})
  assert.doesNotMatch(await datumHTML(source,plan,text),/TEST_NET/)
  for(const [name,data] of await exportPlan(source,rows,plan))
    if(name.endsWith('.epcb2'))assert.doesNotMatch(data,/TEST_NET/)
})

test('旋转矩形、椭圆、长圆按实际轮廓命中，重叠焊盘不自动代选',()=>{
  const p={key:'P',x:3,y:5,size:{shape:'矩形',w:2,h:1,angle:90,draw:true}}
  assert.equal(containsPad(p,3.4,5.9),true)
  assert.equal(containsPad(p,3.7,5),false)
  const q={...p,key:'Q',size:{...p.size,shape:'椭圆'}}
  assert.equal(containsPad(q,3.4,5.9),false)
  const r={...p,key:'R',size:{...p.size,shape:'长圆'}}
  assert.equal(containsPad(r,3.4,5.75),true)
  assert.equal(containsPad(r,3.4,5.9),false)
  const layer={pads:new Map([p,q,r].map(x=>[x.key,x]))}
  assert.deepEqual(hitPads(layer,null,3,5,0),[p,q,r])
  assert.deepEqual(hitPads(layer,new Set(['R']),3,5,0),[r])
  assert.deepEqual(hitPads(layer,null,5,6,.1),[])
})
