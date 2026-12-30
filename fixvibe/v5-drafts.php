<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// A preference, never a credential. An OAuth refresh retains the grant ID.
// Replacement keys, grants, sites, roles and policy revisions require new consent.
const V5_DRAFT_TOOLS=['draft_create','draft_revise'];
function v5_draft_option($uid){return 'fxv_draft_rules_'.(int)$uid;}
function v5_forget_rules($uid){
    php_draft_forget(null,(int)$uid);
    delete_option(v7_option($uid));
    delete_option(v5_draft_option($uid));
    delete_option(v5_option($uid));
}
foreach(['set_user_role','remove_user_role','add_user_role','delete_user','remove_user_from_blog'] as $hook)
    add_action($hook,__NAMESPACE__.'\v5_forget_rules',10,1);

function v5_writes_paused(){
    global $wpdb;
    $flag=raw_option('fxv_writes_paused');
    return $flag!==null||!empty($wpdb->last_error);
}
function v5_require_writes(){
    v4_require(!v5_writes_paused(),'writes_paused');
}
function v5_set_pause($pause){
    v4_require(is_ssl()&&current_user_can('manage_options')&&($_SERVER['REQUEST_METHOD']??'')==='POST','not_authorized');
    $lock=v4_lock();
    try{
        if($pause){
            update_option('fxv_writes_paused','1',false);
            v4_require(raw_option('fxv_writes_paused')==='1','save_failed');
        }
        foreach(raw_option('fxv_keys')?:[] as $key){
            $uid=(int)$key['user'];
            v5_forget_rules($uid);
            v4_require(!raw_option(v5_option($uid))&&!raw_option(v7_option($uid))&&!raw_option(v5_draft_option($uid)),'save_failed');
        }
        delete_option('fxv_trusted_edit');
        v4_require(!raw_option('fxv_trusted_edit'),'save_failed');
        if(!$pause){
            delete_option('fxv_writes_paused');
            v5_require_writes();
        }
        log_event(wp_get_current_user()->user_login,$pause?'writes paused':'writes resumed');
    }finally{v4_unlock($lock);}
}
function v5_pause_panel(){
    $paused=v5_writes_paused();
    action_form($paused?'resume_writes':'pause_writes');
    echo '<button class="button">',esc_html($paused?onboarding_text('Resume changes','ازسرگیری تغییرات'):onboarding_text('Stop all FIXVIBE changes','توقف فوری همهٔ تغییرات')),'</button> ',
        esc_html(onboarding_text('Stops new writes and clears saved draft permissions and sessions. Existing site keys remain.','نوشتن جدید متوقف و مجوزهای مستمر و نشست‌ها پاک می‌شوند. کلیدهای سایت باقی می‌مانند.')),'</form>';
}
function v5_draft_safe($r){
    if(!v5_eligible($r)||!in_array($r['name'],V5_DRAFT_TOOLS,true)||v4_draft_risk('post')!=='R1')return false;
    $a=$r['args'];
    if($r['name']==='draft_create'){
        if(($a['type']??'')!=='post'||empty($r['plan']['editor_bound'])||$r['risk']!=='R1')return false;
        $fields=$a;
        unset($fields['type']);
    }else{
        // v4_editor_plan verifies the signed marker, author, type, status and
        // compare-and-swap hash again immediately before writing.
        if(($r['plan']['editor_scope']??null)!==$r['scope']||
            ($r['plan']['before']['type']??null)!=='post'||
            ($r['plan']['before']['value']['status']??null)!=='draft')return false;
        $fields=$a['input']??[];
    }
    if(!$fields||array_diff(array_keys($fields),['title','content','excerpt']))return false;
    foreach($fields as $text){
        if(!v4_plain($text,128000,true)||preg_match('~(?:https?://|www\.|javascript:|data:|&(?:lt|gt|#\d+|#x[\da-f]+);|\{\{|\}\})~iu',$text))return false;
    }
    return true;
}
function v5_draft_prepare($r,$tools){
    v4_require(v5_draft_safe($r)&&is_array($tools),'invalid_draft_rule');
    foreach($tools as $tool)v4_require(in_array($tool,V5_DRAFT_TOOLS,true),'invalid_draft_rule');
    $g=v5_prepare_session($r,$tools);
    unset($g['remaining'],$g['until'],$g['login']);
    $g['created']=time();
    $g['kind']='drafts';
    return $g;
}
function v5_draft_active($g){
    if(!is_array($g)||($g['kind']??'')!=='drafts'||!is_ssl()||is_multisite()||
       $g['owner']!==get_current_user_id()||!current_user_can('manage_options'))return false;
    $key=raw_option('fxv_keys')[$g['kid']]??null;
    if(!$key||$key['user']!==$g['owner']||!owner($key))return false;
    try{v4_live_key($g['kid'],$key);}catch(\Throwable $error){return false;}
    return true;
}
function v5_draft_match($r){
    if(!v5_draft_safe($r))return null;
    $g=raw_option(v5_draft_option($r['owner_id']))[$r['scope']]??null;
    if(!$g||$g['scope']!==$r['scope']||$g['kid']!==$r['kid']||
        !in_array($r['name'],$g['tools'],true)||!v5_draft_active($g))return null;
    return $g;
}
function v5_draft_save($g){
    if(!v5_draft_active($g))return false;
    $name=v5_draft_option($g['owner']);
    $rules=raw_option($name)?:[];
    $rules[$g['scope']]=$g;
    return update_option($name,$rules,false);
}
function v5_draft_stop($id){
    $lock=v4_lock();
    try{
        v4_require(is_ssl()&&current_user_can('manage_options'),'not_authorized');
        $name=v5_draft_option(get_current_user_id());
        $rules=raw_option($name)?:[];
        foreach($rules as $scope=>$g){
            if($g['id']!==$id)continue;
            unset($rules[$scope]);
            v4_require(update_option($name,$rules,false),'save_failed');
            log_event('FIXVIBE','draft rule revoked • '.$g['origin']);
            return;
        }
        v4_require(false,'invalid_draft_rule');
    }finally{v4_unlock($lock);}
}
function v5_draft_banner(){
    foreach(raw_option(v5_draft_option(get_current_user_id()))?:[] as $g){
        echo '<section role="status" dir="rtl"><h3>',esc_html(onboarding_text('Saved draft permission','مجوز ذخیره‌شدهٔ پیش‌نویس')),'</h3>',
            v5_connection_label($g),'<p><bdi>',esc_html(implode(', ',$g['tools'])),'</bdi></p>',
            '<p>',esc_html(onboarding_text('Requires a valid connection on every use.','در هر اجرا به اتصال معتبر نیاز دارد.')),'</p>';
        action_form('end_drafts',$g['id']);
        echo '<button>',esc_html(onboarding_text('Revoke draft permission','لغو مجوز پیش‌نویس')),'</button></form></section>';
    }
}
function v5_draft_form($r,$items){
    if(!v5_draft_safe($r))return;
    $op=$r['operation_id'];
    echo '<details class="fxv-continuous"><summary>',esc_html(onboarding_text('Plain post drafts until revoked','پیش‌نویس متنی نوشته تا وقتی خودم لغو کنم')),'</summary>',
        v5_connection_label($r),'<p>',esc_html(onboarding_text(
        'Allow selected plain post drafts on this connection across chats, including after logout. No time or count quota. Each action needs valid OAuth. No publishing. Revoke in FIXVIBE.',
        'فقط پیش‌نویس متنی نوشته‌های همین اتصال در تمام گفتگوها، حتی پس از خروج از وردپرس. بدون سقف تعداد یا زمان. هر بار نیازمند مجوز معتبر است. اجازهٔ انتشار نمی‌دهد. از همین پنل لغو کنید.')),'</p>',
        '<form method="post" action="',esc_url(admin_url('admin-post.php')),'">',
        '<input type="hidden" name="action" value="fxv_v4_decide">',
        '<input type="hidden" name="fxv_operation" value="',esc_attr($op),'">',
        '<input type="hidden" name="fxv_decision" value="drafts">',
        '<input type="hidden" name="fxv_review_nonce" value="',esc_attr(v4_review_nonce($op,'drafts')),'">';
    foreach(array_intersect_key($items,array_flip(V5_DRAFT_TOOLS)) as $tool=>$label)
        echo '<label style="display:block"><input type="checkbox" name="fxv_tools[]" value="',esc_attr($tool),'"',
             $r['name']===$tool?' required':'','> ',esc_html($label),' <code>',esc_html($tool),'</code></label>';
    echo '<button type="submit">',esc_html(onboarding_text('Approve and remember these draft tools','تأیید و ذخیرهٔ این ابزارهای پیش‌نویس')),'</button></form></details>';
}
