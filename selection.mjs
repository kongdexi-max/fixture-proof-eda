// SPDX-License-Identifier: MIT
// A selection can identify positions in the supplied PCB, never prove continuity.
const sides = new Map([[1, 'top'], [2, 'bottom'], [12, 'both']])
const label = s => typeof s === 'string' && s.trim() !== '' && !/[\x00-\x1f\uFFFD]/.test(s)
function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

export function checkSelection(board, jsonText) {
  requireThat(board?.bound === true && label(board.uuid) && Array.isArray(board.pads), '请先绑定工程及 PCB 文件')
  requireThat(typeof jsonText === 'string' && !jsonText.includes('\uFFFD'), '选择清单需要 UTF-8 文本')
  let data
  try { data = JSON.parse(jsonText.replace(/^\uFEFF/, '')) }
  catch { throw new Error('选择清单 JSON 无效') }
  requireThat(data?.schema === 'pcb-selection/v1' && data.unit === 'mil', '选择清单版本或坐标单位不符')
  requireThat(data.pcbUuid === board.uuid, '选择清单与当前 PCB 的 UUID 不符')
  requireThat(Array.isArray(data.pads) && data.pads.length > 0 && data.pads.length <= board.pads.length,
    '选择清单为空或焊盘数超出原板')

  const index = new Map()
  for (const pad of board.pads) {
    requireThat(!index.has(pad.key), '原板物理焊盘身份重复，无法定位')
    index.set(pad.key, pad)
  }
  const refs = new Set(), seen = new Set()
  const selected = data.pads.map((row, i) => {
    const prefix = '选择清单第 ' + (i + 1) + ' 个焊盘'
    requireThat(row && [row.ref, row.pad, row.componentId, row.padId].every(label) &&
      (row.net === null || row.net === '' || label(row.net)) && sides.has(row.layer) &&
      [row.x, row.y].every(Number.isFinite), prefix + '的字段不完整或格式错误')
    const key = JSON.stringify([board.uuid, row.componentId, row.padId])
    const pad = index.get(key)
    requireThat(pad && pad.ref !== '@PAD' && pad.ref === row.ref && pad.pin === row.pad,
      prefix + '的图元 ID、位号或脚号与原板不符')
    requireThat(!seen.has(key), prefix + '重复指向同一物理焊盘')
    requireThat(pad.net === (row.net ?? ''), prefix + '的网络与原板不符')
    requireThat(sides.get(row.layer) === pad.side, prefix + '的板面与原板不符')
    // One micrometre absorbs numerical round-off, not an offset or mirror transform.
    requireThat([pad.x, pad.y].every(Number.isFinite) &&
      Math.hypot(pad.x - row.x * 0.0254, pad.y - row.y * 0.0254) <= 0.001,
      prefix + '的坐标未知或与原板不符')
    refs.add(pad.ref)
    seen.add(key)
    return pad
  })
  requireThat(board.pads.every(p => !refs.has(p.ref) || seen.has(p.key)), '所选器件的焊盘不全，请重新导出整个器件')
  return selected
}
