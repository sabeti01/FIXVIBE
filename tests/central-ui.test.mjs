import assert from 'node:assert/strict'
import {test} from 'node:test'
import {runInNewContext} from 'node:vm'
import {randomBytes} from 'node:crypto'
import worker from '../dist/central/index.js'

const origin='https://fixvibe-connect.fixam01.chatgpt.site'
const state=new Map()
async function screen(login,hash=''){
  const req=new Request(origin+'/',{headers:login?{'oai-authenticated-user-id':'sample-user'}:{}})
  const res=await worker.fetch(req,{})
  assert.equal(res.status,200)
  const html=await res.text()
  const script=html.match(/<script nonce="([^"]+)">([\s\S]*?)<\/script>/)
  assert.ok(script&&res.headers.get('Content-Security-Policy').includes(script[1]))
  assert.equal(res.headers.get('Referrer-Policy'),'no-referrer')
  const el=()=>({append(){},replaceChildren(){},hidden:true,textContent:''})
  const elements=Object.fromEntries([...html.matchAll(/ id="([a-z-]+)"/g)].map(m=>[m[1],el()]))
  const calls=[]
  let cleaned=false
  runInNewContext(script[2],{
    URLSearchParams,URL,atob,location:{pathname:'/',hash},
    document:{getElementById:name=>elements[name],querySelectorAll:()=>[],createElement:el},
    history:{replaceState(_,s,url){cleaned=url==='/'}},
    sessionStorage:{setItem:(k,v)=>state.set(k,v),getItem:k=>state.get(k),removeItem:k=>state.delete(k)},
    setTimeout(){},
    fetch:async(path,opts)=>{
      const args=JSON.parse(opts.body)
      calls.push({path,action:args.action,site:args.site})
      return {ok:true,json:async()=>({connected:true,sites:[{site:args.site}]})}
    }
  })
  return {calls,elements,cleaned}
}
for(const [kind,path] of [['pretty','/team/wp-json/fixvibe/v1/pair'],['plain','/team/?rest_route=/fixvibe/v1/pair']]){
 test('WordPress to signed-in consent, '+kind+' permalinks',async()=>{
   state.clear()
   const ticket=['FX2',Buffer.from('https://wp.example.org'+path).toString('base64url'),randomBytes(16).toString('hex'),randomBytes(24).toString('hex')].join('.')
   const first=await screen(false,'#pair='+ticket)
   assert.ok(first.cleaned&&first.elements.login&&state.size===1)
   assert.equal(first.calls.length,0)
   const {elements,calls}=await screen(true)
   assert.equal(state.size,0)
   assert.equal(elements.domain.textContent,'wp.example.org/team')
   assert.equal(calls.length,0)
   elements.accept.onclick()
   assert.deepEqual(calls,[{path:'/setup',action:'pair',site:'wp.example.org/team'}])
 })
}
test('An expired sign-in handoff cannot submit a site connection',async()=>{
 state.set('fxv_pending',JSON.stringify({ticket:'expired',until:Date.now()-100}))
 const {elements,calls}=await screen(true)
 elements.accept.onclick()
 assert.equal(calls.length,0)
 assert.equal(state.size,0)
})
