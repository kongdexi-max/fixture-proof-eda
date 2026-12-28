// SPDX-License-Identifier: MIT
import * as THREE from 'three'

// One indexed mesh, not a textured screenshot. Line width and drill diameters
// stay in real mm at any zoom. Selection affects colour only.
const tau=2*Math.PI
const paint=hex=>new THREE.Color(hex).toArray()
const track=paint(0xb1cbbd),land=paint(0x928766),hole=paint(0xe7e6dc)
const via=paint(0x8caa99),emphasis=paint(0x18785e)
const memo=new WeakMap()

function build(layer){
  const vertices=[],triangles=[],colours=[],nets=new Map()
  let colour=track
  function point(x,y){
    const id=vertices.length/3
    vertices.push(x-layer.cx,y-layer.cy,.014)
    colours.push(...colour)
    return id
  }
  function mark(net,from){
    if(!net||typeof net!=='string')return
    if(!nets.has(net))nets.set(net,[])
    nets.get(net).push([from,colours.length])
  }
  function fan(x,y,n,xy){
    const k=point(x,y)
    for(let i=0;i<n;i++){
      const v=point(...xy(i))
      triangles.push(k,v,k+1+(i+1)%n)
    }
  }
  function circle(x,y,r,n=14){
    fan(x,y,n,i=>[x+Math.cos(i*tau/n)*r,y+Math.sin(i*tau/n)*r])
  }
  function trace(t){
    const {x,y,u,v,w}=t,b=w/2
    const segments=t.sweep?Math.max(2,Math.min(360,Math.ceil(Math.abs(t.sweep)*
      Math.max(10,Math.sqrt(t.r/.064))))):1
    const theta=Math.atan2(v-y,u-x)+Math.PI/2
    for(let i=0;i<=segments;i++){
      const a=t.sweep?t.start+t.sweep*i/segments:theta,c=Math.cos(a),s=Math.sin(a)
      const X=i===0?x:i===segments?u:t.cx+t.r*c,Y=i===0?y:i===segments?v:t.cy+t.r*s
      const k=point(X+b*c,Y+b*s)
      point(X-b*c,Y-b*s)
      if(i)triangles.push(k-2,k-1,k,k-1,k+1,k)
    }
    circle(x,y,b,10);circle(u,v,b,10)
  }
  function pad(p){
    const {x,y,size:d}=p
    if(!d?.draw){
      trace({x:x-.16,y,u:x+.16,v:y,w:.065})
      trace({x,y:y-.16,u:x,v:y+.16,w:.065})
      return
    }
    const a=d.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
    const local=(u,v)=>[x+c*u-s*v,y+s*u+c*v]
    const u=d.w/2,v=d.h/2
    if(d.shape==='矩形')fan(x,y,4,i=>local(i===1||i===2?u:-u,i<2?-v:v))
    else if(d.shape==='长圆'){
      const r=Math.min(u,v)
      fan(x,y,34,i=>{
        const end=i<17?1:-1
        const angle=(i%17)*Math.PI/16+(i<17?0:Math.PI)-(u>v?Math.PI/2:0)
        return local(end*(u-r)+r*Math.cos(angle),end*(v-r)+r*Math.sin(angle))
      })
    }else fan(x,y,32,i=>local(u*Math.cos(i*tau/32),v*Math.sin(i*tau/32)))
  }
  for(const t of layer.paths){
    const first=colours.length
    trace(t);mark(t.net,first)
  }
  colour=via
  for(const v of layer.vias){
    const first=colours.length
    circle(v.x,v.y,v.outer);mark(v.net,first)
  }
  colour=land
  for(const p of layer.pads.values()){
    const first=colours.length
    pad(p);mark(p.net,first)
  }
  colour=hole
  for(const v of layer.vias)circle(v.x,v.y,v.inner)
  for(const p of layer.pads.values())if(p.hole?.round&&p.hole.centered)circle(p.x,p.y,p.hole.w/2,32)
  const geometry=new THREE.BufferGeometry()
  geometry.setIndex(triangles)
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
  const tint=new THREE.Float32BufferAttribute(colours,3)
  geometry.setAttribute('color',tint)
  const base=tint.array.slice()
  let previous
  function select(net){
    if(net===previous)return
    for(const [start,end] of nets.get(previous)||[])tint.array.set(base.subarray(start,end),start)
    for(const [start,end] of nets.get(net)||[])
      for(let i=start;i<end;i+=3)tint.array.set(emphasis,i)
    tint.needsUpdate=true
    previous=net
  }
  return {geometry,select}
}

export function drawReference(group,layer){
  if(!memo.has(layer))memo.set(layer,build(layer))
  const {geometry,select}=memo.get(layer)
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({
    vertexColors:true,side:THREE.DoubleSide,transparent:true,depthWrite:false}))
  mesh.renderOrder=1
  // Separate board-space picking avoids raycasting the entire trace layer.
  mesh.raycast=()=>{}
  group.add(mesh)
  return select
}
