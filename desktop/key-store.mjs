// The keys of every connected service, in one file encrypted by the operating system (DPAPI on
// Windows, Keychain on macOS, the keyring on Linux). The main process reads them; no window does.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACCOUNTS, accountsOf, PROVIDERS, providerOf } from './brain.mjs'
import { merge } from './key-box.mjs'
import { keyHint, readKey } from '../src/keys.mjs'

const FILE = 'keys.json'
const digest = (text) => createHash('sha256').update(text).digest('hex')

export function createKeyStore({ safeStorage, directory, platform = process.platform, legacy = () => ({}), now = Date.now }) {
  const file = join(directory, FILE)
  let keys = {}
  // The code for the person's own key server, and when each key was put in or taken out.
  let code = ''
  let times = {}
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
    const payload = JSON.stringify({ ...keys, ...((code || Object.keys(times).length) && { '#': { code, times } }) })
    const sealed = safeStorage.encryptString(JSON.stringify({ payload, checksum: digest(payload) }))
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(file + '.tmp', JSON.stringify({ version: 1, encrypted: sealed.toString('base64') }), { mode: 0o600, flush: true })
    renameSync(file + '.tmp', file)
    unreadable = false
    stored = true
    return true
  }

  const clean = (data) => Object.fromEntries(ACCOUNTS.filter((account) => typeof data?.[account] === 'string' && data[account] && data[account].length <= 400).map((account) => [account, data[account]]))

  let raw = null
  try {
    raw = readFileSync(file, 'utf8')
  } catch {}
  if (raw !== null) {
    try {
      const { payload, checksum } = JSON.parse(safeStorage.decryptString(Buffer.from(JSON.parse(raw).encrypted, 'base64')))
      if (digest(payload) !== checksum) throw Error('damaged')
      const data = JSON.parse(payload)
      keys = clean(data)
      code = typeof data['#']?.code === 'string' ? data['#'].code : ''
      times = Object.fromEntries(Object.entries(data['#']?.times ?? {}).filter(([account, at]) => ACCOUNTS.includes(account) && Number.isFinite(at)))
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
      if (!read.key || !PROVIDERS.includes(providerOf(target)) || providerOf(target) === 'kilo') throw Object.assign(Error('shape'), { code: 'shape' })
      const mine = accountsOf(providerOf(target))
      // The same key twice would only be the same limit twice.
      const place = mine.find((account) => keys[account] === read.key) ?? (target !== providerOf(target) || !keys[target] ? target : mine.find((account) => !keys[account]))
      if (!place) throw Object.assign(Error('full'), { code: 'full' })
      keys = { ...keys, [place]: read.key }
      times = { ...times, [place]: now() }
      let saved = false
      try {
        saved = write()
      } catch {}
      return { provider: providerOf(target), account: place, saved }
    },
    remove(provider) {
      const { [provider]: _, ...rest } = keys
      keys = rest
      times = { ...times, [provider]: now() }
      if (Object.keys(keys).length || code) write()
      else {
        rmSync(file, { force: true })
        stored = false
        unreadable = false
      }
    },
    status: () => ({ stored, unreadable, canPersist: canPersist(), keys: Object.fromEntries(ACCOUNTS.map((account) => [account, keyHint(keys[account])])) }),
    // ---- the same keys on every computer of one person ----
    code: () => code,
    setCode(value) {
      code = value
      try {
        write()
      } catch {}
    },
    /** What goes to the server: also what was taken out, so that it disappears everywhere. */
    bundle: () => Object.fromEntries(ACCOUNTS.filter((account) => keys[account] || times[account]).map((account) => [account, { key: keys[account] ?? '', at: times[account] ?? 1 }])),
    /** Takes over what is newer on the server. @returns {{changed: string[], all: object}} */
    adopt(theirs) {
      const all = merge(this.bundle(), theirs)
      const changed = ACCOUNTS.filter((account) => (all[account]?.key ?? '') !== (keys[account] ?? ''))
      keys = clean(Object.fromEntries(Object.entries(all).map(([account, { key }]) => [account, key])))
      times = Object.fromEntries(Object.entries(all).filter(([account]) => ACCOUNTS.includes(account)).map(([account, { at }]) => [account, at]))
      if (changed.length) try {
        write()
      } catch {}
      // Services that this version does not know yet stay on the server for the one that does.
      const unknown = Object.entries(all).filter(([account]) => !ACCOUNTS.includes(account))
      return { changed, all: { ...Object.fromEntries(unknown), ...this.bundle() } }
    },
  }
}
