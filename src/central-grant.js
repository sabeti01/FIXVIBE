// Public v4 is always delegated by an explicit OAuth grant. The Sites identity
// alone is sufficient only for legacy profiles and managing the pairing UI.
import {hash,vault} from './core.js'
import {account,body,fail,json,now,open,seal,throttle,validMode,dependentScopes} from './central-store.js'
import {revision} from './v4-catalog.js'

// Staging and production deployments must opt in separately. The optional
// pilot list contains exact installation UUIDs, never URL suffixes.
export function writesEnabled(env,installation){
 const scope=env.FXV_V4_PILOT
 return env.FXV_PUBLIC_V4_WRITES==='1'&&(scope===undefined||
   (typeof scope==='string'&&scope.split(',').map(s=>s.trim()).includes(installation)))
}

export async function nativeContext(env,owner){
 if(!owner)return null
 const {state}=await account(env,owner)
 const sites=state.sites.filter(c=>!c.v4&&c.profile!=='public_v4')
 // Never borrow an OAuth grant on the native endpoint, even for the same
 // Sites user. The hint is deliberately free of hostnames and site counts.
 return {sub:owner,sites,oauth_required:sites.length!==state.sites.length}
}

// Reapply the service ceiling and the consent at every resource request and
// every callback. Expiry of a direct exception restores review, never the reverse.
export function scopedV4(c,g){
 const entry=g.permissions?.[c.link]
 if(c.profile!=='public_v4'||c.v4?.revision!==revision||!entry||!g.links.includes(c.link))return null
 const tools={}
 for(const [name,mode] of Object.entries(entry)){
   const limit=c.v4.tools[name]
   if(!validMode(name,mode)||!validMode(name,limit))continue
   if(mode!==limit&&!(mode==='review'&&limit==='direct_low_risk'))continue
   if(g.readOnly?.includes(c.link)&&mode!=='read')continue
   tools[name]=mode==='direct_low_risk'&&c.v4.direct_until<=now()?'review':mode
 }
 const usable=dependentScopes(tools)
 return Object.keys(usable).length?{...c,v4:{...c.v4,tools:usable}}:null
}
// Every member of a fleet job is named up front. A partial disconnect or
// removal of any required grant also freezes a child awaiting local review.
export const fleetKey=(sub,id)=>hash(sub+'/'+id).then(k=>'central-v4/fleet/'+k)
export const fleetScopes=['fleet_request','fleet_continue','fleet_progress','fleet_cancel','settings_patch','operation_status','operation_rollback']
export function fleetSites(state,grant,targets,scopes=fleetScopes){
 if(!grant||!Array.isArray(targets)||!targets.length||targets.length>4)return null
 const sites=[]
 for(const t of targets){
   const entry=state.sites.find(c=>c.link===t.link)
   const site=entry&&scopedV4(entry,grant)
   if(!site||site.url!==t.url||site.v4.installation_id!==t.installation_id||site.v4.epoch!==t.epoch||
     !scopes.every(name=>validMode(name,site.v4.tools[name])))return null
   sites.push(site)
 }
 return sites
}

const actorId=(sub,install)=>hash('FIXVIBE-v4/actor/'+sub+'/'+install)
const intentKey=async(identity)=>'central-v4/intents/'+await hash(identity.actor+'/'+identity.installation_id+'/'+identity.request_id)
const isUUID=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)
function canonical(body){
 return JSON.stringify(body,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)
   ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
}
async function readRecord(env,key){
 const item=await env.BUCKET.get(key)
 if(!item)return null
 return {etag:item.etag,data:await vault(env,key,await item.json(),true)}
}
async function writeRecord(env,key,data,prior){
 const onlyIf=prior?{etagMatches:prior.etag}:{etagDoesNotMatch:'*'}
 return env.BUCKET.put(key,JSON.stringify(await vault(env,key,data)),{onlyIf})
}

// Fixed-size striped minute counters. CAS is authoritative across isolates.
// Stripe overflow avoids hot keys on R2. Never fall back to in-memory limits.
async function spend(env,principal,write,token){
 const minute=Math.floor(now()/60)
 const stripes=write?6:15,limit=write?2:6
 const index=parseInt(token.slice(0,8),16)%stripes
 for(let n=0;n<stripes;n++){
   const key='central-v4/quota/'+principal+'/'+(write?'w':'r')+((index+n)%stripes)
   const old=await readRecord(env,key)
   if(old&&old.data.minute>minute)continue
   const tokens=old?.data.minute===minute?old.data.tokens:[]
   if(tokens.includes(token))return
   if(tokens.length>=limit)continue
   try{
     if(await writeRecord(env,key,{minute,tokens:[...tokens,token]},old))return
   }catch(e){if(!/429|rate limit/i.test(String(e)))throw e}
   // A concurrent retry of this exact intent may just have won the slot.
   const current=await readRecord(env,key)
   if(current?.data.minute===minute&&current.data.tokens.includes(token))return
 }
 fail(429,'rate_limited')
}
async function quota(env,sub,v4,write,token){
 const install=await hash(v4.installation_id+'/'+v4.rest_url)
 await Promise.all([spend(env,'a/'+sub,write,token),spend(env,'s/'+install,write,token)])
}

// One immutable, encrypted reservation per actor, installation and intent.
// WordPress owns progress and the actual receipt. No text or tokens in R2.
async function reserve(env,ctx,c,identity,args,original){
 const key=await intentKey(identity)
 const digest=await hash(canonical({identity,args,link:c.link,client:ctx.client}))
 let prior=await readRecord(env,key)
 if(!prior){
   await quota(env,ctx.sub,c.v4,true,digest)
   try{
     if(await writeRecord(env,key,{digest,created:now(),tool:identity.tool,grant:ctx.grant,original},null))return digest
   }catch(e){if(!/429|rate limit/i.test(String(e)))throw e}
   prior=await readRecord(env,key)
 }
 if(!prior)fail(503,'reservation_unavailable')
 if(prior.data.digest!==digest)fail(409,'request_id_reused')
 return digest
}

// A scope for tracking or undoing a change never reactivates a disabled tool.
async function originalScope(env,c,actor,grant,original_id,undo){
 if(!isUUID(original_id))fail(403,'invalid_scope')
 const key=await intentKey({actor,installation_id:c.v4.installation_id,request_id:original_id})
 const record=(await readRecord(env,key))?.data
 if(!record||record.grant!==grant||!Object.hasOwn(c.v4.tools,record.tool)||
   record.tool==='operation_rollback'&&(undo||!record.original||!Object.hasOwn(c.v4.tools,record.original)))fail(403,'invalid_scope')
 return record.tool
}

export async function v4Context(env,ctx,c,name,request_id,args){
 const v4=c.v4
 const mode=v4?.tools[name]
 if(!ctx.grant||!ctx.client||ctx.until<=now()||!ctx.sites.includes(c)||!validMode(name,mode))fail(403,'invalid_scope')
 const actor=await actorId(ctx.sub,v4.installation_id)
 const grant=ctx.grant
 const original=['operation_rollback','operation_status'].includes(name)?
   await originalScope(env,c,actor,grant,args?.payload?.original_id??args?.original_id,name==='operation_rollback'):undefined
 if(mode==='read'){
   if(request_id!=null)fail()
   await quota(env,ctx.sub,v4,false,await hash(crypto.randomUUID()))
   return {actor,grant,proof:'',direct:false}
 }
 if(!writesEnabled(env,v4.installation_id))fail(403,'writes_disabled')
 if(!isUUID(request_id))fail()
 const direct=mode==='direct_low_risk'&&v4.direct_until>now()
 const identity={actor,grant,installation_id:v4.installation_id,epoch:v4.epoch,tool:name,request_id,direct}
 const digest=await reserve(env,ctx,c,identity,args,original)
 // This opaque reference cannot invoke MCP or grant access by itself. Retain
 // it up to the longest local undo window; every effect needs a fresh check.
 const expires=Math.min(ctx.until,Math.floor(Date.parse(c.expires)/1000),now()+14*86400)
 const fleet=name==='settings_patch'?args?.fleet:undefined
 const proof=await seal(env,'v4-operation',{sub:ctx.sub,cid:ctx.client,link:c.link,identity,digest,fleet},expires)
 return {actor,grant,proof,direct}
}

export async function checkGrant(req,env){
 if(req.headers.has('Origin')||req.headers.has('Authorization'))fail(403,'server_to_server_only')
 const q=await body(req,'application/json',8192)
 const p=await open(env,'v4-operation',q.proof)
 const deny=()=>fail(403,'invalid_grant')
 if(!writesEnabled(env,q.installation_id))deny()
 if(!p||Object.keys(q).length!==Object.keys(p.identity).length+1||
   !Object.entries(p.identity).every(([k,v])=>Object.hasOwn(q,k)&&q[k]===v))deny()
 throttle('grant-check/'+p.sub,120)
 const record=await readRecord(env,await intentKey(p.identity))
 if(record?.data.digest!==p.digest)deny()
 // Read the grant last. Disconnect, token revocation, per-tool reduction,
 // key replacement and expired pairings invalidate pending work immediately.
 const {state}=await account(env,p.sub)
 const grant=state.grants.find(g=>g.id===q.grant&&g.cid===p.cid&&g.refresh&&(!g.local||env.FXV_CODEX_LOOPBACK==='1')&&g.scope.split(' ').includes('wordpress'))
 const paired=state.sites.find(c=>c.link===p.link)
 const c=grant&&paired&&scopedV4(paired,grant)
 const mode=c?.v4.tools[q.tool]
 if(!c||!['review','direct_low_risk'].includes(mode)||q.direct&&mode!=='direct_low_risk'||
   c.v4.installation_id!==q.installation_id||c.v4.epoch!==q.epoch||c.url!==c.v4.rest_url||
   q.actor!==await actorId(p.sub,q.installation_id))deny()
 if(q.tool==='operation_rollback'&&(!record.data.original||!Object.hasOwn(c.v4.tools,record.data.original)))deny()
 if(p.fleet){
   const {job_id,step}=p.fleet
   const job=(await readRecord(env,await fleetKey(p.sub,job_id)))?.data
   if(!job||job.cancelled||job.expires<=now()||job.grant!==grant.id||job.client!==p.cid||job.revision!==revision||
     step%2!==1||step!==job.calls.length-1||job.calls[step].child!==q.request_id||
     job.targets[Math.floor(step/2)].link!==p.link||!job.targets.every(t=>writesEnabled(env,t.installation_id))||
     !fleetSites(state,grant,job.targets))deny()
 }
 return json({...p.identity,valid:true})
}
