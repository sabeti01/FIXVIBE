<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v4-registry.php';
require_once __DIR__.'/v7-policy.php';
require_once __DIR__.'/v4-ledger.php';
require_once __DIR__.'/v4-actions.php';
require_once __DIR__.'/v4-packages.php';
require_once __DIR__.'/v4-projections.php';
require_once __DIR__.'/v4-panel.php';
require_once __DIR__.'/v7-editorial.php';
require_once __DIR__.'/v6-drafts.php';
require_once __DIR__.'/v6-tools.php';

// This is a distinct, opt-in protocol. No v3 product key becomes a v4 key.
function v4_location(){
    return ['site'=>site_identity(),'rest_url'=>rest_url('fixvibe/v1/mcp'),'blog_id'=>(int)get_current_blog_id(),
        'network_id'=>is_multisite()?(int)get_current_network_id():0];
}
function v4_enabled(){
    try{v4_current_policy(get_current_user_id());return true;}
    catch(\Throwable $error){return false;}
}
// Only an explicit admin check or central pairing triggers this outbound probe.
// No ticket, site URL, cookie, policy, account or access token is sent.
function v4_gateway_check(&$detail=null,$require_v4=true,$allow_previous=false){
    $detail=[];
    v4_require(is_ssl()&&current_user_can('manage_options')&&gateway()===CENTRAL_GATEWAY,'policy_denied');
    $r=wp_safe_remote_get(CENTRAL_GATEWAY.'/health',['timeout'=>7,'redirection'=>0,'sslverify'=>true,
        'user-agent'=>'FIXVIBE/4','limit_response_size'=>4096,'headers'=>['Accept'=>'application/json','Cache-Control'=>'no-cache','X-Fixvibe-Contract'=>V4_REVISION]]);
    if(is_wp_error($r)){
        // Return a category only. Transport messages may include private server details.
        $message=$r->get_error_message();
        if(preg_match('/could not resolve|name resolution|cURL error 6\b/i',$message))return 'dns';
        if(preg_match('/certificate|SSL|TLS|cURL error (?:35|51|60|77)\b/i',$message))return 'tls';
        if(preg_match('/timed? out|cURL error 28\b/i',$message))return 'timeout';
        return 'network';
    }
    $status=wp_remote_retrieve_response_code($r);
    $ray=wp_remote_retrieve_header($r,'cf-ray');
    $marker=wp_remote_retrieve_header($r,'cf-mitigated');
    $body=wp_remote_retrieve_body($r);
    if(is_string($ray)&&preg_match('/^[0-9a-f]{16,24}(?:-[a-z]{3})?$/iD',$ray))$detail['ray']=$ray;
    if(in_array($status,[403,429,503],true)&&($marker==='challenge'||(isset($detail['ray'])&&
        preg_match('~Attention Required! \| Cloudflare|cf-error-details|/cdn-cgi/challenge-platform/|Sorry, you have been blocked~i',$body))))return 'edge_block';
    if($status===403)return 'blocked';
    if($status===429)return 'rate_limited';
    if($status!==200)return 'http';
    $data=json_decode($body,true,8);
    if(!is_array($data)||($data['service']??null)!=='FIXVIBE Connect'||($data['mcp']??null)!==CENTRAL_GATEWAY.'/api/mcp')return 'invalid';
    if(($data['ready']??null)!==true)return 'unavailable';
    if($require_v4){
        if(!is_array($data['profiles']??null)||!in_array('public_v4',$data['profiles'],true))return 'incompatible';
        $revision=$data['revision']??null;
        if($allow_previous&&in_array($revision,[V7_PREVIOUS,V8_PREVIOUS],true)&&($data['form_handoff']??false)===true&&($data['review_rollout']??false)===true){
            $detail[$revision===V8_PREVIOUS?'rc7':'rc6']=true;
        }elseif($allow_previous&&$revision===V6_CLASSIC&&in_array($data['version']??null,['6.0.0-rc.2','6.0.0-rc.3','6.0.0-rc.4'],true)
            &&($data['form_handoff']??false)===true&&($data['review_rollout']??false)===true){
            $detail['classic']=true;
        }elseif($allow_previous&&$revision===V6_RC5&&($data['form_handoff']??false)===true&&($data['review_rollout']??false)===true){
            $detail['rc5']=true;
        }elseif($revision!==V4_REVISION){
            if(!$allow_previous||$revision!==V6_PREVIOUS||($data['version']??null)!=='5.0.0-rc.3'
                ||($data['form_handoff']??false)!==true||($data['review_rollout']??false)!==true)return 'incompatible';
            $detail['previous']=true;
        }
    }
    if(($data['form_handoff']??false)===true)$detail['form_handoff']=true;
    if(($data['codex_loopback']??false)===true)$detail['codex_loopback']=true;
    return 'ready';
}
function v4_gateway_notice($code,$detail=[]){
    if($code==='dns')return onboarding_text('DNS could not resolve the gateway. Check DNS on the WordPress host.','میزبان وردپرس نشانی درگاه را پیدا نکرد. تنظیمات DNS هاست را بررسی کنید.');
    if($code==='tls')return onboarding_text('TLS failed. Check the server clock and certificate chain. Keep certificate checks enabled.','اتصال امن برقرار نشد. ساعت میزبان و زنجیرهٔ گواهی TLS را بررسی کنید. اعتبارسنجی را روشن نگه دارید.');
    if($code==='timeout')return onboarding_text('Gateway timed out. Check outbound HTTPS and retry.','درگاه به‌موقع پاسخ نداد. دسترسی خروجی HTTPS را بررسی و دوباره تلاش کنید.');
    $note=!onboarding_fa()?match($code){
        'edge_block'=>'Cloudflare stopped this request before sign-in. Send the time and reference ID to the gateway operator.',
        'rate_limited'=>'Too many requests. Wait a few minutes before checking again.',
        'blocked'=>'The gateway returned HTTP 403. Check outbound access and gateway restrictions.',
        'network'=>'Could not reach the gateway securely. Check DNS, TLS and WordPress outbound access.',
        'unavailable'=>'The gateway is temporarily unavailable. Try again later.',
        'incompatible'=>'This gateway does not support the selected tools. Your saved permissions have not changed.',
        'codex_disabled'=>'Codex sign-in is unavailable on this gateway. No new site access was issued. Contact the gateway operator or choose ChatGPT.',
        'ready'=>'The gateway is reachable and compatible. Sign-in and live permissions still need verification.',
        default=>'Invalid gateway response. Check service status and HTTPS access.'
    }:match($code){
        'edge_block'=>'مسیر این میزبان در Cloudflare متوقف شد. شناسهٔ خطا و زمان را به مسئول درگاه بدهید. این بررسی پیش از ورود به حساب انجام می‌شود.',
        'rate_limited'=>'تعداد درخواست‌ها زیاد است. چند دقیقه بعد دوباره بررسی کنید.',
        'blocked'=>'درگاه به درخواست این میزبان پاسخ ۴۰۳ داد. دسترسی خروجی میزبان و محدودیت‌های درگاه را بررسی کنید.',
        'network'=>'ارتباط امن با درگاه برقرار نشد. DNS، گواهی TLS و دسترسی خروجی وردپرس را بررسی کنید.',
        'unavailable'=>'درگاه در حال حاضر آمادهٔ پذیرش اتصال نیست. کمی بعد دوباره امتحان کنید.',
        'incompatible'=>'درگاه از ابزارهای انتخابی پشتیبانی نمی‌کند. مجوزهای ذخیره‌شده تغییر نکرده‌اند.',
        'codex_disabled'=>'ورود به Codex روی این درگاه فعال نیست. مجوز جدیدی صادر نشد. با مدیر درگاه تماس بگیرید یا ChatGPT را انتخاب کنید.',
        'ready'=>'درگاه از این میزبان در دسترس است و فهرست ابزارها سازگار است. هنوز ورود به حساب و مجوز اجرای ابزارها بررسی نشده است.',
        default=>'پاسخ معتبر از درگاه دریافت نشد. وضعیت سرویس و مسیر HTTPS را بررسی کنید.'
    };
    if($code!=='ready'&&is_string($detail['ray']??null)&&preg_match('/^[0-9a-f]{16,24}-[A-Z]{3}$/D',$detail['ray'])){
        $note.=onboarding_text(' Reference ',' شناسهٔ پیگیری ').$detail['ray'].' · '.gmdate('Y-m-d H:i').' UTC';
    }
    return $note;
}
function v4_current_policy($uid){
    $local=raw_option('fxv_v4_installation');
    $policy=raw_option('fxv_v4_policies')[$uid]??null;
    v4_require(is_ssl()&&gateway()===CENTRAL_GATEWAY&&!(defined('FIXVIBE_DISABLE_PUBLIC_V4')&&FIXVIBE_DISABLE_PUBLIC_V4)
      &&!empty($policy['tools'])&&v6_policy_compatible($policy)&&$local&&$local['location']===v4_location()
      &&$policy['installation_id']===$local['id']&&user_can($uid,'manage_options'),'reconnect_required');
    return $policy+v4_location();
}
function v4_available($name,$uid){
    return v4_blocker($name,$uid)===null;
}
// Report the same failed condition used for authorization. Never infer the
// cause from the first prerequisite in the registry.
function v4_blocker($name,$uid){
    $item=v4_registry()[$name]??null;
    if(!$item||$item['disabled_reason'])return 'unsupported';
    if(in_array($name,['editorial_state','editorial_update'],true)&&(!class_exists('WP_HTML_Tag_Processor')||!method_exists('WP_HTML_Tag_Processor','set_attribute')))return 'html_processor';
    if(in_array($name,V6_ALL_PHP,true)){
        if(is_multisite())return 'single_site';
        if(!wp_is_file_mod_allowed('fixvibe'))return 'file_mods';
        if(!function_exists('token_get_all'))return 'tokenizer';
    }
    foreach($item['required_wp_caps'] as $cap){
        if($cap==='edit_post')continue; // checked against the exact object
        if(!user_can($uid,$cap))return 'capability';
    }
    if($item['min_risk']!=='R0'&&(!function_exists('openssl_encrypt')||!function_exists('openssl_decrypt')))return 'openssl';
    if(is_multisite()&&($item['min_risk']==='R3'||$item['domain']==='users'))return 'single_site';
    if(in_array($name,['text_edit','link_edit','block_edit'],true)&&(!method_exists('WP_HTML_Tag_Processor','next_token')||!method_exists('WP_HTML_Tag_Processor','get_modifiable_text')))return 'html_processor';
    foreach($item['prerequisites'] as $dep){
        if(!match($dep){
            'one_seo_provider'=>defined('WPSEO_VERSION')!==defined('RANK_MATH_VERSION'),
            'elementor'=>did_action('elementor/loaded')&&class_exists('\Elementor\Plugin'),
            'woocommerce'=>function_exists('wc_get_product'),
            'polylang'=>function_exists(__NAMESPACE__.'\v4_polylang_ready')&&v4_polylang_ready(),
            'abilities'=>function_exists('wp_get_abilities'),
            'custom_logo'=>function_exists(__NAMESPACE__.'\v4_logo_ready')&&v4_logo_ready(),
            'image_decode'=>function_exists(__NAMESPACE__.'\v4_upload_ready')&&v4_upload_ready(),
            'independent_recovery'=>v4_recovery_ready($name),
            default=>v6_extra($name)&&v6_dependency($dep,$name)
        })return $dep;
    }
    return null;
}
function v4_set_policy($selected,$minutes=0,$expected=null,$revision=V4_REVISION){
    $uid=get_current_user_id();
    v4_require(is_ssl()&&current_user_can('manage_options')&&gateway()===CENTRAL_GATEWAY&&is_array($selected),'policy_denied');
    $tools=[];
    foreach($selected as $name=>$mode){
        if($mode==='off')continue;
        $item=v4_registry()[$name]??null;
        v4_require($item&&v4_available($name,$uid)&&($item['min_risk']==='R0'?$mode==='read':
            ($mode==='review'||($item['direct_allowed']&&$mode==='direct_low_risk'))),'policy_denied');
        $tools[$name]=$mode;
    }
    $direct=in_array('direct_low_risk',$tools,true);
    if(in_array($revision,[V6_CLASSIC,V6_RC5,V7_PREVIOUS,V8_PREVIOUS],true)){
        v4_require($expected===0&&!$direct&&!$minutes&&$tools&&$tools===v6_launch_policy(),'policy_denied');
    }elseif($revision!==V4_REVISION){
        v4_require($revision===V6_PREVIOUS&&$expected===0&&!$direct&&!$minutes&&$tools
            &&$tools===v6_common_launch(v6_launch_policy()),'policy_denied');
    }
    if(array_intersect(V6_PHP_TOOLS,array_keys($tools)))v4_require(!array_diff(V6_PHP_TOOLS,array_keys($tools)),'incomplete_php_permissions');
    if(array_intersect(V6_PROJECT_TOOLS,array_keys($tools)))v4_require(!array_diff(V6_ALL_PHP,array_keys($tools)),'incomplete_project_permissions');
    v4_require(!$direct||in_array($minutes,[15,60,240],true),'direct_expiry_required');
    if($tools&&array_diff($tools,['read']))v4_require(isset($tools['operation_status']),'status_required');
    if(isset($tools['editorial_update']))v4_require(!array_diff(v7_dependencies(),array_keys($tools)),'incomplete_editorial_permissions');
    if(isset($tools['result_page']))v4_require(isset($tools['read_file']),'read_file_required');
    if(isset($tools['restore_file']))v4_require((bool)array_intersect(['write_file','edit_file','selective_patch','delete_file'],array_keys($tools)),'asset_edit_required');
    $token=v4_lock();
    try{
        $policies=raw_option('fxv_v4_policies')??[];
        $epoch=(int)($policies[$uid]['epoch']??0);
        v4_require($expected===null||$expected===$epoch,'stale_policy');
        $local=raw_option('fxv_v4_installation');
        if(!$local||$local['location']!==v4_location()){
            $local=['id'=>wp_generate_uuid4(),'location'=>v4_location()];
            v4_require(update_option('fxv_v4_installation',$local,false),'installation_error');
            $policies=[];
        }
        ksort($tools);
        $policies[$uid]=['epoch'=>$epoch+1,'tools'=>$tools,'installation_id'=>$local['id'],'revision'=>$revision,
            'direct_until'=>$direct?time()+$minutes*60:0];
        v4_fence($token);
        v4_require(update_option('fxv_v4_policies',$policies,false),'save_failed');
        v5_forget_rules($uid);
        return $policies[$uid];
    }finally{v4_unlock($token);}
}
function v4_live_key($kid,$key){
    $live=raw_option('fxv_keys')[$kid]??null;
    v4_require($live&&$live===$key&&owner($live)&&!empty($live['central'])&&content_only($live)&&$live['mode']==='review'
        &&$live['profile']==='public_v4'&&$live['v4']===v4_current_policy($live['user']),'reconnect_required');
    return $live['v4'];
}
function v4_guard($kid,$key,$name,$ctx,$request_id,$effect=false,$routine=false){
    $v=v4_live_key($kid,$key);
    $mode=$v['tools'][$name]??null;
    v4_require($mode&&get_current_user_id()===(int)$key['user']&&v4_available($name,$key['user']),'tool_denied');
    v4_require(is_string($ctx['actor']??null)&&preg_match('/^[a-f0-9]{64}$/D',$ctx['actor'])&&v4_uuid_ok($ctx['grant']??null)
        &&is_bool($ctx['direct']??null)&&is_string($ctx['proof']??null)&&strlen($ctx['proof'])<=6000,'invalid_grant');
    if($mode==='direct_low_risk'&&$v['direct_until']<=time())$mode='review';
    if($effect){
        v5_require_writes();
        v4_require($mode!=='read'&&v4_uuid_ok($request_id)&&$ctx['proof']!==''&&(!$ctx['direct']||$mode==='direct_low_risk'),'grant_denied');
        $expected=['tool'=>$name,'request_id'=>$request_id,'installation_id'=>$v['installation_id'],'epoch'=>$v['epoch'],
            'actor'=>$ctx['actor'],'grant'=>$ctx['grant'],'direct'=>$ctx['direct']];
        if($routine)$expected['routine']=true;
        $reply=wp_safe_remote_post(CENTRAL_GATEWAY.'/api/grant/check',['method'=>'POST','redirection'=>0,'timeout'=>8,'sslverify'=>true,
            'headers'=>['Content-Type'=>'application/json'],'limit_response_size'=>4096,'body'=>wp_json_encode($expected+['proof'=>$ctx['proof']])]);
        v4_require(!is_wp_error($reply)&&wp_remote_retrieve_response_code($reply)===200,'grant_unavailable');
        $body=json_decode(wp_remote_retrieve_body($reply),true,8);
        v4_require(is_array($body)&&stable_args($body)===stable_args($expected+['valid'=>true]),'grant_denied');
        v4_live_key($kid,$key);
    }
    return $mode;
}
function v4_validate($value,$s){
    if(isset($s['enum'])&&!in_array($value,$s['enum'],true))return false;
    switch($s['type']??''){
        case 'integer':return is_int($value)&&$value>=($s['minimum']??-9007199254740991)&&$value<=($s['maximum']??9007199254740991);
        case 'boolean':return is_bool($value);
        case 'string':
            if(!is_string($value)||str_contains($value,"\0"))return false;
            $length=function_exists('mb_strlen')?mb_strlen($value,'UTF-8'):preg_match_all('/./us',$value);
            return $length!==false&&$length>=($s['minLength']??0)&&$length<=($s['maxLength']??65536)
                &&(!isset($s['pattern'])||preg_match('~'.$s['pattern'].'~uD',$value)===1);
        case 'array':
            if(!is_array($value)||count($value)<($s['minItems']??0)||count($value)>($s['maxItems']??100))return false;
            foreach($value as $item)if(!v4_validate($item,$s['items']))return false;
            return empty($s['uniqueItems'])||count(array_unique($value,SORT_REGULAR))===count($value);
        case 'object':
            if(!$value instanceof \stdClass)return false;
            $props=(array)$value;
            if(count($props)<($s['minProperties']??0)||array_diff($s['required']??[],array_keys($props)))return false;
            foreach($props as $k=>$val)if(!isset($s['properties'][$k])||!v4_validate($val,$s['properties'][$k]))return false;
            return true;
    }
    return false;
}
function v4_status_live($kid,$key){
    $v=v4_live_key($kid,$key);
    $tools=[];
    foreach($v['tools'] as $name=>$mode)if(v4_available($name,$key['user'])){
        $tools[$name]=$mode==='direct_low_risk'&&$v['direct_until']<=time()?'review':$mode;
    }
    return ['profile'=>'public_v4','central'=>true,'review'=>true,'read'=>true,'management'=>false,'draft_direct'=>false,
        'tools'=>(object)$tools,'writes_paused'=>v5_writes_paused(),'fixvibe'=>'8.0.0-rc.1','expires'=>gmdate('c',$key['until'])]+$v;
}
function v4_read($name,$args,$kid,$key,$ctx){
    if(v6_extra($name))return v6_tool_read($name,$args,$kid,$key,$ctx);
    switch($name){
        case 'editorial_state':return v7_editorial_read($args);
        case 'php_draft_slice':return v6_php_slice($args,$kid,$key,$ctx);
        case 'site_info':return ['site'=>site_identity(),'url'=>home_url(),'title'=>wp_strip_all_tags(get_bloginfo('name')),'wordpress'=>get_bloginfo('version'),'fixvibe'=>'8.0.0-rc.1','profile'=>'public_v4'];
        case 'capabilities':
            $g=v7_local($kid,$key,$ctx);
            return ['routine_tools'=>$g['tools']??[],'connection_ref'=>substr(v4_ledger_scope($kid,$key,$ctx),0,12)]+v4_status_live($kid,$key);
        case 'diagnose':return ['site'=>site_identity(),'https'=>is_ssl(),'permalinks'=>(bool)get_option('permalink_structure'),'multisite'=>is_multisite(),
            'recovery'=>v4_recovery_ready('package_update'),'wordpress'=>get_bloginfo('version'),'php'=>PHP_MAJOR_VERSION.'.'.PHP_MINOR_VERSION,'cron_disabled'=>defined('DISABLE_WP_CRON')&&DISABLE_WP_CRON];
        case 'operation_status':return v4_status($args['original_id'],$kid,$key,$ctx);
        case 'post_summary':return v4_post_summary($args['id']);
        case 'post_editor_state':return v4_editor_read($args['id'],v4_ledger_scope($kid,$key,$ctx));
        case 'post_terms_state':return v4_terms_read($args['id']);
        case 'theme_logo_state':return v4_logo_read();
        case 'recent_activity':case 'list_backups':return v4_history($name,$args,$kid,$key,$ctx);
        case 'rest_routes':case 'discover_abilities':case 'get_ability_info':case 'get_page_html':return v4_projection($name,$args);
        case 'member_read':return v4_member_read($args['id']);
        case 'comment_state':return v4_comment_read($args['id']);
        case 'roles_read':return v4_roles_read();
        case 'settings_read':return v4_settings_read();
        case 'custom_css_read':return v4_css_read();
        case 'plugin_inventory':return v4_inventory($name,$args);
        case 'theme_status':
            $result=v4_inventory($name,$args);
            if(isset($key['v4']['tools']['restore_theme'])&&v4_available('restore_theme',$key['user'])){
                $previous=get_option('fxv_previous');
                if($previous&&$previous['key']===v4_ledger_scope($kid,$key,$ctx)&&$previous['published']===get_stylesheet()){
                    // WordPress may finish assigning widgets on the first new request.
                    // A restore must still pin the exact post-switch state it reviewed.
                    $result['restore_point']=['slug'=>$previous['source'],'version'=>theme_state(get_stylesheet())];
                }
            }
            if(isset($key['v4']['tools']['snippet_state'])&&current_user_can('edit_css')&&v4_available('snippet_state',$key['user'])){
                $result['snippets']=[];
                foreach(array_slice(get_option('fxv_snippets',[]),0,100,true) as $slug=>$item){
                    $result['snippets'][]=['slug'=>$slug,'enabled'=>(bool)$item['enabled'],'sha256'=>hash('sha256',serialize($item))];
                }
            }
            return $result;
        case 'package_preflight':return v4_preflight($args);
        case 'shop_read':return v4_shop_read($args);
        case 'site_inventory':return inventory($args,$kid,$key);
        case 'content_types':return array_values(get_post_types(['public'=>true,'show_in_rest'=>true]));
        case 'read_content':
            wp_set_current_user(0);
            try{return central_read($args);}finally{wp_set_current_user($key['user']);}
        case 'seo_batch':
            v4_guard($kid,$key,'seo_read',$ctx,null);
            $rows=[];
            foreach($args['ids'] as $id)$rows[]=v4_seo_summary($id);
            return ['rows'=>$rows];
        case 'seo_read':return v4_seo_summary($args['id']);
        case 'audit_page':case 'document_slice':case 'elementor_read':
            central_post($args['id']);
            // No generic REST, file, ability or private management dispatch.
        case 'media_summary':case 'redirect_list':case 'elementor_widgets':
            $data=execute($name,$args,$kid);
            return central_result($name,$data,$key);
    }
    throw new \RuntimeException('tool_denied');
}
function v4_rpc($r,$kid,$key){
    $prev=get_current_user_id();$failed=false;
    $base=['jsonrpc'=>'2.0','id'=>null];
    try{
        wp_set_current_user($key['user']);
        $q=json_decode($r->get_body(),false,24,JSON_THROW_ON_ERROR);
        v4_require(($q->jsonrpc??null)==='2.0'&&($q->method??null)==='tools/call'&&($q->params->site_id??null)===site_identity(),'invalid_request');
        $base['id']=$q->id??null;$p=$q->params;$name=$p->name??'';
        $request=$p->request_id??null;
        if($name==='connector_status'&&!isset($p->v4)&&$request===null&&v4_validate($p->arguments??null,['type'=>'object','properties'=>[]])){
            $out=v4_status_live($kid,$key);
        }else{
            $item=is_string($name)?(v4_registry()[$name]??null):null;
            v4_require(($item['executor']??null)!=='fleet_coordinator','gateway_only');
            $auth=(array)($p->v4??[]);
            v4_require($item&&($auth['revision']??null)===$key['v4']['revision']&&($auth['epoch']??null)===$key['v4']['epoch']
                &&($auth['installation_id']??null)===$key['v4']['installation_id'],'contract_mismatch');
            $ctx=array_intersect_key($auth,array_flip(['actor','grant','proof','direct']));
            v4_require(v4_validate($p->arguments??null,$item['schema_in']),'invalid_arguments');
            $args=$r->get_json_params()['params']['arguments'];
            $policy=v4_guard($kid,$key,$name,$ctx,$request);
            if($item['min_risk']==='R0'){
                v4_require($request===null&&$policy==='read'&&!$ctx['direct'],'invalid_request');
                $out=v4_read($name,$args,$kid,$key,$ctx);
            }else{
                $mode=$auth['mode']??'submit';
                v4_require($r->get_route()==='/fixvibe/v1/intent'&&v4_uuid_ok($request)&&$policy!=='read'&&$ctx['proof']!==''
                    &&in_array($mode,['dry_run','submit','commit'],true),'invalid_request');
                v4_require($mode==='commit'?v4_uuid_ok($auth['plan_id']??null)&&preg_match('/^[a-f0-9]{64}$/D',$auth['plan_hash']??''):
                    !isset($auth['plan_id'])&&!isset($auth['plan_hash']),'invalid_plan');
                $out=v4_submit($name,$args,$kid,$key,$request,$ctx,$mode,$auth['plan_id']??'',$auth['plan_hash']??'');
            }
        }
    }catch(\Throwable $error){
        $failed=true;
        $code=$error->getMessage();
        $out=['error'=>preg_match('/^[a-z][a-z_]{2,46}$/D',$code)?$code:'request_denied'];
    }finally{wp_set_current_user($prev);}
    return $base+['result'=>['isError'=>$failed,'content'=>[['type'=>'text','text'=>wp_json_encode($out,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_INVALID_UTF8_SUBSTITUTE)]]]];
}
