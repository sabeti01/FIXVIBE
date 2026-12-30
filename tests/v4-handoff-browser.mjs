// Browser-generated Origin and POST, against the compiled Worker. No live traffic.
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {Miniflare} from 'miniflare'
import {inspectReflow} from './zoom-reflow.mjs'
const engines=createRequire(new URL('../qa/package.json',import.meta.url))('playwright')
const origin='https://fixvibe-connect.fixam01.chatgpt.site',wp='https://store.example.org'
const ticket=['FX2',Buffer.from(wp+'/shop/wp-json/fixvibe/v1/pair').toString('base64url'),randomBytes(16).toString('hex'),randomBytes(24).toString('hex')].join('.')
const fields={ticket,profile:'public_v4',client:'codex',lang:'en'}
const mf=new Miniflare({modules:true,script:readFileSync('dist/central/index.js','utf8'),compatibilityDate:'2026-06-01',
  bindings:{FXV_SECRET:randomBytes(32).toString('base64')},r2Buckets:['BUCKET'],outboundService:()=>Response.error()})
const post=(from,body)=>mf.dispatchFetch(origin+'/handoff',{method:'POST',
  headers:{Origin:from,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(body).toString()})
try{
 assert.equal((await post('https://another.example.org',fields)).status,403)
 assert.equal((await post(wp,{...fields,extra:'1'})).status,400)
 assert.equal((await post(wp,{...fields,client:'invalid'})).status,400)
 assert.equal((await post(wp,{...fields,profile:'unsupported'})).status,400)
 assert.equal((await post(wp,{...fields,profile:'read'})).status,200)
 assert.equal((await post(wp,{...fields,ticket:'malformed'})).status,400)
 for(const name of (process.env.BROWSERS||'chromium').split(',')){
  const browser=await engines[name].launch({executablePath:name==='chromium'?process.env.CHROME:undefined})
  try{for(const lang of process.env.FXV_REFLOW==='1'?['en','fa']:['en']){
   fields.lang=lang
   const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844}})
   const failures=[],navigation=[]
   let submitted=false
   page.on('framenavigated',frame=>navigation.push(frame.url()))
   page.on('pageerror',()=>failures.push('script'))
   await page.route('**/*',async route=>{
    try{
     const req=route.request(),url=new URL(req.url())
     if(url.origin===wp&&url.pathname==='/start'){
      const inputs=Object.entries(fields).map(([k,v])=>'<input type="hidden" name="'+k+'" value="'+v+'">').join('')
      return await route.fulfill({contentType:'text/html',headers:{'Referrer-Policy':'strict-origin'},
       body:'<form method="post" action="'+origin+'/handoff">'+inputs+'</form><script>document.forms[0].submit()</script>'})
     }
     assert.equal(url.origin,origin)
     assert.ok(!req.url().includes(ticket))
     const headers=await req.allHeaders()
     if(url.pathname==='/handoff'){
      assert.equal(req.method(),'POST')
      assert.equal(headers.origin,wp)
      submitted=true
     }else{
      assert.equal(req.method(),'GET')
      headers['oai-authenticated-user-id']='synthetic'
     }
     const r=await mf.dispatchFetch(url,{method:req.method(),headers,body:req.postDataBuffer()||undefined})
     if(url.pathname==='/handoff')assert.match(r.headers.get('cache-control'),/no-store/)
     await route.fulfill({status:r.status,headers:Object.fromEntries(r.headers),body:Buffer.from(await r.arrayBuffer())})
    }catch{failures.push('route');await route.abort()}
   })
   await page.goto(wp+'/start',{waitUntil:'commit'})
   await page.locator('#domain').waitFor({timeout:12000})
   assert.equal(await page.locator('#domain').textContent(),'store.example.org/shop')
   assert.equal(await page.evaluate(()=>document.documentElement.lang),lang)
   if(process.env.FXV_REFLOW==='1')await inspectReflow(page,'handoff',lang,'#accept')
   assert.equal(await page.evaluate(()=>sessionStorage.getItem('fxv_pending')),null)
   assert.ok(submitted&&navigation.every(u=>!u.includes(ticket)))
   assert.deepEqual(failures,[])
   console.log('PASS',name,browser.version(),'form handoff, domain, language, ephemeral state, consent required')
   await page.close()
  }}finally{await browser.close()}
 }
}finally{await mf.dispose()}
