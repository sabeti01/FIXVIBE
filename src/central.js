import {origin,audience,principal,esc,setup,json,throttle,fail} from './central-store.js'
import {metadata,resource,authorize,token,revoke,register} from './central-oauth.js'
import {mcp} from './central-tools.js'
import {checkGrant} from './central-grant.js'
import {version} from '../package.json'
import {revision} from './v4-catalog.js'
import shell from './connect.html'
import regular from '../fixvibe/regular.woff2'
import bold from '../fixvibe/bold.woff2'

const github='https://github.com/sabeti01/FIXVIBE'
const preview=version.includes('-')
const guide=github+(preview?'/blob/feature/public-v4/docs/V4.fa.md':'/blob/main/docs/README.fa.md')
const download=preview?github+'/raw/refs/heads/feature/public-v4/preview/':github+'/releases/download/v'+version+'/'
const consentInfo='<p>فقط از سایت‌هایی استفاده کنید که مجوز مدیریت آن‌ها را دارید. هیچ اطلاعات درمانی قابل شناسایی، دادهٔ پرداخت یا اطلاعات محرمانه وارد نکنید.</p>'
const pages={
 '/privacy':['حریم خصوصی','<p>با تأیید شما، FIXVIBE برای ثبت اتصال، از شناسهٔ مختص این سرویس در ChatGPT استفاده می‌کند. نشانی ایمیل فقط برای نمایش حساب در همین صفحه استفاده می‌شود. درگاه به گذرواژهٔ شما دسترسی ندارد.</p><p>برای عبور از صفحهٔ ورود، مجوز یک‌بارمصرف وردپرس موقتاً در همین زبانه نگهداری می‌شود و حداکثر ده دقیقه اعتبار دارد. شناسهٔ حساب به شکل درهم‌سازی‌شده، نشانی سایت، کلید محدود وردپرس و مجوزهای اتصال در فضای خصوصی سرویس به‌صورت رمزگذاری‌شده نگهداری می‌شوند. اعتبار کلید وردپرس ۹۰ روز و مجوز دستیار حداکثر ۳۰ روز است. پایان اعتبار به‌تنهایی به معنای حذف فوری رکورد ذخیره‌شده نیست.</p><p>درگاه روی زیرساخت ChatGPT Sites کار می‌کند. درخواست‌های مجاز بین دستیار، درگاه و وردپرس شما منتقل می‌شوند. در نسخهٔ ۴، درگاه اثرانگشت درخواست و زمان ثبت را برای جلوگیری از تکرار، در فضای رمزگذاری‌شده نگه می‌دارد. متن مقاله و تغییر پیشنهادی در پایگاه دادهٔ درگاه ذخیره نمی‌شود. سرویس میزبان، ChatGPT و وردپرس سیاست‌های خود را برای نگهداری داده و گزارش‌ها دارند.</p><p>برای حذف داده‌های اتصال درگاه، در صفحهٔ اصلی وارد شوید، دسترسی دستیارها را لغو کنید و سایت را قطع کنید. لغو کلید را در وردپرس نیز بررسی کنید. تغییرات پیشین و سابقهٔ گفتگو به‌صورت جداگانه مدیریت می‌شوند.</p>'+consentInfo],
 '/terms':['شرایط استفاده','<p>FIXVIBE Connect سرویس مستقل FIXAM برای مدیریت وردپرس است. استفاده از درگاه مرکزی هزینهٔ اشتراک FIXVIBE ندارد. شرایط حساب، در دسترس بودن امکانات ChatGPT، منابع و سهمیه‌های میزبان مستقل‌اند. این سرویس تضمین دسترسی دائمی یا بدون محدودیت ندارد.</p>'+consentInfo+'<p>ابزارهای اتصال مرکزی بر اساس انتخاب مدیر هر سایت و دامنه‌های مجاز در دسترس‌اند. برای اجرای مستقیم عملیات کم‌خطر در نسخهٔ ۴، مدیر باید قبلاً همان ابزار را در وردپرس مجاز کرده باشد و شما نیز هنگام اتصال آن را انتخاب کنید. عملیات حساس به تأیید جداگانهٔ مدیر در پیشخوان نیاز دارند. پیش از پذیرش، متن و دامنه را کنترل کنید و نسخهٔ پشتیبان مستقل داشته باشید. از ارسال خودکار گسترده و استفادهٔ خارج از مجوز خودداری کنید.</p>'],
 '/support':['راهنمای اتصال','<ol><li>افزونه را روی وردپرس HTTPS نصب و فعال کنید.</li><li>از بخش FIXVIBE روی «اتصال به ChatGPT» بزنید و دامنه، سطح دسترسی و حساب مقصد را تأیید کنید.</li><li>در حساب‌های دارای قابلیت افزودن MCP، در بخش Plugins گزینهٔ Add custom MCP server را انتخاب کنید. نشانی زیر را با روش OAuth اضافه کنید و مراحل نصب و مجوز را کامل کنید.</li></ol><code>'+audience+'</code><p>در حساب‌هایی که این گزینه را ندارند، انتشار عمومی افزونهٔ ChatGPT لازم است. فعال‌سازی روی وردپرس به‌تنهایی کافی نیست.</p><p>در نسخهٔ ۴ تنها با نشانی بالا و تأیید صریح ابزارها دسترسی می‌گیرید. اگر مجوز دستیار منقضی شد، از ChatGPT دوباره وصل شوید. فقط برای تمدید کلید سایت یا تغییر سطح دسترسی، از وردپرس دوباره شروع کنید. کلید یا اطلاعات حساس را در گزارش خطا منتشر نکنید.</p><p><a href="'+guide+'">راهنمای فارسی</a> · <a href="'+github+'/issues">گزارش خطا</a> · <a href="'+github+'/security/advisories/new">گزارش خصوصی امنیتی</a> · <a href="'+github+'/blob/main/fixvibe/font-license.txt">مجوز فونت وزیرمتن</a></p>']
}
function dashboard(owner,env){
 const listing=/^https:\/\/chatgpt\.com\/(?:plugins|apps)\/[a-zA-Z0-9._/-]+$/.test(env.FXV_LISTING_URL||'')?env.FXV_LISTING_URL:''
 if(!owner)return '<p>با حساب خودتان سایت‌های وردپرسی را به FIXVIBE متصل کنید. برای استفاده از درگاه مرکزی به سرور جدا یا اشتراک FIXVIBE نیاز ندارید.</p><p id="signin-note" role="status">اتصال وردپرس را از دکمهٔ «اتصال به ChatGPT» در پیشخوان آغاز کنید.</p><a class="action" target="_top" href="/signin-with-chatgpt?return_to=%2F" id="login">ورود با ChatGPT</a><p class="fine">ادامه با پذیرش <a href="/terms">شرایط استفاده</a> و <a href="/privacy">حریم خصوصی</a> است. استفاده در گفتگو به مجوز نصب اتصال در حساب شما بستگی دارد.</p>'
 return '<section id="pairing" hidden><h2>تأیید دامنه</h2><code id="domain"></code><strong id="profile"></strong><p>کلید اتصال ۹۰ روز اعتبار دارد. دسترسی با سطح انتخاب‌شده در وردپرس صادر می‌شود. اتصال قبلی همین نصب در این حساب جایگزین و مجوزهای قبلی لغو می‌شوند. در نسخهٔ ۴ می‌توانید هنگام اتصال به ChatGPT ابزارها را محدودتر کنید. تغییر نقش و بازگردانی نیازمند تأیید مستقل مدیرند. برای اجرای مستقیم عملیات کم‌خطر، مجوز جداگانه در پیشخوان و فرم اتصال لازم است.</p>'+consentInfo+
 '<button id="accept">تأیید اتصال سایت</button> <a class="minor" href="/">لغو</a></section><p id="status" role="status">در حال بررسی اتصال…</p><div id="sites"></div><button hidden class="minor" id="revoke">لغو مجوز دستیارها</button><section id="next" hidden><h2>استفاده در ChatGPT</h2>'+
 (listing?'<a class="action" href="'+esc(listing)+'">نصب در ChatGPT</a>':'<p>سایت به درگاه متصل است. برای استفاده در گفتگو، در حساب دارای امکان افزودن MCP، بخش Plugins و سپس Add custom MCP server را باز کنید. این نشانی را با OAuth اضافه کنید و به همین حساب مجوز دهید. اگر قبلاً متصل بوده‌اید، پس از افزودن سایت جدید مجوز را تمدید کنید.</p><code id="endpoint">'+audience+'</code><button class="minor" id="copy">کپی آدرس MCP</button> <a href="https://chatgpt.com/plugins" target="_blank" rel="noopener">باز کردن Plugins</a><p class="fine">اگر حساب شما گزینهٔ Add ZIP file دارد، می‌توانید <a href="'+download+'FIXVIBE-ChatGPT-'+version+'.zip">بستهٔ مخصوص ChatGPT</a> را هم از بخش Plugins وارد کنید. مجوز اتصال جداگانه است. نصب از فهرست عمومی به تأیید OpenAI نیاز دارد.</p>')+
 '<p>برای بررسی دسترسی از دستیار بخواهید نام و نشانی سایت متصل را با <bdi>site_info</bdi> گزارش کند.</p></section>'
}
async function handle(req,env){
 const url=new URL(req.url),p=url.pathname,get=req.method==='GET',post=req.method==='POST'
 if(url.origin!==origin)fail(400,'invalid_origin')
 if(get&&p==='/health')return json({service:'FIXVIBE Connect',version,ready:Boolean(env.BUCKET&&env.FXV_SECRET),mcp:audience,profiles:['legacy','public_v4'],revision})
 if(post&&p==='/api/grant/check')return checkGrant(req,env)
 if(get&&['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/api/mcp'].includes(p))return json(resource)
 if(get&&p==='/.well-known/oauth-authorization-server')return json(metadata)
 if(get&&p==='/.well-known/openai-apps-challenge'&&env.FXV_DOMAIN_CHALLENGE)return new Response(env.FXV_DOMAIN_CHALLENGE,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
 if(get&&p==='/plugin.zip')return Response.redirect(download+'FIXVIBE-'+version+'.zip',302)
 if(get&&p==='/favicon.ico')return new Response(null,{status:204})
 if(get&&p==='/robots.txt')return new Response('User-agent: *\nDisallow: /oauth/\nDisallow: /setup\n')
 const owner=await principal(req)
 function render(title,content,status=200){
   const nonce=crypto.randomUUID().replaceAll('-','')
   const account=owner&&status===200?'<div id="account"><bdi>'+esc(req.headers.get('oai-authenticated-user-email')||owner.slice(0,12))+'</bdi> · <a href="/signout-with-chatgpt?return_to=%2F" target="_top">خروج</a></div>':''
   const html=shell.replace(/__(TITLE|CONTENT|ACCOUNT|REGULAR|BOLD|NONCE|VERSION)__/g,(_,k)=>({TITLE:title,CONTENT:content,ACCOUNT:account,REGULAR:regular,BOLD:bold,NONCE:nonce,VERSION:version})[k])
   // Consent form POST needs Origin. Keep OAuth query parameters out of Referer.
   const policy=p==='/oauth/authorize'?'strict-origin':'no-referrer'
   return new Response(html,{status,headers:{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'private, no-store','Referrer-Policy':policy,'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; font-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://chatgpt.com"}})
 }
 if(get&&Object.hasOwn(pages,p))return render(...pages[p])
 if(get&&p==='/')return render(owner?'سایت‌های وردپرس من':'اتصال وردپرس به ChatGPT',dashboard(owner,env))
 if(p==='/mcp'||p==='/api/mcp')return mcp(req,env,owner,p==='/api/mcp')
 if(post&&p==='/setup')return setup(req,env,owner)
 try{
   if(p.startsWith('/oauth/'))throttle('oauth/'+(owner||req.headers.get('CF-Connecting-IP')||'shared'),120)
   if((get||post)&&p==='/oauth/authorize')return await authorize(req,env,owner,render)
 }catch(e){
   if(p!=='/oauth/authorize'||!req.headers.get('Accept')?.includes('text/html'))throw e
   const messages={
     login_required:'نشست شما پایان یافته است. وارد حساب شوید و دوباره از بخش افزونه‌های ChatGPT اتصال را شروع کنید.',
     invalid_origin:'مبدأ فرم تأیید نشد. صفحهٔ اتصال را در مرورگر اصلی دوباره باز کنید.',
     consent_expired:'مهلت پنج‌دقیقه‌ای تأیید تمام شده یا حساب تغییر کرده است. با حساب متصل به وردپرس دوباره شروع کنید.',
     select_site:'هیچ سایتی انتخاب نشده است. هنگام تأیید حداقل یک دامنه را انتخاب کنید.',
     select_tool:'برای هر سایت نسخهٔ ۴، حداقل یک ابزار مجاز را انتخاب کنید.',
     missing_dependency:'برای ثبت تغییر، پیگیری درخواست و برای سئوی گروهی، خواندن سئو را هم انتخاب کنید.',
     state_changed:'اتصال هم‌زمان در صفحهٔ دیگری تغییر کرد. دوباره شروع کنید.',
     rate_limited:'تعداد درخواست‌ها زیاد است. یک دقیقه دیگر تلاش کنید.'
   }
   const reason=Object.hasOwn(messages,e?.data?.code)?e.data.code:'invalid_request'
   const ref=crypto.randomUUID().slice(0,12)
   console.warn('FIXVIBE consent',reason,ref)
   const action=reason==='login_required'?'<a class="action" href="/signin-with-chatgpt?return_to=%2F" target="_top">ورود با ChatGPT</a>':'<a class="action" href="https://chatgpt.com/plugins" target="_top" rel="noreferrer">شروع مجدد در ChatGPT</a>'
   return render('اتصال کامل نشد','<p>'+(messages[reason]||'درخواست تأیید معتبر نیست یا سرویس موقتاً در دسترس نیست. از ChatGPT دوباره شروع کنید.')+'</p>'+action+'<p class="fine">شناسهٔ پیگیری <bdi>'+ref+'</bdi></p>',e?.data?.status||503)
 }
 if(post&&p==='/oauth/register')return register(req,env)
 if(post&&p==='/oauth/token')return token(req,env)
 if(post&&p==='/oauth/revoke')return revoke(req,env)
 return json({error:'not_found'},404)
}
export default {async fetch(req,env){
 try{return await handle(req,env)}
 catch(e){
   const status=e?.data?.status
   const ref=crypto.randomUUID().slice(0,12),error=e?.data?.code||'temporarily_unavailable'
   console.warn('FIXVIBE request',error,ref)
   return json({error,reference:ref},Number.isInteger(status)&&status>=400&&status<=599?status:503)
 }
}}
