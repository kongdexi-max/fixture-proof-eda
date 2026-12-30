import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {acceptDesktopCopy,detailedResult} from './desktop.mjs'
import {bindEditor} from './desk-link.mjs'
import {inspectEditor, locatePad, verifyEditorCard, readEditorSelection} from './editor.mjs'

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
    dmt_EditorControl:{waitForDocumentReady:() => state.ready,getCurrentRenderedAreaImage:async()=>{
      state.onPreview?.()
      return new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')],{type:'image/png'})
    }},
    pcb_PrimitiveComponent:{
      getAll:() => state.components.map(record),
      getAllPinsByPrimitiveId:id => {
        state.onReadPins?.()
        return state.components.find(c => c.PrimitiveId === id).pins.map(record)
      }
    },
    pcb_PrimitivePad:{getAll:() => (state.inventory ?? state.components.flatMap(c => c.pins.map(p => ({
      ...p, PrimitiveId:p.PrimitiveId==='p1' ? c.PrimitiveId+'p1' : p.PrimitiveId
    }))).concat(state.standalone)).map(record)},
    pcb_PrimitiveLine:{getAll:() => state.lines.map(record)},
    pcb_Document:{
      navigateToCoordinates(x,y) {
        state.actions.push(['navigate',x,y])
        state.onNavigate?.()
        return state.navOK ?? true
      }
    },
    pcb_SelectControl:{
      getAllSelectedPrimitives:() => state.components.filter(c=>state.selected.includes(c.PrimitiveId)).map(c=>({
        ...record(c),getState_PrimitiveType:()=>state.selectionType||'Component',getAllPins:()=>c.pins.map(record)
      })),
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
  state.eda = eda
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
    const result = await runInNewContext('(async () => {\n'+state.source+'\n})()', {eda, __CLI__:{args}, setTimeout:f=>f(), btoa})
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
    o => { o.pad.side = 'unknown' }, o => { o.pad.x = null }, o => { o.pad.net = undefined },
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


function mirroredInventory(){
  const s=mock()
  // Professional 4.1.140 reports the component pads again in PrimitivePad.
  // This second API supplies composite IDs without a separate owner field.
  for(const c of s.components){
    const p=c.pins[0]
    p.PrimitiveId=c.PrimitiveId+p.PrimitiveId
    const {ParentComponentPrimitiveId,...flat}=p
    s.standalone.push(flat)
  }
  s.inventory=s.standalone.reverse()
  return s
}

test('全板列表回传同一批器件焊盘，须逐个核对完整 ID 与电气、几何字段',async()=>{
  const s=mirroredInventory()
  const ok=await verifyEditorCard(options(),s.run)
  assert.equal(ok.padCount,3)
  assert.equal(ok.pads[0].padId,'c1p1')
  assert.equal(ok.lineCount,1)
  // Component-specific APIs may return a local pin ID.
  for(const c of s.components)c.pins[0].PrimitiveId='p1'
  assert.equal((await verifyEditorCard(options(),s.run)).padCount,3)
  for(const change of [
    p=>{p[0].X++},p=>{p[0].Net='UNKNOWN'},p=>{p[0].Layer=2},p=>{p[0].PadNumber='2'},
    p=>{p[0].PrimitiveId='p1'},p=>{p[0].PrimitiveId='fakec3p1'},p=>p.pop(),p=>p.splice(0),
    p=>p.push({...p[1],PrimitiveId:'independent'}),p=>{p[0]={...p[1]}},p=>p.push(p[0])
  ]){
    const bad=mirroredInventory()
    change(bad.standalone)
    await assert.rejects(verifyEditorCard(options(),bad.run))
  }
})

test('空窗口仍是已连接状态，能验收新副本，不能对未打开的会话调用',async()=>{
  const s=mock()
  s.sessions=[{status:'alive',path:''}]
  const result=await inspectEditor(s.run)
  assert.equal(result.ok,true)
  assert.equal(result.hasProject,false)
  assert.match(result.hint,/desktop/)
  await assert.rejects(locatePad(options(),s.run),/指定会话/)
  assert.ok(!s.calls.includes('invoke'))
  delete s.health.versionMatch
  assert.equal((await inspectEditor(s.run)).ok,false)
})

const clean=()=>({state:'passed',totalCount:0,failedItems:0,violations:[],checkedAt:1780000000000,
  groups:[{name:'Clearance Error',count:0},{name:'Connection Error',count:0}]})
test('DRC 不能把未执行、失败项或统计矛盾记为通过，分组数与明细数可不同',()=>{
  assert.equal(detailedResult(clean()).totalCount,0)
  const two={...clean(),state:'failed',totalCount:2,violations:[{errorType:'No Connection'},{errorType:'No Connection'}]}
  two.groups[1].count=1
  assert.equal(detailedResult(two).violations.length,2)
  for(const delta of [{failedItems:1},{state:'failed'},{groups:[]},{groups:two.groups},{checkedAt:0},{totalCount:1},
    {groups:[clean().groups[0],clean().groups[0]]},{violations:[{}]}])
    assert.throws(()=>detailedResult({...clean(),...delta}),/DRC/)
})

function stage(){
  const s=mock(), o=options(), name='FP_12345678_A'
  s.pcb.name=o.board.name=name
  o.projectPath='D:/导出/'+name+'/'+name+'.eprj3'
  s.health.bridgeVersion='4.1.140'
  s.sessions=[{sessionId:'visible',headless:false,status:'alive',mode:'ONLINE',origin:'user',path:''}]
  s.opened={sessionId:session,renderId:9,headless:true,mode:'OFFLINE',path:o.projectPath}
  s.drc=clean()
  s.eda.dmt_Project={waitForReady:()=>true}
  s.eda.dmt_Pcb.getAllPcbsInfo=()=>s.list??[s.pcb]
  s.eda.pcb_Drc={checkDetailed:({includeGroups})=>{assert.equal(includeGroups,true);s.afterDrc?.();return s.drc}}
  Object.assign(s.eda.dmt_EditorControl,{
    activateDocument:id=>id==='tab1',openDocument:()=>s.document.tabId,zoomToAllPrimitives:()=>true,
    getCurrentRenderedAreaImage:()=>new Blob([s.picture||'invalid'],{type:'image/png'})
  })
  s.opens=s.closes=s.lists=s.invokes=0
  s.runner=async a=>{
    if(a[0]==='open'){
      s.opens++
      assert.deepEqual(a,['open','--path',o.projectPath,'--headless','--mode','offline'])
      s.mine={...s.opened,status:'alive',origin:'cli'}
      s.sessions.push(s.mine)
      return {ok:true,value:s.opened}
    }
    if(a[0]==='session'&&a[1]==='close'){
      assert.deepEqual(a,['session','close','--session',session])
      s.closes++
      return {ok:true,value:{status:'closed',sessionId:session,headless:true}}
    }
    if(a[0]==='session')s.beforeList?.(++s.lists)
    if(a[0]==='invoke'){
      s.invokes++
      if(s.timeout===s.invokes)return {ok:false,error:{message:'超时',code:'REQUEST_TIMEOUT'}}
    }
    return s.run(a)
  }
  s.options=o
  s.accept=()=>acceptDesktopCopy(o,s.runner)
  return s
}
test('桌面验收走完实际传入编辑器的三段脚本，只关闭自己新建的一个离线副本',async()=>{
  const s=stage()
  s.options.image=true
  s.picture=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
  const result=await s.accept()
  assert.equal(result.ok,true)
  assert.equal(result.padCount,3)
  assert.equal(result.lineCount,1)
  assert.deepEqual(result.picture,s.picture)
  assert.deepEqual([s.opens,s.invokes,s.closes],[1,3,1])
  assert.equal(s.sessions[0].status,'alive')
  const t=stage()
  Object.assign(t.drc,{totalCount:1,state:'failed',violations:[{errorType:'No Connection'}]})
  t.drc.groups[1].count=1
  assert.equal((await t.accept()).ok,false)
  assert.equal(t.closes,1)
})
test('拒绝覆盖已打开工程、旧会话号、非自检板路径和身份不完整的回执',async()=>{
  for(const vary of [
    s=>{s.sessions[0].path=s.options.projectPath},s=>{s.sessions[0].sessionId=session},
    s=>{s.options.board.name='Manual'},s=>{s.options.projectPath='D:/other/FP_12345678_A.eprj3'},
    s=>{s.opened.headless=false},s=>{s.opened.renderId=null},s=>{s.opened.path='D:/project.eprj3'}
  ]){
    const s=stage()
    vary(s)
    await assert.rejects(s.accept())
    assert.deepEqual([s.invokes,s.closes],[0,0])
  }
})
test('每次调用和关闭前都检查归属、渲染实例、路径及离线隐藏状态，丢失身份立即停止',async()=>{
  for(const step of [2,3,4,5])for(const delta of [
    {origin:'user'},{headless:false},{mode:'ONLINE'},{status:'closed'},{path:'D:/elsewhere'},{renderId:2}
  ]){
    const s=stage()
    s.beforeList=n=>{if(n===step)Object.assign(s.mine,delta)}
    await assert.rejects(s.accept(),e=>e.copy===s.options.projectPath&&e.sessionId===session)
    assert.deepEqual([s.invokes,s.closes],[step-2,0])
  }
})
test('命令超时保留后台并报告副本，不自动重试。已确认归属的普通失败能正常关闭',async()=>{
  for(const index of [1,2,3]){
    const s=stage()
    s.timeout=index
    await assert.rejects(s.accept(),e=>e.code==='REQUEST_TIMEOUT'&&e.copy===s.options.projectPath&&e.sessionId===session)
    assert.deepEqual([s.invokes,s.closes],[index,0])
  }
  for(const change of [
    s=>{s.drc.failedItems=1},s=>{s.pin.X++},s=>{s.list=[s.pcb,s.pcb]},
    s=>{s.afterDrc=()=>{s.document.tabId='switched'}},s=>{s.options.image=true},
    s=>{s.health.versionMatch=false}
  ]){
    const s=stage()
    change(s)
    await assert.rejects(s.accept())
    assert.equal(s.closes,1)
  }
})

test('调用与扩展同一份选区读取逻辑，逐项核验选中的器件，不改选区',async()=>{
  const s=mock()
  s.selected=['c1','c3']
  const r=await readEditorSelection(options(),s.run)
  assert.deepEqual(r.pads.map(x=>x.ref),['TP1','TP3'])
  assert.deepEqual(s.actions,[])
  assert.deepEqual(s.selected,['c1','c3'])
  for(const bad of [
    t=>{t.selected=[]}, t=>{t.pin.Net='OTHER'},t=>{t.selectionType='Line'},t=>{t.pin.Y--},
    t=>{t.document.documentType=2},t=>{t.pcb.parentProjectUuid='other'}
  ]){
    const t=mock()
    t.selected=['c1','c3']
    bad(t)
    await assert.rejects(readEditorSelection(options(),t.run))
    assert.deepEqual(t.actions,[])
  }
})

function desktopLink(){
  const s=mock(),{board,projectPath}=options()
  s.selected=['c1','c3']
  Object.assign(s.sessions[0],{headless:false,mode:'ONLINE',origin:'user',renderId:5})
  s.files={board,id:'board1',path:projectPath,pcbPath:'D:/示例 文件/pcb/Check_A.epcb2',
    binding:{pcbName:'Check_A.epcb2'},pcbText:'PCB',projectText:'INDEX'}
  s.open=(id,run=s.run)=>bindEditor({path:projectPath,session:id},run,async()=>({...s.files}))
  return s
}
test('本机只绑定同一路径和窗口，选区外不定位，回查成功只移动视野和选区',async()=>{
  const s=desktopLink()
  const link=await s.open()
  const read=await link.dispatch({action:'read'})
  assert.equal(read.selection.pads.length,2)
  assert.ok(!JSON.stringify(read).includes(path))
  const opt={action:'locate',id:read.id,key:options().board.pads[0].key}
  await assert.rejects(link.dispatch({...opt,key:options().board.pads[1].key}),/仅能定位/)
  assert.deepEqual(s.actions,[])
  const back=await link.dispatch(opt)
  assert.equal(back.selected,true)
  assert.equal(back.ref,'TP1')
  assert.deepEqual(s.actions,[['navigate',100,-200],['clear'],['select','c1']])
  assert.ok(s.calls.every(m=>['doctor','session','invoke'].includes(m)))
  const second=await link.dispatch({action:'read'})
  assert.notEqual(second.id,read.id)
  await assert.rejects(link.dispatch(opt),/重新读取/)
})
test('磁盘、标签页、工程或会话变更后，旧的选区不能带动编辑器',async()=>{
  for(const change of [
    t=>{t.files.id='changed'},t=>{t.files.pcbPath='D:/other.epcb2'},t=>{t.sessions[0].renderId++},
    t=>{t.sessions[0].headless=true},t=>{t.document.tabId='other'},
    t=>{t.document.parentProjectUuid=t.pcb.parentProjectUuid='other'},
    t=>{t.sessions[0].mode='OFFLINE'},t=>{t.sessions[0].origin='cli'},t=>{t.pin.Net='OTHER'}
  ]){
    const s=desktopLink()
    const link=await s.open(session)
    const read=await link.dispatch({action:'read'})
    change(s)
    await assert.rejects(link.dispatch({action:'locate',id:read.id,key:options().board.pads[0].key}))
    assert.deepEqual(s.actions,[])
  }
  const s=desktopLink()
  s.sessions.push({...s.sessions[0],sessionId:'other'})
  await assert.rejects(s.open(),/多个会话/)
  assert.ok((await s.open(session)).name)
})
test('联动期间拒绝重入，桌面命令若超时则不代用户重试',async()=>{
  const s=desktopLink()
  const link=await s.open(session,a=>a[0]==='invoke'?{ok:false,error:{code:'REQUEST_TIMEOUT',message:'超时'}}:s.run(a))
  const first=link.dispatch({action:'read'})
  await assert.rejects(link.dispatch({action:'read'}),/上一步/)
  await assert.rejects(first,/超时/)
  const calls=s.calls.length
  await assert.rejects(link.dispatch({action:'read'}),/重新建立/)
  assert.equal(s.calls.length,calls)
})

test('定位截图和第二次读取过程中有取消、切页或移位，不给出成功回执',async()=>{
  for(const change of [
    s=>{s.onReadPins=()=>{s.selected=[]}},
    s=>{s.onPreview=()=>{s.selected=['c2']}},
    s=>{s.onPreview=()=>{s.document.tabId='different'}},
    s=>{s.onPreview=()=>{s.pin.X++}},
    s=>{s.eda.dmt_EditorControl.getCurrentRenderedAreaImage=async()=>undefined}
  ]){
    const s=mock()
    change(s)
    await assert.rejects(locatePad({...options(),select:true,preview:true},s.run))
  }
})
test('联动读入与定位均允许真实空网，拒绝超过定位阈值的偏移，默认只取可见会话',async()=>{
  const s=desktopLink()
  s.files.board.pads[0].net=''
  s.pin.Net=null
  const link=await s.open()
  const data=await link.dispatch({action:'read'})
  const point=await link.dispatch({action:'locate',id:data.id,key:s.files.board.pads[0].key})
  assert.ok(point.selected&&point.image.startsWith('iVBORw0KGgo'))
  s.pin.X+=.0005/.0254
  await assert.rejects(link.dispatch({action:'read'}),/错位/)
  const t=desktopLink()
  t.sessions[0].headless=true
  await assert.rejects(t.open(),/专业版/)
  assert.ok(await t.open(session))
})

test('双击启动限于一个可见本地工程，未打开或多个工程时不读文件',async()=>{
  const s=desktopLink()
  let opened=0
  const go=(opts={})=>bindEditor({current:true,...opts},s.run,async path=>{
    opened++
    assert.equal(path,s.sessions[0].path)
    return s.files
  })
  s.sessions[0].headless=true
  await assert.rejects(go(),/一份本地/)
  s.sessions[0].headless=false
  s.sessions.push({...s.sessions[0],sessionId:'extra',path:'D:/other.eprj3'})
  await assert.rejects(go(),/一份本地/)
  await assert.rejects(go({session:'extra'}),/混用/)
  assert.equal(opened,0)
  s.sessions[1].headless=true
  assert.equal((await go()).name,pcb.name)
  assert.equal(opened,1)
})


test('只在要求回传画布时缩放到已选对象，确认目标脚位落在原标签的可视边界内',async()=>{
  const s=mock(),zoom=[]
  s.eda.dmt_EditorControl.zoomToSelectedPrimitives=(...args)=>{
    assert.deepEqual(s.selected,['c1'])
    zoom.push(args);return {left:60,right:140,top:-160,bottom:-240}
  }
  await locatePad({...options(),select:true},s.run)
  assert.equal(zoom.length,0)
  const hit=await locatePad({...options(),select:true,preview:true},s.run)
  assert.equal(hit.framed,true)
  assert.deepEqual(hit.viewport,{left:60,right:140,top:-160,bottom:-240})
  assert.deepEqual(zoom,[['tab1'],['tab1']])
})
test('回图前重新对照视野，边界变化、图像不一致或复核失败都不把标记交给网页',async()=>{
  for(const event of ['bounds','declined','pixels']){
    const s=mock()
    const bounds={left:60,right:140,top:-160,bottom:-240}
    let n=0
    s.eda.dmt_EditorControl.zoomToSelectedPrimitives=()=>{
      if(++n===1)return bounds
      if(event==='pixels'){
        s.eda.dmt_EditorControl.getCurrentRenderedAreaImage=()=>new Blob(['different'],{type:'image/png'})
        return {...bounds}
      }
      return event==='declined'?false:{...bounds,right:141}
    }
    await assert.rejects(locatePad({...options(),select:true,preview:true},s.run),/视野|画布/)
    assert.equal(n,2)
  }
})
test('不支持适应选区时显示普通画布。错位、空范围、切换画布或选区时不发图',async()=>{
  for(const event of ['missing','refused','tab','selection','elsewhere','incomplete','degenerate']){
    const s=mock()
    let frames=0
    s.onPreview=()=>frames++
    if(event!=='missing')s.eda.dmt_EditorControl.zoomToSelectedPrimitives=()=>{
      if(event==='tab')s.document.tabId='different'
      if(event==='selection')s.selected=['other']
      if(event==='elsewhere')return {left:0,right:90,top:0,bottom:-220}
      if(event==='incomplete')return {left:0,right:101}
      if(event==='degenerate')return {left:100,right:100,top:0,bottom:-220}
      return event!=='refused'
    }
    const run=locatePad({...options(),select:true,preview:true},s.run)
    if(['missing','refused'].includes(event)){
      const result=await run
      assert.equal(result.framed,false)
      assert.equal(result.viewport,null)
      assert.ok(result.image.startsWith('iVBOR'))
    }else{
      await assert.rejects(run)
      assert.equal(frames,0)
    }
  }
})

test('先丢掉可能含旧高亮的首帧，后续画面连续两次逐字节一致才显示',async()=>{
  const s=mock()
  const read=s.eda.dmt_EditorControl.getCurrentRenderedAreaImage
  let n=0
  s.eda.dmt_EditorControl.getCurrentRenderedAreaImage=async()=>{
    const blob=await read()
    // Same signature and byte length. The first two still show the previous selection.
    return new Blob([blob, ++n<=2?'A':'B'],{type:'image/png'})
  }
  const result=await locatePad({...options(),select:true,preview:true},s.run)
  assert.equal(Buffer.from(result.image,'base64').at(-1),'B'.charCodeAt(0))
  assert.equal(n,4)
})

test('适应选区时不把第二、三帧停留的同一条临时十字线误当成最终画面',async()=>{
  const s=mock(),read=s.eda.dmt_EditorControl.getCurrentRenderedAreaImage
  s.eda.dmt_EditorControl.zoomToSelectedPrimitives=()=>({left:60,right:140,top:-160,bottom:-240})
  let n=0
  s.eda.dmt_EditorControl.getCurrentRenderedAreaImage=async()=>{
    const blob=await read()
    return new Blob([blob,++n===1?'A':n<4?'B':'C'],{type:'image/png'})
  }
  const hit=await locatePad({...options(),select:true,preview:true},s.run)
  assert.equal(Buffer.from(hit.image,'base64').at(-1),'C'.charCodeAt(0))
  assert.ok(n>=6&&n<=7)
})
test('画布持续变化时有界退出，连拍期间换过选区或标签页也不发图',async()=>{
  for(const event of ['moving','tab','selection']){
    const s=mock(), read=s.eda.dmt_EditorControl.getCurrentRenderedAreaImage
    let n=0
    s.eda.dmt_EditorControl.getCurrentRenderedAreaImage=async()=>{
      const blob=await read()
      if(++n===2){
        if(event==='tab')s.document.tabId='other'
        if(event==='selection')s.selected=['other']
      }
      return new Blob([blob,String(n)],{type:'image/png'})
    }
    await assert.rejects(locatePad({...options(),select:true,preview:true},s.run),
      event==='moving'?/画布仍在变化/:undefined)
    assert.ok(event==='moving'?n>=3&&n<=6:n===2)
  }
})

// Public multi-board and keyboard projects exposed a split in the 4.1.140
// API. Pin centres come back on a 0.1 mil grid. Anchors and traces do not.
function fractional(){
  const s=mock(),o=options()
  const c=s.components[0]
  Object.assign(c,{X:100.048,Y:-200.041,Rotation:-90.00000000000001,Layer:1})
  o.pad.placement={xMil:c.X,yMil:c.Y,angle:270,layer:1}
  o.pad.x=c.X*.0254
  o.pad.y=c.Y*.0254
  s.lines[0].EndX=c.X
  s.lines[0].EndY=c.Y
  s.selected=['c1']
  return {s,o,c}
}

test('桌面格点只用于识别，设计、导航和走线仍用未取整坐标',async()=>{
  const {s,o,c}=fractional()
  const r=await readEditorSelection(o,s.run)
  assert.deepEqual(r.pads,[o.pad])
  assert.equal(r.selection.pads[0].placement.xMil,c.X)
  const hit=await locatePad({...o,select:true},s.run)
  assert.ok(hit.ok && hit.selected)
  const move=s.actions.find(a=>a[0]==='navigate')
  assert.ok(Math.abs(move[1]-c.X)<1e-7 && Math.abs(move[2]-c.Y)<1e-7)
  const report=await verifyEditorCard(o,s.run)
  assert.ok(report.ok)
  s.lines[0].EndX=100
  await assert.rejects(verifyEditorCard(o,s.run),/端点错位/)
})

test('同格内移动锚点、旋转、翻面、跨格、非格点偏移，均不能定位或篡改选区',async()=>{
  for(const change of [
    ({c})=>{c.X-=.003}, ({c})=>{c.Y+=.01}, ({c})=>{c.Layer=2}, ({c})=>{c.Rotation=180},
    ({s})=>{s.pin.X=100.1}, ({s})=>{s.pin.X=100.0003}, ({s})=>{s.pin.Y=-200.1},
    ({c})=>{delete c.Rotation}, ({s})=>{s.pin.Net='wrong'}
  ]){
    const f=fractional()
    change(f)
    const {s,o}=f
    await assert.rejects(readEditorSelection(o,s.run),undefined,String(change))
    await assert.rejects(locatePad({...o,select:true},s.run),undefined,String(change))
    assert.deepEqual(s.actions,[])
    await assert.rejects(verifyEditorCard(o,s.run),undefined,String(change))
  }
})

test('新位置不能靠伪造的调用参数取整为同一个定位目标',async()=>{
  const {s,o}=fractional()
  const pad={...o.pad,x:100*.0254,y:-200*.0254}
  await assert.rejects(locatePad({...o,pad,select:true},s.run),/错位/)
  assert.deepEqual(s.actions,[])
})

test('焊盘坐标恰在格点也不能掩盖器件未保存的原点改动',async()=>{
  const {s,o,c}=fractional()
  s.pin.X=c.X; s.pin.Y=c.Y
  c.X+=0.02
  await assert.rejects(readEditorSelection(o,s.run),/锚点/)
  await assert.rejects(locatePad({...o,select:true},s.run),/锚点/)
  assert.deepEqual(s.actions,[])
})

test('多 PCB 以活动画布匹配工程清单，文件次序和同名板不能替代 UUID',async()=>{
  const choices=[{uuid:'wrong',name:'Check_A',file:'Wrong.epcb2'},
    {uuid:'pcb1',name:'Check_A',file:'Check_A.epcb2'}]
  const bind=(s,items=choices)=>bindEditor({current:true},s.run,async(path,pcb,choose)=>{
    const file=pcb||await choose(items,path)
    assert.equal(file,'Check_A.epcb2')
    return {...s.files}
  })
  const s=desktopLink()
  const link=await bind(s)
  assert.equal((await link.dispatch({action:'read'})).selection.pads.length,2)
  assert.deepEqual(s.actions,[])
  s.document.tabId='tab2'
  await assert.rejects(link.dispatch({action:'read'}))
  for(const alter of [
    st=>{st.document.documentType=2},st=>{st.pcb.name='check_A'},st=>{st.pcb.uuid='other'},
    st=>{st.document.parentProjectUuid='diff'},st=>{st.document.tabId=''}
  ]){
    const t=desktopLink()
    alter(t)
    await assert.rejects(bind(t))
    assert.deepEqual(t.actions,[])
  }
  await assert.rejects(bind(desktopLink(),[choices[0]]))
  await assert.rejects(bind(desktopLink(),[choices[1],choices[1]]))
})

test('整件读入超过 64 点时保留完整候选清单，绝不私自截断针序',async()=>{
  const s=desktopLink()
  s.selected=['c1']
  const source=s.files.board.pads[0]
  s.components[0].pins=Array.from({length:65},(_,i)=>({...s.pin,PrimitiveId:'p'+i,PadNumber:String(i+1),X:100*i}))
  s.files.board.pads=s.components[0].pins.map((p,i)=>({...source,pin:p.PadNumber,x:p.X*.0254,key:JSON.stringify(['pcb1','c1',p.PrimitiveId])}))
  const link=await s.open()
  const r=await link.dispatch({action:'read'})
  assert.equal(r.selection.pads.length,65)
  assert.equal(r.selection.pads.at(-1).pad,'65')
})
