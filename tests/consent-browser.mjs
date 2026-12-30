// npm run build && npm ci --prefix qa && node tests/consent-browser.mjs
// CHROME can name an installed Chrome. Set BROWSERS=chromium,firefox,webkit for all three.
// Only the Sites identity, WordPress endpoints and ChatGPT callback are simulated.
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Miniflare } from 'miniflare'

const playwright = createRequire(new URL('../qa/package.json', import.meta.url))('playwright')
const origin = 'https://fixvibe-connect.fixam01.chatgpt.site'
const callback = 'https://chatgpt.com/connector_platform_oauth_redirect'
const resource = origin + '/api/mcp'
const authorize = origin + '/oauth/authorize'
const sites = ['first.example.org', 'second.example.org']
const hex = n => randomBytes(n).toString('hex')
const wordpressKeys = new Map()
let outboundCalls = 0
let verificationFailure = null

async function wordpress(req) {
  outboundCalls++
  const { hostname: site, pathname } = new URL(req.url)
  assert.ok(sites.includes(site))
  if (pathname === '/wp-json/fixvibe/v1/pair') {
    const key = 'fxv_' + hex(8) + '_' + hex(32)
    wordpressKeys.set(site, key)
    return Response.json({ central: true, site, key, expires: new Date(Date.now() + 86400000).toISOString() })
  }
  assert.ok(req.headers.get('authorization') === 'Bearer ' + wordpressKeys.get(site))
  if(pathname==='/wp-json/fixvibe/v1/disconnect'){
    wordpressKeys.delete(site)
    return Response.json({revoked:true})
  }
  assert.equal(pathname, '/wp-json/fixvibe/v1/mcp')
  const { params } = await req.json()
  assert.ok(['connector_status', 'site_info'].includes(params.name))
  if(verificationFailure && params.name==='connector_status')
    return new Response('PRIVATE_HOST_RESPONSE', verificationFailure)
  const data = { central: true, site, read: true, review: true, mode: 'review', title: site, url: 'https://' + site }
  return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify(data) }] } })
}

const mf = new Miniflare({
  modules: true, compatibilityDate: '2026-06-01', script: readFileSync('dist/central/index.js', 'utf8'),
  bindings: { FXV_SECRET: randomBytes(32).toString('base64') }, r2Buckets: ['BUCKET'], outboundService: wordpress
})

async function post(path, body, status, token) {
  const form = body instanceof URLSearchParams
  const headers = { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  const response = await mf.dispatchFetch(origin + path, {
    method: 'POST', headers, body: form ? body.toString() : JSON.stringify(body), redirect: 'manual'
  })
  assert.equal(response.status, status, path)
  return response.json()
}

async function verifyGrant(params, code, code_verifier, selected) {
  const { access_token } = await post('/oauth/token', new URLSearchParams({
    client_id: params.client_id, grant_type: 'authorization_code', redirect_uri: callback, code, code_verifier, resource
  }), 200)
  assert.ok(access_token)
  async function call(name, args, denied = false) {
    const { result } = await post('/api/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name, arguments: args } }, 200, access_token)
    assert.equal(!!result.isError, denied, name)
    return JSON.parse(result.content[0].text)
  }
  const { sites: authorized } = await call('connection_status', {})
  assert.deepEqual(authorized.map(s => s.site), [selected])
  const restricted = selected === sites[1]
  assert.equal(authorized[0].profile, restricted ? 'read' : 'content')
  const info = await call('site_info', { site: selected })
  assert.equal(info.title, selected)
  assert.equal(info.mode, restricted ? 'read' : 'review')
  if (restricted) {
    const before = outboundCalls
    await call('site_info', { site: sites[0] }, true)
    await call('change_content', {
      site: selected, route: '/wp/v2/posts', request_id: randomUUID(), params: { title: 'Denied write' }
    }, true)
    assert.equal(outboundCalls, before, 'Out-of-scope requests must not reach WordPress')
  }
}

// A delayed read should never generate a second /setup request. These
// handlers stay inside the fixture, including the simulated 26 s wait.
async function exerciseSlowCheck(page) {
  const endpoint = origin+'/setup'
  const status = page.locator('#status')
  const check = page.getByRole('button',{name:'Check WordPress',exact:true})
  const cancel = page.getByRole('button',{name:'Cancel check',exact:true})
  const actions = []
  let blocked
  await page.route(endpoint, async route => {
    const body = route.request().postDataJSON()
    actions.push([body.action,body.site])
    if(actions.length===1)return route.fulfill({status:503,json:{error:'unavailable'}})
    if(actions.length===4)return route.fulfill({status:403,headers:{'content-type':'text/html','cf-ray':'0123456789abcdef'},
      body:'<html>Sorry, you have been blocked. PRIVATE_EDGE_DETAILS</html>'})
    if(actions.length===5)return route.fulfill({status:403,headers:{'content-type':'text/html','cf-ray':'0123456789abcdef-FRA'},
      body:'<html>Forbidden. PRIVATE_EDGE_DETAILS</html>'})
    blocked=route
  })
  try {
    await status.filter({hasText:/WordPress verified .*Total \d+ ms/}).waitFor()
    await check.click()
    await status.filter({hasText:/Connection unverified.*Total/}).waitFor()
    assert.equal(actions.length,1)
    assert.equal(await page.locator('#sites [data-ok]').count(),0)
    for (const timeout of [false,true]) {
      const request=page.waitForRequest(endpoint)
      await check.click()
      await request
      await cancel.waitFor()
      await page.clock.fastForward(3100)
      await status.filter({hasText:'Waiting for WordPress'}).waitFor()
      assert.equal(actions.length,timeout?3:2)
      if(timeout)await page.clock.fastForward(23000)
      else await cancel.click()
      await status.filter({hasText:timeout?/did not respond in time.*Total/:/canceled.*Total/}).waitFor()
      await blocked.abort().catch(()=>{})
      await check.waitFor()
      assert.ok(await check.isEnabled())
    }
    assert.deepEqual(actions,Array.from({length:3},()=>['inspect',sites[0]]))
    await check.click()
    await status.filter({hasText:/Cloudflare.*403.*\/setup.*Z.*0123456789abcdef/}).waitFor()
    assert.doesNotMatch(await status.textContent(),/PRIVATE_EDGE_DETAILS/)
    await check.click()
    await status.filter({hasText:/Request denied/}).waitFor()
    assert.doesNotMatch(await status.textContent(),/Cloudflare|PRIVATE_EDGE_DETAILS/)
    assert.deepEqual(actions,Array.from({length:5},()=>['inspect',sites[0]]))
  } finally {
    await page.unroute(endpoint)
  }
}

async function exercise(browser) {
  const user = randomUUID()
  let signedIn = false
  const context = await browser.newContext({ serviceWorkers: 'block', proxy: { server: 'http://127.0.0.1:9' } })
  const page = await context.newPage()
  await page.clock.install()
  page.setDefaultTimeout(8000)
  const posts = []
  const errors = []
  page.on('pageerror', e => errors.push(e))
  // Route the whole context locally. Preserve browser-generated Origin and Referer verbatim.
  await context.route('**/*', async route => {
    try {
      const request = route.request(), url = new URL(request.url())
      assert.equal(url.origin, origin)
      if (url.pathname === '/signin-with-chatgpt') {
        const next = new URL(url.searchParams.get('return_to'), origin)
        assert.equal(next.origin, origin)
        signedIn = true
        return await route.fulfill({ contentType: 'text/html', body: '<p>Signed in</p>' })
      }
      const headers = await request.allHeaders()
      const method = request.method()
      const response = await mf.dispatchFetch(url, {
        method, headers: signedIn ? { ...headers, 'oai-authenticated-user-id': user } : headers,
        body: request.postDataBuffer(), redirect: 'manual'
      })
      if (method === 'POST') posts.push({ path: url.pathname, status: response.status, headers,
        location: response.headers.get('location') })
      // Browser engines handle intercepted redirects differently. Stop at the Worker
      // boundary so even synthetic codes never travel to a real callback.
      if (response.status === 303) {
        assert.equal(response.headers.get('referrer-policy'), 'no-referrer')
        return await route.fulfill({ contentType: 'text/html', body: '<p>Callback captured</p>' })
      }
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()) })
    } catch (e) {
      errors.push(e)
      await route.abort()
    }
  })
  async function signIn() {
    const login = page.locator('a[href^="/signin-with-chatgpt"]')
    const next = new URL(await login.getAttribute('href'), origin).searchParams.get('return_to')
    await login.click()
    await page.getByText('Signed in', { exact: true }).waitFor()
    await page.goto(new URL(next, origin).href)
  }
  async function pair(site,hint='') {
    const endpoint = Buffer.from('https://' + site + '/wp-json/fixvibe/v1/pair').toString('base64url')
    const ticket = ['FX2', endpoint, hex(16), hex(24)].join('.')
    const home = await page.goto(origin + '/#pair=' + ticket + hint)
    assert.equal(home.headers()['referrer-policy'], 'no-referrer')
    assert.equal(page.url(), origin + '/')
    if (!signedIn) await signIn()
    assert.equal(await page.locator('#domain').textContent(), site)
    const done = page.waitForResponse(origin + '/setup')
    await page.locator('#accept').click()
    assert.equal((await done).status(), 200)
    const setup = posts.at(-1)
    assert.equal(setup.path, '/setup')
    assert.equal(setup.headers.origin, origin)
    assert.ok(!setup.headers.referer)
    await page.locator('#next').waitFor()
  }
  const { client_id } = await post('/oauth/register', { redirect_uris: [callback] }, 201)
  async function consent(choice, multiple = false) {
    const verifier = randomBytes(48).toString('base64url')
    const params = {
      client_id, redirect_uri: callback, response_type: 'code', state: randomUUID(), resource,
      scope: 'wordpress offline_access', code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url')
    }
    const res = await page.goto(authorize + '?' + new URLSearchParams(params))
    assert.equal(res.headers()['referrer-policy'], 'strict-origin')
    if (!signedIn) await signIn()
    const checkboxes = page.locator('form input[type=checkbox][name^="site_"]')
    await checkboxes.first().waitFor()
    assert.equal(await checkboxes.count(), multiple ? 2 : 1)
    assert.equal(await checkboxes.first().isChecked(), !multiple)
    if (multiple) {
      assert.equal(await checkboxes.last().isChecked(), false)
      const count = posts.length
      await page.locator('button[value=allow]').click()
      await page.locator('#choice-error').waitFor()
      assert.equal(posts.length, count, 'Empty selection must not submit')
      await checkboxes.last().check()
      await page.locator('input[name=read_1]').check()
    }
    if (choice === 'session-loss') signedIn = false
    const button = choice === 'deny' ? 'deny' : 'allow'
    await Promise.all([
      page.waitForResponse(r => r.url() === authorize && r.request().method() === 'POST'),
      page.locator('button[value="' + button + '"]').click()
    ])
    const result = posts.at(-1)
    assert.equal(result.path, '/oauth/authorize')
    assert.equal(result.headers.origin, origin)
    assert.equal(result.headers.referer, origin + '/')
    if (choice === 'session-loss') {
      assert.equal(result.status, 403)
      await page.locator('a[href^="/signin-with-chatgpt"]').waitFor()
      await page.locator('#language').click()
      assert.match(await page.locator('main').innerText(),/Your session ended/)
      await page.locator('#language').click()
      assert.ok(!(await page.content()).includes(params.state), 'State leaked in error page')
      return
    }
    assert.equal(result.status, 303)
    await page.getByText('Callback captured', { exact: true }).waitFor()
    const destination = new URL(result.location)
    assert.equal(destination.origin + destination.pathname, callback)
    const query = destination.searchParams
    assert.equal(query.get('state'), params.state)
    assert.equal(query.get('iss'), origin)
    if (choice === 'deny') {
      assert.equal(query.get('error'), 'access_denied')
      assert.ok(!query.has('code'))
    } else {
      assert.ok(!query.has('error') && query.has('code'))
      await verifyGrant(params, query.get('code'), verifier, sites[multiple ? 1 : 0])
    }
  }
  try {
    await pair(sites[0])
    const firstKey=wordpressKeys.get(sites[0])
    await page.setViewportSize({width:360,height:800})
    await page.goto(origin+'/support')
    await pair(sites[0],'&lang=en&client=codex')
    await page.locator('#replacement').waitFor()
    assert.equal(await page.locator('html').getAttribute('dir'),'ltr')
    assert.match(await page.locator('#codex').innerText(),/disabled/)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    await page.locator('#keep').click()
    assert.ok(await page.locator('#replacement').isHidden())
    assert.equal(wordpressKeys.get(sites[0]),firstKey)
    await page.locator('#web').click()
    assert.equal(await page.locator('#endpoint').textContent(),resource)
    const inspect = page.waitForResponse(origin+'/setup')
    await page.getByRole('button',{name:'Check WordPress'}).click()
    assert.equal((await (await inspect).json()).verification.verified,true)
    for (const [status,challenge,reason,description] of [
      [526,false,'http_526','Site error 526'],[525,false,'http_525','TLS handshake failed'],
      [403,false,'http_403','WordPress request denied'],[404,false,'http_404','WordPress endpoint missing'],
      [503,true,'site_challenge','challenge on the WordPress site'],[200,true,'site_challenge','challenge on the WordPress site']
    ]) {
      const before=outboundCalls
      verificationFailure={status,headers:{'content-type':'text/html','cf-ray':'0123456789abcdef-FRA',...(challenge?{'cf-mitigated':'challenge'}:{})}}
      try {
        const reply=page.waitForResponse(origin+'/setup')
        await page.getByRole('button',{name:'Check WordPress',exact:true}).click()
        const body=await (await reply).json()
        assert.deepEqual(body.verification,{site:sites[0],verified:false,reason})
        assert.doesNotMatch(JSON.stringify(body),/PRIVATE_HOST_RESPONSE/)
        await page.locator('#status').filter({hasText:description}).waitFor()
        assert.equal(outboundCalls,before+1,'never replay a challenge or refusal')
      } finally {verificationFailure=null}
    }
    await page.getByRole('button',{name:'Check WordPress',exact:true}).click()
    await exerciseSlowCheck(page)
    await page.goto(origin+'/support')
    await page.goto(origin+'/#client=chatgpt&lang=fa')
    await page.locator('#next').waitFor()
    assert.equal(await page.locator('html').getAttribute('dir'),'rtl')
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    await page.setViewportSize({width:1280,height:800})
    await consent('session-loss')
    await consent('deny')
    await consent('allow')
    await page.setViewportSize({ width: 390, height: 844 })
    await pair(sites[1])
    const prefs=()=>page.evaluate(()=>Object.entries(localStorage).filter(([k])=>k.startsWith('fxv_ui_v1:')))
    const visible=page.locator('#sites>div:visible')
    assert.deepEqual(await prefs(),[])
    await page.locator('#organizer summary').click()
    await page.locator('#remember').click()
    await page.locator('#sites button[aria-pressed]').first().click()
    await page.locator('#sites select').last().selectOption('2')
    const local=await prefs()
    assert.equal(local.length,1)
    assert.doesNotMatch(JSON.stringify(local),/example\.org|fxv_[0-9a-f]{16}_|FX2\./)
    assert.ok(Object.keys(JSON.parse(local[0][1])).every(k=>/^[0-9a-f]{64}$/.test(k)))
    await page.reload()
    await page.locator('#group-filter').selectOption('star')
    assert.deepEqual(await visible.locator('bdi').allTextContents(),[sites[0]])
    await page.locator('#group-filter').selectOption('2')
    assert.deepEqual(await visible.locator('bdi').allTextContents(),[sites[1]])
    await page.locator('#find-site').fill('first')
    assert.equal(await visible.count(),0)
    await page.locator('#group-filter').selectOption('')
    assert.equal(await visible.count(),1)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth))
    await consent('allow', true)
    await page.goto(origin+'/')
    await page.locator('#sites details summary').first().click()
    page.once('dialog',dialog=>dialog.accept())
    await page.locator('#sites details').first().getByRole('button',{name:'قطع اتصال'}).click()
    await page.locator('#filters').waitFor({state:'hidden'})
    assert.equal(Object.keys(JSON.parse((await prefs())[0][1])).length,1)
    assert.equal(wordpressKeys.has(sites[0]),false)
    assert.equal(wordpressKeys.has(sites[1]),true)
    await page.locator('#organizer summary').click()
    await page.locator('#forget').click()
    assert.deepEqual(await prefs(),[])
    for(const path of ['/privacy','/terms','/support']){
      await page.goto(origin+path)
      await page.locator('#language').click()
      assert.equal(await page.locator('html').getAttribute('dir'),'ltr')
      assert.doesNotMatch(await page.locator('.content').innerText(),/[آ-ی]/)
      await page.locator('#language').click()
      assert.equal(await page.locator('html').getAttribute('dir'),'rtl')
      assert.match(await page.locator('.content').innerText(),/[آ-ی]/)
    }
  } finally {
    await context.close()
    if (errors.length) throw errors[0]
  }
}

try {
  for (const name of (process.env.BROWSERS || 'chromium').split(',')) {
    assert.ok(['chromium', 'firefox', 'webkit'].includes(name))
    const browser = await playwright[name].launch({
      executablePath: name === 'chromium' ? process.env.CHROME : undefined,
      args: name === 'chromium' ? ['--host-resolver-rules=MAP * ~NOTFOUND'] : []
    })
    try {
      await exercise(browser)
      console.log('PASS', name, browser.version(), 'pair, deny, allow, Origin, Referer, site selection, PKCE, MCP')
    } catch (error) {
      // Playwright navigation errors may otherwise include complete authorization URLs.
      throw new Error(name + ': ' + error.stack.replace(/https?:\/\/[^\s"']+\?[^\s"']+/g, '[URL omitted]'))
    } finally { await browser.close() }
  }
} finally { await mf.dispose() }
