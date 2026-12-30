// Uses the user's installed Codex CLI. No shell, external helper, URL override
// or token argument is accepted by this installer.
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {homedir} from 'node:os'
import {delimiter,isAbsolute,join} from 'node:path'
import {statSync} from 'node:fs'

export function cliPath(){
 const win=process.platform==='win32'
 const paths=(process.env.PATH||'').split(delimiter)
 if(win)paths.push(join(homedir(),'AppData','Local','OpenAI','Codex','bin'))
 else paths.push('/opt/homebrew/bin','/usr/local/bin',join(homedir(),'.local','bin'))
 for(const dir of paths){
  if(!isAbsolute(dir))continue
  const file=join(dir,win?'codex.exe':'codex')
  if(statSync(file,{throwIfNoEntry:false})?.isFile())return file
 }
 throw Error('Install a compatible Codex CLI first. No registration attempted.')
}

export const endpoint='https://fixvibe-connect.fixam01.chatgpt.site/api/mcp'
const name='fixvibe'
const dcr=['--oauth-client-registration','dcr']
function invoke(args,interactive=false){
 const result=spawnSync(cliPath(),['mcp',...args],{cwd:homedir(),shell:false,encoding:'utf8',
   ...(interactive?{stdio:'inherit',timeout:300000}:{timeout:10000,windowsHide:true})})
 if(interactive&&result.error?.code==='ETIMEDOUT')throw Error('Login timed out. Check status with --check before starting a new sign-in.')
 if(result.error)throw Error('Codex CLI unavailable. Install a supported Codex CLI or use the manual instructions.')
 return result
}
export function checkedProfile(profile){
 if(typeof profile!=='string'||!/^fixvibe(?:_[a-z0-9][a-z0-9_]{0,47})?$/.test(profile))throw Error('Use fixvibe or a named fixvibe_ profile.')
 return profile
}
function existing(run,profile=name){
 checkedProfile(profile)
 const read=run(['get',profile,'--json'])
 if(read.status!==0){
  if(read.status===1&&read.stderr?.trim()==="Error: No MCP server named '"+profile+"' found.")return false
  throw Error('Cannot read the named Codex server. No registration attempted.')
 }
 let config
 try{config=JSON.parse(read.stdout)}catch{throw Error('Could not verify the Codex configuration.')}
 const t=config?.transport
 if(config?.name!==profile||config.enabled!==true||t?.type!=='streamable_http'||t.url!==endpoint||
    t.bearer_token_env_var||t.http_headers_helper||Object.keys(t.http_headers||{}).length||Object.keys(t.env_http_headers||{}).length){
  throw Error('The selected FIXVIBE profile has other settings. Review that server in Codex before continuing.')
 }
 return true
}
// A configured server can outlive its OAuth session. Never print the inventory,
// infer an expired grant from a transport error or silently start a new login.
export function loginMissing(run=invoke,profile=name){
 checkedProfile(profile)
 try{
  const result=run(['list','--json'])
  if(result.status!==0)return false
  const rows=JSON.parse(result.stdout)
  if(!Array.isArray(rows))return false
  const matches=rows.filter(row=>row?.name===profile)
  return matches.length===1&&matches[0].enabled===true&&matches[0].auth_status==='not_logged_in'
 }catch{return false}
}
export function projectReference(site){
 if(typeof site!=='string')throw Error('Expected a single site identifier.')
 let url
 try{url=new URL('https://'+site)}catch{}
 if(!url||site.length>350||url.username||url.password||url.port||!url.hostname.includes('.')||
    !/^[a-z0-9][a-z0-9.-]+(?:\/[a-zA-Z0-9._~-]+)*$/.test(site)||site!==url.hostname+url.pathname.replace(/\/$/,'')){
   throw Error('Use an exact canonical site identifier from connection_status, e.g. example.org/shop.')
 }
 return JSON.stringify({site},null,2)+'\n'
}
// A named profile is read-only here. Never redirect an install, repair or
// removal to a server selected by a project file or a web link.
export function assertProfile(profile,run=invoke){
 if(!existing(run,profile))throw Error('The selected FIXVIBE server is not configured.')
 if(loginMissing(run,profile))throw Error('The selected FIXVIBE server is signed out. Check this profile in Codex.')
}
export async function setup(args,{run=invoke,request=fetch,write=writeFileSync,finishLogin=false}={}){
 if(args.length===2&&args[0]==='--project-site'){
  write('.fixvibe.project.json',projectReference(args[1]),{flag:'wx',mode:0o600})
  return 'Project hint saved. Verify it against the authorized site list before use. It grants no permissions.'
 }
 if(args.length>1||args.length===1&&!['--check','--reauthorize','--remove-confirmed'].includes(args[0])){
  throw Error('Usage: node setup.mjs [--check | --reauthorize | --project-site example.org/shop]')
 }
 const found=existing(run)
 if(args[0]==='--remove-confirmed'){
  if(!found)return 'No FIXVIBE server configured.'
  if(run(['logout',name]).status!==0)throw Error('Could not confirm logout. Check the Codex login before removal.')
  if(!existing(run)||run(['remove',name]).status!==0||existing(run))throw Error('Could not confirm removal. Inspect Codex settings.')
  return 'Removed this local Codex registration. Revoke the grant separately in FIXVIBE Connect.'
 }
 if(args[0]==='--check')return found?'Server configured. Use connection_status with verify=true to check live access.':'Server not configured.'
 if(found&&!args.length)return 'Server configured. Verify it in Codex. Use --reauthorize only if access expired or scope changed.'
 if(!found&&args.length)throw Error('Start without --reauthorize to register the server first.')
 const action=found?'login':'add'
 const help=run([action,'--help'])
 if(help.status!==0||!help.stdout.includes('--oauth-client-registration'))throw Error('Update the Codex CLI to a release with dynamic OAuth client registration support.')
 let status
 for(const timeout of [15000,30000]){
  try{
   const health=await request(new URL('/health',endpoint),{redirect:'error',signal:AbortSignal.timeout(timeout),cache:'no-store'})
   if(!health.ok){
    if(timeout===15000&&[502,503,504].includes(health.status))continue
    if(health.status===403)throw Error('Gateway access is blocked (403). Check network policy before retrying.')
    if(health.status===429)throw Error('Gateway is busy (429). Wait before retrying. No registration attempted.')
    throw Error('FIXVIBE is unavailable. Try again later.')
   }
   status=await health.json()
   break
  }catch(error){
   if(!['TimeoutError','AbortError'].includes(error.name)&&!['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','ECONNRESET'].includes(error.cause?.code))throw error
   if(timeout===30000)throw Error('FIXVIBE health check timed out twice. No server was registered.')
  }
 }
 if(status?.ready!==true||status.mcp!==endpoint||status.codex_loopback!==true)
  throw Error('The gateway has not enabled Codex CLI login. Use a supported published plugin or wait for rollout.')
 if(existing(run)!==found)throw Error('The profile changed during setup. Check your Codex settings.')
 const result=run([action,name,...(found?[]:['--url',endpoint]),...dcr],true)
 if(result.status!==0)throw Error('Setup was cancelled or failed. Use --check before trying again. A new login requires your approval.')
 // Some CLI builds register the server and return success without starting
 // OAuth. Only finish this first installation, and only when explicitly
 // signed out. Existing profiles and cancelled or ambiguous flows stop here.
 if(finishLogin&&!found&&existing(run)&&loginMissing(run)){
  const login=run(['login','--help'])
  if(login.status!==0||!login.stdout?.includes('--oauth-client-registration'))throw Error('Registration saved. Update Codex CLI before signing in.')
  if(!existing(run)||!loginMissing(run))throw Error('Login status changed. Run --check before continuing.')
  const signedIn=run(['login',name,...dcr],true)
  if(signedIn.status!==0)throw Error('Registration saved. Login did not finish. Use --repair to try again.')
 }
 return 'Verify connection_status with verify=true in Codex. If login did not start, use --reauthorize.'
}
if(process.argv[1]&&/[/\\]setup\.mjs$/.test(process.argv[1])&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{console.log(await setup(process.argv.slice(2)))}
 catch(error){console.error(error.message);process.exitCode=1}
}
