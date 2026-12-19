import { PNG } from 'pngjs'
import { createHash } from 'node:crypto'

export const WIDTHS = [390, 1440]
export const sha = b => createHash('sha256').update(b).digest('hex')
const asset = /\.(?:css|js|mjs|png|jpe?g|webp|gif|avif|ico|svg|woff2?|ttf|otf)$/i

// Registered public staging URLs only. Runtime network policy must separately deny private ranges.
export function validPage(href) {
  const u = new URL(href)
  if (u.protocol !== 'https:' || u.port || u.username || u.password ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname) ||
    /\.(local|internal|localhost|home|lan)$/.test(u.hostname) ||
    u.search || u.hash || !/^\/[a-z0-9_./%~-]*$/i.test(u.pathname) ||
    /\/(?:wp-admin|wp-json|wp-login\.php)(?:\/|$)/i.test(u.pathname) ||
    /%(?![89a-f][a-f0-9])/i.test(u.pathname)) throw Error('Invalid staging URL')
  return u.href
}

export function policy(url, method, kind, page) {
  const u = new URL(url)
  if (u.origin !== new URL(page).origin || u.username || u.password) return 'block'
  if (method === 'POST' && u.pathname === '/api/article-rating') return 'mock'
  if (method !== 'GET') return 'block'
  if (kind === 'document' && u.href === page) return 'allow'
  if (['image','stylesheet','script','font'].includes(kind) && asset.test(u.pathname) &&
    !u.pathname.includes('%') && [...u.searchParams.keys()].every(k=>/^(?:v|ver|version|rev|cache)$/i.test(k))) return 'allow'
  return 'block'
}

export function comparePng(before, after, yMask, heightMask) {
  const a=PNG.sync.read(before), b=PNG.sync.read(after)
  if (a.width!==b.width || a.height!==b.height) return {sizeChanged:true}
  let changed=0, outside=0
  for(let i=0;i<a.data.length;i+=4){
    let delta=0
    for(let j=0;j<4;j++) delta=Math.max(delta,Math.abs(a.data[i+j]-b.data[i+j]))
    if(delta>12){
      changed++
      const y=Math.floor(i/(4*a.width))
      if (y<yMask-2 || y>yMask+heightMask+2) outside++
    }
  }
  return {changed,outside}
}

export function verdict(m, phase, baseline, diff) {
  const flags=[]
  if(phase==='after' && (m.align!=='center'||m.centerError>2))flags.push('heading_alignment')
  if(!m.visible || m.lines===0 || m.width<1)flags.push('hidden')
  if(m.direction!=='rtl')flags.push('rtl')
  if(m.overflow>2)flags.push('overflow')
  if(m.overlappingStars)flags.push('star_overlap')
  if(m.badImages || m.fontErrors || !m.fontsReady)flags.push('assets')
  if(m.blocked)flags.push('incomplete_network')
  if(m.errors || m.failures)flags.push('runtime')
  if(!m.scrollOk)flags.push('scroll')
  if(!m.focusPreview || !m.voteOk || m.starCount!==5)flags.push('rating_behavior')
  if(baseline) {
    if(m.titleDigest!==baseline.titleDigest)flags.push('heading_text')
    if(m.stars.length!==baseline.stars.length || m.stars.some((v,i)=>Math.abs(v-baseline.stars[i])>1))flags.push('stars_moved')
    if(m.forms!==baseline.forms || m.links!==baseline.links)flags.push('structure')
    if(diff?.sizeChanged||diff?.outside>8)flags.push('component_changed')
    if(phase==='rollback' && (diff?.changed>8||m.align!==baseline.align))flags.push('rollback_mismatch')
  }
  return flags
}

export async function inspect(browser, href, width) {
  const pageUrl=validPage(href)
  const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:width<600,locale:'fa-IR',serviceWorkers:'block',acceptDownloads:false,permissions:[],ignoreHTTPSErrors:false})
  let errors=0, failures=0, blocked=0, requests=0
  const mock=[]
  try{
    await ctx.routeWebSocket('**/*',ws=>ws.close())
    await ctx.route('**/*',route=>{
      const r=route.request()
      const mode=policy(r.url(),r.method(),r.resourceType(),pageUrl)
      if(mode==='mock') {
        mock.push(new URL(r.url()).searchParams.get('stars'))
        return route.fulfill({status:200,json:{}})
      }
      if(mode!=='allow'||++requests>250||r.resourceType()==='document'&&requests!==1){blocked++;return route.abort('blockedbyclient')}
      // Never follow a redirect from the origin to another URL.
      return route.fetch({maxRedirects:0,timeout:10000}).then(async res=>{
        try{
          if(res.status()>=300&&res.status()<400){failures++;return await route.abort()}
          if(+res.headers()['content-length']>10*1024*1024){failures++;return await route.abort()}
          return await route.fulfill({response:res})
        } finally {await res.dispose()}
      }).catch(()=>{failures++;return route.abort().catch(()=>{})})
    })
    const page=await ctx.newPage()
    ctx.on('page',p=>{if(p!==page)p.close().catch(()=>{})})
    page.setDefaultTimeout(7500)
    page.on('pageerror',()=>errors++)
    page.on('console',m=>{if(m.type()==='error')errors++})
    page.on('response',r=>{if(r.status()>=400)failures++})
    page.on('dialog',d=>d.dismiss().catch(()=>{}))
    const doc=await page.goto(pageUrl,{waitUntil:'domcontentloaded',timeout:20000})
    if(!doc?.ok() || page.url()!==pageUrl)throw Error('Document unreachable')
    const box=page.locator('.article-content .article-rating')
    await box.waitFor({state:'visible'})
    const scrollOk=await page.evaluate(async ()=>{
      const jump=async y=>{window.scrollTo({top:y,behavior:'instant'});await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))}
      const dy=Math.max(0,document.documentElement.scrollHeight-innerHeight)
      await jump(dy)
      const bottom=scrollY
      await jump(0)
      return scrollY<2 && (!dy || bottom>0)
    })
    await box.scrollIntoViewIfNeeded()
    await page.evaluate(()=>Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,3500))]))
    const m=await box.evaluate(el=>{
      const h=el.querySelector('#article-rating-title'), rect=el.getBoundingClientRect(),hr=h.getBoundingClientRect()
      const range=document.createRange()
      range.selectNodeContents(h)
      const r=range.getBoundingClientRect()
      const buttons=[...el.querySelectorAll('.article-rating-stars button')]
      return {
        title:h.textContent,align:getComputedStyle(h).textAlign,centerError:Math.abs(r.left+r.width/2-rect.left-rect.width/2),
        lines:new Set([...range.getClientRects()].map(p=>Math.round(p.top))).size,
        visible:!!(r.height&&r.width)&&getComputedStyle(h).visibility==='visible'&&getComputedStyle(h).opacity!=='0',
        mask:[Math.floor(hr.top-rect.top),Math.ceil(hr.height)],width:rect.width,
        direction:document.documentElement.dir,overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),
        fontsReady:document.fonts.status==='loaded',fontErrors:[...document.fonts].filter(f=>f.status==='error').length,
        badImages:[...document.images].filter(x=>x.complete&&x.currentSrc&&!x.naturalWidth).length,
        forms:document.forms.length,links:document.links.length,
        missingLabels:document.querySelectorAll('input:not([type=hidden]):not([aria-label]):not([aria-labelledby])').length-
          [...document.querySelectorAll('input:not([type=hidden]):not([aria-label]):not([aria-labelledby])')].filter(e=>e.labels.length).length,
        emptyLinks:[...document.links].filter(a=>!a.getAttribute('href')||a.getAttribute('href')==='#').length,
        starCount:buttons.length,stars:buttons.flatMap(b=>{const p=b.getBoundingClientRect();return [p.left-rect.left,p.top-rect.top,p.width,p.height]}),
        animations:document.getAnimations().length,
        stuckAnimations:document.getAnimations().filter(a=>a.playState==='paused').length,
        overlappingStars:buttons.some((b,i)=>i>0&&buttons[i-1].getBoundingClientRect().right>b.getBoundingClientRect().left+1)
      }
    })
    m.titleDigest=sha(m.title);delete m.title
    const png=await box.screenshot({animations:'disabled',scale:'css',type:'png'})
    const frame=await page.screenshot({animations:'disabled',scale:'css',type:'png'})
    const btn=box.locator('.article-rating-stars button')
    await btn.nth(2).focus()
    m.focusPreview=await btn.evaluateAll(bs=>bs.every((b,i)=>{
      const clip=b.querySelector('path:last-child')?.style.clipPath||''
      return clip.startsWith('inset(')&&parseFloat(clip.slice(6))===(i<3?0:100)
    }))
    if(width<600)await btn.first().tap()
    else await btn.nth(3).press('Enter')
    await box.locator('[aria-pressed="true"]').first().waitFor({timeout:2000}).catch(()=>{})
    m.voteOk=mock.length===1 && mock[0]===(width<600?'1':'4') && await box.locator('.is-filled').count()===Number(mock[0])
    return {metrics:{...m,errors,failures,blocked,scrollOk},png,frame}
  }finally{await ctx.close()}
}
