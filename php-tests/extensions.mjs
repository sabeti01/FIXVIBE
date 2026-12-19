import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
import {unzipSync} from 'fflate'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url))
const slug=process.argv[2]
assert.ok(['polylang','wordpress-seo','woocommerce'].includes(slug))
const folder=process.env.WP_PACKAGES
const official=JSON.parse(fs.readFileSync(folder+'/'+slug+'.checksum.json','utf8').replace(/^\uFEFF/,''))
const assets=unzipSync(fs.readFileSync(folder+'/'+slug+'.zip'))
let n=0
for(const [k,v] of Object.entries(assets)){
 if(k.endsWith('/'))continue
 assert.ok(k.startsWith(slug+'/')&&!k.includes('..'))
 const sum=official[k.slice(slug.length+1)]?.sha256
 assert.equal(sum,createHash('sha256').update(v).digest('hex'),k)
 n++
}
assert.equal(n,Object.keys(official).length)
console.log('PASS official checksums',slug,n)
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:17}}))
function copy(src,dst){php.mkdir(dst);for(const d of fs.readdirSync(src,{withFileTypes:true})){let f=src+'/'+d.name,t=dst+'/'+d.name;if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue;if(d.isDirectory())copy(f,t);else php.writeFile(t,fs.readFileSync(f))}}
copy(process.env.WP_FIXTURE,'/wp')
copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
for(const [k,v] of Object.entries(assets)){
 if(k.endsWith('/'))continue
 const path='/wp/wp-content/plugins/'+k
 php.mkdir(path.slice(0,path.lastIndexOf('/')))
 php.writeFile(path,v)
}
php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
php.writeFile('/wp/wp-config.php',`<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
const start=`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_ADMIN',true);`
const include=`require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';`
const fixture=fs.readFileSync(root+'php-tests/acceptance.txt','utf8').split("$path='test.css'")[0]
const file=slug==='wordpress-seo'?'wordpress-seo/wp-seo.php':slug+'/'+slug+'.php'
const init=start+"define('WP_INSTALLING',true);"+include+`wp_install('FIXVIBE Demo','owner','a@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1); echo get_bloginfo('version');
`+fixture+`file_put_contents('/pair.token',$pairkey);$result=activate_plugin('${file}');if(is_wp_error($result))throw new Exception($result->get_error_message());echo "ACTIVE";`
const methods=fixture.slice(fixture.indexOf('function assert_true'),fixture.indexOf('assert_true(!Fixvibe'))
const code=start+include+"wp_set_current_user(1);$pairkey=file_get_contents('/pair.token');"+methods+fs.readFileSync(root+'php-tests/'+slug+'.txt','utf8')
try{
 for(const [src,tag] of [[init,'ACTIVE'],[code,'PASS done']]){
 const result=await php.run({code:src})
 console.log(result.text.slice(-350),result.errors.slice(-250))
 assert.ok(result.text.includes(tag),tag)
 }
}catch(e){console.error((e.response?.errors||e.message).slice(-600));process.exitCode=1}finally{php.exit(0)}
