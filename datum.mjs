import {boardGeometry, readBoard} from './eda.mjs'
import {digest, eligible, faceLabels, planDigest, selectedMirrorX} from './workflow.mjs'

const mm = n => n * 0.0254
const positive = n => Number.isFinite(n) && n > 0
const ensure = (condition, message) => { if (!condition) throw Error(message) }

// Only accept a single, axis-aligned rectangular outline. If both records
// exist they must describe the same path, including the corner radius.
function frame({outline, board}) {
  const edges = [...outline.values()].filter(r =>
    r.data.layerId === 11 || r.data.polyType === 'BOARD_OUTLINE')
  if (edges.length !== 1 || board.size > 1) return null
  const {data, line} = edges[0]
  const path = data.path
  if (data.layerId !== 11 || data.polyType !== 'BOARD_OUTLINE' ||
      !Array.isArray(path) || path.length !== 7 || path[0] !== 'R') return null
  const [,x,y,w,h,angle,r] = path
  if (![x,y,r].every(Number.isFinite) || !positive(w) || !positive(h) ||
      angle !== 0 || r < 0 || r > Math.min(w,h)/2) return null
  if (board.size && JSON.stringify(board.values().next().value.data.path) !== JSON.stringify([path])) return null
  return {x:mm(x),y:mm(y),w:mm(w),h:mm(h),r:mm(r),line}
}

function dimensions(pad, component) {
  const d = pad.defaultPad
  if (!positive(d?.width) || !positive(d.height) || pad.specialPad?.length) return null
  const {width,height,padType,radius} = d
  const circle = padType === 'ELLIPSE' && width === height
  const shapes = {RECT:'矩形',OVAL:'长圆',ELLIPSE:'椭圆'}
  const shape = circle ? '圆' : Object.hasOwn(shapes,padType) ? shapes[padType] : null
  const angle = (component?.data.angle ?? 0) +
    (component?.data.layerId === 2 ? -1 : 1) * (pad.padAngle ?? 0)
  // The local width and height are useful even when the copper contour
  // or the registration of its centre cannot be inferred.
  // TPcbPad.padOffsetX/Y are hole offsets in mil, not copper offsets.
  // https://prodocs.lceda.cn/cn/format/primitives/pcb/pad/
  const draw = !!shape && Number.isFinite(angle) && !radius &&
    (pad.hole === null || ((pad.padOffsetX ?? 0) === 0 && (pad.padOffsetY ?? 0) === 0))
  return {shape:shape || '默认尺寸',w:mm(width),h:mm(height),angle,draw}
}

function drill(pad) {
  const h = pad.hole
  if (h === null || (h?.width === 0 && h.height === 0)) return null
  const round = h?.holeType === 'ROUND' && positive(h.width) && h.width === h.height
  const slot = h?.holeType === 'SLOT' && positive(h.width) && positive(h.height)
  const kind = pad.plated === true ? '镀孔' : pad.plated === false ? '非镀孔' : '镀层未知'
  const centered = (pad.padOffsetX ?? 0) === 0 && (pad.padOffsetY ?? 0) === 0
  return {kind,round,slot,centered,w:round || slot ? mm(h.width) : null,h:slot ? mm(h.height) : null}
}

function collect(board, records) {
  const pads = new Map(), holes = []
  const byKey = new Map(board.pads.map(p => [p.key,p]))
  let plated = 0, unknown = 0
  function add(owner, component, {id,data,line}) {
    const key = JSON.stringify([board.uuid,owner,id])
    const size = dimensions(data,component)
    const hole = drill(data)
    pads.set(key,{size,hole,line})
    if (!hole) return
    if (hole.kind === '镀孔') { plated++; return }
    const pos = records.geometry(data,component)
    if (hole.kind !== '非镀孔' || !hole.round || data.layerId !== 12 ||
        !Number.isFinite(pos.x) || !Number.isFinite(pos.y) ||
        !hole.centered ||
        (byKey.get(key)?.net || data.netName)) { unknown++; return }
    const ref = component?.ref ?? '独立焊盘'
    const pin = data.num ? '.'+data.num : ''
    holes.push({x:pos.x,y:pos.y,d:hole.w,name:ref+pin, line,
      placement:component?.data ? byKey.get(key)?.line : null})
  }
  for (const [owner, component] of records.placed) {
    for (const row of component.pads.values()) add(owner,component,row)
  }
  for (const row of records.standalone.values()) add(null,null,row)
  return {pads,holes,plated,unknown}
}

// Standalone reference sheets deliberately never include the rest of the
// board. This richer view exists only in the user's open, local project.
export async function boardReference(source,pcbText) {
  ensure(source?.binding?.pcbHash && await digest(pcbText)===source.binding.pcbHash,
    '原板视图的文件与当前工程不符')
  const records=boardGeometry(pcbText)
  const {pads,holes}=collect(source.board,records)
  return {hash:source.binding.pcbHash,frame:frame(records),pads,holes,
    lines:records.lines,arcs:records.arcs,vias:records.vias}
}

export async function datumData(source,plan,pcbText,focus=1) {
  ensure(source?.id && source.id === plan?.sourceId && source.binding?.pcbHash &&
    source.binding.pcbHash === plan.binding?.pcbHash &&
    await digest(pcbText) === source.binding.pcbHash, '定位图的 PCB 原文与针表来源不符')
  const board = readBoard(pcbText)
  ensure(board.uuid === source.binding.uuid && board.name === source.binding.name &&
    board.version === source.binding.version, '定位图的板号或版本不符')
  const records = boardGeometry(pcbText)
  const {pads,holes,plated,unknown} = collect(board,records)
  const byKey = new Map(board.pads.map(p => [p.key,p]))
  const seen = new Set()
  ensure(Array.isArray(plan.points) && plan.points.length >= 2 && plan.points.length <= 64 &&
    Number.isInteger(focus) && focus > 0 && focus <= plan.points.length, '请指定有效的针号')
  const mirrorX=plan.face==='bottom'?selectedMirrorX(plan.points):null
  const pins = plan.points.map((point,index) => {
    const pad = byKey.get(point.key)
    ensure(pad && !seen.has(pad.key) && point.id === index+1 && eligible(pad,plan.face) &&
      ['ref','pin','line','net','side'].every(k => point[k] === pad[k]) &&
      point.sourceX === Number(pad.x.toFixed(6)) && point.sourceY === Number(pad.y.toFixed(6)),
      '第 '+(index+1)+' 针与 PCB 原始焊盘不符')
    const cardX=mirrorX===null?point.sourceX:Number((2*mirrorX-point.sourceX).toFixed(6))
    ensure(point.x===cardX && point.y===point.sourceY,'第 '+point.id+' 针的自检板坐标与接触面不符')
    seen.add(pad.key)
    const {size,hole,line} = pads.get(point.key)
    return {id:point.id,name:pad.ref+'.'+pad.pin,channel:point.channel,cardX,cardY:point.y,
      side:pad.side === 'both' ? '双面' : faceLabels[pad.side],x:pad.x,y:pad.y,
      line:pad.line,padLine:line,size,hole}
  })
  ensure(await planDigest(plan)===plan.id,'定位图与方案编号不符，请重新设计后导出')
  return {name:board.name,version:board.version,hash:source.binding.pcbHash,face:faceLabels[plan.face],mirrorX,
    focus,pins,holes,plated,unknown,frame:frame(records)}
}

// Centres are immutable. Move only the leaders and their labels, keeping
// clear of up to two selected pads, two reference holes and the origin.
// Reserve the rightmost 100 units of the 720 × 250 view for the axes.
export function labelSites(marks,other=[]) {
  const sites=[]
  const near=(p,q,w,h)=>Math.abs(p.x-q.x)<w && Math.abs(p.y-q.y)<h
  const passes=(a,b,q,r)=>{
    const dx=b.x-a.x, dy=b.y-a.y
    const t=Math.max(0,Math.min(1,((q.x-a.x)*dx+(q.y-a.y)*dy)/(dx*dx+dy*dy)))
    return (q.x-a.x-t*dx)**2+(q.y-a.y-t*dy)**2<r*r
  }
  for(const m of marks){
    let best, cost=Infinity
    function trySite(x,y){
      if(x<30||x>590||y<14||y>236)return
      const s={x,y}
      if(marks.some(t=>near(t,s,33,18))||sites.some(t=>near(t,s,58,27)))return
      let score=Math.hypot(x-m.x,y-m.y)+((y-m.y)*m.dy<0?10:0)
      if(other.some(t=>near(s,t,29,15)))score+=100
      if(other.some(t=>passes(m,s,t,5)))score+=60
      if(marks.some(t=>t!==m && passes(m,s,t,1.7)))score+=50
      for(const [i,t] of sites.entries()){
        const p=marks[i]
        if(passes(p,t,s,23)||passes(m,s,t,23))score+=100
        const cross=(u,v,w)=>(v.x-u.x)*(w.y-u.y)-(v.y-u.y)*(w.x-u.x)
        if(cross(p,t,m)*cross(p,t,s)<0 && cross(m,s,p)*cross(m,s,t)<0)score+=90
      }
      if(score<cost){best=s;cost=score}
    }
    for(const v of [1,-1,0,2,-2,3,-3])for(const u of [0,-1,1,-2,2])
      trySite(m.x+u*49,m.y+v*32*m.dy)
    // An independent grid also covers a pathological cluster at a corner.
    if(!best)for(let y=18;y<=234;y+=30)for(let x=33;x<=590;x+=62)trySite(x,y)
    sites.push(best)
  }
  return sites
}

// Both functions are serialized into the standalone file. They have no
// imports or captured state. Project-supplied strings enter the DOM as text.
function render(place) {
  const get = id => document.getElementById(id)
  const data = JSON.parse(get('data').textContent)
  const {pins,holes,frame,face,plated,unknown} = data
  const text = (id,value) => { get(id).textContent = value }
  const num = v => (Math.abs(v) < 0.0000005 ? 0 : v).toFixed(6).replace(/\.?0+$/,'')
  const xy = (p,o) => '('+num(p.x-o.x)+'，'+num(p.y-o.y)+')'
  const origin = {x:0,y:0}
  const relative = (p,q) => 'ΔX '+num(q.x-p.x)+'　ΔY '+num(q.y-p.y)+
    '　中心距 '+num(Math.hypot(q.x-p.x,q.y-p.y))
  const dims = p => {
    const d = p.size
    if (!d) return '尺寸未识别'
    if (d.shape === '圆') return '圆 Ø'+num(d.w)
    return d.shape+' '+num(d.w)+' × '+num(d.h)
  }
  const holeSize = p => {
    const h = p.hole
    if (!h) return '无钻孔'
    return h.kind+(h.round ? ' Ø'+num(h.w) : h.slot ?
      ' 槽 '+num(h.w)+' × '+num(h.h) : ' · 孔径未识别')
  }
  function option(id,value,label) {
    get(id).add(new Option(label,value))
  }
  const first = get('pin1'), second = get('pin2'), a = get('hole1'), b = get('hole2')
  for (const p of pins) {
    const label = p.id+' 号 · '+p.name+' · '+p.channel
    option('pin1',p.id,label)
    option('pin2',p.id,label)
  }
  first.value = data.focus
  second.value = data.focus === pins.length ? data.focus-1 : data.focus+1
  holes.forEach((p,i) => {
    const label = p.name+' · Ø'+num(p.d)+' · '+xy(p,origin)+' · 行 '+p.line
    option('hole1',i,label)
    option('hole2',i,label)
  })
  a.disabled = !holes.length
  text('board',data.name+' · 版本 '+data.version)
  text('hash','PCB SHA-256  '+data.hash)
  text('face',face+'接触')
  text('count',pins.length+' 针')
  const mirror=data.mirrorX!==null
  get('mirror').hidden=get('cardHead').hidden=!mirror
  if(mirror){
    const axis=Number(data.mirrorX.toFixed(7))
    text('mirror','背面自检板沿所选针位的中线 X = '+axis+' mm 左右翻转，Y 不变。对照原板时请读原板列。')
  }
  text('outline',frame ? '板框 '+num(frame.w)+' × '+num(frame.h)+' · 第 '+frame.line+' 行' :
    '板框未识别 · 仅显示已读点位')
  const status = holes.length ? holes.length+' 个非镀圆孔候选，用途待核实' :
    unknown ? '未识别到可用的非镀圆孔' : plated ? '焊盘钻孔均为镀孔，无非镀孔候选' :
      '已读焊盘均无钻孔'
  text('status',status+'。'+(plated && (holes.length || unknown) ? '镀孔 '+plated+' 个。' : '')+
    (unknown ? '另有 '+unknown+' 个孔未能判定。' : ''))
  function row(table,values) {
    const target=get(table)
    const line=(target.tBodies?.[0]??target).insertRow()
    for (const v of values) line.insertCell().textContent = v
  }
  for (const p of pins) {
    row('all',[p.id,p.channel,p.name,p.side,xy(p,origin),dims(p),holeSize(p),p.line+' / '+p.padLine])
  }
  function svg(root,tag,attrs,label) {
    const node = document.createElementNS('http://www.w3.org/2000/svg',tag)
    for (const key of Object.keys(attrs)) node.setAttribute(key,attrs[key])
    if (label) node.textContent = label
    root.append(node)
    return node
  }
  function cross(root,x,y,r) {
    svg(root,'path',{d:'M'+(x-r)+' '+y+'h'+2*r+'M'+x+' '+(y-r)+'v'+2*r,
      stroke:'#173b38','stroke-width':1.2})
  }
  function detail(id,p) {
    const root = get('shape'+id), d = p.size
    root.replaceChildren()
    const draw = d?.draw
    const max = Math.max(draw ? Math.hypot(d.w,d.h) : 0,p.hole?.round && p.hole.centered ? p.hole.w : 0)
    const scale = max ? 88/max : 0
    const group = svg(root,'g',{transform:'translate(54 54) rotate('+(draw ? -d.angle : 0)+')'})
    if (draw) {
      const w = d.w*scale, h = d.h*scale
      const paint = {stroke:'#99562b','stroke-width':1.5,fill:'#eab77a'}
      if (d.shape === '圆' || d.shape === '椭圆') {
        svg(group,'ellipse',{...paint,rx:w/2,ry:h/2})
      } else {
        svg(group,'rect',{...paint,x:-w/2,y:-h/2,width:w,height:h,rx:d.shape==='长圆' ? Math.min(w,h)/2 : 0})
      }
    }
    if (p.hole?.round && p.hole.centered) {
      svg(group,'circle',{r:p.hole.w*scale/2,fill:'#fffefa',stroke:'#996644'})
    }
    cross(root,54,54,9)
    text('title'+id,p.id+' 号 · '+p.name)
    text('channel'+id,p.channel+' · '+p.side)
    text('dim'+id,dims(p))
    text('drill'+id,holeSize(p))
    text('angle'+id,!draw ? '轮廓未识别，十字标记中心' :
      d.shape === '圆' ? '圆心为焊盘中心' : '长宽按局部轴 · 旋转 '+num(d.angle)+'°')
    text('line'+id,'针位 / 焊盘行 '+p.line+' / '+p.padLine)
  }
  function plot(p,q,h,k) {
    const root = get('plot')
    root.replaceChildren()
    const pts = pins.concat(holes)
    const xs = pts.map(t => t.x), ys = pts.map(t => t.y)
    if (frame) {
      xs.push(frame.x,frame.x+frame.w)
      ys.push(frame.y,frame.y-frame.h)
    }
    const left = Math.min(...xs), right = Math.max(...xs)
    const low = Math.min(...ys), high = Math.max(...ys)
    const scale = Math.min(520/Math.max(1,right-left),166/Math.max(1,high-low))
    const x = t => 310+(t.x-(left+right)/2)*scale
    const y = t => 125-(t.y-(low+high)/2)*scale
    if (frame) svg(root,'rect',{x:x(frame),y:y(frame),width:frame.w*scale,height:frame.h*scale,
      rx:frame.r*scale,fill:'#edf3ed',stroke:'#7b978d','stroke-width':1.4})
    const showOrigin=x(origin)>15 && x(origin)<605 && y(origin)>16 && y(origin)<235
    for (const t of holes) {
      svg(root,'circle',{cx:x(t),cy:y(t),r:t.d*scale/2,fill:'#fffefa',stroke:'#78877f','stroke-width':1})
    }
    for (const t of pins) {
      svg(root,'circle',{cx:x(t),cy:y(t),r:3.5,fill:'#78968b'})
    }
    if (h && k) svg(root,'line',{x1:x(h),y1:y(h),x2:x(k),y2:y(k),stroke:'#456d87','stroke-dasharray':'5 3'})
    svg(root,'line',{x1:x(p),y1:y(p),x2:x(q),y2:y(q),stroke:'#af4e1b','stroke-width':1.6})
    const marks=[]
    const mark=(t,label,color,dy)=>marks.push({x:x(t),y:y(t),label,color,dy})
    const delta = y(p)<=y(q)?-1:1
    mark(p,p.id+' 号','#a34014',delta)
    mark(q,q.id+' 号','#a34014',-delta)
    if(h)mark(h,'A','#365e82',-1)
    if(k)mark(k,'B','#365e82',1)
    if(showOrigin)mark(origin,'O','#173b38',-1)
    const other=pts.filter(t=>t!==p&&t!==q&&t!==h&&t!==k).map(t=>({x:x(t),y:y(t)}))
    const sites=place(marks,other)
    for(const [i,m] of marks.entries()){
      svg(root,'line',{x1:m.x,y1:m.y,x2:sites[i].x,y2:sites[i].y,stroke:m.color,'stroke-width':1.2})
    }
    for(const [i,m] of marks.entries()){
      const close=marks.some(t=>t!==m&&Math.hypot(t.x-m.x,t.y-m.y)<10)
      if(m.label==='O')cross(root,m.x,m.y,5)
      else svg(root,'circle',{cx:m.x,cy:m.y,r:close?1.5:4.5,fill:m.color,stroke:'#fffefa','stroke-width':close ? 0.4 : 1})
      svg(root,'text',{x:sites[i].x,y:sites[i].y+5,'text-anchor':'middle',fill:m.color,
        stroke:'#fffefa','stroke-width':5,'paint-order':'stroke','font-weight':700},m.label)
    }
    svg(root,'path',{d:'M650 66V20l-5 8m5-8l5 8M650 66h44l-8-5m8 5l-8 5',
      stroke:'#173b38',fill:'none','stroke-width':2})
    svg(root,'text',{x:661,y:25},'+Y')
    svg(root,'text',{x:674,y:85},'+X')
    const legend=(y,color,label,fill=color)=>{
      svg(root,'circle',{cx:633,cy:y-5,r:4,stroke:color,fill})
      svg(root,'text',{x:645,y,fill:color},label)
    }
    legend(176,'#a34014','所选针位')
    legend(199,'#52665f','其余针位','#78968b')
    if(holes.length)legend(222,'#456d87','参考孔',h?'#456d87':'#fffefa')
  }
  function update() {
    const p = pins[first.value-1], q = pins[second.value-1]
    const h = holes[a.value]
    b.disabled = !h
    for (const c of b.options) {
      const candidate=holes[c.value]
      c.disabled=!!(h && candidate && num(h.x)===num(candidate.x) && num(h.y)===num(candidate.y))
    }
    if(!h||b.selectedOptions[0]?.disabled)b.value=''
    const k=holes[b.value]
    get('reference').hidden = !h
    text('pair',p.id+' 号 → '+q.id+' 号')
    text('distance',relative(p,q))
    text('axis',k ? 'A → B 供辨向，坐标轴沿用工程方向' : '工程 +X')
    get('coordsTable').classList.toggle('one',!h)
    get('coordsTable').classList.toggle('two',!k)
    detail(1,p)
    detail(2,q)
    get('coords').replaceChildren()
    for (const t of [p,q]) {
      const cells=[t.id+' 号',xy(t,origin),h ? xy(t,h) : '—',k ? xy(t,k) : '—']
      if(mirror)cells.push(xy({x:t.cardX,y:t.cardY},origin))
      row('coords',cells)
    }
    get('holes').replaceChildren()
    for (const [label,t] of [['A',h],['B',k]]) {
      if (t) row('holes',[label,t.name,'Ø'+num(t.d),xy(t,origin),t.placement ? t.placement+' / '+t.line : t.line])
    }
    text('baseline',k ? 'A → B　'+relative(h,k) : '参考孔 A · 方向沿工程 +X')
    plot(p,q,h,k)
  }
  first.onchange = () => {
    if (first.value === second.value) second.value = first.value === '1' ? 2 : first.value-1
    update()
  }
  second.onchange = () => {
    if (first.value === second.value) first.value = second.value === '1' ? 2 : second.value-1
    update()
  }
  a.onchange = () => {
    if (!a.value || a.value === b.value) b.value = ''
    update()
  }
  b.onchange = update
  get('extra').onchange = () => { get('appendix').hidden = !get('extra').checked }
  get('print').onclick = () => window.print()
  update()
}
const css = `
*{box-sizing:border-box}
body{margin:0;background:#ecebe5;color:#193c37;font:16px/1.55 "Microsoft YaHei","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main,form{max-width:960px;margin:20px auto;padding:28px 36px;background:#fffefa}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) auto;gap:12px 18px;align-items:center}
select,button{font:inherit;color:inherit;border:1px solid #9eaea4;background:white;padding:7px 10px;border-radius:5px}
select{display:block;width:100%;min-width:0;margin-top:4px}
select:disabled{color:#59675e;background:#f1f1ec}
button{background:#174b3f;color:white;padding:10px 20px;cursor:pointer}
p,h1,h2,h3{margin:0;overflow-wrap:anywhere}
h1{font-size:26px;line-height:1.3;margin:5px 0}
h2{font-size:18px}
h3{font-size:16px}
header,.summary,.title{display:flex;justify-content:space-between;align-items:baseline;gap:10px;flex-wrap:wrap}
header{border-bottom:2px solid #1b564c;padding-bottom:10px}
header span{font-size:1rem}
section{margin-top:16px}
.muted,footer{color:#52665f;font-size:1rem}
strong{font-weight:700;color:#a34014}
#plot{width:100%;max-height:328px;display:block;border-bottom:1px solid #dde1da;font-size:16px}
.summary{padding:8px 0;border-bottom:1px solid #dde1da}
.pads{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
article{display:flex;gap:16px;align-items:center;min-width:0}
article svg{flex:0 0 24%;max-width:112px}
article div{min-width:0}
article p{font-size:1rem}
table{border-collapse:collapse;width:100%;text-align:left;margin-top:6px;overflow-wrap:anywhere}
td,th{padding:5px 7px;border-bottom:1px solid #d9dfd6}
th{background:#edf2ec;font-weight:600}
#mirror{margin-top:7px;color:#84380f}
#coordsTable td:nth-child(5){font-weight:600}
#coordsTable.one tr>:nth-child(3),#coordsTable.two tr>:nth-child(4){display:none}
tr{break-inside:avoid}
#all{font-size:1rem}
footer{border-top:1px solid #dde1da;margin-top:16px;padding-top:8px}
#hash{font:16px/1.5 Consolas,monospace}
@media(max-width:660px){
 main,form{padding:16px;margin:0 auto}
 form,.pads{grid-template-columns:1fr;gap:14px}
 form{border-bottom:1px solid #bccbc1}
 table{font-size:1rem}
 td,th{padding:5px}
 .scroll{overflow-x:auto}
 #all{min-width:680px}
}
@page{size:A4;margin:11mm}
@media print{
 *{print-color-adjust:exact}
 body,main{background:white;margin:0;padding:0;font-size:10pt}
 form{display:none}
 h1{font-size:18pt}
 h2,h3{font-size:13pt}
 #plot{height:65mm}
 section{margin-top:3mm}
 header,.summary,td,th{padding:1mm}
 article p,.muted,th,footer,header span{font-size:9.5pt}
 #hash{font-size:9pt}
 article svg{max-width:22mm}
 #appendix{break-before:page}
 #all{font-size:9pt}
 #all td,#all th{padding:.6mm;line-height:1.24}
 thead{display:table-header-group}
}
`

function panel(index) {
  return `<article>
    <svg id="shape${index}" aria-label="焊盘局部放大" viewBox="0 0 108 108"></svg>
    <div>
      <h3 id="title${index}"></h3>
      <p id="channel${index}"></p>
      <p><strong id="dim${index}"></strong>　<span id="drill${index}"></span></p>
      <p id="angle${index}" class="muted"></p>
      <p id="line${index}" class="muted"></p>
    </div>
  </article>`
}

export async function datumHTML(source,plan,pcbText,focus=1) {
  const data = await datumData(source,plan,pcbText,focus)
  const json = JSON.stringify(data).replace(/[<>&\u2028\u2029]/g,c =>
    '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>先验夹具 · 原板定位图</title>
<style>${css}</style>
</head>
<body>
<form>
  <label>起点针号<select id="pin1"></select></label>
  <label>终点针号<select id="pin2"></select></label>
  <button id="print" type="button">打印 / 存为 PDF</button>
  <label>参考孔 A<select id="hole1"><option value="">沿用工程原点 O</option></select></label>
  <label>参考孔 B<select id="hole2"><option value="">沿用工程 +X 方向</option></select></label>
  <label><input id="extra" type="checkbox"> 附完整针表</label>
</form>
<main>
  <header>
    <div>
      <p class="muted" id="board"></p>
      <h1>原板定位图　<strong id="pair"></strong></h1>
      <p><b>元件面朝上</b>　+X 向右，+Y 向上　单位 mm</p>
    </div>
    <p><b id="face"></b>　<span id="count"></span></p>
  </header>
  <section>
    <div class="title"><h2>工程原点 O (0，0)</h2><span class="muted" id="outline"></span></div>
    <svg id="plot" role="img" aria-label="元件面俯视图" viewBox="0 0 720 250"></svg>
    <div class="summary">
      <strong id="distance"></strong>
      <span class="muted">方向基准　<b id="axis"></b></span>
    </div>
  </section>
  <section class="pads">${panel(1)}${panel(2)}</section>
  <section>
    <h2>焊盘中心坐标</h2>
    <div class="scroll"><table id="coordsTable">
      <thead><tr><th>针号</th><th>原板 (X，Y)</th><th>相对 A (ΔX，ΔY)</th><th>相对 B (ΔX，ΔY)</th><th id="cardHead" hidden>自检板 (X，Y)</th></tr></thead>
      <tbody id="coords"></tbody>
    </table></div>
    <p id="mirror" hidden></p>
  </section>
  <section>
    <h2>定位孔需实物确认</h2>
    <p id="status"></p>
    <div id="reference" hidden>
      <table>
        <thead><tr><th>参考孔</th><th>来源</th><th>孔径</th><th>相对 O (X，Y)</th><th>原文行</th></tr></thead>
        <tbody id="holes"></tbody>
      </table>
      <p id="baseline"></p>
    </div>
  </section>
  <footer>
    <p>坐标取自 PCB 原文，背面接触时仍按元件面读图。局部各自放大，按标注数值复核。钻孔统计限焊盘，不含走线过孔。</p>
    <p id="hash"></p>
  </footer>
  <section id="appendix" hidden>
    <h2>完整针表 · 元件面坐标 / mm</h2>
    <div class="scroll"><table id="all">
      <thead><tr><th>针号</th><th>通道</th><th>焊盘</th><th>板面</th><th>相对 O (X，Y)</th><th>焊盘尺寸</th><th>钻孔</th><th>针位 / 焊盘行</th></tr></thead>
      <tbody></tbody>
    </table></div>
  </section>
</main>
<script type="application/json" id="data">${json}</script>
<script>(${render.toString()})(${labelSites.toString()});</script>
</body>
</html>`
}

