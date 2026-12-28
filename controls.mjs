import {mkdir,writeFile} from 'node:fs/promises'
import {dirname,join,resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {replayControls,controlNotes} from './control-replay.mjs'

async function run(){
  const {values}=parseArgs({options:{out:{type:'string'},help:{type:'boolean'}}})
  if(values.help){
    console.log('用法  node controls.mjs --out <新目录>\n\n'+controlNotes)
    return
  }
  if(!values.out?.trim())throw Error('请使用 --out 指定一个新目录')
  const out=resolve(values.out)
  const {entries,results,plan,version}=await replayControls()
  await mkdir(dirname(out),{recursive:true})
  await mkdir(out)
  for(const [path,content]of entries){
    const file=join(out,path)
    await mkdir(dirname(file),{recursive:true})
    await writeFile(file,content,{flag:'wx'})
  }
  const cases=Object.values(results).map(({name,accepted,message,difference,drc})=>({
    name,accepted,message,recordedViolations:drc.totalCount,
    ...(difference?{code:'WIRING_DIFF',newlyMissed:difference.newlyMissed,
      detectedBefore:difference.detectedBefore,detectedAfter:difference.detectedAfter}:{})
  }))
  console.log(JSON.stringify({ok:true,out,planId:plan.id,scope:'本次为文件回读，未执行 DRC。历史记录来自专业版 '+version,
    notice:controlNotes.split('\n')[1],cases},null,2))
}
run().catch(error=>{
  const message=error.code==='EEXIST'?'目标已存在，请使用新目录':error.message
  console.error(JSON.stringify({ok:false,error:message},null,2))
  process.exitCode=1
})
