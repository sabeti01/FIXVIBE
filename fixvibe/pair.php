<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function make_pair(){
    if(!is_ssl()||!current_user_can('manage_options'))throw new \Exception('HTTPS و دسترسی مدیر لازم است.');
    $id=bin2hex(random_bytes(16));
    $secret=bin2hex(random_bytes(24));
    $v=['user'=>get_current_user_id(),'hash'=>hash('sha256',$secret),'expires'=>time()+600];
    if(!add_option('fxv_pair_'.$id,$v,'',false))throw new \Exception('خطای ساخت کد');
    wp_schedule_single_event($v['expires'],'fxv_pair_expire',[$id]);
    return 'FX2.'.rtrim(strtr(base64_encode(rest_url('fixvibe/v1/pair')),'+/','-_'),'=').'.'.$id.'.'.$secret;
}
add_action('fxv_pair_expire',function($id){delete_option('fxv_pair_'.$id);});
function clear_pairs(){
    global $wpdb;
    foreach($wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s",$wpdb->esc_like('fxv_pair_').'%')) as $k)delete_option($k);
    wp_unschedule_hook('fxv_pair_expire');
}
function redeem($r){
    $bad=new \WP_Error('invalid','Invalid or expired pairing code',['status'=>403]);
    $id=$r->get_header('x-fx-id')??'';
    $secret=$r->get_header('x-fx-code')??'';
    if(!is_ssl()||$r->get_header('origin')||!preg_match('/^[0-9a-f]{32}$/D',$id))return $bad;
    $name='fxv_pair_'.$id;
    $v=get_option($name);
    if(!$v||$v['expires']<=time()||!user_can($v['user'],'manage_options')||!hash_equals($v['hash'],hash('sha256',$secret))||!delete_option($name))return $bad;
    $kid=bin2hex(random_bytes(8));$raw=bin2hex(random_bytes(32));
    $keys=get_option('fxv_keys',[]);
    $label='ChatGPT • '.substr($kid,0,6);
    $keys[$kid]=['name'=>$label,'user'=>$v['user'],'hash'=>hash('sha256',$raw),'mode'=>'review','product'=>true,'until'=>time()+90*DAY_IN_SECONDS];
    if(!update_option('fxv_keys',$keys,false))return $bad;
    log_event($label,'اتصال ChatGPT');
    return new \WP_REST_Response(['key'=>"fxv_{$kid}_{$raw}"],200,['Cache-Control'=>'private, no-store']);
}
add_action('rest_api_init',function(){
    register_rest_route('fixvibe/v1','/pair',['methods'=>'POST','permission_callback'=>fn($r)=>is_ssl()&&!$r->get_header('origin'),'callback'=>__NAMESPACE__.'\redeem']);
});

function gateway(){
    $origin=defined('FIXVIBE_GATEWAY')?FIXVIBE_GATEWAY:'__GATEWAY__';
    return preg_match('~^https://([a-z0-9-]+\.)+[a-z]{2,}$~D',$origin)?$origin:'';
}
function connect_button(){
    if(!gateway()){
        echo '<button disabled>اتصال به ChatGPT</button><p>نسخهٔ آزمایشی • درگاه عمومی هنوز فعال نشده است.</p>';
        return;
    }
    echo '<form method="post" action="'.esc_url(admin_url('admin-post.php')).'">';
    wp_nonce_field('fxv_start','fxv_start_nonce',false);
    echo '<input type="hidden" name="action" value="fxv_start"><button>اتصال به ChatGPT</button></form>';
}
add_action('admin_post_fxv_start',function(){
    if(!is_ssl()||!current_user_can('manage_options')||!gateway()||($_SERVER['REQUEST_METHOD']??'')!=='POST')wp_die('Access denied','',['response'=>403]);
    check_admin_referer('fxv_start','fxv_start_nonce');
    $nonce=bin2hex(random_bytes(16));
    nocache_headers();
    header('Referrer-Policy: strict-origin');
    header("Content-Security-Policy: default-src 'none'; script-src 'nonce-{$nonce}'; base-uri 'none'; frame-ancestors 'none'");
    echo '<!doctype html><meta charset="utf-8"><title>FIXVIBE</title><form method="post" action="'.esc_url(gateway().'/start').'"><input type="hidden" name="ticket" value="'.esc_attr(make_pair()).'"><button>ادامه به ChatGPT</button></form><script nonce="'.$nonce.'">document.forms[0].submit()</script>';
    exit;
});
