// Reconstruct the exact inputs to one LCEDA Pro 4.1.140 desktop run.
// Reread the drawing and the external plan independently. DRC is recorded,
// never inferred from the nominal line width or run in a browser.
import capture from './endpoint-record.json' with {type:'json'}
import {digest,exampleFile,openSource,verifyExport} from './workflow.mjs'

const check=(ok,what)=>{if(!ok)throw Error('端点对照未通过 · '+what)}
const variants=[['nominal',0],['20',20],['25',25],['29',29],['30',30],
  ['31',31],['32',32],['200',200],['over75',-75],['blind',null]]

export async function replayEndpoints({plan,entries,version},record=capture) {
  const {name,planId,projectHash,cases,formatEach}=record
  const base=new Map([...entries].filter(([k])=>k.startsWith('good/cards/')).map(([k,v])=>[k.slice(11),v]))
  const file=name+'/pcb/'+name+'.epcb2',text=base.get(file)
  check(plan.id===planId&&record.version===version&&typeof text==='string'&&
    await digest(base.get(name+'/'+name+'.eprj3'))===projectHash,'版本或板号')
  check(cases.length===variants.length&&formatEach.error===0&&formatEach.warning===0&&
    formatEach.info===1&&formatEach.byCode.REF_UNVERIFIABLE===1,'数量或格式记录')
  const source=await openSource(exampleFile('four')),rows=[]
  for(const [i,[key,offset]] of variants.entries()){
    const r=cases[i],{line,drc}=r
    const copper=key==='blind'?entries.get('blind/cards/'+file):
      text.replace('"endY":-625','"endY":'+(-625+offset))
    check(r.key===key&&r.offsetMil===offset&&r.pcbHash===await digest(copper),key+' 文件')
    const raw=JSON.parse(copper.split('\n')[51].split('||')[1].slice(0,-1))
    check(raw.netName===line.net&&raw.layerId===line.layer&&
      ['width','startX','startY','endX','endY'].every(k=>raw[k]===line[k]),key+' 线段')
    const pins=r.pads??record.pins
    check(pins.length===4&&plan.points.every((p,n)=>{
      const pin=pins[n],wired=key==='blind'?[3,4]:[1,3]
      return Math.abs(pin.x*.0254-p.x)<1e-7&&Math.abs(pin.y*.0254-p.y)<1e-7&&
        pin.net===(wired.includes(p.id)?line.net:'OPEN_'+p.id)
    }),key+' 焊盘')
    const count=drc.totalCount
    check(drc.failedItems===0&&Number.isSafeInteger(drc.checkedAt)&&drc.checkedAt>0&&
      drc.violations.length===count&&drc.violations.every(v=>v.errorType==='No Connection')&&
      drc.groups.length>0&&drc.groups.some(g=>g.count>0)===(count>0)&&
      drc.state===(count?'failed':'passed'),key+' DRC')
    const files=new Map(base)
    files.set(file,copper)
    let message='',code
    try{await verifyExport(source,files)}catch(e){message=e.message;code=e.code}
    check(key==='nominal'?!message:key==='blind'?code==='WIRING_DIFF':
      message.includes('第 52 行')&&message.includes('TP3')&&message.includes(Math.abs(offset)+' mil'),key+' 原计划')
    rows.push({key,offset,accepted:!message,message,code,violations:count})
  }
  return rows
}
