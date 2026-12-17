import {OAuthProvider} from '@cloudflare/workers-oauth-provider'
import api from './api.js'
const headers={'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self' https://chatgpt.com; base-uri 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}
function page(body,extra={},status=200){
return new Response('<!doctype html><html dir="rtl" lang="fa"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIXVIBE</title><style>body{background:#edf3fa;color:#123052;font:16px/2 Tahoma,Arial;padding:4vw}main{max-width:530px;background:white;margin:4vh auto;padding:32px;border-radius:22px;border-top:8px solid #164fce}b{color:#164fce;font:900 24px Arial}h1{font-size:23px}input,button{box-sizing:border-box;font:inherit;border:1px solid #bccee1;border-radius:9px;padding:10px}input{width:100%;margin-bottom:20px}button{background:#164fce;color:white;cursor:pointer}a{color:#164fce}</style><main><b>FIXVIBE</b>'+body+'</main></html>',{headers:{...headers,...extra},status})
}
function target(code){
 const [,part,id,secret]=/^FX2\.([a-zA-Z0-9_-]{1,2048})\.([a-f0-9]{32})\.([a-f0-9]{48})$/.exec(code)||[]
 if(!id)throw Error()
 const url=new URL(atob(part.replace(/-/g,'+').replace(/_/g,'/')))
 if(url.protocol!=='https:'||url.port||url.username||url.password||url.hash||!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(url.hostname))throw Error()
 if(url.search){
 if(!/^(\?rest_route=)\/fixvibe\/v1\/pair$/.test(decodeURIComponent(url.search)))throw Error()
 }else if(!url.pathname.endsWith('/fixvibe/v1/pair'))throw Error()
 return {url:url.href,id,secret}
}
const cookieName='__Host-fxpair'
const cookie=(r,n)=>(r.headers.get('Cookie')||'').split(/;\s*/).find(x=>x.startsWith(n+'='))?.slice(n.length+1)
const bytes=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0))
const encode=a=>btoa(String.fromCharCode(...new Uint8Array(a)))
async function box(env,ticket,encrypted){
 const key=await crypto.subtle.importKey('raw',bytes(env.PAIRING_SECRET),'AES-GCM',false,['encrypt','decrypt'])
 const enc=new TextEncoder()
 const iv=encrypted?bytes(encrypted.split('.')[0]):crypto.getRandomValues(new Uint8Array(12))
 const opts={name:'AES-GCM',iv,additionalData:enc.encode(env.PUBLIC_ORIGIN)}
 if(!encrypted)return encode(iv)+'.'+encode(await crypto.subtle.encrypt(opts,key,enc.encode(JSON.stringify({ticket,until:Date.now()+600000}))))
 const v=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(opts,key,bytes(encrypted.split('.')[1]))))
 if(v.until<=Date.now())throw Error()
 return v.ticket
}
async function start(req,env){
 try{
 if(req.method!=='POST'||!env.CHATGPT_LISTING||Number(req.headers.get('Content-Length'))>5000)throw Error()
 const dest=new URL(env.CHATGPT_LISTING)
 if(dest.origin!=='https://chatgpt.com'||dest.username||dest.password||dest.pathname==='/')throw Error()
 const ticket=(await req.formData()).get('ticket')
 const {url}=target(ticket)
 if(new URL(url).origin!==req.headers.get('Origin'))throw Error()
 const value=await box(env,ticket)
 return new Response(null,{status:303,headers:{Location:dest.href,'Set-Cookie':cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
 }catch{return page('<h1>اتصال آغاز نشد</h1>از پیشخوان وردپرس دوباره تلاش کنید. اگر مشکل ادامه داشت، وضعیت درگاه را از پشتیبانی بپرسید.',{},400)}
}

const auth={async fetch(req,env){
 const u=new URL(req.url)
 if(u.pathname==='/start')return start(req,env)
 if(u.pathname==='/privacy')return page('<h1>داده‌های اتصال</h1>درگاه برای اجرای درخواست شما، آدرس سایت و مجوز رمزگذاری‌شده را در زیرساخت Cloudflare نگهداری می‌کند. اطلاعات درخواستی وردپرس به ChatGPT برمی‌گردد. از ارسال اطلاعات محرمانه خودداری کنید. کلید را در پیشخوان وردپرس لغو و اتصال را در ChatGPT حذف کنید. اعتبار مجوز حداکثر ۹۰ روز است.')
 if(u.pathname!=='/authorize')return page('<h1>مدیریت وردپرس از ChatGPT</h1>اتصال را از افزونهٔ FIXVIBE در ChatGPT شروع کنید. <a href="/privacy">حریم خصوصی</a>')
 try{
 const a=await env.OAUTH_PROVIDER.parseAuthRequest(req)
 if(!/^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[a-zA-Z0-9_-]+)$/.test(a.redirectUri)||a.codeChallengeMethod!=='S256'||!a.codeChallenge||!a.state||!a.scope.includes('wordpress'))throw Error()
 const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(b=>b.toString(16).padStart(2,'0')).join('')
 const encrypted=cookie(req,cookieName)
 if(!encrypted)throw Error()
 const {url,id,secret}=target(await box(env,null,encrypted))
 if(req.method==='GET'){
 const nonce=crypto.randomUUID()
 return page('<h1>اتصال سایت به ChatGPT</h1><p>سایت مورد اتصال</p><p dir=ltr><strong>'+new URL(url).hostname+'</strong></p><form method="post"><input type="hidden" name="nonce" value="'+nonce+'"><p>با اتصال، ChatGPT می‌تواند اطلاعات سایت و محتوای خصوصی را بخواند و درخواست تغییر نوشته یا برگه ثبت کند. تغییرات نیاز به تأیید مدیر وردپرس دارند.</p><button>اجازه و اتصال</button> <a href="/">انصراف</a></form><a target="_blank" rel="noopener" href="/privacy">حریم خصوصی</a>',{'Set-Cookie':'__Host-fx='+await digest(nonce+req.url+encrypted)+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600'})
 }
 if(req.method!=='POST'||req.headers.get('Origin')!==u.origin)throw Error()
 const data=await req.formData()
 if(!req.headers.get('Cookie')?.split(/;\s*/).includes('__Host-fx='+await digest(data.get('nonce')+req.url+encrypted)))throw Error()

 const r=await fetch(url,{method:'POST',headers:{'X-Fx-Id':id,'X-Fx-Code':secret},redirect:'manual',signal:AbortSignal.timeout(15000)})
 if(!r.ok)throw Error()
 const {key}=await r.json()
 if(!/^fxv_[0-9a-f]{16}_[0-9a-f]{64}$/.test(key))throw Error()
 const result=await env.OAUTH_PROVIDER.completeAuthorization({request:a,userId:await digest(url+id),metadata:{},scope:a.scope.filter(x=>['wordpress','offline_access'].includes(x)),props:{url:url.replace(/pair$/,'mcp'),key}})
 const h=new Headers({'Location':result.redirectTo,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'})
 for(const n of [cookieName,'__Host-fx'])h.append('Set-Cookie',n+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0')
 return new Response(null,{status:303,headers:h})
 }catch{return page('<h1>اتصال انجام نشد</h1>در همین مرورگر از پیشخوان وردپرس گزینهٔ اتصال به ChatGPT را بزنید و تا ده دقیقه تأیید کنید. اگر کلیدی در وردپرس ایجاد شده، آن را لغو کنید.',{},400)}
}}
export default {fetch(req,env,ctx){
 const origin=env.PUBLIC_ORIGIN
 if(new URL(req.url).origin!==origin||!origin.startsWith('https://'))return new Response(null,{status:403})
 return new OAuthProvider({apiRoute:'/mcp',apiHandler:api,defaultHandler:auth,authorizeEndpoint:'/authorize',tokenEndpoint:'/token',clientRegistrationEndpoint:'/register',scopesSupported:['wordpress','offline_access'],requiredScopes:['wordpress'],accessTokenTTL:1800,refreshTokenTTL:7776000,clientRegistrationTTL:7776000,resourceMetadata:{resource:origin+'/mcp',authorization_servers:[origin]}}).fetch(req,env,ctx)
}}




