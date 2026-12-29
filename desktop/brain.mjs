// One brain from several keys. Google AI Studio, Groq, NVIDIA, OpenRouter and others can all be
// connected at the same time and nobody has to pick a model: each question goes to the model that
// suits it and is answering right now, small quick ones for a decision, stronger ones when a step
// did not work. When one is slow, a second one is asked alongside it and the first good answer
// wins, so one busy model can never block Natta.
import { createHash } from 'node:crypto'
import { MOST_KEYS, SERVICES } from '../src/services.mjs'
import { nextQuotaDay, usableGeminiModels, usableGemmaModels } from './gemini-auto.mjs'

/** Kilo answers without a key. Everybody else is on the list of services. */
export const PROVIDERS = Object.freeze([...Object.keys(SERVICES), 'kilo'])
/** Up to three keys for one service: "google", "google:2", "google:3". Each has its own limits. */
export { MOST_KEYS }
export const accountsOf = (provider) => (['kilo', 'mine'].includes(provider) ? [provider] : Array.from({ length: MOST_KEYS }, (_, i) => (i ? `${provider}:${i + 1}` : provider)))
export const ACCOUNTS = Object.freeze(PROVIDERS.flatMap(accountsOf))
// The person's own server thinks and listens as well. It comes with their code and not with a key.
const WAYS = Object.freeze([...ACCOUNTS, 'mine'])
export const providerOf = (account) => String(account).split(':')[0]
export const ORIGINS = Object.freeze({
  google: 'https://generativelanguage.googleapis.com',
  openrouter: 'https://openrouter.ai',
  groq: 'https://api.groq.com',
  nvidia: 'https://integrate.api.nvidia.com',
  orcarouter: 'https://api.orcarouter.ai',
  mistral: 'https://api.mistral.ai',
  cohere: 'https://api.cohere.com',
  agnes: 'https://apihub.agnes-ai.com',
  ollama: 'https://ollama.com',
  kilo: 'https://api.kilo.ai',
  zai: 'https://api.z.ai',
  requesty: 'https://router.requesty.ai',
  fanar: 'https://api.fanar.qa',
  deepgram: 'https://api.deepgram.com',
  elevenlabs: 'https://api.elevenlabs.io',
  tavily: 'https://api.tavily.com',
  mine: '',
})
// Everyone but Google talks the way OpenAI does. Which models exist changes every few weeks, so the
// service is asked, and these patterns say which of them to use, best first. `usual` is used until
// the service has answered.
const SERVICE = {
  openrouter: { base: '/api/v1' },
  groq: {
    base: '/openai/v1', usual: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'whisper-large-v3-turbo', 'whisper-large-v3'],
    text: [/^openai\/gpt-oss-120b$/, /^openai\/gpt-oss-20b$/, /^qwen\/qwen3/, /^llama-3\.3/], see: [/^qwen\/qwen3\.[6-9]/, /^qwen\/qwen[4-9]/, /llama-4/], write: [/^whisper-large-v3-turbo$/, /^whisper-large-v3$/],
  },
  nvidia: {
    base: '/v1', usual: ['stepfun-ai/step-5-preview', 'minimaxai/minimax-m3.1-flash', 'z-ai/glm-5.3-flash', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
    text: [/\/step-5/, /\/minimax-m3.*flash/, /\/glm-5.*flash/, /\/nemotron-3\.5-super/, /\/kimi-k3/, /\/gpt-oss/], see: [/\/glm-5.*flash/, /\/nemotron-3\.5-super-vl/, /\/kimi-k3/, /\/minimax-m3/, /\/gemma-4/, /llama-3\.2-90b-vision/],
    strong: [/\/kimi-k3/, /\/glm-5/, /\/nemotron-3\.5-super-vl/],
  },
  mistral: { base: '/v1', usual: ['mistral-medium-latest', 'mistral-small-latest'], text: [/^mistral-small-latest$/, /^mistral-medium-latest$/], see: [/^mistral-medium-latest$/, /^mistral-small-latest$/], strong: [/^mistral-large-latest$/, /^mistral-medium-latest$/] },
  cohere: { base: '/compatibility/v1', fixed: true, usual: ['command-a-03-2025', 'command-a-vision-07-2025'], text: [/^command-a-\d/], see: [/vision/] },
  agnes: { base: '/v1', usual: ['agnes-3.0-flash', 'agnes-2.5-flash'], text: [/^agnes-[3-9][\d.]*-flash$/, /^agnes-2\.5-flash$/], see: [/^agnes-[3-9][\d.]*-flash$/, /^agnes-2\.5-flash$/] },
  ollama: { base: '/v1', usual: ['minimax-m3', 'deepseek-v4-pro'], text: [/^minimax-m3/, /^deepseek-v4/, /^gpt-oss:120b/], see: [/^minimax-m3/, /^gemma4/, /^qwen3\.\d/] },
  // Answers without a key: 200 questions an hour for every home, for the models marked as free.
  kilo: {
    base: '/api/gateway', open: true, usual: ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free', 'openrouter/free'],
    text: [/^nvidia\/nemotron-3\.5-super-vl:free$/, /^nvidia\/nemotron-3\.5-lightning:free$/, /^openrouter\/free$/], see: [/^nvidia\/nemotron-3\.5-super-vl:free$/, /-vl[\w.-]*:free$/, /^openrouter\/free$/],
  },
  // Only the models whose price is nothing. The others of the same family cost money.
  zai: { base: '/api/paas/v4', fixed: true, usual: ['glm-4.7-flash', 'glm-4.6v-flash'], text: [/^glm-4\.7-flash$/], see: [/^glm-4\.6v-flash$/] },
  requesty: {
    base: '/v1', free: true, usual: ['google/gemma-4-31b-it', 'nvidia/nemotron-3.5-lightning-30b-a3b', 'nvidia/nemotron-3-ultra-550b-a55b'],
    text: [/\/nemotron-3\.5-lightning/, /\/gemma-4-31b/, /\/nemotron-3-ultra/, /./], see: [/\/gemma-4/, /-vl/], make: [/\/nemotron-3-ultra/, /\/gemma-4-31b/],
  },
  fanar: { base: '/v1', fixed: true, usual: ['Fanar-C-2-27B', 'Fanar'], text: [/^Fanar-C-2-27B$/, /^Fanar$/], see: [] },
  mine: { base: '', fixed: true, usual: ['gemma', 'gpt-oss'], text: [/^gemma$/], see: [/^gemma$/], make: [/^gpt-oss$/, /^gemma$/] },
  orcarouter: {
    base: '/v1', usual: ['orcarouter/free', 'z-ai/glm-5.3-flash-free'],
    text: [/^orcarouter\/free$/, /deepseek.*-free$/, /glm.*-free$/, /-free$/], see: [/glm-5.*-free$/, /gemma-4.*-free$/, /-vl.*-free$/],
  },
}
/**
 * Who is asked first for which kind of question; a small number is early. Free and quick comes
 * before strong for everything that has to feel immediate. The strongest free models answer only a
 * few dozen times a day, so they are kept for `strong`: a step that has already failed once.
 */
const ORDER = {
  quick: { groq: 0, lite: 1, mistral: 3, mine: 3.6, nvidia: 4, agnes: 6, zai: 6.5, router: 7, flash: 8, ollama: 8.5, cohere: 9, requesty: 9.5, kilo: 10, gemma: 11, fanar: 11.5, orcarouter: 12, free: 14 },
  hear: { lite: 0, flash: 4, router: 8 },
  // A whole file takes a strong model and a minute. Nobody else starts the same work early.
  make: { flash: 0, mistral: 1, nvidia: 2, ollama: 3, mine: 4, kilo: 5, agnes: 5.5, zai: 6, requesty: 6.5, router: 7, lite: 8, cohere: 9, orcarouter: 12, free: 14 },
  see: { lite: 0, flash: 3, groq: 4, mistral: 4.5, nvidia: 5, mine: 5.5, agnes: 6.5, zai: 7, ollama: 8, router: 9, requesty: 9.5, kilo: 10, gemma: 11, cohere: 12, orcarouter: 13, free: 14 },
  strong: { flash: 0, mistral: 2.5, nvidia: 3, ollama: 4, router: 6, agnes: 6.5, zai: 7, mine: 7.5, lite: 9, requesty: 9.5, groq: 10, kilo: 11, cohere: 12, orcarouter: 13, free: 14 },
  think: { groq: 0, lite: 1, mistral: 2, nvidia: 3, flash: 4, ollama: 4.5, mine: 5, agnes: 5.5, zai: 6, router: 7, requesty: 7.5, kilo: 8, cohere: 8.5, gemma: 9, fanar: 10, orcarouter: 12, free: 14 },
}
// Who writes down speech, the one to ask first in front. Groq is the quickest and allows a hundred a day.
// Dictation needs many hundreds, and Deepgram knows Egyptian Arabic as a language of its own.
const WRITERS = { request: ['groq', 'deepgram', 'mine', 'elevenlabs', 'fanar'], dictation: ['deepgram', 'groq', 'elevenlabs', 'mine', 'fanar'] }
const WRITES = { deepgram: ['nova-3'], elevenlabs: ['scribe_v2'], fanar: ['Fanar-3.0-Aura-Transcribe'], mine: ['whisper'] }
const NAMES = ['نطة', 'جوجل', 'كروم', 'يوتيوب', 'واتساب', 'فيسبوك', 'وورد', 'باوربوينت', 'إكسل', 'سكرين شوت']
// One minute of a free Groq key is 8,000 tokens. A longer question would only be refused.
const GROQ_MOST = 18_000
const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const LIST_TTL = 6 * HOUR
const MAX_RUNNING = 3
const MAX_BODY = 4 * 1024 * 1024

// Used until Google says which models the key can reach.
const GOOGLE_DEFAULTS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash']
const isLite = (model) => /lite/.test(model)
const isGemma = (model) => /^gemma/.test(model)
// How much a Google model may think, least first. A model that refuses a level gets the next one.
const LEVELS = ['MINIMAL', 'LOW', null]

export class BrainError extends Error {
  constructor(code, message = code, extra = {}) {
    super(message)
    this.name = 'BrainError'
    this.code = code
    Object.assign(this, extra)
  }
}

// One second of nothing, as a recording.
const SILENCE = Buffer.concat([Buffer.from('RIFF$}\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80>\0\0\0}\0\0\x02\0\x10\0data\0}\0\0', 'latin1'), Buffer.alloc(32_000)])

const digest = (key) => createHash('sha256').update(String(key)).digest('hex').slice(0, 16)
const json = (text) => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

async function readBody(response) {
  const reader = response.body?.getReader?.()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return text + decoder.decode()
      text += decoder.decode(value, { stream: true })
      if (text.length > MAX_BODY) throw Error('too large')
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

const seconds = (value) => {
  const n = Number(/^(\d+(?:\.\d+)?)s?$/.exec(String(value ?? '').trim())?.[1])
  return n > 0 ? Math.min(n * 1000 + 500, HOUR) : 0
}

/**
 * What a refusal means: who it concerns (this model or the whole provider) and until when.
 * Kept separate and pure, because every wrong guess here means a key that "does not work".
 */
export function classify(account, status, body, { now = Date.now(), headers = null } = {}) {
  const provider = providerOf(account)
  const error = json(body)?.error ?? json(body)?.[0]?.error ?? null
  const message = String(typeof error === 'string' ? error : error?.message ?? json(body)?.detail?.error ?? '')
  const all = message + ' ' + JSON.stringify(error?.metadata ?? '')
  const after = seconds(headers?.get?.('retry-after'))
  const verdict = (code, scope, pause = 0) => ({ code, scope, until: pause ? now + pause : 0, message: message.slice(0, 200) })

  if (provider === 'google') {
    const details = Array.isArray(error?.details) ? error.details : []
    const reason = details.map((item) => item?.reason ?? '').join(' ')
    if (/API_KEY_INVALID|API_KEY_EXPIRED/.test(reason) || /api key (?:not valid|expired)|invalid api key/i.test(message)) return verdict('key', 'provider', DAY)
    if (/API_KEY_(?:SERVICE|HTTP|IP|IOS|ANDROID)\w*_BLOCKED/.test(reason) || /requests (?:from this|to this api).*blocked/i.test(message)) return verdict('blocked-key', 'provider', DAY)
    if (/SERVICE_DISABLED|has not been used in project/.test(reason + ' ' + message)) return verdict('disabled', 'provider', HOUR)
    if (/location is not supported|not available in your (?:country|region)/i.test(message)) return verdict('region', 'provider', 45_000)
    if (status === 429) {
      const daily = details.some((item) => (item?.violations ?? []).some((one) => /per ?day/i.test(`${one?.quotaId ?? ''} ${one?.quotaMetric ?? ''}`)))
      if (/limit: 0\b/.test(message)) return verdict('not-free', 'route', DAY)
      if (daily) return { code: 'quota-day', scope: 'route', until: nextQuotaDay(now), message: message.slice(0, 200) }
      return verdict('quota', 'route', seconds(details.find((item) => item?.retryDelay)?.retryDelay) || after || 60_000)
    }
    if (status === 401) return verdict('key', 'provider', DAY)
    if (status === 403) return verdict('denied', 'route', DAY)
    if (status === 404) return verdict('gone', 'route', DAY)
  }
  // The free share of the person's own server lasts until midnight in London.
  if (provider === 'mine' && status === 429) return verdict('quota-day', 'provider', DAY - (now % DAY) + 60_000)
  if (status === 401) return verdict('key', 'provider', DAY)
  // The month of a free search plan is used up.
  if (provider === 'tavily' && [432, 433].includes(status)) return verdict('quota-day', 'provider', 6 * HOUR)
  if (status === 402) return verdict('credit', provider === 'openrouter' ? 'route' : 'provider', 30 * 60_000)
  if (provider === 'openrouter') {
    if (status === 403 && /limit|budget|credit/i.test(all)) return verdict('credit', 'route', 30 * 60_000)
    if (status === 403) return verdict('denied', 'route', 10 * 60_000)
    if (status === 404) return verdict('gone', 'route', 10 * 60_000)
    if (status === 429) {
      const reset = Number(headers?.get?.('x-ratelimit-reset') ?? error?.metadata?.headers?.['X-RateLimit-Reset'])
      if (/per-day|daily/i.test(all)) return { ...verdict('quota-day', 'route'), until: reset > now ? Math.min(reset, now + DAY) : now + HOUR }
      return verdict('quota', 'route', after || 30_000)
    }
  }
  if (!['google', 'openrouter'].includes(provider)) {
    const said = all + ' ' + body.slice(0, 600)
    if (status === 403 && /authorization failed|invalid.{0,12}key|unauthorized/i.test(said)) return verdict('key', 'provider', DAY)
    if (status === 403) return verdict('denied', 'route', HOUR)
    if (status === 404 || status === 410) return verdict('gone', 'route', DAY)
    if (/insufficient balance|no resource package|please recharge/i.test(said)) return verdict('credit', 'route', HOUR)
    // Longer than a minute of this key allows. The model itself is fine.
    if (status === 413 || (status === 429 && /request too large/i.test(said))) return verdict('large', 'route', 0)
    if (status === 429) {
      if (/per day|daily|\b(?:RPD|TPD|ASD)\b/i.test(said)) return verdict('quota-day', 'route', after || HOUR)
      return verdict('quota', 'route', after || 30_000)
    }
  }
  if (status === 429) return verdict('quota', 'provider', after || 30_000)
  if (status === 403) return verdict('denied', 'provider', 10 * 60_000)
  if (status === 408 || status >= 500) return verdict('busy', 'route', 45_000)
  return verdict('refused', 'route', 0)
}

const dataUrl = (image) => {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+=*)$/.exec(String(image ?? ''))
  if (!match) throw new BrainError('image', 'The picture of the screen is not usable.')
  return { mimeType: match[1], data: match[2] }
}

function googleBody(route, ask, level) {
  // Gemma takes neither a separate instruction nor the JSON setting. Both are in the words.
  const plain = isGemma(route.model) || ask.plain === true
  const parts = [{ text: plain && ask.system ? ask.system + '\n\n' + ask.text : ask.text }]
  if (ask.image) parts.push({ inlineData: dataUrl(ask.image) })
  if (ask.audio) parts.push({ inlineData: { mimeType: 'audio/wav', data: ask.audio } })
  const thinking = /^gemini-2\.5-flash/.test(route.model) ? { thinkingBudget: 0 } : /^gemini-2/.test(route.model) || plain || !level ? null : { thinkingLevel: level }
  return {
    ...(ask.system && !plain && { systemInstruction: { parts: [{ text: ask.system }] } }),
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: ask.maxTokens ?? 8192,
      ...(!plain && { responseMimeType: 'application/json' }),
      ...(thinking && { thinkingConfig: thinking }),
    },
  }
}

// Everything here only makes an answer quicker or tidier. A model that refuses one gets asked without it.
const OPTIONAL = ['reasoning_effort', 'reasoning', 'thinking', 'chat_template_kwargs', 'plugins', 'provider', 'response_format']
const EXTRA = {
  openrouter: (model, ask) => ({
    reasoning: { effort: ask.quick ? 'minimal' : 'low' },
    ...(model === 'openrouter/auto' && { plugins: [{ id: 'auto-router', cost_tier: 'low' }] }),
    ...(ask.quick && { provider: { sort: 'latency' } }),
  }),
  groq: (model) => ({ reasoning_effort: /qwen/.test(model) ? 'none' : 'low' }),
  nvidia: () => ({ chat_template_kwargs: { enable_thinking: false, thinking: false } }),
  kilo: () => ({ reasoning: { enabled: false } }),
  ollama: () => ({ reasoning_effort: 'none' }),
  orcarouter: () => ({ reasoning_effort: 'low' }),
  zai: () => ({ thinking: { type: 'disabled' } }),
  requesty: () => ({ reasoning_effort: 'low' }),
}
function chatBody(route, ask, dropped) {
  const content = [{ type: 'text', text: ask.text }]
  if (ask.image) {
    dataUrl(ask.image)
    content.push({ type: 'image_url', image_url: { url: ask.image } })
  }
  if (ask.audio) content.push({ type: 'input_audio', input_audio: { data: ask.audio, format: 'wav' } })
  const options = { ...(!ask.plain && { response_format: { type: 'json_object' } }), ...EXTRA[providerOf(route.provider)]?.(route.model, ask) }
  for (const name of dropped) delete options[name]
  return {
    model: route.model,
    temperature: 0,
    max_tokens: Math.min(ask.maxTokens ?? 4096, ask.long ? 16_000 : 4096),
    ...options,
    messages: [...(ask.system ? [{ role: 'system', content: ask.system }] : []), { role: 'user', content: ask.image || ask.audio ? content : ask.text }],
  }
}

function googleText(data) {
  if (data?.promptFeedback?.blockReason) throw new BrainError('blocked')
  const candidate = data?.candidates?.[0]
  if (!candidate) throw new BrainError('empty')
  if (candidate.finishReason === 'MAX_TOKENS') throw new BrainError('length')
  if (candidate.finishReason && candidate.finishReason !== 'STOP') throw new BrainError('blocked')
  return (candidate.content?.parts ?? []).filter((part) => part?.thought !== true && typeof part?.text === 'string').map((part) => part.text).join('')
}

function chatText(data) {
  // OpenRouter can answer 200 and put the provider's failure inside.
  if (data?.error) throw new BrainError('busy', String(data.error.message ?? ''))
  const choice = data?.choices?.[0]
  if (choice?.error) throw new BrainError('busy', String(choice.error.message ?? ''))
  if (choice?.finish_reason === 'length') throw new BrainError('length')
  if (choice?.message?.refusal || choice?.finish_reason === 'content_filter') throw new BrainError('blocked')
  const content = choice?.message?.content
  return Array.isArray(content) ? content.filter((part) => part?.type === 'text').map((part) => part.text).join('') : typeof content === 'string' ? content : ''
}

const unfence = (text) => text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')

/** Where the object that opens here is closed. Small models like to close it twice. */
function closing(text, from) {
  let depth = 0
  let quoted = false
  for (let i = from; i < text.length; i++) {
    const letter = text[i]
    if (quoted) {
      if (letter === '\\') i++
      else if (letter === '"') quoted = false
    } else if (letter === '"') quoted = true
    else if (letter === '{') depth++
    else if (letter === '}' && --depth === 0) return i
  }
  return -1
}

/** Models often wrap the object in a sentence. Take the object, never guess at its contents. */
export function parseAnswer(text) {
  const clean = unfence(String(text ?? ''))
  const direct = json(clean)
  if (direct && typeof direct === 'object') return direct
  const from = clean.indexOf('{')
  const to = clean.lastIndexOf('}')
  const inner = from >= 0 && to > from ? json(clean.slice(from, to + 1)) ?? json(clean.slice(from, closing(clean, from) + 1)) : null
  if (inner && typeof inner === 'object') return inner
  throw new BrainError('invalid')
}

export function createBrain({
  getKey, send = fetch, now = Date.now, load = () => null, save = () => {}, onStatus = () => {}, onProblem = () => {}, origins = ORIGINS,
  // Services that also answer a little without any key may be asked.
  open = () => true,
  // Patience before a second model is asked, for the first request and for the following ones.
  patience = { quick: [1200, 1000], hear: [1800, 1300], see: [2600, 1900], strong: [4500, 3000], think: [5000, 3500], make: [60_000, 45_000] },
  attemptMs = 45_000,
} = {}) {
  // What is known about each key. Never contains the key itself.
  const known = new Map()
  const saved = load() ?? {}

  function memory(provider) {
    const key = getKey(provider)
    const id = key ? digest(key) : ''
    let state = known.get(provider)
    if (!state || state.id !== id) {
      const old = saved[provider]?.id === id ? saved[provider] : null
      state = { id, models: old?.models ?? null, listedAt: old?.listedAt ?? 0, paused: new Map(Object.entries(old?.paused ?? {})), slow: new Map(Object.entries(old?.slow ?? {})), blind: new Set(), until: 0, last: null, good: 0, level: new Map(), dropped: new Map(), pace: new Map() }
      known.set(provider, state)
    }
    return state
  }

  function remember() {
    const time = now()
    const live = (map) => Object.fromEntries([...map].filter(([, until]) => until > time))
    const data = {}
    for (const provider of WAYS) {
      if (!getKey(provider)) continue
      const { id, models, listedAt, paused, slow } = memory(provider)
      data[provider] = { id, models, listedAt, paused: live(paused), slow: live(slow) }
    }
    save(data)
  }

  function note(provider, code, extra = {}) {
    const state = memory(provider)
    const changed = state.last?.code !== code
    state.last = { code, at: now(), ...extra }
    if (code === 'ok') state.good = now()
    if (changed) onStatus(status())
  }

  const authorize = (account) => {
    const key = getKey(account)
    const service = providerOf(account)
    if (SERVICE[service]?.open || !key) return {}
    if (service === 'google') return { 'x-goog-api-key': key }
    if (service === 'elevenlabs') return { 'xi-api-key': key }
    return { Authorization: (service === 'deepgram' ? 'Token ' : 'Bearer ') + key }
  }
  const originOf = (account) => {
    const origin = origins[providerOf(account)]
    return typeof origin === 'function' ? origin() : origin
  }

  /** `body` is sent as JSON, `form` as a form, `raw` as it is. `bare` goes without the key. */
  async function call(provider, path, { signal, body, form, raw, headers, bare = false } = {}) {
    let response
    try {
      response = await send(originOf(provider) + path, {
        method: body || form || raw ? 'POST' : 'GET',
        headers: { ...(!bare && authorize(provider)), ...(body && { 'Content-Type': 'application/json' }), ...headers },
        ...(body && { body: JSON.stringify(body) }),
        ...((form || raw) && { body: form ?? raw }),
        redirect: 'error',
        credentials: 'omit',
        signal,
      })
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error
      throw new BrainError('offline', error?.cause?.code ?? error?.message ?? 'offline')
    }
    let text
    try {
      text = await readBody(response)
    } catch (error) {
      if (signal?.aborted) throw signal.reason ?? error
      throw new BrainError('offline', 'cut')
    }
    if (response.ok) return { data: json(text), text }
    return { refused: { status: response.status, body: text, ...classify(provider, response.status, text, { now: now(), headers: response.headers }) } }
  }

  /** Which Google models this key can use. A wrong key is found out here, quickly. */
  async function listGoogle(signal, force = false, account = 'google') {
    const state = memory(account)
    if (!force && state.models && now() - state.listedAt < LIST_TTL) return state.models
    try {
      const { data, refused } = await call(account, '/v1beta/models?pageSize=1000', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
      if (refused) {
        if (refused.scope === 'provider') {
          state.until = refused.until
          note(account, refused.code)
          throw new BrainError(refused.code)
        }
      } else {
        const found = usableGeminiModels(data?.models)
        if (found.length) {
          state.models = [...found.slice(0, 12), ...usableGemmaModels(data?.models)]
          state.listedAt = now()
          remember()
        }
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (error instanceof BrainError && error.code !== 'offline') throw error
    }
    return state.models ?? GOOGLE_DEFAULTS
  }

  const usable = (provider) => Boolean(getKey(provider)) && memory(provider).until <= now()

  /** What one of the other services offers now. Asked in the background: nobody waits for a list. */
  async function listModels(account, signal, force = false) {
    const provider = providerOf(account)
    const state = memory(account)
    if (SERVICE[provider].fixed) return SERVICE[provider].usual
    if (!force && state.models && now() - state.listedAt < LIST_TTL) return state.models
    const { data, refused } = await call(account, SERVICE[provider].base + '/models', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
    if (refused?.scope === 'provider') {
      state.until = refused.until
      note(account, refused.code)
      throw new BrainError(refused.code)
    }
    const offered = (Array.isArray(data?.data) ? data.data : []).filter((model) => !SERVICE[provider].free || (Number(model?.input_price) === 0 && Number(model?.output_price) === 0))
    const names = offered.map((model) => String(model?.id ?? '')).filter((id) => /^[\w@~./:-]{2,120}$/.test(id))
    const known = [SERVICE[provider].text, SERVICE[provider].see, SERVICE[provider].write].flat().filter(Boolean)
    const useful = names.filter((id) => known.some((pattern) => pattern.test(id)))
    if (useful.length) {
      state.models = useful.slice(0, 40)
      state.listedAt = now()
      remember()
    }
    return state.models ?? SERVICE[provider].usual
  }
  function modelsOf(account, job) {
    const { usual, ...wanted } = SERVICE[providerOf(account)]
    const state = memory(account)
    if (!state.models || now() - state.listedAt >= LIST_TTL) void listModels(account).catch(() => {})
    const have = state.models ?? usual
    return [...new Set((wanted[job] ?? (job === 'make' ? wanted.strong : null) ?? wanted.see ?? []).flatMap((pattern) => have.filter((id) => pattern.test(id))))].slice(0, 3)
  }

  /** Every way to answer this kind of question, best first. */
  async function routes(kind, { signal, only = null, size = 0 } = {}) {
    const time = now()
    const order = ORDER[kind]
    const found = []
    const add = (account, model, group, place = 0) => {
      const provider = providerOf(account)
      // The second key of a service comes right after the first one, before a weaker model does.
      const turn = (Number(account.split(':')[1] ?? 1) - 1) * 0.2
      if (order[group] !== undefined) found.push({ route: { id: account === provider && model.startsWith(provider + '/') ? model : account + '/' + model, provider: account, model }, at: order[group] + place * 0.6 + turn })
    }
    const may = (provider) => (!only || only === provider || only === providerOf(provider)) && usable(provider)
    const each = (provider, use) => accountsOf(provider).filter(may).forEach(use)
    const seeing = kind === 'see' || kind === 'strong'
    for (const account of accountsOf('google').filter(may)) {
      try {
        const models = await listGoogle(signal, false, account)
        models.filter(isLite).forEach((model, i) => add(account, model, 'lite', i))
        // For a quick answer the smaller of the big ones is asked first.
        const big = models.filter((model) => !isLite(model) && !isGemma(model))
        models.filter(isGemma).forEach((model, i) => add(account, model, 'gemma', i))
        ;(['strong', 'make'].includes(kind) ? big : big.toReversed()).slice(0, 5).forEach((model, i) => add(account, model, 'flash', i))
      } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof BrainError)) throw error
      }
    }
    if (kind !== 'hear') {
      for (const provider of [...PROVIDERS, 'mine'].filter((name) => SERVICE[name]?.usual)) {
        if (provider === 'groq' && size > GROQ_MOST) continue
        each(provider, (account) => modelsOf(account, ['strong', 'make'].includes(kind) ? kind : seeing ? 'see' : 'text').forEach((model, i) => add(account, model, provider, i)))
      }
    }
    each('openrouter', (account) => {
      add(account, 'openrouter/auto', 'router')
      add(account, 'openrouter/free', 'free')
    })
    return found
      .filter(({ route }) => (memory(route.provider).paused.get(route.id) ?? 0) <= time && !(seeing && memory(route.provider).blind.has(route.id)))
      .map((item, index) => ({ ...item, index, late: (memory(item.route.provider).slow.get(item.route.id) ?? 0) > time }))
      .sort((a, b) => Number(a.late) - Number(b.late) || a.at - b.at || a.index - b.index)
      .map(({ route }) => route)
  }

  async function attempt(route, ask, signal) {
    const state = memory(route.provider)
    const dropped = state.dropped.get(route.id) ?? new Set()
    let level = state.level.get(route.id) ?? (ask.quick ? 0 : 1)
    for (let tries = 0; ; tries++) {
      const service = providerOf(route.provider)
      const google = service === 'google'
      const record = ask.onRequest?.()
      const { data, refused } = await call(route.provider,
        google ? `/v1beta/models/${encodeURIComponent(route.model)}:generateContent` : SERVICE[service].base + '/chat/completions',
        { signal, body: google ? googleBody(route, ask, LEVELS[level]) : chatBody(route, ask, dropped) }).catch((error) => {
        record?.()
        throw error
      })
      if (!refused) {
        const usage = data?.usage ?? (data?.usageMetadata && { prompt_tokens: data.usageMetadata.promptTokenCount, completion_tokens: (data.usageMetadata.candidatesTokenCount ?? 0) + (data.usageMetadata.thoughtsTokenCount ?? 0) })
        record?.(usage)
        const text = google ? googleText(data) : chatText(data)
        if (!text.trim()) throw new BrainError('empty')
        return ask.accept ? ask.accept(ask.plain ? text : unfence(text)) : parseAnswer(text)
      }
      record?.()
      if ([400, 422].includes(refused.status) && refused.scope === 'route' && tries < 3) {
        // The model does not know one of the optional settings. Ask again without it.
        if (google && /thinking/i.test(refused.body) && level < LEVELS.length - 1) {
          state.level.set(route.id, ++level)
          continue
        }
        if (ask.image && /image|vision|multimodal|modalit/i.test(refused.body)) {
          state.blind.add(route.id)
          throw new BrainError('blind', refused.message)
        }
        if (!google) {
          const left = OPTIONAL.filter((option) => !dropped.has(option))
          const name = left.find((option) => refused.body.includes(option))
          // It said no without saying to what: leave out everything that can be left out, once.
          for (const option of name ? [name] : left) dropped.add(option)
          state.dropped.set(route.id, dropped)
          if (name || left.length) continue
        }
      }
      throw new BrainError(refused.code, refused.message, { refused })
    }
  }

  function settle(route, error, ms) {
    const state = memory(route.provider)
    if (!error) {
      state.paused.delete(route.id)
      if (ms < 12_000) state.slow.delete(route.id)
      note(route.provider, 'ok', { ms, model: route.model })
      return
    }
    onProblem({ route: route.id, code: error.code, status: error.refused?.status ?? 0, message: String(error.message ?? '').slice(0, 160), ms })
    if (error.code === 'blind' || error.code === 'large') return
    const { refused } = error
    if (refused?.scope === 'provider') state.until = refused.until
    else if (refused?.until) state.paused.set(route.id, refused.until)
    else if (error.code === 'offline') state.slow.set(route.id, now() + 15_000)
    else state.slow.set(route.id, now() + 5 * 60_000)
    if (refused?.code === 'busy') state.slow.set(route.id, now() + 10 * 60_000)
    if (!state.good || now() - state.good > 60_000 || refused?.scope === 'provider') note(route.provider, error.code)
    remember()
  }

  /**
   * Ask one question. Starts with the best model, brings in the next one when the answer takes
   * long or fails, and returns the first acceptable answer.
   */
  async function ask(question, { kind = question.audio ? 'hear' : question.image ? 'see' : 'think', signal, budgetMs = 75_000, only = null, waits = patience[kind] } = {}) {
    signal?.throwIfAborted()
    if (!WAYS.some((account) => getKey(account) && (!only || only === account || only === providerOf(account)))) throw new BrainError('no-key')
    const list = await routes(kind, { signal, only, size: (question.system?.length ?? 0) + question.text.length })
    signal?.throwIfAborted()
    if (!list.length) throw new BrainError(resting(only), 'Every connected model is resting.')
    // A model that usually needs one second does not get four before help arrives.
    const pace = (route) => `${kind} ${route.id}`
    const patient = (route, base) => {
      const usual = memory(route.provider).pace.get(pace(route))
      return usual === undefined ? base : Math.min(base, Math.max(base * 0.45, usual * 2.5))
    }
    const race = new AbortController()
    const outer = AbortSignal.any([race.signal, AbortSignal.timeout(budgetMs), ...(signal ? [signal] : [])])
    const failures = []
    const running = new Map()
    let timer = null
    let started = 0
    return new Promise((resolve, reject) => {
      const finish = (act, value, won) => {
        clearTimeout(timer)
        outer.removeEventListener('abort', stop)
        act(value)
        // Whoever is still thinking although it started first is slow today. It starts later next time.
        const limit = won === undefined ? 4000 : Math.min(4000, Math.max(1200, won * 2))
        if (!signal?.aborted) for (const [route, at] of running) if (now() - at > limit) memory(route.provider).slow.set(route.id, now() + 5 * 60_000)
        race.abort(new BrainError('lost'))
      }
      const stop = () => finish(reject, signal?.aborted ? signal.reason : new BrainError('slow', 'No model answered in time.', { failures }))
      const launch = () => {
        clearTimeout(timer)
        // A provider that just refused the key has nothing more to say.
        for (let i = list.length - 1; i >= 0; i--) if (!usable(list[i].provider)) list.splice(i, 1)
        if (!list.length) {
          if (!running.size) finish(reject, new BrainError(worst(failures), 'No model could answer.', { failures }))
          return
        }
        if (running.size >= MAX_RUNNING) return
        // When a whole service hangs, its other models hang too. The third to be asked is somebody else.
        const asked = [...running.keys()].map(({ provider }) => provider)
        const pick = list.findIndex(({ provider }) => asked.filter((one) => providerOf(one) === providerOf(provider)).length < 2)
        const [route] = list.splice(pick < 0 ? 0 : pick, 1)
        const at = now()
        running.set(route, at)
        attempt(route, question, AbortSignal.any([outer, AbortSignal.timeout(question.long ? 170_000 : attemptMs)])).then((value) => {
          if (!running.delete(route) || race.signal.aborted) return
          const ms = now() - at
          settle(route, null, ms)
          const { pace: known } = memory(route.provider)
          known.set(pace(route), known.has(pace(route)) ? known.get(pace(route)) * 0.6 + ms * 0.4 : ms)
          finish(resolve, { value, route: route.id, provider: route.provider, ms }, ms)
          remember()
        }, (error) => {
          if (!running.delete(route) || race.signal.aborted || outer.aborted) return
          const failure = error instanceof BrainError ? error : new BrainError(error?.name === 'TimeoutError' ? 'slow' : 'invalid', error?.message)
          failures.push({ route: route.id, provider: route.provider, code: failure.code, message: failure.message })
          settle(route, failure, now() - at)
          launch()
        })
        timer = setTimeout(launch, patient(route, started++ ? waits[1] : waits[0]))
      }
      outer.addEventListener('abort', stop, { once: true })
      launch()
    })
  }

  // The most useful reason to show when nothing worked: one the person can act on comes first.
  const SEVERITY = ['key', 'blocked-key', 'disabled', 'region', 'credit', 'offline', 'quota-day', 'not-free', 'quota', 'denied', 'busy', 'slow', 'gone', 'length', 'blocked', 'invalid', 'empty', 'refused', 'large', 'blind']
  const worst = (failures) => {
    const codes = new Set(failures.map(({ code }) => code))
    // One wrong key is no reason to blame it for everything when another provider is just busy.
    const shared = [...codes].filter((code) => failures.every((failure) => failure.code === code))
    return shared[0] ?? SEVERITY.findLast((code) => codes.has(code) && ['busy', 'slow', 'offline', 'quota', 'quota-day'].includes(code)) ?? SEVERITY.find((code) => codes.has(code)) ?? 'busy'
  }
  const resting = (only) => {
    const codes = WAYS.filter((account) => getKey(account) && (!only || only === account || only === providerOf(account))).map((provider) => memory(provider).last?.code).filter((code) => code && code !== 'ok')
    return codes[0] ?? 'quota'
  }

  /** What the settings page shows for each key. */
  function status() {
    return Object.fromEntries(ACCOUNTS.map((account) => {
      if (!getKey(account)) return [account, { connected: false, state: 'none' }]
      const { last } = memory(account)
      return [account, { connected: true, state: last?.code ?? 'unknown', ...(last?.ms && { ms: last.ms }) }]
    }))
  }

  const PROBE = {
    system: 'You check a connection. Look at the picture and answer with JSON only.',
    text: 'What is the main colour of the square? Answer {"color":"one lowercase English word"}.',
    quick: true, maxTokens: 1024,
    accept(text) {
      const answer = parseAnswer(text)
      if (typeof answer.color !== 'string') throw new BrainError('invalid')
      return answer.color.toLowerCase()
    },
  }

  // Some services have no free model with eyes. Theirs is a question in words.
  const PROBE_WORDS = {
    system: 'You check a connection. Answer with JSON only.', text: 'Answer {"color":"red"}.', quick: true, maxTokens: 1024, accept: PROBE.accept,
  }

  const paused = (account, id) => (memory(account).paused.get(id) ?? 0) > now()
  const writers = (use) => WRITERS[use].flatMap((service) => accountsOf(service).filter(usable).flatMap((account) => (WRITES[service] ?? modelsOf(account, 'write')).map((model) => ({ account, model, id: account + '/' + model }))))
    .filter(({ account, id }) => !paused(account, id))

  /** The words of a recording from one service, each in its own way of asking. */
  async function writeDown({ account, model }, wav, { hint, language, signal }) {
    const service = providerOf(account)
    const form = (fields) => {
      const it = new FormData()
      it.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
      for (const [name, value] of Object.entries(fields)) if (value) it.append(name, value)
      return it
    }
    const { data, text, refused } = await {
      deepgram: () => call(account, `/v1/listen?${new URLSearchParams([['model', model], ...(language ? [['language', language === 'ar' ? 'ar-EG' : language]] : [['detect_language', 'true']]), ['smart_format', 'true'], ...(hint ? NAMES.map((name) => ['keyterm', name]) : [])])}`, { raw: wav, headers: { 'Content-Type': 'audio/wav' }, signal }),
      elevenlabs: () => call(account, '/v1/speech-to-text', { form: form({ model_id: model, language_code: language, tag_audio_events: 'false' }), signal }),
      mine: () => call(account, '/hear', { raw: wav.toString('base64'), headers: { 'Content-Type': 'text/plain', 'X-Hint': encodeURIComponent(hint), ...(language !== 'ar' && { 'X-Language': language || 'auto' }) }, signal }),
    }[service]?.() ?? await call(account, SERVICE[service].base + '/audio/transcriptions', { form: form({ model, language, prompt: hint, ...(service === 'groq' && { temperature: '0', response_format: 'json' }) }), signal })
    if (refused) throw new BrainError(refused.code, refused.message, { refused })
    const said = service === 'mine' ? text : service === 'deepgram' ? data?.results?.channels?.[0]?.alternatives?.[0]?.transcript : data?.text
    return typeof said === 'string' ? said.trim() : ''
  }

  /**
   * What was said in a recording, by services that only write down speech. Quick and exact, and they do
   * not think about it. The next one is asked as soon as one takes long, and the first with words wins.
   * @returns {Promise<string|null>} null when nobody can do it now
   */
  function transcribe(wav, { signal, hint = '', language = 'ar', use = 'request', limitMs = 9000, helpMs = 1400 } = {}) {
    const list = writers(use)
    const race = new AbortController()
    const outer = AbortSignal.any([race.signal, AbortSignal.timeout(limitMs), ...(signal ? [signal] : [])])
    return new Promise((resolve, reject) => {
      let running = 0
      let timer = null
      // Somebody listened and heard nothing. That is an answer as well when nobody hears more.
      let silent = false
      const finish = (act, value) => {
        clearTimeout(timer)
        outer.removeEventListener('abort', stop)
        act(value)
        race.abort(new BrainError('lost'))
      }
      const stop = () => (signal?.aborted ? finish(reject, signal.reason) : finish(resolve, silent ? '' : null))
      const launch = () => {
        clearTimeout(timer)
        const next = list.shift()
        if (!next) return running ? undefined : finish(resolve, silent ? '' : null)
        const at = now()
        running++
        writeDown(next, wav, { hint, language, signal: outer }).then((text) => {
          running--
          if (race.signal.aborted) return
          note(next.account, 'ok', { ms: now() - at, model: next.model })
          if (text) return finish(resolve, text)
          silent = true
          launch()
        }, (error) => {
          running--
          if (race.signal.aborted || outer.aborted) return
          settle({ id: next.id, provider: next.account, model: next.model }, error instanceof BrainError ? error : new BrainError('slow'), now() - at)
          launch()
        })
        timer = setTimeout(launch, helpMs)
      }
      if (signal?.aborted) return reject(signal.reason)
      outer.addEventListener('abort', stop, { once: true })
      launch()
    })
  }

  let openSearch = 0
  /**
   * Pages of the web together with their words, in one request. Without a key it answers a few times an
   * hour, with a free key a thousand times a month.
   * @returns {Promise<{url: string, title: string, about: string, text: string}[]|null>}
   */
  async function search(query, { signal, country = '', topic = 'general', most = 6, limitMs = 9000 } = {}) {
    const ways = [...accountsOf('tavily').filter(usable), ...(open() && openSearch <= now() ? [''] : [])]
    for (const account of ways) {
      const at = now()
      try {
        const { data, refused } = await call(account || 'tavily', '/search', {
          body: { query: query.slice(0, 390), topic, search_depth: 'basic', max_results: most, include_raw_content: 'text', ...(country && topic === 'general' && { country: country.toLowerCase() }) },
          ...(!account && { bare: true, headers: { 'X-Tavily-Access-Mode': 'keyless' } }), signal: AbortSignal.any([AbortSignal.timeout(limitMs), ...(signal ? [signal] : [])]),
        })
        if (refused) throw new BrainError(refused.code, refused.message, { refused })
        if (account) note(account, 'ok', { ms: now() - at })
        const found = (Array.isArray(data?.results) ? data.results : []).filter(({ url }) => /^https?:/.test(url ?? ''))
        return found.map(({ url, title, content, raw_content: raw }) => ({ url, title: String(title ?? ''), about: String(content ?? ''), text: String(raw || content || '') }))
      } catch (error) {
        signal?.throwIfAborted()
        const problem = error instanceof BrainError ? error : new BrainError('slow')
        if (account) settle({ id: account + '/search', provider: account, model: 'search' }, problem, now() - at)
        else {
          openSearch = now() + Math.max(60_000, (problem.refused?.until ?? 0) - now())
          onProblem({ route: 'tavily/keyless', code: problem.code, status: problem.refused?.status ?? 0, message: problem.message, ms: now() - at })
        }
      }
    }
    return null
  }

  /**
   * Try a key for the settings page. `ok` means the key itself is right. `ready` means a model
   * answered just now; a right key whose models are busy is still kept and used later.
   */
  async function check(account, { signal, image } = {}) {
    const provider = account
    const service = providerOf(account)
    if (!getKey(provider)) return { ok: false, ready: false, code: 'no-key' }
    const state = memory(provider)
    state.until = 0
    state.paused.clear()
    state.slow.clear()
    let detail = {}
    try {
      state.blind.clear()
      // These only listen or search. A second of silence, or a look at the balance, shows whether the key works.
      if (WRITES[service] && !SERVICE[service]?.text) {
        const at = now()
        await writeDown({ account, model: WRITES[service][0] }, SILENCE, { hint: '', language: 'ar', signal: AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]) }).catch((error) => {
          // It let the key in and only did not like the silence.
          if (![400, 422].includes(error?.refused?.status)) throw error
        })
        note(account, 'ok', { ms: now() - at })
        return { ok: true, ready: true, code: 'ok', ms: now() - at }
      }
      if (service === 'tavily') {
        const { data, refused } = await call(account, '/usage', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
        if (refused) throw new BrainError(refused.code, refused.message, { refused })
        note(account, 'ok')
        return { ok: true, ready: true, code: 'ok', left: Math.max(0, (data?.account?.plan_limit ?? 1000) - (data?.account?.plan_usage ?? 0)) }
      }
      if (service === 'google') await listGoogle(signal, true, account)
      else if (SERVICE[service].usual) {
        await listModels(provider, signal, true).catch((error) => {
          signal?.throwIfAborted()
          if (error instanceof BrainError && error.code !== 'offline') throw error
        })
      } else {
        const { data, refused } = await call(provider, '/api/v1/key', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) }).catch((error) => {
          signal?.throwIfAborted()
          return { data: null, failed: error }
        })
        if (refused?.code === 'key') {
          state.until = refused.until
          note(provider, 'key')
          return { ok: false, ready: false, code: 'key' }
        }
        if (service === 'openrouter' && data?.data) detail = { left: data.data.limit_remaining ?? null }
      }
      const eyes = !['groq', 'orcarouter', 'cohere', 'kilo', 'fanar', 'requesty'].includes(service)
      const { ms } = await ask(eyes ? { ...PROBE, image } : PROBE_WORDS, { kind: eyes ? 'see' : 'quick', signal, only: provider, budgetMs: 28_000, waits: [2200, 1500] })
      return { ok: true, ready: true, code: 'ok', ms, ...detail }
    } catch (error) {
      signal?.throwIfAborted()
      const code = error instanceof BrainError ? error.code : 'offline'
      if (error.refused?.scope === 'provider') state.until = error.refused.until
      note(provider, code)
      return { ok: !['key', 'blocked-key', 'disabled'].includes(code), ready: false, code, ...detail }
    }
  }

  return {
    ask,
    check,
    status,
    routes,
    /** Everybody who can think now or later. Services that only listen or search are not among them. */
    connected: () => [...PROVIDERS, 'mine'].filter((provider) => (provider === 'google' || provider === 'openrouter' || SERVICE[provider]?.usual) && accountsOf(provider).some((account) => getKey(account))),
    ready: () => WAYS.some(usable),
    hears: () => accountsOf('google').some(usable) || writers('request').length > 0 || accountsOf('openrouter').some((account) => usable(account) && !paused(account, account === 'openrouter' ? 'openrouter/auto' : account + '/openrouter/auto')),
    transcribe,
    writes: () => writers('request').length > 0,
    search,
    /** Find out early which models exist, so the first request after starting is quick. */
    async warm(signal) {
      await Promise.all(WAYS.filter((account) => usable(account) && (providerOf(account) === 'google' || SERVICE[providerOf(account)]?.usual))
        .map((account) => (providerOf(account) === 'google' ? listGoogle(signal, false, account) : listModels(account, signal)).catch(() => {})))
    },
    forget(provider) {
      known.delete(provider)
      delete saved[provider]
      remember()
      onStatus(status())
    },
  }
}
