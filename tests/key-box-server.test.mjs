// The person's own server: tools/key-box. Here it runs with a made-up storage and made-up models.
import assert from 'node:assert/strict'
import nodeCrypto, { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createKeyBox, newCode, readCode, tokenOf } from '../desktop/key-box.mjs'
import { SERVICES } from '../src/services.mjs'
import { buildPage } from '../tools/key-box/build.mjs'
import worker from '../tools/key-box/worker.mjs'

crypto.subtle.timingSafeEqual ??= (a, b) => nodeCrypto.timingSafeEqual(a, b)
function server(code = readCode(newCode()), run = async () => ({ text: 'نص' })) {
  const store = new Map()
  const env = {
    TOKEN_HASH: createHash('sha256').update(tokenOf(code)).digest('hex'), AI: { run },
    BOX: { get: async (key) => store.get(key)?.value ?? null, put: async (key, value, { metadata } = {}) => void store.set(key, { value, metadata }), getWithMetadata: async (key) => store.get(key) ?? { value: null, metadata: null } },
  }
  const later = []
  const send = async (url, { method = 'GET', body, headers = {} } = {}, address = '1.1.1.1') => worker.fetch(new Request(url, {
    method, headers: { ...headers, 'CF-Connecting-IP': address, ...(body && { 'Content-Length': String(Buffer.byteLength(body)) }) }, ...(body && { body }),
  }), env, { waitUntil: (work) => later.push(work) })
  const mine = { Authorization: 'Bearer ' + tokenOf(code) }
  return { code, store, send, mine, later, at: 'https://natta-x.pages.dev' }
}

test('a code may be a made one or an own one, however it is typed', () => {
  const code = newCode()
  assert.match(code, /^(?:[A-Z2-9]{5}-){4}[A-Z2-9]{5}$/)
  assert.equal(readCode(' ' + code.toLowerCase().replaceAll('-', ' ')), code.replaceAll('-', ''))
  assert.equal(readCode('my own Code 0123456 1Il'), 'MYOWNCODE01234561IL')
  for (const text of ['', 'short1', 'كود بالعربي طويل جدا جدا', 'has!signs$in%it&and*more', 'x'.repeat(41)]) assert.equal(readCode(text), '', text)
})

test('only the code opens it, and it never holds a key that can be read', async () => {
  const it = server()
  const box = createKeyBox({ origin: it.at, send: it.send })
  assert.deepEqual(await box.read(it.code), {})
  await box.write(it.code, { google: { key: 'AIzaSecret', at: 5 } })
  assert.deepEqual(await box.read(it.code), { google: { key: 'AIzaSecret', at: 5 } })
  assert.equal(JSON.stringify([...it.store]).includes('AIzaSecret'), false)
  const other = readCode(newCode())
  await assert.rejects(box.read(other), { code: 'code' })
  await assert.rejects(box.write(other, {}), { code: 'code' })
  for (const [method, path] of [['GET', '/box'], ['PUT', '/page'], ['POST', '/chat/completions'], ['POST', '/hear'], ['POST', '/draw']]) assert.equal((await it.send(it.at + path, { method, ...(method !== 'GET' && { body: 'x' }) })).status, 401, path)
  assert.equal((await it.send(it.at + '/constructor', { headers: it.mine })).status, 404)
})

test('whoever tries many codes is sent away for a while, and nobody else is', async () => {
  const it = server()
  const guess = (address, headers = { Authorization: 'Bearer ' + tokenOf(newCode()) }) => it.send(it.at + '/box', { headers }, address).then(({ status }) => status)
  const tries = []
  for (let i = 0; i < 12; i++) tries.push(await guess('9.9.9.9'))
  assert.deepEqual([...new Set(tries)], [401, 429])
  assert.equal(await guess('9.9.9.9', it.mine), 429)
  assert.equal(await guess('8.8.8.8', it.mine), 204)
})

test('it thinks and listens until its free share of the day is used up', async () => {
  let neurons = 100
  const it = server(undefined, async (model, input) => (input.messages ? { choices: [{ message: { content: '{"ok":1}' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 2, neurons } } : { text: ' افتحي جوجل ' }))
  const ask = (model = 'gemma') => it.send(it.at + '/chat/completions', { method: 'POST', headers: it.mine, body: JSON.stringify({ model, messages: [] }) })
  assert.equal(JSON.parse(await (await ask()).text()).choices[0].message.content, '{"ok":1}')
  assert.equal((await ask('something-else')).status, 400)
  assert.equal(await (await it.send(it.at + '/hear', { method: 'POST', headers: it.mine, body: 'UklGRg==' })).text(), 'افتحي جوجل')
  neurons = 6950
  assert.equal((await ask()).status, 200)
  await Promise.all(it.later)
  const full = await ask()
  assert.deepEqual([full.status, await full.text()], [429, 'day'])
})

test('the page lists the same services as Natta and may only run its own script', async () => {
  const page = buildPage()
  for (const { full, page: link } of Object.values(SERVICES)) assert.ok(page.html.includes(full) && page.html.includes(link), full)
  assert.doesNotMatch(page.html, /\/\* (?:SERVICES|KEYS) \*\/|https?:\/\/[^'"]+\.(?:js|css)|pages\.dev/)
  const it = server()
  assert.equal((await it.send(it.at + '/page', { method: 'PUT', headers: it.mine, body: JSON.stringify({ ...page, script: "'unsafe-inline'" }) })).status, 400)
  assert.equal((await it.send(it.at + '/page', { method: 'PUT', headers: it.mine, body: JSON.stringify(page) })).status, 204)
  const answer = await it.send(it.at + '/')
  assert.equal(await answer.text(), page.html)
  const policy = answer.headers.get('Content-Security-Policy')
  assert.match(policy, /default-src 'none'; script-src 'sha256-[\w+/=]{44}'; style-src 'sha256-[\w+/=]{44}'; connect-src 'self'/)
  const script = /<script[^>]*>([\s\S]*?)<\/script>/.exec(page.html)[1]
  assert.ok(policy.includes(createHash('sha256').update(script).digest('base64')))
})
