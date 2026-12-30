<?php
// A throwaway in-memory signing key is never part of a distributable update.
if(PHP_SAPI!=='cli')exit(2);
define('ABSPATH',__DIR__);
function add_filter($name,$callback,...$args){$GLOBALS['filters'][$name]=$callback;}
class WP_Error{function __construct(public $code,public $message=''){}}
function is_wp_error($r){return $r instanceof WP_Error;}
function wp_tempnam($name){return $GLOBALS['temporary']=tempnam(sys_get_temp_dir(),'fxv-test');}
function wp_delete_file($file){unlink($file);}
function get_file_data($path,$headers){return ['version'=>'6.0.0'];}
function plugin_basename($file){return 'fixvibe/fixvibe.php';}
function get_bloginfo($name){return '7.0';}
function wp_remote_retrieve_response_code($r){return $r['status'];}
function wp_remote_retrieve_body($r){return $r['body'];}
function wp_safe_remote_get($url,$args){
    if($args['redirection']!==0||!$args['sslverify']||$args['cookies']!==[])throw new RuntimeException('unexpected transport');
    if($url===Fixvibe\UPDATE_ROOT.'/stable/manifest.json')return ['status'=>200,'body'=>envelope($GLOBALS['m'])];
    if($url!==$GLOBALS['m']['url']||!$args['stream'])throw new RuntimeException('unexpected origin');
    if($GLOBALS['scenario']==='redirect')return ['status'=>302];
    if($GLOBALS['scenario']==='timeout')return new WP_Error('timeout');
    $bytes=file_get_contents($GLOBALS['path']);
    file_put_contents($args['filename'],$GLOBALS['scenario']==='partial'?substr($bytes,0,10):$bytes);
    return ['status'=>200];
}
function verifyTest($value,$label){if(!$value)throw new RuntimeException($label);echo "PASS $label\n";}
function envelope($m){
    $raw=json_encode($m,JSON_UNESCAPED_SLASHES);
    return json_encode(['payload'=>base64_encode($raw),'signature'=>base64_encode(sodium_crypto_sign_detached($raw,$GLOBALS['sk']))]);
}
require __DIR__.'/../fixvibe/updates.php';
$keys=sodium_crypto_sign_keypair();
$sk=sodium_crypto_sign_secretkey($keys);
$pk=sodium_crypto_sign_publickey($keys);
$path=tempnam(sys_get_temp_dir(),'fxv');
try{
    $zip=new ZipArchive();
    $zip->open($path,ZipArchive::OVERWRITE);
    $zip->addFromString('fixvibe/fixvibe.php',"<?php\n/**\n * Version: 6.0.1\n */\n");
    $zip->addFromString('fixvibe/updates.php','<?php');
    $zip->addFromString('fixvibe/fixvibe-chatgpt.zip','fixture');
    $zip->close();
    $now=time();
    $m=['schema'=>1,'product'=>'fixvibe','channel'=>'stable','version'=>'6.0.1','issued'=>$now-10,'expires'=>$now+3600,
        'url'=>Fixvibe\UPDATE_ROOT.'/stable/FIXVIBE-6.0.1.zip','requires_wp'=>'6.4','requires_php'=>'8.0','size'=>filesize($path),'sha256'=>hash_file('sha256',$path)];
    $check=fn($body)=>Fixvibe\update_manifest($body,'6.0.0','7.0','8.3',$now);
    verifyTest(!$check(envelope($m)),'missing trust root');
    define('FIXVIBE_UPDATE_PUBLIC_KEY',base64_encode($pk));
    verifyTest($check(envelope($m))===$m,'valid detached signature and compatibility');
    foreach(['url'=>'https://invalid.example/other.zip','channel'=>'rc','requires_php'=>'9.9','requires_wp'=>'42.0','expires'=>$now,'issued'=>$now+60,'product'=>'other','size'=>0] as $k=>$v)
        verifyTest(!$check(envelope([$k=>$v]+$m)),'reject '.$k);
    verifyTest(!Fixvibe\update_manifest(envelope($m),'6.0.2','7.0','8.3',$now),'reject downgrade');
    $fake=json_decode(envelope($m),true);
    $fake['payload']=base64_encode(json_encode(['size'=>1]+$m));
    verifyTest(!$check(json_encode($fake)),'reject changed payload');
    verifyTest(Fixvibe\update_archive_valid($path,$m),'ZIP header and hash');
    $download=$filters['upgrader_pre_download'];
    $extra=['plugin'=>'fixvibe/fixvibe.php'];
    verifyTest($download(false,$m['url'],null,['plugin'=>'other/other.php'])===false,'other plugins unaffected');
    verifyTest(is_wp_error($download(false,'https://invalid.example/file.zip',null,$extra)),'deny package substitution');
    foreach(['redirect','timeout','partial'] as $scenario){
        verifyTest(is_wp_error($download(false,$m['url'],null,$extra))&&!file_exists($temporary),'keep old installation on '.$scenario);
    }
    $scenario='success';
    $verified=$download(false,$m['url'],null,$extra);
    verifyTest($verified===$temporary&&hash_file('sha256',$temporary)===$m['sha256'],'verified file delivered to WordPress');
    unlink($verified);
    file_put_contents($path,'incomplete');
    verifyTest(!Fixvibe\update_archive_valid($path,$m),'truncated file');
    verifyTest(!Fixvibe\update_archive_valid($path,['size'=>filesize($path),'sha256'=>hash_file('sha256',$path)]+$m),'invalid ZIP with matching digest');
}finally{sodium_memzero($sk);unlink($path);}
