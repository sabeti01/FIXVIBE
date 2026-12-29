import {setup,endpoint} from '../codex/setup.mjs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
async function check(){
let called=false
await setup([],{run(args){
 if(args[0]==='get')return {status:1,stderr:"Error: No MCP server named 'fixvibe' found."}
 if(args[1]==='--help')return spawnSync('codex',['mcp',...args],{encoding:'utf8'})
 assert.deepEqual(args,['add','fixvibe','--url',endpoint,'--oauth-client-registration','dcr'])
 called=true
 return {status:0}
}})
assert.ok(called)
console.log('PASS live readiness and installed CLI compatibility. Add intercepted before writing.')
}
check().catch(error=>{console.error(error.message);process.exitCode=1})
