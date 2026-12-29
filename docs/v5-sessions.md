# نشست مدیریتی فیکس وایب ۵

## پیش‌نویس متنی تا لغو مدیر
در درخواست ایجاد یا ویرایش پیش‌نویس ساده، مجوز مخصوص پیش‌نویس را باز کنید و ابزارها را صریح انتخاب کنید. نمونهٔ مجاز، اصلاح عنوان نوشتهٔ پیش‌نویس مرتبط با همین اتصال است. انتشار، برگه، قالب، PHP، تنظیمات، نقش و عملیات حساس خارج از این مجوز هستند. این انتخاب پس از خروج از وردپرس هم باقی می‌ماند. زمان یا تعداد تغییرات موجب لغو آن نمی‌شود. هر بار، اعتبار مجوز، نقش مدیر، ابزارهای انتخابی و ظرفیت نگهداری نسخهٔ بازگشت بررسی می‌شوند.

درگاه آزمایشی `5.0.0-rc.3` تعداد درخواست‌های در حال اجرا را کنترل می‌کند. برای پیشنهاد سیزدهم نیازی به انتظار تا دقیقهٔ بعد نیست. در صورت اشغال ظرفیت، [راهنمای بررسی رسید](quick-start.md) را دنبال کنید. برای حفظ این انتخاب، مجوز OAuth باید همچنان معتبر باشد. تمدید توکن در همان مجوز با صدور مجوز تازه فرق دارد. پس از لغو یا انقضای مجوز، اتصال تازه به انتخاب دوبارهٔ مدیر نیاز دارد.

همهٔ گفتگوهایی که از همان مجوز استفاده می‌کنند این اختیار را دارند. از پنل FIXVIBE برای لغو مجوز، مشاهدهٔ عملیات و بازگردانی تغییر مجاز استفاده کنید. توقف همهٔ تغییرات، نوشتن بعدی را مسدود و مجوزهای مستمر و نشست‌ها را پاک می‌کند. کار در حال اجرا را به عقب برنمی‌گرداند. ازسرگیری مجوزهای قبلی را بازسازی نمی‌کند. برای قطع ارتباط، کلید سایت و OAuth را نیز لغو کنید. تأیید مستقل نشست موقت یا اتصال دیگر را جداگانه بررسی کنید.

## نشست موقت
این قابلیت اختیاری است. به وردپرس تک‌سایتی، HTTPS، نشست استاندارد وردپرس و مجوز مدیر نیاز دارد. قبل از شروع، از افزونه و پایگاه داده نسخهٔ پشتیبان بگیرید. ابتدا روی محیط آزمایشی کار کنید.

۱. در اتصال عمومی، ابزارهای لازم را در وردپرس و هنگام مجوزدهی OAuth انتخاب کنید. از دستیار بخواهید یک پیش‌نویس آزمایشی بسازد.

۲. درخواست را در وردپرس باز کنید. سایت، اتصال و جزئیات تغییر را بررسی کنید. برای اجازه به همین درخواست، از گزینهٔ عادی تأیید استفاده کنید. برای ادامهٔ کار، «تأیید یک‌باره برای نشست مدیریتی» را باز کنید و ابزارهای مورد نیاز از جمله ابزار درخواست فعلی را انتخاب کنید. هیچ ابزاری از قبل انتخاب نشده است.

۳. «تأیید این تغییر و شروع نشست» را بزنید. بعد از اجرای موفق، در بخش FIXVIBE شناسهٔ مجوز، زمان پایان و تعداد تغییرهای باقی‌مانده را ببینید. اگر نشست فعال را نمی‌بینید، اجرای خودکار را فرض نکنید. شروع یک نشست عمومی جدید جای نشست عمومی قبلی همین مدیر را می‌گیرد.

۴. «پایان فوری نشست» را بزنید یا از همان نشست ورود وردپرس خارج شوید. برای قطع کامل ارتباط، کلید سایت و مجوز OAuth را هم لغو کنید. پایان نشست فقط مجوز موقت را برمی‌دارد. دسترسی‌های مستقل قبلی همچنان تابع تنظیمات خودشان هستند.

### دامنه و محدودیت نشست موقت

مهلت حداکثر ۱۵ دقیقه و سقف ۲۰ اجرای بعدی است. اجرای ناموفق پس از ورود به صف می‌تواند سهمیه مصرف کند. درخواست تکراری با همان شناسه دوباره اجرا نمی‌شود. مجوز بین همهٔ گفتگوهای همان اتصال و همان مجوز OAuth مشترک است. برای جداسازی، مجوز جدا بدهید. هنگام تأیید متن و محتوای خارجی را قابل اعتماد فرض نکنید.

فقط ابزار انتخاب‌شده با عملیات قابل بازگردانی در سطح R1 یا R2 مجاز است. نقش کاربران، نصب بسته، بازگردانی و درخواست‌های چندسایتی شامل این نشست نیستند. دسترس‌پذیری ابزار به افزونه‌های نصب‌شده و مجوزهای زنده نیز بستگی دارد. تغییر سطح دسترسی در وردپرس نشست را باطل می‌کند. در صورت قطع ارتباط با درگاه، تأیید زنده انجام نمی‌شود و تغییر متوقف می‌شود.

در اتصال مدیریتی خصوصی، مجوز ویرایش موقت یک فایل موجود قالب جداگانه صادر می‌شود. پیش از فعال‌سازی، نام فایل و اتصال را بررسی کنید. PHP می‌تواند روی کل سایت کد اجرا کند. فقط برای فایل موردنظر و با پشتیبان معتبر از این امکان استفاده کنید. پایان نشست عمومی مجوز خصوصی را لغو نمی‌کند.

## English

The optional saved permission only covers explicitly selected `draft_create` and `draft_revise` on eligible plain posts from the same grant. No usage quota or idle deadline applies. It survives WordPress logout. Live access, current capabilities, safe hooks and available rollback storage still apply. Refreshing a token under the same grant preserves the selection. A replacement grant needs fresh consent.

The RC2 gateway allows sequential proposals past the former twelve-per-minute threshold. Concurrent requests can temporarily occupy all available capacity. Follow the [receipt and retry guidance](quick-start.md) if this happens. Use the individual revoke button or stop all changes. The latter clears sessions, saved draft permissions and private editor trust. Resume does not recreate them. Separate authorizations can still have other rights.

### Temporary session

Use the [staging setup](quick-start.md) on single-site WordPress over HTTPS with standard WordPress login sessions. Submit a draft through a review-enabled public grant. Check the first proposal and connection in WordPress, explicitly select the current tool and any additional eligible tools, then approve and start the session. Check the active session banner. The limit is 15 minutes or 20 further attempts, whichever comes first. The clock never renews automatically. A new public session replaces the previous one for this administrator.

All conversations sharing the same authorization can use the selection. Only reversible R1/R2 operations qualify. The site, user, key, policy, actor, OAuth grant, live callback and proposed change are checked again. Use the stop button or sign out of the approving login. Stop any independent private theme-file authorization separately. Ending a session preserves the previous access policy. Revoke the site key and OAuth grant to disconnect.
