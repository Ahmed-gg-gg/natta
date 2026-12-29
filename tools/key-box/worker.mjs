// A locked box for the keys of one person, on their own Cloudflare account (free plan).
//
// Natta locks the keys on the computer, with a key made from the person's code, and leaves them
// here. This server never sees the code, the keys or anything it could open them with. It only
// knows the fingerprint of the token that belongs to the code.
//
// It can also think, listen and draw with Workers AI, which is free up to 10,000 neurons a day.
// Natta stops well before that, so nothing here ever costs money.
//
// Bindings: BOX (KV namespace), AI (Workers AI), TOKEN_HASH (SHA-256 of the token, in hex).
const MOST_BOX = 64 * 1024
const MOST = 4 * 1024 * 1024
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' }
const DAILY = 7000 // neurons
// The quick one that sees pictures, and the strong one for whole texts. `cost` is neurons for a thousand
// tokens of the question and of the answer. Both are part of the free plan.
const MODELS = {
  gemma: { id: '@cf/google/gemma-4-26b-a4b-it', cost: [9.1, 27.3], extra: { chat_template_kwargs: { enable_thinking: false } } },
  'gpt-oss': { id: '@cf/openai/gpt-oss-120b', cost: [31.8, 68.2], extra: { reasoning_effort: 'low' } },
}
const answer = (status, body = null, more = {}) => new Response(body, { status, headers: { ...HEADERS, ...more } })

// Somebody who tries codes gets ten of them, and then nothing for ten minutes, not even the right one.
const wrong = new Map()
const MOST_WRONG = 10
const REST_MS = 10 * 60_000
function tooMany(address, add = 0) {
  const now = Date.now()
  const one = wrong.get(address)
  const count = (one && now - one.at < REST_MS ? one.count : 0) + add
  if (add) {
    if (wrong.size > 5000) wrong.clear()
    wrong.set(address, { count, at: now })
  }
  return count >= MOST_WRONG
}

async function allowed(request, env) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1] ?? ''
  const given = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  const wanted = Uint8Array.from(String(env.TOKEN_HASH).match(/../g) ?? [], (byte) => parseInt(byte, 16))
  // Takes the same time whether the first letter is wrong or the last one.
  return Boolean(token) && given.length === wanted.length && crypto.subtle.timingSafeEqual(given, wanted)
}

// Used by this instance and not written down yet. Storage allows a thousand writes a day.
let owed = 0
/** Runs a model as long as today's free share lasts. `run` returns the answer and what it really took. */
async function free(env, ctx, about, run) {
  const day = 'used ' + new Date().toISOString().slice(0, 10)
  const used = (Number(await env.BOX.get(day)) || 0) + owed
  if (used + about > DAILY) return answer(429, 'day')
  const { response, neurons = about } = await run()
  owed += neurons
  if (owed >= 40) {
    owed = 0
    ctx.waitUntil(env.BOX.put(day, String(Math.ceil(used + neurons)), { expirationTtl: 172_800 }))
  }
  return response
}

const routes = {
  /** The page where the person puts their keys in. It holds nothing by itself: the code opens the box in the browser. */
  async 'GET /'(_request, env) {
    const { value, metadata } = await env.BOX.getWithMetadata('page')
    if (!value) return answer(404)
    return answer(200, value, {
      'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src ${metadata?.script}; style-src ${metadata?.style}; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    })
  },
  async 'PUT /page'(request, env) {
    const { html, script, style } = await request.json()
    if (typeof html !== 'string' || ![script, style].every((hash) => /^'sha256-[A-Za-z0-9+/=]{44}'$/.test(hash))) return answer(400)
    await env.BOX.put('page', html, { metadata: { script, style } })
    return answer(204)
  },
  async 'GET /box'(_request, env) {
    const box = await env.BOX.get('keys')
    return box ? answer(200, box) : answer(204)
  },
  async 'PUT /box'(request, env) {
    const box = await request.text()
    if (box.length > MOST_BOX || !/^[A-Za-z0-9_-]{40,}$/.test(box)) return answer(400)
    await env.BOX.put('keys', box)
    return answer(204)
  },
  /** A question to a model, the way OpenAI does it. */
  async 'POST /chat/completions'(request, env, ctx) {
    const { model, messages, max_tokens: most = 2048, temperature = 0, response_format: format } = await request.json()
    const it = Object.hasOwn(MODELS, model) ? MODELS[model] : null
    if (!it || !Array.isArray(messages)) return answer(400)
    return free(env, ctx, 20, async () => {
      const result = await env.AI.run(it.id, { messages, max_tokens: Math.min(16_000, Number(most) || 2048), temperature, ...(format && { response_format: format }), ...it.extra })
      const choice = result.choices?.[0]
      const said = choice?.message?.content ?? result.response ?? ''
      const { prompt_tokens: asked = 0, completion_tokens: told = 0, neurons = (asked * it.cost[0] + told * it.cost[1]) / 1000 } = result.usage ?? {}
      const body = { choices: [{ message: { role: 'assistant', content: typeof said === 'string' ? said : JSON.stringify(said) }, finish_reason: choice?.finish_reason ?? 'stop' }], usage: { prompt_tokens: asked, completion_tokens: told } }
      return { response: answer(200, JSON.stringify(body), { 'Content-Type': 'application/json' }), neurons }
    })
  },
  /** A recording as base64 WAV, 16 kHz mono. Back come the words. */
  async 'POST /hear'(request, env, ctx) {
    const audio = await request.text()
    const seconds = (audio.length * 0.75) / 32_000
    const hint = decodeURIComponent(request.headers.get('X-Hint') ?? '').slice(0, 400)
    return free(env, ctx, Math.max(1, (seconds / 60) * 46.7), async () => {
      const { text } = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio, task: 'transcribe', ...(request.headers.get('X-Language') ? {} : { language: 'ar' }), ...(hint && { initial_prompt: hint }) })
      return { response: answer(200, String(text ?? '').trim() || ' ') }
    })
  },
  /** A description in English. Back comes a picture as base64 JPEG. */
  async 'POST /draw'(request, env, ctx) {
    const prompt = (await request.text()).slice(0, 1800)
    if (!prompt.trim()) return answer(400)
    return free(env, ctx, 65, async () => ({ response: answer(200, (await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt, steps: 4 })).image) }))
  },
}

export default {
  async fetch(request, env, ctx) {
    const name = `${request.method} ${new URL(request.url).pathname}`
    const route = Object.hasOwn(routes, name) ? routes[name] : null
    if (!route) return answer(404)
    if (name !== 'GET /') {
      const address = request.headers.get('CF-Connecting-IP') ?? ''
      if (tooMany(address)) return answer(429, 'wait')
      if (!(await allowed(request, env))) {
        tooMany(address, 1)
        return answer(401)
      }
    }
    const size = Number(request.headers.get('Content-Length'))
    if (request.method !== 'GET' && !(size > 0 && size <= MOST)) return answer(413)
    try {
      return await route(request, env, ctx)
    } catch (error) {
      console.error(JSON.stringify({ route: name, error: String(error?.message).slice(0, 200) }))
      return answer(/neuron|allocation|limit|quota/i.test(error?.message) ? 429 : 502, String(error?.message ?? '').slice(0, 300))
    }
  },
}
