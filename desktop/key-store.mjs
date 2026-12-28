// The keys of every connected service, in one file encrypted by the operating system (DPAPI on
// Windows, Keychain on macOS, the keyring on Linux). The main process reads them; no window does.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROVIDERS } from './brain.mjs'
import { keyHint, readKey } from '../src/keys.mjs'

const FILE = 'keys.json'
const digest = (text) => createHash('sha256').update(text).digest('hex')

export function createKeyStore({ safeStorage, directory, platform = process.platform, legacy = () => ({}) }) {
  const file = join(directory, FILE)
  let keys = {}
  let unreadable = false
  let stored = false

  function canPersist() {
    try {
      if (!safeStorage?.isEncryptionAvailable()) return false
      return platform !== 'linux' || !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend?.() ?? 'unknown')
    } catch {
      return false
    }
  }

  function write() {
    if (!canPersist()) {
      stored = false
      return false
    }
    const payload = JSON.stringify(keys)
    const sealed = safeStorage.encryptString(JSON.stringify({ payload, checksum: digest(payload) }))
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(file + '.tmp', JSON.stringify({ version: 1, encrypted: sealed.toString('base64') }), { mode: 0o600, flush: true })
    renameSync(file + '.tmp', file)
    unreadable = false
    stored = true
    return true
  }

  const clean = (data) => Object.fromEntries(PROVIDERS.filter((provider) => typeof data?.[provider] === 'string' && data[provider]).map((provider) => [provider, data[provider]]))

  let raw = null
  try {
    raw = readFileSync(file, 'utf8')
  } catch {}
  if (raw !== null) {
    try {
      const { payload, checksum } = JSON.parse(safeStorage.decryptString(Buffer.from(JSON.parse(raw).encrypted, 'base64')))
      if (digest(payload) !== checksum) throw Error('damaged')
      keys = clean(JSON.parse(payload))
      stored = true
    } catch {
      // Another Windows account or a damaged file. Ask for the keys again instead of failing.
      unreadable = true
    }
  } else {
    // Keys entered in versions before 2.0 move over once.
    const old = clean(legacy())
    if (Object.keys(old).length) {
      keys = old
      try {
        write()
      } catch {}
    }
  }

  return {
    get: (provider) => keys[provider] ?? '',
    /** @returns {{provider: string, saved: boolean}} where the key went and whether it survives a restart. */
    set(provider, pasted) {
      const read = readKey(pasted)
      if (read.other) throw Object.assign(Error('other'), { code: 'other', other: read.other })
      const target = read.provider ?? provider
      if (!read.key || !PROVIDERS.includes(target)) throw Object.assign(Error('shape'), { code: 'shape' })
      keys = { ...keys, [target]: read.key }
      let saved = false
      try {
        saved = write()
      } catch {}
      return { provider: target, saved }
    },
    remove(provider) {
      const { [provider]: _, ...rest } = keys
      keys = rest
      if (Object.keys(keys).length) write()
      else {
        rmSync(file, { force: true })
        stored = false
        unreadable = false
      }
    },
    status: () => ({ stored, unreadable, canPersist: canPersist(), keys: Object.fromEntries(PROVIDERS.map((provider) => [provider, keyHint(keys[provider])])) }),
  }
}
