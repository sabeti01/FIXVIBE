import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {writesEnabled} from '../src/v4-rollout.js'

const a=randomUUID(),b=randomUUID(),outside=randomUUID()
test('Public v4 rollout defaults to read-only when the switch or allowlist is missing',()=>{
 for(const env of [{},{FXV_PUBLIC_V4_WRITES:'1'}, {FXV_V4_PILOT:a}, {FXV_PUBLIC_V4_WRITES:1,FXV_V4_PILOT:a}, {FXV_PUBLIC_V4_WRITES:'0',FXV_V4_PILOT:a}])assert.equal(writesEnabled(env,a),false)
})
test('Only an entirely valid explicit UUID list enables the selected installation',()=>{
 for(const scope of [null,1,[a],'',' ', '*','all',a+',',a+',bad',','+a,a+', ,'+b])assert.equal(writesEnabled({FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:scope},a),false)
 const env={FXV_PUBLIC_V4_WRITES:'1',FXV_V4_PILOT:` ${a}, ${b} `}
 assert.equal(writesEnabled(env,a),true);assert.equal(writesEnabled(env,b),true)
 for(const id of [outside,a.slice(1),a.toUpperCase(),undefined,'*'])assert.equal(writesEnabled(env,id),false)
 delete env.FXV_V4_PILOT
 assert.equal(writesEnabled(env,a),false)
})
