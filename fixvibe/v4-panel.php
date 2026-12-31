<?php
namespace Fixvibe;
defined('ABSPATH')||exit;
function v4_panel(){
    if(!is_ssl()||gateway()!==CENTRAL_GATEWAY||!current_user_can('manage_options'))return;
    if(defined('FIXVIBE_DISABLE_PUBLIC_V4')&&FIXVIBE_DISABLE_PUBLIC_V4){
        echo '<p class="note fxv-warning">'.onboarding_text('Your host disabled version 4.','نسخهٔ ۴ از تنظیمات میزبان متوقف شده است.').'</p>';
        return;
    }
    $uid=get_current_user_id();
    $notice='';
    $warning=false;
    if(isset($_POST['fxv_gateway_test'])&&($_SERVER['REQUEST_METHOD']??'')==='POST'){
        check_admin_referer('fxv_v4_check','fxv_v4_test_nonce');
        $result=v4_gateway_check($detail);
        $notice=v4_gateway_notice($result,$detail);
        $warning=$result!=='ready';
    }
    if(isset($_POST['fxv_permissions'])&&($_SERVER['REQUEST_METHOD']??'')==='POST'){
        check_admin_referer('fxv_v4_policy','fxv_v4_nonce');
        try{
            $selected=wp_unslash($_POST['fxv_tool']??[]);
            $epoch=(int)($_POST['fxv_epoch']??-1);
            if($_POST['fxv_permissions']==='disable')$selected=[];
            else v4_require(($_POST['fxv_confirm']??'')==='1'&&!empty($selected),'confirm_required');
            v4_set_policy($selected,(int)($_POST['fxv_minutes']??0),$epoch);
            $notice=$selected?onboarding_text('Saved in WordPress. Select saved permissions and authorize each assistant separately.','در وردپرس ذخیره شد. «مجوزهای ذخیره‌شدهٔ فیکس‌وایب» را انتخاب کنید و هر دستیار را جداگانه وصل کنید.'):onboarding_text('Per-tool access is disabled.','دسترسی ابزارهای انتخابی غیرفعال شد.');
        }catch(\Throwable $e){
            $warning=true;
            $notice=!onboarding_fa()?match($e->getMessage()){
                'status_required'=>'Enable operation status when enabling changes.',
                'incomplete_php_permissions'=>'Select all three PHP draft tools together, or disable all three.',
                'incomplete_editorial_permissions'=>'Select editorial state, SEO read and edit, attach and edit media, operation status and rollback.',
                'incomplete_project_permissions'=>'PHP projects need both project tools and all three PHP draft tools.',
                'read_file_required'=>'Enable file reading to continue a paged result.',
                'asset_edit_required'=>'Enable a file editing tool to allow file recovery.',
                'direct_expiry_required'=>'Choose a duration for direct drafts.',
                'confirm_required'=>'Select at least one permission and confirm your choice.',
                'stale_policy'=>'Reload to review the latest permissions.',
                default=>'Save failed. Check administrator permissions and site requirements.'
            }:match($e->getMessage()){
                'status_required'=>'برای هر تغییر، «پیگیری با شناسهٔ درخواست» را هم فعال کنید.',
                'incomplete_php_permissions'=>'هر سه ابزار پیش‌نویس PHP را با هم فعال یا غیرفعال کنید.',
                'incomplete_editorial_permissions'=>'برای ویرایش ترکیبی، وضعیت تصویر و سئو، خواندن و ویرایش سئو، تغییر و اتصال تصویر، پیگیری و بازگردانی را هم انتخاب کنید.',
                'incomplete_project_permissions'=>'برای پروژهٔ PHP هر دو ابزار پروژه و هر سه ابزار پیش‌نویس را انتخاب کنید.',
                'read_file_required'=>'برای ادامهٔ خواندن صفحه‌ای، ابزار خواندن فایل را فعال کنید.',
                'asset_edit_required'=>'برای بازیابی فایل، یکی از ابزارهای تغییر فایل را هم انتخاب کنید.',
                'direct_expiry_required'=>'برای اجرای مستقیم مدت انتخاب کنید.',
                'confirm_required'=>'گزینهٔ تأیید را انتخاب کنید.',
                'stale_policy'=>'فرم قدیمی است. صفحه را تازه‌سازی کنید.',
                default=>'ذخیره انجام نشد. مجوزهای کاربر، وضعیت افزونه‌های وابسته و دسترسی به پایگاه داده را بررسی کنید.'
            };
        }
    }
    $policy=get_option('fxv_v4_policies',[])[$uid]??[];
    $valid=!empty($policy['tools'])&&v4_enabled();
    if(!$notice&&!empty($policy['tools'])&&!$valid){
        $warning=true;
        $notice=onboarding_text('Your site or plugin version changed. Review and save the permissions again.','تنظیمات ذخیره‌شده مربوط به نسخه یا نشانی قبلی سایت است. برای اتصال دوباره، مجوزها را بررسی و ذخیره کنید.');
    }
    $rules=$policy['tools']??['site_info'=>'read','capabilities'=>'read','read_content'=>'read','operation_status'=>'read'];
    $labels=['users'=>'کاربران و نقش‌ها','plugins'=>'افزونه‌ها','design'=>'پوسته و ظاهر','seo'=>'سئو و پیوندها','media'=>'رسانه','shop'=>'فروشگاه','content'=>'محتوا','system'=>'سایت و پیگیری'];
    $reasons=['woocommerce'=>'نیازمند ووکامرس','elementor'=>'نیازمند المنتور','one_seo_provider'=>'فقط یکی از افزونه‌های Yoast یا Rank Math فعال باشد','independent_recovery'=>'نیازمند بازیابی مستقل آزمایش‌شده و مجوز میزبان','polylang'=>'نیازمند نسخهٔ سازگار Polylang','abilities'=>'نیازمند پشتیبانی وردپرس از قابلیت‌ها'];
    $reasons['custom_logo']='نیازمند پشتیبانی قالب فعال از لوگوی وردپرس';
    $reasons['image_decode']='برای بازسازی امن تصویر، کتابخانهٔ سازگار GD لازم است';
    if(!onboarding_fa()){
        $labels=['users'=>'Users and roles','plugins'=>'Plugins','design'=>'Design','seo'=>'SEO and links','media'=>'Media','shop'=>'Store','content'=>'Content','system'=>'Site and status'];
        $reasons=['woocommerce'=>'Requires WooCommerce','elementor'=>'Requires Elementor','one_seo_provider'=>'Enable either Yoast or Rank Math','independent_recovery'=>'Requires verified independent recovery and host authorization','polylang'=>'Requires a supported version of Polylang','abilities'=>'Requires WordPress abilities','custom_logo'=>'Requires theme logo support','image_decode'=>'Requires compatible GD support'];
    }
    $reasons+=[
        'single_site'=>onboarding_text('Requires a single-site installation','فقط برای وردپرس تک‌سایت'),
        'file_mods'=>onboarding_text('File changes disabled by WordPress','تغییر فایل در وردپرس غیرفعال است'),
        'tokenizer'=>onboarding_text('Requires the PHP tokenizer','نیازمند افزونهٔ tokenizer در PHP'),
        'capability'=>onboarding_text('Your WordPress role lacks a required permission','نقش وردپرس شما مجوز لازم را ندارد'),
        'openssl'=>onboarding_text('Requires OpenSSL in PHP','نیازمند OpenSSL در PHP'),
        'html_processor'=>onboarding_text('Requires a compatible WordPress HTML processor','نیازمند پردازشگر سازگار HTML وردپرس'),
        'theme_assets'=>onboarding_text('Requires permission to edit theme assets on a single site','نیازمند مجوز تغییر فایل پوسته در وردپرس تک‌سایت'),
        'theme_workspace'=>onboarding_text('Requires permission to create a theme copy on a single site','نیازمند مجوز ساخت کپی پوسته در وردپرس تک‌سایت'),
        'approved_plugin_assets'=>onboarding_text('Requires file access and an installed plugin in FIXVIBE_PLUGIN_ALLOWLIST','نیازمند مجوز فایل و افزونهٔ نصب‌شده در فهرست FIXVIBE_PLUGIN_ALLOWLIST'),
        'bound_host'=>onboarding_text('Requires a hosting service configured for this site, administrator and tool','نیازمند اتصال سرویس هاست برای این سایت، مدیر و ابزار'),
        'bound_qa'=>onboarding_text('Requires a visual testing service configured for this site and administrator','نیازمند اتصال سرویس آزمون تصویری برای این سایت و مدیر'),
        'bound_extension'=>onboarding_text('Requires a configured extension with matching permissions','نیازمند اتصال افزونه با مجوز متناظر'),
        'bound_ability'=>onboarding_text('Requires a configured WordPress ability','نیازمند اتصال قابلیت وردپرس'),
        'staged_image'=>onboarding_text('Requires a configured media source','نیازمند منبع رسانهٔ تنظیم‌شده'),
        'webp'=>onboarding_text('Requires WebP support on this server','نیازمند پشتیبانی سرور از WebP')
    ];
    ?>
    <details class="v4 fxv-drawer" id="fxv-permissions" <?=$notice?'open':''?>>
    <summary><?=onboarding_text('WordPress tool permissions','مجوز ابزارها در وردپرس')?></summary>
    <?php if($notice):?><p class="note<?=$warning?' fxv-warning':''?>" role="status"><?=esc_html($notice)?></p><?php endif;?>
    <form method="post" action="#fxv-permissions">
    <?php wp_nonce_field('fxv_v4_check','fxv_v4_test_nonce',false);?>
    <button type="submit" name="fxv_gateway_test" value="1"><?=onboarding_text('Check gateway compatibility','آزمایش درگاه پیش از اتصال')?></button>
    <small><?=onboarding_text('Check before editing. This reloads the page without saving.','این بررسی مجوزها را ذخیره نمی‌کند. پیش از ویرایش مجوزها انجام دهید.')?></small>
    </form>
    <?php if(onboarding_fa()):?>
    <p>ابزارها را انتخاب و ذخیره کنید. سپس مجوزهای ذخیره‌شده را برای هر دستیار تأیید کنید. مجوز نهایی به حساب و ابزارهای انتخابی در درگاه بستگی دارد.</p>
    <p><bdi><?=esc_html(site_identity())?></bdi> · وردپرس <?=esc_html(get_bloginfo('version'))?> · <?=is_multisite()?'شبکه با دسترسی محدود':'تک‌سایت'?> · <?=get_option('permalink_structure')?'پیوند یکتا':'مسیر سادهٔ REST'?> · <?=function_exists('openssl_encrypt')?'رمزگذاری محلی فعال':'رمزگذاری در دسترس نیست'?></p>
    <?php else:?>
    <p>Save your selection, then authorize saved permissions for each assistant. Effective access depends on the account and tools selected at the gateway.</p>
    <p><bdi><?=esc_html(site_identity())?></bdi> · WordPress <?=esc_html(get_bloginfo('version'))?> · <?=is_multisite()?'Limited multisite':'Single site'?> · <?=get_option('permalink_structure')?'Permalinks':'Plain REST routes'?> · <?=function_exists('openssl_encrypt')?'Local encryption enabled':'Encryption unavailable'?></p>
    <?php endif;?>
    <details class="fxv-access-help"><summary><?=esc_html(onboarding_text('How to allow routine edits once','چطور فقط یک بار مجوز ویرایش بدهیم؟'))?></summary>
    <p><?=esc_html(onboarding_text('Select Operation status, Operation rollback and a supported editing tool. Save and authorize them on the assistant. When the first matching request arrives, select the recurring edits to allow. You can revoke them here. Code publication has its own review.','وضعیت عملیات و بازگردانی عملیات را همراه ابزار ویرایش دلخواه انتخاب کنید. مجوزها را ذخیره و در دستیار فعال کنید. در اولین درخواست سازگار، «مجوز مستمر تغییرات روزمره» را باز کنید و موارد دلخواه را تیک بزنید. لغو از همین پنل امکان‌پذیر است. انتشار کد به تأیید جدا نیاز دارد.'))?></p>
    <p><bdi dir="ltr">operation_status · operation_rollback · post_revise</bdi></p>
    </details>
    <?php if($valid):?><p><a href="#fxv-connect"><?=onboarding_text('Connect with saved permissions','اتصال با مجوزهای ذخیره‌شده')?></a></p><?php endif;?>
    <form method="post" action="#fxv-permissions">
    <?php wp_nonce_field('fxv_v4_policy','fxv_v4_nonce',false);?>
    <fieldset class="fxv-editorial-start">
      <legend><?=esc_html(onboarding_text('Start with a permission profile','انتخاب سطح دسترسی'))?></legend>
      <p><?=esc_html(onboarding_text('Replaces the current form selection. Review before saving. Developer access includes project requests. Files and publication need separate approval.','انتخاب فعلی فرم جایگزین می‌شود. قبل از ذخیره بررسی کنید. توسعه‌دهنده امکان درخواست پروژه دارد. انتخاب فایل‌ها و انتشار تأیید جداگانه دارند.'))?></p>
      <?php foreach(['content'=>['Content manager','مدیریت محتوا'],'design'=>['Designer','طراحی حرفه‌ای'],'developer'=>['Developer','توسعه‌دهنده']] as $id=>$caption):?>
      <button type="button" data-work-profile="<?=esc_attr($id)?>"><?=esc_html(onboarding_text(...$caption))?></button>
      <?php endforeach;?>
      <button type="button" data-work-reset hidden><?=esc_html(onboarding_text('Restore previous selection','بازگرداندن انتخاب قبلی'))?></button>
      <small aria-live="polite" data-work-result data-summary="<?=esc_attr(onboarding_text('Read %1 · Review %2 · Unavailable %3','خواندن %1 · بازبینی %2 · غیرفعال %3'))?>"></small>
    </fieldset>
    <input type="hidden" name="fxv_epoch" value="<?=(int)($policy['epoch']??0)?>">
    <div class="fxv-editorial-start">
    <button type="button" data-editorial-start><?=esc_html(onboarding_text('Select tools for titles and excerpts','انتخاب ابزارهای ویرایش عنوان و خلاصه'))?></button>
    <?php if(v4_available('host_wp_core',$uid)):?>
    <button type="button" data-host-start><?=esc_html(onboarding_text('Add WP-CLI read tools','افزودن ابزارهای خواندن WP-CLI'))?></button>
    <?php endif;?>
    <small data-editorial-note aria-live="polite" data-ok="<?=esc_attr(onboarding_text('Review the selection and save to continue.','برای ادامه، انتخاب‌ها را بررسی و ذخیره کنید.'))?>" data-partial="<?=esc_attr(onboarding_text('Some tools are unavailable or manually disabled.','برخی ابزارها در دسترس نیستند یا دستی خاموش شده‌اند.'))?>"></small>
    </div>
    <div class="v4controls"><input type="search" placeholder="<?=onboarding_text('Find tools','جست‌وجوی ابزار')?>" aria-label="<?=onboarding_text('Find tools','جست‌وجوی ابزار')?>">
    <select aria-label="<?=onboarding_text('Tool category','دستهٔ ابزار')?>" data-domain><option value=""><?=onboarding_text('All categories','همهٔ دسته‌ها')?></option><?php foreach($labels as $key=>$label):?><option value="<?=esc_attr($key)?>"><?=esc_html($label)?></option><?php endforeach;?></select>
    <button type="button" data-set="read"><?=onboarding_text('Read only','فقط خواندن')?></button>
    <button type="button" data-set="review"><?=onboarding_text('Select visible tools with review','انتخاب ابزارهای نمایان با تأیید')?></button>
    <button type="button" data-set="off"><?=onboarding_text('Disable group','خاموش کردن گروه')?></button></div>
    <p><?=onboarding_text('Group actions affect visible rows and preserve manual choices. Only simple drafts allow temporary direct access. Sensitive changes require signing in again.','انتخاب گروهی روی ردیف‌های قابل مشاهده اعمال می‌شود. استثناهای دستی این فرم باقی می‌ماند. اجرای مستقیم تنها برای یک پیش‌نویس ساده با زمان محدود مجاز است. تغییرات حساس نیازمند ورود دوباره‌اند.')?></p>
    <div class="v4grid">
    <?php foreach(v4_registry() as $name=>$spec):
        $blocked=v4_blocker($name,$uid);$ok=$blocked===null;$read=$spec['min_risk']==='R0';$mode=$rules[$name]??'off';
        if($mode==='direct_low_risk'&&(!$valid||($policy['direct_until']??0)<=time()))$mode='review';
        $opts=['off'=>'خاموش']+($read?['read'=>'خواندن']:['review'=>'با تأیید من']);
        if($spec['direct_allowed'])$opts['direct_low_risk']='اجرای مستقیم محدود';
        if(!onboarding_fa())$opts=array_intersect_key(['off'=>'Off','read'=>'Read','review'=>'With approval','direct_low_risk'=>'Limited direct access'],$opts);
        $reason=$reasons[$blocked]??onboarding_text('Unavailable on this installation','در این نصب در دسترس نیست');
        ?>
        <label data-topic="<?=esc_attr($spec['domain'])?>"><span><?=esc_html(onboarding_fa()?$spec['example_fa']:ucfirst(str_replace('_',' ',$name)))?><small dir="ltr"><?=esc_html($spec['min_risk'].' · '.$name)?></small>
        <?php if(!$ok):?><small><?=esc_html($reason)?></small><?php endif;?></span>
        <select name="fxv_tool[<?=esc_attr($name)?>]" data-mode="<?=$read?'read':'review'?>" data-blocked-by="<?=esc_attr($blocked??'')?>" <?=disabled(!$ok,true,false)?>>
        <?php foreach($opts as $v=>$label):?><option value="<?=esc_attr($v)?>" <?=selected($ok?$mode:'off',$v,false)?>><?=esc_html($label)?></option><?php endforeach;?>
        </select></label>
    <?php endforeach;?>
    </div>
    <?php if(onboarding_fa()):?>
    <p>برای خواندن گروهی سئو ابزار «فیلدهای سئو و زبان» و برای تغییرات ابزار پیگیری را هم روشن کنید. بازگردانی به مجوز مستقل و بررسی وضعیت فعلی نیاز دارد. تغییر گروهی فعلاً به تعداد نوشته در هر صفحه محدود است و روی هر سایت جداگانه تأیید می‌شود.</p>
    <label>اعتبار اجرای مستقیم از زمان ذخیره <select name="fxv_minutes"><option value="0">بدون مجوز مستقیم</option><option value="15">۱۵ دقیقه</option><option value="60">۱ ساعت</option><option value="240">۴ ساعت</option></select></label>
    <p><label><input type="checkbox" name="fxv_confirm" value="1"> این مجوزها را تأیید می‌کنم. ذخیره، اتصال‌ها و درخواست‌های قبلی نسخهٔ ۴ من را بی‌اعتبار می‌کند.</label></p>
    <button type="submit" name="fxv_permissions" value="save">ذخیرهٔ مجوزها</button>
    <button type="submit" name="fxv_permissions" value="disable" class="danger">قطع همهٔ دسترسی‌های نسخهٔ ۴ من</button>
    <?php else:?>
    <p>Include operation status for changes. Restores need separate approval and state verification.</p>
    <label>Direct draft access <select name="fxv_minutes"><option value="0">Disabled</option><option value="15">15 minutes</option><option value="60">1 hour</option><option value="240">4 hours</option></select></label>
    <p><label><input type="checkbox" name="fxv_confirm" value="1"> I confirm these permissions. Saving invalidates my existing v4 connections and pending requests.</label></p>
    <button type="submit" name="fxv_permissions" value="save">Save permissions</button>
    <button type="submit" name="fxv_permissions" value="disable" class="danger">Disable all my v4 access</button>
    <?php endif;?>
    </form></details>
    <?php
    v4_review_panel();
}
