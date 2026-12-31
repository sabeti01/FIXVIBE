// Offline WordPress wp-admin + actual FIXVIBE form, JS and CSS. No live site.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {registry} from '../src/v4-catalog.js'
import {inspectReflow} from './zoom-reflow.mjs'

const engines=createRequire(new URL('../qa/package.json',import.meta.url))('playwright')
const {chromium}=engines
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:59}}))
const fixture=process.env.WP_FIXTURE
const host='fixture.test',origin='https://'+host
const pageURL=origin+'/wp-admin/admin.php?page=fixvibe'
const root=fileURLToPath(new URL('../',import.meta.url))
const start=`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='${host}';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_ADMIN',true);`
const load="require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';"
function copy(src,dst){
 php.mkdir(dst)
 for(const d of fs.readdirSync(src,{withFileTypes:true})){
  if(d.name==='wp-config.php')continue
  if(dst==='/wp/wp-content'&&!['plugins','themes','languages'].includes(d.name))continue
  if(dst==='/wp/wp-content/plugins'&&d.name!=='sqlite-database-integration')continue
  if(d.isDirectory())copy(src+'/'+d.name,dst+'/'+d.name)
  else php.writeFile(dst+'/'+d.name,fs.readFileSync(src+'/'+d.name))
 }
}
async function install(){
 copy(fixture,'/wp')
 copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
 const pkg=JSON.parse(fs.readFileSync(root+'package.json','utf8'))
 php.writeFile('/wp/wp-content/plugins/fixvibe/fixvibe-chatgpt.zip',fs.readFileSync(root+'dist/FIXVIBE-ChatGPT-'+pkg.version+'.zip'))
 php.mkdir('/wp/wp-content/mu-plugins')
 php.writeFile('/wp/wp-content/mu-plugins/onboarding-fixture.php',`<?php
 if(${process.env.FXV_PANEL_HOST==='1'?'true':'false'}){
   add_filter('fixvibe_public_services',static function($all,$site,$owner){
     return ['host'=>['site'=>$site,'owner'=>$owner,'origin'=>'https://operator.invalid',
       'tools'=>['host_wp_core','host_wp_plugins','host_wp_themes','host_wp_counts','host_wp_cache_flush'],
       'token'=>str_repeat('a',48)]];
   },10,3);
 }
 if(isset($_SERVER['HTTP_X_FIXTURE_PRIVATE'])){
     define('FIXVIBE_GATEWAY','https://private.test');
     if($_SERVER['HTTP_X_FIXTURE_PRIVATE']==='opt-in')define('FIXVIBE_PRIVATE_REVIEW_PAIRING',true);
 }
 add_filter('determine_locale',fn($locale)=>($_SERVER['HTTP_X_FIXTURE_LOCALE']??'')==='fa'?'fa_IR':'en_US');
 add_filter('pre_http_request',function($value,$args,$url){
     if(defined('Fixvibe\\CENTRAL_GATEWAY')&&$url===Fixvibe\\CENTRAL_GATEWAY.'/api/grant/check'){
        $body=json_decode($args['body'],true);
        if(($body['proof']??'')!=='panel-fixture')return new WP_Error('invalid');
        unset($body['proof']);
        return ['response'=>['code'=>200],'body'=>wp_json_encode($body+['valid'=>true]),'headers'=>[]];
     }
     $flag=$_SERVER['HTTP_X_FIXTURE_GATEWAY']??'';
     if(!in_array($flag,['ready','post','legacy','disabled','malformed','v5','classic','unknown','unreviewed'],true)||$url!==Fixvibe\\CENTRAL_GATEWAY.'/health')return $value;
     $options=$flag==='legacy'?[]:['profiles'=>['legacy','public_v4'],'revision'=>Fixvibe\\V4_REVISION,
       'form_handoff'=>$flag==='post','codex_loopback'=>$flag==='malformed'?'true':$flag!=='disabled'];
     if($flag==='classic')$options=array_merge($options,['version'=>'6.0.0-rc.2','revision'=>Fixvibe\\V6_CLASSIC,'review_rollout'=>true,'form_handoff'=>true]);
     if(in_array($flag,['v5','unknown','unreviewed'],true))$options=array_merge($options,[
       'version'=>'5.0.0-rc.3','revision'=>$flag==='unknown'?str_repeat('f',64):Fixvibe\\V6_PREVIOUS,
       'review_rollout'=>$flag!=='unreviewed','form_handoff'=>true]);
     return ['headers'=>[],'response'=>['code'=>200],'body'=>wp_json_encode([
       'service'=>'FIXVIBE Connect','mcp'=>Fixvibe\\CENTRAL_GATEWAY.'/api/mcp','ready'=>true]+$options)];
 },10,3);`)
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',`<?php
 define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
 define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);define('CONCATENATE_SCRIPTS',false);
 define('WP_HOME','${origin}');define('WP_SITEURL',WP_HOME);$table_prefix='panel_';require __DIR__.'/wp-settings.php';`)
 const r=await php.run({code:start+"define('WP_INSTALLING',true);"+load+`
 require_once ABSPATH.'wp-admin/includes/upgrade.php';
 wp_install('Policy fixture','owner','owner@example.org',false,'',wp_generate_password(24,true));
 wp_installing(false);wp_set_current_user(1);update_option('show_avatars',0);
 if(is_wp_error(activate_plugin('fixvibe/fixvibe.php')))exit(1);`})
 assert.equal(r.exitCode,0)
 // WordPress derives final cookie names from siteurl after installation.
 const session=await php.run({code:start+load+`
 $expires=time()+3600;$token=WP_Session_Tokens::get_instance(1)->create($expires);
 echo wp_json_encode([SECURE_AUTH_COOKIE.'='.wp_generate_auth_cookie(1,$expires,'secure_auth',$token),LOGGED_IN_COOKIE.'='.wp_generate_auth_cookie(1,$expires,'logged_in',$token)]);`})
 assert.equal(session.exitCode,0)
 return JSON.parse(session.text).join('; ')
}
async function state(reset=false){
 const r=await php.run({code:start+load+`
 if(${reset?'true':'false'})delete_option('fxv_v4_policies');
 $p=get_option('fxv_v4_policies',[])[1]??[];
 echo wp_json_encode(['epoch'=>$p['epoch']??0,'tools'=>(object)($p['tools']??[]),'ttl'=>max(0,($p['direct_until']??0)-time())]);`})
 return JSON.parse(r.text)
}
const mimes={'.css':'text/css','.js':'application/javascript','.png':'image/png','.gif':'image/gif','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.jpg':'image/jpeg'}
async function privateConsent(browser,cookie){
 const page=await browser.newPage()
 try{
   const loadForm=async value=>{
     const r=await php.run({scriptPath:'/wp/wp-admin/admin.php',relativeUri:'/wp-admin/admin.php?page=fixvibe',method:'GET',protocol:'https',headers:{host,cookie,'x-fixture-private':value}})
     assert.equal(r.httpStatusCode,200)
     return page.evaluate(html=>{
       const form=new DOMParser().parseFromString(html,'text/html').querySelector('#fxv-connect')
       return {params:new URLSearchParams(new FormData(form)).toString(),present:!!form.querySelector('[value=private_review]')}
     },r.text)
   }
   assert.equal((await loadForm('off')).present,false,'legacy gateway offers no management shortcut')
   const payload=await loadForm('opt-in')
   assert.equal(payload.present,true)
   const submit=(profile,consent,enabled='opt-in')=>{
     const body=new URLSearchParams(payload.params)
     body.set('fxv_profile',profile)
     if(consent)body.set('fxv_management','1')
     return php.run({scriptPath:'/wp/wp-admin/admin-post.php',relativeUri:'/wp-admin/admin-post.php',method:'POST',protocol:'https',
       headers:{host,cookie,'x-fixture-private':enabled,'content-type':'application/x-www-form-urlencoded'},body:Buffer.from(body.toString())})
   }
   assert.equal((await submit('private_review',false)).httpStatusCode,403,'private management requires explicit consent')
   assert.equal((await submit('private_review',true,'off')).httpStatusCode,403,'server-side opt-in required')
   for(const [profile,want] of [['content','content'],['private_review','review']]){
     const r=await submit(profile,true)
     assert.equal(r.httpStatusCode,303)
     const url=new URL(String(r.headers.location))
     assert.equal(url.origin,'https://private.test')
     const t=url.hash.split('.')
     assert.ok(/^[a-f0-9]{32}$/.test(t[2])&&/^[a-f0-9]{48}$/.test(t[3]))
     const check=await php.run({code:start+"$_SERVER['HTTP_X_FIXTURE_PRIVATE']='opt-in';"+load+`
       $req=new WP_REST_Request('POST','/fixvibe/v1/pair');
       $req->set_header('x-fx-id','${t[2]}');$req->set_header('x-fx-code','${t[3]}');
       $r=Fixvibe\\redeem($req);
       if(is_wp_error($r))exit(1);
       $keys=get_option('fxv_keys');$key=end($keys);
       if(!empty($key['quick'])||$key['mode']!=='review')exit(2);
       echo Fixvibe\\management($key)?'review':'content';
       delete_option('fxv_keys');`})
     assert.equal(check.exitCode,0)
     assert.equal(check.text,want)
   }
   console.log('PASS Private gateway opt-in, explicit approval, content-only default and management restricted to review')
 }finally{await page.close()}
}
async function run(browser,cookie,width,layoutLanguage){
 const lang=layoutLanguage||(width===390?'fa':'en')
 const context=await browser.newContext({viewport:{width,height:860},serviceWorkers:'block',proxy:{server:'http://127.0.0.1:9'}})
 const page=await context.newPage()
 const errors=[],dialogs=[]
 page.setDefaultTimeout(15000)
 // Each full admin navigation boots an isolated WordPress instance in WASM.
 page.setDefaultNavigationTimeout(60000)
 page.on('pageerror',e=>errors.push(e))
 page.on('dialog',async d=>{dialogs.push(d.message());await d.accept()})
 const policy=page.locator('#fxv-permissions')
 const profile=page.locator('select[name="fxv_profile"]')
 const rows=policy.locator('.v4grid [data-topic]')
 const field=name=>policy.locator('select[name="fxv_tool['+name+']"]')
 const apply=mode=>policy.locator('[data-set="'+mode+'"]').click()
 const save=async value=>{
   const nav=page.waitForNavigation({waitUntil:'load'})
   await policy.locator('button[name=fxv_permissions][value='+value+']').click()
   await nav
   await policy.locator('[role=status]').waitFor()
 }
 const geometry=async()=>{
   await page.evaluate(()=>document.fonts.ready)
   const result=await page.evaluate(()=>{
     const bad=[]
     for(const sel of ['html','#fxv','#fxv-permissions','.v4controls','.v4grid','#fxv-permissions button','#fxv-permissions label:not([hidden])']){
       for(const el of document.querySelectorAll(sel)){
         if(el.scrollWidth>el.clientWidth+1&&el.clientWidth)bad.push([sel,el.scrollWidth,el.clientWidth])
       }
     }
     return bad
   })
   assert.deepEqual(result,[],'horizontal overflow at '+width+'px '+JSON.stringify(result))
 }
 await context.route('**/*',async route=>{
  try{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin)return await route.abort()
    if(url.pathname==='/wp-json/fixvibe/v1/mcp'||url.searchParams.get('rest_route')==='/fixvibe/v1/mcp'){
     assert.equal(req.method(),'GET')
     assert.equal((await req.allHeaders()).cookie,undefined)
     return route.fulfill({status:405,headers:{Allow:'POST'},contentType:'application/json',body:'null'})
    }
   if(url.pathname==='/wp-admin/admin-ajax.php'&&req.method()==='POST'&&new URLSearchParams(req.postData()).get('action')==='fxv_diagnose'){
     const r=await php.run({scriptPath:'/wp/wp-admin/admin-ajax.php',relativeUri:url.pathname,method:'POST',protocol:'https',
       headers:{host,cookie,'x-fixture-locale':lang,'x-fixture-gateway':'ready','content-type':req.headers()['content-type']},body:req.postDataBuffer()})
     assert.equal(r.httpStatusCode,200)
     assert.equal(JSON.parse(r.text).data.code,'ready')
     return route.fulfill({contentType:'application/json',body:r.text})
   }
   if(url.pathname==='/wp-admin/admin-post.php'&&req.method()==='POST'){
    const r=await php.run({scriptPath:'/wp/wp-admin/admin-post.php',relativeUri:url.pathname,method:'POST',protocol:'https',
     headers:{host,cookie,'content-type':req.headers()['content-type']},body:req.postDataBuffer()})
    assert.equal(r.httpStatusCode,303,'approval form redirect')
    assert.equal(new URL(String(r.headers.location)).origin,origin)
    // Playwright routes only the first URL in a redirect chain. Follow the
    // verified 303 in the offline PHP transport, without a synthetic interim
    // HTML page (which breaks wp-admin's cross-document view transitions).
    const target=new URL(String(r.headers.location))
    assert.equal(target.pathname,'/wp-admin/admin.php')
    assert.equal(target.searchParams.get('page'),'fixvibe')
    const next=await php.run({scriptPath:'/wp/wp-admin/admin.php',relativeUri:target.pathname+target.search,
      method:'GET',protocol:'https',headers:{host,cookie,'x-fixture-locale':lang}})
    assert.equal(next.httpStatusCode,200)
    assert.ok(next.text.includes('id="fxv-permissions"'))
    const setURL='<script>history.replaceState(null,"",'+JSON.stringify(target.href).replaceAll('<','\\u003c')+')</script>'
    return await route.fulfill({contentType:'text/html; charset=utf-8',body:next.text.replace('<head>',()=>'<head>'+setURL)})
   }
   if(url.pathname==='/wp-admin/admin.php'&&url.searchParams.get('page')==='fixvibe'){
    const headers={host,cookie,'x-fixture-locale':lang,'content-type':req.headers()['content-type']||'application/x-www-form-urlencoded'}
    const r=await php.run({scriptPath:'/wp/wp-admin/admin.php',relativeUri:url.pathname+url.search,method:req.method(),protocol:'https',headers,body:req.postDataBuffer()||undefined})
    assert.equal(r.httpStatusCode,200,'WordPress administrator page response '+String(r.headers.location||'').split('?')[0])
    assert.ok(r.text.includes('id="fxv-permissions"'),'missing WordPress settings')
    return await route.fulfill({contentType:'text/html; charset=utf-8',body:r.text})
   }
   const type=mimes[path.extname(url.pathname)]
   if(type&&/^\/(?:wp-includes|wp-admin|wp-content\/plugins\/fixvibe)\/[a-zA-Z0-9._\/-]+$/.test(url.pathname)&&!url.pathname.includes('..')){
    return await route.fulfill({contentType:type,body:Buffer.from(php.readFileAsBuffer('/wp'+url.pathname))})
   }
   await route.fulfill({status:204,body:''})
  }catch(e){errors.push(e);await route.abort().catch(()=>{})}
 })
 try{
   await state(true)
   await page.goto(pageURL)
   await policy.waitFor()
   if(process.env.FXV_PANEL_HOST==='1'){
     if(!await policy.locator('[data-host-start]').isVisible())await policy.locator(':scope > summary').press('Enter')
     await policy.locator('input[name=fxv_confirm]').check()
     await policy.locator('[data-host-start]').click()
     for(const key of ['core','plugins','themes','counts'])assert.equal(await field('host_wp_'+key).inputValue(),'read')
     assert.equal(await field('host_wp_cache_flush').inputValue(),'off')
     assert.equal(await policy.locator('input[name=fxv_confirm]').isChecked(),false)
     await field('host_wp_core').selectOption('off')
     await policy.locator('[data-host-start]').click()
     assert.equal(await field('host_wp_core').inputValue(),'off')
     assert.deepEqual(await state(),{epoch:0,tools:{},ttl:0})
     await geometry()
     console.log('PASS WP-CLI selection honors manual exceptions, excludes flush and cannot save at '+width+'px')
     return
   }
   assert.equal(await policy.locator('[data-host-start]').count(),0)
   if(layoutLanguage){
     assert.equal(await page.locator('#fxv').getAttribute('lang'),lang)
     assert.equal(await page.locator('#fxv').getAttribute('dir'),lang==='fa'?'rtl':'ltr')
     await page.locator('.fxv-diag summary').press('Enter')
     await page.locator('#fxv-probe').waitFor({state:'visible'})
     await policy.locator(':scope > summary').press('Enter')
     await rows.first().waitFor({state:'visible'})
     if(process.env.FXV_REFLOW==='1')await inspectReflow(page,'panel',lang,'#fxv-launch button')
     for(const viewport of [1340,768,390]){
       await page.setViewportSize({width:viewport,height:860})
       await geometry()
       const buttons=page.locator('#fxv-launch button:visible')
       assert.equal(await buttons.count(),2)
       await buttons.first().focus()
       await page.keyboard.press('Tab')
       assert.equal(await buttons.last().evaluate(b=>b===document.activeElement),true)
       console.log('PASS layout + keyboard',browser.browserType().name(),lang,viewport)
     }
     return
   }
   await page.locator('.fxv-diag summary').click()
   await page.locator('#fxv-probe').press('Enter')
   await page.locator('#fxv-gateway-result').filter({hasText:/site key|کلید/}).waitFor({timeout:15000})
   await page.locator('#fxv-probe-result').filter({hasText:/REST route available|مسیر REST فعال/}).waitFor({timeout:5000})
   await page.locator('.fxv-diag summary').click()
   assert.equal(await profile.inputValue(),'read')
   assert.equal(await page.locator('#fxv').getAttribute('lang'),lang)
   assert.equal(await page.locator('#fxv').getAttribute('dir'),lang==='fa'?'rtl':'ltr')
   assert.equal(await page.locator('#endpoint').isVisible(),false)
   assert.equal(await page.locator('#fxv-connect button[name=fxv_client]').count(),2)
   assert.equal(await page.locator('#fxv-consent').isVisible(),false)
   if(process.env.FXV_PANEL_CAPTURE){
     await page.evaluate(()=>document.fonts.ready)
     await page.screenshot({path:path.join(process.env.FXV_PANEL_CAPTURE,'onboarding-'+width+'.png')})
   }
   const connect=async(client,ready=false,selector='#fxv-connect')=>{
     const body=await page.locator(selector).evaluate(f=>new URLSearchParams(new FormData(f)).toString())
     return php.run({scriptPath:'/wp/wp-admin/admin-post.php',relativeUri:'/wp-admin/admin-post.php',method:'POST',protocol:'https',
       headers:{host,cookie,'content-type':'application/x-www-form-urlencoded','x-fixture-locale':lang,'x-fixture-gateway':typeof ready==='string'?ready:ready?'ready':'offline'},
       body:Buffer.from(body+'&fxv_client='+client)})
   }
   const checkHandoff=async(response,client,profile)=>{
     assert.equal(response.httpStatusCode,200,'compatible gateway negotiates POST')
     assert.ok(!response.headers.location,'sensitive handoff uses no redirect')
     const check=await page.evaluate(({html,client,profile})=>{
       const doc=new DOMParser().parseFromString(html,'text/html')
       const f=doc.querySelector('form')
       return f?.method==='post'&&f.action==='https://fixvibe-connect.fixam01.chatgpt.site/handoff'
         &&f.elements.ticket?.value.startsWith('FX2.')&&f.elements.profile?.value===profile
         &&f.elements.client?.value===client&&f.elements.lang?.value===document.querySelector('#fxv').lang
     },{html:response.text,client,profile})
     assert.equal(check,true,'gateway receives ticket and exact client hints in the POST form')
   }
   const ticketCount=async()=>Number((await php.run({code:start+load+`
     global $wpdb;
     echo $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like('fxv_pair_').'%'));`})).text)
   assert.equal(await page.locator('#fxv-launch button:visible').count(),2)
   assert.equal(await page.locator('#fxv-connect').isVisible(),false)
   const selectedClient=lang==='fa'?'chatgpt':'codex'
   const guide=page.locator('#fxv-web-setup')
   await guide.locator('summary').click()
   assert.equal(await guide.locator('#fxv-endpoint').inputValue(),'https://fixvibe-connect.fixam01.chatgpt.site/api/mcp')
   assert.equal(await guide.locator('#fxv-plugin-download').getAttribute('href'),origin+'/wp-content/plugins/fixvibe/fixvibe-chatgpt.zip')
   assert.equal(await guide.locator('a[target="_blank"]').getAttribute('href'),'https://chatgpt.com/plugins')
   await guide.locator('#fxv-copy-endpoint').click()
   await guide.locator('#fxv-copy-result').filter({hasText:/copied|selected|کپی/}).waitFor()
   await geometry()
   await guide.locator('summary').click()
   const count=await ticketCount()
   for(const flag of ['unknown','unreviewed','disabled','offline']){
     const client=flag==='disabled'?'codex':selectedClient
     assert.equal((await connect(client,flag,'#fxv-launch')).httpStatusCode,503,flag)
   }
   assert.equal(await ticketCount(),count)
   assert.deepEqual(await state(),{epoch:0,tools:{},ttl:0})
   await checkHandoff(await connect(selectedClient,'v5','#fxv-launch'),selectedClient,'public_v4')
   const compat=await state()
   assert.equal(compat.tools.draft_create,'review')
   assert.equal(compat.tools.site_info,'read')
   assert.ok(!Object.keys(compat.tools).some(n=>n.startsWith('php_draft_')))
   assert.ok(!Object.values(compat.tools).includes('direct_low_risk'))
   await state(true)
   console.log('PASS '+lang+' first-use ZIP guide, safe v5 handoff, unknown contract and disabled service denied')
   await checkHandoff(await connect(selectedClient,'classic','#fxv-launch'),selectedClient,'public_v4')
   const classic=await state()
   assert.equal(classic.tools.php_draft_patch,'review')
   assert.ok(!classic.tools.php_project_batch&&!classic.tools.php_project_request)
   await state(true)
   await checkHandoff(await connect(selectedClient,'post','#fxv-launch'),selectedClient,'public_v4')
   const quick=await state()
   assert.equal((await connect(selectedClient,'v5','#fxv-launch')).httpStatusCode,403)
   assert.deepEqual(await state(),quick)
   assert.equal(quick.tools.php_draft_request,'review')
   assert.equal(quick.tools.php_draft_patch,'review')
   assert.ok(!quick.tools.member_role&&!quick.tools.settings_patch)
   assert.equal((await connect(selectedClient,'post','#fxv-launch')).httpStatusCode,403)
   await state(true)
   // The form requests above run in the PHP fixture without a browser
   // navigation. Reuse the fresh form after restoring the same initial state.
   await page.locator('#fxv-custom summary').first().click()
   console.log('PASS T60 fresh one-button handoff, no direct writes, stale grant refused')
   const initialCount=await ticketCount()
   for(const flag of ['legacy','malformed','disabled','offline']){
     assert.equal((await connect('codex',flag)).httpStatusCode,503,'unsupported Codex gateway '+flag)
   }
   assert.equal(await ticketCount(),initialCount,'reject unsupported Codex before issuing tickets')
   const chat=await connect('chatgpt','legacy')
   assert.equal(chat.httpStatusCode,303,'one-click read connection')
   assert.ok(String(chat.headers.location).endsWith('&profile=read&client=chatgpt&lang='+lang))
   await checkHandoff(await connect('chatgpt','post'),'chatgpt','read')
   await profile.selectOption('content')
   await checkHandoff(await connect('codex','post'),'codex','content')
   await profile.selectOption('v4_review')
   assert.equal(await page.locator('#fxv-consent').isVisible(),true)
   assert.equal((await connect('codex',true)).httpStatusCode,403,'missing management consent')
   await page.locator('#fxv-connect [name=fxv_management]').check()
   assert.equal((await connect('codex')).httpStatusCode,503,'no shortcut on incompatible gateway')
   assert.equal((await connect('codex','disabled')).httpStatusCode,503,'Codex gate precedes saving v4 permissions')
   assert.deepEqual(await state(),{epoch:0,tools:{},ttl:0})
   await page.locator('.fxv-full > summary').click()
   assert.equal((await connect('codex',true,'.fxv-full form')).httpStatusCode,403,'quick management requires consent')
   await page.locator('.fxv-full [name=fxv_management]').check()
   await geometry()
   const codex=await connect('codex',true,'.fxv-full form')
   assert.equal(codex.httpStatusCode,303,'one-click reviewed Codex connection')
   assert.ok(String(codex.headers.location).endsWith('&profile=public_v4&client=codex&lang='+lang))
   const grant=await state()
   assert.ok(grant.tools.site_info==='read'&&grant.tools.draft_create==='review')
   assert.ok(!Object.values(grant.tools).includes('direct_low_risk')&&!grant.tools.plugin_activate)
   assert.equal((await connect('codex',true)).httpStatusCode,403,'stale form cannot replace existing policy')
   assert.deepEqual(await state(),grant)
   await page.goto(pageURL)
   assert.equal(await profile.inputValue(),'public_v4')
   await checkHandoff(await connect('codex','post'),'codex','public_v4')
   const t=new URLSearchParams(new URL(String(codex.headers.location)).hash.slice(1)).get('pair').split('.')
   assert.ok(/^[a-f0-9]{32}$/.test(t[2])&&/^[a-f0-9]{48}$/.test(t[3]))
   const redeem=await php.run({code:start+load+`
     $req=new WP_REST_Request('POST','/fixvibe/v1/pair');
     $req->set_header('x-fx-id','${t[2]}');$req->set_header('x-fx-code','${t[3]}');
     $result=Fixvibe\\redeem($req);
     echo is_wp_error($result)?'failed':$result->get_status();`})
   assert.equal(redeem.text,'200')
   await page.goto(pageURL)
   assert.equal(await page.locator('#fxv-connect').isVisible(),false,'reuse before pairing')
   const links=await page.locator('.fxv-resume').evaluateAll(all=>all.map(a=>a.href))
   const resume=new URLSearchParams(new URL(links[0]).hash.slice(1)).get('resume')
   assert.match(resume,/^[a-f0-9]{64}$/)
   assert.deepEqual(links,['chatgpt','codex'].map(c=>'https://fixvibe-connect.fixam01.chatgpt.site/#client='+c+'&lang='+lang+'&resume='+resume))
   await geometry()
   const stale=await php.run({code:start+load+`
     wp_set_current_user(1);
     Fixvibe\\v4_set_policy(['site_info'=>'read'],0,1);
     echo 'saved';`})
   assert.equal(stale.text,'saved')
   assert.equal((await connect('codex',true)).httpStatusCode,403,'changed saved policy invalidates consent nonce')
   await page.goto(pageURL)
   assert.equal(await page.locator('.fxv-resume').count(),0,'stale permission must not show resume')
   assert.equal(await page.locator('#fxv-connect').isVisible(),true)
   // A previous installation with the same admin must neither silently
   // inherit new tools nor get stranded in the legacy profile selector.
   const prior=await php.run({code:start+load+`
     $p=get_option('fxv_v4_policies');
     $p[1]['revision']=Fixvibe\\V6_PREVIOUS;
     update_option('fxv_v4_policies',$p);
     echo 'previous';`})
   assert.equal(prior.text,'previous')
   await page.goto(pageURL)
   const notice=page.locator('#fxv-access-state')
   assert.equal(await notice.getAttribute('data-state'),'previous')
   assert.equal(await profile.inputValue(),'public_v4')
   assert.deepEqual((await state()).tools,{site_info:'read'})
   const move=await php.run({code:start+load+`
     $local=get_option('fxv_v4_installation');
     $local['location']['site']='previous.example.invalid';
     update_option('fxv_v4_installation',$local);
     echo 'moved';`})
   assert.equal(move.text,'moved')
   const before=await state()
   assert.equal((await connect('codex','post')).httpStatusCode,403,'old form after site move')
   await page.goto(pageURL)
   assert.equal(await notice.getAttribute('data-state'),'moved')
   assert.ok((await notice.textContent()).includes(host))
   assert.equal(await page.locator('.fxv-resume,#fxv-launch').count(),0)
   assert.equal(await profile.locator('[value=public_v4]').count(),0)
   assert.equal(await profile.isVisible(),false,'legacy profiles need a separate choice during recovery')
   assert.equal(await policy.locator('a[href="#fxv-connect"]').count(),0)
   await notice.locator('a[href="#fxv-permissions"]').click()
   assert.equal(await rows.first().isVisible(),true)
   assert.deepEqual(await state(),before,'reviewing does not save')
   assert.equal(await field('php_project_request').inputValue(),'off')
   assert.equal(await policy.locator('[name=fxv_confirm]').isChecked(),false)
   await geometry()
   await apply('review')
   assert.equal(await field('php_project_batch').inputValue(),'review')
   await save('save')
   assert.deepEqual(await state(),before,'no consent after site move')
   await apply('review')
   await policy.locator('[name=fxv_confirm]').check()
   await save('save')
   assert.equal(await notice.getAttribute('data-state'),'saved')
   await policy.locator('a[href="#fxv-connect"]').click()
   assert.equal(await profile.isVisible(),true)
   assert.equal(await page.locator('.fxv-resume').count(),0,'a new policy is not a new account grant')
   assert.equal(await profile.inputValue(),'public_v4')
   const after=await state()
   assert.equal(after.epoch,before.epoch+1)
   assert.equal(after.tools.php_project_batch,'review')
   assert.equal(after.ttl,0)
   assert.ok(!Object.values(after.tools).includes('direct_low_risk'))
   for(const client of ['chatgpt','codex'])await checkHandoff(await connect(client,'post'),client,'public_v4')
   console.log('PASS moved site and older policy recovery, explicit review, separate handoff for both clients at '+width+'px')
   await php.run({code:start+load+"delete_option('fxv_keys');"})
   await state(true)
   await page.goto(pageURL)
   await geometry()
   await policy.locator(':scope > summary').click()
   assert.equal(await profile.locator('[value=public_v4]').count(),0)
   const checked=page.waitForNavigation({waitUntil:'load'})
   await policy.locator('button[name=fxv_gateway_test]').click()
   await checked
   assert.match(await policy.locator('[role=status]').innerText(),/درگاه|gateway/i)
   assert.equal(await policy.locator('[role=status].fxv-warning').count(),1)
   assert.deepEqual(await state(),{epoch:0,tools:{},ttl:0},'preflight cannot save policy')
   assert.equal(await profile.locator('[value=public_v4]').count(),0)
   assert.equal(await rows.count(),Object.keys(registry).length)
   const values=()=>rows.evaluateAll(elements=>Object.fromEntries(elements.map(row=>{
     const select=row.querySelector('select')
     return [select.name.slice(9,-1),{value:select.value,disabled:select.disabled}]
   })))
   const initial=await values()
   assert.deepEqual(Object.keys(initial).sort(),Object.keys(registry).sort())
   assert.deepEqual(Object.keys(initial).filter(k=>initial[k].value!=='off').sort(),['capabilities','operation_status','read_content','site_info'])
   assert.ok(initial.plugin_activate.disabled&&initial.shop_edit.disabled)
   for(const profileName of ['developer','design','content']){
     await policy.locator('[data-work-profile="'+profileName+'"]').click()
     const proposed=await values()
     assert.equal(proposed.draft_create.value,'review')
     assert.equal(proposed.php_project_request.value,profileName==='developer'&&!initial.php_project_request.disabled?'review':'off')
     assert.equal(proposed.member_role.value,'off')
     assert.equal(proposed.plugin_activate.value,'off')
     assert.equal(proposed.host_wp_core.value,'off')
     assert.ok(Object.values(proposed).every(f=>f.value!=='direct_low_risk'))
     assert.equal(await policy.locator('[name=fxv_minutes]').inputValue(),'0')
     assert.equal(await policy.locator('[name=fxv_confirm]').isChecked(),false)
   }
   await policy.locator('[data-work-reset]').click()
   assert.deepEqual(await values(),initial)
   assert.deepEqual(await state(),{epoch:0,tools:{},ttl:0})
   await policy.locator('[data-editorial-start]').click()
   const selection=await values()
   assert.deepEqual(Object.keys(initial).filter(k=>selection[k].value!==initial[k].value).sort(),['operation_rollback','post_revise','post_summary'])
   assert.equal(selection.post_revise.value,'review')
   assert.equal(await policy.locator('input[name=fxv_confirm]').isChecked(),false)
   assert.ok(await policy.locator('[data-editorial-note]').innerText())
   for(const [name,reason] of [['host_snapshot','bound_host'],['visual_check','bound_qa'],['plugin_patch','approved_plugin_assets'],['plugin_activate','independent_recovery']]){
     assert.equal(await field(name).isDisabled(),true)
     assert.equal(await field(name).getAttribute('data-blocked-by'),reason,name)
   }
   assert.equal(await policy.locator('option[value=direct_low_risk]').count(),1)
   await geometry()
   if(process.env.FXV_PANEL_CAPTURE){
    await policy.scrollIntoViewIfNeeded()
    await page.screenshot({path:path.join(process.env.FXV_PANEL_CAPTURE,'v4-panel-'+width+'.png')})
   }
   const search=policy.locator('[type=search]'),domain=policy.locator('select[data-domain]')
   await search.fill('draft_create')
   assert.equal(await policy.locator('.v4grid [data-topic]:visible').count(),1)
   await apply('review')
   assert.equal(await field('draft_create').inputValue(),'review')
   assert.equal(await field('member_role').inputValue(),'off')
   await search.fill('')
   await domain.selectOption('users')
   const filtered=await rows.evaluateAll(items=>items.filter(item=>item.getBoundingClientRect().height>0).map(item=>item.dataset.topic))
   assert.ok(filtered.length&&filtered.every(t=>t==='users'))
   await apply('review')
   assert.equal(await field('member_role').inputValue(),'review')
   await field('member_role').selectOption('off')
   await apply('review')
   assert.equal(await field('member_role').inputValue(),'off')
   await domain.selectOption('')
   assert.equal(await policy.locator('.v4grid [data-topic]:visible').count(),Object.keys(registry).length)
   await apply('read')
   assert.equal(await field('draft_create').inputValue(),'off')
   await apply('review')
   assert.equal(await field('draft_create').inputValue(),'review')
   assert.equal(await field('member_role').inputValue(),'off')
   await save('save')
   assert.equal((await state()).epoch,0,'explicit confirmation required')
   await apply('review')
   await field('member_role').selectOption('off')
   await field('draft_create').selectOption('direct_low_risk')
   await policy.locator('[name=fxv_minutes]').selectOption('15')
   await policy.locator('[name=fxv_confirm]').check()
   await save('save')
   assert.equal(dialogs.length,0,'save should not trigger revoke prompt')
   const persisted=await state()
   const expected=Object.fromEntries(Object.entries(initial).filter(([k,v])=>!v.disabled&&k!=='member_role').map(([k])=>[k,k==='draft_create'?'direct_low_risk':registry[k].min_risk==='R0'?'read':'review']))
   assert.equal(persisted.epoch,1)
   assert.deepEqual(persisted.tools,expected)
   assert.ok(persisted.ttl>0&&persisted.ttl<=900)
   assert.equal(await profile.inputValue(),'public_v4','connect selector after save')
   await geometry()
   const proposal=await php.run({code:start+load+`
     wp_set_current_user(1);Fixvibe\\v4_ledger_install();
     $kid='abcdef0123456789';
     $key=['name'=>'Panel fixture','user'=>1,'until'=>time()+3600,'mode'=>'review','central'=>true,
        'product'=>true,'hash'=>hash('sha256','example'),'profile'=>'public_v4','v4'=>Fixvibe\\v4_current_policy(1)];
     update_option('fxv_keys',[$kid=>$key],false);
     $ctx=['actor'=>hash('sha256','panel'),'grant'=>wp_generate_uuid4(),'proof'=>'panel-fixture','direct'=>false];
     $r=Fixvibe\\v4_submit('draft_create',['type'=>'post','title'=>'Test session','content'=>'Sample'],$kid,$key,wp_generate_uuid4(),$ctx);
     echo $r['operation_id'];`})
   assert.match(proposal.text,/^[0-9a-f-]{36}$/)
   await page.goto(pageURL+'&fxv_check='+proposal.text)
   const session=page.locator('#fxv-review-v4 details[open] details'+(width===390?'.fxv-continuous':':not(.fxv-continuous)'))
   await session.locator('summary').click()
   assert.equal(await session.locator('input:checked').count(),0)
   assert.equal(await session.locator('[value="member_role"]').count(),0)
   await session.locator('[value="draft_create"]').check()
   await session.locator('button').click()
   const stop=page.locator(width===390?'form:has(input[value=end_drafts]) button':'form:has(input[value=end_session]) button')
   await stop.waitFor()
   assert.equal(await page.locator('section[role=status]').filter({hasText:'Panel fixture'}).count(),1)
   await geometry()
   await Promise.all([page.waitForNavigation({waitUntil:'load'}),stop.click()])
   assert.equal(new URL(page.url()).pathname,'/wp-admin/admin.php')
   assert.equal(await stop.count(),0)
   const postProposal=await php.run({code:start+load+`
     wp_set_current_user(1);
     $kid='abcdef0123456789';
     $key=Fixvibe\\raw_option('fxv_keys')[$kid];
     $ctx=['actor'=>hash('sha256','panel'),'grant'=>wp_generate_uuid4(),'proof'=>'panel-fixture','direct'=>false];
     $article=wp_insert_post(['post_type'=>'post','post_status'=>'publish','post_title'=>'Panel article','post_content'=>'Original']);
     $view=Fixvibe\\v4_post_summary($article);
     $r=Fixvibe\\v4_submit('post_revise',['id'=>$article,'sha256'=>$view['sha256'],'input'=>['title'=>'Panel title']],$kid,$key,wp_generate_uuid4(),$ctx);
     echo $r['operation_id'];`})
   assert.match(postProposal.text,/^[0-9a-f-]{36}$/)
   await page.goto(pageURL+'&fxv_check='+postProposal.text)
   const recurring=page.locator('#fxv-review-v4 details[open] details.fxv-routine')
   await recurring.locator('summary').click()
   assert.equal(await recurring.locator('input:checked').count(),0)
   assert.equal(await recurring.locator('[value="member_role"],[value="php_project_batch"],[value="settings_patch"]').count(),0)
   await recurring.locator('[value="post_revise"]').check()
   await geometry()
   await Promise.all([page.waitForNavigation({waitUntil:'load'}),recurring.locator('button').click()])
   const revoke=page.locator('form:has(input[value=end_routine]) button')
   await revoke.waitFor()
   await geometry()
   await Promise.all([page.waitForNavigation({waitUntil:'load'}),revoke.click()])
   assert.equal(await revoke.count(),0)
   console.log('PASS saved editorial access initially unchecked, explicit choice and revoke at '+width+'px')
   const check=await php.run({code:start+load+`
     echo (get_option('fxv_routines_1')||get_option('fxv_session_1')||get_option('fxv_draft_rules_1'))?'active':'stopped';
     delete_option('fxv_keys');`})
   assert.equal(check.text,'stopped')
   console.log('PASS session consent and immediate stop in WordPress at '+width+'px')
   await policy.locator(':scope > summary').click()
   await save('disable')
   assert.equal(dialogs.length,1,'disable confirmation required')
   assert.deepEqual(await state(),{epoch:2,tools:{},ttl:0})
   assert.equal(await profile.locator('[value=public_v4]').count(),0,'connect selector after disable')
   assert.equal(await notice.getAttribute('data-state'),'disabled')
   assert.equal(await page.locator('#fxv-launch').count(),0)
   assert.equal(await profile.inputValue(),'read')
   await geometry()
   console.log('PASS Chromium '+width+'px, real WordPress admin defaults, filter, manual exception, explicit consent, stored policy, disable and no horizontal overflow')
 }finally{
   await context.close()
   if(errors.length)throw errors[0]
 }
}
let browser
try{
 const cookie=await install()
 if(process.env.FXV_PANEL_LAYOUT==='1'){
   for(const name of (process.env.BROWSERS||'chromium,firefox,webkit').split(',')){
     browser=await engines[name].launch({executablePath:name==='chromium'?process.env.CHROME:undefined})
     for(const lang of ['en','fa'])await run(browser,cookie,1340,lang)
     await browser.close();browser=null
   }
 }else{
   browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
   await privateConsent(browser,cookie)
   for(const width of [1340,768,390])await run(browser,cookie,width)
 }
}finally{
 if(browser)await browser.close()
 php.exit(0)
}
