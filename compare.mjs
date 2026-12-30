import goodView from './control-good.png'
import blindView from './control-blind.png'
import gapView from './control-gap.png'
import {replayControls} from './control-replay.mjs'
import {replayEndpoints} from './endpoint-replay.mjs'
import {replayExample} from './case-replay.mjs'
import {remapPairs} from './mirror.mjs'

const photos={good:goodView,blind:blindView,gap:gapView}
const format=pairs=>pairs.map(pair=>pair.join('–')).join('、')
const labels={good:'左侧纵线',blind:'下排横线',gap:'左侧断线'}
let data, reversed=false, first=true
const prompt='两块板都通过了嘉立创的设计规则检查。已确认 1、2 号线接对了。'
const meter=(a,b)=>'<span class="meterpair">'+a+'<span>–</span>'+b+'</span>'

function side(key){
  const {pairs,drc}=data.results[key]
  const after=remapPairs(pairs,[1,2,4,3])
  const caught=format(after)!==format(pairs)
  const word=first?'选这块试试':!reversed?'接线正常':caught?'读数变了，能查出':'读数没变，会漏检'
  const state=first?'choose':!reversed?'normal':caught?'hit':'miss'
  return '<article class="side '+state+'">'+
    '<button class="tryboard" data-act="proof:'+key+'" type="button" aria-label="'+
    (first?'选接 '+format(pairs)+' 的板':'查看'+labels[key]+'的嘉立创原始画布')+'"'+
    (first?'':' title="放大查看嘉立创原始画布"')+'>'+
      '<span class="proofview"><span class="proofzoom">'+
        '<img width="737" height="608" alt="'+labels[key]+'连接 '+format(pairs)+'" src="'+photos[key]+'">'+
        '<span aria-hidden="true">TP1</span><span aria-hidden="true">TP2</span>'+
        '<span aria-hidden="true">TP3</span><span aria-hidden="true">TP4</span></span></span>'+
      '<span class="readintro">接 '+format(pairs)+'<span>DRC '+drc.totalCount+' 条违规</span></span>'+
      '<span class="boardstatus">'+word+(first?'　↗':'')+'</span></button>'+
    '<div class="proofmeter"><span>正常读数 '+meter(...pairs[0])+'</span>'+
    '<span class="indicator" aria-hidden="true">→</span><span>'+(first?'接反后':reversed?'接反后':'换回后')+
      ' '+(first?'<b class="meterpair">?</b>':meter(...(reversed?after:pairs)[0]))+'</span></div>'+
    '</article>'
}

export function showComparison(root,scope,op='intro'){
  if(op==='intro'){
    first=true
    reversed=false
    if(!data){
      scope.textContent='正在核对原工程、接线和端点记录'
      root.replaceChildren()
      replayControls().then(async verified=>{
        const offsets=await replayEndpoints(verified)
        data={...verified,offsets}
        if(document.body.classList.contains('compare'))showComparison(root,scope)
      }).catch(e=>{
        if(document.body.classList.contains('compare')){
          root.textContent='对照工程未能复算。'+e.message
          scope.textContent='本次无法确认结果。'
        }
      })
      return
    }
  }else{
    first=false
    reversed=!reversed
  }
  const headline=first?'哪块板能查出接反？':!reversed?'线换回来了，两块都正常。':
    op==='blind'?'只接 3 和 4，查不出来。':'接上 1 号针，就能看出区别。'
  const explain=first?prompt+'选一块自检板，试试 3、4 号线接反时会怎样。':
    reversed?'1 号不动，仪表把另一端的 3 号读成了 4 号。右边只连了 3 和 4，互换后还是这两根。':
    '刚才变的是夹具的接线。两块自检板没有改过，仪表现在都读到了各自应通的那一对。'
  root.innerHTML='<div class="proofintro"><div><h1>'+headline+'</h1><p>'+explain+'</p></div>'+
    '<button type="button" class="action" data-act="proof:toggle">'+(reversed?'换回 3、4 号线':'对调 3、4 号线')+
      '<svg width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h4c4 0 6 10 10 10h4m-4-4 4 4-4 4M3 17h4c1 0 2-1 3-2m4-6c1-1 2-2 3-2h4m-4-4 4 4-4 4"/></svg></button></div>'+
    '<div class="sidebyside">'+side('good')+side('blind')+'</div>'+
    '<div class="proofend"><button type="button" class="plain" data-act="kb84">旧针表还准吗？试试五针 ↗</button>'+
    '<button type="button" class="plain" data-act="proof:gap">线头偏了，就算断线吗？ ↗</button>'+
    '<button type="button" class="plain" data-act="proof:ai">AI 多选了一块板，值吗？ ↗</button>'+
    '<div class="actions"><button type="button" class="plain" data-act="proof:record">看检查记录 ↗</button>'+
    '<button type="button" class="minor" data-act="proof:export">下载三份对照工程</button></div></div>'
  scope.textContent=first?'嘉立创 EDA 画布局部 · 通断读数为模拟值。':'点击电路图查看嘉立创原始画布。通断读数为模拟值。'
}

export function handleProof(key,root,scope,show,saveZip){
  if(!data||!document.body.classList.contains('compare'))return
  const {results,entries,version}=data
  if(key==='ai')return showExample(show)
  if(key==='export')return saveZip('先验夹具-三组对照',entries)
  if(!first&&(key==='good'||key==='blind'))key='photo-'+key
  if(key.startsWith('photo-')&&Object.hasOwn(photos,key.slice(6))){
    const item=results[key.slice(6)]
    return show('<h2>'+labels[item.name]+' · DRC '+item.drc.totalCount+' 条违规</h2>'+
      '<img class="fullshot" src="'+photos[item.name]+'" alt="'+labels[item.name]+'的嘉立创原始画布">'+
      '<div class="actions"><button type="button" data-act="proof:record" class="minor">回到检查记录</button></div>')
  }
  if(key==='gap'){
    const rows=data.offsets.filter(r=>[0,20,31,32,200].includes(r.offset)).map(r=>{
      const gap=r.offset-31
      const position=!r.offset?'对准中心':gap===0?'两边刚好相切':gap>0?'间隔 '+gap+' mil':'线头仍在焊盘内'
      return '<tr><td>'+r.offset+' mil</td><td>'+position+'</td><td class="'+(r.violations?'bad':'')+'">'+
        r.violations+' 条</td><td>'+(r.accepted?'一致':gap>0?'断线，拒绝':'偏心，拒绝')+'</td></tr>'
    })
    return show('<h2>只差 1 mil，检查结果变了。</h2>'+
      '<p>从 3 号焊盘中心往回缩短铜线。焊盘半径 25 mil，加上线头半径 6 mil，刚好是 31 mil。</p>'+
      '<div class="tablebox edge-table"><table><thead><tr><th>缩短</th><th>按尺寸计算</th><th>DRC 违规</th><th>原计划复核</th></tr></thead><tbody>'+
      rows.join('')+'</tbody></table></div>'+
      '<p>DRC 检查连接，原计划还要求线头对准焊盘中心。偏了 20 mil 仍有接触，但不能按原计划验收。</p>'+
      '<img class="gapshot" src="'+gapView+'" alt="嘉立创 EDA 中缩短 200 mil 的铜线与两处黄色标记">'+
      '<p>图中缩短了 200 mil（5.08 mm）。两处黄色标记对应同一条线的未连接提示。回到 PCB 第 52 行，可以核对改动的端点。</p>'+
      '<p>以上是专业版 '+version+' 对这组文件的检查记录。1 mil 等于 0.0254 mm。没有测量实物。</p>')
  }
  if(key==='record'){
    const {good,blind,gap}=results
    return show('<h2>同一块板，三种接法</h2><p>嘉立创 EDA 专业版 '+version+
      '。三份板的板号、位置和丝印相同。以下是本次桌面检查的记录，网页只在本机复算文件。</p>'+
      '<div class="proofrecord">'+[good,blind,gap].map(item=>'<button type="button" data-act="proof:photo-'+item.name+'"><img src="'+photos[item.name]+'" alt="'+
        labels[item.name]+'"><b>'+labels[item.name]+'</b><span>DRC '+item.drc.totalCount+' 条违规</span></button>').join('')+'</div>'+
      '<p>'+blind.message+'</p><p>TP1 到 TP4 是测试点的位号。圆点中的数字 1 是各自的封装脚号。点击原图放大查看。</p>'+
      '<div class="actions"><button class="minor" data-act="proof:export">下载三份对照工程</button>'+
      '<a target="_blank" rel="noopener" href="https://github.com/kongdexi-max/fixture-proof-eda/blob/main/NATIVE.md">复算方法 ↗</a></div>')
  }
  if(!['good','blind','toggle'].includes(key))return
  const keyboard=document.activeElement?.matches(':focus-visible')
  showComparison(root,scope,key)
  if(keyboard)root.querySelector('[data-act="proof:'+key+'"]')?.focus({preventScroll:true})
}

// One shape per independently generated board. Red rings mark the simulated
// contact fault, not a cut in the copper. Labels are the original pin numbers.
function miniature(pairs,missing){
  const at=[null,[28,24],[106,24],[28,78],[106,78]]
  const track=pairs.map(([a,b])=>'<path d="M'+at[a].join(' ')+' L'+at[b].join(' ')+'" stroke="#ffd073" stroke-width="6"/>').join('')
  const pins=at.slice(1).map(([x,y],i)=>{
    const mark=missing===i+1
    return '<g transform="translate('+x+' '+y+')">'+
      (mark?'<circle r="19" fill="none" stroke="#ffa48a" stroke-width="3"/>':'')+
      '<circle r="14" fill="'+(mark?'#cc380b':'#fae4a5')+'"/>'+
      '<text text-anchor="middle" y="6.6" font-size="19" font-weight="700" fill="'+(mark?'white':'#15362a')+'">'+(i+1)+'</text></g>'
  }).join('')
  return '<svg role="img" aria-label="连接 '+format(pairs)+'" viewBox="0 0 134 102">'+track+pins+'</svg>'
}

function exampleSide(title,plan,missing){
  const {readings,count,possibleMissing}=plan.scenarios.find(c=>c.missing===missing)
  const options=possibleMissing.filter(n=>n!==null).join('、')
  const info=count==='1'?(missing===null?'针序正确，全部接触':'只有 '+missing+' 号针失联'):
    possibleMissing.includes(null)?'全接触或 '+options.replace('、',' 或 ')+' 号针失联':options.replace('、',' 或 ')+' 号失联，3、4 也可能接反'
  return '<section><div class="choicehead">'+title+'<b>'+plan.rounds.length+' 块板</b></div>'+
    '<div class="miniboards">'+plan.rounds.map((pairs,i)=>
    '<div>'+miniature(pairs,missing)+'<span>'+(readings[i].length?'读到 '+format(readings[i]):'没有导通')+'</span></div>').join('')+
    '</div><strong class="'+(count==='1'?'ok':'bad')+'">'+count+' 种解释</strong><span>'+info+'</span></section>'
}

async function showExample(show){
  const record=__PUBLIC_W01__
  show('<p id="caseBusy">正在用四针样板复算这份公开工单…</p>')
  const busy=document.getElementById('caseBusy')
  const active=()=>busy.isConnected && busy.closest('dialog')?.open
  let result
  try{result=await replayExample(record)}
  catch(e){if(active())busy.textContent=e.message;return}
  if(!active())return
  const choices=[null,1,2,3,4]
  show('<div id="caseReview"><h2>AI 多选了一块板，值吗？</h2>'+
    '<p>我说「每换一次板都得重新定位，少换板更重要。」<br>MiMo V2.6 Flash 却优先查失联。接触良好时，两种方案都能查出 3、4 号接反。</p>'+
    '<div class="losspick" role="group" aria-label="选择一根针模拟失联"><b>模拟失联</b>'+
    choices.map(n=>'<button type="button">'+(n===null?'无':n+' 号')+'</button>').join('')+'</div>'+
    '<div class="casesides" aria-live="polite" aria-atomic="true"></div>'+
    '<p>假设 1、2 号线已核准。依次让一根针失联，四次里能同时确定失联针和完整针序的，一块板有 <b>'+
    result.requested.lossSolved+'</b> 次，两块板有 <b>'+result.proposed.lossSolved+'</b> 次。</p>'+
    '<details><summary>查看 W01 公开记录和模型答复</summary><p>这条答复来自公开记录。网页在本机复算两套接法和模拟读数，不调用模型，也不读取你的工程。</p>'+
    '<pre></pre><pre></pre><a target="_blank" rel="noopener noreferrer" href="https://github.com/kongdexi-max/fixture-proof-eda/blob/main/WORKORDER-RUN.md">查阅全部 24 条工单记录 ↗</a></details></div>')
  const review=document.getElementById('caseReview')
  const fields=review.querySelectorAll('pre')
  fields[0].textContent=record.prompt
  fields[1].textContent=record.raw
  const buttons=review.querySelectorAll('button')
  const display=missing=>{
    buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(choices[i]===missing)))
    review.querySelector('.casesides').innerHTML=exampleSide('按原话',result.requested,missing)+
      exampleSide('按 AI 建议',result.proposed,missing)
  }
  buttons.forEach((b,i)=>b.addEventListener('click',()=>display(choices[i])))
  display(3)
}
