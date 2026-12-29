<?php
namespace Fixvibe;
// Continue inside isolated-editor.php's disposable theme and SQLite database.
if(PHP_SAPI!=='cli'||!defined('FXV_TEST_ROOT')||wp_get_environment_type()!=='local')exit(2);
$key['hash']=hash('sha256',random_bytes(32));
$other=bin2hex(random_bytes(8));
update_option('fxv_keys',[$kid=>$key,$other=>$key],false);
$_COOKIE[LOGGED_IN_COOKIE]=wp_generate_auth_cookie(1,time()+600,'logged_in');
$consent=php_draft_consent($kid,$key);
php_draft_action('php_open',$kid,['fxv_digest'=>$consent,'fxv_bound'=>wp_create_nonce('php_open'.$kid.$consent)]);
unset($_COOKIE[LOGGED_IN_COOKIE]);
$d=php_draft_current($kid);
check($d&&!isset($d['until'])&&!isset($d['remaining']),'persistent draft has no edit count or clock');
$slug=$d['slug'];
$path='index.php';
check(php_draft_current($other,$slug)===null,'no grant for another private key');
$initial=file_get_contents($file);
$sha256=hash('sha256',$initial);
for($i=0;$i<1000;$i++){
    $content='<?php /* revision '.$i.' */';
    $r=php_draft_save('draft_write',compact('slug','path','sha256','content'),$kid,$key);
    if(!$r['draft_only']||$r['sha256']!==hash('sha256',$content))throw new \RuntimeException('draft mismatch');
    $sha256=$r['sha256'];
}
check(php_draft_read('draft_read',compact('slug','path'),$kid)['content']===$content,'1000 consecutive saves after logout');
check(file_get_contents($file)===$initial&&$loopbacks===5&&!file_exists(FXV_TEST_ROOT.'/'.$slug),'inert storage only');
check(raw_option(PHP_DRAFT_OPTION)['files'][$path]['base']===hash('sha256',$initial),'original digest retained');
check(!isset(wp_load_alloptions()[PHP_DRAFT_OPTION]),'never autoload source');
$attempt=compact('slug','path','sha256')+['content'=>$initial];
refuses(fn()=>php_draft_save('draft_write',$attempt,$other,$key),'reject other connection');
foreach(['until'=>time()-10,'epoch'=>2,'management'=>false,'central'=>true,'hash'=>'new','enabled'=>['draft_write']] as $field=>$replacement){
    $revoked=[$field=>$replacement]+$key;
    update_option('fxv_keys',[$kid=>$revoked],false);
    refuses(fn()=>php_draft_save('draft_write',$attempt,$kid,$revoked),'reject changed '.$field);
    check(php_draft_info($kid)===null,'hide grant after changed '.$field);
}
update_option('fxv_keys',[$kid=>$key],false);
$busy=lock_mutation();
try{refuses(fn()=>php_draft_save('draft_write',$attempt,$kid,$key),'parallel writer blocked');}
finally{unlock_mutation($busy);}
file_put_contents($file,$initial.' ');
refuses(fn()=>php_draft_save('draft_write',$attempt,$kid,$key),'live drift on edit');
file_put_contents($file,$initial);
$reverted=php_draft_save('draft_write',$attempt,$kid,$key);
check($reverted['changed_files']===0,'returning to original removes the overlay');
check(isset(submit_write('edit_file',php_edit('C','D'),$kid,$key,'overlay-live-check',true)['pending_approval']),'grant never applies to live edits');
v5_forget_rules(1);
check(!raw_option(PHP_DRAFT_OPTION),'role reset erases draft');
refuses(fn()=>php_draft_save('draft_write',$attempt,$kid,$key),'revoked grant cannot resume');

