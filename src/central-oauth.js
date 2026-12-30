// Sites handles all user sign-in. These grants authorize only the external MCP client.
// An opt-in local MCP client uses a loopback callback. A DCR display name
// does not prove which program opened the local listener.
import {hash,id} from './core.js'
import {origin,audience,callback,esc,seal,open,fields,body,json,fail,account,now,throttle,profiles,validMode,dependentScopes} from './central-store.js'
import {scopedV4,writesEnabled} from './central-grant.js'
import {reviewCeiling,publicReview} from './central-store.js'
import {registry,compatible} from './v4-catalog.js'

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
function localCallback(value){
 const match=typeof value==='string'&&/^http:\/\/(?:127\.0\.0\.1|\[::1\]):([1-9][0-9]{0,4})\/callback$/.exec(value)
 return !!match&&Number(match[1])<=65535&&Number(match[1])!==80
}
function supports(env,redirect){
 return redirect===callback||env.FXV_CODEX_LOOPBACK==='1'&&localCallback(redirect)
}
export async function register(req,env){
 const v=await body(req,'application/json',10000)
 if(!Array.isArray(v.redirect_uris)||v.redirect_uris.length!==1||!supports(env,v.redirect_uris[0]))fail(400,'invalid_redirect_uri')
 const redirect=v.redirect_uris[0]
 if(v.token_endpoint_auth_method&&v.token_endpoint_auth_method!=='none'||!subset(v.grant_types||grants,grants)||!subset(v.response_types||['code'],['code']))fail(400,'invalid_client_metadata')
 const client_id=await seal(env,'client',{redirect},now()+365*86400)
 return json({client_id,client_id_issued_at:now(),token_endpoint_auth_method:'none',redirect_uris:[redirect],grant_types:grants,response_types:['code'],scope:scopes.join(' ')},201)
}
function back(state,params,redirect){
 const url=new URL(redirect)
 url.search=new URLSearchParams({...params,state,iss:origin})
 return new Response(null,{status:303,headers:{Location:url.href,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}})
}
async function client(env,str,revoking=false){
 const c=await open(env,'client',str)
 if(!c||!(supports(env,c.redirect)||revoking&&localCallback(c.redirect)))fail(400,'invalid_client')
 return c
}
function choices(c,blocked){
 if(!compatible(c.v4))return []
 return Object.entries(c.v4.tools).filter(([k,v])=>validMode(k,v)&&(!blocked||v==='read'&&!k.startsWith('php_draft_'))).sort(([a],[b])=>a.localeCompare(b))
}
const englishProfiles={read:'Public read',content:'Public content',editor:'Content and media',seo:'SEO and content',design:'Design and media',shop:'Store',operations:'WordPress operations',full:'All permitted v3 tools',public_v4:'Selected WordPress permissions'}
const englishTools={
 php_draft_request:'Ask the administrator for continuing access to named PHP files',
 php_draft_slice:'Read approved theme PHP source in sections',
 php_draft_patch:'Edit approved PHP drafts until revoked, without execution or publication',
 php_project_request:'Request named files for text edits, creation, renaming and deletion in a draft',
 php_project_batch:'Write a batch to the approved text draft. Separate WordPress publication review required',
 post_summary:'Read a public post or page summary',recent_activity:'View receipts for this connection',list_backups:'List available restore points',
 rest_routes:'List public WordPress routes',discover_abilities:'List public abilities',get_ability_info:'Read a public ability description',
 get_page_html:'Read public HTML without scripts or attributes',site_info:'Check website address and version',capabilities:'Check tool permissions',
 diagnose:'Check WordPress health and compatibility',read_content:'Read public posts and pages',audit_page:'Review headings, links and images',
 content_types:'List public content types',site_inventory:'List WordPress components',plugin_inventory:'Inspect plugin versions and dependencies',
 theme_status:'List installed themes and versions',settings_read:'Read display settings',roles_read:'List assignable roles and permissions',
 member_read:'Check a user role by ID',comment_state:'Check moderation status',custom_css_read:'Read managed CSS rules',
 document_slice:'Read part of a public document',seo_read:'Read SEO and language fields',media_summary:'Read public image metadata',
 redirect_list:'List redirects',elementor_read:'Read limited Elementor widget data',elementor_widgets:'List Elementor widgets',
 shop_read:'Read published products and variations',operation_status:'Track requests by ID',package_preflight:'Check plugin or theme change requirements',
 seo_batch:'Review SEO on up to 20 pages',post_editor_state:'Read a draft from this connection or check a public post',draft_revise:'Edit a draft created through this connection',
 draft_publish:'Publish a draft from this connection with separate approval',post_terms_state:'List available post categories and tags',post_terms_patch:'Change existing category and tag assignments',
 theme_logo_state:'Check the current logo and theme',theme_logo_set:'Select a logo from the media library',media_detach:'Remove a featured image without deleting the file',
 custom_css_remove:'Remove a managed CSS rule',upload_media:'Upload a small re-encoded image',translation_link:'Connect existing translations in Polylang',
 comment_moderate:'Approve a comment or send it back for review',draft_create:'Create a private draft',member_role:'Change a non-administrator role assignment',
 role_create:'Create a limited role',role_patch:'Edit permissions on an unassigned role',role_delete:'Delete an unassigned custom role',
 settings_patch:'Edit display and time settings',custom_css_patch:'Style one class or ID in the theme',text_edit:'Replace a unique text passage',
 block_edit:'Edit text in a Gutenberg block',link_edit:'Change an internal link',elementor_edit:'Edit one Elementor widget',
 seo_edit:'Change SEO settings',media_edit:'Edit image metadata',media_attach:'Change a featured image',
 redirect_save:'Manage one internal redirect',post_revise:'Edit a public title and excerpt',operation_rollback:'Restore an approved change',
 shop_edit:'Edit the regular price of a product or variation',plugin_activate:'Activate a plugin',plugin_deactivate:'Deactivate a plugin',
 activate_theme:'Activate a theme',package_update:'Update an approved package',plugin_install:'Install a plugin without activating it',
 install_theme:'Install a theme without activating it',plugin_uninstall:'Delete an inactive plugin',theme_delete:'Delete an inactive theme',
 fleet_status:'Check up to four site connections',fleet_request:'Plan a post-count change across sites',fleet_progress:'Check progress across sites',
 fleet_continue:'Request the next stage with separate review',fleet_cancel:'Cancel future stages'
}
const localized=(fa,en)=>'<span data-en="'+esc(en)+'">'+esc(fa)+'</span>'
function toolList(c,i,blocked){
 const options=choices(c,blocked).map(([name,mode])=>{
   const row=registry[name]
   const label=row.min_risk==='R0'?localized('خواندن','Read only'):row.min_risk==='R3'?localized('تأیید جداگانه و احراز هویت مدیر','Separate administrator approval and verification'):localized('بررسی در وردپرس','Review in WordPress')
   const selected=mode==='read'&&['site_info','capabilities','read_content','operation_status'].includes(name)
   const direct=mode==='direct_low_risk'&&c.v4.direct_until>now()
   return '<div class="scope-tool" data-mode="'+mode+'"><label><input type="checkbox" name="tool_'+i+'_'+esc(name)+'" value="1"'+(selected?' checked':'')+'> '+
     localized(row.example_fa||name,englishTools[name]||name)+' <bdi dir="ltr">'+esc(name)+'</bdi></label><small>'+label+'</small>'+
     (direct?'<label class="direct"><input type="checkbox" name="direct_'+i+'_'+esc(name)+'" value="1"> '+localized('اجرای مستقیم این ابزار تا','Allow direct execution until')+' <bdi dir="ltr">'+new Date(c.v4.direct_until*1000).toISOString().slice(0,16).replace('T',' ')+' UTC</bdi></label>':'')+'</div>'
 }).join('')
 const read=blocked||Object.values(c.v4.tools).every(mode=>mode==='read')
 const note=blocked?'درگاه فعلاً برای این نصب فقط خواندن را فعال کرده است. برای تغییرات در آینده باید دوباره مجوز بدهید.':
   read?'مدیر این سایت فقط ابزارهای خواندنی را مجاز کرده است.':'برای ثبت تغییر، ابزار پیگیری درخواست را هم انتخاب کنید. تغییرات نیازمند بررسی مدیرند. برای اجرای مستقیم عملیات کم‌خطر، گزینهٔ جداگانهٔ همان ابزار را هم انتخاب کنید.'
 const explanation=blocked?'Only reads are currently available. Changes require new authorization when enabled.':read?'The administrator has allowed read-only tools.':'To submit changes, also select Track requests by ID. Changes require administrator review unless you explicitly enable an eligible direct action.'
 return '<div class="tool-choices"><label><input type="checkbox" name="read_'+i+'" value="1"'+(read?' checked disabled':'')+'> '+localized('فقط ابزارهای خواندنی انتخاب‌شده','Restrict to selected read-only tools')+'</label>'+
   '<p class="fine">'+localized(note,explanation)+'</p>'+
   '<input class="tool-search" type="search" aria-label="جست‌وجوی ابزارها" placeholder="نام یا کاربرد ابزار را جست‌وجو کنید" hidden>'+
   '<p class="tool-warning" role="status" hidden></p>'+
   '<button type="button" class="minor" data-select="all" hidden>'+(read?localized('انتخاب همهٔ خواندنی‌ها','Select visible reads'):localized('انتخاب همه با بررسی مدیر','Select visible tools with review'))+'</button> <button type="button" class="minor" data-select="none" hidden>'+localized('پاک کردن انتخاب‌های نمایان','Clear visible selections')+'</button>'+
   '<div class="scope-tools">'+options+'</div></div>'
}
function consentRow(c,i,count,blocked){
 if(c.v4&&!compatible(c.v4))return '<div class="scope"><bdi dir="ltr">'+esc(id(c))+'</bdi><small>'+localized('نسخهٔ ابزارها تغییر کرده است. افزونه را به‌روز کنید و از پیشخوان دوباره وصل شوید.','Tool versions changed. Update the plugin and reconnect from WordPress.')+'</small></div>'
 const tools=c.v4?toolList(c,i,blocked):c.profile==='read'?'':'<label><input type="checkbox" name="read_'+i+'" value="1"> '+localized('محدود به خواندن مطالب عمومی','Limit access to reading public content')+'</label>'
 return '<div class="scope"><label><input type="checkbox" name="site_'+i+'" value="1"'+(count===1?' checked':'')+'> <bdi dir="ltr">'+esc(id(c))+'</bdi></label>'+
   '<small>'+localized(profiles[c.profile||'content']+' · اعتبار کلید تا',englishProfiles[c.profile||'content']+' · Key expires')+' '+esc(c.expires.slice(0,10))+'</small>'+tools+'</div>'
}
function selection(v,state,q,env){
 // Link IDs are unique per pairing. Never infer a new permission from a
 // missing checkbox, a label, a prior OAuth grant or a plugin upgrade.
 const permitted=new Set(['flow','choice'])
 const links=[],readOnly=[],permissions={}
 v.links.forEach((link,i)=>{
   const c=state.sites.find(s=>s.link===link)
   const site='site_'+i,read='read_'+i
   permitted.add(site);permitted.add(read)
   const selected=q[site]==='1',restricted=q[read]==='1'
   if(selected){
     links.push(link)
     if(restricted)readOnly.push(link)
   }
   if(!c?.v4)return
   // Opening the form during a read-only rollout cannot confer write
   // authority if the publisher changes the pilot before submission.
   const blocked=!Array.isArray(v.blocked)||v.blocked.includes(i)||!writesEnabled(env,c.v4.installation_id)
   const modes={}
   for(const [name,mode] of choices(c,blocked)){
     const tool='tool_'+i+'_'+name,direct='direct_'+i+'_'+name
     permitted.add(tool)
     if(mode==='direct_low_risk'&&c.v4.direct_until>now()&&!publicReview(env,c.v4.installation_id)&&
        Array.isArray(v.reviewOnly)&&!v.reviewOnly.includes(i))permitted.add(direct)
     if(!selected||!q[tool]||restricted&&(mode!=='read'||name.startsWith('php_draft_')))continue
     modes[name]=mode==='read'?'read':q[direct]==='1'?'direct_low_risk':'review'
   }
   if(selected){
     if(!Object.keys(modes).length)fail(400,'select_tool')
     if(Object.keys(dependentScopes(modes)).length!==Object.keys(modes).length)fail(400,'missing_dependency')
     permissions[link]=modes
   }
 })
 if(Object.keys(q).some(k=>!permitted.has(k)||(!['flow','choice'].includes(k)&&q[k]!=='1')))fail()
 if(!links.length)fail(400,'select_site')
 return {links,readOnly,permissions}
}
export async function authorize(req,env,owner,render){
 if(req.method==='GET'){
  const url=new URL(req.url)
  if(url.search.length>5000)fail()
  const a=fields(url.searchParams),{jti:cid,redirect}=await client(env,a.client_id)
  if(a.redirect_uri!==redirect||!a.state||a.state.length>1800)fail()
  if(a.response_type!=='code'||a.resource!==audience||a.code_challenge_method!=='S256'||!/^[\w-]{43}$/.test(a.code_challenge||''))return back(a.state,{error:'invalid_request'},redirect)
  const selected=(a.scope||'wordpress').split(' ')
  if(!subset(selected,scopes)||!selected.includes('wordpress'))return back(a.state,{error:'invalid_scope'},redirect)
  if(!owner)return render('ورود به حساب', '<p data-en="Use the same account that you used to connect your WordPress site.">برای تأیید دسترسی، با همان حسابی وارد شوید که سایت وردپرسی را به آن متصل کرده‌اید.</p><a class="action" target="_top" data-en="Sign in with ChatGPT" href="/signin-with-chatgpt?return_to='+encodeURIComponent(url.pathname+url.search)+'">ورود با ChatGPT</a>')
  const {state}=await account(env,owner)
  if(!state.sites.length)return render('ابتدا وردپرس را متصل کنید','<p data-en="In WordPress, open FIXVIBE and connect your site to this account. Then return here.">در پیشخوان وردپرس، از بخش FIXVIBE سایت را به همین حساب متصل کنید و سپس به این صفحه برگردید.</p><a class="action" href="" data-en="Check again">بررسی دوباره</a>')
  const links=state.sites.map(c=>c.link)
  const blocked=state.sites.flatMap((c,i)=>c.v4&&!writesEnabled(env,c.v4.installation_id)?[i]:[])
  const reviewOnly=state.sites.flatMap((c,i)=>c.v4&&publicReview(env,c.v4.installation_id)?[i]:[])
  const claim=await seal(env,'consent',{sub:owner,cid,redirect,state:a.state,pkce:a.code_challenge,scope:selected.join(' '),links,blocked,reviewOnly,epoch:state.consentVersion||'first'},now()+300)
  const rows=state.sites.map((c,i)=>consentRow(reviewCeiling(env,c),i,links.length,blocked.includes(i))).join('')
  const note=state.sites.some(c=>c.v4)?'دسترسی به هر سایت به ابزارهای انتخاب‌شده و مجوز پیشخوان وردپرس محدود است.':'هر تغییر به تأیید مدیر در وردپرس نیاز دارد.'
  const local=redirect!==callback
  const warning=local?'<p role="alert">'+localized('فقط اگر خودتان اتصال برنامهٔ محلی را روی همین دستگاه شروع کرده‌اید تأیید کنید. هویت برنامه به‌صورت مستقل تأیید نشده است.','Only proceed if you started this connection on this device. The local application’s identity has not been independently verified.')+' <bdi dir="ltr">'+esc(redirect)+'</bdi></p>':''
  const explanation='Select only the sites you want to share for up to 30 days. '+(state.sites.some(c=>c.v4)?'Each site is limited to the tools you select and the permissions allowed in WordPress.':'Every change needs administrator approval in WordPress.')
  return render(local?'اجازهٔ دسترسی به برنامهٔ محلی':'اجازهٔ دسترسی به ChatGPT',warning+'<p>'+localized('فقط سایت‌های موردنظر را انتخاب کنید. مجوز حداکثر ۳۰ روز اعتبار دارد. '+note,explanation)+'</p><form id="consent" method="post" action="/oauth/authorize"><input type="hidden" name="flow" value="'+esc(claim)+'">'+rows+
    '<p class="fine"><span data-en="New sites require new authorization. You can revoke each site separately in the dashboard.">دامنه‌های جدید خودکار اضافه نمی‌شوند. مجوز هر دامنه را می‌توانید جداگانه در پنل لغو کنید.</span> <a href="/privacy" target="_blank" rel="noopener" data-en="Privacy">حریم خصوصی</a></p><p id="choice-error" role="alert" hidden>حداقل یک سایت را انتخاب کنید.</p><button name="choice" value="allow" data-en="Authorize access">تأیید دسترسی</button> <button class="minor" name="choice" value="deny" data-en="Cancel">لغو</button></form>',200,local?redirect:undefined)
 }
 if(!owner)fail(403,'login_required')
 if(req.headers.get('Origin')!==origin)fail(403,'invalid_origin')
 const q=await body(req,form,131072)
 const v=await open(env,'consent',q.flow)
 if(!v||v.sub!==owner)fail(403,'consent_expired')
 const redirect=v.redirect??callback
 if(!supports(env,redirect))fail(403,'consent_expired')
 const respond=params=>back(v.state,params,redirect)
 throttle('consent/'+owner,12)
 const {state,save}=await account(env,owner)
 if(v.epoch!==(state.consentVersion||'first'))return respond({error:'invalid_request'})
 // A decision closes all older consent prompts, including refused or expired grants.
 state.consentVersion=crypto.randomUUID()
 if(q.choice!=='allow'){await save();return respond({error:'access_denied'})}
 // The indexes refer to the encrypted form snapshot, never to the current account order.
 const {links,readOnly,permissions}=selection(v,state,q,env)
 if(!links.every(l=>state.sites.some(c=>c.link===l))||state.grants.some(g=>g.id===v.jti))return respond({error:'invalid_request'})
 if(state.grants.length>=16)return respond({error:'access_denied',error_description:'Revoke old connections in FIXVIBE Connect first.'})
 const code=await seal(env,'code',{sub:owner,gid:v.jti},now()+90)
 state.grants.push({id:v.jti,links,readOnly,permissions,scope:v.scope,cid:v.cid,local:redirect!==callback,pkce:v.pkce,code:await hash(code),until:now()+90})
 await save()
 return respond({code})
}
async function verifier(value){
 if(typeof value!=='string'||!/^[A-Za-z0-9._~-]{43,128}$/.test(value))fail(400,'invalid_grant')
 const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
 return btoa(String.fromCharCode(...new Uint8Array(d))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
export async function token(req,env){
 const q=await body(req,form,16000)
 const {jti:clientId,redirect}=await client(env,q.client_id)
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
   if(q.redirect_uri!==redirect||grant.code!==await hash(raw)||grant.pkce!==await verifier(q.code_verifier))fail(400,'invalid_grant')
   delete grant.pkce
   delete grant.code
   grant.until=now()+30*86400
 }else if(grant.refresh!==await hash(raw)){
   await revokeGrant(env,v,clientId)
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
// A simultaneous refresh or unrelated account update must not make a
// revocation look successful while leaving the exact grant active.
async function revokeGrant(env,v,cid){
 for(let attempt=0;attempt<3;attempt++){
   const {state,save}=await account(env,v.sub)
   if(!state.grants.some(g=>g.id===v.gid&&g.cid===cid))return
   state.grants=state.grants.filter(g=>g.id!==v.gid||g.cid!==cid)
   state.consentVersion=crypto.randomUUID()
   try{await save();return}
   catch(err){if(err?.data?.code!=='state_changed'||attempt===2)throw err}
 }
}
export async function revoke(req,env){
 const q=await body(req,form,16000)
 const {jti:cid}=await client(env,q.client_id,true)
 const v=await open(env,'refresh',q.token)||await open(env,'access',q.token)
 if(v&&v.cid===cid)await revokeGrant(env,v,cid)
 return json({})
}
export async function authorized(req,env){
 const bearer=/^Bearer ([\w.-]+)$/i.exec(req.headers.get('Authorization')||'')
 const v=bearer&&await open(env,'access',bearer[1])
 if(!v)return null
 const {state}=await account(env,v.sub)
 const grant=state.grants.find(g=>g.id===v.gid&&g.cid===v.cid&&g.refresh&&g.scope===v.scope)
 if(!grant||grant.local&&env.FXV_CODEX_LOOPBACK!=='1'||!grant.scope.split(' ').includes('wordpress'))return null
 const sites=[]
 for(const c of state.sites){
   if(!grant.links.includes(c.link)||Boolean(c.v4)!==(c.profile==='public_v4'))continue
   const limited=c.v4?reviewCeiling(env,scopedV4(c,grant)):grant.readOnly?.includes(c.link)?{...c,registeredProfile:c.profile||'content',profile:'read',allowed:[]}:c
   if(limited)sites.push({...limited,grant_expires:new Date(Math.min(grant.until*1000,Date.parse(c.expires))).toISOString()})
 }
 return sites.length?{sub:v.sub,sites,grant:grant.id,client:grant.cid,until:grant.until}:null
}
