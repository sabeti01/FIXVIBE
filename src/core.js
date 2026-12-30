// Sites authenticates requests and supplies the identity header. Never expose a raw origin.
const enc=new TextEncoder()
export const json=data=>Response.json(data,{headers:{'Cache-Control':'private,no-store'}})
export const msg=(data,isError=false)=>({content:[{type:'text',text:JSON.stringify(data)}],isError})
export const unpack=r=>{try{return JSON.parse(r.content[0].text)}catch{return {error:'invalid_response'}}}
export const un=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
function b64(bytes){
 let str=''
 for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192))
 return btoa(str)
}
export async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))),x=>x.toString(16).padStart(2,'0')).join('')}
export async function vault(env,user,data,decrypt=false){
 const key=await crypto.subtle.importKey('raw',un(env.FXV_SECRET),'AES-GCM',false,['encrypt','decrypt'])
 const opt={name:'AES-GCM',additionalData:enc.encode(user),iv:decrypt?un(data.iv):crypto.getRandomValues(new Uint8Array(12))}
 if(decrypt)return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(opt,key,un(data.box))))
 const box=await crypto.subtle.encrypt(opt,key,enc.encode(JSON.stringify(data)))
 return {iv:b64(opt.iv),box:b64(new Uint8Array(box))}
}
export class Problem extends Error{
 constructor(code,message,extra={}){super(message);this.data={code,error:message,...extra}}
}
export function problem(e){
 if(e instanceof Problem)return e.data
 const str=String(e)
 if(/timeout|abort/i.test(str))return {code:'timeout',error:'پاسخ به‌موقع نرسید. پیش از تکرار، وضعیت درخواست را بررسی کنید.'}
 if(/dns|resolve|ENOTFOUND/i.test(str))return {code:'dns',error:'نام میزبان حل نشد. DNS را بررسی کنید.'}
 if(/tls|certificate|ssl/i.test(str))return {code:'tls',error:'اعتبار گواهی و دامنهٔ اتصال را بررسی کنید.'}
 return {code:'unavailable',error:'پاسخ معتبر نرسید. دسترسی، اتصال شبکه و تنظیمات سرویس را بررسی کنید.'}
}
export function endpoint(url){
 const d=new URL(url)
 const path=decodeURIComponent(d.pathname)
 if(d.protocol!=='https:'||d.username||d.password||d.hash||d.port||!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(d.hostname)||!/^\/[a-zA-Z0-9_./~-]*$/.test(path))throw new Problem('endpoint','Invalid HTTPS site')
 if(d.search?(d.searchParams.size!==1||d.searchParams.get('rest_route')!=='/fixvibe/v1/mcp'||!(path.endsWith('/')||path.endsWith('/index.php'))):!path.endsWith('/fixvibe/v1/mcp'))throw new Problem('endpoint','Invalid FIXVIBE URL')
 return d
}
export function id(c){
 const d=endpoint(c.url)
 return d.hostname+(d.search?d.pathname.replace(/index[.]php$/,''):d.pathname.replace(/\/wp-json\/fixvibe\/v1\/mcp$/,'/')).replace(/\/$/,'')
}
export async function remote(url,body,headers={},timeout=25000){
 const r=await fetch(url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(timeout),headers:{Accept:'application/json','Content-Type':'application/json','Cache-Control':'no-store',...headers},body:JSON.stringify(body)})
 // An interactive challenge is not a transient service failure. Do not retry
 // it, expose its HTML, or tell the owner to rotate their WordPress key.
 if(r.headers.get('cf-mitigated')==='challenge')throw new Problem('site_challenge','Cloudflare درخواست سایت را متوقف کرد. رویدادهای امنیتی میزبان را بررسی کنید.',{status:403})
 if(!r.ok){
 if(r.status===525||r.status===526)throw new Problem('http_'+r.status,r.status===526?'گواهی HTTPS سرور مبدأ را با دامنه و زنجیرهٔ معتبر تطبیق دهید.':'برقراری TLS با سرور مبدأ ناموفق بود. تنظیمات HTTPS میزبان را بررسی کنید.',{status:r.status})
 if([400,409].includes(r.status)&&url.endsWith('/v1/host')&&Number(r.headers.get('Content-Length')||Infinity)<2048){
   const code=(await r.json().catch(()=>({})))?.error
   if(['version_conflict','request_id_reused','invalid_params','invalid_snapshot','invalid_version','invalid_identifier','invalid_site'].includes(code))throw new Problem(code,'ورودی، نسخه و شناسهٔ عملیات را با وضعیت فعلی هاست تطبیق دهید.',{status:r.status})
 }
 const reasons={401:'مجوز رد شد. اعتبار کلید را بررسی کنید.',403:'مجوز، انقضای اتصال و محدودیت میزبان را بررسی کنید.',404:'مسیر افزونه پیدا نشد.',429:'محدودیت درخواست. بعداً امتحان کنید.',502:'خطای درگاه میزبان.',503:'سرویس موقتاً در دسترس نیست.',504:'پایان مهلت پاسخ میزبان.'}
 throw new Problem('http_'+r.status,reasons[r.status]||'پاسخ غیرمنتظرهٔ میزبان.',{status:r.status})
 }
 if(+r.headers.get('Age')>0||/^hit$/i.test(r.headers.get('cf-cache-status')||''))throw new Problem('cached','پاسخ کش شده است. مسیر MCP را از کش خارج کنید.')
 const reader=r.body?.getReader()
 if(!reader)throw new Problem('empty','پاسخ خالی بود.')
 let buf='',size=0;const decoder=new TextDecoder()
 for(;;){
   const {done,value}=await reader.read()
   if(done)break
   if((size+=value.length)>6291456){await reader.cancel();throw new Problem('oversized','Use a narrower query or read_slice')}
   buf+=decoder.decode(value,{stream:true})
 }
 try{return JSON.parse(buf+decoder.decode())}catch{throw new Problem('not_json','به‌جای JSON پاسخ دیگری رسید. تنظیمات REST و فایروال میزبان را بررسی کنید.')}
}
// One bounded retry only for a transient response to a read-only preflight.
// Never replay an intent or retry a refusal. Avoid stampedes after an outage.
export async function probeStatus(c){
 const start=Date.now()
 try{return await wp(c,'connector_status')}
 catch(e){
   if(Date.now()-start>3000||![502,503,504].includes(e.data?.status))throw e
   await new Promise(resolve=>setTimeout(resolve,150+Math.floor(Math.random()*150)))
   return wp(c,'connector_status')
 }
}
export async function wp(c,name,args={},request_id,v4,observe){
 if(c.expires&&Date.parse(c.expires)<=Date.now())throw new Problem('expired','مجوز منقضی شده است. از وردپرس دوباره وصل شوید.')
 // Only receipt-aware plugins register /intent. A downgrade must fail closed even after pairing.
 const url=request_id?c.url.replace(/mcp$/,'intent'):c.url
 const data=await remote(url,{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args,site_id:id(c),request_id,v4,observe}},{Authorization:'Bearer '+c.key})
 if(data.error?.code===-32602)return msg({code:'unsupported',error:'نسخه، سطح دسترسی کلید و پارامترهای ابزار را بررسی کنید.'},true)
 const result=data.result
 if(typeof result?.content?.[0]?.text!=='string')throw new Problem('protocol','Invalid WordPress response')
 return {content:[{type:'text',text:result.content[0].text}],isError:!!result.isError}
}
// Retain only sealed bytes for hot private registries. R2 remains authoritative
// on every request, including revocations and deletes. Never cache a grant,
// a decrypted site object or a failed lookup.
const sealedRegistries=new WeakMap()
async function privateRecord(bucket,k){
 let cache=sealedRegistries.get(bucket)
 if(!cache){cache=new Map();sealedRegistries.set(bucket,cache)}
 const hit=cache.get(k)
 const item=await bucket.get(k,hit?{onlyIf:{etagDoesNotMatch:hit.etag}}:undefined)
 if(!item){cache.delete(k);return {}}
 if(hit&&item.etag===hit.etag&&item.version&&item.version===hit.version&&!item.body)
   return {item,box:hit.box}
 // Re-upload of identical bytes can have a new object version.
 if(!item.body&&typeof item.json!=='function'){
   cache.delete(k)
   const fresh=await bucket.get(k)
   return fresh?{item:fresh,box:await fresh.json()}:{}
 }
 const box=await item.json()
 if(item.etag&&item.version&&typeof box?.box==='string'&&box.box.length<=65536){
   cache.delete(k)
   if(cache.size>=64)cache.delete(cache.keys().next().value)
   cache.set(k,{etag:item.etag,version:item.version,box})
 }
 return {item,box}
}
export async function registry(env,user){
 const k='wordpress/'+encodeURIComponent(user)
 const {item,box}=await privateRecord(env.BUCKET,k)
 const old=item?await vault(env,user,box,true):null
 const sites=old?.sites || (old?[old]:[])
 const get=site=>sites.find(c=>id(c)===site)
 const status=()=>({connected:!!sites.length,host:sites.length===1?new URL(sites[0].url).hostname:undefined,sites:sites.map(c=>({site:id(c),mode:c.mode||'legacy',expires:c.expires||null,version:c.version||null}))})
 const save=async()=>{
   const saved=await env.BUCKET.put(k,JSON.stringify(await vault(env,user,{sites})),{onlyIf:item?{etagMatches:item.etag}:{etagDoesNotMatch:'*'}})
   if(!saved)throw new Problem('conflict','فهرست تغییر کرده است. وضعیت را دوباره بررسی کنید.')
   return status()
 }
 // Bind explicit replacement to this user, the exact invitation and the
 // encrypted registry snapshot. Never send the saved key to the browser.
 const replace=async (q,url)=>{
   const current=get(id({url}))
   if(!current&&q.replace!==undefined)throw new Problem('conflict','اتصال قبلی حذف شده است. از وردپرس دوباره شروع کنید.')
   if(!current)return null
   const scope='private-replacement/'+k
   const digest=await hash(JSON.stringify([item.etag,url,q.action,q.ticket??null,q.key??null]))
   if(q.replace!==undefined){
     const proof=await vault(env,scope,q.replace,true).catch(()=>null)
     if(proof?.digest!==digest||!(proof.until>Date.now()))throw new Problem('conflict','مهلت تأیید تمام شد یا اتصال تغییر کرد. از وردپرس دوباره شروع کنید.')
     return null
   }
   const replacement=await vault(env,scope,{digest,until:Date.now()+300000})
   const base={...status(),replacement,existing:id(current)}
   if(current.url!==url)return {...base,notice:'مسیر وردپرس تغییر کرده است. کلید قبلی حفظ شد.'}
   try{
     const result=await wp(current,'site_info'),info=unpack(result)
     if(!result.isError&&info.url&&new URL(info.url).origin===new URL(url).origin&&info.mode===current.mode)
       return {...base,reused:true,notice:'اتصال موجود با وردپرس بررسی شد. کلید و مجوز قبلی حفظ شد.'}
   }catch(e){return {...base,code:problem(e).code,notice:'اتصال قبلی تأیید نشد. کلید هنوز جایگزین نشده است.'}}
   return {...base,notice:'دسترسی قبلی قابل تأیید نیست. کلید قبلی حفظ شد.'}
 }
 return {get,sites,status,save,replace}
}
export async function setup(reg,q){
 if(q.action==='disconnect'){
   const i=reg.sites.findIndex(c=>id(c)===q.site)
   if(i<0)throw new Problem('unknown','سایت پیدا نشد.')
   reg.sites.splice(i,1)
   return reg.save()
 }
 if(!['pair','connect'].includes(q.action))return reg.status()
 let c
 if(q.action==='pair'){
   if(typeof q.ticket!=='string'||q.ticket.length>2140)throw new Problem('bad_ticket','مجوز نامعتبر است.')
   const parts=/^FX2\.([a-zA-Z0-9_-]{1,2048})\.([a-f0-9]{32})\.([a-f0-9]{48})$/.exec(q.ticket)
   if(!parts)throw new Problem('bad_ticket','مجوز نامعتبر است.')
   const url=atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))
   const d=endpoint(url.replace(/pair$/,'mcp'))
   if(!url.endsWith('/fixvibe/v1/pair')||d.href!==url.replace(/pair$/,'mcp')||q.origin!==d.origin)throw new Problem('origin','دامنه تطبیق ندارد.')
   const retained=await reg.replace(q,d.href)
   if(retained)return retained
   try{
    const pair=await remote(url,{}, {'X-Fx-Id':parts[2],'X-Fx-Code':parts[3]},20000)
    c={url:d.href,key:pair.key,expires:new Date(Date.now()+90*86400000).toISOString()}
   }catch(e){
    if(e.data?.status===403){
     const existing=reg.get(id({url:d.href}))
     if(existing&&existing.url===d.href){
       const live=await wp(existing,'site_info')
       const info=unpack(live)
       if(!live.isError&&info.url&&new URL(info.url).origin===d.origin&&info.mode===existing.mode)return {...reg.status(),notice:'اتصال موجود با وردپرس بررسی شد. مجوز جدید صادر نشد.',reused:true}
     }
    }
    throw e
   }
 }else c={url:endpoint(q.url).href,key:q.key}
 if(typeof c.key!=='string'||!/^fxv_[0-9a-f]{16}_[0-9a-f]{64}$/.test(c.key))throw new Problem('invalid','کلید معتبر نیست.')
 if(q.action==='connect'){
   const retained=await reg.replace(q,c.url)
   if(retained)return retained
 }
 const r=await wp(c,'site_info'),info=unpack(r)
 if(r.isError||!['review','read'].includes(info.mode)||new URL(info.url).origin!==new URL(c.url).origin)throw new Problem('identity','دامنه یا سطح دسترسی سایت تطبیق ندارد.')
 c.mode=info.mode;c.version=info.fixvibe||'legacy'
 const i=reg.sites.findIndex(v=>id(v)===id(c))
 if(i<0)reg.sites.push(c);else reg.sites[i]=c
 return reg.save()
}
