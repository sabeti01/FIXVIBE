<?php
// A throwaway in-memory signing key is never part of a distributable update.
if(PHP_SAPI!=='cli')exit(2);
define('ABSPATH',__DIR__);
function add_filter($name,$callback,...$args){$GLOBALS['filters'][$name]=$callback;}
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
    file_put_contents($path,'incomplete');
    verifyTest(!Fixvibe\update_archive_valid($path,$m),'truncated file');
    verifyTest(!Fixvibe\update_archive_valid($path,['size'=>filesize($path),'sha256'=>hash_file('sha256',$path)]+$m),'invalid ZIP with matching digest');
}finally{sodium_memzero($sk);unlink($path);}
