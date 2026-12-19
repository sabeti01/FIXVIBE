// Offline end-to-end fixture. Run after building the release ZIP and central Worker.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { PHP } from '@php-wasm/universal'
import { loadNodeRuntime } from '@php-wasm/node'
import { unzipSync } from 'fflate'
import { Miniflare } from 'miniflare'
import pkg from '../package.json' with { type: 'json' }

const site = 'fixture.example.org'
const gateway = 'https://fixvibe-connect.fixam01.chatgpt.site'
const route = '/wp/v2/posts'
const first = 'user-one'
const second = 'user-two'
const fixture = process.env.WP_FIXTURE
assert.ok(fixture, 'Set WP_FIXTURE to a clean WordPress tree with SQLite Database Integration')
const sqlite = 'wp-content/plugins/sqlite-database-integration'
assert.ok(fs.existsSync(path.join(fixture, sqlite, 'db.copy')), 'SQLite fixture missing')
const worker = fs.readFileSync('dist/central/index.js', 'utf8')
const zip = unzipSync(fs.readFileSync('dist/FIXVIBE-' + pkg.version + '.zip'))
const php = new PHP(await loadNodeRuntime('8.3', { emscriptenOptions: { processId: 23 } }))

function copy(src, dest) {
  php.mkdir(dest)
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const name = entry.name
    if (name === 'wp-config.php') continue
    if (dest === '/wp/wp-content' && !['plugins', 'themes', 'languages'].includes(name)) continue
    if (dest === '/wp/wp-content/plugins' && name !== 'sqlite-database-integration') continue
    const file = path.join(src, name)
    if (entry.isDirectory()) copy(file, dest + '/' + name)
    if (entry.isFile()) php.writeFile(dest + '/' + name, fs.readFileSync(file))
  }
}

const adminBoot = `<?php
$_SERVER['HTTPS']='on'; $_SERVER['HTTP_HOST']='${site}'; $_SERVER['REQUEST_URI']='/';
$_SERVER['SERVER_PROTOCOL']='HTTP/1.1'; $_SERVER['REQUEST_METHOD']='POST';
define('WP_ADMIN',true);
`
const adminLoad = "require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';"
async function admin(code) {
  const result = await php.run({ code: adminBoot + adminLoad + 'wp_set_current_user(1);' + code })
  assert.equal(result.exitCode, 0, 'WordPress administrator fixture failed')
  return result.text.trim()
}

async function install() {
  copy(fixture, '/wp')
  php.mkdir('/wp/wp-content/plugins/fixvibe')
  for (const [file, bytes] of Object.entries(zip)) {
    assert.ok(/^fixvibe\/[a-z0-9._-]+$/.test(file))
    php.writeFile('/wp/wp-content/plugins/' + file, bytes)
  }
  php.writeFile('/wp/wp-content/db.php', php.readFileAsBuffer('/wp/' + sqlite + '/db.copy'))
  php.writeFile('/wp/wp-config.php', `<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);
define('WP_HOME','https://${site}');define('WP_SITEURL',WP_HOME);
$table_prefix='wp_';require __DIR__.'/wp-settings.php';`)
  const result = await php.run({ code: adminBoot + "define('WP_INSTALLING',true);" + adminLoad + `
require_once ABSPATH.'wp-admin/includes/upgrade.php';
wp_install('Central editorial fixture','owner','owner@example.org',false,'',wp_generate_password(24,true));
wp_installing(false);wp_set_current_user(1);
if(is_wp_error(activate_plugin('fixvibe/fixvibe.php')))exit(1);
if(Fixvibe\\gateway()!=='${gateway}')exit(2);
$ids=[];
foreach(['public'=>'publish','private'=>'private','draft'=>'draft','protected'=>'publish'] as $label=>$status){
    $ids[$label]=wp_insert_post(['post_type'=>'post','post_status'=>$status,
        'post_title'=>'fixture-'.$label,'post_content'=>'article-'.$label,
        'post_password'=>$label==='protected'?wp_generate_password(20,false):'']);
}
echo wp_json_encode($ids);` })
  assert.equal(result.exitCode, 0, 'ZIP activation or default gateway mismatch')
  const ids = JSON.parse(result.text)
  for (const id of Object.values(ids)) assert.ok(Number.isInteger(id) && id > 0)
  return ids
}

async function wordpress(request) {
  const url = new URL(request.url)
  assert.ok(url.origin === 'https://' + site && request.method === 'POST', 'Unexpected outbound request')
  assert.ok(/^\/fixvibe\/v1\/(pair|mcp|intent|disconnect)$/.test(
    url.searchParams.get('rest_route') || url.pathname.replace(/^\/wp-json/, '')
  ), 'Unexpected REST route')
  const result = await php.run({
    scriptPath: '/wp/index.php', relativeUri: url.pathname + url.search, protocol: 'https', method: 'POST',
    headers: { ...Object.fromEntries(request.headers), host: site }, body: new Uint8Array(await request.arrayBuffer())
  })
  return new Response(result.text, { status: result.httpStatusCode, headers: { 'Content-Type': 'application/json' } })
}

let mf
async function post(endpoint, user, body) {
  const headers = { 'Content-Type': 'application/json', 'oai-authenticated-user-id': user }
  if (endpoint === '/setup') Object.assign(headers, { Origin: gateway, 'X-Fixvibe': 'setup' })
  const response = await mf.dispatchFetch(gateway + endpoint, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await response.text()
  assert.ok(response.status < 500, 'Unexpected Worker failure')
  assert.ok(!/fxv_[0-9a-f]{16}_[0-9a-f]{64}|FX2\.|(?:fixture|article)-(?:private|protected|draft)/.test(text),
    'Private content or credentials in gateway response')
  return JSON.parse(text)
}

const setup = (user, action, ticket) => post('/setup', user, { action, site, ticket })
async function call(user, name, args = {}, denied = false) {
  const rpc = await post('/mcp', user, {
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name, arguments: name === 'connection_status' ? {} : { site, ...args } }
  })
  if (denied) {
    assert.ok(rpc.error || rpc.result?.isError, name + ' should have been denied')
    return
  }
  assert.ok(!rpc.error && rpc.result?.content?.length && !rpc.result.isError, name + ' failed')
  return JSON.parse(rpc.result.content[0].text)
}

const keyCount = async () => Number(await admin("echo count(get_option('fxv_keys',[]));"))
const draftCount = async () => Number(await admin(`
global $wpdb;
echo (int)$wpdb->get_var("SELECT COUNT(*) FROM $wpdb->posts WHERE post_type='post' AND post_title='Editorial proposal'");
`))
const newPair = () => admin('echo Fixvibe\\make_pair();')

try {
  const ids = await install()
  mf = new Miniflare({
    modules: true, script: worker, compatibilityDate: '2026-06-01', r2Buckets: ['BUCKET'],
    bindings: { FXV_SECRET: randomBytes(32).toString('base64') }, outboundService: wordpress
  })
  const ticket = await newPair()
  const paired = await setup(first, 'pair', ticket)
  assert.ok(paired.connected && paired.sites?.[0]?.site === site, 'First site pairing failed')
  assert.ok(!(await setup(second, 'pair', ticket)).connected, 'Pairing code replay succeeded')
  assert.equal((await call(second, 'connection_status')).connected, false)
  await call(second, 'site_info', {}, true)
  assert.equal(await keyCount(), 1)
  const live = await call(first, 'site_info')
  assert.equal(live.title, 'Central editorial fixture')
  assert.equal(live.fixvibe, pkg.version)
  const posts = await call(first, 'read_content', { route })
  assert.ok(JSON.stringify(posts).includes('fixture-public'))
  const article = await call(first, 'read_content', { route: route + '/' + ids.public })
  assert.ok(JSON.stringify(article).includes('article-public'))
  for (const label of ['private', 'draft', 'protected']) {
    await call(first, 'read_content', { route: route + '/' + ids[label] }, true)
  }
  console.log('PASS central default, live WordPress, one-use pairing and public-only reads')

  const args = { route, request_id: randomUUID(), params: { title: 'Editorial proposal' } }
  const pending = (await call(first, 'change_content', args)).pending_approval
  assert.ok(/^[a-f0-9]{24}$/.test(pending), 'Review ticket missing')
  assert.ok((await call(first, 'change_content', args)).pending_approval === pending)
  await call(first, 'change_content', { ...args, params: { title: 'Conflict' } }, true)
  assert.equal(await draftCount(), 0, 'Proposal changed content without approval')
  await admin("Fixvibe\\decide('" + pending + "','approve');")
  const receipt = await call(first, 'check_approval_status', { ticket: pending })
  assert.equal(receipt.status, 'applied')
  assert.equal(await draftCount(), 1)
  assert.equal(await admin("echo get_posts(['title'=>'Editorial proposal','post_status'=>'any'])[0]->post_status;"), 'draft')
  console.log('PASS review required, replay, conflict, approval and draft persistence')

  assert.ok((await setup(second, 'pair', await newPair())).connected)
  assert.equal(await keyCount(), 2)
  const queued = (await call(first, 'change_content', { ...args, request_id: randomUUID() })).pending_approval
  assert.ok(/^[a-f0-9]{24}$/.test(queued))
  await setup(first, 'disconnect')
  assert.equal((await call(first, 'connection_status')).connected, false)
  await call(first, 'site_info', {}, true)
  assert.equal(await keyCount(), 1, 'WordPress key was not revoked')
  const revoked = await admin("try{Fixvibe\\decide('" + queued + "','approve');}catch(Throwable $e){echo 'blocked';}")
  assert.equal(revoked, 'blocked')
  assert.equal(await draftCount(), 1)
  assert.equal((await call(second, 'site_info')).title, live.title)
  await setup(second, 'disconnect')
  assert.equal(await keyCount(), 0)
  console.log('PASS two isolated accounts, revoked pending request and scoped WordPress key removal')
} finally {
  if (mf) await mf.dispose()
  php.exit(0)
}
