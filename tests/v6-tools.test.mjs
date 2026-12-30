import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {previous,classic,rc5,revision,compatible,registry} from '../src/v4-catalog.js'
import {validate} from '../src/v4-public.js'
import {dependentScopes} from '../src/central-store.js'

const added=Object.keys(registry).filter(n=>registry[n].owner_module==='v6-tools')
const accepts=(n,input)=>validate(input,registry[n].schema_in)
test('T62 covers each RC5 gap exactly once with explicit grants and no direct writes',()=>{
 const table=readFileSync(new URL('../docs/connect-tools-rc5.fa.md',import.meta.url),'utf8')
 const gaps=table.split(/\r?\n/).filter(l=>l.includes('بدون مسیر عمومی متناظر')&&l.startsWith('| '+String.fromCharCode(96))).map(l=>l.split(String.fromCharCode(96))[1])
 assert.equal(gaps.length,52)
 assert.deepEqual([...added].sort(),gaps.sort())
 assert.equal(Object.keys(registry).length,133)
 for(const name of added){
  const row=registry[name]
  const tools={[name]:row.min_risk==='R0'?'read':'review'}
  assert.equal(compatible({revision,tools}),true)
  for(const old of [previous,classic,rc5])assert.equal(compatible({revision:old,tools}),false,name)
  assert.equal(row.direct_allowed,false)
  assert.ok(['R0','R2','R3'].includes(row.min_risk))
  assert.equal(row.approval,{R0:'none',R2:'review',R3:'reauth'}[row.min_risk])
  assert.equal(accepts(name,{origin:'https://example.invalid'}),false)
  assert.equal(row.schema_in.additionalProperties,false)
 }
 assert.equal(compatible({revision:rc5,tools:{php_project_batch:'review',site_info:'read'}}),true)
})
test('T62 rejects unbounded file, command and endpoint inputs before dispatch',()=>{
 for(const path of ['test.php','test.js','../test.css','x/.env','/style.css','x\\y.txt','notes.txt\0']){
  assert.equal(accepts('write_file',{path,content:'test',sha256:'new'}),false)
  assert.equal(accepts('read_file',{path}),false)
 }
 assert.ok(accepts('write_file',{path:'assets/fxv-demo.css',content:'body{}',sha256:'new'}))
 assert.equal(accepts('maintenance',{command:'transient clean'}),true)
 assert.equal(accepts('maintenance',{command:'anything else'}),false)
 assert.equal(accepts('run_ability',{resource:'sample',id:1,params:{}}),false)
 assert.equal(accepts('extension_read',{resource:'sample',id:1,route:'/'}),false)
 assert.equal(accepts('elementor_layout',{id:1,sha256:'0'.repeat(64),order:['aa','aa']}),false)
 assert.equal(accepts('host_inventory',{site:'other.invalid'}),false)
 assert.equal(accepts('visual_check',{page_id:'home',phase:'after',baseline_id:'a'.repeat(64)}),true)
 assert.equal(accepts('visual_check',{page_id:'home',phase:'after',baseline_id:'12345678-0000-4000-8000-0123456789ab'}),false)
 assert.equal(accepts('memory_write',{input:{},sha256:'0'.repeat(64)}),false)
})
test('T62 dependent scopes disappear on partial grant or revocation',()=>{
 const modes={operation_status:'read',read_file:'read',result_page:'read',edit_file:'review',restore_file:'review'}
 assert.deepEqual(dependentScopes(modes),modes)
 const {read_file,edit_file,...rest}=modes
 assert.deepEqual(dependentScopes(rest),{operation_status:'read'})
})
