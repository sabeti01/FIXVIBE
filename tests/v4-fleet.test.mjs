import test,{after,afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {id,unpack} from '../src/core.js'
import {account,now} from '../src/central-store.js'
import {checkGrant} from '../src/central-grant.js'
import {revision} from '../src/v4-catalog.js'
import {fleetCall} from '../src/v4-fleet.js'

const original=globalThis.fetch
afterEach(()=>{globalThis.fetch=original})
let r2
if(process.env.FXV_FLEET_R2==='1'){
 const {Miniflare}=await import('miniflare')
 const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response()}}',r2Buckets:['BUCKET']})
 r2=await mf.getR2Bucket('BUCKET')
 after(()=>mf.dispose())
}
const hex=n=>randomBytes(n).toString('hex')
const sites=['one.example.org/wordpress','two.example.org/blog']
const modes={fleet_status:'read',site_info:'read',operation_status:'read',fleet_progress:'read',
 settings_patch:'review',operation_rollback:'review',fleet_request:'review',fleet_continue:'review',fleet_cancel:'review'}

// Atomic, process-local R2 test double. The OAuth tests separately exercise
// the same Worker persistence calls and conditional writes against Miniflare.
function bucket(){
 const rows=new Map()
 return {
   async get(k){
     const old=rows.get(k)
     return old&&{etag:old.etag,json:async()=>JSON.parse(old.raw)}
   },
   async put(k,raw,{onlyIf}){
     const old=rows.get(k)
     if(old?onlyIf.etagMatches!==old.etag:onlyIf.etagDoesNotMatch!=='*')return null
     assert.doesNotMatch(raw,/example[.]org|posts_per_page|fxv_/)
     const etag=randomUUID()
     rows.set(k,{etag,raw})
     return {etag}
   }
 }
}
async function fixture(){
 const env={FXV_PUBLIC_V4_WRITES:'1',FXV_SECRET:randomBytes(32).toString('base64'),BUCKET:r2||bucket()}
 const ctx={sub:hex(32),grant:randomUUID(),client:randomUUID(),until:now()+86400,sites:sites.map(site=>{
   const url='https://'+site+'/wp-json/fixvibe/v1/mcp'
   const v4={installation_id:randomUUID(),tools:{...modes},epoch:3,revision,direct_until:0,rest_url:url}
   return {url,v4,profile:'public_v4',expires:new Date(Date.now()+86400000).toISOString(),link:randomUUID(),key:hex(32)}
 })}
 env.FXV_V4_PILOT=ctx.sites.map(c=>c.v4.installation_id).join(',')
 const initial=await account(env,ctx.sub)
 initial.state.sites=ctx.sites
 initial.state.grants=[{id:ctx.grant,cid:ctx.client,until:ctx.until,scope:'wordpress',refresh:hex(32),
   links:ctx.sites.map(c=>c.link),permissions:Object.fromEntries(ctx.sites.map(c=>[c.link,{...modes}]))}]
 await initial.save()
 const calls=[],records=new Map(),behavior={}
 globalThis.fetch=async (url,options)=>{
   const {params:p}=JSON.parse(options.body)
   const site=p.site_id
   const c=ctx.sites.find(c=>id(c)===site)
   assert.ok(c&&options.headers.Authorization==='Bearer '+c.key)
   const result=value=>Response.json({result:{content:[{type:'text',text:JSON.stringify(value)}]}})
   if(p.name==='connector_status')return result({site,central:true,profile:'public_v4',...c.v4,
     epoch:behavior.stale===site?99:c.v4.epoch,tools:behavior.disabled===site?{site_info:'read'}:c.v4.tools})
   if(p.name==='site_info')return result({site,wordpress:'6.9.4',fixvibe:'4.0.0-beta.3',url:'https://'+site,title:'Private test title'})
   if(p.name==='operation_status')return result(records.get(p.arguments.original_id)?.receipt||{})
   assert.equal(p.name,'settings_patch')
   assert.equal(url,c.url.replace(/mcp$/,'intent'))
   assert.deepEqual(p.arguments,{input:{posts_per_page:25}})
   assert.equal(p.v4.direct,false)
   assert.ok(!records.has(p.request_id))
   const commit=p.v4.mode==='commit'
   if(commit){
     const plan=[...records.values()].find(x=>x.receipt.plan_id===p.v4.plan_id)?.receipt
     assert.ok(plan&&plan.site_id===site&&plan.plan_hash===p.v4.plan_hash)
   }else assert.equal(p.v4.mode,'dry_run')
   const receipt={site_id:site,request_id:p.request_id,action:p.name,risk:'R2',policy_version:c.v4.epoch,
     changed_fields:['posts_per_page'],expires_at:new Date(Date.now()+600000).toISOString(),
     ...(commit?{status:'awaiting_approval',ticket_id:randomUUID()}:{status:'planned',plan_id:randomUUID(),plan_hash:hex(32)})}
   const {proof,actor,grant,direct,epoch,installation_id}=p.v4
   const check={proof,actor,grant,direct,epoch,installation_id,request_id:p.request_id,tool:p.name}
   const record={check,receipt}
   records.set(p.request_id,record)
   calls.push(record)
   if(behavior.drop){behavior.drop=false;throw Error('Dropped response')}
   return result(receipt)
 }
 const rpc=async(name,args,granted=ctx)=>{
   const result=await fleetCall(env,granted,name,args)
   const data=unpack(result)
   assert.doesNotMatch(JSON.stringify(data),/Private test title|proof|installation_id|actor|grant/)
   return data
 }
 const check=async i=>(await checkGrant(new Request('https://fixture.example.org/api/grant/check',{method:'POST',
   headers:{'Content-Type':'application/json'},body:JSON.stringify(calls[i].check)}),env)).json()
 async function approve(i){
   assert.equal((await check(i)).valid,true)
   Object.assign(calls[i].receipt,{status:'verified',verification:{sha256:hex(32)},rollback_available:true})
 }
 async function revoke(n,name){
   const {state,save}=await account(env,ctx.sub)
   delete state.grants[0].permissions[ctx.sites[n].link][name]
   await save()
 }
 const job_id=randomUUID(),start={sites,posts_per_page:25,request_id:job_id}
 const next=(step,request_id=randomUUID())=>rpc('fleet_continue',{job_id,step,request_id})
 const progress=()=>rpc('fleet_progress',{job_id})
 return {rpc,ctx,job_id,progress,start,next,approve,revoke,calls,check,behavior}
}

test('T31 explicit sites only, exact live installation, bounded schema and no legacy fallback',async()=>{
 const {rpc,ctx,behavior,start,calls}=await fixture()
 const rows=await rpc('fleet_status',{sites})
 assert.deepEqual(rows.sites.map(s=>s.site),sites)
 for(const target of [[sites[0],sites[0]],['one.example.org'],[],[...sites,...sites,sites[0]]]){
   assert.ok((await rpc('fleet_status',{sites:target})).error)
 }
 assert.ok((await rpc('fleet_request',{...start,action:'other'})).error)
 assert.ok((await rpc('fleet_request',{...start,posts_per_page:101})).error)
 assert.ok((await rpc('fleet_request',start,{...ctx,sites:[ctx.sites[0],{...ctx.sites[1],v4:null}]})).error)
 behavior.stale=sites[1]
 assert.ok((await rpc('fleet_request',start)).error)
 behavior.stale=null;behavior.disabled=sites[0]
 assert.ok((await rpc('fleet_request',start)).error)
 assert.equal(calls.length,0)
})
test('T31 dry-run, local reviews, CAS races, lost responses and independent verified receipts',async()=>{
 const {rpc,ctx,start,next,progress,approve,calls,behavior,job_id}=await fixture()
 const planned=await rpc('fleet_request',start)
 assert.equal(planned.status,'planned')
 assert.equal(planned.next_step,1)
 assert.equal((await rpc('fleet_request',start)).step,0)
 assert.equal((await rpc('fleet_request',{...start,posts_per_page:24})).error,'request_id_reused')
 assert.equal((await rpc('fleet_progress',{job_id},{...ctx,grant:randomUUID()})).error,'fleet_unavailable')
 assert.equal((await rpc('fleet_progress',{job_id},{...ctx,sub:hex(32)})).error,'fleet_unavailable')
 assert.equal((await next(2)).error,'stale_step')
 const id=randomUUID()
 await Promise.all([next(1,id),next(1,id)])
 assert.equal(calls.length,2)
 assert.equal((await next(1,id)).status,'awaiting_approval')
 assert.equal((await next(2)).error,'step_not_ready')
 assert.ok(calls.every(c=>c.receipt.site_id===sites[0]))
 await approve(1)
 assert.equal((await progress()).status,'ready_to_continue')
 behavior.drop=true
 assert.equal((await next(2)).status,'unknown')
 assert.equal((await progress()).next_step,3)
 assert.equal((await next(3)).status,'awaiting_approval')
 await approve(3)
 const done=await progress()
 assert.equal(done.status,'verified')
 assert.ok(done.children.length===2&&done.children.every(c=>c.rollback_available===true))
 assert.equal(done.next_step,null)
 assert.equal(new Set(calls.map(c=>c.receipt.request_id)).size,4)
 assert.ok(calls.every(c=>/^[a-f0-9-]{36}$/.test(c.receipt.request_id)))
})
test('T31 rejection on the first site prevents dispatch to the second site',async()=>{
 const {rpc,start,next,calls}=await fixture()
 await rpc('fleet_request',start)
 await next(1)
 calls[1].receipt.status='rejected'
 assert.equal((await next(2)).error,'step_not_ready')
 assert.equal(calls.length,2)
 assert.ok(calls.every(c=>c.receipt.site_id===sites[0]))
})
test('T31 cancellation blocks the queued WordPress approval and further steps',async()=>{
 const {rpc,start,next,job_id,check,calls}=await fixture()
 await rpc('fleet_request',start)
 await next(1)
 assert.ok((await check(1)).valid)
 const cancel={job_id,request_id:randomUUID()}
 assert.equal((await rpc('fleet_cancel',cancel)).status,'cancelled')
 assert.equal((await rpc('fleet_cancel',cancel)).status,'cancelled')
 await assert.rejects(check(1),e=>e.data?.code==='invalid_grant')
 assert.equal((await next(2)).status,'cancelled')
 assert.equal(calls.length,2)
})
test('T31 removal of a sibling grant freezes a pending child and prevents disclosure',async()=>{
 const {rpc,start,next,check,progress,revoke,calls}=await fixture()
 await rpc('fleet_request',start)
 await next(1)
 await revoke(1,'fleet_request')
 await assert.rejects(check(1),e=>e.data?.code==='invalid_grant')
 assert.equal((await next(2)).error,'fleet_unavailable')
 assert.equal((await progress()).error,'fleet_unavailable')
 assert.equal(calls.length,2)
})

// Optional integration against two fresh, separate WordPress installations.
// Set WP_FIXTURE to the SQLite fixture, FXV_FLEET_WP=1, and build first.
// WordPress, the bundled Worker, OAuth, R2, approval and undo execute here.
// Only the Sites user header, network transport and OAuth client are mocked.
if(process.env.FXV_FLEET_WP==='1')test('T31 two isolated WordPress sites, verified canary before continuation, scoped undo',async t=>{
 const fs=await import('node:fs'),path=await import('node:path')
 const {createHash}=await import('node:crypto')
 const {Miniflare}=await import('miniflare')
 const {PHP}=await import('@php-wasm/universal')
 const {loadNodeRuntime}=await import('@php-wasm/node')
 const {unzipSync}=await import('fflate')
 const pkg=JSON.parse(fs.readFileSync('package.json','utf8'))
 const zip=unzipSync(fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip'))
 const source=process.env.WP_FIXTURE
 assert.ok(source)
 const origin='https://fixvibe-connect.fixam01.chatgpt.site'
 const targets=['fleet-a.example.org','fleet-b.example.org']
 const instances=new Map()
 const pilotIds=Object.fromEntries(targets.map(site=>[site,randomUUID()]))
 const mf=new Miniflare({modules:true,compatibilityDate:'2026-06-01',r2Buckets:['BUCKET'],
   script:fs.readFileSync('dist/central/index.js','utf8'),bindings:{FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:Object.values(pilotIds).join(','),FXV_SECRET:randomBytes(32).toString('base64')},
   async outboundService(req){
     const u=new URL(req.url)
     const instance=instances.get(u.hostname)
     assert.ok(instance&&req.method==='POST'&&u.protocol==='https:')
     assert.match(u.searchParams.get('rest_route')||u.pathname.replace(/^\/wp-json/,''),/^\/fixvibe\/v1\/(pair|mcp|intent)$/)
     const r=await instance.php.run({scriptPath:'/wp/index.php',relativeUri:u.pathname+u.search,protocol:'https',method:'POST',
       headers:{...Object.fromEntries(req.headers),host:u.hostname},body:new Uint8Array(await req.arrayBuffer())})
     return new Response(r.text,{status:r.httpStatusCode,headers:{'Content-Type':'application/json'}})
   }})
 t.after(async()=>{await mf.dispose();for(const {php} of instances.values())php.exit(0)})
 const identity={'oai-authenticated-user-id':hex(12)}
 const post=(route,args,headers={},form=false)=>mf.dispatchFetch(origin+route,{method:'POST',redirect:'manual',
   headers:{...headers,'Content-Type':form?'application/x-www-form-urlencoded':'application/json'},
   body:form?new URLSearchParams(args).toString():JSON.stringify(args)})
 const grantChecks=[]
 for(const site of targets){
   const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:82+instances.size}}))
   const boot=`<?php $_SERVER['HTTPS']='on'; $_SERVER['HTTP_HOST']='${site}'; $_SERVER['REQUEST_URI']='/';
     $_SERVER['SERVER_PROTOCOL']='HTTP/1.1'; $_SERVER['REQUEST_METHOD']='POST'; define('WP_ADMIN',true);`
   const load="require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';"
   async function admin(code){
     const r=await php.run({code:boot+load+'wp_set_current_user(1);'+code})
     assert.equal(r.exitCode,0)
     return r.text.trim()
   }
   instances.set(site,{php,admin})
   function copy(src,dest){
     php.mkdir(dest)
     for(const entry of fs.readdirSync(src,{withFileTypes:true})){
       const n=entry.name
       if(n==='wp-config.php'||dest==='/wp/wp-content'&&!['themes','plugins','languages'].includes(n)||
          dest==='/wp/wp-content/plugins'&&n!=='sqlite-database-integration')continue
       if(entry.isDirectory())copy(path.join(src,n),dest+'/'+n)
       else if(entry.isFile())php.writeFile(dest+'/'+n,fs.readFileSync(path.join(src,n)))
     }
   }
   copy(source,'/wp')
   php.mkdir('/wp/wp-content/plugins/fixvibe')
   for(const [name,data] of Object.entries(zip)){
     assert.match(name,/^fixvibe\/[a-z0-9._-]+$/)
     php.writeFile('/wp/wp-content/plugins/'+name,data)
   }
   php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
   php.writeFile('/wp/wp-config.php',`<?php
    define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
    define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);
    define('WP_HOME','https://${site}');define('WP_SITEURL',WP_HOME);
    $table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
   php.onMessage(async raw=>{
     const r=await post('/api/grant/check',JSON.parse(raw))
     grantChecks.push(r.status)
     return JSON.stringify({status:r.status,body:await r.text()})
   })
   php.mkdir('/wp/wp-content/mu-plugins')
   php.writeFile('/wp/wp-content/mu-plugins/grant.php',`<?php
    add_filter('pre_http_request',function($prev,$args,$url){
      if($url!=='${origin}/api/grant/check')return $prev;
      $r=json_decode(post_message_to_js($args['body']),true);
      return ['response'=>['code'=>$r['status']],'headers'=>[],'body'=>$r['body']];
    },10,3);`)
   const activation=await php.run({code:boot+"define('WP_INSTALLING',true);"+load+`
     require_once ABSPATH.'wp-admin/includes/upgrade.php';
     wp_install('Fleet fixture','owner','owner@example.org',false,'',wp_generate_password(24,true));
     wp_installing(false);wp_set_current_user(1);
     if(is_wp_error(activate_plugin('fixvibe/fixvibe.php')))exit(1);`})
   assert.equal(activation.exitCode,0)
   const ticket=await admin(`update_option('fxv_v4_installation',['id'=>'${pilotIds[site]}','location'=>Fixvibe\\v4_location()],false);Fixvibe\\v4_set_policy(json_decode('${JSON.stringify(modes)}',true));echo Fixvibe\\make_pair('public_v4');`)
   const paired=await post('/setup',{action:'pair',site,ticket,profile:'public_v4'},{...identity,Origin:origin,'X-Fixvibe':'setup'})
   assert.equal((await paired.json()).paired,site)
 }
 const callback='https://chatgpt.com/connector_platform_oauth_redirect',resource=origin+'/api/mcp'
 const {client_id}=await (await post('/oauth/register',{redirect_uris:[callback]})).json()
 const code_verifier=randomBytes(48).toString('base64url')
 const params={client_id,response_type:'code',redirect_uri:callback,resource,state:randomUUID(),
   code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
 const consent=await mf.dispatchFetch(origin+'/oauth/authorize?'+new URLSearchParams(params),{headers:identity})
 const flow=(await consent.text()).match(/name="flow" value="([^"]+)"/)?.[1]
 assert.ok(flow)
 const choices={flow,choice:'allow',site_0:'1',site_1:'1'}
 for(const i of [0,1])for(const name of Object.keys(modes))choices['tool_'+i+'_'+name]='1'
 const grant=await post('/oauth/authorize',choices,{...identity,Origin:origin},true)
 assert.equal(grant.status,303)
 const code=new URL(grant.headers.get('Location')).searchParams.get('code')
 const {access_token}=await (await post('/oauth/token',{client_id,redirect_uri:callback,resource,code_verifier,code,
   grant_type:'authorization_code'},{},true)).json()
 assert.ok(access_token)
 async function call(name,args){
   const reply=await post('/api/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}},
     {Authorization:'Bearer '+access_token})
   const {result}=await reply.json()
   const data=unpack(result)
   assert.ok(result&&!result.isError,name+' '+(data?.error||'invalid response'))
   return data
 }
 async function approve(index,op,reauth=false){
   assert.match(op,/^[0-9a-f-]{36}$/)
   const result=await instances.get(targets[index]).admin(`
     $_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
     $op='${op}';
     ${reauth?`Fixvibe\\v4_decide($op,'reauth',Fixvibe\\v4_review_nonce($op,'reauth'));
       $_POST['redirect_to']=Fixvibe\\v4_review_url($op);
       add_filter('send_auth_cookies','__return_false');
       add_action('set_logged_in_cookie',function($c){$_COOKIE[LOGGED_IN_COOKIE]=$c;});
       $p=wp_generate_password(24,true);wp_set_password($p,1);
       wp_signon(['user_login'=>get_userdata(1)->user_login,'user_password'=>$p],true);
       unset($_POST['redirect_to']);`:''}
     echo wp_json_encode(Fixvibe\\v4_decide($op,'approve',Fixvibe\\v4_review_nonce($op,'approve')));`)
   assert.equal(JSON.parse(result).status,'verified')
 }
 const read=()=>Promise.all(targets.map(site=>instances.get(site).admin("echo get_option('posts_per_page');")))
 const next=step=>call('fleet_continue',{job_id,step,request_id:randomUUID()})
 const job_id=randomUUID()
 assert.deepEqual((await call('fleet_status',{sites:targets})).sites.map(x=>x.site),targets)
 assert.deepEqual(await read(),['10','10'])
 const plan=await call('fleet_request',{request_id:job_id,sites:targets,posts_per_page:25})
 assert.equal(plan.status,'planned')
 const first=await next(1)
 assert.equal(first.status,'awaiting_approval')
 assert.deepEqual(await read(),['10','10'])
 await approve(0,first.children[0].ticket_id)
 assert.deepEqual(await read(),['25','10'])
 assert.equal((await call('fleet_progress',{job_id})).next_step,2)
 assert.equal((await next(2)).status,'planned')
 const second=await next(3)
 assert.equal(second.status,'awaiting_approval')
 assert.deepEqual(await read(),['25','10'])
 await approve(1,second.children[1].ticket_id)
 assert.deepEqual(await read(),['25','25'])
 const result=await call('fleet_progress',{job_id})
 assert.equal(result.status,'verified')
 for(const [index,row] of result.children.entries()){
   const undo=await call('operation_rollback',{site:row.site,original_id:row.request_id,request_id:randomUUID()})
   assert.equal(undo.status,'awaiting_approval')
   await approve(index,undo.operation_id,true)
   assert.deepEqual(await read(),index===0?['10','25']:['10','10'])
 }
 assert.deepEqual(grantChecks,[200,200,200,200])
})
