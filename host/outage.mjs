// Called only by test_host.py. All WP writes are inside the in-memory PHP runtime.
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
const pkg=n=>process.env.FXV_TEST_MODULES?pathToFileURL(join(process.env.FXV_TEST_MODULES,'@php-wasm',n,'index.js')).href:'@php-wasm/'+n
const {PHP}=await import(pkg('universal'))
const {loadNodeRuntime}=await import(pkg('node'))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:30}}))
function mirror(src,dst){
 php.mkdir(dst)
 for(const ent of fs.readdirSync(src,{withFileTypes:true})){
   if(ent.isSymbolicLink()||['wp-config.php','akismet','code-snippets'].includes(ent.name))continue
   const target=dst+'/'+ent.name,path=join(src,ent.name)
   if(ent.isDirectory())mirror(path,target)
   else if(ent.isFile())php.writeFile(target,fs.readFileSync(path))
 }
}
mirror(process.env.FXV_TEST_WORDPRESS,'/wp')
php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
php.writeFile('/wp/wp-config.php',String.raw`<?php
define('DB_NAME','local');define('DB_HOST','localhost');define('DB_USER','local');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);define('WP_DISABLE_FATAL_ERROR_HANDLER',true);
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);
$table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
const setup=await php.run({code:`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_INSTALLING',true); define('WP_ADMIN',true); require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
wp_install('Fixture','owner','owner@example.test',false,'',wp_generate_password(24));wp_installing(false);
echo 'ready';`})
if(!setup.text.includes('ready'))throw Error('fixture setup failed')
if(!php.fileExists('/wp/wp-content/mu-plugins'))php.mkdir('/wp/wp-content/mu-plugins')
php.writeFile('/wp/wp-content/mu-plugins/offline-fixture.php',`<?php
if(trim(file_get_contents('/mode.txt'))==='down')throw new RuntimeException('fxv planned failure');
add_action('init',function(){ echo 'fxv ready';exit; });`)
console.log('READY')
for await (const _ of createInterface({input:process.stdin})){
 php.writeFile('/mode.txt',fs.readFileSync(process.argv[2]))
 try{
  const result=await php.run({scriptPath:'/wp/index.php',relativeUri:'/',protocol:'https',method:'GET',headers:{host:'fixture.test'}})
  console.log(result.text.includes('fxv ready')?'OK':(result.errors+result.text).includes('fxv planned failure')?'DOWN':'UNKNOWN')
 }catch(e){ console.log((e.message+e.response?.errors).includes('fxv planned failure')?'DOWN':'UNKNOWN') }
}
php.exit(0)
