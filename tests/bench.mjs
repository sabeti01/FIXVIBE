import {Miniflare} from 'miniflare'
import fs from 'node:fs'
import {randomBytes,createHash} from 'node:crypto'
import {encode} from 'gpt-tokenizer/encoding/o200k_base'
import assert from 'node:assert/strict'
import {unzipSync} from 'fflate'
import pkg from '../package.json' with {type:'json'}
const baseline=process.argv.includes('--baseline')
const interleave=process.argv.includes('--interleave')
assert.ok(!interleave||(!baseline&&!process.env.FXV_COMPARE_WORKER))
const script=fs.readFileSync(baseline?(process.env.FXV_BASELINE||'tests/reference-worker.txt'):(process.env.FXV_COMPARE_WORKER||'dist/server/index.js'),'utf8')
const rounds=interleave?104:Number(process.env.ROUNDS||21), origin='https://cloud.test', site='one.test'
const token=v=>encode(JSON.stringify(v)).length
const css=Array.from({length:280},(_,i)=>'.label-'+i+' { display: flex; padding: 2rem; }').join('\n')+'\n.rating { color: red }'
const elements=Array.from({length:90},(_,i)=>({id:'el'+i,elType:'widget',settings:{title:'Heading number '+i}}))
const media=elements.slice(0,8).map((_,id)=>({id,title:'asset '+id,url:'https://one.test/assets/'+id+'.png',alt:'Poster',width:680,height:400}))
const info={url:'https://one.test',mode:'review',access:'management',theme:'sample',wordpress:'7.1',fixvibe:baseline?'3.0.0-beta.1':'8.0.0-rc.1',additional_css:css}
const digest=s=>createHash('sha256').update(s).digest('hex')
const sha256=digest(css),docHash=digest(JSON.stringify(elements))
const state={...info,site,read:true,management:true,review:true,scope_epoch:'a'.repeat(64)};delete state.additional_css
const row={query:'asset',limit:8}
const path='article.css',change={path,sha256,before:'.rating { color: red }',after:'.rating { color: blue }'}
const modified=css.replace(change.before,change.after)
const status=['check_approval_status',{ticket:'a'.repeat(24)}]
const restore={path,backup:sha256,sha256:digest(modified)}
const documentEdit=['elementor_edit',{id:1,element:'el7',sha256:docHash,input:{title:'New'}}]
const suite=[
 ['status',[['connection_status']]],
 ['source',[['search_files',{query:'.rating'}],['read_file',{path}]],[['locate_source',{query:'.rating'}]]],
 ['css_request',[['read_file',{path}],['edit_file',change]],[['read_slice',{path,input:{query:'.rating'}}],['edit_file',change]]],
 ['elementor',[['elementor_read',{id:1}],documentEdit],[['document_slice',{id:1,input:{kind:'elementor',query:'el7'}}],documentEdit]],
 ['draft',[['change_content',{route:'/wp/v2/posts',params:{title:'Sample'}}]]],
 ['media',[['search_images',row]],[['media_summary',row]]],
 ['diagnostics',[['site_info']],[['connector_status']]],
 ['fleet',[['fleet_status',{sites:[site,'two.test']}]]],
 ['selective_merge',null,[['selective_patch',change]]],
 ['undo_only',null,[['undo_patch',{change_id:'c'.repeat(24)}]]],
 ['restore_file',[['restore_file',restore]]],
 ['read_page',[['read_content',{route:'/wp/v2/pages/1'}]]]
]
const key='fxv_'+randomBytes(8).toString('hex')+'_'+randomBytes(32).toString('hex')
let outbound=0,live,rows,submitted,post,bodyBytes=0,wpBytes=0
const writeCases=['css_request','elementor','draft','selective_merge','undo_only','restore_file']
const verification=label=>label==='elementor'?(baseline?['elementor_read',{id:1}]:['document_slice',{id:1,input:{kind:'elementor',query:'el7'}}]):
 label==='draft'?['read_content',{route:'/wp/v2/posts/1'}]:baseline?['read_file',{path}]:['read_slice',{path,input:{query:'.rating'}}]
const fixture=script=>new Miniflare({modules:true,script,compatibilityDate:'2026-06-01',bindings:{FXV_SECRET:randomBytes(32).toString('base64'),FXV_PROFILE:'workflow'},r2Buckets:['BUCKET'],outboundService:async r=>{
 outbound++
 const request=await r.text();wpBytes+=Buffer.byteLength(request)
 const {params:p}=JSON.parse(request)
 const a=p.arguments
 if(p.name==='check_approval_status'){
  assert.ok(submitted)
  const {name,arguments:x}=submitted
  if(name==='edit_file'||name==='selective_patch')live=live.replace(x.before,x.after)
  if(name==='undo_patch'||name==='restore_file')live=css
  if(name==='elementor_edit')rows[7].settings.title=x.input.title
  if(name==='rest_api')post={id:1,...x.params}
  submitted=null
 }
 const file={path,sha256:digest(live),content:live},doc={id:1,sha256:digest(JSON.stringify(rows)),elements:rows}
 const reads={site_info:{...info,url:new URL(r.url).origin},connector_status:state,search_files:[[path,281,change.before]],read_file:file,read_slice:{...file,content:live.split('\n').at(-1)},elementor_read:doc,document_slice:{...doc,elements:[rows[7]],count:1,next:null},search_images:media,media_summary:media.map(({id,title,height,width})=>({id,title,height,width})),rest_api:a.method==='GET'?{status:200,data:post}:null,check_approval_status:{status:'applied',data:post||{changed:true}}}
 if(!reads[p.name])submitted=p
 let obj=reads[p.name]||{pending_approval:'a'.repeat(24)}
 if(p.name==='search_files'&&p.observe?.kind==='first_slice')
    obj={...reads.read_slice,fxv_observation:'first_slice',matches:reads.search_files.length,more:[]}
 if(p.name==='check_approval_status'&&obj.status==='applied'&&p.observe?.kind==='approved'){
   const observed=p.observe.path?reads.read_slice:p.observe.id?reads.document_slice:{status:200,data:post}
   obj={fxv_observation:'approved',status:'applied',observed}
 }
 const response=JSON.stringify({result:{content:[{type:'text',text:JSON.stringify(obj)}]}})
 wpBytes+=Buffer.byteLength(response)
 return new Response(response,{headers:{'Content-Type':'application/json'}})
}})
const workers=[fixture(script)]
let previous,mf=workers[0]
const request=async(path,payload)=>{
 const body=JSON.stringify(payload)
 const reply=await (await mf.dispatchFetch(origin+path,{method:'POST',headers:{origin,'oai-authenticated-user-id':'tester','X-Fixvibe':'setup','Content-Type':'application/json'},body})).text()
 bodyBytes+=Buffer.byteLength(body)+Buffer.byteLength(reply)
 return JSON.parse(reply)
}
try{
 live=css;rows=elements
 if(interleave){
   const archive=fs.readFileSync((process.env.FXV_BETA_DIR||'dist')+'/FIXVIBE-5.0.0-beta.1-gateway.zip')
   previous=Buffer.from(unzipSync(archive)['dist/server/index.js']).toString('utf8')
   assert.equal(digest(previous),'efaa423208b685c3c386ea105f2b4e455037dfa64397f90245cd72be509ee767')
   workers.push(fixture(previous))
 }
 const catalogs=[]
 for(const worker of workers){
 mf=worker
 for(const host of [site,'two.test'])assert.ok((await request('/setup',{action:'connect',url:'https://'+host+'/wp-json/fixvibe/v1/mcp',key})).connected)
 catalogs.push((await request('/mcp',{method:'tools/list',id:1})).result.tools)
 }
 const schema=token(catalogs[0])
 const tasks=[]
 const pairs={}
 const counts=new Map()
 const tokens=v=>{const k=JSON.stringify(v);if(!counts.has(k))counts.set(k,token(v));return counts.get(k)}
 for(const [label,old,modern=old] of suite){
 const steps=structuredClone(baseline?old:modern)
 if(!steps){tasks.push({label,unsupported:true});continue}
 if(writeCases.includes(label)){
   if(baseline)steps.push(status,verification(label))
   else steps.push(['approval_readback',{ticket:'a'.repeat(24),...(label==='draft'?{route:'/wp/v2/posts/1'}:label==='elementor'?{id:1,query:'el7'}:{path,query:'.rating'})}])
 }
 const times=[],cost=[],httpBytes=[],trips=[],providerBytes=[],inputs=[],outputs=[]
 const observations=workers.map(()=>({latency:[],calls:[]}))
 for(let i=0;i<rounds;i++){
 // Alternate which version goes first. Execute serially and reset the synthetic
 // WordPress state for each member of each pair. The R2 stores stay independent.
 for(const index of interleave?(i%2?[1,0]:[0,1]):[0]){
 mf=workers[index]
 const catalog=catalogs[index]
 const frames=[];outbound=bodyBytes=wpBytes=0
 live=['undo_only','restore_file'].includes(label)?modified:css
 rows=structuredClone(elements);post=label==='read_page'?{id:1,title:'sample'}:null;submitted=null
 const start=performance.now()
 for(const [name,args={}] of steps){
 assert.ok(catalog.some(t=>t.name===name),'Not advertised: '+name)
 const a=['connection_status','fleet_status'].includes(name)?args:{site,...args}
 if(!baseline&&['edit_file','elementor_edit','change_content','restore_file','selective_patch','undo_patch'].includes(name))a.request_id='bench-'+label+'-'+String(i).padStart(3,'0')
 const params={name,arguments:a}
 const rpc=await request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params})
 assert.ok(rpc.result&&!rpc.result.isError,label+' '+name+' '+rpc.result?.content?.[0].text.slice(0,180))
 frames.push(params,rpc.result)
 }
 const value=JSON.parse(frames.at(-1).content[0].text)
 const result=value.observed??value
 if(label==='source')assert.equal(result.sha256,sha256)
 if(!baseline&&writeCases.includes(label))assert.equal(value.status,'applied')
 if(['css_request','selective_merge','undo_only','restore_file'].includes(label))assert.equal(result.sha256,digest(['undo_only','restore_file'].includes(label)?css:modified))
 if(label==='draft')assert.equal(result.data.status,'draft')
 if(label==='elementor')assert.equal(result.elements.find(e=>e.id==='el7').settings.title,'New')
 assert.equal(submitted,null)
 const elapsed=performance.now()-start
 if(interleave){
   if(i>=2){observations[index].latency.push(elapsed);observations[index].calls.push(outbound)}
   continue
 }
 times.push(elapsed)
 trips.push(outbound)
 const sums=[0,0];frames.forEach((v,i)=>{sums[i%2]+=tokens(v)})
 outputs.push(sums[0]);inputs.push(sums[1])
 cost.push(sums[0]+sums[1]);httpBytes.push(bodyBytes);providerBytes.push(wpBytes)
 }
 }
 if(interleave){
   const summarize=({latency,calls})=>{
     assert.equal(latency.length,102)
     const sorted=[...latency].sort((a,b)=>a-b)
     return {samples:latency.length,p50_ms:+((sorted[50]+sorted[51])/2).toFixed(3),p95_ms:+sorted[96].toFixed(3),wp_calls:[...new Set(calls)]}
   }
   pairs[label]={beta:summarize(observations[1]),candidate:summarize(observations[0]),faster_pairs:observations[0].latency.filter((x,i)=>x<observations[1].latency[i]).length}
   continue
 }
 const sorted=times.slice(1).sort((a,b)=>a-b)
 const pct=q=>Number(sorted[Math.ceil(sorted.length*q)-1].toFixed(2))
 const median=x=>x.sort((a,b)=>a-b)[Math.floor(x.length/2)]
 tasks.push({label,success:times.length,samples_ms:times.map(x=>+x.toFixed(3)),calls:steps.length,wp_calls:median(trips),cold_ms:+times[0].toFixed(2),median_ms:pct(.5),p95_ms:pct(.95),warm_tokens:median(cost),tool_params_tokens:median(outputs),tool_result_tokens:median(inputs),first_use_tokens:schema+median(cost),rpc_payload_bytes:median(httpBytes),wp_payload_bytes:median(providerBytes)})
 }
 if(interleave){
   const paired={method:'Alternating AB and BA pairs per task, 2 warm-ups then 102 pairs, simulated WordPress and isolated Miniflare instances',beta_sha256:digest(previous),candidate_sha256:digest(script),version:pkg.version,pairs}
   fs.writeFileSync('docs/rc'+pkg.version.split('.')[0]+'-private-pairs.json',JSON.stringify(paired,null,2)+'\n')
   console.log('PASS',Object.keys(pairs).length,'interleaved private scenarios')
 }else{
 const report={version:baseline?'3.0':pkg.version,fixture:'Miniflare + R2. Simulated WP with synthetic approval and readback. No model, human wait, WAN or browser. First use includes schema once. Cold = first iteration per task in shared instance.',codec:'o200k_base',rounds,schema,tool_count:catalogs[0].length,worker_sha256:createHash('sha256').update(script).digest('hex'),tasks}
 fs.writeFileSync(process.env.FXV_COMPARE_OUTPUT||'reports/'+(baseline?'baseline':'candidate')+'.json',JSON.stringify(report,null,2))
 console.log(report.version,schema,tasks.map(t=>[t.label,t.median_ms,t.warm_tokens]))
 }
}finally{await Promise.all(workers.map(worker=>worker.dispose()))}
