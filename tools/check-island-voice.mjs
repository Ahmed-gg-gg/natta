// Speaks a recorded Arabic sentence to the island and checks the light, the words and the result.
// Recognition runs on this computer. The browser and the sound mixer are replaced by scripts that write a log.
// Needs the Arabic speech pack: node tools/voice-install.mjs --pack cohere
// SKYDIVE_TEST_WAV=two.wav (says "افتحي يوتيوب وبعدين علّي الصوت") DISPLAY=:78 SKYDIVE_PRIVATE_XVFB=:78 node tools/check-island-voice.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'

assert.ok(process.env.SKYDIVE_TEST_WAV, 'Set SKYDIVE_TEST_WAV')
if (!/^:\d+$/.test(process.env.DISPLAY) || process.env.DISPLAY !== process.env.SKYDIVE_PRIVATE_XVFB)
  throw Error('Only run on a private Xvfb instance. Set SKYDIVE_PRIVATE_XVFB to its DISPLAY.')
const root = await mkdtemp(join(tmpdir(), 'natta-island-voice-'))
const [profile, bin, log] = ['profile', 'bin', 'calls.log'].map((name) => join(root, name))
for (const path of [profile, bin]) mkdirSync(path)
for (const name of ['pactl', 'wpctl', 'amixer', 'xdg-open', 'systemctl', 'loginctl']) {
  writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n`)
  chmodSync(join(bin, name), 0o755)
}
const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [])
const wm = spawn('openbox', { stdio: 'ignore' })
const compositor = spawn('xcompmgr', { stdio: 'ignore' }).on('error', () => {})
const executable = process.env.SKYDIVE_TEST_EXECUTABLE
const app = await _electron.launch({
  executablePath: executable || createRequire(import.meta.url)('electron'),
  args: ['--no-sandbox', '--disable-gpu', '--user-data-dir=' + profile, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + resolve(process.env.SKYDIVE_TEST_WAV) + '%noloop', ...(executable ? [] : ['.'])],
  env: { ...process.env, SKYDIVE_SHELL: 'island', PATH: bin + ':' + process.env.PATH },
})
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(9000)
  await openPractice(page)
  assert.equal((await page.evaluate(() => window.sky.call('boot', 'ar'))).voice, true, 'The Arabic speech pack is not installed')
  await page.locator('#computer').click()
  await page.locator('#tabModels').click()
  await page.locator('#mode').selectOption('local')
  await page.locator('#tabGeneral').click()
  if (await page.locator('#consent').isVisible()) await page.locator('#consent').check()
  await page.locator('#apply').click()
  await page.waitForFunction(() => document.body.dataset.shellMode === 'capsule')
  await page.waitForTimeout(600)
  // Sample the light and the wording while the sentence plays.
  await page.evaluate(() => {
    window.__seen = []
    window.__heard = []
    window.sky.listen((op, data) => ['transcript', 'error', 'voiceReadiness', 'voiceReady', 'endMic'].includes(op) && window.__heard.push([Math.round(performance.now()), op, data?.text ?? data?.reason ?? null]))
    const start = performance.now()
    window.__sampler = setInterval(() => {
      const shell = document.querySelector('.island')
      window.__seen.push([Math.round(performance.now() - start), Number(document.querySelector('.islandShape').style.getPropertyValue('--glow') || 0), shell.dataset.kind])
    }, 50)
  })
  const started = performance.now()
  await page.locator('.islandMic').click()
  for (let i = 0; i < 180 && calls().length < 2; i++) await page.waitForTimeout(100)
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  const seen = await page.evaluate(() => (clearInterval(window.__sampler), window.__seen))
  if (process.env.SKYDIVE_DEBUG) console.log(JSON.stringify(await page.evaluate(() => window.__heard)))
  const listening = seen.filter(([, , kind]) => ['listening', 'preparing', 'hearing'].includes(kind)).map(([, glow]) => glow)
  const kinds = [...new Set(seen.map(([, , kind]) => kind))]
  console.log('light while quiet', Math.min(...listening.slice(4)).toFixed(2), 'and while speaking', Math.max(...listening).toFixed(2), '| states', kinds.join(' → '))
  assert.deepEqual(calls(), ['xdg-open https://www.youtube.com/', 'pactl set-sink-volume @DEFAULT_SINK@ +10%'])
  assert.ok(Math.max(...listening) > 0.6, 'the edge lights up with the voice')
  assert.ok(kinds.includes('hearing'))
  console.log(`PASS  One spoken sentence opened YouTube and then raised the volume, ${seconds} s after the microphone button`)
} finally {
  if (process.env.SKYDIVE_DEBUG) console.log(calls())
  await app.close().catch(() => {})
  wm.kill()
  compositor.kill()
  await rm(root, { recursive: true, force: true })
}
