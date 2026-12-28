import {build} from 'esbuild'
import {publicCase} from './case-replay.mjs'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('.',import.meta.url))
const read=name=>readFile(new URL(name,import.meta.url),'utf8')
const published=publicCase((await read('workorder-mimo.jsonl')).trim().split('\n').map(JSON.parse))
const [{outputFiles},template,css,icon]=await Promise.all([
  build({absWorkingDir:root,entryPoints:['app.mjs'],minify:true,platform:'browser',loader:{'.png':'dataurl'},
    define:{__PUBLIC_W01__:JSON.stringify(published)},
    target:['chrome111','firefox115','safari17'],format:'iife',legalComments:'inline',bundle:true,write:false}),
  read('desk.html'),read('desk.css'),read('probe.svg')
])
const notices=await Promise.all(['three','fflate'].map(async lib=>
  lib+'\n'+(await read('node_modules/'+lib+'/LICENSE')).replaceAll('--','—')))
const content=template.replace('__icon__',()=> 'data:image/svg+xml;base64,'+Buffer.from(icon).toString('base64'))
  .replace('__css__',()=>css).replace('__app__',()=>outputFiles[0].text.replace(/<\/script/gi,'<\\/script'))+
  '\n<!--\n'+(await read('LICENSE'))+'\n'+notices.join('\n')+'\n-->\n'
if(/__(app|icon|css)__/.test(content)) throw Error('网页未完整生成')
await mkdir(new URL('dist/',import.meta.url),{recursive:true})
await writeFile(new URL('dist/index.html',import.meta.url),content)
console.log('dist/index.html · '+Buffer.byteLength(content)+' bytes')
// The public preview forbids inline scripts. Give each release a new JS
// name so an already-open engineering page never loads a different script.
const bundle=outputFiles[0].contents
const asset='eda-'+createHash('sha256').update(bundle).digest('hex').slice(0,16)+'.js'
const tag='<script src="'+asset+'"></script>'
let web=content.slice(0,content.indexOf('<script>'))+tag+content.slice(content.lastIndexOf('</script>')+9)
if(!web.includes(tag)||web.includes('<script>'))throw Error('静态入口脚本不符')
await mkdir(new URL('dist/site/',import.meta.url),{recursive:true})
// The movie is opt-in for the hosted version only. Offline builds never
// fetch a remote asset. No recording or voice model is bundled with the source.
const clips=[]
for(const [id,label] of [['quick','入门 30 秒'],['film','换排 48 秒'],['proof','复核 2 分钟']]){
  const flag='--'+id
  if(!process.argv.includes(flag))continue
  const path=process.argv[process.argv.indexOf(flag)+1]
  if(!/\.mp4$/i.test(path||''))throw Error(flag+' 需要演示片 MP4 路径')
  const movie=await readFile(path)
  if(movie.toString('ascii',4,8)!=='ftyp')throw Error('演示片容器不符')
  const file='eda-'+createHash('sha256').update(movie).digest('hex').slice(0,16)+'.mp4'
  await writeFile(new URL('dist/site/'+file,import.meta.url),movie)
  clips.push({id,label,file})
  console.log('dist/site/'+file)
}
if(clips.length){
  const menu=clips.map(({id,file,label})=>
    '<button type="button" data-clip="'+id+'" data-file="'+file+'" aria-pressed="false">'+label+'</button>').join('')
  web=web.replace('<!--film-button-->',
    '<button id="watch" type="button" aria-label="播放演示片" aria-haspopup="dialog"><svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="11" fill="currentColor"/><path d="M10 7.5 17 12 10 16.5Z" fill="white"/></svg><span>看演示</span></button>')
    .replace('<!--screening-->',
    '<dialog id="film" aria-label="先验夹具视频演示"><div><div class="clips" role="group" aria-label="选择演示片">'+menu+
    '</div><a target="_blank" rel="noopener noreferrer">单独打开 ↗</a><button type="button" id="closeFilm" aria-label="关闭视频">×</button></div>'+
    '<video controls playsinline preload="none"></video></dialog>')
}
await writeFile(new URL('dist/site/'+asset,import.meta.url),bundle)
await writeFile(new URL('dist/site/eda.html',import.meta.url),web)
console.log('dist/site/eda.html + '+asset)
if(process.argv.includes('--serve')){
  const port=Number(process.env.PORT||4173)
  const server=createServer((req,res)=>{
    if(!['/','/index.html'].includes(req.url.split('?')[0])||!['GET','HEAD'].includes(req.method)){
      res.writeHead(404).end();return
    }
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','text/html; charset=utf-8')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.end(req.method==='HEAD'?undefined:content)
  })
  server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
}
