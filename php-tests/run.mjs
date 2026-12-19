import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:17}}))
function copy(src,dst){php.mkdir(dst);for(const d of fs.readdirSync(src,{withFileTypes:true})){let f=src+'/'+d.name,t=dst+'/'+d.name;if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue;if(d.isDirectory())copy(f,t);else php.writeFile(t,fs.readFileSync(f))}}
copy(process.env.WP_FIXTURE,'/wp')
copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
php.writeFile('/wp/wp-config.php',`<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
try{
const result=await php.run({code:`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_INSTALLING',true);define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
wp_install('FIXVIBE Demo','owner','a@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1); echo get_bloginfo('version');
`+fs.readFileSync(root+'php-tests/acceptance.txt','utf8')})
if(!result.text.includes('PASS done'))throw Error('Missing end marker')
console.log(result.text,result.errors)
}finally{php.exit(0)}
