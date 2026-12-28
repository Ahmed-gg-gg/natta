// A locked box for the keys of one person, on their own Cloudflare account (free plan).
//
// Natta locks the keys on the computer, with a key made from the person's code, and leaves them
// here. This server never sees the code, the keys or anything it could open them with. It only
// knows the fingerprint of the token that belongs to the code.
//
// It can also listen and draw with Workers AI, which is free up to 10,000 neurons a day. Natta stops
// at less than half of that, so nothing here ever costs money.
//
// Bindings: BOX (KV namespace), AI (Workers AI), TOKEN_HASH (SHA-256 of the token, in hex).
const MOST_BOX = 64 * 1024
const MOST = 4 * 1024 * 1024
const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' }
const DAILY = 4500 // neurons
const answer = (status, body = null) => new Response(body, { status, headers: HEADERS })

async function allowed(request, env) {
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('Authorization') ?? '')?.[1] ?? ''
  const given = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))
  const wanted = Uint8Array.from(String(env.TOKEN_HASH).match(/../g) ?? [], (byte) => parseInt(byte, 16))
  // Takes the same time whether the first letter is wrong or the last one.
  return Boolean(token) && given.length === wanted.length && crypto.subtle.timingSafeEqual(given, wanted)
}

/** Runs a model as long as today's free share lasts. */
async function free(env, ctx, neurons, run) {
  const day = 'used ' + new Date().toISOString().slice(0, 10)
  const used = Number(await env.BOX.get(day)) || 0
  if (used + neurons > DAILY) return answer(429, 'day')
  const result = await run()
  ctx.waitUntil(env.BOX.put(day, String(Math.ceil(used + neurons)), { expirationTtl: 172_800 }))
  return result
}

const routes = {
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
  /** A recording as base64 WAV, 16 kHz mono. Back come the words. */
  async 'POST /hear'(request, env, ctx) {
    const audio = await request.text()
    const seconds = (audio.length * 0.75) / 32_000
    const hint = decodeURIComponent(request.headers.get('X-Hint') ?? '').slice(0, 400)
    return free(env, ctx, Math.max(1, (seconds / 60) * 46.7), async () => {
      const { text } = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio, task: 'transcribe', language: 'ar', ...(hint && { initial_prompt: hint }) })
      return answer(200, String(text ?? '').trim() || ' ')
    })
  },
  /** A description in English. Back comes a picture as base64 JPEG. */
  async 'POST /draw'(request, env, ctx) {
    const prompt = (await request.text()).slice(0, 1800)
    if (!prompt.trim()) return answer(400)
    return free(env, ctx, 65, async () => answer(200, (await env.AI.run('@cf/black-forest-labs/flux-1-schnell', { prompt, steps: 4 })).image))
  },
}

export default {
  async fetch(request, env, ctx) {
    const route = routes[`${request.method} ${new URL(request.url).pathname}`]
    if (!route) return answer(404)
    if (!(await allowed(request, env))) return answer(401)
    const size = Number(request.headers.get('Content-Length'))
    if (request.method !== 'GET' && !(size > 0 && size <= MOST)) return answer(413)
    try {
      return await route(request, env, ctx)
    } catch (error) {
      console.error(JSON.stringify({ route: route.name, error: String(error?.message).slice(0, 200) }))
      return answer(/neuron|allocation|limit|quota/i.test(error?.message) ? 429 : 502)
    }
  },
}
