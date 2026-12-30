// Optional test using a locally installed Codex CLI, no browser or account.
// Uses only a temporary file credential store, a local issuer and synthetic data.
// Translate the issuer URL at the boundary. The actual registration, consent,
// PKCE and token exchange use the gateway handlers.
import {spawn} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {pathToFileURL} from 'node:url'
import pkg from '../package.json' with {type:'json'}
import {createInterface} from 'node:readline'
import worker from '../dist/central/index.js'
import assert from 'node:assert/strict'
import {fixture} from './client-fixture.mjs'
import {inspectAccess} from '../codex/verify.mjs'
import {origin,audience} from '../src/central-store.js'
import {metadata,resource} from '../src/central-oauth.js'

// An isolated WordPress test can also provide its already-paired Worker.
// In that mode only the external identity and loopback transport are simulated.
function wordpressIssuer({mf,identity,permissions}){
 const post=async(path,data,consent=false)=>{
  const json=path==='/oauth/register'
  return mf.dispatchFetch(origin+path,{method:'POST',redirect:'manual',
   headers:{'Content-Type':json?'application/json':'application/x-www-form-urlencoded',...(consent?{...identity,Origin:origin}:{})},
   body:json?JSON.stringify(data):new URLSearchParams(data).toString()})
 }
 return {
  registration:async data=>(await post('/oauth/register',data)).json(),
  exchange:async data=>(await post('/oauth/token',data)).json(),
  async prompt(params){
   const page=await mf.dispatchFetch(origin+'/oauth/authorize?'+new URLSearchParams(params),{headers:identity})
   const flow=(await page.text()).match(/name="flow" value="([^"]+)"/)?.[1]
   assert.ok(flow,'Missing WordPress CLI consent')
   return {async submit(){
    const r=await post('/oauth/authorize',{flow,choice:'allow',site_0:'1',...Object.fromEntries(Object.keys(permissions).map(k=>['tool_0_'+k,'1']))},true)
    assert.equal(r.status,303)
    return new URL(r.headers.get('Location'))
   }}
  }
 }
}
export async function testClient(wp,returns=0){
const f=wp?wordpressIssuer(wp):await fixture()
let reads=0
const originalFetch=globalThis.fetch
if(!wp)globalThis.fetch=async (url,options)=>{
 assert.equal(url,f.site.url)
 const {params}=JSON.parse(options.body)
 assert.equal(params.site_id,'example.org/shop')
 assert.ok(['connector_status','site_info'].includes(params.name))
 reads++
 const info={...f.site.v4,central:true,read:true,review:true,site:params.site_id,profile:f.site.profile,fixvibe:pkg.version,url:'https://'+params.site_id}
 return Response.json({result:{content:[{type:'text',text:JSON.stringify(info)}]}})
}
let issued=false,done=false,oauthError=''
const server=createServer(async (req,res)=>{
 const route=req.url.split('?')[0]
 function reply(data,code=200){
  res.writeHead(code,{'Content-Type':'application/json'})
  res.end(JSON.stringify(data))
 }
 try{
  if(route==='/api/mcp'){
   let body=''
   for await (const chunk of req)body+=chunk
   const opts={method:req.method,headers:req.headers,...(body?{body}:{})}
   const result=wp?await wp.mf.dispatchFetch(audience,opts):await worker.fetch(new Request(audience,opts),f.env)
   for(const [key,value] of result.headers)res.setHeader(key,value.replaceAll(origin,local))
   res.statusCode=result.status
   res.end(await result.text())
   return
  }
  if(route.startsWith('/.well-known/oauth-protected-resource'))return reply(localize(resource))
  if(route==='/.well-known/oauth-authorization-server')return reply(localize(metadata))
  let body=''
  for await (const chunk of req)body+=chunk
  if(route==='/oauth/register')return reply(await f.registration(JSON.parse(body)),201)
  if(route==='/oauth/token'){
   const fields=Object.fromEntries(new URLSearchParams(body))
   fields.resource=translate(fields.resource)
   const result=await f.exchange(fields)
   issued=true
   return reply({...result,resource:local+'/api/mcp'})
  }
  return reply({},404)
 }catch(e){oauthError='server '+route+' '+(e.data?.code||e.message);reply({error:'invalid_request'},400)}
})
server.listen(0,'127.0.0.1')
await once(server,'listening')
const local='http://127.0.0.1:'+server.address().port
const localize=o=>JSON.parse(JSON.stringify(o).replaceAll(origin,local))
function translate(value){
 assert.equal(value,local+'/api/mcp','The CLI did not send the exact MCP resource')
 return audience
}
const home=mkdtempSync(join(tmpdir(),'fxv-cli-'))
const isolated={cwd:home,windowsHide:true,env:{...process.env,CODEX_HOME:home,NO_PROXY:'127.0.0.1',no_proxy:'127.0.0.1'}}
async function callWithCodex(){
 const app=spawn('codex',['app-server'],isolated)
 const closed=new Promise(resolve=>app.once('close',resolve))
 app.stderr.resume()
 const lines=createInterface({input:app.stdout})[Symbol.asyncIterator]()
 let id=0
 function write(data){app.stdin.write(JSON.stringify(data)+'\n')}
 async function rpc(method,params){
  write({jsonrpc:'2.0',id:++id,method,params})
  for(;;){
   const line=await lines.next()
   assert.ok(!line.done,'No response to '+method)
   const answer=JSON.parse(line.value)
   if(answer.id!==id)continue
   assert.ok(!answer.error,method+' returned '+answer.error?.code)
   return answer.result
  }
 }
 const deadline=setTimeout(()=>app.kill(),wp?60000:25000)
 try{
  await rpc('initialize',{clientInfo:{name:'fixvibe_fixture',version:'1.0.0'}})
  write({jsonrpc:'2.0',method:'initialized'})
  const {thread}=await rpc('thread/start',{cwd:home,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'})
  const result=await rpc('mcpServer/tool/call',{threadId:thread.id,server:'fixvibe',tool:'connection_status',arguments:{verify:true}})
  assert.ok(!result.isError,'MCP verify returned an error')
  const verified=JSON.parse(result.content[0].text)
  assert.equal(verified.site,wp?.site??'example.org/shop')
  assert.equal(verified.verified,true)
  if(wp){
   assert.deepEqual(verified.permissions,wp.permissions)
   const read=async (tool,args={})=>{
    const r=await rpc('mcpServer/tool/call',{threadId:thread.id,server:'fixvibe',tool,arguments:{site:wp.site,...args}})
    assert.ok(!r.isError,tool+' failed')
    return JSON.parse(r.content[0].text)
   }
   const info=await read('site_info')
   assert.equal(info.fixvibe,wp.wpVersion)
   assert.equal(info.title,'Central editorial fixture')
   if(wp.permissions.theme_status)assert.ok((await read('theme_status')).items.length)
   if(wp.verifyActions)await wp.verifyActions(read)
   console.log('PASS Codex app-server to compiled central gateway and WordPress ZIP, exact grant and site',info.fixvibe)
   return
  }
  assert.deepEqual(verified.permissions,{site_info:'read'})
  const identity=await inspectAccess(async(tool,args)=>{
    if(tool==='connection_status')return verified
    const r=await rpc('mcpServer/tool/call',{threadId:thread.id,server:'fixvibe',tool,arguments:args})
    assert.ok(!r.isError,tool+' failed')
    return JSON.parse(r.content[0].text)
  })
  assert.equal(identity.version,pkg.version)
  assert.equal(identity.site,'example.org/shop')
  assert.ok(reads>0)
  console.log('PASS real Codex app-server to compiled FIXVIBE MCP, verified fixture site and effective permission')
 }finally{
  clearTimeout(deadline)
  if(app.exitCode===null&&app.signalCode===null)app.kill()
  await closed
 }
}
try{
 writeFileSync(join(home,'config.toml'),'mcp_oauth_credentials_store="file"\nmodel_provider="fixture"\n[model_providers.fixture]\nname="Fixture"\nbase_url="'+local+'/v1"\nwire_api="responses"\n[mcp_servers.fixvibe]\nurl="'+local+'/api/mcp"\n')
 const child=spawn('codex',['mcp','login','fixvibe','--no-browser','--oauth-client-registration','dcr'],isolated)
 const timer=setTimeout(()=>child.kill(),16000)
 try{
  let buffer=''
  async function observe(chunk){
   if(done)return
   buffer+=chunk
   const url=buffer.match(/http:\/\/127\.0\.0\.1:\d+\/oauth\/authorize\?\S+(?=\s)/)?.[0]
   if(!url)return
   done=true
   try{
    const params=Object.fromEntries(new URL(url).searchParams)
    params.resource=translate(params.resource)
    const page=await f.prompt(params)
    const callback=await page.submit()
    callback.searchParams.set('iss',local)
    child.stdin.end(callback.href+'\n')
   }catch(e){oauthError='client '+(e.data?.code||e.message);child.kill()}
  }
  child.stdout.on('data',observe)
  child.stderr.on('data',observe)
  const [code]=await once(child,'close')
  assert.ok(!oauthError,oauthError)
  assert.ok(issued&&code===0,'CLI failed code='+code+' consent='+done+' issued='+issued)
  console.log('PASS real CLI, synthetic loopback issuer, DCR, consent, PKCE and token exchange')
  await callWithCodex()
  for(let n=1;n<=returns;n++){
   const before=reads
   await callWithCodex()
   assert.ok(reads>=before+2,'Expected two live reads on every return')
   console.log('PASS fresh Codex process return',n,'using the same isolated authorization')
  }
 }finally{clearTimeout(timer)}
}finally{
 server.closeAllConnections()
 server.close()
 globalThis.fetch=originalFetch
 rmSync(home,{recursive:true,force:true,maxRetries:5})
}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==='--repeat'){
  for(let n=1;n<=3;n++){
   await testClient(undefined,n===1?10:0)
   console.log('PASS new temporary CLI profile',n)
  }
  console.log('PASS 3 CLI OAuth setups and 10 returns, synthetic accounts and WordPress. No real UI click count.')
 }else await testClient()
}
