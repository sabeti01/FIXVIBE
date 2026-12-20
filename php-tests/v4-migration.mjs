// Set WP_ALPHA_ZIP to the archived alpha.1 artifact and WP_FIXTURE to a clean
// local WordPress tree with SQLite Database Integration. No external traffic.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'

const root=fileURLToPath(new URL('../',import.meta.url))
const alpha=fs.readFileSync(process.env.WP_ALPHA_ZIP)
assert.equal(createHash('sha256').update(alpha).digest('hex'),'4bc151859480bcb6ac73f7e51d7e6e9662730dd1806d1bbe08ab7c5acdc21040')
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:79}}))
const dir='/wp/wp-content/plugins/fixvibe'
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
const boot=String.raw`<?php
namespace Fixvibe;
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';
define('WP_ADMIN',true);
`
const load="require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';"
const helpers=String.raw`
wp_set_current_user(1);
global $wpdb;
$table=$wpdb->prefix.'fxv_operations';
function ok($value,$label){
    if(!$value)throw new \RuntimeException('Failed '.$label);
    echo 'PASS '.$label."\n";
}
function refused($fn,$reason,$label){
    try{$fn();}catch(\RuntimeException $e){if($e->getMessage()===$reason){ok(true,$label);return;}throw $e;}
    ok(false,$label);
}
function connect_fixture($tools){
    v4_set_policy($tools,60);
    [,,$id,$secret]=explode('.',make_pair('public_v4'));
    $r=new \WP_REST_Request('POST','/fixvibe/v1/pair');
    $r->set_header('x-fx-id',$id);$r->set_header('x-fx-code',$secret);
    $res=redeem($r);
    if(is_wp_error($res))throw new \RuntimeException('pair failed');
    $kid=explode('_',$res->get_data()['key'])[1];
    return [$kid,raw_option('fxv_keys')[$kid]];
}
add_filter('pre_http_request',function($prev,$args,$url){
    if($url!==CENTRAL_GATEWAY.'/api/grant/check')return new \WP_Error('fixture_offline');
    $body=json_decode($args['body'],true);
    if($body['proof']!=='migration-fixture')return new \WP_Error('invalid_fixture');
    unset($body['proof']);
    return ['response'=>['code'=>200],'body'=>wp_json_encode(['valid'=>true]+$body),'headers'=>[]];
},10,3);
$tools=['operation_status'=>'read','operation_rollback'=>'review','draft_create'=>'direct_low_risk','settings_patch'=>'review'];
$draft=['type'=>'post','title'=>'Fixture draft','content'=>'Private draft text'];
$actor=hash('sha256','same owner');
$ctx=['actor'=>$actor,'grant'=>wp_generate_uuid4(),'proof'=>'migration-fixture','direct'=>true];
function raw_row($op){
    global $wpdb;
    return $wpdb->get_row($wpdb->prepare("SELECT * FROM {$wpdb->prefix}fxv_operations WHERE operation_id=%s",$op),ARRAY_A);
}
`
const before=String.raw`
[$kid,$key]=connect_fixture($tools);
$req=wp_generate_uuid4();
$drafted=v4_submit('draft_create',$draft,$kid,$key,$req,$ctx);
ok($drafted['status']==='verified'&&get_post_status($drafted['verification']['id'])==='draft','alpha paired and created one verified draft');
$pending=v4_submit('settings_patch',['input'=>['blogname'=>'Must not be applied']],$kid,$key,wp_generate_uuid4(),array_replace($ctx,['direct'=>false]));
ok($pending['status']==='awaiting_approval','alpha review queued');
$op=$drafted['operation_id'];
$row=raw_row($op);
ok(!array_key_exists('scope',$row)&&!get_option('fxv_v4_scope_index')&&$row['sealed']!==''&&!str_contains($row['sealed'],$draft['content']),'alpha real schema and sealed record');
update_option('migration_fixture',compact('kid','ctx','op','req')+['revision'=>V4_REVISION,'sealed'=>hash('sha256',$row['sealed']),
    'draft_id'=>$drafted['verification']['id'],'pending'=>$pending['operation_id']],false);
`
const after=String.raw`
$prior=get_option('migration_fixture');
$op=$prior['op'];$old=$prior['kid'];$legacy=raw_option('fxv_keys')[$old];
ok(V4_REVISION!==$prior['revision'],'new registry loaded');
refused(fn()=>v4_current_policy(1),'reconnect_required','previous policy no longer valid');
refused(fn()=>v4_status($prior['req'],$old,$legacy,$prior['ctx']),'reconnect_required','alpha key cannot access new contract');
v4_ledger_install();
v4_ledger_install();
$row=raw_row($op);
ok(get_option('fxv_v4_scope_index')&&array_key_exists('scope',$row)&&$row['scope']===null,'repeatable alpha to beta migration adds nullable grant scope');
$indexes=$wpdb->get_results("SHOW INDEX FROM $table",ARRAY_A);
ok(str_contains(wp_json_encode($indexes),'grant_history'),'grant history index exists');
ok(hash('sha256',$row['sealed'])===$prior['sealed']&&v4_record($op,true)['args']===$draft,'alpha ciphertext unchanged and still decryptable');
$_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
$pending=$prior['pending'];
$decision=v4_decide($pending,'approve',v4_review_nonce($pending,'approve'));
ok($decision['status']==='denied'&&get_option('blogname')==='Migration','stale alpha review blocked on beta');
[$kid,$key]=connect_fixture($tools+['recent_activity'=>'read','list_backups'=>'read']);
ok($key['v4']['installation_id']===$legacy['v4']['installation_id']&&$key['v4']['epoch']>$legacy['v4']['epoch'],'new consent preserves installation and advances policy');
refused(fn()=>v4_submit('draft_create',$draft,$kid,$key,$prior['req'],$ctx),'operation_unavailable','fresh grant cannot replay alpha UUID');
ok((int)wp_count_posts()->draft===1&&get_post_status($prior['draft_id'])==='draft','no duplicate alpha effect');
$id=wp_generate_uuid4();
$beta=v4_submit('draft_create',array_replace($draft,['title'=>'New draft']),$kid,$key,$id,$ctx);
$other=array_replace($ctx,['grant'=>wp_generate_uuid4()]);
$second=v4_submit('draft_create',array_replace($draft,['title'=>'Other grant']),$kid,$key,wp_generate_uuid4(),$other);
ok($beta['status']==='verified'&&$second['status']==='verified'&&(int)wp_count_posts()->draft===3,'two live beta writes');
ok(raw_row($beta['operation_id'])['scope']===v4_ledger_scope($kid,$key,$ctx),'beta scope stored');
refused(fn()=>v4_status($id,$kid,$key,$other),'operation_unavailable','other grant cannot read beta receipt');
foreach(['recent_activity','list_backups'] as $name){
    $first=v4_history($name,[],$kid,$key,$ctx);$next=v4_history($name,[],$kid,$key,$other);
    ok(array_column($first['items'],'request_id')===[$id]&&array_column($next['items'],'request_id')===[$second['request_id']],$name.' isolated by grant');
}
// Advance only one fixture row's retention clock. Keep all other records live.
$wpdb->update($table,['purge_at'=>time()-1],['operation_id'=>$beta['operation_id']]);
v4_purge();
$expired=raw_row($beta['operation_id']);
ok($expired['sealed']===''&&$expired['scope']===null&&$expired['state']==='expired','expiry erases sealed content and indexed scope');
refused(fn()=>v4_submit('draft_create',array_replace($draft,['title'=>'New draft']),$kid,$key,$id,$ctx),'receipt_expired','expired UUID tombstone prevents replay');
ok((int)wp_count_posts()->draft===3&&hash('sha256',raw_row($op)['sealed'])===$prior['sealed']&&v4_status($second['request_id'],$kid,$key,$other)['status']==='verified','unrelated receipts and content retained');
`
async function run(code,marker){
 const r=await php.run({code})
 console.log(r.text.trim())
 assert.equal(r.errors,'')
 assert.ok(r.text.includes(marker))
}
try{
 copy(process.env.WP_FIXTURE,'/wp')
 php.mkdir(dir)
 const zip=unzipSync(alpha)
 for(const [name,data] of Object.entries(zip)){
  assert.match(name,/^fixvibe\/[a-z0-9._-]+$/)
  php.writeFile('/wp/wp-content/plugins/'+name,data)
 }
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',"<?php define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='migration_';require __DIR__.'/wp-settings.php';")
 await run(boot+"define('WP_INSTALLING',true);"+load+String.raw`
 require_once ABSPATH.'wp-admin/includes/upgrade.php';
 wp_install('Migration','owner','owner@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1);
 if(is_wp_error(activate_plugin('fixvibe/fixvibe.php')))exit(1);
 echo 'PASS pinned alpha activated';
 `,'PASS pinned alpha activated')
 await run(boot+load+helpers+before,'PASS alpha real schema')
 // Swap only the isolated plugin. Keep the same database, user and site salts.
 for(const file of Object.keys(zip))php.unlink('/wp/wp-content/plugins/'+file)
 for(const file of fs.readdirSync(root+'fixvibe')){
   assert.match(file,/^[a-z0-9._-]+$/)
   php.writeFile(dir+'/'+file,fs.readFileSync(root+'fixvibe/'+file))
 }
 await run(boot+load+helpers+after,'PASS unrelated receipts')
}catch(e){
 if(e.response)console.error(e.response.text.split('<!DOCTYPE')[0],e.response.errors.slice(-2500))
 else console.error(e)
 process.exitCode=1
}finally{php.exit(0)}
