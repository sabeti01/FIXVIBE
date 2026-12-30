# Public v4 · 6.0.0-rc.5

Availability is local to this build. A test ID identifies a required check, not a pass. Provider operations stay off until independent recovery is configured. The old profiles retain their original routes.

| Tool | Origin | v4 route | State | Risk | Consent | WordPress | Requirement or reason | کاربرد | Test |
|---|---|---|---|---|---|---|---|---|---|
| connection_status | central_extend | connection_status | supported | — | — | — | — | — | — |
| site_info | central_extend | site_info | supported | R0 | none | manage_options | — | نسخه و نشانی سایت | T03 |
| check_approval_status | central_extend | operation_status | replaced_by_typed_operation | — | — | — | — | — | — |
| approval_status | central_extend | operation_status | replaced_by_typed_operation | — | — | — | — | — | — |
| capabilities | central_extend | capabilities | supported | R0 | none | manage_options | — | بررسی دسترسی ابزارها | T03 |
| read_content | central_extend | read_content | supported | R0 | none | manage_options | — | خواندن برگه و نوشتهٔ عمومی | T25 |
| change_content | central_extend | draft_create, text_edit | replaced_by_typed_operation | — | — | — | — | — | — |
| audit_page | central_extend | audit_page | supported | R0 | none | manage_options | — | ارزیابی عنوان‌ها، پیوندها و تصاویر | T25 |
| get_page_html | central_extend | get_page_html | partial | R0 | none | manage_options | — | ساختار HTML متن عمومی بدون اسکریپت و ویژگی | T25 |
| content_types | central_extend | content_types | supported | R0 | none | manage_options | — | نوع‌های محتوای عمومی | T25 |
| elementor_read | central_extend | elementor_read | partial | R0 | none | manage_options, edit_post | elementor | اطلاعات محدود ابزارک‌های المنتور | T24 |
| elementor_edit | central_extend | elementor_edit | partial | R2 | review | manage_options, edit_post | elementor | ویرایش یک ابزارک المنتور | T24 |
| elementor_restore | central_extend | operation_rollback | replaced_by_typed_operation | — | — | — | — | — | — |
| elementor_widgets | central_extend | elementor_widgets | supported | R0 | none | manage_options | elementor | نام ابزارک‌های المنتور | T24 |
| link_edit | central_extend | link_edit | supported | R2 | review | manage_options, edit_post | — | اصلاح یک پیوند داخلی | T26 |
| document_slice | central_extend | document_slice | partial | R0 | none | manage_options, edit_post | — | بخشی از متن عمومی | T25 |
| block_edit | central_extend | block_edit | supported | R2 | review | manage_options, edit_post | — | ویرایش متن یک بلوک گوتنبرگ | T25 |
| text_edit | central_extend | text_edit | supported | R2 | review | manage_options, edit_post | — | اصلاح یک متن یکتا | T25 |
| upload_media | central_extend | upload_media | partial | R2 | review | manage_options, upload_files, delete_posts | image_decode | بارگذاری تصویر کوچک بازکدگذاری‌شده در رسانه | T28 |
| media_edit | central_extend | media_edit | supported | R2 | review | manage_options, upload_files, edit_post | — | ویرایش متن و مشخصات تصویر | T28 |
| media_summary | central_extend | media_summary | supported | R0 | none | manage_options, upload_files | — | مشخصات تصاویر عمومی | T28 |
| media_webp | central_extend | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| media_attach | central_extend | media_attach | supported | R2 | review | manage_options, upload_files, edit_post | — | تغییر تصویر شاخص | T28 |
| seo_read | central_extend | seo_read | supported | R0 | none | manage_options, edit_post | — | فیلدهای سئو و زبان | T26 |
| seo_edit | central_extend | seo_edit | supported | R2 | review | manage_options, edit_post | one_seo_provider | تغییر تنظیمات سئو | T26 |
| shop_read | central_extend | shop_read | partial | R0 | none | manage_options, manage_woocommerce | woocommerce | جزئیات محصول یا تنوع منتشرشده | T29 |
| shop_edit | central_extend | shop_edit | partial | R2 | review | manage_options, manage_woocommerce | woocommerce | ویرایش قیمت عادی یک محصول یا تنوع | T29 |
| redirect_list | central_extend | redirect_list | supported | R0 | none | manage_options | — | پیوندهای تغییر مسیر | T27 |
| redirect_save | central_extend | redirect_save | supported | R2 | review | manage_options | — | مدیریت یک تغییر مسیر داخلی | T27 |
| translation_link | central_extend | translation_link | partial | R2 | review | manage_options, edit_post | polylang | پیوند دو نوشتهٔ مستقل به زبان‌های متفاوت در Polylang | T26 |
| snippet_list | central_extend | custom_css_read | replaced_by_typed_operation | — | — | — | — | — | — |
| snippet_save | central_extend | custom_css_patch | replaced_by_typed_operation | — | — | — | — | — | — |
| snippet_state | central_extend | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| run_wp_cli | central_extend | site_info, plugin_inventory, theme_status | replaced_by_typed_operation | — | — | — | — | — | — |
| flush_cache | central_extend | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| rest_routes | central_extend | rest_routes | partial | R0 | none | manage_options | — | مسیرهای عمومی هستهٔ وردپرس | T03 |
| maintenance | central_extend | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| site_inventory | wordpress_adapter | site_inventory | partial | R0 | none | manage_options | — | اجزای وردپرس | T03 |
| connector_status | wordpress_adapter | capabilities | replaced_by_typed_operation | — | — | — | — | — | — |
| elementor_layout | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| search_images | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| search_online | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| import_image | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| media_import | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| member_read | wordpress_adapter | member_read | partial | R0 | none | manage_options, list_users | — | بررسی نقش کاربر با شناسه | T21 |
| member_role | wordpress_adapter | member_role | supported | R3 | reauth | manage_options, list_users, promote_users, edit_users | — | تغییر نقش کاربر غیرمدیر | T18, T21 |
| list_files | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| read_file | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| search_files | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| get_file_outline | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| write_file | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| edit_file | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| delete_file | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| activate_theme | wordpress_adapter | activate_theme | requires_service | R3 | reauth | manage_options, switch_themes | independent_provider_required | فعال کردن پوسته | T19, T20 |
| create_draft_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| get_preview_url | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| publish_draft_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| delete_draft_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| clone_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| create_classic_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| theme_status | wordpress_adapter | theme_status | partial | R0 | none | manage_options, edit_theme_options | — | پوسته‌های نصب‌شده و نسخه‌ها | T24 |
| draft_list | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| draft_read | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| draft_write | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| draft_edit | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| draft_delete | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| publish_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| restore_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| discard_theme | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| list_backups | wordpress_adapter | list_backups | partial | R0 | none | manage_options | — | نسخه‌های بازگشت قابل درخواست | T03 |
| restore_file | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| install_theme | wordpress_adapter | install_theme | requires_service | R3 | reauth | manage_options, install_themes | independent_provider_required | نصب غیرفعال پوسته | T19, T20 |
| read_slice | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| selective_patch | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| undo_patch | wordpress_adapter | operation_rollback | replaced_by_typed_operation | — | — | — | — | — | — |
| discover_abilities | wordpress_adapter | discover_abilities | partial | R0 | none | manage_options | abilities | شناسهٔ قابلیت‌های عمومی ثبت‌شده | T03 |
| get_ability_info | wordpress_adapter | get_ability_info | partial | R0 | none | manage_options | abilities | اطلاعات عمومی یک قابلیت | T03 |
| run_ability | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| load_skill | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| save_skill | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| rest_api | wordpress_adapter | read_content, draft_create | replaced_by_typed_operation | — | — | — | — | — | — |
| package_update | wordpress_adapter | package_update | requires_service | R3 | reauth | manage_options | independent_provider_required | به‌روزرسانی بستهٔ تأییدشده | T19, T20 |
| extension_read | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| extension_change | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| memory_read | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| memory_write | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| plugin_slice | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| plugin_patch | wordpress_adapter | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| diagnose | gateway_composite | diagnose | supported | R0 | none | manage_options | — | وضعیت نصب و سازگاری وردپرس | T03 |
| approval_readback | gateway_composite | operation_status | replaced_by_typed_operation | — | — | — | — | — | — |
| result_page | gateway_composite | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| recent_activity | gateway_composite | recent_activity | partial | R0 | none | manage_options | — | رسیدهای همین اتصال | T03 |
| locate_source | gateway_composite | — | blocked | — | — | — | no_reviewed_public_adapter | — | — |
| fleet_status | fleet_coordinator | fleet_status | partial | R0 | none | manage_options | — | بررسی اتصال حداکثر چهار سایت | T31 |
| fleet_request | fleet_coordinator | fleet_request | partial | R2 | review | manage_options | — | طرح تغییر تعداد مطالب در چند سایت | T31 |
| fleet_progress | fleet_coordinator | fleet_progress | partial | R0 | none | manage_options | — | پیگیری مرحلهٔ گروهی | T31 |
| fleet_continue | fleet_coordinator | fleet_continue | partial | R2 | review | manage_options | — | درخواست مرحلهٔ بعد با بازبینی مستقل | T31 |
| fleet_cancel | fleet_coordinator | fleet_cancel | partial | R2 | review | manage_options | — | توقف مراحل بعدی گروه | T31 |
| host_status | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_inventory | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_history | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_health | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_snapshot | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_restore | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_deploy | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_rollback | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_db_snapshot | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_db_restore | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| host_cache_purge | host_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| visual_check | visual_provider | — | requires_service | — | — | — | independent_provider_required | — | — |
| post_summary | new | post_summary | supported | R0 | none | manage_options, edit_post | — | عنوان و چکیدهٔ نوشته یا برگهٔ عمومی | T25 |
| plugin_inventory | new | plugin_inventory | supported | R0 | none | manage_options, activate_plugins | — | نسخه و وابستگی افزونه‌ها | T03 |
| settings_read | new | settings_read | supported | R0 | none | manage_options | — | تنظیمات نمایش وردپرس | T03 |
| roles_read | new | roles_read | supported | R0 | none | manage_options, list_users, promote_users | — | نقش‌ها و توانایی‌های قابل واگذاری | T21 |
| comment_state | new | comment_state | supported | R0 | none | manage_options, moderate_comments | — | وضعیت تأیید دیدگاه | T03 |
| custom_css_read | new | custom_css_read | supported | R0 | none | manage_options, edit_theme_options, edit_css | — | قواعد ظاهری مدیریت‌شده | T24 |
| operation_status | new | operation_status | supported | R0 | none | manage_options | — | پیگیری با شناسهٔ درخواست | T12, T13 |
| package_preflight | new | package_preflight | supported | R0 | none | manage_options | — | بررسی پیش‌نیاز تغییر افزونه یا پوسته | T03 |
| seo_batch | new | seo_batch | supported | R0 | none | manage_options, edit_post | — | بازبینی سئوی حداکثر ۲۰ صفحه | T26 |
| post_editor_state | new | post_editor_state | supported | R0 | none | manage_options, edit_post | — | متن پیش‌نویس همین اتصال یا وضعیت نوشتهٔ عمومی | T25 |
| draft_revise | new | draft_revise | supported | R2 | review | manage_options, edit_post | — | ویرایش متن پیش‌نویس شخصی همین اتصال | T25 |
| draft_publish | new | draft_publish | supported | R3 | reauth | manage_options, edit_post | — | انتشار عمومی یک پیش‌نویس همین اتصال با تأیید مستقل | T25 |
| post_terms_state | new | post_terms_state | supported | R0 | none | manage_options, edit_post | — | دسته‌ها و برچسب‌های قابل واگذاری به یک نوشته | T25 |
| post_terms_patch | new | post_terms_patch | supported | R2 | review | manage_options, edit_post | — | تغییر دسته یا برچسب نوشته با شناسه‌های موجود | T25 |
| theme_logo_state | new | theme_logo_state | supported | R0 | none | manage_options, edit_theme_options, upload_files | custom_logo | بررسی لوگوی سایت و پوستهٔ فعال | T24 |
| theme_logo_set | new | theme_logo_set | supported | R2 | review | manage_options, edit_theme_options, upload_files | custom_logo | انتخاب لوگوی سایت از کتابخانهٔ رسانه | T24 |
| media_detach | new | media_detach | supported | R2 | review | manage_options, upload_files, edit_post | — | برداشتن تصویر شاخص بدون حذف فایل | T28 |
| custom_css_remove | new | custom_css_remove | supported | R2 | review | manage_options, edit_css, edit_theme_options | — | حذف یک قاعدهٔ ظاهری مدیریت‌شده | T24 |
| comment_moderate | new | comment_moderate | supported | R2 | review | manage_options, moderate_comments | — | تأیید یا بازگرداندن یک دیدگاه به صف بررسی | T03 |
| draft_create | new | draft_create | supported | R1 | review_or_explicit_direct | manage_options, edit_posts | — | ایجاد یک پیش‌نویس شخصی | T17 |
| role_create | new | role_create | supported | R3 | reauth | manage_options, list_users, promote_users, edit_users | — | ساخت نقش محدود جدید | T21 |
| role_patch | new | role_patch | supported | R3 | reauth | manage_options, list_users, promote_users, edit_users | — | ویرایش مجوزهای نقش خالی | T21 |
| role_delete | new | role_delete | supported | R3 | reauth | manage_options, list_users, promote_users, edit_users | — | حذف نقش سفارشی خالی | T21 |
| settings_patch | new | settings_patch | supported | R2 | review | manage_options | — | تغییر تنظیمات نمایش و زمان وردپرس | T03 |
| custom_css_patch | new | custom_css_patch | supported | R2 | review | manage_options, edit_css, edit_theme_options | — | ویرایش ظاهر یک کلاس یا شناسه در پوسته | T22 |
| post_revise | new | post_revise | supported | R2 | review | manage_options, edit_post | — | ویرایش عنوان و چکیدهٔ عمومی | T25 |
| operation_rollback | new | operation_rollback | supported | R3 | reauth | manage_options | — | بازگردانی یک تغییر تأییدشده | T15, T16 |
| plugin_activate | new | plugin_activate | requires_service | R3 | reauth | manage_options, activate_plugins | independent_provider_required | فعال کردن افزونه | T19, T20 |
| plugin_deactivate | new | plugin_deactivate | requires_service | R3 | reauth | manage_options, activate_plugins | independent_provider_required | غیرفعال کردن افزونه | T19, T20 |
| plugin_install | new | plugin_install | requires_service | R3 | reauth | manage_options, install_plugins | independent_provider_required | نصب غیرفعال افزونه | T19, T20 |
| plugin_uninstall | new | plugin_uninstall | requires_service | R3 | reauth | manage_options, delete_plugins | independent_provider_required | حذف افزونهٔ غیرفعال | T19, T20 |
| theme_delete | new | theme_delete | requires_service | R3 | reauth | manage_options, delete_themes | independent_provider_required | حذف پوستهٔ غیرفعال | T19, T20 |
| php_draft_request | new | php_draft_request | supported | R2 | review | manage_options, edit_themes, install_themes, switch_themes, delete_themes | — | درخواست اجازهٔ مستمر خواندن و ویرایش متن فایل‌های مشخص قالب تا لغو مدیر | T60 |
| php_draft_slice | new | php_draft_slice | supported | R0 | none | manage_options, edit_themes, install_themes, switch_themes, delete_themes | — | خواندن بخش محدودی از پیش‌نویس PHP مجاز | T60 |
| php_draft_patch | new | php_draft_patch | supported | R2 | explicit_workspace | manage_options, edit_themes, install_themes, switch_themes, delete_themes | — | تغییر یک عبارت یکتا در پیش‌نویس PHP مجاز بدون اجرا یا انتشار | T60 |
| php_project_request | new | php_project_request | supported | R2 | review | manage_options, edit_themes, install_themes, switch_themes, delete_themes | — | درخواست ایجاد و تغییر نام و حذف در پیش‌نویس فایل‌های مشخص قالب با تأیید مدیر | T61 |
| php_project_batch | new | php_project_batch | supported | R2 | explicit_workspace | manage_options, edit_themes, install_themes, switch_themes, delete_themes | — | ذخیرهٔ گروهی متن پروژهٔ تأییدشده بدون اجرا یا انتشار | T61 |
