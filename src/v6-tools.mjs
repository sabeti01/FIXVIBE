// All of these names are separate grants. There is deliberately no dynamic
// forwarding to the private catalog or to a caller-supplied server.
export function extraTools({object:o,string:s,integer:i,choice,sha256,uuid,id,query,limit}){
 const result={}
 const row=(name,title,domain,schema,risk='R0',caps=[],deps=[])=>{
   if(Object.hasOwn(result,name))throw Error(name)
   result[name]={title,domain,schema,risk,caps,deps}
 }
 const path=s(240,'^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:[.][a-zA-Z0-9_-]+)*[.](css|txt)$')
 const slug=s(60,'^[a-z0-9_-]+$'),hash=s(64,'^(new|[a-f0-9]{64})$')
 const literal={...s(160),minLength:1},offset=i(1048576,0)
 const body={...s(24000),minLength:1},before={...s(4000),minLength:1},after=s(6000)
 const edit={path,sha256,before,after}
 const file=(name,title,schema,risk='R0',plugin=false)=>row(name,title,plugin?'plugins':'design',schema,risk,
   [plugin?'edit_plugins':'edit_themes'],[plugin?'approved_plugin_assets':'theme_assets'])
 file('list_files','فهرست صفحه‌بندی‌شدهٔ فایل‌های CSS و متنی پوسته',o({query,offset,limit},[]))
 file('read_file','خواندن فایل CSS یا متنی کوچک پوسته با هش',o({path}))
 file('read_slice','خواندن بخشی از فایل CSS یا متنی پوسته با کنترل نسخه',o({path,offset,sha256},['path']))
 file('get_file_outline','فهرست عنوان‌ها و بخش‌های فایل CSS یا متنی',o({path}))
 for(const [name,title] of [['locate_source','یافتن نخستین محل عبارت در دارایی‌های متنی'],['search_files','جست‌وجوی لفظی در CSS و متن پوسته']])
   file(name,title,o({query:literal,limit},['query']))
 file('write_file','پیشنهاد ذخیرهٔ فایل CSS یا متن با بازبینی مدیر',o({path,sha256:hash,content:body}),'R3')
 file('edit_file','پیشنهاد ویرایش یکتای متن یا CSS پوسته',o(edit),'R3')
 file('selective_patch','پیشنهاد تغییر موضعی یک عبارت یکتا در CSS یا متن',o({...edit,after:{...after,minLength:1}}),'R3')
 file('delete_file','حذف فایل کمکی fxv- با بررسی هش و تأیید مدیر',o({path,sha256}),'R3')
 file('restore_file','بازگردانی فایل متنی از رسید همین اتصال',o({original_id:uuid,sha256:hash}),'R3')
 file('plugin_slice','خواندن بخشی از دارایی متنی مجاز افزونه',o({slug,path,offset,sha256},['slug','path']),'R0',true)
 file('plugin_patch','پیشنهاد ویرایش دارایی متنی مجاز افزونه',o({slug,...edit}),'R3',true)
 const design=['edit_theme_options'],css=s(24000)
 row('create_draft_theme','ساخت پیش‌نویس CSS پوسته','design',o({css}),'R2',design)
 row('get_preview_url','پیوند پیش‌نمایش CSS برای مدیر همان نصب','design',o(),'R0',design)
 row('publish_draft_theme','انتشار CSS پیش‌نویس با کنترل هش','design',o({sha256}),'R3',design)
 row('delete_draft_theme','حذف پیش‌نویس CSS همین اتصال','design',o({sha256}),'R2',design)
 row('snippet_state','تغییر وضعیت قطعهٔ CSS مدیریت‌شده','design',o({slug,action:choice('enable','disable','delete'),sha256}),'R3',design)
 const draft={slug:s(20,'^fxv-[0-9a-f]{16}$'),version:sha256}
 const theme=(name,title,schema,caps,risk='R3')=>row(name,title,'design',schema,risk,caps,['theme_workspace'])
 theme('clone_theme','کپی جداگانهٔ پوستهٔ فعال',o(),['install_themes','edit_themes'])
 theme('create_classic_theme','ساخت پوستهٔ کلاسیک غیرفعال با قالب ثابت',o({title:s(80)}),['install_themes','edit_themes'])
 theme('draft_list','فهرست دارایی‌های متنی پیش‌نویس همین اتصال',o({slug:draft.slug,query,offset,limit},['slug']),['edit_themes'],'R0')
 theme('publish_theme','فعال‌سازی نسخهٔ بازبینی‌شدهٔ پوسته',o(draft),['switch_themes','edit_themes'])
 theme('discard_theme','حذف نسخهٔ منتشرنشدهٔ همین اتصال',o(draft),['delete_themes','edit_themes'])
 theme('restore_theme','بازگردانی پوستهٔ قبلی با بررسی نسخه',o({slug:s(150,'^[a-zA-Z0-9_.-]+$'),version:sha256}),['switch_themes','edit_themes'])
 row('elementor_layout','جابجایی چیدمان بخش‌های موجود المنتور','design',o({id,sha256,order:{type:'array',items:s(48,'^[a-zA-Z0-9_-]+$'),uniqueItems:true,minItems:2,maxItems:80}}),'R3',['edit_post'],['elementor'])
 row('memory_read','خواندن یادداشت‌های انتخابی سایت','system',o({query},[]))
 row('memory_write','ذخیرهٔ یادداشت‌های تأییدشدهٔ سایت','system',o({sha256,input:o(Object.fromEntries(['brand','language','fonts','protected','design','decisions'].map(k=>[k,s(1024)])),[],1)}),'R2')
 row('load_skill','خواندن راهنمای کاری متنی سایت','system',o({name:slug}))
 row('save_skill','ذخیرهٔ راهنمای متنی غیراجرایی','system',o({name:slug,content:s(4000),sha256:hash}),'R2')
 row('flush_cache','پاک‌سازی کش شیء وردپرس تک‌سایتی','system',o(),'R3',[],['single_site'])
 row('maintenance','بازسازی قواعد پیوند یا پاک‌سازی داده‌های منقضی','system',o({command:choice('rewrite flush','transient clean')}),'R3',[],['single_site'])
 row('result_page','ادامهٔ خواندن فایل متنی با شناسهٔ همین مجوز','system',o({path,handle:sha256,offset}),'R0',['edit_themes'],['theme_assets'])
 const external={resource:slug,id,value:s(500)}
 row('extension_read','خواندن فیلد مجاز از منبع ثبت‌شدهٔ افزونه','plugins',o({resource:slug,id}),'R0',[],['bound_extension'])
 row('extension_change','پیشنهاد تغییر یک فیلد ثبت‌شدهٔ افزونه','plugins',o({...external,sha256}),'R3',[],['bound_extension'])
 row('run_ability','اجرای قابلیت خواندنی ثبت‌شده با تأیید مدیر','system',o({resource:slug,id}),'R3',[],['bound_ability'])
 row('search_images','جست‌وجو در کتابخانهٔ تصاویر وردپرس','media',o({query,limit},['query']),'R0',['upload_files'])
 row('search_online','جست‌وجوی تصاویر دارای اطلاعات مجوز در ویکی‌مدیا','media',o({query:literal,limit},['query']),'R0',['upload_files'])
 row('import_image','درخواست ورود تصویر ویکی‌مدیا با ارجاع به منبع','media',o({title:s(220,'^File:[^|\\r\\n]+$'),alt:s(256)},['title']),'R3',['upload_files'],['image_decode'])
 row('media_import','ورود تصویر آماده‌شده و مجاز مدیر با شناسهٔ موقت','media',o({handle:s(96,'^[a-zA-Z0-9_-]{16,96}$'),alt:s(256)},['handle']),'R3',['upload_files'],['staged_image'])
 row('media_webp','ایجاد نسخهٔ WebP از تصویر رسانه با بررسی هش','media',o({id,sha256}),'R2',['upload_files'],['webp'])
 const target=s(64,'^[A-Za-z0-9_-]+$'),version=hash,snapshot=uuid
 for(const [n,title] of Object.entries({status:'وضعیت',inventory:'فهرست منابع',history:'سوابق',health:'سلامت'}))
   row('host_'+n,title+' سرویس مستقل هاست','system',o(),'R0',[],['bound_host'])
 for(const [n,title,input] of [
   ['snapshot','نسخهٔ پشتیبان فایل‌ها',{target,version}],['deploy','انتشار بستهٔ ثبت‌شده',{target,version,artifact:target}],
   ['restore','بازگردانی فایل‌ها',{target,version,snapshot}],['rollback','برگشت انتشار',{target,version,snapshot}],
   ['db_snapshot','پشتیبان پایگاه داده',{}],['db_restore','بازگردانی پایگاه داده',{version,snapshot}],['cache_purge','پاک‌سازی کش هاست',{}]
 ])row('host_'+n,title+' با سرویس مستقل','system',o(input),'R3',[],['bound_host'])
 row('visual_check','بررسی تصویری صفحهٔ ثبت‌شدهٔ سایت','design',o({page_id:target,phase:choice('before','after','rollback'),baseline_id:sha256},['page_id','phase']),'R3',[],['bound_qa'])
 return result
}
