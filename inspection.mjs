// The board and the harness are independent. The tester only sees the
// remapped contacts. Keep the drawing, verdict and detail table in lockstep.
import {remapPairs} from './mirror.mjs'

export const swapped=[1,2,4,3]
export const normalBoard=[[1,3],[2,4]]
export const wrongBoard=[[1,4],[2,3]]

export function measureFour(goodBoard,corrected){
  const dut=goodBoard?normalBoard:wrongBoard
  const wiring=corrected?[1,2,3,4]:swapped
  const reading=remapPairs(dut,wiring)
  const passes=reading.length===normalBoard.length &&
    normalBoard.every(([a,b],k)=>reading[k][0]===a&&reading[k][1]===b)
  return {dut,wiring,reading,passes}
}

// Front edge of the demonstration rig, in model space. The two jacks face
// back towards the fixture, in mirror order. Leads 1 and 2 remain fixed.
// None of the illustrative housing geometry is exported to a PCB.
export const dial={x:29.85,y:3.1,w:22.4,h:25.4,z:2.4}
export const jackX=channel=>dial.x+(channel===3?5.06:-5.06)
export const jackY=dial.y-7.37

// Lift both pins clear, pass on separate arcs, then seat them, with the
// electrical reading withheld while either of the brass tips is in flight.
function smooth(t){
  t=Math.min(1,Math.max(0,t))
  return t*t*(3-2*t)
}
export function plugPose(id,channel,t=0){
  const f=smooth((t-.20)/.59)
  const across=Math.sin(Math.PI*f)
  const lift=smooth(t/.23)*smooth((1-t)/.24)
  const x=jackX(channel)
  return {
    x:x+(jackX(7-channel)-x)*f,
    y:jackY+(id===3?1:-1)*across*1.45,
    z:dial.z+lift*(id===3?6.45:3.3)
  }
}

// The orange lead is already above the black one at the crossover. Keep it
// above the other plug throughout both directions of travel.
export function leadRoute(id,channel,t,px,front){
  const head=plugPose(id,channel,t)
  const {x,y}=head,z=head.z+1.71
  const arc=Math.abs((y-jackY)/1.45)
  const orange=id===3
  const bend=orange?-22.64:-18.99
  const height=orange?-3.05:-2.84
  return {head,path:[
    [px,front-1.8,-2.43],[px,front-2.5,-2.44],
    [px+(orange?1.45:1),bend+1.24,height],[px+(orange?6.6:3.85),bend,height],
    [(px+x)/2+(orange?1.8:.48),bend-.06,height],
    [x-(orange?4.7:2.65),bend+.96,height+(orange?.46+.6*arc:.28)],
    [x-(orange?.95:.3),orange?-17.75:-15.78,orange?.80+2.8*arc:1.7],
    [x,y-6.41,z-.4-(orange?0:1.15*arc)],[x,y-2.2,z]
  ]}
}

export function meterFrame(hull){
  const corners=hull.corners.slice()
  const bounds=(x1,x2,y1,y2,z1,z2)=>{
    for(const x of [x1,x2])for(const y of [y1,y2])for(const z of [z1,z2])corners.push({x,y,z})
  }
  const {x,y,w,h,z}=dial
  bounds(x-w/2,x+w/2,y-h/2,y+h/2,-3.82,z+.45)
  bounds(x-7,x+7,jackY-4,jackY+2.5,z,z+9.2)
  bounds(-8.15,11,-23.28,-15.2,-3.74,-1.8)
  bounds(8.2,35.6,-19.72,-12,-3.48,2.55)
  bounds(11,31.8,-23.28,-17.1,-3.71,1.74)
  bounds(19.5,36.2,-14,-7,z-1.5,z+8.58)
  return {corners,distance:103}
}

export const meterPose=()=>({x:13.75,y:-3.8,z:1,yaw:.18,tilt:.69,fit:1,dx:0,dy:0,width:56,height:34})

// Orthographic companion for machines without WebGL and for the top view.
// Keep the two extra leads outside the board drawing. They are harness
// connections, never copper to send to the PCB exporter.
export function flatInstrument(record){
  const x=channel=>channel===3?685:535
  const read=record.scan?(record.scan[0]?.join(' — ')||'待连接'):record.passes?'合格':'不合格'
  const lit=record.scan?'#ffdb7c':record.passes?'#66fac1':'#ff865c'
  const color=id=>id===3?'#e64b1c':'#262a28'
  let svg='<g text-anchor="middle" font-weight="bold"><rect x="420" y="26" width="381" height="290" rx="44" fill="#a7a79f"/>'+
    '<rect x="420" y="19" width="381" height="283" rx="44" fill="#e5e4da" stroke="#bfbbb0" stroke-width="2"/>'+
    '<rect x="443" y="43" width="335" height="132" rx="23" fill="#16201f"/>'+
    '<text x="611" y="132" font-size="67" fill="'+lit+'">'+read+'</text>'
  for(const target of [4,3]){
    svg+='<circle cx="'+x(target)+'" cy="238" r="39" fill="'+color(target)+'"/>'+
      '<text x="'+(x(target)+(target===4?-66:66))+'" y="251" font-size="39" fill="#232623">'+target+'</text>'
  }
  if(!record.scan)svg+='<g data-act="rewire" tabindex="0" role="button" aria-label="对调两根测试线">'
  for(const id of [4,3]){
    const px=x(record.wiring[id-1]),py=id===3?425:364
    const start=id===3?91:288
    const path='M'+start+' 308 V'+(py-35)+' Q'+start+' '+py+' '+(start+35)+' '+py+' H'+(px-54)+' Q'+px+' '+py+' '+px+' '+(py-54)+' V238'
    svg+='<path d="'+path+'" stroke="#f7f6f2" stroke-width="24" fill="none"/>'+
      '<path d="'+path+'" stroke="'+color(id)+'" stroke-width="16" fill="none"/>'+
      '<circle cx="'+px+'" cy="238" r="27" fill="'+color(id)+'" stroke="#efebe3" stroke-width="4"/>'+
      '<text x="'+px+'" y="251" font-size="38" fill="#fff">'+id+'</text>'
  }
  return svg+(record.scan?'':'</g>')+'</g>'
}
