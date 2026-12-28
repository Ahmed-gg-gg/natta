// One brain from several keys. Google AI Studio, DeepSeek and OpenRouter can all be connected at
// the same time and nobody has to pick a model: each question goes to the best model that is
// answering right now. When it is slow, a second one is asked alongside it and the first good
// answer wins, so one busy model can never block Natta.
import { createHash } from 'node:crypto'
import { usableGeminiModels, nextQuotaDay } from './gemini-auto.mjs'

export const PROVIDERS = Object.freeze(['google', 'deepseek', 'openrouter'])
export const ORIGINS = Object.freeze({
  google: 'https://generativelanguage.googleapis.com',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai',
})
const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const LIST_TTL = 6 * HOUR
const MAX_RUNNING = 3
const MAX_BODY = 4 * 1024 * 1024

// Used until Google says which models the key can reach.
const GOOGLE_DEFAULTS = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash']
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
  const parts = [{ text: ask.text }]
  if (ask.image) parts.push({ inlineData: dataUrl(ask.image) })
  if (ask.audio) parts.push({ inlineData: { mimeType: 'audio/wav', data: ask.audio } })
  const thinking = /^gemini-2\.5-flash/.test(route.model) ? { thinkingBudget: 0 } : /^gemini-2/.test(route.model) || !level ? null : { thinkingLevel: level }
  return {
    ...(ask.system && { systemInstruction: { parts: [{ text: ask.system }] } }),
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: ask.maxTokens ?? 8192,
      responseMimeType: 'application/json',
      ...(thinking && { thinkingConfig: thinking }),
    },
  }
}

function chatBody(route, ask, dropped) {
  const content = [{ type: 'text', text: ask.text }]
  if (ask.image) {
    dataUrl(ask.image)
    content.push({ type: 'image_url', image_url: { url: ask.image, ...(route.provider === 'deepseek' && { detail: 'original' }) } })
  }
  if (ask.audio) content.push({ type: 'input_audio', input_audio: { data: ask.audio, format: 'wav' } })
  const options = route.provider === 'deepseek'
    ? { thinking: { type: 'disabled' }, response_format: { type: 'json_object' } }
    : { reasoning: { effort: ask.quick ? 'minimal' : 'low' }, response_format: { type: 'json_object' } }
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
  patience = { see: [4000, 2500], hear: [2600, 1800], text: [3500, 2500] },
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
      state = { id, models: old?.models ?? null, listedAt: old?.listedAt ?? 0, paused: new Map(Object.entries(old?.paused ?? {})), slow: new Map(Object.entries(old?.slow ?? {})), until: 0, last: null, good: 0, level: new Map(), dropped: new Map(), pace: new Map() }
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

  async function call(provider, path, { signal, body } = {}) {
    let response
    try {
      response = await send(origins[provider] + path, {
        method: body ? 'POST' : 'GET',
        headers: { ...authorize(provider), ...(body && { 'Content-Type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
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
          state.models = found.slice(0, 12)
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

  /** Every way to answer this kind of question, best first. */
  async function routes(kind, { signal, only = null } = {}) {
    const time = now()
    const google = []
    if ((!only || only === 'google') && usable('google')) {
      try {
        const models = await listGoogle(signal)
        const lite = (model) => /lite/.test(model)
        // Words need speed more than eyes: the small models hear just as well.
        const ordered = kind === 'hear' ? [...models].sort((a, b) => Number(lite(b)) - Number(lite(a))) : models
        google.push(...ordered.map((model) => ({ id: 'google/' + model, provider: 'google', model })))
      } catch (error) {
        signal?.throwIfAborted()
        if (!(error instanceof BrainError)) throw error
      }
    }
    const deepseek = kind !== 'hear' && (!only || only === 'deepseek') && usable('deepseek') ? [{ id: 'deepseek/deepseek-flash', provider: 'deepseek', model: 'deepseek-flash' }] : []
    const router = (!only || only === 'openrouter') && usable('openrouter')
      ? ['openrouter/auto', ...(kind === 'hear' ? [] : ['openrouter/free'])].map((model) => ({ id: model, provider: 'openrouter', model }))
      : []
    // Free first, then the cheapest, then OpenRouter's own choice, then whatever is left.
    const order = [...google.slice(0, 2), ...deepseek, ...router.slice(0, 1), ...google.slice(2, 6), ...router.slice(1)]
    return order
      .filter((route) => (memory(route.provider).paused.get(route.id) ?? 0) <= time)
      .map((route, index) => ({ route, index, late: (memory(route.provider).slow.get(route.id) ?? 0) > time }))
      .sort((a, b) => Number(a.late) - Number(b.late) || a.index - b.index)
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
        google ? `/v1beta/models/${encodeURIComponent(route.model)}:generateContent` : route.provider === 'deepseek' ? '/chat/completions' : '/api/v1/chat/completions',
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
        const name = google ? null : ['reasoning', 'thinking', 'response_format'].find((option) => !dropped.has(option) && refused.body.includes(option))
        if (name) {
          state.dropped.set(route.id, dropped.add(name))
          continue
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
  async function ask(question, { kind = question.audio ? 'hear' : question.image ? 'see' : 'text', signal, budgetMs = 75_000, only = null, waits = patience[kind] } = {}) {
    signal?.throwIfAborted()
    if (!PROVIDERS.some((provider) => getKey(provider) && (!only || only === provider))) throw new BrainError('no-key')
    const list = await routes(kind, { signal, only })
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
    let next = 0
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
        const route = list[next]
        // A provider that just refused the key has nothing more to say.
        if (route && !usable(route.provider)) return next++, launch()
        if (!route) {
          if (!running.size) finish(reject, new BrainError(worst(failures), 'No model could answer.', { failures }))
          return
        }
        if (running.size >= MAX_RUNNING) return
        next++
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
  const SEVERITY = ['key', 'blocked-key', 'disabled', 'region', 'credit', 'offline', 'quota-day', 'not-free', 'quota', 'denied', 'busy', 'slow', 'gone', 'length', 'blocked', 'invalid', 'empty', 'refused']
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
      if (provider === 'google') await listGoogle(signal, true)
      else {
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
      const { ms } = await ask({ ...PROBE, image }, { kind: 'see', signal, only: provider, budgetMs: 28_000, waits: [2200, 1500] })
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
    hears: () => usable('google') || (usable('openrouter') && (memory('openrouter').paused.get('openrouter/auto') ?? 0) <= now()),
    /** Find out early which models exist, so the first request after starting is quick. */
    async warm(signal) {
      if (usable('google')) await listGoogle(signal).catch(() => {})
    },
    forget(provider) {
      known.delete(provider)
      delete saved[provider]
      remember()
      onStatus(status())
    },
  }
}
