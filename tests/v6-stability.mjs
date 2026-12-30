// Compare the previous public binary and current build without using the public network.
import fs from 'node:fs'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import pkg from '../package.json' with {type:'json'}
process.env.FXV_COMPARE_LOCAL='1'
const {run}=await import('./v4-bench.mjs')
const version='6.0.0-rc.2'
const source=process.env.FXV_BETA_DIR||'dist'
const old=Buffer.from(unzipSync(fs.readFileSync(source+'/FIXVIBE-'+version+'-central.zip'))['dist/central/index.js']).toString('utf8')
const sha=s=>createHash('sha256').update(s).digest('hex')
assert.equal(sha(old),'01cdac6c1f6a5c2115fecd9153e6584571b7f636e047c8c34347de67b8733802')
const current=fs.readFileSync('dist/central/index.js','utf8')
const input=[{version,script:old},{version:pkg.version,script:current}]
const rows=[],report={method:'Local Miniflare with fresh R2 per run, synthetic WordPress. First call per operation after OAuth setup, not cold machine startup. No live network, database cost, DNS, TLS or user timing.',order:'ABBA',data:rows}
const file=process.env.FXV_METRICS_FILE||'docs/rc6-previous.json'
for(let i=0;i<5;i++){
 for(const idx of [0,1,1,0]){
   const m=await run(false,false,{...input[idx],raw:true,samples:11})
   assert.equal(m.sha256,sha(input[idx].script))
   rows.push(m)
 }
 console.log('PASS isolated comparison ABBA',i+1)
}
function describe(list,n){
 assert.equal(list.length,n)
 const sorted=list.map(x=>x.ms).sort((a,b)=>a-b)
 const pct=q=>+sorted[Math.ceil(q*n)-1].toFixed(3)
 return {n,p50:pct(.50),p95:pct(.95),p99:pct(.99),maxBytes:Math.max(...list.map(x=>x.bytes)),errors:0}
}
report.summary={}
for(const v of [version,pkg.version]){
 const group=rows.filter(m=>m.fixvibe===v)
 report.summary[v]={}
 for(const k of ['list','site_info','read_content','proposal','connection_status']){
   report.summary[v][k]={first:describe(group.map(m=>m[k][0]),10),warm:describe(group.flatMap(m=>m[k].slice(1)),100)}
 }
}
fs.writeFileSync(file,JSON.stringify(report,null,2)+'\n')
console.log('PASS 10 first and 100 warm per operation and build',file)
