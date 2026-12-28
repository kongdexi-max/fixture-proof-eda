// Pre-contest MIT reader by kongdexi-max. Kept for input compatibility.
// https://github.com/kongdexi-max/fixture-proof/blob/edfde3578fa7f5a876da23d0a194e956d3a1a6a9/test/eda.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listBoards, readBoard } from './eda.mjs';

// Original, deliberately minimal format fragments. They test the reader,
// not the completeness of a production project.
const row = (type, id, data, ticket = 1) =>
  JSON.stringify({ type, id, ticket }) + '||' + (data === undefined ? '' : JSON.stringify(data)) + '|';
const head = (docType, uuid) => row('DOCHEAD', undefined, { docType, uuid, version: '7' });
const attr = (key, value) => row('ATTR', key, { parentId: 'part', key, value });
const pin = (padId = 'p', num = '1') => JSON.stringify(['PAD_NET', 'part', num, padId]);
const connect = (net, ticket, id = pin()) => row('PAD_NET', id, { padNet: net }, ticket);
const title = 'Test-A';
const item = { uuid: 'doc', title, version: '7', board: 'group' };
const manifest = (override = {}) => JSON.stringify({
  pcb_count: 0, profile: { pcbs: { doc: { ...item, ...override } } }
});
const options = { pcbName: 'Test-A.epcb2', projectText: manifest() };
const footprint = [
  head('FOOTPRINT', 'fp'),
  row('CANVAS', 'CANVAS', { originX: 20, originY: 10, unit: 'mm' }),
  row('PAD', 'p', { num: '1', centerX: 30, centerY: 30, layerId: 1 })
];
const pcb = [
  head('PCB', 'doc'),
  row('META', 'META', { title, board: 'group' }),
  row('CANVAS', 'CANVAS', { originX: 1000, originY: -2000, unit: 'mm' }),
  connect('A||B', 2),
  attr('Designator', 'J1'),
  attr('Footprint', 'fp'),
  row('COMPONENT', 'part', { x: 100, y: -100, angle: 90, layerId: 1 })
];
const text = (lines = [...footprint, ...pcb]) => '\uFEFF' + lines.join('\r\n').replace(/\|$/, '');
const read = lines => readBoard(text(lines), options);

test('profile.pcbs enumerates files even when legacy pcb_count is zero', () => {
  assert.deepEqual(listBoards(manifest()), [
    { uuid: 'doc', name: title, file: 'Test-A.epcb2', version: '7', board: 'group' }
  ]);
  assert.throws(() => listBoards('{}'), /profile.pcbs/);
  assert.throws(() => listBoards(manifest({ uuid: 'other' })), /UUID/);
  assert.throws(() => listBoards(manifest({ title: '../A' })), /标题/);
  assert.throws(() => listBoards(JSON.stringify({ profile: { pcbs: {
    doc: item, other: { ...item, uuid: 'other', title: 'test-a' }
  } } })), /重名/);
});

test('wrong name, document, board group, version and mixed documents are refused', () => {
  const attempt = change => readBoard(text(), { ...options, ...change });
  assert.throws(() => attempt({ pcbName: 'Other.epcb2' }), /文件名/);
  assert.throws(() => attempt({ projectText: manifest({ title: 'Other' }) }), /标题/);
  assert.throws(() => attempt({ projectText: manifest().replaceAll('doc', 'old') }), /UUID/);
  assert.throws(() => attempt({ projectText: manifest({ version: '6' }) }), /版本/);
  assert.throws(() => attempt({ projectText: manifest({ board: 'else' }) }), /板组/);
  assert.throws(() => read([...footprint, ...pcb, head('PCB', 'doc')]), /多个 PCB/);
  assert.throws(() => read(footprint), /未找到 PCB/);
});

test('incomplete evidence never sets bound', () => {
  for (const opts of [undefined, { projectText: manifest() }, { pcbName: options.pcbName },
    { ...options, projectText: manifest({ version: undefined }) }]) {
    const result = readBoard(text(), opts);
    assert.equal(result.bound, false);
    assert.ok(result.warnings.some(w => w.includes('未绑定')));
  }
});

test('local origin, CCW angle, absolute mil, BOM, CRLF, PAD_NET before COMPONENT', () => {
  const { bound, pads, warnings } = read();
  assert.equal(bound, true);
  assert.equal(pads.length, 1);
  const p = pads[0];
  assert.deepEqual([p.ref, p.pin, p.net, p.line, p.side], ['J1', '1', 'A||B', 7, 'top']);
  assert.ok(Math.abs(p.x - 80 * .0254) < 1e-10);
  assert.ok(Math.abs(p.y + 90 * .0254) < 1e-10);
  assert.ok(warnings.some(w => w.includes('未检测到')));
});

test('back placement mirrors local Y before rotation and resolves DEVICE footprint', () => {
  const { pads } = read([
    head('DEVICE', 'device'), row('META', 'META', { attributes: { Footprint: 'fp' } }),
    ...footprint, ...pcb.slice(0, -2), attr('Device', 'device'),
    row('COMPONENT', 'part', { x: 100, y: -100, angle: 90, layerId: 2 })
  ]);
  assert.equal(pads[0].side, 'bottom');
  assert.ok(Math.abs(pads[0].x - 120 * .0254) < 1e-10);
  assert.ok(Math.abs(pads[0].y + 90 * .0254) < 1e-10);
});

test('larger ticket wins despite row order, deleted pads cannot be revived by old rows', () => {
  const rows = [...footprint, ...pcb, connect('selected', 4), connect('stale', 3)];
  assert.equal(read(rows).pads[0].net, 'selected');
  assert.equal(read(rows).pads[0].line, 11);
  assert.throws(() => read([...rows, connect('conflict', 4)]), /ticket/);
  assert.throws(() => read([...rows, row('PAD_NET', pin(), undefined, 5), connect('old', 2)]), /缺少 PAD_NET/);
  assert.throws(() => read([...rows, row('DELETE_DOC', undefined, { isDelete: true })]), /文档删除/);
});

test('two physical pads with the same pin keep separate keys, unexpected net conflicts fail', () => {
  const second = row('PAD', 'p||2', { num: '1', centerX: 0, centerY: 0, layerId: 12 });
  const rows = [...footprint, second, ...pcb, connect('A||B', 1, pin('p||2'))];
  const { pads, warnings } = read(rows);
  assert.deepEqual(pads.map(p => p.side), ['top', 'both']);
  assert.notEqual(pads[0].key, pads[1].key);
  assert.ok(warnings.some(w => w.includes('多个物理焊盘')));
  assert.throws(() => read([...rows, connect('other', 2, pin('p||2'))]), /网络冲突/);
});

test('standalone PAD requires both number and network; unassigned component pins remain visible', () => {
  const { pads } = read([...footprint, ...pcb, connect('', 3),
    row('PAD', 'hole', { num: '', netName: '' }),
    row('PAD', 'point', { num: 'sense', netName: 'B', centerX: 50, centerY: 0, layerId: 2 })]);
  assert.equal(pads.length, 2);
  assert.equal(pads[0].net, '');
  assert.deepEqual([pads[1].ref, pads[1].pin, pads[1].x, pads[1].side], ['@PAD', 'sense', 1.27, 'bottom']);
});

test('insufficient geometry cannot silently become a coordinate at the origin', () => {
  const result = read([footprint[0], footprint[2], ...pcb]);
  assert.deepEqual([result.pads[0].x, result.pads[0].y, result.pads[0].side], [null, null, 'unknown']);
  assert.ok(result.warnings.some(w => w.includes('几何')));
});

test('incomplete or corrupt records fail without silently dropping mapped pins', () => {
  assert.throws(() => read(pcb), /封装/);
  assert.throws(() => read([...footprint, ...pcb.slice(0, -1)]), /元件/);
  assert.throws(() => read([...footprint, ...pcb, connect('A', 3, pin('p', '2'))]), /脚号/);
  assert.throws(() => read([...footprint, ...pcb, row('PAD_NET', pin(), {}, 3)]), /padNet/);
  assert.throws(() => read([...footprint, ...pcb, '{']), /第 11 行/);
  assert.throws(() => read([...footprint, ...pcb, row('ATTR', 'extra', {
    parentId: 'part', key: 'Designator', value: 'J2'
  })]), /冲突/);
});
