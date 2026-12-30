<?php
namespace Fixvibe;
// No site, database, file wrappers or external requests.
if(PHP_SAPI!=='cli')exit(2);
$root=sys_get_temp_dir().DIRECTORY_SEPARATOR.'fxv-bind-'.bin2hex(random_bytes(10));
if(!mkdir($root,0700))exit(3);
$root=realpath($root);
$path=$root.DIRECTORY_SEPARATOR.'client.json';
define('ABSPATH',dirname(__DIR__).DIRECTORY_SEPARATOR);
define('WP_CONTENT_DIR',__DIR__);
define('FIXVIBE_HOST_BINDING_FILE',$path);
require ABSPATH.'fixvibe/v6-services.php';
function site_identity(){return 'fixture.example.org/shop';}
function get_current_user_id(){return 23;}
function apply_filters($filter,$value,...$rest){return $value;}
function verify_binding($ok){
    if(!$ok)throw new \RuntimeException('binding test mismatch');
}
try{
    $read='host_wp_core';
    $config=['site'=>site_identity(),'owner'=>23,'origin'=>'https://service.example.org',
        'tools'=>[$read],'token'=>bin2hex(random_bytes(32))];
    $put=static function($row)use($path){
        if(file_put_contents($path,json_encode($row,JSON_THROW_ON_ERROR))===false)exit(4);
        if(DIRECTORY_SEPARATOR==='/')chmod($path,0600);
        clearstatcache(true,$path);
    };
    verify_binding(v6_service($read)===null);
    $put($config);
    verify_binding(v6_service($read)===$config);
    verify_binding(v6_service('host_wp_cache_flush')===null);
    foreach([['owner'=>0],['owner'=>24],['owner'=>'23'],['site'=>'fixture.example.org'],
             ['origin'=>'http://service.example.org'],['origin'=>'https://service.example.org/extra'],
             ['tools'=>[$read,'host_restore']],['token'=>'short'],['token'=>"abc\n".str_repeat('a',42)],
             ['data'=>str_repeat('a',4096)]] as $invalid){
        $put($invalid+$config);
        verify_binding(v6_service($read)===null);
    }
    $config['token']=bin2hex(random_bytes(32));
    $put($config);
    verify_binding(v6_service($read)===$config);
    if(DIRECTORY_SEPARATOR==='/'){
        chmod($path,0644);clearstatcache(true,$path);
        verify_binding(v6_service($read)===null);
    }
    unlink($path);clearstatcache(true,$path);
    verify_binding(v6_service($read)===null);
    echo "PASS exact owner and site, HTTPS origin, host scopes, rotation and revocation\n";
}finally{
    if(is_file($path))unlink($path);
    rmdir($root);
}
