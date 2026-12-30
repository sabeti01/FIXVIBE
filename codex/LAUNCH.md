# FIXVIBE Codex · اتصال سریع

در نصب تازه اگر Codex فقط اتصال را ثبت کند و وضعیت خروج از حساب را صریحاً نشان دهد، Connect ورود در مرورگر را یک بار آغاز می‌کند. تأیید سایت و ابزارها در مرورگر با خود شماست. ورود لغوشده خودکار تکرار نمی‌شود.

برای بررسی یک پروفایل اختصاصی موجود، نام همان پروفایل و شناسهٔ دقیق نصب را به برنامه بدهید. نمونهٔ ویندوز `Connect.exe --check-site fixvibe_example example.org/shop` است. این بررسی فقط اطلاعات همان سایت را می‌خواند و اتصال‌های دیگر را تغییر نمی‌دهد.

در بستهٔ مستقل، فایل Connect را از ZIP خارج و اجرا کنید. به نسخهٔ سازگار Codex CLI نیاز دارید. Node.js فقط برای بستهٔ سورس لازم است. برای نصب نسخهٔ آزمایشی هیچ هشدار امنیتی سیستم را غیرفعال نکنید.

پس از ورود، نام دقیق سایت را با وردپرس مقایسه کنید. فقط زمانی که بررسی زنده و نام سایت هر دو درست باشند، اتصال تأیید می‌شود. در صورت وجود چند سایت، از فهرست مجاز یکی را انتخاب کنید.

برای یک سایت با مجوز فعال، اجرای دوبارهٔ Connect بدون پرسش اضافی وضعیت زنده و مشخصات همان سایت را می‌خواند. نتیجهٔ موفق چهار ثانیه نمایش داده می‌شود. نمایش خطا تا زدن Enter باقی می‌ماند. برای دیدن نتیجه در ترمینال از گزینهٔ `--check` استفاده کنید. اگر حساب از اتصال خارج شده باشد، ورود دوباره به اجازهٔ شما نیاز دارد. نام سایت، مسیر نصب، نسخه و تعداد مجوزها باید با پاسخ‌های درگاه و وردپرس سازگار باشند.

در اولین نصب، ورود و تأیید حساب در مرورگر مرحله‌ای جداست. اگر مرورگر بسته شد یا ورود بعد از پنج دقیقه پایان نیافت، وضعیت را با `--check` بررسی کنید. اگر ثبت اتصال انجام شده و فقط ورود ناقص است از `--repair` استفاده کنید. در خطای ۴۰۳ دسترسی شبکه و در خطای ۴۲۹ زمان انتظار را بررسی کنید. برای این خطاها مجوز تازه صادر نکنید.

* `--check` فقط اتصال را می‌سنجد.
* `--repair` وضعیت را بررسی می‌کند و در صورت نیاز با تأیید شما ورود را تکرار می‌کند.
* `--project` از پوشهٔ پروژه اجرا می‌شود و با اجازهٔ شما نام سایت تأییدشده را ذخیره می‌کند. این فایل فقط راهنمای انتخاب است و دسترسی نمی‌دهد.
* `--uninstall` با تأیید صریح، ثبت محلی همان سرور را حذف می‌کند. مجوز ابری را جداگانه در درگاه لغو کنید.

## بستهٔ سورس

ابتدا سایت را از پیشخوان FIXVIBE وردپرس به درگاه متصل کنید. به Node.js نسخهٔ 22.14 یا جدیدتر و Codex CLI سازگار با DCR روی PATH نیاز دارید. در ویندوز از نسخهٔ اجرایی codex.exe استفاده کنید.

فایل ZIP را کامل استخراج کنید. در ویندوز ۶۴ بیتی فایل Connect.exe را اجرا کنید. اگر بستهٔ اسکریپت را گرفته‌اید، پس از نصب Node.js فایل Connect.cmd را اجرا کنید. در مرورگر سایت و مجوزها را بررسی کنید. رمز و توکن را در خط فرمان وارد نکنید.

در گفت‌وگوی تازه وضعیت سایت را با connection_status و verify=true بررسی کنید. نصب‌کننده اتصال موجود را جایگزین نمی‌کند. اگر ورود لغو شد و ثبت سرور انجام شده است از `node setup.mjs --reauthorize` استفاده کنید. برای حذف اتصال محلی `codex mcp remove fixvibe` را اجرا کنید و مجوز را از پنل وردپرس هم لغو کنید.

This release candidate targets Windows x64. The launcher invokes the bundled setup logic and installed Codex CLI. A compatible CLI opens the OAuth browser flow. Verify the site and approve its permissions yourself. WordPress enforces the site's current policy.

With one valid site, start Connect once to verify the current permission and site identity. A successful interactive launch closes automatically after four seconds. Use `--check` from the terminal to retain the output. First-time browser consent and explicit site selection for multiple sites are separate. Check the status after a cancelled or timed-out login before using `--repair`. Network problems and site mismatches do not initiate OAuth repair.
