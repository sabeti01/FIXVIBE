import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {unzipSync} from 'fflate'
import {PHP} from '@php-wasm/universal'
import {loadNodeRuntime} from '@php-wasm/node'
import {registry,revision} from '../src/v4-catalog.js'
import {validate} from '../src/v4-public.js'
import plan from '../src/v4-plan.json' with {type:'json'}
import migration from '../docs/v4-migration.json' with {type:'json'}
import pkg from '../package.json' with {type:'json'}
const zip=unzipSync(fs.readFileSync('dist/FIXVIBE-'+pkg.version+'.zip'))
const file=name=>Buffer.from(zip['fixvibe/'+name]).toString('utf8')
test('T02 v4 migration coverage, frozen scopes and contract digest',()=>{
 const names=Object.values(plan.inventory).flat()
 assert.equal(names.length,110)
 assert.equal(new Set(names).size,110)
 assert.equal(new Set(migration.rows.map(x=>x.name)).size,migration.rows.length)
 for(const name of names)assert.ok(migration.rows.find(x=>x.name===name))
 const rows=JSON.parse(file('v4-registry.php').split('\n').find(line=>line.startsWith('{"')))
 assert.deepEqual(rows,registry)
 assert.equal(createHash('sha256').update(JSON.stringify(rows)).digest('hex'),revision)
 assert.equal(migration.revision,revision)
 assert.equal(Object.keys(registry).filter(n=>registry[n].direct_allowed).join(),'draft_create')
 for(const [name,row] of Object.entries(rows)){
   for(const k of plan.required_registry_fields)assert.ok(Object.hasOwn(row,k),name+' missing '+k)
   assert.equal(row.schema_in.additionalProperties,false)
   if(row.min_risk==='R3')assert.equal(row.approval,'reauth')
 }
 for(const name of ['rest_api','run_wp_cli','run_php','eval','shell'])assert.ok(!registry[name])
 for(const name of ['run_ability','write_file','plugin_patch','extension_change','host_restore']){
   assert.equal(registry[name].owner_module,'v6-tools')
   assert.equal(registry[name].direct_allowed,false)
   assert.ok(registry[name].prerequisites.length)
   assert.equal(registry[name].schema_in.additionalProperties,false)
 }
})
test('T03 identical WordPress ZIP and Worker validator decisions on typed, nested and malformed data',async()=>{
 const php=new PHP(await loadNodeRuntime('8.3',{emscriptenOptions:{processId:46}}))
 try{
   const valid=[
    ['site_info',{}],['site_inventory',{input:{fields:['theme','builders']}}],
    ['draft_publish',{id:4,sha256:'f'.repeat(64)}],
    ['draft_revise',{id:4,sha256:'a'.repeat(64),input:{content:'ویرایش دوم'}}],
    ['post_terms_patch',{id:6,sha256:'1'.repeat(64),taxonomy:'category',term_ids:[1,3]}],
    ['theme_logo_set',{id:7,sha256:'2'.repeat(64),image_sha256:'3'.repeat(64)}],
    ['draft_create',{title:'خبر',type:'post'}],['draft_create',{title:'📝'.repeat(240),type:'page'}],
    ['settings_patch',{input:{start_of_week:0}}],['role_patch',{slug:'fxv_sample',input:{read:true,edit_posts:false}}],
    ['seo_batch',{ids:[3,42]}],['custom_css_patch',{selector:'#info',viewport:'mobile',input:{padding_px:0}}],
    ['fleet_request',{sites:['site.example','site.example/child'],posts_per_page:25,request_id:'11111111-2222-3333-4444-555555555555'}]
   ]
   const invalid=[
    ['site_info',[]],['site_info',{site:'other'}],['draft_create',{type:'post',title:'x',approved:true}],
    ['draft_publish',{id:4,sha256:'f'.repeat(64),approved:true}],
    ['draft_revise',{id:4,sha256:'f'.repeat(64),input:{status:'publish'}}],
    ['post_terms_patch',{id:6,sha256:'1'.repeat(64),taxonomy:'category',term_ids:[3,3]}],
    ['theme_logo_set',{id:7,sha256:'2'.repeat(64)}],
    ['draft_create',{type:'post',title:'📝'.repeat(241)}],['draft_create',{type:'page'}],
    ['settings_patch',{input:[]}],['settings_patch',{input:{siteurl:'https://example.org'}}],
    ['settings_patch',{input:{start_of_week:7}}],['site_inventory',{input:{fields:['theme','theme']}}],
    ['seo_batch',{ids:[1,1]}],['seo_batch',{ids:[[1]]}],['seo_batch',{ids:[1.2]}],
    ['seo_batch',{ids:{0:1}}],['custom_css_patch',{selector:'.x',input:{color:'red'}}],
    ['role_patch',{slug:'fxv_foo',input:{read:1}}],['role_patch',{slug:'fxv_foo',input:{read:true,manage_options:true}}],
    ['fleet_request',{sites:['a','a'],posts_per_page:5,request_id:'11111111-2222-3333-4444-555555555555'}],
    ...Object.keys(registry).map(name=>[name,{not_in_schema:1}])
   ]
   const cases=[...valid,...invalid]
   const worker=cases.map(([name,value])=>validate(value,registry[name].schema_in))
   assert.deepEqual(worker,cases.map((_,i)=>i<valid.length))
   const source=file('v4-public.php').split('function v4_validate(')[1].split('function v4_status_live(')[0]
   php.writeFile('/registry.php',file('v4-registry.php'))
   php.writeFile('/fixtures.json',JSON.stringify(cases))
   const r=await php.run({code:"<?php namespace Fixvibe; define('ABSPATH','/');require '/registry.php';function v4_validate("+source+
     "$out=[];foreach(json_decode(file_get_contents('/fixtures.json')) as [$name,$v])$out[]=v4_validate($v,v4_registry()[$name]['schema_in']);echo json_encode($out);"})
   assert.equal(r.exitCode,0)
   assert.deepEqual(JSON.parse(r.text),worker)
 }finally{php.exit(0)}
})
