// Run after npm run build. All requests are intercepted in an isolated browser
// and answered by the local Worker or a synthetic site. No external callbacks.
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {Miniflare} from 'miniflare'
import {registry,revision} from '../src/v4-catalog.js'
import {inspectReflow} from './zoom-reflow.mjs'

const playwright=createRequire(new URL('../qa/package.json',import.meta.url))('playwright')
const origin='https://fixvibe-connect.fixam01.chatgpt.site'
const callback='https://chatgpt.com/connector_platform_oauth_redirect'
const site='sample.example.org/wordpress'
const rest_url='https://'+site+'/wp-json/fixvibe/v1/mcp'
const resource=origin+'/api/mcp'
const hex=n=>randomBytes(n).toString('hex')
const key='fxv_'+hex(8)+'_'+hex(32)
const tools=Object.fromEntries(Object.entries(registry).filter(([,v])=>!v.disabled_reason)
 .map(([k,v])=>[k,v.min_risk==='R0'?'read':v.direct_allowed?'direct_low_risk':'review']))
const details={site,rest_url,central:true,profile:'public_v4',installation_id:randomUUID(),epoch:2,revision,
 expires:new Date(Date.now()+86400000).toISOString()}
const mf=new Miniflare({modules:true,compatibilityDate:'2026-06-01',script:readFileSync('dist/central/index.js','utf8'),
 bindings:{FXV_PUBLIC_V4_WRITES:'1',FXV_SECRET:randomBytes(32).toString('base64')},r2Buckets:['BUCKET'],
 async outboundService(req){
   if(req.url===rest_url.replace(/mcp$/,'pair'))return Response.json({...details,key})
   assert.equal(req.url,rest_url)
   assert.ok(req.headers.get('authorization')==='Bearer '+key)
   assert.equal((await req.json()).params.name,'connector_status')
   const data={...details,read:true,review:true,management:false,draft_direct:false,direct_until:Math.floor(Date.now()/1000)+600,tools}
   return Response.json({result:{content:[{type:'text',text:JSON.stringify(data)}]}})
 }})
async function post(route,data,headers={}){
 const form=data instanceof URLSearchParams
 const response=await mf.dispatchFetch(origin+route,{method:'POST',
   headers:{'Content-Type':form?'application/x-www-form-urlencoded':'application/json',...headers},
   body:form?data.toString():JSON.stringify(data),redirect:'manual'})
 assert.equal(response.status,200+(route==='/oauth/register'?1:0),route)
 return response.json()
}
async function run(browser){
 const user=randomUUID()
 const context=await browser.newContext({serviceWorkers:'block',proxy:{server:'http://127.0.0.1:9'}})
 const page=await context.newPage()
 page.setDefaultTimeout(30000)
 const errors=[],submissions=[]
 page.on('pageerror',err=>errors.push(err))
 await context.route('**/*',async route=>{
   try{
     const req=route.request(),url=new URL(req.url())
     assert.equal(url.origin,origin)
     const headers=await req.allHeaders()
     const response=await mf.dispatchFetch(url,{method:req.method(),headers:{...headers,'oai-authenticated-user-id':user},
       body:req.postDataBuffer(),redirect:'manual'})
     if(response.status===303){
       assert.equal(headers.origin,origin)
       assert.equal(headers.referer,origin+'/')
       assert.equal(response.headers.get('referrer-policy'),'no-referrer')
       submissions.push({form:new URLSearchParams(req.postData()),url:new URL(response.headers.get('location'))})
       return await route.fulfill({contentType:'text/html',body:'<p>Complete</p>'})
     }
     await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())})
   }catch(err){errors.push(err);await route.abort()}
 })
 const input=name=>page.locator('input[name="'+name+'"]')
 const widthCheck=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 try{
   const ticket=['FX2',Buffer.from(rest_url.replace(/mcp$/,'pair')).toString('base64url'),hex(16),hex(24)].join('.')
   await page.goto(origin+'/#pair='+ticket+'&profile=public_v4')
   assert.equal(page.url(),origin+'/')
   assert.equal(await page.locator('#domain').textContent(),site)
   assert.ok(await page.locator('#start-site').isHidden())
   assert.match(await page.locator('#profile').textContent(),/۴/)
   await page.locator('#accept').click()
   await page.locator('#next').waitFor()
   await page.locator('#start-site').waitFor()
   await page.locator('#open-site summary').click()
   const address=page.locator('#wp-address'),dashboard=page.locator('#wp-open')
   await address.fill('https://sample.example.org/wordpress/')
   assert.equal(await dashboard.getAttribute('href'),'https://sample.example.org/wordpress/wp-admin/admin.php?page=fixvibe')
   assert.equal(await dashboard.getAttribute('rel'),'noopener noreferrer')
   await address.fill('https://sample.example.org/wordpress/?user=test')
   assert.ok(await dashboard.isHidden())
   assert.equal(await dashboard.getAttribute('href'),null)
   await page.locator('#sites>div>button').first().click()
   await page.locator('.access summary').click()
   const filter=page.locator('.access input')
   await filter.fill('php_project_batch')
   assert.equal(await page.locator('.access li:visible').count(),1)
   assert.ok((await page.locator('.access li:visible').textContent()).includes('php_project_batch'))
   await filter.fill('nonexistent_tool')
   assert.equal(await page.locator('.access li:visible').count(),0)
   await filter.fill('')
   assert.ok(await page.locator('.access li:visible').count()>10)
   await page.setViewportSize({width:320,height:740})
   await widthCheck()
   // Load a fresh dashboard. Hash-only navigation preserves open details.
   await page.goto(origin+'/support')
   await page.goto(origin+'/#lang=en')
   await page.locator('#start-site').waitFor()
   assert.equal(await page.locator('html').getAttribute('lang'),'en')
   await page.locator('#open-site summary').click()
   await address.fill('https://sample.example.org/'+('a'.repeat(128)))
   await widthCheck()
   await page.goto(origin+'/support')
   await page.goto(origin+'/#lang=fa')
   await page.locator('#next').waitFor()
   assert.equal(await page.locator('html').getAttribute('lang'),'fa')
   const {client_id}=await post('/oauth/register',{redirect_uris:[callback]})
   for(const width of [1240,390]){
     await page.setViewportSize({width,height:840})
     const code_verifier=randomBytes(48).toString('base64url')
     const params={client_id,redirect_uri:callback,response_type:'code',state:randomUUID(),resource,
       code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
     await page.goto(origin+'/oauth/authorize?'+new URLSearchParams(params))
     await widthCheck()
     const checkbox=input('tool_0_draft_create'),direct=input('direct_0_draft_create'),status=input('tool_0_operation_status')
     assert.ok((await status.isChecked())&&!(await checkbox.isChecked())&&await direct.isDisabled())
     if(width>400){
       if(process.env.FXV_REFLOW==='1')await inspectReflow(page,'consent','fa','#language')
       await page.locator('#language').press('Enter')
       if(process.env.FXV_REFLOW==='1')await inspectReflow(page,'consent','en','#language')
     }
     assert.equal(await page.locator('html').getAttribute('dir'),'ltr')
     assert.match(await page.locator('h1').innerText(),/Authorize ChatGPT/)
     assert.match(await page.locator('#consent').innerText(),/Create a private draft/)
     assert.doesNotMatch(await page.locator('#consent').innerText(),/[آ-ی]/)
     await widthCheck()
     await page.locator('[data-php-bundle]').click()
     assert.ok(await input('tool_0_php_draft_slice').isChecked())
     assert.ok(await input('tool_0_php_draft_patch').isChecked())
     await page.locator('button[data-select="all"]').click()
     assert.ok((await checkbox.isChecked())&&!(await direct.isChecked()))
     await direct.check()
     await input('read_0').check()
     assert.ok(!(await input('tool_0_php_draft_slice').isChecked()))
     assert.ok(await input('tool_0_php_draft_slice').isDisabled())
     assert.ok((await checkbox.isDisabled())&&!(await direct.isChecked())&&!(await checkbox.isChecked()))
     if(width>400){
       await input('read_0').uncheck()
       await page.locator('button[data-select="none"]').click()
       const search=page.locator('.tool-search')
       await search.fill('draft_create')
       assert.ok(await checkbox.isVisible()&&!await status.isVisible())
       await checkbox.check()
       assert.ok(await page.locator('.tool-warning').isVisible())
       await direct.check()
       await page.locator('button[value="allow"]').click()
       await page.locator('#choice-error').waitFor()
       assert.match(await page.locator('#choice-error').innerText(),/Track requests by ID/)
       await page.locator('#language').click()
       assert.match(await page.locator('#choice-error').innerText(),/پیگیری/)
       assert.ok(await direct.isChecked())
       await page.locator('#language').click()
       await status.check()
       assert.equal(await search.inputValue(),'')
       assert.ok(!await page.locator('.tool-warning').isVisible())
       await input('tool_0_site_info').check()
     }
     await page.locator('button[value="allow"]').click()
     await page.getByText('Complete',{exact:true}).waitFor()
     const {form,url}=submissions.at(-1)
     assert.equal(url.origin+url.pathname,callback)
     assert.equal(url.searchParams.get('state'),params.state)
     assert.equal(form.has('direct_0_draft_create'),width>400)
     const {access_token}=await post('/oauth/token',new URLSearchParams({client_id,resource,code_verifier,
       grant_type:'authorization_code',code:url.searchParams.get('code'),redirect_uri:callback}))
     const list=async()=>{
       const names=[]
       let cursor,pages=0
       do{
         const page=(await post('/api/mcp',{jsonrpc:'2.0',id:1,method:'tools/list',params:cursor?{cursor}:{}},
           {Authorization:'Bearer '+access_token})).result
         assert.ok(page.tools.length&&++pages<=10)
         if(pages===1)assert.ok(page.tools.some(t=>t.name==='site_info'),'verification must be on the first page')
         names.push(...page.tools.map(t=>t.name))
         cursor=page.nextCursor
       }while(cursor)
       assert.equal(new Set(names).size,names.length)
       return names
     }
     const names=await list()
     assert.ok(names.includes('site_info')&&!names.includes('member_role'))
     assert.equal(names.includes('draft_create'),width>400)
     assert.ok(!names.some(n=>n.startsWith('php_draft_')))
     const hint=createHash('sha256').update('fixvibe.resume.v1:'+details.installation_id+':'+details.epoch).digest('hex')
     const events=[]
     const onRequest=req=>{if(req.url()===origin+'/setup')events.push(req.postDataJSON().action)}
     page.on('request',onRequest)
     await page.goto(origin+'/#client=chatgpt&lang=en&resume='+hint)
     await page.locator('#status').filter({hasText:'ChatGPT grant active'}).waitFor({timeout:8000})
     page.off('request',onRequest)
     assert.deepEqual(events,['resume'])
     assert.equal(new URL(page.url()).hash,'')
     const management=page.locator('#sites details').filter({has:page.getByText('Manage access',{exact:true})})
     await management.locator('summary').click()
     await widthCheck()
     if(width>400){
       page.once('dialog',d=>d.accept())
       const response=page.waitForResponse(origin+'/setup')
       await management.locator('div').filter({hasText:'draft_create'}).locator('button').click()
       assert.equal((await response).status(),200)
       assert.ok(!(await list()).includes('draft_create'))
     }
   }
 }finally{
   await context.close()
   if(errors.length)throw errors[0]
 }
}
try{
 for(const name of (process.env.BROWSERS||'chromium').split(',')){
   assert.ok(['chromium','firefox','webkit'].includes(name))
   const browser=await playwright[name].launch({executablePath:name==='chromium'?process.env.CHROME:undefined,
     args:name==='chromium'?['--host-resolver-rules=MAP * ~NOTFOUND']:[]})
   try{await run(browser);console.log('PASS',name,browser.version(),'public v4 desktop/mobile, per-tool consent, read-only and revoke')}
   catch(err){throw Error(name+': '+err.stack.replace(/https?:\/\/[^\s"']+[?#][^\s"']+/g,'[omitted]'))}
   finally{await browser.close()}
 }
}finally{await mf.dispose()}
