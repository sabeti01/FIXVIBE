import {randomBytes,randomUUID} from 'node:crypto'
import {account,origin,principal} from '../src/central-store.js'
import {register,authorize,token} from '../src/central-oauth.js'
import {revision} from '../src/v4-catalog.js'

export const form=fields=>new Request(origin,{method:'POST',headers:{Origin:origin},body:new URLSearchParams(fields)})
export const post=fields=>new Request(origin,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(fields)})
export async function fixture(){
 const identity={'oai-authenticated-user-id':randomUUID()}
 const sub=await principal(new Request(origin,{headers:identity}))
 const bucket=new Map()
 const env={FXV_CODEX_LOOPBACK:'1',FXV_SECRET:randomBytes(32).toString('base64'),BUCKET:{
  async get(key){return bucket.get(key)},
  async put(key,value){bucket.set(key,{etag:randomUUID(),json:async()=>JSON.parse(value)});return true}
 }}
 const {state,save}=await account(env,sub)
 const url='https://example.org/shop/wp-json/fixvibe/v1/mcp'
 state.sites.push({url,link:randomUUID(),profile:'public_v4',expires:new Date(Date.now()+3600000).toISOString(),
  v4:{revision,installation_id:randomUUID(),rest_url:url,epoch:1,direct_until:0,tools:{site_info:'read'}}})
 await save()
 async function registration(values){return (await register(post(values),env)).json()}
 async function prompt(params){
  const html=await authorize(new Request(origin+'/oauth/authorize?'+new URLSearchParams(params)),env,sub,(_title,text)=>text)
  if(typeof html!=='string')throw Error('No consent page: '+new URL(html.headers.get('Location')).searchParams.get('error'))
  const flow=html.match(/name="flow" value="([^"]+)"/)?.[1]
  if(!flow)throw Error('No test flow')
  return {html,submit:async (choice='allow')=>new URL((await authorize(form({flow,choice,site_0:'1',tool_0_site_info:'1'}),env,sub)).headers.get('Location'))}
 }
 return {env,sub,identity,prompt,registration,site:state.sites[0],exchange:async fields=>(await token(form(fields),env)).json()}
}
