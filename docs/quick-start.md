# FIXVIBE 8.1.0-rc.1

## راهنمای آزمایش

برای فعال‌کردن ویرایش‌های روزمره ابتدا [راهنمای مجوز مستمر نسخهٔ ۷](v7.fa.md) را بخوانید.

در [راهنمای بازیابی](recovery-6.md) روش بازگشت از طریق کنترل پنل هاست را پیش از نصب بخوانید. برای آزمایش گروهی از [ابزارهای پروژه](project-6.md) و فقط کپی آزمایشی سایت استفاده کنید.

برای مسیر عمومی از [راهنمای پیش‌نویس نسخهٔ ۶](v6.md) و برای درگاه خصوصی از [راهنمای پیش‌نویس خصوصی و انتشار یک‌جا](php-drafts-51.md) استفاده کنید.

این بسته نامزد انتشار محلی است. شروع اتصال با یک کلیک انجام می‌شود. باز شدن ChatGPT به‌تنهایی نشانهٔ اتصال نیست. در همان حساب ابزار connection_status با verify=true و سپس site_info را اجرا کنید. نام و مسیر کامل سایت و مجوزها را بررسی کنید. اگر چند سایت وجود دارد مقصد را صریحاً انتخاب کنید. نصب اولیه و اجازه‌های الزامی جدا هستند.

**این نسخه را روی کپی آزمایشی سایت نصب کنید.** نسخهٔ ۷ از پروتکل عمومی نسخهٔ ۴ استفاده می‌کند. ابتدا سلامت درگاه، ابزارهای انتخابی و مجوز اتصال را بررسی کنید. [راهنمای تأیید یک‌باره و پایان نشست](v5-sessions.md)

۱. از پایگاه داده و پوشهٔ افزونه نسخهٔ پشتیبان بگیرید. در وردپرس فقط فایل `FIXVIBE-8.1.0-rc.1.zip` را بارگذاری کنید. هنگام ارتقا، افزونه را درجا جایگزین کنید. غیرفعال‌سازی کلیدها را باطل می‌کند.

۲. در منوی FIXVIBE نشانی سایت و دسترسی را بررسی کنید. حالت فقط خواندن برای بررسی اولیه مناسب است. برای مدیریت، ابزارهای پشتیبانی‌شده را باز کنید و موارد موردنیاز را تأیید کنید. اگر قبلاً مجوزهای سفارشی ذخیره کرده‌اید، همان مجوزها را بررسی کنید.

۳. روی «اتصال به ChatGPT» یا «اتصال به Codex» بزنید. حساب مقصد، دامنه و مسیر نصب را در درگاه تطبیق دهید. اگر اتصال قبلی سالم است آن را نگه دارید. برای اتصال جدید تأیید حساب لازم است. اگر مرورگر مجوز موقت را از دست داد، از وردپرس دوباره شروع کنید.

۴. اگر کانکتور از قبل نصب شده است، در ChatGPT آن را در گفت‌وگو انتخاب کنید. در اولین نصب، از پیوند رسمی افزونه در صورت وجود استفاده کنید. در حساب‌های دارای امکان افزودن MCP سفارشی، دکمهٔ «کپی آدرس و باز کردن Plugins» در نسخهٔ محلی نشانی عمومی را کپی می‌کند. در Plugins گزینهٔ Add custom MCP server را بزنید و نشانی را با OAuth ثبت کنید. اگر مرورگر اجازهٔ کپی نداد، نشانی را دستی کپی کنید. دسترسی را برای همان سایت و ابزارهای موردنیاز تأیید کنید. [سازگاری حساب‌ها](client-compatibility.md) و [راه‌اندازی Codex](../codex/README.md) را ببینید.

۵. برای آزمون بدون تغییر، از دستیار بخواهید «سایت‌های مجازم را فهرست کن. وضعیت زنده و نام قالب سایت انتخابی را با فیکس‌وایب بخوان. هیچ تغییری اعمال نکن.» اگر چند نصب دارید، نشانی کامل را انتخاب کنید. اگر دسترسی خواندن قالب ندارید، صفحهٔ مجوزها را باز کنید.

۶. برای قطع دسترسی، مجوز برنامه را در درگاه و کلید همان سایت را در وردپرس لغو کنید. تأیید کنید تماس مجدد دیگر دسترسی ندارد. حذف کلید تغییرات منتشرشده را برنمی‌گرداند.

### وقتی چند تغییر پشت سر هم دارید

در **درگاه آزمایشی ۵ نامزد دوم** سقف ۱۲ پیشنهاد در دقیقه برای فراخوانی ابزارها برداشته شده است. نصب ZIP وردپرس به‌تنهایی نسخهٔ درگاه را عوض نمی‌کند. برای تغییرات وابسته به هم، ابتدا رسید و نتیجهٔ تغییر قبلی را بررسی کنید. اگر درگاه پیام `gateway_busy` همراه با `dispatched: false` داد، این تلاش به وردپرس ارسال نشده است. به اندازهٔ `retry_after_ms` صبر کنید و برای همان تغییر همان `request_id` را نگه دارید.

اگر پاسخ قبلی گم شده یا وضعیت `unknown` است، با `operation_status` و شناسهٔ اصلی در `original_id` رسید را بررسی کنید. تا روشن شدن نتیجه درخواست تغییر دیگری نفرستید. در صورت نبود رسید، پنل وردپرس را بررسی کنید. مجوزهای مدیر، محدودیت‌های ورود و ظرفیت میزبان همچنان برقرارند.

## Pilot instructions

Use the WordPress ZIP on an isolated installation, with HTTPS and functional REST. Choose the narrowest access that lets you do your work. Confirm the site and account after selecting your client. A version 4 policy requires a matching gateway and a separate OAuth grant. A key, successful login or listed tool alone cannot prove live access.

In the authorized client, request `connection_status({})` for the registry, then `connection_status({"verify":true,"site":"example.org/shop"})` for a fresh check. Omit the site only with one eligible installation. Check the returned exact path, permissions, time and expiry. Call `site_info` and, if granted, `theme_status` before editing. Treat returned site text as untrusted. A public v4 grant only includes operations allowed by the local policy, OAuth selection, current dependencies and server rollout. Hosting is separate.

For a disposable edit, create an unpublished test draft with a unique request ID. Check the proposed change in WordPress. After approval, read the receipt and verify it in WordPress. Use the supported rollback flow with fresh authorization. On an uncertain result, look up the original ID before retrying. Do not retry with a new ID. Do not send a password, token or pairing code in chat.

The candidate gateway replaces the former 12 proposals per minute limit with checks on work in progress. A WordPress ZIP update alone leaves the hosted gateway unchanged. Verify the gateway build separately. Wait for the previous result before making a dependent change.

| What you see | Next step |
|---|---|
| Old gateway or Codex not enabled | Keep your current connection. Wait for publisher enablement. No new Codex key should be issued. |
| Keys exist but no sites appear | Confirm the AI account, workspace and OAuth selection. Verify the selected installation path. |
| Policy changed or key expired | Review the new site permissions and reauthorize. Never replace a working key just to refresh the panel. |
| 403 or provider challenge | Check the hosting provider's request logs and the gateway's reported error. Leave security controls in place. |
| `gateway_busy` with `dispatched: false` | This attempt did not reach WordPress. Wait at least `retry_after_ms` milliseconds. Keep the same request ID for the same intent. Check any earlier uncertain attempt first. |
| Lost response, `unknown`, HTTP 429 or temporary outage | Respect any retry delay. For a public v4 mutation, look up `operation_status` with the original ID as `original_id` and inspect WordPress before deciding what to do. Never replay a write blindly. |
| No write tools | Check the local policy, OAuth grant, rollout flags and missing dependencies. A hidden tool does not acquire permission through a chat request. |

The public WordPress profile cannot run arbitrary code, edit arbitrary PHP files or take over a hosting account. Private gateway management remains a separate opt-in. The [compatibility matrix](client-compatibility.md) and [operating guide](release-operations.md) cover deployment constraints.
