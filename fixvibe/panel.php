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
        wp_enqueue_style('fxv',plugins_url('panel.css',__FILE__),[],'2.1.0-beta.1');
        wp_enqueue_script('fxv',plugins_url('panel.js',__FILE__),[],'2.1.0-beta.1',true);
    });
});
function decide($id,$action){
    $opt='fxv_job_'.$id;
    $job=get_option($opt);
    if(!$job||isset($job['result'])||$job['expires']<=time())throw new \Exception('این درخواست دیگر فعال نیست.');
    $key=get_option('fxv_keys',[])[$job['key']]??null;
    if($action==='approve'&&(!$key||$key['user']!==get_current_user_id()||!owner($key)))throw new \Exception('فقط سازندهٔ کلید فعال می‌تواند تأیید کند.');
    if(!add_option('fxv_lock_'.$id,time(),'',false))throw new \Exception('در حال بررسی');
    try{
        $job=get_option($opt);
        if(!$job||isset($job['result']))throw new \Exception('قبلاً بررسی شده است.');
        $result=['status'=>'rejected'];
        if($action==='approve'){
            try{
                if(isset($job['theme'])&&$job['theme']!==get_stylesheet())throw new \Exception('قالب فعال تغییر کرده است.');
                $result=['status'=>'applied','data'=>execute($job['tool'],$job['args'],$job['key'])];
            }
            catch(\Throwable $error){$result=['status'=>'failed','error'=>$error->getMessage()];}
        }
        unset($job['args']);
        $job['result']=$result;
        update_option($opt,$job,false);
        log_event(wp_get_current_user()->user_login,$job['tool'].' • '.$result['status']);
        return $result['error']??($action==='approve'?'درخواست اجرا شد.':'درخواست رد شد.');
    }finally{delete_option('fxv_lock_'.$id);}
}
function action_form($op,$id=''){
    echo '<form method="post" autocomplete="off">';
    wp_nonce_field('fxv_'.$op.$id,'fxv_nonce',false);
    echo '<input type="hidden" name="fxv_op" value="'.esc_attr($op).'"><input type="hidden" name="fxv_id" value="'.esc_attr($id).'">';
}
function panel(){
    if(!current_user_can('manage_options'))return;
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
            if($op==='webdraft')$draft=web_draft(wp_unslash($_POST)); elseif($op==='create'&&is_ssl()){
                $mode=sanitize_key($_POST['mode']);
                $label=sanitize_text_field(wp_unslash($_POST['label']));
                if(!isset($modes[$mode])||$label==='')throw new \Exception('نام و سطح دسترسی را مشخص کن.');
                $id=bin2hex(random_bytes(8));$secret=bin2hex(random_bytes(32));
                $keys[$id]=['hash'=>hash('sha256',$secret),'name'=>$label,'user'=>get_current_user_id(),'mode'=>$mode,'until'=>time()+DAY_IN_SECONDS*max(1,min(365,(int)$_POST['days']))];
                if(!update_option('fxv_keys',$keys,false))throw new \Exception('ذخیره نشد.');
                $token="fxv_{$id}_{$secret}";
                log_event($label,'ساخت کلید');
            }elseif($op==='revoke'&&isset($keys[$id])){
                log_event($keys[$id]['name'],'لغو کلید');
                unset($keys[$id]);update_option('fxv_keys',$keys,false);$notice='کلید لغو شد.';
            }elseif(in_array($op,['approve','reject'],true)&&preg_match('/^[a-f0-9]{24}$/D',$id)) $notice=decide($id,$op);
        }catch(\Throwable $e){$notice=$e->getMessage();}
    }
    $pending=[];
    foreach(jobs() as $option){
        $j=get_option($option);
        if($j&&!isset($j['result'])&&$j['expires']>time())$pending[substr($option,8)]=$j;
    }
    $active=array_filter($keys,__NAMESPACE__.'\owner');
    ?>
    <div id="fxv" dir="rtl" lang="fa">
    <header><b dir="ltr"><i></i> FIXVIBE</b><span dir="ltr"><?=esc_html(wp_parse_url(home_url(),PHP_URL_HOST))?></span></header>
    <?php if($notice):?><p class="note" role="status"><?=esc_html($notice)?></p><?php endif;?>
    <?php if($draft):?><p class="note">پیش‌نویس ذخیره شد. <a href="<?=esc_url(get_edit_post_link($draft))?>">باز کردن ویرایشگر</a></p><?php endif;?><section class="band">
    <div><h1>اتصال به ChatGPT</h1><p>سایتت را به حساب خودت وصل کن. تغییر نوشته‌ها و برگه‌ها با تأیید تو انجام می‌شود.</p>
    <?php if(is_ssl()): connect_button();?><button type="button" id="newkey" aria-expanded="false" aria-controls="maker">کلید برای سایر دستیارها</button><?php else:?><strong>ابتدا HTTPS را در سایت فعال کن.</strong><?php endif;?></div>
    <svg viewBox="0 0 310 140" aria-hidden="true"><g fill="none" stroke="#a8f3d9" stroke-width="2"><?php for($i=0;$i<9;$i++):?><path d="M37 70 C105 <?= -85+$i*24 ?> 199 <?= 222-$i*22 ?> 273 70" opacity="<?=0.33+$i*.08?>"/><?php endfor;?></g><g fill="#fff"><circle cx="37" cy="70" r="28"/><circle cx="273" cy="70" r="28"/></g><text x="37" y="81" font-family="Georgia" font-size="32" fill="#164fce" text-anchor="middle">W</text><path d="M273 51Q274 69 291 70Q274 71 273 89Q272 71 255 70Q272 69 273 51" fill="#164fce"/></svg>
    </section>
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
    foreach($keys as $id=>$item):?>
    <div class="row"><strong><?=esc_html($item['name'])?></strong><span><?=$modes[$item['mode']]?></span><span><?=owner($item)?'فعال تا '.esc_html(wp_date('Y/m/d',$item['until'])):'غیرفعال'?></span><?php action_form('revoke',$id);?><button class="danger">لغو دسترسی</button></form></div>
    <?php endforeach;?></section>
    <section id="requests" class="view" hidden>
    <?php if(!$pending)echo '<p>درخواستی برای بررسی وجود ندارد.</p>';
    foreach($pending as $id=>$j):?>
    <article><strong><?=esc_html(($keys[$j['key']]['name']??'لغوشده').' / '.$j['tool'].' '.($j['theme']??''))?></strong>
    <pre dir="ltr"><?=esc_html(wp_json_encode($j['args'],JSON_UNESCAPED_UNICODE|JSON_PRETTY_PRINT|JSON_UNESCAPED_SLASHES))?></pre>
    <p>فقط درخواست‌هایی را اجرا کن که محتوا و اثرشان را بررسی کرده‌ای. کد جاوااسکریپت می‌تواند در مرورگر بازدیدکننده اجرا شود.</p>
    <?php action_form('approve',$id);?><button>تأیید و اجرا</button></form> <?php action_form('reject',$id);?><button class="danger">رد درخواست</button></form></article>
    <?php endforeach;?></section>
    <section id="events" class="view" hidden><?php $events=get_option('fxv_events',[]);if(!$events)echo '<p>هنوز فعالیتی ثبت نشده است.</p>';foreach($events as [$time,$label,$event]):?><div class="row"><b><?=esc_html($label)?></b><span><?=esc_html($event)?></span><time dir="ltr"><?=esc_html(wp_date('Y/m/d H:i',$time))?></time></div><?php endforeach;?></section>
    <section id="backups" class="view" hidden><p>پنج نسخهٔ آخر فایل‌های تغییرکردهٔ قالب در اینجا نگهداری می‌شوند.</p>
    <?php foreach(get_option('fxv_backups',[]) as [$theme,$path,$time,$data]):?><details><summary><?=esc_html($theme.'/'.$path.' — '.wp_date('Y/m/d H:i',$time))?></summary><pre dir="ltr"><?=esc_html(base64_decode($data))?></pre></details><?php endforeach;?></section>
    </div><?php
}


