import {setup,cliPath,projectReference} from './setup.mjs'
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
 if(args.length>1||mode&&!['--check','--repair','--uninstall','--project','--version'].includes(mode))throw Error('Use --check, --repair, --project or --uninstall.')
 if(mode==='--version'){console.log('FIXVIBE 5.0.0-beta.1');return}
 if(mode==='--uninstall'){
  if(await ask('Remove FIXVIBE from this Codex user? Type REMOVE to log out and remove the server: ')!=='REMOVE')return
  console.log(await setup(['--remove-confirmed']))
  return
 }
 const cli=cliPath()
 const config=await setup(['--check'])
 const installed=config.startsWith('Server configured.')
 if(!installed&&['--project','--check'].includes(mode))throw Error('Server not configured. Run Connect first.')
 if(!installed)await setup([])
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
  if(error.retry||mode==='--check'||mode==='--project'||!installed||!interactive)throw error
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
 console.log('Verified',r.site,'· WordPress FIXVIBE',r.version)
 console.log('Read',r.read,'· Review',r.review,'· Direct low risk',r.direct_low_risk)
 if(r.expires)console.log('Next expiry (UTC)',r.expires)
 if(mode==='--project'&&!file&&await ask('Save this site name in the current project? [y/N] ')==='y')console.log(await setup(['--project-site',r.site]))
}
try{await run()}catch(error){
 console.error(/^(?:SyntaxError|TypeError|RangeError)$/.test(error.name)||error.code?'Check the Codex installation, project file and network.':error.message)
 process.exitCode=1
}
if(interactive&&!args.length)await ask('Press Enter to close. ')
