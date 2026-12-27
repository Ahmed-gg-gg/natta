// Writes latest.json, which installed copies read to find updates. Lists only the installers that exist.
// node tools/write-latest.mjs out owner/repo
import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { manifest, sha256 } from './stage-app.mjs'
import { releaseAssetNames } from './release-manifest.mjs'

const [dir, repo] = process.argv.slice(2)
if (!dir || !/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw Error('Usage: node tools/write-latest.mjs <dir> <owner/repo>')
const { version } = manifest
const assets = {}
for (const [key, name] of Object.entries(releaseAssetNames(version))) {
  const file = join(dir, name)
  if (existsSync(file))
    assets[key] = { name, url: `https://github.com/${repo}/releases/download/v${version}/${name}`, sha256: await sha256(file), size: statSync(file).size }
}
if (!Object.keys(assets).length) throw Error('No installers found in ' + dir)
writeFileSync(join(dir, 'latest.json'), JSON.stringify({ version, tag: 'v' + version, releaseUrl: `https://github.com/${repo}/releases/tag/v${version}`, assets }, null, 2) + '\n')
console.log(Object.keys(assets).join(', '))
