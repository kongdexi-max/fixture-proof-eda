import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {inspectEditor, locatePad, verifyEditorCard} from './editor.mjs'

const path = 'D:/示例 文件/Check_A.eprj3'
const session = 'demo-1'
const pcb = {name:'Check_A', uuid:'pcb1', parentProjectUuid:'project1'}
const options = () => {
  const pads = [1,2,3].map(i => ({
    kind:'component', key:JSON.stringify([pcb.uuid,'c'+i,'p1']), ref:'TP'+i,
    pin:'1', x:i*2.54, y:i===2 ? -2.54 : -5.08, side:'top', net:i===2 ? 'OPEN_2' : 'PAIR_1_3'
  }))
  const board = {name:pcb.name, uuid:pcb.uuid, version:'1', bound:true, pads}
  return {session, projectPath:path, board, pad:pads[0], pairs:[[1,3]]}
}

// No installed client or real project required. Run the exact producer's
// trusted --code with fake editor APIs. Project values only enter via --args.
function mock() {
  const state = {
    health:{connected:true,versionMatch:true},
    sessions:[{sessionId:session,path:'d:\\示例 文件\\Check_A.eprj3',status:'alive'}],
    document:{uuid:pcb.uuid,documentType:3,tabId:'tab1',parentProjectUuid:'project1'},
    pcb:{...pcb}, calls:[], actions:[], selected:[], ready:true,
    components:[1,2,3].map(n => ({
      PrimitiveId:'c'+n, Designator:'TP'+n, pins:[{
        PrimitiveId:'p1', ParentComponentPrimitiveId:'c'+n, PadNumber:'1', Layer:1,
        Net:n === 2 ? 'OPEN_2' : 'PAIR_1_3', X:100*n, Y:n === 2 ? -100 : -200
      }]
    })),
    standalone:[],
    lines:[{Net:'PAIR_1_3', Layer:1, LineWidth:12, StartX:300, StartY:-200, EndX:100, EndY:-200}]
  }
  const record = row => Object.fromEntries(Object.keys(row).map(k => ['getState_'+k, () => row[k]]))
  const eda = {
    dmt_SelectControl:{getCurrentDocumentInfo:() => state.document},
    dmt_Pcb:{getCurrentPcbInfo:() => state.pcb},
    dmt_EditorControl:{waitForDocumentReady:() => state.ready},
    pcb_PrimitiveComponent:{
      getAll:() => state.components.map(record),
      getAllPinsByPrimitiveId:id => state.components.find(c => c.PrimitiveId === id).pins.map(record)
    },
    pcb_PrimitivePad:{getAll:() => state.standalone.map(record)},
    pcb_PrimitiveLine:{getAll:() => state.lines.map(record)},
    pcb_Document:{
      navigateToCoordinates(x,y) {
        state.actions.push(['navigate',x,y])
        state.onNavigate?.()
        return state.navOK ?? true
      }
    },
    pcb_SelectControl:{
      clearSelected() { state.actions.push(['clear']); state.selected = []; return true },
      doSelectPrimitives(ids) {
        state.actions.push(['select',...ids])
        state.selected = [...ids]
        state.onSelect?.()
        return state.selectOK ?? true
      },
      getAllSelectedPrimitives_PrimitiveId:() => state.selected
    }
  }
  state.pin = state.components[0].pins[0]
  state.run = async argv => {
    state.calls.push(argv[0])
    if (argv[0] === 'doctor') return {ok:true,value:state.health}
    if (argv[0] === 'session') return {ok:true,value:state.sessions}
    assert.equal(argv[0], 'invoke')
    const arg = name => argv[argv.indexOf(name)+1]
    assert.equal(arg('--session'), session)
    state.source = arg('--code')
    const args = JSON.parse(arg('--args'))
    const result = await runInNewContext('(async () => {\n'+state.source+'\n})()', {eda, __CLI__:{args}})
    return {ok:true, value:JSON.parse(JSON.stringify(result))}
  }
  return state
}

test('桌面未连接、无会话和 CLI 缺失均保留诊断，不尝试打开工程', async () => {
  const s = mock()
  s.health.connected = false
  s.sessions = []
  const status = await inspectEditor(s.run)
  assert.equal(status.ok, false)
  assert.equal(status.connected, false)
  assert.equal(status.issues.length, 2)
  await assert.rejects(locatePad(options(),s.run), /未连接/)
  assert.ok(!s.calls.includes('invoke'))
  const missing = await inspectEditor(async () => { throw new Error('未安装') })
  assert.equal(missing.ok, false)
  assert.ok(missing.issues.includes('未安装'))
})

test('路径不完整、工程不符、会话不唯一、桥接版本异常均拒绝调用', async () => {
  for (const alter of [
    o => { o.session = '--args' }, o => { o.session = 'wrong' },
    o => { o.projectPath = 'Check_A.eprj3' }, o => { o.projectPath = 'C:/Check_A.eprj3' },
    o => { o.board.bound = false }, o => { o.select = 'false' },
    o => { o.pad = {...o.pad, x:20} }, o => { o.pad.key = '["wrong","c1","p1"]' },
    o => { o.pad.side = 'unknown' }, o => { o.pad.x = null }, o => { o.pad.net = '' },
    (_,s) => { s.sessions.push(s.sessions[0]) }, (_,s) => { s.sessions[0].status = 'dead' },
    (_,s) => { s.health.versionMatch = false }
  ]) {
    const o = options(), s = mock()
    alter(o,s)
    await assert.rejects(locatePad(o,s.run))
    assert.ok(!s.calls.includes('invoke'))
  }
})

test('只读回读，外部字符只经 --args 传递，不生成可执行代码', async () => {
  const o = options(), s = mock()
  s.pin.Net = o.pad.net = 'N"\'); throw Error("unexpected"); // 中文'
  const result = await locatePad(o,s.run)
  assert.equal(result.pad.net, o.pad.net)
  assert.ok(!s.source.includes('unexpected'))
  assert.equal(result.selected,false)
  assert.equal(result.selectedId,null)
  assert.deepEqual(s.actions,[])
})

test('器件焊盘按真实脚位导航，回读唯一选中的父器件', async () => {
  const s = mock(), o = options()
  s.components[0].pins.unshift({...s.pin, PrimitiveId:'other', PadNumber:'2', X:999})
  const selected = await locatePad({...o,select:true},s.run)
  assert.deepEqual(s.actions,[['navigate',100,-200],['clear'],['select','c1']])
  assert.equal(selected.selectedId,'c1')
  assert.equal(selected.pad.padId,'p1')
  assert.equal(selected.pad.x,2.54)
})

test('在同一器件内兼容完整 ID 与局部 ID，禁止错父、别名冲突和重复命中', async () => {
  const o=options(), s=mock()
  for (const c of s.components) c.pins[0].PrimitiveId=c.PrimitiveId+'p1'
  const hit=await locatePad({...o,select:true},s.run)
  assert.equal(hit.pad.padId,'c1p1')
  assert.equal(hit.selectedId,'c1')
  assert.equal((await verifyEditorCard(o,s.run)).padCount,3)
  for (const change of [
    t=>{ t.pin.PrimitiveId='c3p1' },
    t=>{ t.pin.PrimitiveId='otherc1p1' },
    t=>{ t.components[0].pins.push({...t.pin,PrimitiveId:'c1p1'}) },
    (t,f)=>{ f.board.pads.push({...f.pad,key:'["pcb1","c1","c1p1"]'}) }
  ]) {
    const t=mock(), f=options()
    change(t,f)
    await assert.rejects(locatePad({...f,select:true},t.run))
    assert.deepEqual(t.actions,[])
  }
})

test('独立双面焊盘只选自身图元', async () => {
  const s = mock(), o = options()
  Object.assign(o.pad, {kind:'standalone',ref:'@PAD',side:'both',key:'["pcb1",null,"tp"]'})
  s.standalone.push({...s.pin,PrimitiveId:'tp',Layer:12})
  const selected = await locatePad({...o,select:true},s.run)
  assert.equal(selected.selectedId,'tp')
  assert.equal(selected.pad.side,'both')
})

test('错误标签页、名称、工程、未就绪、同网错脚和焊盘身份异常均在导航前拦截', async () => {
  for (const alter of [
    s => { s.document.uuid = 'other' }, s => { s.document.documentType = 12 },
    s => { s.pcb.name += '_copy' }, s => { s.pcb.parentProjectUuid = 'other' },
    s => { s.ready = false }, s => { s.pin.PadNumber = '2' }, s => { s.pin.Net = 'OPEN_2' },
    s => { s.pin.PrimitiveId = 'wrong' }, s => { s.pin.ParentComponentPrimitiveId = 'c3' },
    s => { s.pin.Layer = 2 }, s => { s.pin.X += 0.01 }, s => { s.pin.Y = null },
    s => { s.components[0].pins.push(s.pin) }, s => { s.components[0].Designator = 'TP3' }
  ]) {
    const s = mock()
    alter(s)
    await assert.rejects(locatePad({...options(),select:true},s.run))
    assert.deepEqual(s.actions,[])
  }
})

test('切换焦点、导航或选择失败、选区混入、选中后移位均不会报成功', async () => {
  for (const alter of [
    s => { s.navOK = false }, s => { s.selectOK = false },
    s => { s.onNavigate = () => { s.document.tabId = 'tab2' } },
    s => { s.onSelect = () => { s.selected.push('c3') } },
    s => { s.onSelect = () => { s.pin.Y++ } }
  ]) {
    const s = mock()
    alter(s)
    await assert.rejects(locatePad({...options(),select:true},s.run))
    if (s.onNavigate) assert.equal(s.actions.length,1)
  }
})

test('外层 ok:true 和不完整或伪成功的业务结果不足以确认回读', async () => {
  for (const value of [true, {ok:true}, {verified:true}, {verified:true,document:{...pcb,projectId:'p',tabId:'t'}}]) {
    const s = mock()
    await assert.rejects(locatePad(options(), args => args[0] === 'invoke' ? {ok:true,value} : s.run(args)))
  }
})

test('整板回读允许铜线反向记录，核对顶层、线宽、端点、网络与空针', async () => {
  const s = mock()
  const result = await verifyEditorCard(options(),s.run)
  assert.deepEqual(result.pairs,[[1,3]])
  assert.equal(result.padCount,3)
  assert.equal(result.lineCount,1)
  assert.deepEqual(s.actions,[])
  for (const alter of [
    s => { s.pin.X++ }, s => { s.lines[0].EndX++ }, s => { s.lines[0].StartY = null },
    s => { s.lines[0].Layer = 2 }, s => { s.lines[0].LineWidth++ },
    s => { s.lines[0].Net = 'OPEN_2' }, s => { s.lines = [] },
    s => { s.lines.push({...s.lines[0], Net:'EXTRA'}) },
    s => { s.components.pop() }, s => { s.components[1].pins[0].Net = 'PAIR_1_3' },
    (s,o) => { s.components[1].pins[0].Y = -200; o.board.pads[1].y = -5.08 },
    (_,o) => { o.pairs = [[2,3]] }, (_,o) => { o.pairs = [] }
  ]) {
    const scene = mock(), o = options()
    alter(scene,o)
    await assert.rejects(verifyEditorCard(o,scene.run))
  }
})
