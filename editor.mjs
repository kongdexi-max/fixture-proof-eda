// Node-only adapter for already open LCEDA Pro 4.1.140 folder projects.
import {execFile} from 'node:child_process'
import {win32} from 'node:path'
import {canRoute} from './card.mjs'
import {padIds, padIndex} from './selection.mjs'

const exe = 'C:/Program Files/lceda-pro/lceda-pro.exe'
const text = value => typeof value === 'string' && value.trim() && !/[\x00-\x1f]/.test(value)
function check(ok, reason) {
  if (!ok) throw new Error(reason)
}

export function command(args) {
  return new Promise((resolve, reject) => {
    const timeout=args[0]==='invoke'?95000:45000
    execFile(exe, args, {windowsHide:true, shell:false, timeout, maxBuffer:8*1024*1024}, (error, stdout) => {
      let result
      try { result = JSON.parse(stdout) } catch {}
      if (error?.code === 'ENOENT') return reject(new Error('未找到嘉立创 EDA 专业版 ' + exe))
      if (error?.killed || result?.error?.code === 'REQUEST_TIMEOUT')
        return reject(Object.assign(new Error('桌面命令超时，编辑器可能仍在执行。请先检查当前画布，勿自动重试'),{code:'REQUEST_TIMEOUT'}))
      if (result?.error?.code === 'SPAWN_OWNER_TIMEOUT' || result?.error?.code === 'ENDPOINT_UNAVAILABLE')
        return reject(new Error(result.error.code+' · 无法连接桌面端。请先保存工程，确认嘉立创和终端都是同一用户的普通权限进程。若客户端由安装器或管理员启动，请正常退出后用普通方式重开并运行 doctor。'))
      if (error || !result) return reject(new Error(result?.error?.message || '桌面命令失败或未返回 JSON'))
      resolve(result)
    })
  })
}

async function query(run, args) {
  const result = await run(args)
  if (result?.ok !== true) throw Object.assign(Error(result?.error?.message || args[0] + ' 执行失败'),
    {code:result?.error?.code})
  return result.value
}

export async function inspectEditor(run = command) {
  const [health, list] = await Promise.allSettled([query(run, ['doctor']), query(run, ['session','list'])])
  const doctor = health.value ?? null
  const sessions = Array.isArray(list.value) ? list.value : []
  const connected = doctor?.connected === true
  const issues = []
  if (!connected) issues.push(health.reason?.message || '桌面桥接未连接。请核对客户端路径与用户，确认客户端和命令行都以普通权限运行')
  if (connected && doctor.versionMatch !== true) issues.push('无法确认桌面桥接与 CLI 版本一致')
  const hasProject = sessions.some(s => s?.status === 'alive' && s.path)
  if (!Array.isArray(list.value)) issues.push(list.reason?.message || '无法核对桌面会话')
  else if (!connected && !hasProject) issues.push('未检测到打开的本地工程')
  const ok = !issues.length
  const hint = ok && !hasProject ? '已连接。desktop 可直接验收副本，使用 locate 或 live 前请先打开对应本地工程和 PCB。' : undefined
  return {ok, connected, hasProject, hint, doctor, sessions, issues}
}

function canonical(path) {
  check(text(path) && /^[a-z]:[\\/].+\.eprj3$/i.test(path) && !path.slice(2).includes(':'),
    '需要本地 .eprj3 文件的完整盘符路径')
  return win32.normalize(path).toLowerCase()
}

function expectedPad(board, pad) {
  const {key, kind, ref, pin, net, x, y, side} = pad
  let ids
  try { ids = JSON.parse(key) } catch {}
  check(Array.isArray(ids) && ids.length === 3 && ids[0] === board.uuid && text(ids[2])
    && (kind === 'component' ? text(ids[1]) && ref !== '@PAD'
      : kind === 'standalone' && ids[1] === null && ref === '@PAD'), '焊盘身份与板号或图元类型不符')
  check([ref, pin, net].every(text) && [x,y].every(Number.isFinite) && ['top','bottom','both'].includes(side),
    '焊盘缺少位号、脚号、网络、绝对坐标或板面')
  return {ownerId:ids[1], padId:ids[2], ref, pin, net, x, y, side}
}

// This check runs inside the editor BEFORE a possible selection, and again on
// the returned data in Node. Do not capture outer state in either function.
function matchPad(expected, actual) {
  const where = expected.ref + '.' + expected.pin
  if (!(expected.ids ?? [expected.padId]).includes(actual?.padId)) throw new Error(where + ' padId 不符')
  for (const field of ['ownerId','ref','pin','net','side']) {
    if (actual?.[field] !== expected[field])
      throw new Error(where + ' ' + field + ' 不符，应为 ' + expected[field] + '，读到 ' + actual?.[field])
  }
  for (const axis of ['x','y']) {
    if (!Number.isFinite(actual[axis]) || Math.abs(actual[axis] - expected[axis]) > 0.0001)
      throw new Error(where + ' ' + axis + ' 错位，应为 ' + expected[axis] + ' mm，读到 ' + actual[axis])
  }
}

async function inEditor(eda, args, match) {
  const {uuid, name, target, select} = args
  let tabId, projectId
  async function focus() {
    const doc = await eda.dmt_SelectControl.getCurrentDocumentInfo()
    if (doc?.documentType !== 3 || doc.uuid !== uuid || !doc.tabId || (tabId && tabId !== doc.tabId))
      throw new Error('请保持目标 PCB 标签页处于当前焦点，文档类型或 UUID 不符')
    tabId = doc.tabId
    const pcb = await eda.dmt_Pcb.getCurrentPcbInfo()
    if (pcb?.uuid !== uuid || pcb.name !== name || !pcb.parentProjectUuid
      || (doc.parentProjectUuid && doc.parentProjectUuid !== pcb.parentProjectUuid)
      || (projectId && projectId !== pcb.parentProjectUuid)) throw new Error('当前 PCB 名称、UUID 或所属工程不符')
    projectId = pcb.parentProjectUuid
    return {uuid:pcb.uuid, name:pcb.name, tabId, projectId}
  }
  await focus()
  if (await eda.dmt_EditorControl.waitForDocumentReady(tabId, 5000) !== true)
    throw new Error('目标 PCB 未就绪')
  await focus()

  function read(pin, component) {
    const ownerId = component ? pin.getState_ParentComponentPrimitiveId() : null
    if (component && ownerId !== component.getState_PrimitiveId()) throw new Error('焊盘归属器件不符')
    const x = pin.getState_X(), y = pin.getState_Y()
    if (![x,y].every(Number.isFinite)) throw new Error('焊盘坐标无效')
    return {
      ownerId, padId:pin.getState_PrimitiveId(), ref:component ? component.getState_Designator() : '@PAD',
      pin:pin.getState_PadNumber(), net:pin.getState_Net(), x:x*0.0254, y:y*0.0254,
      side:({1:'top',2:'bottom',12:'both'})[pin.getState_Layer()]
    }
  }
  async function scan() {
    const rows = []
    if (!target || target.ownerId !== null) {
      const components = await eda.pcb_PrimitiveComponent.getAll()
      for (const c of components) {
        const owner = c.getState_PrimitiveId()
        if (target && owner !== target.ownerId) continue
        const pins = await eda.pcb_PrimitiveComponent.getAllPinsByPrimitiveId(owner)
        if (!target && pins.length !== 1) throw new Error('自检板应只有单脚器件')
        for (const pin of pins) rows.push(read(pin, c))
      }
    }
    if (target && target.ownerId === null) {
      for (const pad of await eda.pcb_PrimitivePad.getAll()) rows.push(read(pad))
    }
    if (!target) return rows
    const matches = rows.filter(p => p.ownerId === target.ownerId && target.ids.includes(p.padId))
    if (matches.length !== 1) throw new Error('焊盘 ID 缺失或重复，目标 ' + target.padId
      + '，该器件下同脚号 ID ' + rows.filter(p => p.pin === target.pin).map(p => p.padId).slice(0,5).join(','))
    match(target, matches[0])
    return matches[0]
  }
  if (!target) {
    const pads = await scan()
    // 4.1.140 also lists footprint pins in the global pad collection.
    // Keep the two readings independent and require a one-to-one match.
    const inventory = (await eda.pcb_PrimitivePad.getAll()).map(p => read(p))
    const lines = (await eda.pcb_PrimitiveLine.getAll()).map(l => ({
      net:l.getState_Net(), layer:l.getState_Layer(), width:l.getState_LineWidth(),
      startX:l.getState_StartX(), startY:l.getState_StartY(), endX:l.getState_EndX(), endY:l.getState_EndY()
    }))
    return {verified:true, document:await focus(), pads, inventory, lines}
  }

  let pad = await scan(), selectedId = null
  if (select === true) {
    const selection = eda.pcb_SelectControl
    await focus()
    if (await eda.pcb_Document.navigateToCoordinates(pad.x/0.0254, pad.y/0.0254) !== true)
      throw new Error('导航到焊盘坐标失败')
    await focus()
    if (await selection.clearSelected() !== true) throw new Error('无法清除旧选区')
    await focus()
    const id = pad.ownerId ?? pad.padId
    if (await selection.doSelectPrimitives([id]) !== true) throw new Error('选中图元失败')
    const ids = await selection.getAllSelectedPrimitives_PrimitiveId()
    if (!Array.isArray(ids) || ids.length !== 1 || ids[0] !== id) throw new Error('选区回读不符')
    selectedId = ids[0]
    pad = await scan()
  }
  return {verified:true, document:await focus(), pad, selectedId}
}

const source = 'return await (' + inEditor.toString() + ')(eda, __CLI__.args, ' + matchPad.toString() + ')'

async function invoke({session, projectPath, board, assertSession}, args, run) {
  const {uuid, name} = board
  check(board.bound === true && text(uuid) && text(name) && text(board.version), '需要已绑定工程的 PCB')
  check((typeof session === 'string' && /^[a-z0-9][a-z0-9_-]*$/i.test(session))
    || (Number.isSafeInteger(session) && session > 0), '需要明确的桌面会话 ID')
  const path = canonical(projectPath)
  const state = await inspectEditor(run)
  check(state.ok, state.issues.join('。'))
  const matches = state.sessions.filter(s => s && String(s.sessionId) === String(session))
  assertSession?.(matches.length === 1 ? matches[0] : null)
  check(matches.length === 1 && matches[0].status === 'alive' && canonical(matches[0].path) === path,
    '指定会话不存在、已关闭或工程路径不符')
  const data = await query(run, ['invoke','--session',String(session),'--timeout','30000',
    '--code',source,'--args',JSON.stringify({uuid, name, ...args})])
  check(data?.verified === true && data.document?.uuid === uuid && data.document.name === name
    && text(data.document.tabId) && text(data.document.projectId), '桌面回读缺少目标 PCB 确认')
  return data
}

export async function locatePad(options, run = command) {
  const {board, pad, select = false} = options
  check(typeof select === 'boolean', 'select 须为布尔值')
  const found = padIndex(board).get(pad?.key)
  check(found && found.key === pad.key, '焊盘不在该板中或身份重复')
  const target = expectedPad(board, found)
  matchPad(target, expectedPad(board, pad))
  target.ids = padIds(target.ownerId, target.padId)
  const {document, pad:actual, selectedId} = await invoke(options, {target, select}, run)
  matchPad(target, actual)
  check(selectedId === (select ? target.ownerId ?? target.padId : null), '缺少正确的选中回执')
  return {ok:true, document, pad:actual, selected:select, selectedId}
}

export async function verifyEditorCard(options, run = command) {
  const {board, pairs} = options
  padIndex(board)
  const expected = board.pads.map(p => {
    const item = expectedPad(board,p)
    return {...item, ids:padIds(item.ownerId,item.padId)}
  })
  check(expected.length && expected.length <= 256 && Array.isArray(pairs), '缺少自检板焊盘或接线表')
  const {document, pads, inventory, lines} = await invoke(options, {}, run)
  check(Array.isArray(pads) && pads.length === expected.length && Array.isArray(lines), '回读焊盘数量或铜线数据不符')
  check(Array.isArray(inventory) && inventory.length === expected.length, '全板焊盘数量不符')
  const byId = new Map(inventory.map(p => [p.padId,p]))
  check(byId.size === expected.length, '全板存在重复焊盘 ID')
  const pending = new Map()
  for (let i = 1; i <= expected.length; i++) {
    const ref = 'TP' + i
    const wanted = expected.filter(p => p.ref === ref), seen = pads.filter(p => p.ref === ref)
    check(wanted.length === 1 && seen.length === 1 && wanted[0].ownerId && wanted[0].pin === '1'
      && wanted[0].side === 'top', ref + ' 应为唯一顶层单脚器件')
    const pad = wanted[0]
    matchPad(pad, seen[0])
    const id = pad.ownerId + pad.padId
    const flat = byId.get(id)
    check(flat, ref + ' 在全板列表中缺少唯一的完整焊盘 ID')
    matchPad({...pad, ids:[id], ref:'@PAD', ownerId:null}, flat)
    byId.delete(id)
    pending.set(i, seen[0])
  }
  const points = Array.from(pending, ([id, {x,y}]) => ({id,x,y}))
  const confirmed = []
  for (const pair of pairs) {
    check(Array.isArray(pair) && pair.length === 2 && pair.every(Number.isInteger), '接线表格式无效')
    const [i,j] = [...pair].sort((a,b) => a-b)
    const a = pending.get(i), b = pending.get(j), net = 'PAIR_' + i + '_' + j
    check(i !== j && a?.net === net && b?.net === net, net + ' 端点或接线表不符')
    const group = lines.filter(l => l.net === net), line = group[0]
    check(group.length === 1 && line.layer === 1 && line.width === 12, net + ' 漏线、重复、非顶层或线宽不符')
    const at = (x,y,p) => [x,y].every(Number.isFinite) && Math.hypot(x*0.0254-p.x, y*0.0254-p.y) <= 0.0001
    const joins = (p,q) => at(line.startX,line.startY,p) && at(line.endX,line.endY,q)
    check(joins(a,b) || joins(b,a), net + ' 铜线端点错位')
    pending.delete(i)
    pending.delete(j)
    confirmed.push([i,j])
  }
  for (const [id, pad] of pending) check(pad.net === 'OPEN_' + id, pad.ref + ' 未保持独立网络')
  check(lines.length === confirmed.length, '存在额外直线')
  check(canRoute(points, confirmed), '回读点位与连线存在交叉、间距不足或超出自检板支持范围')
  return {ok:true, document, padCount:pads.length, inventoryCount:inventory.length,
    lineCount:lines.length, pairs:confirmed, pads, lines}
}
