// SPDX-License-Identifier: MIT
// Same global entry convention as the official SDK browser bundle.
var edaEsbuildExportName = (() => {
  let busy = false

  /** @param {unknown} value */
  function label(value) {
    if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\uFFFD]/.test(value))
      throw new Error('位号、焊盘号、图元 ID 或网络信息无效。')
    return value
  }

  async function capture() {
    const info = await eda.dmt_Pcb.getCurrentPcbInfo()
    if (!info) throw new Error('请先打开 PCB 文档。')
    const pcbUuid = label(info.uuid)
    const selection = await eda.pcb_SelectControl.getAllSelectedPrimitives()
    if (!selection.length || selection.some(p => !['Component','Pad'].includes(p.getState_PrimitiveType())))
      throw new Error('请选完整器件或已编号的独立测试焊盘。框选时排除走线和文字。')

    const pads = [], refs = new Set(), owners = new Map()
    for (const primitive of selection) {
      const id = label(primitive.getState_PrimitiveId())
      const type = primitive.getState_PrimitiveType()
      if (owners.has(id)) throw new Error('图元 ID 重复。')
      owners.set(id,type)
      if (type === 'Pad') {
        const p = /** @type {IPCB_PrimitivePad} */ (primitive)
        if (p.getState_ParentComponentPrimitiveId?.()) throw new Error('请选中完整器件。')
        const pad = label(p.getState_PadNumber()), net = label(p.getState_Net())
        const x = p.getState_X(), y = p.getState_Y(), layer = p.getState_Layer()
        if (![x,y].every(Number.isFinite) || ![1,2,12].includes(layer))
          throw new Error('独立焊盘坐标或层号无效。')
        pads.push({ref:'@PAD',pad,x,y,net,layer,componentId:null,padId:id})
        continue
      }
      const component = /** @type {IPCB_PrimitiveComponent} */ (primitive)
      const ref = label(component.getState_Designator())
      const componentId = id
      if (ref==='@PAD' || refs.has(ref)) throw new Error('器件位号无效或重复。')
      refs.add(ref)
      const pins = await component.getAllPins()
      if (!pins.length) throw new Error('选中器件缺少焊盘。')
      const ids = new Set()
      const placement=typeof component.getState_Rotation==='function'
          ? {xMil:component.getState_X(),yMil:component.getState_Y(),
          angle:component.getState_Rotation(),layer:component.getState_Layer()} : undefined
      for (const pin of pins) {
        const padId = label(pin.getState_PrimitiveId())
        if (ids.has(padId) || pin.getState_ParentComponentPrimitiveId() !== componentId)
          throw new Error('焊盘重复或父器件不一致。')
        ids.add(padId)
        const pad = label(pin.getState_PadNumber())
        const x = pin.getState_X(), y = pin.getState_Y(), layer = pin.getState_Layer()
        if (![x, y].every(Number.isFinite) || ![1, 2, 12].includes(layer))
          throw new Error('焊盘坐标或层号无效。')
        const net = pin.getState_Net() ?? null
        if (net !== null && net !== '') label(net)
        pads.push({ ref, pad, x, y, net, layer, componentId, padId, placement })
      }
    }
    const after = await eda.pcb_SelectControl.getAllSelectedPrimitives()
    const current = await eda.dmt_Pcb.getCurrentPcbInfo()
    if (current?.uuid !== pcbUuid || current.parentProjectUuid !== info.parentProjectUuid ||
        after.length !== owners.size || after.some(p => owners.get(p.getState_PrimitiveId()) !== p.getState_PrimitiveType() ||
          !owners.delete(p.getState_PrimitiveId())))
      throw new Error('读取时切换了工程、PCB 或选区。请保持不动，重新导出。')
    return { schema: 'pcb-selection/v1', pcbUuid, unit: 'mil', pads }
  }

  async function exportSelection() {
    if (busy) return
    busy = true
    try {
      const data = await capture()
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      await eda.sys_FileSystem.saveFile(blob, 'pcb-selection.json')
    } catch (err) {
      const reason = err instanceof Error ? err.message : '请检查扩展接口版本和文件保存权限。'
      eda.sys_Message.showToastMessage('导出中止。' + reason)
    } finally {
      busy = false
    }
  }

  return { activate() {}, exportSelection, capture }
})()
