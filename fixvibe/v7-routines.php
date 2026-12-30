<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v7-policy.php';

// Owner preference, not bearer authority. The current WP role, exact grant,
// policy and live callback are checked independently for every write.
function v7_option($uid){return 'fxv_routines_'.(int)$uid;}
function v7_text($text){
    return v4_plain($text,8000,true)&&!preg_match('~(?:https?://|www\.|javascript:|data:|&(?:lt|gt|#\d+|#x[\da-f]+);|\{\{|\}\})~iu',$text);
}
function v7_eligible($r){
    $name=$r['name'];$a=$r['args'];$fields=v7_fields()[$name]??null;
    if(!$fields||!is_ssl()||is_multisite()||$r['mode']==='dry_run'||$r['risk']!=='R2'
        ||empty($r['undo_scope'])||empty($r['plan']['rollback'])||!empty($r['ctx']['direct'])
        ||isset($a['fleet'])||isset($a['payload']['fleet'])||isset($r['original_plan_hash']))return false;
    // The existing plan builders validate object permissions, schema and the
    // CSS property grammar. Never allow arbitrary HTML, links, CSS or metadata.
    if($name==='custom_css_patch')return !empty($a['input']);
    $input=in_array($name,['text_edit','block_edit'],true)?['after'=>$a['after']]:($a['input']??[]);
    if(!$input||array_diff(array_keys($input),$fields))return false;
    foreach($input as $k=>$text){
        if(in_array($k,['post_id','previous_id','image_id'],true)&&is_int($text))continue;
        if(!v7_text($text))return false;
    }
    return true;
}
function v7_choices($r){
    if(!v7_eligible($r)||$r['owner_id']!==get_current_user_id()||!current_user_can('manage_options'))return [];
    $key=raw_option('fxv_keys')[$r['kid']]??null;
    if(!$key||!owner($key)||!in_array($key['v4']['revision']??null,[V4_REVISION,V8_PREVIOUS],true)
        ||v4_ledger_scope($r['kid'],$key,$r['ctx'])!==$r['scope'])return [];
    $allowed=$key['v4']['tools'];
    $items=[];
    foreach(v7_fields() as $name=>$fields){
        if(($allowed[$name]??null)!=='review'||!v4_available($name,$r['owner_id']))continue;
        if($name==='shop_edit'&&$r['name']!=='shop_edit')continue;
        if($name==='editorial_update'&&array_diff(v7_dependencies(),array_keys($allowed)))continue;
        $items[$name]=$fields;
    }
    return $items;
}
function v7_prepare($r,$tools){
    $choices=v7_choices($r);
    v4_require(is_array($tools)&&$tools&&count($tools)<=count($choices)&&in_array($r['name'],$tools,true)
        &&wp_get_session_token()!==''&&trust_login($r['owner_id'],hash('sha256',hash('sha256',wp_get_session_token()))),'invalid_routine');
    $approved=[];
    foreach($tools as $tool){
        v4_require(is_string($tool)&&isset($choices[$tool])&&!isset($approved[$tool]),'invalid_routine');
        $approved[$tool]=$choices[$tool];
    }
    $g=['id'=>bin2hex(random_bytes(16)),'kind'=>'routine','owner'=>$r['owner_id'],'scope'=>$r['scope'],'kid'=>$r['kid'],
        'tools'=>array_keys($approved),'fields'=>$approved,'revision'=>raw_option('fxv_keys')[$r['kid']]['v4']['revision'],'created'=>time(),'origin'=>$r['operation_id']];
    if(isset($approved['shop_edit'])){
        $g['product']=$r['args']['id'];
        $g['amount']=$r['plan']['expected'];
        $g['currency']=get_woocommerce_currency();
    }
    return $g;
}
function v7_local($kid,$key,$ctx){
    if(!is_ssl()||is_multisite()||!current_user_can('manage_options')||!owner($key)
        ||$key['user']!==get_current_user_id()||v5_writes_paused())return null;
    $scope=v4_ledger_scope($kid,$key,$ctx);
    $g=raw_option(v7_option($key['user']))[$scope]??null;
    if(!$g||$g['scope']!==$scope||$g['kid']!==$kid||$g['owner']!==$key['user']||$g['revision']!==($key['v4']['revision']??null)||!in_array($g['revision'],[V4_REVISION,V8_PREVIOUS],true))return null;
    try{v4_live_key($kid,$key);}catch(\Throwable $error){return null;}
    return $g;
}
function v7_match($r){
    if(!v7_eligible($r))return null;
    $key=raw_option('fxv_keys')[$r['kid']]??null;
    $g=$key?v7_local($r['kid'],$key,$r['ctx']):null;
    $name=$r['name'];
    if(!$g||$g['scope']!==$r['scope']||($g['fields'][$name]??null)!==v7_fields()[$name]
        ||!v4_available($name,$g['owner']))return null;
    if($name==='shop_edit'){
        $price=(float)$r['plan']['expected'];$original=(float)$g['amount'];
        if($r['args']['id']!==$g['product']||get_woocommerce_currency()!==$g['currency']
            ||$original<=0||$price<$original*0.9||$price>$original*1.1)return null;
    }
    return $g;
}
function v7_save($g,$r){
    $key=raw_option('fxv_keys')[$g['kid']]??null;
    if(!$key||v5_writes_paused()||!current_user_can('manage_options')||$key['user']!==get_current_user_id()
        ||v4_ledger_scope($g['kid'],$key,$r['ctx'])!==$g['scope'])return false;
    try{v4_live_key($g['kid'],$key);}catch(\Throwable $error){return false;}
    $name=v7_option($g['owner']);$rules=raw_option($name)?:[];
    $rules[$g['scope']]=$g;
    return update_option($name,$rules,false);
}
function v7_stop($id){
    $lock=v4_lock();
    try{
        v4_require(is_ssl()&&current_user_can('manage_options')&&is_string($id),'invalid_routine');
        $name=v7_option(get_current_user_id());$rules=raw_option($name)?:[];
        foreach($rules as $scope=>$g)if($g['id']===$id){
            unset($rules[$scope]);v4_require(update_option($name,$rules,false),'save_failed');
            log_event('FIXVIBE','routine revoked • '.$g['origin']);return;
        }
        v4_require(false,'invalid_routine');
    }finally{v4_unlock($lock);}
}
function v7_banner(){
    foreach(raw_option(v7_option(get_current_user_id()))?:[] as $g){
        echo '<section role="status"><h3>',esc_html(onboarding_text('Saved editorial access','مجوز مستمر ویرایش')), '</h3>',v5_connection_label($g),
            '<p><bdi>',esc_html(implode(', ',$g['tools'])),'</bdi></p>';
        if(isset($g['product']))echo '<p>',esc_html(onboarding_text('Product','محصول')),' #',(int)$g['product'],' ±10% · ',esc_html($g['amount'].' '.$g['currency']),'</p>';
        action_form('end_routine',$g['id']);
        echo '<button>',esc_html(onboarding_text('Revoke saved access','لغو مجوز مستمر')),'</button></form></section>';
    }
}
function v7_form($r){
    $items=v7_choices($r);
    if(!isset($items[$r['name']]))return;
    echo '<details class="fxv-routine"><summary>',esc_html(onboarding_text('Allow recurring editorial changes','مجوز مستمر تغییرات روزمره')),'</summary>',
        v5_connection_label($r),'<p>',esc_html(onboarding_text(
        'Applies immediately to this change and future selected edits across this site, including published pages and shared media. All chats with this grant are covered, even after logout. Replaces the saved selection for this connection. Revoke in FIXVIBE.',
        'این تغییر و ویرایش‌های انتخابی بعدی در کل همین سایت، از جمله صفحات منتشرشده و رسانهٔ مشترک، بدون پرسش دوباره انجام می‌شود. تمام گفتگوهای دارای همین مجوز حتی پس از خروج شما مشمول‌اند. انتخاب قبلی این اتصال جایگزین می‌شود. از پنل فیکس‌وایب قابل لغو است.')),'</p>',
        '<form method="post" action="',esc_url(admin_url('admin-post.php')),'"><input type="hidden" name="action" value="fxv_v4_decide">',
        '<input type="hidden" name="fxv_operation" value="',esc_attr($r['operation_id']),'"><input type="hidden" name="fxv_decision" value="routine">',
        '<input type="hidden" name="fxv_review_nonce" value="',esc_attr(wp_create_nonce(v4_approval_binding($r,'routine'))),'">';
    foreach($items as $name=>$fields){
        $title=onboarding_fa()?v4_registry()[$name]['example_fa']:ucfirst(str_replace('_',' ',$name));
        if($name==='shop_edit')$title=onboarding_text('Only this product, within 10% of the approved price','فقط همین محصول، حداکثر ۱۰٪ بالاتر یا پایین‌تر از قیمت تأییدشده');
        echo '<label style="display:block"><input type="checkbox" name="fxv_tools[]" value="',esc_attr($name),'"',
            $r['name']===$name?' required':'','> ',esc_html($title),' <bdi dir="ltr">',esc_html(implode(', ',$fields)),'</bdi></label>';
    }
    echo '<button type="submit">',esc_html(onboarding_text('Approve and save selected access','تأیید و ذخیرهٔ مجوزهای انتخابی')),'</button></form></details>';
}
