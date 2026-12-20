// Sites handles all user sign-in. These grants authorize only the external MCP client.
// Client registration is stateless and limited to ChatGPT's issuer-aware callback.
import {hash,id} from './core.js'
import {origin,audience,callback,esc,seal,open,fields,body,json,fail,account,now,throttle,profiles} from './central-store.js'

const scopes=['wordpress','offline_access']
const form='application/x-www-form-urlencoded'
const grants=['authorization_code','refresh_token']
export const challenge='Bearer resource_metadata="'+origin+'/.well-known/oauth-protected-resource/api/mcp", scope="wordpress"'
export const metadata={
 issuer:origin,authorization_response_iss_parameter_supported:true,
 authorization_endpoint:origin+'/oauth/authorize', token_endpoint:origin+'/oauth/token',
 registration_endpoint:origin+'/oauth/register',revocation_endpoint:origin+'/oauth/revoke',
 grant_types_supported:grants,token_endpoint_auth_methods_supported:['none'],
 revocation_endpoint_auth_methods_supported:['none'],response_types_supported:['code'],
 code_challenge_methods_supported:['S256'],scopes_supported:scopes,
 service_documentation:origin+'/support',op_policy_uri:origin+'/privacy',op_tos_uri:origin+'/terms'
}
export const resource={resource:audience,authorization_servers:[origin],scopes_supported:scopes,bearer_methods_supported:['header'],resource_documentation:origin+'/support'}
function subset(values,allowed){return Array.isArray(values)&&values.length>0&&values.every(x=>allowed.includes(x))}
export async function register(req,env){
 const v=await body(req,'application/json',10000)
 if(!Array.isArray(v.redirect_uris)||v.redirect_uris.length!==1||v.redirect_uris[0]!==callback)fail(400,'invalid_redirect_uri')
 if(v.token_endpoint_auth_method&&v.token_endpoint_auth_method!=='none'||!subset(v.grant_types||grants,grants)||!subset(v.response_types||['code'],['code']))fail(400,'invalid_client_metadata')
 const client_id=await seal(env,'client',{redirect:callback},now()+365*86400)
 return json({client_id,client_id_issued_at:now(),token_endpoint_auth_method:'none',redirect_uris:[callback],grant_types:grants,response_types:['code'],scope:scopes.join(' ')},201)
}
function back(state,params){
 const url=new URL(callback)
 url.search=new URLSearchParams({...params,state,iss:origin})
 return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
}
async function client(env,str){
 const c=await open(env,'client',str)
 if(!c||c.redirect!==callback)fail(400,'invalid_client')
 return c.jti
}
export async function authorize(req,env,owner,render){
 if(req.method==='GET'){
  const url=new URL(req.url)
  if(url.search.length>5000)fail()
  const a=fields(url.searchParams),cid=await client(env,a.client_id)
  if(a.redirect_uri!==callback||!a.state||a.state.length>1800)fail()
  if(a.response_type!=='code'||a.resource!==audience||a.code_challenge_method!=='S256'||!/^[\w-]{43}$/.test(a.code_challenge||''))return back(a.state,{error:'invalid_request'})
  const selected=(a.scope||'wordpress').split(' ')
  if(!subset(selected,scopes)||!selected.includes('wordpress'))return back(a.state,{error:'invalid_scope'})
  if(!owner)return render('ورود به حساب', '<p>برای تأیید دسترسی، با همان حسابی وارد شوید که سایت وردپرسی را به آن متصل کرده‌اید.</p><a class="action" target="_top" href="/signin-with-chatgpt?return_to='+encodeURIComponent(url.pathname+url.search)+'">ورود با ChatGPT</a>')
  const {state}=await account(env,owner)
  if(!state.sites.length)return render('ابتدا وردپرس را متصل کنید','<p>در پیشخوان وردپرس، در بخش FIXVIBE دکمهٔ «اتصال به ChatGPT» را بزنید. اتصال را با همین حساب تأیید کنید و سپس به این صفحه برگردید.</p><a class="action" href="">بررسی دوباره</a>')
  const links=state.sites.map(c=>c.link)
  const claim=await seal(env,'consent',{sub:owner,cid,state:a.state,pkce:a.code_challenge,scope:selected.join(' '),links,epoch:state.consentVersion||'first'},now()+300)
  const rows=state.sites.map((c,i)=>'<div class="scope"><label><input type="checkbox" name="site_'+i+'" value="1"'+(links.length===1?' checked':'')+'> <bdi dir="ltr">'+esc(id(c))+'</bdi></label><small>'+esc(profiles[c.profile||'content'])+' · اعتبار کلید تا '+esc(c.expires.slice(0,10))+'</small>'+
    (c.profile==='read'?'':'<label><input type="checkbox" name="read_'+i+'" value="1"> محدود به خواندن مطالب عمومی</label>')+'</div>').join('')
  return render('اجازهٔ دسترسی به ChatGPT','<p>فقط سایت‌های موردنظر را انتخاب کنید. مجوز حداکثر ۳۰ روز اعتبار دارد. هر تغییر به تأیید مدیر در وردپرس نیاز دارد.</p><form id="consent" method="post" action="/oauth/authorize"><input type="hidden" name="flow" value="'+esc(claim)+'">'+rows+
    '<p class="fine">دامنه‌های جدید خودکار اضافه نمی‌شوند. مجوز هر دامنه را می‌توانید جداگانه در پنل لغو کنید. <a href="/privacy" target="_blank" rel="noopener">حریم خصوصی</a></p><p id="choice-error" role="alert" hidden>حداقل یک سایت را انتخاب کنید.</p><button name="choice" value="allow">تأیید دسترسی</button> <button class="minor" name="choice" value="deny">لغو</button></form>')
 }
 if(!owner)fail(403,'login_required')
 if(req.headers.get('Origin')!==origin)fail(403,'invalid_origin')
 const q=await body(req,form,12000)
 const v=await open(env,'consent',q.flow)
 if(!v||v.sub!==owner)fail(403,'consent_expired')
 throttle('consent/'+owner,12)
 const {state,save}=await account(env,owner)
 if(v.epoch!==(state.consentVersion||'first'))return back(v.state,{error:'invalid_request'})
 // A decision closes all older consent prompts, including refused or expired grants.
 state.consentVersion=crypto.randomUUID()
 if(q.choice!=='allow'){await save();return back(v.state,{error:'access_denied'})}
 // The indexes refer to the encrypted form snapshot, never to the current account order.
 const permitted=new Set(['flow','choice',...v.links.flatMap((_,i)=>['site_'+i,'read_'+i])])
 if(Object.keys(q).some(k=>!permitted.has(k)||(!['flow','choice'].includes(k)&&q[k]!=='1')))fail()
 const links=v.links.filter((_,i)=>q['site_'+i]==='1')
 const readOnly=v.links.filter((_,i)=>q['site_'+i]==='1'&&q['read_'+i]==='1')
 if(!links.length)fail(400,'select_site')
 if(!links.every(l=>state.sites.some(c=>c.link===l))||state.grants.some(g=>g.id===v.jti))return back(v.state,{error:'invalid_request'})
 if(state.grants.length>=16)return back(v.state,{error:'access_denied',error_description:'Revoke old connections in FIXVIBE Connect first.'})
 const code=await seal(env,'code',{sub:owner,gid:v.jti},now()+90)
 state.grants.push({id:v.jti,links,readOnly,scope:v.scope,cid:v.cid,pkce:v.pkce,code:await hash(code),until:now()+90})
 await save()
 return back(v.state,{code})
}
async function verifier(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9._~-]{43,128}$/.test(value))fail(400,'invalid_grant')
 const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
 return btoa(String.fromCharCode(...new Uint8Array(d))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export async function token(req,env){
 const q=await body(req,form,16000)
 const clientId=await client(env,q.client_id)
 if(!grants.includes(q.grant_type))fail(400,'unsupported_grant_type')
 const redeem=q.grant_type==='authorization_code'
 if((redeem||q.resource!==undefined)&&q.resource!==audience)fail(400,'invalid_target')
 const raw=redeem?q.code:q.refresh_token
 const v=await open(env,redeem?'code':'refresh',raw)
 if(!v)fail(400,'invalid_grant')
 const {state,save}=await account(env,v.sub)
 const grant=state.grants.find(g=>g.id===v.gid&&g.cid===clientId)
 if(!grant||!grant.links.some(l=>state.sites.some(c=>c.link===l)))fail(400,'invalid_grant')
 if(q.scope&&q.scope!==grant.scope)fail(400,'invalid_scope')
 if(redeem){
   if(q.redirect_uri!==callback||grant.code!==await hash(raw)||grant.pkce!==await verifier(q.code_verifier))fail(400,'invalid_grant')
   delete grant.pkce
   delete grant.code
   grant.until=now()+30*86400
 }else if(grant.refresh!==await hash(raw)){
   state.grants=state.grants.filter(g=>g.id!==grant.id)
   await save()
   fail(400,'invalid_grant')
 }
 const claims={sub:v.sub,gid:v.gid,cid:clientId,scope:grant.scope}
 const seconds=Math.min(900,grant.until-now())
 const access_token=await seal(env,'access',claims,now()+seconds)
 const refresh_token=await seal(env,'refresh',claims,grant.until)
 grant.refresh=await hash(refresh_token)
 await save()
 return json({access_token,refresh_token,token_type:'Bearer',scope:grant.scope,expires_in:seconds,resource:audience})
}
export async function revoke(req,env){
 const q=await body(req,form,16000)
 const cid=await client(env,q.client_id)
 const v=await open(env,'refresh',q.token)||await open(env,'access',q.token)
 if(v&&v.cid===cid){
   const {state,save}=await account(env,v.sub)
   if(state.grants.some(g=>g.id===v.gid&&g.cid===cid)){
     state.grants=state.grants.filter(g=>g.id!==v.gid)
     await save()
   }
 }
 return json({})
}
export async function authorized(req,env){
 const bearer=/^Bearer ([\w.-]+)$/i.exec(req.headers.get('Authorization')||'')
 const v=bearer&&await open(env,'access',bearer[1])
 if(!v)return null
 const {state}=await account(env,v.sub)
 const grant=state.grants.find(g=>g.id===v.gid&&g.cid===v.cid&&g.refresh&&g.scope===v.scope)
 if(!grant||!grant.scope.split(' ').includes('wordpress'))return null
 const sites=state.sites.filter(c=>grant.links.includes(c.link)).map(c=>({...c,
   ...(grant.readOnly?.includes(c.link)?{profile:'read',allowed:[]}:{}),
   grant_expires:new Date(Math.min(grant.until*1000,Date.parse(c.expires))).toISOString()}))
 return sites.length?{sub:v.sub,sites}:null
}
