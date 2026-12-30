// Explicit, short-lived link to ONE saved local PCB and ONE already open session.
// The page cannot send executable code, paths, session IDs or CLI arguments.
import {createServer} from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {win32} from 'node:path'
import {command,inspectEditor,activeBoard,locatePad,readEditorSelection} from './editor.mjs'
import {openProject} from './project-reader.mjs'

const check=(v,m)=>{if(!v)throw Error(m)}
const equalPath=(a,b)=>typeof a==='string'&&typeof b==='string'&&
  win32.normalize(a).toLowerCase()===win32.normalize(b).toLowerCase()
const token=()=>randomBytes(32).toString('hex')
const changed='工程文件已变更。请保存并重新启动本机联动。'

export async function bindEditor({path,pcb,session,current=false},run=command,load=openProject){
  const state=await inspectEditor(run)
  check(state.ok,state.issues.join('。'))
  let initial
  if(current){
    check(path===undefined&&session===undefined,'--current 不与路径或会话号混用')
    const candidates=state.sessions.filter(s=>s?.headless===false&&s.status==='alive'&&s.path)
    check(candidates.length===1&&/^[a-z]:[\\/].+\.eprj3$/i.test(candidates[0].path),
      '请在嘉立创专业版中只打开一份本地文件夹工程，选中 PCB 器件。多个工程请用 node link.mjs 指定路径。')
    initial=candidates[0].path
  }
  function selectedSession(file){
    const active=state.sessions.filter(s=>s.status==='alive'&&equalPath(s.path,file)&&
      (session===undefined?s.headless===false:String(s.sessionId)===String(session)))
    check(active.length===1,'请先用专业版打开这份本地工程和目标 PCB。有多个会话时，用 --session 指定其中一个。')
    return {...active[0]}
  }
  let expectedDocument
  const source=await load(current?initial:path,pcb,async(choices,file)=>{
    const chosen=selectedSession(file)
    expectedDocument=await activeBoard(chosen.sessionId,run)
    const items=choices.filter(c=>c.uuid===expectedDocument.uuid&&c.name===expectedDocument.name)
    check(items.length===1,'当前 PCB 与工程清单不符，请保存并核对工程。')
    return items[0].file
  })
  const {board}=source
  const start=selectedSession(source.path)
  check(Number.isSafeInteger(start.renderId)&&start.renderId>0,'当前客户端未返回渲染实例，请核对版本')
  const assertSession=s=>check(s&&['sessionId','renderId','origin','mode','headless','status'].every(k=>s[k]===start[k])
    &&equalPath(s.path,start.path),'已打开的会话发生变化，请重新启动联动')
  const options={board,session:start.sessionId,projectPath:source.path,expectedDocument,assertSession}
  async function unchanged(){
    let now
    try{now=await load(source.path,source.binding.pcbName)}catch{throw Error(changed)}
    check(now.id===source.id&&equalPath(now.path,source.path)&&equalPath(now.pcbPath,source.pcbPath),changed)
  }
  let last=null, busy=false, uncertain=false
  async function dispatch(input){
    check(!uncertain,'上一次桌面命令超时，请先确认编辑器状态并重新建立联动')
    check(!busy,'上一步仍在执行，请稍候')
    busy=true
    try{
      check(input&&typeof input==='object'&&!Array.isArray(input),'请求格式错误')
      if(input.action==='read'&&Object.keys(input).length===1){
        last=null
        await unchanged()
        const {selection,document,pads}=await readEditorSelection(options,run)
        check(pads.length>0,'请在编辑器中选中器件或独立测试焊盘')
        await unchanged()
        last={id:token(),document,pads}
        return {id:last.id,selection,projectText:source.projectText,pcbText:source.pcbText,
          pcbName:source.binding.pcbName,sourceId:source.id}
      }
      check(input.action==='locate'&&Object.keys(input).length===3&&typeof input.key==='string'&&
        last&&last.id===input.id,'请重新读取当前选区')
      const pad=last.pads.find(p=>p.key===input.key)
      check(pad,'仅能定位上次读入的器件焊盘')
      await unchanged()
      const result=await locatePad({...options,expectedDocument:last.document,pad,select:true,preview:true},run)
      await unchanged()
      return {id:last.id,key:pad.key,ref:result.pad.ref,pin:result.pad.pin,selected:result.selected,
        framed:result.framed,viewport:result.viewport,image:result.image}
    }catch(e){
      if(e?.code==='REQUEST_TIMEOUT')uncertain=true
      throw e
    }finally{busy=false}
  }
  return {name:board.name,dispatch}
}

export async function serveLink({dispatch,html,idleMs=30*60_000}){
  if(!html)html=await readFile(new URL('./dist/index.html',import.meta.url),'utf8').catch(()=>{
    throw Error('请先运行 npm ci 和 npm run build，生成本机工作台。')
  })
  const scripts=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  check(scripts.length===1&&html.includes('data-local-link'),'请重新运行 npm run build，使用当前版本的离线页面')
  const hash=createHash('sha256').update(scripts[0][1].replace(/\r\n?/g,'\n')).digest('base64')
  const csp="default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; "+
    "img-src data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
  const secret=token()
  let authority,expiry,closing=false
  const server=createServer({requestTimeout:10000,headersTimeout:6000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('Content-Security-Policy',csp)
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    const json=(status,v)=>res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'}).end(JSON.stringify(v))
    if(closing||req.headers.host!==authority)return json(403,{ok:false})
    if(req.method==='GET'&&req.url==='/')
      return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html)
    if(req.method!=='POST'||req.url!=='/selection')return json(404,{ok:false})
    if(req.headers.origin!=='http://'+authority||req.headers['content-type']!=='application/json'||
      req.headers['x-fixture-link']!==secret)return json(403,{ok:false})
    try{
      const chunks=[]
      let length=0
      for await(const part of req){
        length+=part.length
        if(length>4096)return json(413,{ok:false})
        chunks.push(part)
      }
      const request=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      expiry.refresh()
      const result=await dispatch(request)
      json(200,{ok:true,result})
    }catch(e){json(400,{ok:false,message:e instanceof Error?e.message:'读取失败'})}
  })
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(0,'127.0.0.1',resolve)
  })
  authority='127.0.0.1:'+server.address().port
  function close(){
    if(closing)return
    closing=true
    clearTimeout(expiry)
    server.close()
  }
  expiry=setTimeout(close,idleMs)
  return {url:'http://'+authority+'/#local='+secret,close}
}
