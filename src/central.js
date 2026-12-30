import {origin,audience,principal,esc,setup,json,throttle,fail,reviewRollout} from './central-store.js'
import {metadata,resource,authorize,token,revoke,register} from './central-oauth.js'
import {mcp} from './central-tools.js'
import {checkGrant} from './central-grant.js'
import {checkSite} from './v4-public.js'
import {handoff} from './v4-handoff.js'
import pluginZip from 'fxv:zip'
import {un} from './core.js'
import {version} from '../package.json'
import {revision,rc5,rc6,rc7} from './v4-catalog.js'
import shell from './connect.html'
import regular from '../fixvibe/regular.woff2'
import bold from '../fixvibe/bold.woff2'

const github='https://github.com/sabeti01/FIXVIBE'
// Release candidates may ship on the gateway before a GitHub release exists.
// Pin this candidate's documentation to the published source used for the ZIP.
const archiveVersion=version
const sourceCommit=version==='8.0.0-rc.1'?'9d5272ae88ba900818a2cb2e91e565dee823115c':null
const docs=github+'/blob/'+(sourceCommit||'v'+version)+'/docs/'
const guide=docs+'v5-sessions.md'
const sourcePage=github+(sourceCommit?'/tree/'+sourceCommit:'/releases/tag/v'+version)
const consentInfo='<p>فقط از سایت‌هایی استفاده کنید که مجوز مدیریت آن‌ها را دارید. هیچ اطلاعات درمانی قابل شناسایی، دادهٔ پرداخت یا اطلاعات محرمانه وارد نکنید.</p>'
const pages={
 '/privacy':['حریم خصوصی','<p>با تأیید شما، FIXVIBE برای ثبت اتصال، از شناسهٔ مختص این سرویس در ChatGPT استفاده می‌کند. نشانی ایمیل فقط برای نمایش حساب در همین صفحه استفاده می‌شود. درگاه به گذرواژهٔ شما دسترسی ندارد.</p><p>برای عبور از صفحهٔ ورود، مجوز یک‌بارمصرف وردپرس موقتاً در همین زبانه نگهداری می‌شود و حداکثر ده دقیقه اعتبار دارد. شناسهٔ حساب به شکل درهم‌سازی‌شده، نشانی سایت، کلید محدود وردپرس و مجوزهای اتصال در فضای خصوصی سرویس به‌صورت رمزگذاری‌شده نگهداری می‌شوند. اعتبار کلید وردپرس ۹۰ روز و مجوز دستیار حداکثر ۳۰ روز است. پایان اعتبار به‌تنهایی به معنای حذف فوری رکورد ذخیره‌شده نیست.</p><p>درگاه روی زیرساخت ChatGPT Sites کار می‌کند. درخواست‌های مجاز بین دستیار، درگاه و وردپرس شما منتقل می‌شوند. در نسخهٔ ۴، درگاه اثرانگشت درخواست و زمان ثبت را برای جلوگیری از تکرار، در فضای رمزگذاری‌شده نگه می‌دارد. متن مقاله و تغییر پیشنهادی در پایگاه دادهٔ درگاه ذخیره نمی‌شود. سرویس میزبان، ChatGPT و وردپرس سیاست‌های خود را برای نگهداری داده و گزارش‌ها دارند.</p><p>برای حذف داده‌های اتصال درگاه، در صفحهٔ اصلی وارد شوید، دسترسی دستیارها را لغو کنید و سایت را قطع کنید. لغو کلید را در وردپرس نیز بررسی کنید. تغییرات پیشین و سابقهٔ گفتگو به‌صورت جداگانه مدیریت می‌شوند.</p>'+consentInfo],
 '/terms':['شرایط استفاده','<p>FIXVIBE Connect سرویس مستقل FIXAM برای مدیریت وردپرس است. استفاده از درگاه مرکزی هزینهٔ اشتراک FIXVIBE ندارد. شرایط حساب، در دسترس بودن امکانات ChatGPT، منابع و سهمیه‌های میزبان مستقل‌اند. این سرویس تضمین دسترسی دائمی یا بدون محدودیت ندارد.</p>'+consentInfo+'<p>ابزارهای اتصال مرکزی بر اساس انتخاب مدیر هر سایت و دامنه‌های مجاز در دسترس‌اند. برای اجرای مستقیم عملیات کم‌خطر در نسخهٔ ۴، مدیر باید قبلاً همان ابزار را در وردپرس مجاز کرده باشد و شما نیز هنگام اتصال آن را انتخاب کنید. عملیات حساس به تأیید جداگانهٔ مدیر در پیشخوان نیاز دارند. پیش از پذیرش، متن و دامنه را کنترل کنید و نسخهٔ پشتیبان مستقل داشته باشید. از ارسال خودکار گسترده و استفادهٔ خارج از مجوز خودداری کنید.</p>'],
 '/support':['راهنمای اتصال','<ol><li>افزونه را روی وردپرس HTTPS نصب و فعال کنید.</li><li>از بخش FIXVIBE روی «اتصال به ChatGPT» بزنید و دامنه، سطح دسترسی و حساب مقصد را تأیید کنید.</li><li>در حساب‌های دارای قابلیت افزودن MCP، در بخش Plugins گزینهٔ Add custom MCP server را انتخاب کنید. نشانی زیر را با روش OAuth اضافه کنید و مراحل نصب و مجوز را کامل کنید.</li></ol><code>'+audience+'</code><p>در حساب‌هایی که این گزینه را ندارند، انتشار عمومی افزونهٔ ChatGPT لازم است. فعال‌سازی روی وردپرس به‌تنهایی کافی نیست.</p><p>در نسخهٔ ۴ تنها با نشانی بالا و تأیید صریح ابزارها دسترسی می‌گیرید. اگر مجوز دستیار منقضی شد، از ChatGPT دوباره وصل شوید. فقط برای تمدید کلید سایت یا تغییر سطح دسترسی، از وردپرس دوباره شروع کنید. کلید یا اطلاعات حساس را در گزارش خطا منتشر نکنید.</p><p><a href="'+guide+'">راهنمای فارسی</a> · <a href="'+github+'/issues">گزارش خطا</a> · <a href="'+github+'/security/advisories/new">گزارش خصوصی امنیتی</a> · <a href="'+github+'/blob/main/fixvibe/font-license.txt">مجوز فونت وزیرمتن</a></p>']
}
const englishPages={
 '/privacy':`<p>With your permission, FIXVIBE uses a service-specific ChatGPT account identifier. The email address is used to identify your account on this screen. FIXVIBE never receives your password.</p>
 <p>To complete sign-in, a single-use pairing request stays temporarily in this tab for up to ten minutes. The gateway encrypts a hashed account identifier, site addresses, scoped WordPress keys and assistant grants in private storage. A WordPress key lasts 90 days. An assistant grant lasts up to 30 days. Expiration does not immediately delete stored records.</p>
 <p>The gateway operates on ChatGPT Sites and relays authorized requests between your assistant and WordPress. Version 4 stores encrypted request fingerprints and timestamps to prevent repeats. It does not store article bodies or proposed edits in its database. Hosting providers, ChatGPT and WordPress have separate retention policies.</p>
 <p>This tab remembers your language and assistant choice. If you opt in to organizing sites, this browser saves favorite flags and group numbers under opaque identifiers. Use Forget local preferences to clear them.</p>
 <p>To remove gateway connections, sign in, revoke assistant grants and disconnect your sites. Check revocation in WordPress. Previously applied changes and chat history are managed separately.</p>`,
 '/terms':`<p>FIXVIBE Connect is an independent WordPress service from FIXAM. The shared gateway does not require a FIXVIBE subscription. Account terms, feature availability, provider resources and quotas apply independently. Uninterrupted or unlimited access is not guaranteed.</p>
 <p>Tools are limited to authorized sites and administrator-selected permissions. In version 4, direct execution of eligible low-risk operations requires explicit selection both in WordPress and in the assistant consent form. Sensitive actions require separate administrator approval. Check the target and proposed change before approving. Keep independent backups. Do not send unauthorized requests or automated bulk traffic.</p>`,
 '/support':`<ol><li>Install and activate FIXVIBE on an HTTPS WordPress site.</li><li>Choose your assistant in the WordPress FIXVIBE panel. Verify the destination account, site address and permissions.</li><li>Follow this gateway’s assistant setup instructions. On eligible ChatGPT accounts, use Plugins and Add custom MCP server with OAuth. If setup is unavailable, check your account and workspace policy. Local client sign-in requires a compatible gateway deployment.</li></ol>
 <code>${audience}</code>
 <p>Authorize only the sites and tools you need. Renew assistant access in the client. Return to WordPress to replace an expired key or change the allowed site profile. Never include secrets or confidential information in reports.</p>
 <p><a href="${github}">Project documentation</a> · <a href="${github}/issues">Report a problem</a> · <a href="${github}/security/advisories/new">Private security report</a> · <a href="${github}/blob/main/fixvibe/font-license.txt">Font license</a></p>`
}
// Pairing always begins in WordPress. Never accept site credentials on Connect.
function addSite(){
 const preview=version.includes('-')
 return `<section id="start-site" hidden>
 <h2 data-en="Add a WordPress site">افزودن سایت وردپرسی</h2>
 ${preview?'<p class="preview-note" data-en="Test release. Install on a staging copy first.">نسخهٔ آزمایشی است. ابتدا روی کپی آزمایشی سایت نصب کنید.</p>':''}
 <div class="install-links">
 <a class="action" href="/plugin.zip?v=${version}" download="FIXVIBE-${version}.zip" data-en="Download the WordPress plugin">دانلود افزونهٔ وردپرس</a>
 <a href="${sourcePage}" rel="noopener noreferrer" target="_blank" data-en="${sourceCommit?'GitHub source':'GitHub packages'} · ${archiveVersion}">${sourceCommit?'کد منبع در گیت‌هاب':'بسته‌های گیت‌هاب'} · <bdi>${archiveVersion}</bdi></a>
 </div>
 <p data-en="Upload and activate the ZIP in WordPress. In FIXVIBE, choose ChatGPT or Codex, then confirm the site and permissions.">فایل ZIP را در بخش افزونه‌های وردپرس نصب و فعال کنید. در پنل FIXVIBE گزینهٔ ChatGPT یا Codex را بزنید و سایت و مجوزها را تأیید کنید.</p>
 <details id="open-site"><summary data-en="Already installed? Open your WordPress panel">نصب کرده‌اید؟ ورود به پنل وردپرس</summary>
 <label for="wp-address" data-en="HTTPS address of your WordPress installation">نشانی HTTPS محل نصب وردپرس</label>
 <input type="url" id="wp-address" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="512" dir="ltr" placeholder="https://example.com" aria-describedby="wp-hint">
 <small id="wp-hint" role="status" data-en="This address stays in your browser. Include the installation subfolder if applicable.">نشانی فقط در مرورگر شما پردازش می‌شود. در صورت نیاز زیرپوشهٔ نصب را هم وارد کنید.</small>
 <a id="wp-open" class="minor" target="_blank" rel="noopener noreferrer" hidden></a>
 </details>
 <details><summary data-en="More tools and PHP projects">ابزارهای مدیریتی و پروژه‌های PHP</summary>
 <p data-en="In WordPress, choose full management with review. Check the tools before confirming. Authorize the same site and tools in your assistant. PHP projects require selected files and owner review before publication.">در وردپرس «مدیریت کامل با تأیید شما» را انتخاب و فهرست ابزارها را بررسی کنید. در دستیار هم به همان سایت و ابزارها مجوز دهید. فایل‌های پروژهٔ PHP را مدیر مشخص می‌کند و پیش از انتشار تغییرات را می‌بیند و تأیید می‌کند.</p>
 <a href="${docs}v8.fa.md" rel="noopener noreferrer" target="_blank" data-en="Setup guide · ${archiveVersion}">راهنمای اتصال · ${archiveVersion}</a> · <a href="${docs}v4-coverage.md" rel="noopener noreferrer" target="_blank" data-en="Supported tools · ${archiveVersion}">فهرست قابلیت‌ها · ${archiveVersion}</a>
 </details></section>`
}
function dashboard(owner,env){
 const listing=/^https:\/\/chatgpt\.com\/(?:plugins|apps)\/[a-zA-Z0-9._/-]+$/.test(env.FXV_LISTING_URL||'')?env.FXV_LISTING_URL:''
 if(!owner)return `
 <p data-en="Connect WordPress with your own account. No separate gateway is required.">با حساب خودتان سایت‌های وردپرسی را به FIXVIBE متصل کنید. نیازی به سرور جدا نیست.</p>
 <p id="signin-note" role="status" data-en="Start in the FIXVIBE panel in WordPress.">اتصال وردپرس را از بخش FIXVIBE پیشخوان آغاز کنید.</p>
 <a class="action" target="_top" href="/signin-with-chatgpt?return_to=%2F" id="login" data-en="Sign in with ChatGPT">ورود با ChatGPT</a>
 <p class="fine"><span data-en="By continuing, you accept the following policies. Your client must support this integration.">ادامه به معنای پذیرش شرایط زیر است. دستیار شما باید از این اتصال پشتیبانی کند.</span>
 <a href="/terms" data-en="Terms">شرایط استفاده</a> · <a href="/privacy" data-en="Privacy">حریم خصوصی</a></p>${addSite()}`
 const web=listing?`<a class="action" href="${esc(listing)}" data-en="Open FIXVIBE in ChatGPT">باز کردن FIXVIBE در ChatGPT</a>`:`
 <p data-en="If your account supports Add custom MCP server, open Plugins, choose that option, paste this address and select OAuth. Otherwise ask your workspace administrator about availability.">در بخش Plugins گزینهٔ Add custom MCP server را انتخاب کنید. نشانی زیر را با OAuth اضافه کنید. اگر این گزینه را ندارید، دسترسی حساب را با مدیر فضای کاری بررسی کنید.</p>
 <code id="endpoint">${audience}</code>
 <button class="minor" id="copy" data-en="Copy address">کپی آدرس</button> <a id="open-plugins" class="action" href="https://chatgpt.com/plugins" target="_blank" rel="noopener noreferrer" data-en="Copy address and open Plugins">کپی آدرس و باز کردن Plugins</a>`
 // Advertise a client only after the publisher has verified the matching assets.
 const downloads=env.FXV_CLIENT_RELEASE===version?'https://github.com/sabeti01/FIXVIBE/releases/download/v'+version+'/':''
 const chromeStore=/^[a-p]{32}$/.test(env.FXV_CHROME_STORE_ID||'')?'<a class="action" rel="noopener noreferrer" href="https://chromewebstore.google.com/detail/'+env.FXV_CHROME_STORE_ID+'" data-en="Install Chrome helper">نصب افزونهٔ کروم</a>':''
 const launchers=downloads?'<a class="action" rel="noreferrer" href="'+downloads+'FIXVIBE-Codex-windows-x64-'+version+'.zip" data-en="Download Codex launcher for Windows x64">دانلود لانچر کدکس برای ویندوز ۶۴ بیتی</a>':''
 const chromeHelper=chromeStore||(downloads?'<a class="minor" rel="noreferrer" href="'+downloads+'FIXVIBE-Chrome-Launcher-'+version+'.zip" data-en="Download Chrome helper ZIP for manual installation">دانلود افزونهٔ کروم برای نصب دستی (ZIP)</a>':'')
 const cli=env.FXV_CODEX_LOOPBACK==='1'?`
 ${launchers}
 <p data-en="In a supported Codex CLI, run this once and approve access in your browser.">این دستور را یک بار در نسخهٔ سازگار Codex CLI اجرا و دسترسی را در مرورگر تأیید کنید.</p>
 <code id="command">codex mcp add fixvibe --url ${audience} --oauth-client-registration dcr</code>
 <button class="minor" id="copy-cli" data-en="Copy command">کپی دستور</button>
 <details><summary data-en="Browser did not open?">مرورگر باز نشد؟</summary>
 <code>codex mcp login fixvibe --oauth-client-registration dcr</code></details>`:
 '<p data-en="Codex sign-in is disabled on this gateway. Keep your WordPress connection.">ورود Codex روی این درگاه فعال نیست. اتصال وردپرس را نگه دارید.</p>'
 return `<section id="pairing" hidden>
 <h2 data-en="Confirm your website">تأیید دامنه</h2><code id="domain"></code><strong id="profile"></strong>
 <p data-en="Authorize this account for up to 90 days. You can narrow access in the assistant. Direct actions require separate permission in WordPress and in the assistant.">دسترسی این حساب حداکثر ۹۰ روز اعتبار دارد. در دستیار می‌توانید مجوزها را محدودتر کنید. اجرای مستقیم به اجازهٔ جداگانه در وردپرس و دستیار نیاز دارد.</p>
 <p data-en="Only connect sites you can administer. Keep confidential, health and payment data out of this service.">فقط سایتی را وصل کنید که مجوز مدیریت آن را دارید. اطلاعات محرمانه، درمانی یا پرداخت را ارسال نکنید.</p>
 <button id="accept" data-en="Confirm website">تأیید اتصال سایت</button> <a class="minor" href="/" tabindex="0" data-en="Cancel">لغو</a></section>
 <p id="status" role="status" data-en="Checking your account…">در حال بررسی حساب…</p>
 <section id="replacement" hidden><p id="replace-description"></p>
 <button id="keep" class="minor" data-en="Keep existing key">حفظ کلید فعلی</button>
 <button id="replace" class="minor" data-en="Replace key and revoke previous grants">جایگزینی کلید و لغو مجوزهای قبلی</button></section>
 <div id="organizer" hidden>
 <div id="filters" hidden>
 <input id="find-site" type="search" dir="auto" autocomplete="off">
 <select id="group-filter"></select></div>
 <details><summary data-en="Organize sites on this device">مرتب‌سازی سایت‌ها در این دستگاه</summary>
 <p data-en="Save favorites and numbered groups in this browser only. Searches and domain names are never saved here. Clearing preferences does not change connections.">علاقه‌مندی‌ها و گروه‌های شماره‌دار فقط در همین مرورگر ذخیره می‌شوند. نام دامنه و جستجوها در تنظیمات محلی ذخیره نمی‌شوند. پاک کردن تنظیمات به اتصالات آسیبی نمی‌زند.</p>
 <button class="minor" id="remember" data-en="Enable local preferences">فعال‌سازی تنظیمات محلی</button>
 <button class="minor" id="forget" data-en="Forget local preferences">حذف تنظیمات محلی</button>
 <small role="status" id="local-notice"></small></details>
 <p id="no-sites" role="status" hidden data-en="No matching sites.">سایتی یافت نشد.</p></div>
 <div id="sites"></div>
 <section id="next" hidden><h2 data-en="Authorize your assistant">مجوز دستیار</h2>
 <p data-en="For a new site, authorize it in your assistant using this account. If already authorized, verify it in a chat.">برای سایت جدید، در دستیار با همین حساب مجوز دهید. اگر قبلاً مجوز داده‌اید، اتصال را در گفتگو بررسی کنید.</p>
 <div class="clients"><button id="web" aria-controls="chatgpt">ChatGPT Web</button><button id="cli" aria-controls="codex">Codex</button></div>
 <div id="chatgpt">${chromeHelper}${web}</div><div id="codex" hidden>${cli}</div>
 <p><a href="${guide}" rel="noreferrer" data-en="FIXVIBE 5 session guide">راهنمای نشست نسخهٔ ۵</a> · <span data-en="An administrator can approve selected reversible tools for 15 minutes and up to 20 additional changes. All chats sharing that authorization are covered.">تأیید مدیر برای حداکثر ۱۵ دقیقه و ۲۰ تغییر قابل بازگردانی بعدی با ابزارهای انتخابی، برای همهٔ گفتگوهای همان مجوز معتبر است.</span></p>
 <p class="fine" data-en="In a new chat, ask FIXVIBE to check the live connection with connection_status and confirm the exact website and permissions.">در گفتگوی جدید از FIXVIBE بخواهید با connection_status اتصال زنده، نشانی دقیق و مجوزها را بررسی کند.</p></section>
 <button hidden class="minor" id="revoke" data-en="Revoke all assistant grants">لغو مجوز دستیارها</button>${addSite()}`
}
// HEAD checks must never run a sign-in, pairing, token or consent flow.
const publicPages=['/','/support','/privacy','/terms']
const headPaths=new Set([...publicPages,'/health','/plugin.zip','/robots.txt','/sitemap.xml','/favicon.ico',
 '/.well-known/oauth-authorization-server','/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/api/mcp'])
const sitemap='<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
 publicPages.map(path=>'  <url><loc>'+origin+path+'</loc></url>').join('\n')+'\n</urlset>\n'
async function handle(req,env){
 const url=new URL(req.url),p=url.pathname,head=req.method==='HEAD',post=req.method==='POST'
 const get=req.method==='GET'||(head&&headPaths.has(p))
 if(url.origin!==origin)fail(400,'invalid_origin')
 if(head&&!get){
   if(p==='/api/mcp'||p==='/mcp')return json({error:'method_not_allowed'},405,{Allow:'POST'})
   return json({error:'not_found'},404)
 }
 if(get&&p==='/health'){
   // Legacy RC5 clients compare their pinned contract before creating a
   // ticket. This negotiates the advertised catalog only, never a grant.
   const legacy=req.headers.get('user-agent')==='FIXVIBE/4'&&!req.headers.has('X-Fixvibe-Contract')
   return json({service:'FIXVIBE Connect',version,ready:Boolean(env.BUCKET&&env.FXV_SECRET),mcp:audience,profiles:['legacy','public_v4'],
     revision:legacy?rc5:[rc6,rc7].includes(req.headers.get('X-Fixvibe-Contract'))?req.headers.get('X-Fixvibe-Contract'):revision,current_revision:revision,form_handoff:true,codex_loopback:env.FXV_CODEX_LOOPBACK==='1',review_rollout:reviewRollout(env)},
     200,{'Vary':'User-Agent, X-Fixvibe-Contract'})
 }
 if(post&&p==='/handoff')return handoff(req)
 if(post&&p==='/api/grant/check')return checkGrant(req,env)
 if(get&&['/.well-known/oauth-protected-resource','/.well-known/oauth-protected-resource/api/mcp'].includes(p))return json(resource)
 if(get&&p==='/.well-known/oauth-authorization-server')return json(metadata)
 if(get&&p==='/.well-known/openai-apps-challenge'&&env.FXV_DOMAIN_CHALLENGE)return new Response(env.FXV_DOMAIN_CHALLENGE,{headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}})
 // Ship exactly the WordPress package matching this Worker, including pilots
 // whose beta hasn't been published to GitHub. Never serve a moving branch.
 if(get&&p==='/plugin.zip')return new Response(head?null:un(pluginZip),{headers:{
   'Content-Type':'application/zip','Content-Disposition':'attachment; filename="FIXVIBE-'+version+'.zip"',
   'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'
 }})
 if(get&&p==='/favicon.ico')return new Response(null,{status:204})
 if(get&&p==='/robots.txt')return new Response('User-agent: *\nDisallow: /oauth/\nDisallow: /setup\nDisallow: /handoff\nDisallow: /api/\nDisallow: /mcp\nSitemap: '+origin+'/sitemap.xml\n')
 if(get&&p==='/sitemap.xml')return new Response(sitemap,{headers:{
   'Content-Type':'application/xml;charset=UTF-8','Cache-Control':'public, max-age=300','X-Content-Type-Options':'nosniff'
 }})
 const owner=head?null:await principal(req)
 function render(title,content,status=200,localRedirect){
   const nonce=crypto.randomUUID().replaceAll('-','')
   const account=owner&&status===200?'<div id="account"><bdi>'+esc(req.headers.get('oai-authenticated-user-email')||owner.slice(0,12))+'</bdi> · <a href="/signout-with-chatgpt?return_to=%2F" target="_top">خروج</a></div>':''
   const html=head?null:shell.replace(/__(TITLE|CONTENT|ACCOUNT|REGULAR|BOLD|NONCE|VERSION)__/g,(_,k)=>({TITLE:title,CONTENT:content,ACCOUNT:account,REGULAR:regular,BOLD:bold,NONCE:nonce,VERSION:version})[k])
   // Consent form POST needs Origin. Keep OAuth query parameters out of Referer.
   const policy=p==='/oauth/authorize'?'strict-origin':'no-referrer'
   // OAuth validates and binds the exact callback to the client before consent.
   // Only the corresponding consent response may redirect to that listener.
   const local=p==='/oauth/authorize'&&env.FXV_CODEX_LOOPBACK==='1'&&
     /^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}\/callback$/.test(localRedirect)?' '+localRedirect:''
   return new Response(html,{status,headers:{'Content-Type':'text/html;charset=UTF-8','Cache-Control':'private, no-store','Referrer-Policy':policy,'X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; font-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://chatgpt.com"+local}})
 }
 if(get&&Object.hasOwn(pages,p)){
   const [title,content]=pages[p]
   const display=p==='/privacy'?'<p>زبان و دستیار انتخابی شما در این زبانه حفظ می‌شوند. در صورت فعال‌سازی مرتب‌سازی سایت‌ها، مرورگر علاقه‌مندی‌ها و شمارهٔ گروه‌ها را با شناسه‌های غیرمستقیم نگه می‌دارد. با «حذف تنظیمات محلی» آن‌ها را پاک کنید.</p>':''
   const confidential=p==='/support'?'':'<p>Use this service only for sites you are authorized to manage. Do not submit identifiable health information, payment details or confidential data.</p>'
   return render(title,'<div class="page-fa" lang="fa">'+content+display+'</div><div class="page-en" lang="en">'+englishPages[p]+confidential+'</div>')
 }
 if(get&&p==='/')return render(owner?'سایت‌های وردپرس من':'اتصال وردپرس به ChatGPT',dashboard(owner,env))
 if(p==='/mcp'||p==='/api/mcp')return mcp(req,env,owner,p==='/api/mcp')
 if(post&&p==='/setup')return setup(req,env,owner,checkSite)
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
   const english={
     login_required:'Your session ended. Sign in, then restart authorization from your assistant.',
     invalid_origin:'The form origin could not be verified. Open the request in your main browser.',
     consent_expired:'The five-minute consent request expired or the account changed. Start again with the account linked to WordPress.',
     select_site:'Select at least one website before authorizing.',
     select_tool:'Choose at least one permitted tool for each selected v4 site.',
     missing_dependency:'Select request tracking for changes and SEO reading for batch SEO.',
     state_changed:'The connection changed in another window. Start again.',
     rate_limited:'Too many requests. Please retry in one minute.',
     invalid_request:'The request is invalid or temporarily unavailable. Start a new connection from your assistant.'
   }
   const reason=Object.hasOwn(messages,e?.data?.code)?e.data.code:'invalid_request'
   const ref=crypto.randomUUID().slice(0,12)
   console.warn('FIXVIBE consent',reason,ref)
   const action=reason==='login_required'?'<a class="action" href="/signin-with-chatgpt?return_to=%2F" target="_top" data-en="Sign in with ChatGPT">ورود با ChatGPT</a>':'<a class="action" href="/" target="_top" rel="noreferrer" data-en="Review sites and restart in your assistant">بررسی سایت‌ها و شروع مجدد از دستیار</a>'
   return render('اتصال کامل نشد','<p data-en="'+esc(english[reason])+'">'+(messages[reason]||'درخواست تأیید معتبر نیست یا سرویس موقتاً در دسترس نیست. از دستیار دوباره شروع کنید.')+'</p>'+action+'<p class="fine"><span data-en="Reference">شناسهٔ پیگیری</span> <bdi>'+ref+'</bdi></p>',e?.data?.status||503)
 }
 if(post&&p==='/oauth/register')return register(req,env)
 if(post&&p==='/oauth/token')return token(req,env)
 if(post&&p==='/oauth/revoke')return revoke(req,env)
 return json({error:'not_found'},404)
}
async function respond(req,env){
 try{return await handle(req,env)}
 catch(e){
   const status=e?.data?.status
   const ref=crypto.randomUUID().slice(0,12),error=e?.data?.code||'temporarily_unavailable'
   console.warn('FIXVIBE request',error,ref)
   return json({error,reference:ref},Number.isInteger(status)&&status>=400&&status<=599?status:503)
 }
}
export default {async fetch(req,env){
 const response=await respond(req,env)
 return req.method==='HEAD'?new Response(null,{status:response.status,headers:response.headers}):response
}}
