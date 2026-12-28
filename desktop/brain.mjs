// One brain from several keys. Google AI Studio, Groq, NVIDIA, OpenRouter and others can all be
// connected at the same time and nobody has to pick a model: each question goes to the model that
// suits it and is answering right now, small quick ones for a decision, stronger ones when a step
// did not work. When one is slow, a second one is asked alongside it and the first good answer
// wins, so one busy model can never block Natta.
import { createHash } from 'node:crypto'
import { nextQuotaDay, usableGeminiModels, usableGemmaModels } from './gemini-auto.mjs'

export const PROVIDERS = Object.freeze(['google', 'openrouter', 'groq', 'nvidia', 'deepseek', 'orcarouter'])
export const ORIGINS = Object.freeze({
  google: 'https://generativelanguage.googleapis.com',
  openrouter: 'https://openrouter.ai',
  groq: 'https://api.groq.com',
  nvidia: 'https://integrate.api.nvidia.com',
  deepseek: 'https://api.deepseek.com',
  orcarouter: 'https://api.orcarouter.ai',
})
// Everyone but Google talks the way OpenAI does. Which models exist changes every few weeks, so the
// service is asked, and these patterns say which of them to use, best first. `usual` is used until
// the service has answered.
const SERVICE = {
  openrouter: { base: '/api/v1' },
  deepseek: { base: '' },
  groq: {
    base: '/openai/v1', usual: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'whisper-large-v3-turbo', 'whisper-large-v3'],
    text: [/^openai\/gpt-oss-120b$/, /^openai\/gpt-oss-20b$/, /^qwen\/qwen3/, /^llama-3\.3/], see: [/^qwen\/qwen3\.[6-9]/, /^qwen\/qwen[4-9]/, /llama-4/], write: [/^whisper-large-v3-turbo$/, /^whisper-large-v3$/],
  },
  nvidia: {
    base: '/v1', usual: ['stepfun-ai/step-5-preview', 'minimaxai/minimax-m3.1-flash', 'z-ai/glm-5.3-flash', 'moonshotai/kimi-k3.1-pro', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
    text: [/\/step-5/, /\/minimax-m3.*flash/, /\/glm-5.*flash/, /\/nemotron-3\.5-super/, /\/kimi-k3/, /\/gpt-oss/], see: [/\/glm-5.*flash/, /\/nemotron-3\.5-super-vl/, /\/kimi-k3/, /\/minimax-m3/, /\/gemma-4/, /llama-3\.2-90b-vision/],
    strong: [/\/kimi-k3/, /\/glm-5/, /\/nemotron-3\.5-super-vl/],
  },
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
  quick: { groq: 0, lite: 1, nvidia: 4, deepseek: 5, router: 7, flash: 8, gemma: 11, orcarouter: 12, free: 14 },
  hear: { lite: 0, flash: 4, router: 8 },
  see: { lite: 0, flash: 3, groq: 4, nvidia: 5, deepseek: 6, router: 9, gemma: 11, orcarouter: 13, free: 14 },
  strong: { flash: 0, nvidia: 3, deepseek: 5, router: 6, lite: 9, groq: 10, orcarouter: 13, free: 14 },
  think: { groq: 0, lite: 1, nvidia: 3, flash: 4, deepseek: 5, router: 7, gemma: 9, orcarouter: 12, free: 14 },
}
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
export function classify(provider, status, body, { now = Date.now(), headers = null } = {}) {
  const error = json(body)?.error ?? json(body)?.[0]?.error ?? null
  const message = String(typeof error === 'string' ? error : error?.message ?? '')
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
  if (status === 401) return verdict('key', 'provider', DAY)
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
  if (['groq', 'nvidia', 'orcarouter'].includes(provider)) {
    const said = all + ' ' + body.slice(0, 600)
    if (status === 403 && /authorization failed|invalid.{0,12}key|unauthorized/i.test(said)) return verdict('key', 'provider', DAY)
    if (status === 403) return verdict('denied', 'route', HOUR)
    if (status === 404 || status === 410) return verdict('gone', 'route', DAY)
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
  const plain = isGemma(route.model)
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
  deepseek: () => ({ thinking: { type: 'disabled' } }),
  openrouter: (model, ask) => ({
    reasoning: { effort: ask.quick ? 'minimal' : 'low' },
    ...(model === 'openrouter/auto' && { plugins: [{ id: 'auto-router', cost_tier: 'low' }] }),
    ...(ask.quick && { provider: { sort: 'latency' } }),
  }),
  groq: (model) => ({ reasoning_effort: /qwen/.test(model) ? 'none' : 'low' }),
  nvidia: () => ({ chat_template_kwargs: { enable_thinking: false, thinking: false } }),
  orcarouter: () => ({ reasoning_effort: 'low' }),
}
function chatBody(route, ask, dropped) {
  const content = [{ type: 'text', text: ask.text }]
  if (ask.image) {
    dataUrl(ask.image)
    content.push({ type: 'image_url', image_url: { url: ask.image, ...(route.provider === 'deepseek' && { detail: 'original' }) } })
  }
  if (ask.audio) content.push({ type: 'input_audio', input_audio: { data: ask.audio, format: 'wav' } })
  const options = { response_format: { type: 'json_object' }, ...EXTRA[route.provider]?.(route.model, ask) }
  for (const name of dropped) delete options[name]
  return {
    model: route.model,
    temperature: 0,
    max_tokens: Math.min(ask.maxTokens ?? 4096, 4096),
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

/** Models often wrap the object in a sentence. Take the object, never guess at its contents. */
export function parseAnswer(text) {
  const clean = unfence(String(text ?? ''))
  const direct = json(clean)
  if (direct && typeof direct === 'object') return direct
  const from = clean.indexOf('{')
  const to = clean.lastIndexOf('}')
  const inner = from >= 0 && to > from ? json(clean.slice(from, to + 1)) : null
  if (inner && typeof inner === 'object') return inner
  throw new BrainError('invalid')
}

export function createBrain({
  getKey, send = fetch, now = Date.now, load = () => null, save = () => {}, onStatus = () => {}, onProblem = () => {}, origins = ORIGINS,
  // Patience before a second model is asked, for the first request and for the following ones.
  patience = { quick: [1200, 1000], hear: [1800, 1300], see: [2600, 1900], strong: [4500, 3000], think: [5000, 3500] },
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
    for (const provider of PROVIDERS) {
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

  const authorize = (provider) => {
    const key = getKey(provider)
    return provider === 'google' ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key }
  }

  async function call(provider, path, { signal, body, form } = {}) {
    let response
    try {
      response = await send(origins[provider] + path, {
        method: body || form ? 'POST' : 'GET',
        headers: { ...authorize(provider), ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        ...(form && { body: form }),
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
    if (response.ok) return { data: json(text) }
    return { refused: { status: response.status, body: text, ...classify(provider, response.status, text, { now: now(), headers: response.headers }) } }
  }

  /** Which Google models this key can use. A wrong key is found out here, quickly. */
  async function listGoogle(signal, force = false) {
    const state = memory('google')
    if (!force && state.models && now() - state.listedAt < LIST_TTL) return state.models
    try {
      const { data, refused } = await call('google', '/v1beta/models?pageSize=1000', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
      if (refused) {
        if (refused.scope === 'provider') {
          state.until = refused.until
          note('google', refused.code)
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
  async function listModels(provider, signal, force = false) {
    const state = memory(provider)
    if (!force && state.models && now() - state.listedAt < LIST_TTL) return state.models
    const { data, refused } = await call(provider, SERVICE[provider].base + '/models', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) })
    if (refused?.scope === 'provider') {
      state.until = refused.until
      note(provider, refused.code)
      throw new BrainError(refused.code)
    }
    const names = (Array.isArray(data?.data) ? data.data : []).map((model) => String(model?.id ?? '')).filter((id) => /^[\w@~./:-]{2,120}$/.test(id))
    const known = [SERVICE[provider].text, SERVICE[provider].see, SERVICE[provider].write].flat().filter(Boolean)
    const useful = names.filter((id) => known.some((pattern) => pattern.test(id)))
    if (useful.length) {
      state.models = useful.slice(0, 40)
      state.listedAt = now()
      remember()
    }
    return state.models ?? SERVICE[provider].usual
  }
  function modelsOf(provider, job) {
    const { usual, ...wanted } = SERVICE[provider]
    const state = memory(provider)
    if (!state.models || now() - state.listedAt >= LIST_TTL) void listModels(provider).catch(() => {})
    const have = state.models ?? usual
    return [...new Set((wanted[job] ?? wanted.see ?? []).flatMap((pattern) => have.filter((id) => pattern.test(id))))].slice(0, 3)
  }

  /** Every way to answer this kind of question, best first. */
  async function routes(kind, { signal, only = null, size = 0 } = {}) {
    const time = now()
    const order = ORDER[kind]
    const found = []
    const add = (provider, model, group, place = 0) => {
      if (order[group] !== undefined) found.push({ route: { id: model.startsWith(provider + '/') ? model : provider + '/' + model, provider, model }, at: order[group] + place * 0.6 })
    }
    const may = (provider) => (!only || only === provider) && usable(provider)
    const seeing = kind === 'see' || kind === 'strong'
    if (may('google')) {
      try {
        const models = await listGoogle(signal)
        models.filter(isLite).forEach((model, i) => add('google', model, 'lite', i))
        // For a quick answer the smaller of the big ones is asked first.
        const big = models.filter((model) => !isLite(model) && !isGemma(model))
        models.filter(isGemma).forEach((model, i) => add('google', model, 'gemma', i))
        ;(kind === 'strong' ? big : big.toReversed()).slice(0, 5).forEach((model, i) => add('google', model, 'flash', i))
      } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof BrainError)) throw error
      }
    }
    if (kind !== 'hear') {
      for (const provider of ['groq', 'nvidia', 'orcarouter']) {
        if (!may(provider) || (provider === 'groq' && size > GROQ_MOST)) continue
        modelsOf(provider, kind === 'strong' ? 'strong' : seeing ? 'see' : 'text').forEach((model, i) => add(provider, model, provider, i))
      }
      if (may('deepseek')) add('deepseek', 'deepseek-flash', 'deepseek')
    }
    if (may('openrouter')) {
      add('openrouter', 'openrouter/auto', 'router')
      add('openrouter', 'openrouter/free', 'free')
    }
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
      const google = route.provider === 'google'
      const record = ask.onRequest?.()
      const { data, refused } = await call(route.provider,
        google ? `/v1beta/models/${encodeURIComponent(route.model)}:generateContent` : SERVICE[route.provider].base + '/chat/completions',
        { signal, body: google ? googleBody(route, ask, LEVELS[level]) : chatBody(route, ask, dropped) }).catch((error) => {
        record?.()
        throw error
      })
      if (!refused) {
        const usage = data?.usage ?? (data?.usageMetadata && { prompt_tokens: data.usageMetadata.promptTokenCount, completion_tokens: (data.usageMetadata.candidatesTokenCount ?? 0) + (data.usageMetadata.thoughtsTokenCount ?? 0) })
        record?.(usage)
        const text = google ? googleText(data) : chatText(data)
        if (!text.trim()) throw new BrainError('empty')
        return ask.accept ? ask.accept(text) : parseAnswer(text)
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
    if (!PROVIDERS.some((provider) => getKey(provider) && (!only || only === provider))) throw new BrainError('no-key')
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
        const pick = list.findIndex(({ provider }) => asked.filter((one) => one === provider).length < 2)
        const [route] = list.splice(pick < 0 ? 0 : pick, 1)
        const at = now()
        running.set(route, at)
        attempt(route, question, AbortSignal.any([outer, AbortSignal.timeout(attemptMs)])).then((value) => {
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
    const codes = PROVIDERS.filter((provider) => getKey(provider) && (!only || only === provider)).map((provider) => memory(provider).last?.code).filter((code) => code && code !== 'ok')
    return codes[0] ?? 'quota'
  }

  /** What the settings page shows for each key. */
  function status() {
    return Object.fromEntries(PROVIDERS.map((provider) => {
      if (!getKey(provider)) return [provider, { connected: false, state: 'none' }]
      const { last } = memory(provider)
      return [provider, { connected: true, state: last?.code ?? 'unknown', ...(last?.ms && { ms: last.ms }) }]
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

  /** What was said in a recording, by a service that only writes down speech. Quick and exact, and it does not think about it. */
  async function transcribe(wav, { signal, hint = '', language = 'ar', limitMs = 6000 } = {}) {
    if (!usable('groq')) return null
    const state = memory('groq')
    for (const model of modelsOf('groq', 'write')) {
      const id = 'groq/' + model
      if ((state.paused.get(id) ?? 0) > now()) continue
      const form = new FormData()
      form.append('file', new Blob([wav], { type: 'audio/wav' }), 'speech.wav')
      for (const [name, value] of Object.entries({ model, language, temperature: '0', response_format: 'json', ...(hint && { prompt: hint }) })) form.append(name, value)
      const at = now()
      try {
        const { data, refused } = await call('groq', SERVICE.groq.base + '/audio/transcriptions', { form, signal: AbortSignal.any([AbortSignal.timeout(limitMs), ...(signal ? [signal] : [])]) })
        if (refused) throw new BrainError(refused.code, refused.message, { refused })
        note('groq', 'ok', { ms: now() - at, model })
        return typeof data?.text === 'string' ? data.text.trim() : ''
      } catch (error) {
        signal?.throwIfAborted()
        settle({ id, provider: 'groq', model }, error instanceof BrainError ? error : new BrainError('slow'), now() - at)
      }
    }
    return null
  }

  /**
   * Try a key for the settings page. `ok` means the key itself is right. `ready` means a model
   * answered just now; a right key whose models are busy is still kept and used later.
   */
  async function check(provider, { signal, image } = {}) {
    if (!getKey(provider)) return { ok: false, ready: false, code: 'no-key' }
    const state = memory(provider)
    state.until = 0
    state.paused.clear()
    state.slow.clear()
    let detail = {}
    try {
      state.blind.clear()
      if (provider === 'google') await listGoogle(signal, true)
      else if (SERVICE[provider].usual) {
        await listModels(provider, signal, true).catch((error) => {
          signal?.throwIfAborted()
          if (error instanceof BrainError && error.code !== 'offline') throw error
        })
      } else {
        const { data, refused } = await call(provider, provider === 'deepseek' ? '/user/balance' : '/api/v1/key', { signal: AbortSignal.any([AbortSignal.timeout(9000), ...(signal ? [signal] : [])]) }).catch((error) => {
          signal?.throwIfAborted()
          return { data: null, failed: error }
        })
        if (refused?.code === 'key') {
          state.until = refused.until
          note(provider, 'key')
          return { ok: false, ready: false, code: 'key' }
        }
        if (provider === 'deepseek' && data?.is_available === false) {
          // Asking a service without credit only costs time. Look again in a while.
          state.paused.set('deepseek/deepseek-flash', now() + 10 * 60_000)
          remember()
          note(provider, 'credit')
          return { ok: true, ready: false, code: 'credit' }
        }
        if (provider === 'openrouter' && data?.data) detail = { left: data.data.limit_remaining ?? null }
      }
      const eyes = provider !== 'groq' && provider !== 'orcarouter'
      const { ms } = await ask(eyes ? { ...PROBE, image } : PROBE_WORDS, { kind: eyes ? 'see' : 'quick', signal, only: provider, budgetMs: 28_000, waits: [2200, 1500] })
      return { ok: true, ready: true, code: 'ok', ms, ...detail }
    } catch (error) {
      signal?.throwIfAborted()
      const code = error instanceof BrainError ? error.code : 'offline'
      note(provider, code)
      return { ok: !['key', 'blocked-key', 'disabled'].includes(code), ready: false, code, ...detail }
    }
  }

  return {
    ask,
    check,
    status,
    routes,
    connected: () => PROVIDERS.filter((provider) => getKey(provider)),
    ready: () => PROVIDERS.some((provider) => usable(provider)),
    hears: () => usable('google') || usable('groq') || (usable('openrouter') && (memory('openrouter').paused.get('openrouter/auto') ?? 0) <= now()),
    transcribe,
    writes: () => usable('groq'),
    /** Find out early which models exist, so the first request after starting is quick. */
    async warm(signal) {
      await Promise.all(PROVIDERS.filter((provider) => usable(provider) && (provider === 'google' || SERVICE[provider].usual))
        .map((provider) => (provider === 'google' ? listGoogle(signal) : listModels(provider, signal)).catch(() => {})))
    },
    forget(provider) {
      known.delete(provider)
      delete saved[provider]
      remember()
      onStatus(status())
    },
  }
}
