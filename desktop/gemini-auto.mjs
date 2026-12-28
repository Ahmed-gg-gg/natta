// "auto" for a Google AI Studio key: ask Google which models the key can use, take the best
// one, and move on by itself when one runs out of its limit or stops answering.
import { createHash } from 'node:crypto'
import { GEMINI_ORIGIN, geminiEndpoint, geminiThinkingConfig } from './gemini-vision.mjs'

export const GEMINI_AUTO = 'auto'
const LIST_TTL_MS = 6 * 60 * 60_000
const DAY_MS = 24 * 60 * 60_000
const MAX_ATTEMPTS = 8

// Fast models that see images, best first. Names Google adds later follow by version.
const PREFERRED = [
  'gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-flash-latest',
  'gemini-3-flash-preview', 'gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite',
]
// Speech, picture, video, embedding and robot models cannot plan a click.
const OTHER_JOBS = /tts|audio|live|image|banana|embed|video|omni|robot|computer-use|customtools|aqa|translate|transcri/
// These cost several times more, so they are used only when the key has nothing else.
const EXPENSIVE = /pro|neon|carbon|argon|ultra|deep/

export function usableGeminiModels(list) {
  const names = new Set((Array.isArray(list) ? list : [])
    .filter((model) => Array.isArray(model?.supportedGenerationMethods) && model.supportedGenerationMethods.includes('generateContent'))
    .map((model) => String(model.name ?? '').replace(/^models\//, ''))
    .filter((name) => /^gemini-[a-z0-9.-]{1,80}$/.test(name) && !OTHER_JOBS.test(name)))
  // "-001" is the same model as the plain name.
  for (const name of [...names]) if (/-\d{3}$/.test(name) && names.has(name.replace(/-\d{3}$/, ''))) names.delete(name)
  const version = (name) => Number(/^gemini-(\d+(?:\.\d+)?)/.exec(name)?.[1] ?? 0)
  const rank = (name) => {
    const at = PREFERRED.indexOf(name)
    return at >= 0 ? at : (/lite/.test(name) ? 200 : /flash/.test(name) ? 100 : 300) - version(name)
  }
  const all = [...names].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  const everyday = all.filter((name) => !EXPENSIVE.test(name))
  return everyday.length ? everyday : all
}

/** Gemma has a free limit of its own on the same key, so it still answers when Gemini has had enough. */
export const usableGemmaModels = (list) => (Array.isArray(list) ? list : []).map((model) => String(model?.name ?? '').replace(/^models\//, '')).filter((name) => /^gemma-[4-9]-\d+b[\w-]*-it$/.test(name)).sort((a, b) => parseInt(b.split('-')[2]) - parseInt(a.split('-')[2])).slice(0, 2)

// Google counts daily limits from midnight in Los Angeles.
export function nextQuotaDay(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(now).map(({ type, value }) => [type, Number(value)]))
  return now + DAY_MS - (parts.hour * 3600 + parts.minute * 60 + parts.second) * 1000
}

const keys = new Map()
const digest = (key) => createHash('sha256').update(key).digest('hex')

async function text(response, limit = 32_768) {
  const reader = response.body?.getReader?.()
  if (!reader) return ''
  const decoder = new TextDecoder()
  let out = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      out += decoder.decode(value, { stream: true })
      if (out.length > limit) break
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  return out
}
const again = (body, response) => new Response(body, { status: response.status, headers: { 'Content-Type': 'application/json' } })

async function models(state, send, { key, signal, now }) {
  if (state.models && now - state.at < LIST_TTL_MS) return null
  const res = await send(new URL('/v1beta/models?pageSize=1000', GEMINI_ORIGIN).href, { method: 'GET', headers: { 'x-goog-api-key': key }, redirect: 'error', signal })
  // A wrong key fails here, with the same status the planner would have seen.
  if (!res.ok) return again(await text(res), res)
  const found = usableGeminiModels(JSON.parse(await text(res, 2_000_000)).models)
  state.models = found.length ? found : PREFERRED
  state.at = now
  return null
}

function forModel(body, model, withoutThinking) {
  const request = JSON.parse(body)
  const config = { ...request.generationConfig }
  const minimal = config.maxOutputTokens <= 2048
  // Thinking counts towards the answer limit, so ask every newer model for little of it.
  const thinking = geminiThinkingConfig(model, { minimal }) ?? (/^gemini-2/.test(model) ? null : { thinkingLevel: 'LOW' })
  delete config.thinkingConfig
  if (thinking && !withoutThinking) config.thinkingConfig = thinking
  return JSON.stringify({ ...request, generationConfig: config })
}

// How long to leave a model alone, or null when another model would fail in the same way.
function pauseFor(status, body, now) {
  let error
  try {
    error = JSON.parse(body).error
  } catch {}
  const message = String(error?.message ?? '')
  const details = Array.isArray(error?.details) ? error.details : []
  if (status === 429) {
    const daily = details.some((item) => (item?.violations ?? []).some((one) => /per ?day/i.test(String(one?.quotaId ?? '') + String(one?.quotaMetric ?? ''))))
    const zero = /limit: 0\b/.test(message)
    if (daily || zero) return nextQuotaDay(now)
    const seconds = Number(/^(\d+(?:\.\d+)?)s$/.exec(details.find((item) => item?.retryDelay)?.retryDelay ?? '')?.[1])
    return now + (seconds > 0 ? Math.min(seconds * 1000 + 500, 3_600_000) : 60_000)
  }
  if (status >= 500) return now + 30_000
  if (status === 404) return now + DAY_MS
  if (/api key|API_KEY/i.test(message) || details.some((item) => /^API_KEY|SERVICE_DISABLED/.test(item?.reason ?? ''))) return null
  if (status === 403) return now + DAY_MS
  if (status === 400 && /not support|unsupported|not available|not enabled|deprecated|location/i.test(message)) return now + DAY_MS
  return null
}

/** Wraps a fetch so that requests to the model "auto" reach a model that can answer now. */
export function autoGeminiSend(send = fetch, { clock = Date.now, onModel = () => {} } = {}) {
  return async (target, options) => {
    const url = new URL(target)
    if (url.origin !== GEMINI_ORIGIN || !url.pathname.includes(`/models/${GEMINI_AUTO}:`)) return send(target, options)
    const key = options.headers['x-goog-api-key']
    const id = digest(key)
    const state = keys.get(id) ?? { models: null, at: 0, paused: new Map(), plain: new Set() }
    keys.set(id, state)
    const refused = await models(state, send, { key, signal: options.signal, now: clock() })
    if (refused) return refused
    const stream = url.pathname.endsWith(':streamGenerateContent')
    let last = null
    let attempts = 0
    for (const model of state.models) {
      if ((state.paused.get(model) ?? 0) > clock()) continue
      for (;;) {
        if (++attempts > MAX_ATTEMPTS) return last
        options.signal?.throwIfAborted()
        const res = await send(geminiEndpoint(model, stream).href, { ...options, body: forModel(options.body, model, state.plain.has(model)) })
        if (res.ok) {
          state.paused.delete(model)
          onModel(model)
          return res
        }
        const body = await text(res)
        last = again(body, res)
        if (res.status === 400 && /thinking/i.test(body) && !state.plain.has(model)) {
          state.plain.add(model)
          continue
        }
        const until = pauseFor(res.status, body, clock())
        if (until === null) return last
        state.paused.set(model, until)
        break
      }
    }
    // Everything the key can use is resting.
    return last ?? new Response('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}', { status: 429, headers: { 'Content-Type': 'application/json' } })
  }
}

export const forgetGeminiModels = () => keys.clear()
