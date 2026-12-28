import test from 'node:test'
import assert from 'node:assert/strict'
import {envelope,frameLens,project} from './lens.mjs'
import {header40} from './mirror.mjs'

const four={w:21.34,h:21.85,points:[[-7,4],[7,4],[-7,-4],[7,-4]].map(([x,y])=>({x,y}))}
const forty={w:54.356,h:28.194,points:header40().map(p=>({x:p.x-24.13,y:p.y+7.62}))}
const at=(yaw,tilt)=>({x:0,y:0,z:0,yaw,tilt})
const span=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)

test('近排比远排宽，正俯视下同一平面等距',()=>{
  for(const model of [four,forty]){
    const {w,h}=model
    const {distance}=envelope(model,'card',true)
    function row(y,tilt){
      return span(...[-w/2,w/2].map(x=>project({x,y,z:0},at(0,tilt),distance)))
    }
    assert.ok(row(-h/2,.7)>row(h/2,.7)*1.13)
    assert.equal(row(-h/2,0),row(h/2,0))
    assert.ok(Math.abs(row(-h/2,0)-w)<1e-9)
  }
})
test('三维板、夹具和针尖投影在旋转与窗口变化后仍有可见余量',()=>{
  for(const model of [four,forty])for(const view of ['fixture','card','source']){
    const hull=envelope(model,view,true)
    for(const [w,h]of [[306,338],[355,287],[470,399],[805,430],[1100,482]]){
      for(let i=0;i<24;i++)for(const tilt of [0,.24,.71,1.02,1.37]){
        const pose=at(i*Math.PI/12,tilt)
        const lens=frameLens(hull,pose,w,h)
        for(const p of hull.corners){
          const q=project(p,pose,hull.distance)
          const x=w/2+q.x/lens.scale-lens.dx,y=h/2-q.y/lens.scale-lens.dy
          assert.ok(q.depth>0 && x>12 && x<w-12 && y>12 && y<h-12)
        }
      }
    }
  }
})
test('窗口宽高变化不改变近远比或工程尺寸',()=>{
  const hull=envelope(forty,'fixture')
  const pose=at(.29,.72)
  const screen=(p,fit)=>{
    const q=project(p,pose,hull.distance)
    return {x:q.x/fit.scale-fit.dx,y:q.y/fit.scale+fit.dy}
  }
  function ratio(w,h){
    const fit=frameLens(hull,pose,w,h)
    const row=i=>[0,19].map(k=>screen({...forty.points[i+k],z:7.59},fit))
    return span(...row(20))/span(...row(0))
  }
  assert.ok(Math.abs(ratio(305,376)-ratio(804,412))<1e-12)
  assert.ok(ratio(805,430)>1)
})
