// At the target plane one pixel spans scale millimetres. The camera is
// physically offset from that plane. Project the actual 3-D envelope again
// after orbiting, instead of using the size of the original isometric view.
export function envelope(model,view,jumpers=false){
  const bed=view==='fixture',source=view==='source'
  const w=model.w+(bed?5.6:.08),h=model.h+(bed?5.6:.08)
  const corners=[]
  const box=(left,right,bottom,top,lo,hi)=>{
    for(const x of [left,right])for(const y of [bottom,top])for(const z of [lo,hi])
      corners.push({x,y,z})
  }
  box(-w/2,w/2,-h/2,h/2,bed?-3.81:source?0:-1.62,bed?6.04:.105)
  if(bed)for(const p of model.points)box(p.x-.54,p.x+.54,p.y-.54,p.y+.54,5.82,7.6)
  if(jumpers&&!bed)for(const p of model.points)box(p.x-.3,p.x+.3,p.y-.3,p.y+.3,0,4.25)
  // Size the lens to the object, not the viewport. A change of window size
  // changes the framing, never the convergence of edges.
  const distance=Math.max(32,Math.max(w,h)*(bed?1.95:1.78))
  return {corners,distance}
}

export function project(p,pose,distance){
  const {yaw,tilt}=pose
  const sin=Math.sin(yaw),cos=Math.cos(yaw)
  const x=p.x-pose.x,y=p.y-pose.y,z=p.z-pose.z
  const across=cos*x+sin*y,back=-sin*x+cos*y
  const rise=Math.sin(tilt),up=Math.cos(tilt)
  const depth=distance+back*rise-z*up
  return {x:across*distance/depth,y:(back*up+z*rise)*distance/depth,depth}
}

export function frameLens(hull,pose,width,height){
  const {distance,corners}=hull
  let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity
  for(const p of corners){
    const q=project(p,pose,distance)
    x0=Math.min(x0,q.x);x1=Math.max(x1,q.x)
    y0=Math.min(y0,q.y);y1=Math.max(y1,q.y)
  }
  const safeX=Math.min(.08*width,Math.max(18,.046*width))
  const safeY=Math.min(.09*height,Math.max(16,.060*height))
  const scale=Math.max((x1-x0)/(width-2*safeX),(y1-y0)/(height-2*safeY))
  return {scale,dx:(x1+x0)/2/scale,dy:-(y1+y0)/2/scale}
}
