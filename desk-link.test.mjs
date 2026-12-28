import test from 'node:test'
import assert from 'node:assert/strict'
import {serveLink} from './desk-link.mjs'

const html='<body data-local-link><script>void 0</script></body>'

test('临时页面只绑定本机，入口不含会话材料。只为本页的明确操作分发请求',async t=>{
  const calls=[]
  const link=await serveLink({html,dispatch:async q=>{
    calls.push(q)
    return {contacts:4}
  }})
  t.after(link.close)
  const {origin,hash,hostname}=new URL(link.url)
  assert.equal(hostname,'127.0.0.1')
  const page=await fetch(origin)
  assert.equal(page.status,200)
  assert.equal(await page.text(),html)
  assert.equal(page.headers.get('cache-control'),'no-store')
  assert.equal(page.headers.get('referrer-policy'),'no-referrer')
  assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/)
  assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/)
  assert.equal(page.headers.has('access-control-allow-origin'),false)
  const request=(path,headers={},q={action:'read'})=>fetch(origin+path,{method:'POST',
    headers:{origin,'Content-Type':'application/json','X-Fixture-Link':hash.slice(7),...headers},body:JSON.stringify(q)})
  assert.equal((await request('/selection',{origin:'null'})).status,403)
  assert.equal((await request('/selection',{'X-Fixture-Link':''})).status,403)
  assert.equal((await request('/selection',{'Content-Type':'text/plain'})).status,403)
  assert.equal((await request('/selection',{},'a'.repeat(4097))).status,413)
  assert.equal((await request('/other')).status,404)
  assert.equal((await fetch(origin+'/selection')).status,404)
  assert.deepEqual(calls,[])
  assert.deepEqual(await (await request('/selection')).json(),{ok:true,result:{contacts:4}})
  assert.deepEqual(calls,[{action:'read'}])
})

test('过期版本的页面不能用于本机联动',async()=>{
  await assert.rejects(serveLink({html:'<html></html>'}),/重新运行 npm run build/)
})
