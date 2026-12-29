;(async()=>{
 const page='https://chatgpt.com/plugins'
 if(location.href!==page||!await chrome.runtime.sendMessage('launch'))return
 const endpoint='https://fixvibe-connect.fixam01.chatgpt.site/api/mcp'
 const fa=(document.documentElement.lang||navigator.language).startsWith('fa')
 const panel=document.createElement('aside')
 const root=panel.attachShadow({mode:'closed'})
 panel.style.cssText='position:fixed;bottom:18px;left:18px;z-index:2147483647;max-width:min(360px,90vw)'
 const box=document.createElement('div')
 box.dir=fa?'rtl':'ltr'
 box.style.cssText='background:#102e35;color:white;border:1px solid #36777a;border-radius:16px;padding:16px;font:14px/1.65 system-ui;box-shadow:0 6px 24px #0003'
 const text=document.createElement('div')
 text.setAttribute('role','status')
 text.setAttribute('aria-live','polite')
 const close=document.createElement('button')
 close.textContent='×'
 close.ariaLabel=fa?'بستن':'Close'
 close.style.cssText='float:right;color:white;background:none;border:0;font-size:20px;cursor:pointer'
 close.onclick=()=>panel.remove()
 box.append(close,'FIXVIBE · WordPress',text)
 root.append(box)
 document.body.append(panel)
 const active=()=>panel.isConnected&&location.href===page
 const clean=setInterval(()=>{if(!active()){clearInterval(clean);panel.remove()}},500)
 const label=el=>(el.ariaLabel||el.getAttribute('aria-labelledby')?.split(/\s+/).map(id=>document.getElementById(id)?.innerText||'').join(' ').trim()||el.innerText||'').trim().replace(/\s+/g,' ')
 const find=(s,...names)=>[...document.querySelectorAll(s)].filter(el=>el.getClientRects().length&&!el.disabled&&el.getAttribute('aria-disabled')!=='true'&&(!names.length||names.includes(label(el))))
 const matches=()=>find('a[href]').filter(el=>{
  const u=new URL(el.href,location.href)
  return u.origin===location.origin&&u.pathname.startsWith('/plugins/')&&/^FIXVIBE [45](?: |$)/i.test(label(el))
 })
 async function wait(fn){
  for(let i=0;i<80&&active();i++){
   const result=fn()
   if(result)return result
   await new Promise(resolve=>setTimeout(resolve,150))
  }
  throw Error('unavailable')
 }
 const unique=list=>list.length===1&&list[0]
 text.textContent=fa?'در حال بررسی اتصال…':'Checking setup…'
 try{
  let ready
  const dialogs=()=>find('dialog[open],[role="dialog"]')
  const add=await wait(()=>{
   if(matches().length)return 'existing'
   if(dialogs().length)throw Error()
   const trigger=unique(find('button','Add','Add plugin','افزودن','افزودن افزونه','Ajouter','Añadir'))
   if(!trigger||find('[aria-busy="true"]').length){ready=undefined;return}
   ready??=Date.now()
   return Date.now()-ready>=1200&&trigger
  })
  if(add==='existing'){
   text.textContent=fa?'نام FIXVIBE پیدا شد. در گفت‌وگو، سایت و مجوزها را با connection_status و verify=true بررسی کنید.':'Matching name found. Verify the site and permissions in chat with connection_status and verify=true.'
   const link=document.createElement('a')
   link.href='https://chatgpt.com/'
   link.textContent=fa?'باز کردن ChatGPT':'Open ChatGPT'
   link.style.color='#81efcc'
   box.append(link)
   return
  }
  add.click()
  const item=await wait(()=>unique(find('[role="menuitem"]','Add custom MCP server','افزودن سرور MCP سفارشی','افزودن سرور سفارشی MCP','Ajouter un serveur MCP personnalisé','Añadir servidor MCP personalizado')))
  if(matches().length||dialogs().length)throw Error()
  item.click()
  const dialog=await wait(()=>unique(dialogs()))
  const field=s=>unique([...dialog.querySelectorAll(s)].filter(el=>el.getClientRects().length&&!el.disabled&&!el.readOnly))
  // The live Custom Tool input uses HTML's implicit text type.
  const name=field('input[type="text"],input:not([type])')
  const url=field('input[type="url"]')
  const auth=field('select')
  if(!name||!url||name.value||url.value||auth?.selectedOptions[0]?.textContent.trim()!=='OAuth'||matches().length)throw Error()
  if(!['Custom Tool','ابزار سفارشی','Outil personnalisé','Herramienta personalizada','Name','نام'].includes(name.placeholder)&&!['Name','نام','Nom','Nombre'].includes(label(name)))throw Error()
  if(!['Server URL','نشانی سرور','آدرس سرور','URL du serveur','URL del servidor'].includes(label(url)))throw Error()
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
  for(const [field,value] of [[name,'FIXVIBE 5'],[url,endpoint]]){
   if(!active()||!field.isConnected||field.value||!dialog.contains(field)||auth.selectedOptions[0]?.textContent.trim()!=='OAuth')throw Error()
   set.call(field,value)
   field.dispatchEvent(new Event('input',{bubbles:true}))
  }
  await wait(()=>dialog.isConnected&&name.isConnected&&url.isConnected&&name.value==='FIXVIBE 5'&&url.value===endpoint)
  text.textContent=fa?'فرم آماده است. آدرس و مجوزها را بررسی کنید و اتصال را تأیید کنید.':'Form ready. Review the address, trust notice and permissions before connecting.'
 }catch{
  if(!active())return
  text.textContent=fa?'در صورت دسترسی، از Add custom MCP server با OAuth استفاده کنید.':'If available, choose Add custom MCP server and OAuth.'
  const input=document.createElement('input')
  input.readOnly=true
  input.value=endpoint
  input.style.width='100%'
  input.onclick=()=>input.select()
  box.append(input)
  const retry=document.createElement('button')
  retry.textContent=fa?'تلاش دوباره در برگهٔ جدید':'Retry in a new tab'
  retry.onclick=async e=>{if(e.isTrusted&&active()&&await chrome.runtime.sendMessage('retry'))panel.remove()}
  box.append(retry)
 }
})()
