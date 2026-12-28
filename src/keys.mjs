// Recognizes which service a pasted key belongs to. Runs in the settings page and in the main
// process. Nothing here touches the network, and a key is never repeated back.
const INVISIBLE = /[\u0000-\u001f\u007f\u00a0\u00ad\u061c\u200b-\u200f\u2028-\u202f\u2060-\u2069\ufeff]/g

const SHAPES = [
  ['google', /AIza[\w-]{30,}|AQ\.[\w-]{20,}/],
  ['openrouter', /sk-or-[\w-]{20,}/],
  ['groq', /gsk_\w{20,}/],
  ['nvidia', /nvapi-[\w-]{20,}/],
  ['orcarouter', /sk-orca[\w-]{16,}/],
  ['tavily', /tvly-[\w-]{16,}/],
  ['elevenlabs', /\bsk_[0-9a-f]{40,}\b/],
  ['requesty', /rqsty-sk-[\w./+=-]{16,}/],
  ['deepgram', /^[0-9a-f]{40}$/],
]
// Real keys of services Natta does not use, because they take money. Saying so beats "wrong key".
const OTHERS = [
  ['OpenAI', /sk-(?:proj|svcacct|admin)-[\w-]{20,}/],
  ['Claude', /sk-ant-[\w-]{20,}/],
  ['xAI', /xai-\w{20,}/],
  ['Hugging Face', /hf_\w{20,}/],
  ['DeepSeek', /sk-[0-9a-f]{32}(?![\w-])/],
]

/** The key inside whatever was pasted: "GEMINI_API_KEY=AIza...", quotes, line breaks and all. */
export function readKey(pasted) {
  const text = String(pasted ?? '').replace(INVISIBLE, ' ').trim()
  if (!text) return { key: '', provider: null, other: null }
  for (const [other, shape] of OTHERS) if (shape.test(text)) return { key: '', provider: null, other }
  for (const [provider, shape] of SHAPES) {
    const found = shape.exec(text)
    if (found) return { key: found[0], provider, other: null }
  }
  const key = text.replace(/^(?:bearer\s+|[A-Za-z_]+\s*[=:]\s*)/i, '').replace(/^["'`]+|["'`,;]+$/g, '').trim()
  // Services change the shape of their keys. Accept anything that could be one and let them judge.
  return { key: /^[\x21-\x7e]{16,400}$/.test(key) ? key : '', provider: null, other: null }
}

/** Last characters only, so a person can tell two keys apart. */
export const keyHint = (key) => (key ? '•••• ' + String(key).slice(-4) : '')
