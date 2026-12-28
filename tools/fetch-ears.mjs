// Downloads the Arabic recognizer that ships with Natta into vendor/ears and checks every file.
// Usage: node tools/fetch-ears.mjs [folder]. Does nothing when the files are already there.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { EARS_ARCHIVE, EARS_FILES, EARS_VAD } from '../src/ears-pack.mjs'

const digest = async (file) => {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

export async function checkEars(folder) {
  for (const [name, [size, sha256]] of Object.entries(EARS_FILES)) {
    const file = join(folder, name)
    if (lstatSync(file, { throwIfNoEntry: false })?.size !== size || (await digest(file)) !== sha256) return false
  }
  return true
}

async function download({ url, sha256 }, file) {
  for (let left = 3; ; left--) {
    try {
      // curl follows the proxy settings of the machine. Node does not on its own.
      if (existsSync('/usr/bin/curl')) execFileSync('/usr/bin/curl', ['-fsSL', '--retry', '3', '-o', file, url], { stdio: 'inherit' })
      else {
        const response = await fetch(url)
        if (!response.ok) throw Error('HTTP ' + response.status)
        await pipeline(Readable.fromWeb(response.body), createWriteStream(file))
      }
      if ((await digest(file)) !== sha256) throw Error('Checksum does not match: ' + url)
      return
    } catch (error) {
      if (left <= 1) throw error
    }
  }
}

export async function fetchEars(folder) {
  if (await checkEars(folder)) return false
  const temp = mkdtempSync(join(tmpdir(), 'natta-ears-'))
  try {
    const archive = join(temp, 'ears.tar.bz2')
    await Promise.all([download(EARS_ARCHIVE, archive), download(EARS_VAD, join(temp, 'silero_vad.onnx'))])
    execFileSync('tar', ['-xjf', archive, '-C', temp], { stdio: 'inherit' })
    mkdirSync(folder, { recursive: true })
    for (const name of Object.keys(EARS_FILES)) copyFileSync(join(temp, name === 'silero_vad.onnx' ? '' : EARS_ARCHIVE.folder, name), join(folder, name))
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
  if (!(await checkEars(folder))) throw Error('The recognizer files are not what was expected.')
  return true
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const folder = resolve(process.argv[2] ?? fileURLToPath(new URL('../vendor/ears', import.meta.url)))
  console.log((await fetchEars(folder)) ? 'Downloaded to ' + folder : 'Already complete: ' + folder)
}
