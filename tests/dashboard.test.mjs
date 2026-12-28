import test from 'node:test'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFileSync} from 'node:fs'

const origin='https://gateway.test'
const site='sample.test',home='https://'+site
const version=JSON.parse(readFileSync(new URL('../package.json',import.meta.url))).version
const src=readFileSync(new URL('../src/dashboard.html',import.meta.url),'utf8').replaceAll('__VERSION__',version)
const normalized=html=>html.replaceAll('\r\n','\n').trim()
const ok={connected:true,sites:[{site,mode:'review'}]}
const none={connected:false,sites:[]}
const ticket=(target=home,suffix='/wp-json/fixvibe/v1/pair')=>'#pair=FX2.'+Buffer.from(target+suffix).toString('base64url')+'.'+'1'.repeat(32)+'.'+'2'.repeat(48)

let html
// This opt-in switch permits checks while editing. Normal test runs always validate the compiled Worker response.
if(process.env.FXV_DASHBOARD_SOURCE_ONLY==='1')html=src
else{
 const {default:worker}=await import('../dist/server/index.js')
 const res=await worker.fetch(new Request(origin+'/',{headers:{'oai-authenticated-user-id':'synthetic'}}),{})
 assert.equal(res.status,200)
 assert.match(res.headers.get('Cache-Control'),/no-store/)
 assert.match(res.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/)
 assert.notEqual((await worker.fetch(new Request(origin+'/'),{})).status,200)
 html=await res.text()
 assert.equal(normalized(html).replace(/>[0-9a-f]{12}</,'>__ACCOUNT__<')===normalized(src),true,'Stale dashboard in build output. Run npm run build.')
}
const script=html.match(/<script>([\s\S]*?)<\/script>/)?.[1]
assert.ok(script)
assert.ok(html.includes('FIXVIBE-'+version+'.zip'))
class El{
 constructor(tagName,hidden=false){this.tagName=tagName;this.hidden=hidden;this.attrs={};this.children=[];this.value='';this.content=''}
 append(...xs){this.children.push(...xs)}
 setAttribute(name,value){this.attrs[name]=value}
 replaceChildren(){this.content='';this.children=[]}
 set textContent(value){this.replaceChildren();this.content=String(value)}
 get textContent(){return this.content+this.children.map(c=>c.textContent).join(' ')}
}
const store=()=>{
 const items=new Map()
 return {setItem:(k,v)=>items.set(k,v),getItem:k=>items.get(k),removeItem:k=>items.delete(k)}
}
const flush=()=>new Promise(resolve=>setImmediate(resolve))
const event={preventDefault(){}}
async function render({hash='',session=store(),reply=()=>none}={}){
 const el=Object.fromEntries([...html.matchAll(/<(\w+)[^>]* id="([^"]+)"([^>]*)>/g)].map(([,tag,id,rest])=>[id,new El(tag,/\bhidden\b/.test(rest))]))
 const requests=[],location={hash,assign(url){this.next=url},replace(url){this.replaced=url}}
 const buttons=Object.values(el).filter(e=>e.tagName==='button')
 const fetch=async(path,opts)=>{
  const body=JSON.parse(opts.body)
  requests.push({body,path,method:opts.method,marker:opts.headers['X-Fixvibe']})
  const result=reply(body)
  return result instanceof Response?result:Response.json(result)
 }
 runInNewContext(script,{URL,URLSearchParams,atob,sessionStorage:session,location,history:{replaceState(){location.hash=''}},
  document:{getElementById:id=>el[id],querySelectorAll:()=>buttons,createElement:t=>new El(t)},fetch,confirm:()=>true},{timeout:2000})
 await flush()
 return {el,requests,location}
}
test('dashboard opens, requests status privately and validates install address',async()=>{
 const p=await render()
 assert.deepEqual(p.requests,[{body:{action:'status'},path:'/setup',method:'POST',marker:'setup'}])
 assert.match(p.el.state.textContent,/هنوز سایتی/)
 for(const bad of ['wrong','http://sample.test/',home+'?x=1',home+'#page','https://x:y@sample.test/']){
  p.el.home.value=bad
  p.el.start.onsubmit(event)
  assert.equal(p.location.next,undefined)
  assert.match(p.el.state.textContent,/HTTPS/)
 }
})
test('new domain waits for consent, clears the fragment and shows verified reuse notice',async()=>{
 const hash=ticket()
 const p=await render({hash,reply:()=>({...ok,notice:'اتصال موجود با وردپرس بررسی شد.'})})
 assert.equal(p.location.hash,'')
 assert.equal(p.el.approve.hidden,false)
 assert.equal(p.el.domain.textContent,home)
 assert.equal(p.requests.length,0)
 p.el.accept.onclick()
 assert.equal(p.el.accept.disabled,true)
 await flush()
 assert.equal(p.el.approve.hidden,true)
 assert.equal(p.el.accept.disabled,false)
 assert.deepEqual(p.requests.map(r=>r.body),[{action:'pair',ticket:hash.slice(6),origin:home}])
 assert.match(p.el.state.textContent,/اتصال موجود/)
 assert.equal(p.el.list.children[0].children[0].children[0].textContent,site)
 const c=await render({hash,session:{}})
 c.el.cancel.onclick()
 assert.equal(c.location.replaced,'/')
 assert.equal(c.requests.length,0)
})
test('keeping a private grant sends nothing, replacing sends only the bound proof with the original invitation',async()=>{
 const replacement={iv:'stub',box:'opaque'}
 for(const keep of [true,false]){
  const p=await render({hash:ticket(),reply:q=>q.replace?ok:{...ok,existing:site,replacement}})
  p.el.accept.onclick()
  await flush()
  assert.equal(p.el.replaceBox.hidden,false)
  assert.equal(p.el.replaceSite.textContent,site)
  assert.equal(p.requests.length,1)
  if(keep)p.el.keepKey.onclick()
  else p.el.replaceKey.onclick()
  await flush()
  assert.equal(p.el.replaceBox.hidden,true)
  assert.equal(p.el.replaceKey.onclick,null)
  assert.equal(p.requests.length,keep?1:2)
  if(!keep)assert.deepEqual(p.requests[1].body,{...p.requests[0].body,replace:replacement})
 }
})
test('automatic return only when the pending origin and installation path match',async()=>{
 for(const [suffix,other,route] of [['','','/wp-json/fixvibe/v1/pair'],['/','','/index.php?rest_route=/fixvibe/v1/pair'],['/sub/','/sub','/wp-json/fixvibe/v1/pair']]){
   const ss=store(), p=await render({session:ss})
   p.el.home.value=home+suffix
   p.el.start.onsubmit(event)
   assert.equal(p.location.next,home+other+'/wp-admin/admin.php?page=fixvibe')
   const back=await render({hash:ticket(home+other,route),session:ss})
   assert.equal(back.requests[0].body.action,'pair')
   assert.equal(ss.getItem('requested'),undefined)
 }
 for(const target of ['https://other.test','https://sample.test/other']){
   const ss=store(),p=await render({session:ss})
   p.el.home.value=home
   p.el.start.onsubmit(event)
   const back=await render({hash:ticket(target),session:ss})
   assert.equal(back.requests.length,0)
   assert.equal(back.el.domain.textContent,target)
 }
})
test('invalid tickets, setup rejection, network failure and secret clearing',async()=>{
 const invalid=await render({hash:'#pair=wrong'})
 assert.match(invalid.el.state.textContent,/معتبر نیست/)
 assert.equal(invalid.requests.length,0)
 const p=await render({hash:ticket(),reply:()=>({error:'مجوز منقضی شده است.'})})
 p.el.accept.onclick()
 await flush()
 assert.match(p.el.state.textContent,/منقضی/)
 const net=await render({reply:()=>new Response(null,{status:403})})
 net.el.secret.value='synthetic'
 net.el.url.value=home
 net.el.pair.onsubmit(event)
 await flush()
 assert.equal(net.el.secret.value,'')
 assert.equal(net.el.accept.disabled,false)
 assert.match(net.el.state.textContent,/ورود به حساب/)
})
test('inspect/back toggles the correct site, hides history when closed, rejects mismatches',async()=>{
 const health={site,wordpress:true,read:true,write:'management_review',host:true,recovery:'configured',version:'legacy',upgrade:true}
 const p=await render({reply:body=>body.action==='status'?ok:{health,log:[{name:'read_file',status:'verified',ms:3,bytes:19,at:1}]}})
 const [,probe,,report]=p.el.list.children[0].children
 assert.equal(report.hidden,true)
 await probe.onclick()
 assert.deepEqual(p.requests[1].body,{action:'inspect',site})
 assert.equal(report.hidden,false)
 assert.match(report.textContent,/مدیریت با تأیید/)
 assert.match(report.textContent,/read_file/)
 assert.match(report.textContent,/undo_patch/)
 assert.equal(probe.textContent,'بازگشت')
 await probe.onclick()
 assert.equal(report.hidden,true)
 assert.equal(probe.attrs['aria-expanded'],'false')
 assert.equal(p.requests.length,2)
 health.site='another.test'
 await probe.onclick()
 assert.match(report.textContent,/نتیجه دریافت نشد/)
 assert.equal(probe.disabled,false)
})
