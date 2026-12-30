// Isolated WordPress + SQLite. Intercept only the central live-grant check.
import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const routine=process.argv.includes('--routine')
const drafts=process.argv.includes('--drafts')
const adminRisk=process.argv.includes('--admin-risk')
const volume=process.argv.includes('--volume')?1000:22
const seconds=process.argv.includes('--elapsed')?960:0
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:57}}))
function copy(src,dst){
 php.mkdir(dst)
 for(const d of fs.readdirSync(src,{withFileTypes:true})){
   if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue
   const f=src+'/'+d.name,t=dst+'/'+d.name
   if(d.isDirectory())copy(f,t)
   else php.writeFile(t,fs.readFileSync(f))
 }
}
try{
 copy(process.env.WP_FIXTURE,'/wp')
 copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',`<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='fxvtest_';require __DIR__.'/wp-settings.php';`)
 const fixture=fs.readFileSync(root+'php-tests/'+(routine?'v7-routines':adminRisk?'v5-admin-risk':drafts?'v5-drafts':'v4-ledger')+'.txt','utf8')
 const parts=routine&&seconds?fixture.split('// RESUME7'):adminRisk?fixture.split('// ADMIN_CHECKPOINT'):seconds&&drafts?fixture.split('// ELAPSED_CHECKPOINT'):[fixture]
 let r=await php.run({code:`<?php
namespace Fixvibe;
define('FXV_COUNT',${volume});define('FXV_SECONDS',${seconds});
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_INSTALLING',true);define('WP_ADMIN',${!adminRisk});${adminRisk?"define('REST_REQUEST',true);":''}require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
$fixture_password=wp_generate_password(24,true);
wp_install('Ledger','owner','a@example.org',false,'',$fixture_password);wp_installing(false);wp_set_current_user(1);
require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';
`+parts[0]})
 if(adminRisk){
  console.log(r.text)
  if(r.errors||r.exitCode!==0||!r.text.includes('PASS REST setup'))throw Error(r.errors||'missing R1 setup')
  r=await php.run({code:`<?php
namespace Fixvibe;
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/wp-admin/admin-post.php';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';wp_set_current_user(1);
require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';
`+fixture.slice(0,fixture.indexOf('// REST_SETUP'))+parts[1]})
 }else if(routine&&parts.length===2){
  console.log(r.text)
  if(r.errors||r.exitCode!==0||!r.text.includes('through 50'))throw Error(r.errors||'missing setup')
  console.log('Waiting',seconds,'seconds, started',new Date().toISOString())
  await new Promise(resolve=>setTimeout(resolve,seconds*1000))
  r=await php.run({code:`<?php
namespace Fixvibe;
define('FXV_SECONDS',${seconds});
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';wp_set_current_user(1);
require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';
`+fixture.split('// SETUP7')[0]+parts[1]})
 }else if(parts.length===2){
  if(r.errors||r.exitCode!==0||!r.text.includes('PASS readback 21'))throw Error(r.errors||'missing setup')
  console.log(r.text,'Waiting',seconds,'seconds before a new WordPress request',new Date().toISOString())
  await new Promise(resolve=>setTimeout(resolve,seconds*1000))
  r=await php.run({code:`<?php
namespace Fixvibe;
define('FXV_SECONDS',${seconds});
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';wp_set_current_user(1);
require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';
`+fixture.slice(0,fixture.indexOf('v4_ledger_install();'))+fixture.slice(fixture.indexOf("add_filter('pre_http_request'"),fixture.indexOf('$first=grant5();'))+`
[$kid,$key,$actor,$scope5,$g,$time5]=get_option('fixture5_resume');
$online=true;
`+parts[1]})
 }
 console.log(r.text)
 if(r.errors||!r.text.includes('PASS ledger complete'))throw Error(r.errors||'Missing end marker')
}finally{php.exit(0)}
