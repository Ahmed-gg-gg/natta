import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root } from '../tools/stage-app.mjs'
import { buildReleaseManifest, releaseAssetNames, renderHomebrewCask } from '../tools/release-manifest.mjs'

const hexSha = (buf) => createHash('sha256').update(buf).digest('hex')
const runFile = promisify(execFile)

test('buildReleaseManifest generates latest.json, SHA256SUMS.txt and Homebrew cask and detects tampered sidecars', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-release-manifest-'))
  try {
    const names = releaseAssetNames('0.7.0')
    for (const [key, name] of Object.entries(names)) {
      const content = `payload-${key}`
      writeFileSync(join(dir, name), content)
      writeFileSync(join(dir, name + '.sha256'), `${hexSha(content)}  ${name}\n`)
    }
    writeFileSync(join(dir, 'natta.html'), '<!doctype html><title>demo</title>')

    const caskOut = join(dir, 'cask-out', 'natta.rb')
    const latest = await buildReleaseManifest({
      dir,
      version: '0.7.0',
      repo: 'Ahmed-gg-gg/natta',
      caskPath: caskOut,
    })

    assert.equal(latest.version, '0.7.0')
    assert.equal(latest.tag, 'v0.7.0')
    assert.equal(latest.assets['win32-x64-exe'], undefined)
    assert.equal(latest.assets['darwin-arm64-dmg'].sha256, hexSha('payload-darwin-arm64-dmg'))
    assert.equal(latest.assets['standalone-html'].sha256, hexSha('<!doctype html><title>demo</title>'))
    assert.ok(existsSync(join(dir, 'latest.json')))
    assert.ok(existsSync(join(dir, 'latest.json.sha256')))
    assert.ok(existsSync(caskOut))

    const caskText = readFileSync(caskOut, 'utf8')
    assert.match(caskText, /version "0\.7\.0"/)
    assert.doesNotMatch(caskText, /com\.apple\.quarantine/)
    assert.match(caskText, new RegExp(`sha256 "${hexSha('payload-darwin-arm64-dmg')}"`))

    const sums = readFileSync(join(dir, 'SHA256SUMS.txt'), 'utf8')
    assert.match(sums, /Natta-0\.7\.0-mac-arm64\.dmg/)
    assert.match(sums, /latest\.json/)

    // Corrupting a .sha256 sidecar must fail release generation.
    writeFileSync(join(dir, names['win32-x64-installer'] + '.sha256'), `${'0'.repeat(64)}  ${names['win32-x64-installer']}\n`)
    await assert.rejects(() => buildReleaseManifest({ dir, version: '0.7.0' }), /Checksum sidecar mismatch/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
