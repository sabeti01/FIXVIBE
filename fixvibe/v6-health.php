<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// A fresh challenge per loopback. Neither cookies nor the site key leave the
// originating request. A cached 200, login redirect or page from another
// stylesheet is not evidence that the new theme booted.
function v6_probe_reply(){
    $nonce=$_GET['fxv_check_theme']??null;
    if(!is_string($nonce)||!preg_match('/^[a-f0-9]{32}$/D',$nonce))return;
    $pending=raw_option('fxv_probe');
    if(!$pending||$pending['expires']<time()||!hash_equals($pending['nonce'],$nonce)
        ||$pending['slug']!==get_stylesheet()||headers_sent())return;
    nocache_headers();
    header('X-Fixvibe-Theme: '.$pending['stamp']);
}
add_action('template_redirect',__NAMESPACE__.'\v6_probe_reply',1);
function v6_admin_probe(){
    v6_probe_reply();
    wp_die('FIXVIBE', '',['response'=>200]);
}
add_action('wp_ajax_nopriv_fxv_probe',__NAMESPACE__.'\v6_admin_probe');
function v6_probe_theme($slug,$lock){
    foreach([home_url('/'),admin_url('admin-ajax.php?action=fxv_probe')] as $url){
        v4_fence($lock);
        $nonce=bin2hex(random_bytes(16));
        $stamp=bin2hex(random_bytes(24));
        $probe=compact('slug','nonce','stamp')+['expires'=>time()+30];
        v4_require(update_option('fxv_probe',$probe,false),'probe_storage_failed');
        try{
            $result=wp_safe_remote_get(add_query_arg('fxv_check_theme',$nonce,$url),[
                'timeout'=>7,'redirection'=>0,'sslverify'=>true,'headers'=>['Cache-Control'=>'no-cache'],
                'limit_response_size'=>2097152,'cookies'=>[]]);
            v4_require(!is_wp_error($result)&&wp_remote_retrieve_response_code($result)===200&&
                wp_remote_retrieve_header($result,'x-fixvibe-theme')===$stamp,'theme_health_failed');
        }finally{
            if(raw_option('fxv_probe')===$probe)delete_option('fxv_probe');
        }
    }
    v4_fence($lock);
}
// The active admin request was booted on the outgoing theme. It can switch
// back even if a separate HTTP request fatals while loading the candidate.
function v6_after_switch($kid,$source,$slug,$lock){
    try{
        v6_probe_theme($slug,$lock);
    }catch(\Throwable $error){
        try{
            v4_fence($lock);
            v4_require(get_stylesheet()===$slug,'unexpected_theme');
            workspace('restore_theme',['slug'=>$source,'version'=>theme_state($slug)],$kid);
            v6_probe_theme($source,$lock);
        }catch(\Throwable $restore){
            log_event('FIXVIBE','PHP recovery required • '.$source.' • '.$slug);
            throw new \RuntimeException('recovery_required');
        }
        log_event('FIXVIBE','PHP failed health check • restored '.$source);
        throw new \RuntimeException('theme_health_failed_previous_restored');
    }
}
