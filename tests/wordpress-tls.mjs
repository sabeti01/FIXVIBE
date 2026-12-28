// Isolated WordPress origin. Only this test client trusts the temporary certificate.
import {createServer, request} from 'node:https'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'

export async function wordpressTLS(site,handle){
 const dir=mkdtempSync(join(tmpdir(),'fxv-test-'))
 let key,cert
 try{
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
   '-subj','/CN='+site,'-addext','subjectAltName=DNS:'+site,'-keyout','key.pem','-out','cert.pem'],
   {cwd:dir,stdio:'pipe',windowsHide:true})
  key=readFileSync(join(dir,'key.pem'))
  cert=readFileSync(join(dir,'cert.pem'))
 }finally{rmSync(dir,{recursive:true,force:true})}
 let calls=0
 const server=createServer({key,cert},async(req,res)=>{
  try{
   assert.equal(req.headers.host,site)
   assert.equal(req.method,'POST')
   const data=[]
   for await(const part of req)data.push(part)
   const r=await handle(new Request('https://'+site+req.url,{method:'POST',headers:req.headers,body:Buffer.concat(data)}))
   res.writeHead(r.status,{'content-type':'application/json'})
   res.end(Buffer.from(await r.arrayBuffer()))
  }catch{res.writeHead(500).end()}
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 return {
  async send(req){
   const url=new URL(req.url)
   assert.equal(url.origin,'https://'+site)
   assert.equal(req.method,'POST')
   const body=Buffer.from(await req.arrayBuffer())
   const headers={...Object.fromEntries(req.headers),host:site,'content-length':body.length}
   delete headers['transfer-encoding']
   return new Promise((resolve,reject)=>{
    const tx=request({hostname:'127.0.0.1',port:server.address().port,servername:site,ca:cert,
     rejectUnauthorized:true,path:url.pathname+url.search,method:'POST',headers,agent:false},res=>{
      if(!res.socket.authorized)return reject(new Error('Unverified HTTPS fixture'))
      calls++
      const chunks=[]
      res.on('data',c=>chunks.push(c)).on('error',reject).on('end',()=>resolve(
       new Response(Buffer.concat(chunks),{status:res.statusCode,headers:{'content-type':'application/json'}})))
     })
    tx.setTimeout(30000,()=>tx.destroy(new Error('WordPress HTTPS timeout')))
    tx.on('error',reject).end(body)
   })
  },
  close(){server.close();console.log('Verified local HTTPS requests',calls)}
 }
}
