import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {fixture,form} from './client-fixture.mjs'
import {callback,audience} from '../src/central-store.js'
import {authorized,revoke} from '../src/central-oauth.js'

const local='http://127.0.0.1:53421/callback'
const denied=code=>error=>error.data?.code===code
const bearer=value=>new Request(audience,{headers:{Authorization:'Bearer '+value}})
const dcr=(fixture,url)=>fixture.registration({redirect_uris:[url],token_endpoint_auth_method:'none'})

async function login(f,redirect_uri=local){
 const {client_id}=await dcr(f,redirect_uri)
 const code_verifier=randomBytes(48).toString('base64url')
 const params={client_id,redirect_uri,state:randomUUID(),response_type:'code',resource:audience,
   code_challenge_method:'S256',code_challenge:createHash('sha256').update(code_verifier).digest('base64url')}
 const {submit,html}=await f.prompt(params)
 assert.ok(html.includes('role="alert"')&&html.includes(redirect_uri))
 const dest=await submit()
 assert.equal(dest.origin+dest.pathname,redirect_uri)
 assert.equal(dest.searchParams.get('state'),params.state)
 assert.ok(dest.searchParams.has('code'))
 return {params,exchange:{client_id,code_verifier,redirect_uri,resource:audience,grant_type:'authorization_code',code:dest.searchParams.get('code')}}
}
test('native DCR is off by default, web callback remains available',async()=>{
 const f=await fixture()
 delete f.env.FXV_CODEX_LOOPBACK
 await assert.rejects(dcr(f,local),denied('invalid_redirect_uri'))
 assert.deepEqual((await dcr(f,callback)).redirect_uris,[callback])
})
test('native DCR requires an exact IP, explicit port and callback path',async()=>{
 const f=await fixture()
 for(const address of ['http://localhost:5000/callback','https://example.org/callback','http://127.0.0.1:0/callback',
  'http://127.0.0.1:65536/callback',local+'?q=a',local+'#a',local+'/',local.replace('127.0.0.1','127.0.0.2'),local.replace('127.0.0.1','u@127.0.0.1')])
  await assert.rejects(dcr(f,address),denied('invalid_redirect_uri'))
 await assert.rejects(f.registration({redirect_uris:[callback,local]}),denied('invalid_redirect_uri'))
 await login(f,'http://[::1]:42013/callback')
})
test('native authorization, consent and PKCE stay bound to the exact registered redirect',async()=>{
 const f=await fixture(),{params,exchange}=await login(f)
 const other=local.replace('53421','53422')
 await assert.rejects(f.prompt({...params,redirect_uri:other}),denied('invalid_request'))
 await assert.rejects(f.exchange({...exchange,redirect_uri:other}),denied('invalid_grant'))
 await assert.rejects(f.exchange({...exchange,code_verifier:randomBytes(48).toString('base64url')}),denied('invalid_grant'))
 await assert.rejects(f.exchange({...exchange,client_id:(await dcr(f,callback)).client_id,redirect_uri:callback}),denied('invalid_grant'))
 const result=await f.exchange(exchange)
 await assert.rejects(f.exchange(exchange),denied('invalid_grant'))
 const auth=await authorized(bearer(result.access_token),f.env)
 assert.equal(auth.sub,f.sub)
 assert.deepEqual(auth.sites[0].v4.tools,{site_info:'read'})
 const second=await f.prompt(params)
 const dest=await second.submit('deny')
 assert.equal(dest.origin+dest.pathname,local)
 assert.equal(dest.searchParams.get('error'),'access_denied')
 assert.equal(dest.searchParams.get('code'),null)
})
test('native pilot switch blocks in-flight consent, refresh and reads but permits revocation',async()=>{
 const f=await fixture(),{params,exchange}=await login(f)
 const result=await f.exchange(exchange)
 const next=await f.prompt(params)
 f.env.FXV_CODEX_LOOPBACK='0'
 await assert.rejects(next.submit(),denied('consent_expired'))
 assert.equal(await authorized(bearer(result.access_token),f.env),null)
 const refresh={grant_type:'refresh_token',client_id:params.client_id,refresh_token:result.refresh_token}
 await assert.rejects(f.exchange(refresh),denied('invalid_client'))
 await revoke(form({client_id:params.client_id,token:result.refresh_token}),f.env)
 f.env.FXV_CODEX_LOOPBACK='1'
 await assert.rejects(f.exchange(refresh),denied('invalid_grant'))
})
