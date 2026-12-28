import {parseArgs} from 'node:util'
import {createInterface} from 'node:readline'
import {cases, advise, evaluate} from './advise.mjs'

const rows = [0,1,2,3].flatMap(rotate => cases.map(({id}) => ({id, rotate})))
const emit = value => console.log(JSON.stringify(value))
const invalid = () => { throw Error('参数、题目版本或记录不匹配') }

async function replay() {
  const seen = new Set(), answers = new Map(), models = new Set()
  const summary = {total:0, valid:0, correct:0, rejected:0, consistent:0, allCorrect:0,
    letters:{A:0,B:0,C:0,D:0}}
  const input = createInterface({input:process.stdin, crlfDelay:Infinity})
  for await (const line of input) {
    if (!line.trim()) continue
    const {id, rotate, input_sha256, replied, status, pass, expected, provider, model} = JSON.parse(line)
    models.add(JSON.stringify([provider, model]))
    if (models.size > 1) invalid()
    const key = id + '/' + rotate
    if (seen.has(key) || !cases.some(c => c.id === id)) invalid()
    seen.add(key)
    const result = evaluate({id, rotate, reply:replied})
    if (result.input_sha256 !== input_sha256 || result.expected !== expected || result.pass !== pass)
      invalid()
    summary.total++
    if (!result.replied) {
      if (replied !== null || !['rejected','bad_format','request_error','http_error'].includes(status)) invalid()
      summary.rejected++
      continue
    }
    if (status !== result.status) invalid()
    summary.valid++
    if (result.pass) summary.correct++
    summary.letters[result.replied]++
    if (!answers.has(id)) answers.set(id, [])
    answers.get(id).push(result)
  }
  if (!summary.total) invalid()
  for (const results of answers.values()) {
    if (results.length !== 4 || !results.every(r => r.choice === results[0].choice)) continue
    summary.consistent++
    if (results.every(r => r.pass)) summary.allCorrect++
  }
  emit(summary)
}

async function main() {
  const options = Object.fromEntries(['provider','model','port','seed','take'].map(k => [k, {type:'string'}]))
  const {values} = parseArgs({options:{...options, send:{type:'boolean'}, grammar:{type:'boolean'}, replay:{type:'boolean'}}})
  if (values.replay) {
    if (Object.keys(values).length !== 1) invalid()
    return replay()
  }
  for (const key of ['take','port','seed']) {
    if (values[key] === undefined) continue
    if (!/^\d+$/.test(values[key])) invalid()
    values[key] = Number(values[key])
  }
  const {take, ...settings} = values
  if (values.send && take === undefined) invalid()
  const count = take ?? rows.length
  if (count < 1 || count > rows.length) invalid()
  for (const row of rows.slice(0, count)) {
    const result = await advise({...settings, ...row})
    if (!values.send) {
      const {id, rotate, expected, input_sha256} = result
      emit({id, rotate, expected, input_sha256})
      continue
    }
    const {text, options, ...record} = result
    emit(record)
    if (result.uncertain) {
      process.exitCode = 1
      return
    }
  }
}

main().catch(() => {
  console.error('运行失败，请核对参数、模型配置或回放记录。')
  process.exitCode = 1
})
