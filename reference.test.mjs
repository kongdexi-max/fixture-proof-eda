// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {openSource,exampleFile,pickRows,design,exportPlan} from './workflow.mjs'
import {datumHTML} from './datum.mjs'
import {sceneSheet,readReference,traceGeometry,containsPad,hitPads,previewPoint} from './reference.mjs'

const near=(x,y)=>assert.ok(Math.abs(x-y)<1e-9,x+' vs '+y)
test('只把原板坐标投到匹配的嘉立创画布，不套用自检板的背面镜像',()=>{
  const h3={x:136.0074623,y:-74.93},c101={x:138.799976,y:-9,side:'bottom'}
  const ra={left:3813.6013175462335,right:6329.062930085702,bottom:-4023.505349797023,top:-1948.0794025710418}
  const kb={left:5414.064956858994,right:5566.071034413994,bottom:-404.0752811375001,top:-278.6599872125}
  // Centres read independently on the raw 4.1.140 captures, before the web overlay.
  for(const [pad,view,x,y] of [[h3,ra,679,442],[c101,kb,368,552]]){
    for(const scale of [1,2]){
      const p=previewPoint(pad,view,1109*scale,915*scale)
      assert.ok(Math.abs(p.x*1109-x)<1&&Math.abs(p.y*915-y)<1)
    }
  }
  for(const bad of [undefined,{}, {...ra,left:ra.right}, {...ra,top:NaN}, {...ra,left:5500}, {...ra,bottom:0}])
    assert.equal(previewPoint(h3,bad,1109,915),null)
  for(const [w,h] of [[1090,915],[0,0],[915,1109],[1109,Infinity]])
    assert.equal(previewPoint(h3,ra,w,h),null)
  assert.equal(previewPoint({x:null,y:-10},ra,1109,915),null)
})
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

test('点中选区外的真实焊盘，不得回退到相邻的选区内焊盘',async()=>{
  const file=exampleFile('four')
  file.pcbText=file.pcbText.split('\n').map(line=>{
    if(!/^\{"type":"(?:PAD|COMPONENT)"/.test(line))return line
    const [head,body]=line.split('||')
    const v=JSON.parse(body.slice(0,-1))
    if(JSON.parse(head).type==='PAD')Object.assign(v.defaultPad,{width:10,height:10})
    else{v.layerId=2;if(v.x===900&&v.y===-275)v.x=313}
    return head+'||'+JSON.stringify(v)+'|'
  }).join('\n')
  const source=await openSource(file)
  const {bottom}=await readReference(source,file.pcbText)
  const [one,two,three]=[...bottom.pads.values()]
  const only=new Set([one.key,three.key])
  assert.deepEqual(hitPads(bottom,null,7.845,-6.985,0),[two])
  assert.deepEqual(hitPads(bottom,only,7.845,-6.985,.25),[])
  assert.deepEqual(hitPads(bottom,only,7.62,-6.985,.25),[one])
  assert.deepEqual(hitPads(bottom,only,7.48,-6.985,.25),[one])
  assert.deepEqual(hitPads(bottom,only,7.48,-6.985,0),[])
})
