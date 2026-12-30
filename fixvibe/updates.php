<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Off until the host provisions a trusted verification key outside the plugin.
// A discovery response can never establish or change the root of trust.
const UPDATE_ROOT='https://fixvibe-connect.fixam01.chatgpt.site/updates/fixvibe';
function update_running_version(){
    $data=get_file_data(__DIR__.'/fixvibe.php',['version'=>'Version']);
    return $data['version'];
}
function update_manifest($envelope,$installed,$wp,$php,$now){
    if(!defined('FIXVIBE_UPDATE_PUBLIC_KEY')||!function_exists('sodium_crypto_sign_verify_detached'))return null;
    $key=base64_decode(FIXVIBE_UPDATE_PUBLIC_KEY,true);
    $outer=json_decode($envelope,true,5);
    if(!is_string($key)||strlen($key)!==32||!is_string($outer['payload']??null)||!is_string($outer['signature']??null))return null;
    $raw=base64_decode($outer['payload'],true);
    $sig=base64_decode($outer['signature'],true);
    if(!is_string($raw)||strlen($raw)>4096||!is_string($sig)||strlen($sig)!==64||!sodium_crypto_sign_verify_detached($sig,$raw,$key))return null;
    $m=json_decode($raw,true,5);
    $channel=defined('FIXVIBE_UPDATE_CHANNEL')?FIXVIBE_UPDATE_CHANNEL:'stable';
    if(!in_array($channel,['stable','rc'],true)||($m['schema']??null)!==1||($m['product']??null)!=='fixvibe'
        ||($m['channel']??null)!==$channel||!is_int($m['issued']??null)||!is_int($m['expires']??null)
        ||$m['issued']>$now||$m['expires']<=$now||$m['expires']-$m['issued']>604800)return null;
    foreach(['version','url','sha256','requires_wp','requires_php'] as $name)if(!is_string($m[$name]??null))return null;
    foreach(['requires_wp','requires_php'] as $name)if(!preg_match('/^\d+\.\d+(?:\.\d+)?$/D',$m[$name]))return null;
    if(!preg_match('/^[678]\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)'.($channel==='rc'?'-rc\.[1-9]\d*':'').'$/D',$m['version'])
        ||version_compare($m['version'],$installed,'<=')||version_compare($wp,$m['requires_wp'],'<')||version_compare($php,$m['requires_php'],'<')
        ||$m['url']!==UPDATE_ROOT.'/'.$channel.'/FIXVIBE-'.$m['version'].'.zip'||!preg_match('/^[0-9a-f]{64}$/D',$m['sha256'])
        ||!is_int($m['size']??null)||$m['size']<1||$m['size']>16777216)return null;
    return $m;
}
function update_candidate(){
    if(!defined('FIXVIBE_UPDATE_PUBLIC_KEY')||!class_exists('\ZipArchive')||!function_exists('sodium_crypto_sign_verify_detached'))return null;
    $channel=defined('FIXVIBE_UPDATE_CHANNEL')?FIXVIBE_UPDATE_CHANNEL:'stable';
    if(!in_array($channel,['stable','rc'],true))return null;
    $r=wp_safe_remote_get(UPDATE_ROOT.'/'.$channel.'/manifest.json',['redirection'=>0,'timeout'=>6,'sslverify'=>true,'limit_response_size'=>8192,'cookies'=>[]]);
    if(is_wp_error($r)||wp_remote_retrieve_response_code($r)!==200)return null;
    return update_manifest(wp_remote_retrieve_body($r),update_running_version(),get_bloginfo('version'),PHP_VERSION,time());
}
function update_archive_valid($file,$m){
    clearstatcache(true,$file);
    if(!is_file($file)||filesize($file)!==$m['size']||!hash_equals($m['sha256'],hash_file('sha256',$file)))return false;
    $zip=new \ZipArchive();
    if($zip->open($file,\ZipArchive::CHECKCONS)!==true)return false;
    try{
        $seen=[];$total=0;
        if($zip->numFiles<2||$zip->numFiles>256)return false;
        for($i=0;$i<$zip->numFiles;$i++){
            $s=$zip->statIndex($i);
            if(!$s||!preg_match('~^fixvibe/[a-z0-9_-][a-z0-9._-]*\.(?:php|css|js|txt|woff2|zip)$~D',$s['name'])||isset($seen[$s['name']]))return false;
            if(!$zip->getExternalAttributesIndex($i,$os,$attr)||(($attr>>16)&0170000)===0120000)return false;
            $seen[$s['name']]=true;
            if(($total+=$s['size'])>33554432||$s['size']>8388608)return false;
        }
        $main=$zip->getFromName('fixvibe/fixvibe.php',8192);
        return isset($seen['fixvibe/updates.php'],$seen['fixvibe/fixvibe-chatgpt.zip'])&&is_string($main)
            &&preg_match('/^\s*\* Version:\s*(\S+)\s*$/m',$main,$v)&&$v[1]===$m['version'];
    }finally{$zip->close();}
}
add_filter('update_plugins_'.parse_url(UPDATE_ROOT,PHP_URL_HOST),function($value,$data,$plugin){
    if($plugin!==plugin_basename(__DIR__.'/fixvibe.php'))return $value;
    $m=update_candidate();
    if(!$m)return false;
    return ['id'=>UPDATE_ROOT,'slug'=>'fixvibe','version'=>$m['version'],'package'=>$m['url'],
        'url'=>'https://github.com/sabeti01/FIXVIBE/releases','requires'=>$m['requires_wp'],'requires_php'=>$m['requires_php']];
},10,3);
// Leave scheduling to core and preserve the administrator's auto-update settings.
add_filter('upgrader_pre_download',function($prior,$package,$upgrader,$extra){
    if(($extra['plugin']??null)!==plugin_basename(__DIR__.'/fixvibe.php'))return $prior;
    $error=new \WP_Error('fixvibe_unverified','FIXVIBE update could not be verified. The current version was kept.');
    $m=update_candidate();
    if(!$m||$prior!==false||$package!==$m['url'])return $error;
    $tmp=wp_tempnam('fixvibe.zip');
    if(!$tmp)return $error;
    $keep=false;
    try{
        $r=wp_safe_remote_get($package,['stream'=>true,'filename'=>$tmp,'redirection'=>0,'sslverify'=>true,'timeout'=>90,'limit_response_size'=>$m['size']+1,'cookies'=>[]]);
        if(is_wp_error($r)||wp_remote_retrieve_response_code($r)!==200||time()>=$m['expires']||!update_archive_valid($tmp,$m))return $error;
        $keep=true;
        return $tmp;
    }finally{if(!$keep&&is_file($tmp))wp_delete_file($tmp);}
},PHP_INT_MAX,4);
