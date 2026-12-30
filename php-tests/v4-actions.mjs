// Isolated WordPress adapter checks. No traffic is permitted from PHP.
import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
const root=fileURLToPath(new URL('../',import.meta.url))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:48}}))
function copy(src,dst){
 php.mkdir(dst)
 for(const d of fs.readdirSync(src,{withFileTypes:true})){
  if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue
  if(d.isDirectory())copy(src+'/'+d.name,dst+'/'+d.name)
  else php.writeFile(dst+'/'+d.name,fs.readFileSync(src+'/'+d.name))
 }
}
copy(process.env.WP_FIXTURE,'/wp')
copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
const slug=process.argv[2]
const seo=['wordpress-seo','seo-by-rank-math'].includes(slug)
if(slug==='elementor')copy(process.env.ELEMENTOR_FIXTURE,'/wp/wp-content/plugins/elementor')
else if(slug){
 assert.ok(seo||slug==='woocommerce'||slug==='polylang')
 const folder=process.env.WP_PACKAGES
 const official=JSON.parse(fs.readFileSync(folder+'/'+slug+'.checksum.json','utf8').replace(/^\uFEFF/,''))
 const files=unzipSync(fs.readFileSync(folder+'/'+slug+'.zip'))
 let count=0
 for(const [name,data] of Object.entries(files)){
  if(name.endsWith('/'))continue
  assert.ok(name.startsWith(slug+'/')&&!name.includes('..')&&!name.includes('\\'))
  assert.equal(official[name.slice(slug.length+1)]?.sha256,createHash('sha256').update(data).digest('hex'),name)
  const path='/wp/wp-content/plugins/'+name
  php.mkdir(path.slice(0,path.lastIndexOf('/')))
  php.writeFile(path,data)
  count++
 }
 assert.equal(count,Object.keys(official).length)
 console.log('PASS official checksums',slug,count)
}
php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
php.writeFile('/wp/wp-config.php',`<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',${slug?'false':'true'});
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
const start=`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_ADMIN',true);
`
const wp=`require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';`
const testScript=fs.readFileSync(root+'php-tests/v4-actions.txt','utf8')
async function run(code,tag){
 const response=await php.run({code})
 console.log(response.text.slice(-4500))
 if(response.errors.length)console.error(response.errors.slice(-800))
 if(!response.text.includes(tag))throw Error('Missing '+tag)
}
try{
 const init=start+"define('WP_INSTALLING',true);"+wp+"wp_install('FIXVIBE Demo','owner','a@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1); echo get_bloginfo('version');"
 if(!slug)await run(init+testScript,'PASS editorial actions')
 else{
  const file=slug==='wordpress-seo'?'wordpress-seo/wp-seo.php':slug==='seo-by-rank-math'?'seo-by-rank-math/rank-math.php':slug+'/'+slug+'.php'
  const helpers=testScript.slice(testScript.indexOf('function ensure_v4('),testScript.indexOf('$draft='))
  const install=testScript.slice(0,testScript.indexOf('function ensure_v4('))
  const activate=slug==='elementor'?"update_option('active_plugins',array_merge(get_option('active_plugins'),['elementor/elementor.php']));":"$result=activate_plugin('"+file+"');if(is_wp_error($result))throw new Exception($result->get_error_message());"
  await run(init+install+activate+'echo "ACTIVE";','ACTIVE')
  const fixture=fs.readFileSync(root+'php-tests/v4-actions-'+(seo?'seo':slug)+'.txt','utf8')
  await run(start+wp+"wp_set_current_user(1);"+helpers+fixture,'PASS extension actions')
  if(seo){
   const page=await php.run({scriptPath:'/wp/index.php',relativeUri:'/?p='+php.readFileAsText('/seo.id'),protocol:'https',method:'GET',headers:{host:'fixture.test'}})
   assert.equal(page.httpStatusCode,200)
   const canonical=page.text.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi)||[]
   assert.equal(canonical.length,1)
   assert.ok(canonical[0].includes('https://fixture.test/preferred/'))
   assert.match(page.text,/<title>[^<]*Search fixture/i)
   assert.match(page.text,/<meta\b[^>]*\bname=["']description["'][^>]*Editorial description/i)
   const graphs=[...page.text.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1]))
   assert.ok(graphs.length>0&&new Set(graphs.map(g=>JSON.stringify(g))).size===graphs.length)
   console.log('PASS HTTP title, description, canonical and nonduplicated JSON-LD')
  }
 }
}catch(e){
 console.error((e.response?.errors||e.message).slice(-1800))
 process.exitCode=1
}finally{php.exit(0)}
