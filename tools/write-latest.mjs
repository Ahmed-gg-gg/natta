// Writes latest.json, which installed copies read to find updates. Lists only the installers that exist.
// node tools/write-latest.mjs out owner/repo
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { manifest, sha256 } from './stage-app.mjs'
import { releaseAssetNames } from './release-manifest.mjs'

export async function latestManifest({ dir, base, version }) {
  const assets = {}
  for (const [key, name] of Object.entries(releaseAssetNames(version))) {
    const file = join(dir, name)
    if (!existsSync(file)) continue
    // On a fast computer 2.0.0 closes itself and then does not install the update. It does not know
    // this key, so its button opens `releaseUrl` instead, and the browser downloads the installer.
    // Every later version knows the key, updates by itself and shows people `page`.
    assets[key === 'win32-x64-installer' ? 'win32-x64-setup' : key] = { name, url: `${base}/download/v${version}/${name}`, sha256: await sha256(file), size: statSync(file).size }
  }
  if (!Object.keys(assets).length) throw Error('No installers found in ' + dir)
  const page = `${base}/tag/v${version}`
  return { version, tag: 'v' + version, releaseUrl: assets['win32-x64-setup']?.url ?? page, page, assets }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, repo] = process.argv.slice(2)
  if (!dir || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw Error('Usage: node tools/write-latest.mjs <dir> <owner/repo>')
  const latest = await latestManifest({ dir, base: `https://github.com/${repo}/releases`, version: manifest.version })
  writeFileSync(join(dir, 'latest.json'), JSON.stringify(latest, null, 2) + '\n')
  console.log(Object.keys(latest.assets).join(', '))
}
