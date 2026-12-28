// The two removable headers only illustrate the 2 x 20 demonstration.
// Socket centres come from the actual fixture, never from a reflected board edge.
export function headerRows(points) {
  if (points.length!==40) return null
  const a=points.slice(0,20), b=points.slice(20).reverse()
  const near=(x,y)=>Math.abs(x-y)<1e-5
  if (!a.every((p,i)=>p.id===i+1 && b[i].id===40-i &&
    near(p.x,b[i].x) && near(p.x,a[0].x+i*2.54) &&
    near(p.y,a[0].y) && near(b[i].y,b[0].y)) || !(a[0].y-b[0].y>4)) return null
  return {x:(a[0].x+a.at(-1).x)/2, columns:a.map(p=>p.x), rows:[a[0].y,b[0].y]}
}

export function couplingAt(rows,reversed,progress) {
  const ease=(start,end)=>{
    const k=Math.min(1,Math.max(0,(progress-start)/(end-start)))
    return k*k*k*(10+k*(-15+6*k))
  }
  const blend=ease(0,.16)-ease(.86,1)
  const lift=ease(.16,.36)-ease(.66,.83)
  const travel=ease(.36,.66)
  const coupled=progress<=.16?!reversed:progress<.83?null:reversed
  // Orange always carries instrument channels 1–20. The moving connectors
  // clear the tips before changing row and are separated while passing.
  const places=[0,1].map(i=>{
    const from=rows[reversed?i:1-i],to=rows[reversed?1-i:i]
    return {y:from+(to-from)*travel,z:7.62+(i?2.6:9)*lift}
  })
  return {blend,places,coupled}
}

export function withCouplers(hull,layout) {
  const corners=[...hull.corners]
  for(const x of [layout.x-26,layout.x+26])for(const row of layout.rows)
    for(const y of [row-1.8,row+1.8])corners.push({x,y,z:19.6})
  return {...hull,corners}
}
