<?php
namespace Fixvibe;
// CLI only, booted with a disposable SQLite database and a temporary theme root.
if(PHP_SAPI!=='cli'||!defined('FXV_TEST_ROOT')||wp_get_environment_type()!=='local')exit(2);
$dir=FXV_TEST_ROOT.'/lease-test';
if(!mkdir($dir,0700,true))throw new \Exception('Test directory already in use');
$file=$dir.'/index.php';
$initial='<?php /* sample A */';
file_put_contents($file,$initial);
file_put_contents($dir.'/style.css',"/* Theme Name: Session test */");
register_shutdown_function(static function()use($file,$dir){
    unlink($file);
    unlink($dir.'/style.css');
    rmdir($dir);
});
$GLOBALS['wp_theme_directories'][]=wp_normalize_path(FXV_TEST_ROOT);
foreach(['stylesheet','template'] as $name){
    add_filter('pre_option_'.$name,fn()=>'lease-test');
    add_filter('pre_option_'.$name.'_root',fn()=>wp_normalize_path(FXV_TEST_ROOT));
}
if(realpath(wp_get_theme()->get_stylesheet_directory())!==realpath($dir)||
   realpath(get_stylesheet_directory())!==realpath($dir))throw new \Exception('Fixture mismatch');
$loopbacks=0;
$healthy=true;
add_filter('pre_http_request',function($value,$args,$url)use(&$loopbacks,&$healthy){
    parse_str(wp_parse_url($url,PHP_URL_QUERY)??'',$query);
    $k=$query['wp_scrape_key']??'';
    if(!$k||wp_parse_url($url,PHP_URL_HOST)!=='127.0.0.1')return new \WP_Error('test_offline');
    $loopbacks++;
    return ['response'=>['code'=>200],'body'=>$healthy?"###### wp_scraping_result_start:$k ######true###### wp_scraping_result_end:$k ######":''];
},10,3);
function refuses($fn,$label){
    try{$fn();}catch(\Throwable $e){check(true,$label);return;}
    throw new \Exception('Expected refusal: '.$label);
}
function php_edit($from,$to){
    return ['path'=>'index.php','sha256'=>hash('sha256','<?php /* sample '.$from.' */'),'before'=>'sample '.$from,'after'=>'sample '.$to];
}
$_SERVER['REQUEST_METHOD']='POST';
ob_start();
trust_form($kid,$key);
$html=ob_get_clean();
$data=['fxv_path'=>'index.php','fxv_php_ack'=>'15'];
foreach(['fxv_stamp','fxv_php_nonce','fxv_nonce'] as $name){
    if(!preg_match('/name="'.preg_quote($name,'/').'"[^>]*value="([^"]+)"/',$html,$m))throw new \Exception('Missing '.$name);
    $data[$name]=$m[1];
}
check(wp_verify_nonce($data['fxv_nonce'],'fxv_start_php'.$kid)&&!str_contains($html,' checked'),'explicit admin form');
foreach(['fxv_php_ack'=>'0','fxv_php_nonce'=>'bad','fxv_stamp'=>'0','fxv_path'=>'../index.php'] as $field=>$bad)
    refuses(fn()=>trust_start_php($kid,[$field=>$bad]+$data),'reject '.$field);
refuses(fn()=>trust_start_php($kid,['fxv_path'=>'other.php']+$data),'reject missing file');
refuses(fn()=>trust_start_php($kid,['fxv_path'=>'style.css']+$data),'reject non-PHP');
check(!raw_option('fxv_trusted_edit'),'no grant from invalid input');
trust_start_php($kid,$data);
$grant=raw_option('fxv_trusted_edit');
check(trust_valid($grant,$kid,$key)&&$grant['until']<=time()+900,'issued before first edit');
refuses(fn()=>trust_start_php($kid,$data),'no form reuse');
unset($_COOKIE[LOGGED_IN_COOKIE]);
add_action('wp_error_added',static function($code){echo 'WP fixture: '.$code.PHP_EOL;});
$first=submit_write('edit_file',php_edit('A','B'),$kid,$key,'php-first',true);
check(($first['changed']??'')==='index.php'&&$loopbacks===2,'first PHP edit through WordPress editor');
$second=submit_write('edit_file',php_edit('B','C'),$kid,$key,'php-next',true);
check(($second['changed']??'')==='index.php'&&$loopbacks===4&&file_get_contents($file)==='<?php /* sample C */','second PHP edit without another approval');
check(submit_write('edit_file',php_edit('B','C'),$kid,$key,'php-next',true)===$second&&$loopbacks===4,'idempotent');
refuses(fn()=>submit_write('edit_file',php_edit('A','D'),$kid,$key,'php-stale',true),'stale hash');
$bad=['before'=>'/* sample C */','after'=>'if (']+php_edit('C','D');
refuses(fn()=>submit_write('edit_file',$bad,$kid,$key,'php-invalid',true),'syntax check');
$healthy=false;
refuses(fn()=>submit_write('edit_file',php_edit('C','D'),$kid,$key,'php-failed',true),'loopback failure');
check($loopbacks===5&&file_get_contents($file)==='<?php /* sample C */','WordPress reverted failed change');
check(raw_option('fxv_trusted_edit')['until']===$grant['until'],'no silent renewal');
$tokens->destroy($token);
check(isset(submit_write('edit_file',php_edit('C','D'),$kid,$key,'php-logout',true)['pending_approval']),'logout restores approval');
trust_stop($grant['id']);
check(!raw_option('fxv_trusted_edit'),'manual stop');
