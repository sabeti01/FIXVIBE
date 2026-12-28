;(async()=>{
 const page='https://chatgpt.com/plugins'
 if(location.href!==page||!await chrome.runtime.sendMessage('launch'))return
 const endpoint='https://fixvibe-connect.fixam01.chatgpt.site/api/mcp'
 const fa=navigator.language.startsWith('fa')
 const panel=document.createElement('aside')
 const root=panel.attachShadow({mode:'closed'})
 panel.style.cssText='position:fixed;bottom:18px;left:18px;z-index:2147483647;max-width:min(360px,90vw)'
 const box=document.createElement('div')
 box.dir=fa?'rtl':'ltr'
 box.style.cssText='background:#102e35;color:white;border:1px solid #36777a;border-radius:16px;padding:16px;font:14px/1.65 system-ui;box-shadow:0 6px 24px #0003'
 const text=document.createElement('div')
 const close=document.createElement('button')
 close.textContent='×'
 close.style.cssText='float:right;color:white;background:none;border:0;font-size:20px;cursor:pointer'
 close.onclick=()=>panel.remove()
 box.append(close,'FIXVIBE · WordPress',text)
 root.append(box)
 document.body.append(panel)
 const active=()=>panel.isConnected&&location.href===page
 const clean=setInterval(()=>{if(!active()){clearInterval(clean);panel.remove()}},500)
 const find=(s,n)=>[...document.querySelectorAll(s)].filter(el=>el.getClientRects().length&&!el.disabled&&[el.ariaLabel,el.innerText?.trim()].includes(n))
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
  const add=await wait(()=>unique(find('button','Add')))
  const installed=Array.from(document.querySelectorAll('a[href^="/plugins/"]')).filter(a=>/^FIXVIBE 4(?: |$)/i.test(a.ariaLabel||a.innerText.trim()))
  if(installed.length){
   text.textContent=fa?'اتصال قبلی پیدا شد. آن را در گفت‌وگو انتخاب کنید.':'Existing FIXVIBE 4 found. Select it in chat.'
   const link=document.createElement('a')
   link.href='https://chatgpt.com/'
   link.textContent=fa?'باز کردن ChatGPT':'Open ChatGPT'
   link.style.color='#81efcc'
   box.append(link)
   return
  }
  add.click()
  const item=await wait(()=>unique(find('[role="menuitem"]','Add custom MCP server')))
  item.click()
  const dialog=await wait(()=>document.querySelector('dialog[open],[role="dialog"]'))
  const name=dialog.querySelector('input[type="text"][placeholder="Custom Tool"]')
  const url=dialog.querySelector('input[type="url"][aria-label="Server URL"]')
  const auth=dialog.querySelector('select')
  if(!name||!url||name.value||url.value||auth?.selectedOptions[0]?.textContent.trim()!=='OAuth')throw Error()
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set
  for(const [field,value] of [[name,'FIXVIBE 4'],[url,endpoint]]){
   if(!active()||!field.isConnected||field.value)throw Error()
   set.call(field,value)
   field.dispatchEvent(new Event('input',{bubbles:true}))
  }
  await wait(()=>name.value==='FIXVIBE 4'&&url.value===endpoint)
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
 }
})()
