import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID,createHash} from 'node:crypto'
import {Miniflare} from 'miniflare'
import {origin,audience,callback,setup,now,account} from '../src/central-store.js'
import {register,authorize,authorized,token,revoke} from '../src/central-oauth.js'
import {nativeContext,v4Context,checkGrant,scopedV4} from '../src/central-grant.js'
import {revision} from '../src/v4-catalog.js'

const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',r2Buckets:['BUCKET']})
const env={FXV_PUBLIC_V4_WRITES:'1',FXV_SECRET:randomBytes(32).toString('base64')}
const hex=n=>randomBytes(n).toString('hex')
const original=globalThis.fetch
const form=(data)=>new Request(origin,{method:'POST',headers:{Origin:origin},body:new URLSearchParams(data)})
const post=(data,headers={})=>new Request(origin,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(data)})
const change=(owner,q)=>setup(post(q,{Origin:origin,'X-Fixvibe':'setup'}),env,owner)
const call=async (owner,q)=> (await change(owner,q)).json()
const check=async (q,headers)=> (await checkGrant(post(q,headers),env)).json()
const error=code=>err=>err.data?.code===code
const one='public.example.org/one',two='public.example.org/two'
const scopes={site_info:'read',read_content:'read',member_role:'review',draft_create:'direct_low_risk',operation_status:'read',operation_rollback:'review',seo_read:'read',seo_batch:'read'}

before(async()=>{env.BUCKET=await mf.getR2Bucket('BUCKET')})
after(async()=>{globalThis.fetch=original;await mf.dispose()})

async function pair(owner,site=one,extra={}){
 const rest_url='https://'+site+'/wp-json/fixvibe/v1/mcp'
 const link={central:true,profile:'public_v4',site,epoch:1,rest_url,installation_id:randomUUID(),...extra.pair}
 const key='fxv_'+hex(8)+'_'+hex(32)
 const route=rest_url.replace(/mcp$/,'pair')
 const ticket=['FX2',Buffer.from(route).toString('base64url'),hex(16),hex(24)].join('.')
 globalThis.fetch=async (url,opts)=>{
   if(url===route)return Response.json({...link,key,expires:new Date(Date.now()+(extra.days||1)*86400000).toISOString()})
   assert.equal(opts.headers.Authorization,'Bearer '+key)
   if(url.endsWith('/disconnect'))return Response.json({revoked:true})
   assert.equal(url,rest_url)
   assert.equal(JSON.parse(opts.body).params.name,'connector_status')
   const status={...link,read:true,review:true,management:false,draft_direct:false,tools:scopes,direct_until:now()+1800,revision,...extra.live}
   return Response.json({result:{content:[{type:'text',text:JSON.stringify(status)}]}})
 }
 try{return await call(owner,{action:'pair',site,ticket,profile:'public_v4'})}
 finally{globalThis.fetch=original}
}
async function consent(owner){
 const {client_id}=await (await register(post({redirect_uris:[callback]}),env)).json()
 const code_verifier=randomBytes(48).toString('base64url')
 const params={client_id,redirect_uri:callback,response_type:'code',state:randomUUID(),resource:audience,
   code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
 const html=await authorize(new Request(origin+'/oauth/authorize?'+new URLSearchParams(params)),env,owner,(_title,html)=>html)
 const flow=html.match(/name="flow" value="([^"]+)"/)?.[1]
 assert.ok(flow)
 const accept=fields=>authorize(form({flow,choice:'allow',...fields}),env,owner)
 async function issue(fields){
   const response=await accept(fields)
   const code=new URL(response.headers.get('Location')).searchParams.get('code')
   assert.ok(code)
   const exchange=async args=>(await token(form({client_id,resource:audience,...args}),env)).json()
   const creds=await exchange({redirect_uri:callback,code_verifier,code,grant_type:'authorization_code'})
   const context=()=>authorized(new Request(audience,{headers:{Authorization:'Bearer '+creds.access_token}}),env)
   const refresh=async()=>Object.assign(creds,await exchange({grant_type:'refresh_token',refresh_token:creds.refresh_token}))
   const cancel=()=>revoke(form({client_id,token:creds.refresh_token}),env)
   return {context,cancel,refresh,creds}
 }
 return {issue,accept,html}
}
const read={site_0:'1',tool_0_site_info:'1'}
const draft={...read,tool_0_draft_create:'1',tool_0_operation_status:'1'}
const direct={...draft,direct_0_draft_create:'1'}
const write={...direct,tool_0_member_role:'1'}
async function operation(ctx,tool='draft_create',request_id=randomUUID(),args={type:'post',title:'Private text'},n=0){
 const c=ctx.sites[n]
 const result=await v4Context(env,ctx,c,tool,request_id,args)
 return {...result,request_id,tool,installation_id:c.v4.installation_id,epoch:c.v4.epoch}
}

test('Owner inspection is site-specific, reflects review rollout and never increases rights',async()=>{
 const owner=hex(32)
 await pair(owner)
 const request=(user,payload,settings,check)=>setup(post(payload,{Origin:origin,'X-Fixvibe':'setup'}),settings,user,check).then(r=>r.json())
 const review={...env,FXV_V4_PILOT:'none',FXV_REVIEW_ROLLOUT:'review'}
 const inspect={action:'inspect',site:one}
 let calls=0
 const check=async(_,c)=>{
   calls++
   assert.equal(c.v4.tools.draft_create,'review')
   return {site:one,verified:true,permissions:{site_info:'read',draft_create:'review',operation_status:'read',
     member_role:'direct_low_risk',not_registered:'read',theme_status:'read'}}
 }
 const status=await request(owner,{action:'status'},review,check)
 assert.equal(calls,0)
 assert.ok(!status.verification)
 await assert.rejects(request(hex(32),inspect,review,check),error('unknown_site'))
 await assert.rejects(request(owner,{...inspect,site:two},review,check),error('unknown_site'))
 assert.equal(calls,0)
 const {verification:v}=await request(owner,inspect,review,check)
 assert.equal(calls,1)
 assert.equal(v.available,3)
 assert.deepEqual(v.access.map(({name,mode})=>[name,mode]),[['draft_create','review'],['operation_status','read'],['site_info','read']])
 assert.ok(v.access.every(entry=>Object.keys(entry).sort().join(',')==='label,mode,name'))
 const paused=await request(owner,inspect,{...review,FXV_PUBLIC_V4_WRITES:'0'},async()=>({site:one,verified:true,permissions:scopes}))
 assert.ok(paused.verification.access.length>0&&paused.verification.access.every(t=>t.mode==='read'))
 const unavailable=await request(owner,inspect,review,async()=>{throw Error('offline')})
 assert.equal(unavailable.verification.verified,false)
 assert.ok(!unavailable.verification.access)
})
test('Review grant survives standard refresh but cannot outlive OAuth consent',async t=>{
 const start=Date.now(),owner=hex(32)
 let offset=0
 try{
   t.mock.timers.enable({apis:['Date'],now:start})
   await pair(owner,one,{days:60})
   const session=await (await consent(owner)).issue(draft)
   const first=await operation(await session.context())
   for(offset of [900,960,86400,30*86400-1]){
     t.mock.timers.setTime(start+offset*1000)
     if(offset!==960)assert.equal(await session.context(),null)
     await session.refresh()
     const next=await operation(await session.context())
     assert.equal(next.grant,first.grant)
     assert.equal(next.actor,first.actor)
     assert.equal(next.direct,false)
     assert.equal((await check(next)).valid,true)
   }
   offset=30*86400
   t.mock.timers.setTime(start+offset*1000)
   assert.equal(await session.context(),null)
   await assert.rejects(session.refresh(),error('invalid_grant'))
 }finally{t.mock.timers.reset()}
})
test('T04/T08 exact v4 handshake rejects stale schema, mismatched installation, path and elevated modes',async()=>{
 const owner=hex(32)
 const install=randomUUID()
 const initial=await pair(owner,one,{pair:{installation_id:install}})
 assert.equal(initial.sites[0].permitted_count,Object.keys(scopes).length)
 await assert.rejects(pair(owner,two,{pair:{installation_id:install}}),error('installation_conflict'))
 await assert.rejects(pair(owner,two,{live:{epoch:2}}),error('invalid_scope'))
 await assert.rejects(pair(owner,two,{live:{tools:{member_role:'direct_low_risk'}}}),error('invalid_scope'))
 await assert.rejects(pair(owner,two,{live:{rest_url:'https://'+one+'/wp-json/fixvibe/v1/mcp'}}),error('invalid_scope'))
 await assert.rejects(pair(owner,two,{live:{revision:'unsupported'}}),error('contract_changed'))
 assert.equal((await nativeContext(env,owner)).sites.length,0)
 const c=(await account(env,owner)).state.sites[0]
 assert.equal(scopedV4(c,{links:[c.link]}),null)
 assert.equal(scopedV4(c,{links:[c.link],permissions:{[c.link]:{member_role:'direct_low_risk'}}}),null)
})
test('T06/T09 explicit, bounded tool consent with direct opt-in and read-only reduction',async()=>{
 const owner=hex(32)
 await pair(owner)
 const {html,accept,issue}=await consent(owner)
 assert.match(html,/name="tool_0_site_info" value="1" checked/)
 assert.doesNotMatch(html,/name="(?:tool_0_member_role|direct_0_draft_create)" value="1" checked/)
 await assert.rejects(accept({site_0:'1'}),error('select_tool'))
 await assert.rejects(accept({...read,tool_0_rest_api:'1'}),error('invalid_request'))
 await assert.rejects(accept({...write,direct_0_member_role:'1'}),error('invalid_request'))
 await assert.rejects(accept({...read,tool_0_draft_create:'1'}),error('missing_dependency'))
 await assert.rejects(accept({...read,tool_0_seo_batch:'1'}),error('missing_dependency'))
 const session=await issue({...read,tool_0_draft_create:'1',read_0:'1'})
 const ctx=await session.context()
 assert.deepEqual(ctx.sites[0].v4.tools,{site_info:'read'})
 await assert.rejects(operation(ctx),error('invalid_scope'))
 assert.equal((await v4Context(env,ctx,ctx.sites[0],'site_info',null,{})).proof,'')
 const limited=await (await consent(owner)).issue(draft)
 const pending=await operation(await limited.context())
 assert.equal(pending.direct,false)
 assert.ok((await check(pending)).valid)
})
test('T07/T10 live grant proof covers every callback field, survives rotation, fails after scope reduction and revocation',async()=>{
 const owner=hex(32)
 await pair(owner)
 const session=await (await consent(owner)).issue({...write,tool_0_operation_rollback:'1'})
 const ctx=await session.context()
 const q=await operation(ctx),other=await operation(ctx,'member_role')
 assert.equal(q.direct,true)
 assert.equal(other.direct,false)
 const {proof,...fields}=q
 assert.deepEqual(await check(q),{...fields,valid:true})
 try{
   delete env.FXV_PUBLIC_V4_WRITES
   await assert.rejects(check(q),error('invalid_grant'))
   env.FXV_PUBLIC_V4_WRITES='1'
   env.FXV_V4_PILOT=randomUUID()
   await assert.rejects(check(q),error('invalid_grant'))
   env.FXV_V4_PILOT=q.installation_id
   assert.deepEqual(await check(q),{...fields,valid:true})
 }finally{env.FXV_PUBLIC_V4_WRITES='1';delete env.FXV_V4_PILOT}
 for(const delta of [{epoch:2},{actor:hex(32)},{installation_id:randomUUID()},{tool:'member_role'},{grant:randomUUID()},
   {proof:session.creds.access_token},{request_id:randomUUID()},{valid:true},{direct:false}]){
   await assert.rejects(check({...q,...delta}),error('invalid_grant'))
 }
 await assert.rejects(check(q,{Origin:origin}),error('server_to_server_only'))
 await session.refresh()
 assert.ok((await check(q)).valid)
 const target={payload:{original_id:q.request_id}}
 await v4Context(env,ctx,ctx.sites[0],'operation_status',null,target)
 const rollback=await operation(ctx,'operation_rollback',randomUUID(),target)
 assert.ok((await check(rollback)).valid)
 const pending=await consent(owner)
 const after=await call(owner,{action:'revoke_tool',site:one,tool:'draft_create'})
 assert.deepEqual(after.sites[0].granted_tools,['member_role','operation_rollback','operation_status','site_info'])
 assert.ok(new URL((await pending.accept(write)).headers.get('Location')).searchParams.has('error'))
 assert.ok(!(await session.context()).sites[0].v4.tools.draft_create)
 await assert.rejects(check(q),error('invalid_grant'))
 await assert.rejects(check(rollback),error('invalid_grant'))
 const limited=await session.context()
 await assert.rejects(v4Context(env,limited,limited.sites[0],'operation_status',null,target),error('invalid_scope'))
 await assert.rejects(v4Context(env,limited,limited.sites[0],'operation_status',null,{original_id:rollback.request_id}),error('invalid_scope'))
 assert.ok((await check(other)).valid)
 await session.cancel()
 assert.equal(await session.context(),null)
 await assert.rejects(check(other),error('invalid_grant'))
})
test('public rollout requires a fresh scope and review across OAuth, intent, callback and emergency stop',async()=>{
 const owner=hex(32),install=randomUUID()
 await pair(owner,one,{pair:{installation_id:install}})
 try{
  const old=await (await consent(owner)).issue(direct)
  const existing=await operation(await old.context())
  assert.equal(existing.direct,true)
  env.FXV_V4_PILOT=randomUUID()
  const stale=await consent(owner)
  env.FXV_REVIEW_ROLLOUT='review'
  await assert.rejects(stale.accept(draft),error('invalid_request'))
  await assert.rejects(check(existing),error('invalid_grant'))
  const form=await consent(owner)
  assert.match(form.html,/name="tool_0_draft_create"/)
  assert.doesNotMatch(form.html,/name="direct_0_draft_create"/)
  await assert.rejects(form.accept(direct),error('invalid_request'))
  const capped=await old.context()
  assert.equal(capped.sites[0].v4.tools.draft_create,'review')
  const session=await (await consent(owner)).issue(draft)
  const pending=await operation(await session.context())
  assert.equal(pending.direct,false)
  assert.equal((await check(pending)).valid,true)
  const before=await consent(owner)
  env.FXV_V4_PILOT=install
  await assert.rejects(before.accept(direct),error('invalid_request'))
  env.FXV_PUBLIC_V4_WRITES='0'
  await assert.rejects(check(pending),error('invalid_grant'))
  env.FXV_PUBLIC_V4_WRITES='1'
  delete env.FXV_V4_PILOT
  await assert.rejects(check(pending),error('invalid_grant'))
 }finally{env.FXV_PUBLIC_V4_WRITES='1';delete env.FXV_V4_PILOT;delete env.FXV_REVIEW_ROLLOUT}
})
test('Read-only rollout is enforced at display and submission, including a pilot change in another tab',async()=>{
 const owner=hex(32),install=randomUUID()
 await pair(owner,one,{pair:{installation_id:install}})
 await pair(owner,two)
 try{
   env.FXV_V4_PILOT=install
   const form=await consent(owner)
   assert.match(form.html,/name="tool_0_draft_create"/)
   assert.doesNotMatch(form.html,/name="tool_1_draft_create"/)
   delete env.FXV_V4_PILOT
   await assert.rejects(form.accept({site_1:'1',tool_1_operation_status:'1',tool_1_draft_create:'1'}),error('invalid_request'))
   delete env.FXV_PUBLIC_V4_WRITES
   await assert.rejects(form.accept(draft),error('invalid_request'))
   const limited=await consent(owner)
   assert.doesNotMatch(limited.html,/name="tool_\d+_draft_create"/)
   const session=await limited.issue(read)
   env.FXV_PUBLIC_V4_WRITES='1'
   await session.refresh()
   assert.deepEqual((await session.context()).sites[0].v4.tools,{site_info:'read'})
 }finally{env.FXV_PUBLIC_V4_WRITES='1';delete env.FXV_V4_PILOT}
})
test('Revocation retries after a conditional write collision and invalidates outstanding consent',async()=>{
 const owner=hex(32)
 await pair(owner)
 const first=await (await consent(owner)).issue(write)
 const retained=await (await consent(owner)).issue(read)
 const stale=await consent(owner)
 const bucket=env.BUCKET
 let race=true
 env.BUCKET={get:key=>bucket.get(key),put:(...args)=>{
   if(race){race=false;return null}
   return bucket.put(...args)
 }}
 try{await first.cancel()}finally{env.BUCKET=bucket}
 assert.equal(race,false)
 assert.equal(await first.context(),null)
 assert.ok(await retained.context())
 const denied=await stale.accept(write)
 assert.equal(new URL(denied.headers.get('Location')).searchParams.get('error'),'invalid_request')
})
test('T08 sibling installations and second account have distinct receipts and independent revocation',async()=>{
 const a=hex(32),b=hex(32)
 const shared={pair:{installation_id:randomUUID()}}
 await pair(a,one,shared);await pair(a,two);await pair(b,one,shared)
 const {html,issue}=await consent(a)
 assert.doesNotMatch(html,/name="site_[01]" value="1" checked/)
 const ca=await (await issue({...draft,site_1:'1',tool_1_draft_create:'1',tool_1_operation_status:'1'})).context()
 const cb=await (await (await consent(b)).issue(draft)).context()
 const q=await operation(ca),sibling=await operation(ca,q.tool,q.request_id,{},1),second=await operation(cb,q.tool,q.request_id)
 assert.notEqual(q.actor,sibling.actor)
 assert.notEqual(q.actor,second.actor)
 await assert.rejects(check({...sibling,proof:q.proof}),error('invalid_grant'))
 await call(a,{action:'revoke_site',site:one})
 await assert.rejects(check(q),error('invalid_grant'))
 assert.ok((await check(sibling)).valid&&(await check(second)).valid)
})
test('T09/T17 direct expiry restores review and dependent grants shrink on revocation',async t=>{
 const owner=hex(32)
 let time=Date.now()
 t.mock.method(Date,'now',()=>time)
 await pair(owner,one,{live:{direct_until:now()+60}})
 const session=await (await consent(owner)).issue({...direct,tool_0_seo_read:'1',tool_0_seo_batch:'1'})
 const original=await operation(await session.context())
 assert.ok(original.direct)
 time+=61000
 const current=await session.context()
 assert.equal(current.sites[0].v4.tools.draft_create,'review')
 await assert.rejects(check(original),error('invalid_grant'))
 const pending=await operation(current)
 assert.equal(pending.direct,false)
 assert.ok((await check(pending)).valid)
 await call(owner,{action:'revoke_tool',site:one,tool:'seo_read'})
 assert.ok(!(await session.context()).sites[0].v4.tools.seo_batch)
 await call(owner,{action:'revoke_tool',site:one,tool:'operation_status'})
 assert.deepEqual((await session.context()).sites[0].v4.tools,{site_info:'read'})
 await assert.rejects(check(pending),error('invalid_grant'))
})
test('T12/T32 CAS coalesces retries, rejects a changed intent and accepts sequential work beyond the former quota',async t=>{
 const owner=hex(32)
 await pair(owner)
 const ctx=await (await (await consent(owner)).issue(direct)).context()
 const clock=Date.now()
 t.mock.method(Date,'now',()=>clock)
 const before=(await env.BUCKET.list({prefix:'central-v4/intents/'})).objects.length
 const req=randomUUID()
 const copies=await Promise.all(Array.from({length:20},()=>operation(ctx,'draft_create',req)))
 for(const q of copies)assert.ok((await check(q)).valid)
 await operation(ctx,'draft_create',req,{title:'Private text',type:'post'})
 await assert.rejects(operation(ctx,'draft_create',req,{title:'Different'}),error('request_id_reused'))
 for(let i=0;i<20;i++)await operation(ctx)
 const list=await env.BUCKET.list({prefix:'central-v4/intents/'})
 assert.equal(list.objects.length-before,21)
 for(const obj of list.objects)assert.doesNotMatch(await (await env.BUCKET.get(obj.key)).text(),/Private text|fxv_|example[.]org/)
})
test('Independent gateway modules share one intent winner and reject mismatched replay after a lost PUT reply',async()=>{
 const owner=hex(32)
 await pair(owner)
 const ctx=await (await (await consent(owner)).issue(draft)).context()
 const other=await import('../src/central-grant.js?independent')
 const id=randomUUID()
 const reserve=(fn,args,cfg=env)=>fn(cfg,ctx,ctx.sites[0],'draft_create',id,args)
 const args=[{type:'post',title:'A'},{type:'post',title:'B'}]
 const race=await Promise.allSettled([reserve(v4Context,args[0]),reserve(other.v4Context,args[1])])
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1)
 const winner=race.findIndex(x=>x.status==='fulfilled')
 assert.equal(race[1-winner].reason.data.code,'request_id_reused')
 const lost={...env,BUCKET:{
   get:key=>env.BUCKET.get(key),
   async put(...input){await env.BUCKET.put(...input);throw Error('lost reply')}
 }}
 await reserve(other.v4Context,args[winner],lost)
 await assert.rejects(reserve(v4Context,args[1-winner],lost),error('request_id_reused'))
 const fresh=randomUUID()
 await v4Context(lost,ctx,ctx.sites[0],'draft_create',fresh,args[0])
 await assert.rejects(other.v4Context(env,ctx,ctx.sites[0],'draft_create',fresh,args[1]),error('request_id_reused'))
 const unavailable={...env,BUCKET:{get:async()=>null,put:async()=>{throw Error('offline')}}}
 await assert.rejects(reserve(v4Context,args[winner],unavailable),error('reservation_unavailable'))
})
