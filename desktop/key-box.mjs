// "عندك كود؟": the keys of one person on all of their computers. They are locked here with a key made from
// the code before they leave, and unlocked here after they come back. The server is a locked box on
// the person's own Cloudflare account: tools/key-box/worker.mjs.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomInt } from 'node:crypto'

// Without 0, O, 1, I and L: nobody should have to guess which one is written there.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const GROUPS = 5
const SIZE = 5

/** Five groups of five. The first leads to the server, the other twenty letters are a hundred bits of secret. */
export const newCode = () => Array.from({ length: GROUPS }, () => Array.from({ length: SIZE }, () => LETTERS[randomInt(LETTERS.length)]).join('')).join('-')

/**
 * The code however it was typed: small letters, spaces, no dashes. People may also choose one of their
 * own, so any letters and digits will do as long as there are enough of them.
 */
export function readCode(text) {
  const plain = String(text ?? '').toUpperCase().replace(/[\s\u200b-\u200f\u202a-\u202e\u2066-\u2069._-]/g, '')
  return /^[A-Z0-9]{16,40}$/.test(plain) ? plain : ''
}
export const showCode = (plain) => plain.match(/.{5}/g)?.join('-') ?? ''

const derive = (code, use) => Buffer.from(hkdfSync('sha256', code, 'natta key box 1', use, 32))
export const tokenOf = (code) => derive(code, 'token').toString('base64url')
export const addressOf = (code) => `https://natta-${code.slice(0, SIZE).toLowerCase()}.pages.dev/box`

export function lock(code, data) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derive(code, 'keys'), nonce)
  return Buffer.concat([nonce, cipher.update(JSON.stringify(data), 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64url')
}
export function unlock(code, box) {
  const bytes = Buffer.from(box, 'base64url')
  const cipher = createDecipheriv('aes-256-gcm', derive(code, 'keys'), bytes.subarray(0, 12))
  cipher.setAuthTag(bytes.subarray(-16))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString('utf8'))
}

/** Every key with the time it was put there or taken out. Whoever was last is right. */
export function merge(mine = {}, theirs = {}) {
  const all = { ...mine }
  for (const [provider, item] of Object.entries(theirs)) if (typeof item?.key === 'string' && Number.isFinite(item.at) && !(all[provider]?.at >= item.at)) all[provider] = { key: item.key, at: item.at }
  return all
}

export class BoxError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

/** @param {{send: typeof fetch, origin?: string}} options `origin` is a stand-in for automated checks */
export function createKeyBox({ send = fetch, origin = '', timeoutMs = 12_000 } = {}) {
  async function call(code, method, body) {
    let response
    try {
      response = await send(origin ? origin + '/box' : addressOf(code), { method, headers: { Authorization: 'Bearer ' + tokenOf(code) }, ...(body && { body }), redirect: 'error', credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    } catch (error) {
      // A name that does not exist is a code with a wrong first group. No network looks different.
      throw new BoxError(/NAME_NOT_RESOLVED|ENOTFOUND|SSL|CERT/i.test(`${error.message} ${error.cause?.code}`) ? 'code' : 'offline')
    }
    if ([401, 403, 404].includes(response.status)) throw new BoxError('code')
    if (!response.ok) throw new BoxError('offline')
    return response
  }
  return {
    /** A picture of an English description, by the person's own server. @returns {Promise<Buffer|null>} */
    async draw(code, description, { signal } = {}) {
      const response = await send((origin || addressOf(code).replace(/\/box$/, '')) + '/draw', { method: 'POST', headers: { Authorization: 'Bearer ' + tokenOf(code), 'Content-Type': 'text/plain; charset=utf-8' }, body: description, redirect: 'error', credentials: 'omit', signal: AbortSignal.any([AbortSignal.timeout(40_000), ...(signal ? [signal] : [])]) })
      return response.ok ? Buffer.from(await response.text(), 'base64') : null
    },
    async read(code) {
      const response = await call(code, 'GET')
      if (response.status === 204) return {}
      try {
        return unlock(code, (await response.text()).trim())
      } catch {
        throw new BoxError('code')
      }
    },
    write: async (code, data) => void (await call(code, 'PUT', lock(code, data))),
  }
}
