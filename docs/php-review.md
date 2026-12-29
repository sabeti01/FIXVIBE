# Offline PHP review

## آماده‌سازی چند فایل در یک نوبت

در ریشهٔ مخزن، از یک کپی محلی قالب یا افزونه شروع کنید. مسیرهای نمونه را با پروژهٔ خودتان جایگزین کنید. پوشهٔ جدید و خصوصی را بیرون از ریشهٔ وب بسازید. دستور اول فقط فایل‌های انتخابی را کپی می‌کند. مسیرهای داخل پروژه را با / بنویسید.

```powershell
python host/review_php.py prepare C:/dev/theme C:/private/review-01 functions.php inc/layout.php
```

در پوشهٔ proposed هر تعداد تغییر لازم است انجام دهید. به base دست نزنید. مرحلهٔ بعدی نحو PHP را بررسی می‌کند و تفاوت‌ها، فایل‌های پیشنهادی و نسخه‌های بازگشت را در یک ZIP محلی می‌گذارد.

```powershell
python host/review_php.py https://example.org/shop 1.2.3 C:/private/review-01/base C:/private/review-01/proposed C:/php/php.exe C:/private/review-01.zip
```

پس از بازبینی مستقل، برای تطبیق بسته با یک کپی تازه از مبنای سایت، مقدار ReviewedSHA256 را از رسید بررسی وارد کنید. گزینهٔ --file را برای هر مسیر انتخابی تکرار کنید. فقط فایل‌های فهرست‌شده بررسی می‌شوند. اگر نسخه، مقصد یا محتوای فایل انتخابی تغییر کرده باشد، بسته را دوباره بررسی کنید.

```powershell
python host/review_php.py https://example.org/shop 1.2.3 C:/dev/fresh-theme C:/private/review-01/proposed C:/php/php.exe C:/private/review-01.zip --file functions.php --file inc/layout.php --verify $ReviewedSHA256
```

این ZIP برای بازبینی است و نباید در نصب‌کنندهٔ وردپرس بارگذاری شود. ابزار به سایت وصل نمی‌شود و کد پیشنهادی را اجرا نمی‌کند. استقرار به تأیید مدیر برای همان بسته نیاز دارد.

## Manual preparation

Use a separate development branch and an isolated clone for each release. Keep two private PHP-only directories outside the public web root. Copy the exact existing files under review into both, preserving relative paths. Use a child theme or a dedicated plugin. Edit only the proposed copy. The tool rejects additions, removals, linked files, mixed file types and invalid syntax. There is no edit counter or session deadline. The ZIP contains source and rollback material and must stay private.

```powershell
python host/review_php.py https://example.org/shop 1.2.3 base proposed C:/php/php.exe review.zip
python host/review_php.py https://example.org/shop 1.2.3 base proposed C:/php/php.exe review.zip --verify $ReviewedSHA256
```

Use a trusted local PHP CLI matching the deployment environment. The first command lints the proposed bytes via standard input with PHP configuration disabled. It creates a new archive, a manifest and unified diff inside the archive, and prints its SHA-256. There is no network request or code execution of the proposal. Verification rebuilds the exact bytes from the current baseline and proposal and compares them with the archive and the independently supplied digest.

1. Inspect the entire diff, hashes, destination, dependencies, security effects and target version. Run static analysis, application tests and PHP compatibility checks in an isolated environment. Check the home page, login, admin, REST and error logs. Simulate a failing update and restore from the hosting control plane with the plugin unavailable.
2. Keep the report, branch commit, tested destination, rollback plan and digest on the deployment review record. A human with deployment authority must approve this exact set. A digest alone does not grant authorization. The tool has no approval or deployment function.
3. Before deployment, back up files and data independently. Inspect the current destination and repeat verification using a fresh baseline. Any change requires a new review. Deploy the reviewed files through the site's authorized release process. The review ZIP is not a WordPress installer.
4. Check the same routes and error logs after deployment. If verification fails or the result is unknown, stop. Inspect deployment receipts before retrying. Restore the last verified snapshot from outside WordPress if necessary and repeat the checks. Do not rely on an unresponsive plugin for recovery.

## راهنمای فارسی

تغییرات را روی شاخه و کپی آزمایشی آماده کنید. پوشه‌های مبنا و پیشنهادی باید فقط همان فایل‌های PHP را با مسیر یکسان داشته باشند. ابزار، تفاوت‌ها و نسخهٔ بازگشت را در یک بستهٔ خصوصی قرار می‌دهد. آزمون نحوی جای بررسی کد، آزمون اجرا و تمرین بازیابی مستقل را نمی‌گیرد. تأیید مدیر را همراه مقصد، نسخهٔ مبنا، نتیجهٔ آزمون و هش بسته در سامانهٔ استقرار ثبت کنید. اگر مقصد، مبنا یا بسته تغییر کرد دوباره بررسی کنید. انتشار از مسیر رسمی مدیر سایت انجام می‌شود. این ابزار چیزی روی سایت نصب نمی‌کند.
