// SPDX-License-Identifier: MIT
// Native PCB drawing context. Only the chosen outer face is shown, in
// original component-side coordinates. Never infer net continuity from it.
import {boardReference} from './datum.mjs'
import {eligible} from './workflow.mjs'
const mil=.0254
const mm=n=>n*mil
const finite=(...xs)=>xs.every(Number.isFinite)
const positive=n=>Number.isFinite(n)&&n>0

// The renderer returns a full PCB viewport in mil. Never use mirrored
// self-test coordinates here or project to a cropped / stretched picture.
export function previewPoint(pad,view,width,height){
  const {left,right,top,bottom}=view||{}
  if(!finite(pad?.x,pad?.y,left,right,top,bottom)||right<=left||top<=bottom||
    !positive(width)||!positive(height))return null
  const w=right-left,h=top-bottom
  if(!finite(w,h)||Math.abs(w/h*height-width)>1)return null
  const x=(pad.x/mil-left)/w,y=(top-pad.y/mil)/h
  return x>0&&x<1&&y>0&&y<1?{x,y}:null
}

// https://prodocs.lceda.cn/cn/format/primitives/pcb/arc/
// A signed sweep runs CCW in board space. Keep the same endpoints for
// straight and round traces; do not replace invalid arcs with chords.
export function traceGeometry(d,arc=false){
  if(!finite(d.startX,d.startY,d.endX,d.endY)||!positive(d.width))return
  const x=mm(d.startX),y=mm(d.startY),u=mm(d.endX),v=mm(d.endY)
  const trace={x,y,u,v,w:mm(d.width),net:d.netName||''}
  if(!arc)return trace
  if(!Number.isFinite(d.angle)||Math.abs(d.angle)<.01||Math.abs(d.angle)>359.99||(x===u&&y===v))return
  const sweep=d.angle*Math.PI/180
  const k=.5/Math.tan(sweep/2)
  const cx=(x+u)/2-(v-y)*k,cy=(y+v)/2+(u-x)*k
  const r=Math.hypot(x-cx,y-cy)
  if(!finite(cx,cy,r)||!(r>0))return
  return {...trace,cx,cy,r,start:Math.atan2(y-cy,x-cx),sweep}
}

export async function readReference(source,pcbText){
  const {hash,pads,holes,frame,lines,arcs,vias}=await boardReference(source,pcbText)
  const all=source.board.pads.filter(p=>eligible(p,'top')||eligible(p,'bottom'))
  // Bound only the viewport when the outline is missing. Never invent a PCB edge.
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  for(const p of all){
    left=Math.min(left,p.x);right=Math.max(right,p.x)
    bottom=Math.min(bottom,p.y);top=Math.max(top,p.y)
  }
  const cx=frame?frame.x+frame.w/2:all.length?(right+left)/2:0
  const cy=frame?frame.y-frame.h/2:all.length?(top+bottom)/2:0
  const w=2*Math.max(4,frame?.w/2||0,cx-left,right-cx)+5
  const h=2*Math.max(4,frame?.h/2||0,cy-bottom,top-cy)+5
  const shared={hash,holes,frame,cx,cy,w,h,vias:[]}
  const sides={top:{...shared,face:'top',paths:[],pads:new Map()},
    bottom:{...shared,face:'bottom',paths:[],pads:new Map()}}
  for(const [rows,arc] of [[lines,false],[arcs,true]]){
    for(const {data:d} of rows.values()){
      const side=d.layerId===1?sides.top:d.layerId===2?sides.bottom:null
      if(!side)continue
      const path=traceGeometry(d,arc)
      if(path)side.paths.push(path)
    }
  }
  for(const {data:d} of vias.values()){
    if(d.viaType!=='NORMAL'||!finite(d.centerX,d.centerY)||!positive(d.viaDiameter)||
       !positive(d.holeDiameter)||d.holeDiameter>=d.viaDiameter)continue
    shared.vias.push({x:mm(d.centerX),y:mm(d.centerY),outer:mm(d.viaDiameter)/2,inner:mm(d.holeDiameter)/2,net:d.netName||''})
  }
  for(const p of all){
    const {size,hole}=pads.get(p.key)
    const detail={key:p.key,x:p.x,y:p.y,size,hole,net:p.net,label:p.ref+'.'+p.pin,line:p.line}
    for(const side of Object.values(sides))if(eligible(p,side.face))side.pads.set(p.key,detail)
  }
  return sides
}

export function sceneSheet(layer,points,only){
  const pins=points.map(p=>{
    const d=layer.pads.get(p.key)
    if(!d||d.x!==p.x||d.y!==p.y)throw Error('当前触点与原板坐标不符')
    return {...d,id:p.id}
  })
  return {pins,frame:layer.frame,holes:layer.holes,hash:layer.hash,face:layer.face,layer,only}
}

// Use actual extents for hit testing. Unknown shapes are small crosses,
// never fictitious circles. Near misses are previews only, not assignments.
export function containsPad(p,x,y){
  const s=p.size
  if(!s?.draw)return Math.hypot(x-p.x,y-p.y)<=.23
  const a=s.angle*Math.PI/180,c=Math.cos(a),r=Math.sin(a)
  const u=Math.abs(c*(x-p.x)+r*(y-p.y)),v=Math.abs(-r*(x-p.x)+c*(y-p.y))
  if(s.shape==='圆'||s.shape==='椭圆')return (2*u/s.w)**2+(2*v/s.h)**2<=1
  if(s.shape==='长圆'){
    const radius=Math.min(s.w,s.h)/2
    return Math.hypot(Math.max(0,u-s.w/2+radius),Math.max(0,v-s.h/2+radius))<=radius
  }
  return u<=s.w/2&&v<=s.h/2
}

export function hitPads(layer,only,x,y,range){
  let nearest,dist=range,occupied=false
  const hits=[]
  for(const p of layer.pads.values()){
    // Full-board copper stays visible outside the editable selection.
    // Only empty space may snap to a nearby centre.
    if(containsPad(p,x,y)){
      occupied=true
      if(!only||only.has(p.key))hits.push(p)
    }else if(!occupied){
      const d=Math.hypot(x-p.x,y-p.y)
      if(d<dist){dist=d;nearest=p}
    }
  }
  if(occupied)return hits
  return nearest&&(!only||only.has(nearest.key))?[nearest]:[]
}
