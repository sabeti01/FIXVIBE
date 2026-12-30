<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v5-drafts.php';
require_once __DIR__.'/v7-routines.php';

// Session decisions live in WordPress. An assistant cannot mint or renew one.
const V5_SESSION_TOOLS=[
    'draft_create','draft_revise','post_terms_patch','post_revise','text_edit',
    'block_edit','link_edit','elementor_edit','seo_edit','media_edit','media_attach',
    'media_detach','theme_logo_set','custom_css_patch','custom_css_remove',
    'translation_link','comment_moderate','settings_patch','redirect_save','shop_edit'
];
function v5_eligible($r){
    return is_ssl()&&!is_multisite()&&$r['mode']!=='dry_run'
        &&in_array($r['risk'],['R1','R2'],true)&&in_array($r['name'],V5_SESSION_TOOLS,true)
        &&empty($r['ctx']['direct'])&&!isset($r['args']['fleet'])&&!isset($r['args']['payload']['fleet'])
        &&!empty($r['undo_scope'])&&($r['plan']['rollback']??false)===true;
}
function v5_option($owner){return 'fxv_session_'.(int)$owner;}
function v5_connection_label($r){
    $name=raw_option('fxv_keys')[$r['kid']]['name']??'FIXVIBE';
    return '<p>اتصال <bdi>'.esc_html($name).'</bdi> · شناسهٔ مجوز <code dir="ltr">'.esc_html(substr($r['scope'],0,12)).'</code></p>';
}
function v5_choices($r){
    if(!v5_eligible($r)||$r['owner_id']!==get_current_user_id()||!current_user_can('manage_options'))return [];
    $key=raw_option('fxv_keys')[$r['kid']]??null;
    if(!$key||!owner($key)||!isset($key['v4'])||$r['scope']!==v4_ledger_scope($r['kid'],$key,$r['ctx']))return [];
    $items=[];
    foreach(V5_SESSION_TOOLS as $name){
        if(isset($r['original_plan_hash'])&&!in_array($name,V5_DRAFT_TOOLS,true))continue;
        if(in_array($key['v4']['tools'][$name]??null,['review','direct_low_risk'],true)&&v4_available($name,$r['owner_id']))
            $items[$name]=v4_registry()[$name]['example_fa'];
    }
    return $items;
}
function v5_prepare_session($r,$tools){
    $available=v5_choices($r);
    v4_require(is_array($tools)&&$tools&&count($tools)<=count($available)&&isset($available[$r['name']])
        &&in_array($r['name'],$tools,true)&&wp_get_session_token()!=='','invalid_session');
    $chosen=[];
    foreach($tools as $name){
        v4_require(is_string($name)&&isset($available[$name])&&!isset($chosen[$name]),'invalid_session');
        $chosen[$name]=true;
    }
    $login=hash('sha256',hash('sha256',wp_get_session_token()));
    v4_require(trust_login($r['owner_id'],$login),'invalid_session');
    $key=raw_option('fxv_keys')[$r['kid']];
    return ['id'=>bin2hex(random_bytes(16)),'owner'=>$r['owner_id'],'scope'=>$r['scope'],'kid'=>$r['kid'],
        'login'=>$login,'tools'=>array_keys($chosen),'until'=>min(time()+900,$key['until']),
        'remaining'=>20,'origin'=>$r['operation_id']];
}
function v5_active($grant){
    if(!is_array($grant)||!is_ssl()||is_multisite()||$grant['owner']!==get_current_user_id()
        ||$grant['remaining']<1||$grant['until']<=time()||!current_user_can('manage_options'))return false;
    $key=raw_option('fxv_keys')[$grant['kid']]??null;
    if(!$key||!owner($key)||$key['user']!==$grant['owner']||!trust_login($grant['owner'],$grant['login']))return false;
    try{v4_live_key($grant['kid'],$key);}catch(\Throwable $error){return false;}
    return true;
}
function v5_match($r){
    if($routine=v7_match($r))return $routine;
    if(!v5_eligible($r))return null;
    if($rule=v5_draft_match($r))return $rule;
    $grant=raw_option(v5_option($r['owner_id']));
    if(!$grant||$grant['scope']!==$r['scope']||$grant['kid']!==$r['kid']
        ||!in_array($r['name'],$grant['tools'],true)||!v5_active($grant))return null;
    return $grant;
}
// Called only under the mutation lock, after a fresh gateway callback and plan comparison.
function v5_consume($r){
    $grant=v5_match($r);
    v4_require($grant&&$grant['id']===$r['decision']['session'],'session_ended');
    if(($grant['kind']??'')==='routine'){
        log_event('FIXVIBE','routine • '.$r['name'].' • '.$r['operation_id']);
        return;
    }
    if(($grant['kind']??'')==='drafts'){
        log_event('FIXVIBE','draft rule • '.$r['name'].' • '.$r['operation_id']);
        return;
    }
    $grant['remaining']--;
    v4_require(update_option(v5_option($r['owner_id']),$grant,false),'session_unavailable');
    log_event('FIXVIBE','session • '.$r['name'].' • '.$r['operation_id']);
}
function v5_stop($id){
    $lock=v4_lock();
    try{
        $owner=get_current_user_id();
        $g=raw_option(v5_option($owner));
        v4_require(is_ssl()&&current_user_can('manage_options')&&$g&&$g['id']===$id
            &&$g['owner']===$owner&&delete_option(v5_option($owner)),'invalid_session');
        log_event('FIXVIBE','stop • '.$g['origin']);
    }finally{v4_unlock($lock);}
}
function v5_banner(){
    v7_banner();
    v5_draft_banner();
    $g=raw_option(v5_option(get_current_user_id()));
    if(!v5_active($g))return;
    echo '<section role="status" dir="rtl"><h3>نشست مدیریتی فعال</h3><p><bdi>',esc_html(site_identity()),
        '</bdi> · تا ',esc_html(wp_date('H:i:s',$g['until'])),' · ',(int)$g['remaining'],' تغییر باقی‌مانده</p>',
        v5_connection_label($g),'<p><bdi>',esc_html(implode(', ',$g['tools'])),'</bdi></p>';
    action_form('end_session',$g['id']);
    echo '<button>پایان فوری نشست</button></form></section>';
}
function v5_session_form($r){
    $items=v5_choices($r);
    if(!isset($items[$r['name']]))return;
    $op=$r['operation_id'];
    echo '<details dir="rtl"><summary>تأیید یک‌باره برای نشست مدیریتی</summary>',
        v5_connection_label($r),
        '<p>این تغییر و حداکثر ۲۰ تغییر بعدی با ابزارهای انتخابی، روی همین سایت و با همین مجوز اتصال تا ۱۵ دقیقه اجرا می‌شوند. ',
        'همهٔ گفتگوهایی که این مجوز را دارند مشمول می‌شوند. فقط عملیات قابل بازگردانی مجاز است. ',
        'خروج مدیر یا پایان دستی، نشست را می‌بندد. نشست عمومی قبلی شما جایگزین می‌شود.</p>',
        '<form method="post" action="',esc_url(admin_url('admin-post.php')),'">',
        '<input type="hidden" name="action" value="fxv_v4_decide">',
        '<input type="hidden" name="fxv_operation" value="',esc_attr($op),'">',
        '<input type="hidden" name="fxv_decision" value="session">',
        '<input type="hidden" name="fxv_review_nonce" value="',esc_attr(wp_create_nonce(v4_approval_binding($r,'session'))),'">';
    foreach($items as $name=>$label){
        echo '<label style="display:block"><input type="checkbox" name="fxv_tools[]" value="',esc_attr($name),'"',
            $r['name']===$name?' required':'','> ',esc_html($label),' <code>',esc_html($name),'</code></label>';
    }
    echo '<button type="submit">تأیید این تغییر و شروع نشست</button></form></details>';
    if(!isset($r['original_plan_hash']))v5_draft_form($r,$items);
}
