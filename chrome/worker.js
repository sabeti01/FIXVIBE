let pending
async function openSetup(){
 const tab=await chrome.tabs.create({url:'about:blank'})
 const key='launch-'+tab.id
 try{
  await chrome.storage.session.set({[key]:Date.now()+60000})
  await chrome.tabs.update(tab.id,{url:'https://chatgpt.com/plugins'})
 }catch(error){
  await chrome.storage.session.remove(key)
  throw error
 }
}
function launchFixvibe(){
 // Ignore a second toolbar click while a launch is in flight.
 if(!pending)pending=openSetup().finally(()=>{pending=null})
 return pending
}
chrome.action.onClicked.addListener(launchFixvibe)
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove('launch-'+id))
const claiming=new Set()
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.frameId!==0||sender.url!=='https://chatgpt.com/plugins'||!sender.tab)return
 if(msg==='retry'){launchFixvibe().then(()=>reply(true),()=>reply(false));return true}
 if(msg==='remember-home'||msg==='forget-home'){
  chrome.storage.session.set({home:msg==='remember-home'}).then(()=>reply(true),()=>reply(false))
  return true
 }
 if(msg!=='launch')return
 const key='launch-'+sender.tab.id
 if(claiming.has(key)){reply(false);return}
 claiming.add(key)
 chrome.storage.session.get([key,'home']).then(async data=>{
  await chrome.storage.session.remove(key)
  reply(data[key]>Date.now()&&{home:data.home===true})
 }).catch(()=>reply(false)).finally(()=>claiming.delete(key))
 return true
})
