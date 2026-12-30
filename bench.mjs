import * as THREE from 'three'
import {frame, labelsFor} from './card.mjs'
import {envelope,frameLens} from './lens.mjs'
import {hitPads} from './reference.mjs'
import {drawReference} from './reference-layer.mjs'
import {headerRows,couplingAt,withCouplers} from './row-motion.mjs'
import {meterFrame,meterPose} from './inspection.mjs'
import {testInstrument} from './tester.mjs'

const mil = .0254
const clamp = THREE.MathUtils.clamp
const tau = 2*Math.PI

// Model space is right-handed in millimetres. The top of the mask is z = 0.
// The pin bed and cutaway thicknesses are illustrative, never input to the PCB.
function layout(points, name) {
  // Use the exporter's 6-decimal mil units before rounding the frame width.
  const asMil = mm => Math.round(mm/mil*1e6)/1e6
  const pads = points.map(p => ({id:p.id, x:asMil(p.x), y:asMil(p.y)}))
  const {cx, top, bottom, path} = frame(pads, name)
  const cy = (top + bottom)/2
  const xy = p => ({x:(p.x-cx)*mil, y:(p.y-cy)*mil})
  return {
    w:path[3]*mil, h:path[4]*mil, name,
    points:pads.map(p => ({id:p.id, ...xy(p)})),
    labels:labelsFor(pads).map(p => p.valueVisible ? xy(p) : null)
  }
}

// Reuse the checked source coordinates, independent of the mirrored card.
// A missing outline stays a field of centres. A drilled hole is drawn only
// when its round shape and centred position were recovered from the source.
function sourceLayout(points, sheet) {
  if(!sheet)return layout(points,'Source')
  const outline=sheet.frame
  if(sheet.layer){
    const {w,h,cx,cy}=sheet.layer
    const local=p=>({...p,x:p.x-cx,y:p.y-cy})
    return {w,h,points:sheet.pins.map(local),labels:[],name:'Source',outline,
      holes:sheet.holes.map(local),layer:sheet.layer,only:sheet.only}
  }
  const xs=sheet.pins.map(p=>p.x),ys=sheet.pins.map(p=>p.y)
  const left=Math.min(...xs)-3,right=Math.max(...xs)+3
  const top=Math.max(...ys)+3,bottom=Math.min(...ys)-3
  const cx=outline?outline.x+outline.w/2:(left+right)/2
  const cy=outline?outline.y-outline.h/2:(top+bottom)/2
  const local=pt=>({...pt,x:pt.x-cx,y:pt.y-cy})
  const pins=sheet.pins.map(local)
  const w=Math.max(right-cx,cx-left,outline?.w/2||0)*2+3
  const h=Math.max(top-cy,cy-bottom,outline?.h/2||0)*2+3
  return {w,h,points:pins,labels:[],name:'Source',outline,holes:sheet.holes.map(local)}
}

function sourcePad(group,p,gold){
  const {id,x,y,size,hole}=p
  let mesh
  if(!size?.draw){
    const cross=new THREE.Shape()
    cross.moveTo(-.24,-.05)
    for(const [u,v] of [[-.05,-.05],[-.05,-.24],[.05,-.24],[.05,-.05],[.24,-.05],
      [.24,.05],[.05,.05],[.05,.24],[-.05,.24],[-.05,.05],[-.24,.05]])cross.lineTo(u,v)
    cross.closePath()
    mesh=add(group,new THREE.ShapeGeometry(cross),flat(0xb7691a),x,y,.08)
  }else{
    const {w,h,shape,angle}=size
    let geo
    if(shape==='圆'||shape==='椭圆')geo=new THREE.CircleGeometry(.5,64).scale(w,h,1)
    else if(shape==='长圆'){
      geo=new THREE.ShapeGeometry(rounded(w,h,Math.min(w,h)/2),20)
      const {position,uv}=geo.attributes
      for(let i=0;i<position.count;i++)uv.setXY(i,position.getX(i)/w+.5,position.getY(i)/h+.5)
    }else geo=new THREE.PlaneGeometry(w,h)
    mesh=add(group,geo,gold,x,y,.085)
    mesh.rotation.z=angle*Math.PI/180
  }
  if(hole?.round&&hole.centered){
    add(group,new THREE.CircleGeometry(hole.w/2,64),flat(0x252520),x,y,.092).userData.id=id
  }
  mesh.userData.id=id
  return mesh
}

function texture(width, height, paint, alpha = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', {alpha})
  paint(ctx)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Printed directly in board space, including the 90° TP designators.
// The imported-board mode is only a coordinate field, with no fabricated outline.
function surface({w,h,name,points,labels,outline,holes,checking}, source) {
  const density = Math.min(86, 2304 / Math.max(w,h))
  const W = Math.max(1, Math.round(w*density)), H = Math.max(1, Math.round(h*density))
  return texture(W, H, ctx => {
    ctx.scale(W/w,H/h)
    ctx.translate(w/2,h/2)
    if (source) {
      if(outline){
        ctx.beginPath()
        ctx.roundRect(-outline.w/2,-outline.h/2,outline.w,outline.h,outline.r)
        ctx.fillStyle='#eeede4'
        ctx.fill()
        ctx.lineWidth=Math.max(.08,Math.max(w,h)/720)
        ctx.strokeStyle='#657970'
        ctx.stroke()
        ctx.clip()
      }
      const step = Math.max(1, Math.ceil(Math.max(w,h)/120))
      ctx.fillStyle = '#c9c7bc'
      for (let x = -w/2; x <= w/2; x += step)
        for (let y = -h/2; y <= h/2; y += step) ctx.fillRect(x,y,.075*step,.075*step)
      for(const hole of holes||[]){
        ctx.beginPath()
        ctx.arc(hole.x,-hole.y,hole.d/2,0,tau)
        ctx.fillStyle='#f7f6f2'
        ctx.fill()
        ctx.lineWidth=.075
        ctx.strokeStyle='#5f6e67'
        ctx.stroke()
      }
    } else {
      const mask = ctx.createLinearGradient(-w*.38,-h*.6,w*.35,h*.6)
      mask.addColorStop(0,checking?'#46535c':'#328570')
      mask.addColorStop(.55,checking?'#242f36':'#166454')
      mask.addColorStop(1,checking?'#141b1f':'#0c4a40')
      ctx.fillStyle = mask
      ctx.fillRect(-w/2,-h/2,w,h)
      // A small, deterministic woven grain, independent of zoom and frame rate.
      const grain = texture(128,128,c => {
        const pixels = c.createImageData(128,128)
        let seed = 23
        for (let i=0; i<16384; i++) {
          seed = Math.imul(1664525,seed) + 1013904223 | 0
          const v = 118 + (seed>>25) + (i%4 === 0 || (i>>7)%4 === 0 ? 20 : 0)
          pixels.data.set([v,v,v,255], i*4)
        }
        c.putImageData(pixels,0,0)
      })
      ctx.save()
      ctx.scale(.026,.026)
      ctx.fillStyle = ctx.createPattern(grain.image,'repeat')
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = .24
      ctx.fillRect(-w*20,-h*20,w*40,h*40)
      ctx.restore()
      grain.dispose()
    }
    ctx.fillStyle = source ? '#364944' : '#f8f4d9'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '600 1.12px Consolas, monospace'
    if (!source) ctx.fillText(name,0,-h/2 + 60*mil)
    ctx.font = '600 .92px Consolas, monospace'
    labels.forEach((p,i) => {
      if (!p) return
      ctx.save()
      ctx.translate(p.x,-p.y)
      if (!source) ctx.rotate(-Math.PI/2)
      ctx.fillText(source ? String(points[i].id) : 'TP'+points[i].id,0,0)
      ctx.restore()
    })
  },source)
}

function shadow(w,h,blur,opacity) {
  const margin = 3*blur, scale = 720/(Math.max(w,h)+2*margin)
  const W = Math.ceil((w+2*margin)*scale), H = Math.ceil((h+2*margin)*scale)
  const map = texture(W,H,ctx => {
    ctx.filter = 'blur('+Math.max(1,blur*scale)+'px)'
    ctx.fillStyle = '#2c302b'
    ctx.beginPath()
    ctx.roundRect(margin*scale,margin*scale,w*scale,h*scale,.95*scale)
    ctx.fill()
  },true)
  return new THREE.Mesh(new THREE.PlaneGeometry(W/scale,H/scale),
    new THREE.MeshBasicMaterial({map,opacity,transparent:true,depthWrite:false}))
}

function rounded(w,h,r) {
  const s = new THREE.Shape(), x=w/2-r, y=h/2-r
  s.absarc(x,y,r,0,tau/4)
  s.absarc(-x,y,r,tau/4,tau/2)
  s.absarc(-x,-y,r,tau/2,tau*.75)
  s.absarc(x,-y,r,tau*.75,tau)
  s.closePath()
  return s
}

function topGeometry(w,h) {
  const geometry = new THREE.ShapeGeometry(rounded(w,h,30*mil))
  const pos = geometry.attributes.position, uv = geometry.attributes.uv
  for (let i=0; i<pos.count; i++) uv.setXY(i, pos.getX(i)/w+.5, pos.getY(i)/h+.5)
  return geometry
}

// Revolved probe sections use the same centre line as their contact face.
function turn(profile) {
  return new THREE.LatheGeometry(profile.map(([r,z]) => new THREE.Vector2(r,z)),48).rotateX(Math.PI/2)
}
function flat(color) { return new THREE.MeshBasicMaterial({color}) }
function satin(color,shine=0x242424) {
  return new THREE.MeshPhongMaterial({color,specular:shine,shininess:36})
}

// Wide softbox on the left, two narrow reflected strips on the right.
function polished(gold=false) {
  const matcap = texture(256,256,ctx=>{
    const light = ctx.createLinearGradient(0,0,256,0)
    const finish = gold ? ['#63360e','#ad6719','#da9a34','#ffda76','#fff8c9']
      : ['#414950','#707574','#a2a298','#dcdcd5','#fffffd']
    for (const [t,i] of [[0,1],[.09,2],[.14,1],[.26,3],[.32,4],[.38,3],[.46,2],[.55,1],
      [.62,0],[.69,1],[.73,3],[.77,4],[.79,2],[.87,1],[.96,3],[1,1]]) light.addColorStop(t,finish[i])
    ctx.fillStyle=light
    ctx.fillRect(0,0,256,256)
    const top=ctx.createLinearGradient(0,0,0,256)
    top.addColorStop(0,'#fffceaf5')
    top.addColorStop(.36,'#fffcea30')
    top.addColorStop(.56,'#fffcea00')
    top.addColorStop(.87,'#2317003b')
    top.addColorStop(1,'#fffcea00')
    ctx.fillStyle=top
    ctx.fillRect(0,0,256,256)
  })
  return new THREE.MeshMatcapMaterial({matcap})
}

function add(parent,geometry,material,x=0,y=0,z=0) {
  const mesh = new THREE.Mesh(geometry,material)
  mesh.position.set(x,y,z)
  parent.add(mesh)
  return mesh
}
function plate(parent,w,h,r,z,depth,material,bevel=.025,holes=[]) {
  const shape=rounded(w-2*bevel,h-2*bevel,r-bevel)
  // The bevel narrows the aperture. Keep the full clearance at its waist.
  for(const {x,y,radius} of holes)
    shape.holes.push(new THREE.Path().absarc(x,y,radius+bevel,0,tau))
  const geo = new THREE.ExtrudeGeometry(shape,
    {depth:depth-2*bevel,bevelSize:bevel,bevelThickness:bevel,
      bevelSegments:holes.length?1:3,curveSegments:holes.length?6:8})
  return add(parent,geo,material,0,0,z+bevel)
}

function dispose(group) {
  const items = new Set()
  group.traverse(m => {
    if (m.isInstancedMesh) items.add(m)
    if (m.geometry) items.add(m.geometry)
    if (m.material) {
      items.add(m.material)
      if (m.material.map) items.add(m.material.map)
      if (m.material.matcap) items.add(m.material.matcap)
    }
  })
  for (const item of items) item.dispose()
  group.clear()
}

function board(group, model, source) {
  const {w,h} = model
  if (!source) {
    const fr4 = satin(0xac8c58,0x100d07), edge = satin(0x114d3e)
    plate(group,w,h,.762,-1.60,.13,edge)
    plate(group,w,h,.762,-1.47,1.34,fr4)
    plate(group,w,h,.762,-.13,.125,edge)
    plate(group,w+.004,h+.004,.762,-1.31,.065,satin(0xccac72),.01)
    plate(group,w+.004,h+.004,.762,-.31,.065,satin(0xccac72),.01)
    const contact = shadow(w,h,.66,.38)
    contact.position.set(.22,-.27,-1.61)
    const soft = shadow(w,h,1.7,.19)
    soft.position.set(.8,-1,-1.62)
    group.add(contact,soft)
  }
  const map = surface(model,source)
  const material = source ? new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false})
    : new THREE.MeshPhongMaterial({map,specular:0x171a17,shininess:22})
  add(group,source ? new THREE.PlaneGeometry(w,h) : topGeometry(w,h),material)
}

function copper(group, points, pairs) {
  const material = satin(0xf6b754,0x4e3418)
  for (const [i,j] of pairs) {
    const a=points[i-1], b=points[j-1], dx=b.x-a.x, dy=b.y-a.y
    const line = add(group,new THREE.BoxGeometry(Math.hypot(dx,dy),12*mil,.023),
      material,(a.x+b.x)/2,(a.y+b.y)/2,.013)
    line.rotation.z = Math.atan2(dy,dx)
  }
}

// Flexible, insulated wires for the teaching fixture. These can cross in
// free space. The card exporter only writes straight, planar copper.
function jumperLeads(group,points,pairs){
  const V=THREE.Vector3
  for(const [i,[a,b]] of pairs.entries()){
    const start=points[a-1],end=points[b-1], lift=i===0?2.25:3.7
    const verts=[]
    for(let j=0;j<=8;j++){
      const t=j/8
      verts.push(new V(THREE.MathUtils.lerp(start.x,end.x,t),THREE.MathUtils.lerp(start.y,end.y,t),
        .22+Math.sin(Math.PI*t)**.64*lift))
    }
    const path=new THREE.CatmullRomCurve3(verts)
    const material=satin(i===0?0xf04f18:0x192523,0x555555)
    add(group,new THREE.TubeGeometry(path,54,.27,14,false),material)
    for(const p of [start,end]){
      add(group,new THREE.CylinderGeometry(.37,.34,.16,24),polished(),p.x,p.y,.14).rotation.x=Math.PI/2
    }
  }
}
function padFace() {
  const map = texture(192,192,ctx => {
    const g = ctx.createLinearGradient(32,0,160,192)
    for (const [p,q] of [[0,'#9d6123'],[.28,'#f7c365'],[.42,'#fff1ac'],[.58,'#f7d16e'],
      [.82,'#e6a135'],[1,'#965b1a']]) g.addColorStop(p,q)
    ctx.fillStyle = g
    ctx.fillRect(0,0,192,192)
    for(let i=0; i<192; i+=2){
      ctx.fillStyle = i%6 ? '#7446060d' : '#fffbd931'
      ctx.fillRect(0,i,192,1)
    }
  })
  return new THREE.MeshBasicMaterial({map})
}

function pads(group, points, targets, source) {
  if(!points.length)return
  const face = new THREE.CircleGeometry(25*mil,64), gold = padFace()
  const collar = turn([[.632,.014],[.635,.026],[.635,.056],[.604,.086]])
  const rim = polished(true)
  const mask = new THREE.RingGeometry(.625,.7112,64)
  const border = flat(source?0x556963:0x103f33)
  const halo = new THREE.RingGeometry(.82,1.025,64)
  const mark = new THREE.RingGeometry(1.08,1.16,64)
  for (const point of points) {
    const {id,x,y,size}=point
    const pad = source?sourcePad(group,point,gold):add(group,face,gold,x,y,.087)
    pad.userData.id = id
    if (!source) {
      add(group,collar,rim,x,y)
      add(group,mask,border,x,y,.011)
    }
    const ring = add(group,halo,flat(0xff7844),x,y,.039)
    const outline = add(group,mark,flat(source?0x214743:0xfffff5),x,y,.04)
    if(source){
      const scale=size?.draw?Math.max(.46,Math.max(size.w,size.h)*.72):.52
      ring.scale.setScalar(scale)
      outline.scale.setScalar(scale)
    }
    targets.set(id,{pad,ring,outline})
  }
}

// A clear guide supported by four screw posts keeps the paths below visible.
function fixture(group,{w,h,points},targets) {
  const width=w+5.6, height=h+5.6
  const alu=satin(0xc9c9bd,0x535556), rubber=satin(0x252d2c), graphite=satin(0x35413f)
  const steel=polished(), brass=polished(true)
  plate(group,width-.5,height-.5,1.4,-3.8,.75,rubber,.13)
  plate(group,width,height,1.6,-3.08,1.34,alu,.16)
  plate(group,w+.55,h+.55,.91,-1.79,.18,rubber,.06)
  const base = shadow(width,height,1.25,.38)
  base.position.set(.35,-.65,-3.83)
  const penumbra = shadow(width,height,2.4,.17)
  penumbra.position.set(.9,-1.15,-3.84)
  group.add(base,penumbra)

  const glass = new THREE.MeshPhongMaterial({color:0xb1d2c9,specular:0x838981,shininess:28,
    transparent:true,opacity:.115,depthWrite:false})
  const holes=points.map(({x,y})=>({x,y,radius:.69}))
  for (const x of [-w/2-1.09,w/2+1.09]) for (const y of [-h/2-1.09,h/2+1.09])
    holes.push({x,y,radius:.84})
  plate(group,width-.38,height-.38,1.52,4.5,.96,glass,.05,holes).userData.lift=true
  const lip = rounded(width-.46,height-.46,1.48).getPoints(16)
  const rim = new THREE.Shape(lip)
  rim.holes.push(rounded(width-.87,height-.87,1.275))
  add(group,new THREE.ExtrudeGeometry(rim,{depth:.83,bevelEnabled:false}),
    new THREE.MeshPhongMaterial({color:0x8da9a1,transparent:true,opacity:.40,depthWrite:false}),0,0,4.55).userData.lift=true
  const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(lip),
    new THREE.LineBasicMaterial({color:0xffffff,transparent:true,opacity:.64}))
  edge.userData.lift=true
  edge.position.z = 5.45
  group.add(edge)
  const spacer = turn([[1.01,-1.74],[1,-1.48],[.72,-1.4],[.72,4.22],[.93,4.31],
    [.93,4.54],[.79,4.59],[.79,5.51]])
  const bolt = turn([[1,5.46],[1,5.55],[.83,5.58],[.83,5.9],[.72,6],[0,6]])
  const foot = shadow(1.9,1.9,.33,.55)
  const shade = shadow(.82,2.9,.44,.44)
  for (const x of [-w/2-1.09,w/2+1.09]) for (const y of [-h/2-1.09,h/2+1.09]) {
    add(group,foot.geometry,foot.material,x+.10,y-.07,-1.72)
    add(group,spacer,steel,x,y)
    add(group,bolt,steel,x,y).userData.lift=true
    add(group,new THREE.CircleGeometry(.42,6),rubber,x,y,6.01).userData.lift=true
    add(group,new THREE.RingGeometry(.8,1.09,40),graphite,x,y,5.48).userData.lift=true
  }
  const insulator = turn([[.72,4.33],[.78,4.41],[.78,4.48],[.65,4.5],[.65,5.46],
    [.8,5.48],[.8,5.73],[.74,5.81],[0,5.81]])
  const barrel = turn([[.21,2.15],[.37,2.15],[.44,2.22],[.44,2.37],[.39,2.39],
    [.39,2.5],[.44,2.53],[.44,5.8],[.53,5.82],[.53,6.04],[.41,6.09],
    [.41,7.15],[.46,7.18],[.46,7.49],[.39,7.57],[0,7.57]])
  const plunger = turn([[.04,.09],[.28,.58],[.28,.68],[.20,.74],[.20,2.22]])
  const crown = new THREE.CircleGeometry(.32,32)
  const centre = new THREE.CircleGeometry(.18,32)
  const collar = new THREE.RingGeometry(.53,.74,48)
  for (const {id,x,y} of points) {
    add(group,shade.geometry,shade.material,x+.94,y-1.22,.032).rotation.z=.66
    const probe = new THREE.Group()
    probe.userData.lift=true
    probe.position.set(x,y,0)
    // Keep adjacent sleeves separate at the minimum supported pitch (60 mil).
    const pitch=Math.min(...points.filter(p=>p.id!==id).map(p=>Math.hypot(p.x-x,p.y-y)))
    const fit=clamp((pitch-.04)/1.6,.1,1)
    probe.scale.set(fit,fit,1)
    group.add(probe)
    add(probe,insulator,graphite)
    add(probe,barrel,brass)
    add(probe,plunger,steel)
    add(probe,crown,rubber,0,0,7.58)
    add(probe,centre,brass,0,0,7.59)
    const band = add(probe,collar,flat(0xfffff2),0,0,5.82)
    probe.children.forEach(m => m.userData.id=id)
    Object.assign(targets.get(id),{probe,band})
  }
}

// Briefly fit two removable sockets over the tips, exchange them in free
// space and reveal the probes again. No teaching hardware enters a PCB file.
function adapters(layout){
  const group=new THREE.Group(),bars=[]
  const shell=satin(0xeae8df,0x686661),dark=satin(0x252b2a),gold=polished(true)
  const bore=turn([[.51,.06],[.51,-.62],[.57,-.61],[.58,-.5],[.58,-.33],[.69,-.33],[.69,.16]])
  const contact=new THREE.CircleGeometry(.58,28),socket=new THREE.CircleGeometry(.39,28)
  const ridge=new THREE.BoxGeometry(.1,3.43,1.39)
  const stamp=(base,geo,material,z)=>{
    const mesh=new THREE.InstancedMesh(geo,material,layout.columns.length)
    for(const [i,x] of layout.columns.entries())
      mesh.setMatrixAt(i,new THREE.Matrix4().makeTranslation(x-layout.x,0,z))
    base.add(mesh)
  }
  const w=layout.columns.at(-1)-layout.columns[0]+2.54
  const holes=layout.columns.map(x=>({x:x-layout.x,y:0,radius:.74}))
  for(const color of [0xf04712,0x303a39]){
    const bar=new THREE.Group(),paint=satin(color)
    bar.position.x=layout.x
    plate(bar,w,3.45,.5,.31,1.97,shell,.12,holes)
    plate(bar,w-.18,3.28,.49,2.28,.58,paint,.12)
    plate(bar,w-.46,3.08,.40,0,.31,dark,.045,holes)
    stamp(bar,bore,gold,0)
    stamp(bar,contact,gold,2.87)
    stamp(bar,socket,dark,2.88)
    stamp(bar,ridge,satin(0xbcbbb3),1.18)
    bars.push(bar)
    group.add(bar)
  }
  // Fade the temporary teaching overlay as a rigid part. Pin pitch, shell
  // section and barrel diameter must remain constant even at first contact.
  const materials=new Set()
  group.traverse(obj=>{if(obj.material)materials.add(obj.material)})
  for(const mat of materials)mat.transparent=true
  return {group,bars,materials}
}

function overview(model,view) {
  const bed = view==='fixture', wide = model.w>1.35*model.h
  const yaw = (bed ? (wide?13:17) : wide ? 10 : 16)*Math.PI/180
  const tilt = (bed ? (wide?46:39) : view==='source' ? 0 : wide ? 34 : 39)*Math.PI/180
  const w=model.w+(bed?5.6:0), h=model.h+(bed?5.6:0)
  const sin=Math.sin(yaw), cos=Math.cos(yaw)
  const depth=bed?11.4:1.6
  return {x:0,y:0,z:bed?1.35:view==='source'?0:-.8,yaw:view==='source'?0:yaw,tilt,fit:1,dx:0,dy:0,
    width:view==='source'?w:cos*w+sin*h,
    height:view==='source'?h:(sin*w+cos*h)*Math.cos(tilt)+depth*Math.sin(tilt)}
}

export function createBench(container, {onPick=()=>{},onHover=()=>{},onProject,onPlug=()=>{}}={}) {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('webgl2',{antialias:true,alpha:false,powerPreference:'low-power'})
  if (!context) throw new Error('三维视图需要 WebGL 2，请使用平面视图。')
  const renderer = new THREE.WebGLRenderer({canvas,context})
  renderer.setClearColor(0xf7f6f2)
  Object.assign(canvas.style,{display:'block',width:'100%',height:'100%',touchAction:'none',cursor:'grab'})
  canvas.setAttribute('aria-label','三维针位图，拖动旋转，滚轮缩放，点选探针或焊盘，双击空白复位')
  container.append(canvas)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera()
  let hull,lens
  const product = new THREE.Group(), traces = new THREE.Group()
  const targets = new Map(), ray = new THREE.Raycaster()
  const connector=Symbol('test lead')
  let tester=null,reading=null,changing=null
  scene.add(product,traces,new THREE.HemisphereLight(0xfffcf4,0xc2cbc7,1.64))
  for (const [x,y,z,value] of [[-7,-4,11,1.55],[3,9,5,1.28],[4,-2,1,.52]]) {
    const light = new THREE.DirectionalLight(0xfffdf8,value)
    light.position.set(x,y,z)
    scene.add(light)
  }
  camera.up.set(0,0,1)
  let model, view, key, routes, homePose, pose, flight, raf=0, dead=false, transit=null
  function finishTrace(){
    if(!transit)return
    const {old}=transit
    scene.remove(old)
    dispose(old)
    product.visible=true;traces.visible=true
    transit=null
  }
  // Move towards the selected probe, retract the guide, then use a match
  // cut at the same projected pad centre. Rear-contact arrays may be mirrored.
  function follow(now){
    const t=clamp((now-transit.start)/1180,0,1)
    const {from,to,old,via,dest,probes}=transit
    const approach=t<.61
    const a=approach?from:dest,b=approach?via:to
    const u=approach?t/.61:(t-.61)/.39
    const k=u*u*(3-2*u)
    for(const key in a)pose[key]=THREE.MathUtils.lerp(a[key],b[key],k)
    product.visible=!approach
    traces.visible=!approach
    old.visible=approach
    if(approach){
      const lift=clamp((t-.18)/.38,0,1)
      for(const obj of probes)obj.position.z=obj.userData.fromZ+13*lift*lift
    }
    if(t<1)request()
    else finishTrace()
  }
  let width=0,height=0,hover=null,selected=[],fault=[],motion=true
  let swap=null,swapped=null
  function clearSwap(){
    if(!swap)return
    scene.remove(swap.group)
    dispose(swap.group)
    if(swap.coupled!==swapped)swap.onCoupling(swapped)
    swap=null
    highlight()
  }
  function swapRows(onCoupling=()=>{}){
    const layout=headerRows(model.points)
    if(!layout||view!=='fixture'||typeof swapped!=='boolean'||!motion||transit)return onCoupling(swapped)
    clearSwap()
    if(!pose.fit || pose.tilt<.25 || pose.tilt>1.12)home()
    const parts=adapters(layout)
    swap={...parts,layout,onCoupling,hull:withCouplers(hull,layout),start:performance.now()+(flight?520:0),coupled:!swapped}
    scene.add(parts.group)
    hoverAt(null)
    highlight()
  }
  function slideRows(now){
    const t=clamp((now-swap.start)/2090,0,1)
    if(t>=1){clearSwap();return 0}
    const {blend,places,coupled}=couplingAt(swap.layout.rows,swapped,t)
    if(swap.coupled!==coupled){
      swap.coupled=coupled
      swap.onCoupling(coupled)
      highlight()
    }
    swap.group.visible=blend>.07
    for(const mat of swap.materials)mat.opacity=clamp((blend-.07)/.88,0,1)
    for(const [i,bar] of swap.bars.entries()){
      bar.position.y=places[i].y
      bar.position.z=places[i].z
    }
    request()
    return blend
  }
  const request = () => {if (!dead && !raf) raf=requestAnimationFrame(draw)}
  function stopExchange(){
    if(!changing)return
    changing=null
    tester.show(reading)
    request()
  }
  function exchangeLeads(done){
    if(!tester||!motion||!width||!height||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return done()
    if(changing)return
    if(flight||!pose.fit||Math.abs(pose.yaw-homePose.yaw)>.44||Math.abs(pose.tilt-homePose.tilt)>.25)home()
    hoverAt(null)
    changing={done,start:performance.now()+(flight?520:0)}
    request()
  }
  function draw(now) {
    raf=0
    if (!pose || !width || !height || dead) return
    if(transit)follow(now)
    if (flight) {
      const {from,to,start} = flight
      const t=clamp((now-start)/520,0,1), f=t*t*(3-2*t)
      for (const k of Object.keys(from)) pose[k] = THREE.MathUtils.lerp(from[k],to[k],f)
      if (t<1) request()
      else flight=null
    }
    if(changing){
      const t=clamp((now-changing.start)/1120,0,1)
      if(t>=1){
        const {done}=changing
        changing=null
        done()
      }else{
        if(t>0)tester.show(reading,t)
        request()
      }
    }
    const {x,y,z,tilt,yaw} = pose
    const active=transit?.old.visible?transit.hull:hull
    const {distance}=active
    const fit=frameLens(active,pose,width,height)
    if(tester&&active===hull){
      // The original envelope reserves room for the pin callouts on every
      // side. On the combined rig the far margins contain only the casing
      // and the loose cord. Use that space without shifting world anchors.
      const fill=1.07
      fit.scale/=fill;fit.dx*=fill;fit.dy*=fill
    }
    const mix=swap?slideRows(now):0
    if(mix>0){
      const lifted=frameLens(swap.hull,pose,width,height)
      for(const field of ['scale','dx','dy'])fit[field]+=mix*(lifted[field]-fit[field])
    }
    const scale=THREE.MathUtils.lerp(Math.max(pose.width/width,pose.height/height)/.87,fit.scale,pose.fit)
    const dx=THREE.MathUtils.lerp(pose.dx,fit.dx,pose.fit)
    const dy=THREE.MathUtils.lerp(pose.dy,fit.dy,pose.fit)
    lens={dx,dy,scale}
    camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(height*scale*.5/distance))
    camera.near=distance*.02
    camera.far=distance*4
    camera.setViewOffset(width,height,dx,dy,width,height)
    // Explicit axes keep +Y upward, including a true top-down camera at tilt=0.
    const direction = new THREE.Vector3(Math.sin(yaw)*Math.sin(tilt),
      -Math.cos(yaw)*Math.sin(tilt), Math.cos(tilt))
    camera.position.set(x,y,z).addScaledVector(direction,distance)
    camera.up.set(-Math.sin(yaw)*Math.cos(tilt),Math.cos(yaw)*Math.cos(tilt),Math.sin(tilt))
    camera.lookAt(x,y,z)
    camera.updateProjectionMatrix()
    renderer.render(scene,camera)
    if (onProject) onProject((transit?.old.visible||mix>.12?[]:model.points).map(({id,x,y})=>{
      const pt=new THREE.Vector3(x,y,view==='fixture'?7.59:.087)
      const depth=pt.clone().sub(camera.position).dot(direction)*-1
      const q=pt.project(camera)
      const padRadius=targets.get(id)?.ring.scale.x||1
      const headRadius=.42*(targets.get(id)?.probe?.scale.x||1)
      const radius=Math.min(112,(view==='fixture'?headRadius:padRadius*1.18)*distance/(scale*depth))
      const px=v=>({x:(1+v.x)*width/2,y:(1-v.y)*height/2})
      const silk=model.labels[id-1]
      const pad=px(new THREE.Vector3(x,y,.087).project(camera))
      return {id,...px(q),radius,pad,silk:silk?px(new THREE.Vector3(silk.x,silk.y,0).project(camera)):null}
    }))
  }
  function resize() {
    width=container.clientWidth
    height=container.clientHeight
    if (!width || !height) return
    renderer.setPixelRatio(Math.min(2,Math.max(1.4,window.devicePixelRatio)))
    renderer.setSize(width,height,false)
    request()
  }

  function highlight() {
    const row=swap?swap.coupled:swapped
    tester?.highlight(hover===connector&&!changing)
    if(model?.selectNet)model.selectNet(model.points[selected[0]-1]?.net)
    for (const [id,{ring,outline,band}] of targets) {
      const hot = id===hover, bad=fault.includes(id), active=selected.includes(id)
      ring.visible = bad || hot || active
      ring.material.color.setHex(bad?0xf75b32:hot?0xffdf6d:view==='source'?0x007c64:0x79f8ca)
      outline.visible = hot || active
      if (band) {
        band.visible = ring.visible || typeof row==='boolean'
        if (ring.visible) band.material.color.copy(ring.material.color)
        else if(band.visible) band.material.color.setHex((id<=20)!==row?0xf25222:0x252c2b)
      }
    }
    request()
  }
  function hoverAt(id) {
    if (id===hover) return
    hover=id
    canvas.style.cursor = id?'pointer':'grab'
    canvas.title=id===connector?'对调两根测试线':typeof id==='string'?model.layer.pads.get(id)?.label||'':Array.isArray(id)?'多个焊盘重叠，请点按确认':''
    highlight()
    onHover(id)
  }
  function moveCamera(to,animate=motion) {
    clearSwap()
    finishTrace()
    if (pose && animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from={...pose}
      from.yaw += tau*Math.round((to.yaw-from.yaw)/tau)
      flight={from,to,start:performance.now()}
    } else {
      pose={...to}
      flight=null
    }
    request()
  }
  function home() {if (homePose) moveCamera(homePose)}
  function closeup(id) {
    const target=targets.get(id)
    if(!target)return
    const {x,y}=target.pad.position,bed=view==='fixture'
    const s=model.points[id-1].size
    const width=s?.draw?clamp(Math.max(s.w,s.h)*5.5,3,50):8
    return {x,y,z:bed ? 2.7 : 0,yaw:view==='source' ? 0 : .33,fit:0,dx:0,dy:0,
      tilt:bed ? .89 : view==='source' ? 0 : .47,width:bed?11:width,height:bed?10:width*.84}
  }
  function focus(id){
    const target=closeup(id)
    if(target)moveCamera(target)
  }
  function update({points,pairs=[],selected:next=[],fault:wrong=[],view:mode='card',animate=true,name='Check_A',jumpers=false,sheet=null,trace=null,rowSwap=null,meter=null}) {
    clearSwap()
    stopExchange()
    swapped=rowSwap
    const showMeter=mode==='fixture'&&!!meter
    const geometry = JSON.stringify([name,showMeter,sheet?.hash,sheet?.face,points.map(({id,x,y,key})=>[id,x,y,key])])
    const sameLayer=view===mode && mode==='source' && sheet?.layer && model?.layer===sheet.layer
    if(sameLayer)model.only=sheet.only
    const changed = key!==geometry
    motion=animate
    selected=next
    fault=wrong
    if (changed || mode!==view) {
      finishTrace()
      let match
      if(trace&&targets.has(trace)&&mode==='source'&&view!=='source'&&pose&&animate){
        // Keep the selected contact distinct during the approach, even
        // when the exercise previously marked both ends of an open pair.
        hover=null
        highlight()
        const old=new THREE.Group()
        const {x,y}=targets.get(trace).pad.position
        const probes=product.children.filter(m=>m.userData.lift)
        for(const obj of probes)obj.userData.fromZ=obj.position.z
        const from={...pose}
        from.yaw-=tau*Math.round(from.yaw/tau)
        const via={x,y,z:0,yaw:.12,tilt:.24,width:9,height:8,fit:0,dx:0,dy:0}
        for(const child of [...product.children,...traces.children])old.add(child)
        scene.add(old)
        match={from,via,old,probes,hull}
      }
      dispose(product)
      targets.clear()
      key=geometry
      view=mode
      routes=null
      model=view==='source'?sourceLayout(points,sheet):layout(points,name)
      model.checking=!!meter?.scan
      board(product,model,view==='source')
      if(model.layer)model.selectNet=drawReference(product,model.layer)
      pads(product,model.points,targets,view==='source')
      if (view==='fixture') fixture(product,model,targets)
      tester=showMeter?testInstrument(product,model,{add,satin,polished,plate,texture,turn,shadow,flat}):null
      hull=envelope(model,view,jumpers)
      homePose=overview(model,view)
      if(tester){hull=meterFrame(hull);homePose=meterPose()}
      if(match){
        flight=null
        const to=closeup(trace)
        transit={...match,to,dest:{...match.via,x:to.x,y:to.y},start:performance.now()}
      }else if(!pose&&tester&&animate){
        pose={...homePose,yaw:.39,tilt:.84}
        moveCamera(homePose)
      }else if(trace||!sameLayer)moveCamera(trace?closeup(trace):homePose,!changed && animate)
      hoverAt(null)
    }
    reading=meter
    if(tester)tester.show(reading)
    const routing = JSON.stringify([pairs,jumpers])
    if (routes!==routing) {
      dispose(traces)
      if (view!=='source') (jumpers?jumperLeads:copper)(traces,model.points,pairs)
      routes=routing
    }
    highlight()
  }

  function pick(e) {
    if (!model||swap||changing||transit?.old.visible) return null
    const r=canvas.getBoundingClientRect()
    const x=e.clientX-r.left, y=e.clientY-r.top
    const ndc = new THREE.Vector2(2*x/r.width-1,1-2*y/r.height)
    ray.setFromCamera(ndc,camera)
    if(model.layer&&lens){
      const pos=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),-.014),new THREE.Vector3())
      if(pos){
        const hits=hitPads(model.layer,model.only,pos.x+model.layer.cx,pos.y+model.layer.cy,
          Math.min(.34,lens.scale*(e.pointerType==='touch'?10:5)))
        if(hits.length>1)return hits.map(p=>p.key)
        if(hits.length)return model.points.find(p=>p.key===hits[0].key)?.id||hits[0].key
      }
      // The original layer already accounted for pad geometry and tolerance.
      // Do not let a second screen-space search undo a selection boundary.
      return null
    }
    const hits=ray.intersectObject(product)
    if(tester&&!reading.scan&&hits.find(({object})=>object.visible&&!object.material.transparent)?.object.userData.connector)return connector
    const hit = hits.find(({object})=>object.visible && object.userData.id)
    if (hit) return hit.object.userData.id
    if(tester&&!reading.scan&&e.pointerType==='touch'&&tester.nearPlug(camera,ndc,r.width,r.height))return connector
    // Subpixel pads at low zoom have a small nearest-centre fallback. Rays
    // hitting real geometry always win. No second projection or reordered IDs.
    let closest = model.layer?4:e.pointerType==='touch'?18:10, id = null
    for (const [n,{pad}] of targets) {
      const p = pad.position.clone().project(camera)
      const d = Math.hypot((p.x-ndc.x)*r.width/2,(p.y-ndc.y)*r.height/2)
      if (d<closest) { id=n; closest=d }
    }
    return id
  }

  const events = new AbortController(), pointers = new Map()
  const listen = (name,fn) => canvas.addEventListener(name,fn,{signal:events.signal})
  let drag
  function pan(dx,dy) {
    if(!lens)return
    if(pose.fit){
      pose.width=lens.scale*width*.87;pose.height=lens.scale*height*.87
      pose.dx=lens.dx;pose.dy=lens.dy;pose.fit=0
    }
    const scale=Math.max(pose.width/width,pose.height/height)/.87
    const offset = new THREE.Vector3(-dx*scale,dy*scale,0).applyQuaternion(camera.quaternion)
    pose.x+=offset.x
    pose.y+=offset.y
    pose.z+=offset.z
  }
  function zoom(factor,clientX,clientY) {
    const r=canvas.getBoundingClientRect()
    pan(0,0)
    factor=clamp(factor,Math.min(2,homePose.width)/pose.width,Math.max(homePose.width,width/height*homePose.height)*2/pose.width)
    pan((clientX-r.left-r.width/2+pose.dx)*(factor-1),(clientY-r.top-r.height/2+pose.dy)*(factor-1))
    pose.width*=factor
    pose.height*=factor
    request()
  }
  listen('wheel',e=>{
    if (!pose) return
    e.preventDefault()
    clearSwap()
    if(transit)moveCamera(transit.to,false)
    flight=null
    zoom(Math.exp(clamp(e.deltaY*(e.deltaMode? .04:.0014),-.5,.5)),e.clientX,e.clientY)
  })
  listen('pointerdown',e=>{
    if (!pose || e.button>1) return
    clearSwap()
    if(transit)moveCamera(transit.to,false)
    flight=null
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,e)
    drag={x:e.clientX,y:e.clientY,moved:pointers.size>1,pan:e.shiftKey || e.button===1}
  })
  function span() {
    const [a,b]=pointers.values()
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
  }
  listen('pointermove',e=>{
    if (!drag) return hoverAt(pick(e))
    const prev=pointers.get(e.pointerId)
    if (!prev) return
    const n=pointers.size, before=n===2?span():0
    pointers.set(e.pointerId,e)
    if (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4) return
    drag.moved=true
    hoverAt(null)
    canvas.style.cursor='grabbing'
    const dx=e.clientX-prev.clientX, dy=e.clientY-prev.clientY
    if (n===2) {
      const [a,b]=pointers.values()
      zoom(Math.max(1,before)/Math.max(1,span()),(a.clientX+b.clientX)/2,(a.clientY+b.clientY)/2)
      pan(dx/2,dy/2)
    } else if (drag.pan) pan(dx,dy)
    else {
      pose.yaw+=dx*.007
      pose.tilt=clamp(pose.tilt+dy*.007,0,1.37)
    }
    request()
  })
  function finish(e) {
    if (!pointers.delete(e.pointerId) || pointers.size) return
    const click=e.type==='pointerup' && !drag.moved && !drag.pan
    drag=null
    const id=click?pick(e):null
    canvas.style.cursor='grab'
    hoverAt(null)
    if(id===connector)onPlug()
    else if(id)onPick(id)
  }
  for (const name of ['pointerup','pointercancel','lostpointercapture']) listen(name,finish)
  listen('pointerleave',()=>hoverAt(null))
  listen('dblclick',e=>{if (!pick(e)) home()})
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()
  function destroy() {
    dead=true
    clearSwap()
    cancelAnimationFrame(raf)
    finishTrace()
    observer.disconnect()
    events.abort()
    dispose(product)
    dispose(traces)
    renderer.dispose()
    canvas.remove()
  }
  return {update,home,focus,swapRows,clearSwap,get swapping(){return !!swap},exchangeLeads,stopExchange,destroy}
}
