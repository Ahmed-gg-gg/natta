import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { loadConfig as load } from '../desktop/config.mjs'
import { buildDeciders, configureExecution } from '../desktop/decision-provider.mjs'

const root = new URL('../', import.meta.url)
const loadConfig = (env) => load('/nonexistent/natta.env', env)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

test('no third-party decision service is contacted unless its address is set', () => {
  assert.equal(loadConfig({}).valenUrl, null)
  assert.equal(loadConfig({ OPENROUTER_API_KEY: 'k' }).valenUrl, null)
  assert.equal(loadConfig({ VALEN_API_URL: 'https://example.com' }).valenUrl.origin, 'https://example.com')
  assert.equal(buildDeciders(loadConfig({})).fastProvider, null)
})

test('dual mode still works without a third party', () => {
  const config = loadConfig({ GEMINI_API_KEY: 'AIza' + 'x'.repeat(35) })
  const settings = configureExecution({ mode: 'vision', modelSlot: 'gemini', brain: 'dual', desktop: true, images: true }, config, buildDeciders(config))
  assert.equal(settings.brain, 'dual')
})

test('updates never come from the upstream project', () => {
  const shipped = ['desktop/updater.mjs', 'tools/install-update.py', 'scripts/install.sh', 'scripts/install.ps1', 'tools/release-manifest.mjs']
  for (const file of shipped) assert.doesNotMatch(read(file), /Valen-Team/i, file)
})

test('the upstream license and attribution are kept', () => {
  assert.match(read('LICENSE'), /Apache License/)
  assert.match(read('NOTICE'), /Valen-Team\/open-skydive/)
})
