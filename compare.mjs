import goodView from './control-good.png'
import blindView from './control-blind.png'
import gapView from './control-gap.png'
import {replayControls} from './control-replay.mjs'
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
      scope.textContent='正在逐一核对三份工程文件'
      root.replaceChildren()
      replayControls().then(verified=>{
        data=verified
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
    '<div class="proofend"><button type="button" class="plain" data-act="proof:gap">如果铜线真的断了呢？ ↗</button>'+
    '<div class="actions"><button type="button" class="plain" data-act="proof:record">看检查记录 ↗</button>'+
    '<button type="button" class="minor" data-act="proof:export">下载三份对照工程</button></div></div>'
  scope.textContent=first?'嘉立创 EDA 画布局部 · 通断读数为模拟值。':'点击电路图查看嘉立创原始画布。通断读数为模拟值。'
}

export function handleProof(key,root,scope,show,saveZip){
  if(!data||!document.body.classList.contains('compare'))return
  const {results,entries,version}=data
  if(key==='export')return saveZip('先验夹具-三组对照',entries)
  if(!first&&(key==='good'||key==='blind'))key='photo-'+key
  if(key.startsWith('photo-')&&Object.hasOwn(photos,key.slice(6))){
    const item=results[key.slice(6)]
    return show('<h2>'+labels[item.name]+' · DRC '+item.drc.totalCount+' 条违规</h2>'+
      '<img class="fullshot" src="'+photos[item.name]+'" alt="'+labels[item.name]+'的嘉立创原始画布">'+
      '<div class="actions"><button type="button" data-act="proof:record" class="minor">回到检查记录</button></div>')
  }
  if(key==='gap'){
    const {totalCount}=results.gap.drc
    return show('<h2>少了 5.08 毫米，线没接上。</h2>'+
      '<img class="gapshot" src="'+gapView+'" alt="嘉立创 EDA 中断开的铜线与两处黄色标记">'+
      '<p>保留原来的网络名，只缩短铜线。嘉立创的设计规则检查报了 '+totalCount+
      ' 条未连接。工具也在第 52 行发现了断线，没把它当成另一套能用的接法。</p>'+
      '<p>另一块横着接的板，铜线和它自己的网络定义一致。要知道它能不能查错，还要拿原来的测试计划对一遍。</p>')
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
