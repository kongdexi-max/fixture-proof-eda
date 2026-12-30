import test from 'node:test'
import assert from 'node:assert/strict'
import { buildCard, canRoute, verifyCard } from './card.mjs'

const xy = coords => coords.map(([x,y], i) => ({id:i+1, x, y}))
const four = xy([[7.62,-6.985], [22.86,-6.985], [7.62,-15.875], [22.86,-15.875]])
const pair = [[1,3]]
const options = {name:'Check_A', seed:'a123456789ab', time:Date.UTC(2026,11,28)}
const card = buildCard(four, pair, options)

function edit(source, type, mutate, index=0) {
  let count = 0
  const rows = source.pcbText.trim().split('\n').map(row => {
    const [h, b] = row.slice(0,-1).split('||')
    const header = JSON.parse(h)
    if (header.type !== type || count++ !== index) return row
    const data = JSON.parse(b)
    mutate(data, header)
    return JSON.stringify(header)+'||'+JSON.stringify(data)+'|'
  })
  const pcbText = rows.join('\n')+'\n'
  assert.notEqual(pcbText, source.pcbText)
  return {...source, pcbText}
}

function reject(bad, pattern) {
  const result = verifyCard(four, pair, bad)
  assert.equal(result.ok, false)
  assert.match(result.issues[0], pattern)
}

test('四点样例保留原坐标与独立网络，既可复现也可使用独立工程编号', () => {
  assert.deepEqual(buildCard(four, pair, options), card)
  assert.notEqual(buildCard(four, pair).projectText, buildCard(four, pair).projectText)
  assert.equal(card.projectName, 'Check_A.eprj3')
  assert.equal(card.pcbName, 'Check_A.epcb2')
  const read = verifyCard(four, pair, card)
  assert.deepEqual(read.pairs, pair)
  assert.deepEqual(read.points.map(({id,x,y}) => ({id,x,y})), four)
  assert.deepEqual(read.points.map(p => p.net), ['PAIR_1_3','OPEN_2','PAIR_1_3','OPEN_4'])
  assert.match(card.pcbText, /"startX":300,"startY":-275,"endX":300,"endY":-625/)
  assert.match(card.pcbText, /"hole":null,"plated":false,"padType":"TEST"/)
  assert.equal(verifyCard(four, [[3,1]], {projectText:card.projectText, pcbText:card.pcbText.replaceAll('\n','\r\n')}).ok, true)
})

test('嘉立创 ATTR 复合编号严格属于父器件，旧版独立编号仍可读', () => {
  let count = 0
  const legacy = card.pcbText.trimEnd().split('\n').map(row => {
    const [h,b] = row.slice(0,-1).split('||')
    const header = JSON.parse(h)
    if (header.type !== 'ATTR') return row
    count++
    const {parentId} = JSON.parse(b)
    assert.equal(header.id.slice(0,16), parentId)
    assert.match(header.id, /^[a-f0-9]{32}$/)
    return JSON.stringify({...header,id:header.id.slice(16)})+'||'+b+'|'
  }).join('\n')+'\n'
  assert.equal(count, 8)
  assert.equal(verifyCard(four, pair, {...card, pcbText:legacy}).ok,true)
  reject(edit(card, 'ATTR', (_,h)=>{ h.id='0123456789abcdef'+h.id.slice(16) }), /图元编号/)
  reject(edit(card, 'ATTR', (_,h)=>{ h.id=h.id.slice(0,-1)+'g' }), /图元编号/)
  reject(edit(card, 'ATTR', (_,h)=>{ h.id=h.id.slice(1) }), /图元编号/)
  reject(edit(card, 'LINE', (_,h)=>{ h.id=h.id+h.id }), /图元编号/)
})

test('2 × 20 蛇形 2.54 mm 排针两轮，含上下排之间的一条竖线', () => {
  const pins = xy(Array.from({length:40}, (_,i) => [(i < 20 ? i : 39-i)*2.54, i < 20 ? 0 : -2.54]))
  for (const start of [1,2]) {
    const pairs = Array.from({length:21-start}, (_,i) => [2*i+start,2*i+start+1])
    assert.equal(canRoute(pins, pairs), true)
    const output = buildCard(pins, pairs)
    assert.equal(output.pcbText.match(/"valueVisible":true/g).length, 40)
    const report = verifyCard(pins, pairs, output)
    assert.equal(report.ok, true)
    assert.equal(report.padCount, 40)
    assert.equal(report.lineCount, pairs.length)
    assert.deepEqual(report.pairs, pairs)
  }
})

test('拒绝路径、无效针号、坐标、自连、复用针号及过近的焊盘', () => {
  for (const name of ['../A', 'PRN', 'x/y', '', 'A|B']) assert.throws(() => buildCard(four,pair,{name}))
  assert.throws(() => buildCard(four,pair,{seed:'bad'}))
  for (const input of [[], [{id:2,x:1,y:2}], xy([[0,0],[NaN,1]]), xy([[0,0],[1.51,0]])])
    assert.equal(canRoute(input, []), false)
  for (const pairs of [[[2,2]], [[1,2],[2,4]], [[1,5]], [[3,1.1]], [['1',2]]]) {
    assert.equal(canRoute(four, pairs), false)
    assert.throws(() => buildCard(four, pairs))
  }
  assert.equal(verifyCard(four, [], buildCard(four, [])).ok, true)
})

test('间距按线段到圆焊盘边缘计算，包括悬空针与非正交线段', () => {
  const trace = y => xy([[0,0],[10,0],[5,y]])
  for (const y of [0, 1.04, -1]) assert.equal(canRoute(trace(y), [[1,2]]), false)
  assert.equal(canRoute(trace(1.05), [[1,2]]), true)
  assert.equal(canRoute(xy([[0,0],[10,10],[5,5]]), [[1,2]]), false)
  assert.equal(canRoute(xy([[0,0],[10,10],[12,12]]), [[1,2]]), true)
})

test('即使网名、所有端点及预期配对吻合，也拒绝同层交叉', () => {
  const crossing = [[1,4],[2,3]]
  assert.equal(canRoute(four,crossing), false)
  assert.throws(() => buildCard(four,crossing), /交叉/)
  // Move both lower components, their attributes and the two trace ends together.
  const moved = [four[0], four[1], {...four[2], x:22.86}, {...four[3], x:7.62}]
  const pairs = [[1,3],[2,4]]
  let bad = buildCard(four,pairs)
  for (const [i,x] of [[0,900],[1,300]]) {
    bad = edit(bad, 'COMPONENT', c => { c.x=x }, 2+i)
    bad = edit(bad, 'ATTR', a => { a.x=x }, 4+2*i)
    bad = edit(bad, 'LINE', t => { t.endX=x }, i)
  }
  assert.match(verifyCard(moved,pairs,bad).issues[0], /交叉/)
})

test('错位、错网、接错脚、器件或封装发生变更时拒绝', () => {
  reject(edit(card,'COMPONENT', c => { c.y++ }), /TP1 错位/)
  reject(edit(card,'COMPONENT', c => { c.layerId=2 }), /板面/)
  reject(edit(card,'COMPONENT', c => { c.locked=true }), /锁定/)
  reject(edit(card,'PAD_NET', p => { p.attrsMap={offsetX:60} }), /额外焊盘属性/)
  reject(edit(card,'PAD_NET', p => { p.padNet='OPEN_2' }), /TP1.1 错网/)
  reject(edit(card,'PAD_NET', (_,h) => { h.id=h.id.replace('"1"', '"2"') }), /PAD_NET/)
  reject(edit(card,'ATTR', a => { a.value='TP3' }), /TP3|位号/)
  reject(edit(card,'ATTR', a => { a.value='deadc0de00000000' }, 1), /封装/)
  reject(edit(card,'PAD', p => { p.centerX=1 }), /焊盘/)
  reject(edit(card,'PAD', p => { p.defaultPad.width=150 }), /焊盘/)
  reject(edit(card,'PAD', p => { p.hole={holeType:'ROUND', width:10, height:10} }), /焊盘/)
})

test('断线、漏接、线宽或图层被改、额外铜线和不支持的铺铜均拒绝', () => {
  reject(edit(card, 'LINE', t => { t.endY=-425 }), /PAIR_1_3 断线/)
  reject(edit(card, 'LINE', t => { t.endX=900 }), /接错焊盘/)
  reject(edit(card, 'LINE', t => { t.width=30 }), /线宽/)
  reject(edit(card, 'LINE', t => { t.layerId=2 }), /顶层/)
  reject({...card, pcbText:card.pcbText.trim().split('\n').slice(0,-1).join('\n')}, /漏接 PAIR_1_3/)
  const extra = card.pcbText.trim().split('\n').at(-1).replace(/"id":"[a-f0-9]+"/,'"id":"abcdef0134567890"').replace('"ticket":52','"ticket":53')
  reject({...card, pcbText:card.pcbText+extra}, /多余连线/)
  reject({...card, pcbText:card.pcbText+extra.replace('"LINE"','"POUR"')}, /不支持/)
})

test('中心对齐是回读要求，线头仍在焊盘内、靠近边缘或越过焊盘时不报断线', () => {
  for (const [endY, reason] of [[-605,/焊盘内/],[-600,/边缘/],[-596,/边缘/],[-594,/边缘/],[-680,/经过/]]) {
    const result = verifyCard(four, pair, edit(card, 'LINE', t => { t.endY=endY }))
    assert.equal(result.ok, false)
    const issue = result.issues[0]
    assert.match(issue,/第 52 行 PAIR_1_3 .*TP3.*中心/)
    assert.match(issue,new RegExp(Math.abs(endY+625)+' mil'))
    assert.match(issue,reason)
    assert.doesNotMatch(issue,/断线|接错焊盘|已导通/)
  }
  reject(edit(card,'LINE', t=>{t.endX=312;t.endY=-609}),/TP3.*20 mil.*焊盘内/)
  reject(edit(card,'LINE', t=>{t.endY=-593}),/断线.*TP3.*间隔 1 mil/)
  reject(edit(card,'LINE', t=>{t.endY=-624.9999997}),/中心不足 0\.000001 mil/)
  // Do not turn sub-resolution rounding at the tangent into a proven open.
  const tiny=verifyCard(four,pair,edit(card,'LINE',t=>{t.endY=-593.9999997}))
  assert.equal(tiny.ok,false)
  assert.match(tiny.issues[0],/间隔不足 0\.000001 mil/)
  assert.doesNotMatch(tiny.issues[0],/断线/)
})

test('反向连线同样验中心，异常坐标、同点、错脚、同时偏移各自定位', () => {
  const flipped=t=>{ [t.startY,t.endY]=[t.endY,t.startY] }
  assert.equal(verifyCard(four,pair,edit(card,'LINE',flipped)).ok,true)
  reject(edit(card,'LINE', t=>{flipped(t);t.startY=-605}),/起点.*TP3.*20 mil/)
  reject(edit(card,'LINE', t=>{t.startX=301;t.endY=-623}),/TP1.*1 mil.*TP3.*2 mil/)
  reject(edit(card,'LINE', t=>{t.endX=900}),/接错焊盘.*TP4.*TP3/)
  reject(edit(card,'LINE', t=>{t.endY=t.startY}),/重合/)
  for(const bad of [null,'-625',1e200]) reject(edit(card,'LINE', t=>{t.endY=bad}),/坐标/)
})

test('工程索引错绑、图层篡改、重复标识、删除标记及损坏输入均拒绝', () => {
  reject({...card, projectText:buildCard(four,pair).projectText}, /绑定/)
  reject({...card, pcbName:'Other.epcb2'}, /文件名/)
  reject(edit(card,'META', m => { m.board='aabbccdd00112233' }, 1), /绑定/)
  reject(edit(card,'CANVAS', c => { c.originX=100 }), /原点/)
  reject(edit(card,'LAYER', l => { l.layerType='BOTTOM' }), /图层/)
  reject(edit(card,'POLY', p => { p.path[3]=50 }), /板框/)
  reject(edit(card,'LINE', (_,h) => { h.deleted=true }), /记录头/)
  reject(edit(card,'LINE', (_,h) => { h.ticket=1 }), /序号重复/)
  reject({...card, pcbText:card.pcbText+card.pcbText.trim().split('\n').at(-1)}, /重复/)
  reject({...card, pcbText:card.pcbText.replace('"endY":-625','"endY":-425,"endY":-625')}, /重复键/)
  reject({...card, projectText:'{'}, /JSON/)
  reject({...card, pcbText:'?'}, /记录/)
})

test('拒绝位号字号篡改、轮次镜像、过宽板框和器件分区',()=>{
  reject(edit(card,'ATTR',d=>d.fontSize=250),/丝印/)
  reject(edit(card,'STRING',d=>d.mirror=true),/丝印/)
  reject(edit(card,'POLY',d=>d.width=500),/板框/)
  reject(edit(card,'COMPONENT',d=>d.partitionId='P1'),/分区/)
})


test('完整器件焊盘已经占用了 ID，即便属性隶属同一器件也不能复用',()=>{
  const pin=JSON.parse(card.pcbText.split('\n').find(r=>r.startsWith('{"type":"PAD"')).split('||')[0])
  reject(edit(card,'ATTR',(d,h)=>{h.id=d.parentId+pin.id}),/焊盘编号重复/)
})
test('独立工程索引不接受其它文档、外部引用或附加配置',()=>{
  for(const vary of [
    p=>{p.profile.schematics.other={uuid:'extra'}},
    p=>{p.profile.panels.test={}},
    p=>{p.profile.pcbs[p.default_sheet].source='elsewhere'},
    p=>{p.config.settings={custom:1}},
    p=>{p.unexpected=[]}
  ]){
    const project=JSON.parse(card.projectText)
    vary(project)
    reject({...card,projectText:JSON.stringify(project)},/额外文档/)
  }
})
