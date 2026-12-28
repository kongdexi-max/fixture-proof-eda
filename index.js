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
    if (!selection.length || selection.some(p => p.getState_PrimitiveType() !== 'Component'))
      throw new Error('请只选中完整器件。框选时可用选择过滤器排除走线、文字和独立焊盘。')

    const pads = [], refs = new Set(), owners = new Set()
    for (const primitive of selection) {
      const component = /** @type {IPCB_PrimitiveComponent} */ (primitive)
      const ref = label(component.getState_Designator())
      const componentId = label(component.getState_PrimitiveId())
      if (refs.has(ref) || owners.has(componentId)) throw new Error('器件位号或图元 ID 重复。')
      refs.add(ref)
      owners.add(componentId)
      const pins = await component.getAllPins()
      if (!pins.length) throw new Error('选中器件缺少焊盘。')
      const ids = new Set()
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
        pads.push({ ref, pad, x, y, net, layer, componentId, padId })
      }
    }
    const after = await eda.pcb_SelectControl.getAllSelectedPrimitives()
    const current = await eda.dmt_Pcb.getCurrentPcbInfo()
    if (current?.uuid !== pcbUuid || current.parentProjectUuid !== info.parentProjectUuid ||
        after.length !== owners.size || after.some(p => p.getState_PrimitiveType() !== 'Component' ||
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
