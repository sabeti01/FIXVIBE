import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, zipSync } from 'fflate'

// Only these public Agent Plugins files belong in the upload.
const dir = realpathSync(fileURLToPath(new URL('.', import.meta.url)))
const paths = ['plugin.json', 'mcp.json', 'skills/get-started/SKILL.md', 'assets/fixvibe.svg']
const files = Object.fromEntries(paths.map(name => {
  const file = join(dir, name)
  assert.ok(lstatSync(file).isFile() && realpathSync(file).startsWith(dir + sep), name)
  const data = readFileSync(file)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
  assert.doesNotMatch(text, /-----BEGIN [A-Z ]*PRIVATE KEY|fxv_[0-9a-f]{16}_[0-9a-f]{64}|"(?:clientSecret|client_secret|test_credentials|reviewer_instructions|headers)"\s*:/i, name)
  return [name, data]
}))

const manifest = JSON.parse(files['plugin.json'])
const mcp = JSON.parse(files['mcp.json'])
const origin = 'https://fixvibe-connect.fixam01.chatgpt.site'
const ext = manifest.extensions['com.openai']
const ui = ext.interface
assert.equal(manifest.name, 'fixvibe')
assert.match(manifest.version, /^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/)
assert.equal(manifest.version,JSON.parse(readFileSync(join(dir,'..','package.json'),'utf8')).version)
assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json')
assert.equal(mcp.$schema, 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json')
assert.deepEqual(Object.keys(mcp.mcpServers), ['fixvibe'])
const server = mcp.mcpServers.fixvibe
assert.equal(server.type, 'streamable-http')
assert.equal(server.url, origin + '/api/mcp')
assert.deepEqual(server.extensions['com.openai'].auth, {
  type: 'oauth',
  authorizationUrl: origin + '/oauth/authorize',
  tokenUrl: origin + '/oauth/token',
  registrationUrl: origin + '/oauth/register',
  client: {mode: 'dcr'}
})
for (const [field, path] of Object.entries({
  websiteURL: '/', privacyPolicyURL: '/privacy', termsOfServiceURL: '/terms', supportURL: '/support'
})) assert.equal(ui[field], origin + path)

assert.ok(ui.displayName.trim().length && ui.displayName.length <= 30)
assert.ok(ui.shortDescription.trim().length && ui.shortDescription.length <= 30)
assert.ok(ui.longDescription.trim().length && ui.longDescription.length <= 4000)
assert.ok(ui.defaultPrompt.length <= 3 && new Set(ui.defaultPrompt).size === ui.defaultPrompt.length)
assert.ok(ui.defaultPrompt.every(p => p.trim() && p.length <= 128 && !/[@\r\n]/.test(p)))
assert.equal(ext.onboardingSkill, './skills/get-started/SKILL.md')
assert.match(files[paths[2]].toString(), /^---\r?\nname: get-started\r?\ndescription: [^\n]+\r?\n---\r?\n/)
assert.equal(ui.logo, './assets/fixvibe.svg')
assert.equal(ui.composerIcon, ui.logo)
assert.match(files[paths[3]].toString(), /viewBox="0 0 128 128"/)
const {positive, negative} = ext.review.test_cases
// Public MCP review requires exactly five positive and three negative cases.
assert.equal(positive.length, 5)
assert.equal(negative.length, 3)
assert.ok([...positive, ...negative].every(c => c.description.trim() && c.prompt.trim()))
assert.ok(positive.every(c => c.expected_behavior.trim()))
assert.deepEqual(new Set(positive.flatMap(c => c.tools_triggered.split(/,\s*/))),
  new Set(['connection_status','site_info','read_content','capabilities','draft_create','operation_status']))
assert.ok(ext.publication.release_notes.startsWith(manifest.version))
for(const row of Object.values(ext.publication.translations)){
  assert.ok(row.subtitle.length>0&&row.subtitle.length<=30&&row.description.length>0&&row.description.length<=4000)
}

const zip = zipSync(files, {level: 8, mtime: new Date(2026, 0, 1)})
const unpacked = unzipSync(zip)
assert.deepEqual(Object.keys(unpacked), paths)
for (const name of paths) assert.ok(files[name].equals(unpacked[name]), name)
const dist = join(dir, '..', 'dist')
mkdirSync(dist, {recursive: true})
const name = 'FIXVIBE-ChatGPT-' + manifest.version + '.zip'
writeFileSync(join(dist, name), zip)
console.log(createHash('sha256').update(zip).digest('hex') + '  ' + name)
