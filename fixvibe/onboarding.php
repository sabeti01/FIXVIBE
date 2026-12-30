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
        'full'=>'Legacy v3 · standard tools only',
    ];
    if(onboarding_fa())$names=array_replace($names,central_profiles(),['full'=>'اتصال قدیمی نسخهٔ ۳ · فقط ابزارهای استاندارد']);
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
// A narrow launch preset is offered only on a fresh install. No new role,
// direct live writes, raw source access or replacement of a saved policy.
function v6_common_launch($available){
    $names=['site_info','read_content','capabilities','operation_status','theme_status','draft_create','draft_revise','post_editor_state'];
    $selected=array_intersect_key($available,array_flip($names));
    return isset($selected['site_info'],$selected['operation_status'],$selected['draft_create'])?$selected:[];
}
function v6_launch_policy(){
    $available=onboarding_preset();
    $common=v6_common_launch($available);
    if(!$common||array_diff(V6_PHP_TOOLS,array_keys($available)))return $common;
    return $common+array_intersect_key($available,array_flip(V6_PHP_TOOLS));
}
function development_review_form($origin,$tools){
    if(!$tools)return;
    ?>
    <details class="fxv-full">
      <summary><?=onboarding_text('Review all available tools','بررسی همهٔ ابزارهای قابل انتخاب')?> (<?=count($tools)?>)</summary>
      <form method="post" action="<?=esc_url(admin_url('admin-post.php'))?>">
        <?php wp_nonce_field('fxv_start:'.$origin,'fxv_start_nonce',false);
        wp_nonce_field(onboarding_consent_action($tools),'fxv_consent_nonce',false);?>
        <input type="hidden" name="action" value="fxv_start">
        <input type="hidden" name="fxv_profile" value="v4_review">
        <p><?=onboarding_text('Requires a matching gateway. Includes sensitive site data.','به درگاه سازگار با این نسخه نیاز دارد. دستیار به داده‌های حساس سایت دسترسی دارد.')?>
        <?=!array_diff(V6_PHP_TOOLS,array_keys($tools))
            ?onboarding_text('PHP edits are drafts for files you approve.','ویرایش PHP به پیش‌نویس فایل‌های مورد تأیید شما محدود است.')
            :onboarding_text('PHP drafts are unavailable on this installation.','پیش‌نویس PHP در این نصب در دسترس نیست.')?></p>
        <details><summary><?=onboarding_text('Tools and permissions','ابزارها و مجوزها')?> (<?=count($tools)?>)</summary><ul>
        <?php foreach($tools as $name=>$mode):?>
        <li><?=esc_html(onboarding_fa()?v4_registry()[$name]['example_fa']:ucfirst(str_replace('_',' ',$name)))?> · <?=$mode==='read'?onboarding_text('Read','خواندن'):onboarding_text('Review','با تأیید')?></li>
        <?php endforeach;?></ul></details>
        <label><input type="checkbox" required name="fxv_management" value="1"> <?=onboarding_text('Allow all listed tools. I approve changes before publication.','مجوز همهٔ ابزارهای بالا را می‌دهم. انتشار با تأیید من انجام می‌شود.')?></label>
        <div class="fxv-actions">
          <button name="fxv_client" value="chatgpt">ChatGPT</button>
          <button name="fxv_client" value="codex">Codex</button>
        </div>
      </form>
    </details>
    <?php
}
function v6_launch_form($origin,$tools){
    ?>
    <form method="post" id="fxv-launch" action="<?=esc_url(admin_url('admin-post.php'))?>">
    <?php wp_nonce_field('fxv_start:'.$origin,'fxv_start_nonce',false);
    wp_nonce_field('v6:'.onboarding_consent_action($tools),'fxv_launch_nonce',false);?>
    <input type="hidden" name="action" value="fxv_start">
    <input type="hidden" name="fxv_profile" value="v6_launch">
    <p><?=onboarding_text('Site and theme information, public content and reviewed post drafts.','اطلاعات سایت و قالب، محتوای عمومی و پیش‌نویس نوشته با تأیید شما.')?>
    <?php if(isset($tools['php_draft_request']))echo esc_html(onboarding_text(' A compatible gateway also supports approved PHP files.',' با درگاه سازگار، فایل‌های PHP انتخابی هم در پیش‌نویس قابل ویرایش‌اند.'));?></p>
    <div class="fxv-actions">
    <button type="submit" name="fxv_client" value="chatgpt"><?=onboarding_text('Connect to ChatGPT','اتصال به ChatGPT')?></button>
    <button type="submit" name="fxv_client" value="codex"><?=onboarding_text('Connect to Codex','اتصال به Codex')?></button>
    </div>
    <span role="status" id="fxv-launch-state"></span>
    </form>
    <?php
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
    if(isset($key['v4']))return onboarding_text('Selected tools','ابزارهای انتخابی').' ('.count($key['v4']['tools']).')';
    return onboarding_profiles()[$key['profile']??'content']??'—';
}
function onboarding_hints($client){
    return 'client='.($client==='codex'?'codex':'chatgpt').'&lang='.(onboarding_fa()?'fa':'en');
}
add_action('wp_ajax_fxv_diagnose',function(){
    if(!is_ssl()||!current_user_can('manage_options')||gateway()!==CENTRAL_GATEWAY||($_SERVER['REQUEST_METHOD']??'')!=='POST')
        wp_send_json_error(null,403);
    check_ajax_referer('fxv_diagnose','nonce');
    $state=v4_gateway_check($detail,true,true);
    $active=false;$expired=false;
    foreach(raw_option('fxv_keys')?:[] as $key){
        if(empty($key['central'])||($key['user']??null)!==get_current_user_id())continue;
        if(($key['until']??0)<=time())$expired=true;
        elseif(onboarding_active($key))$active=true;
    }
    $note=v4_gateway_notice($state,$detail);
    if($state==='ready'){
        if(!empty($detail['previous'])||!empty($detail['classic']))$note=onboarding_text('Older gateway. New project tools are unavailable.','درگاه قدیمی است. ابزارهای جدید پروژه در دسترس نیستند.');
        $note.=' '.($active?onboarding_text('Site key present. Confirm the site with a live read in your assistant.','کلید سایت موجود است. در دستیار، نشانی سایت را با یک خواندن زنده بررسی کنید.'):
            ($expired?onboarding_text('Site key expired. Reconnect from the dashboard.','کلید سایت منقضی شده است. از پیشخوان دوباره وصل شوید.'):
            onboarding_text('No active site key. Select ChatGPT or Codex and review access.','کلید فعالی وجود ندارد. ChatGPT یا Codex را انتخاب و مجوزها را بررسی کنید.')));
    }
    wp_send_json_success(['message'=>$note,'code'=>$state]);
});
function v6_chatgpt_setup(){
    $bundle='fixvibe-chatgpt.zip';
    $endpoint=CENTRAL_GATEWAY.'/api/mcp';
    ?>
    <details id="fxv-web-setup">
    <summary><?=onboarding_text('First time using FIXVIBE in ChatGPT?','اولین بار است که فیکس‌وایب را به ChatGPT وصل می‌کنید؟')?></summary>
    <p><?=onboarding_text('If FIXVIBE is installed, use the same account and confirm the site. Otherwise check the options in Plugins.','اگر فیکس‌وایب را قبلاً نصب کرده‌اید، با همان حساب وارد شوید و سایت را تأیید کنید. در غیر این صورت گزینه‌های بخش Plugins را بررسی کنید.')?></p>
    <div class="fxv-actions">
    <?php if(is_file(__DIR__.'/'.$bundle)):?>
    <a class="fxv-resume-setup" id="fxv-plugin-download" href="<?=esc_url(plugins_url($bundle,__FILE__))?>" download="FIXVIBE-ChatGPT.zip"><?=onboarding_text('Download ChatGPT ZIP','دریافت فایل ChatGPT')?></a>
    <?php endif;?>
    <a class="fxv-resume-setup" href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer noopener"><?=onboarding_text('Open Plugins','باز کردن Plugins')?></a>
    </div>
    <p><?=onboarding_text('Use Upload plugin if offered, or add a custom MCP server using OAuth and this address. Complete sign-in and select the site.','اگر Upload plugin دارید، فایل ChatGPT را بارگذاری کنید. اگر افزودن سرور MCP دارید، نشانی زیر و OAuth را انتخاب کنید. ورود و انتخاب سایت را کامل کنید.')?></p>
    <input id="fxv-endpoint" dir="ltr" type="text" readonly aria-label="MCP URL" value="<?=esc_attr($endpoint)?>">
    <button class="button" type="button" id="fxv-copy-endpoint"><?=onboarding_text('Copy server address','کپی نشانی سرور')?></button>
    <span role="status" id="fxv-copy-result"></span>
    <p><?=onboarding_text('If neither option is available, ask your workspace admin or use Codex with a supported account. Opening ChatGPT alone does not verify access.','اگر هیچ‌کدام را ندارید، دسترسی را از مدیر فضای کاری بخواهید یا با حساب پشتیبانی‌شده از Codex استفاده کنید. باز شدن ChatGPT به‌تنهایی نشانهٔ اتصال نیست.')?></p>
    </details>
    <?php
}
// A local policy, an issued site key and the assistant's live OAuth grant
// are separate. A stale policy cannot be replaced by a fresh-install preset.
function onboarding_policy_state(){
    if(defined('FIXVIBE_DISABLE_PUBLIC_V4')&&FIXVIBE_DISABLE_PUBLIC_V4)return 'blocked';
    $uid=get_current_user_id();
    $policy=get_option('fxv_v4_policies',[])[$uid]??null;
    if($policy===null)return 'fresh';
    if(empty($policy['tools']))return 'disabled';
    try{
        $saved=v4_current_policy($uid);
        return $saved['revision']===V4_REVISION?'saved':'previous';
    }catch(\Throwable $e){
        $local=raw_option('fxv_v4_installation');
        return isset($local['location'])&&$local['location']!==v4_location()?'moved':'stale';
    }
}
function onboarding_policy_hint($state){
    $note=match($state){
        'moved'=>onboarding_text('The site address or installation changed. Review permissions for this site, save them and reconnect each assistant.','نشانی یا شناسهٔ نصب تغییر کرده است. مجوزهای این سایت را بررسی و ذخیره کنید و هر دستیار را دوباره وصل کنید.'),
        'stale'=>onboarding_text('The saved policy is invalid. Review and save the tools again before connecting.','مجوزهای قبلی معتبر نیستند. پیش از اتصال، ابزارها را دوباره بررسی و ذخیره کنید.'),
        'previous'=>onboarding_text('Your earlier selection still applies. To add new tools, review and save your selection, then reconnect each assistant.','انتخاب قبلی شما حفظ شده است. برای افزودن ابزارهای جدید، مجوزها را بررسی و ذخیره کنید و هر دستیار را دوباره وصل کنید.'),
        'saved'=>onboarding_text('WordPress settings saved. Verify the site and allowed tools in each assistant.','تنظیمات در وردپرس ذخیره شده است. نشانی سایت و ابزارهای مجاز را در هر دستیار بررسی کنید.'),
        'disabled'=>onboarding_text('You turned off per-tool access. You can review your selection here.','دسترسی ابزارها را خاموش کرده‌اید. می‌توانید انتخاب خود را اینجا بررسی کنید.'),
        'blocked'=>onboarding_text('The host has disabled per-tool access.','میزبان، انتخاب مجوز ابزارها را غیرفعال کرده است.'),
        default=>''
    };
    if(!$note)return;
    ?>
    <p id="fxv-access-state" data-state="<?=esc_attr($state)?>">
    <bdi dir="ltr"><?=esc_html(site_identity())?></bdi> · <?=esc_html($note)?>
    <?php if($state!=='blocked'):?>
    <a href="#fxv-permissions"><?=onboarding_text('Review tool permissions','بررسی مجوز ابزارها')?></a>
    <?php endif;?></p>
    <?php
}
function onboarding_panel($keys){
    $fa=onboarding_fa();
    $origin=gateway();
    $central=$origin===CENTRAL_GATEWAY;
    [$current,$inactive,$unknown]=onboarding_keys($keys);
    ?>
    <section class="band" lang="<?=$fa?'fa':'en'?>" dir="<?=$fa?'rtl':'ltr'?>">
    <div><h1><?=$current?onboarding_text('Site access','دسترسی سایت'):onboarding_text('Connect your website','اتصال سایت شما')?></h1>
    <?php if(!is_ssl()):?>
    <p role="alert"><?=onboarding_text('Use HTTPS to connect this WordPress installation.','برای اتصال این سایت، پیشخوان را با HTTPS باز کنید.')?></p>
    <?php elseif(!$origin):?>
    <p role="alert"><?=onboarding_text('Cloud pairing is disabled. Check your gateway settings.','اتصال ابری غیرفعال است. تنظیمات درگاه را بررسی کنید.')?></p>
    <?php else:?>
    <?php $state=$central?onboarding_policy_state():'private';
    $recover=in_array($state,['moved','stale'],true);
    if($central)onboarding_policy_hint($state);
    else development_panel($keys);?>
    <?php if($current):?>
    <details class="fxv-issued"><summary><?=onboarding_text('Access and expiry','مجوزها و تاریخ انقضا')?></summary>
    <p><?=onboarding_text('WordPress issued access. Verify the AI account and live permissions in the gateway.','وردپرس مجوز صادر کرده است. حساب دستیار و دسترسی زنده را در درگاه بررسی کنید.')?></p>
    <ul><?php foreach($current as $key):?>
    <li><?=esc_html(onboarding_label($key))?> · <?=match(onboarding_mode($key)){
        'read'=>onboarding_text('Read only','فقط خواندن'),
        'draft'=>onboarding_text('Direct drafts enabled','ساخت مستقیم پیش‌نویس فعال است'),
        default=>onboarding_text('Review changes','تغییر با تأیید')
    }?> · <?=onboarding_text('Expires','انقضا')?> <bdi><?=esc_html(wp_date('Y-m-d',$key['until']))?></bdi></li>
    <?php endforeach;?></ul></details>
    <div class="fxv-actions">
    <?php
    // Opaque hint only. The gateway must find the signed-in owner's exact
    // installation and policy epoch before performing even a live read.
    $resume='';
    if($central)foreach($current as $key){
        if(empty($key['v4']['installation_id'])||empty($key['v4']['epoch']))continue;
        $resume='&resume='.hash('sha256','fixvibe.resume.v1:'.$key['v4']['installation_id'].':'.$key['v4']['epoch']);
        break;
    }
    foreach($central?['chatgpt'=>'ChatGPT','codex'=>'Codex']:['private'=>'FIXVIBE'] as $client=>$title):?>
    <a class="fxv-resume" rel="noreferrer noopener" href="<?=esc_url($origin.'/'.($central?'#'.onboarding_hints($client).$resume:''))?>"><?=esc_html(onboarding_text('Continue with ','ادامه با ').$title)?></a>
    <?php endforeach;?></div>
    <?php if($central&&array_filter($current,fn($k)=>isset($k['v4']))):?>
    <p><a class="fxv-open-chat" href="https://chatgpt.com/" rel="noopener noreferrer"><?=esc_html(onboarding_text('Open ChatGPT with an existing connector','باز کردن ChatGPT با اتصال قبلی'))?></a>
    · <?=esc_html(onboarding_text('Awaiting verification in the assistant. Check this exact site with connection_status (verify=true) and site_info.','منتظر بررسی در دستیار. همین نشانی را با connection_status (verify=true) و site_info بررسی کنید.'))?> <bdi><?=esc_html(home_url())?></bdi></p>
    <?php endif;?>
    <details><summary><?=onboarding_text('Authorize a new connection','صدور مجوز اتصال جدید')?></summary>
    <p><?=onboarding_text('This may replace the connection for this site in your gateway account. Review older keys after verifying the new one.','این کار ممکن است اتصال قبلی سایت در حساب درگاه شما را جایگزین کند. پس از تأیید اتصال تازه، کلیدهای قدیمی را بررسی کنید.')?></p>
    <?php elseif($inactive&&!$recover):?>
    <p role="status"><?=onboarding_text('A previous key expired or its permissions changed. Authorize a new connection.','اعتبار کلید قبلی تمام شده یا مجوزها تغییر کرده‌اند. اتصال جدید را تأیید کنید.')?></p>
    <?php elseif($unknown&&!$central):?>
    <p><?=onboarding_text('A legacy key has no saved gateway. Check before pairing again.','درگاه کلید قدیمی ثبت نشده است. پیش از اتصال مجدد آن را بررسی کنید.')?> <a href="<?=esc_url($origin.'/')?>" rel="noreferrer noopener">FIXVIBE</a></p>
    <?php endif;?>
    <?php if($recover):?><details><summary><?=onboarding_text('Use a legacy v3 connection instead','استفاده از اتصال قدیمی نسخهٔ ۳')?></summary><?php endif;?>
    <p class="fxv-origin"><?=onboarding_text('This sends the site address and a single-use code to','نشانی سایت و کد یک‌بارمصرف به این درگاه ارسال می‌شود')?> <bdi dir="ltr"><?=esc_html(wp_parse_url($origin,PHP_URL_HOST))?></bdi>.
    <?=onboarding_text('Confirm access there for 90 days.','اعتبار اتصال ۹۰ روز است.')?>
    <?php if($central):?><a href="<?=esc_url(CENTRAL_GATEWAY.'/privacy')?>" target="_blank" rel="noopener noreferrer"><?=onboarding_text('Privacy','حریم خصوصی')?></a><?php endif;?></p>
    <?php connect_button();?>
    <?php if($recover):?></details><?php endif;?>
    <?php if($current):?></details><?php endif;?>
    <?php if($central)v6_chatgpt_setup();?>
    <details class="fxv-diag">
    <summary><?=onboarding_text('Connection diagnostics','عیب‌یابی اتصال')?></summary>
    <p><bdi><?=esc_html(home_url())?></bdi></p>
    <button type="button" class="button" id="fxv-probe" data-rest="<?=esc_url(rest_url('fixvibe/v1/mcp'))?>" <?php if($central):?>data-check="<?=esc_url(admin_url('admin-ajax.php'))?>" data-nonce="<?=esc_attr(wp_create_nonce('fxv_diagnose'))?>"<?php endif;?>>
      <?=onboarding_text('Check and troubleshoot','بررسی و رفع مشکل')?></button>
    <p role="status" id="fxv-gateway-result"></p>
    <p role="status" id="fxv-probe-result"><?=onboarding_text('This checks routing only. Verify permissions in your assistant.','این تست فقط مسیر ارتباطی را بررسی می‌کند. مجوزها را در دستیار بررسی کنید.')?></p>
    </details>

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
        $profiles=['public_v4'=>onboarding_text('FIXVIBE · saved permissions','مجوزهای ذخیره‌شدهٔ فیکس‌وایب')]+$profiles;
    }
    if($preset)$profiles=['read'=>$profiles['read'],'v4_review'=>onboarding_text('All available tools with review','همهٔ ابزارهای قابل انتخاب با تأیید')]+$profiles;
    if(!$central)$profiles=['content'=>onboarding_text('Content with review','محتوا با تأیید')];
    if($private)$profiles['private_review']=onboarding_text('Private management with review','مدیریت خصوصی با تأیید');
    ?>
    <?php $quick=$preset?v6_launch_policy():[];
    if($quick){v6_launch_form($origin,$quick);development_review_form($origin,$preset);echo '<details id="fxv-custom"><summary>'.esc_html(onboarding_text('Choose different permissions','انتخاب دسترسی‌های دیگر')).'</summary>';}?>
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
    <?php if($quick)echo '</details>';?>
    <?php
}
