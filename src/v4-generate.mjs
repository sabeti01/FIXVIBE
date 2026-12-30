import fs from 'node:fs'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import plan from './v4-plan.json' with {type:'json'}
import actions from './v4-actions.json' with {type:'json'}
import pkg from '../package.json' with {type:'json'}
import {routines,editorial} from './v7-routines.js'
import {extraTools} from './v6-tools.mjs'

const string=(maxLength=256,pattern)=>({type:'string',maxLength,...(pattern?{pattern}:{})})
const integer=(maximum=2147483647,minimum=1)=>({type:'integer',minimum,maximum})
const choice=(...values)=>({type:'string',enum:values})
const object=(properties={},required=Object.keys(properties),minProperties=0)=>({type:'object',properties,required,additionalProperties:false,minProperties})
const id=integer(),sha256=string(64,'^[0-9a-f]{64}$'),uuid=string(36,'^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$')
const query=string(180),limit=integer(20),offset=integer(10000,0),path=string(1024)
const menu=['language','theme','builders','dependencies','types']
const reads={
 post_summary:['عنوان و چکیدهٔ نوشته یا برگهٔ عمومی',object({id}),['edit_post']],
 recent_activity:['رسیدهای همین اتصال',object({offset,limit},[])],
 list_backups:['نسخه‌های بازگشت قابل درخواست',object({offset,limit},[])],
 rest_routes:['مسیرهای عمومی هستهٔ وردپرس'],
 discover_abilities:['شناسهٔ قابلیت‌های عمومی ثبت‌شده'],
 get_ability_info:['اطلاعات عمومی یک قابلیت',object({name:string(90,'^[a-z0-9_-]+/[a-z0-9_-]+$')})],
 get_page_html:['ساختار HTML متن عمومی بدون اسکریپت و ویژگی',object({id})],
 site_info:['نسخه و نشانی سایت'],capabilities:['بررسی دسترسی ابزارها',object({query},[])],
 diagnose:['وضعیت نصب و سازگاری وردپرس'],
 read_content:['خواندن برگه و نوشتهٔ عمومی',object({route:string(64,'^/wp/v2/(posts|pages)(/[1-9][0-9]{0,17})?$'),params:object({page:integer(10000),per_page:limit,search:query},[])},['route'])],
 audit_page:['ارزیابی عنوان‌ها، پیوندها و تصاویر',object({id})],
 content_types:['نوع‌های محتوای عمومی'],site_inventory:['اجزای وردپرس',object({input:object({fields:{type:'array',items:choice(...menu),minItems:1,maxItems:5,uniqueItems:true},limit,cursor:offset},[])},[])],
 plugin_inventory:['نسخه و وابستگی افزونه‌ها',object({offset,limit},[]),['activate_plugins']],
 theme_status:['پوسته‌های نصب‌شده و نسخه‌ها',object({offset,limit},[]),['edit_theme_options']],
 settings_read:['تنظیمات نمایش وردپرس'],roles_read:['نقش‌ها و توانایی‌های قابل واگذاری',object(),['list_users','promote_users']],
 member_read:['بررسی نقش کاربر با شناسه',object({id}),['list_users']],
 comment_state:['وضعیت تأیید دیدگاه',object({id}),['moderate_comments']],
 custom_css_read:['قواعد ظاهری مدیریت‌شده',object(),['edit_theme_options','edit_css']],
 document_slice:['بخشی از متن عمومی',object({id,input:object({kind:choice('text','blocks'),query,start:integer(100000),limit:integer(80)},[])},['id']),['edit_post']],
 seo_read:['فیلدهای سئو و زبان',object({id}),['edit_post']],
 media_summary:['مشخصات تصاویر عمومی',object({query,limit},['query']),['upload_files']],
 redirect_list:['پیوندهای تغییر مسیر',object({query,input:object({offset,limit:integer(50)},[])},[])],
 elementor_read:['اطلاعات محدود ابزارک‌های المنتور',object({id}),['edit_post']],
 elementor_widgets:['نام ابزارک‌های المنتور'],shop_read:['جزئیات محصول یا تنوع منتشرشده',object({kind:choice('product'),id}),['manage_woocommerce']],
 operation_status:['پیگیری با شناسهٔ درخواست',object({original_id:uuid})],
 package_preflight:['بررسی پیش‌نیاز تغییر افزونه یا پوسته',object({kind:choice('plugin','theme'),slug:string(160),action:choice('activate','deactivate','update','delete','install')})],
 seo_batch:['بازبینی سئوی حداکثر ۲۰ صفحه',object({ids:{type:'array',items:id,minItems:1,maxItems:20,uniqueItems:true}}),['edit_post']]
}
const fields=names=>Object.fromEntries(names.split(' ').map(k=>[k,string(2000)]))
const fragment={id,sha256,before:string(8000),after:string(8000)}
const shapes={
 member_role:object({id,sha256,role:string(36,'^[a-z][a-z0-9_]{1,35}$')}),
 text_edit:object(fragment),link_edit:object({...fragment,anchor:string(400)}),block_edit:object({...fragment,path:string(72,'^[0-9]+(?:[.][0-9]+)*$')}),
 redirect_save:object({path,target:string(1024),sha256,input:object({status:{type:'integer',enum:[301,302,307,308,410]}})},['path','target','sha256']),
 media_attach:object({id,sha256,input:object({post_id:id,previous_id:integer(2147483647,0)})}),
 media_edit:object({id,sha256,input:object(fields('alt title caption'),[],1)}),
 seo_edit:object({id,sha256,input:object(fields('title description focus_keyword canonical robots og_title og_description twitter_title twitter_description twitter_use_facebook'),[],1)}),
 elementor_edit:object({id,sha256,element:string(48),input:object({...fields('title text title_color text_color align align_tablet align_mobile'),link:object({url:string(2048)})},[],1)})
}
const extra={
 post_revise:{title:'ویرایش عنوان و چکیدهٔ عمومی',risk:'R2',caps:['edit_post'],schema:object({id,sha256,input:object({title:{...string(200),minLength:1},excerpt:string(1000)},[],1)})},
 operation_rollback:{title:'بازگردانی یک تغییر تأییدشده',risk:'R3',schema:object({original_id:uuid})},
 shop_edit:{title:'ویرایش قیمت عادی یک محصول یا تنوع',risk:'R2',caps:['manage_woocommerce'],schema:object({kind:choice('product'),id,sha256,input:object({regular_price:string(16,'^[0-9]{1,10}(?:[.][0-9]{1,4})?$')})})}
}
const sites={type:'array',items:{type:'string',minLength:1,maxLength:512},uniqueItems:true,minItems:1,maxItems:4}
const fleet={
 fleet_status:{title:'بررسی اتصال حداکثر چهار سایت',risk:'R0',schema:object({sites})},
 fleet_request:{title:'طرح تغییر تعداد مطالب در چند سایت',risk:'R2',schema:object({sites:{...sites,minItems:2},posts_per_page:integer(100),request_id:uuid})},
 fleet_progress:{title:'پیگیری مرحلهٔ گروهی',risk:'R0',schema:object({job_id:uuid})},
 fleet_continue:{title:'درخواست مرحلهٔ بعد با بازبینی مستقل',risk:'R2',schema:object({job_id:uuid,request_id:uuid,step:integer(7)})},
 fleet_cancel:{title:'توقف مراحل بعدی گروه',risk:'R2',schema:object({job_id:uuid,request_id:uuid})}
}
for(const [tool,title,cap] of [['plugin_activate','فعال کردن افزونه','activate_plugins'],['plugin_deactivate','غیرفعال کردن افزونه','activate_plugins'],['activate_theme','فعال کردن پوسته','switch_themes'],['package_update','به‌روزرسانی بستهٔ تأییدشده','manage_options'],['plugin_install','نصب غیرفعال افزونه','install_plugins'],['install_theme','نصب غیرفعال پوسته','install_themes'],['plugin_uninstall','حذف افزونهٔ غیرفعال','delete_plugins'],['theme_delete','حذف پوستهٔ غیرفعال','delete_themes']]){
 extra[tool]={title,risk:'R3',caps:[cap],schema:object({slug:string(160),sha256,...(tool==='package_update'?{kind:choice('theme','plugin')}:{})}),provider:true}
}
const groups=Object.entries(plan.inventory).flatMap(([route,names])=>names.map(name=>[name,route]))
const routes=new Map(groups)
assert.equal(groups.length,110)
assert.equal(routes.size,110)
const byDomain=name=>/^member|^role/.test(name)?'users':/^plugin|^package|^install_plugin/.test(name)?'plugins':/theme|css|elementor/.test(name)?'design':/seo|redirect|link/.test(name)?'seo':/^media/.test(name)?'media':/^shop/.test(name)?'shop':/^post_|draft|text_|block|content|page|document/.test(name)?'content':'system'
const themePhp=string(512,'^(?:[a-zA-Z0-9_-]+/)*[a-zA-Z0-9_-]+(?:\\.[a-zA-Z0-9_-]+)*\\.php$')
const phpCaps=['edit_themes','install_themes','switch_themes','delete_themes']
const fileList={type:'array',items:themePhp,maxItems:32,uniqueItems:true}
const change=object({op:choice('write','edit','rename','delete'),path:themePhp,to:themePhp,
 sha256:string(64,'^(?:new|[0-9a-f]{64})$'),content:string(48000),before:string(12000),after:string(24000)},['op','path','sha256'])
const projects={
 php_project_request:{title:'درخواست ایجاد و تغییر نام و حذف در پیش‌نویس فایل‌های مشخص قالب با تأیید مدیر',risk:'R2',caps:phpCaps,
  schema:object({existing:{...fileList,minItems:1},create:fileList,remove:fileList})},
 php_project_batch:{title:'ذخیرهٔ گروهی متن پروژهٔ تأییدشده بدون اجرا یا انتشار',risk:'R2',caps:phpCaps,
  schema:object({slug:string(28,'^php-[a-f0-9]{24}$'),revision:string(32,'^[0-9a-f]{32}$'),changes:{type:'array',items:change,minItems:1,maxItems:32}})}
}
const drafts={
 php_draft_request:{title:'درخواست اجازهٔ مستمر خواندن و ویرایش متن فایل‌های مشخص قالب تا لغو مدیر',risk:'R2',caps:phpCaps,schema:object({paths:{type:'array',items:themePhp,minItems:1,maxItems:32,uniqueItems:true}})},
 php_draft_slice:{title:'خواندن بخش محدودی از پیش‌نویس PHP مجاز',risk:'R0',caps:phpCaps,schema:object({path:themePhp,offset:integer(2097152,0),sha256},['path'])},
 php_draft_patch:{title:'تغییر یک عبارت یکتا در پیش‌نویس PHP مجاز بدون اجرا یا انتشار',risk:'R2',caps:phpCaps,schema:object({path:themePhp,slug:string(28,'^php-[a-f0-9]{24}$'),sha256,before:{...string(12000),minLength:1},after:string(24000)})}
}
const all={...Object.fromEntries(Object.entries(reads).map(([name,[title,schema=object(),caps]])=>[name,{title,schema,caps,risk:'R0'}])),...actions,...extra,...fleet,...drafts}
Object.assign(all,projects)
const expansion=extraTools({object,string,integer,choice,sha256,uuid,id,query,limit})
assert.equal(Object.keys(expansion).length,52)
for(const name of Object.keys(expansion))assert(!Object.hasOwn(all,name),name)
Object.assign(all,expansion)
const changes7={
 editorial_state:{title:'وضعیت تصویر شاخص، متن جایگزین و توضیح سئو پیش از ویرایش',risk:'R0',caps:['edit_post','upload_files'],schema:object({id,image_id:id})},
 editorial_update:{title:'تصویر شاخص و متن جایگزین و توضیح سئو در یک درخواست قابل بازگشت',risk:'R2',caps:['edit_post','upload_files'],schema:object({id,sha256,input:object({image_id:id,alt:string(450),description:string(600)})})}
}
Object.assign(all,changes7)
const host8=Object.fromEntries(Object.entries({
 host_wp_core:'خواندن نسخهٔ واقعی هسته با WP-CLI',
 host_wp_plugins:'فهرست افزونه‌ها و نسخه‌های نصب‌شده با WP-CLI',
 host_wp_themes:'فهرست قالب‌ها و نسخه‌های نصب‌شده با WP-CLI',
 host_wp_counts:'شمارش نوشته‌های منتشرشده با WP-CLI',
 host_wp_cache_flush:'درخواست پاک‌سازی کش اشیای اختصاصی با تأیید اپراتور هاست'
}).map(([name,title])=>[name,{title,risk:name==='host_wp_cache_flush'?'R3':'R0',schema:object({})}]))
for(const name of Object.keys(host8))assert(!Object.hasOwn(all,name))
Object.assign(all,host8)
const registry={}
for(const [name,row] of Object.entries(all)){
 const {title,risk,caps=['manage_options'],schema=shapes[name]}=row
 assert(schema&&title&&['R0','R1','R2','R3'].includes(risk),name)
 const write=risk!=='R0',domain=byDomain(name),provider=!!row.provider
 const deps=provider?['independent_recovery']:name.startsWith('shop_')?['woocommerce']:name.startsWith('elementor_')?['elementor']:name==='seo_edit'?['one_seo_provider']:name==='translation_link'?['polylang']:['discover_abilities','get_ability_info'].includes(name)?['abilities']:[]
 if(name==='upload_media')deps.push('image_decode')
 if(name.startsWith('theme_logo_'))deps.push('custom_logo')
 const tests=provider?['T19','T20']:({draft_create:['T17'],operation_status:['T12','T13'],operation_rollback:['T15','T16'],member_role:['T18','T21'],custom_css_patch:['T22'],upload_media:['T28'],redirect_list:['T27'],redirect_save:['T27']}[name]||[domain==='shop'?'T29':domain==='users'?'T21':domain==='seo'?'T26':domain==='media'?'T28':domain==='content'?'T25':domain==='design'?'T24':'T03'])
 registry[name]={id:name,canonical_action:name,aliases:[],version:4,domain,route:'public_v4',schema_in:schema,
  schema_out:write?'operation_receipt':'bounded_projection',target_selector:Object.keys(schema.properties).filter(k=>['id','other_id','path','slug','original_id','selector','route','ids'].includes(k)),
  required_wp_caps:[...new Set(['manage_options',...caps])],field_mask:Object.keys(schema.properties.input?.properties||schema.properties),site_scope:'installation',grant_scope:name,min_risk:risk,risk_escalators:write?['public','permissions','external_hooks']:[],
  direct_allowed:name==='draft_create'&&risk==='R1',approval:!write?'none':risk==='R3'?'reauth':risk==='R1'?'review_or_explicit_direct':'review',
  backup_strategy:!write?'none':provider?'independent':name==='draft_create'?'compensation':'encrypted_snapshot',precondition:write?'plan_hash_and_live_grant':'live_policy',
  executor:provider?'recovery_adapter':write?'ledger':'projection',readback:write?'fresh_state':'response',health_check:provider?'external_probe':'wordpress',
  rollback_strategy:write?(provider?'independent_recovery':name==='operation_rollback'?'none':'guarded_restore'):'none',sensitivity:domain==='users'?'restricted':'site',
  redaction:'allowlist',prerequisites:deps,disabled_reason:null,quota:write?12:90,ttl:write?(risk==='R3'?300:900):0,
  audit_fields:['operation_id','status','action','risk'],example_fa:title,tests,owner_module:provider||name.startsWith('shop_')?'v4-packages':write?'v4-ledger':'v4-public'}
 if(fleet[name])Object.assign(registry[name],{executor:'fleet_coordinator',owner_module:'v4-fleet',site_scope:'explicit_sites',tests:['T31'],prerequisites:[],target_selector:[name==='fleet_status'||name==='fleet_request'?'sites':'job_id']})
 if(drafts[name])Object.assign(registry[name],{domain:'design',sensitivity:'restricted',owner_module:'v6-drafts',tests:['T60'],rollback_strategy:'none',approval:name==='php_draft_patch'?'explicit_workspace':write?'review':'none'})
 if(projects[name])Object.assign(registry[name],{domain:'design',sensitivity:'restricted',owner_module:'v6-project',tests:['T61'],rollback_strategy:'none',approval:name==='php_project_batch'?'explicit_workspace':'review'})
 if(expansion[name])Object.assign(registry[name],{domain:row.domain,prerequisites:row.deps,owner_module:'v6-tools',tests:['T62'],
   sensitivity:'restricted',rollback_strategy:'none',backup_strategy:write?'encrypted_plan':'none',quota:null})
 if(host8[name])Object.assign(registry[name],{domain:'system',tests:['T80'],prerequisites:['bound_host'],owner_module:'v8-host',
   sensitivity:'restricted',rollback_strategy:'none',backup_strategy:write?'encrypted_plan':'none',quota:null})
 if(changes7[name])Object.assign(registry[name],{domain:'content',tests:['T70'],prerequisites:['one_seo_provider'],owner_module:'v7-editorial',quota:null})
 for(const key of plan.required_registry_fields)assert(Object.hasOwn(registry[name],key),key)
}
const replacements={connector_status:'capabilities',approval_status:'operation_status',check_approval_status:'operation_status',change_content:'draft_create, text_edit',rest_api:'read_content, draft_create',elementor_restore:'operation_rollback',snippet_list:'custom_css_read',snippet_save:'custom_css_patch',run_wp_cli:'site_info, plugin_inventory, theme_status',approval_readback:'operation_status',undo_patch:'operation_rollback'}
const rows=[...new Set([...routes.keys(),...Object.keys(registry)])].map(name=>{
 const route=routes.get(name)||'new',row=registry[name]
 const service=(route.endsWith('_provider')&&(!row||row.prerequisites.some(d=>d.startsWith('bound_'))))||row?.executor==='recovery_adapter'
 const status=service?'requires_service':name==='connection_status'?'supported':row?(fleet[name]||['theme_status','site_inventory','shop_read','shop_edit','document_slice','member_read','elementor_read','elementor_edit','recent_activity','list_backups','rest_routes','discover_abilities','get_ability_info','get_page_html','translation_link','upload_media'].includes(name)?'partial':'supported'):replacements[name]?'replaced_by_typed_operation':'blocked'
 const reason=service?'independent_provider_required':status==='blocked'?(route==='fleet_coordinator'?'fleet_disabled':'no_reviewed_public_adapter'):null
 return {name,route,status:expansion[name]&&!service?'partial':status,replacement:row||name==='connection_status'?name:replacements[name]||null,reason}
})
const data=JSON.stringify(registry)
const revision=createHash('sha256').update(data).digest('hex')
const previous='7ca86c3cc731c96efc4498f9413eab4f5bb75976d2ab566b9369df8031d466b7'
// Accept an older contract only when its original schema is byte-for-byte unchanged.
const classic='08d1a17a19ddc94230ce373180f3e748455c0c5dce9944720dafcfdcfd07d6d7'
const subset=exclude=>createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(registry).filter(([k])=>!exclude[k])))).digest('hex')
const rc5='1928e37d38c15f390ce9b52aa30fc6a48b1c16dd2ca529755b23d1c0ea56e836'
const rc6='d4a6bedbf0e5dc42de312c1272b02d6ac9923cae10e60fe8b5e9de1dfeaef6b5'
const rc7='bf2e9aba6704c4c2f447909e25593ada0a7dd7812bd16718e15875abf62841f6'
assert.equal(subset(host8),rc7)
assert.equal(subset({...changes7,...host8}),rc6)
assert.equal(subset({...drafts,...projects,...expansion,...changes7,...host8}),previous)
assert.equal(subset({...projects,...expansion,...changes7,...host8}),classic)
assert.equal(subset({...expansion,...changes7,...host8}),rc5)
const emit=(p,s)=>fs.writeFileSync(p,s+'\n')
emit('src/v4-catalog.js','// Generated by src/v4-generate.mjs\nexport const revision='+JSON.stringify(revision)+'\nexport const registry='+data+'\nexport const previous='+JSON.stringify(previous)+'\nexport const classic='+JSON.stringify(classic)+'\nexport const rc5='+JSON.stringify(rc5)+'\nexport const rc6='+JSON.stringify(rc6)+'\nexport const rc7='+JSON.stringify(rc7)+'\nexport const compatible=v=>[revision,rc7,rc6,rc5,classic,previous].includes(v?.revision)&&Object.keys(v.tools||{}).every(k=>Object.hasOwn(registry,k)&&(v.revision===revision||registry[k].owner_module!=="v8-host")&&([revision,rc7].includes(v.revision)||registry[k].owner_module!=="v7-editorial")&&([revision,rc7,rc6].includes(v.revision)||registry[k].owner_module!=="v6-tools")&&([revision,rc7,rc6,rc5].includes(v.revision)||!k.startsWith("php_project_"))&&(v.revision!==previous||!k.startsWith("php_draft_")))')
for(const k of Object.keys(routines))assert.equal(registry[k].min_risk,'R2',k)
emit('fixvibe/v7-policy.php',"<?php\nnamespace Fixvibe;\ndefined('ABSPATH')||exit;\nconst V8_PREVIOUS='"+rc7+"';\nconst V7_PREVIOUS='"+rc6+"';\nfunction v7_fields(){return json_decode('"+JSON.stringify(routines)+"',true,8,JSON_THROW_ON_ERROR);}\nfunction v7_dependencies(){return json_decode('"+JSON.stringify(editorial)+"',true,8,JSON_THROW_ON_ERROR);}")
emit('fixvibe/v4-registry.php',"<?php\nnamespace Fixvibe;\ndefined('ABSPATH')||exit;\nconst V4_REVISION='"+revision+"';\nfunction v4_registry(){\n static $registry;\n return $registry??=json_decode(<<<'CONTRACT'\n"+data+"\nCONTRACT\n,true,32,JSON_THROW_ON_ERROR);\n}")
emit('docs/v4-migration.json',JSON.stringify({version:pkg.version,revision,baseline:plan.baseline,rows},null,2))
emit('docs/v4-coverage.md',['# Public v4 · '+pkg.version,'','Availability is local to this build. A test ID identifies a required check, not a pass. Provider operations stay off until independent recovery is configured. The old profiles retain their original routes.','','| Tool | Origin | v4 route | State | Risk | Consent | WordPress | Requirement or reason | کاربرد | Test |','|---|---|---|---|---|---|---|---|---|---|',...rows.map(({name,route,status,replacement,reason})=>{
const r=registry[name];return '| '+[name,route,replacement,status,r?.min_risk,r?.approval,r?.required_wp_caps.join(', '),reason||r?.prerequisites.join(', '),r?.example_fa,r?.tests.join(', ')].map(v=>v||'—').join(' | ')+' |'
})].join('\n'))
