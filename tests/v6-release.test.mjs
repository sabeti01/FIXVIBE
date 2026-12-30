import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {checkVersion,chromeVersion} from '../version.mjs'
import {checklist,evaluate} from './verify-stable.mjs'
import {signConfig} from '../codex/sign.mjs'
test('Windows stable build will not produce unsigned output',()=>{
 assert.equal(signConfig('6.0.0-rc.5',{}),null)
 assert.throws(()=>signConfig('6.0.0',{}),/certificate/)
 const env={FXV_SIGN_CERT:'A'.repeat(40),FXV_SIGNTOOL:join(tmpdir(),'signtool.exe'),FXV_TIMESTAMP_URL:'https://timestamp.example.org/'}
 assert.equal(signConfig('6.0.0',env).timestamp,env.FXV_TIMESTAMP_URL)
 for(const d of [{FXV_SIGN_CERT:'no'},{FXV_TIMESTAMP_URL:'http://example.org/'},{FXV_TIMESTAMP_URL:'https://name@example.org/'},{FXV_SIGNTOOL:'relative.exe'}])
   assert.throws(()=>signConfig('6.0.0',{...env,...d}))
})
test('release versions sort RC before stable and fail closed',()=>{
 checkVersion()
 assert.equal(chromeVersion('6.0.0-rc.5'),'6.0.0.105')
 assert.equal(chromeVersion('6.0.0'),'6.0.0.65535')
 assert.equal(chromeVersion('6.0.1-rc.1'),'6.0.1.101')
 for(const v of ['6.0.0-rc.0','6.0.0-rc.01','6.0.0-rc.65435','6.0.0\n','v6.0.0','6.1.00','6.0.0-beta.1','6.65536.0'])assert.throws(()=>chromeVersion(v))
})
test('release stage separation, identity, required tests, dates, source and artifact evidence',t=>{
 const root=mkdtempSync(join(tmpdir(),'fxv-evidence-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const digest=x=>createHash('sha256').update(x).digest('hex')
 const artifacts=Array.from({length:11},(_,i)=>{
  const path='fixture-'+i;writeFileSync(join(root,path),path);return {path,sha256:digest(path)}
 })
 const commit='a'.repeat(40),version='6.0.0'
 const artifactSet=digest(JSON.stringify(artifacts.map(x=>[x.path,x.sha256]).sort()))
 const rows=checklist.map(id=>({id,required:true,build:commit,artifactSet,scope:'fixture',command:'example',expected:'result',actual:'result',testedAtUtc:new Date().toISOString(),state:'PASS',skipped:0,exit:0,evidence:[artifacts[0]]}))
 const manifest={version,commit,contract:'b'.repeat(64),builtAtUtc:new Date(Date.now()-10000).toISOString(),artifacts,artifactSet,authorized:{limited:true,public:true,complete:true},securityReviewed:true,rollbackRehearsed:true,openMajor:[],signatures:{windows:'Valid',updates:'Valid'},prepublish:rows[0],recoveryDrill:rows[1]}
 const input={manifest,rows,version,expectedCommit:commit,root,stage:'complete'}
 assert.deepEqual(evaluate(input),[])
 const reject=change=>{const c=structuredClone(input);change(c);assert.ok(evaluate(c).length)}
 for(const change of [x=>x.rows.pop(),x=>x.rows[2]=x.rows[3],x=>x.rows[4].skipped++,x=>x.rows[4].state='N/A',x=>x.rows[2].evidence=[],x=>x.rows[4].testedAtUtc='2000-01-01',x=>x.expectedCommit='0'.repeat(40),x=>x.manifest.signatures.windows='NotSigned',x=>x.manifest.artifactSet='0'.repeat(64),x=>x.rows[0].evidence=[{path:'../private',sha256:digest('x')}],x=>x.rows[0].subtests=[{required:true,state:'N/A'}],x=>x.stage='unknown',x=>x.manifest.prepublish=null])reject(change)
 rows.at(-1).state='BLOCKED'
 assert.deepEqual(evaluate({...input,stage:'public'}),[])
 rows[52].state='BLOCKED'
 assert.ok(evaluate({...input,stage:'public'}).length)
 assert.deepEqual(evaluate({...input,stage:'limited'}),[])
 writeFileSync(join(root,artifacts[3].path),'changed')
 assert.ok(evaluate({...input,stage:'limited'}).length)
})
