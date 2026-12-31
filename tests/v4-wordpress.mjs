import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
export async function exercise({php,admin,mf,site,gateway,setup,first,ids,zip,compat=false,switchWorker=null}){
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
 php.writeFile('/wp/wp-content/mu-plugins/health.php',fs.readFileSync('tests/v6-probe-fixture.php'))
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
 if(!switchWorker&&process.env.WP_PREVIOUS_ZIP){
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
 if(!switchWorker)assert.ok(Buffer.from(zip['fixvibe/fixvibe-chatgpt.zip']).equals(fs.readFileSync('dist/FIXVIBE-ChatGPT-'+pkg.version+'.zip')))
 const adapters=process.env.FXV_TEST_ADAPTERS==='1'
 if(adapters){
   assert.ok(!switchWorker&&!compat)
   php.mkdir('/wp/wp-content/plugins/fxv-example')
   php.writeFile('/wp/wp-content/plugins/fxv-example/sample.css','.sample{color:red}')
   php.mkdir('/tmp/fxv-media')
   php.writeFile('/tmp/fxv-media/sample.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'))
   php.writeFile('/wp/wp-content/mu-plugins/providers.php',fs.readFileSync('tests/v6-providers-fixture.php'))
 }
 let selected,ticket
 if(switchWorker){
   selected=JSON.parse(await admin("echo wp_json_encode(array_keys(Fixvibe\\v4_set_policy(['site_info'=>'read','operation_status'=>'read','read_content'=>'read','draft_create'=>'review','capabilities'=>'read'])['tools']));"))
   ticket=await admin("echo Fixvibe\\make_pair('public_v4');")
 }else if(compat){
   assert.equal(await admin("echo Fixvibe\\v4_gateway_check();"),'incompatible','exact release still requires v6')
   const payload=JSON.parse(await admin(`
      $tools=Fixvibe\\v6_launch_policy();
      if(!$tools)exit('fresh policy unavailable');
      echo wp_json_encode([wp_create_nonce('fxv_start:'.Fixvibe\\gateway()),
          wp_create_nonce('v6:'.Fixvibe\\onboarding_consent_action($tools))]);`))
   const result=await admin(`
      $_SERVER['REQUEST_METHOD']='POST';
      $_REQUEST=$_POST=['action'=>'fxv_start','fxv_profile'=>'v6_launch','fxv_client'=>'codex',
         'fxv_start_nonce'=>'${payload[0]}','fxv_launch_nonce'=>'${payload[1]}'];
      do_action('admin_post_fxv_start');`)
   ticket=result.match(/name="ticket" value="([^"]+)"/)?.[1]
   assert.ok(ticket?.startsWith('FX2.'),'quick handoff via matching v5 contract')
   selected=JSON.parse(await admin(`
     $policy=Fixvibe\\v4_current_policy(1);
     if($policy['revision']!==Fixvibe\\V6_PREVIOUS||$policy['direct_until']||array_intersect(Fixvibe\\V6_PHP_TOOLS,array_keys($policy['tools'])))exit('wrong grant');
     echo wp_json_encode(array_keys($policy['tools']));`))
   assert.ok(selected.includes('site_info')&&selected.includes('draft_create'))
 }else{
 selected=JSON.parse(await admin(`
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
 ticket=await admin("echo Fixvibe\\make_pair('public_v4');")
 }
 const paired=await setup(owner,'pair',ticket,'public_v4')
 assert.ok(paired.connected,'v4 pair '+JSON.stringify(paired.error))
 assert.equal(paired.sites[0].profile,'public_v4')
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
 if(process.env.FXV_TEST_CODEX_WP==='1'){
   const {testClient}=await import('./client-cli.mjs')
   const exerciseRoutine=!compat&&process.env.FXV_TEST_ROUTINE_CLI==='1'
   const permissions=switchWorker?{site_info:'read',read_content:'read'}:{site_info:'read',theme_status:'read'}
   if(exerciseRoutine)Object.assign(permissions,{post_summary:'read',post_revise:'review',operation_rollback:'review',operation_status:'read',capabilities:'read'})
   for(const name of Object.keys(permissions))assert.ok(selected.includes(name),name)
   await testClient({mf,identity,site,permissions,wpVersion:switchWorker?'5.0.0-rc.3':pkg.version,
     verifyActions:async call=>{
       if(switchWorker)assert.equal((await call('read_content',{route:'/wp/v2/posts/'+ids.public})).data.id,ids.public)
       if(!exerciseRoutine)return
       assert.equal(site,'fixture.example.org')
       const id=Number(await admin("echo wp_insert_post(['post_type'=>'post','post_status'=>'publish','post_title'=>'CLI original','post_content'=>'CLI sample']);"))
       const view=()=>call('post_summary',{id})
       const propose=async title=>call('post_revise',{id,sha256:(await view()).sha256,input:{title},request_id:randomUUID()})
       const first=await propose('CLI reviewed')
       assert.equal(first.status,'awaiting_approval')
       const consent=JSON.parse(await admin(`
        $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
        $op='${first.operation_id}';
        echo wp_json_encode(Fixvibe\\v4_decide($op,'routine',Fixvibe\\v4_review_nonce($op,'routine'),['post_revise']));`))
       assert.equal(consent.session_started,true)
       const automatic=await propose('CLI automatic')
       assert.equal(automatic.status,'verified')
       assert.equal(automatic.approval,'owner_routine')
       assert.equal((await view()).title,'CLI automatic')
       await admin("Fixvibe\\v7_stop(array_values(Fixvibe\\raw_option(Fixvibe\\v7_option(1)))[0]['id']);")
       assert.equal((await propose('After revoke')).status,'awaiting_approval')
       const restore=await call('operation_rollback',{request_id:randomUUID(),original_id:automatic.request_id})
       assert.equal(restore.status,'awaiting_approval')
       assert.equal((await approve(restore.operation_id)).status,'verified')
       assert.equal((await view()).title,'CLI reviewed')
       console.log('PASS real Codex temporary profile, disposable WordPress, saved approval, edit, independent reread, revoke and reviewed rollback')
     }})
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
 let {access_token,refresh_token,expires_in}=await token.json();assert.ok(access_token)
 let refreshAt=Date.now()+expires_in*750
 const renewGrant=async(force=false)=>{
   if(!force&&Date.now()<refreshAt)return
   const renewed=await post('/oauth/token',{client_id,grant_type:'refresh_token',refresh_token,resource},{},true)
   assert.equal(renewed.status,200)
   const fresh=await renewed.json()
   assert.ok(fresh.access_token&&fresh.access_token!==access_token&&fresh.refresh_token&&fresh.refresh_token!==refresh_token)
   access_token=fresh.access_token
   refresh_token=fresh.refresh_token
   refreshAt=Date.now()+fresh.expires_in*750
   console.log('PASS proactive OAuth refresh with rotated credentials')
 }
 const rpc=async(method,params)=> (await post('/api/mcp',{jsonrpc:'2.0',id:2,method,params},{Authorization:'Bearer '+access_token})).json()
 const call=async(name,args={},deny=false)=>{
   const response=await rpc('tools/call',{name,arguments:{site,...args}})
   const r=response.result
   if(deny){assert.ok(r?.isError||response.error,name+' should be denied');return}
   assert.ok(r&&!r.isError,name+' '+(r?.content?.[0]?.text||response.error?.message||'failed').slice(0,160))
   return JSON.parse(r.content[0].text)
 }
 if(switchWorker){
   const idsSeen=new Set()
   const oldVersion='5.0.0-rc.3'
   for(const stage of [null,true,false,true]){
     if(stage!==null)await switchWorker(stage)
     const health=await (await request('/health')).json()
     assert.equal(health.version,stage?pkg.version:oldVersion)
     const inventory=(await rpc('tools/list',{})).result
     assert.ok(!inventory.nextCursor)
     assert.deepEqual(inventory.tools.map(t=>t.name).sort(),['connection_status',...selected].sort())
     const status=await call('connection_status',{verify:true})
     assert.equal(status.verified,true)
     assert.equal(status.site,site)
     assert.equal(status.permissions.draft_create,'review')
     assert.equal((await call('site_info')).fixvibe,oldVersion)
     assert.equal((await call('read_content',{route:'/wp/v2/posts/'+ids.public})).data.id,ids.public)
     for(const name of ['roles_read','php_draft_slice','php_draft_patch','php_project_batch'])await call(name,{},true)
     const draft=await call('draft_create',{request_id:randomUUID(),type:'post',title:'Migration '+idsSeen.size})
     assert.equal(draft.status,'awaiting_approval')
     assert.ok(draft.operation_id&&!idsSeen.has(draft.operation_id))
     idsSeen.add(draft.operation_id)
     console.log('PASS same OAuth token, site, tools and review policy',health.version)
   }
   await setup(owner,'revoke_site')
   for(const current of [true,false,true]){
      await switchWorker(current)
      await call('site_info',{},true)
   }
   console.log('PASS revocation survived rollback and re-upgrade')
   return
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
 if(compat){
   assert.ok(!names.some(n=>n.startsWith('php_draft_')))
   await call('php_draft_slice',{path:'index.php'},true)
   const post=await call('read_content',{route:'/wp/v2/posts/'+ids.public})
   assert.equal(post.data.id,ids.public)
   const draft=await call('draft_create',{request_id:randomUUID(),type:'post',title:'Compatibility test'})
   assert.equal(draft.status,'awaiting_approval')
   console.log('PASS v6 WordPress launch through frozen v5 gateway, OAuth, live site check, read, reviewed proposal, no PHP')
   return
 }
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
 if(adapters){
   const {exerciseExpandedTools}=await import('./v6-tools-wordpress.mjs')
   await exerciseExpandedTools({call,approve,admin,names,renewGrant,adapters:true})
   return
 }
 if(names.includes('memory_read')&&process.env.FXV_TEST_EXPANSION==='1'){
   const {exerciseExpandedTools}=await import('./v6-tools-wordpress.mjs')
   await exerciseExpandedTools({call,approve,admin,names,renewGrant})
 }
 if(names.includes('php_draft_request')){
   const path='fxv-sample.php',second='fxv-widgets.php'
   const original=await admin("echo get_stylesheet();")
   await admin("foreach(['fxv-sample.php','fxv-widgets.php'] as $file)file_put_contents(get_stylesheet_directory().'/'.$file,'<?php /* initial '.str_repeat('آ',2600).' */');")
   await call('php_draft_slice',{path},true)
   await call('php_draft_request',{paths:['../wp-config.php'],request_id:randomUUID()},true)
   const workspace=await call('php_draft_request',{paths:[path,second],request_id:randomUUID()})
   assert.equal(workspace.status,'awaiting_approval')
   await call('php_draft_slice',{path},true)
   assert.equal((await approve(workspace.operation_id,false)).status,'verified')
   const first=await call('php_draft_slice',{path})
   assert.equal(first.draft_only,true)
   assert.ok(first.next_offset>0)
   const last=await call('php_draft_slice',{path,offset:first.next_offset,sha256:first.sha256})
   assert.equal(first.content+last.content,'<?php /* initial '+'آ'.repeat(2600)+' */')
   await call('php_draft_slice',{path:'functions.php'},true)
   const patch={path,slug:first.slug,sha256:first.sha256,before:'initial',after:'first',request_id:randomUUID()}
   const change=await call('php_draft_patch',patch)
   assert.equal(change.status,'verified',JSON.stringify(change))
   assert.equal(change.verification.draft_only,true)
   assert.equal((await call('php_draft_patch',patch)).operation_id,change.operation_id)
   await call('php_draft_patch',{...patch,request_id:randomUUID()},true)
   const other=await call('php_draft_slice',{path:second})
   const batch=await call('php_draft_patch',{...patch,path:second,sha256:other.sha256,request_id:randomUUID()})
   assert.equal(batch.status,'verified')
   assert.equal(await admin("echo substr(file_get_contents(get_stylesheet_directory().'/fxv-sample.php'),9,7);"),'initial')
   const action=async(op,expression)=>admin(
    "$_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');"+
    "$d=Fixvibe\\raw_option('fxv_php_draft');$kid=$d['kid'];$digest="+expression+";"+
    "echo Fixvibe\\php_draft_action('"+op+"',$kid,['fxv_digest'=>$digest,'fxv_bound'=>wp_create_nonce('"+op+"'.$kid.$digest)]);")
   const outcome=await action('php_release','Fixvibe\\php_draft_digest($d)')
   assert.notEqual(await admin("echo get_stylesheet();"),original,outcome)
   assert.equal(await admin("echo substr(file_get_contents(get_stylesheet_directory().'/fxv-widgets.php'),9,5);"),'first')
   const rotated=await call('php_draft_slice',{path})
   assert.notEqual(rotated.slug,first.slug)
   await action('php_restore',"Fixvibe\\php_draft_rollback_id(Fixvibe\\raw_option('fxv_previous'))")
   assert.equal(await admin("echo get_stylesheet();"),original)
   await call('php_draft_slice',{path},true)
   console.log('PASS T60 public OAuth + owner consent, file scope, UTF-8 pages, idempotent PHP drafts, batch publish, rollback, revoke')
   if(names.includes('php_project_request')){
     const {testProject}=await import('./v6-public-drafts.mjs')
     await testProject({admin,call,approve,action,original,renewGrant,site})
   }
 }
 const draft={type:'post',title:'آزمون نسخه چهار',content:'نمونهٔ محلی'}
 const preview=await call('draft_create',{...draft,mode:'dry_run',request_id:randomUUID()})
 assert.equal(preview.status,'planned')
 const commit={...draft,mode:'commit',request_id:randomUUID(),plan_id:preview.plan_id,plan_hash:preview.plan_hash}
 let savedFollow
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
   const saved=JSON.parse(await admin(`
     $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
     $op='${after.operation_id}';
     echo wp_json_encode(Fixvibe\\v4_decide($op,'drafts',Fixvibe\\v4_review_nonce($op,'drafts'),['draft_create','draft_revise']));`))
   assert.equal(saved.session_started,true)
   await renewGrant(true)
   const change={...next,title:'Saved follow up',request_id:randomUUID()}
   savedFollow=await call('draft_create',change)
   assert.equal(savedFollow.status,'verified')
   assert.equal((await call('draft_create',change)).operation_id,savedFollow.operation_id)
   assert.equal(await admin(`echo get_the_title(${savedFollow.verification.id});`),change.title)
   assert.equal(await admin("Fixvibe\\v5_draft_stop(array_values(Fixvibe\\raw_option(Fixvibe\\v5_draft_option(1)))[0]['id']);echo 'stopped';"),'stopped')
   assert.equal((await call('draft_create',{...change,request_id:randomUUID()})).status,'awaiting_approval')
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
 if(savedFollow){
   await undo(savedFollow.request_id)
   assert.equal(await admin(`echo get_post_status(${savedFollow.verification.id});`),'trash')
   console.log('PASS saved drafts, replay, independent readback, revocation and rollback')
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
 if(!compat&&names.includes('post_revise')&&names.includes('operation_rollback')){
   const state7=async()=>(await call('capabilities',{query:'post_revise'})).tools.post_revise
   const published=await call('capabilities',{query:'post_revise'})
   assert.equal(published.tools.post_revise.execution,'review')
   assert.equal(published.gateway_version,pkg.version)
   assert.match(published.connection_ref,/^[a-f0-9]{12}$/)
   assert.equal(published.installation_id,live.installation_id)
   assert.equal(published.contract,live.contract)
   const revise=async title=>({id:ids.public,sha256:(await call('post_summary',{id:ids.public})).sha256,input:{title},request_id:randomUUID()})
   const initial=await call('post_revise',await revise('First selection'))
   assert.equal(initial.status,'awaiting_approval')
   const accepted=JSON.parse(await admin(`
     $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
     $op='${initial.operation_id}';
     echo wp_json_encode(Fixvibe\\v4_decide($op,'routine',Fixvibe\\v4_review_nonce($op,'routine'),['post_revise']));`))
   assert.equal(accepted.session_started,true,JSON.stringify(accepted))
   await renewGrant(true)
   const scope=await state7()
   assert.equal(scope.execution,'automatic_if_eligible')
   assert.ok(scope.fields.includes('title'))
   assert.equal((await call('capabilities',{query:'settings_patch'})).tools.settings_patch.execution,'review')
   const edit7=await revise('Same assistant after refresh')
   const finish=await call('post_revise',edit7)
   assert.equal(finish.status,'verified',JSON.stringify(finish))
   assert.equal(finish.approval,'owner_routine')
   assert.equal((await call('post_revise',edit7)).operation_id,finish.operation_id)
   assert.equal((await call('post_summary',{id:ids.public})).title,edit7.input.title)
   assert.equal(await admin("Fixvibe\\v7_stop(array_values(Fixvibe\\raw_option(Fixvibe\\v7_option(1)))[0]['id']);echo 'stopped';"),'stopped')
   assert.equal((await state7()).execution,'review')
   assert.equal((await call('post_revise',await revise('Stopped'))).status,'awaiting_approval')
   await undo(finish.request_id)
   assert.equal((await call('post_summary',{id:ids.public})).title,'First selection')
   await admin("Fixvibe\\v5_set_pause(true);")
   const paused=await call('connection_status',{verify:true})
   assert.equal(paused.writes_paused,true)
   assert.equal(paused.permissions.post_revise,undefined)
   const blocked=await call('capabilities',{query:'post_revise'})
   assert.equal(blocked.reason,'writes_disabled')
   assert.equal(blocked.writes_enabled,false)
   await admin("Fixvibe\\v5_set_pause(false);")
   assert.equal((await state7()).execution,'review')
   console.log('PASS owner routine, current OAuth proof, effective access, refresh, replay, revoke, pause and undo over MCP')
 }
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
