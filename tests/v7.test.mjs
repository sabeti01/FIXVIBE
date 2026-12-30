import test from 'node:test'
import assert from 'node:assert/strict'
import {compatible,revision,rc6,rc5,classic,previous,registry} from '../src/v4-catalog.js'
import {routines,editorial,routineEligible} from '../src/v7-routines.js'
import {dependentScopes} from '../src/central-store.js'
import {scopedV4} from '../src/central-grant.js'

test('existing sites keep their contract and never inherit the combined operation',()=>{
 const tools={post_revise:'review',operation_status:'read',operation_rollback:'review'}
 assert.notEqual(rc6,revision)
 assert.equal(compatible({revision:rc6,tools}),true)
 for(const name of ['editorial_state','editorial_update']){
   const set={...tools,[name]:name==='editorial_update'?'review':'read'}
   for(const old of [previous,classic,rc5,rc6])assert.equal(compatible({revision:old,tools:set}),false)
   assert.equal(compatible({revision,tools:set}),true)
 }
})
test('editorial update requires every dependency, including after OAuth scope reduction',()=>{
 const tools={editorial_update:'review',...Object.fromEntries(editorial.map(n=>[n,registry[n].min_risk==='R0'?'read':'review']))}
 const pair={link:'one',profile:'public_v4',v4:{revision,tools}}
 const grant=t=>({links:['one'],permissions:{one:t}})
 assert.deepEqual(scopedV4(pair,grant(tools)).v4.tools,tools)
 for(const key of editorial){
   const subset={...tools}; delete subset[key]
   assert.equal(dependentScopes(subset).editorial_update,undefined,key)
   assert.equal(scopedV4(pair,grant(subset)).v4.tools.editorial_update,undefined,key)
 }
})
test('only named reversible editorial actions can use a saved selection',()=>{
 const status={operation_status:'read',operation_rollback:'review'}
 for(const key of Object.keys(routines)){
   assert.equal(registry[key].min_risk,'R2')
   assert.equal(routineEligible(key,{...status,[key]:'review'}),true)
   assert.equal(routineEligible(key,{operation_status:'read',[key]:'review'}),false)
   assert.equal(routineEligible(key,{...status,[key]:'direct_low_risk'}),false)
 }
 for(const key of ['php_project_batch','php_draft_patch','plugin_activate','settings_patch','change_role','write_file','host_deploy','link_edit','__proto__']){
   assert.equal(routineEligible(key,{...status,[key]:'review'}),false)
 }
 assert.deepEqual(routines.media_edit,['alt'])
 assert.ok(!routines.elementor_edit.includes('link'))
 assert.ok(!routines.seo_edit.some(field=>['canonical','robots'].includes(field)))
})
