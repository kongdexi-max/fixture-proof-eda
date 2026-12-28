// File-only CLI checks. A successful format report is not a live editor reading.
import {execFile} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {digest} from './workflow.mjs'

const defaultCLI=process.platform==='win32'?'C:/Program Files/lceda-pro/lceda-pro.exe':'lceda-pro'
export function assessFormat(raw) {
  if(raw?.ok!==true)throw Error(raw?.error?.message||'嘉立创 CLI 未执行格式检查')
  const v=raw.value
  if(!v?.summary||!Number.isInteger(v.summary.error)||!Array.isArray(v.docs))throw Error('格式检查未返回文档和错误计数')
  const {error,warning,info,byCode}=v.summary
  const pcb=v.docs.filter(d=>d.docType==='PCB'&&!d.deleted)
  const ok=v.ok===true&&error===0&&pcb.length===1&&Boolean(pcb[0].uuid)
  return {ok,error,warning,info,byCode,uuid:pcb[0]?.uuid,records:v.input?.records,
    problems:v.problems?.slice(0,8).map(({fileLine,line,code,severity})=>({line:fileLine ?? line,code,severity}))}
}
export async function checkFormat(path,{cli=defaultCLI,uuid,hash}={}){
  const name=resolve(path)
  const before=await digest(await readFile(name))
  if(hash&&hash!==before)throw Error('文件在格式检查前已变化')
  const raw=await new Promise((yes,no)=>{
    execFile(cli,['format','validate','--file',name,'--max-problems','25'],
      {encoding:'utf8',windowsHide:true,maxBuffer:16*1024*1024,timeout:40000},(err,out)=>{
        if(err?.code==='ENOENT')return no(Error('未找到嘉立创专业版，请使用 --cli 指定官方可执行文件'))
        if(err?.killed)return no(Error('嘉立创格式检查超时'))
        try{const obj=JSON.parse(out);if(err&&obj?.value?.ok!==false)throw err;yes(obj)}
        catch{no(Error('官方 CLI 没有返回可核验的格式报告'))}
      })
  })
  const result=assessFormat(raw)
  if(uuid&&uuid!==result.uuid)throw Error('格式检查所见的 PCB 文档与工程不符')
  if(before!==await digest(await readFile(name)))throw Error('文件在格式检查过程中已变化')
  return {...result,sha256:before}
}
