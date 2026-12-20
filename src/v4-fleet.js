// Public v4 only. A job changes exactly one typed setting. Every site gets
// its own dry run, immutable plan, local approval, receipt and guarded undo.
import {id,msg,vault,wp,unpack} from './core.js'
import {account,fail,now,throttle,validMode} from './central-store.js'
import {fleetKey,fleetScopes,fleetSites,v4Context,writesEnabled} from './central-grant.js'
import {registry,revision} from './v4-catalog.js'
import {publicCall,validate} from './v4-public.js'

export function isFleet(name){
 return ['fleet_status','fleet_request','fleet_progress','fleet_continue','fleet_cancel'].includes(name)
}
const refuse=()=>fail(403,'fleet_unavailable')
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)
const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)
const target=c=>({link:c.link,url:c.url,installation_id:c.v4.installation_id,epoch:c.v4.epoch})
function select(ctx,sites){
 const targets=sites.map(site=>{
   const c=ctx.sites.find(v=>v.v4&&id(v)===site)
   if(!c)refuse()
   return target(c)
 })
 if(new Set(targets.map(t=>t.installation_id)).size!==targets.length)refuse()
 return targets
}
async function live(c,scopes){
 const r=await wp(c,'connector_status')
 const v=unpack(r)
 if(r.isError||v?.central!==true||v.profile!=='public_v4'||v.site!==id(c)||v.rest_url!==c.url||
   v.installation_id!==c.v4.installation_id||v.epoch!==c.v4.epoch||v.revision!==revision||
   !scopes.every(k=>validMode(k,v.tools?.[k])))refuse()
}
async function authorize(env,ctx,targets,scopes=fleetScopes){
 if(scopes===fleetScopes&&!targets.every(t=>writesEnabled(env,t.installation_id)))refuse()
 // The MCP access token has already been checked. Reload the live OAuth
 // grant, intersect it with the original pairing, then ask each WordPress.
 const {state}=await account(env,ctx.sub)
 const grant=state.grants.find(g=>g.id===ctx.grant&&g.cid===ctx.client&&g.refresh&&g.scope.split(' ').includes('wordpress'))
 const sites=fleetSites(state,grant,targets,scopes)
 if(!sites||!sites.every(c=>ctx.sites.some(v=>v.link===c.link&&scopes.every(k=>validMode(k,v.v4?.tools[k])))))refuse()
 await Promise.all(sites.map(c=>live(c,scopes)))
 return {...ctx,sites,until:grant.until}
}
async function load(env,key,ctx){
 const object=await env.BUCKET.get(key)
 if(!object)return null
 const job=await vault(env,key,await object.json(),true)
 if(job.grant!==ctx.grant||job.client!==ctx.client||job.revision!==revision)refuse()
 return {job,etag:object.etag}
}
async function store(env,key,job,etag){
 const data=JSON.stringify(await vault(env,key,job))
 const onlyIf=etag?{etagMatches:etag}:{etagDoesNotMatch:'*'}
 let saved
 try{saved=await env.BUCKET.put(key,data,{onlyIf})}
 catch(e){if(!/429|rate limit/i.test(String(e)))throw e}
 if(!saved)fail(409,'state_changed')
}
async function status(env,ctx,sites){
 const current=await authorize(env,ctx,select(ctx,sites),['fleet_status','site_info'])
 const rows=await Promise.all(current.sites.map(async c=>{
   const result=await publicCall(env,current,c,'site_info',{site:id(c)})
   const v=unpack(result)
   if(result.isError||v.site!==id(c))refuse()
   const number=s=>typeof s==='string'&&/^[0-9]+(?:[.][0-9]+){1,3}(?:-[a-z]+[.][0-9]+)?$/.test(s)?s:null
   return {site:id(c),wordpress:number(v.wordpress),fixvibe:number(v.fixvibe),epoch:c.v4.epoch}
 }))
 return msg({sites:rows})
}
const stages=['planned','awaiting_approval','rejected','expired','queued','executing','applied','verified','verification_failed','unknown','reconciling','failed','cancelled','denied','rollback_pending','rolled_back','rollback_failed','manual_recovery']
function receipt(result,c,child,commit){
 const v=unpack(result)
 const uncertain={site:id(c),request_id:child,status:'unknown'}
 if(result.isError||v?.site_id!==id(c)||v.policy_version!==c.v4.epoch||v.request_id!==child||v.action!=='settings_patch'||
   !stages.includes(v.status)||v.risk!=='R2'||v.changed_fields?.length!==1||v.changed_fields[0]!=='posts_per_page')return uncertain
 const row={...uncertain,status:v.status}
 if(v.status==='planned'){
   if(commit||v.committed_request_id||!uuid(v.plan_id)||!digest(v.plan_hash)||!(Date.parse(v.expires_at)>Date.now()))return uncertain
   row.plan={plan_id:v.plan_id,plan_hash:v.plan_hash}
 }else if(v.status==='verified'){
   if(!commit||!digest(v.verification?.sha256)||v.rollback_available!==true)return uncertain
   row.rollback_available=true
 }else if(v.status==='awaiting_approval'){
   if(!commit||!uuid(v.ticket_id))return uncertain
   row.ticket_id=v.ticket_id
 }
 return row
}
// Never advance on an ambiguous response. Only operation_status may
// reconcile a previously dispatched UUID. No speculative child retries.
async function inspect(env,current,job,result){
 const step=job.calls.length-1
 const rows=await Promise.all(job.calls.map(async (call,n)=>{
   if(n<step&&n%2===0)return null
   const c=current.sites[Math.floor(n/2)]
   const answer=n===step&&result?result:await publicCall(env,current,c,'operation_status',{site:id(c),original_id:call.child})
   return receipt(answer,c,call.child,n%2===1)
 }))
 const last=rows[step],prior=rows.slice(0,-1).filter(Boolean)
 const complete=step===current.sites.length*2-1
 const stopped=prior.some(v=>v.status!=='verified')
 const ready=!stopped&&(step%2===0?last.status==='planned':last.status==='verified'&&!complete)
 const status=job.cancelled?'cancelled':job.expires<=now()?'expired':stopped?'stopped':
   ready&&last.status==='verified'?'ready_to_continue':last.status
 return {plan:last.plan,view:{job_id:job.job_id,step,status,posts_per_page:job.posts_per_page,
   sites:current.sites.map(id),children:rows.filter(Boolean).map(({plan,...entry})=>entry),expires_at:new Date(job.expires*1000).toISOString(),
   next_step:ready&&!job.cancelled&&job.expires>now()?step+1:null}}
}
async function process(env,ctx,name,a){
 const start=name==='fleet_request',cancel=name==='fleet_cancel'
 const job_id=start?a.request_id:a.job_id
 const key=await fleetKey(ctx.sub,job_id)
 const old=await load(env,key,ctx)
 if(!old&&!start)refuse()
 const job=old?.job||{job_id,revision,grant:ctx.grant,client:ctx.client,targets:select(ctx,a.sites),
   posts_per_page:a.posts_per_page,expires:Math.min(now()+3600,ctx.until),calls:[]}
 const scopes=cancel?['fleet_cancel']:fleetScopes
 let current=await authorize(env,ctx,job.targets,scopes)
 if(start&&(a.posts_per_page!==job.posts_per_page||JSON.stringify(a.sites)!==JSON.stringify(current.sites.map(id))))fail(409,'request_id_reused')
 if(cancel){
   if(job.calls.some(v=>v.request_id===a.request_id))fail(409,'request_id_reused')
   if(!job.cancelled){
     job.cancelled=a.request_id
     await store(env,key,job,old.etag)
   }
   // Already-started effects must be inspected individually. Cancelling a
   // queue never rolls back an earlier, independently approved change.
   return msg({job_id,status:'cancelled',step:job.calls.length-1,recheck_in_flight:true})
 }
 if(name==='fleet_progress'||job.cancelled||job.expires<=now())return msg((await inspect(env,current,job)).view)
 const step=start?0:a.step
 if(job.calls[step]?.request_id===a.request_id)return msg((await inspect(env,current,job)).view)
 if(job.calls.some(v=>v.request_id===a.request_id))fail(409,'request_id_reused')
 if(step!==job.calls.length||step>=job.targets.length*2)fail(409,'stale_step')
 let plan
 if(step){
   const state=await inspect(env,current,job)
   if(state.view.next_step!==step)return msg({...state.view,error:'step_not_ready'},true)
   plan=state.plan
 }
 // Reserve the control request under the first installation, plus an
 // independent stable child ID. Only the CAS winner may contact WordPress.
 await v4Context(env,current,current.sites[0],name,a.request_id,a)
 const child=crypto.randomUUID()
 job.calls.push({child,request_id:a.request_id})
 await store(env,key,job,old?.etag)
 current=await authorize(env,ctx,job.targets)
 const checkpoint=await load(env,key,ctx)
 if(!checkpoint||checkpoint.job.cancelled||checkpoint.job.calls[step]?.child!==child||job.expires<=now())refuse()
 const c=current.sites[Math.floor(step/2)]
 const result=await publicCall(env,current,c,'settings_patch',{site:id(c),request_id:child,
   input:{posts_per_page:job.posts_per_page},mode:step%2?'commit':'dry_run',...plan},{job_id,step})
 return msg((await inspect(env,current,job,result)).view)
}
export async function fleetCall(env,ctx,name,a){
 try{
   if(!ctx?.grant||!ctx.client||ctx.until<=now()||!isFleet(name)||registry[name]?.executor!=='fleet_coordinator'||!validate(a,registry[name].schema_in))refuse()
   throttle('fleet/'+ctx.sub,40)
   return name==='fleet_status'?await status(env,ctx,a.sites):await process(env,ctx,name,a)
 }catch(e){
   const code=e?.data?.code
   return msg({error:['request_id_reused','rate_limited','stale_step','state_changed'].includes(code)?code:'fleet_unavailable'},true)
 }
}
