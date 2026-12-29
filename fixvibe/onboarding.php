<?php
namespace Fixvibe;
defined('ABSPATH')||exit;

function onboarding_fa(){
    return str_starts_with(strtolower(determine_locale()),'fa');
}
function onboarding_text($en,$fa){
    return onboarding_fa()?$fa:$en;
}
function onboarding_private_review(){
    // Older private gateways do not disclose the scope at pairing. A publisher
    // must opt in and pin a compatible gateway, not merely save a custom URL.
    return defined('FIXVIBE_GATEWAY')&&gateway()&&gateway()!==CENTRAL_GATEWAY
        &&defined('FIXVIBE_PRIVATE_REVIEW_PAIRING')&&FIXVIBE_PRIVATE_REVIEW_PAIRING===true;
}
function onboarding_profiles(){
    $names=[
        'read'=>'Read public content only',
        'content'=>'Public content and edit proposals',
        'editor'=>'Editor, blocks and media',
        'design'=>'Design, Elementor, CSS and media',
        'seo'=>'SEO, redirects and translations',
        'shop'=>'Products and order summaries',
        'operations'=>'Diagnostics, cache and content recovery',
        'full'=>'All supported standard tools (v3)',
    ];
    if(onboarding_fa())$names=array_replace($names,central_profiles(),['full'=>'همهٔ امکانات استاندارد نسخهٔ ۳']);
    return $names;
}
function onboarding_preset(){
    // Never override a user policy, including one explicitly disabled or stale.
    $uid=get_current_user_id();
    if(gateway()!==CENTRAL_GATEWAY||!is_ssl()||!current_user_can('manage_options')
        ||(defined('FIXVIBE_DISABLE_PUBLIC_V4')&&FIXVIBE_DISABLE_PUBLIC_V4)
        ||isset(get_option('fxv_v4_policies',[])[$uid]))return [];
    $tools=[];
    foreach(v4_registry() as $name=>$spec){
        if(v4_available($name,$uid))$tools[$name]=$spec['min_risk']==='R0'?'read':'review';
    }
    if(!isset($tools['operation_status'],$tools['site_info'])||!in_array('review',$tools,true))return [];
    ksort($tools);
    return $tools;
}
function onboarding_consent_action($tools){
    // Reject a stale form if the installation, gateway or offered tools changed.
    return 'fxv_consent:'.hash('sha256',wp_json_encode([gateway(),v4_location(),V4_REVISION,$tools]));
}
function onboarding_keys($keys){
    $uid=get_current_user_id();
    $origin=gateway();
    $current=[];$inactive=false;$unknown=false;
    foreach($keys as $entry){
        if(empty($entry['product'])||(int)$entry['user']!==$uid)continue;
        $issuer=$entry['gateway']??(!empty($entry['central'])?CENTRAL_GATEWAY:'');
        if(!$issuer){$unknown=true;continue;}
        if($issuer!==$origin)continue;
        if(!onboarding_active($entry)){$inactive=true;continue;}
        $current[]=$entry;
    }
    return [$current,$inactive,$unknown];
}
function onboarding_active($entry){
    if(!owner($entry))return false;
    if(!isset($entry['v4']))return true;
    try{return v4_current_policy($entry['user'])===$entry['v4'];}
    catch(\Throwable $e){return false;}
}
function onboarding_mode($entry){
    if(isset($entry['v4'])){
        if(!array_diff($entry['v4']['tools'],['read']))return 'read';
        if(in_array('direct_low_risk',$entry['v4']['tools'],true)&&$entry['v4']['direct_until']>time())return 'draft';
    }
    if(($entry['profile']??'')==='read')return 'read';
    if(!empty($entry['quick'])&&management($entry))return 'draft';
    return $entry['mode'];
}
function onboarding_label($key){
    if(empty($key['central']))return management($key)?onboarding_text('Private management with review','مدیریت خصوصی با تأیید')
        :onboarding_text('Private content','محتوای خصوصی');
    if(isset($key['v4']))return onboarding_text('Version 4 · selected tools','نسخهٔ ۴ · ابزارهای انتخابی').' ('.count($key['v4']['tools']).')';
    return onboarding_profiles()[$key['profile']??'content']??'—';
}
function onboarding_hints($client){
    return 'client='.($client==='codex'?'codex':'chatgpt').'&lang='.(onboarding_fa()?'fa':'en');
}
function onboarding_panel($keys){
    $fa=onboarding_fa();
    $origin=gateway();
    $central=$origin===CENTRAL_GATEWAY;
    [$current,$inactive,$unknown]=onboarding_keys($keys);
    ?>
    <section class="band" lang="<?=$fa?'fa':'en'?>" dir="<?=$fa?'rtl':'ltr'?>">
    <div><h1><?=$current?onboarding_text('Check your connection','بررسی اتصال سایت'):onboarding_text('Connect your website','اتصال سایت شما')?></h1>
    <?php if(!is_ssl()):?>
    <p role="alert"><?=onboarding_text('Use HTTPS to connect this WordPress installation.','برای اتصال این سایت، پیشخوان را با HTTPS باز کنید.')?></p>
    <?php elseif(!$origin):?>
    <p role="alert"><?=onboarding_text('Cloud pairing is disabled. Check your gateway settings.','اتصال ابری غیرفعال است. تنظیمات درگاه را بررسی کنید.')?></p>
    <?php else:?>
    <details class="fxv-diag">
    <summary><?=onboarding_text('Connection diagnostics','عیب‌یابی اتصال')?></summary>
    <p><bdi><?=esc_html(home_url())?></bdi></p>
    <button type="button" class="button" id="fxv-probe" data-rest="<?=esc_url(rest_url('fixvibe/v1/mcp'))?>"><?=onboarding_text('Test WordPress REST','آزمون ارتباط با وردپرس')?></button>
    <p role="status" id="fxv-probe-result"><?=onboarding_text('This checks routing only. Verify permissions in your assistant.','این تست فقط مسیر ارتباطی را بررسی می‌کند. مجوزها را در دستیار بررسی کنید.')?></p>
    </details>
    <?php if($current):?>
    <p><?=onboarding_text('WordPress issued access. Verify the AI account and live permissions in the gateway.','وردپرس مجوز صادر کرده است. حساب دستیار و دسترسی زنده را در درگاه بررسی کنید.')?></p>
    <ul><?php foreach($current as $key):?>
    <li><?=esc_html(onboarding_label($key))?> · <?=match(onboarding_mode($key)){
        'read'=>onboarding_text('Read only','فقط خواندن'),
        'draft'=>onboarding_text('Direct drafts enabled','ساخت مستقیم پیش‌نویس فعال است'),
        default=>onboarding_text('Review changes','تغییر با تأیید')
    }?> · <?=onboarding_text('Expires','انقضا')?> <bdi><?=esc_html(wp_date('Y-m-d',$key['until']))?></bdi></li>
    <?php endforeach;?></ul>
    <div class="fxv-actions">
    <?php foreach($central?['chatgpt'=>'ChatGPT','codex'=>'Codex']:['private'=>'FIXVIBE'] as $client=>$title):?>
    <a class="fxv-resume" rel="noreferrer noopener" href="<?=esc_url($origin.'/'.($central?'#'.onboarding_hints($client):''))?>"><?=esc_html(onboarding_text('Continue with ','ادامه با ').$title)?></a>
    <?php endforeach;?></div>
    <details><summary><?=onboarding_text('Authorize a new connection','صدور مجوز اتصال جدید')?></summary>
    <p><?=onboarding_text('This may replace the connection for this site in your gateway account. Review older keys after verifying the new one.','این کار ممکن است اتصال قبلی سایت در حساب درگاه شما را جایگزین کند. پس از تأیید اتصال تازه، کلیدهای قدیمی را بررسی کنید.')?></p>
    <?php elseif($inactive):?>
    <p role="status"><?=onboarding_text('A previous key expired or its permissions changed. Authorize a new connection.','اعتبار کلید قبلی تمام شده یا مجوزها تغییر کرده‌اند. اتصال جدید را تأیید کنید.')?></p>
    <?php elseif($unknown&&!$central):?>
    <p><?=onboarding_text('A legacy key has no saved gateway. Check before pairing again.','درگاه کلید قدیمی ثبت نشده است. پیش از اتصال مجدد آن را بررسی کنید.')?> <a href="<?=esc_url($origin.'/')?>" rel="noreferrer noopener">FIXVIBE</a></p>
    <?php endif;?>
    <p><?=onboarding_text('This sends the site address and a single-use code to','نشانی سایت و کد یک‌بارمصرف به این درگاه ارسال می‌شود')?> <bdi dir="ltr"><?=esc_html(wp_parse_url($origin,PHP_URL_HOST))?></bdi>.
    <?=onboarding_text('Confirm your account and site there. The site key lasts 90 days.','حساب و سایت را آنجا تأیید کنید. کلید سایت ۹۰ روز اعتبار دارد.')?>
    <?php if($central):?><a href="<?=esc_url(CENTRAL_GATEWAY.'/privacy')?>" target="_blank" rel="noopener noreferrer"><?=onboarding_text('Privacy','حریم خصوصی')?></a><?php endif;?></p>
    <?php connect_button();?>
    <?php if($current):?></details><?php endif;?>
    <?php endif;?></div></section>
    <?php
}
function connect_button(){
    $origin=gateway();
    $central=$origin===CENTRAL_GATEWAY;
    $preset=onboarding_preset();
    $private=onboarding_private_review();
    $profiles=onboarding_profiles();
    if($central&&v4_enabled()){
        $saved=v4_current_policy(get_current_user_id());
        $profiles=['public_v4'=>onboarding_text('Version 4 · saved permissions','نسخهٔ ۴ · مجوزهای ذخیره‌شده')]+$profiles;
    }
    if($preset)$profiles=['read'=>$profiles['read'],'v4_review'=>onboarding_text('Manage all supported tools with review (v4)','مدیریت همهٔ ابزارهای پشتیبانی‌شده با تأیید (نسخهٔ ۴)')]+$profiles;
    if(!$central)$profiles=['content'=>onboarding_text('Content with review','محتوا با تأیید')];
    if($private)$profiles['private_review']=onboarding_text('Private management with review','مدیریت خصوصی با تأیید');
    ?>
    <form method="post" id="fxv-connect" action="<?=esc_url(admin_url('admin-post.php'))?>">
    <?php wp_nonce_field('fxv_start:'.$origin,'fxv_start_nonce',false);?>
    <?php if(isset($saved))wp_nonce_field(onboarding_consent_action($saved),'fxv_saved_nonce',false);?>
    <input type="hidden" name="action" value="fxv_start">
    <label><?=onboarding_text('Site access','دسترسی این سایت')?>
    <select name="fxv_profile" required aria-describedby="fxv-scope-note">
    <?php foreach($profiles as $name=>$title):?><option value="<?=esc_attr($name)?>"><?=esc_html($title)?></option><?php endforeach;?>
    </select></label>
    <?php if(isset($saved)&&in_array('direct_low_risk',$saved['tools'],true)&&$saved['direct_until']>time()):?>
    <p><?=onboarding_text('Saved v4 permissions include direct drafts until','مجوزهای ذخیره‌شدهٔ نسخهٔ ۴، ایجاد مستقیم پیش‌نویس را تا این زمان مجاز می‌کنند')?> <bdi><?=esc_html(wp_date('Y-m-d H:i T',$saved['direct_until']))?></bdi></p>
    <?php endif;?>
    <p id="fxv-scope-note"><?=onboarding_text('Depending on access, your assistant can read media, design settings, order summaries and technical data. Choose only what you need.','بسته به مجوز، دستیار می‌تواند اطلاعات رسانه، تنظیمات طراحی، خلاصهٔ سفارش و اطلاعات فنی را بخواند. فقط موارد لازم را انتخاب کنید.')?></p>
    <?php if($preset||$private):?>
    <?php wp_nonce_field(onboarding_consent_action($preset),'fxv_consent_nonce',false);?>
    <div id="fxv-consent">
    <?php if($preset):?>
    <details><summary><?=onboarding_text('Review all supported permissions','مشاهدهٔ همهٔ مجوزهای پشتیبانی‌شده')?> (<?=count($preset)?>)</summary>
    <ul><?php foreach($preset as $tool=>$mode):?>
    <li><?=esc_html(onboarding_fa()?v4_registry()[$tool]['example_fa']:ucfirst(str_replace('_',' ',$tool)))?> · <?=$mode==='read'?onboarding_text('Read','خواندن'):onboarding_text('Review','با تأیید')?></li>
    <?php endforeach;?></ul></details>
    <?php endif;?>
    <label><input type="checkbox" name="fxv_management" value="1">
    <?=$private?onboarding_text('I authorize reading theme files and site settings. Changes require approval.','خواندن فایل‌های قالب و تنظیمات سایت را مجاز می‌دانم. تغییرات به تأیید من نیاز دارند.'):
    onboarding_text('I authorize the listed tools, including sensitive site data. Changes require my approval. This saves a new v4 policy.','مجوز ابزارهای فهرست‌شده شامل خواندن اطلاعات حساس سایت را تأیید می‌کنم. تغییرات نیازمند تأیید من است. این کار مجوزهای نسخهٔ ۴ را ذخیره می‌کند.')?></label>
    </div>
    <?php endif;?>
    <div class="fxv-actions">
    <button type="submit" name="fxv_client" value="chatgpt"><?=onboarding_text('Connect to ChatGPT','اتصال به ChatGPT')?></button>
    <?php if($central):?><button type="submit" name="fxv_client" value="codex"><?=onboarding_text('Connect to Codex','اتصال به Codex')?></button><?php endif;?>
    </div>
    <small><?=onboarding_text('Access depends on your client and account. Setup or sign-in may be required.','دسترسی به برنامه و حساب شما بستگی دارد. ممکن است نصب یا ورود به حساب لازم باشد.')?></small>
    <span role="status" id="fxv-progress"></span>
    </form>
    <?php
}
