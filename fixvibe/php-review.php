<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
require_once __DIR__.'/v6-health.php';

// Publication is local to wp-admin. No RPC, session rule or timer calls this.
function php_draft_publish($d,$digest,$lock){
    $kid=$d['kid'];
    v4_require(!raw_option('fxv_workspace'),'finish_existing_theme_draft');
    v4_require(hash_equals(php_draft_digest($d),$digest),'review_changed');
    php_draft_check($d);
    $source=get_stylesheet();
    // Fail before creating a copy if this host cannot verify both loopbacks.
    v6_probe_theme($source,$lock);
    tree_version(get_stylesheet_directory(),null,$expected);
    $root=get_stylesheet_directory();
    v4_require(is_readable($root)&&is_writable(dirname($root)),'theme_storage_unavailable');
    if(function_exists('disk_free_space')){
        $free=@disk_free_space($root);
        $required=8388608;
        foreach($expected as $file=>$hash){
            $size=filesize($root.'/'.$file);
            v4_require($size!==false,'theme_changed');
            $required+=$size;
        }
        v4_require($free!==false&&$free>=$required,'insufficient_theme_storage');
    }
    $clone=workspace('clone_theme',[],$kid);
    $slug=$clone['slug'];
    try{
        require_once ABSPATH.'wp-admin/includes/file.php';
        foreach($d['files'] as $path=>$entry){
            v4_fence($lock);
            php_draft_source($path,$entry,$slug);
            $file=get_theme_root($slug).'/'.$slug.'/'.$path;
            $relative=str_replace('/',DIRECTORY_SEPARATOR,$path);
            if(!empty($entry['deleted'])){
                v4_require(unlink($file),'clone_delete_failed');
                unset($expected[$relative]);
                continue;
            }
            if($entry['base']==='new'){
                $handle=fopen($file,'xb');
                v4_require($handle!==false,'clone_create_failed');
                try{v4_require(fwrite($handle,$entry['text'])===strlen($entry['text']),'clone_write_failed');}
                finally{fclose($handle);}
            }else checked(wp_edit_theme_plugin_file(['file'=>$path,'theme'=>$slug,'newcontent'=>$entry['text'],
                'nonce'=>wp_create_nonce('edit-theme_'.$slug.'_'.$path)]));
            $expected[str_replace('/',DIRECTORY_SEPARATOR,$path)]=hash('sha256',$entry['text']);
        }
        ksort($expected);
        $version=theme_state($slug);
        tree_version(get_theme_root($slug).'/'.$slug,null,$actual);
        v4_require($actual===$expected,'clone_verification_failed');
        v4_require(get_stylesheet()===$source&&php_draft_current($kid)===$d&&
            hash_equals(php_draft_digest($d),$digest),'review_changed');
        v4_fence($lock);
        workspace('publish_theme',compact('slug','version'),$kid);
    }catch(\Throwable $error){
        // Only discard the inactive clone made by this request.
        if(get_stylesheet()===$source&&(raw_option('fxv_workspace')['slug']??null)===$slug){
            try{
                v4_fence($lock);
                workspace('discard_theme',['slug'=>$slug,'version'=>theme_state($slug)],$kid);
            }catch(\Throwable $cleanup){throw new \RuntimeException('Check inactive clone manually: '.$slug);}
        }
        throw $error;
    }
    v6_after_switch($kid,$source,$slug,$lock);
    log_event(wp_get_current_user()->user_login,'PHP • '.$source.' → '.$slug.' • '.$digest);
    // Rotate the draft identifier. Delayed writes cannot reach the next revision.
    $key=raw_option('fxv_keys')[$kid]??null;
    $notice='نسخهٔ تأییدشده منتشر شد. قالب قبلی برای بازگشت حفظ شد.';
    if(isset($d['public']['project'])){
        // The approved base paths have changed. Do not grant access to the replacement theme.
        php_draft_forget($kid);
        return $notice.' مجوز این پروژه پایان یافت.';
    }
    if((isset($d['public'])?v6_php_key($kid,$key):php_draft_eligible($key))&&raw_option(PHP_DRAFT_OPTION)===$d&&
        update_option(PHP_DRAFT_OPTION,php_draft_new($kid,$key)+array_intersect_key($d,['public'=>true,'lifecycle'=>true]),false))return $notice;
    return $notice.' مجوز پیش‌نویس را دوباره بررسی کنید.';
}
function php_draft_rollback_id($previous){
    return hash('sha256',serialize([$previous,theme_state(get_stylesheet())]));
}
function php_draft_consent($kid,$key){
    return hash('sha256',php_draft_binding($kid,$key).'|lifecycle-v1|'.raw_option('fxv_php_generation'));
}
function php_draft_action($op,$kid,$data){
    v4_require(is_admin()&&is_ssl()&&current_user_can('manage_options')&&($_SERVER['REQUEST_METHOD']??'')==='POST'
        &&preg_match('/^[a-f0-9]{16}$/D',$kid)&&is_string($data['fxv_digest']??null)
        &&is_string($data['fxv_bound']??null)&&wp_verify_nonce($data['fxv_bound'],$op.$kid.$data['fxv_digest']),'invalid_admin_review');
    $lock=lock_mutation();
    try{
        $d=raw_option(PHP_DRAFT_OPTION);
        $digest=$data['fxv_digest'];
        if($op==='php_drop'){
            v4_require($d&&$d['kid']===$kid&&$d['slug']===$digest,'draft_changed');
            php_draft_forget($kid);
            log_event(wp_get_current_user()->user_login,'PHP draft revoked • '.$kid);
            return 'مجوز لغو و پیش‌نویس PHP حذف شد.';
        }
        $key=raw_option('fxv_keys')[$kid]??null;
        $public=v6_php_key($kid,$key);
        v4_require(php_draft_eligible($key)||($public&&$op!=='php_open'),'draft_access_denied');
        if($op==='php_open'){
            v4_require(!$d&&hash_equals(php_draft_consent($kid,$key),$digest),'draft_exists_or_scope_changed');
            v4_require(update_option('fxv_php_generation',bin2hex(random_bytes(16)),false),'reload_before_grant');
            v4_require(claim_option(PHP_DRAFT_OPTION,php_draft_new($kid,$key)+['lifecycle'=>true]),'draft_create_failed');
            log_event($key['name'],'PHP draft granted • '.$kid);
            return 'ویرایش متن PHP فعال شد. برای انتشار، نسخهٔ نهایی را اینجا تأیید کنید.';
        }
        if($op==='php_restore'){
            $point=raw_option('fxv_previous');
            v4_require($point&&$point['key']===$kid&&$point['published']===get_stylesheet()
                &&hash_equals(php_draft_rollback_id($point),$digest)&&empty($d['files']),'rollback_changed');
            workspace('restore_theme',['slug'=>$point['source'],'version'=>theme_state(get_stylesheet())],$kid);
            php_draft_forget($kid);
            log_event($key['name'],'PHP rollback • '.$point['source']);
            return 'قالب قبلی بازگردانده شد و مجوز پیش‌نویس پایان یافت.';
        }
        v4_require($op==='php_release'&&$d&&php_draft_current($kid)===$d,'draft_access_denied');
        if($public){
            v4_require(isset($d['public'],$d['proof'])&&wp_validate_auth_cookie('','logged_in')===$key['user'],'admin_required');
            $tool=isset($d['public']['project'])?'php_project_batch':'php_draft_patch';
            if($tool==='php_project_batch')v6_project_key($kid,$key);
            v4_require(($d['proof']['name']??'php_draft_patch')===$tool,'draft_access_denied');
            v4_guard($kid,$key,$tool,$d['proof']['ctx'],$d['proof']['request'],true);
            v4_fence($lock);
        }
        return php_draft_publish($d,$digest,$lock);
    }finally{unlock_mutation($lock);}
}
function php_draft_button($op,$kid,$digest,$title){
    action_form($op,$kid);
    wp_nonce_field($op.$kid.$digest,'fxv_bound',false);
    echo '<input type="hidden" name="fxv_digest" value="'.esc_attr($digest).'"><button type="submit">'.esc_html($title).'</button></form>';
}
function php_draft_preview($text){
    // Keep literal HTML, entities and invisible direction controls distinguishable.
    $visible=preg_replace_callback('/[\x{061c}\x{200e}\x{200f}\x{202a}-\x{202e}\x{2066}-\x{2069}]/u',
        static fn($m)=>'['.json_encode($m[0]).']',$text);
    echo '<pre dir="ltr" style="overflow:auto;max-height:24rem;text-align:left;unicode-bidi:isolate">';
    echo htmlspecialchars($visible,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8',true).'</pre>';
}
function php_draft_compare($old,$new){
    // A bounded line comparison avoids quadratic diff work on generated files.
    if(strlen($old)+strlen($new)>131072||substr_count($old.$new,"\n")>3000)return;
    $a=explode("\n",$old);
    $b=explode("\n",$new);
    $first=0;$lastA=count($a);$lastB=count($b);
    while($first<$lastA&&$first<$lastB&&$a[$first]===$b[$first])$first++;
    while($lastA>$first&&$lastB>$first&&$a[$lastA-1]===$b[$lastB-1]){$lastA--;$lastB--;}
    $lines=['@@ '.($first+1).' @@'];
    for($i=$first;$i<$lastA;$i++)$lines[]='- '.$a[$i];
    for($i=$first;$i<$lastB;$i++)$lines[]='+ '.$b[$i];
    php_draft_preview(implode("\n",$lines));
}
function php_project_index($files){
    $title=onboarding_text('Review changes by file','بررسی تغییرات به تفکیک فایل');
    echo '<nav aria-label="'.esc_attr($title).'" id="fxv-project-index"><strong>'.esc_html($title).'</strong><ul>';
    foreach($files as $path=>$file){
        $action=!empty($file['deleted'])?onboarding_text('Delete','حذف'):
            ($file['base']==='new'?onboarding_text('Create','ایجاد'):onboarding_text('Edit','ویرایش'));
        echo '<li><a href="#fxv-file-'.hash('sha256',$path).'"><bdi dir="ltr">'.esc_html($path).'</bdi></a> · '.esc_html($action).'</li>';
    }
    echo '</ul></nav>';
}
function php_draft_panel($keys){
    if(!is_ssl()||!current_user_can('manage_options'))return;
    $d=raw_option(PHP_DRAFT_OPTION);
    $eligible=array_filter($keys,__NAMESPACE__.'\php_draft_eligible');
    $public=array_filter($keys,static fn($key,$kid)=>v6_php_key($kid,$key),ARRAY_FILTER_USE_BOTH);
    if(!$d&&!$eligible&&!$public)return;
    echo '<details id="fxv-php" class="fxv-drawer" dir="rtl"'.(!empty($d['files'])?' open':'').'><summary>پیش‌نویس PHP قالب · '.esc_html(get_stylesheet()).'</summary>';
    echo '<p>'.esc_html(onboarding_text('Text only. Up to 32 changed files, 2 MiB each and 8 MiB total. Projects require separate approval for exact names, new files and removals. No edit counter. Revocation removes the draft. Publication requires review.',
        'پیش‌نویس فقط متن است. حداکثر ۳۲ فایل، هر فایل ۲ و مجموع ۸ مِبی‌بایت. ایجاد و حذف فقط در پروژه و برای نام‌های مشخص مجاز است. ویرایش شمارنده ندارد. لغو مجوز پیش‌نویس را حذف می‌کند. انتشار با تأیید شماست.')).'</p>';
    echo '<p><bdi>'.esc_html(site_identity()).'</bdi> · '.esc_html(onboarding_text('Interactive preview unavailable without an isolated host.','پیش‌نمایش تعاملی بدون میزبان جداگانه در دسترس نیست.')).'</p>';
    if(!$d&&$public)echo '<p>برای شروع، در گفتگو نام فایل‌های قالب را مشخص کنید و از دستیار بخواهید درخواست دسترسی پیش‌نویس PHP بفرستد.</p>';
    if(!$d){
        foreach($eligible as $kid=>$key)
            php_draft_button('php_open',$kid,php_draft_consent($kid,$key),'اجازهٔ ویرایش پیش‌نویس · '.$key['name'].' · '.substr($kid,0,6));
    }else{
        $kid=$d['kid'];
        echo '<p>'.esc_html($keys[$kid]['name']??$kid).' · '.count($d['files']).' فایل تغییر کرده</p>';
        echo '<details><summary>مدیریت مجوز PHP</summary>';
        php_draft_button('php_drop',$kid,$d['slug'],'لغو مجوز و حذف پیش‌نویس');
        echo '</details>';
        if(!php_draft_current($kid))echo '<p>دسترسی معتبر نیست. مجوز قبلی را لغو کنید.</p>';
        elseif($d['files']){
            try{
                $digest=php_draft_digest($d);
                $before=php_draft_check($d);
                foreach($d['renames']??[] as $from=>$to)echo '<p dir="ltr">'.esc_html($from).' → '.esc_html($to).'</p>';
                php_project_index($d['files']);
                foreach($before as $path=>$old){
                    echo '<h3 tabindex="-1" id="fxv-file-'.hash('sha256',$path).'" dir="ltr">'.esc_html($path).' · '.(!empty($d['files'][$path]['deleted'])?'حذف':($d['files'][$path]['base']==='new'?'ایجاد':'ویرایش')).'</h3>';
                    echo '<a href="#fxv-project-index">'.esc_html(onboarding_text('Back to files','بازگشت به فهرست فایل‌ها')).'</a>';
                    php_draft_compare($old,$d['files'][$path]['text']);
                    foreach(['پیش از تغییر'=>$old,'پس از تغییر'=>$d['files'][$path]['text']] as $label=>$text){
                        echo '<details><summary>'.$label.' · <code dir="ltr">'.hash('sha256',$text).'</code></summary>';
                        php_draft_preview($text);
                        echo '</details>';
                    }
                }
                echo '<p>پس از تأیید، کد در نسخه‌ای از قالب اجرا می‌شود و شناسهٔ قالب فعال تغییر می‌کند. بررسی نحوی انجام شده است. پیش از انتشار، عملکرد را روی یک سایت آزمایشی بررسی کنید.</p>';
                if(raw_option('fxv_workspace'))echo '<p>ابتدا پیش‌نویس معمولی قالب را تعیین تکلیف کنید.</p>';
                else php_draft_button('php_release',$kid,$digest,'تأیید و انتشار همهٔ فایل‌های این نسخه');
            }catch(\Throwable $error){echo '<p>انتشار متوقف شد · '.esc_html($error->getMessage()).'</p>';}
        }
    }
    $point=raw_option('fxv_previous');
    if($point&&(isset($eligible[$point['key']])||isset($public[$point['key']]))&&$point['published']===get_stylesheet()&&empty($d['files'])){
        try{
            php_draft_button('php_restore',$point['key'],php_draft_rollback_id($point),'بازگشت به قالب قبلی · '.$point['source']);
        }catch(\Throwable $error){echo '<p>نسخهٔ بازگشت قابل بررسی نیست.</p>';}
    }
    echo '</details>';
}

