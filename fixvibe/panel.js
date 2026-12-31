(()=>{
 const root=document.querySelector('#fxv');
 if(!root)return;
 for(const form of root.querySelectorAll('.fxv-development form')){
   const button=form.querySelector('button')
   form.addEventListener('submit',event=>{
     if(form.getAttribute('aria-busy')==='true'){event.preventDefault();return}
     form.setAttribute('aria-busy','true')
     button.setAttribute('aria-disabled','true')
   })
   window.addEventListener('pageshow',()=>{form.removeAttribute('aria-busy');button.removeAttribute('aria-disabled')})
 }
 const copyServer=root.querySelector('#fxv-copy-endpoint')
 if(copyServer)copyServer.onclick=async()=>{
   const field=root.querySelector('#fxv-endpoint')
   const output=root.querySelector('#fxv-copy-result')
   const fa=root.lang==='fa'
   try{
     await navigator.clipboard.writeText(field.value)
     output.textContent=fa?'نشانی کپی شد.':'Server address copied.'
   }catch{
     field.focus();field.select()
     output.textContent=fa?'نشانی انتخاب شد. آن را کپی کنید.':'Address selected. Copy it manually.'
   }
 }
 const probe=root.querySelector('#fxv-probe')
 const routeOK=r=>r.status===405&&r.headers.get('allow')?.includes('POST')&&r.headers.get('content-type')?.includes('application/json')
 const probeRoute=async(signal)=>{
   const url=new URL(probe.dataset.rest)
   if(url.origin!==location.origin||url.protocol!=='https:')throw Error('origin')
   return fetch(url,{credentials:'omit',cache:'no-store',redirect:'error',signal})
 }
 if(probe)probe.onclick=async()=>{
   const output=root.querySelector('#fxv-probe-result')
   const t=(en,fa)=>probe.closest('[lang]')?.lang==='fa'?fa:en
   probe.disabled=true
   output.textContent=t('Checking…','در حال بررسی…')
   const controller=new AbortController()
   const timer=setTimeout(()=>controller.abort(),9000)
   try{
     const url=new URL(probe.dataset.rest)
     if(url.origin!==location.origin||url.protocol!=='https:'){
       output.textContent=t('Check the HTTPS site and admin addresses.','نشانی HTTPS سایت و پیشخوان را بررسی کنید.')
       return
     }
     const gateway=root.querySelector('#fxv-gateway-result')
     gateway.textContent=''
     const r=await probeRoute(controller.signal)
     output.textContent=routeOK(r)
       ?t('REST route available. Verify access in your assistant.','مسیر REST فعال است. دسترسی را در دستیار بررسی کنید.')
       :r.status===403?t('The site blocked REST. Check the site firewall.','دسترسی REST از سمت سایت رد شد. فایروال سایت را بررسی کنید.')
       :r.status===429?t('WordPress rate limit. Wait before retrying.','محدودیت درخواست در میزبان وردپرس فعال است. کمی بعد تلاش کنید.')
       :t('Check REST routing, firewall and cache. HTTP ','مسیر REST، فایروال و کش را بررسی کنید. کد ')+r.status
     if(probe.dataset.check&&new URL(probe.dataset.check).origin===location.origin){
       gateway.textContent=t('Checking gateway…','در حال بررسی درگاه…')
       try{
         const res=await fetch(probe.dataset.check,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal,body:new URLSearchParams({action:'fxv_diagnose',nonce:probe.dataset.nonce})})
         const payload=await res.json()
         if(!res.ok||!payload.success||typeof payload.data.message!=='string')throw Error('unverified')
         gateway.textContent=payload.data.message
       }catch{gateway.textContent=t('Gateway check incomplete. Reload WordPress and retry.','بررسی درگاه کامل نشد. پیشخوان را تازه کنید و دوباره امتحان کنید.')}
     }
   }catch{output.textContent=t('Check network, redirects and HTTPS.','شبکه، تغییر مسیر و HTTPS را بررسی کنید.')}
   finally{clearTimeout(timer);probe.disabled=false}
 }
 const launch=root.querySelector('#fxv-launch')
 if(launch){
   const state=launch.querySelector('[role=status]')
   let verifiedButton
   launch.addEventListener('submit',async event=>{
     if(verifiedButton&&event.submitter===verifiedButton){verifiedButton=null;return}
     if(launch.getAttribute('aria-busy')==='true'){event.preventDefault();return}
     launch.setAttribute('aria-busy','true')
     if(!event.submitter||!probe||!launch.requestSubmit)return
     event.preventDefault()
     const button=event.submitter
     const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000)
     try{
       state.textContent=root.lang==='fa'?'در حال بررسی وردپرس…':'Checking WordPress…'
       if(!routeOK(await probeRoute(c.signal)))throw Error('route')
       state.textContent=root.lang==='fa'?'در حال بررسی درگاه…':'Checking gateway…'
       verifiedButton=button
       launch.requestSubmit(button)
     }catch{
       verifiedButton=null
       launch.removeAttribute('aria-busy')
       state.textContent=root.lang==='fa'?'ارتباط REST تأیید نشد. بخش عیب‌یابی را بررسی کنید.':'REST was not verified. Open connection diagnostics.'
       probe.closest('details').open=true
     }finally{clearTimeout(timer)}
   })
   window.addEventListener('pageshow',()=>{launch.removeAttribute('aria-busy');state.textContent=''})
 }
 const form=root.querySelector('#fxv-connect')
 if(form){
   const selector=form.querySelector('[name=fxv_profile]')
   const check=form.querySelector('[name=fxv_management]')
   const status=form.querySelector('#fxv-progress')
   const update=()=>{
     if(!check)return
     const review=['v4_review','private_review'].includes(selector.value)
     form.querySelector('#fxv-consent').hidden=!review
     check.required=review
     if(!review)check.checked=false
   }
   selector.addEventListener('change',update)
   update()
   form.addEventListener('submit',e=>{
     if(form.getAttribute('aria-busy')==='true'){e.preventDefault();return}
     form.setAttribute('aria-busy','true')
     status.textContent=root.lang==='fa'?'در حال انتقال به درگاه…':'Opening the gateway…'
   })
   window.addEventListener('pageshow',()=>{
     form.removeAttribute('aria-busy')
     status.textContent=''
     update()
   })
 }
 const policy=root.querySelector('#fxv-permissions')
 if(policy){
   root.querySelector('#fxv-access-state a[href="#fxv-permissions"]')?.addEventListener('click',()=>{
     policy.open=true
     policy.querySelector('summary').focus()
   })
   policy.querySelector('a[href="#fxv-connect"]')?.addEventListener('click',()=>{
     if(!form)return
     for(let p=form.parentElement;p&&p!==root;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true
     form.querySelector('[name=fxv_profile]').focus()
   })
   const rows=[...policy.querySelectorAll('[data-topic]')]
   const search=policy.querySelector('[type=search]'),domain=policy.querySelector('[data-domain]')
   const filter=()=>rows.forEach(row=>row.hidden=(domain.value&&row.dataset.topic!==domain.value)||!row.textContent.toLowerCase().includes(search.value.trim().toLowerCase()))
   search.oninput=domain.onchange=filter
   const content='site_info capabilities operation_status operation_rollback read_content post_summary post_editor_state draft_create draft_revise post_revise media_summary upload_media media_edit media_attach seo_read seo_edit editorial_state editorial_update'.split(' ')
   const design=content.concat('theme_status custom_css_read custom_css_patch elementor_read elementor_widgets elementor_edit theme_logo_state theme_logo_set create_draft_theme draft_list get_preview_url'.split(' '))
   const profiles={content,design,developer:design.concat('list_files read_file read_slice get_file_outline search_files result_page plugin_inventory plugin_slice php_draft_request php_draft_slice php_draft_patch php_project_request php_project_batch'.split(' '))}
   const fields=rows.map(r=>r.querySelector('select'))
   const undo=policy.querySelector('[data-work-reset]'),note=policy.querySelector('[data-work-result]')
   const minutes=policy.querySelector('[name=fxv_minutes]')
   let previous
   function clearApproval(){
     search.value=domain.value=''
     filter()
     policy.querySelector('[name=fxv_confirm]').checked=false
     policy.querySelector('[data-editorial-note]').textContent=''
   }
   for(const button of policy.querySelectorAll('[data-work-profile]'))button.onclick=()=>{
     const selected=new Set(profiles[button.dataset.workProfile])
     if(!previous)previous={values:fields.map(s=>s.value),manual:rows.map(r=>r.dataset.manual),minutes:minutes.value}
     clearApproval()
     minutes.value='0'
     let reads=0,reviews=0
     fields.forEach((field,i)=>{
       delete rows[i].dataset.manual
       if(field.disabled)return
       const key=field.name.slice(9,-1)
       field.value=selected.delete(key)?field.dataset.mode:'off'
       if(field.value==='read')reads++
       if(field.value==='review')reviews++
     })
     undo.hidden=false
     note.textContent=button.textContent+' · '+note.dataset.summary.replace('%1',reads).replace('%2',reviews).replace('%3',selected.size)
   }
   if(undo)undo.onclick=()=>{
     clearApproval()
     fields.forEach((s,i)=>{
       s.value=previous.values[i]
       if(previous.manual[i])rows[i].dataset.manual=previous.manual[i]
       else delete rows[i].dataset.manual
     })
     minutes.value=previous.minutes
     note.textContent=''
     previous=null
     undo.hidden=true
   }
   policy.addEventListener('change',()=>{if(note)note.textContent=''})
   policy.addEventListener('click',e=>{if(note&&e.target.closest('[data-set],[data-host-start],[data-editorial-start]'))note.textContent=''})
   for(const row of rows)row.querySelector('select').onchange=()=>row.dataset.manual='1'
   const selectTools=keys=>{
     search.value=domain.value=''
     filter()
     let ready=true
     for(const key of keys){
       const field=policy.querySelector('select[name="fxv_tool['+key+']"]')
       if(!field||field.disabled){ready=false;continue}
       if(!field.closest('[data-topic]').dataset.manual)field.value=field.dataset.mode
       if(field.value!==field.dataset.mode)ready=false
     }
     const message=policy.querySelector('[data-editorial-note]')
     message.textContent=ready?message.dataset.ok:message.dataset.partial
     policy.querySelector('input[name=fxv_confirm]').checked=false
   }
   policy.querySelector('[data-editorial-start]')?.addEventListener('click',()=>selectTools(
     ['site_info','capabilities','operation_status','operation_rollback','post_summary','post_revise']))
   policy.querySelector('[data-host-start]')?.addEventListener('click',()=>selectTools(
     ['site_info','capabilities','host_wp_core','host_wp_plugins','host_wp_themes','host_wp_counts']))
   for(const b of policy.querySelectorAll('button[data-set]'))b.onclick=()=>{
     for(const row of rows){
       const s=row.querySelector('select')
       if(s.disabled||row.hidden||row.dataset.manual)continue
       s.value=b.dataset.set==='off'||(b.dataset.set==='read'&&s.dataset.mode==='review')?'off':s.dataset.mode
     }
   }
 }
 const $=s=>root.querySelector(s),all=s=>root.querySelectorAll(s);
 $('#newkey')?.addEventListener('click',e=>{
   const box=$('#maker'); box.hidden=!box.hidden;
   e.currentTarget.setAttribute('aria-expanded',String(!box.hidden));
   if(!box.hidden)$('[name=label]').focus();
 });
 $('[name=mode]').onchange=e=>$('#scope').textContent={
 read:'فقط محتوای عمومی و اطلاعات فنی سایت قابل مشاهده است.',
 review:'محتوای خصوصی و فایل‌های قالب قابل خواندن هستند. هر تغییر تا تأیید تو منتظر می‌ماند.',
 direct:'هشدار! دستیار می‌تواند بدون تأیید، محتوا را منتشر یا حذف کند. فایل‌های قالب قابل خواندن هستند. تغییر فایل، انتشار CSS و اجرای قابلیت‌ها تأیید می‌خواهند.'
 }[e.target.value];
 for(const b of all('[data-copy]'))b.onclick=async()=>{
    const field=$('#'+b.dataset.copy),text=b.textContent;
    try{await navigator.clipboard.writeText(field.value);b.textContent='کپی شد';}
    catch{field.type='text';field.select();b.textContent='کپی دستی';}
    setTimeout(()=>{b.textContent=text;if(['token','paircode'].includes(field.id))field.type='password'},3500);
 };
 for(const b of all('nav button'))b.onclick=()=>{
    for(const t of all('nav button'))t.setAttribute('aria-pressed',String(t===b));
    for(const v of all('.view'))v.hidden=v.id!==b.dataset.show;
 };
 for(const b of all('.danger'))b.closest('form').addEventListener('submit',e=>{if(e.submitter===b&&!confirm(b.textContent+(root.lang==='fa'?'؟':'?')))e.preventDefault()});
 if($('#token'))history.replaceState(null,'',location.href);
 $('#test')?.addEventListener('click',async()=>{
   const out=$('#feedback');out.textContent='در حال بررسی…';
   try{
    const url=new URL($('#endpoint').value);
    if(url.protocol!=='https:'||url.origin!==location.origin)throw Error('دامنهٔ پیشخوان و سایت متفاوت است. تست را از برنامهٔ MCP انجام بده.');
    const res=await fetch(url.href.replace(/mcp\/?$/,'verify'),{headers:{Authorization:'Bearer '+$('#token').value},credentials:'omit',redirect:'error',cache:'no-store'});
    if(res.status!==200||!(await res.json()).verified)throw Error('پاسخ نامعتبر بود. هدر Authorization و دسترسی REST را بررسی کن.');
    out.textContent='کلید و مسیر معتبرند. اتصال نهایی را در دستیار بررسی کن.';
   }catch(e){out.textContent=e.message}
 });
})();
(()=>{
 const root=document.querySelector('#fxv');
 if(!root)return;
 const el=s=>root.querySelector(s);
 el('#makebrief').onclick=()=>{
 const brief=el('#brief').value.trim();
 if(!brief)return el('#brief').focus();
 el('#prompt').value='برای وردپرس متن آماده کن. خط اول فقط عنوان، از خط دوم متن ساده با پاراگراف‌بندی. بدون مقدمه، Markdown، HTML یا کد کوتاه. درخواست من\n'+brief;
 el('#outgoing').hidden=false;
 };
 el('#splitreply').onclick=()=>{
 const reply=el('#reply').value.trim();
 if(!reply)return el('#reply').focus();
 const [title,...lines]=reply.split(/\r?\n/);
 el('[name=title]').value=title.replace(/^#+\s*/,'');
 el('[name=body]').value=lines.join('\n').trim();
 el('#reviewtext').hidden=false;el('[name=title]').focus();
 };
})();
