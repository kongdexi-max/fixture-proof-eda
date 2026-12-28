// Local folder projects, shared by CLI and the temporary desktop link.
import {readFile,stat,realpath} from 'node:fs/promises'
import {dirname,join,basename,relative,isAbsolute,sep} from 'node:path'
import {listBoards} from './eda.mjs'
import {openSource} from './workflow.mjs'

const need=(ok,msg)=>{if(!ok)throw Error(msg)}
export async function read(path,limit=72e6) {
  need(typeof path==='string'&&path.length>0,'缺少文件路径')
  const st=await stat(path)
  need(st.isFile()&&st.size<=limit,'文件过大或不是普通文件 '+basename(path))
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await readFile(path))
}
export const outside=(base,target)=>{
  const part=relative(base,target)
  return isAbsolute(part)||part==='..'||part.startsWith('..'+sep)
}
export async function openProject(path,pcb,choose) {
  need(typeof path==='string'&&/\.eprj3$/i.test(path),'请选择 .eprj3 工程索引')
  path=await realpath(path)
  const projectText=await read(path,5e6), choices=listBoards(projectText)
  if(choices.length>1&&!pcb&&choose)pcb=await choose(choices,path)
  if(choices.length!==1&&!pcb)throw Error('用 --pcb 选择一块板。可选 '+choices.map(c=>c.file).join('、'))
  const choice=choices.find(c=>c.file===(pcb||choices[0]?.file))
  need(choice&&!/[<>:"/\\|?*\x00-\x1f]/.test(choice.file),'文件名不在工程内或不能安全读取')
  const pcbPath=await realpath(join(dirname(path),'pcb',choice.file))
  need(!outside(dirname(path),pcbPath),'引用的板文件不在工程目录内')
  const pcbText=await read(pcbPath)
  return {...await openSource({projectText,pcbName:choice.file,pcbText}),path,pcbPath,projectText,pcbText}
}
