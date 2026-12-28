// SPDX-License-Identifier: MIT
// A selection can identify positions in the supplied PCB, never prove continuity.
const sides = new Map([[1, 'top'], [2, 'bottom'], [12, 'both']])
const label = s => typeof s === 'string' && s.trim() !== '' && !/[\x00-\x1f\uFFFD]/.test(s)
function requireThat(ok, message) {
  if (!ok) throw new Error(message)
}

// TLocalElementId (PAD_NET) and TCompositeElementId from the 4.1.140 format.
// Never infer identity from a suffix, number of digits or nearby coordinates.
export function padIds(owner, local) {
  return owner === null ? [local] : [local, owner + local]
}

export function padIndex(board) {
  const index = new Map()
  for (const pad of board.pads) {
    let parts
    try { parts = JSON.parse(pad.key) } catch {}
    requireThat(Array.isArray(parts) && parts.length === 3 && parts[0] === board.uuid &&
      (parts[1] === null || label(parts[1])) && label(parts[2]), '原板物理焊盘身份无效')
    const [uuid, owner, local] = parts
    for (const id of padIds(owner, local)) {
      const key = JSON.stringify([uuid, owner, id])
      requireThat(!index.has(key), '原板物理焊盘身份重复，无法定位')
      index.set(key, pad)
    }
  }
  return index
}

// The Windows 4.1.140 client reports pin centres on a 0.1 mil grid.
// Only accept that specific pair of rounded values, never a box of extra
// tolerance. Component transforms and copper endpoints retain full precision.
// Also serialized into the official CLI call, so keep this function standalone.
export function positionIssue(expected, actual, kind='live') {
  const a=expected.placement,b=actual.placement
  if (a && (kind!=='import' || b!==undefined)) {
    if (!b || a.layer!==b.layer || ![a.xMil,a.yMil,a.angle,b.xMil,b.yMil,b.angle].every(Number.isFinite) ||
        Math.abs(a.xMil-b.xMil)>1e-6 || Math.abs(a.yMil-b.yMil)>1e-6 ||
        Math.abs((a.angle-b.angle)-360*Math.round((a.angle-b.angle)/360))>1e-6)
      return '器件锚点、旋转角或放置面与原板不符'
  }
  if (![expected.x,expected.y,actual.x,actual.y].every(Number.isFinite)) return '坐标未知'
  const dx=Math.abs(expected.x-actual.x),dy=Math.abs(expected.y-actual.y)
  // Older selection exports do not include component transforms.
  if (kind==='import' && !b && expected.ref!=='@PAD' && Math.hypot(dx,dy)<=0.001) return ''
  if (Math.max(dx,dy)<=0.0001) return ''
  const grid=0.00254
  if (kind!=='file' && ((a && b) || expected.ref==='@PAD') &&
      ['x','y'].every(k=>{
        // Test the returned grid point, not Math.round after converting
        // mil to mm. At a half-step, binary conversion may change the tie.
        const snapped=Math.round(actual[k]/grid)*grid
        return Math.abs(actual[k]-snapped)<1e-9 && Math.abs(expected[k]-snapped)<=grid/2+1e-11
      })) return ''
  const axis=dx>dy?'x':'y'
  return axis+' 错位，应为 '+expected[axis]+' mm，读到 '+actual[axis]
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

  const index = padIndex(board)
  const refs = new Set(), seen = new Set()
  const selected = data.pads.map((row, i) => {
    const prefix = '选择清单第 ' + (i + 1) + ' 个焊盘'
    const single=row?.ref==='@PAD'
    requireThat(row && [row.ref, row.pad, row.padId].every(label) &&
      (single ? row.componentId===null && row.placement===undefined && label(row.net) : label(row.componentId)) &&
      (row.net === null || row.net === '' || label(row.net)) && sides.has(row.layer) &&
      [row.x, row.y].every(Number.isFinite), prefix + '的字段不完整或格式错误')
    const key = JSON.stringify([board.uuid, row.componentId, row.padId])
    const pad = index.get(key)
    requireThat(pad && pad.ref === row.ref && pad.pin === row.pad,
      prefix + '的图元 ID、位号或脚号与原板不符')
    requireThat(!seen.has(pad.key), prefix + '重复指向同一物理焊盘')
    requireThat(pad.net === (row.net ?? ''), prefix + '的网络与原板不符')
    requireThat(sides.get(row.layer) === pad.side, prefix + '的板面与原板不符')
    const issue=positionIssue(pad,{x:row.x*.0254,y:row.y*.0254,placement:row.placement},'import')
    requireThat(!issue,prefix+'的'+issue)
    if (!single) refs.add(pad.ref)
    seen.add(pad.key)
    return pad
  })
  requireThat(board.pads.every(p => !refs.has(p.ref) || seen.has(p.key)), '所选器件的焊盘不全，请重新导出整个器件')
  return selected
}
