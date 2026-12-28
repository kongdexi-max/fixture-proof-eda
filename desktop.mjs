// Explicit desktop acceptance for verified, private copies of our reference cards.
// Never use the original product PCB as an open target. This module is Node-only.
import {win32} from 'node:path'
import {command,verifyEditorCard} from './editor.mjs'

function check(value,message){ if(!value)throw Error(message) }
const same=(a,b)=>typeof a==='string'&&typeof b==='string'&&
  win32.normalize(a).toLowerCase()===win32.normalize(b).toLowerCase()

async function call(run,args){
  const reply=await run(args)
  if(reply?.ok!==true)throw Object.assign(Error(reply?.error?.message||'桌面命令失败 '+args[0]),{code:reply?.error?.code})
  return reply.value
}

// Standalone code for the signed editor's command space. Project values are
// arguments, never JavaScript. An alive session can precede the project tree.
async function openBoard(eda,args){
  const stop=Date.now()+22000
  let all
  do {
    if (await eda.dmt_Project.waitForReady(undefined,4000)===true) {
      all=await eda.dmt_Pcb.getAllPcbsInfo()
      if(Array.isArray(all)&&all.length)break
    }
    await new Promise(done=>setTimeout(done,250))
  } while(Date.now()<stop)
  if(!Array.isArray(all)||all.length!==1||all[0].uuid!==args.uuid||all[0].name!==args.name)
    throw Error('副本中的 PCB 未就绪，或名称、板号、数量不符')
  const control=eda.dmt_EditorControl
  const active=await eda.dmt_SelectControl.getCurrentDocumentInfo()
  const tab=active?.uuid===args.uuid&&active.tabId||await control.openDocument(args.uuid)
  if(!tab||await control.activateDocument(tab)!==true||await control.waitForDocumentReady(tab,25000)!==true)
    throw Error('无法激活自检板 PCB')
  const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo()
  const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
  if(doc?.tabId!==tab||doc.documentType!==3||doc.uuid!==args.uuid||
     pcb?.name!==args.name||pcb.uuid!==args.uuid||!pcb.parentProjectUuid)
    throw Error('当前画布与副本不一致')
  return {uuid:pcb.uuid,tabId:tab,projectId:pcb.parentProjectUuid}
}

async function inspectBoard(eda,args){
  const ensure=async()=>{
    const doc=await eda.dmt_SelectControl.getCurrentDocumentInfo()
    const pcb=await eda.dmt_Pcb.getCurrentPcbInfo()
    if(doc?.tabId!==args.tabId||doc.documentType!==3||doc.uuid!==args.uuid||
      pcb?.uuid!==args.uuid||pcb.name!==args.name||pcb.parentProjectUuid!==args.projectId)
      throw Error('检查过程中工程或当前画布发生变化')
  }
  await ensure()
  const drc=await eda.pcb_Drc.checkDetailed({includeGroups:true})
  await ensure()
  let png=null
  if(args.image){
    const ctrl=eda.dmt_EditorControl
    if(!await ctrl.zoomToAllPrimitives(args.tabId))throw Error('未能定位副本画布')
    await new Promise(done=>setTimeout(done,500))
    const image=await ctrl.getCurrentRenderedAreaImage(args.tabId)
    if(!image||!image.size||image.size>4*1024*1024||image.type!=='image/png')throw Error('画布未返回可保存的 PNG')
    const bytes=new Uint8Array(await image.arrayBuffer())
    let data=''
    for(let i=0;i<bytes.length;i+=8192)data+=String.fromCharCode(...bytes.subarray(i,i+8192))
    png=btoa(data)
    await ensure()
  }
  return {drc,png,uuid:args.uuid,tabId:args.tabId}
}

export function detailedResult(drc){
  const {state,totalCount,failedItems,violations,checkedAt,groups}=drc||{}
  check(['passed','failed'].includes(state)&&Number.isInteger(totalCount)&&totalCount>=0&&
    failedItems===0&&Array.isArray(violations)&&violations.length===totalCount&&
    Number.isSafeInteger(checkedAt)&&checkedAt>0&&Array.isArray(groups)&&groups.length>0&&
    groups.every(v=>v&&typeof v.name==='string'&&Number.isSafeInteger(v.count)&&v.count>=0)&&
    new Set(groups.map(g=>g.name)).size===groups.length&&groups.every(g=>g.name.trim())&&
    (totalCount>0)===groups.some(v=>v.count>0)&&
    (state==='passed')===(totalCount===0),'DRC 未完整执行或结果矛盾，不能判定通过')
  return {state,totalCount,failedItems,checkedAt,groups:groups.map(({name,count})=>({name,count})),
    violations:violations.map(({errorType,layerIds,position,ruleName})=>({errorType,layerIds,position,ruleName}))}
}

// Opens a new hidden offline editor only for the caller's fresh export copy.
// Protect both the user's visible session and other jobs, including on error.
export async function acceptDesktopCopy({projectPath,board,pairs,image=false},run=command){
  check(board?.bound===true&&/^FP_[0-9A-F]{8}_[A-H]$/.test(board.name)&&
    /^[a-z]:[\\/]/i.test(projectPath)&&win32.basename(projectPath)===board.name+'.eprj3'&&
    win32.basename(win32.dirname(projectPath))===board.name,'只允许独立自检板工程副本')
  const sessions=async()=>{
    const list=await call(run,['session','list'])
    check(Array.isArray(list),'无法确定当前会话')
    return list
  }
  const before=(await sessions()).map(({path,sessionId})=>({path,sessionId}))
  check(!before.some(s=>same(s.path,projectPath)),'副本已打开，请先核对已有会话')
  let opened
  try{
    opened=await call(run,['open','--path',projectPath,'--headless','--mode','offline'])
  }catch(e){throw Object.assign(e,{copy:projectPath})}
  const session=String(opened?.sessionId??'')
  const ownerError=message=>Object.assign(Error(message),{copy:projectPath,sessionId:session})
  const owned=s=>s?.headless===true&&String(s.sessionId)===session&&
    s.renderId===opened?.renderId&&
    String(s.mode).toLowerCase()==='offline'&&same(s.path,projectPath)
  if(!/^[a-z0-9][a-z0-9_-]*$/i.test(session)||!owned(opened)||
    !Number.isSafeInteger(opened.renderId)||opened.renderId<=0||before.some(s=>String(s.sessionId)===session))
    throw ownerError('新会话身份不明，请核对客户端，未自动选择或关闭')
  let lost=false
  const assertSession=s=>{
    if(lost||!owned(s)||s.origin!=='cli'||s.status!=='alive'){
      lost=true
      throw ownerError('副本会话已变化，停止操作，请手动核对')
    }
  }
  const guard=async()=>{
    const now=(await sessions()).filter(s=>String(s.sessionId)===session)
    assertSession(now.length===1?now[0]:null)
  }
  const invoke=async(fn,args)=>{
    await guard()
    return call(run,['invoke','--session',session,'--timeout','78000',
      '--code','return await ('+fn.toString()+')(eda, __CLI__.args)','--args',JSON.stringify(args)])
  }
  const {uuid,name}=board
  let result,failure
  try {
    const doctor=await call(run,['doctor'])
    check(doctor?.connected===true&&doctor.versionMatch===true&&doctor.bridgeVersion,'编辑器连接或版本核对失败')
    const doc=await invoke(openBoard,{uuid,name})
    check(doc?.uuid===uuid&&doc.tabId&&doc.projectId,'未确认打开目标 PCB')
    const read=await verifyEditorCard({session,projectPath,board,pairs,assertSession},run)
    check(read.document.tabId===doc.tabId&&read.document.projectId===doc.projectId,'回读期间 PCB 被切换')
    const state=await invoke(inspectBoard,{uuid,name,tabId:doc.tabId,projectId:doc.projectId,image})
    check(state?.uuid===uuid&&state.tabId===doc.tabId,'DRC 回执不属于此画布')
    const drc=detailedResult(state.drc)
    let picture
    if(image){
      picture=Buffer.from(state.png||'','base64')
      check(picture.length>44&&picture.length<=4*1024*1024&&
        picture.subarray(0,16).toString('hex')==='89504e470d0a1a0a0000000d49484452'&&
        picture.readUInt32BE(16)>0&&picture.readUInt32BE(20)>0&&
        picture.subarray(-12).toString('hex')==='0000000049454e44ae426082','画布数据格式不符')
    }
    const {padCount,inventoryCount,lineCount,lines,pads}=read
    result={name,uuid,version:doctor.bridgeVersion,padCount,inventoryCount,lineCount,pairs:read.pairs,
      pads,lines,drc,picture,ok:drc.state==='passed'}
  }catch(e){failure=e}
  if(lost||failure?.code==='REQUEST_TIMEOUT')
    throw Object.assign(failure,{copy:projectPath,sessionId:session})
  try{
    await guard()
    const receipt=await call(run,['session','close','--session',session])
    check(receipt?.status==='closed'&&receipt.headless===true&&String(receipt.sessionId)===session,
      '后台会话的关闭回执不符')
  }catch(e){
    const err=ownerError((failure?failure.message+'。':'')+e.message+'。请核对自检板副本的后台会话。')
    throw Object.assign(err,{code:e.code})
  }
  if(failure)throw failure
  return result
}
