import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { workerFixture } from './worker-fixture.mjs'

const origin = 'https://fixvibe-connect.fixam01.chatgpt.site'
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
const resource = origin + '/api/mcp'
const a = 'a.example.org', b = 'b.example.org'
const accounts = ['owner-a', 'owner-b']
const hex = n => randomBytes(n).toString('hex')
const identity = owner => owner ? { 'oai-authenticated-user-id': owner } : {}
const issued = new Map(), writes = []

// Each synthetic WordPress site issues a distinct key, bound to its own host.
async function wordpress(req) {
  const url = new URL(req.url)
  const site = url.hostname
  const entry = issued.get(site)
  const deny = () => new Response(null, { status: 403 })
  if (!entry || req.method !== 'POST' || url.protocol !== 'https:' || req.headers.has('oai-authenticated-user-id')) return deny()
  if (url.pathname === '/wp-json/fixvibe/v1/pair') {
    if (entry.used || req.headers.get('x-fx-id') !== entry.id || req.headers.get('x-fx-code') !== entry.secret) return deny()
    entry.used = true
    return Response.json({ central: true, site, key: entry.key, expires: new Date(Date.now() + 86400000).toISOString() })
  }
  if (!entry.used || req.headers.get('Authorization') !== 'Bearer ' + entry.key) return deny()
  if (url.pathname.endsWith('/disconnect')) {
    issued.delete(site)
    return Response.json({ revoked: true })
  }
  const { params } = await req.json()
  if (params.site_id !== site) return deny()
  const result = data => Response.json({ result: { content: [{ type: 'text', text: JSON.stringify(data) }] } })
  if (params.name === 'connector_status') return result({ site, central: true, read: true, review: true, management: false, draft_direct: false })
  if (params.name === 'site_info') return result({ central: true, url: url.origin, title: site, mode: 'review' })
  if (params.name === 'check_approval_status' && params.arguments.ticket === entry.pending) return result({ status: 'pending' })
  if (params.name !== 'rest_api') return deny()
  if (params.arguments.method === 'GET') return result({ status: 200, data: [{ id: 1, title: site, status: 'publish' }] })
  if (params.arguments.method !== 'POST' || !url.pathname.endsWith('/intent') || !params.request_id) return deny()
  writes.push({ site, id: params.request_id })
  entry.pending = hex(12)
  return result({ pending_approval: entry.pending })
}

const mf = await workerFixture({
  modules: true, compatibilityDate: '2026-06-01', script: fs.readFileSync('dist/central/index.js', 'utf8'),
  bindings: { FXV_SECRET: randomBytes(32).toString('base64') }, r2Buckets: ['BUCKET'], outboundService: wordpress
})
after(() => mf.dispose())
const send = (path, headers = {}, body) => mf.dispatchFetch(origin + path, {
  method: body === undefined ? 'GET' : 'POST', headers, body, redirect: 'manual'
})
const post = (path, body, headers) => send(path, { 'Content-Type': 'application/json', ...headers }, JSON.stringify(body))
const form = (path, data, headers) => send(path, { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, new URLSearchParams(data).toString())
const setup = (owner, data) => post('/setup', data, { ...identity(owner), Origin: origin, 'X-Fixvibe': 'setup' })
async function pair(owner, site) {
  const entry = { id: hex(16), secret: hex(24), key: 'fxv_' + hex(8) + '_' + hex(32) }
  issued.set(site, entry)
  const encoded = Buffer.from('https://' + site + '/wp-json/fixvibe/v1/pair').toString('base64url')
  const ticket = ['FX2', encoded, entry.id, entry.secret].join('.')
  const response = await setup(owner, { action: 'pair', site, ticket })
  assert.equal(response.status, 200)
  assert.ok((await response.json()).sites.some(s => s.site === site))
}
before(async () => {
  await pair(accounts[0], a)
  await pair(accounts[1], b)
})

test('fresh connections inspect the exact site and repeated website setup preserves the existing grant until explicit replacement',async()=>{
 const user='repeat-user',site='repeat.example.org'
 await pair(user,site)
 const live=await (await setup(user,{action:'inspect',site})).json()
 assert.equal(live.verification.verified,true)
 assert.equal(live.verification.site,site)
 assert.equal(typeof live.verification.latency_ms,'number')
 assert.match(live.display_scope,/^[a-f0-9]{64}$/)
 assert.match(live.sites[0].display_key,/^[a-f0-9]{64}$/)
 const other=await (await setup('another-user',{action:'status'})).json()
 assert.notEqual(other.display_scope,live.display_scope)
 assert.equal(other.sites.length,0)
 assert.equal((await setup(user,{action:'inspect',site:live.sites[0].display_key})).status,404)
 assert.equal((await setup('another-user',{action:'inspect',site})).status,404)
 const ticket=['FX2',Buffer.from('https://'+site+'/wp-json/fixvibe/v1/pair').toString('base64url'),hex(16),hex(24)].join('.')
 const proposal={action:'pair',site,ticket,preserve:true}
 const kept=await (await setup(user,proposal)).json()
 assert.equal(kept.verification.verified,true)
 assert.ok(kept.replace)
 assert.deepEqual(kept.sites,live.sites)
 assert.equal((await setup(user,{...proposal,replace:kept.replace,profile:'read'})).status,409)
 assert.equal((await setup('another-user',{...proposal,replace:kept.replace})).status,409)
 const [, ,id,secret]=ticket.split('.')
 issued.set(site,{id,secret,key:'fxv_'+hex(8)+'_'+hex(32)})
 const changed=await (await setup(user,{...proposal,replace:kept.replace})).json()
 assert.equal(changed.paired,site)
 assert.equal(changed.verification.verified,true)
 assert.equal(changed.display_scope,live.display_scope)
 assert.notEqual(changed.sites[0].display_key,live.sites[0].display_key)
 assert.equal((await setup(user,{...proposal,replace:kept.replace})).status,409)
 issued.delete(site)
 const failed=await (await setup(user,{action:'inspect',site})).json()
 assert.equal(failed.verification.verified,false)
})

async function register() {
  const r = await post('/oauth/register', { redirect_uris: [callback], token_endpoint_auth_method: 'none' })
  assert.equal(r.status, 201)
  const data = await r.json()
  assert.ok(data.client_id && !data.client_secret)
  return data.client_id
}
function authorization(client_id) {
  const verifier = randomBytes(48).toString('base64url')
  const params = {
    client_id, redirect_uri: callback, response_type: 'code', state: randomUUID(), resource,
    scope: 'wordpress offline_access', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url')
  }
  return { params, verifier }
}
const authorize = (params, user) => send('/oauth/authorize?' + new URLSearchParams(params), identity(user))
async function consent(params, user) {
  const page = await authorize(params, user)
  assert.equal(page.headers.get('Referrer-Policy'), 'strict-origin')
  assert.equal(page.status, 200)
  const html = await page.text()
  const flow = html.match(/name="flow" value="([^"]+)"/)?.[1]
  assert.ok(flow, 'Missing authorization consent')
  return { flow, html }
}
const choose = (flow, user, choice = 'allow', from = origin) =>
  form('/oauth/authorize', { flow, choice, site_0: '1' }, { ...identity(user), Origin: from })
function returned(response, state, error = null) {
  assert.equal(response.status, 303)
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer')
  const url = new URL(response.headers.get('Location'))
  assert.ok(url.origin + url.pathname === callback)
  assert.ok(url.searchParams.get('iss') === origin && url.searchParams.get('state') === state)
  assert.ok(url.searchParams.get('error') === error)
  const code = url.searchParams.get('code')
  assert.ok(error ? !code : !!code)
  return code
}
async function grant(user) {
  const client_id = await register()
  const { params, verifier } = authorization(client_id)
  const { flow } = await consent(params, user)
  const code = returned(await choose(flow, user), params.state)
  return { client_id, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: callback, resource }
}
const exchange = params => form('/oauth/token', params)
async function issue(params) {
  const response = await exchange(params)
  assert.equal(response.status, 200)
  assert.ok(response.headers.get('Cache-Control')?.includes('no-store'))
  const result = await response.json()
  assert.ok(result.access_token && result.refresh_token && result.token_type === 'Bearer')
  assert.ok(result.expires_in > 0 && result.expires_in <= 900 && result.resource === resource)
  return result
}
const request = (token, name = 'connection_status', args = {}, owner) => post('/api/mcp', {
  jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args }
}, { ...identity(owner), ...(token ? { Authorization: 'Bearer ' + token } : {}) })
async function call(token, name, args, denied = false) {
  const response = await request(token, name, args)
  assert.equal(response.status, 200)
  const { result } = await response.json()
  assert.equal(!!result.isError, denied, name + ' authorization mismatch')
  return JSON.parse(result.content[0].text)
}

test('OAuth discovery, external bearer challenge and restricted registration', async () => {
  const doc = await (await send('/.well-known/oauth-authorization-server')).json()
  assert.ok(doc.issuer === origin && doc.authorization_response_iss_parameter_supported)
  assert.ok(doc.registration_endpoint === origin + '/oauth/register' && doc.token_endpoint === origin + '/oauth/token')
  assert.deepEqual(doc.code_challenge_methods_supported, ['S256'])
  const metadataPath = '/.well-known/oauth-protected-resource/api/mcp'
  const meta = await (await send(metadataPath)).json()
  assert.ok(meta.resource === resource && meta.authorization_servers[0] === origin)
  const anon = await request(null, 'connection_status', {}, accounts[0])
  assert.equal(anon.status, 401)
  assert.ok(anon.headers.get('WWW-Authenticate')?.includes(origin + metadataPath))
  assert.ok((await anon.json()).result._meta['mcp/www_authenticate'].length > 0)
  const blocked = await post('/oauth/register', { redirect_uris: [callback, 'https://other.example.org/return'] })
  assert.equal(blocked.status, 400)
  assert.equal((await blocked.json()).error, 'invalid_redirect_uri')
})

test('Authorization requires signed-in same-user consent, exact origin, resource and S256', async () => {
  const { params } = authorization(await register())
  assert.ok((await (await authorize(params)).text()).includes('/signin-with-chatgpt'))
  returned(await authorize({ ...params, code_challenge_method: 'plain' }, accounts[0]), params.state, 'invalid_request')
  returned(await authorize({ ...params, resource: origin }, accounts[0]), params.state, 'invalid_request')
  returned(await authorize({ ...params, scope: 'wordpress management' }, accounts[0]), params.state, 'invalid_scope')
  const { flow, html } = await consent(params, accounts[0])
  assert.ok(html.includes(a) && !html.includes(b))
  assert.equal((await choose(flow, accounts[1])).status, 403)
  const opaque = await choose(flow, accounts[0], 'allow', 'null')
  assert.equal(opaque.status, 403)
  assert.match(await opaque.text(), /invalid_origin/)
  assert.equal((await choose(flow, accounts[0], 'allow', 'https://other.example.org')).status, 403)
  returned(await choose(flow, accounts[0], 'deny'), params.state, 'access_denied')
  returned(await choose(flow, accounts[0]), params.state, 'invalid_request')
  const fresh = await consent(params, accounts[0])
  returned(await choose(fresh.flow, accounts[0]), params.state)
  returned(await choose(fresh.flow, accounts[0]), params.state, 'invalid_request')
})

test('Code exchange checks verifier, client, callback and resource, then rejects replay', async () => {
  const params = await grant(accounts[0])
  for (const mismatch of [{ code_verifier: hex(26) }, { client_id: await register() }, { redirect_uri: origin }, { resource: origin }]) {
    assert.equal((await exchange({ ...params, ...mismatch })).status, 400)
  }
  const tokens = await issue(params)
  assert.equal((await exchange(params)).status, 400)
  assert.equal((await request(tokens.refresh_token)).status, 401)
  assert.equal((await request(params.code)).status, 401)
})

test('Bearer grants isolate accounts and permit only public reads and review proposals', async () => {
  const one = (await issue(await grant(accounts[0]))).access_token
  const two = (await issue(await grant(accounts[1]))).access_token
  const names = async token => (await call(token, 'connection_status')).sites.map(s => s.site)
  assert.deepEqual(await names(one), [a])
  assert.deepEqual(await names(two), [b])
  assert.ok((await (await request(one, 'site_info', { site: b }, accounts[1])).json()).result.isError)
  await call(two, 'site_info', { site: a }, true)
  const target = { site: a, route: '/wp/v2/posts' }
  assert.equal((await call(one, 'read_content', target)).data[0].title, a)
  await call(one, 'read_content', { site: a, route: '/wp/v2/settings' }, true)
  await call(one, 'read_file', { site: a, path: 'example.css' }, true)
  const proposal = { ...target, request_id: randomUUID(), params: { title: 'Editorial review' } }
  await call(one, 'change_content', { ...proposal, params: { status: 'publish' } }, true)
  await call(two, 'change_content', proposal, true)
  const pending = await call(one, 'change_content', proposal)
  assert.ok(pending.pending_approval && !pending.applied)
  assert.deepEqual(writes, [{ site: a, id: proposal.request_id }])
  assert.equal((await call(one, 'check_approval_status', { site: a, ticket: pending.pending_approval })).status, 'pending')
  const extra = 'extra.example.org'
  await pair(accounts[0], extra)
  assert.deepEqual(await names(one), [a])
  await call(one, 'site_info', { site: extra }, true)
  assert.ok((await (await setup(accounts[0], { action: 'disconnect', site: extra })).json()).revoked)
})

test('Refresh rotates credentials, previous-refresh replay ends that grant only, explicit revocation works', async () => {
  const one = await grant(accounts[0]), two = await grant(accounts[1])
  const tokens = await issue(one), other = await issue(two)
  const refresh = { client_id: one.client_id, resource, grant_type: 'refresh_token', refresh_token: tokens.refresh_token }
  const next = await issue(refresh)
  assert.equal((await call(next.access_token,'site_info',{site:a})).title,a)
  assert.ok(next.refresh_token !== tokens.refresh_token && next.access_token !== tokens.access_token)
  assert.equal((await request(next.access_token)).status, 200)
  assert.equal((await exchange(refresh)).status, 400)
  assert.equal((await request(next.access_token)).status, 401)
  assert.equal((await request(other.access_token)).status, 200)
  const revoke = client_id => form('/oauth/revoke', { client_id, token: other.refresh_token })
  assert.equal((await revoke(one.client_id)).status, 200)
  assert.equal((await request(other.access_token)).status, 200)
  assert.equal((await revoke(two.client_id)).status, 200)
  assert.equal((await request(other.access_token)).status, 401)
})

test('Consent errors are actionable without reflecting personal or OAuth data',async()=>{
  const headers={Accept:'text/html',Origin:origin,'oai-authenticated-user-email':'private@example.org'}
  for(const [owner,reason] of [[undefined,'ورود با ChatGPT'],[accounts[0],'شروع مجدد']]){
    const r=await form('/oauth/authorize',{flow:'secret-test-input',choice:'allow'},{...headers,...identity(owner)})
    assert.equal(r.status,403)
    const html=await r.text()
    assert.ok(html.includes(reason)&&html.includes('شناسهٔ پیگیری'))
    assert.doesNotMatch(html,/private@example|secret-test-input/)
  }
  const {params}=authorization(await register())
  const {flow}=await consent(params,accounts[0])
  const missing=await form('/oauth/authorize',{flow,choice:'allow',site_0:'1'},identity(accounts[0]))
  assert.equal(missing.status,403)
  assert.equal((await missing.json()).error,'invalid_origin')
})

test('Consent binds selected sites and read-only grants, revocation only removes one installation',async()=>{
  const user='multisite',first='first.example.org',second='second.example.org'
  await pair(user,first)
  await pair(user,second)
  const obtain=async selection=>{
    const client_id=await register()
    const {params,verifier}=authorization(client_id)
    const {flow}=await consent(params,user)
    const decide=fields=>form('/oauth/authorize',{flow,choice:'allow',...fields},{...identity(user),Origin:origin})
    for(const invalid of [{},{site_3:'1'},{site_1:'no'}])assert.equal((await decide(invalid)).status,400)
    const code=returned(await decide(selection),params.state)
    return issue({client_id,code,code_verifier:verifier,grant_type:'authorization_code',redirect_uri:callback,resource})
  }
  const one=await obtain({site_1:'1',read_1:'1'})
  const both=await obtain({site_0:'1',site_1:'1'})
  const names=async t=>(await call(t.access_token,'connection_status')).sites.map(s=>s.site)
  assert.deepEqual(await names(one),[second])
  assert.deepEqual(await names(both),[first,second])
  await call(one.access_token,'read_content',{site:first,route:'/wp/v2/pages'},true)
  await call(one.access_token,'change_content',{site:second,route:'/wp/v2/posts',request_id:randomUUID(),params:{title:'Denied'}},true)
  const pending=await consent(authorization(await register()).params,user)
  const removed=await (await setup(user,{action:'revoke_site',site:second})).json()
  assert.equal(removed.sites[1].grant_expires,null)
  assert.ok(removed.sites[0].grant_expires)
  assert.equal((await request(one.access_token)).status,401)
  assert.deepEqual(await names(both),[first])
  assert.ok(new URL((await choose(pending.flow,user)).headers.get('Location')).searchParams.has('error'))
  await setup(user,{action:'disconnect',site:second})
  assert.deepEqual(await names(both),[first])
})

test('Owner revocation leaves WordPress pairing intact and disconnect invalidates its grant', async () => {
  const owner = 'owner-c'
  const site = 'c.example.org'
  await pair(owner, site)
  const session = await issue(await grant(owner))
  const other = await issue(await grant(accounts[1]))
  const revoked = await (await setup(owner, { action: 'revoke' })).json()
  assert.ok(revoked.connected && revoked.clients === 0)
  assert.equal((await request(session.access_token)).status, 401)
  const renewed = await issue(await grant(owner))
  assert.ok((await (await setup(owner, { action: 'disconnect', site })).json()).revoked)
  assert.equal((await request(renewed.access_token)).status, 401)
  assert.equal((await request(other.access_token)).status, 200)
})
