import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {registry,vault} from '../src/core.js'

test('private R2 reads always revalidate revocation, replacement and deletion without sharing plaintext',async()=>{
 const objects=new Map()
 let fetches=0,bytes=0
 const BUCKET={async get(k,options){
  fetches++
  const item=objects.get(k)
  if(!item)return null
  const {etag,version}=item
  if(options?.onlyIf?.etagDoesNotMatch===etag)return {etag,version}
  return {etag,version,body:true,json:async()=>{bytes++;return structuredClone(item.box)}}
 }}
 const env={BUCKET,FXV_SECRET:randomBytes(32).toString('base64')}
 async function install(owner,version,mode,etag=version){
  const sites=[{url:'https://example.test/wp-json/fixvibe/v1/mcp',mode}]
  objects.set('wordpress/'+owner,{version,etag,box:await vault(env,owner,{sites})})
 }
 await install('a','1','review')
 const a=await registry(env,'a')
 a.sites.length=0
 assert.equal((await registry(env,'a')).sites[0].mode,'review')
 assert.deepEqual([fetches,bytes],[2,1])
 assert.equal((await registry(env,'b')).sites.length,0)
 await install('a','2','read')
 assert.equal((await registry(env,'a')).sites[0].mode,'read')
 await install('a','3','read','2')
 assert.equal((await registry(env,'a')).sites[0].mode,'read')
 await assert.rejects(registry({...env,FXV_SECRET:randomBytes(32).toString('base64')},'a'))
 objects.clear()
 assert.equal((await registry(env,'a')).sites.length,0)
})
