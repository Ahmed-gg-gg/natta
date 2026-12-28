import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createKeyBox, newCode, readCode, showCode, tokenOf } from '../desktop/key-box.mjs'
import { createKeyStore } from '../desktop/key-store.mjs'
import { keyHint, readKey } from '../src/keys.mjs'

const GOOGLE = 'AIza' + 'SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q'
const GROQ = 'gsk_' + 'a1B2c3D4'.repeat(6)
const ROUTER = 'sk-or-v1-' + '0123456789abcdef'.repeat(4)

test('a pasted key is recognised with everything that comes along with it', () => {
  const cases = {
    [GOOGLE]: 'google', ['  "' + GOOGLE + '"\n']: 'google', ['GEMINI_API_KEY=' + GOOGLE]: 'google', ['\u200f' + GOOGLE + '\u200e']: 'google', ['AQ.' + 'Ab8RN6'.repeat(6)]: 'google',
    [GROQ]: 'groq', ['Bearer ' + GROQ]: 'groq', [ROUTER]: 'openrouter', ['key: ' + ROUTER + ';']: 'openrouter',
  }
  for (const [pasted, provider] of Object.entries(cases)) {
    const read = readKey(pasted)
    assert.equal(read.provider, provider, pasted)
    assert.match(read.key, /^[\x21-\x7e]+$/)
    assert.doesNotMatch(read.key, /["'; ]|KEY=/)
  }
  // Services change the shape of their keys. An unknown one is tried where it was pasted.
  assert.deepEqual(readKey('sk-ab12cd34ef56ab12cd34ef56'), { key: 'sk-ab12cd34ef56ab12cd34ef56', provider: null, other: null })
})

test('keys of other services and things that are no key are told apart', () => {
  for (const [pasted, other] of Object.entries({ ['sk-proj-' + 'a'.repeat(40)]: 'OpenAI', ['sk-ant-api03-' + 'a'.repeat(40)]: 'Claude', ['xai-' + 'a'.repeat(40)]: 'xAI' })) assert.equal(readKey(pasted).other, other)
  for (const pasted of ['', '   ', 'مفتاح', 'hello world this is not a key', 'short', null, undefined]) assert.equal(readKey(pasted).key, '', String(pasted))
  assert.equal(keyHint(GOOGLE), '•••• ' + GOOGLE.slice(-4))
  assert.equal(keyHint(''), '')
})

/** Like DPAPI: what one account seals, another cannot open. */
const vault = (secret = 7, available = true) => ({
  isEncryptionAvailable: () => available,
  getSelectedStorageBackend: () => 'gnome_libsecret',
  encryptString: (text) => Buffer.from(text).map((byte) => byte ^ secret),
  decryptString: (sealed) => {
    const text = Buffer.from(sealed).map((byte) => byte ^ secret).toString()
    if (!text.startsWith('{"payload"')) throw Error('Error while decrypting the ciphertext')
    return text
  },
})
function folder(t) {
  const directory = mkdtempSync(join(tmpdir(), 'natta-keys-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

test('three keys live side by side, survive a restart and are never written in the open', (t) => {
  const directory = folder(t)
  const store = createKeyStore({ safeStorage: vault(), directory })
  assert.deepEqual(store.set('google', GOOGLE), { provider: 'google', account: 'google', saved: true })
  // Pasted into the wrong box: it goes where it belongs.
  assert.deepEqual(store.set('groq', ROUTER), { provider: 'openrouter', account: 'openrouter', saved: true })
  assert.deepEqual(store.set('groq', GROQ), { provider: 'groq', account: 'groq', saved: true })
  const file = readFileSync(join(directory, 'keys.json'), 'utf8')
  for (const key of [GOOGLE, GROQ, ROUTER]) assert.equal(file.includes(key), false)
  const again = createKeyStore({ safeStorage: vault(), directory })
  assert.deepEqual([again.get('google'), again.get('groq'), again.get('openrouter')], [GOOGLE, GROQ, ROUTER])
  again.remove('google')
  assert.equal(createKeyStore({ safeStorage: vault(), directory }).get('google'), '')
  assert.equal(JSON.stringify(again.status()).includes(GROQ), false, 'the interface only ever gets the last characters')
})

test('a wrong paste changes nothing and says what it was', (t) => {
  const store = createKeyStore({ safeStorage: vault(), directory: folder(t) })
  store.set('google', GOOGLE)
  assert.throws(() => store.set('google', 'sk-proj-' + 'a'.repeat(40)), { code: 'other', other: 'OpenAI' })
  assert.throws(() => store.set('google', 'not a key'), { code: 'shape' })
  assert.equal(store.get('google'), GOOGLE)
})

test('a file from another account or a damaged one asks for the keys again', (t) => {
  const directory = folder(t)
  createKeyStore({ safeStorage: vault(7), directory }).set('google', GOOGLE)
  const other = createKeyStore({ safeStorage: vault(9), directory })
  assert.equal(other.get('google'), '')
  assert.equal(other.status().unreadable, true)
  other.set('google', GOOGLE)
  assert.equal(other.status().unreadable, false)
  writeFileSync(join(directory, 'keys.json'), '{"version":1,"encr')
  assert.equal(createKeyStore({ safeStorage: vault(9), directory }).status().unreadable, true)
})

test('without encryption a key works until Natta closes and never touches the disk', (t) => {
  const directory = folder(t)
  const store = createKeyStore({ safeStorage: vault(7, false), directory })
  assert.deepEqual(store.set('google', GOOGLE), { provider: 'google', account: 'google', saved: false })
  assert.equal(store.get('google'), GOOGLE)
  assert.throws(() => readFileSync(join(directory, 'keys.json')))
  const plain = createKeyStore({ safeStorage: { ...vault(), getSelectedStorageBackend: () => 'basic_text' }, directory, platform: 'linux' })
  assert.equal(plain.status().canPersist, false)
})

test('keys from versions before 2.0 move over once', (t) => {
  const directory = folder(t)
  const store = createKeyStore({ safeStorage: vault(), directory, legacy: () => ({ google: GOOGLE, openrouter: '' }) })
  assert.equal(store.get('google'), GOOGLE)
  const later = createKeyStore({ safeStorage: vault(), directory, legacy: () => ({ google: 'AIza-old', openrouter: ROUTER }) })
  assert.equal(later.get('google'), GOOGLE)
  assert.equal(later.get('openrouter'), '')
})

test('up to three keys for one service, and the same key only once', () => {
  const directory = mkdtempSync(join(tmpdir(), 'natta-three-'))
  try {
    const make = () => createKeyStore({ safeStorage: vault(), directory, platform: 'win32' })
    const store = make()
    const key = (letter) => 'gsk_' + letter.repeat(30)
    assert.deepEqual(['a', 'b', 'b', 'c'].map((letter) => store.set('groq', key(letter)).account), ['groq', 'groq:2', 'groq:2', 'groq:3'])
    assert.throws(() => store.set('groq', key('d')), { code: 'full' })
    store.remove('groq:2')
    assert.equal(store.set('groq', key('e')).account, 'groq:2')
    assert.deepEqual([make().get('groq'), make().get('groq:2')], [key('a'), key('e')])
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('one code: the keys of one computer appear on the other, and what was taken out disappears there', async () => {
  const code = readCode(newCode())
  assert.equal(readCode(' ' + showCode(code).toLowerCase().replaceAll('-', ' ')), code)
  assert.equal(readCode('ABCDE-ABCDE-ABCDE-ABCDE-ABCD0'), '', 'a zero is never part of a code')
  let held = null
  const seen = []
  const server = async (url, { method, headers, body }) => {
    seen.push(JSON.stringify([url, headers, body]))
    if (headers.Authorization !== 'Bearer ' + tokenOf(code)) return new Response(null, { status: 401 })
    if (method === 'PUT') return (held = body, new Response(null, { status: 204 }))
    return held ? new Response(held) : new Response(null, { status: 204 })
  }
  const box = createKeyBox({ send: server })
  const [desk, laptop] = ['desk', 'laptop'].map((name) => mkdtempSync(join(tmpdir(), `natta-${name}-`)))
  try {
    let time = 1000
    const store = (directory) => createKeyStore({ safeStorage: vault(), directory, platform: 'win32', now: () => ++time })
    const sync = async (one) => {
      const { changed, all } = one.adopt(await box.read(code))
      await box.write(code, all)
      return changed
    }
    const mine = store(desk)
    mine.set('google', GOOGLE)
    mine.setCode(code)
    await sync(mine)
    const other = store(laptop)
    assert.deepEqual(await sync(other), ['google'])
    assert.equal(other.get('google'), GOOGLE)
    other.remove('google')
    await sync(other)
    assert.deepEqual(await sync(mine), ['google'])
    assert.equal(mine.get('google'), '')
    assert.equal(store(desk).code(), code, 'the code survives a restart')
    await assert.rejects(box.read(readCode(newCode())), { code: 'code' })
    assert.equal(seen.some((text) => text.includes(GOOGLE) || text.includes(code)), false, 'neither a key nor the code ever leaves the computer')
  } finally {
    for (const directory of [desk, laptop]) rmSync(directory, { recursive: true, force: true })
  }
})
