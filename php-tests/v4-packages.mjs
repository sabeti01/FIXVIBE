// Disposable WordPress and synthetic host, entirely in memory. No traffic,
// external provider or production WordPress installation is used.
import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'

const root=fileURLToPath(new URL('../',import.meta.url))
const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:58}}))
function copy(src,dst){
 php.mkdir(dst)
 for(const d of fs.readdirSync(src,{withFileTypes:true})){
  if(['akismet','code-snippets','wp-config.php'].includes(d.name))continue
  if(d.isDirectory())copy(src+'/'+d.name,dst+'/'+d.name)
  else php.writeFile(dst+'/'+d.name,fs.readFileSync(src+'/'+d.name))
 }
}
const hash=data=>createHash('sha256').update(data).digest('hex')
const plugins='/wp/wp-content/plugins/'
const file=plugins+'fx-demo/fx-demo.php'
const original=Buffer.from('<?php\n/*\nPlugin Name: Fixture demo\nVersion: 1.0.0\n*/\n')
const proposed=Buffer.from(original.toString().replace('1.0.0','1.1.0'))
const installed=Buffer.from('<?php\n/*\nPlugin Name: Fixture catalog\nVersion: 2.0.0\n*/\n')
const start="<?php namespace Fixvibe; $_SERVER['HTTPS']='on';$_SERVER['HTTP_HOST']='fixture.test';$_SERVER['REQUEST_URI']='/';$_SERVER['SERVER_PROTOCOL']='HTTP/1.1';$_SERVER['REQUEST_METHOD']='POST';define('WP_ADMIN',true);"
const load="require '/wp/wp-load.php';require_once ABSPATH.'wp-admin/includes/admin.php';require_once ABSPATH.'wp-admin/includes/upgrade.php';"
try{
 copy(process.env.WP_FIXTURE,'/wp')
 copy(root+'fixvibe',plugins+'fixvibe')
 for(const dir of ['fx-demo','fx-dependent','fx-catalog','fx-unavailable'])php.mkdir(plugins+dir)
 php.writeFile(file,original)
 php.writeFile(plugins+'fx-dependent/fx-dependent.php','<?php\n/*\nPlugin Name: Fixture dependent\nRequires Plugins: fx-demo\nVersion: 1.0.0\n*/')
 php.writeFile(plugins+'fx-unavailable/fx-unavailable.php','<?php\n/*\nPlugin Name: Fixture incompatible\nRequires PHP: 99.0\nVersion: 1.0.0\n*/')
 const theme='/wp/wp-content/themes/fx-incompatible'
 php.mkdir(theme)
 php.writeFile(theme+'/style.css','/*\nTheme Name: Fixture incompatible\nRequires PHP: 99.0\nVersion: 1.0.0\n*/')
 php.writeFile(theme+'/index.php','<?php')
 php.writeFile('/fx-fixture-demo',proposed)
 php.writeFile('/fx-fixture-catalog',installed)
 php.writeFile('/wp/wp-content/db.php',php.readFileAsBuffer(plugins+'sqlite-database-integration/db.copy'))
 php.writeFile('/wp/wp-config.php',"<?php define('DB_NAME','test');define('DB_HOST','localhost');define('DB_USER','test');define('DB_PASSWORD','');define('DISABLE_WP_CRON',true);define('WP_HTTP_BLOCK_EXTERNAL',true);define('WP_DEBUG',true);define('WP_HOME','https://fixture.test');define('WP_SITEURL',WP_HOME);$table_prefix='packages_';require __DIR__.'/wp-settings.php';")
 const snapshot=Buffer.from(php.readFileAsBuffer(file))
 assert.equal(hash(snapshot),hash(original))
 const run=await php.run({code:start+"define('WP_INSTALLING',true);"+load+fs.readFileSync(root+'php-tests/v4-packages.txt','utf8')})
 console.log(run.text)
 assert.equal(run.errors,'')
 assert.ok(run.text.includes('PASS fixture packages'))
 assert.equal(hash(php.readFileAsBuffer(file)),hash(proposed))
 // Fault injection strictly inside this disposable WASM filesystem, after
 // normal readback. The Node test host must recover without loading WordPress.
 const boot=start+"define('WP_DISABLE_FATAL_ERROR_HANDLER',true);"+load+"echo is_plugin_active('fx-demo/fx-demo.php')?'ACTIVE':'INACTIVE'; echo get_option('fxv_host_preserve');"
 assert.equal((await php.run({code:boot})).text,'ACTIVEkeep')
 php.writeFile(file,Buffer.concat([proposed,Buffer.from("throw new \\RuntimeException('FIXTURE_OUTAGE');")]))
 const broken=hash(php.readFileAsBuffer(file))
 await assert.rejects(php.run({code:boot}),e=>e.response?.errors?.includes('FIXTURE_OUTAGE'))
 assert.equal(hash(php.readFileAsBuffer(file)),broken)
 assert.equal(hash(snapshot),hash(original))
 php.writeFile(file,snapshot)
 assert.equal(hash(php.readFileAsBuffer(file)),hash(original))
 assert.equal((await php.run({code:boot})).text,'ACTIVEkeep')
 console.log('PASS isolated host restored exact plugin bytes after simulated WordPress boot failure, preserving unrelated data')
}catch(e){
 if(e.response)console.error(e.response.text.split('<!DOCTYPE')[0],e.response.errors.slice(-2500))
 else console.error(e)
 process.exitCode=1
}finally{php.exit(0)}
