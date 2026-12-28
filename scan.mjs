import {predictPairs} from './planner.mjs'

export function validChannel(value) {
  return typeof value === 'string' &&
    /^(?:[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff.-]{0,31}|[1-9]\d{0,5})$/u.test(value)
}

function checkText(text) {
  if (typeof text !== 'string' || !text.isWellFormed() || /[\0\uFFFD]/u.test(text))
    throw Error('CSV 需要有效的 UTF-8 文本')
}

export function parseCSV(text) {
  checkText(text)
  const rows = []
  let i = text.startsWith('\uFEFF') ? 1 : 0
  while (i < text.length) {
    const row = []
    while (true) {
      let value = ''
      if (text[i] === '"') {
        i++
        while (true) {
          const end = text.indexOf('"', i)
          if (end < 0) throw Error('CSV 双引号未闭合')
          value += text.slice(i, end)
          i = end + 1
          if (text[i] !== '"') break
          value += '"'
          i++
        }
        if (i < text.length && !',\r\n'.includes(text[i]))
          throw Error('CSV 闭合引号后应为逗号或换行')
      } else {
        const start = i
        while (i < text.length && !',\r\n'.includes(text[i])) {
          if (text[i] === '"') throw Error('CSV 字段中的双引号须成对转义')
          i++
        }
        value = text.slice(start, i)
      }
      row.push(value)
      if (text[i] !== ',') break
      i++
    }
    rows.push(row)
    if (text[i] === '\r') i++
    if (text[i] === '\n') i++
  }
  return rows
}

// Only literal negative numbers and common negative supply names may start
// with a minus sign. Quoting a formula alone does not make it safe in Excel.
const number = /^-(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i
const rail = /^-(?:\d+(?:\.\d+)?V\d*|[AD]?V(?:CC|DD|EE|SS|REF|IN|OUT|BUS|BAT|USB|REG|P|N|S)?|GND)(?:_[A-Z0-9_]+)?$/i

function quote(value) {
  if (Number.isFinite(value)) value = String(value)
  checkText(value)
  const head = value.normalize('NFKC').replace(/^[\s\p{Cc}\p{Cf}]+/u, '')
  if (/^[\p{Cc}\p{Cf}]/u.test(value) || /^[=+@]/.test(head) ||
      (head.startsWith('-') && !number.test(value) && !rail.test(value)))
    throw Error('CSV 字段可能被表格软件当成公式')
  return /[,;"\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
}

export function writeCSV(rows) {
  if (!Array.isArray(rows)) throw Error('CSV 需要行列表')
  return '\uFEFF' + Array.from(rows, row => {
    if (!Array.isArray(row) || !row.length) throw Error('CSV 每行至少需要一列')
    return Array.from(row, quote).join(',') + '\r\n'
  }).join('')
}

const header = ['方案ID','轮次','针A','通道A','针B','通道B','AB','BA','来源']
const labels = {manual:'人工填写（未核实）', simulation:'软件模拟'}
const hash = /^[a-f0-9]{64}$/

function checkPlan(plan) {
  const {id, points, rounds} = plan
  if (typeof id !== 'string' || !hash.test(id)) throw Error('方案 ID 格式错误')
  if (!Array.isArray(points) || points.length < 2 || points.length > 64)
    throw Error('支持 2 至 64 个独立测试点')
  const channels = new Set()
  for (const [i, point] of points.entries()) {
    if (point?.id !== i + 1 || !validChannel(point.channel))
      throw Error('请核对连续针号和通道名')
    const key = point.channel.toLowerCase()
    if (channels.has(key)) throw Error('通道名重复')
    channels.add(key)
  }
  if (!Array.isArray(rounds) || rounds.length > 8) throw Error('支持 0 至 8 轮自检')
  for (const pairs of rounds) checkPairs(pairs, points.length)
}

function checkPairs(pairs, n) {
  const ordered = predictPairs(pairs)
  if (ordered.some(pair => pair[1] > n)) throw Error('针号超出方案范围')
  return ordered
}

// The sheet contains only the scan schedule, never the expected connections.
// The prefix prevents Excel from rounding a hash made entirely of digits.
function* schedule({id, points, rounds}) {
  for (let round = 1; round <= rounds.length; round++) {
    for (const a of points) for (const b of points) {
      if (a.id < b.id)
        yield ['sha256:' + id, String(round), String(a.id), a.channel, String(b.id), b.channel]
    }
  }
}

export function makeScan(plan, {simulated = null, simulationTemplate = false} = {}) {
  checkPlan(plan)
  const rows = [header]
  let connected
  if (simulated !== null) {
    if (!Array.isArray(simulated) || simulated.length !== plan.rounds.length)
      throw Error('模拟读数轮数与方案不一致')
    connected = Array.from(simulated, pairs =>
      new Set(checkPairs(pairs, plan.points.length).map(pair => pair.join(','))))
  }
  for (const fields of schedule(plan)) {
    const [, round, a, , b] = fields
    const value = connected ? (connected[round-1].has(a + ',' + b) ? '1' : '0') : ''
    rows.push([...fields, value, value, (connected || simulationTemplate) ? labels.simulation : labels.manual])
  }
  return writeCSV(rows)
}

function reject(status, issue, source = null) {
  return {status, readings:[], source, issues:[issue]}
}

export function readScan(plan, text) {
  let rows
  try {
    checkPlan(plan)
    rows = parseCSV(text)
  } catch (error) {
    return reject('invalid', error.message)
  }
  if (rows[0]?.length !== header.length || header.some((name, i) => rows[0][i] !== name))
    return reject('invalid', '表头不符，请使用当前方案导出的读数表')
  const n = plan.points.length
  // A revised plan can also have a different number of rounds. Explain that
  // specific problem before suggesting a technician add or delete rows.
  if (rows[1]?.[0]?.startsWith('sha256:') && rows[1][0] !== 'sha256:'+plan.id)
    return reject('stale', '方案编号已变。请重新导出读数表，不要在旧表上补行')
  const perRound = n * (n - 1) / 2
  if (rows.length !== 1 + plan.rounds.length * perRound)
    return reject('invalid', '行数不符，请检查遗漏、重复或多余的针对')
  if (!plan.rounds.length) return reject('incomplete', '方案没有自检轮次')
  const source = Object.keys(labels).find(key => labels[key] === rows[1][8])
  if (!source || rows.slice(1).some(row => row[8] !== labels[source]))
    return reject('invalid', '来源缺失、未知或混用，请分别记录人工填写和软件模拟')

  const rounds = plan.rounds.map(() => ({pairs:[], used:new Set(), filled:0, touched:false}))
  let index = 0
  for (const fields of schedule(plan)) {
    const row = rows[++index]
    const where = '第 ' + (index + 1) + ' 行'
    if (row.length !== header.length) return reject('invalid', where + '列数不符', source)
    if (row[0] !== fields[0])
      return reject('stale', where + '方案 ID 不符，请重新导出当前方案', source)
    if (fields.some((value, i) => row[i] !== value))
      return reject('invalid', where + '轮次、针号、通道或行序不符', source)
    const [, round, a, , b, , ab, ba] = row
    if (ab === '' && ba === '') continue
    const data = rounds[round-1]
    data.touched = true
    if (![ab, ba].every(value => ['', '0', '1'].includes(value)))
      return reject('invalid', where + 'AB、BA 只允许 0、1 或留空', source)
    if (ab === '' || ba === '') continue
    if (ab !== ba) return reject('conflict', where + '正反扫描读数矛盾', source)
    data.filled++
    if (ab === '1') {
      if (data.used.has(a) || data.used.has(b))
        return reject('conflict', where + '同一针在本轮与多针导通', source)
      data.used.add(a).add(b)
      data.pairs.push([Number(a), Number(b)])
    }
  }

  const readings = []
  for (const [i, data] of rounds.entries()) {
    if (data.filled === perRound && readings.length === i) {
      readings.push({fullScan:true, pairs:data.pairs})
    } else if (data.touched) {
      return reject('incomplete', '第 ' + (i + 1) + ' 轮有缺项或前轮未完成', source)
    }
  }
  if (!readings.length) return reject('incomplete', '读数表为空，请填写每对针的正反读数', source)
  return {status:readings.length === rounds.length ? 'complete' : 'partial',
    readings, source, issues:[]}
}
