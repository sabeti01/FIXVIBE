<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

// This shortcut applies only to a private pairing belonging to this administrator.
// Never replace an existing draft, a custom tool restriction or an OAuth policy.
function development_candidate($key){
    if(!$key||!owner($key)||empty($key['product'])||!empty($key['central'])||isset($key['v4'])
        ||$key['mode']!=='review'||$key['user']!==get_current_user_id()||!gateway()
        ||gateway()===CENTRAL_GATEWAY||($key['gateway']??'')!==gateway())return false;
    $key['management']=true;
    foreach(['rest_api','draft_write','draft_edit','draft_delete','draft_batch'] as $name)
        if(!operation_allowed($key,$name))return false;
    return php_draft_eligible($key);
}
function development_nonce($id,$key){
    return 'fxv_develop:'.hash('sha256',serialize([$id,$key,gateway(),get_stylesheet(),
        site_identity(),raw_option('fxv_php_generation')]));
}
// panel() holds the key mutation lock. Stage inert text first, then activate
// the matching scope. A failed key write cannot grant management on its own.
function development_start($id,&$keys){
    $key=$keys[$id]??null;
    v4_require(is_admin()&&is_ssl()&&current_user_can('manage_options')&&
        ($_SERVER['REQUEST_METHOD']??'')==='POST'&&development_candidate($key)&&
        !raw_option(PHP_DRAFT_OPTION)&&!raw_option('fxv_workspace')&&
        is_string($_POST['fxv_develop_nonce']??null)&&
        wp_verify_nonce($_POST['fxv_develop_nonce'],development_nonce($id,$key)),'draft_access_denied');
    $next=$key;
    $next['management']=$next['quick']=true;
    if(!management($key))$next['epoch']=bin2hex(random_bytes(10));
    v4_require(update_option('fxv_php_generation',bin2hex(random_bytes(16)),false),'reload_before_grant');
    $draft=php_draft_new($id,$next)+['lifecycle'=>true];
    v4_require(claim_option(PHP_DRAFT_OPTION,$draft),'draft_create_failed');
    try{
        $updated=$keys;
        $updated[$id]=$next;
        if($next!==$key)v4_require(update_option('fxv_keys',$updated,false),'key_save_failed');
        v4_require(raw_option('fxv_keys')===$updated&&php_draft_current($id)===$draft,'grant_verification_failed');
        $keys=$updated;
    }catch(\Throwable $e){
        if(raw_option(PHP_DRAFT_OPTION)===$draft)php_draft_forget($id);
        if($key!==$next&&raw_option('fxv_keys')===$updated)update_option('fxv_keys',$keys,false);
        throw $e;
    }
    log_event($key['name'],'Development drafts enabled • '.$id);
    return onboarding_text('Development enabled. Review the finished changes here.','توسعه فعال شد. برای انتشار، تغییرات نهایی را همین‌جا بررسی کنید.');
}
function development_panel($keys){
    $draft=raw_option(PHP_DRAFT_OPTION);
    if($draft){
        if(!empty($draft['public'])||!php_draft_current($draft['kid']))return;
        echo '<p class="fxv-ready" role="status">'.esc_html(onboarding_text('PHP draft active','پیش‌نویس PHP فعال است')).' · <bdi>'.esc_html(get_stylesheet()).'</bdi> · '.count($draft['files']).' '.esc_html(onboarding_text('changed files','فایل تغییرکرده')).'</p>';
        return;
    }
    $eligible=array_filter($keys,__NAMESPACE__.'\development_candidate');
    if(!$eligible)return;
    if(raw_option('fxv_workspace')){
        echo '<p>'.esc_html(onboarding_text('Finish your existing theme draft first.','ابتدا پیش‌نویس فعلی قالب را تعیین تکلیف کنید.')).'</p>';
        return;
    }
    ?>
    <div class="fxv-development">
      <p><?=onboarding_text('Allow this connection to read site settings and theme files, create post drafts and edit PHP drafts, including file creation, renaming and deletion. Publication still needs your approval.',
        'دستیار می‌تواند تنظیمات و فایل‌های قالب را بخواند، پیش‌نویس نوشته بسازد و در پیش‌نویس قالب فایل PHP بسازد، ویرایش کند، تغییر نام دهد یا حذف کند. انتشار با تأیید شماست.')?></p>
      <?php foreach($eligible as $id=>$key){
          action_form('develop',$id);
          wp_nonce_field(development_nonce($id,$key),'fxv_develop_nonce',false);
          echo '<button type="submit">'.esc_html(onboarding_text('Enable development','فعال‌سازی توسعه')).' · <bdi>'.esc_html($key['name']).'</bdi></button></form>';
      }?>
    </div>
    <?php
}
