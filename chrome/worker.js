async function launchFixvibe(){
 const tab=await chrome.tabs.create({url:'about:blank'})
 const key='launch-'+tab.id
 await chrome.storage.session.set({[key]:Date.now()+60000})
 await chrome.tabs.update(tab.id,{url:'https://chatgpt.com/plugins'})
}
chrome.action.onClicked.addListener(launchFixvibe)
chrome.tabs.onRemoved.addListener(id=>chrome.storage.session.remove('launch-'+id))
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.frameId!==0||sender.url!=='https://chatgpt.com/plugins'||!sender.tab)return
 if(msg==='retry'){launchFixvibe().then(()=>reply(true),()=>reply(false));return true}
 if(msg!=='launch')return
 const key='launch-'+sender.tab.id
 chrome.storage.session.get(key).then(async data=>{
  await chrome.storage.session.remove(key)
  reply(data[key]>Date.now())
 }).catch(()=>reply(false))
 return true
})
