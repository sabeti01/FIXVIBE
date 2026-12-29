// Run an upgrade, rollback and second upgrade in separate isolated WordPress installations.
import fs from 'node:fs'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import pkg from '../package.json' with {type:'json'}

async function test(source,expected,site){
 const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:site.includes('/shop')?76:75}}))
 function copy(src,dest){
  php.mkdir(dest)
  for(const d of fs.readdirSync(src,{withFileTypes:true})){
   if(['wp-config.php','akismet','code-snippets'].includes(d.name))continue
   if(d.isDirectory())copy(src+'/'+d.name,dest+'/'+d.name)
   else php.writeFile(dest+'/'+d.name,fs.readFileSync(src+'/'+d.name))
  }
 }
 const old=fs.readFileSync(source)
 assert.equal(createHash('sha256').update(old).digest('hex'),expected)
 const candidate=fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip')
 const root='/wp/wp-content/plugins/'
 let installed=[]
 function install(bytes){
   for(const name of installed)php.unlink(root+name)
   const zip=unzipSync(bytes)
   installed=Object.keys(zip)
   for(const name of installed){
    assert.match(name,/^fixvibe\/[\w.-]+$/)
    php.writeFile(root+name,zip[name])
   }
 }
 const boot=`<?php namespace Fixvibe;
 $_SERVER['HTTPS']='on'; $_SERVER['HTTP_HOST']='${new URL(site).host}'; $_SERVER['REQUEST_METHOD']='POST';
 $_SERVER['REQUEST_URI']='${new URL(site).pathname}'; $_SERVER['SERVER_PROTOCOL']='HTTP/1.1';define('WP_ADMIN',true);
 `
 async function request(code){
   const r=await php.run({code:boot+code})
   assert.equal(r.errors,'')
   assert.equal(r.text.trim(),'ok')
 }
 try{
   copy(process.env.WP_FIXTURE,'/wp')
   php.mkdir(root+'fixvibe')
   php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer(root+'sqlite-database-integration/db.copy'))
   php.writeFile('/wp/wp-config.php',`<?php define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);define('WP_HOME','${site}');define('WP_SITEURL',WP_HOME);$table_prefix='migration_';require __DIR__.'/wp-settings.php';`)
   install(old)
   await request(`define('WP_INSTALLING',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
    wp_install('Migration','owner','owner@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1);
    if(is_wp_error(activate_plugin('fixvibe/fixvibe.php')))exit(1); echo 'ok';`)
   const load="require '/wp/wp-load.php';wp_set_current_user(1);"
   await request(load+`
     v4_set_policy(['draft_create'=>'review','operation_status'=>'read']);
     $before=v4_current_policy(1);
     if($before['site']!==site_identity()||!str_starts_with($before['rest_url'],WP_HOME.'/'))exit(1);
     update_option('fixture_before',$before,false);echo 'ok';`)
   for(const artifact of [candidate,old,candidate]){
     install(artifact)
     await request(load+`
       if(v4_current_policy(1)!==get_option('fixture_before')||get_option('fxv_draft_rules_1')||get_option('fxv_session_1'))exit(1);
       if(defined('WP_HOME')&&home_url()!==WP_HOME)exit(1);
       echo 'ok';`)
   }
   console.log('PASS',site,'upgrade, rollback, second upgrade, policy preserved, no auto grants')
 }finally{php.exit(0)}
}
if(process.argv.includes('--v6-matrix')){
 for(let i=0;i<10;i++){
   const base='https://fixture-'+i+'.example.org'+['','/shop','/fa','/wordpress','/blog/en'][i%5]
   await test(process.env.WP_51_ZIP,'5cacd0b18115e2731dc5a1ee0f7815e1b11cf169dc94b896c0ee85697516ad34',base)
 }
}else{
await test(process.env.WP_BETA4_ZIP,'40bde781100a20b0e5fe9c3937242a8002c430d4d41ac99c7e056af307cb0317','https://first.example.org')
await test(process.env.WP_BETA5_ZIP,'0bf765381941811f80f1fc3feab57ea0ff093eade5a62f42b4c6f6280f11f904','https://second.example.org/shop')
}
