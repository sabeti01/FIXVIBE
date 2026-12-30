import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {Miniflare} from 'miniflare'
import {account,origin,principal,seal,now} from '../src/central-store.js'
import {registry,revision} from '../src/v4-catalog.js'
import {unpack,id,hash} from '../src/core.js'

const owner={'oai-authenticated-user-id':'mixed-owner'}
const secret=randomBytes(32).toString('base64')
const permissions=Object.fromEntries(Object.entries(registry).filter(([,row])=>!row.disabled_reason)
 .map(([k,row])=>[k,row.min_risk==='R0'?'read':'review']))
const site=path=>'shared.example.org/'+path
function paired(path,legacy=false){
 const url='https://'+site(path)+'/wp-json/fixvibe/v1/mcp'
 const c={url,key:randomUUID(),link:randomUUID(),expires:new Date(Date.now()+3600000).toISOString()}
 return legacy?{...c,profile:'seo',allowed:['seo_read','seo_edit','link_edit','redirect_save']}:
   {...c,profile:'public_v4',v4:{revision,installation_id:randomUUID(),rest_url:url,epoch:1,direct_until:0,tools:{...permissions}}}
}
const old=paired('legacy',true),a=paired('a'),b=paired('b')
const polls=[],env={FXV_SECRET:secret}
let fault=0
const mf=new Miniflare({modules:true,compatibilityDate:'2026-06-01',script:readFileSync('dist/central/index.js','utf8'),
  bindings:{FXV_SECRET:secret,FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:a.v4.installation_id},r2Buckets:['BUCKET'],
  async outboundService(req){
   const {params:p}=await req.json()
   const c=[old,a,b].find(s=>s.url===req.url)
   assert.ok(c&&req.headers.get('authorization')==='Bearer '+c.key)
   assert.equal(p.site_id,id(c))
   polls.push([p.name,p.site_id])
   const site=id(c)
   const result=value=>Response.json({result:{content:[{type:'text',text:JSON.stringify(value)}]}})
   if(fault){const status=fault;fault=0;return new Response(null,{status})}
   if(['connector_status','capabilities'].includes(p.name))return result({site,central:true,read:true,review:true,profile:c.profile,...c.v4})
   if(p.name==='seo_read')return result({site,mode:p.v4?'v4':'legacy'})
   if(p.name==='recent_activity')return result({items:[{action:'operation_rollback',source_action:'member_role'},
     {action:'operation_rollback',source_action:'draft_create'},{action:'operation_rollback'},{action:'draft_create'}],next:null})
   throw Error('Unexpected upstream tool')
 }})
let sub,bearer,grant
before(async()=>{
 env.BUCKET=await mf.getR2Bucket('BUCKET')
 sub=await principal(new Request(origin,{headers:owner}))
 const {state,save}=await account(env,sub)
 state.sites=[old,a,b]
 grant={id:randomUUID(),cid:randomUUID(),refresh:randomUUID(),until:now()+1200,scope:'wordpress',
   links:state.sites.map(s=>s.link),permissions:{[a.link]:{...permissions},[b.link]:{site_info:'read',capabilities:'read',operation_status:'read',draft_create:'review'}}}
 delete grant.permissions[a.link].member_role
 state.grants=[grant]
 await save()
 const access=await seal(env,'access',{sub,gid:grant.id,cid:grant.cid,scope:grant.scope},now()+900)
 bearer={Authorization:'Bearer '+access}
})
after(()=>mf.dispose())
const rpc=(method,params={},headers=bearer,path='/api/mcp')=>mf.dispatchFetch(origin+path,{
 method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
const invoke=async(name,args={},...rest)=>(await (await rpc('tools/call',{name,arguments:args},...rest)).json()).result

test('Mixed accounts preserve a single descriptor per tool, installation restrictions and cursor binding',async()=>{
 const tools=[]
 let cursor,first
 do{
   const r=await rpc('tools/list',cursor?{cursor}:{})
   const page=await r.text()
   assert.ok(Buffer.byteLength(page)<24576)
   const {result}=JSON.parse(page)
   tools.push(...result.tools);cursor=result.nextCursor
   first??=cursor
 }while(cursor)
 assert.ok(first)
 assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
 const input=name=>tools.find(t=>t.name===name).inputSchema
 const read=input('seo_read')
 assert.deepEqual(read.properties.site.enum,[id(old),id(a)])
 assert.ok(read.properties.result_hash)
 assert.deepEqual(input('draft_create').properties.site.enum,[id(a)])
 const draft=tools.find(t=>t.name==='draft_create')
 assert.match(tools.find(t=>t.name==='operation_status').description,/original_id to the request_id/)
 assert.match(tools.find(t=>t.name==='draft_revise').description,/post_editor_state first/)
 assert.match(tools.find(t=>t.name==='post_editor_state').description,/verification\.id/)
 assert.equal(draft.annotations.readOnlyHint,false)
 assert.equal(draft.annotations.destructiveHint,true)
 assert.match(draft.description,/WordPress administrator/)
 assert.match(draft.description,/apply authorized changes immediately/)
 assert.doesNotMatch(draft.description,/Never approve|Use dry_run first|Commit with/)
 assert.deepEqual(input('change_content').properties.site.enum,[id(old)])
 assert.equal(unpack(await invoke('seo_read',{site:id(old),id:5})).mode,'legacy')
 assert.equal(unpack(await invoke('seo_read',{site:id(a),id:5})).mode,'v4')
 const before=polls.length
 assert.ok((await invoke('seo_read',{site:id(b),id:5})).isError)
 assert.ok((await invoke('seo_read',{site:id(a),id:5,result_offset:0})).isError)
 assert.equal(polls.length,before)
 // Another site still grants site_info. The union of names stays unchanged.
 delete b.v4.tools.site_info
 try{
   const changed=await (await rpc('tools/list',{cursor:first})).json()
   assert.equal(changed.error.code,-32602)
 }finally{b.v4.tools.site_info='read'}
})
test('Gate-aware diagnostics and recovery metadata never reintroduce a removed permission',async()=>{
 const status=unpack(await invoke('connection_status'))
 assert.equal(status.sites[2].mode,'read')
 assert.equal(status.sites[2].writes_enabled,false)
 const reason=async(site,query)=>unpack(await invoke('capabilities',{site,query})).reason
 assert.equal(await reason(id(b),'draft_create'),'writes_disabled')
 assert.equal(await reason(id(a),'member_role'),'not_in_pairing_or_oauth_grant')
 const rows=unpack(await invoke('recent_activity',{site:id(a)})).items
 assert.deepEqual(rows,[{action:'operation_rollback'},{action:'draft_create'}])
})
test('Live checks respect installation, consent, rollout and revocation without disclosing keys',async()=>{
 const verify=async site=>unpack(await invoke('connection_status',{verify:true,...site&&{site}}))
 const start=polls.length
 const choose=await verify()
 assert.equal(choose.code,'select_site')
 assert.equal(choose.reason,undefined)
 const missing=await verify(site('absent'))
 assert.equal(missing.verified,false)
 assert.equal(missing.code,'select_site')
 assert.equal(missing.reason,'site_not_in_grant')
 assert.match(missing.guidance,/WordPress/)
 assert.equal(JSON.stringify(missing).includes(site('absent')),false)
 assert.equal((await invoke('connection_status',{verify:'true'})).isError,true)
 assert.equal(polls.length,start)
 const first=await verify(id(a))
 assert.equal(first.verified,true)
 assert.equal(first.permissions.member_role,undefined)
 assert.equal(first.permissions.draft_create,'review')
 assert.equal(first.permitted_count,Object.keys(first.permissions).length)
 assert.equal(JSON.stringify(first).includes(a.key),false)
 assert.equal((await verify(id(b))).mode,'read')
 assert.equal((await verify(id(old))).permissions,null)
 const previous=a.v4.epoch
 try{a.v4.epoch++;assert.equal((await verify(id(a))).code,'policy_changed')}
 finally{a.v4.epoch=previous}
 const n=polls.length
 fault=401
 assert.equal((await verify(id(a))).code,'expired_or_revoked')
 assert.equal(polls.length,n+1)
 fault=503
 assert.equal((await verify(id(a))).verified,true)
 assert.equal(polls.length,n+3)
})
test('Native v4 guidance does not expose a hostname or delegate the OAuth grant',async()=>{
 const mixed=unpack(await invoke('connection_status',{},owner,'/mcp'))
 assert.deepEqual(mixed.sites.map(c=>c.site),[id(old)])
 assert.equal(mixed.public_v4.endpoint,origin+'/api/mcp')
 assert.ok((await invoke('site_info',{site:id(a)},owner,'/mcp')).isError)
 const {state,save}=await account(env,sub)
 state.sites=state.sites.filter(c=>c.v4)
 await save()
 const native=await (await rpc('tools/list',{},owner,'/mcp')).json()
 assert.deepEqual(native.result.tools.map(t=>t.name),['connection_status'])
 const guidance=unpack(await invoke('connection_status',{},owner,'/mcp'))
 assert.equal(guidance.public_v4.oauth_required,true)
 assert.equal(guidance.sites.length,0)
 assert.ok(!JSON.stringify(guidance).includes('shared.example.org'))
 const denied=unpack(await invoke('connection_status',{verify:true,site:id(a)},owner,'/mcp'))
 assert.equal(denied.verified,false)
 assert.equal(denied.reason,'oauth_required')
 assert.equal(denied.endpoint,origin+'/api/mcp')
 assert.ok(!JSON.stringify(denied).includes('shared.example.org'))
})
test('Revoked bearer discovery triggers OAuth, anonymous discovery still bootstraps',async()=>{
 const {state,save}=await account(env,sub)
 state.grants=[]
 await save()
 const response=await rpc('tools/list')
 assert.equal(response.status,401)
 assert.match(response.headers.get('www-authenticate'),/oauth-protected-resource/)
 const anonymous=await (await rpc('tools/list',{},{})).json()
 assert.equal(anonymous.result.tools.length,5)
})

test('Only the paired owner can see the rollout ID in setup',async()=>{
 const panel=async who=>(await mf.dispatchFetch(origin+'/setup',{method:'POST',
  headers:{...who,Origin:origin,'Content-Type':'application/json','X-Fixvibe':'setup'},
  body:JSON.stringify({action:'status'})})).json()
 const x=await panel(owner)
 assert.equal(x.sites.find(c=>c.site===site('a')).installation_id,a.v4.installation_id)
 assert.ok(!JSON.stringify(await panel({'oai-authenticated-user-id':'other-owner'})).includes(a.v4.installation_id))
})
test('one click resume checks one matching live installation, never a sibling, stale epoch or another account',async()=>{
 const hint=epoch=>hash('fixvibe.resume.v1:'+a.v4.installation_id+':'+epoch)
 const go=async(who,h)=>mf.dispatchFetch(origin+'/setup',{method:'POST',
  headers:{...who,Origin:origin,'Content-Type':'application/json','X-Fixvibe':'setup'},
  body:JSON.stringify({action:'resume',client:'codex',hint:h})})
 const token=await hint(a.v4.epoch),start=polls.length
 assert.equal((await go(owner,'x')).status,400)
 for(const [who,h] of [[{'oai-authenticated-user-id':'another-owner'},token],[owner,await hint(a.v4.epoch+1)]]){
  const d=await (await go(who,h)).json()
  assert.equal(d.resume,'unmatched')
  assert.equal(d.verification,undefined)
 }
 assert.equal(polls.length,start)
 const d=await (await go(owner,token)).json()
 assert.equal(d.verification.site,id(a))
 assert.equal(d.verification.verified,true)
 assert.equal(d.resume,'authorize')
 assert.equal(polls.length,start+1)
 assert.ok(!JSON.stringify(d).includes(a.key))
})
