import test from 'node:test'
import assert from 'node:assert/strict'
import {workerFixture} from './worker-fixture.mjs'

test('fixture rejects unsafe local ports before dispatch and closes unused listeners',async()=>{
 const ports=[10080,6667,4123], closed=[]
 class Worker {
  port=ports.shift()??6000
  ready=Promise.resolve({port:String(this.port)})
  dispose(){closed.push(this.port)}
 }
 const w=await workerFixture({},Worker)
 assert.equal(w.port,4123)
 assert.deepEqual(closed,[10080,6667])
 await w.dispose()
 await assert.rejects(workerFixture({},Worker),/No usable loopback port/)
 assert.equal(closed.length,8)
})
