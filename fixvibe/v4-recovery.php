<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// Operator-only settings in wp-config.php. Even a partially configured
// built-in bridge disables the alternative filter, including on an outage.
function v4_bridge_configured(){
    return defined('FIXVIBE_V4_RECOVERY_ORIGIN')||defined('FIXVIBE_V4_RECOVERY_KEY')||defined('FIXVIBE_V4_RECOVERY_ALLOW');
}
function v4_bridge_allow(){
    if(!defined('FIXVIBE_V4_RECOVERY_ALLOW')||!is_array(FIXVIBE_V4_RECOVERY_ALLOW))return [];
    $allowed=FIXVIBE_V4_RECOVERY_ALLOW;
    if(array_diff(array_keys($allowed),['plugin','theme']))return [];
    foreach($allowed as $kind=>$slugs){
        if(!is_array($slugs)||count($slugs)>100)return [];
        foreach($slugs as $slug){
            if(!is_string($slug)||strlen($slug)>160||
                !preg_match($kind==='plugin'?'~^[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+[.]php$~D':'~^[a-zA-Z0-9_-]+$~D',$slug)||
                preg_match('~(^|/)(fixvibe|sqlite-database-integration)(/|[.]|$)~i',$slug))return [];
        }
    }
    return array_filter($allowed);
}
function v4_bridge_listed($kind,$slug){
    return in_array($slug,v4_bridge_allow()[$kind]??[],true);
}
function v4_bridge_inactive($state){
    if(!$state['value']['installed']||$state['value']['active']||$state['network']||$state['dependents'])return false;
    if($state['kind']==='plugin'){
        $live=raw_option('active_plugins');
        if(!is_array($live)||array_values($live)!==$state['active'])return false;
        // A filesystem update replaces the entire directory. A second entry
        // point in that tree, even if inactive, needs separate authorization.
        $prefix=strtolower(explode('/',$state['slug'])[0]).'/';
        foreach($live as $path)if(!is_string($path)||str_starts_with(strtolower($path),$prefix))return false;
        foreach(array_keys(get_plugins()) as $path){
            if($path!==$state['slug']&&str_starts_with(strtolower($path),$prefix))return false;
        }
    }else{
        if([raw_option('stylesheet'),raw_option('template')]!==$state['active'])return false;
        foreach($state['active'] as $active)if(!is_string($active)||strcasecmp($active,$state['slug'])===0)return false;
    }
    return true;
}
function v4_bridge_origin(){
    if(!defined('FIXVIBE_V4_RECOVERY_ORIGIN')||!is_string(FIXVIBE_V4_RECOVERY_ORIGIN)
        ||!defined('FIXVIBE_V4_RECOVERY_KEY')||!is_string(FIXVIBE_V4_RECOVERY_KEY)
        ||!preg_match('/^[a-f0-9]{64}$/D',FIXVIBE_V4_RECOVERY_KEY))return '';
    $origin=FIXVIBE_V4_RECOVERY_ORIGIN;
    // HTTPS, fixed path and default port only. wp_safe_remote_post also
    // validates the resolved destination. Never follow a credential redirect.
    if(strlen($origin)>261||!preg_match('~^https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]{2,63}$~D',$origin))return '';
    return $origin;
}
function v4_bridge_available(){
    static $memo=[];
    if(!is_ssl()||!v4_bridge_origin()||!v4_bridge_allow())return false;
    $site=site_identity();
    // Discovery can run repeatedly during one WordPress request. This hint
    // never authorizes an effect. All subsequent stages require fresh proof.
    if(!isset($memo[$site])||$memo[$site]['until']<=time()){
        $memo[$site]=['ok'=>false,'until'=>time()+5];
        try{
            $status=v4_bridge_post('available',['site'=>$site,'tool'=>'package_update']);
            $memo[$site]=['ok'=>true,'until'=>min(time()+10,$status['expires'])];
        }catch(\Throwable $error){return false;}
    }
    return $memo[$site]['ok'];
}
// A cache-busting boot probe for the independent watchdog. No provider
// request, website identity, configuration, state or credential is returned.
add_action('rest_api_init',function(){
    if(is_multisite()||!v4_bridge_origin()||!v4_bridge_allow())return;
    register_rest_route('fixvibe/v1','/recovery-health',[
        'methods'=>'GET','permission_callback'=>static fn()=>is_ssl(),
        'callback'=>static function($request){
            global $wpdb;
            $challenge=$request->get_query_params()['fxv_probe']??null;
            if(!is_string($challenge)||!preg_match('/^[a-f0-9]{32}$/D',$challenge))
                return new \WP_Error('invalid','Invalid probe',['status'=>400]);
            if((int)$wpdb->get_var("SELECT 1 FROM {$wpdb->options} WHERE option_name='siteurl' LIMIT 1")!==1||$wpdb->last_error)
                return new \WP_Error('unavailable','Unavailable',['status'=>503]);
            return new \WP_REST_Response(['boot'=>'fixvibe-ready','challenge'=>$challenge],200,['Cache-Control'=>'no-store, private']);
        }
    ]);
});
function v4_bridge_post($stage,$binding){
    $origin=v4_bridge_origin();
    v4_assert($origin&&is_ssl()&&!is_multisite()&&wp_is_file_mod_allowed('fixvibe')&&v4_bridge_allow()
        &&in_array($stage,['available','prepared','armed','apply_registered_package','readback'],true)
        &&($binding['tool']??null)==='package_update'&&($binding['site']??null)===site_identity(),'recovery_unavailable');
    $fields=['site','tool'];
    if($stage!=='available'){
        $kind=$binding['kind']??'';
        $fields=array_merge($fields,['installation','owner','request_id','slug','kind','sha256','before','before_tree_sha256']);
        if($stage!=='prepared')$fields=array_merge($fields,['snapshot_id','digest','expected','tree_sha256']);
        v4_assert(v4_bridge_listed($kind,$binding['slug']??'')&&current_user_can('manage_options')
            &&current_user_can($kind==='plugin'?'update_plugins':'update_themes')
            &&$binding['owner']===get_current_user_id()&&v4_uuid_ok($binding['request_id'])
            &&v4_uuid_ok($binding['installation'])&&$binding['installation']===(raw_option('fxv_v4_installation')['id']??null)
            &&$binding['before']['installed']===true&&$binding['before']['active']===false,'recovery_unavailable');
    }
    v4_assert(count($binding)===count($fields)&&!array_diff(array_keys($binding),$fields),'recovery_unavailable');
    try{
        $nonce=bin2hex(random_bytes(16));
        $payload=json_encode(compact('stage','binding','nonce'),JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES);
        $reply=wp_safe_remote_post($origin.'/v4/recovery',[
            'timeout'=>$stage==='available'?3:12,'redirection'=>0,'sslverify'=>true,'user-agent'=>'FIXVIBE/4',
            'headers'=>['Accept'=>'application/json','Content-Type'=>'application/json','Cache-Control'=>'no-store',
                'Authorization'=>'Bearer '.FIXVIBE_V4_RECOVERY_KEY],
            'body'=>$payload,'data_format'=>'body','limit_response_size'=>4097,
        ]);
        if(is_wp_error($reply)||wp_remote_retrieve_response_code($reply)!==200||
            strtolower(trim(explode(';',wp_remote_retrieve_header($reply,'content-type'))[0]))!=='application/json')throw new \RuntimeException();
        $raw=wp_remote_retrieve_body($reply);
        if(!is_string($raw)||strlen($raw)>4096)throw new \RuntimeException();
        $data=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
        if(!is_array($data)||($data['nonce']??null)!==$nonce||($data['binding']??null)!==v4_obj_hash($binding)||
            ($data['verified']??null)!==true||($data['healthy']??null)!==true||!is_int($data['expires']??null)||
            $data['expires']<=time()||$data['expires']>time()+45)throw new \RuntimeException();
        // Keep host details, diagnostic data and request-specific nonces out
        // of the ledger and the approval hash. Only fixed proof fields pass.
        return array_intersect_key($data,array_flip(['verified','healthy','expires','binding','snapshot_id',
            'restore_tested','owner_approved','space_ok','digest','target_version','tree_sha256']));
    }catch(\Throwable $error){
        // Provider errors can contain private paths, request headers and URLs.
        throw new \RuntimeException('recovery_unavailable');
    }
}
