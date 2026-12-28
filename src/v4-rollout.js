// A public v4 write rollout is always limited to an explicit list of exact
// installation IDs. Missing or malformed operator settings fail closed.
// This is an additional service gate, never a substitute for WordPress policy,
// OAuth scope, administrator approval or the live grant check before an effect.
const installationId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value)

export function writesEnabled(env,installation){
 if(env.FXV_PUBLIC_V4_WRITES!=='1'||!installationId(installation)||typeof env.FXV_V4_PILOT!=='string')return false
 const allowed=env.FXV_V4_PILOT.split(',').map(value=>value.trim())
 return allowed.every(installationId)&&allowed.includes(installation)
}
