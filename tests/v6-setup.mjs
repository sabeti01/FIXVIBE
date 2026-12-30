// Check provenance of test-only fixtures without exporting files, secrets or absolute paths.
import fs from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
const env=process.env,files={}
const record=(name,path,optionalHash)=>{
 const bytes=fs.readFileSync(path)
 const sha=createHash('sha256').update(bytes).digest('hex')
 if(optionalHash)assert.equal(sha,optionalHash,name)
 files[name]={sha256:sha,bytes:bytes.length}
 return bytes
}
for(const name of ['WP_FIXTURE','WP_PACKAGES','ELEMENTOR_FIXTURE','FXV_BETA_DIR','WP_PREVIOUS_ZIP','WP_ALPHA_ZIP','WP_BETA4_ZIP','WP_BETA5_ZIP','WP_51_ZIP','FXV_CENTRAL_BASELINE','FXV_LINT_PHP','FXV_BUN'])assert.ok(env[name],'Provide '+name+' as described in docs/fixtures-6.md')
assert.ok(!fs.existsSync(join(env.WP_FIXTURE,'wp-config.php')),'Only use clean WordPress fixtures')
const core=record('wordpress/version.php',join(env.WP_FIXTURE,'wp-includes/version.php'))
const version=core.toString().match(/\$wp_version\s*=\s*'([^']+)'/)[1]
record('wordpress/sqlite/db.copy',join(env.WP_FIXTURE,'wp-content/plugins/sqlite-database-integration/db.copy'))
record('elementor/elementor.php',join(env.ELEMENTOR_FIXTURE,'elementor.php'))
for(const name of ['woocommerce','polylang','wordpress-seo','seo-by-rank-math'])record(name+'.zip',join(env.WP_PACKAGES,name+'.zip'))
for(const name of ['WP_PREVIOUS_ZIP','WP_ALPHA_ZIP','WP_BETA4_ZIP','WP_BETA5_ZIP','WP_51_ZIP','FXV_CENTRAL_BASELINE','FXV_LINT_PHP','FXV_BUN'])record(name,env[name])
for(const name of ['5.0.0-beta.1-gateway','5.0.0-beta.1-central','5.0.0-rc.3','5.0.0-rc.3-central','6.0.0-rc.2-central']){
 const file='FIXVIBE-'+name+'.zip',bytes=record(file,join(env.FXV_BETA_DIR,file))
 if(name.startsWith('5.0.0-rc.3')){
   const actual=name.endsWith('central')?unzipSync(bytes)['dist/central/index.js']:bytes
   assert.equal(createHash('sha256').update(actual).digest('hex'),name.endsWith('central')?'9edef7f93b10136e5fdd9c67cea00977fc27f6bf1acbb24b15fc6a5ff06b36f6':'e08fed4d1fa99e73e2e13830a23a84323e762f60becc029a3c9e74e9718e360d')
   const dest=join('dist',file)
   if(fs.existsSync(dest))assert.deepEqual(fs.readFileSync(dest),bytes)
   else fs.writeFileSync(dest,bytes,{flag:'wx'})
 }
}
for(const filename of ['package-lock.json','qa/package-lock.json'])record(filename,filename)
const exec=(exe,...args)=>execFileSync(exe,args,{encoding:'utf8',windowsHide:true}).trim().split('\n')[0]
const metadata={wp:version,php:exec(env.FXV_LINT_PHP,'-r','echo PHP_VERSION;'),bun:exec(env.FXV_BUN,'--version'),node:process.version,platform:process.platform,arch:process.arch,files}
const file=process.argv[2]
if(file){
 if(fs.existsSync(file))assert.deepEqual(metadata,JSON.parse(fs.readFileSync(file,'utf8')),'fixture mismatch')
 else fs.writeFileSync(file,JSON.stringify(metadata,null,2)+'\n',{flag:'wx'})
}
console.log('PASS inputs checked',version,metadata.php,metadata.bun,Object.keys(files).length)
