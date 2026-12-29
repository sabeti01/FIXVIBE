import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
export async function exercise({php,admin,mf,site,gateway,setup,first,ids,zip}){
 const owner=first+'-four'
 const callback='https://chatgpt.com/connector_platform_oauth_redirect'
 const request=(path,opts={})=>mf.dispatchFetch(gateway+path,{redirect:'manual',...opts})
 const identity={'oai-authenticated-user-id':owner}
 const post=(path,value,headers={},form=false)=>request(path,{method:'POST',
    headers:{...headers,'Content-Type':form?'application/x-www-form-urlencoded':'application/json'},
    body:form?new URLSearchParams(value).toString():JSON.stringify(value)})
 const approved=[]
 php.onMessage(async raw=>{
   if(raw==='health'){
     const r=await request('/health')
     return JSON.stringify({status:r.status,body:await r.text()})
   }
   const body=JSON.parse(raw)
   assert.ok(body.proof&&body.tool)
   const r=await post('/api/grant/check',body)
   approved.push([body.tool,r.status])
   return JSON.stringify({status:r.status,body:await r.text()})
 })
 php.mkdir('/wp/wp-content/mu-plugins')
 php.writeFile('/wp/wp-content/mu-plugins/local-check.php',`<?php
 add_filter('pre_http_request',function($prev,$args,$url){
  if($url==='${gateway}/health'){
   if($args['method']!=='GET'||$args['redirection']!==0||!$args['sslverify']||$args['user-agent']!=='FIXVIBE/4')throw new Exception('invalid probe');
   $r=json_decode(post_message_to_js('health'),true);
  }elseif($url==='${gateway}/api/grant/check')$r=json_decode(post_message_to_js($args['body']),true);
  else return $prev;
  return ['response'=>['code'=>$r['status']],'headers'=>[],'body'=>$r['body']];
 },10,3);`)
 const writePlugin=contents=>{for(const [file,bytes] of Object.entries(contents)){
   assert.match(file,/^fixvibe\/[a-z0-9._-]+$/)
   php.writeFile('/wp/wp-content/plugins/'+file,bytes)
 }}
 if(process.env.WP_PREVIOUS_ZIP){
   const old=fs.readFileSync(process.env.WP_PREVIOUS_ZIP)
   assert.equal(createHash('sha256').update(old).digest('hex'),'08ca0d014f9fef2ef8b8ee7f077c5381ddc0f3edad772683b51affa6ec621a4b')
   writePlugin(unzipSync(old))
   const legacy=await admin(`echo Fixvibe\\make_pair('full');`)
   assert.ok((await setup(first,'pair',legacy,'full')).connected)
   const verify=async version=>{
    const res=await post('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'site_info',arguments:{site}}},{'oai-authenticated-user-id':first})
    const data=await res.json()
    assert.equal(JSON.parse(data.result.content[0].text).fixvibe,version)
    assert.equal(await admin("echo (int)isset(array_values(get_option('fxv_keys'))[0]['v4']);"),'0')
   }
   await verify('3.3.0');writePlugin(zip);await verify(pkg.version)
   writePlugin(unzipSync(old));await verify('3.3.0');writePlugin(zip);await verify(pkg.version)
   await setup(first,'disconnect')
   console.log('PASS T04 previous full scope unchanged through upgrade, downgrade and re-upgrade')
 }
 const selected=JSON.parse(await admin(`
 $policy=[];
 foreach(Fixvibe\\v4_registry() as $name=>$spec){
  if(!Fixvibe\\v4_available($name,1))continue;
  $policy[$name]=$name==='draft_create'?'direct_low_risk':($spec['min_risk']==='R0'?'read':'review');
 }
 Fixvibe\\v4_set_policy($policy,60);
 echo wp_json_encode(array_keys($policy));`))
 assert.equal(await admin("echo Fixvibe\\v4_gateway_check();"),'ready')
 const archive=await request('/plugin.zip')
 assert.equal(archive.status,200)
 assert.equal(archive.headers.get('Content-Type'),'application/zip')
 assert.equal(archive.headers.get('Content-Disposition'),'attachment; filename="FIXVIBE-'+pkg.version+'.zip"')
 assert.ok(Buffer.from(await archive.arrayBuffer()).equals(fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip')))
 console.log('PASS WordPress preflight matches public Worker registry, endpoint and package version')
 const ticket=await admin("echo Fixvibe\\make_pair('public_v4');")
 const paired=await setup(owner,'pair',ticket,'public_v4')
 assert.ok(paired.connected,'v4 pair '+JSON.stringify(paired.error))
 assert.equal(paired.sites[0].profile,'public_v4')
 if(process.env.FXV_TEST_CODEX_WP==='1'){
   const {testClient}=await import('./client-cli.mjs')
   await testClient({mf,identity,site})
 }
 assert.equal((await post('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'site_info',arguments:{site}}},identity).then(r=>r.json())).result.isError,true)
 const {client_id}=await (await post('/oauth/register',{redirect_uris:[callback],token_endpoint_auth_method:'none'})).json()
 const code_verifier=randomBytes(48).toString('base64url'),resource=gateway+'/api/mcp'
 const params={client_id,response_type:'code',redirect_uri:callback,state:randomUUID(),resource,scope:'wordpress offline_access',
    code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
 const consent=await request('/oauth/authorize?'+new URLSearchParams(params),{headers:identity})
 const flow=(await consent.text()).match(/name="flow" value="([^"]+)"/)?.[1];assert.ok(flow)
 const choices=Object.fromEntries(selected.filter(n=>n!=='roles_read').map(n=>['tool_0_'+n,'1']))
 const review=process.env.FXV_TEST_PUBLIC_REVIEW==='1'
 const allow=await post('/oauth/authorize',{flow,choice:'allow',site_0:'1',...(review?{}:{direct_0_draft_create:'1'}),...choices},{...identity,Origin:gateway},true)
 assert.equal(allow.status,303)
 const redirect=new URL(allow.headers.get('Location'))
 assert.equal(redirect.searchParams.get('state'),params.state)
 const token=await post('/oauth/token',{client_id,grant_type:'authorization_code',code_verifier,resource,code:redirect.searchParams.get('code'),redirect_uri:callback},{},true)
 const {access_token}=await token.json();assert.ok(access_token)
 const rpc=async(method,params)=> (await post('/api/mcp',{jsonrpc:'2.0',id:2,method,params},{Authorization:'Bearer '+access_token})).json()
 const call=async(name,args={},deny=false)=>{
   const response=await rpc('tools/call',{name,arguments:{site,...args}})
   const r=response.result
   if(deny){assert.ok(r?.isError||response.error,name+' should be denied');return}
   assert.ok(r&&!r.isError,name+' '+(r?.content?.[0]?.text||response.error?.message||'failed').slice(0,160))
   return JSON.parse(r.content[0].text)
 }
 const names=[]
 let cursor,pageCount=0
 do{
   const page=(await rpc('tools/list',cursor?{cursor}:{})).result
   assert.ok(page?.tools?.length)
   assert.ok(Buffer.byteLength(JSON.stringify(page))<=24576)
   names.push(...page.tools.map(t=>t.name));cursor=page.nextCursor
   assert.ok(++pageCount<=10)
 }while(cursor)
 assert.ok(!names.includes('roles_read')&&!names.includes('plugin_activate'))
 assert.deepEqual([...names].sort(),['connection_status',...selected.filter(n=>n!=='roles_read')].sort())
 assert.equal((await call('site_info')).fixvibe,pkg.version)
 const live=await call('connection_status',{verify:true})
 assert.equal(live.verified,true)
 assert.equal(live.site,site)
 assert.equal(live.version,pkg.version)
 assert.equal(live.permissions.roles_read,undefined)
 assert.equal(live.permissions.site_info,'read')
 assert.equal(live.permitted_count,names.length-1)
 assert.ok((await call('capabilities')).tools.draft_create)
 await call('roles_read',{},true);await call('rest_api',{route:'/wp/v2/users'},true)
 await call('site_inventory',{input:{fields:['theme','files']}},true)
 assert.ok((await call('site_inventory',{input:{fields:['theme']}})))
 assert.ok((await call('plugin_inventory')).items.some(x=>x.slug==='fixvibe/fixvibe.php'))
 assert.ok((await call('theme_status')).items.length)
 assert.ok((await call('package_preflight',{kind:'theme',slug:'testtheme',action:'install'})).issues.includes('independent_recovery_required'))
 const read=await call('read_content',{route:'/wp/v2/posts/'+ids.public});assert.equal(read.data.id,ids.public)
 assert.ok((await call('document_slice',{id:ids.public})).sha256)
 await call('document_slice',{id:ids.private},true)
 assert.ok((await call('audit_page',{id:ids.public})))
 assert.ok((await call('get_page_html',{id:ids.public})).html.length)
 assert.ok((await call('rest_routes')).collections.includes('/wp/v2/posts'))
 assert.deepEqual((await call('seo_batch',{ids:[ids.public]})).rows.map(x=>x.id),[ids.public])
 await call('seo_batch',{ids:[ids.public,ids.public]},true)
 if(names.includes('discover_abilities'))assert.equal((await call('discover_abilities')).executable,false)
 await call('settings_patch',{request_id:randomUUID(),input:{siteurl:'https://example.org'}},true)
 console.log('PASS ZIP → pair → OAuth PKCE → public MCP, '+names.length+' granted tools across '+pageCount+' pages; disabled grants, admin routes, nested arguments and private reads denied')
 const approve=async(op,step=true)=>JSON.parse(await admin(`
 $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
 $op='${op}';
 ${step?`Fixvibe\\v4_decide($op,'reauth',Fixvibe\\v4_review_nonce($op,'reauth'));
 $_POST['redirect_to']=Fixvibe\\v4_review_url($op);
 add_filter('send_auth_cookies','__return_false');
 add_action('set_logged_in_cookie',function($c){$_COOKIE[LOGGED_IN_COOKIE]=$c;});
 $p=wp_generate_password(24,true);wp_set_password($p,1);
 wp_signon(['user_login'=>get_userdata(1)->user_login,'user_password'=>$p],true);
 unset($_POST['redirect_to']);`:''}
 echo wp_json_encode(Fixvibe\\v4_decide($op,'approve',Fixvibe\\v4_review_nonce($op,'approve')));`))
 const draft={type:'post',title:'آزمون نسخه چهار',content:'نمونهٔ محلی'}
 const preview=await call('draft_create',{...draft,mode:'dry_run',request_id:randomUUID()})
 assert.equal(preview.status,'planned')
 const commit={...draft,mode:'commit',request_id:randomUUID(),plan_id:preview.plan_id,plan_hash:preview.plan_hash}
 let applied=await call('draft_create',commit)
 if(review){
   assert.equal(live.permissions.draft_create,'review')
   assert.equal(applied.status,'awaiting_approval')
   assert.equal((await call('operation_status',{original_id:commit.request_id})).status,'awaiting_approval')
   assert.equal(await admin("global $wpdb;echo $wpdb->get_var(\"SELECT COUNT(*) FROM $wpdb->posts WHERE post_title='آزمون نسخه چهار'\");"),'0')
   applied=JSON.parse(await admin(`
     $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
     $op='${applied.operation_id}';
     echo wp_json_encode(Fixvibe\\v4_decide($op,'session',Fixvibe\\v4_review_nonce($op,'session'),['draft_create']));`))
   assert.equal(applied.session_started,true)
   const next={...draft,title:'Session follow-up',request_id:randomUUID()}
   const follow=await call('draft_create',next)
   assert.equal(follow.status,'verified',JSON.stringify(follow))
   assert.equal((await call('draft_create',next)).operation_id,follow.operation_id)
   assert.equal(await admin("Fixvibe\\v5_stop(Fixvibe\\raw_option(Fixvibe\\v5_option(1))['id']);echo 'stopped';"),'stopped')
   const after=await call('draft_create',{...next,request_id:randomUUID()})
   assert.equal(after.status,'awaiting_approval')
   console.log('PASS explicit session, automatic follow-up, replay and manual stop through public MCP')
 }
 assert.equal(applied.status,'verified',JSON.stringify(applied))
 assert.equal(applied.risk,'R1');assert.equal(applied.rollback_available,true)
 assert.equal((await call('draft_create',commit)).operation_id,applied.operation_id)
 await call('draft_create',{...commit,title:'Different'},true)
 const status=id=>call('operation_status',{original_id:id})
 assert.equal((await status(commit.request_id)).status,'verified')
 assert.ok((await call('list_backups')).items.some(x=>x.request_id===commit.request_id))
 assert.ok((await call('recent_activity')).items.some(x=>x.request_id===commit.request_id))
 assert.equal(await admin(`echo get_post_status(${applied.verification.id});`),'draft')
 const authorView=await call('post_editor_state',{id:applied.verification.id})
 assert.equal(authorView.editable_draft,true)
 assert.equal(authorView.title,draft.title)
 assert.equal(authorView.content,draft.content)
 await call('post_editor_state',{id:ids.private},true)
 assert.equal((await call('post_terms_state',{id:ids.public})).id,ids.public)
 const undo=async request=>{
   const r=await call('operation_rollback',{request_id:randomUUID(),original_id:request})
   assert.equal(r.status,'awaiting_approval')
   const receipt=await approve(r.operation_id)
   assert.equal(receipt.status,'verified',JSON.stringify(receipt))
   assert.equal((await status(request)).status,'rolled_back')
 }
 await undo(commit.request_id)
 assert.equal(await admin(`echo get_post_status(${applied.verification.id});`),'trash')
 console.log('PASS T17 real callback, '+(review?'public reviewed draft':'direct draft')+', dry_run/commit, replay, conflict, encrypted receipt and approved undo')
 const member=Number(await admin("echo wp_insert_user(['user_login'=>'test_writer','role'=>'author','user_pass'=>wp_generate_password(24,true)]);"))
 const memberState=()=>call('member_read',{id:member})
 const current=await memberState()
 const promote=await call('member_role',{id:member,role:'editor',sha256:current.sha256,request_id:randomUUID()})
 assert.equal(promote.status,'awaiting_approval');assert.equal(promote.risk,'R3')
 assert.deepEqual((await memberState()).roles,['author'])
 assert.equal((await approve(promote.operation_id)).status,'verified')
 assert.deepEqual((await memberState()).roles,['editor'])
 await undo(promote.request_id);assert.deepEqual((await memberState()).roles,['author'])
 console.log('PASS T18/T21 author → editor after local reauth → verified rollback')
 const article=await call('post_summary',{id:ids.public})
 const edit=await call('post_revise',{id:ids.public,sha256:article.sha256,input:{title:'تیتر آزمایشی'},request_id:randomUUID()})
 assert.equal(edit.status,'awaiting_approval')
 assert.equal((await approve(edit.operation_id,false)).status,'verified')
 assert.equal((await call('post_summary',{id:ids.public})).title,'تیتر آزمایشی')
 await undo(edit.request_id)
 assert.equal((await call('post_summary',{id:ids.public})).title,article.title)
 console.log('PASS title-only review and restore preserve public article')
 const old=await admin("echo get_option('blogname');")
 const pending=await call('settings_patch',{input:{blogname:'Do not apply'},request_id:randomUUID()})
 assert.equal(pending.status,'awaiting_approval')
 await setup(owner,'revoke_site')
 const denied=await approve(pending.operation_id,false)
 assert.ok(['denied','failed'].includes(denied.status))
 assert.equal(await admin("echo get_option('blogname');"),old)
 assert.equal(approved.at(-1)[1],403)
 assert.ok(approved.slice(0,-1).every(([,code])=>code===200))
 assert.equal((await rpc('tools/call',{name:'site_info',arguments:{site}})).result.isError,true)
 await setup(owner,'disconnect')
 console.log('PASS T10 revocation after proposal blocks WordPress approval on actual callback path')
}
