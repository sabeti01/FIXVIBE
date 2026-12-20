import fs from 'node:fs'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {fileURLToPath} from 'node:url'
import {unzipSync} from 'fflate'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url))
const slug=process.argv[2]
assert.ok(['polylang','wordpress-seo','seo-by-rank-math','woocommerce'].includes(slug))
const seo=['wordpress-seo','seo-by-rank-math'].includes(slug)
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
const file=slug==='wordpress-seo'?'wordpress-seo/wp-seo.php':slug==='seo-by-rank-math'?'seo-by-rank-math/rank-math.php':slug+'/'+slug+'.php'
const init=start+"define('WP_INSTALLING',true);"+include+`wp_install('FIXVIBE Demo','owner','a@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1); echo get_bloginfo('version');
`+fixture+`file_put_contents('/pair.token',$pairkey);$result=activate_plugin('${file}');if(is_wp_error($result))throw new Exception($result->get_error_message());echo "ACTIVE";`
const methods=fixture.slice(fixture.indexOf('function assert_true'),fixture.indexOf('assert_true(!Fixvibe'))
const suite=slug==='seo-by-rank-math'?'':fs.readFileSync(root+'php-tests/'+slug+'.txt','utf8')
const code=start+include+"wp_set_current_user(1);$pairkey=file_get_contents('/pair.token');"+methods+suite+(seo?fs.readFileSync(root+'php-tests/seo-redirects.txt','utf8'):'')
try{
 for(const [src,tag] of [[init,'ACTIVE'],[code,seo?'PASS SEO fixtures complete':'PASS done']]){
 const result=await php.run({code:src})
 console.log(result.text.slice(-350),result.errors.slice(-250))
 assert.ok(result.text.includes(tag),tag)
 }
 if(seo){
   const visit=(relativeUri,method='GET')=>php.run({scriptPath:'/wp/index.php',relativeUri,protocol:'https',method,headers:{host:'fixture.test'}})
   for(const status of [301,302,307,308,410]){
     const r=await visit('/moved-'+status)
     assert.equal(r.httpStatusCode,status,'rule '+status)
     if(status===410)assert.equal(r.headers.location,undefined)
     else assert.equal(r.headers.location[0],'/new-'+status)
   }
   assert.equal((await visit('/moved-410','HEAD')).httpStatusCode,410)
   assert.notEqual((await visit('/moved-308?query=1')).httpStatusCode,308)
   console.log('PASS redirect HTTP status and destination, 410 without Location, query exclusion')
   const page=await visit('/?p='+php.readFileAsText('/seo.id'))
   assert.equal(page.httpStatusCode,200)
   const canonical=page.text.match(/<link\b[^>]*\brel=["']canonical["'][^>]*>/gi)||[]
   assert.equal(canonical.length,1,'expected a single rendered canonical')
   assert.ok(canonical[0].includes('https://fixture.test/preferred/'),canonical[0])
   assert.match(page.text,/<title>[^<]*Search fixture/i)
   assert.match(page.text,/<meta\b[^>]*\bname=["']description["'][^>]*Summary fixture/i)
   assert.match(page.text,/<meta\b[^>]*property=["']og:title["'][^>]*Social title/i)
   assert.match(page.text,/<meta\b[^>]*name=["']twitter:title["'][^>]*Twitter title/i)
   const robots=page.text.match(/<meta\b[^>]*name=["']robots["'][^>]*>/i)?.[0]
   assert.ok(robots&&/\bindex\b/.test(robots)&&/\bfollow\b/.test(robots)&&!/noindex|nofollow/.test(robots))
   const graphs=[...page.text.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1]))
   assert.ok(graphs.length>0&&new Set(graphs.map(g=>JSON.stringify(g))).size===graphs.length)
   console.log('PASS front-end title, description, robots, Open Graph, Twitter, unique canonical and valid JSON-LD')
 }
}catch(e){console.error((e.response?.errors||e.message).slice(-600));process.exitCode=1}finally{php.exit(0)}
