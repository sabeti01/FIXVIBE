import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {JSDOM} from 'jsdom'
import postcss from 'postcss'
import parseSelectors from 'postcss-selector-parser'
import {selectorSpecificity,compare} from '@csstools/selector-specificity'
import {WIDTHS} from '../audit.mjs'

const before='.article-rating h2 { font-size: 1.25rem; }'
const addition='\n.article-content .article-rating #article-rating-title {\n  text-align: center !important;\n  text-align-last: center;\n}'
const synthetic={
 html:'<html dir="rtl"><body><main><article class="article-content"></article><aside class="article-sidebar"></aside></main></body></html>',
 source:'html[dir=rtl] :is(main,#main) h2 { text-align:right!important }',
 css:before,
 script:'const box=document.querySelector(".article-content");box.innerHTML='+
   JSON.stringify('<section class="article-rating"><h2 id="article-rating-title">نظر شما</h2><div class="article-rating-stars"></div></section>')+
   ';for(let i=1;i<=5;i++){const btn=document.createElement("button");btn.onclick=()=>fetch("/api/article-rating?stars="+i,{method:"POST"});box.querySelector(".article-rating-stars").append(btn)}'
}
// Only the known alignment declarations are evaluated. This is not a layout engine.
function alignment(el, css, width){
  let winner
  postcss.parse(css).walkDecls('text-align',d=>{
    for(let parent=d.parent.parent;parent;parent=parent.parent){
      if(parent.type!=='atrule')continue
      if(parent.name!=='media')return
      const m=/^\((min|max)-width:\s*(\d+)px\)$/.exec(parent.params)
      if(!m||(m[1]==='max'?width>Number(m[2]):width<Number(m[2])))return
    }
    const group=parseSelectors().astSync(d.parent.selector)
    group.each(selector=>{
      if(!el.matches(String(selector)))return
      const score=selectorSpecificity(selector)
      if(!winner||!!d.important>!!winner.important||!!d.important===!!winner.important&&compare(score,winner.score)>=0)winner={score,important:d.important,value:d.value}
    })
  })
  return winner?.value
}
function exercise(source,name,isPrivate){
  for(const width of WIDTHS)test(name+' DOM + alignment cascade '+width,async()=>{
    const full=source.source+'\n'+source.css
    assert.equal(source.css.split(before).length,2)
    const changed=full.replace(before,before+addition)
    assert.equal(changed.replace(addition,''),full)
    const snapshots=[]
    for(const [css,expected] of [[full,'right'],[changed,'center'],[changed.replace(addition,''),'right']]){
      const dom=new JSDOM(source.html,{url:'https://fixture.invalid/',runScripts:'outside-only'})
      const {window}=dom
      Object.defineProperty(window,'innerWidth',{value:width})
      const requests=[]
      window.fetch=async (u,opts)=>{requests.push([u,opts.method]);return {ok:true}}
      window.eval(source.script)
      const title=window.document.querySelector('#article-rating-title')
      assert.equal(alignment(title,css,width),expected)
      const stars=window.document.querySelectorAll('.article-rating-stars button')
      assert.equal(stars.length,5)
      const peers=[...window.document.querySelectorAll('h2:not(#article-rating-title)')].map(e=>alignment(e,css,width))
      snapshots.push([title.textContent,peers,[...stars].map(btn=>btn.outerHTML)])
      if(isPrivate){
        stars[2].focus()
        const clips=[...stars].map(b=>b.querySelector('path:last-child').style.clipPath)
        assert.deepEqual(clips.map(c=>parseFloat(c.slice(6))),[0,0,0,100,100])
      }
      const n=width<600?1:4
      stars[n-1].click()
      await new Promise(resolve=>setImmediate(resolve))
      if(isPrivate){
        stars[4].click()
        await new Promise(resolve=>setImmediate(resolve))
        assert.equal(window.document.querySelectorAll('.article-rating-stars .is-filled').length,n)
        assert.equal(stars[n-1].getAttribute('aria-pressed'),'true')
      }
      assert.equal(requests.length,1)
      assert.equal(requests[0][1],'POST')
      assert.equal(new URL(requests[0][0],window.location.href).searchParams.get('stars'),String(n))
      window.close()
    }
    assert.deepEqual(snapshots[0],snapshots[1]);assert.deepEqual(snapshots[0],snapshots[2])
  })
}
exercise(synthetic,'synthetic',false)
if(process.env.QA_TRUSTED_FIXTURE==='1'){
  const read=name=>fs.readFileSync('.scratch/'+name,'utf8')
  exercise({html:read('article.html'),script:read('sidebar.js'),css:read('detail.css'),source:read('styles.css')},'trusted offline source',true)
}
