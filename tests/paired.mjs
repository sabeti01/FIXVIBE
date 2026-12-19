import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const order=['baseline','candidate','candidate','baseline']
const runs={baseline:[],candidate:[]}
const invoke=args=>execFileSync(process.execPath,args,{stdio:['ignore','ignore','inherit']})
for(const which of order){
 console.log('Benchmark',which)
 invoke(['tests/bench.mjs',...(which==='baseline'?['--baseline']:[])])
 runs[which].push(JSON.parse(fs.readFileSync('reports/'+which+'.json')))
}
const round=x=>+x.toFixed(2)
for(const [name,[report,b]] of Object.entries(runs)){
 assert.equal(report.worker_sha256,b.worker_sha256)
 assert.equal(report.schema,b.schema)
 report.order=order
 report.rounds*=2
 for(const x of report.tasks){
   if(x.unsupported)continue
   const y=b.tasks.find(v=>v.label===x.label)
   assert.equal(x.warm_tokens,y.warm_tokens)
   x.success+=y.success
   const cold=[x.samples_ms[0],y.samples_ms[0]]
   x.cold_samples_ms=cold
   x.cold_ms=round((cold[0]+cold[1])/2)
   x.samples_ms=[...x.samples_ms.slice(1),...y.samples_ms.slice(1)]
   const sorted=x.samples_ms.slice().sort((a,b)=>a-b)
   x.median_ms=round((sorted[sorted.length/2-1]+sorted[sorted.length/2])/2)
   x.p95_ms=round(sorted[Math.ceil(sorted.length*.95)-1])
 }
 fs.writeFileSync('reports/'+name+'.json',JSON.stringify(report,null,2))
}
execFileSync(process.execPath,['tests/compare.mjs'],{stdio:'inherit'})
