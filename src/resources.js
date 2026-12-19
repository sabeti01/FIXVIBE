import {wp,id,msg,unpack,vault,hash,Problem,remote,problem} from './core.js'
export const uuid=s=>typeof s==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(s)
export function service(ctx,type){
 const {env,user,site}=ctx
 // Operator supplied secret. Neither a WordPress ticket nor MCP arguments can choose a destination.
 const config=JSON.parse(env.FXV_SERVICES||'[]')
 return config.find(e=>e.owner===user&&e.site===site&&e.type===type&&e.enabled===true)
}
export async function independent(ctx,name,a){
 const type=name==='visual_check'?'qa':'host'
 const binding=service(ctx,type)
 if(!binding)throw new Problem('not_bound','سرویس مستقل این دامنه فعال نشده است.')
 const external=new URL(binding.origin)
 if(external.protocol!=='https:'||external.origin!==binding.origin||!binding.token)throw new Problem('config','تنظیمات اتصال سرویس کامل نیست.')
 const operation=name.slice(5)
 const body=type==='qa'?{site_id:ctx.site,page_id:a.page_id,phase:a.phase,baseline_id:a.baseline_id,request_id:a.request_id}:{operation,site:ctx.site,params:a.input||{},request_id:a.request_id||crypto.randomUUID()}
 if(!uuid(body.request_id))throw new Problem('request_id','Use a UUID for the service operation')
 const data=await remote(external.origin+(type==='qa'?'/v1/check':'/v1/host'),body,{Authorization:'Bearer '+binding.token},type==='qa'?90000:25000)
 if((type==='qa'?data.site_id:data.site)!==ctx.site)throw new Problem('identity','Wrong service site')
 if(type==='qa')return msg({site:ctx.site,run_id:data.run_id,phase:data.phase,state:data.state,results:data.results,evidence:data.evidence},data.state!=='passed')
 return msg({site:ctx.site,operation,status:data.status,request_id:data.request_id,data:data.data,error:data.error},data.ok!==true)
}
export async function diagnose(ctx){
 const {c,site}=ctx
 const d={site,gateway:true,registered:!!c,wordpress:false,read:false,write:'unknown',host:false,recovery:'not_bound',qaConfigured:!!service(ctx,'qa')}
 const probe=async()=>{
  if(!c)return
  try{
   const status=await wp(c,'connector_status')
   if(!status.isError){
     const x=unpack(status)
     if(x.site!==site)throw new Problem('identity','Unexpected site')
     Object.assign(d,{wordpress:true,read:x.read,mode:c.mode,version:x.fixvibe,expires:x.expires,theme:x.theme,write:x.management?'management_review':x.review?'content_review':'disabled',draft_direct:x.draft_direct})
   }else{
     const r=await wp(c,'site_info'),x=unpack(r)
     if(r.isError||new URL(x.url).origin!==new URL(c.url).origin)throw new Problem('identity','Invalid site info')
     Object.assign(d,{wordpress:true,read:true,version:x.fixvibe||'legacy',theme:x.theme,write:x.mode==='read'?'disabled':x.access==='management'?'management_review':'content_review',upgrade:true})
   }
  }catch(e){d.wp_error=problem(e)}
 }
 const host=async()=>{
  if(!service(ctx,'host'))return
  try{const r=await independent(ctx,'host_status',{});d.host=!r.isError;const data=unpack(r).data;d.recovery=data?.recovery_configured===true?'configured':'unverified';d.monitor=data?.monitor}
  catch(e){d.host_error=problem(e);d.recovery='unavailable'}
 }
 await Promise.all([probe(),host()])
 return d
}
async function scope(ctx){
 const r=await wp(ctx.c,'connector_status')
 const v=unpack(r)
 if(r.isError||!v.scope_epoch||v.site!==ctx.site)throw new Problem('revoked','امکان بررسی سطح مجوز نیست. از درخواست محدودتر استفاده کنید.')
 return hash(JSON.stringify([ctx.user,ctx.site,ctx.c.key,v.scope_epoch,v.management,v.read,v.review]))
}
const block=720
function fragment(key,text,start=0){
 if(!Number.isSafeInteger(start)||start<0||start>text.length||/[\uDC00-\uDFFF]/.test(text[start]||''))throw new Problem('offset','Invalid excerpt offset')
 let end=Math.min(text.length,start+block)
 if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
 return {handle:key,offset:start,next:end<text.length?end:null,total:text.length,excerpt:text.slice(start,end)}
}
export async function compact(ctx,result){
 const text=result.content[0].text
 if(text.length<=900)return result
 const v=unpack(result)
 const summary={}
 for(const key of ['error','code','warning','status','pending_approval','change_id','sha256','path','id','next','version','site','fixvibe','mode','theme','wordpress','access','url'])if(['string','boolean','number'].includes(typeof v?.[key]))summary[key]=typeof v[key]==='string'?v[key].slice(0,320):v[key]
 if(result.isError)return msg({...summary,truncated:true},true)
 if(text.length>2000000)return msg({...summary,truncated:true,detail:'Use a narrower read_slice or field projection.'})
 let permission
 try{permission=await scope(ctx)}catch{return msg({...summary,truncated:true,detail:'Use a bounded query. Result paging requires FIXVIBE 3.1.'})}
 const handle=crypto.randomUUID(),key='pages/'+await hash(ctx.user)+'/'+handle
 const payload={text,permission,expires:Date.now()+300000}
 await ctx.env.BUCKET.put(key,JSON.stringify(await vault(ctx.env,key,payload)))
 return msg({...summary,...fragment(handle,text),expires_in:300})
}
export async function page(ctx,a){
 if(!uuid(a.handle))throw new Problem('page','Invalid handle')
 const key='pages/'+await hash(ctx.user)+'/'+a.handle
 const obj=await ctx.env.BUCKET.get(key)
 if(!obj)throw new Problem('page','Result unavailable')
 const v=await vault(ctx.env,key,await obj.json(),true)
 if(v.expires<=Date.now()){await ctx.env.BUCKET.delete(key);throw new Problem('expired','Result expired')}
 if(v.permission!==await scope(ctx))throw new Problem('revoked','Refresh the original query')
 return msg(fragment(a.handle,v.text,a.offset??0))
}
async function logKey(ctx){return 'audit/'+await hash(JSON.stringify([ctx.user,ctx.site,ctx.c?.key||'independent']))}
export async function history(ctx,entry){
 const prefix=await logKey(ctx)+'/',bucket=ctx.env.BUCKET
 if(entry){
   // Reverse timestamp orders newest first. Immutable rows avoid cross-request overwrites.
   const key=prefix+String(9999999999999-entry.at).padStart(13,'0')+'-'+crypto.randomUUID()
   return bucket.put(key,JSON.stringify(await vault(ctx.env,key,entry)))
 }
 if(ctx.c)await scope(ctx)
 const {objects}=await bucket.list({prefix,limit:8})
 const rows=await Promise.all(objects.map(async({key})=>{
   const item=await bucket.get(key)
   return item?await vault(ctx.env,key,await item.json(),true):null
 }))
 return rows.filter(v=>v&&v.at>Date.now()-30*86400000)
}
export async function fleet(ctx,name,a){
 const {env,reg,user}=ctx
 const targets=a.sites
 if(name==='fleet_status'){
   if(!Array.isArray(targets)||targets.length<1||targets.length>8||new Set(targets).size!==targets.length||targets.some(t=>!reg.get(t)))throw new Problem('sites','Select 1–8 distinct registered sites')
   const rows=await Promise.all(targets.map(async site=>{
     try{const r=await wp(reg.get(site),'site_info'),x=unpack(r)
       if(r.isError)throw new Problem('denied','Connection denied')
       return {site,wordpress:x.wordpress,theme:x.theme,access:x.access||'legacy',version:x.fixvibe}
     }catch(e){return {site,error:problem(e).code}}
   }))
   return msg(rows,rows.some(v=>v.error))
 }
 const start=name==='fleet_request'
 const job_id=start?a.request_id:a.job_id
 if(!uuid(job_id))throw new Problem('id','Use a UUID for batch jobs')
 const key='jobs/'+await hash(user)+'/'+job_id
 let obj=await env.BUCKET.get(key),job
 const save=async()=>{
   const saved=await env.BUCKET.put(key,JSON.stringify(await vault(env,key,job)),{onlyIf:obj?{etagMatches:obj.etag}:{etagDoesNotMatch:'*'}})
   if(!saved)throw new Problem('concurrent','Batch changed. Check fleet_progress before continuing.')
   obj=saved
 }
 if(obj)job=await vault(env,key,await obj.json(),true)
 else{
   if(!start||!Array.isArray(targets)||targets.length<1||targets.length>8||new Set(targets).size!==targets.length||targets.some(t=>reg.get(t)?.mode!=='review'))throw new Problem('batch','Missing batch or invalid site list')
   if(!['package_update','flush_cache','maintenance'].includes(a.operation)||a.operation==='maintenance'&&!['rewrite flush','transient clean'].includes(a.input?.command)||a.operation==='package_update'&&(!['plugin','theme'].includes(a.input?.kind)||!a.input?.slug))throw new Problem('operation','Unsupported operation')
   job={job_id,targets,operation:a.operation,input:a.input,keys:await Promise.all(targets.map(t=>hash(reg.get(t).key))),receipts:[],state:'ready',until:Date.now()+86400000,requests:[]}
 }
 if(job.until<=Date.now()||job.targets.some(t=>!reg.get(t)))throw new Problem('batch','Batch expired or disconnected')
 if(start&&JSON.stringify([targets,a.operation,a.input])!==JSON.stringify([job.targets,job.operation,job.input]))throw new Problem('conflict','Request ID was used for another intent')
 const check=async site=>{
   const c=reg.get(site)
   if(await hash(c.key)!==job.keys[job.targets.indexOf(site)])throw new Problem('revoked','Connection changed')
   const r=await wp(c,'connector_status')
   const x=unpack(r)
   if(r.isError||!x.management||x.site!==site||!x.scope_epoch)throw new Problem('revoked','Batch requires current 3.1 management access')
   return x.scope_epoch
 }
 const epochs=await Promise.all(job.targets.map(check))
 if(job.epochs&&JSON.stringify(job.epochs)!==JSON.stringify(epochs))throw new Problem('revoked','Permissions changed')
 job.epochs=epochs
 const reply=()=>msg({job_id,state:job.state,targets:job.targets,receipts:job.receipts})
 if(name==='fleet_progress'||job.requests.includes(a.request_id)||['cancelled','failed','complete'].includes(job.state))return reply()
 if(name==='fleet_cancel'){job.state='cancelled';await save();return reply()}
 if(job.state==='sending'&&Date.now()-job.sent<45000)return reply()
 const last=job.receipts.at(-1)
 if(job.state==='pending'&&last){
  const r=await wp(reg.get(last.site),'check_approval_status',{ticket:last.ticket})
  const v=unpack(r)
  if(v==='pending')return reply()
  if(r.isError||v?.status!=='applied'){job.state='failed';last.state='failed';await save();return reply()}
  last.state='applied'
 }
 const index=job.receipts.length
 if(index===job.targets.length){job.state='complete';await save();return reply()}
 const site=job.targets[index],rid=job_id+'.'+index
 job.state='sending';job.sent=Date.now();job.requests.push(a.request_id)
 await save()
 try{
   const r=await wp(reg.get(site),job.operation,job.input,rid)
   const ticket=unpack(r)?.pending_approval
   job.state=r.isError||!ticket?'failed':'pending'
   job.receipts.push({site,ticket,state:job.state})
 }catch{job.state='uncertain'}
 await save()
 return reply()
}
