import {zipSync,strToU8} from 'fflate'
import {createBench} from './bench.mjs'
import {measureFour,normalBoard,swapped,flatInstrument} from './inspection.mjs'
import {showComparison,handleProof} from './compare.mjs'
import {openFive,fiveFiles} from './kb84.mjs'
import {openSource,exampleFile,eligible,pickRows,pinCSV,design,exportPlan,
  verifyExport,goals,dirName,faceLabels} from './workflow.mjs'
import {listBoards} from './eda.mjs'
import {startSeries,simulateTable,requestFor,stepPaths,stepFiles,acceptStep,recordFiles,replayRecord,compareSweep} from './followup.mjs'
import {stageMap,reviewReadings,previewChecks} from './evidence.mjs'
import {checkSelection} from './selection.mjs'
import {contactSet,otherSide,switchFace,visiblePads,findContacts,byPin,emptyDesign,commonPins,
  lossLabel,channelChanges} from './workspace.mjs'
import {diagnoseCards,lossProfile} from './planner.mjs'
import {resolveWiring,suggestBridge} from './resolve.mjs'
import {datumData,datumHTML} from './datum.mjs'
import {readReference,sceneSheet,previewPoint} from './reference.mjs'
import {prepareOrder,reviewOrder,preferenceIssue} from './workorder.mjs'
import {preferences,checkPastedPreference} from './preference.mjs'
import {remapPairs} from './mirror.mjs'
import {canRoute} from './card.mjs'

const $=s=>document.querySelector(s)
const panel=$('#panel'),more=$('#more'),strip=$('#strip'),modal=$('#modal')
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon='<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M3 12h17m-7-7 7 7-7 7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const btn=(a,label,style='minor',extra='')=>'<button type="button" class="'+style+'" data-act="'+a+'" '+extra+'>'+label+'</button>'
const cta=(a,label)=>btn(a,label+icon,'action')
const cmds=(...b)=>'<div class="actions">'+b.join('')+'</div>'
const note=(s,bad=false)=>'<p class="tip'+(bad?' errorline':'')+'">'+s+'</p>'
const tip=(text)=>'<span class="viewnote">'+text+'</span>'
const chosen=b=>'aria-pressed="'+Boolean(b)+'"'
const pair=ab=>ab.length?'<span class="pair" role="img" aria-label="'+ab[0]+' 和 '+ab[1]+'">'+ab[0]+'<i></i>'+ab[1]+'</span>':'未导通'
const links=pairs=>pairs.length?pairs.map(pair).join(''):'未导通'
const along=pairs=>pairs.map(a=>a.join('–')).join('、')||'未导通'
const readouts=(...rows)=>'<dl class="readings">'+rows.map(([k,v,cls=''])=>'<div><dt>'+k+'</dt><dd class="'+cls+'">'+v+'</dd></div>').join('')+'</dl>'
const title=(eyebrow,h,s,small=false)=>'<div class="category">'+eyebrow+'</div><h1 class="'+(small?'sm':'')+'">'+h+'</h1><p class="lead">'+s+'</p>'
const fmt=n=>String(Number(n.toFixed(4)))
const pointMM=p=>'('+[p.x,p.y].map(n=>Number(n.toFixed(6))).join(', ')+') mm'
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let bench,mode='four',step=0,view='fixture',flat=false,marks=[],frame,focus=null,picking=[],pending,noticeTimer,ready=false
let project=null,check40=null,sheet40=null,trace40=null,loss=0,reverse=false,drawVersion=0
let order=null,orderEpoch=0,gpuLost=false,checkEpoch=0
// A temporary capability is only accepted from a locally launched workspace.
// Drop it from the address bar before navigation or any file operation.
function localChannel(){
  const token=location.hash.match(/^#local=([0-9a-f]{64})$/)?.[1]
  if(!token||location.protocol!=='http:'||location.hostname!=='127.0.0.1'||!location.port)return null
  history.replaceState(null,'','/#project')
  let busy=false
  return async payload=>{
    if(busy)throw Error('正在核对嘉立创的当前画布，请稍候。')
    busy=true
    const button=document.querySelector(payload.action==='read'?'[data-act="readDesktop"]':'[data-act="locateDesktop"]')
    const label=button?.innerHTML
    if(button){button.disabled=true;button.textContent=payload.action==='read'?'正在读取选区…':'正在核对画布…'}
    try{
      let reply
      try{
        const response=await fetch('/selection',{method:'POST',headers:{'Content-Type':'application/json','X-Fixture-Link':token},
          body:JSON.stringify(payload),credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'})
        reply=await response.json()
      }catch{throw Error('未收到本机联动回执，请核对终端与当前画布，勿重复操作。')}
      if(reply?.ok!==true)throw Error(reply.message||'联动已失效。请用本机终端给出的链接重新打开。')
      return reply.result
    }finally{
      busy=false
      if(button){button.disabled=false;button.innerHTML=label}
    }
  }
}
const local=localChannel()
const cache=new Map()
const setup=async which=>{
  if(!cache.has(which)){
    const file=exampleFile(which)
    const source=await openSource(file)
    cache.set(which,{source,pcbText:file.pcbText,rows:pickRows(source,source.board.pads,which==='four'?[1,2]:[])})
  }
  return cache.get(which)
}
function toast(s,error=false){
  const box=$('#notice')
  box.classList.toggle('error',error);box.textContent=s;box.hidden=false
  clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>box.hidden=true,error?6800:3100)
}
function show(content){
  $('#detail').innerHTML=content
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function fail(err){
  const s=err instanceof Error?err.message:String(err)
  if(modal.open){
    let p=$('#modalError')
    if(!p){p=document.createElement('p');p.id='modalError';p.className='errorline';$('#detail').append(p)}
    p.textContent=s;p.scrollIntoView({block:'nearest'})
  }else toast(s,true)
}
function save(name,bytes,type='text/plain;charset=utf-8'){
  const url=URL.createObjectURL(new Blob([bytes],{type}))
  const a=document.createElement('a')
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),12000)
}
function saveZip(name,files){
  const data=Object.fromEntries([...files].map(([k,v])=>[k,strToU8(v)]))
  save(name+'.zip',zipSync(data,{level:5}),'application/zip')
  if(files.has('analysis.json'))return toast('已请求下载复算记录。解压后回到同一方案，点「复算记录」选择整个目录。')
  toast('已请求下载 '+name+'。请在浏览器中确认，解压后用嘉立创 EDA 打开工程。')
}

function trail(labels){
  strip.innerHTML='<div class="trail">'+labels.map((v,i)=>
    btn('step:'+i,'<span class="num">'+(i+1)+'</span>'+v,i===step?'active':'',i===step?'aria-current="step"':'')).join('')+'</div>'
}
function layoutPins(screen){
  if(!marks.length)return
  const w=$('#viewport').clientWidth,h=$('#viewport').clientHeight
  const r=marks[0].offsetHeight/2
  const cx=screen.reduce((n,p)=>n+p.x,0)/(screen.length||1)
  const placed=[]
  for(const m of marks){
    const p=screen[Number(m.dataset.pin)-1]
    if(!p||p.x<0||p.y<0||p.x>w||p.y>h){
      m.style.visibility='hidden';continue
    }
    const small=screen.length<=6&&!focus
    const theta=small?(p.x<cx?-2.72:-.42):-Math.PI/2
    const d=p.radius+r+(small?15:11)
    let best=null
    for(const a of [0,-.48,.48,-.9,.9,-1.35,1.35,-1.8,1.8,-2.35,2.35,Math.PI]){
      const angle=theta+a
      const x=p.x+Math.cos(angle)*d,y=p.y+Math.sin(angle)*d
      if(x<r+2||x>w-r-2||y<r+2||y>h-r-2)continue
      const dist=v=>Math.hypot(v.x-x,v.y-y)
      if(placed.some(v=>dist(v)<2*r+3))continue
      let score=Math.abs(a)*3
      for(const q of screen){
        if(q!==p)score+=Math.max(0,r+Math.min(15,q.radius)+5-dist(q))*6
        score+=Math.max(0,r+8-dist(q.pad))*4
        if(q.silk)score+=Math.max(0,r+8-dist(q.silk))*.6
      }
      if(!best||score<best.score)best={x,y,angle,score}
      if(score===0)break
    }
    if(!best){m.style.visibility='hidden';continue}
    placed.push(best)
    m.style.left=best.x+'px';m.style.top=best.y+'px'
    m.style.setProperty('--turn',best.angle+Math.PI/2+'rad')
    m.style.setProperty('--r',(r-2)+'px')
    m.style.setProperty('--length',(d-r-p.radius+1)+'px')
    m.style.visibility='visible'
  }
}
function stageView(model,caption) {
  if(gpuLost)flat=true
  frame=model
  const active=flat?'flat':view
  const choices=mode==='forty'?[['fixture','针床'],['card','自检板'],['source','原板'],['flat','俯视']]:
    model.sourceOnly?[['source','触点'],['flat','俯视']]:[['fixture',model.meter?'测试台':'针床'],['card',model.jumpers?'被测板':'板面'],['flat','俯视']]
  $('#views').innerHTML=choices.map(([v,n])=>btn('view:'+v,n,'',chosen(active===v))).join('')
  $('#under').innerHTML=caption
  $('#canvas').hidden=flat
  $('#flat').hidden=!flat
  $('#pins').replaceChildren()
  marks=[]
  if(flat){bench?.clearSwap();flatView(model);return}
  if(!bench) {
    try{
      bench=createBench($('#canvas'),{onPick:id=>{try{typeof id==='number'?pick(id):inspectContact(id)}catch(e){fail(e)}},onHover:id=>{
        for(const m of marks)m.classList.toggle('hot',Number(m.dataset.pin)===id)
      },onProject:layoutPins,onPlug:retest})
      const canvas=$('#canvas canvas')
      canvas.addEventListener('webglcontextlost',event=>{
        event.preventDefault()
        gpuLost=true;flat=true;render()
        toast('三维显示中断，已切换到俯视图。针表和读数已保留。')
      })
      canvas.addEventListener('webglcontextrestored',()=>{
        gpuLost=false
        toast('三维显示已恢复，可以重新选择三维视图。')
      })
    }catch{gpuLost=true;flat=true;toast('这台设备没有可用的 WebGL 2，已切换俯视图。');return stageView(model,caption)}
  }
  const selected=new Set(model.selected||[]),wrong=new Set(model.fault||[])
  const ids=focus?[focus]:model.points.length<=6?model.points.map(p=>p.id):(model.callouts||[])
  for(const id of ids){
    const b=document.createElement('button')
    b.className='pin'+(selected.has(id)?' picked':'')+(wrong.has(id)?' wrong':'')
    b.textContent=model.candidate===id?'+':id;b.dataset.pin=id
    b.style.visibility='hidden'
    b.title=model.candidate===id?'候选焊盘，点此返回全板':'第 '+id+' 针'
    b.setAttribute('aria-label',b.title)
    $('#pins').append(b);marks.push(b)
  }
  bench.update({...model,view:model.sourceOnly?'source':view,animate:!reduced.matches})
}
function flatView(m){
  const pts=m.points,xs=pts.map(p=>p.x),ys=pts.map(p=>p.y)
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys)
  const zoom=focus&&pts.length>9?pts[focus-1]:null
  const W=m.meter?378:830,H=m.meter?325:460,r=m.meter?36:pts.length<=8?23:pts.length<=40?13:10
  const k=zoom?Math.min(66,Math.max(30,Math.min(2300/(x1-x0||1),1600/(y1-y0||1)))):Math.min((W-130)/(x1-x0||1),(H-155)/(y1-y0||1))
  const pos=pts.map(p=>[W/2+(p.x-(zoom?.x??(x0+x1)/2))*k,H/2-(p.y-(zoom?.y??(y0+y1)/2))*k])
  const cut=m.jumpers?' stroke-dasharray="17 4"':''
  const label=m.sourceOnly?'原板触点俯视图':m.jumpers?'被测板接线俯视图':'自检板接线俯视图'
  const boardColor=m.meter?.scan?'#29333b':m.sourceOnly?'#ece9df':'#155645'
  let art='<svg role="group" aria-label="'+label+'" viewBox="0 0 830 460"><rect x="12" y="15" width="'+(W-24)+'" height="'+(H-30)+'" rx="18" fill="'+boardColor+'"/>'
  if(m.meter)art+=flatInstrument(m.meter)
  for(const [i,[a,b]] of (m.pairs||[]).entries()){
    const [x1,y1]=pos[a-1],[x2,y2]=pos[b-1]
    art+='<path fill="none" stroke="'+(m.jumpers?(i?'#efe9da':'#ff6945'):'#edbd72')+'" stroke-width="'+(pts.length<=8?9:5)+'" d="M'+x1+' '+y1+'L'+x2+' '+y2+'"'+cut+'/>'
  }
  for(const [i,[x,y]] of pos.entries()){
    const id=i+1,hot=m.selected?.includes(id),bad=m.fault?.includes(id)
    art+='<g data-pin="'+id+'" tabindex="0" role="button" aria-label="俯视第 '+id+' 针" transform="translate('+x+' '+y+')"><circle r="'+r+'" stroke="'+(bad?'#ed522c':hot?'#65ebcf':'#9b7429')+'" stroke-width="'+(hot||bad?6:2)+'" fill="#f7d790"/><text y=".34em" fill="#191a17" font-size="'+(r+2)+'" font-weight="700" text-anchor="middle">'+id+'</text></g>'
  }
  $('#flat').innerHTML=art+'</svg>'
}

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
let goodDUT=false,quickCheck=false

function retest(fromTest=false){
  if(mode!=='four'||![0,3].includes(step)||document.body.classList.contains('retesting'))return
  const keyboard=document.activeElement?.matches(':focus-visible')
  if(!flat&&view!=='fixture'){view='fixture';focus=null;render()}
  const done=()=>{
    quickCheck=step===0&&!fromTest
    step=step===0?3:0
    focus=null
    render()
    $('#testResult').textContent='已对调测试线。'+(goodDUT?'好板':'坏板')+'复测结果为'+$('#verdict').textContent+'。'
    if(keyboard)$('#panel .action')?.focus({preventScroll:true})
  }
  if(flat||reduced.matches||!bench)return done()
  document.body.classList.add('retesting')
  const status=$('#verdict')
  $('#testResult').textContent='正在对调测试线。'
  status.textContent='复测中'
  status.className=''
  const detail=$('#under [data-act="why"]')
  if(detail)detail.textContent='正在对调插头'
  for(const key of document.querySelectorAll('#under button,#strip [data-act^="step:"],#panel button'))key.setAttribute('aria-disabled','true')
  $('#panel .action').textContent='正在换线…'
  if(fromTest){
    $('#panel h1').innerHTML='放回原板，<br>只换<strong>测试线。</strong>'
    $('#panel .lead').textContent='把 3、4 号线接回对应的插孔，再测一次。'
  }
  bench.exchangeLeads(done)
}

function opening(passes){
  const fixed=step===3
  const headline=fixed?
    (goodDUT?'板子没换，<br><strong>好板</strong>通过了。':'板子没换，<br><strong>坏板</strong>没通过。'):
    (goodDUT?'明明是<strong>好板</strong>，<br>却没通过。':'明明是<strong>坏板</strong>，<br>却合格了。')
  const story=fixed?
    (quickCheck?'只接对两根测试线，结果就变了。<br>一开始怎么知道是哪两根线错了？':
      '3、4 号线接对，机器就判对了。<br>接下来，试着生成一块自检板。'):
    (goodDUT?'测试线接反，好板也可能被送去返修。<br>先查测试机的线，避免这次误判。':
      '电路板和测试机接反了同一对线。<br>先验夹具帮你在测板前找出错线。')
  const verdict=passes?'合格':'不合格'
  const label=goodDUT?'接对了':'接错了'
  const values='<dl class="truth"><div><dt>电路板接线</dt><dd class="'+(goodDUT?'ok':'bad')+'">'+label+'</dd></div>'+
    '<div><dt>测试机显示</dt><dd id="verdict" class="'+(passes?'ok':'bad')+'">'+verdict+'</dd></div></dl>'
  const buttons=fixed?
    cmds(quickCheck?cta('step:1','试试自检板'):cta('start4','生成自检板'),btn('rewire','再接反一次','plain')):
    cmds(cta('rewire','把测试线接对'),btn('step:1','怎么找出错线？','plain'))
  return '<h1>'+headline+'</h1><p class="lead">'+story+'</p>'+values+buttons
}

function four(){
  const state=cache.get('four'),{board}=state.source
  const points=board.pads.map((p,i)=>({...p,id:i+1}))
  const trial=measureFour(goodDUT,step===3)
  const {dut,passes}=trial
  const specimen=goodDUT?'好板':'坏板'
  const inspect=step===0||step===3
  document.body.classList.toggle('inspection',inspect)
  let pairs=[],jumpers=false,fault=[],selected=[],headline='',caption=''
  let meter=trial
  if(inspect){
    pairs=dut;jumpers=true
    headline=opening(passes)
    caption=btn('why','3、4 号'+(step===3?'已接对':'插反了')+' ↗','plain','aria-label="查看板上接线和机器读数的对照"')
  }else if(step===1){
    const complete=picking.length===2
    selected=picking.slice()
    if(complete)pairs=[picking.slice().sort((a,b)=>a-b)]
    const measured=remapPairs(pairs,swapped)
    const diff=complete&&!same(measured,pairs)
    const attempt=complete?diagnoseCards(points,[pairs],[{fullScan:true,pairs:measured}],{fixed:[1,2]}):null
    const ask=attempt?.next?.pair
    meter={wiring:swapped,scan:measured}
    headline=title('已取下'+specimen+' · 1、2 号针已核对',diff?'连的是 '+along(pairs)+'，<br>却读到 <strong>'+along(measured)+'。</strong>':complete?'还是分不清。':'换上自检板，<br>单独查测试机。',
      diff?pairs[0][0]+' 号已经核对过。用它去试 '+pairs[0][1]+' 号，机器却认成了 '+measured[0][1]+' 号。错的是测试线。':
      complete?(pairs[0][0]===3?'3 和 4 对调以后，还是 3 和 4。只测这一对，分不清哪根线插错了。':'这次只查到了已经确认的上排。需要一根已知的针去查下排。'):
      '换一块接法已知的板，重演刚才的接线错误。点两根针连起来，看机器认不认得出。',true)+
      readouts(['自检板接线',complete?links(pairs):picking.length?('已选 '+picking[0]+'，再选一针'):'请点两针'],
        ['测试机读到',complete?links(measured):'等待选针',diff?'bad':''])+
      cmds(diff?cta('step:2','看哪两根接反了'):cta('bridge:'+(ask||[1,3]).join(','),'试接 '+(ask||[1,3]).join(' 和 ')),btn('clearPair','重选','plain'))
    caption=complete?tip('点下一根针，重新试一对。'):tip(flat?'直接点击两个针号试接。':'直接点模型上的金色探针或针号。')
  }else if(step===2){
    if(picking.length!==2||!picking.some(n=>n<=2)||!picking.some(n=>n>2))picking=[1,3]
    pairs=[picking.slice().sort((a,b)=>a-b)]
    const scan=remapPairs(pairs,swapped)
    const result=diagnoseCards(points,[pairs],[{fullScan:true,pairs:scan}],{fixed:[1,2]})
    fault=result.candidates[0]||[]
    meter={wiring:swapped,scan}
    headline=title('已核对 1、2 号针 · 假设接触可靠','找到了。<br><strong>'+fault.join('、')+' 号线接反了。</strong>',
      '连的是 '+along(pairs)+'，机器读到 '+along(scan)+'。假设最多有一对接反，只有这一种接法能解释读数。',true)+
      readouts(['探针 '+fault[0]+' 接到','测试机 '+swapped[fault[0]-1]+' 号','bad'],['探针 '+fault[1]+' 接到','测试机 '+swapped[fault[1]-1]+' 号','bad'])+
      cmds(cta('step:3','换回测试线再测'),btn('step:1','再试一对','plain'))
    caption=tip('下一步放回原来的'+specimen+'，只改测试机接线。')
  }
  panel.innerHTML=headline
  if(focus&&step!==1)caption=btn('resetView','第 '+focus+' 针接到测试机 '+trial.wiring[focus-1]+' 号 · 返回','plain')
  if(inspect)caption='<div class="toggles specimen" role="group" aria-label="只换被测板，测试机接线不变">'+
    btn('dut:bad','测坏板','',chosen(!goodDUT))+btn('dut:good','测好板','',chosen(goodDUT))+'</div>'+caption
  stageView({points,pairs,jumpers,fault,selected:focus?[focus]:selected,name:jumpers?'DUT':'Check_A',meter},caption)
  trail([goodDUT?'好板被拦':'坏板过关','换自检板','找出错线','同板复测'])
  $('#scope').textContent='用嘉立创 EDA 工程生成自检板，先查测试机，再测电路板。当前为软件模拟。'
  more.replaceChildren()
}

// A second four-pin experiment. Only the simulator knows which contact
// is open. The two variants have identical readings until the last card.
let lesson
function restartLesson(bad=2){
  const {plan,map}=cache.get('four')
  const fault={ids:swapped,bad}
  const first=startSeries(plan,simulateTable(plan,fault))
  lesson={fault,map,history:[first]}
  picking=[];focus=null
}
async function playLesson(again=false){
  const snapshot=lesson
  const history=again?snapshot.history.slice(0,-1):snapshot.history
  const series=history.at(-1)
  const fault=again?{ids:swapped,bad:snapshot.fault.bad===2?4:2}:snapshot.fault
  const files=await stepFiles(series,snapshot.map,fault)
  const next=await acceptStep(series,snapshot.map,files)
  if(lesson!==snapshot||mode!=='follow')return
  lesson={...snapshot,fault,history:[...history,next],repeatView:false,repeated:null}
  picking=[];focus=null
  drawLesson()
}
function drawLesson(){
  const {history}=lesson
  const s=history.at(-1),{plan,steps,report}=s
  if(lesson.repeatView)return drawRepeatLesson(s)
  const {scan,any,next}=report
  const last=steps.at(-1)
  const observed=scan.readings.at(-1).pairs
  const lastPair=last?.pair??plan.rounds[0][0]
  const end=any.status==='unique'
  const missing=end?any.examples[0].missing:null
  const ask=next?.pair
  const selected=picking.toSorted((a,b)=>a-b)
  const probing=!end&&selected.length>0
  let caption=tip(end?'橙色标出持续失联的探针。点任意一针可拉近查看。':'刚测完 '+lastPair.join('–')+'。点两根探针，先算算这一步值不值得测。')
  if(probing){
    if(selected.length===1)caption=tip('已选 '+selected[0]+' 号针，再选一根。')
    else{
      const path=[...plan.rounds,...steps.map(x=>[x.pair])]
      const trial=suggestBridge(plan.points,path,scan.readings,{fixed:plan.fixed,
        canRoute:(pts,pairs)=>same(pairs,[selected])&&canRoute(pts,pairs)})
      const left=trial.worst??any.count
      caption=tip('<b>试接 '+selected.join('–')+'</b>'+(Number(left)===Number(any.count)?
        '仍有 '+left+' 种解释，分不出新结果。':'最坏还剩 '+left+' 种。'+(same([ask],[selected])?'这就是推荐接法。':'和推荐接法一样有效。')))
    }
  }
  const h=end?'接触没变的话，<br><strong>'+missing+' 号针失联。</strong>':last?'这两根不通。<br><strong>究竟是哪根？</strong>':'线序查清了。<br><strong>针都碰到了吗？</strong>'
  const story=end?(observed.length?'1 和 2 能通。刚才 2 和 4 没通，问题指向 4 号。':'1 号在第一轮通了。这次它和 2 号不通，问题指向 2 号。')+' 另外，3 和 4 的线接反了。':
    last?'刚接的 2 和 4 没通，可能有一根没碰到。拿刚才确认能通的 1 号针，单独试试 2 号。':
    '接 1 和 3，仪表却说 1 和 4 通。下排两根线反了。那 2 号和 4 号针呢？可能都正常，也可能有一根没碰到。'
  const counts=history.map(x=>x.report.any.count).join(' → ')
  const actions=end?cmds(cta('tryRepeat',lesson.repeated?'再看复扫结果':'要是没压好呢？'),btn('alternate','改最后一次读数','plain')):
    cmds(cta('playLesson','只接 '+ask.join(' 和 ')),btn(probing?'clearTrial':'explainLesson',probing?'取消试接':'为什么？','plain'))
  panel.innerHTML=title('四针补测 · 软件模拟',h,story,true)+
    readouts(['刚测的针',pair(lastPair)],['仪表读到',observed.length?links(observed):'没有导通'],['剩余解释',counts+' 种',end?'ok':'bad'])+actions
  stageView({points:plan.points,pairs:probing?(selected.length===2?[selected]:[]):[lastPair],
    selected:probing?selected:focus?[focus]:[],fault:missing?[missing]:[],name:probing?'Trial':'Test_'+history.length},caption)
  strip.innerHTML='<div class="diagnosis" aria-label="逐轮读数">'+history.map((row,i)=>{
    const r=row.report,physical=row.steps.at(-1)?.pair??plan.rounds[0][0]
    return '<div><b>第 '+(i+1)+' 轮</b>接 '+physical.join('–')+'　'+(r.scan.readings.at(-1).pairs.length?'读到 '+along(r.scan.readings.at(-1).pairs):'未通')+'</div>'
  }).join('')+(steps.length?btn('undoLesson','退回上一步','plain'):'')+btn('lessonRecord','保存复算记录 ↗','textlink')+'</div>'
  more.replaceChildren()
  $('#scope').textContent='模拟条件 · 1、2 号线序已核准。全程不换线，最多一针持续失联。'
}
function drawRepeatLesson(s){
  const {losses,check,missing}=reviewSeries(s).interruption
  const done=lesson.repeated
  const alt=losses.map((id,i)=>id?'第 '+(i+1)+' 轮 '+id+' 号没压好':'').filter(Boolean).join('，')
  const delta=done?.repeats.at(-1).changes[0]
  const observed=s.report.scan.readings[check.round-1].pairs
  const link=check.pair
  const story=done?'线没换。重压后，仪表又读到了通路。先查接触和接线，再从头测一组。':
    '假如只是'+alt+'，哪怕 '+missing+' 号一直正常，前三轮也会一模一样。'
  panel.innerHTML=title('四针补测 · 软件模拟',done?'这次通了。<br><strong>先别换针。</strong>':'同样的读数，<br><strong>两种原因。</strong>',story,true)+
    readouts(['拿回第 '+check.round+' 轮的板',pair(link)],['上次读到',observed.length?links(observed):'没有导通'],
      [done?'重压后读到':'如果接触恢复',done?links(delta.added):'应该导通',done?'bad':''])+
    (done?cmds(cta('lessonProject','在工程里复核'),btn('lessonRecord','保存复扫记录','plain')):
      cmds(cta('runRepeat','重压再测一次'),btn('backLesson','回到原判断','plain')))
  stageView({points:s.plan.points,pairs:[link],selected:focus?[focus]:link,name:'Test_'+check.round},
    tip(done?'针 '+link.join(' 和 ')+' 已能导通。原来的持续失联判断不再成立。':'保持这块板的连线不变，只让接触恢复。'))
  strip.innerHTML='<div class="diagnosis" aria-label="同板复扫">'+
    '<div><b>被测针</b>'+link.join('–')+'</div><div><b>仪表通道</b>'+check.channels.join('–')+'</div>'+
    '<div><b>'+(done?'两次不一致':'留意接触变化')+'</b></div>'+btn('restartLesson','重来','plain')+
    (done?btn('backLesson','对照前三轮','textlink'):'')+'</div>'
  more.replaceChildren()
  $('#scope').textContent='本次故意改变接触状态。复扫用于检查读数是否稳定，不增加新的补测轮次。'
}

function repeatLesson(){
  const s=lesson.history.at(-1)
  const {check}=reviewSeries(s).interruption
  const step=s.steps[check.round-s.plan.rounds.length-1]
  const repeat={id:step.id,points:s.plan.points,rounds:[[step.pair]]}
  const recovered=simulateTable(repeat,{ids:s.report.any.examples[0].mapping,bad:0})
  lesson.repeated=compareSweep(s,recovered)
  drawLesson()
}
function explainLesson(){
  const s=lesson.history.at(-1)
  const {next,any}=s.report
  show('<h2>为什么接 '+next.pair.join(' 和 ')+'？</h2>'+
    '<p>现在有 '+any.count+' 种解释。把能走线的针组合逐对算一遍，优先选最坏情况下剩余解释最少的那一对。效果相同时，再比较各结果的分布和线长。</p>'+
    '<h3>这次可能读到什么</h3>'+next.outcomes.map(o=>'<p>'+(o.pair.length?'仪表 '+o.pair.join(' 和 ')+' 通':'全表都不通')+'，还剩 '+o.count+' 种解释。</p>').join('')+
    note('试着点模型上的两根针，看看你的选法能排除几种。试接只做预测，不计入读数。')+cmds(cta('close','回到针床')))
}

function forty(exchange=false){
  const plans=check40
  const which=step<2?'reference':step===2?'economy':'resilient'
  const plan=plans[which]
  const last=step===3?2:step===1?1:0
  const points=plan.points
  const target=reverse
  const mappingFor=row=>points.map(p=>row?41-p.id:p.id)
  const mapping=mappingFor(target)
  const connected=plan.rounds.map(pairs=>pairs.filter(link=>!link.includes(loss)))
  const readings=connected.map(pairs=>({fullScan:true,pairs:remapPairs(pairs,mapping)}))
  const result=resolveWiring(points,plan.rounds,readings,{allowLoss:!!loss})
  const matched=plan.rounds.every((r,i)=>same(r,readings[i].pairs))
  const count=result.count
  const small=step>=2
  const controls='<div class="toggles" role="group" aria-label="测试线接法">'+
    btn('straight','正常线序','',chosen(!reverse))+btn('flipped','两排对调','',chosen(reverse))+'</div>'
  // Watch the same two instrument pairs on each side of a row exchange.
  const channels=last===1?[[6,7],[34,35]]:[[5,6],[35,36]]
  const meterFor=row=>{
    const label='<span>第 '+(last+1)+' 轮仪表</span>'
    if(row===null)return label+'<strong>换排中</strong>'
    const pairs=row===target?readings[last].pairs:remapPairs(connected[last],mappingFor(row))
    return label+channels.map(([a,b])=>{
      const on=pairs.some(pair=>pair.includes(a)&&pair.includes(b))
      return '<strong class="'+(on?'ok':'bad')+'">'+a+'–'+b+(on?' 通':' 断')+'</strong>'
    }).join('')
  }
  const meter='<div class="meter" aria-live="polite">'+meterFor(exchange?!target:target)+'</div>'
  let h,s
  if(step<2){
    h=reverse?'40 根全接错，<br><strong>竟然通过了。</strong>':'两根接反能查出，<br><strong>整排呢？</strong>'
    s=reverse?(step===1?'第二轮换了接法，6、7 号和 34、35 号仍然都通。两轮读数和接对时完全一样。':'5、6 号和 35、36 号交换了位置。两对本来就都通，整张通断表看不出差别。'):'40 根测试线里，任意两根接反，至少有一轮能发现。要是把两排插头一起换个位置呢？'
  }else if(step===2){
    h='少接一条线，<br><strong>反而查清了。</strong>'
    s='第一轮故意不接 5–6。整排反过来，缺的就变成 35–36。两块板就够，前提是每根针都接触可靠。'
  }else{
    h='再让一根针<br><strong>接触不良。</strong>'
    s='第三块板上，把 5–6 补回，再接 1–40。即使整排接反，又有一根针始终不通，也能分清。'
  }
  if(loss&&step===2){h='针没碰到，<br>答案<strong>又多了。</strong>';s='同一根针在每轮都断开，可能会抹掉区分线序的证据。切换到三块板，再查一次。'}
  const primary=step<2?(reverse?cta('step:2','试试少接 5–6'):cta('reverse','把两排对调')):step===2?cta('step:3','再加一块板'):cta('start40','打开这套方案')
  const stats=small?readouts(['做了几轮',plan.rounds.length+' 轮'],[loss?'相容的接法与失联位置':'符合读数的针序',count+' 种',count==='1'?'ok':'bad']):
    readouts(['仅两根接反',plan.audit.detected+' / '+plan.audit.total+' 种能查出','ok'],['两轮读数',matched?'和正常相同':'出现差异',matched&&reverse?'bad':'ok'])
  panel.innerHTML=title('40 针挑战 · 通断推演',h,s,true)+stats+cmds(primary,btn('options40',small?'改失联位置':'看读数','plain'))
  const fault=loss?[loss]:[]
  const source=view==='source'&&!flat
  stageView({points,pairs:source?[]:plan.rounds[last],fault,callouts:loss?[loss]:step===2?[5,6]:[1,40],
    selected:focus?[focus]:step===2?[5,6]:[],name:source?'Source':dirName(last,plan.id),rowSwap:reverse,
    sheet:source?sheet40:null,trace:trace40},
    controls+(focus?readPoint(points[focus-1],mapping[focus-1],loss,source?sheet40.pins[focus-1]:null):meter))
  trace40=null
  trail(['第一轮接相邻针','第二轮错开一针','省掉 5–6','容忍一针失联'])
  $('#scope').textContent='40 针模拟 · 假设每轮完整双向扫描，线序保持不变。'
  more.innerHTML='<div class="toolstrip">'+
    (small?'<div class="toggles">'+btn('loss',loss?'取消 '+loss+' 号失联':'让 2 号失联','',chosen(!!loss))+'</div>':'')+
    (loss?'<strong>不通的是物理针 '+loss+'，对应仪表 '+mapping[loss-1]+' 号</strong>':'')+
    cmds(btn('limits40','用万用表查更快吗？','plain'),btn('start40','查看自检板与复测表 ↗','textlink'))+'</div>'
  if(exchange){
    const display=$('#under .meter')
    return row=>{if(display.isConnected)display.innerHTML=meterFor(row)}
  }
}
function readPoint(p,channel,missing,source){
  const {x,y}=source||p
  return '<div class="readout"><b>'+p.id+' 号针</b><span>'+esc(p.ref)+'.'+esc(p.pin)+'</span><span>仪表 '+esc(channel)+'</span>'+
    (p.id===missing?'<strong class="bad">失联</strong>':'')+'<span>'+(source?'原板 ':'')+'('+fmt(x)+', '+fmt(y)+') mm</span>'+
    (source?'<span>针位第 '+source.line+' 行 · 封装焊盘第 '+source.padLine+' 行</span>':'')+'</div>'
}


// Desktop project workspace. Only explicitly selected files enter this state.
async function useSample(kind,goal,record=null) {
  const previous=project,from=location.hash,epoch=++checkEpoch
  const current=()=>project===previous&&location.hash===from&&epoch===checkEpoch&&!modal.open
  const {source,rows}=await setup(kind)
  if(!current())return
  const sample={source,pcbText:cache.get(kind).pcbText,rows:rows.map(r=>({...r})),face:'top',goal:goal??(kind==='four'?'auto':'resilient'),
    name:kind==='four'?'四针样板':'40 针样板',which:kind,search:'',round:0}
  sample.plan=await design(source,sample.rows,sample)
  if(!current())return
  await prepareSheet(sample,sample.plan)
  if(record){
    const replay=await replayRecord(sample.plan,pinsFor(sample),k=>record.get(k))
    if(!replay.blocked)throw Error('未能重现复扫差异，已保留原工程。')
    sample.series=replay
    sample.origin='lesson'
  }
  if(!current())return
  project=sample
  enterProject('fixture')
  if(!record)window.scrollTo(0,0)
}
function enterProject(to='source'){
  focus=null;view=to
  if(location.hash!=='#project')location.hash='project'
  else render()
}
function resetDesign(){
  drawVersion++;order=null;orderEpoch++;checkEpoch++
  Object.assign(project,{plan:null,sheet:null,coverage:null,inspect:null,trace:null,spacing:null,sheetError:null,series:null,fault:null,preview:null,collapsed:false,stepError:null,round:0,verified:null,rejection:null,error:null})
  focus=null;view='source'
}
function faceOptions(cur){
  return Object.entries(faceLabels).map(([k,v])=>'<option value="'+k+'" '+(cur===k?'selected':'')+'>'+v+'</option>').join('')
}
function options(cur){
  return Object.entries(goals).map(([k,v])=>'<option value="'+k+'" '+(cur===k?'selected':'')+'>'+v+'</option>').join('')
}
function work(){
  const p=project
  if(!p&&local){
    panel.innerHTML=title('嘉立创 EDA 专业版 · 本机联动','从画布上，<br>选出要查的针。','先保存 PCB，在嘉立创里选中器件或独立测试焊盘。读入后可按脚号筛选，核对针号和仪表通道。',true)+
      '<div class="actions after">'+cta('readDesktop','读取嘉立创选区')+btn('localGuide','联动说明','plain')+'</div>'
    const sample=cache.get('four')
    const points=sample.source.board.pads.map((pad,i)=>({...pad,id:i+1}))
    stageView({points,pairs:[],sourceOnly:true,name:'Source',selected:[]},tip('四针示意 · 等待读取当前选区'))
    strip.innerHTML='<div class="toolstrip">可选完整器件、带编号和网络的独立焊盘。请排除文字和走线。</div>'
    more.replaceChildren()
    $('#scope').textContent='本机临时连接 · 不会保存或关闭嘉立创工程。'
    return
  }
  if(!p){
    const data=check40.economy
    panel.innerHTML=title('嘉立创 EDA 专业版','用自己的板，<br>查自己的夹具。','选中工程索引和 PCB 文件，再按实际针序选择焊盘。所有计算都在你的电脑上完成。',true)+
      '<div class="actions after">'+cta('import','选择工程')+btn('start40','先用 40 针样板','plain')+'</div>'
    stageView({points:data.points,pairs:data.rounds[0],selected:focus?[focus]:[],name:dirName(0,data.id)},
      focus?readPoint(data.points[focus-1],data.points[focus-1].channel):tip('预览 · 40 针样板 A'))
    strip.innerHTML='<div class="toolstrip"><h3>还没有工程？</h3>'+cmds(btn('kb84','试试 KB84 五针题 ↗'),btn('sample4','下载四针样板','plain'),btn('sample40','下载 40 针样板','plain'),btn('localGuide','桌面联动说明','plain'))+'</div>'
    more.replaceChildren();$('#scope').textContent='原工程只读 · 新板输出到独立文件夹。'
    return
  }
  const {source,face,rows,plan,round,preview:nextCard}=p
  const {board}=source
  const choices=visiblePads(p).filter(x=>eligible(x,face))
  const byKey=new Map(board.pads.map(x=>[x.key,x]))
  const has=plan?.rounds.length>0
  const sourceView=!has||view==='source'
  const justRows=rows.map((r,i)=>({...byKey.get(r.key),id:i+1,channel:r.channel}))
  const layer=sourceView&&!flat?p.layers?.[face]:null
  const candidate=layer&&p.inspect&&focus===rows.length+1&&choices.find(v=>v.key===p.inspect)
  if(!candidate)p.inspect=null
  const preview=rows.length||layer?justRows:choices.slice(0,64).map((p,i)=>({...p,id:i+1}))
  if(candidate)preview.push({...candidate,id:focus})
  const pts=sourceView?preview:plan.points
  const sheet=layer?sceneSheet(layer,pts,p.onlyPool?p.pool:null):sourceView?p.sheet:null
  if(focus&&focus>pts.length)focus=null
  const selected=pts[(focus||0)-1]
  const controls='<div class="panel-list"><label>接触面<select id="face">'+faceOptions(face)+'</select></label>'+
    '<label>设计目标<select id="goal">'+options(p.goal)+'</select></label></div>'
  const info='<h1 class="topheading">'+esc(board.name)+'</h1><p class="tip">'+
    (p.link?'嘉立创选区':p.which?'内置样板':'本地工程')+' · '+board.pads.length+' 个焊盘，已选 '+rows.length+' 个</p>'
  if(!has){
    panel.innerHTML=info+controls+note(p.error?esc(p.error):plan?emptyDesign(plan):
      p.onlyPool&&!rows.length?'选区共 '+p.pool.size+' 个焊盘，'+faceLabels[face]+'可选 '+choices.length+' 个。先筛选，再把同一面的 2 至 64 个点排进针表。':
      p.link&&rows.length?'请核对下方针号和通道。点选区内的针，可以回到嘉立创定位。':
      rows.length?'按下方表格顺序对应实物针号，核对通道和方向，再生成独立自检板。':layer?'在原板上点焊盘，核对位置后加入针表。也能在下方粘贴位号清单。':'从下方焊盘表依次选点，或在模型上点选第一针。',!!p.error||!!plan)+
      '<div class="actions after">'+(p.spacing?cta('spacing','查看 '+p.spacing.length+' 处间距'):p.onlyPool&&!rows.length?cta('filter','筛选焊盘'):btn('design','设计自检板'+icon,'action',rows.length<2?'disabled':''))+btn('readMap','导入针表','plain')+'</div>'
  }else{
    const a=plan.audit,{located,solved}=p.coverage,n=plan.points.length
    const statement=solved===n?'任一针失联，都能同时确定失联针和接线。':
      located===0?'一针失联时，仅凭这套板还找不出是哪一针。':
      '逐针模拟失联，'+n+' 个位置里能找准 '+located+' 个，其中 '+solved+' 个还能确定针序。'
    panel.innerHTML=info+controls+
      readouts(['自检板',plan.rounds.length+' 块'],['能定位的单对互换',a.localized+' / '+a.total],
        ['符合正常读数的针序',a.permutations+' 种',a.permutations==='1'?'ok':'bad'])+
      (plan.fixed.length?note('前提是 '+plan.fixed.join('、')+' 号针已独立核准。'):'')+
      note(statement,solved!==n)+'<div class="actions after">'+cta('export','导出自检板')+btn('audit','验收详情','plain')+'</div>'
  }
  if(nextCard)panel.innerHTML=title('第 '+nextCard.index+' 次补测 · 单线板','只接 <strong>'+nextCard.pair.join(' 和 ')+'</strong>。','用一块独立板检查这两根针，其他针都不相连。原来的自检板保持不变。',true)+
    cmds(cta('supplement','导出补测板'),btn('round:'+round,'回到原方案','plain'))
  const orientation=face==='bottom'?(sourceView?'背面触点 · 元件面朝上':'背面接触 · 已左右镜像'):''
  const context=layer?((p.onlyPool?'选区内 ':'')+choices.length+' 个可选焊盘 · '+layer.paths.length+' 段同面走线'):''
  let caption=sourceView?tip((orientation?orientation+' · ':'')+(context||(rows.length?'原板选中触点 · 按元件面坐标查看':'预览前 '+pts.length+' 个可用触点，完整列表在下方。'))):
    tip((orientation?orientation+' · ':'')+(nextCard?'补测板 '+nextCard.name:'本轮有 '+plan.rounds[round].length+' 条独立连线')+' · 点一根'+(view==='fixture'?'探针':'线上的焊盘')+'，追到原板焊盘')
  if(selected){
    const src=byKey.get(selected.key),size=sheet?.pins[focus-1]?.size
    const mirrored=face==='bottom'&&has&&plan.points[focus-1]?.key===src.key
    caption='<div class="readout"><b>'+(flat?(sourceView?'原板 · ':'自检板 · '):'')+(candidate?'待选焊盘':rows.length?'第 '+focus+' 针':'触点 '+focus)+'</b><span>'+esc(src.ref)+'.'+esc(src.pin)+'</span><span>'+esc(src.net||'未分配网络')+'</span>'+
      (orientation?'<span>'+orientation+'</span>':'')+'<span>原板 '+pointMM(src)+'</span>'+
      (mirrored?'<span>自检板 '+pointMM(plan.points[focus-1])+'</span>':'')+
      (sourceView&&size?'<span>'+padSize(size)+'</span>':'')+
      (p.link?.keys.has(src.key)?btn('locateDesktop','在嘉立创定位 ↗','textlink','title="移动并缩放视野，选中器件或独立焊盘，回读 PCB 画布"'):'')+
      (candidate?btn('acceptContact','加入针表','minor',rows.length>=64?'disabled':'')+btn('resetView','返回全板','textlink'):
        btn('point','查看定位 ↗','textlink'))+'</div>'
  }
  if(pts.length||layer&&choices.length){
    stageView({points:pts,selected:focus?[focus]:[],sourceOnly:sourceView,pairs:sourceView?[]:nextCard?[nextCard.pair]:plan.rounds[round],
      fault:p.spacing?Array.from(new Set(p.spacing.flatMap(x=>x.ids))):[],
      sheet,candidate:candidate?focus:null,trace:p.trace,name:sourceView?'Source':nextCard?.name??dirName(round,plan.id)},caption)
    p.trace=null
    if(has){
      $('#views').innerHTML=btn('view:source','原板触点','',chosen(sourceView&&!flat))+[
        ['fixture','针床'],['card','自检板'],['flat','俯视']].map(([k,l])=>btn('view:'+k,l,'',chosen(flat?k==='flat':view===k))).join('')
    }
  }else{
    frame=null
    $('#views').replaceChildren();$('#under').innerHTML=tip('此面没有可定位的焊盘，试试切换接触面。')
    $('#canvas').hidden=true;$('#flat').hidden=true;$('#pins').replaceChildren();marks=[]
  }
  strip.innerHTML='<div class="toolstrip"><div class="toggles">'+
    (has?plan.rounds.map((r,i)=>btn('round:'+i,'板 '+String.fromCharCode(65+i)+' · '+r.length+' 条','',chosen(!nextCard&&i===round))).join(''):'<strong>先核实方向，再确定针序。</strong>')+
    '</div>'+cmds(...(has?[btn('order','AI 比方案'),btn('readScan','导入读数'),btn('resume','复算记录','plain'),btn('recheck','回读导出文件'),btn('simulate','模拟错接','plain')]:[btn('order','AI 比方案','minor',rows.length<2?'disabled':''),btn('selectEDA','读入 EDA 选区'),btn('localGuide','桌面联动说明','plain')]))+'</div>'
  more.innerHTML='<div id="result"></div><div class="sectionhead"><h2>针号与焊盘</h2><div class="filters">'+
    (rows.length>1?btn('reorder','按脚号重排','plain'):'')+(p.sheet?btn('sheet','导出定位图','textlink'):'')+btn('readMap','导入针表','plain')+btn('map','导出针表','plain',rows.length<2?'disabled':'')+
    (local?btn('newDesktop','重读嘉立创选区','plain'):btn('selectEDA','读入 EDA 选区','plain'))+btn('localGuide','桌面联动','plain')+'</div></div>'+
    note('在焊盘表里按实物顺序选点。只把单独对过线的通道标为已核准，换针或换通道要重新核准。')+
    '<div id="pinTable"></div><div class="sectionhead"><h3>可选焊盘 · '+faceLabels[face]+'</h3>'+
    '<div class="filters">'+(p.pool?btn('pool',p.onlyPool?'显示全板':'只看选区','plain',chosen(p.onlyPool)):'')+
    '<input type="search" id="search" placeholder="搜位号、网络，或粘贴 H2.1, H2.3" aria-label="搜索焊盘" maxlength="12000" value="'+esc(p.search)+'">'+
    '<select id="sort" aria-label="焊盘排序"><option value="file">按工程原序</option><option value="number" '+(p.sort==='number'?'selected':'')+'>按位号、脚号升序</option></select>'+
    btn('all','按当前顺序选中','minor')+btn('clear','清空选点','plain')+'</div></div><div id="list"></div>'+
    '<details><summary>工程来源与读取提示</summary><p>PCB 版本 '+esc(source.binding.version)+'　工程摘要 '+source.id.slice(0,16)+'</p>'+
    (p.layers?'<p>元件面朝上。浅色底图是该面可识别的原板焊盘、直线、圆弧和普通过孔。绿色高亮表示网名相同，未核查铺铜、内层、阻焊开窗和探针可达性。十字只标中心。缺少可靠板框时只显示坐标范围。</p>':
      p.referenceError?note('底图读取失败。'+esc(p.referenceError),true):'')+
    board.warnings.map(s=>'<p>'+esc(s)+'</p>').join('')+'<p>触点只表示原工程焊盘中心。背面接触在设计时以所选触点的横向中线镜像。'+
    '自检板不沿用原板外形、安装孔或定位销。请单独核准装夹基准。</p></details>'
  showRows()
  showResults()
  $('#scope').textContent=p.link?'本机联动 · 定位会移动视野、替换选区并回读当前画布。':'本机计算 · 自检板只连接已选触点，原工程不改写。'
}
function showRows(){
  const {source,rows}=project
  const coords=new Map(source.board.pads.map(p=>[p.key,p]))
  const pending=(project.pendingMap||[]).filter(({id,key,channel})=>{
    const r=rows[id-1]
    return r&&r.key===key&&r.channel===channel&&!r.verified
  })
  const reminder=pending.length?'<div class="map-review" role="status"><b>旧表的核准标记已取消</b> 请重新对线后再勾选。'+
    '<div class="wire-lookup" role="group" aria-label="待重新核准的线序">'+pending.map(x=>btn('find:'+x.id,'针 '+x.id+' → '+esc(x.channel),'textlink')).join('')+'</div></div>':''
  $('#pinTable').innerHTML=!rows.length?'':reminder+table(['针序','换序','焊盘','通道','已核准','源网名','原板 X / mm','原板 Y / mm','操作'],rows.map((r,i)=>{
    const p=coords.get(r.key)
    return '<tr><td>'+btn('find:'+(i+1),'#'+(i+1),'textlink')+'</td><td>'+
      btn('up:'+i,'↑','',i?'aria-label="上移第 '+(i+1)+' 针"':'disabled')+
      btn('down:'+i,'↓','',i<rows.length-1?'aria-label="下移第 '+(i+1)+' 针"':'disabled')+'</td>'+
      '<td>'+esc(p.ref)+'.'+esc(p.pin)+'</td><td><input type="text" maxlength="32" aria-label="第 '+(i+1)+' 针的通道" data-channel="'+i+'" value="'+esc(r.channel)+'"></td>'+
      '<td><input type="checkbox" data-verified="'+i+'" aria-label="第 '+(i+1)+' 针已独立核准" '+(r.verified?'checked':'')+'></td>'+
      '<td>'+esc(p.net||'未分配')+'</td><td>'+fmt(p.x)+'</td><td>'+fmt(p.y)+'</td><td>'+btn('remove:'+i,'移除','plain')+'</td></tr>'
  }))
  showList()
}
function table(head,rows){
  return '<div class="tablebox"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>'
}
function showList(){
  const {matches:pads,reverse,batch,issues}=findContacts(project)
  const chosen=new Map(project.rows.map((r,i)=>[r.key,i+1]))
  const count=pads.reduce((sum,p)=>sum+Number(!chosen.has(p.key)),0)
  const tooMany=chosen.size+count>64
  const button=more.querySelector('[data-act="all"]')
  button.disabled=!!issues.length||!count||tooMany
  button.textContent=batch?'按清单顺序加入':'按当前顺序选中'
  $('#sort').disabled=batch
  const flip=reverse&&(!pads.length||project.search.trim())?
    ' '+btn('flipSearch','去'+faceLabels[otherSide(project.face)]+'看另 '+reverse+' 个','textlink'):''
  const status=(project.onlyPool?'选区内':'')+'符合 '+pads.length+' 个'+(pads.length>150?'，先列出 150 个。':'。')
  const hint=issues.length?'清单未加入。'+issues.slice(0,3).map(esc).join('，')+(issues.length>3?' 等 '+issues.length+' 项':''):
    tooMany?'整批加入将超过 64 个，请缩小范围或逐个选。':batch?'将按清单顺序追加新焊盘。':'按需要选 2 至 64 个。'
  $('#list').innerHTML=note(status+hint+flip,!!issues.length)+
    table(['加入针表','位号与脚号','网名','板面','X / mm','Y / mm','来源行'],pads.slice(0,150).map(p=>
      '<tr class="'+(chosen.has(p.key)?'chosen':'')+'"><td>'+btn('choose:'+p.line,chosen.has(p.key)?'已选 #'+chosen.get(p.key):'＋ 选中','plain')+
      '</td><td>'+esc(p.ref)+'.'+esc(p.pin)+'</td><td>'+esc(p.net||'未分配')+'</td><td>'+({both:'两面',top:'元件面',bottom:'背面'}[p.side])+
      '</td><td>'+fmt(p.x)+'</td><td>'+fmt(p.y)+'</td><td>'+p.line+'</td></tr>'))
}
function addPads(pads){
  const p=project,have=new Set(p.rows.map(r=>r.key)),used=new Set(p.rows.map(r=>r.channel.toLowerCase()))
  const extra=pads.filter(p=>!have.has(p.key))
  if(extra.length+p.rows.length>64)throw Error('超过 64 针。先缩小范围，再选可独立接触的点。')
  if(!extra.length)throw Error('没有可以新增的焊盘。')
  let n=1
  for(const pad of extra){
    let channel
    do{channel='CH'+String(n++).padStart(2,'0')}while(used.has(channel.toLowerCase()))
    p.rows.push({channel,key:pad.key,verified:false})
  }
  resetDesign()
  focus=p.rows.length
  work()
}
const checkedEvidence=new WeakMap()
function reviewSeries(s){
  if(!checkedEvidence.has(s))checkedEvidence.set(s,reviewReadings(s.plan,s.report,s.steps))
  return checkedEvidence.get(s)
}

function changedSweeps(s){
  const {points}=s.plan
  const delta=s.repeats.at(-1)
  const channelName=pair=>pair.map(id=>esc(points[id-1].channel)).join(' 与 ')
  const changes=delta.changes.map(({round,added,removed})=>{
    const row=(x,was,now)=>'<li><span>'+channelName(x)+'</span><b>'+was+' → '+now+'</b></li>'
    return '<h3>第 '+round+' 轮</h3><ul class="sweep-delta">'+removed.map(x=>row(x,'通','断')).join('')+
      added.map(x=>row(x,'断','通')).join('')+'</ul>'
  }).join('')
  return '<section class="rejected conflict" role="alert"><h2>复扫变了，原判断暂停</h2>'+
    '<p>同一张板，两份表的通断不同。先核对板号、接触和线序，不能再按上一份结果改线。</p>'+
    note((s.report.scan.source==='simulation'?'软件模拟':'人工填写，未核实')+' · 第 '+s.repeats.length+' 份复扫表与首次读数对照。')+
    changes+cmds(cta('record','保存两次读数'),btn('readScan','重新扫描','plain'))+'</section>'
}

function assumptionPreview(s,keep){
  const result=previewChecks(s.plan,s.report,s.steps,keep)
  const example=result.examples.find(e=>s.plan.fixed.some(id=>e.mapping[id-1]!==id))
  const support=keep.length?'保留 '+keep.join('、')+' 号核准':'不依赖针表核准'
  const loss=lossLabel(result.possibleMissing)
  return '<p>'+support+'　<strong>'+result.count+' 种解释</strong></p>'+
    '<p>'+esc(loss)+'</p>'+(example?'<p>一种不同的接法　'+esc(channelChanges(s.plan.points,example.mapping))+'</p>':'')
}
function premiseNote(s){
  const a=reviewSeries(s)
  const parts=[]
  if(a.assumed!==a.unlocked){
    const conflict=a.assumed==='0'
    const lead=conflict?'先检查核准过的线':'这次判断有多依赖针表？'
    const name=c=>'针 '+c.id+' → '+esc(c.channel)
    const check=x=>btn('find:'+x.id,name(x),'textlink')
    const desc=a.minimum?'要保留原判断，最少需独立核实以下 '+a.check.length+' 处对应关系':'建议逐一核对以下对应关系'
    const pairs=a.check.map(check).join('')
    const context=conflict?'保留核准条件时没有相容接法，去掉后有 '+a.unlocked+' 种解释。':
      '按已核准的接线有 '+a.assumed+' 种解释。如果暂时不信这些标记，同样的读数就有 '+a.unlocked+' 种解释。'
    const detail='<fieldset class="assumptions"><legend>只保留勾选的核准项</legend>'+
      s.plan.fixed.map(id=>{
        const p=s.plan.points[id-1]
        return '<label><input type="checkbox" data-assume="'+id+'">针 '+id+' · '+esc(p.ref+'.'+p.pin)+' → '+esc(p.channel)+'</label>'
      }).join('')+'</fieldset>'+
      '<div class="assumed-result" role="status" aria-live="polite">'+assumptionPreview(s,[])+'</div>'+
      note('这里沿用同一套自检板和读数，只试算，不会改动针表、补测建议和保存记录。')
    const stable=a.unlockedLosses.length===1&&a.unlockedLosses[0]?
      ' 只要接触状态没变，这些解释都指向 '+a.unlockedLosses[0]+' 号针失联。':''
    parts.push('<section><h3>'+lead+'</h3>'+note(context+stable)+note((conflict?'请先复查以下对应关系':desc)+'，点针号定位。')+
      '<div class="wire-lookup" role="group" aria-label="建议独立核准的线序">'+pairs+'</div>'+
      '<details><summary>试着撤掉核准，重算同一组读数</summary>'+detail+'</details></section>')
  }
  if(a.interruption){
    const {missing,losses,check}=a.interruption
    const alt=losses.map((id,i)=>id?'第 '+(i+1)+' 轮 '+id+' 号没碰到':'').filter(Boolean).join('，')
    const output=check.channels.map(id=>esc(s.plan.points[id-1].channel)).join(' 与 ')
    parts.push('<section><h3>也可能只是某次没压好</h3>'+
      note('保持接线不动，假设只有'+alt+'。即使 '+missing+' 号每次都接触正常，也会得到这组读数。')+
      note('重扫第 '+check.round+' 轮，板上接 '+check.pair.join(' 和 ')+' 号针。如果 '+output+' 恢复导通，就不能再断定 '+missing+' 号针持续失联。')+'</section>')
  }
  return parts.length?'<div class="premise">'+parts.join('')+'</div>':''
}
function showResults(){
  const {series,plan,verified,rejection,stepError}=project
  const r=series?.report
  const dest=$('#result')
  if(!dest)return
  dest.replaceChildren()
  if(rejection?.pending){
    dest.innerHTML='<div class="toolstrip" role="status">回读尚未完成。切换页面后请重新选择工程目录。</div>'
    return
  }
  if(rejection){
    const {message,difference:d}=rejection
    const tally=d?'<div class="rejectdata"><strong>能发现的单对互换</strong><span>原计划 '+d.detectedBefore+' / '+d.total+
      '</span><span aria-hidden="true">→</span><span>改线后 '+d.detectedAfter+' / '+d.total+'</span></div>':''
    const need=d?.newlyMissed?.length>0?'请先核对铜线和原针表，再决定是否重做自检板。':'核对方案和文件版本后，请重新回读。'
    dest.innerHTML='<section class="rejected" role="alert"><h2>这份板不能按原计划验线</h2>'+
      '<p>'+esc(message)+'</p>'+tally+'<div class="toolstrip"><span>'+need+'</span>'+
      cmds(btn('recheck','重新回读'),d?btn('difference','看接线差异','plain'):'',
        r?.any?btn('savePrior','保存此前的记录','plain'):'')+'</div></section>'
    return
  }
  if(verified)dest.innerHTML='<div class="toolstrip"><strong class="ok">'+esc(verified)+'</strong></div>'
  if(stepError)dest.innerHTML+='<div class="rejected" role="alert"><h3>这次记录未采纳</h3><p>'+esc(stepError)+(r?' 下方仍是上一次已核对的结果。':'')+'</p></div>'
  if(!r)return
  if(series.blocked){
    dest.innerHTML+=changedSweeps(series)
    return
  }
  if(project.collapsed){
    dest.innerHTML+='<div class="toolstrip">'+btn('hideResult','展开读数结果','textlink')+'</div>'
    return
  }
  const {scan,healthy,any,next}=r
  const heading=scan.source==='simulation'?'软件模拟':scan.source==='manual'?'人工录入，未核实':'读数检查'
  let html='<div class="sectionhead"><h2>'+heading+'</h2>'+btn('hideResult','收起','plain')+'</div>'
  if(!any)html+=note(esc(scan.issues.join('。')),true)
  else{
    const count=scan.readings.length,steps=series.steps,prefix=plan.rounds.length
    const partial=scan.status==='partial'
    const channels=ab=>ab.length?ab.map(id=>esc(plan.points[id-1].channel)).join(' 与 ')+' 导通':'全表未通'
    const fixed=plan.fixed.length?'结果依赖 '+plan.fixed.join('、')+' 号针的接线核准。':''
    const scope='已核对 '+count+' / '+(prefix+steps.length)+' 轮。'+fixed+'假设线序不变，至多一针持续失联。'
    if(series.repeats?.length)html+='<p class="repeat-ok" role="status">'+
      series.repeats.length+' 份复扫表与初次读数一致，解释数不变。'+
      (series.repeats.at(-1).identicalText?'这次文件内容与原表完全相同，不能证明做过第二次测量。':'复扫表本身不能证明实际测过。')+'</p>'
    if(partial)html+=note('还有计划板未测完。以下是中间结果，暂不能定案。',true)
    const review=reviewSeries(series)
    const depends=review.assumed!==review.unlocked
    const locations=any.possibleMissing
    const contact=lossLabel(locations)
    const many=locations.length>4
    const uncertain=any.status==='ambiguous'
    html+='<div class="scan-grid"><div class="scan-answer"><h3>'+
      (many?'还不能确定失联位置':(review.interruption?'接触稳定时，':'')+esc(contact))+'</h3>'+(many?note(esc(contact)+'。'):'')+
      (uncertain&&locations.length===1?note('接线仍有 '+any.count+' 种可能。'): '')+
      readouts(['假设全部接触可靠',healthy.count+' 种针序'],['允许一针持续失联',any.count+' 种解释'])+
      note(scope)+(locations.some(Boolean)&&locations.length<=5?'<div class="pin-lookup" role="group" aria-label="可能失联的探针">'+
        locations.filter(Boolean).map(id=>btn('find:'+id,'定位 '+id+' 号针','textlink')).join('')+'</div>':'')+'</div>'
    if(any.status==='contradiction')html+='<section class="next-scan"><h3>'+(depends?'核准项与读数冲突':'请先复扫')+'</h3>'+
      note(depends?'松开核准限制后能找到相容接法。请先复核针表，再排查接触和错板。':
        '没有一种针序符合全部记录。请检查错板、短接或多点失联，不能直接放行。',true)+'</section>'
    else if(partial)html+='<section class="next-scan"><h3>先测下一块计划板</h3>'+
      note('完成全部轮次的双向扫描后，重新导入同一份完整记录。')+
      cmds(btn('round:'+count,'查看计划板 '+String.fromCharCode(65+count)))+'</section>'
    else if(next?.pair){
      const able=!!project.fault
      html+='<section class="next-scan"><h3>下一块板只接 '+next.pair.join(' 和 ')+' 号针</h3>'+
        note('另用一块独立自检板。'+(next.worst===1?'以下任一结果都能分清接线和失联情况。':'测完后最多还剩 '+next.worst+' 种解释。'))+
        '<dl class="outcomes">'+next.outcomes.map(x=>'<div><dt>'+channels(x.pair)+'</dt><dd>剩 '+x.count+' 种</dd></div>').join('')+'</dl>'+
        cmds(able?cta('advance','按原接法继续模拟'):'',btn('preview','看补测板'),btn('supplement','导出补测板'),
          btn('readStep','读回补测目录',able?'plain':'action'))+
        note(able?'继续模拟会保留原接线和接触状态。':'解压后只填写 scan.csv 的 AB、BA 两列。选择带 step.json 的目录，核对板文件和读数。')+'</section>'
    }else if(uncertain){
      const reason={'too-many':'相容解释超过 64 种，未计算最佳补线。',
        indistinguishable:'可布通的单线补测无法再分开这些解释。',
        'round-limit':'已经测完八轮，仍有多种解释。'}[next?.status]
      html+='<section class="next-scan"><h3>还要独立核对'+(locations.length===1?'接线':'接线和接触')+'</h3>'+
        note((reason||'')+'先核实通道对应关系，别按下面的任一示例直接改线。')+'</section>'
    }else{
      const title=review.interruption?'先重扫第 '+review.interruption.check.round+' 轮':
        depends?'先复核 '+review.check[0].id+' 号针的接线':'符合读数的接法'
      const caution=review.interruption?'接触偶尔不良也会给出相同读数，先别换针。':
        depends?'如果核准有误，同样的读数还有其他解释。请先核对下方针表。':'上述判断只在所列前提下成立，仍需独立核实夹具。'
      html+='<section class="'+(depends||review.interruption?'next-scan verify-first':'only-wiring')+'"><h3>'+title+'</h3>'+
        note(caution)+'<p>按当前假设，'+esc(channelChanges(plan.points,any.examples[0].mapping))+'</p></section>'
    }
    html+='</div>'
    if(steps.length){
      html+='<h3 class="progressline">相容解释　'+[steps[0].before,...steps.map(s=>s.after)].join(' → ')+' 种</h3>'+
        '<ol class="step-log">'+steps.map((s,i)=>'<li>第 '+(prefix+i+1)+' 轮　只接 '+s.pair.join('–')+'　'+channels(s.observed[0]||[])+'，余 '+s.after+' 种</li>').join('')+'</ol>'
    }
    if(uncertain){
      html+='<details><summary>查看 '+any.examples.length+' 个相容接法示例（共 '+any.count+' 种解释）</summary>'+
        any.examples.map((e,i)=>'<h3>示例 '+(i+1)+' · '+lossLabel([e.missing])+'</h3>'+
          '<p class="tip">'+esc(channelChanges(plan.points,e.mapping))+'</p>').join('')+'</details>'
    }
    html+=premiseNote(series)+'<div class="actions after">'+btn('record','保存复算记录')+
      (!partial&&!(series.repeats?.length>=8)?btn('readRepeat','复扫对照'):'')+'</div>'+
      (partial?'':note('复扫时保持接线不变。导入原计划完整表，或已测过的一张补测表。'))
  }
  dest.innerHTML+='<section class="result">'+html+'</section>'
}
function padSize(size){
  if(!size)return '仅标中心，轮廓未核准'
  const label=size.shape==='圆'?'Ø '+fmt(size.w)+' mm':size.shape+' '+fmt(size.w)+' × '+fmt(size.h)+' mm'
  return label+(size.draw?'':' · 十字标记中心')
}
function pointInfo(){
  const p=project, item=frame.points[focus-1]
  const pad=p.source.board.pads.find(x=>x.key===item.key)
  const name=esc(pad.ref)+'.'+esc(pad.pin)
  const card=p.plan?.points[item.id-1]
  const mirrored=p.face==='bottom'&&card?.key===pad.key&&p.plan.rounds.length
  show('<h2>'+name+' · 焊盘定位</h2>'+readouts(['原板坐标',pointMM(pad)],
    ...(mirrored?[['自检板 TP'+item.id,pointMM(card)]]:[]),
    ['可接触板面',({both:'两面',top:'元件面',bottom:'背面'}[pad.side])],['网络',esc(pad.net||'未分配')],
    ['原板针位记录','第 '+pad.line+' 行'])+
    (mirrored&&p.sheet?'<p>背面接触。以所选触点的左右边界中点 X = '+Number(p.sheet.mirrorX.toFixed(7))+' mm 为轴，翻转自检板的 X，Y 保持不变。</p>':'')+
    '<p>查原板时元件面朝上，从 PCB 数据原点读数，X 向右，Y 向上。重新定义显示原点会改变编辑器显示值。</p>'+
    (p.plan?.rounds.length?'<p>独立自检板 TP'+item.id+' 对应原板 '+name+'，通道 '+esc(p.rows[item.id-1].channel)+'。</p>':'')+
    (p.sheet?'<p>原焊盘　'+padSize(p.sheet.pins[item.id-1].size)+'。识别出 '+p.sheet.holes.length+' 个非镀圆孔候选，请核对实际定位用途。</p>'+cmds(btn('sheet','导出定位图')):p.sheetError?note(esc(p.sheetError),true):'')+
    '<p>在仓库目录使用下列命令。先用 doctor 确认同一工程的会话号。</p><pre>node cli.mjs locate "&lt;工程完整路径.eprj3&gt;" --pcb "'+esc(p.source.binding.pcbName)+'" --session &lt;会话号&gt; --line '+pad.line+' --select</pre>'+
    note('定位会移动视野，选中所属器件或独立焊盘。请按位号、脚号和坐标复核。'))
}

function sweepCost(plan){
  const n=plan.points.length,rounds=plan.rounds.length
  const pairs=n*(n-1)/2
  return '<p class="scan-cost">'+n+' 根针，每轮要查 '+pairs+' 对。每对正反各测一次，'+rounds+' 轮要填 '+
    (rounds*pairs*2)+' 个读数。不含重扫和后续补测。</p>'
}
function limits40(){
  const plan=check40[step<2?'reference':step===2?'economy':'resilient']
  show('<h2>只怀疑两根线，先拿万用表</h2>'+
    '<p>两端都能碰到，编号可靠，接触也稳定。如果只在“接对了”和“3、4 对调”之间判断，核对 3 号针和它应接的通道就够了。</p>'+
    '<h3>这套板的价值在批量验线</h3>'+
    '<p>测试机能自动扫全表时，可以先算清楚整排插反会不会漏掉，再决定要做几块自检板、接哪几根针。手工逐行抄表并不省事。</p>'+
    sweepCost(plan)+note('这里只计算读数数量。没有测量工时，也没有连接扫描仪。')+cmds(btn('options40','查看模拟读数'),btn('close','返回','plain')))
}
function describe40(){
  const plan=check40[step<2?'reference':step===2?'economy':'resilient']
  const ids=plan.points.map(x=>reverse?41-x.id:x.id)
  const cases=Array.from({length:41},(_,i)=>'<option value="'+i+'" '+(loss===i?'selected':'')+'>'+(i?'物理针 '+i+' 始终不通':'每根接触可靠')+'</option>').join('')
  show('<h2>通断表能看出哪根线接反吗？</h2><p>按仪表通道从小到大排序。两行完全相同，测试机就分不出区别。</p>'+
    (step>=2?'<label>接触状态　<select id="setLoss">'+cases+'</select></label>':'')+
    plan.rounds.map((r,i)=>{
      const read=remapPairs(r.filter(ab=>!ab.includes(loss)),ids)
      return '<h3>第 '+(i+1)+' 轮 · '+(same(read,r)?'读数相同':'有差异')+'</h3><p>预期　'+along(r)+'</p><p>读到　'+along(read)+'</p>'
    }).join('')+note('整排接反时，1 接到 40，2 接到 39，依此类推。这里故意让上下两排交换，原板保持不变。'))
}
function audit(){
  const p=project.plan,a=p.audit
  const {cases,located,solved}=project.coverage,n=p.points.length
  show('<h2>哪些错线还能过关？</h2>'+readouts(
    ['单对互换能发现',a.detected+' / '+a.total],['单对互换能定位',a.localized+' / '+a.total],
    ['与正常读数相同的针序',a.permutations+' 种'])+
    (p.fixed.length?note('假设 '+p.fixed.join('、')+' 号针的接线已独立核准，仍可能接触不良。'):'')+
    (a.witness?'<h3>一种漏检接法</h3><p>'+esc(channelChanges(p.points,a.witness))+'</p>':'')+
    '<h3>哪根针一直没接触到？</h3>'+note('每次只让一根针失联。'+n+' 个位置里，能找到失联针的有 '+located+' 个，能同时确定接线的有 '+solved+' 个。')+
    '<div class="loss-table">'+table(['模拟状态','读数允许的情况','相容解释'],cases.map(v=>'<tr><td>'+(v.missing===null?'全部接触':v.missing+' 号失联')+
      '</td><td>'+esc(lossLabel(v.possibleMissing))+'</td><td class="'+(v.permutations==='1'?'ok':'bad')+'">'+v.permutations+' 种</td></tr>'))+'</div>'+
    '<h3>实际要填多少读数？</h3>'+sweepCost(p)+
    (p.reason?note(esc(p.reason),true):'')+note('自检板 '+esc(p.id.slice(0,8).toUpperCase())+' · 请按字母顺序换板。不能排除短路、间歇接触、测量阈值不合适或自检板自身损坏。'))
}
function importDialog(){
  pending=null
  show('<h2>打开嘉立创 EDA 工程</h2><p>选择专业版保存的本地工程目录，里面应有 .eprj3 和 pcb 子目录。也可以单独选这两个文件。</p>'+
    cmds(cta('openFolder','选择工程目录'),btn('openFiles','选两个文件'))+
    '<p>浏览器可能提示“上传”。文件只在本机读取，网页不会把工程发送给服务器。打开其他工程会清空当前选点和读数。</p>'+
    '<h3>没有现成的工程？</h3>'+cmds(btn('start4','打开四针样板'),btn('start40','打开 40 针样板'),btn('kb84','试试 KB84 五针题 ↗','plain'))+
    '<p>下载原始工程，解压后可以在嘉立创 EDA 专业版里查看。</p>'+cmds(btn('sample4','下载四针工程','plain'),btn('sample40','下载 40 针工程','plain')))
}
async function fileText(f,limit=5e6){
  if(!f||f.size>limit)throw Error('缺少文件，或文件超出 '+Math.round(limit/1e6)+' MB 的限制。')
  try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer())}
  catch{throw Error('文件无法按 UTF-8 读取，请先解压并选择原始文本文件。')}
}
async function importDesktop(){
  if(!local||mode!=='project')return
  const old=project,epoch=drawVersion
  const reply=await local({action:'read'})
  const source=await openSource(reply)
  if(source.id!==reply.sourceId)throw Error('本机原工程版本不符。')
  const pads=checkSelection(source.board,JSON.stringify(reply.selection))
  const set=contactSet(source,pads)
  const art=await localReference(source,reply.pcbText)
  if(mode!=='project'||project!==old||drawVersion!==epoch)throw Error('页面已切换，未替换当前工程。')
  project={source,pcbText:reply.pcbText,...set,...art,goal:'auto',search:'',round:0,
    link:{id:reply.id,keys:set.pool}}
  modal.close();resetDesign();work();window.scrollTo(0,0)
}
async function locateDesktop(){
  if(!local||mode!=='project'||!project?.link)return
  const p=project,current=frame.points[focus-1]
  if(!current||!p.link.keys.has(current.key))throw Error('请先选择本次嘉立创选区内的针。')
  const {id,key,ref,pin,selected,image,framed,viewport}=await local({action:'locate',id:p.link.id,key:current.key})
  if(id!==p.link.id||key!==current.key||selected!==true)throw Error('编辑器未能确认目标器件或独立焊盘。')
  const pad=p.source.board.pads.find(q=>q.key===key)
  if(!pad||ref!==pad.ref||pin!==pad.pin||!/^iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(image))
    throw Error('嘉立创返回的位号、脚号或画布不完整。请核对当前选区。')
  if(mode!=='project'||project!==p||frame.points[focus-1]?.key!==key||modal.open)
    return toast('嘉立创已定位到 '+ref+'.'+pin+'。网页已切换，未显示原画布。')
  show('<div class="located"><div><h2>嘉立创已定位到 '+esc(ref)+'.'+esc(pin)+'</h2>'+
    '<p>'+(p.inspect?'候选焊盘':'第 '+focus+' 针')+' · '+esc(p.source.board.name)+'</p>'+
    '<dl><dt>原板坐标</dt><dd>'+pointMM(pad)+'</dd>'+
    '<dt>网络</dt><dd>'+esc(pad.net||'未分配')+'</dd><dt>原板针位记录</dt><dd>第 '+pad.line+' 行</dd></dl>'+
    '<p class="view-origin">'+(ref==='@PAD'?'已选中独立焊盘。':'已选中所属器件，按脚号核对焊盘。')+'坐标以保存的 PCB 为准。</p>'+
    btn('close','回到模型','minor')+'</div><figure><div class="client-view"><img alt="嘉立创专业版返回的当前 PCB 画布"></div><figcaption>嘉立创 EDA · '+
    (framed?(ref==='@PAD'?'已缩放到独立焊盘':'已缩放到所属器件'):'当前视野，未确认局部缩放')+'</figcaption></figure></div>')
  const img=$('.located img'),view=img.parentElement
  img.onload=()=>{
    if(!img.isConnected||!modal.open||ref==='@PAD'||!framed)return
    const point=previewPoint(pad,viewport,img.naturalWidth,img.naturalHeight)
    if(!point)return
    // The circle is a separate layer. Keep the original screenshot and
    // its aspect ratio, including when the window is resized.
    view.style.setProperty('--ratio',String(img.naturalWidth/img.naturalHeight))
    const ring=document.createElement('span')
    ring.className='client-pin'+(point.y<.32?' down':'')
    ring.style.left=point.x*100+'%'
    ring.style.top=point.y*100+'%'
    ring.setAttribute('aria-hidden','true')
    const tag=ref+'.'+pin
    if(tag.length<=9&&point.x>.16&&point.x<.84){
      const label=document.createElement('b')
      label.textContent=tag
      ring.append(label)
    }
    view.append(ring)
    $('.located .view-origin').textContent='嘉立创选中了整个器件。网页按原板坐标圈出目标脚，画布翻转或旋转后请按脚号核对。'
    const toggle=document.createElement('button')
    toggle.className='textlink'
    toggle.type='button'
    toggle.textContent='查看原图'
    toggle.onclick=()=>{
      ring.hidden=!ring.hidden
      toggle.textContent=ring.hidden?'显示定位圈':'查看原图'
    }
    $('.located figcaption').append(toggle)
  }
  img.src='data:image/png;base64,'+image
}
async function readSource(files,folder){
  const request={}
  pending=request
  const indexes=files.filter(f=>/\.eprj3$/i.test(f.name)&&(!folder||f.webkitRelativePath.split('/').length===2))
  if(indexes.length!==1)throw Error('请选含一个 .eprj3 索引的工程根目录，或同时选择 .eprj3 和 .epcb2 文件。')
  const projectText=await fileText(indexes[0])
  if(!modal.open||pending!==request)return
  const pcbs=listBoards(projectText).flatMap(b=>{
    const hits=files.filter(f=>f.name===b.file&&(!folder||f.webkitRelativePath.split('/').slice(1).join('/')==='pcb/'+b.file))
    if(hits.length>1)throw Error('重复的 PCB 文件，请选择同一工程下的文件。')
    return hits.length?[hits[0]]:[]
  })
  if(!pcbs.length)throw Error('没有找到清单对应的 .epcb2，请检查 pcb 子目录和文件名。')
  Object.assign(request,{projectText,pcbs})
  if(pcbs.length===1)return useBoard(0)
  show('<h2>这个工程有多块 PCB</h2><p>请选择要取焊盘的那一块。</p>'+cmds(...pcbs.map((f,i)=>btn('board:'+i,esc(f.name)))))
}
async function localReference(source,text){
  try{return {layers:await readReference(source,text)}}
  catch(e){return {referenceError:e.message}}
}
async function useBoard(i){
  if(!modal.open||!pending?.pcbs?.[i])return
  const {projectText,pcbs}=pending,f=pcbs[i]
  const request=pending={projectText,pcbs}
  const pcbText=await fileText(f,70e6)
  if(!modal.open||pending!==request)return
  const source=await openSource({projectText,pcbText,pcbName:f.name})
  const face=source.board.pads.some(p=>eligible(p,'top'))?'top':'bottom'
  const art=await localReference(source,pcbText)
  if(!modal.open||pending!==request)return
  project={source,pcbText,...art,rows:[],face,goal:'auto',search:'',round:0}
  pending=null;modal.close()
  enterProject()
}
async function verifyFolder(files){
  const p=project,plan=p.plan,epoch=++checkEpoch
  if(!plan?.rounds?.length)throw Error('请先设计自检板。')
  Object.assign(p,{verified:null,rejection:{pending:true},preview:null,stepError:null})
  work()
  const current=()=>mode==='project'&&project===p&&p.plan===plan&&epoch===checkEpoch
  try{
    const result=await readBundle(p,plan,files)
    if(!current())return
    if(result.plan.id!==plan.id)throw Error('方案已切换，不能沿用其他方案的回读结果。')
    const state={blank:'文件夹中的读数模板尚未填写',incomplete:'文件夹中的读数有变动或不完整',partial:'文件夹中的读数只完成部分轮次',complete:'文件夹中的读数表已填，需独立分析'}[result.template]
    p.rejection=null
    p.verified='方案与板文件一致。'+result.reports.map(r=>r.name.slice(-1)+' 板 '+r.padCount+' 个焊盘、'+r.lineCount+' 条线').join('，')+'。'+state+'。'+
      (p.series?.report?.any?'保留下方的原读数，未用文件夹中的表替换。':'')
  }catch(error){
    if(!current())return
    p.rejection={message:error.message,difference:error.difference}
  }
  work();reveal()
}
async function readBundle(p,plan,files){
  const names=new Set(['plan.json','pinmap.csv','expected.csv','scan.csv','README.txt'])
  for(const [i] of plan.rounds.entries()){
    const dir=dirName(i,plan.id)
    names.add(dir+'/'+dir+'.eprj3');names.add(dir+'/pcb/'+dir+'.epcb2')
  }
  const map=new Map()
  for(const file of files){
    const path=file.webkitRelativePath.split('/').slice(1).join('/')
    if(!names.has(path))continue
    if(map.has(path))throw Error('重名文件，请核对导出目录。')
    map.set(path,await fileText(file,6e6))
  }
  if(map.has('plan.json')&&JSON.parse(map.get('plan.json'))?.id!==plan.id)
    throw Error('这份导出目录对应另一个方案，请核对针表、板面和轮次。')
  return verifyExport(p.source,map)
}
const pinsFor=p=>pinCSV(p.source,p.rows,p.face)
function showSeries(series,fault=null){
  checkEpoch++
  Object.assign(project,{series,fault,preview:null,stepError:null,collapsed:false})
  work();reveal()
}

function submitScan(text,fault=null){
  showSeries(startSeries(project.plan,text),fault)
}

function loadReading(file,repeat){
  return withSeries(async(p,s)=>{
    const text=await fileText(file,5e6)
    if(repeat){
      if(!s)throw Error('请先导入初次读数。')
      const compared=compareSweep(s,text)
      return ()=>showSeries(compared,compared.blocked?null:p.fault)
    }
    const replacement=startSeries(p.plan,text)
    if(!replacement.report.any)throw Error(replacement.report.scan.issues.join('。'))
    if(s?.report.scan.status==='complete'&&replacement.report.scan.status!=='complete')
      throw Error('新表只填了部分轮次。请补齐后再替换完整记录。')
    return ()=>showSeries(replacement)
  })
}

async function withSeries(action){
  const p=project,series=p.series,plan=p.plan,epoch=++checkEpoch
  if(!plan?.rounds?.length||p.rejection)throw Error('请先核对当前自检板。')
  const current=()=>mode==='project'&&p===project&&plan===p.plan&&p.series===series&&epoch===checkEpoch&&!p.rejection
  try{
    const apply=await action(p,series,pinsFor(p))
    if(current())apply()
  }catch(e){
    if(!current())return
    p.stepError=e.message
    p.collapsed=false
    showResults();reveal()
  }
}

function stepAction(action){
  return withSeries(async(p,s,map)=>{
    const req=await requestFor(s)
    if(action==='preview')return ()=>{
      p.preview=req;view='card';focus=null;work()
      if(!flat)bench?.home()
      window.scrollTo(0,0)
    }
    const files=await stepFiles(s,map,p.fault)
    if(action==='supplement')return ()=>saveZip(req.name,files)
    if(!p.fault)throw Error('请按当前补测计划读回完整目录。')
    const result=await acceptStep(s,map,files)
    return ()=>showSeries(result,p.fault)
  })
}

function readSeries(files,resume){
  return withSeries(async(p,s,map)=>{
    const paths=new Map()
    for(const file of files){
      const k=file.webkitRelativePath.split('/').slice(1).join('/')
      if(paths.has(k))throw Error('目录中出现重名文件。')
      paths.set(k,file)
    }
    const read=k=>{
      if(!paths.has(k))throw Error('缺少 '+k+'，请选解压后的完整目录。')
      return fileText(paths.get(k),6e6)
    }
    if(resume){
      const replay=await replayRecord(p.plan,map,read)
      return ()=>showSeries(replay)
    }
    const req=await requestFor(s)
    if(JSON.parse(await read('step.json'))?.id!==req.id)throw Error('补测编号不符。请检查当前方案、轮次和前面的读数。')
    const bundle=new Map()
    for(const key of stepPaths(req))bundle.set(key,await read(key))
    const result=await acceptStep(s,map,bundle)
    // An external observation may legitimately select another branch. Do not
    // silently carry a hidden simulation setting into that branch.
    return ()=>showSeries(result)
  })
}

function reveal(){
  $('#result')?.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'})
}
function simulationOptions(){
  const plan=project.plan
  const opt=plan.points.map(p=>'<option value="'+p.id+'">'+p.id+' · '+esc(p.channel)+(p.verified?'（已核准）':'')+'</option>').join('')
  show('<h2>故意把夹具接错</h2><p>用软件模拟全表双向通断，再交给相同的读数检查器。请选择两根要对调的针，也可让一根针每轮都不通。</p>'+
    '<div class="panel-list"><label>对调第一个位置<select id="simA">'+opt+'</select></label><label>第二个位置<select id="simB">'+opt+'</select></label></div>'+
    '<div class="panel-list"><label>额外失联<select id="simLoss"><option value="0">全部接触可靠</option>'+opt+'</select></label>'+
    '<label>错接方式<select id="simMode"><option value="pair">只换这一对</option><option value="mirror">全部倒序</option><option value="ok">不换线</option></select></label></div>'+
    (plan.fixed.length?note(plan.fixed.join('、')+' 号针的接线已核准，可模拟接触失联。若要调换这些针，先取消相应核准并重新设计。'):'')+
    cmds(cta('runSim','生成并检查读数')))
  const holes=plan.points.filter(p=>!p.verified).map(x=>x.id)
  $('#simA').value=String(holes.length>=2?holes[0]:1)
  $('#simB').value=String(holes.length>=2?holes[1]:2)
  if(holes.length<2)$('#simMode').value='ok'
  syncSimulation()
}
function syncSimulation(){
  const enabled=$('#simMode').value==='pair'
  $('#simA').disabled=$('#simB').disabled=!enabled
  $('#modalError')?.remove()
}
function runSim(){
  const {plan}=project,ids=plan.points.map(x=>x.id)
  const bad=Number($('#simLoss').value),type=$('#simMode').value
  if(type==='pair'){
    const a=Number($('#simA').value)-1,b=Number($('#simB').value)-1
    if(a===b)throw Error('请选择两根不同的针。')
    ;[ids[a],ids[b]]=[ids[b],ids[a]]
  }else if(type==='mirror')ids.reverse()
  const fault={ids,bad}
  const table=simulateTable(plan,fault)
  modal.close()
  submitScan(table,fault)
}

function downloadSample(which){
  const f=exampleFile(which)
  saveZip(which==='four'?'Contact4':'Header40',new Map([[f.projectName,f.projectText],['pcb/'+f.pcbName,f.pcbText]]))
}
function inspectContact(key){
  const p=project
  if(!p||mode!=='project'||!frame?.sheet?.layer||flat)return
  if(Array.isArray(key)){
    const hits=key.map(k=>frame.sheet.layer.pads.get(k)).filter(Boolean)
    return show('<h2>此处有多个焊盘</h2><p>请按网名和来源行选择。</p>'+
      table(['焊盘','网名','原板行',''],hits.map(d=>'<tr><td>'+esc(d.label)+'</td><td>'+esc(d.net)+'</td><td>'+d.line+'</td><td>'+
        btn('inspectLine:'+d.line,'查看','plain')+'</td></tr>'))+cmds(btn('close','取消')))
  }
  if(!frame.sheet.layer.pads.has(key)||p.onlyPool&&!p.pool.has(key))return
  const id=p.rows.findIndex(r=>r.key===key)
  p.inspect=id<0?key:null
  focus=id<0?p.rows.length+1:id+1
  work();bench?.focus(focus)
}
function pick(id,move=true){
  if(mode==='four'&&document.body.classList.contains('retesting'))return
  if(!frame||!Number.isInteger(id)||id<1||id>frame.points.length)return
  if(mode==='follow'&&lesson.history.at(-1).report.next?.pair){
    picking=picking.includes(id)?picking.filter(n=>n!==id):picking.length===2?[id]:[...picking,id]
    drawLesson();return
  }
  if(mode==='four'&&step===1){
    picking=picking.includes(id)?picking.filter(n=>n!==id):picking.length===2?[id]:[...picking,id]
    four();return
  }
  if(mode==='project'&&project&&id===frame.candidate){
    project.inspect=null;focus=null;work();bench?.home();return
  }
  if(mode==='project'&&project&&!project.rows.length){
    addPads([frame.points[id-1]])
    return
  }
  const trace=(mode==='forty'||mode==='project'&&project?.plan?.rounds.length)&&view!=='source'&&!flat
  const closing=focus===id&&!trace
  focus=closing?null:id
  if(trace){
    if(mode==='forty')trace40=id
    else project.trace=id
    view='source'
  }
  render()
  if(trace)return
  if(!flat&&move){
    if(closing)bench.home()
    else bench.focus(id)
  }
}
// A deliberately bad old pin table. This lesson has its own state and
// must never write assumed approvals into an open user project.
let five
function prepareFive(){
  const state=five={keep:new Set(),round:0,later:false}
  openFive().then(k=>{
    if(five!==state||mode!=='kb84')return
    state.case=k
    state.keep=new Set(k.plan.fixed)
    drawFive()
  }).catch(e=>{
    if(five===state&&mode==='kb84'){state.error=e.message;drawFive()}
  })
}
function fiveChannels(pairs){
  return pairs.map(row=>row.map(id=>esc(five.case.plan.points[id-1].channel)).join('–')).join('、')||'未通'
}
function updateFive(){
  const {case:k,keep,later}=five
  const s=later?k.again:k.first
  const answer=previewChecks(k.plan,s.report,s.steps,[...keep])
  const one=answer.count==='1'
  const none=answer.count==='0'
  const alternative=answer.examples[0]
  const wrong=one?k.plan.points.filter((p,i)=>alternative.mapping[i]!==p.id).map(p=>p.id):[]
  const lost=answer.possibleMissing.length===1&&answer.possibleMissing[0]
  let message
  if(later){
    message=none?'旧针表和新读数冲突。试着取消 1 号核准。':
      '单看这次，'+wrong.join('、')+' 号接反，3 号又通了。'
  }else{
    const extra=answer.examples.find(e=>e.mapping.some((v,i)=>v!==i+1))
    const i=extra?.mapping.findIndex((v,i)=>v!==i+1)
    message=one?'按旧针表，只有 3 号失联，线序没错。':
      '都指向 3 号失联，但 '+(i+1)+'、'+extra.mapping[i]+' 号也可能接反。'
  }
  $('#five-answer').innerHTML='<b class="'+(none?'bad':'')+'">'+answer.count+' 种接法</b>'+
    '<span>符合'+(later?'复扫':'首次')+'读数和所选条件</span><p>'+message+'</p>'
  const {points,id,rounds}=k.plan
  const pad=points[focus-1]
  const inferred=later&&one&&pad?points[alternative.mapping[focus-1]-1].channel:null
  const labels=wrong.length?'橙色两针接反。点任意针查看旧针表和复扫结果。':lost?
    '橙色标出疑似失联的针。点任意针查看原焊盘和旧通道。':'旧针表与读数冲突，暂不标出故障针。'
  const caption=pad?'<div class="readout"><b>'+pad.id+' 号针</b><span>'+esc(pad.pin)+'</span>'+
    '<span>旧表 '+esc(pad.channel)+'</span>'+(inferred?'<strong class="'+(pad.channel!==inferred?'bad':'')+'">复扫 '+esc(inferred)+'</strong>':'')+
    '<span>'+pointMM(pad)+'</span></div>':tip(labels)
  stageView({points,pairs:rounds[five.round],fault:lost?[lost]:wrong,selected:focus?[focus]:[],name:dirName(five.round,id)},caption)
}
function drawFive(){
  const {case:k,round,later,keep,error}=five
  if(!k){
    panel.innerHTML=title('KB84 · 五针复核',error?'未能核实例题':'正在核对两块板',esc(error||'检查两份工程、嘉立创回执和模拟读数。'),true)
    strip.replaceChildren();more.replaceChildren()
    $('#viewport').hidden=true;$('#views').replaceChildren();$('#under').replaceChildren();$('#scope').textContent=''
    frame=null
    return
  }
  const head=later?'重压后，<br><strong>读数变了。</strong>':'旧针表，<br><strong>还准吗？</strong>'
  const {plan}=k
  const points=plan.points
  const lead=later?'先暂停原判断。两次接触状态不同，分开算。看看旧针表哪一项对不上。':
    '测试线换过，针表上还勾着两项。试着取消勾选，看看同一组读数能说明什么。'
  const checks=plan.fixed.map(id=>'<label><input type="checkbox" data-fixed="'+id+'" '+
      (keep.has(id)?'checked':'')+'><span>'+id+' 号 → '+esc(points[id-1].channel)+'</span></label>').join('')
  panel.innerHTML=title('KB84 · 五个测点 · 模拟通断',head,lead,true)+
    '<fieldset class="five-keys"><legend>沿用旧针表中的核准</legend>'+checks+'</fieldset>'+
    '<div id="five-answer" role="status" aria-live="polite"></div>'+
    cmds(cta('five:flip',later?'对照首次读数':'重压再测一次'),btn('five:restart','重来','plain'))
  $('#viewport').hidden=false
  updateFive()
  const before=k.first.report.scan.readings[round].pairs
  const changed=k.conflict.repeats[0].changes.find(r=>r.round===round+1)
  strip.innerHTML='<div class="five-strip">'+
    '<div class="toggles" role="group" aria-label="查看自检板">'+[0,1].map(i=>btn('five:'+i,'板 '+(i?'B':'A'),'',chosen(i===round))).join('')+'</div>'+
    '<div><b>板上连针</b>'+along(plan.rounds[round])+'</div><div><b>首次导通</b>'+fiveChannels(before)+'</div>'+
    (later?'<div class="bad"><b>复扫新增</b>'+fiveChannels(changed.added)+'</div>':'')+
    btn('five:proof','看工程和读数 ↗','textlink')+'</div>'
  more.replaceChildren()
  $('#scope').textContent='两块独立自检板 · 通断为模拟值。每次单独分析，假设线序固定，最多一针持续失联。'
}
function operateFive(op){
  const k=five.case
  if(op==='save')return saveZip('KB84_五针复核',fiveFiles(k))
  if(op==='proof'){
    const pads=k.plan.points.map(p=>'<tr><td>'+p.id+'</td><td>'+esc(p.pin)+'</td><td>'+esc(p.channel)+
      '</td><td>'+pointMM(p)+'</td><td>'+p.line+'</td></tr>')
    const readings=k.plan.rounds.map((r,i)=>'<tr><td>'+(i?'B':'A')+'</td><td>'+along(r)+'</td><td>'+
      fiveChannels(k.first.report.scan.readings[i].pairs)+'</td>'+(five.later?'<td>'+fiveChannels(k.again.report.scan.readings[i].pairs)+'</td>':'')+'</tr>')
    show('<section class="review-table"><h2>五个测点，两张独立的板</h2>'+
      '<p>从 KB84 键盘工程取出五个测点，按它们的位置另做 A、B 两张自检板。检查时先取下键盘。请勿在原键盘上连线。</p>'+
      table(['板','板上连针','首次导通',...(five.later?['复扫导通']:[])],readings)+
      '<p>通断为软件模拟。每张板完整扫 10 对通道，正反各测一次。表里只列导通项。</p>'+
      (five.later?'<h3>为什么第一次没看出来？</h3><p>1、2 号线故意接反。A 板把这两针直接连在一起，互换后仍能通。B 板原本能区分它们，但 3 号没压好，2–3 这条线没通。重压后 B 板读到 CH01–CH03，暴露了旧针表里的错误。</p>':'')+
      '<h3>从原板到仪表</h3>'+table(['针','原焊盘','旧针表','原坐标 mm','源行'],pads)+
      '<p>两张独立自检板在嘉立创专业版 '+esc(k.checks[0].version)+' 中各回读 5 个焊盘、2 条线，设计规则检查均为 0 条违规。文件检查各有 1 条引用未能验证的提示。未检查原板质量，未实测硬件。</p>'+
      cmds(cta('five:save','下载两张板和两次读数'),btn('close','回到演练','plain'))+
      note(esc(k.credit)+' · <a href="'+esc(k.origin)+'" target="_blank" rel="noopener">查看开源工程 ↗</a>')+
      note('仅摘取五个测点，另行设计自检板。硬件资料按 CERN-OHL-P-2.0 提供。')+'</section>')
    return
  }
  if(op==='restart'){five.round=0;five.keep=new Set(k.plan.fixed);five.later=false}
  else if(op==='flip'){five.later=!five.later;five.round=1}
  else if(op==='0'||op==='1')five.round=Number(op)
  else return
  focus=null
  drawFive()
  if(!flat)bench?.home()
  if(op!=='restart')document.querySelector('[data-act="five:'+op+'"]')?.focus({preventScroll:true})
}

function render(){
  bench?.stopExchange()
  $('#testResult').textContent=''
  document.body.className=mode
  $('#viewport').hidden=false
  for(const n of document.querySelectorAll('nav a')){
    if(n.getAttribute('href')==='#'+(mode==='kb84'?'compare':mode))n.setAttribute('aria-current','page')
    else n.removeAttribute('aria-current')
  }
  const compare=mode==='compare'
  $('.theatre').hidden=strip.hidden=more.hidden=compare
  $('#comparison').hidden=!compare
  if(compare)showComparison($('#comparison'),$('#scope'))
  else if(mode==='kb84')drawFive()
  else if(mode==='project')work()
  else if(mode==='follow')drawLesson()
  else if(mode==='forty')forty()
  else four()
}
function route(){
  if(!ready)return
  $('#notice').hidden=true
  bench?.clearSwap()
  checkEpoch++;drawVersion++
  mode=['#project','#follow','#forty','#compare','#kb84'].includes(location.hash)?location.hash.slice(1):'four'
  if(modal.open)modal.close()
  step=0;picking=[];focus=null;trace40=null;loss=0;reverse=false;goodDUT=false;quickCheck=false
  if(mode==='follow')restartLesson()
  if(mode==='kb84')prepareFive()
  if(mode==='project'&&project?.origin==='lesson'){
    const sample=project
    delete sample.origin
    requestAnimationFrame(()=>{if(mode==='project'&&project===sample)reveal()})
  }
  view=mode==='project'&&project?(project.plan?.rounds?.length?'fixture':'source'):'fixture'
  window.scrollTo(0,0);render()
}
async function prepareSheet(p,plan){
  if(!plan.rounds.length)return
  p.coverage=lossProfile(plan.points,plan.rounds,{fixed:plan.fixed})
  try{
    const sheet=await datumData(p.source,plan,p.pcbText)
    if(p.plan===plan)p.sheet=sheet
  }catch(e){
    if(p.plan===plan)p.sheetError=e.message
  }
}
async function designNow(){
  const p=project
  resetDesign()
  const epoch=++drawVersion
  try{
    const plan=await design(p.source,p.rows,p)
    if(project!==p||epoch!==drawVersion)return
    p.plan=plan
    await prepareSheet(p,plan)
    if(plan.rounds.length&&epoch===drawVersion)view='fixture'
  }catch(e){if(project===p&&epoch===drawVersion){p.error=e.message;p.spacing=e.spacing||null}}
  if(project===p&&epoch===drawVersion)work()
}
function preserveRows(fn){
  const scroll=['#pinTable','#list'].map(q=>{
    const t=$(q+' .tablebox')
    return [q,t?.scrollLeft||0,t?.scrollTop||0]
  })
  fn()
  for(const [q,x,y]of scroll)$(q+' .tablebox')?.scrollTo(x,y)
}
function changeRows(fn){
  preserveRows(()=>{fn();resetDesign();work()})
}
function removeSlot(rows,i){
  rows.splice(i,1)
  for(const row of rows.slice(i))row.verified=false
}
function useFace(face){
  if(face===project.face)return
  const restore=project.other?.face===face
  const had=project.rows.length
  project=switchFace(project,face)
  drawVersion++;order=null;orderEpoch++;checkEpoch++;focus=null;view='source'
  work()
  if(restore||had)toast(restore?'已恢复'+faceLabels[face]+'针表，保留 '+project.rows.length+' 个触点。':
    '两面的针表分开保留。带入 '+project.rows.length+' 个双面触点，方向和针序需重新核准。')
}
function focusSearch(){
  $('#search').focus({preventScroll:true})
  $('#search').scrollIntoView({block:'center'})
}
function spacingReview(p){
  const index=new Map(p.source.board.pads.map(v=>[v.key,v]))
  const name=row=>{
    const v=index.get(row.key)
    return esc(v.ref+'.'+v.pin)
  }
  const options=commonPins(p)
  const pairs=p.spacing.map(({ids,distance})=>'<tr>'+ids.map(id=>'<td>'+btn('gapPoint:'+id,name(p.rows[id-1]),'textlink')+'</td>').join('')+
    '<td>'+Number(distance.toFixed(6))+'</td></tr>')
  show('<section class="review-table"><h2>'+pairs.length+' 处间距不够</h2>'+
    '<p>自检板焊盘直径 1.27 mm，间隙至少 0.254 mm。点位号回到原板。这是自检板的限制，原 PCB 可能完全合规。</p>'+
    table(['触点一','触点二','中心距 / mm'],pairs)+
    (options.length?'<p>若每个器件只需测一脚，可先预览要保留的针表。</p>'+
      cmds(...options.map(({pin},i)=>btn('leg:'+i,'预览 '+esc(pin)+' 脚')),btn('close','取消','plain')):
      cmds(btn('close','返回针表')) )+'</section>')
}
function legReview(p,i){
  const choice=commonPins(p)[i]
  if(!choice)throw Error('针表已改变。')
  const index=new Map(p.source.board.pads.map(v=>[v.key,v]))
  show('<section class="review-table"><h2>只保留每个器件的 '+esc(choice.pin)+' 脚？</h2>'+
    '<p>将移除 '+(p.rows.length-choice.kept.length)+' 个焊盘。它们不再受检。保留的通道名不变，针号将按下表重新排列，请与夹具核对。</p>'+
    table(['原针号','新针号','焊盘','网名','通道'],choice.kept.map((row,j)=>{
      const pad=index.get(row.key)
      return '<tr><td>'+(p.rows.indexOf(row)+1)+'</td><td>'+(j+1)+'</td><td>'+esc(pad.ref+'.'+pad.pin)+
        '</td><td>'+esc(pad.net||'未分配')+'</td><td>'+esc(row.channel)+'</td></tr>'
    }))+cmds(cta('applyLeg:'+i,'保留这 '+choice.kept.length+' 针'),btn('spacing','返回'),btn('close','取消','plain'))+'</section>')
}
function reorderPreview(p){
  const index=new Map(p.source.board.pads.map(v=>[v.key,v]))
  const name=r=>{
    const pad=index.get(r.key)
    return esc(pad.ref+'.'+pad.pin)+'（行 '+pad.line+'）'
  }
  const changed=byPin(p).flatMap((r,i)=>r.key===p.rows[i].key?[]:[
    '<tr><td>'+(i+1)+'</td><td>'+esc(r.channel)+'</td><td>'+name(p.rows[i])+'</td><td>'+name(r)+'</td></tr>'])
  if(!changed.length)return toast('针表已按位号、脚号升序排列。')
  show('<section class="review-table"><h2>将调整 '+changed.length+' 个针位</h2><p>按位号、脚号升序排。通道留在原位，换过焊盘的针需要重新核准。当前面的设计和读数将清空。</p>'+
    table(['针号','通道','原焊盘','新焊盘'],changed)+cmds(cta('applyReorder','确认重排'),btn('close','取消'))+'</section>')
}
async function action(value){
  const [what,arg]=value.split(':'),n=Number(arg),p=project
  if(what==='close'){modal.close();return}
  if(!ready)throw Error('正在生成初始示例，请稍候。')
  if(document.body.classList.contains('retesting')&&['why','dut','step','rewire'].includes(what))return
  if(what==='follow'){location.hash='follow';return}
  if(what==='kb84'){modal.close();location.hash='kb84';return}
  if(what==='five'&&mode==='kb84'&&five?.case)return operateFive(arg)
  if(mode==='follow'){
    if(what==='undoLesson'&&lesson.history.length>1){
      lesson={...lesson,history:lesson.history.slice(0,-1),repeated:null,repeatView:false}
      picking=[];focus=null
      drawLesson()
      if(!flat)bench?.home()
      return
    }
    if(what==='lessonProject'||what==='confirmLessonProject'){
      if(what==='lessonProject'&&p)return show('<h2>切换到四针样板？</h2>'+
        '<p>会替换「我的工程」中当前的针表和读数。硬盘上的原工程不变。</p>'+
        cmds(cta('confirmLessonProject','切换并复核'),btn('close','返回','plain')))
      modal.close()
      return useSample('four','auto',recordFiles(lesson.repeated,lesson.map))
    }
    if(what==='tryRepeat'||what==='backLesson'){
      lesson.repeatView=what==='tryRepeat'
      focus=null
      drawLesson()
      if(!flat)bench?.home()
      return
    }
    if(what==='runRepeat')return repeatLesson()
    if(what==='restartLesson'){restartLesson();drawLesson();if(!flat)bench?.home();return}
    if(what==='clearTrial'){picking=[];drawLesson();return}
    if(what==='playLesson'||what==='alternate')return playLesson(what==='alternate')
    if(what==='explainLesson')return explainLesson()
    if(what==='lessonRecord'){
      const series=lesson.repeatView&&lesson.repeated||lesson.history.at(-1)
      return saveZip('四针补测_'+lesson.history.length+'轮'+(series.blocked?'_含复扫':''),recordFiles(series,lesson.map))
    }
  }
  if(what==='proof')return handleProof(arg,$('#comparison'),$('#scope'),show,saveZip)
  if(what==='readDesktop')return importDesktop()
  if(what==='locateDesktop')return locateDesktop()
  if(what==='newDesktop')return show('<h2>重新读取嘉立创选区</h2><p>新选区会替换两面的针表和复测结果。需要保留的方案请先导出。重新定位后，编辑器里可能只剩一个器件被选中。</p>'+cmds(cta('readDesktop','读取嘉立创选区'),btn('close','返回')))
  if(what==='import')return importDialog()
  if(['openFolder','openFiles'].includes(what))return $('#'+what).click()
  if(what==='board')return useBoard(n)
  if(what==='start4'||what==='start40'){
    modal.close()
    return useSample(what==='start4'?'four':'forty',what==='start4'?'auto':mode==='forty'?(step<2?'reference':step===2?'economy':'resilient'):'resilient')
  }
  if(what==='sample4'||what==='sample40')return downloadSample(what==='sample4'?'four':'forty')
  if(what==='dut'&&mode==='four'&&(step===0||step===3)){
    const keyboard=document.activeElement?.matches(':focus-visible')
    goodDUT=arg==='good'
    four()
    if(keyboard)$('[data-act="'+value+'"]').focus({preventScroll:true})
    return
  }
  if(what==='rewire')return retest()
  if(what==='why'){
    const fixed=step===3,{dut,wiring,reading,passes}=measureFour(goodDUT,fixed)
    return show('<h2>'+(fixed?'换回测试线，板子没动':goodDUT?'好板被误判':'两次接反，刚好抵消')+'</h2>'+
      readouts(['好板应该是',links(normalBoard)],['这块板上实际是',links(dut),goodDUT?'ok':'bad'],['测试机读到',links(reading),passes?'ok':'bad'])+
      '<p>看 1 号这一路。它本该连到 3 号，板上实际连到 '+dut[0][1]+' 号。'+dut[0][1]+' 号测试线插在 '+wiring[dut[0][1]-1]+' 号孔，机器就读成了 <b>'+along([reading[0]])+'</b>。</p>'+
      '<p>'+(fixed?'插头和插孔的编号对上了，读数也和板上的接线一致。':'3、4 号插头互相插错了孔，机器把'+(goodDUT?'好板判成了坏板。':'坏板判成了好板。'))+'</p>'+
      '<p>图中只展开了 3、4 号测试线，1、2 号已核对。颜色用来区分导线，交叉处有绝缘层。判断对错要看两端连到了哪里。</p>'+
      cmds(cta('step:1',fixed?'重演自检过程':'换上自检板')))
  }
  if(what==='about')return show('<h2>先检查用来测板的夹具</h2><p>根据工程焊盘和实物针表，设计只有几条已知连线的独立自检板。移走被测板，断电，换上自检板，按表测通断。如果读数仍有多种解释，工具会试着挑出有用的下一对。</p>'+
    '<h3>哪些条件要先确认</h3><p>自检板自身已复核，每针独立对应一个通道，换板期间接线固定，每一轮都完整双向扫描。允许至多一针持续失联。异常接触、额外短路、间歇性故障和错误的核准标记都可能误导判断。不能直接据此放行。</p>'+
    '<p>内置案例为软件模拟。外形、夹具装配、定位、间距规则和制造还要在实际工程中复核。请勿在带电板或原板上照图跨接。</p>'+
    '<p><a href="https://github.com/kongdexi-max/fixture-proof-eda/blob/main/REAL-BOARDS.md" target="_blank" rel="noopener">在两份公开工程上复现 ↗</a></p>')
  if(what==='localGuide')return show('<h2>在嘉立创 EDA 专业版里复核</h2><p>1　保存工程副本，选中 .eprj3 与同一目录下 pcb 文件夹里的 .epcb2。核对版本、接触面和针序。</p>'+
    '<p>2　生成方案后解压。每一轮都有独立工程，用专业版打开该轮的 .eprj3，再双击 PCB。核对丝印的八位方案号与板号、TP 焊盘间的连线和实际定位。也可在本地用 desktop 命令验收副本，核对焊盘、直线并执行 DRC。</p>'+
    '<p>3　用“回读导出文件”复核方案号、原板、预期通断和每张自检板。导出后有改动会要求重新核对。</p>'+
    '<h3>从编辑器读取选区</h3><p>本地版在仓库目录构建一次。保存本地文件夹工程，进入要查看的 PCB，选中完整器件或独立测试焊盘。只有一个本地工程时双击 start-local.cmd 即可。多个工程请用下面的命令指定路径。</p>'+
    '<pre>npm ci\nnpm run build\nnode link.mjs "工程路径.eprj3"</pre>'+
    '<p>用本机浏览器打开临时链接。选区超过 64 点或跨板面时，先筛出要测的一组。点针后再点“在嘉立创定位”，会移动并尝试缩放视野，选中器件或独立焊盘，在本机显示嘉立创返回的画布。原始选区会被替换。请勿转发临时链接。</p>'+
    '<p>也可用 selection 命令导出选区 JSON，再在此导入。读取顺序不保证是实物针序。请注意，客户端会把焊盘位置取整到 0.1 mil。未保存的细微位移落在同一格时，可能看不出变化。</p>'+
    '<p><a href="https://github.com/kongdexi-max/fixture-proof-eda/blob/main/EDITOR.md" target="_blank" rel="noopener">官方 CLI 与会话复查说明 ↗</a></p>')
  if(what==='view'){
    if(mode==='project'&&p?.inspect){p.inspect=null;focus=null}
    flat=gpuLost||arg==='flat'
    if(arg!=='flat')view=arg
    render()
    if(gpuLost&&arg!=='flat')return toast('三维显示暂时不可用，已用俯视图显示'+(view==='source'?'原板触点。':'接线。'))
    if(!flat&&focus&&!gpuLost)bench?.focus(focus)
    return
  }
  if(what==='resetView'){focus=null;render();if(!flat)bench?.home();return}
  if(what==='step'){
    modal.close()
    const previously=step
    step=n;focus=null
    if(mode==='four'){
      quickCheck=false
      if(!flat)view='fixture'
      if(n<=1)picking=[]
      if(n===3&&previously!==3){
        step=0
        render()
        return retest(previously===2)
      }
    }else if(mode==='forty'){
      if(view==='source')view='fixture'
      if(n<2)loss=0
      if(n===3&&previously<3&&!loss)loss=2
    }
    render();if(!flat)bench?.home();return
  }
  if(what==='limits40')return limits40()
  if(what==='options40')return describe40()
  if(['straight','flipped','reverse','loss'].includes(what)){
    if(what==='loss'){loss=loss?0:2;return forty()}
    const next=what!=='straight'
    if(next===reverse)return
    reverse=next
    const zoomed=!!focus,keyboard=$('#under')?.contains(document.activeElement)&&document.activeElement?.matches(':focus-visible')
    if(view==='source')view='fixture'
    focus=null
    const exchange=!flat&&view==='fixture'&&!reduced.matches&&!bench?.swapping
    const showReading=forty(exchange)
    if(!flat){
      if(zoomed)bench?.home()
      if(exchange)bench?.swapRows(showReading)
    }
    if(keyboard)$('#under [aria-pressed=true]')?.focus({preventScroll:true})
    return
  }
  if(what==='bridge'||what==='clearPair'){
    picking=what==='bridge'?arg.split(',').map(Number):[];return four()
  }
  if(!p||mode!=='project')throw Error('请先选择工程。')
  const rows=p.rows
  if(what==='readMap')return $('#mapFile').click()
  if(what==='selectEDA')return $('#selection').click()
  if(what==='map')return save('pinmap.csv',pinCSV(p.source,rows,p.face),'text/csv;charset=utf-8')
  if(what==='inspectLine'){
    const pad=p.source.board.pads.find(v=>v.line===n)
    modal.close()
    if(pad)inspectContact(pad.key)
    return
  }
  if(what==='acceptContact'||what==='confirmContact'){
    const selected=frame?.points[focus-1]
    if(!selected||!p.inspect||selected.key!==p.inspect||focus!==frame.candidate)
      throw Error('请选择要加入的原板焊盘。')
    if(p.plan?.rounds.length&&what==='acceptContact')return show('<h2>把 '+esc(selected.ref+'.'+selected.pin)+' 加入针表？</h2>'+
      '<p>针表变化后，当前面的设计和读数会清空。另一面的针表保留。</p>'+
      cmds(cta('confirmContact','确认加入'),btn('close','返回')))
    if(modal.open)modal.close()
    addPads([selected])
    bench?.focus(focus)
    return
  }
  if(what==='filter')return focusSearch()
  if(what==='flipSearch'){useFace(otherSide(p.face));return focusSearch()}
  if(what==='pool'){
    p.onlyPool=!p.onlyPool
    if(!rows.length)focus=null
    preserveRows(work)
    return focusSearch()
  }
  if(what==='spacing'&&p.spacing)return spacingReview(p)
  if(what==='gapPoint'&&p.spacing){
    modal.close()
    p.inspect=null;focus=n;view='source'
    work();window.scrollTo(0,0)
    if(!flat)bench?.focus(n)
    return
  }
  if(what==='leg')return legReview(p,n)
  if(what==='applyLeg'){
    const choice=commonPins(p)[n]
    if(!choice)throw Error('针表已改变。')
    modal.close();changeRows(()=>p.rows=choice.kept)
    if(!flat)bench?.home()
    return
  }
  if(what==='reorder')return reorderPreview(p)
  if(what==='applyReorder'){
    modal.close()
    return changeRows(()=>p.rows=byPin(p))
  }
  if(what==='all'){
    const {matches,issues,batch}=findContacts(p)
    if(issues.length)throw Error('清单有误，请核对每个焊盘后再加入。')
    preserveRows(()=>addPads(matches))
    toast('已按'+(batch?'清单顺序':p.sort==='number'?'位号和脚号升序':'工程文件原序')+'加入新触点。请核对实际针号。')
    return
  }
  if(what==='choose'){
    const pad=findContacts(p).matches.find(x=>x.line===n)
    if(!pad)throw Error('焊盘已改变，请重新选取。')
    const i=rows.findIndex(r=>r.key===pad.key)
    if(i>=0)return changeRows(()=>removeSlot(rows,i))
    return preserveRows(()=>addPads([pad]))
  }
  if(what==='remove')return changeRows(()=>removeSlot(rows,n))
  if(what==='clear')return changeRows(()=>rows.splice(0))
  if(what==='up'||what==='down'){
    const j=n+(what==='up'?-1:1)
    return changeRows(()=>{
      const a=rows[n],b=rows[j]
      rows[n]={...a,key:b.key,verified:false};rows[j]={...b,key:a.key,verified:false}
    })
  }
  if(what==='find'){
    if(flat)view='source'
    if(focus===n)focus=null
    pick(n)
    window.scrollTo({top:0,behavior:reduced.matches?'instant':'smooth'})
    return
  }
  if(what==='point')return pointInfo()
  if(what==='design')return designNow()
  if(what==='order')return orderDialog()
  if(what==='compare')return comparePlans()
  if(what==='copyOrder')return copyOrder()
  if(what==='checkReply')return checkReply()
  if(what==='applyOrder')return previewChoice()
  if(what==='tryBad')return tryBad()
  if(!p.plan?.rounds.length)throw Error('请先生成方案。')
  if(what==='round'){p.preview=null;p.round=n;view='card';focus=null;work();if(!flat)bench?.home();window.scrollTo(0,0);return}
  if(what==='export'){
    const plan=p.plan,files=await exportPlan(p.source,rows,plan)
    if(project!==p||p.plan!==plan)throw Error('方案已切换。请重新导出。')
    return saveZip('FP_'+plan.id.slice(0,8).toUpperCase(),files)
  }
  if(what==='sheet'){
    const {source,plan,pcbText}=p
    const html=await datumHTML(source,plan,pcbText,focus||1)
    if(project!==p||p.plan!==plan)throw Error('方案已变更，请重新导出定位图。')
    return save('定位图_'+plan.id.slice(0,8)+'.html',html,'text/html;charset=utf-8')
  }
  if(what==='audit')return audit()
  if(what==='recheck')return $('#verifyFolder').click()
  if(what==='difference'&&p.rejection?.difference){
    const {changes,newlyMissed,permutationsBefore,permutationsAfter}=p.rejection.difference
    return show('<h2>按铜线复原的接法</h2>'+changes.map(d=>'<h3>'+String.fromCharCode(65+d.round)+' 板</h3>'+
      '<p>计划中有，板上没有　'+esc(d.missing.length?along(d.missing):'无')+'</p>'+
      '<p>板上多出的连线　'+esc(d.extra.length?along(d.extra):'无')+'</p>').join('')+
      '<h3>发生了什么变化</h3><p>新增漏检的单对互换　'+esc(newlyMissed.length?along(newlyMissed):'无')+'</p>'+
      '<p>与正常读数相容的针序从 '+esc(permutationsBefore)+' 种变为 '+esc(permutationsAfter)+' 种。假设独立核准的针不动、接触可靠，按完整通断表复算。未实测。</p>')
  }
  if(p.rejection&&['readScan','readRepeat','freshScan','simulate','runSim','record','supplement','readStep','preview','resume','advance'].includes(what)){
    reveal()
    return toast('回读未通过。请重新回读正确文件，或重新设计自检板。',true)
  }
  if(what==='readScan'&&p.series?.report?.scan.status==='complete')
    return show('<h2>这是同一组读数吗？</h2>'+
      (p.series.blocked?'<p>前后读数不一致。请保存这组记录，核查后再重新扫描。</p>':
        '<p>没有调整过夹具，可以复扫同一张板。请选择原计划的完整读数表，或已测过的某一张补测表。</p>')+
      note('开始新一组会替换当前读数和补测记录。需要留存时请先保存。')+
      cmds(p.series.blocked?'':cta('readRepeat','复扫对照'),btn('freshScan','开始新一组'),btn('record','保存复算记录','plain')))
  if(what==='readScan'||what==='freshScan'){modal.close();return $('#scanFile').click()}
  if(what==='readRepeat'){modal.close();return $('#repeatFile').click()}
  if(what==='hideResult'){p.collapsed=!p.collapsed;showResults();return}
  if(what==='simulate')return simulationOptions()
  if(what==='runSim')return runSim()
  if(what==='record'||what==='savePrior')return saveZip('复算_'+p.plan.id.slice(0,8),recordFiles(p.series,pinsFor(p)))
  if(what==='readStep')return $('#stepFolder').click()
  if(what==='resume')return $('#recordFolder').click()
  if(['advance','supplement','preview'].includes(what))return stepAction(what)
}

async function change(target){
  const p=project
  if(mode==='kb84'&&five?.case&&target.hasAttribute('data-fixed')){
    const id=Number(target.dataset.fixed)
    if(!five.case.plan.fixed.includes(id))return
    if(target.checked)five.keep.add(id)
    else five.keep.delete(id)
    updateFive()
    return
  }
  if(['simMode','simA','simB','simLoss'].includes(target.id))return syncSimulation()
  if(target.id==='setLoss'){loss=Number(target.value);forty();return describe40()}
  if(target.type==='file'){
    const files=[...target.files]
    target.value=''
    if(!files.length)return
    if(['openFolder','openFiles'].includes(target.id))return readSource(files,target.id==='openFolder')
    if(!p||mode!=='project')throw Error('请重新打开工程再导入。')
    if(target.id==='verifyFolder')return verifyFolder(files)
    if(target.id==='stepFolder'||target.id==='recordFolder')return readSeries(files,target.id==='recordFolder')
    if(target.id==='scanFile'||target.id==='repeatFile')return loadReading(files[0],target.id==='repeatFile')
    const plan=p.plan
    const epoch=++checkEpoch
    const current=()=>project===p&&mode==='project'&&p.plan===plan&&epoch===checkEpoch
    let content
    try{content=await fileText(files[0],target.id==='selection'?10e6:5e6)}
    catch(e){if(current())throw e;return}
    if(!current())return
    if(target.id==='mapFile'){
      const {rows,pending}=stageMap(p.source,content,p.face)
      changeRows(()=>{p.rows=rows;p.pendingMap=pending})
      if(pending.length){
        $('#pinTable')?.scrollIntoView({block:'center'})
        toast('针表已读入。旧表中 '+pending.length+' 处核准需重新对线。')
      }
      return
    }
    if(target.id==='selection'){
      const selected=checkSelection(p.source.board,content)
      const set=contactSet(p.source,selected)
      p.pool=set.pool;p.search=''
      const count=selected.filter(a=>!p.rows.some(r=>r.key===a.key)).length
      if(set.onlyPool||selected.some(x=>!eligible(x,p.face))||!count||count+p.rows.length>64){
        p.onlyPool=true
        if(!p.rows.length&&!p.other&&set.face!==p.face)useFace(set.face)
        else work()
        focusSearch();toast('已核对 '+selected.length+' 个候选焊盘。原针表保留，请在选区里筛选。')
        return
      }
      p.onlyPool=false
      addPads(selected);toast('已核对 '+selected.length+' 个焊盘。请按实物重新核准顺序和通道。')
      return
    }
    return
  }
  if(!p)return
  if(target.hasAttribute('data-assume')&&p.series&&!p.series.blocked&&!p.rejection){
    const keep=[...$('#result').querySelectorAll('[data-assume]:checked')].map(el=>Number(el.dataset.assume))
    $('#result .assumed-result').innerHTML=assumptionPreview(p.series,keep)
    return
  }
  if(target.id==='sort'){p.sort=target.value;showList();return}
  if(target.id==='face')return useFace(target.value)
  if(target.id==='goal'){
    p.goal=target.value
    if(p.rows.length>=2)await designNow()
  }
  if(target.hasAttribute('data-verified'))return changeRows(()=>p.rows[Number(target.dataset.verified)].verified=target.checked)
  if(target.hasAttribute('data-channel')){
    const row=p.rows[Number(target.dataset.channel)],ch=target.value.trim()
    if(ch!==row.channel)changeRows(()=>{row.channel=ch;row.verified=false})
  }
}
document.addEventListener('paste',e=>{
  const t=e.target
  if(t.id!=='search'||!e.clipboardData)return
  const len=t.value.length-(t.selectionEnd-t.selectionStart)+e.clipboardData.getData('text/plain').length
  if(len>t.maxLength){
    e.preventDefault()
    toast('清单过长，未粘贴。请分批核对，每次最多 64 个触点。',true)
  }
})
document.addEventListener('input',e=>{
  if(e.target.id==='search'&&project){project.search=e.target.value;showList()}
})
document.addEventListener('change',e=>{$('#notice').hidden=true;change(e.target).catch(fail)})
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act],[data-pin]')
  if(!b||b.disabled||b.getAttribute('aria-disabled')==='true')return
  $('#notice').hidden=true
  if(b.dataset.pin){try{pick(Number(b.dataset.pin))}catch(x){fail(x)}}
  else action(b.dataset.act).catch(fail)
})
document.addEventListener('keydown',e=>{
  if(e.target.closest('#flat [data-act="rewire"]')&&['Enter',' '].includes(e.key)){
    e.preventDefault();if(!e.repeat)retest();return
  }
  const pin=e.target.closest('#flat [data-pin]')
  if(pin&&['Enter',' '].includes(e.key)){e.preventDefault();pick(Number(pin.dataset.pin))}
})
modal.addEventListener('close',()=>{if(!modal.open){pending=null;orderEpoch++;order=null}})
window.addEventListener('hashchange',route)
reduced.addEventListener('change',()=>{if(reduced.matches){bench?.clearSwap();if(document.body.classList.contains('retesting'))render()}})

const film=$('#film')
if(film){
  const player=film.querySelector('video')
  const clips=Array.from(film.querySelectorAll('[data-clip]'))
  function screen(clip){
    for(const c of clips)c.setAttribute('aria-pressed',String(c===clip))
    const file=clip.dataset.file
    if(player.getAttribute('src')!==file){
      player.pause()
      player.src=file
      player.setAttribute('aria-label','先验夹具 · '+clip.textContent+'，含中文字幕')
      film.querySelector('a').href=file
    }else if(player.ended)player.currentTime=0
    player.play().catch(()=>{if(film.open && player.error)toast('无法播放，请试试单独打开。')})
  }
  for(const clip of clips)clip.addEventListener('click',()=>screen(clip))
  $('#watch').addEventListener('click',()=>{
    const id=mode==='four'||mode==='follow'?'quick':mode==='forty'?'film':'proof'
    const clip=clips.find(c=>c.dataset.clip===id)??clips[0]
    film.showModal()
    clip.focus({preventScroll:true})
    screen(clip)
  })
  $('#closeFilm').addEventListener('click',()=>film.close())
  film.addEventListener('close',()=>{if(!film.open)player.pause()})
  film.addEventListener('click',e=>{
    if(e.target!==film)return
    const r=film.getBoundingClientRect()
    if(e.clientX<r.left || e.clientY<r.top || e.clientX>r.right || e.clientY>r.bottom)film.close()
  })
}
async function init(){
  if(!globalThis.crypto?.subtle)throw Error('请用新版浏览器打开 HTTPS 网站或下载的本地单文件。')
  const small=await setup('four')
  small.plan=await design(small.source,small.rows)
  small.map=pinCSV(small.source,small.rows)
  const {source,rows}=await setup('forty')
  check40=Object.fromEntries(await Promise.all(['reference','economy','resilient'].map(async goal=>[goal,await design(source,rows,{goal})])))
  sheet40=await datumData(source,check40.reference,cache.get('forty').pcbText)
  ready=true;route()
}
init().catch(e=>{
  panel.innerHTML=title('先验夹具','无法载入',esc(e.message),true)
  console.error(e)
})

function orderDialog(){
  order=null;orderEpoch++
  show('<h2>这副夹具，做几块板合适？</h2>'+
    '<p>先在本机算出可行的接线方案。需要 AI 帮忙取舍时，再把只含统计和偏好的工单交给你选的模型。</p>'+
    '<div id="conditions" class="panel-list">'+
    '<label>最多几轮<select id="roundLimit"><option value="1">一轮</option><option value="2">两轮</option><option value="3" selected>三轮</option></select></label>'+
    '<label><input type="checkbox" id="needUnique" checked>接触可靠时，能分清完整针序</label>'+
    '<label><input type="checkbox" id="needLoss">有一针一直不通，也得找出位置和针序</label>'+
    '<label class="preference">额外偏好<input id="preference" placeholder="例如，换板很慢，希望少换几次"></label></div>'+
    note('轮次和必需条件请在上面选定。偏好留空可在本机比较，交给模型前请写明最看重什么，勿填工程信息、个人资料或密钥。')+
    cmds(cta('compare','比较当前针表'))+'<div id="proposals"></div>')
  $('#conditions').addEventListener('input',()=>{
    orderEpoch++;order=null
    $('#proposals').replaceChildren();$('#modalError')?.remove()
  })
}
async function comparePlans(){
  const p=project
  const args={face:p.face,maxRounds:Number($('#roundLimit').value),requireUnique:$('#needUnique').checked,
    requireLoss:$('#needLoss').checked,text:$('#preference').value.trim()}
  const request=++orderEpoch,holder=$('#proposals')
  order=null;holder.innerHTML=note('正在按你选的焊盘逐项算接线与覆盖情况…')
  $('#modalError')?.remove()
  let o
  try{o=await prepareOrder(p.source,p.rows,args)}
  catch(e){if(request===orderEpoch){holder.replaceChildren();throw e}return}
  if(request!==orderEpoch||!modal.open||p!==project||holder!==$('#proposals'))return
  order=o
  const rejected=o.choices.filter(c=>!c.eligible)
  const issue=preferenceIssue(o.options.text)
  const dummy=JSON.stringify({ticket:o.ticket,choice:0,priority:0})
  holder.innerHTML='<h3>当前有 '+o.feasible.length+' 套满足要求</h3>'+
    table(['方案','轮次','跨接线','正常针序','失联针和针序均确定','结果'],o.choices.map(c=>'<tr><td>'+c.number+'</td><td>'+c.rounds+'</td><td>'+c.links+
      '</td><td>'+c.permutations+' 种</td><td>'+c.lossSolved+' / '+p.rows.length+'</td><td class="'+(c.eligible?'ok':'bad')+'">'+(c.eligible?'可选':'排除')+'</td></tr>'))+
    (rejected.length?note(rejected.map(c=>'方案 '+c.number+'　'+esc(c.reasons.join('，'))).join('<br>')):'')+
    (!o.feasible.length?note(esc(reviewOrder(o,dummy).reason),true):issue?note(esc(issue)):
    '<h3>请模型选，再用原针表验</h3>'+note('网页不自动发送。核对工单后复制给模型，再粘贴它的 JSON 回复。支持单层 JSON 代码框，请勿附加说明。')+
    '<textarea id="prompt" rows="6" readonly aria-label="待复制工单">'+esc(o.prompt)+'</textarea>'+
    cmds(btn('copyOrder','复制工单'),rejected.length?btn('tryBad','试试故意选错','plain'):'')+
    '<label class="replylabel">模型回复<textarea id="reply" rows="2" spellcheck="false" placeholder="请粘贴原始 JSON"></textarea></label>'+
    cmds(btn('checkReply','复核建议'))+'<div id="decision" role="status"></div>')+
    '<p><a href="https://github.com/kongdexi-max/fixture-proof-eda/blob/main/RESULTS.md" target="_blank" rel="noopener">另看七组模型的口头指令测试 ↗</a></p>'
  $('#reply')?.addEventListener('input',()=>{$('#decision').replaceChildren();$('#reply').removeAttribute('data-demo')})
  holder.scrollIntoView({block:'start'})
}
async function copyOrder(){
  const f=$('#prompt')
  if(!order?.feasible.length||!f||f.value!==order.prompt||preferenceIssue(order.options.text))throw Error('请先确认偏好并重新比较。')
  f.focus();f.select()
  const b=$('[data-act="copyOrder"]')
  try{await navigator.clipboard.writeText(order.prompt);b.textContent='已复制'}
  catch{b.textContent='工单已选中，请按 Ctrl+C'}
}
function tryBad(){
  if(!order)return
  const bad=order.choices.find(c=>!c.eligible)
  if(!bad)return
  const f=$('#reply')
  f.value=JSON.stringify({ticket:order.ticket,choice:bad.number,priority:1})
  f.dataset.demo='yes'
  checkReply()
}
function checkReply(){
  if(!order||!$('#reply'))throw Error('请重新生成工单。')
  const target=$('#decision'),reply=$('#reply')
  const v=checkPastedPreference(order,reply.value)
  target.innerHTML=(reply.dataset.demo?note('手写的错误示例，未调用模型。'):'')+
    (v.wrapped?note('识别到一层代码框。复核时只取框内内容，上方保留原文。'):'')+
    (v.status!=='confirm'?note(esc(v.reason),v.status==='rejected'):
      '<h3>先按你的原话选一次</h3><blockquote>'+esc(order.options.text)+'</blockquote>'+
      '<fieldset id="pickPriority"><legend>哪一项优先？选完再对照模型建议。</legend>'+
        preferences.map((name,i)=>'<label><input type="radio" name="preference" value="'+(i+1)+'">'+name+'</label>').join('')+
      '</fieldset><div id="confirmed" aria-live="polite"></div>')
  if(v.status==='confirm'){
    const expected=reply.value
    $('#pickPriority').addEventListener('change',()=>{
      if(reply.value!==expected)return checkReply()
      const d=decision()
      const box=$('#confirmed'),pick=d.approved
      if(!pick){box.innerHTML=note(esc(d.reason||'请重新选择优先级。'),true);return}
      const proposed=d.review.choice, different=d.status==='corrected'
      const comparison=!different?'目标一致。两边都选了方案 '+pick.number+'。':
        proposed.number===pick.number?'优先级不同，算出来都选方案 '+pick.number+'。':
        '模型选了方案 '+proposed.number+'。按你的目标重算，应选方案 '+pick.number+'。'
      const known=project.plan?.goal===pick.goal
      const n=project.rows.length
      const metrics=[
        ['优先考虑',preferences[d.proposed-1],preferences[d.confirmed-1]],
        ['自检板',proposed.rounds+' 块',pick.rounds+' 块'],
        ['跨接线',proposed.links+' 条',pick.links+' 条'],
        ['失联针和针序均确定',proposed.lossSolved+' / '+n,pick.lossSolved+' / '+n],
        ['失联时最多剩下',proposed.worst+' 种解释',pick.worst+' 种解释']
      ]
      box.innerHTML=note(comparison,different)+table(['','模型建议','按你的目标'],metrics.map(([name,left,right])=>
        '<tr><th scope="row">'+name+'</th><td>'+left+'</td><td>'+right+'</td></tr>'))+
        note(known?'当前正在使用这套方案，保留已有读数。':project.series?'切换方案会清空当前读数，请先保存复算记录。':'预览只改变自检方案，原工程保持不变。')+
        cmds(cta('applyOrder',known?'回到当前方案':'预览方案 '+pick.number))
      box.scrollIntoView({block:'nearest'})
    })
  }
  target.scrollIntoView({block:'nearest'})
}

function decision(){
  if(!order||!$('#reply'))throw Error('请重新生成工单。')
  return checkPastedPreference(order,$('#reply').value,Number($('#pickPriority input:checked')?.value))
}

async function previewChoice(){
  const d=decision()
  if(!d.approved)return checkReply()
  modal.close()
  if(project.plan?.goal!==d.approved.goal){
    project.goal=d.approved.goal
    await designNow()
  }
  window.scrollTo(0,0)
}
