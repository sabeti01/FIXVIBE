<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
add_filter('plugin_action_links_fixvibe/fixvibe.php',function($links){
    array_unshift($links,'<a href="'.esc_url(admin_url('admin.php?page=fixvibe')).'">راه‌اندازی FIXVIBE</a>');
    return $links;
});
add_action('admin_menu',function(){
    $hook=add_menu_page('FIXVIBE','FIXVIBE','manage_options','fixvibe',__NAMESPACE__.'\panel','dashicons-rest-api',59);
    add_action("load-$hook",function(){
        nocache_headers();
        wp_enqueue_style('fxv',plugins_url('panel.css',__FILE__),[],'4.0.0-alpha.1');
        wp_enqueue_script('fxv',plugins_url('panel.js',__FILE__),[],'4.0.0-alpha.1',true);
    });
});
function decide($id,$action){
    $opt='fxv_job_'.$id;
    $job=get_option($opt);
    if(!$job||isset($job['result'])||$job['expires']<=time())throw new \Exception('این درخواست دیگر فعال نیست.');
    $key=get_option('fxv_keys',[])[$job['key']]??null;
    if($action==='approve'&&(!$key||$key['user']!==get_current_user_id()||!owner($key)))throw new \Exception('فقط سازندهٔ کلید فعال می‌تواند تأیید کند.');
    $lock=lock_mutation();
    try{
        $job=raw_option($opt);
        if(!$job||isset($job['result']))throw new \Exception('قبلاً بررسی شده است.');
        $result=['status'=>'rejected'];
        if($action==='approve'){
            try{
                $key=raw_option('fxv_keys')[$job['key']]??null;
                if(($job['site']??null)!==site_identity()||!isset($job['request'],$job['scope']))throw new \Exception('این درخواست مربوط به نسخه یا نصب دیگری است. درخواست تازه‌ای ثبت کنید.');
                if(!owner($key)||$key['user']!==get_current_user_id()||$job['expires']<=time()||(isset($job['scope'])&&scope_digest($key)!==$job['scope']))throw new \Exception('دسترسی یا مقصد تغییر کرده است.');
                if(!empty($job['management'])&&!management($key))throw new \Exception('دسترسی مدیریت سایت لغو شده است.');
                if(isset($job['precondition'])&&precondition($job['tool'],$job['args'],$job['key'])!==$job['precondition'])throw new \Exception('تغییر هم‌زمان در داده شناسایی شد.');
                if(isset($job['theme'])&&$job['theme']!==get_stylesheet())throw new \Exception('قالب فعال تغییر کرده است.');
                $central=!empty($key['central']);
                if($central&&central_checked($job['tool'],$job['args'],$job['key'],$key,true)!==$job['args'])throw new \Exception('محدودهٔ درخواست تغییر کرده است.');
                if(!claim_option('fxv_lock_'.$id,time()))throw new \Exception('اجرای قبلی را پیش از هر تلاش مجدد بررسی کنید.');
                $result=['status'=>'applied','data'=>execute($job['tool'],$job['args'],$job['key'])];
                if($central){
                    $data=$result['data'];
                    if(in_array($job['tool'],['elementor_edit','elementor_restore'],true))central_mark_backup($job['args']['id'],$job['key'],$data);
                    $result['data']=$job['tool']==='rest_api'?array_intersect_key($data['data']??[],['id'=>true,'status'=>true]):central_receipt($data);
                }
            }
            catch(\Throwable $error){$result=['status'=>'failed','error'=>$error->getMessage()];}
        }
        unset($job['args'],$job['review']);
        $job['result']=$result;
        update_option($opt,$job,false);
        log_event(wp_get_current_user()->user_login,$job['tool'].' • '.$result['status'].' • '.site_identity().' • '.($job['request']??$id));
        return $result['error']??($action==='approve'?'درخواست اجرا شد.':'درخواست رد شد.');
    }finally{unlock_mutation($lock);}
}
function action_form($op,$id=''){
    echo '<form method="post" autocomplete="off">';
    wp_nonce_field('fxv_'.$op.$id,'fxv_nonce',false);
    echo '<input type="hidden" name="fxv_op" value="'.esc_attr($op).'"><input type="hidden" name="fxv_id" value="'.esc_attr($id).'">';
}
function panel(){
    if(!current_user_can('manage_options'))return;
    ob_start();
    v4_panel();
    $public_v4=ob_get_clean();
    $url=rest_url('fixvibe/v1/mcp');
    $site='fixvibe_'.trim(preg_replace('/[^a-z0-9]+/','_',strtolower(wp_parse_url(home_url(),PHP_URL_HOST))),'_').'_'.substr(hash('sha256',$url),0,6);
    $env=strtoupper($site).'_TOKEN';
    $keys=get_option('fxv_keys',[]);
    $modes=['read'=>'فقط خواندن','review'=>'نوشتن با تأیید من','direct'=>'تغییر مستقیم محتوا'];
    $draft=0; $token=$notice='';
    if(isset($_POST['fxv_op'])){
        $op=sanitize_key($_POST['fxv_op']);$id=sanitize_key($_POST['fxv_id']);
        check_admin_referer('fxv_'.$op.$id,'fxv_nonce');
        try{
            // Serialize key updates with pairing and self-revocation. Never restore a stale key list.
            if(in_array($op,['create','policy','fast','slow','expand','restrict','revoke'],true)){
                $key_lock=lock_mutation();
                $keys=raw_option('fxv_keys')??[];
            }
            if($op==='webdraft')$draft=web_draft(wp_unslash($_POST)); elseif($op==='create'&&is_ssl()){
                $mode=sanitize_key($_POST['mode']);
                $label=sanitize_text_field(wp_unslash($_POST['label']));
                if(!isset($modes[$mode])||$label==='')throw new \Exception('نام و سطح دسترسی را مشخص کن.');
                $id=bin2hex(random_bytes(8));$secret=bin2hex(random_bytes(32));
                $keys[$id]=['hash'=>hash('sha256',$secret),'name'=>$label,'user'=>get_current_user_id(),'mode'=>$mode,'until'=>time()+DAY_IN_SECONDS*max(1,min(365,(int)$_POST['days']))];
                if(!update_option('fxv_keys',$keys,false))throw new \Exception('ذخیره نشد.');
                $token="fxv_{$id}_{$secret}";
                log_event($label,'ساخت کلید');
            }elseif(in_array($op,['gateway','central'],true)&&is_ssl()&&!defined('FIXVIBE_GATEWAY')){
                $origin=$op==='central'?CENTRAL_GATEWAY:rtrim(trim(wp_unslash($_POST['gateway']??'')),'/');
                if($origin!==''&&!preg_match('~^https://([a-z0-9-]+\.)+[a-z]{2,}$~D',$origin))throw new \Exception('نشانی HTTPS درگاه معتبر نیست.');
                update_option('fxv_gateway',$origin,false);
                $notice=$origin?'درگاه برای اتصال‌های بعدی ذخیره شد. اتصال‌های قبلی تغییری نکردند.':'اتصال ابری جدید غیرفعال شد. برای قطع اتصال قبلی کلید آن را لغو کنید.';
            }elseif($op==='namespaces'&&is_ssl()){
                $ns=array_filter(array_map('trim',explode(',',sanitize_text_field(wp_unslash($_POST['namespaces']??'')))));
                foreach($ns as $v)if(!preg_match('~^[a-z0-9_-]+/v[0-9]+$~D',$v)||in_array(explode('/',$v)[0],['wp','fixvibe','wpvibe'],true))throw new \Exception('مسیر مجاز نیست.');
                update_option('fxv_namespaces',implode(',',array_unique($ns)),false);
                $notice='مسیرهای افزونه ذخیره شدند.';
            }elseif($op==='policy'){
                $entry=$keys[$id]??null;
                if(!is_ssl()||!owner($entry)||!management($entry)||$entry['user']!==get_current_user_id())throw new \Exception('مدیریت این کلید مجاز نیست.');
                $available=array_diff(array_keys(managed_catalog()),['connector_status','approval_status','check_approval_status','site_info']);
                $enabled=$_POST['enabled']??[];
                if(!is_array($enabled)||array_diff($enabled,$available))throw new \Exception('فهرست مجوز معتبر نیست.');
                $keys[$id]['enabled']=array_values(array_intersect($available,$enabled));
                $keys[$id]['quick']=false;
                $keys[$id]['epoch']=bin2hex(random_bytes(10));
                if(!update_option('fxv_keys',$keys,false))throw new \Exception('ذخیره نشد.');
                log_event($entry['name'],'تغییر فهرست مجوزها');
                $notice='مجوزها ذخیره شدند. درخواست‌های قبلی و ساخت مستقیم پیش‌نویس از اعتبار افتادند.';
            }elseif(in_array($op,['fast','slow'],true)){
                $entry=$keys[$id]??null;
                if(!is_ssl()||!owner($entry)||!management($entry)||$entry['user']!==get_current_user_id())throw new \Exception('کلید معتبر نیست.');
                $keys[$id]['quick']=$op==='fast';
                update_option('fxv_keys',$keys,false);
                $notice='تنظیم پیش‌نویس به‌روز شد.';
            }elseif(in_array($op,['expand','restrict'],true)){
                $entry=$keys[$id]??null;
                if(!is_ssl()||!owner($entry)||empty($entry['product'])||!empty($entry['central'])||$entry['mode']!=='review'||$entry['user']!==get_current_user_id())throw new \Exception('کلید معتبر نیست.');
                $keys[$id]['management']=$op==='expand';
                $keys[$id]['epoch']=bin2hex(random_bytes(10));
                $keys[$id]['quick']=false;
                if(!update_option('fxv_keys',$keys,false))throw new \Exception('ذخیره نشد.');
                $notice=$op==='expand'?'مدیریت سایت با تأیید شما فعال شد.':'دسترسی به محتوا محدود شد.';
                log_event($entry['name'],$notice);
            }elseif($op==='revoke'&&isset($keys[$id])){
                log_event($keys[$id]['name'],'لغو کلید');
                unset($keys[$id]);update_option('fxv_keys',$keys,false);$notice='کلید لغو شد.';
            }elseif($op==='reverse'&&is_ssl()&&preg_match('/^[a-f0-9]{24}$/D',$id)){
                $point=get_option('fxv_change_'.$id);
                $kid=$point['key']??'';
                $entry=$keys[$kid]??null;
                if(!owner($entry)||!management($entry)||$entry['user']!==get_current_user_id())throw new \Exception('مجوز بازگردانی فعال نیست.');
                reverse_args($id,$kid);
                submit_write('undo_patch',['change_id'=>$id],$kid,$entry,'undo.'.$id,true);
                $notice='درخواست بازگردانی را در بخش تأیید تغییرات بررسی کنید. نسخهٔ کنونی هنوز تغییر نکرده است.';
            }elseif(in_array($op,['approve','reject'],true)&&preg_match('/^[a-f0-9]{24}$/D',$id)) $notice=decide($id,$op);
        }catch(\Throwable $e){$notice=$e->getMessage();}
        finally{if(isset($key_lock))unlock_mutation($key_lock);}
    }
    $pending=[];
    foreach(jobs() as $option){
        $j=get_option($option);
        if($j&&!isset($j['result'])&&$j['expires']>time()&&owner($keys[$j['key']]??null))$pending[substr($option,8)]=$j;
    }
    $active=array_filter($keys,__NAMESPACE__.'\owner');
    ?>
    <div id="fxv" dir="rtl" lang="fa">
    <header><b dir="ltr"><i></i> FIXVIBE</b><span dir="ltr"><?=esc_html(wp_parse_url(home_url(),PHP_URL_HOST))?></span></header>
    <?php if($notice):?><p class="note" role="status"><?=esc_html($notice)?></p><?php endif;?>
    <?php if(!defined('FIXVIBE_GATEWAY')&&is_ssl()):?>
    <details <?=gateway()?'':'open'?>><summary>تنظیم درگاه خصوصی FIXVIBE</summary>
    <?php action_form('gateway');?>
    <p>برای استفاده از سرور خودتان، نشانی HTTPS آن را بدون مسیر وارد کنید. فقط درگاه مورد اعتماد را انتخاب کنید. ذخیرهٔ فیلد خالی اتصال‌های ابری جدید را غیرفعال می‌کند.</p>
    <input type="url" name="gateway" dir="ltr" value="<?=esc_attr(gateway())?>" placeholder="https://gateway.example.org"><button>ذخیره درگاه</button></form>
    <?php if(gateway()!==CENTRAL_GATEWAY): action_form('central');?><button>استفاده از درگاه مرکزی FIXVIBE</button></form><?php endif;?></details>
    <?php endif;?>
    <?php if($draft):?><p class="note">پیش‌نویس ذخیره شد. <a href="<?=esc_url(get_edit_post_link($draft))?>">باز کردن ویرایشگر</a></p><?php endif;?><section class="band">
    <div><h1>اتصال به ChatGPT</h1>
    <?php if(gateway()===CENTRAL_GATEWAY):?>
    <p>با زدن دکمه، نشانی سایت و مجوز یک‌بارمصرف به درگاه رایگان <bdi dir="ltr"><?=esc_html(wp_parse_url(CENTRAL_GATEWAY,PHP_URL_HOST))?></bdi> منتقل می‌شود. حساب و دامنه را در درگاه تأیید کنید.</p>
    <p>اعتبار کلید ۹۰ روز است. پیش‌فرض اتصال تازه فقط خواندن است. برای مدیریت، مجوزهای نسخهٔ ۴ را پایین صفحه انتخاب کنید. تغییرات عمومی به تأیید شما نیاز دارند. <a href="<?=esc_url(CENTRAL_GATEWAY.'/privacy')?>" target="_blank" rel="noopener noreferrer">حریم خصوصی</a></p>
    <p>دسترسی تخصصی می‌تواند اطلاعات رسانه، تنظیمات طراحی، داده‌های سئو، وضعیت سفارش و مبلغ آن یا اطلاعات فنی را با دستیار به اشتراک بگذارد. فقط موارد لازم را انتخاب کنید.</p>
    <?php elseif(gateway()):?>
    <p>درگاه خصوصی <bdi dir="ltr"><?=esc_html(gateway())?></bdi> مجوز اتصال را دریافت می‌کند. دامنه و حساب مقصد را تأیید کنید.</p>
    <?php endif;?>
    <?php if(is_ssl()): connect_button();?><button type="button" id="newkey" aria-expanded="false" aria-controls="maker">کلید برای سایر دستیارها</button><?php else:?><strong>ابتدا HTTPS را در سایت فعال کن.</strong><?php endif;?></div>
    <svg viewBox="0 0 310 140" aria-hidden="true"><g fill="none" stroke="#a8f3d9" stroke-width="2"><?php for($i=0;$i<9;$i++):?><path d="M37 70 C105 <?= -85+$i*24 ?> 199 <?= 222-$i*22 ?> 273 70" opacity="<?=0.33+$i*.08?>"/><?php endfor;?></g><g fill="#fff"><circle cx="37" cy="70" r="28"/><circle cx="273" cy="70" r="28"/></g><text x="37" y="81" font-family="Georgia" font-size="32" fill="#164fce" text-anchor="middle">W</text><path d="M273 51Q274 69 291 70Q274 71 273 89Q272 71 255 70Q272 69 273 51" fill="#164fce"/></svg>
    </section>
    <?php echo $public_v4;?>
    <div id="maker" hidden><?php action_form('create');?>
    <label>نام اتصال<input name="label" required maxlength="55" placeholder="مثلاً Codex لپ‌تاپ"></label>
    <label>دسترسی<select name="mode"><?php foreach($modes as $k=>$v):?><option value="<?=$k?>"><?=$v?></option><?php endforeach;?></select></label>
    <label>اعتبار<select name="days"><option value="30">۳۰ روز</option><option value="90">۹۰ روز</option><option value="365">یک سال</option><option value="1">یک روز</option></select></label>
    <button>ساخت کلید</button>
    <small id="scope">فقط محتوای عمومی و اطلاعات فنی سایت قابل مشاهده است.</small></form></div>
    <?php if($token):?>
    <div class="secret"><strong>این کلید فقط همین بار نمایش داده می‌شود. در جای امن ذخیره‌اش کن.</strong>
    <div class="line"><input id="token" readonly dir="ltr" type="password" value="<?=esc_attr($token)?>"><button data-copy="token">کپی کلید</button></div>
    <button id="test">تست اتصال MCP</button> <span id="feedback" role="status"></span></div>
    <?php endif;?>
    <div class="address"><strong>آدرس سرور MCP</strong><div class="line"><input readonly id="endpoint" dir="ltr" value="<?=esc_attr($url)?>"><button data-copy="endpoint">کپی آدرس</button></div>
    <?php web_panel();?><details><summary>چطور به Codex وصل شوم؟</summary>
    <p>در تنظیمات MCP یک سرور از نوع Streamable HTTP اضافه کن. آدرس بالا را وارد کن و کلید را در بخش Bearer Token قرار بده. اگر برنامه نام متغیر محیطی می‌خواهد، مقدار کلید را در متغیر زیر ذخیره کن و برنامه را دوباره باز کن.</p>
    <pre dir="ltr">[mcp_servers.<?=esc_html($site)?>]
url = "<?=esc_html($url)?>"
bearer_token_env_var = "<?=esc_html($env)?>"</pre>
    <p>اگر از Codex CLI استفاده می‌کنی، بعد از تنظیم متغیر محیطی می‌توانی به‌جای ویرایش فایل، این فرمان را اجرا کنی.</p>
    <div class="line"><input id="cli" readonly dir="ltr" value="<?=esc_attr('codex mcp add '.$site.' --url "'.$url.'" --bearer-token-env-var '.$env)?>"><button data-copy="cli">کپی فرمان</button></div>
    <p>برای سایت دوم، نام سرور و متغیر را تغییر بده. کلید را داخل چت، نشانی سایت یا فایل عمومی نگذار. خطای ۴۰۱ معمولاً به کلید یا عبور هدر Authorization از هاست مربوط است.</p></details></div>
    <nav><button data-show="keys" aria-pressed="true">کلیدها (<?=count($active)?>)</button><button data-show="requests" aria-pressed="false">تأیید تغییرات (<?=count($pending)?>)</button><button data-show="events" aria-pressed="false">فعالیت‌ها</button><button data-show="backups" aria-pressed="false">نسخه‌های فایل</button></nav>
    <section id="keys" class="view">
    <?php if(!$keys):?><p>هنوز اتصالی ثبت نشده است.</p><?php endif;
    action_form('namespaces'); ?>
    <details><summary>دسترسی به REST افزونه‌ها</summary>
    <p>فقط مسیرهای مورد اعتماد را با ویرگول جدا کنید. این دسترسی برای همهٔ کلیدهای مدیریت سایت است. خواندن داده‌ها مستقیم و تغییرات با تأیید مدیر انجام می‌شود.</p>
    <input dir="ltr" name="namespaces" value="<?=esc_attr(get_option('fxv_namespaces',''))?>" placeholder="example/v1"><button>ذخیره مسیرها</button></details></form>
    <?php foreach($keys as $id=>$item):?>
    <?php if(management($item)&&owner($item)&&$item['user']===get_current_user_id()):?>
    <details><summary>مجوز عملیات · <?=esc_html($item['name'])?></summary>
    <p>فقط ابزارهای انتخاب‌شده برای این کلید فعال می‌مانند. ابزارهای عمومی REST و Abilities ممکن است به چند نوع داده دسترسی داشته باشند. برای محدود کردن دسترسی، این مسیرها را هم بررسی کنید. تغییر فهرست، تأییدهای معلق و ساخت مستقیم پیش‌نویس را غیرفعال می‌کند.</p>
    <?php action_form('policy',$id);
    foreach(managed_catalog() as $opname=>$spec):
        if(in_array($opname,['connector_status','approval_status','check_approval_status','site_info'],true))continue;?>
        <label style="display:block"><input type="checkbox" name="enabled[]" value="<?=esc_attr($opname)?>" <?php \checked(operation_allowed($item,$opname));?>>
        <code dir="ltr"><?=esc_html($opname)?></code> · <?=$spec['annotations']['readOnlyHint']?'خواندن':'با تأیید تغییر'?></label>
    <?php endforeach;?><button>ذخیره مجوزهای این کلید</button></form></details>
    <?php action_form(!empty($item['quick'])?'slow':'fast',$id);?><button><?=empty($item['quick'])?'اجازهٔ ساخت مستقیم پیش‌نویس جدید':'تأیید دستی پیش‌نویس جدید'?> · <?=esc_html($item['name'])?></button></form>
    <?php endif;?>
    <?php if(!empty($item['central'])):?>
    <p>درگاه مرکزی · <?=esc_html(isset($item['v4'])?'نسخهٔ ۴ · سیاست '.$item['v4']['epoch']:(central_profiles()[$item['profile']??'content']??'غیرفعال'))?></p>
    <?php if(owner($item)):?><details><summary>ابزارهای مجاز این کلید</summary><p dir="ltr"><?=esc_html(implode(', ',central_names($item)))?></p></details><?php endif;?>
    <?php elseif(!empty($item['product'])&&owner($item)&&$item['user']===get_current_user_id()&&$item['mode']==='review'):?>
    <div><strong><?=esc_html($item['name'])?> · <?=management($item)?'مدیریت سایت':'فقط محتوا'?></strong>
    <p>با فعال‌سازی، دستیار به فایل‌های قالب و تنظیمات سایت دسترسی خواندن دارد. فایل‌ها ممکن است اطلاعات حساس داشته باشند. تغییرات فایل، افزونه‌ها، تنظیمات و محتوا پس از بررسی و تأیید شما اجرا می‌شوند.</p>
    <?php action_form(management($item)?'restrict':'expand',$id);?><button><?=management($item)?'محدود کردن به محتوا':'فعال‌سازی مدیریت سایت'?></button></form></div>
    <?php endif;?>
    <div class="row"><strong><?=esc_html($item['name'])?></strong><span><?=$modes[($item['profile']??'')==='read'?'read':$item['mode']]?></span><span><?=owner($item)?'فعال تا '.esc_html(wp_date('Y/m/d',$item['until'])):'غیرفعال'?></span><?php action_form('revoke',$id);?><button class="danger">لغو دسترسی</button></form></div>
    <?php endforeach;?></section>
    <section id="requests" class="view" hidden>
    <?php if(!$pending)echo '<p>درخواستی برای بررسی وجود ندارد.</p>';
    foreach($pending as $id=>$j):?>
    <article><strong><?=esc_html(($keys[$j['key']]['name']??'لغوشده').' / '.$j['tool'].' '.($j['theme']??''))?></strong>
    <p>سایت <bdi dir="ltr"><?=esc_html($j['site']??'—')?></bdi> · شناسهٔ درخواست <bdi dir="ltr"><?=esc_html($j['request']??$id)?></bdi> · انقضا <?=esc_html(wp_date('Y/m/d H:i',$j['expires']))?></p>
    <pre dir="ltr"><?=esc_html(wp_json_encode($j['review']??$j['args'],JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES))?></pre>
    <p>فقط درخواست‌هایی را اجرا کن که محتوا و اثرشان را بررسی کرده‌ای. کد جاوااسکریپت می‌تواند در مرورگر بازدیدکننده اجرا شود.</p>
    <?php action_form('approve',$id);?><button>تأیید و اجرا</button></form> <?php action_form('reject',$id);?><button class="danger">رد درخواست</button></form></article>
    <?php endforeach;?></section>
    <section id="events" class="view" hidden><?php $events=get_option('fxv_events',[]);if(!$events)echo '<p>هنوز فعالیتی ثبت نشده است.</p>';foreach($events as [$time,$label,$event]):?><div class="row"><b><?=esc_html($label)?></b><span><?=esc_html($event)?></span><time dir="ltr"><?=esc_html(wp_date('Y/m/d H:i',$time))?></time></div><?php endforeach;?></section>
    <section id="backups" class="view" hidden><h3>بازگردانی تغییر انتخابی</h3>
    <p>تا هفت روز می‌توانید برای بازگردانی همان قطعه درخواست بدهید. در صورت تعارض، فایل فعلی حفظ می‌شود.</p>
    <?php global $wpdb;
    $changes=$wpdb->get_col($wpdb->prepare("SELECT option_name FROM $wpdb->options WHERE option_name LIKE %s ORDER BY option_id DESC LIMIT 25",$wpdb->esc_like('fxv_change_').'%'));
    foreach($changes as $change):
        $id=substr($change,11);$point=get_option($change);
        $key=$keys[$point['key']??'']??null;
        if(!is_ssl()||!owner($key)||!management($key)||$key['user']!==get_current_user_id()||empty($point['applied'])||$point['site']!==site_identity()||$point['theme']!==get_stylesheet()||$point['expires']<=time())continue;?>
        <details><summary dir="ltr"><?=esc_html($point['reverse']['path'].' · '.$id)?></summary>
        <pre dir="ltr"><?=esc_html(wp_json_encode($point['reverse'],JSON_PRETTY_PRINT|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES))?></pre>
        <?php action_form('reverse',$id);?><button>درخواست بازگردانی این قطعه</button></form></details>
    <?php endforeach;?>
    <h3>نسخه‌های کامل فایل‌ها</h3><p>پنج نسخهٔ آخر فایل‌های تغییرکرده در اینجا نگهداری می‌شوند.</p>
    <?php foreach(get_option('fxv_backups',[]) as [$theme,$path,$time,$data]):?><details><summary><?=esc_html($theme.'/'.$path.' — '.wp_date('Y/m/d H:i',$time))?></summary><pre dir="ltr"><?=esc_html(base64_decode($data))?></pre></details><?php endforeach;?></section>
    </div><?php
}
