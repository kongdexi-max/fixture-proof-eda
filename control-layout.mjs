// Only the four-contact example. Preserve the identities and all unchanged
// records, including the original ticket order, in both negative controls.
export function controlBoards(pcbText) {
  const rows=pcbText.split('\n')
  const records=rows.slice(0,-1).map((row,index)=>{
    const [left,right]=row.slice(0,-1).split('||')
    return {index,head:JSON.parse(left),body:JSON.parse(right)}
  })
  const ofType=type=>records.filter(r=>r.head.type===type)
  const refs=new Map(ofType('ATTR').filter(r=>r.body.key==='Designator')
    .map(r=>[r.body.value,r.body.parentId]))
  const component=ref=>ofType('COMPONENT').find(r=>r.head.id===refs.get(ref))?.body
  const from=component('TP1'), start=component('TP3'), end=component('TP4')
  const [line]=ofType('LINE')
  if(rows.at(-1)!==''||refs.size!==4||ofType('LINE').length!==1||
    line.body.netName!=='PAIR_1_3'||line.body.startX!==from?.x||line.body.startY!==from?.y||
    line.body.endX!==start?.x||line.body.endY!==start?.y||start?.y!==-625||end?.y!==start.y)
    throw Error('需要标准四针样板的 A 板')

  const blind=rows.slice(), gap=rows.slice()
  const write=(dest,{index,head,body})=>{
    dest[index]=JSON.stringify(head)+'||'+JSON.stringify(body)+'|'
  }
  const nets=new Map(ofType('NET').map(r=>[JSON.parse(r.head.id)[1],r]))
  for(const [oldName,newName] of [['PAIR_1_3','PAIR_3_4'],['OPEN_4','OPEN_1']]){
    const record=nets.get(oldName)
    write(blind,{...record,head:{...record.head,id:JSON.stringify(['NET',newName])}})
  }
  const pads=new Map(ofType('PAD_NET').map(r=>[JSON.parse(r.head.id)[1],r]))
  for(const [ref,net] of [['TP1','OPEN_1'],['TP3','PAIR_3_4'],['TP4','PAIR_3_4']]){
    const record=pads.get(refs.get(ref))
    write(blind,{...record,body:{...record.body,padNet:net}})
  }
  write(blind,{...line,body:{...line.body,netName:'PAIR_3_4',
    startX:start.x,startY:start.y,endX:end.x,endY:end.y}})
  write(gap,{...line,body:{...line.body,endY:-425}})
  return {good:pcbText,blind:blind.join('\n'),gap:gap.join('\n')}
}
