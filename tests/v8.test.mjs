import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compatible,revision,rc7,rc6,rc5,classic,previous,registry} from '../src/v4-catalog.js'
import {validate} from '../src/v4-public.js'
import {scopedV4} from '../src/central-grant.js'
import {routineEligible} from '../src/v7-routines.js'

const names=['host_wp_core','host_wp_themes','host_wp_plugins','host_wp_counts','host_wp_cache_flush']
test('v8 only accepts fixed WP-CLI operations on newly authorized installations',()=>{
 assert.deepEqual(Object.keys(registry).filter(n=>n.startsWith('host_wp_')).sort(),names.toSorted())
 for(const name of names){
   const spec=registry[name]
   const mode=name.endsWith('_flush')?'review':'read'
   assert.equal(spec.min_risk,mode==='review'?'R3':'R0')
   assert.equal(spec.direct_allowed,false)
   assert.equal(spec.approval,mode==='review'?'reauth':'none')
   assert.deepEqual(spec.prerequisites,['bound_host'])
   assert.equal(validate({},spec.schema_in),true)
   for(const key of ['path','command','args','url','user','extra','origin','token','file','raw']){
     assert.equal(validate({[key]:'x'},spec.schema_in),false)
   }
   const tools={[name]:mode,operation_status:'read',operation_rollback:'review'}
   assert.equal(routineEligible(name,tools),false)
   for(const old of [rc7,rc6,rc5,classic,previous])assert.equal(compatible({revision:old,tools}),false)
   assert.equal(compatible({revision,tools}),true)
   const site={profile:'public_v4',link:'fixture',v4:{revision,tools}}
   const narrowed=scopedV4(site,{links:['fixture'],permissions:{fixture:{operation_status:'read'}}})
   assert.equal(narrowed.v4.tools[name],undefined)
 }
})
test('v7 can still edit, RC6 still has only its original PHP actions',()=>{
 assert.equal(compatible({revision:rc7,tools:{editorial_state:'read'}}),true)
 assert.equal(compatible({revision:rc6,tools:{editorial_state:'read'}}),false)
 assert.equal(compatible({revision:rc6,tools:{php_project_request:'review',php_project_batch:'review'}}),true)
})
