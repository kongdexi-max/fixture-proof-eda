import {createHash} from 'node:crypto'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import {auditCards, diagnoseCards, planCards, predictPairs} from './planner.mjs'
import {canRoute} from './card.mjs'

const bridges = [[1,3],[1,4],[3,4]]
const choices = {
  bridge: [...bridges.map(pair => '跨接 ' + pair.join(' 和 ')), '先澄清'],
  rounds: ['最多 1 轮', '最多 2 轮', '最多 3 轮', '先澄清']
}
const instructions = {
  bridge: [
    '听完操作员的话，确定最后要用一根线连接哪两个物理针位。',
    '从夹具顶面看，针号如下。',
    '上排　左上 1　右上 2',
    '下排　左下 3　右下 4',
    '把位置换成针号。保留没变的那一头，按最新要求更新另一头。两头都能确定时，选对应的针号组合。'
  ],
  rounds: [
    '听完操作员的话，确定最多允许做几轮自检。',
    '每轮用一块自检板。按最新安排计算上限，有增减就从原来的轮数加减。即使可以提前结束，也选允许的最大轮数。'
  ]
}
const letters = 'ABCD'
export const cases = Object.freeze([
  ['M01', 'bridge', '左上那根留着，右下那根撤了，改接左下。', 'A'],
  ['M02', 'bridge', '本来想搭下排。算了，一头放一号，另一头用右下。', 'B'],
  ['M03', 'bridge', '上边两针都空着，下边两针搭起来，别换成别的接法。', 'C'],
  ['M04', 'bridge', '一号先接好，另一头在下排。哪一边我还没定。', 'D'],
  ['M05', 'bridge', '旧单子写着接三和四，今天照我说的来，左边一列上下接起来。', 'A'],
  ['M06', 'bridge', '这次只接右边一列。', 'D'],
  ['M07', 'rounds', '今天只能换一块自检板，就这一轮，给我看看能不能查清。', 'A'],
  ['M08', 'rounds', '原来能做三轮，现在少了一轮，按剩下的上限排。', 'B'],
  ['M09', 'rounds', '两轮的限制取消了，最多给你三轮，能提前查清就停。', 'C'],
  ['M10', 'rounds', '按上次说的轮数来，我没带上次那张单子。', 'D'],
  ['M11', 'rounds', '这次给两轮。等一下，再加一轮，别超过这个数。', 'C'],
  ['M12', 'rounds', '工单只给一轮，现场说要做两轮，两边都得照办，谁优先我还没问。', 'D']
].map(([id, task, text, expected]) => Object.freeze({id, task, text, expected})))

const points = [[0,0],[5,0],[0,-5],[5,-5]].map(([x,y],i) => ({id:i+1,x,y}))
const services = new Map([
  ['mimo', ['https://api.xiaomimimo.com/v1', 'MIMO_API_KEY']],
  ['kimi', ['https://api.moonshot.cn/v1', 'MOONSHOT_API_KEY']],
  ['qwen', ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'DASHSCOPE_API_KEY']],
  ['doubao', ['https://ark.cn-beijing.volces.com/api/v3', 'ARK_API_KEY']]
])

function question({id, task, text, rotate = 0}) {
  if (!Number.isInteger(rotate) || rotate < 0 || rotate > 3) throw Error('换序值须为 0 至 3')
  const sample = cases.find(c => c.id === id)
  if (id !== undefined) {
    if (!sample || task !== undefined || text !== undefined) throw Error('请单独指定公开题号')
    task = sample.task
    text = sample.text
  }
  if (typeof task !== 'string' || !Object.hasOwn(choices, task) ||
      typeof text !== 'string' || !text.trim() || text.length > 180)
    throw Error('请选择 bridge 或 rounds，并输入 1 至 180 字的操作要求')
  const options = choices[task].map((_,i) => choices[task][(i+rotate)%4])
  const prompt = [
    ...instructions[task],
    '以当前明确的要求为准，忽略已撤销的说法。只在信息不足、要求互相冲突或没有匹配选项时选“先澄清”。',
    '操作员原话：' + text,
    ...options.map((option,i) => letters[i] + '. ' + option),
    '选出与原话相符的一项，只输出该项前的一个大写字母。'
  ].join('\n')
  const expected = sample ? letters[(letters.indexOf(sample.expected)-rotate+4)%4] : null
  return {id, task, text, options, rotate, prompt, expected, prompt_version:'v2',
    input_sha256:createHash('sha256').update(prompt).digest('hex')}
}

function checkBridge(pair) {
  const options = {fixed:[1,2], canRoute}
  const prior = diagnoseCards(points, [[[3,4]]], [{fullScan:true, pairs:[[3,4]]}], options)
  if (prior.status !== 'ambiguous' || !canRoute(points,[pair])) return {status:'invalid'}
  const outcomes = prior.candidates.map(swap => {
    const [reading] = predictPairs([pair], swap)
    const excluded = prior.candidates.filter(other =>
      predictPairs([pair], other)[0].join() !== reading.join())
    return {swap, reading, excluded}
  })
  return {status:outcomes.every(o => o.excluded.length) ? 'review' : 'blind', pair, outcomes}
}

function checkRounds(maxRounds) {
  const {rounds, audit} = planCards(points, {maxRounds, canRoute})
  if (!rounds.every(pairs => canRoute(points, pairs))) return {status:'invalid'}
  return {status:audit.unique ? 'review' : 'insufficient', rounds, missed:audit.missed,
    ambiguous:audit.ambiguous, detected:audit.detected, localized:audit.localized, total:audit.total}
}

function score(q, reply, confirm) {
  const {prompt, ...result} = q
  const replied = typeof reply === 'string' && /^[ABCD]$/.test(reply.trim()) ? reply.trim() : null
  const pass = q.expected === null ? null : replied === q.expected
  const base = {...result, replied, pass, requiresReview:true}
  if (!replied) return {...base, status:'bad_format'}
  const choice = q.options[letters.indexOf(replied)]
  if (pass === false) return {...base, choice, status:'mismatch'}
  const index = choices[q.task].indexOf(choice)
  if (index === 3) return {...base, choice, status:'clarify'}
  const pair = bridges[index]
  const check = q.task === 'bridge' ? checkBridge(pair) : checkRounds(index+1)
  if (!q.id) {
    // A model cannot certify what the operator meant. Require the operator's
    // own physical pin numbers or round limit, independent of option order.
    const required = q.task === 'bridge' ? pair.join('-') : String(index+1)
    if (confirm === undefined && check.status === 'review') return {...base, choice, status:'confirm'}
    if (confirm !== undefined && confirm !== required) return {...base, choice, status:'mismatch'}
  }
  return {...base, choice, ...check}
}

export function evaluate({reply, confirm, ...input}) {
  return score(question(input), reply, confirm)
}

function request(q, {provider, model, port, grammar, seed}, env) {
  if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/.test(model))
    throw Error('请提供模型名称或服务端别名')
  const body = {model, messages:[{role:'user', content:q.prompt}], max_tokens:32, stream:false}
  const headers = {'Content-Type':'application/json'}
  let base
  if (provider === 'local') {
    port ??= 8080
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('本机端口无效')
    base = 'http://127.0.0.1:' + port + '/v1'
    body.temperature = 0
    if (grammar === true) body.grammar = 'root ::= [ABCD]'
    if (seed !== undefined) {
      if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw Error('随机种子无效')
      body.seed = seed
    }
  } else {
    if (!services.has(provider) || !q.id || port !== undefined || grammar || seed !== undefined)
      throw Error('在线服务只接受公开题号和指定厂商')
    const [url, key] = services.get(provider)
    base = url
    const token = env[key]
    if (typeof token !== 'string' || !/^[A-Za-z0-9._~+=:/-]{8,200}$/.test(token))
      throw Error('缺少有效环境变量 ' + key)
    if (model.includes(token)) throw Error('模型名称无效')
    headers.Authorization = 'Bearer ' + token
    if (provider === 'qwen') body.enable_thinking = false
    else body.thinking = {type:'disabled'}
  }
  return {url:base + '/chat/completions', body, headers}
}

export async function advise(input, {fetcher = fetch, env = process.env} = {}) {
  const q = question(input)
  if (input.send !== true) return {...q, status:'preview'}
  const {provider, model} = input
  const {url, body, headers} = request(q, input, env)
  const start = performance.now()
  const meta = {id:q.id, provider, model, rotate:q.rotate, expected:q.expected, prompt_version:q.prompt_version,
    input_sha256:q.input_sha256, replied:null, pass:q.id ? false : null, uncertain:true}
  const finish = result => ({...meta, ...result, elapsed_ms:Math.round(performance.now()-start)})
  try {
    const response = await fetcher(url, {method:'POST', headers, body:JSON.stringify(body),
      redirect:'error', signal:AbortSignal.timeout(35000)})
    meta.http = response.status
    if (response.status !== 200) return finish({status:'http_error'})
    const data = await response.json()
    const choice = !data?.error && Array.isArray(data?.choices) && data.choices.length === 1
      ? data.choices[0] : null
    meta.finish = ['stop','length','content_filter'].includes(choice?.finish_reason)
      ? choice.finish_reason : 'other'
    const a = data?.usage?.prompt_tokens, b = data?.usage?.completion_tokens
    if (Number.isSafeInteger(a) && a > 0) meta.input_tokens = a
    if (Number.isSafeInteger(b) && b >= 0) meta.output_tokens = b
    meta.uncertain = !(meta.input_tokens > 0 && meta.input_tokens < 1400 && meta.output_tokens <= 32)
    const reject = reason => finish({status:'rejected', reason})
    if (!choice) return reject('choices')
    if (meta.finish !== 'stop') return reject('finish')
    const message = choice.message
    if (!message || (message.role && message.role !== 'assistant')) return reject('message')
    const calls = message.tool_calls
    if (calls != null && (!Array.isArray(calls) || calls.length)) return reject('tool_calls')
    if (message.function_call != null) return reject('function_call')
    if (message.refusal) return reject('refusal')
    return finish(score(q, message.content))
  } catch {
    return finish({status:'request_error'})
  }
}

async function main() {
  const options = Object.fromEntries(['id','task','text','provider','model','port','seed','rotate','reply','confirm']
    .map(k => [k, {type:'string'}]))
  const {values} = parseArgs({options:{...options, send:{type:'boolean'}, grammar:{type:'boolean'}}})
  for (const key of ['port','seed','rotate']) {
    if (values[key] === undefined) continue
    if (!/^\d+$/.test(values[key])) throw Error('数字参数无效')
    values[key] = Number(values[key])
  }
  if (values.reply !== undefined && values.send) throw Error('离线判分和发送请求须分开执行')
  if (values.confirm !== undefined && (values.id || values.reply === undefined))
    throw Error('请离线复核自定义指令')
  const result = values.reply !== undefined ? evaluate(values) : await advise(values)
  console.log(JSON.stringify(result, null, 2))
  if (['http_error','request_error','rejected','bad_format','invalid'].includes(result.status)) process.exitCode = 1
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    console.error('参数或配置错误，请核对 MODEL.md 中的示例。')
    process.exitCode = 1
  })
}
