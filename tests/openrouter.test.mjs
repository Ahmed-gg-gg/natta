import assert from 'node:assert/strict'
import test from 'node:test'
import { planChatVision } from '../desktop/chat-vision.mjs'
import { loadConfig, selectModel } from '../desktop/config.mjs'
import { probeConnection } from '../desktop/probe.mjs'
import { DEFAULT_OPENROUTER_MODEL } from '../src/openai-models.mjs'
import { arabicCopy } from '../ui/ar-copy.mjs'

const image = 'data:image/png;base64,iVBORw0KGgo='
const provider = selectModel(loadConfig('/dev/null', { OPENROUTER_API_KEY: 'or-test-key' }), 'chat')
const task = (extra = {}) => ({ goal: 'افتح يوتيوب', rounds: 1, history: [], memory: [], config: { desktop: true, mode: 'vision' }, ...extra })
const signal = new AbortController().signal
const reply = (content, finish_reason = 'stop') => Response.json({ choices: [{ finish_reason, message: { role: 'assistant', content } }] })
const done = '{"actions":[{"name":"done","text":"تمام، فتحت يوتيوب.","outcome":"success"}]}'

test('OpenRouter gets room to think, little thinking and JSON', async () => {
  let sent
  const [action] = await planChatVision(provider, task(), image, signal, async (url, options) => {
    sent = { url: String(url), headers: options.headers, body: JSON.parse(options.body) }
    return reply(done)
  })
  assert.equal(action.outcome, 'success')
  assert.equal(sent.url, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(sent.headers.Authorization, 'Bearer or-test-key')
  assert.equal(sent.body.model, DEFAULT_OPENROUTER_MODEL)
  assert.deepEqual(sent.body.reasoning, { effort: 'low' })
  assert.deepEqual(sent.body.response_format, { type: 'json_object' })
  assert.equal(sent.body.max_tokens, 4096)
})

test('a stream with keep-alive comments, thinking and a usage packet still gives the action', async () => {
  const packet = (value) => 'data: ' + JSON.stringify(value) + '\n\n'
  const delta = (value, finish_reason = null) => packet({ choices: [{ index: 0, delta: value, finish_reason }] })
  const usage = { prompt_tokens: 10, completion_tokens: 5 }
  for (const last of [{ choices: [], usage }, { choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }], usage }]) {
    const body = ': OPENROUTER PROCESSING\n\n' + delta({ role: 'assistant', content: '', reasoning: 'أفتح الموقع' }) + ': OPENROUTER PROCESSING\n\n' +
      delta({ content: '{"actions":[{"name":"openUrl",' }) + delta({ content: '"url":"https://www.youtube.com/"}]}' }) + delta({ content: '' }, 'stop') + packet(last) + 'data: [DONE]\n\n'
    const streamed = []
    const request = task({ config: { desktop: true, mode: 'vision', speed: 'fast' }, onStreamAction: (a) => streamed.push(a) })
    const [action] = await planChatVision(provider, request, image, signal, async () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
    assert.equal(action.url, 'https://www.youtube.com/')
    assert.equal(streamed.length, 1)
  }
  // Text after the end is still refused.
  const late = delta({ content: '{"actions":[{"name":"done","text":"x"}]}' }, 'stop') + delta({ content: '{"actions":[]}' }) + 'data: [DONE]\n\n'
  await assert.rejects(planChatVision(provider, task({ config: { desktop: true, mode: 'vision', speed: 'fast' }, onStreamAction() {} }), image, signal, async () =>
    new Response(late, { headers: { 'Content-Type': 'text/event-stream' } })))
})

test('an answer cut off by thinking is asked for once more with more room', async () => {
  const limits = []
  await planChatVision(provider, task(), image, signal, async (_url, options) => {
    limits.push(JSON.parse(options.body).max_tokens)
    return limits.length === 1 ? reply('', 'length') : reply(done)
  })
  assert.deepEqual(limits, [4096, 8192])
})

test('the connection test shows the model a picture', async () => {
  let body
  const send = async (_url, options) => ((body = JSON.parse(options.body)), reply('{"color":"blue"}'))
  assert.equal(await probeConnection({ provider: 'openrouter', token: 'or-test-key', model: DEFAULT_OPENROUTER_MODEL }, { send }), 'vision')
  assert.equal(body.max_tokens, 2048)
  assert.ok(body.messages[0].content.some((part) => part.type === 'image_url'))
})

test('running out of credit, a wrong key and a daily limit are explained in Arabic', async () => {
  globalThis.location = { search: '?lang=ar' }
  const { t } = await import('../ui/language.mjs')
  const said = async (status) => t(await planChatVision(provider, task(), image, signal, async () => new Response('{}', { status })).then(() => '', (error) => error.message))
  assert.match(await said(402), /رصيدك .* خلص/)
  assert.match(await said(401), /مفتاح النموذج غلط/)
  assert.match(await said(429), /حد الاستخدام/)
  assert.equal(arabicCopy('Opened · {target}'), 'تمام، فتحت {target}.')
  assert.equal(t('Opened · يوتيوب'), 'تمام، فتحت يوتيوب.')
  assert.equal(t('已打开应用：Calculator'), 'تمام، فتحت Calculator.')
})
