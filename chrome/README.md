# FIXVIBE Chrome · راه‌اندازی سریع

۱. افزونهٔ وردپرس را نصب کنید و در پیشخوان FIXVIBE سایت را به حساب خود متصل کنید.
۲. بستهٔ Chrome را از GitHub بگیرید و از حالت فشرده خارج کنید. در chrome://extensions گزینهٔ Developer mode و سپس Load unpacked را بزنید و پوشهٔ دارای manifest.json را انتخاب کنید. افزونه را سنجاق کنید.
۳. وارد حساب مجاز ChatGPT شوید. یک بار روی آیکن FIXVIBE بزنید. افزونه صفحهٔ Plugins را باز می‌کند و در فرم‌های سازگار با برچسب‌های فارسی، انگلیسی، فرانسوی یا اسپانیایی، نام FIXVIBE 5 و نشانی سرور را وارد می‌کند. اگر اتصال هم‌نام دارید، صحت آن را در Settings بررسی کنید.
۴. نشانی را با https://fixvibe-connect.fixam01.chatgpt.site/api/mcp مقایسه کنید. OAuth، تأیید اعتماد، ساخت کانکتور و انتخاب سایت و مجوزها با خود شماست. اگر فرم تغییر کرد، با Add custom MCP server همین نشانی را دستی وارد کنید. اگر این گزینه در دسترس نیست افزونه امکان فعال کردن آن را ندارد.
۵. در گفت‌وگو FIXVIBE 5 یا اتصال موجود FIXVIBE 4 را انتخاب کنید. با connection_status و verify=true و سپس site_info نشانی کامل، مسیر نصب و سطح مجوز را بررسی کنید.

## بازگشت با یک کلیک

اگر فقط یک نام FIXVIBE دیده می‌شود، می‌توانید در راهنمای افزونه گزینهٔ باز کردن ChatGPT با کلیک‌های بعدی را فعال کنید. در همین نشست مرورگر، با کلیک روی آیکن، افزونه ابتدا فهرست را بررسی می‌کند. در صورت مشاهدهٔ همان وضعیت، پس از مکثی کوتاه صفحهٔ اصلی ChatGPT را باز می‌کند. برای توقف این رفتار در زمان مکث تیک را بردارید. با چند اتصال، ابتدا نام و نشانی را بررسی و اتصال مورد نظر را خودتان انتخاب کنید. باز شدن ChatGPT، ورود به حساب یا دسترسی به سایت را تأیید نمی‌کند.

## Scope and privacy

This independent helper is distributed as an unpacked Chrome extension. It requires an eligible account with custom MCP access. It does not install an official directory listing. After a toolbar click it opens the Plugins page, checks visible plugin names for a matching label and prepares a blank OAuth form. It never submits the form or handles credentials.

With one visible matching name, you may opt to open ChatGPT home on future clicks in this browser session. Uncheck the option during the pause to stay in Plugins and turn it off. This shortcut is a browser preference shared across account switches. No site or account is selected. Always verify the exact site and its permissions in chat. Session storage contains a tab ID, a short-lived launch deadline and the optional shortcut flag. No analytics, cookies, clipboard access, chat page scripts or external libraries are used. Remove it in chrome://extensions. Revoke any grants separately in FIXVIBE.
