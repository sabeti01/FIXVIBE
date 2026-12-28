import {body,fail,throttle,profiles} from './central-store.js'
import {endpoint} from './core.js'

// A top-level form POST may not carry SameSite=Lax login cookies. Restore a
// same-site GET before rendering consent. Never bind a site from this route.
export async function handoff(req){
 throttle('handoff/'+(req.headers.get('CF-Connecting-IP')||'shared'),60)
 const fields=await body(req,'application/x-www-form-urlencoded',3400)
 const {client,lang,profile,ticket}=fields
 if(Object.keys(fields).length!==4||!['codex','chatgpt'].includes(client)||
    !['en','fa'].includes(lang)||!Object.hasOwn(profiles,profile)||!/^[a-z0-9_]+$/.test(profile))fail()
 const parts=/^FX2\.([A-Za-z0-9_-]{1,2048})\.[a-f0-9]{32}\.[a-f0-9]{48}$/.exec(ticket)
 if(!parts)fail()
 let target
 try{
   const url=atob(parts[1].replace(/-/g,'+').replace(/_/g,'/'))
   if(url.endsWith('/fixvibe/v1/pair'))target=endpoint(url.slice(0,-4)+'mcp')
 }catch{}
 if(!target||target.origin!==req.headers.get('Origin'))fail(403,'invalid_origin')
 const nonce=crypto.randomUUID().replaceAll('-','')
 const message=lang==='fa'?'ذخیره‌سازی موقت این زبانه را فعال کنید و از وردپرس دوباره شروع کنید.':'Allow temporary tab storage and restart from WordPress.'
 // Interpolations below have strict ASCII allowlists. No arbitrary request
 // fields, account information or persistent secrets enter the document.
 return new Response(`<!doctype html><html lang="${lang}" dir="auto"><meta charset="utf-8"><title>FIXVIBE</title>
 <body><p hidden id="error">${message}</p><script nonce="${nonce}">
 try{
   sessionStorage.setItem('fxv_display',JSON.stringify({lang:'${lang}',client:'${client}'}))
   sessionStorage.setItem('fxv_pending',JSON.stringify({ticket:'${ticket}',profile:'${profile}',until:Date.now()+600000}))
   location.replace('/')
 }catch{document.getElementById('error').hidden=false}
 </script></body></html>`,{headers:{
   'Content-Type':'text/html;charset=UTF-8','Cache-Control':'private, no-store',
   'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
 }})
}
