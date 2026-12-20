// Offline WordPress wp-admin + actual FIXVIBE form, JS and CSS. No live site.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {registry} from '../src/v4-catalog.js'

const {chromium}=createRequire(new URL('../qa/package.json',import.meta.url))('playwright')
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
async function run(browser,cookie,width){
 const context=await browser.newContext({viewport:{width,height:860},serviceWorkers:'block',proxy:{server:'http://127.0.0.1:9'}})
 const page=await context.newPage()
 const errors=[],dialogs=[]
 page.setDefaultTimeout(15000)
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
   if(url.pathname==='/wp-admin/admin.php'&&url.searchParams.get('page')==='fixvibe'){
    const headers={host,cookie,'content-type':req.headers()['content-type']||'application/x-www-form-urlencoded'}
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
   assert.equal(await profile.inputValue(),'read')
   assert.equal(await profile.locator('[value=public_v4]').count(),0)
   const checked=page.waitForNavigation({waitUntil:'load'})
   await policy.locator('button[name=fxv_gateway_test]').click()
   await checked
   assert.match(await policy.locator('[role=status]').innerText(),/درگاه/)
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
   await save('disable')
   assert.equal(dialogs.length,1,'disable confirmation required')
   assert.deepEqual(await state(),{epoch:2,tools:{},ttl:0})
   assert.equal(await profile.locator('[value=public_v4]').count(),0,'connect selector after disable')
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
 browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']})
 for(const width of [1340,390])await run(browser,cookie,width)
}finally{
 if(browser)await browser.close()
 php.exit(0)
}
