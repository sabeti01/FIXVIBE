// Public deployment only. The Sites edge authenticates the visitor, not the browser.
import {hash,un,vault,wp,remote,unpack,id,Problem,problem} from './core.js'
import {EncryptJWT,jwtDecrypt} from 'jose'
import {editorial} from './v7-routines.js'
import {registry,compatible} from './v4-catalog.js'

export const origin='https://fixvibe-connect.fixam01.chatgpt.site'
export const audience=origin+'/api/mcp'
// The dashboard and resource server must use the same installation gate.
export function pilotWrites(env,installation){
 const scope=env.FXV_V4_PILOT
 return env.FXV_PUBLIC_V4_WRITES==='1'&&(scope===undefined&&env.FXV_REVIEW_ROLLOUT===undefined||
   (typeof scope==='string'&&scope.split(',').map(s=>s.trim()).includes(installation)))
}
// An explicit review rollout cannot authorize direct writes. Keep the existing
// master switch authoritative and require a canonical installation identity.
export function reviewRollout(env){
 return env.FXV_PUBLIC_V4_WRITES==='1'&&env.FXV_REVIEW_ROLLOUT==='review'&&
   typeof env.FXV_V4_PILOT==='string'
}
export function publicReview(env,installation){
 return reviewRollout(env)&&!pilotWrites(env,installation)&&
   typeof installation==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(installation)
}
export function writesEnabled(env,installation){
 return pilotWrites(env,installation)||publicReview(env,installation)
}
export function reviewCeiling(env,c){
 if(!c?.v4||!publicReview(env,c.v4.installation_id))return c
 return {...c,v4:{...c.v4,direct_until:0,tools:Object.fromEntries(Object.entries(c.v4.tools)
   .map(([tool,mode])=>[tool,mode==='direct_low_risk'?'review':mode]))}}
}
export const callback='https://chatgpt.com/connector_platform_oauth_redirect'
export const now=()=>Math.floor(Date.now()/1000)
export const uid=req=>req.headers.get('oai-authenticated-user-id')
export const principal=async req=>uid(req)?hash('fixvibe-central/v1/'+uid(req)):null
export const fail=(status=400,error='invalid_request')=>{throw new Problem(error,error,{status})}
export const json=(data,status=200,extra={})=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...extra}})
export const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
export async function body(req,type='application/json',limit=32000){
 if(req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!==type)fail(415)
 if(!req.body||Number(req.headers.get('Content-Length')||0)>limit)fail(413)
 const stream=req.body.getReader(),raw=new Uint8Array(limit)
 let n=0
 for(;;){
   const {done,value}=await stream.read()
   if(done)break
   if(n+value.length>limit){await stream.cancel();fail(413)}
   raw.set(value,n);n+=value.length
 }
 const s=new TextDecoder().decode(raw.subarray(0,n))
 if(type!=='application/json')return fields(new URLSearchParams(s))
 let obj
 try{obj=JSON.parse(s)}catch{fail()}
 if(!obj||typeof obj!=='object'||Array.isArray(obj))fail()
 return obj
}
export function fields(search){
 const entries=[...search]
 if(new Set(entries.map(([k])=>k)).size!==entries.length)fail()
 return Object.fromEntries(entries)
}
// Bound work in progress, not the number of edits completed. Keys are
// authenticated account and registered installation identities only. Local
// load shedding cannot coordinate Workers. Intent CAS and the WordPress
// mutation lock remain authoritative across isolates.
const inflight=new Map()
export function admit(sub,sites,kind='call'){
 const lane=kind==='callback'?'callback':'mcp'
 const keys=[[lane,128],[lane+'/account/'+sub,8]]
 if(kind==='fleet'||kind==='list')keys.push([kind+'/'+sub,2])
 for(const site of new Set(sites))keys.push([lane+'/site/'+site,4])
 if(keys.some(([key,max])=>(inflight.get(key)||0)>=max))return null
 for(const [key] of keys)inflight.set(key,(inflight.get(key)||0)+1)
 let released=false
 return ()=>{
   if(released)return
   released=true
   for(const [key] of keys){
     const count=inflight.get(key)-1
     if(count)inflight.set(key,count)
     else inflight.delete(key)
   }
 }
}
// Per-isolate burst control for pairing, OAuth and other control-plane traffic.
const buckets=new Map()
export function throttle(key,limit){
 const m=Math.floor(now()/60)
 if(buckets.size>4096)for(const [k,v] of buckets)if(v.minute!==m)buckets.delete(k)
 if(buckets.size>8192)fail(429,'rate_limited')
 let state=buckets.get(key)
 if(!state||state.minute!==m){state={minute:m,count:0};buckets.set(key,state)}
 if(++state.count>limit)fail(429,'rate_limited')
}
async function envelopeKey(env){
 const material=await crypto.subtle.importKey('raw',un(env.FXV_SECRET),'HKDF',false,['deriveBits'])
 return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:new TextEncoder().encode(origin),info:new TextEncoder().encode('fixvibe/mcp-authorization/v1')},material,256))
}
export async function seal(env,kind,claims,expires){
 return new EncryptJWT({kind,...claims}).setProtectedHeader({alg:'dir',enc:'A256GCM',typ:'JWT'})
   .setIssuer(origin).setAudience(audience).setIssuedAt().setExpirationTime(expires).setJti(crypto.randomUUID()).encrypt(await envelopeKey(env))
}
export async function open(env,kind,token){
 if(typeof token!=='string'||token.length>6000)return null
 try{
  const {payload}=await jwtDecrypt(token,await envelopeKey(env),{issuer:origin,audience,requiredClaims:['exp','iat','jti'],typ:'JWT',keyManagementAlgorithms:['dir'],contentEncryptionAlgorithms:['A256GCM']})
  return payload.kind===kind?payload:null
 }catch{return null}
}
export const profiles={read:'فقط خواندن عمومی',content:'محتوای عمومی',editor:'ویرایش محتوا و رسانه',seo:'سئو و محتوا',design:'طراحی و رسانه',shop:'فروشگاه',operations:'عملیات وردپرس',full:'همهٔ امکانات مجاز نسخهٔ ۳',public_v4:'مجوزهای انتخابی نسخهٔ ۴'}
// Pairing freezes an upper bound. Unknown names, disabled adapters and risk
// downgrades must not be accepted, even when a site advertises them.
export function validMode(name,mode){
 if(!Object.hasOwn(registry,name))return false
 const row=registry[name]
 if(row.disabled_reason||row.route!=='public_v4')return false
 if(mode==='read')return row.min_risk==='R0'
 if(mode==='review')return ['R1','R2','R3'].includes(row.min_risk)
 return mode==='direct_low_risk'&&row.min_risk==='R1'&&row.direct_allowed===true
}
export function dependentScopes(modes){
 const result={...modes}
 if(result.operation_status!=='read')for(const [k,v] of Object.entries(result))if(v!=='read')delete result[k]
 if(!editorial.every(k=>result[k]))delete result.editorial_update
 if(result.seo_read!=='read')delete result.seo_batch
 if(result.read_file!=='read')delete result.result_page
 if(!['write_file','edit_file','selective_patch','delete_file'].some(k=>result[k]==='review'))delete result.restore_file
 const php=['php_draft_request','php_draft_slice','php_draft_patch']
 if(!php.every(k=>result[k]))for(const k of php)delete result[k]
 const projects=['php_project_request','php_project_batch']
 if(!result.php_draft_slice||!projects.every(k=>result[k]))for(const k of projects)delete result[k]
 return result
}
function pairingV4(p,live,url,others){
 const {installation_id,epoch,rest_url,tools,direct_until}=live
 if(!compatible(live)||p.revision!==undefined&&p.revision!==live.revision)fail(409,'contract_changed')
 if(typeof installation_id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(installation_id)||
    !Number.isSafeInteger(epoch)||epoch<1||rest_url!==url||
    p.installation_id!==installation_id||p.epoch!==epoch||p.rest_url!==url||
    !tools||typeof tools!=='object'||Array.isArray(tools)||!Object.keys(tools).length||
    !Object.entries(tools).every(([k,v])=>validMode(k,v))||
    !Number.isSafeInteger(direct_until)||direct_until<0||direct_until>8640000000000)fail(403,'invalid_scope')
 if(others.some(other=>other.v4?.installation_id===installation_id&&other.url!==url))fail(409,'installation_conflict')
 const permitted=dependentScopes(tools)
 if(!Object.keys(permitted).length||live.site.length>512)fail(403,'invalid_scope')
 return {installation_id,epoch,rest_url,tools:permitted,direct_until,revision:live.revision}
}
export function visible(sites,grants=[]){
 return {connected:sites.length>0,sites:sites.map(c=>{
   const times=grants.filter(g=>g.refresh&&g.links.includes(c.link)).map(g=>g.until*1000)
   const modes=c.v4&&Object.values(c.v4.tools)
   const mode=modes?(modes.every(v=>v==='read')?'read':modes.includes('direct_low_risk')&&c.v4.direct_until>now()?'direct_low_risk':'review'):c.profile==='read'?'read':'review'
   return {site:id(c),mode,profile:c.profile||'content',expires:c.expires,version:c.version,
     ...(c.v4?{policy_epoch:c.v4.epoch,permitted_count:modes.length}:{}),
     grant_expires:times.length?new Date(Math.min(Date.parse(c.expires),Math.max(...times))).toISOString():c.grant_expires||null}
 })}
}
function unlink(state,link){
 state.consentVersion=crypto.randomUUID()
 for(const grant of state.grants){
   grant.links=grant.links.filter(v=>v!==link)
   if(grant.permissions)delete grant.permissions[link]
 }
 state.grants=state.grants.filter(g=>g.links.length)
}
export async function account(env,sub){
 if(!sub||!/^[a-f0-9]{64}$/.test(sub))fail(401,'login_required')
 const key='central/'+sub
 const item=await env.BUCKET.get(key)
 const state=item?await vault(env,key,await item.json(),true):{sites:[],grants:[]}
 state.sites=state.sites.filter(c=>Date.parse(c.expires)>Date.now())
 state.grants=state.grants.filter(g=>g.until>now()&&g.links.some(l=>state.sites.some(c=>c.link===l)))
 async function save(){
   const data=JSON.stringify(await vault(env,key,state))
   const onlyIf=item?{etagMatches:item.etag}:{etagDoesNotMatch:'*'}
   let stored
   try{stored=await env.BUCKET.put(key,data,{onlyIf})}
   catch(e){
     if(!/429|rate limit/i.test(String(e)))throw e
     await new Promise(resolve=>setTimeout(resolve,1100))
     stored=await env.BUCKET.put(key,data,{onlyIf})
   }
   if(!stored)fail(409,'state_changed')
 }
 return {state,save,sub}
}
function destination(ticket,site){
 if(typeof ticket!=='string'||ticket.length>2200)fail()
 const match=/^FX2\.([a-zA-Z0-9_-]{1,2048})\.([a-f0-9]{32})\.([a-f0-9]{48})$/.exec(ticket)
 if(!match)fail()
 let url,d
 try{
   url=atob(match[1].replace(/-/g,'+').replace(/_/g,'/'))
   d=new URL(url)
 }catch{fail()}
 const host=d.hostname
 if(d.protocol!=='https:'||d.port||d.username||d.password||d.hash||d.href!==url||host.length>253||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host)||
    /(?:^|\.)(?:localhost|local|internal|onion|invalid|lan|home|test|arpa|chatgpt\.site)$/.test(host))fail()
 const canonical=/^\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*\/)*wp-json\/fixvibe\/v1\/pair$/
 const plain=/^\/(?:[a-zA-Z0-9_~-][a-zA-Z0-9_.~-]*\/)*(?:index\.php)?$/
 if(d.search?(!plain.test(d.pathname)||d.search!=='?rest_route=/fixvibe/v1/pair'):!canonical.test(d.pathname))fail()
 const mcp=url.replace(/pair$/,'mcp')
 if(id({url:mcp})!==site)fail(400,'domain_mismatch')
 return {url,mcp,headers:{'X-Fx-Id':match[2],'X-Fx-Code':match[3]}}
}
async function revoke(c){
 try{
   const r=await remote(c.url.replace(/mcp$/,'disconnect'),{}, {Authorization:'Bearer '+c.key},8000)
   return r.revoked===true
 }catch{return false}
}
export async function setup(req,env,sub,checkSite){
 if(!sub)fail(401,'login_required')
 if(req.headers.get('Origin')!==origin||req.headers.get('X-Fixvibe')!=='setup')fail(403)
 const q=await body(req,'application/json',4800)
 if(!['pair','status','inspect','resume','disconnect','revoke','revoke_site','revoke_tool'].includes(q.action))fail()
 throttle('setup/'+sub,30)
 const {state,save}=await account(env,sub)
 const i=state.sites.findIndex(c=>id(c)===q.site)
 // Browser-only organizer identifiers are namespaced to this account and
 // installation key. They are never accepted as site selectors or credentials.
 const display_scope=await hash('fixvibe.local.v1:'+sub)
 const displayKeys=new Map(await Promise.all(state.sites.map(async c=>[c.link,await hash(display_scope+':'+c.link)])))
 const dashboard=()=>{
   const status=visible(state.sites.map(c=>reviewCeiling(env,c)),state.grants)
   state.sites.forEach((c,n)=>{
     status.sites[n].display_key=displayKeys.get(c.link)
     // Owner's private dashboard only. Keep the rollout ID out of MCP results.
     if(c.v4)status.sites[n].installation_id=c.v4.installation_id
     if(c.v4){
       const entry=status.sites[n]
       entry.writes_enabled=writesEnabled(env,c.v4.installation_id)
       if(!entry.writes_enabled){
         entry.mode='read'
         entry.permitted_count=Object.values(c.v4.tools).filter(v=>v==='read').length
       }
     }
     if(c.v4)status.sites[n].granted_tools=[...new Set(state.grants.filter(g=>g.refresh&&g.links.includes(c.link))
       .flatMap(g=>Object.keys(g.permissions?.[c.link]||{})))].sort()
   })
   return {...status,display_scope,clients:state.grants.filter(g=>g.refresh).length}
 }
 if(q.action==='status')return json(dashboard())
 // Check only this user's exact registered target. This checks WordPress,
 // not whether an OAuth client actually selected or installed this connector.
 async function inspect(c){
   try{
     const scoped=reviewCeiling(env,c)
     const {site,verified,latency_ms,verified_at,permissions}=await checkSite(env,scoped)
     const status={site,verified,latency_ms,verified_at}
     if(!verified||site!==id(c)||!permissions||!scoped.v4)return status
     // The owner may inspect only this installation's live tool names and modes.
     // Individual assistant grants can be narrower. Do not expose any tokens.
     const access=[]
     for(const name of Object.keys(permissions).sort()){
       const mode=permissions[name],limit=scoped.v4.tools[name]
       if(!validMode(name,mode)||!validMode(name,limit)||
           (mode!==limit&&!(mode==='review'&&limit==='direct_low_risk')))continue
       if(!writesEnabled(env,c.v4.installation_id)&&(mode!=='read'||name==='fleet_progress'))continue
       access.push({name,mode,label:registry[name].example_fa})
     }
     return {...status,available:access.length,...(['inspect','resume'].includes(q.action)?{access}:{})}
   }catch(e){
     const {code}=problem(e)
     return {site:id(c),verified:false,reason:['policy_changed','expired_or_revoked','tls','dns','timeout','cached','http_429','http_403','http_404','http_525','http_526','site_challenge'].includes(code)?code:'unavailable'}
   }
 }
 if(q.action==='resume'){
   if(Object.keys(q).length!==3||!['codex','chatgpt'].includes(q.client)||typeof q.hint!=='string'||!/^[a-f0-9]{64}$/.test(q.hint))fail()
   const matches=[]
   for(const c of state.sites){
     if(c.v4&&Date.parse(c.expires)>Date.now()&&await hash('fixvibe.resume.v1:'+c.v4.installation_id+':'+c.v4.epoch)===q.hint)matches.push(c)
   }
   if(matches.length!==1)return json({...dashboard(),resume:'unmatched'})
   const [c]=matches,verification=await inspect(c)
   const grant=state.grants.some(g=>g.refresh&&g.until>now()&&g.local===(q.client==='codex')&&g.links.includes(c.link)
     &&g.permissions?.[c.link]?.site_info==='read'&&verification.access?.some(x=>x.name==='site_info'&&x.mode==='read'))
   return json({...dashboard(),verification,resume:!verification.verified?'unverified':grant?'granted':'authorize'})
 }
 if(q.action==='inspect'){
   if(i<0)fail(404,'unknown_site')
   return json({...dashboard(),verification:await inspect(state.sites[i])})
 }
 if(q.action==='revoke_tool'){
   const c=state.sites[i]
   if(!c?.v4||typeof q.tool!=='string'||!Object.hasOwn(c.v4.tools,q.tool))fail(404,'unknown_tool')
   for(const g of state.grants){
     const allowed=g.permissions?.[c.link]
     if(!allowed)continue
     delete allowed[q.tool]
     g.permissions[c.link]=dependentScopes(allowed)
     if(!Object.keys(g.permissions[c.link]).length)g.links=g.links.filter(v=>v!==c.link)
   }
   state.grants=state.grants.filter(g=>g.links.length)
   state.consentVersion=crypto.randomUUID()
   await save()
   return json(dashboard())
 }
 if(q.action==='revoke_site'){
   if(i<0)fail(404,'unknown_site')
   unlink(state,state.sites[i].link)
   await save()
   return json(dashboard())
 }
 if(q.action==='revoke'){
   state.grants=[]
   state.consentVersion=crypto.randomUUID()
   await save()
   return json(dashboard())
 }
 if(q.action==='disconnect'){
   if(i<0)fail(404,'unknown_site')
   const [old]=state.sites.splice(i,1)
   unlink(state,old.link)
   await save()
   return json({...dashboard(),revoked:await revoke(old)})
 }
 throttle('pair/'+sub,6)
 const profile=q.profile??'content'
 if(typeof profile!=='string'||!Object.hasOwn(profiles,profile))fail(400,'invalid_scope')
 const {url,mcp,headers}=destination(q.ticket,q.site)
 if(i<0&&state.sites.length>=12)fail(409,'site_limit')
 throttle('dest/'+new URL(mcp).hostname,20)
 // Web onboarding must not silently unlink an existing installation. Keep
 // its grants usable, even if a new profile is requested. A replacement must
 // target this exact account, link and pairing request after explicit consent.
 const old=state.sites[i]
 if(q.replace){
   const intent=await open(env,'replace',q.replace)
   if(!old||!intent||intent.sub!==sub||intent.link!==old.link||intent.profile!==profile||intent.ticketHash!==await hash(q.ticket))fail(409,'state_changed')
 }else if(old&&q.preserve===true){
   const verification=await inspect(old)
   const replace=await seal(env,'replace',{sub,link:old.link,profile,ticketHash:await hash(q.ticket)},now()+300)
   return json({...dashboard(),verification,replace})
 }
 const p=await remote(url,{},headers,18000)
 if(!p.central||p.site!==q.site||typeof p.key!=='string'||!/^fxv_[0-9a-f]{16}_[0-9a-f]{64}$/.test(p.key)
    ||!(Date.parse(p.expires)>Date.now()&&Date.parse(p.expires)<=Date.now()+91*86400000))fail(400,'invalid_pair')
 const c={url:mcp,key:p.key,expires:p.expires,link:crypto.randomUUID()}
 displayKeys.set(c.link,await hash(display_scope+':'+c.link))
 const start=Date.now()
 try{
   const result=await wp(c,'connector_status'),live=unpack(result)
   if(result.isError||live.site!==q.site||live.central!==true||!live.read||!live.review||live.management||live.draft_direct)fail(403,'invalid_scope')
   if((p.profile??'content')!==profile||(live.profile??'content')!==profile)fail(403,'invalid_scope')
   c.profile=profile
   if(profile==='public_v4'){
     c.v4=pairingV4(p,live,mcp,state.sites)
   }else{
     if(Array.isArray(live.allowed_tools)&&live.allowed_tools.length>512)fail(403,'invalid_scope')
     c.allowed=Array.isArray(live.allowed_tools)?[...new Set(live.allowed_tools.filter(k=>typeof k==='string'&&/^[a-z_]{1,48}$/.test(k)))]:[]
   }
   c.version=String(live.fixvibe||'').slice(0,30)
   if(old){unlink(state,old.link);state.sites[i]=c}
   else state.sites.push(c)
   await save()
 }catch(err){
   // A storage error can be ambiguous. Reconcile before revoking a just-saved key.
   const check=await account(env,sub)
   if(!check.state.sites.some(v=>v.link===c.link)){await revoke(c);throw err}
 }
 const revoked=old?await revoke(old):true
 return json({...dashboard(),revoked,paired:q.site,verification:{site:q.site,verified:true,verified_at:new Date().toISOString(),latency_ms:Date.now()-start}})
}
