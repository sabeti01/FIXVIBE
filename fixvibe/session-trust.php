<?php
namespace Fixvibe;
defined('ABSPATH') || exit;

// One non-renewing lease per installation. Never persist a login token.
function trust_login($user,$fingerprint){
    if(apply_filters('session_token_manager','WP_User_Meta_Session_Tokens')!=='WP_User_Meta_Session_Tokens')return false;
    foreach((array)get_user_meta($user,'session_tokens',true) as $verifier=>$session){
        if(($session['expiration']??0)>time() && hash_equals($fingerprint,hash('sha256',(string)$verifier)))return true;
    }
    return false;
}
function trust_key($key){
    return is_ssl() && !v5_writes_paused() && owner($key) && management($key) && operation_allowed($key,'edit_file')
        && $key['user']===get_current_user_id() && current_user_can('edit_themes') && wp_is_file_mod_allowed('fixvibe')
        && !is_multisite();
}
function trust_valid($grant,$kid,$key){
    return $grant && ($grant['until']??0)>time() && $grant['kid']===$kid && trust_key($key)
        && $grant['scope']===scope_digest($key) && $grant['theme']===get_stylesheet()
        && trust_login($key['user'],$grant['login']);
}
function trust_begin($job,$key){
    if($job['tool']!=='edit_file'||!trust_key($key)||!is_admin()||!wp_get_session_token())return false;
    $grant=['kid'=>$job['key'],'theme'=>get_stylesheet(),'scope'=>scope_digest($key),
        'path'=>$job['args']['path'],'until'=>min(time()+900,$key['until']),
        'login'=>hash('sha256',hash('sha256',wp_get_session_token())),'id'=>bin2hex(random_bytes(12))];
    if(!trust_valid($grant,$job['key'],$key)||!update_option('fxv_trusted_edit',$grant,false))return false;
    log_event($key['name'],'trust start • '.$grant['path'].' • '.$grant['until']);
    return true;
}
// An administrator can authorize a single existing PHP file before a work session.
// The signed form is tied to this key's policy, the active theme and the WP login.
function trust_action($kid,$key,$stamp){
    return 'fxv_php_session|'.$kid.'|'.scope_digest($key).'|'.get_stylesheet().'|'.$stamp;
}
function trust_form($kid,$key){
    if(!trust_key($key)||!wp_get_session_token())return;
    $stamp=time().'-'.bin2hex(random_bytes(12));
    echo '<details><summary>ویرایش موقت PHP · '.esc_html($key['name']).'</summary>';
    action_form('start_php',$kid);
    wp_nonce_field(trust_action($kid,$key,$stamp),'fxv_php_nonce',false);
    echo '<input type="hidden" name="fxv_stamp" value="'.esc_attr($stamp).'">';
    echo '<label>مسیر یک فایل موجود در قالب <bdi>'.esc_html(get_stylesheet()).'</bdi><input dir="ltr" type="text" name="fxv_path" placeholder="functions.php" maxlength="240" required></label>';
    echo '<p>این اجازه برای همهٔ گفتگوهای همین اتصال است. تغییر PHP می‌تواند روی کل سایت کد اجرا کند. فقط مسیر موردنظر را وارد کنید. خروج از وردپرس یا پایان دستی، مجوز را لغو می‌کند.</p>';
    echo '<label><input type="checkbox" name="fxv_php_ack" value="15" required> ویرایش این فایل را تا ۱۵ دقیقه بدون تأیید جداگانه مجاز می‌کنم. مجوز موقت قبلی جایگزین می‌شود.</label>';
    echo '<button>شروع ویرایش موقت PHP</button></form></details>';
}
function trust_start_php($kid,$data){
    if(!is_admin()||($_SERVER['REQUEST_METHOD']??'')!=='POST'||!wp_get_session_token()||
       !preg_match('/^[a-f0-9]{16}$/D',$kid)||($data['fxv_php_ack']??null)!=='15')
        throw new \Exception('تأیید مدیر لازم است.');
    $path=$data['fxv_path']??null;
    $stamp=$data['fxv_stamp']??null;
    if(!is_string($path)||strlen($path)>240||!str_ends_with($path,'.php')||
       !is_string($stamp)||!preg_match('/^[0-9]{10}-[a-f0-9]{24}$/D',$stamp)||
       (int)$stamp>time()||time()-(int)$stamp>600)
        throw new \Exception('مسیر فایل PHP یا زمان فرم معتبر نیست. صفحه را تازه کنید.');
    $lock=lock_mutation();
    try{
        $key=raw_option('fxv_keys')[$kid]??null;
        if(!trust_key($key)||!is_string($data['fxv_php_nonce']??null)||
           !wp_verify_nonce($data['fxv_php_nonce'],trust_action($kid,$key,$stamp)))
            throw new \Exception('اتصال یا قالب تغییر کرده یا دسترسی کافی نیست.');
        theme_files('read_file',['path'=>$path]);
        if(!isset(wp_get_theme()->get_files('php',-1)[$path]))
            throw new \Exception('این فایل در ویرایشگر قالب در دسترس نیست.');
        $once=hash('sha256',$kid.'|'.$stamp);
        if(!claim_option('fxv_php_once_'.$once,time()))throw new \Exception('این فرم قبلاً استفاده شده است.');
        wp_schedule_single_event(time()+900,'fxv_gc',['php_once',$once]);
        if(!trust_begin(['key'=>$kid,'tool'=>'edit_file','args'=>['path'=>$path]],$key))
            throw new \Exception('نشست مدیر تأیید نشد. تأیید جداگانه حفظ شد.');
        return 'ویرایش موقت PHP برای همین فایل فعال شد.';
    }finally{unlock_mutation($lock);}
}
function trust_stop($id){
    $lock=lock_mutation();
    try{
        $g=raw_option('fxv_trusted_edit');
        if(!$g||$g['id']!==$id||!delete_option('fxv_trusted_edit'))throw new \Exception('نشست تغییر کرده است. صفحه را تازه کنید.');
        log_event(wp_get_current_user()->user_login,'trust stop • '.$g['path']);
    }finally{unlock_mutation($lock);}
}
function trust_panel($keys){
    $g=raw_option('fxv_trusted_edit');
    if(!$g||$g['until']<=time())return;
    $key=$keys[$g['kid']]??null;
    if(!$key||!trust_valid($g,$g['kid'],$key))return;
    echo '<div role="status"><strong>اعتماد موقت به اتصال '.esc_html($key['name']).'</strong> · <bdi>'.esc_html($g['theme'].'/'.$g['path']).'</bdi> · تا '.esc_html(wp_date('H:i:s',$g['until']));
    action_form('end_trust',$g['id']);
    echo '<button class="danger">پایان اعتماد همین حالا</button></form></div>';
}
function trust_offer($job,$key){
    if($job['tool']!=='edit_file'||!trust_key($key))return;
    echo '<label style="display:block;margin:12px 0"><input type="checkbox" name="fxv_trust" value="15"> پس از اجرای موفق، تا ۱۵ دقیقه ویرایش‌های بعدی همین فایل را برای این اتصال بدون تأیید مجدد اجرا کن.</label>';
    echo '<p>این اجازه شامل همهٔ گفتگوهای این اتصال است. خروج از وردپرس یا پایان دستی آن را لغو می‌کند. نشست قبلی جایگزین می‌شود.</p>';
    if(str_ends_with($job['args']['path'],'.php'))echo '<p><strong>ویرایش PHP امکان اجرای کد روی سرور و تغییر کل سایت را می‌دهد.</strong></p>';
}
// Called after request reservation. Recheck live permissions inside the same lock as revocation.
function trust_apply($kid,$key,$args,$id){
    $grant=raw_option('fxv_trusted_edit');
    if(!$grant||$grant['kid']!==$kid||$grant['path']!==$args['path']||$grant['until']<=time())return null;
    $lock=lock_mutation();
    try{
        $current=raw_option('fxv_keys')[$kid]??null;
        if(!$current||$current!==$key||raw_option('fxv_trusted_edit')!==$grant||!trust_valid($grant,$kid,$current))return null;
        $result=execute('edit_file',$args,$kid);
        log_event($key['name'],'trusted edit • '.$grant['path'].' • '.$id);
        return $result;
    }finally{unlock_mutation($lock);}
}
