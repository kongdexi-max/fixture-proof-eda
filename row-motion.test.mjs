import test from 'node:test'
import assert from 'node:assert/strict'
import {headerRows,couplingAt,withCouplers} from './row-motion.mjs'
import {header40} from './mirror.mjs'
import {envelope,frameLens,project} from './lens.mjs'
import {frame} from './card.mjs'

const mil=0.0254
const coords=header40().map(({id,x,y})=>({id,x:Math.round(x/mil),y:Math.round(y/mil)}))
const {cx,top,bottom,path}=frame(coords,'FP_12345678_A')
const model={w:path[3]*mil,h:path[4]*mil,points:coords.map(p=>({
  id:p.id,x:(p.x-cx)*mil,y:(p.y-(top+bottom)/2)*mil
}))}
const layout=headerRows(model.points)
const hull=withCouplers(envelope(model,'fixture'),layout)

test('丝印边距不对称，互换前后每个插孔与实际探针同心',()=>{
  assert.ok(Math.abs(layout.rows[0]+layout.rows[1])>2)
  for (const reversed of [false,true])for (const progress of [.16,.85]){
    const final=progress>.5, flipped=final?reversed:!reversed
    const {places}=couplingAt(layout.rows,reversed,progress)
    for(const {id,x,y} of model.points){
      const channel=flipped?41-id:id
      const row=channel<=20?0:1, column=row===0?channel-1:40-channel
      assert.ok(Math.abs(x-layout.columns[column])<1e-6)
      assert.ok(Math.abs(y-places[row].y)<1e-6)
      assert.equal(places[row].z,7.62)
    }
  }
  assert.equal(headerRows(model.points.slice(1)),null)
  assert.equal(headerRows(model.points.map(p=>p.id===38?{...p,x:p.x+1}:p)),null)
})

test('抬起前保留原线序，换排中没有读数，完全落座后才切换线序',()=>{
  for(const flipped of [false,true]){
    for(const t of [0,.16])assert.equal(couplingAt(layout.rows,flipped,t).coupled,!flipped)
    for(const t of [.161,.3,.5,.7,.829])assert.equal(couplingAt(layout.rows,flipped,t).coupled,null)
    for(const t of [.83,.86,1])assert.equal(couplingAt(layout.rows,flipped,t).coupled,flipped)
  }
})

test('插头离开针尖才横移，交错时上下分离，旋转后取景仍容纳抬起的插头',()=>{
  for(const flipped of [false,true])for(let i=0;i<=1000;i++){
    const {places:[a,b],blend}=couplingAt(layout.rows,flipped,i/1000)
    assert.ok(blend>=-1e-12&&blend<=1+1e-12)
    if(Math.abs(a.y-b.y)<=3.5)assert.ok(a.z-b.z>3.6)
    for(const pos of [a,b])if(!layout.rows.some(y=>Math.abs(y-pos.y)<1e-6))
      assert.ok(pos.z-.61>7.59)
  }
  for(const [w,h] of [[306,275],[476,408],[805,430]])
    for(const tilt of [0,.37,.82,1.37])for(let i=0;i<24;i++){
      const pose={x:0,y:0,z:1.35,yaw:i*Math.PI/12,tilt}
      const f=frameLens(hull,pose,w,h)
      for(const p of hull.corners){
        const q=project(p,pose,hull.distance)
        const X=w/2+q.x/f.scale-f.dx,Y=h/2-q.y/f.scale-f.dy
        assert.ok(q.depth>0 && X>12 && X<w-12 && Y>12 && Y<h-12)
      }
    }
})
