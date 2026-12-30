// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {contactSet,switchFace,findContacts,visiblePads,byPin,emptyDesign,lossLabel,channelChanges} from './workspace.mjs'

test('失联结论包括无失联、多个候选和矛盾，示例不参与判定',()=>{
  assert.equal(lossLabel([]),'没有相容的接法')
  assert.equal(lossLabel([null]),'未见失联')
  assert.equal(lossLabel([3]),'3 号针失联')
  assert.equal(lossLabel([1,3]),'1 号或 3 号针失联')
  assert.equal(lossLabel([null,2,4]),'可能没有失联，也可能是 2 号或 4 号针失联')
  assert.equal(lossLabel([null,4]),'可能没有失联，也可能是 4 号针失联')
  assert.equal(lossLabel([1,3,4,5]),'1、3、4、5 号针中有一针失联')
})

test('漏检反例和读数回放使用针表中的真实仪表通道',()=>{
  const points=['40','83','11','105'].map(channel=>({channel}))
  assert.equal(channelChanges(points,[2,1,3,4]),'针 1 → 通道 83，针 2 → 通道 40')
  assert.equal(channelChanges(points,[1,2,3,4]),'针序与标称相同。')
})

function fixture(){
  const pads=[]
  const add=(ref,n,side)=>pads.push({ref,pin:String(n),side,x:pads.length*3,y:0,
    line:pads.length+10,key:'p'+pads.length,net:'N'+pads.length})
  for(let i=49;i>0;i--)add('U1',i,'top')
  for(let i=20;i>0;i--)add('H2',i,'both')
  for(const n of [101,103,108,109,112])for(const i of [1,2])add('C'+n,i,'bottom')
  add('USB1',13,'top');add('USB1',13,'top');add('@PAD','TP_3V3','top')
  const source={board:{pads}}
  return {source,...contactSet(source,pads.slice(0,69)),goal:'auto',round:0,search:''}
}
test('整件 69 点读入待选区，按 20 脚排针缩小范围，不能默截 64',()=>{
  const p=fixture()
  assert.equal(p.face,'top')
  assert.equal(p.onlyPool,true)
  assert.equal(p.rows.length,0)
  assert.equal(visiblePads(p).length,69)
  assert.equal(findContacts(p).matches.length,69)
  p.search='H2'
  assert.equal(findContacts(p).matches.length,20)
  p.search='C101'
  assert.equal(findContacts(p).reverse,0)
  p.onlyPool=false
  assert.equal(findContacts(p).reverse,2)
})
test('混选元件面、背面和通孔时选择可用触点较多的一面，不自动给针号',()=>{
  const {source}=fixture(),pads=source.board.pads
  const small=contactSet(source,[pads[0],...pads.slice(67,79)])
  assert.deepEqual([small.face,small.rows.length,small.onlyPool],['bottom',0,true])
  const bottom=contactSet(source,pads.slice(69,79))
  assert.deepEqual([bottom.face,bottom.rows.length,bottom.onlyPool],['bottom',10,false])
  assert.throws(()=>contactSet(source,[]))
})
test('位号清单按粘贴顺序精确匹配，不把 .1 当成 .10，保留独立焊盘',()=>{
  const p={...fixture(),onlyPool:false,sort:'number'}
  p.search='H2.1'
  assert.deepEqual(findContacts(p).matches.map(v=>v.pin),['1'])
  p.search='H2.20，H2.1、@PAD.TP_3V3； U1.8'
  const r=findContacts(p)
  assert.equal(r.batch,true)
  assert.deepEqual(r.issues,[])
  assert.deepEqual(r.matches.map(v=>v.pin),['20','1','TP_3V3','8'])
  p.face='bottom';p.search='C112.2 C101.2,C108.2;C103.2、C109.2'
  assert.deepEqual(findContacts(p).matches.map(v=>v.ref),['C112','C101','C108','C103','C109'])
})
test('缺失、重复、同名多坐标和错误板面都不能静默批量加入',()=>{
  const p={...fixture(),onlyPool:false,search:'USB1.13'}
  assert.equal(findContacts(p).issues.length,1)
  p.search='H2.20,USB1.13,U1.0,H2.20,C101.1'
  const r=findContacts(p)
  assert.equal(r.issues.length,4)
  assert.equal(r.reverse,1)
  assert.equal(r.matches.length,3)
})
test('只写位号的清单给出工程内可核对的脚号，不代替用户选择',()=>{
  const p={...fixture(),onlyPool:false,search:'U1, H2, XYZ'}
  const r=findContacts(p)
  assert.deepEqual(r.matches,[])
  assert.equal(r.issues.length,3)
  assert.match(r.issues[0],/脚号.*U1\.1/)
  assert.match(r.issues[1],/脚号.*H2\.1/)
  assert.match(r.issues[2],/未找到/)
  p.search='H2.1, C101, C101.1'
  assert.equal(findContacts(p).matches.length,1)
  assert.match(findContacts(p).issues[0],/另一面/)
})
test('切换接触面可返回上一张针表，通孔首次带入不继承核准、读数和定位',()=>{
  const p=fixture(),pads=p.source.board.pads
  Object.assign(p,contactSet(p.source,[pads[0],pads[49]]),{analysis:{a:'top'},plan:{id:'top'},trace:1,round:1})
  p.rows[1].verified=true
  const b=switchFace(p,'bottom')
  assert.equal(b.rows.length,1)
  assert.equal(b.rows[0].verified,false)
  assert.equal(b.trace,null)
  assert.equal(b.plan,undefined)
  assert.equal(b.analysis,undefined)
  b.rows[0].channel='V3';b.plan={id:'bottom'};b.analysis={a:'bottom'}
  b.search='C101'
  const t=switchFace(b,'top')
  assert.deepEqual(t.rows,p.rows);assert.equal(t.rows[1].verified,true)
  assert.equal(t.round,1);assert.equal(t.analysis.a,'top')
  assert.equal(t.search,'C101');assert.equal(t.trace,null)
  const b2=switchFace(t,'bottom')
  assert.deepEqual(b2.rows,b.rows);assert.deepEqual(b2.plan,b.plan)
  assert.equal(b2.other.other,undefined)
  assert.doesNotThrow(()=>JSON.stringify(b2))
  b2.rejection={pending:true}
  assert.match(switchFace(b2,'top').other.rejection.message,/重新回读/)
  assert.throws(()=>switchFace(b2,'edge'))
})
test('按脚号重排只更换焊盘，通道留在原位，受影响的核准失效',()=>{
  const p=fixture()
  Object.assign(p,contactSet(p.source,p.source.board.pads.slice(49,69)))
  p.rows[0].channel='CUSTOM';p.rows[0].verified=true
  const rows=byPin(p)
  assert.equal(rows[0].channel,'CUSTOM')
  assert.equal(rows[0].verified,false)
  assert.equal(rows[0].key,p.source.board.pads[68].key)
  assert.equal(p.rows[0].verified,true)
  rows[1].verified=true
  assert.deepEqual(byPin({...p,rows}),rows)
})
test('两针盲区和已知针序不给相同理由',()=>{
  assert.match(emptyDesign({fixed:[],points:[1,2]}),/互换仍然导通/)
  assert.match(emptyDesign({fixed:[1],points:[1,2]}),/已经确定/)
})


test('同脚号预览保留原通道，已核准、无器件身份或仍会碰撞时不建议删点',async()=>{
  const {commonPins}=await import('./workspace.mjs')
  const p=fixture(),pads=p.source.board.pads
  Object.assign(p,contactSet(p.source,pads.slice(69,79)))
  p.spacing=[{ids:[1,2]},{ids:[3,4]}]
  assert.deepEqual(commonPins(p)[1].kept.map(r=>r.channel),['CH02','CH04','CH06','CH08','CH10'])
  assert.equal(p.rows.length,10)
  p.spacing.push({ids:[2,4]})
  assert.deepEqual(commonPins(p).map(v=>v.pin),['1'])
  p.rows[2].verified=true
  assert.deepEqual(commonPins(p),[])
  p.rows[2].verified=false;pads[69].ref='@PAD'
  assert.deepEqual(commonPins(p),[])
})
test('间距提示与自检板实际写入规则一致，包含所有冲突和精确临界点',async()=>{
  const {spacingIssues,canRoute}=await import('./card.mjs')
  const pts=[0,1.4,2.8,4.324].map((x,i)=>({x,y:0,id:i+1}))
  const errors=spacingIssues(pts)
  assert.deepEqual(errors.map(i=>i.ids),[[1,2],[2,3]])
  assert.equal(errors[0].required,1.524)
  for(const d of [1.4,1.523999,1.524,1.524001,1.8,2.54]){
    const points=[pts[0],{x:d,y:0,id:2}]
    assert.equal(spacingIssues(points).length===0,canRoute(points,[]))
  }
})
