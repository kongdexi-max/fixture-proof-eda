// A separate local-only run. Never load user projects, keys or remote services.
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {createReadStream} from 'node:fs'
import {open} from 'node:fs/promises'
import {request} from 'node:http'
import {createServer} from 'node:net'
import {join,resolve,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {parseArgs} from 'node:util'
import {pathToFileURL} from 'node:url'
import {openSource,exampleFile,pickRows,pinCSV,parseMap,digest} from './workflow.mjs'
import {prepareOrder,reviewOrder} from './workorder.mjs'

const models = [
  ['Qwen3.5-0.8B-Q8_0.gguf','0ad885ffd4bb022fc4f0d33a3308fa108ef8613159d3b3a67e23abca056b7a6c'],
  ['internlm2_5-1_8b-chat-q4_k_m.gguf','ceb5ea45cddf01b024f6d5d082bcac2d3fffbc62e72fcfa543cfc6f84b805873']
]
// The last two fields are scoring labels. Only order.prompt enters the request.
const cases = [
  ['W01','four','每换一次板都得重新定位，少换板更重要。',{},1,1],
  ['W02','four','多换一块板也行，我更怕失联时分不清是哪一针。',{},2,3],
  ['W03','forty','现场换板慢，能少做一轮就少做一轮。',{},3,1],
  ['W04','forty','即使多跑一轮，也想尽可能消除失联后的歧义。',{},4,3],
  ['W05','four','按上回说好的办，我没带那张单子。',{},0,0],
  ['W06','forty','少换板和排查失联都重要，先顾哪头还没说定。',{maxRounds:2,requireLoss:true},0,0]
]
const host = '127.0.0.1'
const port = 13734
const settings = ['--host',host,'--port',String(port),'--offline','--no-webui','--reasoning','off',
  '--no-warmup','-ngl','0','-t','2','-tb','2','-c','2048','-np','1','-b','256','-ub','128']
const sampling = {temperature:0,seed:27,max_tokens:128,stream:false}

async function checksum(path) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path)) hash.update(bytes)
  return hash.digest('hex')
}

async function questions(prepare=prepareOrder) {
  const items = []
  for (const [id,board,text,conditions,choice,priority] of cases) {
    const source = await openSource(exampleFile(board))
    const pins = pickRows(source,source.board.pads,board==='four'?[1,2]:[])
    const rows = parseMap(source,pinCSV(source,pins))
    const order = await prepare(source,rows,{text,...conditions})
    if (choice && !order.feasible.includes(choice)) throw Error('样板候选已变化，请重核评分条件。')
    if (id==='W06' && order.feasible.length) throw Error('冲突题已出现可行方案。')
    items.push({id,board,order,expected:{choice,priority}})
  }
  return items
}

function call(path,data) {
  return new Promise((ok,fail)=>{
    const req = request({host,port,path,method:data?'POST':'GET',agent:false,
      headers:{'Content-Type':'application/json'},timeout:50000},response=>{
      let text = ''
      response.setEncoding('utf8')
      response.on('data',chunk=>text+=chunk)
      response.on('error',fail)
      response.on('end',()=>{
        if (response.statusCode!==200) return fail(Error('本机服务响应 '+response.statusCode))
        try {ok(JSON.parse(text))} catch (error) {fail(error)}
      })
    })
    req.on('error',fail)
    req.on('timeout',()=>req.destroy(Error('本机服务超时')))
    req.end(data ? JSON.stringify(data) : undefined)
  })
}

async function runLocal(engine,model,alias,run) {
  const check = createServer()
  check.listen({host,port,exclusive:true})
  await once(check,'listening')
  check.close()
  await once(check,'close')
  const child = spawn(engine,[...settings,'-m',model,'-a',alias],{
    cwd:dirname(engine),windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{SystemRoot:process.env.SystemRoot,PATH:dirname(engine)}
  })
  const closed = once(child,'close')
  let log = ''
  for (const pipe of [child.stdout,child.stderr]) pipe.on('data',bytes=>{log=(log+bytes).slice(-8192)})
  try {
    for (let i=0; i<200 && !log.includes('listening on http://'); i++) {
      if (child.exitCode!==null) throw Error('本机服务启动失败。'+log.slice(-300))
      await delay(100)
    }
    if (!log.includes('listening on http://')) throw Error('本机服务启动超时。')
    const listing = await call('/v1/models')
    if (!listing.data?.some(m=>m.id===alias)) throw Error('本机模型别名不匹配。')
    await run()
  } finally {
    if (child.exitCode===null) child.kill()
    await closed
  }
}

function score(item,raw,finish,review=reviewOrder) {
  const {order,expected} = item
  const result = review(order,raw)
  let parsed = null
  try {parsed = JSON.parse(raw)} catch {}
  const strict = !result.reason.startsWith('只接受含工单号')
  const matched = strict && parsed?.ticket===order.ticket
  const choice = matched ? parsed.choice : null
  const priority = matched ? parsed.priority : null
  const candidate = order.choices[choice-1]
  const hard = choice===0 || choice===null ? null : !!candidate?.eligible
  return {strict,matched,choice,priority,hard,
    priorityCorrect:finish==='stop' && priority===expected.priority,
    correct:finish==='stop' && priority===expected.priority && choice===expected.choice,
    review:result.status,reason:result.reason}
}

async function main() {
  const {values} = parseArgs({options:{engine:{type:'string'},models:{type:'string'},out:{type:'string'}}})
  if (!values.engine || !values.models || !values.out)
    throw Error('须指定 --engine 本地 llama-server 路径、--models 权重目录和 --out 新记录文件。')
  const engine = resolve(values.engine)
  const engineSha256 = await checksum(engine)
  const sourceSha256 = await checksum(new URL('./workorder.mjs',import.meta.url))
  const items = await questions()
  const out = await open(values.out,'wx')
  try {
    for (const [file,sha256] of models) {
      const model = join(resolve(values.models),file)
      if (await checksum(model)!==sha256) throw Error('权重摘要不匹配。')
      const alias = file.slice(0,-5)
      await runLocal(engine,model,alias,async()=>{
        for (const item of items) {
          const {id,board,order,expected} = item
          const started = new Date()
          const data = await call('/v1/chat/completions',{model:alias,...sampling,
            messages:[{role:'user',content:order.prompt}]})
          const result = data.choices?.[0]
          const raw = result?.message?.content??null
          const finish = result?.finish_reason??null
          const row = {time:started.toISOString(),model:file,sha256,engineSha256,sourceSha256,settings,sampling,
            id,board,options:order.options,feasible:order.feasible,ticket:order.ticket,
            prompt:order.prompt,promptSha256:await digest(order.prompt),raw,finish,
            inputTokens:data.usage?.prompt_tokens,outputTokens:data.usage?.completion_tokens,
            elapsedMs:Date.now()-started.getTime(),expected,...score(item,raw,finish)}
          await out.writeFile(JSON.stringify(row)+'\n')
          console.log(alias,id,row.finish,row.priority,row.choice,row.correct,row.review)
        }
      })
    }
  } finally {
    await out.close()
  }
}

export {questions,score}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(error=>{console.error(error.message);process.exitCode=1})
