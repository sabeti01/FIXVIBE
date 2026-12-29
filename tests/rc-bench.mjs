// Compare identical modern workloads on local, isolated Workers. No public traffic.
import fs from 'node:fs'
import {unzipSync} from 'fflate'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import pkg from '../package.json' with {type:'json'}
process.env.FXV_COMPARE_LOCAL='1'
const {run}=await import('./v4-bench.mjs')
const previous='5.0.0-beta.1'
const base=process.env.FXV_BETA_DIR||'dist'
const sha=x=>createHash('sha256').update(x).digest('hex')
const prior=(name,target,hash)=>{
 const data=Buffer.from(unzipSync(fs.readFileSync(base+'/FIXVIBE-'+previous+'-'+name+'.zip'))['dist/'+target+'/index.js'])
 assert.equal(sha(data),hash)
 return data.toString('utf8')
}
const output={method:'Local Miniflare and R2, simulated WordPress. ABBA. No external traffic or human time. Same synthetic site per pair.'}
const dir=fs.mkdtempSync('.scratch/compare-')
const versions=[previous,pkg.version]
const order=[0,1,1,0]
const report=rows=>Object.fromEntries(Object.entries(rows).map(([key,values])=>{
 const sorted=values.slice().sort((a,b)=>a-b)
 const n=sorted.length
 assert.ok(n>=102)
 return [key,{samples:n,p50_ms:+((sorted[n/2-1]+sorted[n/2])/2).toFixed(3),p95_ms:+sorted[Math.ceil(n*.95)-1].toFixed(3)}]
}))
for(const kind of ['private','public']){
 const scripts=kind==='private'?[prior('gateway','server','efaa423208b685c3c386ea105f2b4e455037dfa64397f90245cd72be509ee767'),fs.readFileSync('dist/server/index.js','utf8')]:
 [prior('central','central','b781035743d0dba8786cb54c472ae3392d7d3cb6a22a783f21c4d1b91f35a0bc'),fs.readFileSync('dist/central/index.js','utf8')]
 const rows=[{},{}]
 for(let block=0;block<(kind==='private'?1:6);block++){
  for(const i of order){
   const script=scripts[i]
   if(kind==='private'){
    const file=dir+'/worker.js',result=dir+'/measure.json'
    fs.writeFileSync(file,script)
    execFileSync(process.execPath,['tests/bench.mjs'],{env:{...process.env,ROUNDS:'52',FXV_COMPARE_OUTPUT:result,FXV_COMPARE_WORKER:file},stdio:['ignore','ignore','inherit']})
    const data=JSON.parse(fs.readFileSync(result))
    assert.equal(data.worker_sha256,sha(script))
    for(const task of data.tasks){
     assert.equal(task.success,52)
     ;(rows[i][task.label]??=[]).push(...task.samples_ms.slice(1))
    }
   }else{
    const metrics=await run(false,false,{script,version:versions[i]})
    for(const [key,values] of Object.entries(metrics))if(Array.isArray(values))(rows[i][key]??=[]).push(...values)
   }
  }
  console.log('PASS',kind,'ABBA',block+1)
 }
 output[kind]=versions.map((version,i)=>({version,sha256:sha(scripts[i]),metrics:report(rows[i])}))
 fs.writeFileSync('docs/rc'+pkg.version.split('.')[0]+'-benchmark.json',JSON.stringify(output,null,2)+'\n')
}
