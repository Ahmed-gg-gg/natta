import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createUpdater } from '../desktop/updater.mjs'
import { latestManifest } from '../tools/write-latest.mjs'

const base = 'https://github.com/Ahmed-gg-gg/natta/releases'
const EXE = 'Natta-2.0.1-windows-x64.exe'
async function shelf(t) {
  const dir = mkdtempSync(join(tmpdir(), 'natta-latest-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, EXE), 'windows installer')
  writeFileSync(join(dir, 'natta_2.0.1_amd64.deb'), 'debian package')
  return { dir, latest: await latestManifest({ dir, base, version: '2.0.1' }) }
}
const updater = (dir, latest) => createUpdater({
  currentVersion: '2.0.0', directory: join(dir, 'profile'), isPackaged: true, platform: 'win32', arch: 'x64', env: {}, installTarget: { assetKey: 'win32-x64-installer', canInstallInPlace: true, targetPath: 'C:\\Natta\\Natta.exe', installRoot: 'C:\\Natta' },
  fetchImpl: async (url) => (String(url).endsWith('latest.json') ? Response.json(latest) : new Response('windows installer')),
})

test('this version and later ones download the installer and update by themselves', async (t) => {
  const { dir, latest } = await shelf(t)
  assert.deepEqual(Object.keys(latest.assets).sort(), ['linux-x64-deb', 'win32-x64-setup'])
  const now = await updater(dir, latest).check()
  assert.equal(now.phase, 'ready')
  assert.equal(now.releaseUrl, `${base}/tag/v2.0.1`, 'people see the page, not a file')
})

test('the button of 2.0.0 opens the installer in the browser, because it cannot install it reliably', async (t) => {
  const { dir, latest } = await shelf(t)
  // 2.0.0 knows neither the new key nor `page`.
  const { page: _page, assets: { 'win32-x64-setup': _setup, ...assets }, ...known } = latest
  const old = updater(dir, { ...known, assets })
  assert.equal((await old.check()).phase, 'available')
  assert.deepEqual(await old.apply(), { action: 'openExternal', url: `${base}/download/v2.0.1/${EXE}` })
})
