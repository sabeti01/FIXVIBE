# مقایسهٔ قابلیت‌های نسخهٔ آزمایشی FIXVIBE 6

این جدول از فهرست ابزارهای بستهٔ خصوصی RC5 در حالت کامل و قرارداد متناظر با کد درگاه میزبانی‌شده ساخته شده است. فهرست مجوزهای هر سایت را جداگانه در پنل همان مدیر بررسی کنید.

[راهنمای راه‌اندازی](connect-rc5.md) · [دریافت بسته‌های آزمون](https://github.com/sabeti01/FIXVIBE/releases/tag/v6.0.0-rc.5)

## نتیجهٔ مقایسه

- درگاه خصوصی 114 نام ابزار اعلام می‌کند. درگاه عمومی 79 عملیات قابل انتخاب دارد و وضعیت اتصال را هم با `connection_status` گزارش می‌کند. پیش از ورود فقط پنج نام اولیه برای شناسایی اتصال اعلام می‌شوند.
- از عملیات عمومی، 37 مورد خواندنی و 42 مورد برای تغییرند. 8 مورد به بازیابی مستقل و 12 مورد به قابلیت‌های دیگر نصب وابسته‌اند. مدیر سایت و مجوز دستیار هم محدوده را مشخص می‌کنند.
- هم‌نامی دو ابزار به معنی یکسان بودن پارامترها، اجازه‌ها یا محتوای بازگشتی نیست. «جایگزین» تنها بخش گفته‌شده از کاربرد را پوشش می‌دهد. برای نمونه، اطلاعات افزونه‌ها از طریق ابزار مشخص خودشان خوانده می‌شود و دستوری روی سرور اجرا نمی‌شود.

| وضعیت نام‌های خصوصی | تعداد |
|---|---:|
| هم‌نام | 22 |
| هم‌نام با دامنهٔ محدود | 21 |
| نیازمند بازیابی مستقل | 3 |
| جایگزین برای بخشی از کاربرد | 11 |
| فقط روی فایل‌های مجاز پروژه | 5 |
| بدون مسیر عمومی متناظر | 52 |

## فهرست عملیات عمومی

| ابزار | کاربرد | نوع | پیش‌نیاز اضافی |
|---|---|---|---|
| `activate_theme` | فعال کردن پوسته | تغییر | `independent_recovery` |
| `audit_page` | ارزیابی عنوان‌ها، پیوندها و تصاویر | خواندن | — |
| `block_edit` | ویرایش متن یک بلوک گوتنبرگ | تغییر | — |
| `capabilities` | بررسی دسترسی ابزارها | خواندن | — |
| `comment_moderate` | تأیید یا بازگرداندن یک دیدگاه به صف بررسی | تغییر | — |
| `comment_state` | وضعیت تأیید دیدگاه | خواندن | — |
| `content_types` | نوع‌های محتوای عمومی | خواندن | — |
| `custom_css_patch` | ویرایش ظاهر یک کلاس یا شناسه در پوسته | تغییر | — |
| `custom_css_read` | قواعد ظاهری مدیریت‌شده | خواندن | — |
| `custom_css_remove` | حذف یک قاعدهٔ ظاهری مدیریت‌شده | تغییر | — |
| `diagnose` | وضعیت نصب و سازگاری وردپرس | خواندن | — |
| `discover_abilities` | شناسهٔ قابلیت‌های عمومی ثبت‌شده | خواندن | `abilities` |
| `document_slice` | بخشی از متن عمومی | خواندن | — |
| `draft_create` | ایجاد یک پیش‌نویس شخصی | تغییر | — |
| `draft_publish` | انتشار عمومی یک پیش‌نویس همین اتصال با تأیید مستقل | تغییر | — |
| `draft_revise` | ویرایش متن پیش‌نویس شخصی همین اتصال | تغییر | — |
| `elementor_edit` | ویرایش یک ابزارک المنتور | تغییر | `elementor` |
| `elementor_read` | اطلاعات محدود ابزارک‌های المنتور | خواندن | `elementor` |
| `elementor_widgets` | نام ابزارک‌های المنتور | خواندن | `elementor` |
| `fleet_cancel` | توقف مراحل بعدی گروه | تغییر | — |
| `fleet_continue` | درخواست مرحلهٔ بعد با بازبینی مستقل | تغییر | — |
| `fleet_progress` | پیگیری مرحلهٔ گروهی | خواندن | — |
| `fleet_request` | طرح تغییر تعداد مطالب در چند سایت | تغییر | — |
| `fleet_status` | بررسی اتصال حداکثر چهار سایت | خواندن | — |
| `get_ability_info` | اطلاعات عمومی یک قابلیت | خواندن | `abilities` |
| `get_page_html` | ساختار HTML متن عمومی بدون اسکریپت و ویژگی | خواندن | — |
| `install_theme` | نصب غیرفعال پوسته | تغییر | `independent_recovery` |
| `link_edit` | اصلاح یک پیوند داخلی | تغییر | — |
| `list_backups` | نسخه‌های بازگشت قابل درخواست | خواندن | — |
| `media_attach` | تغییر تصویر شاخص | تغییر | — |
| `media_detach` | برداشتن تصویر شاخص بدون حذف فایل | تغییر | — |
| `media_edit` | ویرایش متن و مشخصات تصویر | تغییر | — |
| `media_summary` | مشخصات تصاویر عمومی | خواندن | — |
| `member_read` | بررسی نقش کاربر با شناسه | خواندن | — |
| `member_role` | تغییر نقش کاربر غیرمدیر | تغییر | — |
| `operation_rollback` | بازگردانی یک تغییر تأییدشده | تغییر | — |
| `operation_status` | پیگیری با شناسهٔ درخواست | خواندن | — |
| `package_preflight` | بررسی پیش‌نیاز تغییر افزونه یا پوسته | خواندن | — |
| `package_update` | به‌روزرسانی بستهٔ تأییدشده | تغییر | `independent_recovery` |
| `php_draft_patch` | تغییر یک عبارت یکتا در پیش‌نویس PHP مجاز بدون اجرا یا انتشار | تغییر | — |
| `php_draft_request` | درخواست اجازهٔ مستمر خواندن و ویرایش متن فایل‌های مشخص قالب تا لغو مدیر | تغییر | — |
| `php_draft_slice` | خواندن بخش محدودی از پیش‌نویس PHP مجاز | خواندن | — |
| `php_project_batch` | ذخیرهٔ گروهی متن پروژهٔ تأییدشده بدون اجرا یا انتشار | تغییر | — |
| `php_project_request` | درخواست ایجاد و تغییر نام و حذف در پیش‌نویس فایل‌های مشخص قالب با تأیید مدیر | تغییر | — |
| `plugin_activate` | فعال کردن افزونه | تغییر | `independent_recovery` |
| `plugin_deactivate` | غیرفعال کردن افزونه | تغییر | `independent_recovery` |
| `plugin_install` | نصب غیرفعال افزونه | تغییر | `independent_recovery` |
| `plugin_inventory` | نسخه و وابستگی افزونه‌ها | خواندن | — |
| `plugin_uninstall` | حذف افزونهٔ غیرفعال | تغییر | `independent_recovery` |
| `post_editor_state` | متن پیش‌نویس همین اتصال یا وضعیت نوشتهٔ عمومی | خواندن | — |
| `post_revise` | ویرایش عنوان و چکیدهٔ عمومی | تغییر | — |
| `post_summary` | عنوان و چکیدهٔ نوشته یا برگهٔ عمومی | خواندن | — |
| `post_terms_patch` | تغییر دسته یا برچسب نوشته با شناسه‌های موجود | تغییر | — |
| `post_terms_state` | دسته‌ها و برچسب‌های قابل واگذاری به یک نوشته | خواندن | — |
| `read_content` | خواندن برگه و نوشتهٔ عمومی | خواندن | — |
| `recent_activity` | رسیدهای همین اتصال | خواندن | — |
| `redirect_list` | پیوندهای تغییر مسیر | خواندن | — |
| `redirect_save` | مدیریت یک تغییر مسیر داخلی | تغییر | — |
| `rest_routes` | مسیرهای عمومی هستهٔ وردپرس | خواندن | — |
| `role_create` | ساخت نقش محدود جدید | تغییر | — |
| `role_delete` | حذف نقش سفارشی خالی | تغییر | — |
| `role_patch` | ویرایش مجوزهای نقش خالی | تغییر | — |
| `roles_read` | نقش‌ها و توانایی‌های قابل واگذاری | خواندن | — |
| `seo_batch` | بازبینی سئوی حداکثر ۲۰ صفحه | خواندن | — |
| `seo_edit` | تغییر تنظیمات سئو | تغییر | `one_seo_provider` |
| `seo_read` | فیلدهای سئو و زبان | خواندن | — |
| `settings_patch` | تغییر تنظیمات نمایش و زمان وردپرس | تغییر | — |
| `settings_read` | تنظیمات نمایش وردپرس | خواندن | — |
| `shop_edit` | ویرایش قیمت عادی یک محصول یا تنوع | تغییر | `woocommerce` |
| `shop_read` | جزئیات محصول یا تنوع منتشرشده | خواندن | `woocommerce` |
| `site_info` | نسخه و نشانی سایت | خواندن | — |
| `site_inventory` | اجزای وردپرس | خواندن | — |
| `text_edit` | اصلاح یک متن یکتا | تغییر | — |
| `theme_delete` | حذف پوستهٔ غیرفعال | تغییر | `independent_recovery` |
| `theme_logo_set` | انتخاب لوگوی سایت از کتابخانهٔ رسانه | تغییر | `custom_logo` |
| `theme_logo_state` | بررسی لوگوی سایت و پوستهٔ فعال | خواندن | `custom_logo` |
| `theme_status` | پوسته‌های نصب‌شده و نسخه‌ها | خواندن | — |
| `translation_link` | پیوند دو نوشتهٔ مستقل به زبان‌های متفاوت در Polylang | تغییر | `polylang` |
| `upload_media` | بارگذاری تصویر کوچک بازکدگذاری‌شده در رسانه | تغییر | `image_decode` |

## تطبیق ابزارهای درگاه خصوصی

معادل‌های PHP در جدول فقط برای پیش‌نویس فایل‌های انتخابی قالب معتبرند. پیش از انتشار، بازبینی مدیر لازم است. عبارت «بدون مسیر عمومی متناظر» به این معناست که این مقایسه معادل تأییدشده‌ای در قرارداد عمومی پیدا نکرده است.

| نام خصوصی | عملیات عمومی مرتبط | دامنه |
|---|---|---|
| `activate_theme` | `activate_theme` | نیازمند بازیابی مستقل |
| `approval_readback` | `operation_status` | جایگزین برای بخشی از کاربرد |
| `approval_status` | `operation_status` | جایگزین برای بخشی از کاربرد |
| `audit_page` | `audit_page` | هم‌نام |
| `block_edit` | `block_edit` | هم‌نام |
| `capabilities` | `capabilities` | هم‌نام |
| `change_content` | `draft_create`، `text_edit` | جایگزین برای بخشی از کاربرد |
| `check_approval_status` | `operation_status` | جایگزین برای بخشی از کاربرد |
| `clone_theme` | — | بدون مسیر عمومی متناظر |
| `connection_status` | `connection_status` | هم‌نام |
| `connector_status` | `capabilities` | جایگزین برای بخشی از کاربرد |
| `content_types` | `content_types` | هم‌نام |
| `create_classic_theme` | — | بدون مسیر عمومی متناظر |
| `create_draft_theme` | — | بدون مسیر عمومی متناظر |
| `delete_draft_theme` | — | بدون مسیر عمومی متناظر |
| `delete_file` | — | بدون مسیر عمومی متناظر |
| `diagnose` | `diagnose` | هم‌نام |
| `discard_theme` | — | بدون مسیر عمومی متناظر |
| `discover_abilities` | `discover_abilities` | هم‌نام با دامنهٔ محدود |
| `document_slice` | `document_slice` | هم‌نام با دامنهٔ محدود |
| `draft_batch` | `php_project_batch` | فقط روی فایل‌های مجاز پروژه |
| `draft_delete` | `php_project_batch` | فقط روی فایل‌های مجاز پروژه |
| `draft_edit` | `php_project_batch` | فقط روی فایل‌های مجاز پروژه |
| `draft_list` | — | بدون مسیر عمومی متناظر |
| `draft_read` | `php_draft_slice` | فقط روی فایل‌های مجاز پروژه |
| `draft_write` | `php_project_batch` | فقط روی فایل‌های مجاز پروژه |
| `edit_file` | — | بدون مسیر عمومی متناظر |
| `elementor_edit` | `elementor_edit` | هم‌نام با دامنهٔ محدود |
| `elementor_layout` | — | بدون مسیر عمومی متناظر |
| `elementor_read` | `elementor_read` | هم‌نام با دامنهٔ محدود |
| `elementor_restore` | `operation_rollback` | جایگزین برای بخشی از کاربرد |
| `elementor_widgets` | `elementor_widgets` | هم‌نام |
| `extension_change` | — | بدون مسیر عمومی متناظر |
| `extension_read` | — | بدون مسیر عمومی متناظر |
| `fleet_cancel` | `fleet_cancel` | هم‌نام با دامنهٔ محدود |
| `fleet_continue` | `fleet_continue` | هم‌نام با دامنهٔ محدود |
| `fleet_progress` | `fleet_progress` | هم‌نام با دامنهٔ محدود |
| `fleet_request` | `fleet_request` | هم‌نام با دامنهٔ محدود |
| `fleet_status` | `fleet_status` | هم‌نام با دامنهٔ محدود |
| `flush_cache` | — | بدون مسیر عمومی متناظر |
| `get_ability_info` | `get_ability_info` | هم‌نام با دامنهٔ محدود |
| `get_file_outline` | — | بدون مسیر عمومی متناظر |
| `get_page_html` | `get_page_html` | هم‌نام با دامنهٔ محدود |
| `get_preview_url` | — | بدون مسیر عمومی متناظر |
| `host_cache_purge` | — | بدون مسیر عمومی متناظر |
| `host_db_restore` | — | بدون مسیر عمومی متناظر |
| `host_db_snapshot` | — | بدون مسیر عمومی متناظر |
| `host_deploy` | — | بدون مسیر عمومی متناظر |
| `host_health` | — | بدون مسیر عمومی متناظر |
| `host_history` | — | بدون مسیر عمومی متناظر |
| `host_inventory` | — | بدون مسیر عمومی متناظر |
| `host_restore` | — | بدون مسیر عمومی متناظر |
| `host_rollback` | — | بدون مسیر عمومی متناظر |
| `host_snapshot` | — | بدون مسیر عمومی متناظر |
| `host_status` | — | بدون مسیر عمومی متناظر |
| `import_image` | — | بدون مسیر عمومی متناظر |
| `install_theme` | `install_theme` | نیازمند بازیابی مستقل |
| `link_edit` | `link_edit` | هم‌نام |
| `list_backups` | `list_backups` | هم‌نام با دامنهٔ محدود |
| `list_files` | — | بدون مسیر عمومی متناظر |
| `load_skill` | — | بدون مسیر عمومی متناظر |
| `locate_source` | — | بدون مسیر عمومی متناظر |
| `maintenance` | — | بدون مسیر عمومی متناظر |
| `media_attach` | `media_attach` | هم‌نام |
| `media_edit` | `media_edit` | هم‌نام |
| `media_import` | — | بدون مسیر عمومی متناظر |
| `media_summary` | `media_summary` | هم‌نام |
| `media_webp` | — | بدون مسیر عمومی متناظر |
| `member_read` | `member_read` | هم‌نام با دامنهٔ محدود |
| `member_role` | `member_role` | هم‌نام |
| `memory_read` | — | بدون مسیر عمومی متناظر |
| `memory_write` | — | بدون مسیر عمومی متناظر |
| `package_update` | `package_update` | نیازمند بازیابی مستقل |
| `php_draft_patch` | `php_draft_patch` | هم‌نام |
| `php_draft_request` | `php_draft_request` | هم‌نام |
| `php_draft_slice` | `php_draft_slice` | هم‌نام |
| `plugin_patch` | — | بدون مسیر عمومی متناظر |
| `plugin_slice` | — | بدون مسیر عمومی متناظر |
| `publish_draft_theme` | — | بدون مسیر عمومی متناظر |
| `publish_theme` | — | بدون مسیر عمومی متناظر |
| `read_content` | `read_content` | هم‌نام |
| `read_file` | — | بدون مسیر عمومی متناظر |
| `read_slice` | — | بدون مسیر عمومی متناظر |
| `recent_activity` | `recent_activity` | هم‌نام با دامنهٔ محدود |
| `redirect_list` | `redirect_list` | هم‌نام |
| `redirect_save` | `redirect_save` | هم‌نام |
| `rest_api` | `read_content`، `draft_create` | جایگزین برای بخشی از کاربرد |
| `rest_routes` | `rest_routes` | هم‌نام با دامنهٔ محدود |
| `restore_file` | — | بدون مسیر عمومی متناظر |
| `restore_theme` | — | بدون مسیر عمومی متناظر |
| `result_page` | — | بدون مسیر عمومی متناظر |
| `run_ability` | — | بدون مسیر عمومی متناظر |
| `run_wp_cli` | `site_info`، `plugin_inventory`، `theme_status` | جایگزین برای بخشی از کاربرد |
| `save_skill` | — | بدون مسیر عمومی متناظر |
| `search_files` | — | بدون مسیر عمومی متناظر |
| `search_images` | — | بدون مسیر عمومی متناظر |
| `search_online` | — | بدون مسیر عمومی متناظر |
| `selective_patch` | — | بدون مسیر عمومی متناظر |
| `seo_edit` | `seo_edit` | هم‌نام |
| `seo_read` | `seo_read` | هم‌نام |
| `shop_edit` | `shop_edit` | هم‌نام با دامنهٔ محدود |
| `shop_read` | `shop_read` | هم‌نام با دامنهٔ محدود |
| `site_info` | `site_info` | هم‌نام |
| `site_inventory` | `site_inventory` | هم‌نام با دامنهٔ محدود |
| `snippet_list` | `custom_css_read` | جایگزین برای بخشی از کاربرد |
| `snippet_save` | `custom_css_patch` | جایگزین برای بخشی از کاربرد |
| `snippet_state` | — | بدون مسیر عمومی متناظر |
| `text_edit` | `text_edit` | هم‌نام |
| `theme_status` | `theme_status` | هم‌نام با دامنهٔ محدود |
| `translation_link` | `translation_link` | هم‌نام با دامنهٔ محدود |
| `undo_patch` | `operation_rollback` | جایگزین برای بخشی از کاربرد |
| `upload_media` | `upload_media` | هم‌نام با دامنهٔ محدود |
| `visual_check` | — | بدون مسیر عمومی متناظر |
| `write_file` | — | بدون مسیر عمومی متناظر |

[کد درگاه](../src) · [جدول قرارداد](v4-coverage.md) · [ویرایش پروژه](project-6.md)
