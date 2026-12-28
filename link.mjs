#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {execFile} from 'node:child_process'
import {bindEditor,serveLink} from './desk-link.mjs'

const usage=`先验夹具 · 连接已打开的嘉立创 EDA 专业版
  node link.mjs --current [--open]
  node link.mjs <工程.eprj3> [--pcb 板名.epcb2] [--session 会话号]

--current 只接受唯一可见的本地工程。--open 在 Windows 上打开默认浏览器。

先 npm ci 和 npm run build。保存本地工程，打开 PCB，选中完整器件。
用本机浏览器打开命令给出的临时网址，点“读取嘉立创选区”。
点“在嘉立创定位”才移动视野并更改选区。不会保存、改图或关闭编辑器。`
async function run(){
  const {values,positionals}=parseArgs({allowPositionals:true,options:{
    pcb:{type:'string'},session:{type:'string'},help:{type:'boolean'},current:{type:'boolean'},open:{type:'boolean'}
  }})
  if(values.help||(!values.current&&!positionals.length)){console.log(usage);return}
  if(positionals.length!==(values.current?0:1))throw Error('请指定一个本地工程。含空格的路径要加引号。')
  const bound=await bindEditor({path:positionals[0],pcb:values.pcb,session:values.session,current:values.current})
  const link=await serveLink(bound)
  console.log('已绑定本地 PCB '+bound.name+'，尚未读取选区。')
  console.log('仅供本人在本机打开，勿分享此临时链接或终端截图。')
  console.log(link.url)
  console.log('按 Ctrl+C 结束。30 分钟无操作后自动停止。')
  if(values.open&&process.platform==='win32'){
    const open=execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      'Start-Process -FilePath ([Console]::ReadLine())'],{windowsHide:true,shell:false},err=>{
      if(err)console.log('请在本机浏览器中手动打开上面的网址。')
    })
    open.stdin.on('error',()=>{})
    open.stdin.end(link.url+'\n')
  }
  process.once('SIGINT',link.close)
  process.once('SIGTERM',link.close)
}
run().catch(e=>{console.error(e.message);process.exitCode=1})
