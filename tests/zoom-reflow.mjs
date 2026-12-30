// Run with FXV_REFLOW=1. CSS viewport equivalence exercises layout only.
// A browser's own zoom controls, text scaling and assisted input require a separate device check.
import assert from 'node:assert/strict'
export async function inspectReflow(page,screen,language,key){
 const original=page.viewportSize()
 const root=page.locator(screen==='panel'?'#fxv':'html')
 assert.equal(await root.getAttribute('lang'),language)
 assert.equal(await root.getAttribute('dir'),language==='fa'?'rtl':'ltr')
 const current=page.context().browser()
 try {
  for(const zoom of [1,2])for(const w of [1340,768,390]){
   const width=Math.floor(w/zoom)
   await page.setViewportSize({width,height:Math.floor(864/zoom)})
   await page.evaluate(()=>document.fonts.ready)
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   const overflows=await page.evaluate(screen=>{
    const violations=[]
    const sels=screen==='panel'?['html','#fxv','#fxv-launch','#fxv-connect','.v4controls','#fxv-permissions','.v4grid','#fxv-launch button']:['html','main','h1','#consent','#accept','button[value="allow"]','#language']
    for(const sel of sels)for(const el of document.querySelectorAll(sel)){
     if(el.clientWidth>0&&el.scrollWidth>el.clientWidth+1)violations.push([sel,el.scrollWidth,el.clientWidth])
    }
    return violations
   },screen)
   const start=page.locator(key).first()
   await start.focus()
   const focused=await start.evaluate(el=>document.activeElement===el)
   await page.keyboard.press('Tab')
   const moved=await start.evaluate(el=>document.activeElement!==el&&document.activeElement!==document.body)
   const target=screen!=='handoff'||await page.locator('#accept + a[href="/"]').evaluate(el=>document.activeElement===el)
   console.log('REFLOW '+JSON.stringify({screen,language,engine:current.browserType().name(),version:current.version(),w,zoom,width,overflows,focused,moved,target}))
   assert.deepEqual(overflows,[])
   assert.ok(focused&&moved&&target,'Keyboard navigation failed at '+screen+' '+language+' '+width+' CSS pixels')
  }
 }finally{await page.setViewportSize(original)}
}
