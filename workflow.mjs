// The browser and CLI share this complete read-only input → card → scan path.
import {readBoard} from './eda.mjs'
import {parseCSV,writeCSV,validChannel,makeScan,readScan} from './scan.mjs'
import {buildCard,canRoute,verifyCard,recoverWiring,spacingIssues} from './card.mjs'
import {planCards,fitBudget,diagnoseCards,auditCards} from './planner.mjs'
import {resilientPlan} from './fallback.mjs'
import {resolveWiring,suggestBridge} from './resolve.mjs'
import {header40} from './mirror.mjs'

const requireThat=(b,reason)=>{if(!b) throw new Error(reason)}
const utf8=new TextEncoder()
export async function digest(value){
  const bytes=typeof value==='string'?utf8.encode(value):value
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), b=>b.toString(16).padStart(2,'0')).join('')
}
const num=n=>Number(n.toFixed(6))
export const faceLabels={top:'元件面',bottom:'背面'}
export const goals={auto:'自动选轮次',economy:'最多两轮',resilient:'优先排查单针失联',reference:'保留原来两轮',one:'只做一轮'}
export const letters='ABCDEFGH'
export const dirName=(i,id)=>'FP_'+id.slice(0,8).toUpperCase()+'_'+letters[i]

export async function openSource(file) {
  const {projectText,pcbText,pcbName}=file
  requireThat(typeof projectText==='string' && projectText.length<=5e6 &&
     typeof pcbText==='string'&&pcbText.length<=70e6,'请选择同一工程的索引和单板文件，索引上限 5 MB、PCB 约 70 MB')
  const board=readBoard(pcbText,{projectText,pcbName})
  requireThat(board.bound,'工程未绑定。核对工程清单、文件名及两个版本。')
  const projectHash=await digest(projectText), pcbHash=await digest(pcbText)
  const {name,uuid,version}=board
  const binding={name,uuid,version,pcbName,projectHash,pcbHash}
  const id=await digest(JSON.stringify(binding))
  return {board,binding,id}
}

export function exampleFile(which='four'){
  requireThat(which==='four'||which==='forty','样板编号无效')
  const four=which==='four'
  const points=four?[[7.62,-6.985],[22.86,-6.985],[7.62,-15.875],[22.86,-15.875]]
     .map(([x,y],i)=>({id:i+1,x,y})):header40()
  // Deterministic, editable demonstration inputs. No third-party boards or routing data.
  return buildCard(points,four?[[1,3],[2,4]]:[],{
    name:four?'Contact4':'Header40',seed:four?'cccc00000004':'cccc00000040',time:Date.UTC(2026,11,28)})
}

const mapColumns=['source','face','probe','channel','ref','pin','line','x_mm','y_mm','side','net','verified']
const safe=(v,prefix)=>prefix+':'+v
export function eligible(pad,face){
  return Object.hasOwn(faceLabels,face) && Number.isFinite(pad.x)&&Number.isFinite(pad.y)&&
    (pad.side===face||pad.side==='both')
}
export function pickRows(source,pads,fixed=[]){
  return pads.map((p,i)=>({key:p.key,channel:'CH'+String(i+1).padStart(2,'0'),verified:fixed.includes(i+1)}))
}
function mapRow(source,p,i,row,face){
  return ['sha256:'+source.id,face,i+1,row.channel,safe(p.ref,'ref'),safe(p.pin,'pin'),p.line,
    num(p.x),num(p.y),p.side,safe(p.net,'net'),row.verified?1:0]
}
export function selectedMirrorX(points) {
  const xs=points.map(p=>p.sourceX)
  return (Math.min(...xs)+Math.max(...xs))/2
}

function checkedPoints(source,rows,face) {
  requireThat(Object.hasOwn(faceLabels,face),'请选择接触面')
  requireThat(Array.isArray(rows)&&rows.length>=2&&rows.length<=64,'请选择 2 到 64 个能独立接触的焊盘')
  const ids=new Set(),channels=new Set()
  const byKey=new Map(source.board.pads.map(p=>[p.key,p]))
  const points=rows.map((r,i)=>{
    const p=byKey.get(r?.key)
    requireThat(p&&eligible(p,face),'第 '+(i+1)+' 针在所选接触面找不到可定位的焊盘')
    requireThat(!ids.has(r.key),'同一物理焊盘被用了两次')
    ids.add(r.key)
    requireThat(validChannel(r.channel),'第 '+(i+1)+' 针的通道名无效，请用 CH01 等通道名或正整数')
    const ch=r.channel.toLowerCase()
    requireThat(!channels.has(ch),'仪表通道重复，检查 '+r.channel)
    channels.add(ch)
    requireThat(typeof r.verified==='boolean','缺少独立核准状态')
    return {id:i+1,channel:r.channel,key:p.key,ref:p.ref,pin:p.pin,line:p.line,
      net:p.net,side:p.side,sourceX:num(p.x),sourceY:num(p.y),x:num(p.x),y:num(p.y),verified:r.verified}
  })
  // Looking at the solder side with the same top edge up. Preserve original
  // coordinates separately. Never claim this derived box is a mechanical datum.
  if(face==='bottom') {
    const opposite=2*selectedMirrorX(points)
    for(const p of points)p.x=num(opposite-p.sourceX)
  }
  return points
}
export function pinCSV(source,rows,face='top'){
  checkedPoints(source,rows,face)
  const byKey=new Map(source.board.pads.map(p=>[p.key,p]))
  return writeCSV([mapColumns,...rows.map((r,i)=>mapRow(source,byKey.get(r.key),i,r,face))])
}
export function parseMap(source,text,face='top'){
  requireThat(typeof text==='string'&&text.length<1e6,'针表过大或无效')
  const [headers,...entries]=parseCSV(text)
  requireThat(headers?.join('|')===mapColumns.join('|')&&headers.length===mapColumns.length,'请使用本工具的针表模板')
  const byLine=new Map(source.board.pads.map(p=>[p.line,p]))
  const rows=entries.map((row,i)=>{
    const [stamp,side,,channel,,,line,,,,,flag]=row
    requireThat(stamp==='sha256:'+source.id,'针表来自其他工程或不同版本，请重新选点')
    requireThat(side===face,'针表接触面不符，切换板面后请复核方向')
    const p=byLine.get(Number(line))
    requireThat(p&&eligible(p,face)&&['0','1'].includes(flag),'第 '+(i+2)+' 行针表的板面、行号或核准标记有误')
    const bind={key:p.key,channel,verified:flag==='1'}
    const expected=mapRow(source,p,i,bind,face)
    requireThat(row.length===expected.length&&expected.every((v,k)=>String(v)===row[k]),
      '第 '+(i+2)+' 行针位、来源或焊盘身份不符。请回到 PCB 重新选点')
    return bind
  })
  checkedPoints(source,rows,face)
  return rows
}

export async function design(source,rows,{face='top',goal='auto'}={}){
  requireThat(Object.hasOwn(goals,goal),'未识别的设计目标')
  const points=checkedPoints(source,rows,face)
  const fixed=points.filter(p=>p.verified).map(p=>p.id)
  const spacing=spacingIssues(points)
  if(spacing.length){
    const {ids,distance,required}=spacing[0]
    const labels=ids.map(i=>points[i-1].ref+'.'+points[i-1].pin)
    const error=Error(labels.join(' 和 ')+' 的中心距为 '+Number(distance.toFixed(6))+
      ' mm。自检板至少需要 '+Number(required.toFixed(6))+' mm。')
    error.spacing=spacing
    throw error
  }
  const options={canRoute,fixed}
  let proposed
  if(goal==='economy')proposed=fitBudget(points,options)
  else if(goal==='resilient')proposed=resilientPlan(points,options)
  else proposed=planCards(points,{...options,maxRounds:goal==='one'?1:goal==='reference'?2:3})
  const {rounds,audit,edit=null,tested=0}=proposed
  const sourceId=source.id
  const base={format:'fixture-proof-eda/1',sourceId,binding:source.binding,face,goal,points,fixed,rounds}
  const id=await planDigest(base)
  return {...base,id,audit,edit,tested,reason:proposed.reason||null}
}

export function planDigest({format,sourceId,binding,face,goal,points,fixed,rounds}){
  return digest(JSON.stringify({format,sourceId,binding,face,goal,points,fixed,rounds}))
}

export function makeCards(plan){
  requireThat(plan.rounds.length>0,'没有需要或能够生成的连线，不能导出空方案')
  return plan.rounds.map((pairs,i)=>{
    const name=dirName(i,plan.id), card=buildCard(plan.points,pairs,{name})
    const check=verifyCard(plan.points,pairs,card)
    requireThat(check.ok,name+' 回读失败。'+check.issues.join('，'))
    const board=readBoard(card.pcbText,card)
    requireThat(board.bound&&board.pads.length===plan.points.length&&plan.points.every(p=>{
      const pad=board.pads.find(x=>x.ref==='TP'+p.id&&x.pin==='1')
      return pad?.side==='top'&&Math.hypot(p.x-pad.x,p.y-pad.y)<.000002
    }),name+' 跨读取器复核失败')
    return card
  })
}

export function analyze(plan,text){
  return evaluateReadings(plan,readScan(plan,text))
}

// All callers must first validate each original CSV with readScan. Recompute
// from the complete history, never from the previously displayed answers.
export function evaluateReadings(plan,scan){
  if(!['complete','partial'].includes(scan.status))return {scan}
  const rounds=plan.rounds.slice(0,scan.readings.length)
  const opt={fixed:plan.fixed,canRoute}
  const single=diagnoseCards(plan.points,rounds,scan.readings,opt)
  const healthy=resolveWiring(plan.points,rounds,scan.readings,{...opt,allowLoss:false})
  const any=resolveWiring(plan.points,rounds,scan.readings,{...opt,allowLoss:true})
  // An ordinary later round may already contain the recommended pair.
  if(scan.status==='partial')single.next=null
  let next=null
  if(scan.status==='complete'&&any.status==='ambiguous'){
    next=rounds.length>=8?{status:'round-limit',pair:null}:
      suggestBridge(plan.points,rounds,scan.readings,{...opt,allowLoss:true})
  }
  return {scan,single,healthy,any,next}
}

export function expectedCSV(plan){
  const result=[['round','probe_a','channel_a','probe_b','channel_b','expected']]
  for(const [k,round]of plan.rounds.entries())
    for(const [a,b] of round)result.push([k+1,a,plan.points[a-1].channel,b,plan.points[b-1].channel,'通'])
  return writeCSV(result)
}

export async function exportPlan(source,rows,plan) {
  const {face,goal}=plan
  const rebuilt=await design(source,rows,{face,goal})
  requireThat(plan.id===rebuilt.id,'方案已过期，请重新设计')
  const cards=makeCards(rebuilt)
  const files=new Map([['pinmap.csv',pinCSV(source,rows,face)],['scan.csv',makeScan(rebuilt)],
    ['expected.csv',expectedCSV(rebuilt)]])
  const manifest=[]
  for(const [i,c] of cards.entries()){
    const prefix=dirName(i,rebuilt.id)+'/'
    files.set(prefix+c.projectName,c.projectText)
    files.set(prefix+'pcb/'+c.pcbName,c.pcbText)
    manifest.push({projectHash:await digest(c.projectText),pcbHash:await digest(c.pcbText)})
  }
  const {format,id,binding,points,fixed,rounds,audit,edit}=rebuilt
  const summary={format,id,binding,face,goal,points,fixed,rounds,manifest,edit,reason:rebuilt.reason,
    total:audit.total,detected:audit.detected,localized:audit.localized,
    missed:audit.missed,permutations:audit.permutations,witness:audit.witness,loss:audit.loss}
  files.set('plan.json',JSON.stringify(summary,null,2)+'\n')
  files.set('README.txt',readme(rebuilt))
  return files
}
function readme({id,binding,face}){
  return [
    '先验夹具 · 无源自检板方案', '方案编号 '+id,'','原板 '+binding.name+'   '+faceLabels[face],
    face==='top'?'顶面坐标按工程数据原点，X 向右、Y 向上。':'背面按所选点最左和最右 X 坐标的中线作左右翻转，Y 保持，详见 plan.json。',
    '定位坐标仅对应选中触点，不含原板机械基准。自检板为独立板，外形不等同于待测板。',
    '请核准板面、方向、接点、通道与自检板接法。取下待测板，切断电源。不要在带电板上跨接。',
    '按板上方案编号最后的 A、B、C 等字母顺序，每轮只换一块板。配套索引和 pcb 子目录要一起保留。',
    'scan.csv 留空待填。每对按两个方向记录，通填 1，断填 0，未测请留空。expected.csv 只列应通的线对。',
    '只有自检板的每条连线都已独立核准，才适合据此排查夹具。未验证制造、机械适配或实物性能。',
    '50 mil 顶层无孔圆焊盘，12 mil 直线，10 mil 铜边间距。交给制板前请用嘉立创 EDA 单独复核 DRC。',
    '记录含设计位号、网络名、坐标和仪表通道，请仅向获准人员分享。'
  ].join('\r\n')
}

function wiringError(plan, changes) {
  const rounds=plan.rounds.slice()
  for(const {round,actual} of changes)rounds[round]=actual
  const after=auditCards(plan.points,rounds,{fixed:plan.fixed,loss:false})
  const previous=new Set(plan.audit.missed.map(pair=>pair.join('-')))
  const newlyMissed=after.missed.filter(pair=>!previous.has(pair.join('-')))
  const first=changes[0]
  const difference=(xs,ys)=>xs.filter(([a,b])=>!ys.some(([x,y])=>a===x&&b===y||a===y&&b===x))
  for(const d of changes){
    d.missing=difference(d.expected,d.actual)
    d.extra=difference(d.actual,d.expected)
  }
  const describe=list=>list.slice(0,3).map(pair=>pair.join('–')).join('、')+(list.length>3?' 等':'')
  const issue=[first.missing.length?'少了 '+describe(first.missing):'',
    first.extra.length?'多了 '+describe(first.extra):''].filter(Boolean).join('，')
  const reason=newlyMissed.length?'照这套板验线，'+newlyMissed[0].join('、')+' 号针接反也会通过。':
    '接法已变，不能沿用这份复测表。'
  const message=letters[first.round]+' 板与计划不符，'+issue+'。'+reason
  return Object.assign(Error(message),{code:'WIRING_DIFF',difference:{
    changes,newlyMissed,detectedBefore:plan.audit.detected,detectedAfter:after.detected,
    total:after.total,permutationsBefore:plan.audit.permutations,permutationsAfter:after.permutations
  }})
}

// Reconstruct against the original input and pin map. Do not trust counters,
// user-editable answers or directories embedded in a saved report.
export async function verifyExport(source,files,{checkExtras=true}={}) {
  const get=key=>{const s=files.get(key);requireThat(typeof s==='string','缺少 '+key);return s}
  const meta=JSON.parse(get('plan.json'))
  const {face,goal}=meta
  const rows=parseMap(source,get('pinmap.csv'),face)
  const plan=await design(source,rows,{face,goal})
  requireThat(meta.id===plan.id,'方案 ID 不符，请核对工程、板面与轮次')
  requireThat(Array.isArray(meta.manifest)&&meta.manifest.length===plan.rounds.length&&plan.rounds.length>0,
    '工程轮数不符')
  for(const key of ['format','binding','points','fixed','rounds','edit'])
    requireThat(JSON.stringify(meta[key])===JSON.stringify(plan[key]),'方案字段不符 '+key)
  for(const key of ['total','detected','localized','missed','permutations','witness','loss'])
    requireThat(JSON.stringify(meta[key])===JSON.stringify(plan.audit[key]),'覆盖结果已变化 '+key)
  requireThat((meta.reason??null)===plan.reason,'方案解释与计算结果不符')
  requireThat(get('expected.csv')===expectedCSV(plan),'预期通断表与计算结果不符')
  const reports=[],changes=[]
  for(const [i,pairs] of plan.rounds.entries()){
    const name=dirName(i,plan.id), item=meta.manifest[i]
    const projectText=get(name+'/'+name+'.eprj3'), pcbText=get(name+'/pcb/'+name+'.epcb2')
    const card={projectText,pcbText,projectName:name+'.eprj3',pcbName:name+'.epcb2'}
    const result=verifyCard(plan.points,pairs,card)
    if(!result.ok){
      const actual=recoverWiring(plan.points,card)
      requireThat(actual!==null,name+' · '+result.issues.join('、'))
      changes.push({round:i,expected:pairs,actual})
      continue
    }
    requireThat(item.projectHash===await digest(projectText)&&item.pcbHash===await digest(pcbText),
      name+' 文件版本改变，需再次独立复核')
    reports.push({name,padCount:result.padCount,lineCount:result.lineCount})
  }
  if(changes.length)throw wiringError(plan,changes)
  if(!checkExtras)return {plan,reports}
  requireThat(get('README.txt')===readme(plan),'README.txt 与本轮导出说明不符，请保留原版并另存备注')
  const text=get('scan.csv')
  const scan=readScan(plan,text)
  requireThat(['incomplete','partial','complete'].includes(scan.status),
    'scan.csv 与本轮不符或有冲突。'+scan.issues.join('，'))
  const template=text===makeScan(plan)?'blank':scan.status
  return {plan,reports,template}
}
