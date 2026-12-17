import {Miniflare} from 'miniflare'
import {build} from 'esbuild'
import {randomBytes,createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const base='https://gateway.test',redirect_uri='https://chatgpt.com/connector_platform_oauth_redirect'
const script=(await build({entryPoints:['worker.js'],bundle:true,format:'esm',external:['cloudflare:*'],write:false})).outputFiles[0].text
const mf=new Miniflare({modules:true,script,compatibilityDate:'2026-06-01',compatibilityFlags:['global_fetch_strictly_public'],bindings:{PUBLIC_ORIGIN:base,PAIRING_SECRET:randomBytes(32).toString('base64'),CHATGPT_LISTING:'https://chatgpt.com/test-only'},kvNamespaces:['OAUTH_KV'],outboundService:async req=>{
const host=new URL(req.url).hostname
const key='fxv_'+(host==='a.test'?'a':'b').repeat(16)+'_'+'a'.repeat(64)
if(req.url.endsWith('pair'))return Response.json({key})
assert.equal(req.headers.get('authorization'),'Bearer '+key)
return Response.json({result:{content:[{type:'text',text:host}]}})
}})
const get=(p,opts)=>mf.dispatchFetch(base+p,{redirect:'manual',...opts})
const post=(p,o,h={})=>get(p,{method:'POST',headers:{'Content-Type':'application/json',...h},body:JSON.stringify(o)})
const check=async(r,n=200)=>{if(r.status!==n)throw Error(r.status+' '+(await r.text()).slice(0,320));return r}
try{
await check(await post('/mcp',{}),401)
const reg=await post('/register',{redirect_uris:[redirect_uri],client_name:'ChatGPT',token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']})
const {client_id}=await (await check(reg,201)).json()
async function login(host){
const verifier=randomBytes(40).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url')
const path='/authorize?'+new URLSearchParams({response_type:'code',client_id,redirect_uri,code_challenge:challenge,code_challenge_method:'S256',scope:'wordpress offline_access',state:crypto.randomUUID(),resource:base+'/mcp'})
const ticket='FX2.'+Buffer.from('https://'+host+'/wp-json/fixvibe/v1/pair').toString('base64url')+'.'+randomBytes(16).toString('hex')+'.'+'a'.repeat(48)
const start=origin=>get('/start',{method:'POST',headers:{origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({ticket}).toString()})
await check(await start('https://wrong.test'),400)
const first=await check(await start('https://'+host),303)
assert.equal(first.headers.get('location'),'https://chatgpt.com/test-only')
const saved=first.headers.get('set-cookie').split(';')[0]
assert.ok(!saved.includes(ticket))
await check(await get(path),400)
await check(await get(path,{headers:{cookie:saved+'bad'}}),400)
const form=await check(await get(path,{headers:{cookie:saved}})),cookie=saved+'; '+form.headers.get('set-cookie').split(';')[0]
const html=await form.text()
assert.ok(html.includes(host)&&!html.includes('name="code"'))
const nonce=html.match(/name="nonce" value="([^"]+)"/)[1]
const submit=origin=>get(path,{method:'POST',headers:{cookie,origin,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({nonce}).toString()})
await check(await submit('https://other.test'),400)
const redirect=await check(await submit(base),303)
assert.ok(redirect.headers.get("set-cookie").includes("__Host-fxpair=;"))
const access=new URL(redirect.headers.get('location')).searchParams.get('code')
const exchange=()=>get('/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id,grant_type:'authorization_code',code:access,code_verifier:verifier,redirect_uri,resource:base+'/mcp'}).toString()})
const token=await (await check(await exchange())).json()
assert.ok(token.access_token)
if(host==='replay.test')assert.ok((await exchange()).status>=400)
return token.access_token
}
await login('replay.test');const a=await login('a.test'),b=await login('b.test')
for(const [token,host] of [[a,'a.test'],[b,'b.test'],[a,'a.test']]){
const r=await check(await post('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'site_info',arguments:{url:'https://other.test'}}},{authorization:'Bearer '+token}))
assert.equal((await r.json()).result.content[0].text,host)
}
console.log('PASS OAuth PKCE, CSRF, replay, two independent customers')
}finally{await mf.dispose()}


