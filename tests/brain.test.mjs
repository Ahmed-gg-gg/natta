import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BrainError, classify, createBrain, parseAnswer } from '../desktop/brain.mjs'

const can = (name) => ({ name: 'models/' + name, supportedGenerationMethods: ['generateContent'] })
const MODELS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'].map(can)
const image = 'data:image/png;base64,iVBORw0KGgo='
const KEYS = { google: 'AIzaTestGoogleKey', deepseek: 'sk-deepseek-test', openrouter: 'sk-or-v1-test' }
const MORE = { groq: 'gsk_test', nvidia: 'nvapi-test' }
const googleSays = (value) => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'hmm', thought: true }, { text: JSON.stringify(value) }] } }] })
const chatSays = (value) => Response.json({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(value) } }] })
const refuse = (status, error = {}, headers = {}) => Response.json({ error: { code: status, ...error } }, { status, headers })
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal?.addEventListener('abort', () => (clearTimeout(timer), reject(signal.reason)), { once: true })
})

// Speaks like the three real services. `reply` decides what each model does.
function world(reply, { keys = KEYS, models = MODELS, waits = [40, 30], ...options } = {}) {
  const asked = []
  const bodies = []
  const send = async (target, init) => {
    const url = new URL(target)
    const provider = { 'generativelanguage.googleapis.com': 'google', 'api.deepseek.com': 'deepseek', 'openrouter.ai': 'openrouter', 'api.groq.com': 'groq', 'integrate.api.nvidia.com': 'nvidia' }[url.hostname]
    const key = provider === 'google' ? init.headers['x-goog-api-key'] : init.headers.Authorization.replace('Bearer ', '')
    assert.equal(key, keys[provider], 'each key only ever goes to its own service')
    assert.equal(target.includes(key), false, 'a key never appears in an address')
    assert.equal(init.redirect, 'error')
    if (url.pathname === '/v1beta/models') return (await reply?.('list', {}, init.signal)) ?? Response.json({ models })
    if (url.pathname === '/user/balance') return (await reply?.('balance', {}, init.signal)) ?? Response.json({ is_available: true })
    if (url.pathname === '/api/v1/key') return (await reply?.('key', {}, init.signal)) ?? Response.json({ data: { limit_remaining: 5 } })
    if (/\/v1\/models$/.test(url.pathname)) return (await reply?.('list ' + provider, {}, init.signal)) ?? Response.json({ data: [{ id: 'openai/gpt-oss-120b' }, { id: 'whisper-large-v3-turbo' }, { id: 'qwen/qwen3.8-27b' }, { id: 'z-ai/glm-5.3-flash' }, { id: 'nvidia/embed' }] })
    if (init.body instanceof FormData) return (await reply?.(init.body.get('model'), init.body, init.signal)) ?? Response.json({ text: ' يا نطة افتحي جوجل ' })
    const body = JSON.parse(init.body)
    const model = provider === 'google' ? /models\/([^:]+):/.exec(url.pathname)[1] : body.model
    asked.push(model)
    bodies.push({ model, body })
    return (await reply?.(model, body, init.signal)) ?? (provider === 'google' ? googleSays({ from: model }) : chatSays({ from: model }))
  }
  let stored = null
  const brain = createBrain({ getKey: (provider) => keys[provider] ?? '', send, patience: { quick: waits, see: waits, strong: waits, hear: waits, think: waits }, load: () => stored, save: (data) => (stored = structuredClone(data)), ...options })
  return { brain, asked, bodies, stored: () => stored }
}
const see = { system: 'JSON', text: 'go', image }

test('a quick Google model answers and nothing else is asked', async () => {
  const { brain, asked, bodies } = world()
  const { value, provider } = await brain.ask(see)
  assert.deepEqual(value, { from: 'gemini-3.5-flash-lite' })
  assert.equal(provider, 'google')
  assert.deepEqual(asked, ['gemini-3.5-flash-lite'])
  assert.deepEqual(bodies[0].body.generationConfig.thinkingConfig, { thinkingLevel: 'LOW' })
  assert.equal(brain.status().google.state, 'ok')
})

test('a model that hangs does not hold anything up: the next one is asked alongside it and wins', async () => {
  const { brain, asked } = world((model, _body, signal) => (model === 'gemini-3.5-flash-lite' ? wait(5000, signal) : undefined))
  const started = performance.now()
  const { value } = await brain.ask(see)
  assert.deepEqual(value, { from: 'gemini-3.1-flash-lite' })
  assert.ok(performance.now() - started < 1000)
  assert.deepEqual(asked, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
})

test('the failure from the video: Google holds requests for half a minute and then says 503', async () => {
  const { brain } = world((model, _body, signal) => (model.startsWith('gemini') ? wait(400, signal).then(() => refuse(503, { status: 'UNAVAILABLE', message: 'The model is overloaded.' })) : undefined))
  const started = performance.now()
  const { value } = await brain.ask(see)
  assert.deepEqual(value, { from: 'deepseek-flash' })
  assert.ok(performance.now() - started < 390, 'another provider answered before Google even refused')
})

test('a slow model is started later the next time', async () => {
  let clock = 1_000_000
  const { brain, asked } = world(async (model, _body, signal) => {
    if (model !== 'gemini-3.5-flash-lite') return undefined
    clock += 9000
    return wait(5000, signal)
  }, { now: () => clock })
  await brain.ask(see)
  asked.length = 0
  await brain.ask(see)
  assert.deepEqual(asked, ['gemini-3.1-flash-lite'])
})

test('a daily limit moves on at once, without waiting, and stays moved on', async () => {
  const daily = () => refuse(429, { message: 'Quota exceeded', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { retryDelay: '20s' }] })
  const { brain, asked, stored } = world((model) => (model === 'gemini-3.5-flash-lite' ? daily() : undefined))
  await brain.ask(see)
  await brain.ask(see)
  assert.deepEqual(asked, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.1-flash-lite'])
  assert.ok(stored().google.paused['google/gemini-3.5-flash-lite'] > Date.now())
  assert.equal(JSON.stringify(stored()).includes('Test'), false, 'what is remembered never contains a key')
})

test('OpenRouter chooses the model itself, and its free router takes over without credit', async () => {
  const { brain, asked, bodies } = world((model) => (model === 'openrouter/auto' ? refuse(402, { message: 'Insufficient credits' }) : undefined), { keys: { openrouter: KEYS.openrouter } })
  assert.deepEqual((await brain.ask(see)).value, { from: 'openrouter/free' })
  assert.deepEqual((await brain.ask(see)).value, { from: 'openrouter/free' })
  assert.deepEqual(asked, ['openrouter/auto', 'openrouter/free', 'openrouter/free'])
  assert.equal(bodies[0].body.models, undefined)
})

test('all three together: when Google and DeepSeek are out, OpenRouter answers', async () => {
  const { brain } = world((model) => (model.startsWith('gemini') ? refuse(503) : model === 'deepseek-flash' ? refuse(402, { message: 'Insufficient Balance' }) : undefined))
  assert.equal((await brain.ask(see)).route, 'openrouter/auto')
  const status = brain.status()
  assert.equal(status.deepseek.state, 'credit')
  assert.equal(status.openrouter.state, 'ok')
})

test('a wrong key is only reported for its own provider and does not stop the others', async () => {
  const { brain, asked } = world((model) => (model === 'list' ? refuse(400, { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] }) : undefined))
  assert.equal((await brain.ask(see)).provider, 'deepseek')
  assert.equal(brain.status().google.state, 'key')
  assert.deepEqual(asked, ['deepseek-flash'])
})

test('optional settings a model does not know are dropped for that model only', async () => {
  const { brain, bodies } = world((model, body) => {
    if (model === 'gemini-3.5-flash-lite' && body.generationConfig.thinkingConfig) return refuse(400, { message: 'Thinking level is not supported for this model.' })
    if (model === 'openrouter/auto' && body.reasoning) return refuse(400, { message: 'Unsupported parameter: reasoning' })
    return undefined
  })
  await brain.ask(see)
  await brain.ask(see)
  assert.deepEqual(bodies.map(({ body }) => body.generationConfig.thinkingConfig ?? null), [{ thinkingLevel: 'LOW' }, null, null])
  const other = world((_model, body) => (body.reasoning ? refuse(400, { message: 'Unsupported parameter: reasoning' }) : undefined), { keys: { openrouter: KEYS.openrouter } })
  await other.brain.ask(see)
  await other.brain.ask(see)
  assert.deepEqual(other.bodies.map(({ body }) => 'reasoning' in body), [true, false, false])
})

test('an answer that is not usable counts as no answer', async () => {
  const { brain, asked } = world((model) => (model === 'gemini-3.5-flash-lite' ? Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Sure! I will click it.' }] } }] })
    : model === 'gemini-3.1-flash-lite' ? Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"a":' }] } }] }) : undefined))
  assert.deepEqual((await brain.ask(see)).value, { from: 'gemini-3.8-flash' })
  assert.deepEqual(asked, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'])
})

test('when nothing works the reason names something true about every provider', async () => {
  const { brain } = world((model) => (model === 'list' ? undefined : model.startsWith('gemini') ? refuse(503) : refuse(402)))
  await assert.rejects(brain.ask(see), (error) => {
    assert.ok(error instanceof BrainError)
    assert.equal(error.code, 'busy')
    assert.deepEqual([...new Set(error.failures.map(({ provider, code }) => provider + ':' + code))].sort(), ['deepseek:credit', 'google:busy', 'openrouter:credit'])
    return true
  })
  await assert.rejects(createBrain({ getKey: () => '' }).ask(see), { code: 'no-key' })
  const offline = createBrain({ getKey: (p) => KEYS[p], send: async () => { throw Object.assign(TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }) }, patience: { see: [20, 20] } })
  await assert.rejects(offline.ask(see), { code: 'offline' })
})

test('stopping stops every request at once', async () => {
  const seen = []
  const { brain } = world((model, _body, signal) => {
    seen.push(signal)
    return model === 'list' ? undefined : wait(5000, signal)
  })
  const controller = new AbortController()
  const pending = brain.ask(see, { signal: controller.signal })
  await wait(90)
  controller.abort(Error('stop'))
  await assert.rejects(pending, /stop/)
  assert.ok(seen.length >= 3)
  assert.ok(seen.slice(1).every((signal) => signal.aborted))
})

test('spoken words go to a small Google model, never to DeepSeek, which cannot hear', async () => {
  const { brain, asked, bodies } = world()
  await brain.ask({ system: 'JSON', text: 'write it down', audio: 'UklGRg==', quick: true })
  assert.deepEqual(asked, ['gemini-3.5-flash-lite'])
  assert.deepEqual(bodies[0].body.contents[0].parts[1], { inlineData: { mimeType: 'audio/wav', data: 'UklGRg==' } })
  const routes = await brain.routes('hear')
  assert.equal(routes.some(({ provider }) => provider === 'deepseek'), false)
  assert.equal(routes.some(({ id }) => id === 'openrouter/free'), false)
})

test('checking a key: right and ready, right but busy, and wrong are three different answers', async () => {
  const fine = world((model) => (model.startsWith('gemini') ? googleSays({ color: 'blue' }) : model === 'list' || model === 'key' || model === 'balance' ? undefined : chatSays({ color: 'blue' })))
  for (const provider of ['google', 'deepseek', 'openrouter']) {
    const result = await fine.brain.check(provider, { image })
    assert.deepEqual([result.ok, result.ready, result.code], [true, true, 'ok'], provider)
  }
  const busy = world((model) => (model.startsWith('gemini') ? refuse(503) : undefined))
  assert.deepEqual(await busy.brain.check('google', { image }), { ok: true, ready: false, code: 'busy' })
  const wrong = world((model) => (['key', 'balance'].includes(model) ? refuse(401, { message: 'No auth credentials found' }) : model === 'list' ? refuse(400, { message: 'API key not valid.' }) : undefined))
  for (const provider of ['google', 'deepseek', 'openrouter']) assert.deepEqual(await wrong.brain.check(provider, { image }), { ok: false, ready: false, code: 'key' }, provider)
  assert.deepEqual(wrong.asked, [], 'a wrong key costs no model request')
  const poor = world((model) => (model === 'balance' ? Response.json({ is_available: false }) : undefined))
  assert.deepEqual(await poor.brain.check('deepseek', { image }), { ok: true, ready: false, code: 'credit' })
})

test('what refusals mean', () => {
  const read = (provider, status, error, headers) => {
    const { code, scope } = classify(provider, status, JSON.stringify({ error }), { now: 0, headers })
    return code + '/' + scope
  }
  assert.equal(read('google', 400, { message: 'User location is not supported for the API use.' }), 'region/provider')
  assert.equal(read('google', 403, { message: 'Requests to this API are blocked.', details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] }), 'blocked-key/provider')
  assert.equal(read('google', 429, { message: 'Quota exceeded, limit: 0, model: gemini-4-carbon' }), 'not-free/route')
  assert.equal(read('google', 429, { message: 'slow down' }), 'quota/route')
  assert.equal(read('openrouter', 402, { message: 'Insufficient credits' }), 'credit/route')
  assert.equal(read('openrouter', 429, { message: 'Rate limit exceeded: free-models-per-day' }), 'quota-day/route')
  assert.equal(read('deepseek', 402, { message: 'Insufficient Balance' }), 'credit/provider')
  assert.equal(read('deepseek', 503, {}), 'busy/route')
  assert.equal(classify('google', 502, '<html>bad gateway</html>').code, 'busy')
})

test('an answer wrapped in words or a code fence is still read', () => {
  assert.deepEqual(parseAnswer('```json\n{"a":1}\n```'), { a: 1 })
  assert.deepEqual(parseAnswer('Here you go: {"a":{"b":2}} done'), { a: { b: 2 } })
  assert.throws(() => parseAnswer('no'), { code: 'invalid' })
})

test('a model that lost against a later one is asked after it from then on', async () => {
  let time = 1_000_000
  const { brain, asked } = world((model, _body, signal) => (model === 'gemini-3.5-flash-lite' ? (time += 3000, wait(5000, signal)) : (time += 400, undefined)), { now: () => time })
  await brain.ask(see)
  assert.deepEqual(asked, ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
  asked.length = 0
  await brain.ask(see)
  assert.deepEqual(asked, ['gemini-3.1-flash-lite'], 'the fast one goes first and nobody waits for the slow one')
})

test('help for a model that is usually quick arrives earlier than for an unknown one', async () => {
  let calls = 0
  const { brain, asked } = world((model, _body, signal) => (model === 'gemini-3.5-flash-lite' && ++calls > 1 ? wait(5000, signal) : undefined), { waits: [600, 600] })
  await brain.ask(see)
  const started = performance.now()
  await brain.ask(see)
  const ms = performance.now() - started
  assert.ok(ms < 450, `waited ${ms} ms although this model answers at once on other days`)
  assert.deepEqual(asked, ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'])
})

test('a DeepSeek account without credit is not asked again for a while', async () => {
  const { brain, asked } = world((model) => (model === 'balance' ? Response.json({ is_available: false }) : undefined), { keys: { deepseek: KEYS.deepseek, openrouter: KEYS.openrouter } })
  assert.deepEqual(await brain.check('deepseek'), { ok: true, ready: false, code: 'credit' })
  await brain.ask(see)
  assert.deepEqual(asked, ['openrouter/auto'])
  assert.equal(brain.status().deepseek.state, 'credit')
})

test('a decision goes to the quickest service, a failed step to the strongest model', async () => {
  const { brain } = world(null, { keys: { ...KEYS, ...MORE } })
  await brain.warm()
  const names = async (kind, options) => (await brain.routes(kind, options)).map(({ id }) => id)
  assert.deepEqual((await names('quick')).slice(0, 3), ['groq/openai/gpt-oss-120b', 'groq/qwen/qwen3.8-27b', 'google/gemini-3.5-flash-lite'])
  assert.equal((await names('see'))[0], 'google/gemini-3.5-flash-lite')
  assert.equal((await names('see')).includes('groq/openai/gpt-oss-120b'), false, 'a model without eyes is never shown a picture')
  assert.equal((await names('strong'))[0], 'google/gemini-helium')
  assert.equal((await names('think', { size: 30_000 })).some((id) => id.startsWith('groq')), false, 'one question may not be longer than a minute of the key')
  assert.equal((await names('quick')).some((id) => id.includes('embed')), false)
})

test('Gemma answers on the same Google key when Gemini is out of its free limit', async () => {
  const { brain, bodies } = world((model) => (model.startsWith('gemini') ? refuse(429, { message: 'Quota exceeded', details: [{ violations: [{ quotaId: 'RequestsPerDay' }] }] }) : undefined), { keys: { google: KEYS.google }, models: [...MODELS, can('gemma-4-26b-a4b-it'), can('gemma-4-31b-it'), can('gemma-3-4b-it')] })
  assert.deepEqual((await brain.ask(see)).value, { from: 'gemma-4-31b-it' })
  const { body } = bodies.at(-1)
  assert.deepEqual([body.systemInstruction, body.generationConfig.responseMimeType, body.contents[0].parts[0].text], [undefined, undefined, 'JSON\n\ngo'])
})

test('a service that hangs does not take up every place', async () => {
  const { brain, asked } = world((model, _body, signal) => (model.startsWith('gemini') ? wait(5000, signal) : undefined), { keys: { google: KEYS.google, openrouter: KEYS.openrouter } })
  assert.equal((await brain.ask(see)).provider, 'openrouter')
  assert.equal(asked.length, 3)
})

test('refusals of the newer services: a wrong key, a full day, a question that is too long', async () => {
  assert.equal(classify('groq', 401, '{"error":{"message":"Invalid API Key","code":"invalid_api_key"}}').code, 'key')
  assert.equal(classify('nvidia', 403, '{"status":403,"title":"Forbidden","detail":"Authorization failed"}').code, 'key')
  assert.equal(classify('groq', 429, '{"error":{"message":"Rate limit reached for model x on requests per day (RPD): Limit 100"}}').code, 'quota-day')
  assert.equal(classify('groq', 413, '{"error":{"message":"Request too large for model x on tokens per minute (TPM)"}}').code, 'large')
  const { brain } = world((model, body) => (body.chat_template_kwargs ? refuse(400, { message: 'Extra inputs are not permitted' }) : undefined), { keys: { nvidia: MORE.nvidia } })
  assert.equal((await brain.ask({ system: 'JSON', text: 'go' }, { kind: 'quick' })).provider, 'nvidia', 'asked again without the extras')
})

test('Groq writes down speech, and says nothing when it is not connected', async () => {
  const { brain } = world(null, { keys: MORE })
  assert.equal(await brain.transcribe(new Uint8Array(44), { hint: 'يا نطة' }), 'يا نطة افتحي جوجل')
  assert.equal(await world().brain.transcribe(new Uint8Array(44)), null)
})
