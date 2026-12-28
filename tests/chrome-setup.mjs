import {chromium} from '../qa/node_modules/playwright/index.mjs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const path=resolve(process.env.FXV_EXTENSION_PATH||'chrome')
const ctx=await chromium.launchPersistentContext('',{headless:true,ignoreDefaultArgs:['--disable-extensions'],executablePath:process.env.CHROME,args:['--enable-unsafe-extension-debugging']})
try{
 let id
 if(!ctx.serviceWorkers().length){
  try{const session=await ctx.browser().newBrowserCDPSession();({id}=await session.send('Extensions.loadUnpacked',{path}));console.log('unpacked',id)}catch(e){console.log(e.message.slice(0,130))}
 }
 if(id){
  const check=await ctx.newPage()
  await check.goto('chrome-extension://'+id+'/manifest.json')
  console.log(await check.title())
  await check.close()
 }
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:4500}).catch(()=>null)
 console.log('Extension worker',!!worker)
 assert.ok(worker)
 let page=ctx.pages()[0]
 const url='https://chatgpt.com/plugins'
 let fixture=''
 await ctx.route('**/*',route=>route.request().url()===url?route.fulfill({contentType:'text/html',body:fixture}):route.abort())
 const form='<dialog open><input type="text" placeholder="Custom Tool"><input type="url" aria-label="Server URL"><select><option>OAuth</option></select><input type="checkbox"><button onclick="window.submitted=true">Create</button></dialog>'
 const base='<button onclick="document.querySelector(\'div\').hidden=false">Add</button><div hidden><button role="menuitem" onclick="document.querySelector(\'section\').hidden=false">Add custom MCP server</button></div><section hidden>'+form+'</section>'
 for(const kind of ['ordinary','new','existing','occupied','wrong-auth']){
  fixture=kind==='existing'?'<a href="/plugins/own">FIXVIBE 4</a>'+base:kind==='occupied'?base.replace('type="url"','type="url" value="https://existing.example/"'):kind==='wrong-auth'?base.replace('OAuth','None'):base
  if(kind==='ordinary')await page.goto(url)
  else{
   const next=ctx.waitForEvent('page')
   await worker.evaluate(()=>launchFixvibe())
   page=await next
   await page.waitForURL(url)
  }
  if(kind!=='ordinary')await page.locator('aside').waitFor({state:'attached',timeout:4500})
  if(kind==='new')await page.waitForFunction(()=>document.querySelector('input[type=url]').value!=='',null,{timeout:3500})
  assert.equal(await page.locator('input[type=url]').inputValue(),kind==='new'?'https://fixvibe-connect.fixam01.chatgpt.site/api/mcp':kind==='occupied'?'https://existing.example/':'')
  assert.equal(await page.locator('input[type=text]').inputValue(),kind==='new'?'FIXVIBE 4':'')
  assert.equal(await page.locator('input[type=checkbox]').isChecked(),false)
  assert.equal(await page.evaluate(()=>window.submitted),undefined)
  console.log('PASS',kind)
 }
}finally{await ctx.close()}
