import fs from 'node:fs'
const [origin,kv,listing]=process.argv.slice(2)
if(!/^https:\/\/([a-z0-9-]+\.)+[a-z]{2,}$/.test(origin)||!/^[a-f0-9]{32}$/.test(kv))throw Error('Use node configure.mjs https://fixvibe.YOUR-SUBDOMAIN.workers.dev KV_NAMESPACE_ID')
if(listing && !/^https:\/\/chatgpt\.com\/[^\s]+$/.test(listing))throw Error('Use the verified ChatGPT listing URL')
const save=(name,data)=>fs.writeFileSync(name,JSON.stringify(data,null,2))
save('wrangler.json',{name:'fixvibe',main:'worker.js',compatibility_date:'2026-06-01',compatibility_flags:['global_fetch_strictly_public'],workers_dev:true,preview_urls:false,vars:{PUBLIC_ORIGIN:origin,CHATGPT_LISTING:listing||""},kv_namespaces:[{binding:'OAUTH_KV',id:kv}]})
fs.mkdirSync('submission/.codex-plugin',{recursive:true})
save('submission/.codex-plugin/plugin.json',{name:'fixvibe',version:'2.1.0',description:'Read WordPress content and request post and page edits with site administrator approval.',skills:'./skills/',mcpServers:'./.mcp.json'})
save('submission/.mcp.json',{mcpServers:{fixvibe:{type:'http',url:origin+'/mcp',extensions:{'com.openai':{auth:{type:'oauth',authorizationUrl:origin+'/authorize',tokenUrl:origin+'/token',registrationUrl:origin+'/register',client:{mode:'dcr'},scopes:['wordpress','offline_access']}}}}}})

if(listing){
 const p='release/fixvibe/pair.php'
 fs.mkdirSync('release',{recursive:true})
 fs.cpSync('fixvibe','release/fixvibe',{recursive:true})
 fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace('__GATEWAY__',origin))
}
