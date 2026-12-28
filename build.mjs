import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('.',import.meta.url))
const read=name=>readFile(new URL(name,import.meta.url),'utf8')
const [{outputFiles},template,css,icon]=await Promise.all([
  build({absWorkingDir:root,entryPoints:['app.mjs'],minify:true,platform:'browser',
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
const web=content.slice(0,content.indexOf('<script>'))+tag+content.slice(content.lastIndexOf('</script>')+9)
if(!web.includes(tag)||web.includes('<script>'))throw Error('静态入口脚本不符')
await mkdir(new URL('dist/site/',import.meta.url),{recursive:true})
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
