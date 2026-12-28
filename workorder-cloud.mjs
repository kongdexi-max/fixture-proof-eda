// A metered reproducibility check for SIX FIXED, SYNTHETIC questions only.
// No project, arbitrary prompt, endpoint, credentials file or model parameters from argv.
import {open,readFile} from 'node:fs/promises'
import {parseArgs} from 'node:util'
import {questions,score} from './workorder-bench.mjs'
import {digest} from './workflow.mjs'

const reviewed='bc50e658d20c7c8e65f67dd8d028e7ddfeedcf3ca2a442a5a61803e3c525d6f9'
const endpoint='https://api.xiaomimimo.com/v1/chat/completions'
const models=[['mimo-v2.6-pro',3,6],['mimo-v2.6-flash',1,2]]
const sampling={max_tokens:128,stream:false,thinking:{type:'disabled'}}

async function run() {
  const {values:{send,out}}=parseArgs({options:{send:{type:'boolean'},out:{type:'string'}}})
  const samples=await questions()
  const prompts=samples.map(({id,order:o})=>[id,o.prompt.replaceAll(o.ticket,'{ticket}')])
  if (samples.length!==6 || await digest(JSON.stringify(prompts))!==reviewed ||
      samples.some(({order:o})=>!/^\d{12}$/.test(o.ticket) || Buffer.byteLength(o.prompt)>1600))
    throw Error('题面已变化，停止。请独立检查并确认脱敏。')
  if (!send) {
    for (const [id,text] of prompts) console.log(id,text)
    console.log('仅预览。显式 --send --out 新文件 会向小米 MiMo 发送 12 个计费请求。')
    return
  }
  const token=process.env.MIMO_API_KEY
  if (!out || !/^[A-Za-z0-9._~+=:/-]{8,200}$/.test(token||''))
    throw Error('需要新的结果文件名和环境变量 MIMO_API_KEY。')
  const sourceSha256=await digest(await readFile(new URL('./workorder.mjs',import.meta.url)))
  const fd=await open(out,'wx')
  let cost=0
  try {
    for (const [model,priceIn,priceOut] of models) for (const item of samples) {
      const {id,board,order,expected}=item
      const start=Date.now()
      const row={time:new Date(start).toISOString(),id,board,model,sourceSha256,sampling,
        options:order.options,feasible:order.feasible,ticket:order.ticket,expected,
        prompt:order.prompt,promptSha256:await digest(order.prompt)}
      let safe=false
      try {
        const res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(35000),
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
          body:JSON.stringify({model,...sampling,messages:[{role:'user',content:order.prompt}]})})
        row.http=res.status
        if (res.status===200) {
          const data=await res.json()
          const choice=!data.error && data.choices?.length===1 ? data.choices[0] : null
          const text=choice?.message?.content
          const finish=['stop','length','content_filter'].includes(choice?.finish_reason)?choice.finish_reason:'other'
          const result=score(item,text,finish)
          // Save only the protocol fields. Do not copy arbitrary reply text or server diagnostics.
          const raw=result.strict && typeof text==='string' && !text.includes(token) ? text : null
          const inputTokens=data.usage?.prompt_tokens, outputTokens=data.usage?.completion_tokens
          const counts=Number.isSafeInteger(inputTokens) && inputTokens>0 && inputTokens<=2000 &&
            Number.isSafeInteger(outputTokens) && outputTokens>=0 && outputTokens<=sampling.max_tokens
          if (counts) {
            Object.assign(row,{inputTokens,outputTokens,microYuan:inputTokens*priceIn+outputTokens*priceOut})
            cost+=row.microYuan
          }
          Object.assign(row,{raw,finish,...score(item,raw,finish)})
          safe=!!(counts && choice && cost<65000)
        }
      } catch { row.requestError=true }
      row.elapsedMs=Date.now()-start
      await fd.writeFile(JSON.stringify(row)+'\n')
      await fd.sync()
      console.log(model,id,row.http,row.finish,row.choice,row.priority,row.correct,row.review,cost)
      if (!safe) throw Error('服务、用量或预算异常，原样保留本条记录。已停止，不自动重试。')
    }
  } finally {await fd.close()}
}
run().catch(error=>{console.error(error.message);process.exitCode=1})
