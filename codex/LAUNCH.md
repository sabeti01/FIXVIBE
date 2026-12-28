# FIXVIBE Codex · اتصال سریع

ابتدا سایت را از پیشخوان FIXVIBE وردپرس به درگاه متصل کنید. به Node.js نسخهٔ 22.14 یا جدیدتر و Codex CLI سازگار با DCR روی PATH نیاز دارید. در ویندوز از نسخهٔ اجرایی codex.exe استفاده کنید.

فایل ZIP را کامل استخراج کنید. در ویندوز Connect.cmd و در macOS یا Linux فایل Connect.command را اجرا کنید. اگر ابزار استخراج مجوز اجرا را حفظ نکرد، در پوشهٔ استخراج‌شده دستور `sh Connect.command` را اجرا کنید. در مرورگر سایت و مجوزها را بررسی کنید. رمز و توکن را در خط فرمان وارد نکنید.

در گفت‌وگوی تازه وضعیت سایت را با connection_status و verify=true بررسی کنید. نصب‌کننده اتصال موجود را جایگزین نمی‌کند. اگر ورود لغو شد و ثبت سرور انجام شده است از `node setup.mjs --reauthorize` استفاده کنید. برای حذف اتصال محلی `codex mcp remove fixvibe` را اجرا کنید و مجوز را از پنل وردپرس هم لغو کنید.

The launcher invokes the bundled setup.mjs and the installed Codex CLI. It does not install prerequisites or approve access. A compatible CLI opens the OAuth browser flow. The gateway now supports loopback authorization. Public writes remain restricted to pilot sites.
