// The last things that went wrong, kept in memory for somebody who can help. No request, no key
// and nothing from the screen ends up here.
const KEEP = 60
const KEYS = /AIza[\w-]{8,}|AQ\.[\w-]{8,}|sk-[\w-]{8,}|gsk_\w{8,}|Bearer\s+\S+/g

export function createReport({ now = () => new Date(), secrets = () => [] } = {}) {
  const lines = []
  const clean = (text) => {
    let safe = String(text ?? '').replace(/\s+/g, ' ')
    for (const secret of secrets()) if (secret) safe = safe.replaceAll(secret, '[key]')
    // Quoted parts are names or words of the person: 「كروم」, “مرحبا”.
    return safe.replace(KEYS, '[key]').replace(/「[^」]*」/g, '「…」').replace(/“[^”]*”/g, '“…”').slice(0, 260)
  }
  return {
    add(where, text) {
      const line = `${where}: ${clean(text)}`
      const last = lines.at(-1)
      if (last?.line === line) return void last.times++
      lines.push({ at: now().toISOString().slice(11, 19), line, times: 1 })
      if (lines.length > KEEP) lines.shift()
    },
    text: (head = []) => [...head.map(clean), '', ...(lines.length ? lines.map(({ at, line, times }) => `${at} ${line}${times > 1 ? ` (${times}x)` : ''}`) : ['Nothing went wrong since the last start.'])].join('\n'),
  }
}
