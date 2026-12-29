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
 await ctx.route('**/*',route=>route.request().url()===url?route.fulfill({contentType:'text/html; charset=utf-8',body:fixture}):route.abort())
 const form='<dialog open><input type="text" placeholder="Custom Tool"><input type="url" aria-label="Server URL"><select><option>OAuth</option></select><input type="checkbox"><button onclick="window.submitted=true">Create</button></dialog>'
 const base='<button onclick="document.querySelector(\'div\').hidden=false">Add</button><div hidden><button role="menuitem" onclick="document.querySelector(\'section\').hidden=false">Add custom MCP server</button></div><section hidden>'+form+'</section>'
 for(const kind of ['ordinary','new','existing','occupied','wrong-auth','late','persian','ambiguous','wrong-field','unrelated','implicit-text','duplicate-text','french','spanish']){
  fixture=kind==='existing'?'<a href="/plugins/own">FIXVIBE 4</a>'+base:kind==='occupied'?base.replace('type="url"','type="url" value="https://existing.example/"'):kind==='wrong-auth'?base.replace('OAuth','None'):base
  if(kind==='late')fixture=base+'<span id="label">FIXVIBE 5 Example</span><script>setTimeout(()=>document.body.insertAdjacentHTML("beforeend",\'<a style="display:block;width:40px;height:40px" aria-labelledby="label" href="/plugins/own"></a>\'),500)</script>'
  if(kind==='persian')fixture='<html lang="fa">'+base.replace('>Add<','>افزودن<').replace('Add custom MCP server','افزودن سرور MCP سفارشی').replace('Custom Tool','ابزار سفارشی').replace('Server URL','نشانی سرور')+'</html>'
  if(kind==='implicit-text')fixture=base.replace('type="text" ','')
  if(kind==='duplicate-text')fixture=base.replace('type="text"','placeholder="Second field"><input type="text"')
  if(kind==='french')fixture=base.replace('>Add<','>Ajouter<').replace('Add custom MCP server','Ajouter un serveur MCP personnalisé').replace('Custom Tool','Outil personnalisé').replace('Server URL','URL du serveur')
  if(kind==='spanish')fixture=base.replace('>Add<','>Añadir<').replace('Add custom MCP server','Añadir servidor MCP personalizado').replace('Custom Tool','Herramienta personalizada').replace('Server URL','URL del servidor')
  if(kind==='ambiguous')fixture+='<button>Add</button>'
  if(kind==='wrong-field')fixture=base.replace('Server URL','Callback URL')
  if(kind==='unrelated')fixture+=form
  if(kind==='ordinary')await page.goto(url)
  else{
   const next=ctx.waitForEvent('page')
   await worker.evaluate(()=>launchFixvibe())
   page=await next
   await page.waitForURL(url)
  }
  if(kind!=='ordinary')await page.locator('aside').waitFor({state:'attached',timeout:4500})
  const fill=['new','persian','implicit-text','french','spanish'].includes(kind)
  if(fill)await page.waitForFunction(()=>document.querySelector('input[type=url]').value!=='',null,{timeout:5500})
  if(['wrong-field','wrong-auth','occupied','duplicate-text'].includes(kind))await page.locator('section dialog').waitFor({timeout:5000})
  if(['existing','late','ambiguous','unrelated'].includes(kind)){
   await page.waitForTimeout(1800)
   assert.equal(await page.locator('section dialog').isVisible(),false)
  }
  for(const input of await page.locator('input[type=url]').all())assert.equal(await input.inputValue(),fill?'https://fixvibe-connect.fixam01.chatgpt.site/api/mcp':kind==='occupied'?'https://existing.example/':'')
  for(const input of await page.locator('input[type=text],input:not([type])').all())assert.equal(await input.inputValue(),fill?'FIXVIBE 5':'')
  for(const input of await page.locator('input[type=checkbox]').all())assert.equal(await input.isChecked(),false)
  assert.equal(await page.evaluate(()=>window.submitted),undefined)
  console.log('PASS',kind)
 }
}finally{await ctx.close()}
