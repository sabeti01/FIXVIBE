<?php
// Only loaded by the network-isolated in-memory WordPress fixtures.
defined('ABSPATH')||exit;
add_filter('pre_http_request',function($prev,$args,$url){
    if(!str_contains($url,'fxv_check_theme='))return $prev;
    $probe=get_option('fxv_probe');
    if(!$probe||$probe['slug']!==get_stylesheet()||!str_contains($url,$probe['nonce'])||
        !empty($args['cookies'])||!$args['sslverify']||$args['redirection']!==0)throw new RuntimeException('unexpected_health_probe');
    $mode=$GLOBALS['fxv_test_health']??'ok';
    $bad=$mode==='broken_clone'&&str_starts_with($probe['slug'],'fxv-');
    return ['response'=>['code'=>$bad?500:200],'headers'=>['x-fixvibe-theme'=>$mode==='cache'?'stale':$probe['stamp']],'body'=>'fixture'];
},9,3);
