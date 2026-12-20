<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
const CENTRAL_GATEWAY='https://fixvibe-connect.fixam01.chatgpt.site';
function gateway(){
    // Explicit overrides, even a disabled or invalid one, never fall back to another service.
    $origin=defined('FIXVIBE_GATEWAY')?FIXVIBE_GATEWAY:get_option('fxv_gateway',CENTRAL_GATEWAY);
    return is_string($origin)&&preg_match('~^https://([a-z0-9-]+\.)+[a-z]{2,}$~D',$origin)?$origin:'';
}
function make_pair($profile='content'){
    $origin=gateway();
    if(!$origin||!is_ssl()||!current_user_can('manage_options'))throw new \Exception('درگاه معتبر، HTTPS و دسترسی مدیر لازم است.');
    if(!is_string($profile)||(!isset(central_profiles()[$profile])&&$profile!=='public_v4')||($origin!==CENTRAL_GATEWAY&&$profile!=='content'))throw new \Exception('سطح دسترسی معتبر نیست.');
    $id=bin2hex(random_bytes(16));
    $secret=bin2hex(random_bytes(24));
    $v=['user'=>get_current_user_id(),'hash'=>hash('sha256',$secret),'expires'=>time()+600,'gateway'=>$origin,'profile'=>$profile];
    if($profile==='public_v4')$v['v4']=v4_current_policy($v['user']);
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
    if(!$v||empty($v['gateway'])||$v['gateway']!==gateway()||$v['expires']<=time()||!user_can($v['user'],'manage_options')||!hash_equals($v['hash'],hash('sha256',$secret)))return $bad;
    try{$lock=lock_mutation();}catch(\Throwable $e){return new \WP_Error('busy','Try again later.',['status'=>409]);}
    try{
        if(!delete_option($name))return $bad;
        $kid=bin2hex(random_bytes(8));$raw=bin2hex(random_bytes(32));
        $keys=raw_option('fxv_keys')??[];
        $central=$v['gateway']===CENTRAL_GATEWAY;
        $label=($central?'FIXVIBE مرکزی • ':'ChatGPT • ').substr($kid,0,6);
        $until=time()+90*DAY_IN_SECONDS;
        $keys[$kid]=['name'=>$label,'user'=>$v['user'],'hash'=>hash('sha256',$raw),'mode'=>'review','product'=>true,'until'=>$until];
        $reply=['key'=>"fxv_{$kid}_{$raw}"];
        if($central){
            $keys[$kid]['central']=true;
            // The one-time ticket on WordPress is authoritative, never a URL parameter.
            $profile=$v['profile']??'content';
            if($profile==='public_v4'){
                try{$policy=v4_current_policy($v['user']);}catch(\Throwable $error){return $bad;}
                if($policy!==($v['v4']??null))return $bad;
                $keys[$kid]['v4']=$policy;
                $reply+=array_intersect_key($policy,array_flip(['installation_id','rest_url','epoch']));
            }elseif(!isset(central_profiles()[$profile]))return $bad;
            $keys[$kid]['profile']=$profile;
            $reply+=['central'=>true,'site'=>site_identity(),'expires'=>gmdate('c',$until),'profile'=>$profile];
        }
        if(!update_option('fxv_keys',$keys,false))return $bad;
    }finally{unlock_mutation($lock);}
    log_event($label,'اتصال ChatGPT');
    return new \WP_REST_Response($reply,200,['Cache-Control'=>'private, no-store']);
}
function central_bearer($r){
    if($r->get_header('origin')!==null||!$r->get_header('authorization')||$r->get_header('x-fixvibe-key')!==null)return false;
    $kid=authenticate($r);
    return $kid&&!empty(get_option('fxv_keys',[])[$kid]['central'])?$kid:false;
}
function disconnect_central($r){
    $kid=central_bearer($r);
    $denied=new \WP_Error('denied','Active FIXVIBE central key required.',['status'=>403]);
    if(!$kid)return $denied;
    if(array_diff_key($r->get_query_params(),['rest_route'=>true])||!preg_match('/^\s*(?:\{\s*\})?\s*$/D',(string)$r->get_body())){
        return new \WP_Error('invalid','Disconnect takes no arguments.',['status'=>400]);
    }
    try{$lock=lock_mutation();}catch(\Throwable $e){return new \WP_Error('busy','Try again later.',['status'=>409]);}
    try{
        $keys=raw_option('fxv_keys')??[];
        if(empty($keys[$kid]['central'])||!owner($keys[$kid]))return $denied;
        $label=$keys[$kid]['name'];
        unset($keys[$kid]);
        if(!update_option('fxv_keys',$keys,false))return new \WP_Error('failed','Revocation failed.',['status'=>500]);
    }finally{unlock_mutation($lock);}
    log_event($label,'لغو دسترسی از درگاه مرکزی');
    return new \WP_REST_Response(['revoked'=>true],200,['Cache-Control'=>'private, no-store']);
}
add_action('rest_api_init',function(){
    register_rest_route('fixvibe/v1','/pair',['methods'=>'POST','permission_callback'=>fn($r)=>is_ssl()&&!$r->get_header('origin'),'callback'=>__NAMESPACE__.'\redeem']);
    register_rest_route('fixvibe/v1','/disconnect',['methods'=>'POST','permission_callback'=>fn($r)=>!!central_bearer($r),'callback'=>__NAMESPACE__.'\disconnect_central']);
});

function connect_button(){
    $origin=gateway();
    if(!$origin){
        echo '<button disabled>اتصال به ChatGPT</button><p>اتصال ابری غیرفعال است. تنظیمات درگاه را بررسی کنید.</p>';
        return;
    }
    echo '<form method="post" action="'.esc_url(admin_url('admin-post.php')).'">';
    wp_nonce_field('fxv_start:'.$origin,'fxv_start_nonce',false);
    if($origin===CENTRAL_GATEWAY){
        echo '<label>دسترسی این سایت<select name="fxv_profile" required>';
        $profiles=['read'=>central_profiles()['read']]+central_profiles();
        if(v4_enabled())$profiles=['public_v4'=>'نسخهٔ ۴ · مجوزهای انتخاب‌شدهٔ من']+$profiles;
        foreach($profiles as $name=>$title)echo '<option value="'.esc_attr($name).'">'.esc_html($title).'</option>';
        echo '</select></label>';
    }
    echo '<input type="hidden" name="action" value="fxv_start"><button>اتصال به ChatGPT</button></form>';
}
add_action('admin_post_fxv_start',function(){
    if(!is_ssl()||!current_user_can('manage_options')||!gateway()||($_SERVER['REQUEST_METHOD']??'')!=='POST')wp_die('Access denied','',['response'=>403]);
    $origin=gateway();
    check_admin_referer('fxv_start:'.$origin,'fxv_start_nonce');
    nocache_headers();
    header('Referrer-Policy: no-referrer');
    $profile=wp_unslash($_POST['fxv_profile']??'content');
    if(!is_string($profile))wp_die('سطح دسترسی معتبر نیست.','',['response'=>400]);
    if($profile==='public_v4'){
        if(!v4_enabled())wp_die('مجوزهای نسخهٔ ۴ را دوباره بررسی و ذخیره کنید.','',['response'=>403,'back_link'=>true]);
        $check=v4_gateway_check($detail);
        if($check!=='ready')wp_die(esc_html(v4_gateway_notice($check,$detail)),'FIXVIBE',['response'=>503,'back_link'=>true]);
    }
    try{$fragment='#pair='.rawurlencode(make_pair($profile));}
    catch(\Throwable $e){wp_die('مجوز اتصال معتبر نیست. مجوزها را بررسی و دوباره ذخیره کنید.','',['response'=>400]);}
    if($profile!=='content')$fragment.='&profile='.rawurlencode($profile);
    wp_redirect($origin.'/'.$fragment,303);
    exit;
});
