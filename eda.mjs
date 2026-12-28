// Pre-contest MIT reader by kongdexi-max. Kept for input compatibility.
// https://github.com/kongdexi-max/fixture-proof/blob/edfde3578fa7f5a876da23d0a194e956d3a1a6a9/lib/eda.mjs
// Read-only EasyEDA Pro folder project adapter. No file or network access.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const label = v => typeof v === 'string' && v.trim() !== '' && !/[\x00-\x1f]/.test(v);
const versionOf = v => label(v) || Number.isSafeInteger(v) ? String(v) : '';
const fail = message => { throw new Error(message); };

function parse(text, location) {
  try { return JSON.parse(text); }
  catch { fail(location + ' 的 JSON 无效'); }
}

function input(text, name) {
  if (typeof text !== 'string' || !text.trim()) fail(name + ' 内容为空');
  if (text.includes('\uFFFD')) fail(name + ' 含无法解码的字符，请使用 UTF-8 原文');
  return text.replace(/^\uFEFF/, '');
}

// Derive file names from profile.pcbs, not the legacy pcb_count or boards array.
export function listBoards(projectText) {
  const project = parse(input(projectText, '工程'), '工程');
  const pcbs = project?.profile?.pcbs;
  if (!object(pcbs) || !Object.keys(pcbs).length) fail('工程没有可核对的 profile.pcbs');
  const files = new Set();
  return Object.entries(pcbs).map(([uuid, item]) => {
    const name = item?.title;
    if (!label(uuid) || item?.uuid !== uuid || !label(name) || /[\\/]/.test(name))
      fail('工程 PCB 清单的 UUID 或标题无效');
    const file = name + '.epcb2';
    const normalized = file.normalize().toLowerCase();
    if (files.has(normalized)) fail('工程中有重名 PCB 文件');
    files.add(normalized);
    return { name, file, uuid, version: versionOf(item.version), board: item.board ?? '' };
  });
}

function identify(doc, meta, projectText, pcbName, warnings) {
  const { uuid } = doc.head;
  const version = versionOf(doc.head.version);
  const name = meta?.title;
  if (!label(uuid) || !label(name)) fail('PCB 缺少文档 UUID 或 META 标题');
  const file = pcbName?.split(/[\\/]/).pop();
  if (pcbName != null && file !== name + '.epcb2') fail('PCB 文件名与文档标题不符');
  let bound = false;
  if (projectText != null) {
    const item = listBoards(projectText).find(entry => entry.uuid === uuid);
    if (!item) fail('PCB 文档 UUID 不属于所选工程');
    if (item.name !== name) fail('PCB 标题与工程不符');
    if (item.board !== (meta.board ?? '')) fail('PCB 所属板组与工程不符');
    if (item.version && version && item.version !== version) fail('PCB 版本与工程不符');
    bound = Boolean(item.version && version && file);
  }
  if (!bound) warnings.push('工程未绑定。需要工程清单、PCB 文件名和双方版本才能核对。');
  return { name, uuid, version, bound };
}

// Header IDs can contain escaped JSON and even "||". Locate the first
// separator outside a JSON string; never split the payload on delimiters.
function decode(raw, line) {
  let quoted = false, i = 0;
  for (; i < raw.length; i++) {
    if (quoted && raw[i] === '\\') { i++; continue; }
    if (raw[i] === '"') quoted = !quoted;
    if (!quoted && raw.startsWith('||', i)) break;
  }
  const at = '第 ' + line + ' 行';
  if (i >= raw.length) fail(at + ' 缺少记录分隔符');
  const header = parse(raw.slice(0, i), at);
  const body = raw.slice(i + 2).replace(/\|$/, '').trim();
  const data = !body || body === '""' ? null : parse(body, at);
  if (!label(header?.type) || !Number.isSafeInteger(header.ticket) || header.ticket < 0)
    fail(at + ' 的记录类型或 ticket 无效');
  if (header.pend || header.revoke || header.type === 'DELETE_DOC')
    fail(at + ' 包含暂挂、撤销或文档删除记录，请先导出整理后的单板文件');
  return { ...header, data, line };
}

const relevant = {
  PCB: new Set(['NET', 'META', 'COMPONENT', 'ATTR', 'PAD_NET', 'PAD', 'LINE', 'ARC']),
  FOOTPRINT: new Set(['CANVAS', 'PAD']),
  DEVICE: new Set(['META'])
};

function documents(text, includeOutline = false) {
  const docs = { PCB: new Map(), FOOTPRINT: new Map(), DEVICE: new Map() };
  let doc, types;
  for (const [index, source] of text.split(/\r\n?|\n/).entries()) {
    const raw = source.trim();
    if (!raw) continue;
    const row = decode(raw, index + 1);
    const { type, id, ticket, data, line } = row;
    if (type === 'DOCHEAD') {
      const kind = data?.docType;
      if (!label(kind)) fail('第 ' + line + ' 行缺少文档类型');
      types = Object.hasOwn(relevant, kind) ? relevant[kind] : null;
      if (kind === 'PCB' && includeOutline) types = new Set([...types, 'BOARD', 'POLY', 'VIA']);
      doc = { head: data, records: new Map() };
      if (!types) continue;
      if (kind === 'PCB' && docs.PCB.size) fail('文件包含多个 PCB 文档，请单独选择一张板');
      if (!label(data.uuid) || docs[kind].has(data.uuid)) fail('第 ' + line + ' 行的文档 UUID 缺失或重复');
      docs[kind].set(data.uuid, doc);
      continue;
    }
    if (!doc) fail('文件应从 DOCHEAD 文档头开始');
    if (!types?.has(type)) continue;
    if (!label(id) || (data !== null && !object(data))) fail('第 ' + line + ' 行的记录 ID 或数据无效');
    if (!doc.records.has(type)) doc.records.set(type, new Map());
    const group = doc.records.get(type);
    const previous = group.get(id);
    if (!previous || ticket > previous.ticket) group.set(id, row);
    else if (ticket === previous.ticket && JSON.stringify(data) !== JSON.stringify(previous.data))
      fail('第 ' + line + ' 行与相同 ticket 的记录冲突');
  }
  if (!docs.PCB.size) fail('未找到 PCB 文档');
  for (const bucket of Object.values(docs)) {
    for (const current of bucket.values()) {
      for (const group of current.records.values())
        for (const [id, row] of group) if (!row.data) group.delete(id);
    }
  }
  return { pcb: docs.PCB.values().next().value, footprints: docs.FOOTPRINT, devices: docs.DEVICE };
}

const records = (doc, type) => doc?.records.get(type) ?? new Map();
function singleton(doc, type) {
  const group = records(doc, type);
  if (group.size > 1) fail(type + ' 记录不唯一');
  return group.values().next().value?.data;
}

function placements({ pcb, footprints, devices }) {
  const attributes = new Map(), placed = new Map(), refs = new Set();
  for (const { data: { parentId, key, value } } of records(pcb, 'ATTR').values()) {
    if (!['Designator', 'Footprint', 'Device'].includes(key) || !parentId) continue;
    if (!attributes.has(parentId)) attributes.set(parentId, {});
    const props = attributes.get(parentId);
    if (Object.hasOwn(props, key) && props[key] !== value) fail('同一元件存在冲突的 ' + key);
    props[key] = value;
  }
  for (const { id, data, line } of records(pcb, 'COMPONENT').values()) {
    const props = attributes.get(id) ?? {};
    const ref = props.Designator;
    if (!label(ref) || ref === '@PAD' || refs.has(ref)) fail('第 ' + line + ' 行元件缺失位号或位号重复');
    refs.add(ref);
    const fp = props.Footprint || singleton(devices.get(props.Device), 'META')?.attributes?.Footprint;
    const footprint = footprints.get(fp);
    if (!footprint) fail(ref + ' 缺少对应的封装文档');
    if (data.pinSwap) fail(ref + ' 启用了引脚交换，无法确认物理引脚');
    placed.set(id, { ref, data, origin: singleton(footprint, 'CANVAS'),
      pads: records(footprint, 'PAD'), seen: new Set() });
  }
  return placed;
}

// Board coordinates are absolute mil. Only the footprint-local anchor is
// subtracted. Flip local Y for back placement before rotating CCW.
function geometry(pad, component) {
  const c = component?.data;
  const o = component?.origin;
  const flip = c?.layerId === 2;
  const side = pad.layerId === 12 ? 'both'
    : [1, 2].includes(pad.layerId) ? ((pad.layerId === 1) !== flip ? 'top' : 'bottom') : 'unknown';
  const unknown = { x: null, y: null, side: 'unknown' };
  let x = pad.centerX, y = pad.centerY;
  if (side === 'unknown' || ![x, y].every(Number.isFinite)) return unknown;
  if (component) {
    if (![1, 2].includes(c.layerId) || c.footprintPrimitives === false ||
        ![c.x, c.y, c.angle, o?.originX, o?.originY].every(Number.isFinite)) return unknown;
    const dx = x - o.originX, dy = (y - o.originY) * (flip ? -1 : 1);
    const radians = c.angle * Math.PI / 180;
    const cos = Math.cos(radians), sin = Math.sin(radians);
    x = c.x + cos * dx - sin * dy;
    y = c.y + sin * dx + cos * dy;
  }
  if (![x, y].every(Number.isFinite)) return unknown;
  return { x: x * 0.0254, y: y * 0.0254, side };
}

// For the dimension sheet, reuse the very same placement and unit transform.
export function boardGeometry(pcbText) {
  const docs = documents(input(pcbText, 'PCB'), true);
  return {placed: placements(docs), standalone: records(docs.pcb, 'PAD'), geometry,
    lines: records(docs.pcb, 'LINE'), arcs: records(docs.pcb, 'ARC'), vias: records(docs.pcb, 'VIA'),
    outline: records(docs.pcb, 'POLY'), board: records(docs.pcb, 'BOARD')};
}

export function readBoard(pcbText, { projectText, pcbName } = {}) {
  const docs = documents(input(pcbText, 'PCB'));
  const { pcb } = docs;
  const pads = [], warnings = [];
  const nets=new Set();
  for (const {id,line} of records(pcb, 'NET').values()) {
    const tuple=parse(id,'第 '+line+' 行 NET 编号');
    if (!Array.isArray(tuple) || tuple.length!==2 || tuple[0]!=='NET' ||
        typeof tuple[1]!=='string' || (tuple[1] && !label(tuple[1]))) fail('第 '+line+' 行 NET 编号格式错误');
    nets.add(tuple[1]);
  }
  if (!nets.size) warnings.push('缺少 NET 清单，只能按焊盘网名比较，无法交叉核实。');
  const info = identify(pcb, singleton(pcb, 'META'), projectText, pcbName, warnings);
  const placed = placements(docs);
  const pins = new Map();
  for (const { id, data, line } of records(pcb, 'PAD_NET').values()) {
    const tuple = parse(id, '第 ' + line + ' 行 PAD_NET 编号');
    if (!Array.isArray(tuple) || tuple.length !== 4 || tuple[0] !== 'PAD_NET' || !tuple.every(label))
      fail('第 ' + line + ' 行 PAD_NET 编号格式错误');
    const [, owner, pin, padId] = tuple;
    const component = placed.get(owner);
    const pad = component?.pads.get(padId)?.data;
    if (!pad || pad.num !== pin) fail('第 ' + line + ' 行找不到对应元件、封装焊盘或脚号不符');
    if (component.seen.has(padId)) fail('第 ' + line + ' 行重复映射同一物理焊盘');
    component.seen.add(padId);
    const net = data.padNet, ref = component.ref;
    if (typeof net !== 'string') fail('第 ' + line + ' 行缺少 padNet');
    const key = JSON.stringify([ref, pin]);
    if (pins.has(key) && pins.get(key) !== net) fail(ref + '.' + pin + ' 同脚号网络冲突');
    pins.set(key, net);
    pads.push({ ref, pin, net, line, kind: 'component', key: JSON.stringify([info.uuid, owner, padId]),
      placement: {xMil:component.data.x, yMil:component.data.y, angle:component.data.angle, layer:component.data.layerId},
      ...geometry(pad, component) });
  }
  for (const component of placed.values()) {
    for (const { id, data } of component.pads.values())
      if (label(data.num) && !component.seen.has(id)) fail(component.ref + '.' + data.num + ' 缺少 PAD_NET 记录');
  }
  if (pads.length > pins.size) warnings.push('同一位号和脚号对应多个物理焊盘，请按原始行号区分。');
  let skipped = 0;
  for (const { id, data, line } of records(pcb, 'PAD').values()) {
    if (!label(data.num) || !label(data.netName)) { skipped++; continue; }
    pads.push({ ref: '@PAD', pin: data.num, net: data.netName, line, kind: 'standalone',
      key: JSON.stringify([info.uuid, null, id]), ...geometry(data) });
  }
  for (const {line,net} of pads) {
    if (net && !label(net)) fail('第 '+line+' 行网名无效');
    if (net && nets.size && !nets.has(net)) fail('第 '+line+' 行焊盘引用了 NET 清单中未声明的网络');
  }
  if (!pads.length) fail('PCB 中没有可读取的焊盘网络记录');
  if (skipped) warnings.push('已忽略 ' + skipped + ' 个缺少编号或网络的独立焊盘。');
  if (pads.some(p => !p.net)) warnings.push('存在未分配网络的焊盘，空网络不能用于判断导通。');
  if (pads.some(p => p.x === null)) warnings.push('部分焊盘几何信息不足，未提供位置及板面。');
  const routed = ['LINE', 'ARC'].some(type =>
    [...records(pcb, type).values()].some(({ data }) => label(data.netName)));
  if (!routed) warnings.push('未检测到带网络的走线或圆弧。设计网络不证明实物导通。');
  pads.sort((a, b) => a.line - b.line);
  return { ...info, pads, warnings };
}
