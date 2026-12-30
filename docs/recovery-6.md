# بازیابی اضطراری FIXVIBE 6

## وقتی پیشخوان در دسترس نیست

۱. از پنل مستقل هاست، تغییرات تازه را متوقف کنید. اگر درگاه در دسترس است فقط مجوز اتصال همان نصب را لغو کنید. دامنه، زیرپوشه، زمان UTC و شناسهٔ آخرین عملیات را یادداشت کنید. کد، کوکی یا توکن را برای پشتیبانی نفرستید.

۲. پیش از بازگردانی از فایل‌ها و پایگاه دادهٔ فعلی عکس وضعیت بگیرید. سفارش‌ها، فرم‌ها و نوشته‌های جدید را با زمان آخرین نسخهٔ سالم مقایسه کنید. اگر درستی نسخهٔ پشتیبان یا هویت نصب روشن نیست، با مسئول بازیابی هاست ادامه دهید. روی سایت‌های دیگر همان حساب تغییری ندهید.

۳. از **نسخهٔ بازیابی خود میزبان** روی یک کپی ایزوله استفاده کنید. در تغییر قالب، پوشهٔ قالب قبلی و مقادیر stylesheet، template و تنظیمات مربوط به همان قالب را با نسخهٔ قبل تطبیق دهید. در خرابی افزونه، از قابلیت غیرفعال‌سازی همان افزونه در پنل میزبان استفاده کنید. پایگاه دادهٔ کل سایت را روی سفارش‌ها یا محتوای تازه برنگردانید. بازیابی گزینشی و بازپخش تغییرات معتبر را با میزبان هماهنگ کنید.

۴. هش فایل‌ها را با فهرست قبل از تغییر مقایسه کنید. ابتدا در کپی آزمایشی، سپس روی نصب اصلی با مجوز مالک، قالب و تنظیمات سالم را فعال کنید. در کش میزبان، وردپرس و CDN فقط مسیرهای متأثر را پاک کنید. صفحهٔ اصلی، یک صفحهٔ داخلی، پیشخوان، AJAX، فرم و مسیر REST را بدون کش بررسی کنید. برگشت یک قالب، ایمیل یا تراکنش ارسال‌شده را لغو نمی‌کند.

۵. پس از تأیید مدیر، دسترسی‌های لازم را دوباره از پیشخوان بدهید. ابتدا فقط نام و مسیر سایت را از دستیار بخوانید، سپس یک پیش‌نویس آزمایشی را بازبینی کنید. زمان قطعی، نتیجه، داده‌های بازیابی‌نشده و گزارش پاک‌شده از اسرار را ثبت کنید. اگر هنوز خطایی هست، ارسال تغییرات را متوقف نگه دارید.

## Emergency recovery when WordPress is unavailable

1. Stop further writes in the independent hosting control panel. Revoke the affected connection only. Record the full installation path, operation ID and UTC time. Keep credentials, raw PHP and private data out of support messages.
2. Snapshot the current files and database before restoring anything. Check backup identity, timestamp, file hashes and the interval containing new orders or edits. Escalate to the authorized host operator if any are unknown.
3. Restore a known good snapshot to an isolated copy using the host recovery service. For a theme switch, reconcile the previous theme directory, stylesheet, template and theme options. For a broken plugin, use the host's plugin controls to disable that plugin. Preserve newer transactions. Avoid replacing the entire live database with an old dump.
4. After verification and owner authorization, apply the narrow recovery on the correct installation. Purge affected application, host and CDN entries. Check the home page, a reference page, admin login, AJAX, REST, forms, active theme and file hashes on fresh requests. Verify outbound side effects separately.
5. Confirm the site identity with a new read before restoring write access. Record downtime and any loss. Keep writes suspended if verification fails.

The local clone rollback requires a functioning WordPress installation. Only a separate, tested host recovery path can cover a complete runtime failure. No hosting provider has been certified by this document.
