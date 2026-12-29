<?php
namespace Fixvibe;
defined('ABSPATH') || exit;
function web_draft($data){
    v5_require_writes();
    $kind=$data['kind']??'';
    if(!current_user_can('manage_options')||!in_array($kind,['post','page'],true)||!current_user_can($kind==='post'?'edit_posts':'edit_pages'))throw new \Exception('دسترسی ساخت این محتوا را نداری.');
    $title=sanitize_text_field($data['title']??'');
    $body=sanitize_textarea_field($data['body']??'');
    if($title===''||$body==='')throw new \Exception('عنوان و متن را وارد کن.');
    $body=str_replace(['[',']'],['&#91;','&#93;'],esc_html($body));
    return checked(wp_insert_post(wp_slash(['post_type'=>$kind,'post_title'=>$title,'post_content'=>$body,'post_status'=>'draft']),true));
}
function web_panel(){
?>
<details class="web"><summary>اتصال مستقیم به Claude در مرورگر</summary>
<ol><li>در همین صفحه یک کلید «فقط خواندن» یا «نوشتن با تأیید من» بساز و در مدیر رمز ذخیره کن.</li>
<li>در <a href="https://claude.ai/settings/connectors" target="_blank" rel="noopener noreferrer">تنظیمات Claude</a> از بخش Connectors گزینهٔ Add custom connector را بزن. نام FIXVIBE و آدرس MCP بالا را وارد کن.</li>
<li>در Authentication گزینهٔ No sign in را انتخاب کن. در Request headers نام زیر را وارد کن و مقدار آن را خود کلید بگذار، بدون کلمهٔ Bearer.</li></ol>
<div class="line"><input id="webheader" readonly value="X-Fixvibe-Key"><button data-copy="webheader">کپی نام هدر</button></div>
<p>بعد از Add، اتصال را در گفتگو فعال کن و بنویس «با FIXVIBE ابزار site_info را اجرا کن و آدرس سایت را بگو». کلید را در چت نفرست. برای دیدن درخواست‌های جدید، پس از ذخیرهٔ کلید دوباره پنل را باز کن.</p></details>
<details class="web" id="webchat"><summary>ساخت پیش‌نویس با ChatGPT یا Claude بدون کلید</summary>
<p>این مسیر دستی است. درخواست را کپی کن، در چت بفرست و پاسخ را اینجا بچسبان. هیچ اطلاعاتی خودکار ارسال نمی‌شود.</p>
<label>موضوع و خواستهٔ تو<textarea id="brief" rows="3" placeholder="مثلاً یک نوشته دربارهٔ انتخاب قهوه برای اسپرسو"></textarea></label>
<div class="line"><button id="makebrief" type="button">آماده‌سازی درخواست</button></div>
<div id="outgoing" hidden><textarea readonly id="prompt" rows="5"></textarea>
<button data-copy="prompt">کپی درخواست</button> <a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">باز کردن ChatGPT</a> · <a href="https://claude.ai/new" target="_blank" rel="noopener noreferrer">Claude</a></div>
<hr><label>پاسخ چت<textarea id="reply" rows="4" placeholder="خط اول عنوان و ادامهٔ پاسخ متن نوشته"></textarea></label>
<button id="splitreply" type="button">بررسی پاسخ</button>
<div id="reviewtext" hidden><?php action_form('webdraft');?>
<label>نوع محتوا<select name="kind"><option value="post">نوشته</option><option value="page">برگه</option></select></label>
<label>عنوان<input name="title" required></label>
<label>متن ساده<textarea name="body" rows="9" required></textarea></label>
<button>ذخیرهٔ پیش‌نویس جدید</button></form></div></details>
<?php
}
