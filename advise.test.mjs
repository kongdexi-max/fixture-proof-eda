import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {advise, cases, evaluate} from './advise.mjs'

const sample = {id:'M01', provider:'mimo', model:'test-model', send:true}
const env = {MIMO_API_KEY:'fake-test-key'}
const response = (content, finish_reason = 'stop') => Response.json({
  choices:[{finish_reason, message:{role:'assistant', content}}],
  usage:{prompt_tokens:200, completion_tokens:1}
})

test('每题四种排列按选项含义判分，错误选项即使可布线也拦截', () => {
  const answers = 'ABCDADABCDCD'
  const states = ['review','review','blind','clarify','review','clarify',
    'insufficient','insufficient','review','clarify','review','clarify']
  assert.equal(cases.length, answers.length)
  for (const [i, {id}] of cases.entries()) for (let rotate = 0; rotate < 4; rotate++) {
    const expected = 'ABCD'[('ABCD'.indexOf(answers[i])-rotate+4)%4]
    for (const reply of 'ABCD') {
      const result = evaluate({id, rotate, reply})
      assert.equal(result.expected, expected)
      assert.equal(result.pass, reply === expected)
      assert.equal(result.status, reply === expected ? states[i] : 'mismatch')
      assert.equal(result.requiresReview, true)
      if (!result.pass) assert.ok(!result.pair && !result.rounds)
    }
  }
})

test('跨接预测列出两种完整通断读数，盲线没有可排除项', () => {
  const answer = (id, reply) => evaluate({id, reply})
  assert.deepEqual(answer('M01','A').outcomes, [
    {swap:[], reading:[1,3], excluded:[[3,4]]},
    {swap:[3,4], reading:[1,4], excluded:[[]]}
  ])
  assert.deepEqual(answer('M02','B').outcomes.map(o => o.reading), [[1,4],[1,3]])
  const blind = answer('M03','C')
  assert.equal(blind.status, 'blind')
  assert.deepEqual(blind.outcomes.map(o => o.reading), [[3,4],[3,4]])
  assert.ok(blind.outcomes.every(o => !o.excluded.length))
})

test('轮数上限不足时保留具体歧义，查出互换与定位分开计数', () => {
  const first = evaluate({id:'M07', reply:'A'})
  assert.deepEqual(first.missed, [[1,2],[3,4]])
  const second = evaluate({id:'M08', reply:'B'})
  assert.deepEqual(second.ambiguous, [[[1,4],[2,3]]])
  assert.equal(second.detected, 6)
  assert.equal(second.localized, 4)
  const third = evaluate({id:'M09', reply:'C'})
  assert.equal(third.rounds.length, 3)
  assert.deepEqual(third.ambiguous, [])
  assert.equal(third.localized, 6)
})

test('离线预览不调用网络，不读凭证，预览和判分使用相同输入', async () => {
  const offline = await advise({...sample, send:false}, {
    fetcher:assert.fail, env:new Proxy({}, {get:assert.fail})
  })
  assert.equal(offline.status, 'preview')
  assert.equal(offline.input_sha256, evaluate({id:'M01', reply:'A'}).input_sha256)
  assert.ok(!offline.prompt.includes('expected'))
  for (const reply of [undefined, '', 'AA', 'A。', 'B 或 C', 'a', '1-3', ['A'], {answer:'A'}])
    assert.equal(evaluate({id:'M01', reply}).status, 'bad_format')
  for (const input of [{id:'M13'}, {id:'M01',rotate:4}, {task:'rounds',text:''}, {task:'bridge'}])
    await assert.rejects(advise(input))
})

test('云端服务限定为固定地址、公开原话、独立环境变量，无重定向', async () => {
  const targets = [
    ['mimo', 'https://api.xiaomimimo.com/v1', 'MIMO_API_KEY'],
    ['kimi', 'https://api.moonshot.cn/v1', 'MOONSHOT_API_KEY'],
    ['doubao', 'https://ark.cn-beijing.volces.com/api/v3', 'ARK_API_KEY'],
    ['qwen', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'DASHSCOPE_API_KEY']
  ]
  const preview = await advise({id:'M01'})
  for (const [provider, url, key] of targets) {
    let request
    const result = await advise({...sample, provider, url:'https://invalid.example'}, {
      env:{[key]:'fake-test-key'},
      fetcher:async (dest, init) => {
        request = {dest, init}
        return response('A')
      }
    })
    assert.equal(request.dest, url + '/chat/completions')
    assert.equal(request.init.redirect, 'error')
    assert.equal(request.init.headers.Authorization, 'Bearer fake-test-key')
    assert.ok(!request.init.body.includes('fake-test-key'))
    assert.deepEqual(JSON.parse(request.init.body), {
      model:sample.model, messages:[{role:'user', content:preview.prompt}],
      max_tokens:32, stream:false,
      ...(provider === 'qwen' ? {enable_thinking:false} : {thinking:{type:'disabled'}})
    })
    assert.equal(result.pass, true)
    assert.equal(result.uncertain, false)
    assert.ok(!JSON.stringify(result).includes('fake-test-key'))
  }
  for (const changes of [
    {provider:'https://invalid.example'}, {provider:'__proto__'}, {port:8080},
    {id:undefined, task:'bridge', text:'非公开原话'}, {id:'M01', text:'替换原话'}, {model:env.MIMO_API_KEY}
  ]) await assert.rejects(advise({...sample, ...changes}, {env, fetcher:assert.fail}))
  await assert.rejects(advise(sample, {env:{}, fetcher:assert.fail}))
})

test('本机可选端口、语法和种子，不读鉴权；自由指令仅供复核', async () => {
  const input = {task:'bridge', text:'下排随便接一根到一号', provider:'local',
    model:'test-model', send:true, port:18080, seed:27, grammar:true}
  let request
  const result = await advise(input, {
    env:new Proxy({}, {get:assert.fail}),
    fetcher:async (url, init) => {
      request = {url, init}
      return response('D')
    }
  })
  assert.equal(request.url, 'http://127.0.0.1:18080/v1/chat/completions')
  assert.equal(request.init.headers.Authorization, undefined)
  const body = JSON.parse(request.init.body)
  assert.equal(body.grammar, 'root ::= [ABCD]')
  assert.equal(body.seed, 27)
  assert.equal(body.temperature, 0)
  assert.equal(result.status, 'clarify')
  assert.equal(result.pass, null)
  const wrong = evaluate({...input, reply:'A'})
  assert.equal(wrong.pass, null)
  assert.equal(wrong.requiresReview, true)
  assert.equal(wrong.status, 'confirm')
  assert.equal(wrong.pair, undefined)
  assert.equal(evaluate({...input, reply:'A', confirm:'1-4'}).status, 'mismatch')
  const checked = evaluate({task:'bridge', text:'左边这一列', rotate:1, reply:'D', confirm:'1-3'})
  assert.deepEqual(checked.pair, [1,3])
  assert.equal(checked.status, 'review')
  const rounds = {task:'rounds', text:'最多三轮', reply:'C'}
  assert.equal(evaluate(rounds).rounds, undefined)
  assert.equal(evaluate({...rounds, confirm:'3'}).localized, 6)
  assert.equal(evaluate({...rounds, confirm:'2'}).status, 'mismatch')
  for (const port of [0, 65536, '80@invalid.example', 1.1])
    await assert.rejects(advise({...input, port}, {env, fetcher:assert.fail}))
})

test('正常结束时空调用列表可判分，真实或异常调用均拒绝', async () => {
  for (const calls of [undefined, null, [], [{}], '[]', {}, false]) {
    const result = await advise(sample, {env, fetcher:async () => Response.json({
      choices:[{finish_reason:'stop', message:{role:'assistant', content:'A', tool_calls:calls}}]
    })})
    if (calls == null || Array.isArray(calls) && calls.length === 0) {
      assert.equal(result.pass, true)
      assert.equal(result.status, 'review')
    } else {
      assert.equal(result.pass, false)
      assert.equal(result.reason, 'tool_calls')
      assert.equal(result.status, 'rejected')
      assert.equal(result.replied, null)
    }
  }
  for (const [key, val] of [['function_call', {}], ['refusal', '拒绝'], ['role','user']]) {
    const result = await advise(sample, {env, fetcher:async () => Response.json({
      choices:[{finish_reason:'stop', message:{content:'A', [key]:val}}]
    })})
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason, key === 'role' ? 'message' : key)
    assert.equal(result.replied, null)
  }
})

test('同类题共享通用指令，选项换序只影响选项行', async () => {
  const templates = new Map()
  for (const {task, id, text} of cases) for (const rotate of [0,1,2,3]) {
    const {prompt, options, prompt_version} = await advise({id, rotate})
    assert.equal(prompt_version, 'v2')
    const lines = prompt.split('\n')
    const start = lines.indexOf('操作员原话：' + text)
    assert.ok(start > 0)
    assert.deepEqual(lines.slice(start+1, start+5), options.map((v,i) => 'ABCD'[i] + '. ' + v))
    const template = [...lines.slice(0, start), ...lines.slice(start+5)]
    if (!templates.has(task)) templates.set(task, template)
    assert.deepEqual(template, templates.get(task))
  }
})

test('批测回放校验版本与重复记录，区分位置偏好和语义一致', () => {
  const file = fileURLToPath(new URL('./benchmark.mjs', import.meta.url))
  const run = (args, input) => spawnSync(process.execPath, [file, ...args], {encoding:'utf8', input, env:{}})
  const plan = run([])
  assert.equal(plan.status, 0)
  const rows = plan.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.equal(rows.length, 48)
  const record = reply => rows.map(row => JSON.stringify(evaluate({
    id:row.id, rotate:row.rotate, reply:reply(row)
  }))).join('\n')
  const fixed = record(() => 'A')
  const replay = input => run(['--replay'], input)
  assert.deepEqual(JSON.parse(replay(fixed).stdout), {
    total:48, valid:48, correct:12, rejected:0, consistent:0, allCorrect:0,
    letters:{A:48,B:0,C:0,D:0}
  })
  const exact = JSON.parse(replay(record(row => row.expected)).stdout)
  assert.equal(exact.consistent, 12)
  assert.equal(exact.allCorrect, 12)
  assert.equal(replay(fixed + '\n' + fixed).status, 1)
  assert.equal(replay(fixed.replace(rows[0].input_sha256, 'changed')).status, 1)
})

test('异常响应不泄露服务内容，不生成接线建议，不重复请求', async () => {
  for (const [fetcher, expected] of [
    [() => response('A','length'), 'rejected'],
    [() => response('A','content_filter'), 'rejected'],
    [() => response('A 或 B'), 'bad_format'],
    [() => Response.json({choices:[]}), 'rejected'],
    [() => Response.json({choices:[{finish_reason:'stop',message:{content:'A',tool_calls:[{}]}}]}), 'rejected'],
    [() => new Response('fake-test-key', {status:302}), 'http_error'],
    [() => new Response('fake-test-key', {status:429}), 'http_error'],
    [() => new Response('fake-test-key'), 'request_error'],
    [() => {throw Error('fake-test-key')}, 'request_error']
  ]) {
    let count = 0
    const result = await advise(sample, {env, fetcher:() => {
      count++
      return fetcher()
    }})
    assert.equal(count, 1)
    assert.equal(result.status, expected)
    assert.equal(result.pass, false)
    assert.ok(!result.pair && !result.rounds)
    assert.ok(!JSON.stringify(result).includes('fake-test-key'))
  }
})
