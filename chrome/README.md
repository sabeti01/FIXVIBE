# FIXVIBE Chrome · راه‌اندازی سریع

۱. افزونهٔ وردپرس را نصب کنید و در پیشخوان FIXVIBE سایت را به حساب خود متصل کنید.
۲. بستهٔ Chrome را از GitHub بگیرید و از حالت فشرده خارج کنید. در chrome://extensions گزینهٔ Developer mode و سپس Load unpacked را بزنید و پوشهٔ دارای manifest.json را انتخاب کنید. افزونه را سنجاق کنید.
۳. وارد حساب مجاز ChatGPT شوید. یک بار روی آیکن FIXVIBE بزنید. افزونه صفحهٔ Plugins را باز می‌کند و در فرم‌های سازگار با برچسب‌های فارسی، انگلیسی، فرانسوی یا اسپانیایی، نام FIXVIBE 5 و نشانی سرور را وارد می‌کند. اگر اتصال هم‌نام دارید، صحت آن را در Settings بررسی کنید.
۴. نشانی را با https://fixvibe-connect.fixam01.chatgpt.site/api/mcp مقایسه کنید. OAuth، تأیید اعتماد، ساخت کانکتور و انتخاب سایت و مجوزها با خود شماست. اگر فرم تغییر کرد، با Add custom MCP server همین نشانی را دستی وارد کنید. اگر این گزینه در دسترس نیست افزونه امکان فعال کردن آن را ندارد.
۵. در گفت‌وگو FIXVIBE 5 یا اتصال موجود FIXVIBE 4 را انتخاب کنید و وضعیت زنده را با connection_status و verify=true بررسی کنید.

## Scope and privacy

This independent helper is distributed as an unpacked Chrome extension. It requires an eligible account with custom MCP access. It does not install an official directory listing. After a toolbar click it opens the Plugins page, checks visible plugin names for a matching label and prepares a blank OAuth form. A matching name is not proof of authorization. It never submits the form or handles credentials. Session storage contains a tab ID and a short-lived launch deadline. No analytics, cookies, clipboard access, chat page scripts or external libraries are used. Remove it in chrome://extensions. Revoke any grants separately in FIXVIBE.
