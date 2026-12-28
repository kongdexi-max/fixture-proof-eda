// SPDX-License-Identifier: MIT
// No editor needed. UI calls are simulated. Two recorded selections are checked separately.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {checkSelection} from './selection.mjs'
import {exampleFile,openSource} from './workflow.mjs'

const read = file => readFileSync(new URL(file, import.meta.url), 'utf8')
const menu = JSON.parse(read('extension.json')).headerMenus.pcb[0].menuItems[0]
const key = (owner, id) => JSON.stringify(['pcb1', owner, id])
const board = {bound:true, uuid:'pcb1', pads:[
  {key:key('u','a'), ref:'U1', pin:'1', side:'top', x:2.54, y:-5.08, net:'VCC'},
  {key:key('u','b'), ref:'U1', pin:'1', side:'top', x:3.81, y:-5.08, net:'VCC'},
  {key:key('v','a'), ref:'J2', pin:'P', side:'both', x:0, y:0, net:''}
]}

function mockComponents(board) {
  const byOwner = new Map()
  for (const p of board.pads) {
    const [,owner,id] = JSON.parse(p.key)
    if (!byOwner.has(owner)) {
      const pins = []
      byOwner.set(owner, {
        getState_PrimitiveType: () => 'Component', getState_PrimitiveId: () => owner,
        getState_Designator: () => p.ref, getAllPins: async () => pins, pins
      })
    }
    byOwner.get(owner).pins.push({
      getState_PrimitiveId: () => id, getState_ParentComponentPrimitiveId: () => owner,
      getState_PadNumber: () => p.pin, getState_Net: () => p.net || undefined,
      getState_X: () => p.x/0.0254, getState_Y: () => p.y/0.0254,
      getState_Layer: () => ({top:1,bottom:2,both:12})[p.side]
    })
  }
  return [...byOwner.values()]
}

export async function mockExport(board, alter=()=>{}) {
  const selected = mockComponents(board), errors = [], saved = []
  const eda = {
    dmt_Pcb:{getCurrentPcbInfo:async()=>({uuid:board.uuid,parentProjectUuid:'project'})},
    pcb_SelectControl:{getAllSelectedPrimitives:async()=>selected},
    sys_FileSystem:{saveFile:async(blob, name)=>saved.push({name,text:await blob.text()})},
    sys_Message:{showToastMessage:message=>errors.push(message)}
  }
  alter(eda, selected)
  const context = {eda, Blob, Error}
  runInNewContext(read('index.js'),context)
  const extension = context.edaEsbuildExportName
  extension.activate()
  assert.deepEqual(saved,[])
  await extension[menu.registerFn]()
  if (errors.length) {
    assert.deepEqual(saved,[])
    throw new Error(errors[0])
  }
  assert.equal(saved.length,1)
  assert.equal(saved[0].name,'pcb-selection.json')
  return saved[0].text
}

test('回读原对象，允许同脚号不同物理位置及跨器件相同封装 ID',async()=>{
  const text=await mockExport(board), data=JSON.parse(text)
  assert.equal(data.pads[0].x,100)
  assert.equal(data.pads[0].y,-200)
  assert.equal(data.pads[2].net,null)
  const result=checkSelection(board,text)
  assert.equal(result.length,3)
  result.forEach((p,i)=>assert.equal(p,board.pads[i]))
  const subset=await mockExport(board,(_,s)=>s.pop())
  assert.deepEqual(checkSelection(board,subset),board.pads.slice(0,2))
})

test('器件焊盘接受精确的父 ID + 局部 ID，禁止错父、别名重复和二义性',async()=>{
  const d=JSON.parse(await mockExport(board))
  for (const pad of d.pads) pad.padId=pad.componentId+pad.padId
  const json=()=>JSON.stringify(d)
  assert.deepEqual(checkSelection(board,json()),board.pads)
  d.pads[0].padId='va'
  assert.throws(()=>checkSelection(board,json()),/图元 ID/)
  d.pads[0].padId='ua'
  d.pads[1].padId='a'
  assert.throws(()=>checkSelection(board,json()),/重复指向/)
  d.pads[1].padId='b'
  const extra={...board.pads[0],key:key('u','ua')}
  assert.throws(()=>checkSelection({...board,pads:[...board.pads,extra]},json()),/身份重复/)
})

test('拒绝错误输入、缺项、重复、无效坐标、网名和层差异',async()=>{
  const text=await mockExport(board)
  for(const change of [
    d=>d.pcbUuid='other', d=>d.schema='v0', d=>d.unit='mm', d=>d.pads=[],
    d=>d.pads.shift(), d=>d.pads[1]=d.pads[0], d=>d.pads[0].net='GND',
    d=>d.pads[0].ref='U2', d=>d.pads[0].pad='2', d=>d.pads[0].componentId='wrong',
    d=>d.pads[0].padId='wrong', d=>d.pads[0].x+=0.1, d=>d.pads[0].y=null,
    d=>d.pads[0].layer=2, d=>d.pads[0].layer=99, d=>delete d.pads[2].net
  ]) {
    const d=JSON.parse(text)
    change(d)
    assert.throws(()=>checkSelection(board,JSON.stringify(d)),undefined,String(change))
  }
  assert.throws(()=>checkSelection({...board,bound:false},text))
  assert.throws(()=>checkSelection({...board,pads:[...board.pads,board.pads[0]]},text))
  assert.throws(()=>checkSelection(board,'{bad json}'))
})

test('选区混杂、焊盘身份异常或切换板子时不保存',async()=>{
  for(const alter of [
    (_,s)=>s.length=0,
    (_,s)=>s.push({getState_PrimitiveType:()=>'Pad'}),
    (_,s)=>s[0].pins[0].getState_X=()=>NaN,
    (_,s)=>s[0].pins[1].getState_PrimitiveId=()=>'a',
    (_,s)=>s[0].pins[0].getState_ParentComponentPrimitiveId=()=>'wrong',
    (_,s)=>s[0].getAllPins=async()=>[],
    (eda,s)=>{let n=0; eda.pcb_SelectControl.getAllSelectedPrimitives=async()=>n++?s.slice(1):s},
    eda=>{let n=0; eda.dmt_Pcb.getCurrentPcbInfo=async()=>({uuid:String(n++)})}
  ]) await assert.rejects(mockExport(board,alter),/导出中止/)
})


for(const [which,n,probe,line,x,y] of [['four',4,3,46,7.62,-15.875],['forty',40,5,92,10.16,0]]){
  test('专业版选区回放 · '+n+' 个焊盘与对应自绘原板逐个相符',async()=>{
    const file=exampleFile(which), {board}=await openSource(file)
    const text=read('selection-'+which+'.json')
    const pads=checkSelection(board,text)
    assert.equal(pads.length,n)
    assert.deepEqual(pads.map(p=>p.ref),Array.from({length:n},(_,i)=>'TP'+(i+1)))
    const item=pads[probe-1]
    assert.deepEqual([item.pin,item.line,+item.x.toFixed(6),+item.y.toFixed(6)],['1',line,x,y])
    const parts=file.pcbText.split('\n')
    assert.match(parts[line-1],/"type":"PAD_NET"/)
    const local=JSON.parse(item.key)[2]
    assert.ok(parts[line-1].includes(local))
    assert.match(parts[14],/"type":"PAD"/)
    assert.ok(parts[14].includes(local))
    const other=await openSource(exampleFile(which==='four'?'forty':'four'))
    assert.throws(()=>checkSelection(other.board,text))
  })
}
