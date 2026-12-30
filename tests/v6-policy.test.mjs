import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compatible,revision,previous,classic,registry} from '../src/v4-catalog.js'
import {dependentScopes} from '../src/central-store.js'
test('contracts keep project permissions explicit, paired and separate from legacy drafts',()=>{
 const basic={operation_status:'read',php_draft_slice:'read',php_draft_request:'review',php_draft_patch:'review'}
 const tools={...basic,php_project_request:'review',php_project_batch:'review'}
 assert.equal(compatible({revision:classic,tools:basic}),true)
 for(const old of [previous,classic])assert.equal(compatible({revision:old,tools}),false)
 assert.equal(compatible({revision,tools}),true)
 assert.equal(compatible({revision,tools:{bogus:'read'}}),false)
 assert.deepEqual(dependentScopes({...basic,php_project_request:'review'}),basic)
 assert.deepEqual(dependentScopes(tools),tools)
})

test('v5 grants are a frozen subset and never authorize a PHP draft tool',()=>{
 const tools={site_info:'read',draft_create:'review'}
 assert.notEqual(revision,previous)
 assert.equal(compatible({revision:previous,tools}),true)
 assert.equal(compatible({revision:'unknown',tools}),false)
 const php=Object.keys(registry).filter(k=>k.startsWith('php_draft_'))
 assert.deepEqual(php.sort(),['php_draft_patch','php_draft_request','php_draft_slice'])
 for(const key of php){
   const extend={...tools,[key]:key.endsWith('_slice')?'read':'review'}
   assert.equal(compatible({revision:previous,tools:extend}),false)
   assert.equal(compatible({revision,tools:extend}),true)
 }
})
