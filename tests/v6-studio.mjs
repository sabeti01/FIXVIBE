// Render only the two known, generated sample projects inside a disposable
// WordPress instance. Never import production data or accept an uploaded ZIP.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import pkg from '../package.json' with {type:'json'}
const fixture=process.env.WP_FIXTURE
const work=fs.mkdtempSync(path.join(os.tmpdir(),'fxv-studio-'))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:97}}))
const studio=(...args)=>execFileSync(process.env.FXV_TEST_PYTHON,['host/studio.py',...args],{timeout:30000})
const plugin='/wp/wp-content/plugins/',theme='/wp/wp-content/themes/'
function copy(from,to){
 php.mkdir(to)
 for(const d of fs.readdirSync(from,{withFileTypes:true})){
   if(d.name==='wp-config.php')continue
   if(to==='/wp/wp-content'&&!['plugins','themes'].includes(d.name))continue
   if(to===plugin.slice(0,-1)&&d.name!=='sqlite-database-integration')continue
   if(to===theme.slice(0,-1)&&d.name!=='twentytwentyfive')continue
   if(d.isDirectory())copy(path.join(from,d.name),to+'/'+d.name)
   else if(d.isFile())php.writeFile(to+'/'+d.name,fs.readFileSync(path.join(from,d.name)))
 }
}
function unpack(bytes,root,name){
 php.mkdir(root+name)
 for(const [rel,data] of Object.entries(unzipSync(bytes))){
    assert.ok(rel.startsWith(name+'/')&&!rel.includes('..')&&!rel.includes('\\'))
    if(!php.fileExists(path.posix.dirname(root+rel)))php.mkdir(path.posix.dirname(root+rel))
    php.writeFile(root+rel,data)
 }
}
const host='studio.example.org'
const start="<?php $_SERVER['HTTPS']='on'; $_SERVER['HTTP_HOST']='"+host+"'; $_SERVER['REQUEST_METHOD']='GET'; $_SERVER['REQUEST_URI']='/'; $_SERVER['SERVER_PROTOCOL']='HTTP/1.1'; "
try{
 copy(fixture,'/wp')
 unpack(fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip'),plugin,'fixvibe')
 for(const [name,root,args] of [['studio-child',theme,['--child-of','twentytwentyfive']],['studio-demo',plugin,[]]]){
   studio('create',work,name,...args)
   const folder=path.join(work,name),zip=folder+'.zip'
   fs.appendFileSync(path.join(folder,'inc','features.php'),"\nadd_action('wp_footer',function(){ echo '<!-- "+name+" -->'; });\n")
   studio('bundle',folder,process.env.FXV_LINT_PHP,zip)
   unpack(fs.readFileSync(zip),root,name)
 }
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer(plugin+'sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',`<?php
 define('DB_NAME','studio');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
 define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);
 define('WP_HOME','https://${host}');define('WP_SITEURL',WP_HOME);$table_prefix='studio_';require __DIR__.'/wp-settings.php';`)
 const r=await php.run({code:start+`
 define('WP_ADMIN',true);define('WP_INSTALLING',true);require '/wp/wp-load.php';
 require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
 wp_install('Studio','owner','owner@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1);
 foreach(['fixvibe/fixvibe.php','studio-demo/studio-demo.php'] as $name){
    $result=activate_plugin($name); if(is_wp_error($result))exit($result->get_error_message());
 }
 switch_theme('studio-child');
 if(get_stylesheet()!=='studio-child'||get_template()!=='twentytwentyfive')exit('theme failed');
 update_option('fxv_probe',['nonce'=>str_repeat('c',32),'stamp'=>'probe-ok','expires'=>time()+60,'slug'=>get_stylesheet()],false);
 echo 'ok';`})
 assert.equal(r.text.slice(0,350),'ok')
 const request=(file,uri)=>php.run({scriptPath:'/wp/'+file,relativeUri:uri,protocol:'https',method:'GET',headers:{host}})
 const query='fxv_check_theme='+'c'.repeat(32)
 const front=await request('index.php','/?'+query)
 assert.equal(front.httpStatusCode,200)
 for(const name of ['studio-child','studio-demo'])assert.ok(front.text.includes('<!-- '+name+' -->'),name)
 const ajax=await request('wp-admin/admin-ajax.php','/wp-admin/admin-ajax.php?action=fxv_probe&'+query)
 const stamp=r=>String(r.headers['x-fixvibe-theme']||'')
 for(const page of [front,ajax])assert.equal(stamp(page),'probe-ok')
 assert.equal(ajax.httpStatusCode,200)
 assert.equal(ajax.text,'FIXVIBE')
 assert.equal(stamp(await request('index.php','/?fxv_check_theme='+'e'.repeat(32))),'')
 console.log('PASS generated child theme + plugin render, homepage and AJAX health challenges, unknown challenge rejected')
}finally{
 php.exit(0)
 fs.rmSync(work,{recursive:true,force:true})
}
