// Isolated WordPress + SQLite. Intercept only the central live-grant check.
import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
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
 const r=await php.run({code:`<?php
namespace Fixvibe;
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_INSTALLING',true);define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
$fixture_password=wp_generate_password(24,true);
wp_install('Ledger','owner','a@example.org',false,'',$fixture_password);wp_installing(false);wp_set_current_user(1);
require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';
`+fs.readFileSync(root+'php-tests/v4-ledger.txt','utf8')})
 console.log(r.text)
 if(r.errors||!r.text.includes('PASS ledger complete'))throw Error(r.errors||'Missing end marker')
}finally{php.exit(0)}
