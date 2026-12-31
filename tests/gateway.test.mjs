import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import fs from 'node:fs'
import {Miniflare} from 'miniflare'
import {vault} from '../src/core.js'
import {encode} from 'gpt-tokenizer/encoding/o200k_base'
const origin='https://gateway.test',owner='team-a',site='one.test',targets=[site,'two.test','three.test']
const key='fxv_'+randomBytes(8).toString('hex')+'_'+randomBytes(32).toString('hex')
const bindings={FXV_SECRET:randomBytes(32).toString('base64'),FXV_PROFILE:'full',FXV_PAGINATE:'1',
 FXV_SERVICES:JSON.stringify(['host','qa'].map(type=>({type,origin:'https://'+type+'.test',token:randomBytes(32).toString('hex'),owner,site,enabled:true})))}
const sent=[],pairs=new Set()
let epoch=0,pairRequests=0,failHost=false,deny=false,legacy=false,cache=false
const createFixture=()=>new Miniflare({modules:true,script:fs.readFileSync('dist/server/index.js','utf8'),compatibilityDate:'2026-06-01',bindings,r2Buckets:['BUCKET'],outboundService:async r=>{
 const url=new URL(r.url),host=url.host,body=await r.json()
 const err=status=>new Response(null,{status})
 if(host==='host.test'||host==='qa.test'){
   const conf=JSON.parse(bindings.FXV_SERVICES).find(c=>c.origin===url.origin)
   if(r.headers.get('Authorization')!=='Bearer '+conf.token)return err(401)
   if(host==='qa.test')return Response.json({state:'passed',site_id:body.site_id,phase:body.phase,run_id:'demo',results:[]})
   if(failHost)return err(503)
   if(body.params?.target==='stale'){
    const body=JSON.stringify({error:'version_conflict'})
    return new Response(body,{status:409,headers:{'Content-Length':String(body.length)}})
   }
   return Response.json({site:body.site,ok:true,operation:body.operation,request_id:body.request_id,status:body.operation==='status'?'completed':'pending_approval',data:{recovery_configured:true}})
 }
 if(!targets.includes(host))return err(400)
 if(url.pathname.endsWith('/pair')){
   pairRequests++
   if(pairs.has(host))return err(403)
   pairs.add(host);return Response.json({key})
 }
 if(deny||r.headers.get('authorization')!=='Bearer '+key)return err(401)
 const p=body.params
 const intent=url.pathname.endsWith('/intent')
 if(intent&&legacy)return err(404)
 if(intent&&(!p.request_id||p.site_id!==host))return err(400)
 if(intent)sent.push(host)
 const obj=({site_info:{url:url.origin,mode:'review',fixvibe:'3.3.0'},
 connector_status:{site:host,scope_epoch:String(epoch)+'-v',read:true,management:true,review:true,fixvibe:'3.3.0'},
 check_approval_status:{status:host==='two.test'?'failed':'applied'},
 read_file:{path:'one.css',content:'synthetic content '.repeat(130)},
 flush_cache:{pending_approval:'f'.repeat(24)}})[p.name]??{value:'sample'}
 return Response.json({result:{content:[{type:'text',text:JSON.stringify(obj)}]}},{headers:cache?{Age:'24'}:{}})
}})
// Choose a fetch-compatible loopback listener before creating any fixture state.
// Never retry a dispatched request or modify the browser's blocked-port list.
let mf=createFixture()
after(()=>mf.dispose())
for(let attempts=0;Number((await mf.ready).port)<=10080;attempts++){
 if(attempts===5)throw Error('No high loopback port available for gateway tests')
 await mf.dispose()
 mf=createFixture()
}
const headers=user=>({'oai-authenticated-user-id':user,origin,'x-fixvibe':'setup','Content-Type':'application/json'})
const send=(path,payload,user=owner,extra={})=>mf.dispatchFetch(origin+path,{method:'POST',headers:{...headers(user),...extra},body:JSON.stringify(payload)})
const setup=async(obj,user)=>(await send('/setup',obj,user)).json()
const rpc=async(method,params,user)=>(await (await send('/mcp',{id:1,jsonrpc:'2.0',method,params},user)).json()).result
const call=async(name,args={},user)=>{
 const r=await rpc('tools/call',{name,arguments:args},user)
 return {...JSON.parse(r.content[0].text),failed:!!r.isError}
}
const pair=host=>({action:'pair',origin:'https://'+host,ticket:'FX2.'+Buffer.from('https://'+host+'/wp-json/fixvibe/v1/pair').toString('base64url')+'.'+randomBytes(16).toString('hex')+'.'+randomBytes(24).toString('hex')})
test('identity boundary, setup CSRF and bundled release',async()=>{
 assert.equal((await send('/setup',{},'')).status,401)
 assert.equal((await send('/setup',{},owner,{origin:'https://other.test'})).status,403)
 assert.equal((await setup({...pair(site),origin:'https://other.test'})).code,'origin')
 const v=JSON.parse(fs.readFileSync('dist/manifest.json')).version
 const archive=await mf.dispatchFetch(origin+'/plugin.zip',{headers:headers(owner)})
 assert.deepEqual(Buffer.from(await archive.arrayBuffer()),fs.readFileSync('dist/FIXVIBE-'+v+'.zip'))
})
test('pagination, annotations and explicit write IDs',async()=>{
 let cursor,tools=[]
 do{const t=await rpc('tools/list',{cursor});assert.ok(t.tools.length<=12);tools.push(...t.tools);cursor=t.nextCursor}while(cursor)
 assert.ok(tools.length>=100)
 assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
 for(const t of tools)if(!t.annotations.readOnlyHint){
   assert.ok(t.inputSchema.required.includes('request_id'))
   if(!t.name.startsWith('fleet_'))assert.ok(t.inputSchema.required.includes('site'))
 }
 assert.ok(encode(JSON.stringify(tools)).length>2000)
})
test('duplicate invitations preserve the existing grant until separate confirmation',async()=>{
 for(const t of targets)assert.equal((await setup(pair(t))).connected,true)
 const start=pairRequests,invite=pair(site),repeated=await setup(invite)
 assert.ok(repeated.reused)
 assert.equal(repeated.existing,site)
 assert.ok(repeated.replacement.box)
 assert.equal((await setup({...pair(site),replace:repeated.replacement})).code,'conflict')
 assert.equal((await setup({...invite,replace:repeated.replacement},'team-b')).code,'conflict')
 assert.equal((await setup({...invite,ticket:[invite.ticket]})).code,'bad_ticket')
 assert.equal(pairRequests,start)
 assert.ok((await setup({...invite,replace:repeated.replacement})).reused,'403 only falls back to a live verified site')
 assert.equal(pairRequests,start+1)
 assert.equal((await setup(pair(site),'team-b')).code,'http_403')
 deny=true
 try{assert.equal((await setup(pair(site))).code,'http_401')}finally{deny=false}
 assert.equal(pairRequests,start+2)
})
test('replacement proof expires, covers manual keys and cannot be replayed after registry change',async()=>{
 const q=pair(site),start=pairRequests
 const {replacement}=await setup(q)
 const scope='private-replacement/wordpress/'+owner
 const decoded=await vault(bindings,scope,replacement,true)
 const expired=await vault(bindings,scope,{...decoded,until:Date.now()-1})
 assert.equal((await setup({...q,replace:expired})).code,'conflict')
 const manual={action:'connect',url:'https://'+site+'/wp-json/fixvibe/v1/mcp',key}
 const existing=await setup(manual)
 assert.ok(existing.reused)
 assert.equal((await setup({...manual,replace:replacement})).code,'conflict')
 assert.equal(pairRequests,start)
 pairs.delete(site)
 assert.ok((await setup({...q,replace:replacement})).connected)
 assert.equal((await setup({...q,replace:replacement})).code,'conflict')
 assert.equal((await setup({...manual,replace:existing.replacement})).code,'conflict')
 assert.equal(pairRequests,start+1)
})
test('cross-tenant isolation, paging, revocation and expiry of private results',async()=>{
 assert.equal((await call('connection_status',{},'team-b')).connected,false)
 assert.equal((await call('site_info',{site},'team-b')).code,'site')
 const {handle,next}=await call('read_file',{site,path:'one.css'})
 assert.ok(handle&&next)
 const a={site,handle,offset:next}
 assert.equal((await call('result_page',a)).failed,false)
 assert.ok((await call('result_page',{...a,site:targets[1]})).failed)
 assert.ok((await call('result_page',a,'team-b')).failed)
 epoch++
 assert.equal((await call('result_page',a)).code,'revoked')
 const bucket=await mf.getR2Bucket('BUCKET'),objects=(await bucket.list({prefix:'pages/'})).objects
 const k=objects.find(o=>o.key.endsWith('/'+handle)).key
 const raw=await (await bucket.get(k)).text()
 assert.ok(!raw.includes('synthetic content'))
 const v=await vault(bindings,k,JSON.parse(raw),true)
 await bucket.put(k,JSON.stringify(await vault(bindings,k,{...v,expires:0})))
 assert.equal((await call('result_page',a)).code,'expired')
})
test('independent host and QA are separately bound even while WordPress is unavailable',async()=>{
 deny=true
 try{
  const d=await call('diagnose',{site})
  assert.equal(d.host,true);assert.equal(d.recovery,'configured');assert.equal(d.wordpress,false)
  assert.equal((await call('host_status',{site},'team-b')).code,'not_bound')
  assert.equal((await call('host_status',{site:targets[1]})).code,'not_bound')
  assert.equal((await call('host_snapshot',{site,request_id:randomUUID(),input:{target:'demo'}})).code,'argument')
  assert.equal((await call('host_snapshot',{site,request_id:randomUUID(),input:{target:'stale',version:'a'.repeat(64)}})).code,'version_conflict')
  const h=await call('host_snapshot',{site,request_id:randomUUID(),input:{target:'demo',version:'a'.repeat(64)}})
  assert.equal(h.status,'pending_approval')
  const qa=await call('visual_check',{site,page_id:'fixture',phase:'before',request_id:randomUUID()})
  assert.equal(qa.state,'passed')
  assert.ok((await call('recent_activity',{site})).failed)
  failHost=true
  const down=await call('diagnose',{site})
  assert.equal(down.host,false);assert.equal(down.host_error.code,'http_503')
  const inspect=await setup({action:'inspect',site})
  assert.ok(inspect.health.wp_error);assert.deepEqual(inspect.log,[])
 }finally{deny=false;failHost=false}
})
test('stale proxy, bad requests and downgraded destinations fail closed',async()=>{
 cache=true
 try{assert.equal((await call('site_info',{site})).code,'cached')}finally{cache=false}
 assert.ok((await call('flush_cache',{site})).failed)
 assert.ok((await call('flush_cache',{request_id:randomUUID()})).failed)
 legacy=true
 try{assert.equal((await call('flush_cache',{site,request_id:randomUUID()})).code,'intent_unavailable')}finally{legacy=false}
 assert.equal(sent.length,0)
})
test('fleet canary, poll, replay, stop on second failure and tenant separation',async()=>{
 const job_id=randomUUID(),args={request_id:job_id,sites:targets,operation:'flush_cache',input:{}}
 assert.equal((await call('fleet_request',args)).state,'pending')
 assert.equal((await call('fleet_request',args)).receipts.length,1)
 assert.deepEqual(sent,[site])
 assert.ok((await call('fleet_progress',{job_id},'team-b')).failed)
 const step={job_id,request_id:randomUUID()}
 assert.equal((await call('fleet_continue',step)).receipts.length,2)
 assert.equal((await call('fleet_continue',step)).receipts.length,2)
 const stopped=await call('fleet_continue',{job_id,request_id:randomUUID()})
 assert.equal(stopped.state,'failed')
 assert.deepEqual(sent,targets.slice(0,2))
})
test('batch cancellation and scope revocation prevent new submissions',async()=>{
 const start=()=>call('fleet_request',{request_id:randomUUID(),sites:targets,operation:'flush_cache',input:{}})
 const a=await start()
 const next=j=>({job_id:j.job_id,request_id:randomUUID()})
 assert.equal((await call('fleet_cancel',next(a))).state,'cancelled')
 assert.equal((await call('fleet_continue',next(a))).state,'cancelled')
 const b=await start();epoch++
 assert.equal((await call('fleet_continue',next(b))).code,'revoked')
 assert.equal(sent.length,4)
})
