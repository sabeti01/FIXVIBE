// Public discovery only. No account, OAuth ticket, login, or site data.
import assert from 'node:assert/strict'
import {endpoint} from '../codex/setup.mjs'
const origin=new URL(endpoint).origin
async function get(path){
 return fetch(new URL(path,origin),{redirect:'error',signal:AbortSignal.timeout(20000)})
}
const health=await (await get('/health')).json()
assert.equal(health.ready,true)
assert.equal(health.mcp,endpoint)
assert.equal(health.codex_loopback,true)
assert.equal(health.review_rollout,true)
const auth=await (await get('/.well-known/oauth-authorization-server')).json()
assert.equal(auth.issuer,origin)
const resource=await (await get('/.well-known/oauth-protected-resource/api/mcp')).json()
assert.equal(resource.resource,endpoint)
assert.deepEqual(resource.authorization_servers,[origin])
console.log('PASS public discovery and review rollout',health.version)
