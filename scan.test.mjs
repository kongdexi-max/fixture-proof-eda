import test from 'node:test'
import assert from 'node:assert/strict'
import {diagnoseCards} from './planner.mjs'
import {makeScan, readScan, parseCSV, writeCSV, validChannel} from './scan.mjs'

const points = Array.from({length:4}, (_,i) => ({
  id:i+1, channel:'CH0' + (i+1), x:5*(i%2), y:i<2 ? 0 : -5
}))
const plan = {id:'a'.repeat(64), points, fixed:[1,2], rounds:[[[3,4]], [[1,3]]]}
const readings = [{fullScan:true, pairs:[[3,4]]}, {fullScan:true, pairs:[[1,4]]}]
const simulation = () => makeScan(plan, {simulated:[[[4,3]], [[4,1]]]})

function rejected(text, status, current = plan) {
  const result = readScan(current, text)
  assert.equal(result.status, status, result.issues.join(' '))
  assert.deepEqual(result.readings, [])
  assert.ok(result.issues.length)
}

test('CSV 保留引号、逗号、换行、空格和空列，拒绝破损的引号及编码', () => {
  const rows = [['针号','带,"引号"','第一行\r\n第二行',''], ['1',' 空格 ','','']]
  const encoded = writeCSV(rows)
  assert.ok(encoded.startsWith('\uFEFF针号,"带,""引号""",'))
  assert.ok(encoded.endsWith('1, 空格 ,,\r\n'))
  assert.deepEqual(parseCSV(encoded), rows)
  assert.deepEqual(parseCSV('a,\rb,\n\r\nc,'), [['a',''],['b',''],[''],['c','']])
  for (const bad of ['a"b,c', '"a"b,c', '"a" ,c', '"a,b', '"""', '\uFFFD', '\0', '\ud800'])
    assert.throws(() => parseCSV(bad))
})

test('导出拦截公式与隐藏前缀，保留负坐标和常见负电源名', () => {
  const safe = ['-3V3','-5V','-3.3V_A','-VCC','-VREF','-0.5','-.25','-1e-3']
  assert.deepEqual(parseCSV(writeCSV([[...safe, -12.75]])), [[...safe, '-12.75']])
  for (const field of ['=1+1','+1+1','@SUM(A1)','-A1','-1+2','-VCC+1','-SUM(A1)',
    '  =1','\t=1','\n+1','\r-1','\uFEFF=1','\u200B@A1','＝1', Infinity, NaN])
    assert.throws(() => writeCSV([['其他',field]]))
})

test('通道名只允许约定字符和无前导零的正整数文本', () => {
  for (const value of ['CH01','_A','测试.1','通道-2','1','999999','a'.repeat(32)])
    assert.ok(validChannel(value))
  for (const value of ['','0','01','-1','1000000','A B','a,b','1A','+A','a'.repeat(33),1,null])
    assert.equal(validChannel(value), false)
  const duplicate = [{...points[0],channel:'ch02'}, ...points.slice(1)]
  assert.throws(() => makeScan({...plan,points:duplicate}))
})

test('空表不泄露预期连接，换用相同规模的另一组线对不会改变空表', () => {
  const text = makeScan(plan)
  assert.equal(makeScan({...plan,rounds:[[[1,2]],[[2,4]]]}), text)
  const rows = parseCSV(text)
  assert.equal(rows.length, 13)
  assert.deepEqual(rows[0], ['方案ID','轮次','针A','通道A','针B','通道B','AB','BA','来源'])
  assert.deepEqual(rows[1], ['sha256:' + plan.id,'1','1','CH01','2','CH02','','','人工填写（未核实）'])
  for (const row of rows.slice(1)) assert.deepEqual(row.slice(6), ['', '', '人工填写（未核实）'])
  rejected(text, 'incomplete')
  const zero = {...plan,rounds:[]}
  rejected(makeScan(zero), 'incomplete', zero)
})

test('独立填写四针表，第一轮保留歧义，第二轮定位 3、4 互换', () => {
  const lines = ['方案ID,轮次,针A,通道A,针B,通道B,AB,BA,来源']
  const keys = ['1,CH01,2,CH02','1,CH01,3,CH03','1,CH01,4,CH04',
    '2,CH02,3,CH03','2,CH02,4,CH04','3,CH03,4,CH04']
  for (const [i, values] of ['000001','001000'].entries()) {
    keys.forEach((key,k) => lines.push(
      ['sha256:' + plan.id,i+1,key,values[k],values[k],'人工填写（未核实）'].join(',')))
  }
  const result = readScan(plan, lines.join('\n'))
  assert.deepEqual(result, {status:'complete', readings, source:'manual', issues:[]})
  assert.equal(diagnoseCards(points, plan.rounds.slice(0,1), readings.slice(0,1), plan).status, 'ambiguous')
  assert.deepEqual(diagnoseCards(points, plan.rounds, result.readings, plan).candidates, [[3,4]])
})

test('模拟标签独立于读数，完整的全断与空表不同', () => {
  const result = readScan(plan, simulation())
  assert.deepEqual(result, {status:'complete', readings, source:'simulation', issues:[]})
  const opens = readScan(plan, makeScan(plan, {simulated:[[],[]]}))
  assert.equal(opens.status, 'complete')
  assert.deepEqual(opens.readings, [{fullScan:true,pairs:[]},{fullScan:true,pairs:[]}])
  assert.equal(diagnoseCards(points, plan.rounds, opens.readings, plan).status, 'contradiction')
  for (const bad of [[], [[],[],[]], [[['1',4]],[]], [[[1,1]],[]], [[[1,5]],[]],
    [[[1,2],[1,4]],[]], [[[1,2],[2,1]],[]], new Array(2)])
    assert.throws(() => makeScan(plan, {simulated:bad}))
})

test('只接收连续的整轮，空缺、单向和跳轮均不交给判定模块', () => {
  const rows = parseCSV(simulation())
  for (const row of rows.slice(7)) row[6] = row[7] = ''
  assert.deepEqual(readScan(plan, writeCSV(rows)),
    {status:'partial', source:'simulation', readings:readings.slice(0,1), issues:[]})
  rows[7][6] = '0'
  rejected(writeCSV(rows), 'incomplete')
  rows[7][7] = '0'
  rejected(writeCSV(rows), 'incomplete')
  const skipped = parseCSV(simulation())
  for (const row of skipped.slice(1,7)) row[6] = row[7] = ''
  rejected(writeCSV(skipped), 'incomplete')
  const missing = parseCSV(simulation())
  missing[6][7] = ''
  rejected(writeCSV(missing), 'incomplete')
})

test('不同方案、混用来源、错轮、通道错位和重复针对均被拒绝', () => {
  const original = simulation()
  rejected(original, 'stale', {...plan, id:'b'.repeat(64)})
  for (const [col, value, status = 'invalid'] of [
    [0,'sha256:' + 'b'.repeat(64),'stale'], [1,'2'], [2,'0'], [2,'2'], [4,'5'],
    [3,'CH02'], [5,'CH03'], [6,'01'], [7,'?'], [8,'人工填写（未核实）'], [8,'实测']
  ]) {
    const rows = parseCSV(original)
    rows[1][col] = value
    rejected(writeCSV(rows), status)
  }
  const rows = parseCSV(original)
  rejected(writeCSV(rows.slice(0,-1)), 'invalid')
  rejected(writeCSV([...rows,rows[1]]), 'invalid')
  rows[2] = rows[1]
  rejected(writeCSV(rows), 'invalid')
  rejected(original + '\r\n', 'invalid')
  rejected(original.replace('AB,BA','BA,AB'), 'invalid')
  rejected(original.replace('CH01','"CH01'), 'invalid')
})

test('正反矛盾及同针多线即使出现在首轮也不能返回完整证据', () => {
  const rows = parseCSV(simulation())
  rows[2][6] = '1'
  rejected(writeCSV(rows), 'conflict')
  rows[2][7] = '1'
  rejected(writeCSV(rows), 'conflict')
  rows[1][6] = rows[1][7] = '1'
  rows[6][6] = rows[6][7] = '0'
  rejected(writeCSV(rows), 'conflict')
})

test('40 针三轮逐对独立核对 2340 行，首尾针、整排反向及最低一项缺失', () => {
  const channels = Array.from({length:40}, (_,i) => ({id:i+1,channel:String(i+1)}))
  const ladder = (count,start) => Array.from({length:count}, (_,i) => [start+2*i,start+2*i+1])
  const rounds = [ladder(20,1),ladder(19,2),[[1,40],[2,38]]]
  const reversed = [ladder(20,1),ladder(19,2),[[1,40],[3,39]]]
  const large = {id:'1'.repeat(64), points:channels, rounds, fixed:[]}
  const csv = makeScan(large, {simulated:reversed})
  const rows = parseCSV(csv)
  assert.equal(rows.length, 2341)
  let index = 0
  for (const [i, pairs] of reversed.entries()) {
    for (let a=1; a<=40; a++) for (let b=a+1; b<=40; b++) {
      const on = pairs.some(([p,q]) => p === a && q === b) ? '1' : '0'
      assert.deepEqual(rows[++index], ['sha256:' + large.id,String(i+1),
        String(a),String(a),String(b),String(b),on,on,'软件模拟'])
    }
  }
  const result = readScan(large, csv)
  assert.equal(result.status, 'complete')
  assert.deepEqual(result.readings.map(r => r.pairs), reversed)
  rows.at(-1)[7] = ''
  rejected(writeCSV(rows), 'incomplete', large)
})
