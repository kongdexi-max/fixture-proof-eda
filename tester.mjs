import * as THREE from 'three'
import {dial,jackX,jackY,leadRoute} from './inspection.mjs'

const V=THREE.Vector3
const orange=0xe54512, ink=0x232726

// The display is a texture on the instrument, so it tilts, zooms and moves
// with the jacks. A disconnected plug never leaves a green result on screen.
function displayFace(ctx,result){
  const on=result!==null
  const scan=typeof result==='string'
  const glow=scan||!on?'#ffdb7c':result?'#66fac1':'#ff865c'
  ctx.clearRect(0,0,1024,518)
  ctx.save()
  ctx.beginPath();ctx.roundRect(0,0,1024,518,54);ctx.clip()
  const bg=ctx.createLinearGradient(0,0,600,590)
  bg.addColorStop(0,'#33413e');bg.addColorStop(.35,'#1a2322');bg.addColorStop(1,'#0c1211')
  ctx.fillStyle=bg;ctx.fillRect(0,0,1024,518)
  ctx.fillStyle='rgba(232,255,244,.04)'
  for(let y=0;y<518;y+=6)ctx.fillRect(0,y,1024,1)
  ctx.fillStyle=ctx.strokeStyle=glow
  ctx.lineWidth=22;ctx.lineCap='round';ctx.lineJoin='round'
  if(scan){
    ctx.font='bold '+(result==='待连接'?211:264)+'px "Microsoft YaHei","PingFang SC",sans-serif'
    ctx.textBaseline='middle';ctx.textAlign='center'
    ctx.fillText(result,512,270)
    ctx.restore()
    return
  }
  const x=on&&result?233:170
  ctx.beginPath()
  if(result===true){ctx.moveTo(x-84,257);ctx.lineTo(x-23,318);ctx.lineTo(x+92,193)}
  else if(result===false){ctx.moveTo(x-57,200);ctx.lineTo(x+57,314);ctx.moveTo(x+57,200);ctx.lineTo(x-57,314)}
  else for(let j=0;j<3;j++){ctx.moveTo(x-64,214+j*47);ctx.lineTo(x+54,214+j*47)}
  ctx.stroke()
  ctx.font='bold '+(result===true?223:196)+'px "Microsoft YaHei","PingFang SC",sans-serif'
  ctx.textBaseline='middle';ctx.textAlign='center'
  ctx.fillText(!on?'复测中':result?'合格':'不合格',result===true?626:605,272)
  ctx.restore()
}

// The same tube keeps its buffers throughout the exchange. Build each
// circular section normal to the path, transporting the last normal along it.
function cable(material){
  const count=68,sides=14,step=sides+1
  const length=(count+1)*step*3
  const geo=new THREE.BufferGeometry()
  const positions=new THREE.BufferAttribute(new Float32Array(length),3)
  const normals=new THREE.BufferAttribute(new Float32Array(length),3)
  const idx=[],section=[]
  for(let j=0;j<=sides;j++){
    const a=j*Math.PI*2/sides
    section.push([Math.cos(a),Math.sin(a)])
  }
  for(let i=0;i<count;i++)for(let j=0;j<sides;j++){
    const a=i*step+j,b=a+step
    idx.push(a,a+1,b,a+1,b+1,b)
  }
  geo.setAttribute('position',positions);geo.setAttribute('normal',normals);geo.setIndex(idx)
  const mesh=new THREE.Mesh(geo,material)
  const n=new V(),b=new V(),d=new V()
  function route(path){
    const nodes=new THREE.CatmullRomCurve3(path).getPoints(count)
    n.set(0,0,1)
    for(let i=0;i<=count;i++){
      const p=nodes[i]
      d.subVectors(nodes[Math.min(i+1,count)],nodes[Math.max(0,i-1)]).normalize()
      b.crossVectors(d,n).normalize()
      n.crossVectors(b,d).normalize()
      for(let j=0;j<=sides;j++){
        const [u,v]=section[j],k=i*step+j
        const x=n.x*u+b.x*v,y=n.y*u+b.y*v,z=n.z*u+b.z*v
        normals.setXYZ(k,x,y,z)
        positions.setXYZ(k,p.x+x*.495,p.y+y*.495,p.z+z*.495)
      }
    }
    positions.needsUpdate=normals.needsUpdate=true
    geo.computeBoundingSphere()
  }
  return {mesh,route}
}

export function testInstrument(group,model,kit){
  const {add,satin,polished,plate,texture,turn,shadow,flat}=kit
  const {x,y,w,h,z}=dial
  const light=satin(0xe3e2da,0x393933),steel=polished(),brass=polished(true)
  const dark=satin(ink,0x292820),trim=satin(0x4d504e),edge=satin(0xacada8)
  const shell=new THREE.Group()
  shell.position.set(x,y,0);group.add(shell)
  for(const [blur,opacity,dy] of [[1.04,.46,.6],[2.45,.22,1.2]]){
    const base=shadow(w-.2,h-.4,blur,opacity)
    base.position.set(.5,-dy,-3.84);shell.add(base)
  }
  const slab=(ww,hh,r,a,b,mat,bevel,cy=0)=>{
    const m=plate(shell,ww,hh,r,a,b,mat,bevel)
    m.position.y=cy
    return m
  }
  slab(w-.8,h-.8,2.2,-3.8,.75,dark,.18)
  slab(w,h,2.48,-3.12,2.0,edge,.31)
  slab(w-.24,h-.24,2.38,-1.16,.23,trim,.07)
  slab(w,h,2.48,-.96,z+.96,light,.5)
  // The recessed black glass and its metal lip sit above the seam.
  const cy=4.10
  slab(19.8,12.25,1.68,z-.13,.26,edge,.093,cy)
  slab(19.53,12,1.58,z+.025,.20,dark,.075,cy)
  const screen=texture(1024,518,()=>{},true)
  const glass=new THREE.MeshBasicMaterial({map:screen,transparent:true,depthWrite:false})
  const face=add(shell,new THREE.PlaneGeometry(19,11.68),glass,0,cy,z+.232)
  face.renderOrder=2
  const led=flat(0x2c8460)
  const lampX=-6.67
  add(shell,new THREE.CircleGeometry(.54,36),dark,lampX,.5*h-1.25,z+.012)
  add(shell,new THREE.CircleGeometry(.38,36),led,lampX,.5*h-1.25,z+.03)
  for(let j=0;j<8;j++){
    const dot=plate(shell,.35,1.2,.16,z+.002,.034,trim,.012)
    dot.position.x=3.62+j*.59;dot.position.y=.5*h-1.19
  }
  // Each inlet is marked with its fixed channel. The movable plugs carry
  // the originating probe number, independent of their current position.
  const number=(holder,id,x,y,z,size,color)=>{
    const map=texture(128,128,ctx=>{
      ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle'
      ctx.font='bold 116px Arial, sans-serif';ctx.fillText(id,64,70)
    },true)
    add(holder,new THREE.PlaneGeometry(size,size),new THREE.MeshBasicMaterial({map,transparent:true}),x,y,z).renderOrder=3
  }
  const boxInk=0x282d2e,rings=[]
  for(const channel of [3,4]){
    const px=jackX(channel)
    const dock=new THREE.Group()
    dock.position.set(px,jackY,z);group.add(dock)
    const polarity=channel===3?orange:boxInk
    add(dock,turn([[2.07,.01],[2.06,.14],[1.91,.24],[1.52,.25],[1.48,.22],[1.43,.01]]),satin(polarity))
    add(dock,turn([[1.51,.14],[1.51,.28],[1.42,.34],[.83,.34],[.79,.29],[.77,.015]]),steel)
    add(dock,turn([[1.3,.23],[1.33,.42],[1.15,.54],[.6,.54],[.54,.4],[.54,-.02]]),dark)
    add(dock,new THREE.CircleGeometry(.68,34),flat(0x050504),0,0,.017)
    const rim=add(dock,new THREE.RingGeometry(2.31,2.56,52),flat(0xd24311),0,0,.017)
    rim.visible=false
    rings.push(rim)
    number(group,channel,px+(channel===3?3.62:-3.62),jackY+.04,z+.027,2.84,'#222421')
  }
  const leads=[]
  const front=-model.h/2-2.95
  for(const id of [3,4]){
    const color=id===3?orange:boxInk
    const jacket=satin(color,0x302e2b)
    const px=model.points[id-1].x
    const outlet=new THREE.Group()
    outlet.position.set(px,front,-2.43);outlet.rotation.x=Math.PI/2
    group.add(outlet)
    add(outlet,turn([[1.24,-.3],[1.24,.16],[1.16,.22],[.96,.22]]),steel)
    add(outlet,turn([[.98,.11],[.94,.36],[.85,.42],[.81,1.1],[.74,1.22],[.56,2.21],[0,2.21]]),jacket)
    for(let i=0;i<3;i++)add(outlet,turn([[.74-i*.05,1.26+i*.31],[.74-i*.05,1.4+i*.31]]),jacket)
    const plug=new THREE.Group()
    group.add(plug)
    add(plug,turn([[0,-2.20],[.36,-2.13],[.43,-1.97],[.43,.79],[0,.83]]),brass)
    add(plug,turn([[.85,.55],[1.10,.55],[1.16,.70],[1.13,.88],[1.24,1],[1.28,2.33],[1.20,2.53],[1.05,2.62],[0,2.62]]),jacket)
    add(plug,turn([[1.113,.80],[1.16,.83],[1.16,.97]]),steel)
    add(plug,new THREE.CircleGeometry(.92,44),satin(color),0,0,2.638)
    number(plug,id,0,0,2.66,2.02,'#ffffff')
    const boot=new THREE.Group()
    plug.add(boot)
    boot.rotation.x=Math.PI/2;boot.position.z=1.71
    add(boot,turn([[.8,.82],[.81,1.26],[.74,1.56],[.64,2.68],[.53,2.93],[0,2.93]]),jacket)
    for(let i=0;i<4;i++)add(boot,turn([[.77-i*.038,1.53+i*.30],[.77-i*.038,1.69+i*.30]]),jacket)
    const cord=cable(jacket)
    group.add(cord.mesh)
    // On the table, contact shadows narrow under the resting length of cable.
    const cableShadow=texture(420,146,()=>{},true)
    cableShadow.generateMipmaps=false
    cableShadow.minFilter=THREE.LinearFilter
    add(group,new THREE.PlaneGeometry(58,18),new THREE.MeshBasicMaterial({map:cableShadow,transparent:true,depthWrite:false}),13,-17,-3.86)
    const shadowCtx=cableShadow.image.getContext('2d')
    function route(channel,t){
      const {head,path:points}=leadRoute(id,channel,t,px,front)
      plug.position.set(head.x,head.y,head.z)
      const path=points.map(p=>new V(...p))
      cord.route(path)
      const s=shadowCtx
      s.resetTransform()
      s.clearRect(0,0,420,146)
      s.lineCap='round';s.lineJoin='round'
      s.setTransform(.5,0,0,.5,0,0)
      s.beginPath()
      for(const p of new THREE.CatmullRomCurve3(path.slice(0,7)).getPoints(48)){
        s.lineTo((p.x+16.26)*840/58,(-7.64-p.y)*292/18)
      }
      s.strokeStyle='#231e15';s.lineWidth=16
      s.globalAlpha=.30;s.filter='blur(3px)';s.stroke()
      s.globalAlpha=.15;s.filter='blur(7px)';s.stroke()
      cableShadow.needsUpdate=true
    }
    for(const m of [outlet,plug,cord.mesh]){
      m.traverse(o=>{if(o.isMesh)o.userData.connector=true})
    }
    leads.push({id,route,plug})
  }
  let last,seen
  function show(record,t=0){
    const result=record.scan?(record.scan[0]?.join(' — ')||'待连接'):(t>0&&t<1?null:record.passes)
    if(last!==result){
      last=result
      led.color.setHex(result===null||record.scan?0xffb956:result?0x00af75:0xff572c)
      displayFace(screen.image.getContext('2d'),result)
      screen.needsUpdate=true
    }
    const value=record.wiring[2]*2+t
    if(value===seen)return
    seen=value
    for(const {route,id} of leads)route(record.wiring[id-1],t)
  }
  function highlight(on){
    for(const ring of rings)ring.visible=on
  }
  function nearPlug(camera,ndc,w,h){
    return leads.some(({plug})=>{
      const p=plug.position.clone()
      p.z+=2.6
      p.project(camera)
      return p.z>0&&p.z<1&&Math.hypot((p.x-ndc.x)*w/2,(p.y-ndc.y)*h/2)<19
    })
  }
  return {show,highlight,nearPlug}
}
