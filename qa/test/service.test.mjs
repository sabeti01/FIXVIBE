import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import {PNG} from 'pngjs'
import {server} from '../server.mjs'
import {validPage,policy,comparePng,verdict,sha} from '../audit.mjs'

const url='https://staging.example.org/article'
const metrics={align:'center',centerError:0,width:400,lines:1,visible:true,scrollOk:true,direction:'rtl',fontsReady:true,focusPreview:true,voteOk:true,starCount:5,stars:[4,7],titleDigest:'same',mask:[0,1]}
function image(y=-1){
  const p=new PNG({width:8,height:8})
  if(y!==-1)p.data[8*y*4]=128
  return PNG.sync.write(p)
}

test('egress policy forbids arbitrary page URLs, other sites and real votes',()=>{
  assert.equal(validPage(url),url)
  for(const u of ['http://example.org','https://127.0.0.1','https://localhost','https://x.internal','https://x.example.org/wp-admin/','https://x.example.org?token=q','https://a:q@x.example.org'])assert.throws(()=>validPage(u))
  assert.equal(policy(url,'GET','document',url),'allow')
  assert.equal(policy(url+'.js','GET','script',url),'allow')
  assert.equal(policy(url+'/other','GET','document',url),'block')
  assert.equal(policy(url,'POST','fetch',url),'block')
  assert.equal(policy('https://staging.example.org/api/article-rating','POST','fetch',url),'mock')
  assert.equal(policy('https://other.example.org/a.js','GET','script',url),'block')
  assert.equal(policy('https://staging.example.org/wp-json/posts','GET','fetch',url),'block')
})
test('unrelated component changes are not treated as a successful alignment',()=>{
  assert.equal(comparePng(image(),image(0),0,1).outside,0)
  assert.equal(comparePng(image(),image(6),0,1).outside,1)
  assert.deepEqual(verdict(metrics,'after',metrics,{outside:0}),[])
  assert.deepEqual(verdict({...metrics,centerError:9,stars:[4,20]},'after',metrics,{outside:19}),['heading_alignment','stars_moved','component_changed'])
  assert.deepEqual(verdict(metrics,'rollback',metrics,{changed:10}),['rollback_mismatch'])
})
test('only site IDs may include non-empty, canonical WordPress installation paths',async()=>{
  const invalid=(site_id,page_id='article')=>server({
    root:path.resolve('.scratch'),registry:[{site_id,token_digest:sha('fixture'),pages:{[page_id]:url}}]
  })
  for(const id of ['example.org/','example.org/.','example.org/../cms','example.org//cms','example.org/cms?q=1','https://example.org/cms','example.org/%2Fcms',null])
    await assert.rejects(invalid(id),/Site registration invalid/)
  await assert.rejects(invalid('example.org/cms','a/b'),/Invalid page id/)
})
test('authenticated private evidence, no URL input, idempotent and explicitly scoped phases',async t=>{
  const dir=path.resolve('.scratch')
  await fs.mkdir(dir,{recursive:true})
  const root=await fs.mkdtemp(path.join(dir,'run-'))
  let now=Date.now(),calls=0
  const tokens=[randomBytes(32).toString('hex'),randomBytes(32).toString('hex')]
  const sites=['example.org/news/Blog_1','example.org']
  const registry=tokens.map((token,i)=>({site_id:sites[i],pages:{article:url},token_digest:sha(token)}))
  const app=await server({registry,root,now:()=>now,check:async href=>{
    calls++;assert.equal(href,url)
    return [390,1440].map(()=>({metrics,png:image(),frame:image()}))
  }})
  app.listen(0,'127.0.0.1')
  await once(app,'listening')
  t.after(async()=>{app.close();await fs.rm(root,{recursive:true,force:true})})
  const request=(data,i=0)=>fetch('http://127.0.0.1:'+app.address().port+(typeof data==='string'?data:'/v1/check'),{
    method:typeof data==='string'?'GET':'POST',
    headers:{Authorization:'Bearer '+tokens[i],'Content-Type':'application/json'},
    body:typeof data==='string'?undefined:JSON.stringify(data)
  })
  const body={site_id:sites[0],page_id:'article',phase:'before',request_id:'first-test-run'}
  assert.equal((await request(body,7)).status,401)
  assert.equal((await request(body,1)).status,422)
  assert.equal((await request({...body,site_id:sites[1]})).status,422)
  assert.equal((await request({...body,site_id:sites[0].toLowerCase()})).status,422)
  assert.equal((await request({...body,url})).status,422)
  const before=await (await request(body)).json()
  assert.equal(before.state,'passed')
  assert.equal(before.site_id,sites[0])
  assert.equal((await (await request(body)).json()).run_id,before.run_id)
  assert.equal(calls,1)
  assert.equal((await request(before.evidence,1)).status,404)
  assert.equal((await request(before.evidence)).status,200)
  const png=await request(before.evidence.replace('report.json','390-frame.png'))
  assert.equal(png.headers.get('content-type'),'image/png')
  const after={...body,phase:'after',baseline_id:before.run_id}
  assert.equal((await request(after)).status,409)
  after.request_id='second-test-run'
  assert.equal((await (await request(after)).json()).state,'passed')
  assert.equal((await request({...after,site_id:sites[1]},1)).status,409)
  now+=25*3600000
  assert.equal((await request(before.evidence)).status,404)
  assert.equal((await request({...after,request_id:'third-test-run'})).status,409)
  assert.equal(calls,2)
})
