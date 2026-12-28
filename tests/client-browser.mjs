// Isolated OAuth consent test. All requests are intercepted in Playwright.
// Stop at the redirect boundary, never send a real network request.
import {createRequire} from 'node:module'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {fixture} from './client-fixture.mjs'
import {origin,audience} from '../src/central-store.js'
import {authorized} from '../src/central-oauth.js'
import worker from '../dist/central/index.js'
const playwright=createRequire(new URL('../qa/package.json',import.meta.url))('playwright')
const redirect_uri='http://127.0.0.1:54133/callback'
for(const name of (process.env.BROWSERS||'chromium').split(',')){
 const browser=await playwright[name].launch({executablePath:name==='chromium'?process.env.CHROME:undefined})
 try{
  const f=await fixture()
  const {client_id}=await f.registration({redirect_uris:[redirect_uri]})
  const code_verifier=randomBytes(48).toString('base64url'),state=randomUUID()
  const request={client_id,state,redirect_uri,response_type:'code',resource:audience,
   code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},locale:'en-US'})
  const failures=[]
  let returned
  page.setDefaultTimeout(7500)
  page.on('pageerror',()=>failures.push('script'))
  await page.context().route('**/*',async route=>{
   try{
    const req=route.request(),url=new URL(req.url())
    assert.equal(url.origin,origin)
    const headers={...await req.allHeaders(),...f.identity}
    const res=await worker.fetch(new Request(url,{headers,method:req.method(),body:req.postDataBuffer()}),f.env)
    if(res.status===303){
     assert.equal(req.method(),'POST')
     assert.equal(headers.origin,origin)
     assert.equal(res.headers.get('referrer-policy'),'no-referrer')
     returned=new URL(res.headers.get('location'))
     assert.equal(returned.origin+returned.pathname,redirect_uri)
     assert.equal(returned.searchParams.get('state'),state)
     return await route.fulfill({contentType:'text/html',body:'<p>Callback captured</p>'})
    }
    assert.equal(res.status,200)
    const csp=res.headers.get('content-security-policy')
    if(url.pathname==='/oauth/authorize')assert.ok(csp.split('form-action ').pop().includes(redirect_uri))
    else assert.ok(!csp.includes(redirect_uri))
    await route.fulfill({status:200,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())})
   }catch(error){failures.push(error.code||'unexpected');await route.abort()}
  })
  await page.goto(origin+'/oauth/authorize?'+new URLSearchParams(request))
  assert.ok((await page.locator('body').innerText()).includes(redirect_uri))
  assert.equal(await page.locator('[name=site_0]').isChecked(),true)
  await page.locator('button[value=allow]').click()
  await page.getByText('Callback captured').waitFor()
  assert.deepEqual(failures,[])
  const result=await f.exchange({client_id,redirect_uri,code_verifier,code:returned.searchParams.get('code'),resource:audience,grant_type:'authorization_code'})
  const auth=await authorized(new Request(audience,{headers:{Authorization:'Bearer '+result.access_token}}),f.env)
  assert.deepEqual(auth.sites[0].v4.tools,{site_info:'read'})
  console.log('PASS '+name+' scoped local callback policy, consent POST, captured redirect and isolated token exchange')
 }finally{await browser.close()}
}
