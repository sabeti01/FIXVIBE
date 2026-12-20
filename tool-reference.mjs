// Build the public index from the packaged gateway, without a network or identity.
import fs from 'node:fs'
import assert from 'node:assert/strict'
import worker from './dist/server/index.js'
import pkg from './package.json' with {type:'json'}

const profiles = ['workflow','compact','content','design','operations','full']
const catalog = new Map()
for(const profile of profiles) {
  const request = new Request('https://gateway.test/mcp', {
    method:'POST', body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})
  })
  const response = await worker.fetch(request,{FXV_PROFILE:profile})
  const {result} = await response.json()
  assert.ok(result.tools.length > 0)
  catalog.set(profile,result.tools)
}
const all = catalog.get('full')
const names = new Set(all.map(t=>t.name))
assert.equal(names.size,all.length)
const groups = [
  ['Connection, discovery and approvals', /^(?:connection_status|site_info|site_inventory|connector_status|diagnose|capabilities|result_page|recent_activity|approval_|check_approval_status)/],
  ['Content, pages and documents', /^(?:read_content|change_content|content_types|audit_page|get_page_html|document_|block_|text_edit|link_edit|elementor_)/],
  ['Images and media', /^(?:media_|import_image|search_images|upload_media|search_online)/],
  ['SEO, languages, stores and users', /^(?:seo_|translation_|redirect_|shop_|member_)/],
  ['Theme files, CSS and drafts', /(?:file|theme|draft|snippet|read_slice|selective_patch|undo_patch|locate_source|list_backups|get_preview_url)/],
  ['WordPress administration and extensions', /^(?:rest_|extension_|plugin_|run_wp_cli|maintenance|package_update|flush_cache|discover_abilities|get_ability_info|run_ability|memory_|load_skill|save_skill)/],
  ['Staged work across sites', /^fleet_/],
  ['Independent recovery and visual checks', /^(?:host_|visual_check)/]
]
const out = [
  '# FIXVIBE '+pkg.version+' · '+all.length+' MCP gateway tools',
  '',
  '[Getting started](../README.md) · [راهنمای فارسی](README.fa.md) · [Operator guide](PUBLISHER.md)',
  '',
  'This index comes from the built gateway. Run `npm run build` and `npm run reference` to refresh it. The direct WordPress endpoint has its own key-specific list. Check `tools/list` on your connection.',
  '',
  'Every entry belongs to `full`. The last column lists the smaller profiles that advertise it. Profiles control discovery. WordPress capabilities, key policy, installed extensions and optional service bindings control execution. Use `capabilities` with the exact tool name to inspect its current schema.',
  '',
  'Pass the exact `site` returned by `connection_status` for site-specific operations. Give each change a unique `request_id`. Reuse it only for the same intent. A queued ticket still needs approval. A read may return sensitive data.',
  '',
  '| Discovery profile | Tools |',
  '| --- | ---: |',
  ...profiles.map(p=>'| `'+p+'` | '+catalog.get(p).length+' |')
]
const clean = s=>s.replaceAll('|','&#124;').replaceAll('\n',' ')
for(const [title,pattern] of groups){
  out.push('', '## '+title, '', '| Tool | Action | Purpose | Also listed in |','| --- | --- | --- | --- |')
  for(const t of all){
    if(!names.has(t.name)||!pattern.test(t.name))continue
    names.delete(t.name)
    const shown=profiles.slice(0,-1).filter(p=>catalog.get(p).some(x=>x.name===t.name))
    out.push('| `'+t.name+'` | '+(t.annotations.readOnlyHint?'Read':'Request')+' | '+clean(t.description)+' | '+(shown.join(', ')||'—')+' |')
  }
}
assert.deepEqual([...names],[])
fs.writeFileSync('docs/TOOLS.md',out.join('\n')+'\n')
console.log('Documented',all.length,'tools across',profiles.length,'profiles')
