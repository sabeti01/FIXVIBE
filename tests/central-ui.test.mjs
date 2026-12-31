import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {randomBytes} from 'node:crypto'
import worker from '../dist/central/index.js'
import {fixture} from './client-fixture.mjs'
import pkg from '../package.json' with {type:'json'}

const origin='https://fixvibe-connect.fixam01.chatgpt.site'
const state=new Map()

test('Public HEAD matches GET metadata without a body, a private lookup or a consent flow',async()=>{
 let accesses=0
 const env={BUCKET:{get(){accesses++;throw Error('unexpected account lookup')}},FXV_SECRET:randomBytes(32).toString('base64')}
 const head=path=>worker.fetch(new Request(origin+path,{method:'HEAD',headers:{'oai-authenticated-user-id':'test-owner'}}),env)
 for(const path of ['/','/support','/privacy','/terms','/plugin.zip','/health','/favicon.ico','/robots.txt','/sitemap.xml',
    '/.well-known/oauth-authorization-server','/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/api/mcp']){
   const response=await head(path),get=await worker.fetch(new Request(origin+path),env)
   assert.equal(response.status,path==='/favicon.ico'?204:200,path)
   assert.equal(response.status,get.status)
   assert.equal(response.body,null,path)
   for(const name of ['content-type','content-disposition','cache-control','referrer-policy','x-content-type-options']){
     assert.equal(response.headers.get(name),get.headers.get(name),path+' '+name)
   }
   assert.equal(response.headers.get('set-cookie'),null)
   await get.arrayBuffer()
 }
 for(const path of ['/oauth/authorize','/oauth/register','/oauth/token','/oauth/revoke','/api/grant/check','/setup','/handoff','/unknown']){
   const result=await head(path)
   assert.equal(result.status,404,path)
   assert.equal(result.body,null)
   assert.equal(result.headers.get('location'),null)
 }
 for(const path of ['/api/mcp','/mcp']){
   const result=await head(path)
   assert.equal(result.status,405)
   assert.equal(result.headers.get('allow'),'POST')
   assert.equal(result.body,null)
 }
 assert.equal(accesses,0)
})
test('Public sitemap advertises only static navigation and never reflects the account or query',async()=>{
 const robots=await worker.fetch(new Request(origin+'/robots.txt'),{})
 assert.ok((await robots.text()).includes('Sitemap: '+origin+'/sitemap.xml'))
 const result=await worker.fetch(new Request(origin+'/sitemap.xml?site=example.invalid',{headers:{'oai-authenticated-user-id':'example.invalid'}}),{})
 assert.match(result.headers.get('content-type'),/^application\/xml/)
 const xml=await result.text()
 assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]),['/','/support','/privacy','/terms'].map(p=>origin+p))
 assert.doesNotMatch(xml,/example\.invalid|oauth|setup|mcp|plugin\.zip/)
})
test('health reports review rollout only with both gates and an explicit pilot boundary',async()=>{
 const settings={FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:'private-pilot',FXV_REVIEW_ROLLOUT:'review'}
 for(const missing of [null,...Object.keys(settings)]){
   const env={...settings}
   if(missing)delete env[missing]
   const health=await (await worker.fetch(new Request(origin+'/health'),env)).json()
   assert.equal(health.review_rollout,!missing)
   assert.equal(JSON.stringify(health).includes('private-pilot'),false)
 }
})
test('only approved local consent pages allow their specific loopback form target',async()=>{
 const f=await fixture()
 const local='http://127.0.0.1:53421/callback'
 for(const redirect_uri of [local,'https://chatgpt.com/connector_platform_oauth_redirect']){
   const {client_id}=await f.registration({redirect_uris:[redirect_uri]})
   const fields=new URLSearchParams({client_id,redirect_uri,resource:origin+'/api/mcp',response_type:'code',state:'test-state',code_challenge_method:'S256',code_challenge:randomBytes(32).toString('base64url')})
   const page=await worker.fetch(new Request(origin+'/oauth/authorize?'+fields,{headers:f.identity}),f.env)
   assert.equal(page.status,200)
   const policy=page.headers.get('Content-Security-Policy')
   assert.equal(policy.split('form-action ')[1],"'self' https://chatgpt.com"+(redirect_uri===local?' '+local:''))
   assert.equal((await page.text()).includes('independently verified'),redirect_uri===local)
 }
})
async function screen(login,hash='',env={},siteData,failFirst=false){
  const req=new Request(origin+'/',{headers:login?{'oai-authenticated-user-id':'sample-user'}:{}})
  const res=await worker.fetch(req,env)
  assert.equal(res.status,200)
  const html=await res.text()
  const script=html.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/)
  assert.ok(script&&res.headers.get('Content-Security-Policy').includes(script[1]))
  assert.equal(res.headers.get('Referrer-Policy'),'no-referrer')
  const links=[],copies=[]
  const el=()=>({append(){},replaceChildren(){},hidden:true,textContent:'',click(){return this.onclick()}})
  const elements=Object.fromEntries([...html.matchAll(/ id="([a-z-]+)"/g)].map(m=>[m[1],el()]))
  const calls=[]
  let cleaned=false
  runInNewContext(script[2],{
    URLSearchParams,URL,atob,location:{pathname:'/',hash},
    navigator:{clipboard:{writeText:async text=>copies.push(text)}},
    document:{getElementById:name=>elements[name],querySelectorAll:()=>[],createElement:name=>{
      const element=el()
      if(name==='a')links.push(element)
      return element
    }},
    history:{replaceState(_,s,url){cleaned=url==='/'}},
    sessionStorage:{setItem:(k,v)=>state.set(k,v),getItem:k=>state.get(k),removeItem:k=>state.delete(k)},
    setTimeout(fn,delay){if(delay>=300&&delay<=700)queueMicrotask(fn)},
    fetch:async(path,opts)=>{
      const args=JSON.parse(opts.body)
      calls.push({path,action:args.action,site:args.site})
      if(failFirst&&calls.length===1)return {ok:false,status:503,json:async()=>({})}
      return {ok:true,json:async()=>({connected:true,sites:[siteData||{site:args.site}]})}
    }
  })
  return {calls,elements,cleaned,html,links,copies}
}
test('Add site is public and links only to a fixed dashboard on a manually entered HTTPS installation',async()=>{
 state.clear()
 for(const owner of [false,true]){
   const {elements,html,calls}=await screen(owner,'#site=https://fake.example&lang=en')
   assert.ok(html.includes('href="/plugin.zip?v='+pkg.version+'" download="FIXVIBE-'+pkg.version+'.zip"'))
   const repo='https://github.com/sabeti01/FIXVIBE'
   if(pkg.version==='8.1.0-rc.1'){
     const ref='d4359945147bbaed48d09530f9ac4bef70dc001f'
     assert.ok(html.includes(repo+'/tree/'+ref+'"'))
     assert.ok(html.includes(repo+'/blob/'+ref+'/docs/v8.fa.md"'))
     assert.ok(html.includes(repo+'/blob/'+ref+'/docs/v4-coverage.md"'))
     assert.ok(!html.includes(repo+'/releases/tag/v'+pkg.version))
   }else assert.ok(html.includes(repo+'/releases/tag/v'+pkg.version+'"'))
   const input=elements['wp-address'],link=elements['wp-open']
   assert.ok(!elements['start-site'].hidden&&link.hidden&&!link.href)
   input.setAttribute=(key,value)=>{input[key]=value}
   link.removeAttribute=key=>{delete link[key]}
   function fill(value){input.value=value;input.oninput()}
   for(const suffix of ['/store/','/store','/store/wp-admin/','/store/wp-admin/admin.php']){
     fill('https://site.example'+suffix)
     assert.equal(link.href,'https://site.example/store/wp-admin/admin.php?page=fixvibe')
     assert.equal(link.hidden,false)
   }
   fill('https://site.example/فروشگاه')
   assert.equal(link.href,'https://site.example/'+encodeURIComponent('فروشگاه')+'/wp-admin/admin.php?page=fixvibe')
   for(const address of ['','http://site.example','//site.example','javascript:void(0)','https://user@site.example','https://site.example:8080','https://site.example/file?q=1','https://site.example/a#b','https://site.example/a/../b','https://site.example/a%2fb','https://site.example/a\\b','https://site.example/%00']){
     fill(address)
     assert.ok(link.hidden&&!link.href)
   }
   assert.deepEqual(calls.map(c=>c.action),owner?['status']:[])
   assert.ok(!JSON.stringify([...state]).includes('site.example'))
 }
 state.clear()
})
test('only status retry on startup, client assets require explicit publisher configuration',async()=>{
 state.clear()
 const on=await screen(true,'',{FXV_CODEX_LOOPBACK:'1',FXV_CLIENT_RELEASE:pkg.version,FXV_CHROME_STORE_ID:'a'.repeat(32)},undefined,true)
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(on.calls.map(c=>c.action),['status','status'])
 assert.equal(on.html.split('releases/download/v'+pkg.version+'/FIXVIBE-Codex-').length-1,1)
 assert.ok(on.html.includes('FIXVIBE-Codex-windows-x64-'+pkg.version+'.zip'))
 assert.doesNotMatch(on.html,/FIXVIBE-Codex-(darwin|linux)/)
 const manual=await screen(true,'',{FXV_CODEX_LOOPBACK:'1',FXV_CLIENT_RELEASE:pkg.version})
 assert.ok(manual.html.includes('FIXVIBE-Chrome-Launcher-'+pkg.version+'.zip'))
 assert.ok(manual.html.includes('/blob/'+(pkg.version==='8.1.0-rc.1'?'d4359945147bbaed48d09530f9ac4bef70dc001f':'v'+pkg.version)+'/docs/v5-sessions.md'))
 assert.ok(on.html.includes('chromewebstore.google.com/detail/'+'a'.repeat(32)))
 const off=await screen(true,'',{FXV_CODEX_LOOPBACK:'1',FXV_CLIENT_RELEASE:'invalid',FXV_CHROME_STORE_ID:'../bad'})
 assert.doesNotMatch(off.html,/releases\/download|chromewebstore\.google/)
 const ticket=['FX2',Buffer.from('https://wp.example.org/wp-json/fixvibe/v1/pair').toString('base64url'),randomBytes(16).toString('hex'),randomBytes(24).toString('hex')].join('.')
 const fresh=await screen(true,'#pair='+ticket,{},undefined,true)
 fresh.elements.accept.onclick()
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(fresh.calls.map(c=>c.action),['pair'])
 state.clear()
})
test('Web setup copies only the public endpoint, authorized users can reopen chat',async()=>{
 state.clear()
 const entry={site:'site.example',profile:'public_v4',grant_expires:new Date(Date.now()+3600000).toISOString(),granted_tools:['site_info']}
 const active=await screen(true,'',{},entry)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(active.links.filter(a=>a.href==='https://chatgpt.com/').length,1)
 assert.doesNotMatch(active.html,/Awaiting verification in chat|منتظر بررسی در گفتگو/)
 assert.match(active.html,/Assistant access granted/)
 assert.match(active.html,/id="open-plugins"[^>]+href="https:\/\/chatgpt.com\/plugins"/)
 active.elements.endpoint.textContent=origin+'/api/mcp'
 await active.elements['open-plugins'].onclick()
 assert.deepEqual(active.copies,[origin+'/api/mcp'])
 const expired=await screen(true,'',{FXV_LISTING_URL:'https://chatgpt.com/plugins/fixture'},{...entry,grant_expires:'2000-01-01'})
 await new Promise(resolve=>setImmediate(resolve))
 assert.ok(!expired.links.some(a=>a.href==='https://chatgpt.com/'))
 assert.ok(!expired.elements['open-plugins'])
 assert.match(expired.html,/href="https:\/\/chatgpt.com\/plugins\/fixture"/)
})
for(const [kind,path] of [['pretty','/team/wp-json/fixvibe/v1/pair'],['plain','/team/?rest_route=/fixvibe/v1/pair']]){
 test('WordPress to signed-in consent, '+kind+' permalinks',async()=>{
   state.clear()
   const ticket=['FX2',Buffer.from('https://wp.example.org'+path).toString('base64url'),randomBytes(16).toString('hex'),randomBytes(24).toString('hex')].join('.')
   const first=await screen(false,'#pair='+ticket)
   assert.ok(first.cleaned&&first.elements.login&&state.size===1)
   assert.equal(first.calls.length,0)
   const {elements,calls}=await screen(true)
   assert.equal(state.size,0)
   assert.equal(elements.domain.textContent,'wp.example.org/team')
   assert.equal(calls.length,0)
   elements.accept.onclick()
   assert.deepEqual(calls,[{path:'/setup',action:'pair',site:'wp.example.org/team'}])
 })
}
test('An expired sign-in handoff cannot submit a site connection',async()=>{
 state.set('fxv_pending',JSON.stringify({ticket:'expired',until:Date.now()-100}))
 const {elements,calls}=await screen(true)
 elements.accept.onclick()
 assert.equal(calls.length,0)
 assert.equal(state.size,0)
})
test('Codex onboarding preserves only display hints after login and checks the publisher rollout flag',async()=>{
 state.clear()
 const ticket=['FX2',Buffer.from('https://wp.example.org/wp-json/fixvibe/v1/pair').toString('base64url'),randomBytes(16).toString('hex'),randomBytes(24).toString('hex')].join('.')
 const first=await screen(false,'#pair='+ticket+'&profile=public_v4&lang=en&client=codex')
 assert.ok(first.cleaned)
 const {elements,html,calls}=await screen(true,'',{FXV_CODEX_LOOPBACK:'1'})
 assert.match(elements.profile.textContent,/Selected WordPress permissions/)
 assert.equal(elements.codex.hidden,false)
 assert.equal(elements.chatgpt.hidden,true)
 assert.ok(html.includes('codex mcp add fixvibe --url '+origin+'/api/mcp'))
 assert.equal(state.has('fxv_pending'),false)
 assert.deepEqual(JSON.parse(state.get('fxv_display')),{lang:'en',client:'codex'})
 assert.equal(calls.length,0)
 elements.web.onclick()
 assert.equal(elements.codex.hidden,true)
 assert.equal(elements.chatgpt.hidden,false)
 const off=await screen(true,'#client=codex&lang=en')
 assert.doesNotMatch(off.html,/codex mcp add/)
 assert.deepEqual(off.calls.map(c=>c.action),['status'])
 state.clear()
})
