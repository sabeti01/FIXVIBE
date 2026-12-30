// Release build only. Uses an already provisioned CurrentUser\My certificate.
import {execFileSync} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {existsSync} from 'node:fs'
import assert from 'node:assert/strict'
export function signConfig(version,env=process.env){
 if(version.includes('-rc.')&&!env.FXV_SIGN_CERT)return null
 const thumbprint=env.FXV_SIGN_CERT||''
 assert.match(thumbprint,/^[0-9A-Fa-f]{40}$/,'A provisioned code signing certificate is required')
 assert.ok(isAbsolute(env.FXV_SIGNTOOL||'')&&/[/\\]signtool\.exe$/i.test(env.FXV_SIGNTOOL),'Absolute Windows SDK SignTool path required')
 const url=new URL(env.FXV_TIMESTAMP_URL)
 assert.ok(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash,'Use a trusted HTTPS timestamp server')
 return {thumbprint:thumbprint.toUpperCase(),tool:env.FXV_SIGNTOOL,timestamp:url.href}
}
export function signWindows(path,config){
 assert.equal(process.platform,'win32')
 assert.ok(isAbsolute(path)&&existsSync(path)&&existsSync(config.tool))
 const options={encoding:'utf8',windowsHide:true,timeout:120000,stdio:['ignore','pipe','pipe']}
 const verify=(file,policy)=>execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  '$ErrorActionPreference="Stop";$s=Get-AuthenticodeSignature -LiteralPath $env:FXV_SIGN_TARGET;if($s.Status -ne "Valid"){throw "Invalid signature"};'+policy],
  {...options,env:{...process.env,FXV_SIGN_TARGET:file,FXV_SIGN_EXPECTED:config.thumbprint}})
 verify(config.tool,'if($s.SignerCertificate.Subject -notmatch "O=Microsoft Corporation(,|$)"){throw "Untrusted signing tool"}')
 execFileSync(config.tool,['sign','/s','My','/sha1',config.thumbprint,'/fd','SHA256','/tr',config.timestamp,'/td','SHA256',path],options)
 execFileSync(config.tool,['verify','/pa','/all','/tw',path],options)
 verify(path,'if(!$s.TimeStamperCertificate -or $s.SignerCertificate.Thumbprint -ne $env:FXV_SIGN_EXPECTED){throw "Missing timestamp or signer mismatch"}')
}
