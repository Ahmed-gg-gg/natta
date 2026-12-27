// Plays a recorded Arabic command into the microphone of the real app and checks that it is carried out.
// Everything runs on this computer: speech recognition, the command parser and the practice canvas.
// Needs the Arabic speech pack: node tools/voice-install.mjs --pack cohere
// SKYDIVE_TEST_WAV=dusk.wav (says "حوّل لألوان الغروب") node tools/check-arabic-speech.mjs
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron } from 'playwright-core'
import { openPractice } from './launch-practice.mjs'

assert.ok(process.env.SKYDIVE_TEST_WAV, 'Set SKYDIVE_TEST_WAV')
const profile = await mkdtemp(join(tmpdir(), 'natta-voice-'))
const executable = process.env.SKYDIVE_TEST_EXECUTABLE
const flags = [
  '--user-data-dir=' + profile, '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-audio-capture=' + resolve(process.env.SKYDIVE_TEST_WAV) + '%noloop',
  ...(process.env.SKYDIVE_TEST_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
]
const app = await _electron.launch({ executablePath: executable || createRequire(import.meta.url)('electron'), args: executable ? flags : [...flags, '.'] })
try {
  const page = await app.firstWindow()
  await openPractice(page)
  const caps = await page.evaluate(() => window.sky.call('boot', 'ar'))
  assert.equal(caps.speechLanguage, 'ar')
  assert.equal(caps.speechPack, 'cohere')
  assert.equal(caps.voice, true, 'The Arabic speech pack is not installed')
  assert.notEqual(await page.locator('.poster').getAttribute('data-theme'), 'dusk')
  const started = performance.now()
  await page.locator('#mic').click()
  await page.waitForFunction(() => document.querySelector('.poster').dataset.theme === 'dusk', null, { timeout: 40000 })
  console.log(`PASS  Arabic speech changed the poster ${((performance.now() - started) / 1000).toFixed(1)} s after the microphone button`)
  if (process.env.SKYDIVE_SCREENSHOTS) await page.screenshot({ path: join(process.env.SKYDIVE_SCREENSHOTS, 'voice.png') })
} finally {
  await app.close()
  await rm(profile, { recursive: true, force: true })
}
