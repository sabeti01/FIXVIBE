<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
const CENTRAL_GATEWAY='https://fixvibe-connect.fixam01.chatgpt.site';
require_once __DIR__.'/onboarding.php';
function gateway(){
    // Explicit overrides, even a disabled or invalid one, never fall back to another service.
    $origin=defined('FIXVIBE_GATEWAY')?FIXVIBE_GATEWAY:get_option('fxv_gateway',CENTRAL_GATEWAY);
    return is_string($origin)&&preg_match('~^https://([a-z0-9-]+\.)+[a-z]{2,}$~D',$origin)?$origin:'';
}
function make_pair($profile='content',$private_review=false,$expected_policy=null){
    $origin=gateway();
    if(!$origin||!is_ssl()||!current_user_can('manage_options'))throw new \Exception('درگاه معتبر، HTTPS و دسترسی مدیر لازم است.');
    if(!is_string($profile)||(!isset(central_profiles()[$profile])&&$profile!=='public_v4')||($origin!==CENTRAL_GATEWAY&&$profile!=='content'))throw new \Exception('سطح دسترسی معتبر نیست.');
    $id=bin2hex(random_bytes(16));
    $secret=bin2hex(random_bytes(24));
    $v=['user'=>get_current_user_id(),'hash'=>hash('sha256',$secret),'expires'=>time()+600,'gateway'=>$origin,'profile'=>$profile];
    if($private_review){
        if(!onboarding_private_review()||$profile!=='content')throw new \Exception('Invalid gateway');
        $v['private_review']=true;
    }
    if($profile==='public_v4'){
        $v['v4']=v4_current_policy($v['user']);
        if($expected_policy!==null&&$v['v4']!==$expected_policy)throw new \Exception('Policy changed');
    }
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
        $keys[$kid]['gateway']=$v['gateway'];
        if(!empty($v['private_review'])){
            if($central||!onboarding_private_review())return $bad;
            $keys[$kid]['management']=true;
            $keys[$kid]['quick']=false;
            $keys[$kid]['epoch']=bin2hex(random_bytes(10));
        }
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
        php_draft_forget($kid);
    }finally{unlock_mutation($lock);}
    log_event($label,'لغو دسترسی از درگاه مرکزی');
    return new \WP_REST_Response(['revoked'=>true],200,['Cache-Control'=>'private, no-store']);
}
add_action('rest_api_init',function(){
    register_rest_route('fixvibe/v1','/pair',['methods'=>'POST','permission_callback'=>fn($r)=>is_ssl()&&!$r->get_header('origin'),'callback'=>__NAMESPACE__.'\redeem']);
    register_rest_route('fixvibe/v1','/disconnect',['methods'=>'POST','permission_callback'=>fn($r)=>!!central_bearer($r),'callback'=>__NAMESPACE__.'\disconnect_central']);
});

// Post directly from wp-admin to a compatible central gateway. The form
// carries only a short-lived single-use pairing intent, never a site key.
function v4_post_handoff($ticket,$client,$profile){
    $nonce=bin2hex(random_bytes(16));
    header('Content-Type: text/html; charset=UTF-8');
    header('Referrer-Policy: strict-origin');
    header("Content-Security-Policy: default-src 'none'; script-src 'nonce-".$nonce."'; frame-ancestors 'none'; base-uri 'none'; form-action ".CENTRAL_GATEWAY);
    echo '<!doctype html><html lang="'.(onboarding_fa()?'fa':'en').'"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>FIXVIBE</title>';
    echo '<body dir="auto"><form method="post" action="'.esc_url(CENTRAL_GATEWAY.'/handoff').'">';
    foreach(['ticket'=>$ticket,'profile'=>$profile,'client'=>$client,'lang'=>onboarding_fa()?'fa':'en'] as $name=>$value){
        echo '<input type="hidden" name="'.$name.'" value="'.esc_attr($value).'">';
    }
    echo '<button>'.esc_html(onboarding_text('Continue to FIXVIBE','ادامه در فیکس‌وایب')).'</button></form>';
    echo '<script nonce="'.$nonce.'">document.forms[0].submit()</script></body></html>';
    exit;
}
add_action('admin_post_fxv_start',function(){
    if(!is_ssl()||!current_user_can('manage_options')||!gateway()||($_SERVER['REQUEST_METHOD']??'')!=='POST')wp_die('Access denied','',['response'=>403]);
    $origin=gateway();
    check_admin_referer('fxv_start:'.$origin,'fxv_start_nonce');
    nocache_headers();
    header('Referrer-Policy: no-referrer');
    $profile=wp_unslash($_POST['fxv_profile']??($origin===CENTRAL_GATEWAY?'read':'content'));
    $client=wp_unslash($_POST['fxv_client']??'chatgpt');
    if(!is_string($profile)||!in_array($client,['chatgpt','codex'],true)||($client==='codex'&&$origin!==CENTRAL_GATEWAY))wp_die('Invalid selection','',['response'=>400]);
    $private_review=$profile==='private_review';
    $preset=[];
    $expected=null;
    $launch=$profile==='v6_launch';
    $revision=V4_REVISION;
    if($launch){
        $preset=v6_launch_policy();
        if(!$preset)wp_die('Reload to verify current permissions.','',['response'=>403,'back_link'=>true]);
        check_admin_referer('v6:'.onboarding_consent_action($preset),'fxv_launch_nonce');
        $profile='public_v4';
    }elseif($profile==='v4_review'||$private_review){
        if(!$private_review)$preset=onboarding_preset();
        if(($_POST['fxv_management']??'')!=='1'||($private_review?!onboarding_private_review():!$preset))
            wp_die(onboarding_text('Review and confirm access first.','ابتدا مجوزها را بررسی و تأیید کنید.'),'',['response'=>403,'back_link'=>true]);
        check_admin_referer(onboarding_consent_action($preset),'fxv_consent_nonce');
        $profile=$private_review?'content':'public_v4';
    }
    if($profile==='public_v4'){
        if(!$preset&&!v4_enabled())wp_die(onboarding_text('Review and save your v4 permissions.','مجوزهای نسخهٔ ۴ را دوباره بررسی و ذخیره کنید.'),'',['response'=>403,'back_link'=>true]);
        if(!$preset){
            $expected=v4_current_policy(get_current_user_id());
            check_admin_referer(onboarding_consent_action($expected),'fxv_saved_nonce');
        }
    }
    if($origin===CENTRAL_GATEWAY){
        $allow_previous=$launch||in_array($expected['revision']??null,[V6_PREVIOUS,V6_CLASSIC,V6_RC5,V7_PREVIOUS,V8_PREVIOUS],true);
        $check=v4_gateway_check($detail,$profile==='public_v4',$allow_previous);
        if($launch&&!empty($detail['classic']))$revision=V6_CLASSIC;
        if($launch&&!empty($detail['rc7']))$revision=V8_PREVIOUS;
        if($expected&&!empty($detail['rc7'])&&$expected['revision']!==V8_PREVIOUS)$check='incompatible';
        if($launch&&!empty($detail['rc6']))$revision=V7_PREVIOUS;
        if($launch&&!empty($detail['rc5']))$revision=V6_RC5;
        if($expected&&!empty($detail['rc6'])&&$expected['revision']!==V7_PREVIOUS)$check='incompatible';
        if($expected&&!empty($detail['rc5'])&&$expected['revision']!==V6_RC5)$check='incompatible';
        if($expected&&((!empty($detail['classic'])&&$expected['revision']!==V6_CLASSIC)
            ||(!empty($detail['previous'])&&$expected['revision']!==V6_PREVIOUS)))$check='incompatible';
        if($launch&&!empty($detail['previous'])){
            $preset=v6_common_launch($preset);
            $revision=V6_PREVIOUS;
        }
        // Keep legacy ChatGPT pairing usable with older gateways. Codex requires
        // explicit server support before creating a ticket or saving any policy.
        if($client==='codex'&&$check==='ready'&&($detail['codex_loopback']??false)!==true)$check='codex_disabled';
        if($check!=='ready'&&($client==='codex'||$profile==='public_v4'))
            wp_die(esc_html(v4_gateway_notice($check,$detail)),'FIXVIBE',['response'=>503,'back_link'=>true]);
    }
    try{
        if($preset)$expected=v4_set_policy($preset,0,0,$revision)+v4_location();
        $ticket=make_pair($profile,$private_review,$expected);
        if($origin===CENTRAL_GATEWAY&&!empty($detail['form_handoff']))v4_post_handoff($ticket,$client,$profile);
        $fragment='#pair='.rawurlencode($ticket);
    }
    catch(\Throwable $e){wp_die(onboarding_text('Check the current site permissions, then try again.','مجوز اتصال معتبر نیست. مجوزها را بررسی و دوباره ذخیره کنید.'),'',['response'=>400,'back_link'=>true]);}
    if($profile!=='content')$fragment.='&profile='.rawurlencode($profile);
    if($origin===CENTRAL_GATEWAY)$fragment.='&'.onboarding_hints($client);
    wp_redirect($origin.'/'.$fragment,303);
    exit;
});
