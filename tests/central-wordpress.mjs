// Offline end-to-end fixture. Run after building the release ZIP and central Worker.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID, createHash } from 'node:crypto'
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
const upgrade = process.argv.includes('--upgrade5')
const compat = upgrade||process.argv.includes('--gateway5')
if(upgrade){process.env.V4_ONLY='1';process.env.FXV_TEST_PUBLIC_REVIEW='1'}
const worker = compat ? Buffer.from(unzipSync(fs.readFileSync('dist/FIXVIBE-5.0.0-rc.3-central.zip'))['dist/central/index.js']).toString('utf8') : fs.readFileSync('dist/central/index.js', 'utf8')
if(compat)assert.equal(createHash('sha256').update(worker).digest('hex'),'9edef7f93b10136e5fdd9c67cea00977fc27f6bf1acbb24b15fc6a5ff06b36f6')
const bytes=fs.readFileSync('dist/FIXVIBE-' + (upgrade?'5.0.0-rc.3':pkg.version) + '.zip')
if(upgrade)assert.equal(createHash('sha256').update(bytes).digest('hex'),'e08fed4d1fa99e73e2e13830a23a84323e762f60becc029a3c9e74e9718e360d')
const zip = unzipSync(bytes)
const phpVersion = process.env.FXV_TEST_PHP || '8.3'
assert.ok(['8.0','8.1','8.2','8.3','8.4','8.5'].includes(phpVersion), 'Unsupported fixture PHP')
console.log('WordPress integration PHP', phpVersion)
const php = new PHP(await loadNodeRuntime(phpVersion, { emscriptenOptions: { processId: 23 } }))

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

let mf,tls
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

const setup = (user, action, ticket, profile) => post('/setup', user, { action, site, ticket, profile })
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
  if(process.env.FXV_TEST_TLS==='1')tls=await (await import('./wordpress-tls.mjs')).wordpressTLS(site,wordpress)
  const options={
    modules: true, script: worker, compatibilityDate: '2026-06-01', r2Buckets: ['BUCKET'],
    bindings: { ...(process.env.FXV_TEST_PUBLIC_REVIEW==='1'?{FXV_V4_PILOT:'none',FXV_REVIEW_ROLLOUT:'review'}:{}), FXV_PUBLIC_V4_WRITES:'1', FXV_CODEX_LOOPBACK:process.env.FXV_TEST_CODEX_WP==='1'?'1':'0', FXV_SECRET: randomBytes(32).toString('base64') }, outboundService: tls?.send||wordpress
  }
  mf=new Miniflare(options)
  const switchWorker=upgrade?async current=>mf.setOptions({...options,script:current?fs.readFileSync('dist/central/index.js','utf8'):worker}):null
  if(process.env.V4_ONLY!=='1'){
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
  await admin('wp_trash_post(' + Number(receipt.data.id) + ');')
  assert.equal(await admin('echo get_post_status('+Number(receipt.data.id)+');'),'trash')
  console.log('PASS draft rollback in the isolated WordPress admin')
  await setup(second, 'disconnect')
  assert.equal(await keyCount(), 0)
  console.log('PASS two isolated accounts, revoked pending request and scoped WordPress key removal')
  // Use an independent test account for each profile. Keep production limits active.
  let actor
  const connect=async profile=>{
    if(actor)await setup(actor,'disconnect')
    actor='profile-'+profile
    const key=await admin("echo Fixvibe\\make_pair('"+profile+"');")
    const data=await setup(actor,'pair',key,profile)
    assert.equal(data.sites?.[0]?.profile,profile,'profile '+profile)
    const list=await post('/mcp',actor,{jsonrpc:'2.0',id:1,method:'tools/list'})
    return list.result.tools.map(t=>t.name)
  }
  async function apply(name,fields){
    const request_id=randomUUID()
    const {pending_approval:ticket}=await call(actor,name,{...fields,request_id})
    assert.ok(ticket)
    assert.equal((await call(actor,'approval_status',{request_id})).ticket,ticket)
    const message=await admin("echo Fixvibe\\decide('"+ticket+"','approve');")
    const receipt=await call(actor,'check_approval_status',{ticket})
    assert.equal(receipt.status,'applied',name+': '+message)
    return receipt.data
  }
  for(const name of ['content','operations','shop','full']){
    const list=await connect(name)
    assert.ok(!list.includes('draft_create')&&!list.includes('member_role')&&!list.includes('plugin_activate'),name)
    if(name==='operations'||name==='full')assert.ok(list.includes('maintenance'))
    if(name==='shop')assert.ok(!list.includes('text_edit'))
  }
  const read=await connect('read')
  assert.ok(!read.includes('change_content')&&!read.includes('seo_edit'))
  await call(actor,'change_content',{...args,request_id:randomUUID()},true)
  const editor=await connect('editor')
  assert.ok(editor.includes('text_edit')&&!editor.includes('seo_read'))
  const id=ids.public
  await call(actor,'document_slice',{id:ids.private},true)
  await call(actor,'seo_read',{id},true)
  const source='<!-- wp:paragraph --><p class="sample">Old sample</p><!-- /wp:paragraph -->'
  await admin("wp_update_post(['ID'=>"+id+",'post_content'=>'"+source+"']);")
  const before=await call(actor,'document_slice',{id})
  const edit={id,sha256:before.sha256,before:'Old sample',after:'New sample'}
  const saved=await apply('text_edit',edit)
  const raw=()=>admin("echo get_post("+id+")->post_content;")
  assert.equal(await raw(),source.replace('Old sample','New sample'))
  assert.ok(saved.revision)
  await apply('text_edit',{id,sha256:saved.sha256,before:'New sample',after:'Old sample'})
  assert.equal(await raw(),source)
  const seo=await connect('seo')
  assert.ok(seo.includes('seo_read')&&!seo.includes('edit_file'))
  const link={id,anchor:'Old sample',before:'',after:'/services',sha256:before.sha256}
  const inserted=await apply('link_edit',link)
  assert.equal(await raw(),source.replace('Old sample','<a href="/services">Old sample</a>'))
  await call(actor,'link_edit',{...link,after:'/elsewhere',sha256:inserted.sha256,request_id:randomUUID()},true)
  const moved=await apply('link_edit',{...link,before:'/services',after:'/about',sha256:inserted.sha256})
  await apply('link_edit',{...link,before:'/about',after:'',sha256:moved.sha256})
  assert.equal(await raw(),source)
  console.log('PASS insert, reject nested link, retarget and remove without reformatting')
  await call(actor,'elementor_read',{id},true)
  const rules=await call(actor,'redirect_list')
  await apply('redirect_save',{path:'/old',target:'/new',sha256:rules.sha256,input:{status:301}})
  const next=await call(actor,'redirect_list')
  assert.equal(next.statuses['/old'],301)
  await apply('redirect_save',{path:'/old',target:'',sha256:next.sha256})
  assert.ok(!(await call(actor,'redirect_list')).rules['/old'])
  console.log('PASS immutable profiles, text edit with formatting preserved, readback, redirect and rollback')
  if(process.env.ELEMENTOR_FIXTURE){
    copy(process.env.ELEMENTOR_FIXTURE,'/wp/wp-content/plugins/elementor')
    await admin("update_option('active_plugins',array_merge(get_option('active_plugins'),['elementor/elementor.php']));")
    const page=Number(await admin(`
      $post=wp_insert_post(['post_type'=>'page','post_status'=>'publish','post_title'=>'Button test']);
      update_post_meta($post,'_elementor_edit_mode','builder');
      update_post_meta($post,'_elementor_version',ELEMENTOR_VERSION);
      update_post_meta($post,'_elementor_data',wp_slash(wp_json_encode([['id'=>'a1b2c3d','elType'=>'widget','widgetType'=>'button','settings'=>['text'=>'Sample','link'=>['url'=>'https://example.org/before']],'elements'=>[]]])));
      echo $post;`))
    assert.ok((await connect('design')).includes('elementor_edit'))
    const doc=()=>call(actor,'elementor_read',{id:page})
    const start=await doc()
    await apply('elementor_edit',{id:page,element:'a1b2c3d',sha256:start.sha256,input:{link:{url:'https://example.org/after'}}})
    const edited=await doc()
    assert.equal(edited.elements[0].settings.link.url,'https://example.org/after')
    await apply('elementor_restore',{id:page,sha256:edited.sha256})
    assert.deepEqual((await doc()).elements,start.elements)
    console.log('PASS Elementor button link change, readback and restore')
    assert.equal(await admin("echo Fixvibe\\v4_draft_risk('post');"),'R2')
    await admin("deactivate_plugins('elementor/elementor.php',true);")
    assert.equal(await admin("echo Fixvibe\\v4_draft_risk('post');"),'R1')
    console.log('PASS draft saves with Elementor hooks require review, clean WordPress eligible for direct draft')
  }
  await setup(actor,'disconnect')
  assert.equal(await keyCount(),0)
  }
  if(process.env.FXV_TEST_ADAPTERS==='1'){
    assert.equal(process.env.V4_ONLY,'1')
    assert.ok(process.env.ELEMENTOR_FIXTURE)
    copy(process.env.ELEMENTOR_FIXTURE,'/wp/wp-content/plugins/elementor')
    await admin("update_option('active_plugins',array_merge(get_option('active_plugins'),['elementor/elementor.php']));update_option('fxv_namespaces','demo/v1');")
  }
  const {exercise}=await import('./v4-wordpress.mjs')
  await exercise({php,admin,mf,site,gateway,setup,first,ids,zip,compat,switchWorker})
} finally {
  tls?.close()
  if (mf) await mf.dispose()
  php.exit(0)
}
