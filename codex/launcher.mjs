import {setup,cliPath,projectReference,loginMissing,assertProfile} from './setup.mjs'
import {verify,verifyOnce} from './verify.mjs'
import {createInterface} from 'node:readline/promises'
import {readFileSync,statSync} from 'node:fs'

const args=process.argv.slice(2)
const interactive=process.stdin.isTTY&&process.stdout.isTTY
async function ask(question){
 if(!interactive)throw Error('Interactive confirmation required.')
 const rl=createInterface({input:process.stdin,output:process.stdout})
 try{return (await rl.question(question)).trim()}finally{rl.close()}
}
async function run(){
 const mode=args[0]
 if(mode==='--check-site'&&args.length===3){
  const [,profile,site]=args
  projectReference(site)
  const cli=cliPath()
  assertProfile(profile)
  const result=await verify(site,s=>verifyOnce(s,cli,profile))
  if(result.site!==site)throw Error('Selected site not verified.')
  show(result)
  return
 }
 if(args.length>1||mode&&!['--check','--repair','--uninstall','--project','--version'].includes(mode))throw Error('Use --check, --repair, --project or --uninstall.')
 if(mode==='--version'){console.log('FIXVIBE 8.0.0-rc.1');return}
 if(mode==='--uninstall'){
  if(await ask('Remove FIXVIBE from this Codex user? Type REMOVE to log out and remove the server: ')!=='REMOVE')return
  console.log(await setup(['--remove-confirmed']))
  return
 }
 const cli=cliPath()
 const config=await setup(['--check'])
 const installed=config.startsWith('Server configured.')
 if(!installed&&['--project','--check'].includes(mode))throw Error('Server not configured. Run Connect first.')
 let signedInNow=false
 if(!installed){
  await setup([],{finishLogin:true})
  if(!(await setup(['--check'])).startsWith('Server configured.'))throw Error('Could not confirm server registration. Check the Codex profile.')
  if(loginMissing())throw Error('Registration saved, but login was not completed. Use --repair to sign in.')
 }
 else if(loginMissing()){
  const message='FIXVIBE is configured but Codex is signed out. Open Connect to approve OAuth or run codex mcp login fixvibe --oauth-client-registration dcr.'
  if(!interactive||mode==='--check'||mode==='--project')throw Error(message)
  if(await ask('Codex is signed out of FIXVIBE. Open the browser to sign in? [y/N] ')!=='y')throw Error(message)
  await setup(['--reauthorize'])
  signedInNow=true
 }
 const project='.fixvibe.project.json'
 const file=mode==='--project'&&statSync(project,{throwIfNoEntry:false})
 if(file&&(!file.isFile()||file.size>2048))throw Error('Check project file.')
 let preferred
 if(file){
  preferred=JSON.parse(readFileSync(project,'utf8')).site
  projectReference(preferred)
 }
 console.log('Verifying WordPress through Codex…')
 const live=site=>verify(site,s=>verifyOnce(s,cli))
 let r
 try{r=await live(preferred)}
 catch(error){
  if(!error.renew||mode!=='--repair'||!installed||!interactive||signedInNow)throw error
  if(await ask('Cannot verify. Open OAuth to repair access? [y/N] ')!=='y')throw error
  await setup(['--reauthorize'])
  r=await live(preferred)
 }
 if(r.sites){
  if(!interactive||mode==='--check')throw Error('Select an authorized site with --project.')
  r.sites.forEach((s,i)=>console.log(i+1,s))
  const id=await ask('Site number: ')
  if(!/^[1-9]\d*$/.test(id)||!r.sites[Number(id)-1])throw Error('No site selected.')
  r=await live(r.sites[Number(id)-1])
 }
 show(r)
 if(mode==='--project'&&!file&&await ask('Save this site name in the current project? [y/N] ')==='y')console.log(await setup(['--project-site',r.site]))
}
function show(r){
 console.log('Verified',r.site,'· WordPress FIXVIBE',r.version)
 console.log('Read',r.read,'· Review',r.review,'· Direct low risk',r.direct_low_risk)
 if(r.expires)console.log('Next expiry (UTC)',r.expires)
}
try{await run()}catch(error){
 console.error(/^(?:SyntaxError|TypeError|RangeError)$/.test(error.name)||error.code?'Check the Codex installation, project file and network.':error.message)
 process.exitCode=1
}
if(interactive&&!args.length){
 if(process.exitCode)await ask('Press Enter to close. ')
 else await new Promise(resolve=>setTimeout(resolve,4000))
}
