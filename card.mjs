// A deliberately small editable subset of https://github.com/easyeda/easyeda-format-skill
// and https://github.com/easyeda/easyeda-eprj3-format. No source board is modified.
const MM_PER_MIL = 0.0254
const DIAMETER = 50, WIDTH = 12, GAP = 10 // mil. Design assumptions, not a fabrication DRC.
const round = n => Math.round(n * 1e6) / 1e6
const mil = mm => round(mm / MM_PER_MIL)
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const pairName = (i, j) => i < j ? `PAIR_${i}_${j}` : `PAIR_${j}_${i}`
function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

function pointLine(p, {a, b}) {
  const dx = b.x - a.x, dy = b.y - a.y
  const dot = (p.x - a.x) * dx + (p.y - a.y) * dy
  const t = Math.max(0, Math.min(1, dot / (dx * dx + dy * dy)))
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

function lineDistance(s, t) {
  // Interior crossings have positive endpoint distances. Test them separately.
  const side = ({a, b}, p) => (b.x-a.x) * (p.y-a.y) - (b.y-a.y) * (p.x-a.x)
  if (side(s, t.a) * side(s, t.b) < 0 && side(t, s.a) * side(t, s.b) < 0) return 0
  return Math.min(pointLine(s.a, t), pointLine(s.b, t), pointLine(t.a, s), pointLine(t.b, s))
}

function checkClearance(pads, lines) {
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i]
    for (let j = 0; j < i; j++) {
      if (distance(p, pads[j]) < DIAMETER + GAP) throw new Error(`TP${p.id} 与 TP${pads[j].id} 焊盘过近`)
    }
    for (const line of lines) {
      if (p.id !== line.a.id && p.id !== line.b.id && pointLine(p, line) < (DIAMETER+WIDTH)/2 + GAP)
        throw new Error(`${line.net} 经过 TP${p.id} 或离焊盘过近`)
    }
  }
  for (let i = 0; i < lines.length; i++) {
    for (let j = 0; j < i; j++) {
      if (lineDistance(lines[i], lines[j]) < WIDTH + GAP)
        throw new Error(`${lines[i].net} 与 ${lines[j].net} 同层交叉或间距不足`)
    }
  }
}

function layout(points, pairs) {
  requireThat(Array.isArray(points) && points.length >= 1 && points.length <= 256, '支持 1 至 256 针')
  const pads = Array.from(points, (p, index) => {
    requireThat(p?.id === index + 1, '针号须从 1 起按顺序连续排列')
    requireThat([p.x, p.y].every(v => Number.isFinite(v) && Math.abs(v) <= 10000), `TP${p.id} 坐标无效或超出 ±10000 mm`)
    return {id:p.id, x:mil(p.x), y:mil(p.y), net:`OPEN_${p.id}`}
  })
  requireThat(Array.isArray(pairs), '缺少本轮接线列表')
  const used = new Set()
  const lines = Array.from(pairs, pair => {
    requireThat(Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger), '每条连线需要两个整数针号')
    const [i, j] = pair
    requireThat(pads[i-1] && pads[j-1] && i !== j && !used.has(i) && !used.has(j), '本轮针号越界、自连或重复使用')
    used.add(i).add(j)
    const a = pads[i-1], b = pads[j-1]
    const net = pairName(i, j)
    a.net = b.net = net
    return {a, b, net}
  })
  return {pads, lines}
}

// Report every violated contact spacing in the same rounded mil geometry
// used by the writer. This is the self-check card's rule, never a PCB DRC.
export function spacingIssues(points) {
  const {pads}=layout(points,[])
  const issues=[]
  for (let i=1;i<pads.length;i++) for (let j=0;j<i;j++) {
    const d=distance(pads[i],pads[j])
    if(d<DIAMETER+GAP)issues.push({ids:[j+1,i+1],distance:d*MM_PER_MIL,required:(DIAMETER+GAP)*MM_PER_MIL})
  }
  return issues.sort((a,b)=>a.distance-b.distance)
}

export function canRoute(points, pairs) {
  try {
    const {pads, lines} = layout(points, pairs)
    checkClearance(pads, lines)
    return true
  } catch {
    return false
  }
}

const footprintTitle = 'Probe-50-Top'
const layers = [
  [1, 'TOP', '#EB5537'], [2, 'BOTTOM', '#3587D4'],
  [3, 'TOP_SILK', '#FFF3D0'], [4, 'BOT_SILK', '#E6DCC3'],
  [5, 'TOP_SOLDER_MASK', '#65BA92'], [6, 'BOT_SOLDER_MASK', '#548967'],
  [11, 'OUTLINE', '#D9A5FF'], [12, 'MULTI', '#F6BD56'], [47, 'HOLE', '#999999']
]
const canvas = {
  originX:0, originY:0, unit:'mil', gridXSize:25, gridYSize:25,
  snapXSize:5, snapYSize:5, altSnapXSize:1, altSnapYSize:1,
  gridType:'OUTLETS', multiGridType:'NONE', multiGridRatio:5,
  highlightValue:0.5, layerBrightness:'NORMAL'
}
const contact = {
  groupId:0, layerId:1, netName:'', num:'1', centerX:0, centerY:0, padAngle:0,
  hole:null, plated:false, padType:'TEST', defaultPad:{padType:'ELLIPSE', width:DIAMETER, height:DIAMETER},
  specialPad:[], padOffsetX:0, padOffsetY:0, relativeAngle:null,
  topSolderExpansion:3, bottomSolderExpansion:null, topPasteExpansion:-25, bottomPasteExpansion:null,
  locked:false, zIndex:1, connectMode:null, spokeSpace:null, spokeWidth:null, spokeAngle:null, padLen:0
}
const primitive = {partitionId:'', groupId:0, locked:false, zIndex:-1}
const silk = {
  partitionId:'', layerId:3, fontFamily:'default', strokeWidth:4, bold:false, italic:false,
  origin:'CENTER_MIDDLE', angle:0, reverse:false, expansion:0, mirror:false, locked:false, zIndex:-1
}
const netStyle = {
  netType:null, specialColor:null, retLine:true, differentialName:null, isPositiveNet:false, equalLengthGroupName:null
}
const json = JSON.stringify
const isId = s => typeof s === 'string' && /^[a-f0-9]{16}$/.test(s)
function checkName(name) {
  requireThat(typeof name === 'string' && /^[A-Za-z0-9_-]{1,48}$/.test(name)
    && !/^(con|nul|aux|prn|com\d|lpt\d)$/i.test(name), '工程名限 1 至 48 位英文字母、数字、下划线或连字符，避开系统保留名')
}

function projectIndex(name, board, pcb, time) {
  const stamp = new Date(time).toISOString().slice(0, 19).replace('T', ' ')
  return {
    name, created_at:stamp, updated_at:stamp, archive:false, cbb_project:0, ticket:1, g_ticket:1,
    boards:[], block_symbol_attrs_groups:{}, default_sheet:pcb, branch_uuid:'', pcb_count:1, format:'folder',
    profile:{
      boards:{[board]:{uuid:board, title:name, zIndex:1}}, schematics:{}, sheets:{},
      pcbs:{[pcb]:{uuid:pcb, title:name, board, parent_uuid:'', source:'', version:String(time), updateTime:time}},
      panels:{}, blockSymbols:{}, owner:{}, simSchematics:{}, simulations:{}
    },
    config:{defaultSheet:pcb, settings:{}}
  }
}

// The renderer shares the board outline and silkscreen positions. Input is in mil.
export function frame(pads, name) {
  const x = pads.map(p => p.x), y = pads.map(p => p.y)
  const cx = round((Math.min(...x) + Math.max(...x)) / 2)
  const top = round(Math.max(...y) + 300), bottom = round(Math.min(...y) - 210)
  const width = Math.max(460, Math.ceil(Math.max(...x) - Math.min(...x)) + 240, name.length * 34 + 100)
  return {cx, top, bottom, path:['R', round(cx - width/2), top, width, round(top - bottom), 0, 30]}
}

// Prefer the outside of each row. Hide an attribute if neither side has clear space.
export function labelsFor(pads) {
  const labels = []
  const ys = pads.map(p => p.y)
  const mid = (Math.min(...ys) + Math.max(...ys)) / 2
  return pads.map(p => {
    const side = p.y >= mid ? 1 : -1
    for (const sign of [side, -side]) {
      const y = round(p.y + sign*112)
      if (pads.some(q => Math.abs(q.x - p.x) < 54 && Math.abs(q.y - y) < 110)) continue
      if (labels.some(q => Math.abs(q.x - p.x) < 44 && Math.abs(q.y - y) < 150)) continue
      labels.push({x:p.x, y})
      return {x:p.x, y, angle:90, valueVisible:true}
    }
    return {x:null, y:null, angle:0, valueVisible:false}
  })
}

/** seed is an optional 12-hex-digit namespace for reproducible fixtures. Use a different one per board. */
export function buildCard(points, pairs, {name='Check_A', seed, time=Date.now()} = {}) {
  checkName(name)
  requireThat(seed === undefined || (typeof seed === 'string' && /^[a-f0-9]{12}$/.test(seed)), '样例前缀须为 12 位小写十六进制')
  requireThat(Number.isSafeInteger(time) && time > 0 && time < 253402300800000, '工程时间戳无效')
  const {pads, lines} = layout(points, pairs)
  checkClearance(pads, lines)
  let serial = 0
  const id = () => seed === undefined
    ? Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')
    : seed + (++serial).toString(16).padStart(4, '0')
  const client = id(), board = id(), pcb = id(), fp = id(), padId = id()
  const records = []
  function emit(type, key, data) {
    const header = {type, ticket:records.length + 1, id:Array.isArray(key) ? json(key) : key}
    records.push(json(header) + '||' + json(data) + '|')
  }
  function document(docType, uuid, meta) {
    emit('DOCHEAD', undefined, {docType, client, uuid, updateTime:time, version:String(time), editVersion:'4.1.140', user:{}})
    emit('META', 'META', meta)
    emit('CANVAS', 'CANVAS', canvas)
    for (const [layerId, layerType, color] of layers) {
      emit('LAYER', ['LAYER', layerId], {
        layerId, layerType, layerName:layerType.replaceAll('_',' '), use:true, show:true, locked:false,
        activeColor:color, activateTransparency:1, inactiveColor:color, inactiveTransparency:0.4
      })
    }
    emit('ACTIVE_LAYER', 'ACTIVE_LAYER', {layerId:1})
    emit('NET', ['NET',''], netStyle)
  }
  document('FOOTPRINT', fp, {title:footprintTitle, description:'Single probe contact', tags:[], source:''})
  emit('PAD', padId, contact)
  document('PCB', pcb, {title:name, parent:'', source:'', board, zIndex:1})
  for (const net of new Set(pads.map(p => p.net))) emit('NET', ['NET', net], netStyle)
  const {cx, top, path} = frame(pads, name)
  emit('BOARD', 'BOARD', {path:[path]})
  emit('POLY', id(), {...primitive, netName:'', layerId:11, width:4, path, polyType:'BOARD_OUTLINE'})
  emit('STRING', id(), {...silk, groupId:0, x:cx, y:round(top-60), text:name, fontSize:30})
  const labels = labelsFor(pads)
  for (const p of pads) {
    const parentId = id()
    const attrs = {'Unique ID':id(), FootprintName:json({uuid:fp, name:footprintTitle, source:''})}
    emit('COMPONENT', parentId, {...primitive, layerId:1, x:p.x, y:p.y, angle:0, attrs,
      pinSwap:false, pinSwapInfo:{}, footprintPrimitives:true})
    const attr = {...silk, groupID:0, parentId, keyVisible:false, fontSize:24}
    emit('ATTR', parentId + id(), {...attr, key:'Designator', value:`TP${p.id}`, ...labels[p.id-1]})
    emit('ATTR', parentId + id(), {...attr, key:'Footprint', value:fp, x:null, y:null, valueVisible:false})
    emit('PAD_NET', ['PAD_NET', parentId, '1', padId], {
      partitionId:'', padNet:p.net, padLen:null, propagationDelay:null, attrsMap:{}
    })
  }
  for (const {a, b, net} of lines) {
    emit('LINE', id(), {...primitive, netName:net, layerId:1, startX:a.x, startY:a.y, endX:b.x, endY:b.y, width:WIDTH})
  }
  return {
    projectName:name + '.eprj3', pcbName:name + '.epcb2',
    // 4.1.140 writes the index without a final LF on open. Emit that exact
    // representation so verification can continue to bind the original bytes.
    projectText:json(projectIndex(name, board, pcb, time), null, 2), pcbText:records.join('\n') + '\n'
  }
}

// Read the two files independently of the generator. Fail closed on extra documents,
// pours, changed layers, unsupported attributes, duplicate keys and deletion markers.
function parse(text, where) {
  let data
  try { data = JSON.parse(text) } catch { throw new Error(`${where} 的 JSON 无效`) }
  const compact = text.replace(/"(?:[^"\\]|\\.)*"|\s+/g, part => part[0] === '"' ? part : '')
  requireThat(compact === json(data), `${where} 有重复键或不是导出格式`)
  return data
}

function readRecords(text) {
  requireThat(typeof text === 'string' && text.length <= 2_000_000, 'PCB 内容无效或过大')
  const docs = [], ids = new Set(), tickets = new Set()
  let doc
  for (const [i, row] of text.trimEnd().split(/\r?\n/).entries()) {
    const where = `PCB 第 ${i+1} 行`
    const split = row.indexOf('||')
    requireThat(split > 0 && row.endsWith('|'), where + ' 记录不完整')
    const header = parse(row.slice(0, split), where)
    const body = parse(row.slice(split+2, -1), where)
    const {type, ticket, id, ...extra} = header
    requireThat(Number.isSafeInteger(ticket) && ticket > 0 && !tickets.has(ticket)
      && !Object.keys(extra).length, where + ' 记录头无效或序号重复')
    tickets.add(ticket)
    if (type === 'DOCHEAD') {
      requireThat(id === undefined && !body.deleted && isId(body.uuid) && !ids.has(body.uuid)
        && body.docType === ['FOOTPRINT', 'PCB'][docs.length], where + ' 文档类型或编号错误')
      ids.add(body.uuid)
      doc = {head:body, items:new Map()}
      docs.push(doc)
    } else {
      requireThat(doc && typeof id === 'string' && !doc.items.has(id) && !ids.has(id), where + ' 图元编号缺失或重复')
      if (isId(id)) ids.add(id)
      doc.items.set(id, {id, type, body, where})
    }
  }
  requireThat(docs.length === 2, '需要一个封装和一个 PCB 文档')
  return docs
}

function take(doc, type, id) {
  const item = doc.items.get(id)
  requireThat(item?.type === type, `缺少或错绑 ${type} ${id}`)
  doc.items.delete(id)
  return item.body
}

function collect(doc, type) {
  const result = []
  for (const item of doc.items.values()) {
    if (item.type !== type) continue
    // LCEDA Pro TPcbAttr uses parentId + localId. Accept previously exported
    // 16-digit attributes too. No other primitive may use this exception.
    const owned = type === 'ATTR' && isId(item.body.parentId)
      && item.id.startsWith(item.body.parentId) && isId(item.id.slice(16))
    requireThat(isId(item.id) || owned, item.where + ' 图元编号无效')
    doc.items.delete(item.id)
    result.push(item)
  }
  return result
}

function readProject(card, fp, pcb) {
  requireThat(typeof card.projectText === 'string' && card.projectText.length < 100000, '工程索引无效或过大')
  const project = parse(card.projectText, '工程索引')
  const name = project.name
  checkName(name)
  const uuid = pcb.head.uuid
  const meta = take(pcb, 'META', 'META')
  const board = meta.board
  const ref = project.profile?.pcbs?.[uuid], brd = project.profile?.boards?.[board]
  requireThat(isId(board) && board !== uuid && board !== fp.head.uuid && meta.title === name
    && project.default_sheet === uuid && project.config?.defaultSheet === uuid
    && project.format === 'folder' && project.pcb_count === 1
    && brd?.uuid === board && brd.title === name && ref?.uuid === uuid && ref.title === name && ref.board === board
    && ref.version === pcb.head.version && ref.updateTime === pcb.head.updateTime
    && Object.keys(project.profile.boards).length === 1 && Object.keys(project.profile.pcbs).length === 1,
    '工程索引、板号或 PCB 文档绑定不符')
  requireThat(Number.isSafeInteger(ref.updateTime) && ref.updateTime > 0 && ref.updateTime < 253402300800000
    && json(project) === json(projectIndex(name, board, uuid, ref.updateTime)),
    '工程索引存在额外文档、配置或不是自检板原始格式')
  requireThat((card.projectName === undefined || card.projectName === name+'.eprj3')
    && (card.pcbName === undefined || card.pcbName === name+'.epcb2'), '工程或 PCB 文件名不符')
  for (const doc of [fp, pcb]) {
    const view = take(doc, 'CANVAS', 'CANVAS')
    requireThat(view.unit === 'mil' && view.originX === 0 && view.originY === 0, '画布单位或原点改变')
    for (const [layerId, layerType] of layers) {
      const layer = take(doc, 'LAYER', json(['LAYER', layerId]))
      requireThat(layer.layerId === layerId && layer.layerType === layerType && layer.use === true, `图层 ${layerId} 不符`)
    }
    take(doc, 'ACTIVE_LAYER', 'ACTIVE_LAYER')
    take(doc, 'NET', json(['NET', '']))
  }
  return name
}

function readPads(fp, pcb, expected) {
  const pad = collect(fp, 'PAD')
  requireThat(take(fp, 'META', 'META').title === footprintTitle && pad.length === 1
    && json(pad[0].body) === json(contact), '需要单脚顶层 50 mil 无孔圆焊盘，封装定义不符')
  const attrs = new Map()
  for (const {id, body, where} of collect(pcb, 'ATTR')) {
    // Pad instances are implicit. Their editor IDs still occupy the same namespace.
    requireThat(id !== body.parentId + pad[0].id, where + ' 属性与完整焊盘编号重复')
    const key = body.parentId + '/' + body.key
    requireThat(isId(body.parentId) && !attrs.has(key) && body.layerId === 3, where + ' 属性重复或图层错误')
    attrs.set(key, body)
  }
  const pads = [], seen = new Set(), labels = labelsFor(expected)
  const nets = new Set(expected.map(p => p.net))
  for (const net of nets) take(pcb, 'NET', json(['NET', net]))
  for (const {id, body:c, where} of collect(pcb, 'COMPONENT')) {
    const designator = attrs.get(id+'/Designator'), footprint = attrs.get(id+'/Footprint')
    const tag = designator?.value
    const number = Number(tag?.slice(2)), target = expected[number-1]
    requireThat(target && tag === 'TP'+target.id && !pads[number-1], where + ' 位号缺失、重复或越界')
    requireThat(footprint?.value === fp.head.uuid && footprint.valueVisible === false
      && c.attrs?.FootprintName === json({uuid:fp.head.uuid, name:footprintTitle, source:''}),
      tag + ' 封装引用不符')
    const uid = c.attrs['Unique ID']
    requireThat(isId(uid) && !seen.has(uid) && c.angle === 0 && c.layerId === 1 && c.pinSwap === false
      && !c.layerIdReplacements && c.footprintPrimitives === true && c.locked === false
      && json(c.pinSwapInfo) === '{}' && Object.keys(c.attrs).length === 2, tag + ' 器件标识、板面、锁定或引脚设置错误')
    requireThat(Object.entries(primitive).every(([k,v]) => c[k] === v) &&
      Object.keys(c).length === 12, tag + ' 器件分区或附加属性改变')
    seen.add(uid)
    requireThat(c.x === target.x && c.y === target.y, `${tag} 错位，应为 (${target.x}, ${target.y}) mil，读到 (${c.x}, ${c.y})`)
    requireThat(Object.entries(labels[number-1]).every(([k,v]) => designator[k] === v), tag + ' 丝印位置或方向有误')
    const attr = {...silk, groupID:0, parentId:id, keyVisible:false, fontSize:24}
    requireThat(json(designator) === json({...attr, key:'Designator', value:tag, ...labels[number-1]})
      && json(footprint) === json({...attr, key:'Footprint', value:fp.head.uuid, x:null, y:null, valueVisible:false}),
      tag + ' 丝印或封装属性改变')
    const mapping = take(pcb, 'PAD_NET', json(['PAD_NET', id, '1', pad[0].id]))
    requireThat(json(mapping.attrsMap) === '{}' && mapping.partitionId === '', tag + ' 存在额外焊盘属性或分区')
    requireThat(mapping.padNet === target.net, `${tag}.1 错网，应为 ${target.net}，读到 ${mapping.padNet}`)
    pads[number-1] = {id:number, x:c.x, y:c.y, net:mapping.padNet}
  }
  requireThat(seen.size === expected.length && attrs.size === 2*seen.size, '测试点或器件属性数量不符')
  return pads
}

// Only explain a rejection. An endpoint can miss the centre while the trace
// still overlaps the disk. Neither case authorises a different card format.
function explainEndpoints(t, hits, planned) {
  const a = {x:t.startX, y:t.startY}, b = {x:t.endX, y:t.endY}
  if ([a.x,a.y,b.x,b.y].some(v=> !Number.isFinite(v) || Math.abs(v)>mil(10000)))
    return '端点坐标无效或超出自检板范围'
  const coords = `端点 (${a.x}, ${a.y}) → (${b.x}, ${b.y}) mil`
  if (a.x===b.x && a.y===b.y) return '铜线起点与终点重合，'+coords
  const {a:p,b:q} = planned
  const reversed = hits[0]?.id===q.id || hits[1]?.id===p.id ||
    (!hits[0] && !hits[1] && distance(a,q)+distance(b,p) < distance(a,p)+distance(b,q))
  const targets = reversed ? [q,p] : [p,q]
  const notes = []
  let gap = false
  for (const [i,end] of [a,b].entries()) {
    const target = targets[i], hit = hits[i]
    if (hit?.id===target.id) continue
    const name = i===0 ? '起点' : '终点'
    if (hit) {
      notes.push(`${name}接错焊盘，读到 TP${hit.id}，应为 TP${target.id}`)
      continue
    }
    const offset = distance(end,target)
    const separation = pointLine(target,{a,b}) - (DIAMETER+WIDTH)/2
    let reason
    if (separation>=1e-6) {
      gap = true
      reason = `按标称尺寸，铜线与焊盘间隔 ${round(separation)} mil`
    } else if(separation>0) {
      reason = '名义间隔不足 0.000001 mil，需核对边缘'
    } else if (offset<DIAMETER/2) reason = '线头仍在焊盘内'
    else if (offset<=(DIAMETER+WIDTH)/2) reason = '线头在焊盘边缘附近'
    else reason = '线段经过焊盘附近'
    const delta=offset<1e-6?'不足 0.000001':' '+round(offset)
    notes.push(`${name}偏离 TP${target.id} 中心${delta} mil，${reason}`)
  }
  return (gap ? '断线（几何检查），' : '') + notes.join('。') + '。' + coords + '。请将两端吸附到对应焊盘中心后重新核对。'
}

function readCopper(pcb, pads, expected) {
  const pending = new Set(expected.map(line => line.net))
  const lines = []
  const find = (x, y) => pads.find(p => p.x === x && p.y === y)
  for (const {body:t, where} of collect(pcb, 'LINE')) {
    const net = t.netName
    requireThat(t.layerId === 1 && t.width === WIDTH && t.locked === false && t.partitionId === ''
      && t.groupId === 0 && t.zIndex === -1 && Object.keys(t).length === 11 && pending.delete(net), where + ' 线宽、顶层或网络错误，或有多余连线或分组锁定')
    const a = find(t.startX, t.startY), b = find(t.endX, t.endY)
    if (!a || !b || a === b || a.net !== net || b.net !== net) {
      const planned = expected.find(line=>line.net===net)
      throw new Error(`${where} ${net} ` + explainEndpoints(t,[a,b],planned))
    }
    lines.push({a, b, net})
  }
  requireThat(!pending.size, '漏接 ' + [...pending].join('、'))
  checkClearance(pads, lines)
  return lines
}

// A rejected card may itself be a complete, internally consistent circuit.
// Derive its links from copper endpoints first, then demand that the entire
// file, including pad nets and isolation, proves this alternative. Never
// repair or approve a mismatched export by using the recovered links.
export function recoverWiring(points, card) {
  try {
    const {pads} = layout(points, [])
    const [,pcb] = readRecords(card.pcbText)
    const at = (x,y) => pads.find(p => p.x === x && p.y === y)?.id
    const pairs = collect(pcb,'LINE').map(({body:t}) =>
      [at(t.startX,t.startY),at(t.endX,t.endY)])
    const proof = verifyCard(points, pairs, card)
    return proof.ok ? proof.pairs : null
  } catch { return null }
}

/** Only accepts this tool's native subset. This is not a general PCB editor parser or a CLI invocation. */
export function verifyCard(points, pairs, card) {
  try {
    const expected = layout(points, pairs)
    const [fp, pcb] = readRecords(card.pcbText)
    const name = readProject(card, fp, pcb)
    const pads = readPads(fp, pcb, expected.pads)
    const lines = readCopper(pcb, pads, expected.lines)
    const {path, cx, top} = frame(pads, name)
    const outline = collect(pcb, 'POLY'), title = collect(pcb, 'STRING')
    requireThat(json(take(pcb,'BOARD','BOARD').path) === json([path])
      && outline.length === 1 && outline[0].body.layerId === 11 && outline[0].body.polyType === 'BOARD_OUTLINE'
      && json(outline[0].body) === json({...primitive, netName:'', layerId:11, width:4, path, polyType:'BOARD_OUTLINE'}), '板框不符或出现额外多边形')
    requireThat(title.length === 1 && title[0].body.layerId === 3 && title[0].body.text === name
      && json(title[0].body) === json({...silk, groupId:0, x:cx, y:round(top-60), text:name, fontSize:30}), '轮次丝印有误')
    for (const doc of [fp, pcb]) {
      const extra = doc.items.values().next().value
      if (extra) throw new Error(extra.where + ' 存在额外或不支持的图元 ' + extra.type)
    }
    return {
      ok:true, issues:[], padCount:pads.length, lineCount:lines.length,
      points:pads.map(p => ({id:p.id, x:round(p.x*MM_PER_MIL), y:round(p.y*MM_PER_MIL), net:p.net})),
      pairs:lines.map(({a,b}) => [Math.min(a.id,b.id), Math.max(a.id,b.id)]).sort((a,b) => a[0]-b[0])
    }
  } catch (error) {
    return {ok:false, issues:[error.message]}
  }
}
