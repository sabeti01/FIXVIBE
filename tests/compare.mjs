import fs from 'node:fs'
import assert from 'node:assert/strict'
import {encode} from 'gpt-tokenizer/encoding/o200k_base'
import worker from '../dist/server/index.js'
const read=name=>JSON.parse(fs.readFileSync(name,'utf8'))
const base=read('reports/baseline.json'),now=read('reports/candidate.json')
assert.equal(now.rounds,base.rounds)
assert.equal(now.worker_sha256,read('dist/manifest.json').hashes['server/index.js'],'Re-run candidate benchmarks on the current build')
const profiles={}
for(const profile of ['compact','workflow','content','design','operations','full']){
 const response=await worker.fetch(new Request('https://gateway.test/mcp',{method:'POST',body:JSON.stringify({method:'tools/list',id:1})}),{FXV_PROFILE:profile})
 const {tools}=(await response.json()).result
 if(['workflow','full','design'].includes(profile)){
   for(const name of ['theme_status','draft_read','draft_list','draft_edit','draft_write'])
     assert.ok(tools.some(t=>t.name===name),profile+' missing '+name)
 }
 profiles[profile]={tools:tools.length,tokens:encode(JSON.stringify(tools)).length}
}
assert.equal(profiles.workflow.tokens,now.schema)
const pct=(a,b)=>a?+(100*(a-b)/a).toFixed(2):null
const median=v=>{v.sort((a,b)=>a-b);return +((v[Math.floor(v.length/2)]+v[Math.ceil(v.length/2)-1])/2).toFixed(2)}
const before=base.tasks.filter(v=>!v.unsupported)
const after=before.map(v=>now.tasks.find(w=>w.label===v.label))
const agg={}
for(const field of ['first_use_tokens','warm_tokens','cold_ms','median_ms','p95_ms','calls','wp_calls','rpc_payload_bytes','wp_payload_bytes']){
 const b=median(before.map(v=>v[field])),a=median(after.map(v=>v[field]))
 agg[field]={before:b,after:a,saving_pct:pct(b,a)}
}
const success=rows=>rows.reduce((n,r)=>n+r.success,0)
const comparison={profiles,rounds:base.rounds,comparable:before.length,before_success:success(before),after_success:success(after),median_across_tasks:agg,
 met_estimated_first_use:agg.first_use_tokens.saving_pct>=50,met_estimated_warm:agg.warm_tokens.saving_pct>=50,met_local_latency:agg.median_ms.saving_pct>=30}
fs.writeFileSync('reports/comparison.json',JSON.stringify(comparison,null,2))
console.log(comparison)
const rows=['# گزارش محلی درگاه خصوصی FIXVIBE ۶ نامزد انتشار','','اندازه‌گیری محلی روی Miniflare و R2 با وردپرس شبیه‌سازی‌شده و ورودی ثابت انجام شده است. هر سناریو '+base.rounds+' بار اجرا شد. ترتیب اجرا ۳.۰، ۶ نامزد انتشار، ۶ نامزد انتشار، ۳.۰ بود. اولین اجرا در هر یک از دو نوبت هر نسخه جدا و میانگین آن دو به‌عنوان زمان اولین تکرار ثبت شد. بقیه برای میانه و صدک ۹۵ همان سناریو هستند. سرور بین سناریوها مشترک بود. اندازه‌گیری زمان راه‌اندازی کامل زیرساخت و اجرای واقعی مدل در این آزمایش ممکن نبود. زمان‌ها میلی‌ثانیه‌اند. ستون کاهش منفی یعنی افزایش.','','|معیار، میانه روی ده سناریو|۳.۰|۶ نامزد انتشار|کاهش ٪|','|---|---:|---:|---:|']
const fields=['توکن استفاده اول با معرفی ابزارها','توکن تبادل ابزار بدون معرفی مجدد','زمان اولین تکرار','زمان میانه گرم','میانهٔ صدک ۹۵ سناریوها','فراخوانی MCP','فراخوانی وردپرس','بایت بدنه‌های MCP','بایت بدنه‌های وردپرس']
for(const [i,x] of Object.values(agg).entries())rows.push(['',fields[i],x.before,x.after,x.saving_pct,''].join('|'))
rows.push('','هر نسخه در سناریوهای مشترک '+success(before)+' از '+before.length*base.rounds+' بار موفق بود. هر خطای تأییدشده اجرای برنامهٔ سنجش را متوقف می‌کند. در این اجرا تکرار ناشی از خطا و زمان انتظار انسان ثبت نشد. آزمون قطع پاسخ و تعارض جداست. سناریوهای نوشتن شامل درخواست، پاسخ تأیید مصنوعی و خواندن دوباره هستند. نسخهٔ قبلی برای ادغام و بازگشت انتخابی امتیاز نگرفته است.','','|سناریو|توکن گرم ۳.۰|توکن گرم ۶ نامزد انتشار|میانه ۳.۰|میانه ۶ نامزد انتشار|صدک ۹۵ در ۶ نامزد انتشار|فراخوانی ۶ نامزد انتشار|','|---|---:|---:|---:|---:|---:|---:|')
const names=['وضعیت ثبت','جست‌وجوی منبع','تغییر CSS','عنوان Elementor','پیش‌نویس','رسانه','وضعیت وردپرس','چند سایت','ادغام انتخابی','بازگشت انتخابی','بازگردانی فایل','خواندن برگه']
for(const [i,x] of now.tasks.entries()){
 const b=base.tasks.find(v=>v.label===x.label)
 rows.push(['',names[i],b.warm_tokens??'ندارد',x.warm_tokens,b.median_ms??'ندارد',x.median_ms,x.p95_ms,x.calls,''].join('|'))
}
rows.push('','## سهم معرفی ابزارها','','|پروفایل|تعداد|توکن تخمینی|','|---|---:|---:|','|۳.۰|'+base.tool_count+'|'+base.schema+'|')
for(const [profile,p] of Object.entries(profiles))rows.push(['',profile,p.tools,p.tokens,''].join('|'))
rows.push('','در آزمون ۶ نامزد انتشار پروفایل workflow فعال بود. همهٔ عملیات فراخوانی‌شده در فهرست قابل مشاهده‌اند. برای سرشکن کردن هزینهٔ معرفی ابزارها در یک نشست چندمرحله‌ای، آن را فقط یک بار با مجموع تبادل‌های همان نشست جمع کنید. استفاده از فهرست کامل یا فراخوانی صفحه‌های جزئیات هزینهٔ دیگری دارد.','','توکن‌ها حاصل شمارش JSON پارامترها و نتیجهٔ ابزار با o200k_base هستند. مصرف صورتحساب، پیام‌های مکالمه، متن پاسخ مدل، ابزارهای دیگر، هزینهٔ کش مدل و فشرده‌سازی شبکه اندازه‌گیری نشده‌اند. برای مقایسهٔ مدل واقعی باید هر دو نسخه در یک کلاینت و مدل با مجوز و دادهٔ یکسان اجرا شوند. بایت‌ها مجموع بدنه‌های درخواست و پاسخ، بدون سرآیند و TLS هستند. تأخیر WAN، زمان واقعی PHP و انتظار تأیید در زمان‌ها نیامده‌اند.','','نمونهٔ اولیهٔ قبل از تغییر در initial.json محفوظ است. آن نمونه فقط تا ثبت درخواست پیش می‌رفت. برای مقایسهٔ همسان، baseline.json از کد مرجع ۳.۰ بدون صفحهٔ HTML و ZIP داخلی، و candidate.json از خروجی دقیق سرور ۶ نامزد انتشار با مرحلهٔ بازخوانی ساخته شدند. داده‌ها را در سه فایل JSON کنار این گزارش ببینید.','','هدف کاهش ۵۰ درصدی توکن در استفادهٔ اول '+(comparison.met_estimated_first_use?'در برآورد محلی حاصل شد':'حاصل نشد')+'. در حالت گرم هم این هدف '+(comparison.met_estimated_warm?'حاصل شد':'حاصل نشد')+'. هدف کاهش ۳۰ درصدی زمان ماشینی '+(comparison.met_local_latency?'در آزمون محلی حاصل شد':'حاصل نشد')+'. هزینهٔ معرفی همهٔ ابزارهای ۶ نامزد انتشار از فهرست قبلی بیشتر است. کاهش گزارش‌شده مربوط به پروفایل پیش‌فرض است. ارقام میانهٔ تجمیعی ممکن است افت سرعت بعضی عملیات نوشتن را پنهان کنند. برای تصمیم‌گیری، ردیف هر عملیات را جداگانه بررسی کنید. تغییر کوچک زمان در این نمونه شاهد قطعی سریع‌تر شدن نسخه نیست.')
fs.writeFileSync('reports/benchmark.fa.md',rows.join('\n')+'\n')
