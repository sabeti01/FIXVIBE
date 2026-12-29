import fs from 'node:fs';
import pkg from '../package.json' with {type:'json'}
import {PHP} from '@php-wasm/universal';
import {loadNodeRuntime} from '@php-wasm/node';
const php=new PHP(await loadNodeRuntime(process.env.FXV_EDITOR_PHP||'8.3',{emscriptenOptions:{processId:17}}));
function copy(src,dst){php.mkdir(dst);for(const d of fs.readdirSync(src,{withFileTypes:true})){let f=src+'/'+d.name,t=dst+'/'+d.name;if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue;if(d.isDirectory())copy(f,t);else php.writeFile(t,fs.readFileSync(f))}}
copy(process.env.WP_FIXTURE,'/wp');
php.mkdir('/wp/wp-content/plugins/fixvibe');for(const [file,bytes] of Object.entries(unzipSync(fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip'))))php.writeFile('/wp/wp-content/plugins/'+file,bytes);
php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'));
php.writeFile('/wp/wp-config.php',`<?php
define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');
define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',false);define('FIXVIBE_GATEWAY','https://gateway.test');
define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='wp_';require __DIR__.'/wp-settings.php';`);
php.mkdir('/wp/wp-content/mu-plugins')
php.writeFile('/wp/wp-content/mu-plugins/health.php',fs.readFileSync('tests/v6-probe-fixture.php'))
const result=await php.run({code:`<?php
$_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='GET';
define('WP_INSTALLING',true);define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';
wp_install('FIXVIBE Demo','owner','a@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1); echo get_bloginfo('version');
`+fs.readFileSync('tests/fixture.php','utf8')+"wp_set_current_user(1);file_put_contents('/pair.test',Fixvibe\\make_pair());"});
import {workerFixture} from './worker-fixture.mjs'
import {randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
assert.ok(result.text.includes('PASS deactivated'))
const ticket=php.readFileAsText('/pair.test')
const origin='https://cloud.test'
import {unzipSync} from 'fflate'
let lose=false,preflightLoss=0,intents=0,wpRequests=0
const mf=await workerFixture({modules:true,script:fs.readFileSync('dist/server/index.js','utf8'),compatibilityDate:'2026-06-01',bindings:{FXV_SECRET:randomBytes(32).toString('base64')},r2Buckets:['BUCKET'],outboundService:async r=>{
 wpRequests++
 const url=new URL(r.url)
 const res=await php.run({scriptPath:'/wp/index.php',relativeUri:url.pathname+url.search,protocol:'https',method:'POST',headers:{host:'fixture.test',...Object.fromEntries(r.headers)},body:new Uint8Array(await r.arrayBuffer())})

 if(url.href.endsWith('/intent')){
   intents++
   if(lose){lose=false;return new Response('lost',{status:504})}
 }else if(preflightLoss>0){
   preflightLoss--
   return new Response('upstream unavailable',{status:503})
 }
 return new Response(res.text,{status:res.httpStatusCode})
}})
const call=async(path,data)=>(await mf.dispatchFetch(origin+path,{method:'POST',headers:{origin,'oai-authenticated-user-id':'test','X-Fixvibe':'setup','Content-Type':'application/json'},body:JSON.stringify(data)})).json()
try{
 const v=await call('/setup',{action:'pair',origin:'https://fixture.test',ticket})
 assert.equal(v.sites?.[0]?.site,'fixture.test',v.error)
 const again=await call('/setup',{action:'pair',origin:'https://fixture.test',ticket})
 assert.equal(again.reused,true)
 assert.equal(again.existing,'fixture.test')
 assert.ok(again.replacement?.box)
 assert.deepEqual(again.sites,v.sites)
 console.log('PASS repeated private pairing keeps the live WordPress grant')
 const specs=(await call('/mcp',{id:4,method:'tools/list'})).result.tools
 const rpc=async(name,args)=>(await call('/mcp',{id:1,method:'tools/call',params:{name,arguments:{site:'fixture.test',...(!specs.find(t=>t.name===name).annotations.readOnlyHint?{request_id:crypto.randomUUID()}:{}),...args}}})).result
 const info=await rpc('site_info',{})
 assert.equal(JSON.parse(info.content[0].text).mode,'review')
 const write=await rpc('change_content',{route:'/wp/v2/pages',params:{title:'sample'}})
 assert.ok(!write.isError && JSON.parse(write.content[0].text).pending_approval)
 console.log('PASS full WordPress + Worker, review result fields',Object.keys(JSON.parse(write.content[0].text)))
const admin=async code=>{
 const r=await php.run({code:"<?php $_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';define('WP_ADMIN',true);require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';wp_set_current_user(1);"+code})
 if(r.errors)throw Error(r.errors.slice(0,200))
}
const scope=async op=>admin("$keys=array_filter(get_option('fxv_keys'),fn($k)=>!empty($k['product']));$id=array_key_last($keys);$_POST=['fxv_nonce'=>wp_create_nonce('fxv_"+op+"'.$id),'fxv_op'=>'"+op+"','fxv_id'=>$id];$_REQUEST=$_POST;ob_start();Fixvibe\\panel();ob_end_clean();")
const data=async(name,args)=>{if(process.env.FXV_TRACE)console.log(name,args?.path||'');const r=await rpc(name,args);assert.ok(!r.isError,r.content[0].text.slice(0,140));let v=JSON.parse(r.content[0].text);if(!v.handle)return v;let raw=v.excerpt;while(v.next!==null){const offset=v.next;assert.ok(Number.isInteger(offset));const page=await rpc('result_page',{handle:v.handle,offset});assert.ok(!page.isError,page.content[0].text.slice(0,120));v=JSON.parse(page.content[0].text);assert.ok(v.next===null||v.next>offset);raw+=v.excerpt}return JSON.parse(raw)}
const decide=async ticket=>{
 assert.match(ticket,/^[a-f0-9]{24}$/)
 await admin("Fixvibe\\decide('"+ticket+"','approve');")
 return data('check_approval_status',{ticket})
}
const tools=(await call('/mcp',{id:4,method:'tools/list'})).result.tools
for(const name of 'php_draft_request php_draft_slice php_draft_patch theme_status clone_theme draft_list draft_read draft_write draft_edit draft_delete draft_batch publish_theme restore_theme'.split(' '))assert.ok(tools.some(t=>t.name===name),name)
assert.equal((await data('connection_status',{site:undefined})).tools,tools.length)
console.log('PASS default tools/list',tools.length)
assert.equal(new Set(tools.map(t=>t.name)).size,tools.length)
for(const tool of tools)if(!tool.annotations.readOnlyHint&&!tool.name.startsWith('fleet_'))assert.ok(tool.inputSchema.required.includes('site'))
assert.equal((await data('site_info')).access,'content')
assert.ok((await rpc('read_file',{path:'style.css'})).isError)
// Use the rendered consent form, not a direct change to the stored permissions.
const screen=async(post={})=>{
 const encoded=Buffer.from(JSON.stringify(post)).toString('base64')
 await admin("$_POST=$_REQUEST=json_decode(base64_decode('"+encoded+"'),true);ob_start();Fixvibe\\panel();file_put_contents('/quick.html',ob_get_clean());")
 return php.readFileAsText('/quick.html')
}
const initial=await screen()
if(process.env.FXV_QUICK_CAPTURE)fs.writeFileSync('.scratch/quick.html',initial)
const grant=initial.match(/<form\b[^>]*>[\s\S]*?<\/form>/g).find(s=>s.includes('value="develop"'))
assert.ok(grant,'missing development button')
const fields=Object.fromEntries([...grant.matchAll(/name="(\w+)"[^>]*?value="([^"]*)"/g)].map(([,k,v])=>[k,v]))
await screen({...fields,fxv_develop_nonce:'wrong'})
assert.equal((await data('site_info')).access,'content')
const activated=await screen(fields)
assert.ok(activated.includes('fxv-ready'),activated.match(/class="note" role="status">([^<]+)/)?.[1])
const activeDraft=(await data('theme_status')).php_draft
assert.ok(activeDraft?.slug)
assert.equal((await data('connector_status')).draft_direct,true)
const full=await rpc('draft_read',{slug:activeDraft.slug,path:'functions.php'})
assert.ok(!full.isError&&JSON.parse(full.content[0].text).content?.length>0,'expected complete file in one response')
await screen(fields)
assert.equal((await data('theme_status')).php_draft.slug,activeDraft.slug)
await scope('restrict')
await screen(fields)
assert.equal((await data('site_info')).access,'content')
console.log('PASS one-click development, nonce, one response PHP read, duplicate, restrict and stale consent')
await scope('expand')
assert.equal((await data('site_info')).access,'management')
if(process.argv.includes('--elementor')){
copy(process.env.ELEMENTOR_FIXTURE,'/wp/wp-content/plugins/elementor')
await admin("update_option('active_plugins',array_merge(get_option('active_plugins'),['elementor/elementor.php']));")
await admin("$post=wp_insert_post(['post_type'=>'page','post_status'=>'draft','post_title'=>'Elementor demo']);file_put_contents('/eid',(string)$post);update_post_meta($post,'_elementor_edit_mode','builder');update_post_meta($post,'_elementor_version',ELEMENTOR_VERSION);update_post_meta($post,'_elementor_data',wp_slash(wp_json_encode([['id'=>'a1b2c3d','elType'=>'widget','widgetType'=>'heading','settings'=>['title'=>'Sample'],'elements'=>[]]])));")
const id=Number(php.readFileAsText('/eid'))
const widgets=await data('elementor_widgets')
assert.ok(widgets.includes('heading'))
const doc=await data('elementor_read',{id})
const slice=await data('document_slice',{id,input:{kind:'elementor',query:'a1b2c3d'}})
assert.equal(slice.sha256,doc.sha256)
assert.equal(slice.elements[0].settings.title,'Sample')
assert.equal(doc.elements[0].settings.title,'Sample')
const job=await data('elementor_edit',{id,element:'a1b2c3d',sha256:doc.sha256,input:{title:'Updated'}})
const response=await decide(job.pending_approval)
assert.equal(response.status,'applied',response.error)
const beforeReadback=wpRequests
assert.equal((await data('approval_readback',{ticket:job.pending_approval,id,query:'a1b2c3d'})).observed.elements[0].settings.title,'Updated')
assert.equal(wpRequests-beforeReadback,1,'Elementor readback in one request')
assert.equal((await data('elementor_read',{id})).elements[0].settings.title,'Updated')
console.log('PASS Elementor heading read, approval and persistence')
const afterEdit=await data('elementor_read',{id})
const restore=await data('elementor_restore',{id,sha256:afterEdit.sha256})
assert.equal((await decide(restore.pending_approval)).status,'applied')
const restored=await data('elementor_read',{id})
assert.equal(restored.elements[0].settings.title,'Sample')
restored.elements[0].settings.title='Layout changed'
const layout=await data('elementor_layout',{id,sha256:restored.sha256,input:{elements:restored.elements}})
assert.equal((await decide(layout.pending_approval)).status,'applied')
assert.equal((await data('elementor_read',{id})).elements[0].settings.title,'Layout changed')
console.log('PASS Elementor restore and layout')

}else if(process.argv.includes('--php-only')){
await (await import('./php-drafts.mjs')).testPhpDrafts({php,admin,data,rpc})
}else{
await (await import('./php-drafts.mjs')).testPhpDrafts({php,admin,data,rpc})
const path='site/article-detail.css'
const css=process.env.ARTICLE_FIXTURE?fs.readFileSync(process.env.ARTICLE_FIXTURE,'utf8'):'.article-rating h2 { font-size: 1.25rem; }\n'+'.foo { color: red }\n'.repeat(60)
await admin("wp_mkdir_p(get_stylesheet_directory().'/site');file_put_contents(get_stylesheet_directory().'/site/article-detail.css',base64_decode('"+Buffer.from(css).toString('base64')+"'));")
const before='.article-rating h2 { font-size: 1.25rem; }'
const after=before+'\n.article-content .article-rating #article-rating-title {\n  text-align: center !important;\n  text-align-last: center;\n}'
const read=()=>data('read_file',{path})
const initial=await read()
assert.equal(initial.content,css)
const beforeLocate=wpRequests
assert.equal((await data('locate_source',{query:before})).sha256,initial.sha256)
assert.equal(wpRequests-beforeLocate,1,'locate and slice in one request')
const priorDraft=await data('create_draft_theme',{css:'.old-draft { margin: 3px; }'})
assert.equal((await decide(priorDraft.pending_approval)).status,'applied')
const preview=await data('get_preview_url')
assert.match(preview,/fxv_preview/)
const edit={path,before,after,sha256:initial.sha256}
const request_id=crypto.randomUUID()
const count=intents
preflightLoss=2
const unavailable=await rpc('selective_patch',{...edit,request_id})
assert.ok(unavailable.isError)
assert.equal(JSON.parse(unavailable.content[0].text).state,'not_submitted')
assert.equal(intents,count)
preflightLoss=1
lose=true
const lost=await data('selective_patch',{...edit,request_id})
assert.equal(intents,count+1)
assert.equal(lost.reconciled,true)
const replay=await data('selective_patch',{...edit,request_id})
assert.equal(replay.pending_approval,lost.pending_approval)
assert.ok((await rpc('selective_patch',{...edit,request_id,after:'other'})).isError)
const liveChange=async suffix=>admin("file_put_contents(get_stylesheet_directory().'/site/article-detail.css',base64_decode('"+Buffer.from(suffix).toString('base64')+"'),FILE_APPEND);")
await liveChange('/* parallel */')
const applied=await decide(replay.pending_approval)
assert.equal(applied.status,'applied',applied.error)
const beforeReadback=wpRequests
const combined=await data('approval_readback',{ticket:replay.pending_approval,path,query:'#article-rating-title'})
assert.equal(wpRequests-beforeReadback,1,'receipt and current CSS in one request')
assert.equal(combined.change_id,applied.data.change_id)
assert.match(combined.observed.content,/text-align: center/)
assert.equal(applied.data.merged,true)
assert.equal((await read()).content,css.replace(before,after)+'/* parallel */')
const repeat=await data('selective_patch',{...edit,request_id})
assert.equal(repeat.pending_approval,lost.pending_approval)
await liveChange('/* later */')
const undo=await data('undo_patch',{change_id:applied.data.change_id})
assert.equal((await decide(undo.pending_approval)).status,'applied')
assert.equal((await read()).content,css+'/* parallel *//* later */')
assert.equal(await data('get_preview_url'),preview)
await admin("if(get_option('fxv_design')['css']!=='.old-draft { margin: 3px; }')throw new Exception('Draft altered');")
await admin("file_put_contents(get_stylesheet_directory().'/site/article-detail.css',base64_decode('"+Buffer.from(css).toString('base64')+"'));")
console.log('PASS dropped reply, receipt lookup, same intent replay, conflicting ID, selective merge and undo retaining two later changes')

const first=await data('edit_file',edit)
const stale=await data('edit_file',edit)
assert.equal((await read()).content,css)
assert.equal((await decide(first.pending_approval)).status,'applied')
assert.equal((await read()).content,css.replace(before,after))
assert.equal((await decide(stale.pending_approval)).status,'failed')
assert.equal((await data('read_content',{route:'/wp/v2/plugins'})).status,200)
const settings=await data('rest_api',{route:'/wp/v2/settings',method:'POST',params:{title:'New test name'}})
assert.equal((await decide(settings.pending_approval)).status,'applied')
assert.equal((await data('site_info')).title,'New test name')
const submit=async(name,args={})=>{
 const t=await data(name,args)
 const r=await decide(t.pending_approval)
 assert.equal(r.status,'applied',name+' '+r.error)
 return r.data
}
assert.ok((await data('run_wp_cli',{command:'plugin status'})).length>0)
const original=(await data('site_info')).theme
const updated=await read()
const saves=await data('list_backups')
assert.ok(saves.some(b=>b.backup===initial.sha256))
await submit('restore_file',{path,backup:initial.sha256,sha256:updated.sha256})
assert.equal((await read()).content,css)
const d=await submit('clone_theme')
assert.ok(d.preview.includes(d.slug))
const f=await data('draft_read',{slug:d.slug,path})
assert.equal(f.content,css)
await submit('draft_edit',{...edit,slug:d.slug})
assert.equal((await read()).content,css)
const staged=(await data('theme_status')).draft
assert.notEqual(staged.version,d.version)
assert.equal((await decide((await data('publish_theme',{slug:d.slug,version:d.version})).pending_approval)).status,'failed')
await submit('publish_theme',{slug:d.slug,version:staged.version})
assert.equal((await read()).content,css.replace(before,after))
const state=await data('theme_status')
await submit('restore_theme',{slug:original,version:state.version})
assert.equal((await read()).content,css)
console.log('PASS clone, isolated preview metadata, stale publish, publish, rollback, restore file')
const classic=await submit('create_classic_theme',{title:'Original test'})
assert.ok((await data('draft_list',{slug:classic.slug})).includes('index.php'))
await submit('discard_theme',{slug:classic.slug,version:classic.version})
assert.equal((await data('theme_status')).draft,null)
const saved=await submit('snippet_save',{slug:'example',css:after,sha256:'new'})
await submit('snippet_state',{slug:'example',sha256:saved.sha256,action:'enable'})
assert.equal((await data('snippet_list')).example.enabled,true)
assert.ok((await rpc('elementor_read',{id:1})).isError)
assert.ok((await rpc('extension_read',{route:'/unknown/v1/items'})).isError)
assert.ok((await data('rest_routes')).core.length>1)
await submit('maintenance',{command:'rewrite flush'})
await scope('fast')
const q={route:'/wp/v2/pages',params:{title:'Fast test'},request_id:crypto.randomUUID()}
lose=true
const receipt=await data('change_content',q)
assert.equal(receipt.reconciled,true)
assert.equal(receipt.state,'completed')
const quick=await data('change_content',q)
assert.equal(quick.data.status,'draft')
assert.equal((await data('change_content',q)).data.id,quick.data.id)
await admin("if(count(get_posts(['post_type'=>'page','post_status'=>'draft','title'=>'Fast test']))!==1)throw new Exception('Duplicate draft');")
console.log('PASS dropped reply after direct draft save, one database row, earlier CSS draft preserved')
assert.ok((await data('change_content',{route:'/wp/v2/pages',params:{title:'Review',status:'publish'}})).pending_approval)
await scope('slow')
console.log('PASS classic theme, discard, snippet, denied extension, routes, maintenance, draft permission')



const revoke=await data('delete_file',{path,sha256:(await read()).sha256})
await scope('restrict')
assert.equal((await decide(revoke.pending_approval)).status,'failed')
assert.ok((await rpc('read_file',{path})).isError)
console.log('PASS plugin tools, scope upgrade, rating CSS exact edit, pending, stale rejection, plugins, settings, revoked scope')
}
}finally{await mf.dispose()}
php.exit(0)
