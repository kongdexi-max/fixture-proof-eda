import test from 'node:test'
import assert from 'node:assert/strict'
import {CatmullRomCurve3,Vector3} from 'three'
import {measureFour,flatInstrument,jackX,jackY,dial,leadRoute,meterFrame,meterPose} from './inspection.mjs'
import {envelope,frameLens,project} from './lens.mjs'
import {remapPairs} from './mirror.mjs'

const yes=[[1,3],[2,4]],no=[[1,4],[2,3]]

test('四针试验分开记录板上接线和测试机读数，改线不改板',()=>{
  for(const [good,fixed,actual,seen,pass] of [
    [false,false,no,yes,true],[false,true,no,no,false],
    [true,false,yes,no,false],[true,true,yes,yes,true]
  ]){
    const trial=measureFour(good,fixed)
    assert.deepEqual(trial.dut,actual)
    assert.deepEqual(trial.wiring,fixed?[1,2,3,4]:[1,2,4,3])
    assert.deepEqual(trial.reading,seen)
    assert.equal(trial.passes,pass)
    assert.ok(flatInstrument(trial).includes('>'+ (pass?'合格':'不合格')+'</text>'))
  }
})

test('自检板六种接法，俯视仪表与换位后的读数相同，无读数时不得判合格',()=>{
  const {wiring}=measureFour(false,false)
  for(const [a,b,x,y] of [[1,2,1,2],[1,3,1,4],[1,4,1,3],[2,3,2,4],[2,4,2,3],[3,4,3,4]]){
    const scan=remapPairs([[a,b]],wiring)
    assert.deepEqual(scan,[[x,y]])
    const view=flatInstrument({wiring,scan})
    assert.ok(view.includes('>'+x+' — '+y+'</text>'))
    assert.doesNotMatch(view,/合格|rewire/)
  }
  assert.match(flatInstrument({wiring,scan:[]}),/待连接/)
})

const fixture={w:840*.0254,h:860*.0254,
  points:[[-300,130],[300,130],[-300,-220],[300,-220]].map(([x,y])=>({x:x*.0254,y:y*.0254}))}
const front=-fixture.h/2-2.95
function cable(id,wiring,t){
  return leadRoute(id,wiring[id-1],t,fixture.points[id-1].x,front)
}

test('来回换线时先脱离插座，再越过另一根线，最后插入目标孔',()=>{
  for(const fixed of [false,true]){
    const {wiring}=measureFour(false,fixed)
    const next=measureFour(false,!fixed).wiring
    for(const id of [3,4]){
      for(const [t,channel] of [[0,wiring[id-1]],[1,next[id-1]]]){
        const {head}=cable(id,wiring,t)
        assert.ok(Math.hypot(head.x-jackX(channel),head.y-jackY,head.z-dial.z)<1e-8)
      }
    }
    for(let i=0;i<=60;i++){
      const paths=[3,4].map(id=>{
        const {head,path}=cable(id,wiring,i/60)
        const near=Math.min(...[3,4].map(n=>Math.hypot(head.x-jackX(n),head.y-jackY)))
        if(near>.1)assert.ok(head.z-dial.z>2.75,'金属插针尚未拔出')
        return new CatmullRomCurve3(path.map(p=>new Vector3(...p))).getPoints(90)
      })
      for(const a of paths[0]){
        assert.ok(a.z-.495>=-3.81)
        for(const b of paths[1])assert.ok(a.distanceToSquared(b)>1,'两根绝缘线发生穿插')
      }
      for(const b of paths[1])assert.ok(b.z-.495>=-3.81)
    }
  }
})

test('开场与换位时，整块板、仪表和导线留在手机和桌面取景范围内',()=>{
  const hull=meterFrame(envelope(fixture,'fixture',true))
  for(const [w,h] of [[350,220],[810,424],[1024,630]]){
    const pose=meterPose()
    const fit=frameLens(hull,pose,w,h)
    function inside(p){
      const q=project(p,pose,hull.distance)
      assert.ok(Math.abs(q.x/fit.scale-fit.dx)*1.07<w/2)
      assert.ok(Math.abs(q.y/fit.scale+fit.dy)*1.07<h/2)
    }
    hull.corners.forEach(inside)
    for(let i=0;i<=16;i++)for(const id of [3,4]){
      const {head,path}=cable(id,[1,2,4,3],i/16)
      inside({...head,z:head.z+2.6})
      for(const [x,y,z] of path)inside({x,y,z})
    }
  }
})
