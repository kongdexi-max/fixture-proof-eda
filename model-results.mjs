import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {advise, cases, evaluate} from './advise.mjs'

const original = 'b4576b7'
const current = '37c7252'
const models = [
  'mimo-v2.6-pro', 'mimo-v2.6-flash',
  'Qwen3-0.6B-Q8_0', 'internlm2_5-1_8b-chat-q4_k_m',
  'DeepSeek-R1-Distill-Qwen-1.5B-Q4_K_M', 'Qwen3.5-0.8B-Q8_0', 'ERNIE-4.5-0.3B-PT-Q8_0'
]
const letters = 'ABCD'
const initialAnswers = 'ABCDADABCDCD'
const initialInstructions = {
  bridge: '四针夹具顶面上排从左到右为1、2，下排为3、4。上排已独立核准，下排可能互换。待测板已取下。只理解操作员最后明确要求的单根跨接线，哪怕它无法区分互换。缺少针号、条件冲突或选项不符时先澄清。',
  rounds: '四针夹具均未独立核准，最多一对线互换。每轮换一块自检板。只理解操作员最后明确允许的轮数上限，哪怕它不足以定位。缺少上限、条件冲突或选项不符时先澄清。'
}
const digest = text => createHash('sha256').update(text).digest('hex')

// 初版没有 benchmark.mjs。用原版说明和同一组原话、选项重建提示词。
function initialHash({task, text, options}) {
  return digest([
    initialInstructions[task], '只回复一个大写字母 A、B、C 或 D。',
    '操作员原话：' + text, ...options.map((item, i) => letters[i] + '. ' + item)
  ].join('\n'))
}

function replay(rows) {
  const file = fileURLToPath(new URL('./benchmark.mjs', import.meta.url))
  const result = spawnSync(process.execPath, [file, '--replay'], {
    input: rows.map(row => JSON.stringify(row)).join('\n'), encoding: 'utf8'
  })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

async function verify(version, model, rows) {
  const summary = {total: rows.length, valid: 0, correct: 0, rejected: 0, consistent: 0,
    allCorrect: 0, letters: {A: 0, B: 0, C: 0, D: 0}}
  const choices = cases.map(() => [])
  assert.equal(rows.length, 48)
  for (const [index, row] of rows.entries()) {
    const number = index % 12
    const rotate = Math.floor(index / 12)
    const id = cases[number].id
    const label = [version, model, id, rotate].join('/')
    assert.equal(row.id, id, label)
    assert.equal(row.rotate, rotate, label)
    assert.equal(row.provider, model.startsWith('mimo-') ? 'mimo' : 'local', label)
    const preview = await advise({id, rotate})
    const hash = version === original ? initialHash(preview) : digest(preview.prompt)
    assert.equal(row.input_sha256, hash, label)

    // 将实际字母还原到原顺序，再和标准答案比较。无有效答复保留空值。
    const expected = letters[(letters.indexOf(initialAnswers[number]) - rotate + 4) % 4]
    assert.equal(row.expected, expected, label)
    assert.equal(preview.expected, expected, label)
    assert.ok(row.replied === null || letters.includes(row.replied) && row.replied.length === 1, label)
    const answer = row.replied === null ? null : letters[(letters.indexOf(row.replied) + rotate) % 4]
    choices[number].push(answer)
    assert.equal(row.pass, answer === initialAnswers[number], label)
    if (answer === null) {
      const httpError = version === current && model === 'mimo-v2.6-flash' && index === 13
      assert.ok(httpError || version === original && model === 'mimo-v2.6-pro', label)
      assert.equal(row.status, httpError ? 'http_error' : 'rejected', label)
      assert.equal(row.http, httpError ? 500 : 200, label)
      assert.equal(row.uncertain, httpError, label)
      assert.ok(httpError ? row.finish === null : ['stop', 'length'].includes(row.finish), label)
      summary.rejected++
      continue
    }
    assert.equal(row.http, 200, label)
    assert.equal(row.finish, 'stop', label)
    assert.equal(row.uncertain, false, label)
    const result = evaluate({id, rotate, reply: row.replied})
    assert.equal(result.status, row.status, label)
    assert.equal(result.pass, row.pass, label)
    summary.valid++
    summary.letters[row.replied]++
    if (row.pass) summary.correct++
  }
  for (const [index, answers] of choices.entries()) {
    if (answers[0] === null || !answers.every(answer => answer === answers[0])) continue
    summary.consistent++
    if (answers[0] === initialAnswers[index]) summary.allCorrect++
  }
  if (version === current) assert.deepEqual(replay(rows), summary)
  return {version, model, ...summary}
}

const file = new URL('./model-results.jsonl', import.meta.url)
const data = readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
assert.equal(digest(data), '0173251568bf9d457a358af86b8ecb2ed43c656939d44f0cc17ab9382d5f7ce1', '记录摘要不符')
const rows = data.trim().split('\n').map(line => JSON.parse(line))
assert.equal(rows.length, 672)
assert.equal(cases.length, 12)
for (const version of [original, current]) {
  for (const model of models) {
    const group = rows.filter(row => row.version === version && row.model === model)
    console.log(JSON.stringify(await verify(version, model, group)))
  }
}
console.log('两版共 672 条记录，14 组逐项校验通过，v2 的 7 组与 benchmark.mjs 回放一致。')

