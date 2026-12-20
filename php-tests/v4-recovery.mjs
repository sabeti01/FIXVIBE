// Real PHP package adapter and Python recovery engine, isolated test site.
// A synthetic proxy passes the exact WP request to the host. A short-lived
// shared package directory is the only mount. No site or external network.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime,createNodeFsMountHandler} from '@php-wasm/node'

const root=fileURLToPath(new URL('../',import.meta.url))
const python=process.env.FXV_TEST_PYTHON||(process.platform==='win32'?'python.exe':'python3')
const fixture=process.env.WP_FIXTURE
assert.ok(fixture,'Set WP_FIXTURE to a clean WordPress tree with SQLite Database Integration')
const scratch=path.join(root,'.scratch')
fs.mkdirSync(scratch,{recursive:true})
const work=fs.mkdtempSync(path.join(scratch,'recovery-'))
const web=path.join(work,'web'), plugin=path.join(web,'wp-content/plugins/fx-demo')
const slug='fx-demo/fx-demo.php', entry='fx-demo.php', catalog=path.join(work,'catalog')
const config=path.join(work,'settings.json'), hostKey=randomBytes(32).toString('hex')
const initial='<?php\n/*\nPlugin Name: Test Package\nVersion: 1.0.0\n*/\n'
const candidate=initial.replace('1.0.0','1.1.0')
const hash=value=>createHash('sha256').update(value).digest('hex')
const desired=hash(JSON.stringify([[entry,hash(candidate)]]))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:84}}))
const start="<?php namespace Fixvibe; $_SERVER['HTTPS']='on'; $_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';define('WP_ADMIN',true);"
const load="require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';"
const admin=load+"wp_set_current_user(1); require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';"
const settings="define('FIXVIBE_V4_RECOVERY_ORIGIN','https://recovery.example.org');define('FIXVIBE_V4_RECOVERY_KEY','"+hostKey+"');define('FIXVIBE_V4_RECOVERY_ALLOW',['plugin'=>['fx-demo/fx-demo.php']]);"
const helpers=fs.readFileSync(root+'php-tests/v4-recovery.txt','utf8')
function copy(src,dst){
 php.mkdir(dst)
 for(const d of fs.readdirSync(src,{withFileTypes:true})){
  if(['akismet','code-snippets','wp-config.php','fx-demo'].includes(d.name))continue
  if(dst==='/wp/wp-content/plugins'&&d.name!=='sqlite-database-integration')continue
  if(d.isDirectory())copy(src+'/'+d.name,dst+'/'+d.name)
  else php.writeFile(dst+'/'+d.name,fs.readFileSync(src+'/'+d.name))
 }
}
// The external health probe and native PHP binary are fixture substitutes.
// PHP has parsed this exact catalog file in the VM before host approval.
const driver=String.raw`
import sys, json, os, hashlib
from unittest.mock import patch
from recovery import Recovery, Refused
q=json.load(sys.stdin)
def lint(cfg,stage,path):
    assert hashlib.sha256((stage/"fx-demo.php").read_bytes()).hexdigest()==q["checked"]
def probe(site):
    assert site["domain"]=="fixture.test"
    return {"ok":True}
with patch("recovery.lint",lint):
    e=Recovery(q["config"],probe=probe)
    try:
        if q["op"]=="approve":
            o=e.approve(q["id"],"fx-demo/fx-demo.php",q["sha256"])
        elif q["op"]=="restore":
            o=e.restore(q["id"])
        else:
            assert q["op"]=="post"
            o=e.call(q["authorization"],q["request"])
        print(json.dumps({"status":200,"body":o}))
    except Refused as exc:
        print(json.dumps({"status":403,"body":{"error":str(exc)}}))
    finally:
        e.close()
`
function host(query){
 const r=spawnSync(python,['-B','-c',driver],{cwd:path.join(root,'host'),encoding:'utf8',windowsHide:true,timeout:18000,
  env:{...process.env,FXV_V4_TEST:hostKey},input:JSON.stringify({config,checked:hash(candidate),...query})})
 if(r.error)throw r.error
 if(r.status!==0)throw Error('Host fixture error: '+r.stderr.slice(-500).replaceAll(hostKey,'[redacted]'))
 return JSON.parse(r.stdout)
}
async function run(fragment){
 const r=await php.run({code:start+fragment})
 assert.equal(r.exitCode,0)
 assert.equal(r.errors,'')
 assert.ok(!r.text.includes(hostKey),'credential leaked into fixture output')
 return r.text
}
const stages=[], nonces=new Set()
let unmount, lastRequest
try{
 fs.mkdirSync(plugin,{recursive:true});fs.mkdirSync(catalog)
 fs.writeFileSync(path.join(plugin,entry),initial)
 fs.writeFileSync(path.join(catalog,entry),candidate)
 copy(fixture,'/wp')
 copy(root+'fixvibe','/wp/wp-content/plugins/fixvibe')
 php.mkdir('/wp/wp-content/plugins/fx-demo')
 unmount=await php.mount('/wp/wp-content/plugins/fx-demo',createNodeFsMountHandler(plugin))
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer('/wp/wp-content/plugins/sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',"<?php define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='recovery_';require __DIR__.'/wp-settings.php';")
 php.writeFile('/fixture-candidate.php',candidate)
 const install=await run("define('WP_INSTALLING',true);"+load+"wp_install('Recovery','owner','owner@example.org',false,'',wp_generate_password(24,true));wp_installing(false);wp_set_current_user(1);require_once ABSPATH.'wp-content/plugins/fixvibe/fixvibe.php';token_get_all(file_get_contents('/fixture-candidate.php'),TOKEN_PARSE);echo v4_set_policy(['operation_status'=>'read'])['installation_id'];")
 assert.match(install,/^[a-f0-9-]{36}$/)
 const testConfig={enabled:true,site:'fixture.test',root:web,state:path.join(work,'state'),wordpress_owner:1,installation:install,
  bearer_env:'FXV_V4_TEST',health:{origin:'https://fixture.test',path:'/health',marker:'ok'},php_lint:python,
  packages:{[slug]:{kind:'plugin',source:catalog,tree_sha256:desired,target_version:'1.1.0'}}}
 fs.writeFileSync(config,JSON.stringify(testConfig))
 php.onMessage(async raw=>{
  const {authorization,request}=JSON.parse(raw)
  assert.ok(authorization==='Bearer '+hostKey)
  assert.ok(!JSON.stringify(request).includes(hostKey))
  assert.ok(!nonces.has(request.nonce));nonces.add(request.nonce)
  lastRequest=request
  const result=host({op:'post',authorization,request})
  stages.push([request.stage,result.status])
  return JSON.stringify(result)
 })
 assert.equal(await run("define('FIXVIBE_V4_RECOVERY_ORIGIN','https://test.example.org/path');"+admin+"add_filter('fixvibe_v4_recovery','__return_true'); echo v4_recovery_ready('package_update')?'bad':'blocked';"),'blocked')
 console.log('PASS partial recovery configuration cannot fall back to a permissive filter')
 assert.equal(await run(admin+"echo rest_do_request(new \\WP_REST_Request('GET','/fixvibe/v1/recovery-health'))->get_status();"),'404')
 const preflight=JSON.parse(await run(settings+admin+helpers+"echo wp_json_encode(recovery_preflight());"))
 assert.equal(preflight.tool,'package_update')
 assert.equal(preflight.next_step,'obtain_host_approval_before_dry_run')
 assert.deepEqual(preflight.issues,[])
 console.log('PASS eleven bad host responses blocked without reflecting operator details')
 console.log('PASS health challenge restricted to configured sites, opaque random challenge and fixed response only')
 assert.equal(stages.filter(([stage])=>stage==='available').length,1)
 assert.ok(stages.some(([stage,code])=>stage==='prepared'&&code===403))
 assert.equal(host({op:'post',authorization:'Bearer '+hostKey,request:lastRequest}).status,403)
 console.log('PASS independent host grant required, scope restrictions and nonce replay denial')
 const id=randomUUID()
 const approval=host({op:'approve',id,sha256:preflight.sha256})
 assert.equal(approval.status,200,JSON.stringify(approval.body))
 assert.equal(approval.body.status,'approved')
 const status=await run(settings+admin+helpers+"recovery_apply('"+id+"','"+preflight.sha256+"');")
 assert.match(status,/PASS verified package update/)
 console.log(status.trim())
 for(const stage of ['armed','apply_registered_package','readback']){
   assert.equal(stages.filter(([name,code])=>name===stage&&code===200).length,1)
 }
 assert.equal(fs.readFileSync(path.join(plugin,entry),'utf8'),candidate)
 assert.equal(host({op:'restore',id}).body.status,'restored')
 assert.equal(fs.readFileSync(path.join(plugin,entry),'utf8'),initial)
 assert.equal(await run(admin+"wp_clean_plugins_cache(false);echo get_plugins()['fx-demo/fx-demo.php']['Version'];"),'1.0.0')
 console.log('PASS independent operator rollback restored exact bytes and WordPress reread old version')
}catch(e){
 if(e.response)console.error('PHP fixture',e.response.errors.slice(-700).replaceAll(hostKey,'[redacted]'),JSON.stringify(stages))
 else console.error(String(e.stack||e).replaceAll(hostKey,'[redacted]'),JSON.stringify(stages))
 process.exitCode=1
}finally{
 if(unmount)await unmount()
 php.exit(0)
 if(fs.realpathSync(path.dirname(work))===fs.realpathSync(scratch)&&path.basename(work).startsWith('recovery-')&&!fs.lstatSync(work).isSymbolicLink())
  fs.rmSync(work,{recursive:true,force:true})
}
