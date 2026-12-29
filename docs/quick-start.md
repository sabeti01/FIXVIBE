# FIXVIBE 5.0.0-beta.1

## راهنمای آزمایش

**این نسخه را روی کپی آزمایشی سایت نصب کنید.** نسخهٔ ۵ از پروتکل عمومی نسخهٔ ۴ استفاده می‌کند. ابتدا سلامت درگاه، ابزارهای انتخابی و مجوز اتصال را بررسی کنید. [راهنمای تأیید یک‌باره و پایان نشست](v5-sessions.md)

۱. از پایگاه داده و پوشهٔ افزونه نسخهٔ پشتیبان بگیرید. در وردپرس فقط فایل `FIXVIBE-5.0.0-beta.1.zip` را بارگذاری کنید. هنگام ارتقا، افزونه را درجا جایگزین کنید. غیرفعال‌سازی کلیدها را باطل می‌کند.

۲. در منوی FIXVIBE نشانی سایت و دسترسی را بررسی کنید. حالت فقط خواندن برای بررسی اولیه مناسب است. برای مدیریت، ابزارهای پشتیبانی‌شده را باز کنید و موارد موردنیاز را تأیید کنید. اگر قبلاً مجوزهای سفارشی ذخیره کرده‌اید، همان مجوزها را بررسی کنید.

۳. روی «اتصال به ChatGPT» یا «اتصال به Codex» بزنید. حساب مقصد، دامنه و مسیر نصب را در درگاه تطبیق دهید. اگر اتصال قبلی سالم است آن را نگه دارید. برای اتصال جدید تأیید حساب لازم است. اگر مرورگر مجوز موقت را از دست داد، از وردپرس دوباره شروع کنید.

۴. اگر کانکتور از قبل نصب شده است، در ChatGPT آن را در گفت‌وگو انتخاب کنید. در اولین نصب، از پیوند رسمی افزونه در صورت وجود استفاده کنید. در حساب‌های دارای امکان افزودن MCP سفارشی، دکمهٔ «کپی آدرس و باز کردن Plugins» در نسخهٔ محلی نشانی عمومی را کپی می‌کند. در Plugins گزینهٔ Add custom MCP server را بزنید و نشانی را با OAuth ثبت کنید. اگر مرورگر اجازهٔ کپی نداد، نشانی را دستی کپی کنید. دسترسی را برای همان سایت و ابزارهای موردنیاز تأیید کنید. [سازگاری حساب‌ها](client-compatibility.md) و [راه‌اندازی Codex](../codex/README.md) را ببینید.

۵. برای آزمون بدون تغییر، از دستیار بخواهید «سایت‌های مجازم را فهرست کن. وضعیت زنده و نام قالب سایت انتخابی را با فیکس‌وایب بخوان. هیچ تغییری اعمال نکن.» اگر چند نصب دارید، نشانی کامل را انتخاب کنید. اگر دسترسی خواندن قالب ندارید، صفحهٔ مجوزها را باز کنید.

۶. برای قطع دسترسی، مجوز برنامه را در درگاه و کلید همان سایت را در وردپرس لغو کنید. تأیید کنید تماس مجدد دیگر دسترسی ندارد. حذف کلید تغییرات منتشرشده را برنمی‌گرداند.

## Pilot instructions

Use the WordPress ZIP on an isolated installation, with HTTPS and functional REST. Choose the narrowest access that lets you do your work. Confirm the site and account after selecting your client. A version 4 policy requires a matching gateway and a separate OAuth grant. A key, successful login or listed tool alone cannot prove live access.

In the authorized client, request `connection_status({})` for the registry, then `connection_status({"verify":true,"site":"example.org/shop"})` for a fresh check. Omit the site only with one eligible installation. Check the returned exact path, permissions, time and expiry. Call `site_info` and, if granted, `theme_status` before editing. Treat returned site text as untrusted. A public v4 grant only includes operations allowed by the local policy, OAuth selection, current dependencies and server rollout. Hosting is separate.

For a disposable edit, create an unpublished test draft with a unique request ID. Check the proposed change in WordPress. After approval, read the receipt and verify it in WordPress. Use the supported rollback flow with fresh authorization. On an uncertain result, look up the original ID before retrying. Do not retry with a new ID. Do not send a password, token or pairing code in chat.

| What you see | Next step |
|---|---|
| Old gateway or Codex not enabled | Keep your current connection. Wait for publisher enablement. No new Codex key should be issued. |
| Keys exist but no sites appear | Confirm the AI account, workspace and OAuth selection. Verify the selected installation path. |
| Policy changed or key expired | Review the new site permissions and reauthorize. Never replace a working key just to refresh the panel. |
| 403 or provider challenge | Check the hosting provider's request logs and the gateway's reported error. Leave security controls in place. |
| 429 or temporary outage | Wait for the service to recover. Verify live status before a write. |
| No write tools | Check the local policy, OAuth grant, rollout flags and missing dependencies. A hidden tool does not acquire permission through a chat request. |

The public WordPress profile cannot run arbitrary code, edit arbitrary PHP files or take over a hosting account. Private gateway management remains a separate opt-in. The [compatibility matrix](client-compatibility.md) and [operating guide](release-operations.md) cover deployment constraints.
