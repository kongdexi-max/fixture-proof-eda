import test from 'node:test'
import assert from 'node:assert/strict'
import {datumData,datumHTML,labelSites} from './datum.mjs'
import {exampleFile,openSource,pickRows,design} from './workflow.mjs'

const file = exampleFile('four')

test('靠近的孔、探针和原点不共用文字位置，也不把编号排到图外',()=>{
  const check=marks=>{
    const labels=labelSites(marks)
    assert.equal(labels.length,marks.length)
    for(const [i,p] of labels.entries()){
      assert.ok(p.x>=30&&p.x<=590&&p.y>=14&&p.y<=236)
      for(const q of labels.slice(0,i))assert.ok(Math.abs(p.x-q.x)>=58||Math.abs(p.y-q.y)>=27)
      for(const m of marks)assert.ok(Math.abs(p.x-m.x)>=33||Math.abs(p.y-m.y)>=18)
    }
  }
  check([{x:298,y:56,dy:-1},{x:298,y:54,dy:-1},{x:322,y:54,dy:1}])
  for(const x of [16,50,310,570,604])for(const y of [17,42,125,208,234]){
    check(Array.from({length:5},(_,i)=>({x:x+i/4,y:y-i/2,dy:i%2?1:-1})))
    check(Array.from({length:5},(_,i)=>({x,y,dy:i%2?1:-1})))
  }
})
test('窄长板上孔与焊盘很近，标线绕开其他探针与已有文字',()=>{
  const marks=[{x:298,y:53,dy:-1},{x:322,y:53,dy:1},{x:298,y:56,dy:-1},{x:322,y:58,dy:1}]
  const free=[{x:298,y:67},{x:322,y:67}]
  const labels=labelSites(marks,free)
  const onSegment=(a,b,q)=>{
    const dx=b.x-a.x,dy=b.y-a.y
    const t=Math.max(0,Math.min(1,((q.x-a.x)*dx+(q.y-a.y)*dy)/(dx*dx+dy*dy)))
    return Math.hypot(q.x-a.x-t*dx,q.y-a.y-t*dy)
  }
  for(const [i,m] of marks.entries()){
    for(const q of free)assert.ok(onSegment(m,labels[i],q)>4)
    for(const [j,t] of labels.entries())if(i!==j)assert.ok(onSegment(m,labels[i],t)>12)
  }
})

async function setup(pcbText=file.pcbText,face='top',input=file) {
  const source = await openSource({...input,pcbText})
  const rows = pickRows(source,source.board.pads,[1,2])
  const plan = await design(source,rows,{face})
  return [source,plan,pcbText]
}

function change(text,type,edit) {
  return text.split('\n').map(line => {
    if (!line.startsWith('{"type":"'+type+'"')) return line
    const [header,body] = line.split('||')
    const data = JSON.parse(body.slice(0,-1))
    edit(data)
    return header+'||'+JSON.stringify(data)+'|'
  }).join('\n')
}

function drill(id,x,y,extra={}) {
  const head = {type:'PAD',id,ticket:1000}
  const pad = {layerId:12,centerX:x,centerY:y,num:'',netName:'',plated:false,
    hole:{holeType:'ROUND',width:100,height:100},...extra}
  return JSON.stringify(head)+'||'+JSON.stringify(pad)+'|\n'
}

test('内置样板保留工程原点、板框、焊盘尺寸和独立针号，针号顺序来自方案',async()=>{
  const args = await setup()
  const data = await datumData(...args,4)
  assert.equal(data.focus,4)
  assert.equal(data.pins.length,4)
  assert.deepEqual(data.holes,[])
  assert.equal(data.plated,0)
  assert.equal(data.unknown,0)
  assert.equal(data.frame.x,4.572)
  assert.equal(data.frame.y,0.635)
  assert.equal(data.frame.w,21.336)
  assert.equal(data.frame.r,0.762)
  assert.equal(data.pins[0].size.w,1.27)
  assert.equal(data.pins[0].size.shape,'圆')
  assert.equal(data.pins[0].hole,null)
  assert.equal(data.mirrorX,null)
  assert.deepEqual(data.pins.map(p=>[p.cardX,p.cardY]),args[1].points.map(p=>[p.x,p.y]))
  const html = await datumHTML(...args,4)
  assert.match(html,/元件面朝上/)
  assert.match(html,/打印 \/ 存为 PDF/)
  assert.doesNotMatch(html,/<script[^>]+src=|<link[^>]+href=/)
  const embedded = JSON.parse(html.match(/<script type="application\/json" id="data">(.+?)<\/script>/)[1])
  assert.deepEqual(embedded,data)
})

test('40 针完整导出，首末针保留工程坐标，拒绝无效针号',async()=>{
  const original = exampleFile('forty')
  const args = await setup(original.pcbText,'top',original)
  const data = await datumData(...args,40)
  assert.equal(data.pins.length,40)
  assert.deepEqual(data.pins.map(p=>p.id),Array.from({length:40},(_,i)=>i+1))
  assert.equal(data.pins[0].x,0)
  assert.equal(data.pins[39].y,-15.24)
  await assert.rejects(datumHTML(...args,41),/针号/)
})

test('参考孔只从无网的非镀圆孔提取，保留孔径、位置及来源行',async()=>{
  const pcbText = file.pcbText + drill('a',100,-200) + drill('b',300,-200)
    + drill('p',300,-300,{plated:true}) + drill('n',300,-400,{netName:'GND'})
    + drill('u',400,-400,{hole:{holeType:'SLOT',width:120,height:60}})
    + drill('v',400,-500,{padOffsetY:1}) + drill('w',500,-500,{hole:{holeType:'ROUND',width:0,height:0}})
  const data = await datumData(...await setup(pcbText))
  assert.equal(data.holes.length,2)
  assert.equal(data.holes[0].d,2.54)
  assert.equal(data.holes[0].x,2.54)
  assert.equal(data.holes[0].y,-5.08)
  assert.ok(Math.abs(data.holes[1].x-data.holes[0].x-5.08)<1e-9)
  assert.equal(data.holes[1].line,data.holes[0].line+1)
  assert.equal(data.plated,1)
  assert.equal(data.unknown,3)
})

test('背面元件先翻转局部 Y 轴再旋转，保留元件面工程坐标和局部尺寸',async()=>{
  let pcbText = change(file.pcbText,'PAD',p => Object.assign(p,{
    defaultPad:{padType:'RECT',width:70,height:40},padAngle:30,centerX:20,centerY:10
  }))
  pcbText = change(pcbText,'COMPONENT',c => Object.assign(c,{angle:90,layerId:2}))
  const args = await setup(pcbText,'bottom')
  const data = await datumData(...args)
  assert.equal(data.face,'背面')
  const {x,y,size} = data.pins[0]
  assert.ok(Math.abs(x-310*0.0254)<1e-9)
  assert.ok(Math.abs(y+255*0.0254)<1e-9)
  assert.notEqual(x,args[1].points[0].x)
  assert.equal(size.angle,60)
  assert.equal(size.shape,'矩形')
  assert.equal(size.w,70*0.0254)
  assert.equal(size.h,40*0.0254)
  assert.equal(size.draw,true)
  assert.equal(data.mirrorX,15.494)
  assert.deepEqual(data.pins.map(p=>[p.cardX,p.cardY]),args[1].points.map(p=>[p.x,p.y]))
  assert.equal(data.pins[0].cardX,23.114)
  assert.equal(Number((data.pins[0].cardX-(2*data.frame.x+data.frame.w-x)).toFixed(6)),.508)
  assert.match(await datumHTML(...args),/自检板.*X.*Y/)
  const [source,plan]=args
  const points=plan.points.map((p,i)=>i?p:{...p,x:p.x-.508})
  await assert.rejects(datumHTML(source,{...plan,points},pcbText),/自检板坐标/)
})

test('背面选点子集改变镜像轴，焊盘仍取原板坐标，不能把通道换掉后沿用原方案',async()=>{
  const pcb=change(file.pcbText,'COMPONENT',c=>{c.layerId=2})
  const source=await openSource({...file,pcbText:pcb})
  const chosen=[source.board.pads[0],source.board.pads[2]]
  const plan=await design(source,pickRows(source,chosen,[1]),{face:'bottom'})
  const data=await datumData(source,plan,pcb)
  assert.equal(data.mirrorX,7.62)
  assert.deepEqual(data.pins.map(p=>p.cardX),[7.62,7.62])
  const points=plan.points.map((p,i)=>i?p:{...p,channel:'CH99'})
  await assert.rejects(datumData(source,{...plan,points},pcb),/方案编号/)
})

test('缺失、偏移、叠层或有冲突的几何只显示能确认的部分',async()=>{
  const noOutline = file.pcbText.split('\n').filter(line=>!line.includes('BOARD_OUTLINE')).join('\n')
  const data = await datumData(...await setup(change(noOutline,'PAD',p=>{
    p.hole={holeType:'ROUND',width:20,height:20};p.padOffsetX=1
  })))
  assert.equal(data.frame,null)
  assert.equal(data.pins[0].size.draw,false)
  const layered = change(file.pcbText,'PAD',p=>{ p.specialPad = [{layerId:1}] })
  assert.equal((await datumData(...await setup(layered))).pins[0].size,null)
  const conflict = change(file.pcbText,'BOARD',p=>{ p.path[0][1] += 2 })
  assert.equal((await datumData(...await setup(conflict))).frame,null)
})

test('变更 PCB 内容或针表的焊盘身份、坐标时拒绝输出',async()=>{
  const [source,plan,pcbText] = await setup()
  await assert.rejects(datumHTML(source,plan,pcbText+'\n'),/来源不符/)
  for (const update of [{sourceX:0},{key:plan.points[1].key},{line:0},{net:'test'}]) {
    const points = [{...plan.points[0],...update},...plan.points.slice(1)]
    await assert.rejects(datumHTML(source,{...plan,points},pcbText),/焊盘不符/)
  }
})

test('含脚本结束标签的位号只进入转义后的 JSON，不会插入标签或事件属性',async()=>{
  const payload = '</script><img src=x onerror=alert(1)>'
  const pcbText = change(file.pcbText,'ATTR',a=>{
    if (a.key==='Designator' && a.value==='TP1') a.value=payload
  })
  const html = await datumHTML(...await setup(pcbText))
  assert.ok(!html.includes(payload))
  assert.doesNotMatch(html,/<img\b/i)
  assert.equal(html.match(/<\/script>/g).length,2)
  const embedded = JSON.parse(html.match(/<script type="application\/json" id="data">(.+?)<\/script>/)[1])
  assert.equal(embedded.pins[0].name,payload+'.1')
})



test('无孔贴片的孔偏移不应把矩形变成十字或空心圆',async()=>{
  const pcb=change(file.pcbText,'PAD',p=>{
    p.hole=null;p.padOffsetX=-.005
    p.defaultPad={padType:'RECT',width:31.496,height:35.433,radius:0}
  })
  const {pins}=await datumData(...await setup(pcb))
  assert.equal(pins[0].hole,null)
  assert.equal(pins[0].size.shape,'矩形')
  assert.equal(pins[0].size.draw,true)
})
