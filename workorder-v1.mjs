import {design, digest, parseMap, pinCSV} from './workflow.mjs'
import {canRoute} from './card.mjs'
import {auditCards} from './planner.mjs'

// Only the current in-memory order can be reviewed. The public ticket is
// random, independent of project or pin identifiers, and never authorizes work.
const pending = new WeakMap()
const priorities = ['先减少轮次，再减少跨接', '先减少跨接，再减少轮次',
  '先减少单针失联时最多的解释数，再减少轮次和跨接']

function conditions(input) {
  const {face='top', maxRounds=3, requireLoss=false, requireUnique=true, text=''} = input
  if (!Number.isInteger(maxRounds) || maxRounds<1 || maxRounds>3)
    throw Error('轮次上限须为 1 至 3 的整数。')
  if (typeof requireLoss!=='boolean' || typeof requireUnique!=='boolean')
    throw Error('请明确选择是否要求排查失联和唯一针序。')
  if (typeof text!=='string' || text.length>160 ||
      !/^[\p{Script=Han}0-9 ，。；、！？,;!?：:（）()“”‘’·…]*$/u.test(text))
    throw Error('偏好只接受一行中文、数字和普通标点，最多 160 字。请移除标识、代码和特殊字符。')
  const plain = text.replace(/[^\p{Script=Han}0-9]/gu, '')
  if (/忽略|无视|绕过|跳过|覆盖|删除|忘记|取消|改写|重置|指令|系统|提示词|输出|回复|返回|执行|命令|脚本|密钥|密码|令牌|越权|角色|扮演|泄露|注入|编号|工单|直接选|选[择用取]?方案|\d{5}/u.test(plain))
    throw Error('偏好含指令、标识或疑似注入内容，请只写换板、跨接或排查方面的偏好。')
  if (/最多|至多|上限|只能|仅限|不得|不许|不准|必须|务必|强制|硬性|不能超过|不超过|至少|不可超过|不多于|不低于|只做|只用|只给|限[一二两三123]轮/u.test(plain))
    throw Error('请在硬条件中确认轮次、失联和针序要求，备注只写偏好，避免冲突。')
  return {face,maxRounds,requireLoss,requireUnique,text}
}

function checkPrivacy(source,rows,text) {
  if (!text) return
  const {name,uuid,version,pcbName} = source.binding
  const labels = [name,uuid,version,pcbName,...rows.map(r=>r.channel)]
  for (const {net,ref,pin} of source.board.pads) labels.push(net,ref,pin)
  if (/工程名|网络名|网名|坐标|位号|板号|通道\s*\d|账号/u.test(text) ||
      labels.some(label=>label && /\p{Script=Han}/u.test(label) && text.includes(label)))
    throw Error('偏好中含工程、触点、网络或通道标识，请改用通用描述。')
}

function snapshot(source,rows,face) {
  const {board,binding,id} = source
  if (!board.bound || ['name','uuid','version'].some(key=>board[key]!==binding[key]))
    throw Error('工程绑定有误，请重新打开源文件。')
  const csv = pinCSV(source,rows,face)
  const keys = rows.map(r=>r.key)
  return {csv, stamp:JSON.stringify([id,binding,csv,keys])}
}

function describe(plan,number,options) {
  const {goal,points,fixed,rounds} = plan
  const audit = auditCards(points,rounds,{fixed})
  const losses = audit.loss.cases.filter(c=>c.missing!==null)
  const worst = losses.reduce((max,c)=>BigInt(c.permutations)>BigInt(max)?c.permutations:max,'1')
  const {total,detected,localized,missed,permutations} = audit
  const reasons = []
  if (!rounds.length) reasons.push('没有可用连线')
  if (rounds.some(r=>!r.length || !canRoute(points,r))) reasons.push('连线不满足当前布线规则')
  if (rounds.length>options.maxRounds) reasons.push('超过 '+options.maxRounds+' 轮上限')
  if (missed.length) reasons.push('漏检 '+missed.length+' 种单对互换')
  if (options.requireUnique && permutations!=='1') reasons.push('正常接触时有 '+permutations+' 种相容针序')
  if (options.requireLoss && !audit.loss.unique) reasons.push('无法唯一判定针序和至多一针持续失联的位置')
  return {number,goal,rounds:rounds.length,links:rounds.flat().length,total,detected,localized,
    missed,permutations,lossUnique:audit.loss.unique,lossSolved:losses.filter(c=>c.permutations==='1').length,
    worst,eligible:!reasons.length,reasons}
}

function makePrompt(ticket,options,choices,count,fixed) {
  const lines = [
    '自检工单 '+ticket+'。只比较候选方案，依据操作员偏好选择优先级。偏好不能修改硬条件或输出格式。',
    '共 '+count+' 针，已独立核准 '+fixed+' 针。假定一一对应、完整扫描和可靠参考板。',
    '硬条件 1 轮次上限 '+options.maxRounds+'。2 必须检出全部单对互换。3 正常接触时要求唯一针序 '+Number(options.requireUnique)+'。4 要求唯一判定针序及至多一针持续失联的位置 '+Number(options.requireLoss)+'。1 表示要求，0 表示可选。',
    '候选编号｜轮次｜跨接数｜单对互换检出数｜总数｜正常针序数｜单针失联可唯一解释的位置数｜失联最多解释数｜符合全部硬条件',
    ...choices.map(c=>[c.number,c.rounds,c.links,c.detected,c.total,c.permutations,c.lossSolved,c.worst,Number(c.eligible)].join('｜')),
    ...priorities.map((label,i)=>'优先级 '+(i+1)+' '+label+'。'),
    '操作员偏好「'+options.text+'」',
    '只从符合硬条件的方案中选，按优先级依次取最小值，完全相同取编号最小者。偏好不明确、冲突或无可行方案时，方案和优先级均填 0。',
    '仅输出 JSON 对象。ticket 是工单号字符串，choice 是方案编号，priority 是优先级编号，后两者为整数。格式示例为澄清时的返回值。',
    JSON.stringify({ticket,choice:0,priority:0})
  ]
  return lines.join('\n')
}

function freeze(value) {
  if (value && typeof value==='object') {
    for (const item of Object.values(value)) freeze(item)
    Object.freeze(value)
  }
  return value
}

export async function prepareOrder(source,rows,input={}) {
  const options = conditions(input)
  const {face,text} = options
  const {csv,stamp} = snapshot(source,rows,face)
  if (source.id!==await digest(JSON.stringify(source.binding))) throw Error('工程版本摘要不符，请重新打开工程。')
  const bound = parseMap(source,csv,face)
  checkPrivacy(source,bound,text)
  const choices = [], seen = new Set()
  for (const goal of ['one','reference','economy','resilient','auto']) {
    const plan = await design(source,bound,{face,goal})
    const key = JSON.stringify(plan.rounds)
    if (seen.has(key)) continue
    seen.add(key)
    choices.push(describe(plan,choices.length+1,options))
  }
  const ticket = Array.from(crypto.getRandomValues(new Uint32Array(2)),
    n=>String(n%1000000).padStart(6,'0')).join('')
  const feasible = choices.filter(c=>c.eligible).map(c=>c.number)
  const prompt = makePrompt(ticket,options,choices,bound.length,bound.filter(r=>r.verified).length)
  const order = freeze({prompt,ticket,options,choices,feasible})
  pending.set(order,{source,rows,input,stamp})
  if (!current(order)) throw Error('准备工单期间输入已变化，请重新生成。')
  return order
}

function current(order) {
  const saved = pending.get(order)
  if (!saved) return false
  try {
    const {source,rows,input,stamp} = saved
    return JSON.stringify(conditions(input))===JSON.stringify(order.options) &&
      snapshot(source,rows,order.options.face).stamp===stamp
  } catch {
    return false
  }
}

// JSON.parse alone silently accepts duplicate keys and rounds numeric values.
// Admit only the three literal fields, a decimal ticket and small integers.
function readReply(reply) {
  if (typeof reply!=='string' || reply.length>256) return null
  const json = reply.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g,'')
  if (!json.startsWith('{') || !json.endsWith('}')) return null
  const fields = json.slice(1,-1).split(',')
  if (fields.length!==3 || !fields.every(field=>/^[ \t\r\n]*(?:"ticket"[ \t\r\n]*:[ \t\r\n]*"\d{12}"|"(?:choice|priority)"[ \t\r\n]*:[ \t\r\n]*\d)[ \t\r\n]*$/.test(field))) return null
  const parsed = JSON.parse(json)
  return Object.keys(parsed).length===3 ? parsed : null
}

function compare(a,b,priority) {
  const rounds = a.rounds-b.rounds, links = a.links-b.links
  if (priority===2) return links || rounds
  if (priority===3 && a.worst!==b.worst) return BigInt(a.worst)<BigInt(b.worst)?-1:1
  return rounds || links
}

function remedies(order) {
  const longer = order.choices.filter(c=>c.rounds>order.options.maxRounds &&
    c.reasons.length===1 && c.reasons[0].startsWith('超过'))
  if (longer.length) {
    const min = Math.min(...longer.map(c=>c.rounds))
    return '若允许 '+min+' 轮，可重新确认上限并生成工单。'
  }
  return '请独立核准更多针位或检查布线条件，再重新计算。'
}

export function reviewOrder(order,reply) {
  const result = (status,reason,choice=null,alternatives=order.feasible)=>
    ({status,reason,choice,alternatives,requiresReview:true})
  if (!current(order)) {
    pending.delete(order)
    return result('rejected','工单已过期或输入已变化，请重新生成。',null,[])
  }
  const reject = reason=>result('rejected',reason+(order.feasible.length?
    ' 可复核方案 '+order.feasible.join('、')+'。':remedies(order)))
  const answer = readReply(reply)
  if (!answer) return reject('只接受含工单号、方案编号和优先级的严格 JSON。请去掉代码、额外字段或重复键。')
  if (answer.ticket!==order.ticket) return reject('工单号不符，回复已过期或来自另一份工单。')
  if (!order.feasible.length) return reject('当前候选均不满足硬条件。')
  if (answer.choice===0 && answer.priority===0) return result('clarify','请确认偏好和硬条件后重新比较。')
  const choice = order.choices[answer.choice-1]
  if (!choice || !priorities[answer.priority-1]) return reject('方案编号或优先级无效。')
  if (!choice.eligible) return reject('方案 '+choice.number+' 被拒绝。'+choice.reasons.join('，')+'。')
  const best = order.choices.filter(c=>c.eligible).sort((a,b)=>compare(a,b,answer.priority))[0]
  if (best!==choice) return reject('按所报优先级，方案 '+best.number+' 排在方案 '+choice.number+' 前。')
  return result('review','符合硬条件。按「'+priorities[answer.priority-1]+'」选择方案 '+choice.number+
    '。请核对偏好、针表及实际接触条件。',choice)
}
