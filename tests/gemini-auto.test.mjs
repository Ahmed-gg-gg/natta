import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { loadConfig, modelMenu, selectModel } from '../desktop/config.mjs'
import { autoGeminiSend, forgetGeminiModels, nextQuotaDay, usableGeminiModels } from '../desktop/gemini-auto.mjs'
import { planGemini } from '../desktop/gemini-vision.mjs'
import { probeConnection } from '../desktop/probe.mjs'

const can = (name, methods = ['generateContent', 'countTokens']) => ({ name: 'models/' + name, supportedGenerationMethods: methods })
const listed = [can('gemini-2.5-flash'), can('gemini-2.5-flash-001'), can('gemini-4-carbon'), can('gemini-2.5-flash-preview-tts'), can('gemini-3.8-flash'), can('gemini-embedding-2', ['embedContent']),
  can('gemma-4-31b-it'), can('gemini-3.1-flash-image'), can('gemini-3.5-flash-lite'), can('gemini-2.5-pro')]
const image = 'data:image/png;base64,iVBORw0KGgo='
const signal = new AbortController().signal
const provider = selectModel(loadConfig('/dev/null', { GEMINI_API_KEY: 'AIza-test', GEMINI_MODEL: 'auto' }), 'gemini')
const task = { goal: 'افتح يوتيوب', rounds: 1, history: [], memory: [], config: { desktop: true, mode: 'vision' } }
const answer = () => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"actions":[{"name":"done","text":"تمام، فتحت يوتيوب."}]}' }] } }] })
const failure = (code, error = {}) => Response.json({ error: { code, ...error } }, { status: code })

function google(reply, models = listed) {
  const asked = []
  const send = async (target, options) => {
    const { pathname } = new URL(target)
    assert.equal(options.headers['x-goog-api-key'], 'AIza-test')
    assert.equal(target.includes('AIza-test'), false)
    if (pathname === '/v1beta/models') return (asked.push('list'), Response.json({ models }))
    const model = /models\/([^:]+):/.exec(pathname)[1]
    asked.push(model)
    return reply(model, JSON.parse(options.body))
  }
  return { asked, send }
}
beforeEach(() => forgetGeminiModels())

test('only models that can look at the screen are considered, everyday ones first', () => {
  assert.deepEqual(usableGeminiModels(listed), ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'])
  assert.deepEqual(usableGeminiModels([can('gemini-4-carbon'), can('gemini-2.5-pro')]), ['gemini-4-carbon', 'gemini-2.5-pro'])
  // A model that does not exist yet is still found.
  assert.equal(usableGeminiModels([can('gemini-9-flash'), can('gemini-9-pro')])[0], 'gemini-9-flash')
})

test('a key is enough: the best available model answers, and the list is read once', async () => {
  const { asked, send } = google((_model, body) => (assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'LOW' }), answer()))
  const [action] = await planGemini(provider, task, image, signal, send)
  assert.equal(action.text, 'تمام، فتحت يوتيوب.')
  await planGemini(provider, task, image, signal, send)
  assert.deepEqual(asked, ['list', 'gemini-3.8-flash', 'gemini-3.8-flash'])
})

test('when a model reaches its daily limit the next one takes over at once and stays', async () => {
  const daily = failure(429, { message: 'Quota exceeded', details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { retryDelay: '20s' }] })
  const { asked, send } = google((model) => (model === 'gemini-3.8-flash' ? daily.clone() : answer()))
  const started = performance.now()
  await planGemini(provider, task, image, signal, send)
  await planGemini(provider, task, image, signal, send)
  assert.ok(performance.now() - started < 1000, 'no waiting')
  assert.deepEqual(asked, ['list', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash'])
})

test('a model that is busy for a moment gets another chance later', async () => {
  let now = 1_000_000
  let busy = true
  const { asked, send } = google((model) => (model === 'gemini-3.8-flash' && busy ? failure(429, { details: [{ retryDelay: '20s' }] }) : answer()))
  const auto = autoGeminiSend(send, { clock: () => now })
  const ask = () => auto('https://generativelanguage.googleapis.com/v1beta/models/auto:generateContent', { headers: { 'x-goog-api-key': 'AIza-test' }, body: '{"generationConfig":{}}' })
  await ask()
  busy = false
  now += 10_000
  await ask()
  now += 15_000
  await ask()
  assert.deepEqual(asked, ['list', 'gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-2.5-flash', 'gemini-3.8-flash'])
})

test('a model that refuses the thinking setting is asked again without it', async () => {
  const seen = []
  const { send } = google((model, body) => (seen.push([model, Boolean(body.generationConfig.thinkingConfig)]), body.generationConfig.thinkingConfig ? failure(400, { message: 'Thinking level is not supported for this model.' }) : answer()))
  await planGemini(provider, task, image, signal, send)
  assert.deepEqual(seen, [['gemini-3.8-flash', true], ['gemini-3.8-flash', false]])
})

test('a wrong key is reported at once and never tried on every model', async () => {
  const wrong = () => failure(400, { message: 'API key not valid. Please pass a valid API key.', details: [{ reason: 'API_KEY_INVALID' }] })
  let requests = 0
  const send = async () => (requests++, wrong())
  await assert.rejects(planGemini(provider, task, image, signal, send), /HTTP 400/)
  assert.equal(requests, 1)
  assert.equal(await probeConnection({ provider: 'gemini', token: 'AIza-test', model: 'auto' }, { send: async () => wrong() }), 'key')
})

test('the connection test works with only a key', async () => {
  const { asked, send } = google(() => Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"color":"blue"}' }] } }] }))
  assert.equal(await probeConnection({ provider: 'gemini', token: 'AIza-test', model: 'auto' }, { send }), 'vision')
  assert.deepEqual(asked, ['list', 'gemini-3.8-flash'])
})

test('daily limits come back at midnight in Los Angeles', () => {
  assert.equal(new Date(nextQuotaDay(Date.parse('2026-12-28T05:00:00Z'))).toISOString(), '2026-12-28T08:00:00.000Z')
  assert.equal(new Date(nextQuotaDay(Date.parse('2026-07-01T12:30:15Z'))).toISOString(), '2026-07-02T07:00:00.000Z')
})

test('the panel shows a plain name instead of "auto"', () => {
  assert.equal(modelMenu(loadConfig('/dev/null', { GEMINI_API_KEY: 'AIza-test', GEMINI_MODEL: 'auto' })).gemini.model, 'Gemini')
})
