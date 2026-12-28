// Actions a planner can ask the computer for directly instead of finding buttons:
// open a site, open an installed app, change the sound, take a screenshot and so on.
// They pass their own approval rules here, because a page on screen could try to talk
// the planner into using them.

import { ARABIC_SITE_HOSTS } from './arabic.mjs'
import { isHighRiskText, isTerminalApp } from './safety-floor.mjs'
import { DISRUPTIVE_OPS, isPowerOp, systemCommand } from './system-commands.mjs'

export const directActions = new Set(['openUrl', 'openApp', 'system'])
// The person's own words named exactly this action. JSON from a model cannot carry a symbol.
export const localCommand = Symbol('Local command')
// "اقفلي الجهاز" is done, not discussed. These seconds are only there for "لأ".
export const POWER_COUNTDOWN_MS = 3_000

// Hosts that only show public pages or the person's own signed-in session when opened.
const SAFE_HOSTS = new Set([
  ...ARABIC_SITE_HOSTS, 'www.bing.com', 'duckduckgo.com', 'en.wikipedia.org', 'news.google.com', 'www.google.com.eg', 'maps.google.com',
  'www.linkedin.com', 'www.reddit.com', 'stackoverflow.com', 'www.imdb.com', 'www.jumia.com.eg', 'www.noon.com', 'www.olx.com.eg', 'www.dubizzle.com.eg',
  'calendar.google.com', 'docs.google.com', 'outlook.live.com', 'web.telegram.org', 'open.spotify.com', 'www.twitch.tv', 'www.pinterest.com',
])

export function directUrl(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value.trim())) throw Error('动作格式无效')
  const url = URL.parse(value.trim())
  if (!url || url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || (url.port && url.port !== '443'))
    throw Error('动作格式无效')
  return url.href
}

export function directAction(input) {
  if (input.name === 'openUrl') return { name: 'openUrl', url: directUrl(input.url) }
  if (input.name === 'openApp') {
    const app = typeof input.app === 'string' ? input.app.trim() : ''
    if (!app || app.length > 80 || /[\u0000-\u001f\u007f/\\]/.test(app)) throw Error('动作格式无效')
    return { name: 'openApp', app }
  }
  const local = input[localCommand] === true
  return { name: 'system', ...systemCommand(input, { model: !local }), ...(local && { [localCommand]: true }) }
}

// The person named this site in the request, for example "open example.com".
const namedInGoal = (host, goal) => {
  const text = String(goal ?? '').toLowerCase()
  const bare = host.replace(/^www\./, '')
  const at = text.indexOf(bare)
  return at >= 0 && !/[a-z0-9.-]/.test(text[at - 1] === '.' && text.slice(at - 4, at) === 'www.' ? ' ' : text[at - 1] ?? ' ') &&
    !/[a-z0-9-]/.test(text[at + bare.length] ?? ' ')
}

/**
 * @returns {{review: boolean, countdownMs?: number, reason?: string}}
 * `local` means the person's own words named exactly this action. `front` is the program that
 * would receive a key.
 */
export function assessDirect(a, { policy = 'smart', goal = '', local = false, front = '', trust = false } = {}) {
  if (a.name === 'system') {
    if (isPowerOp(a.op)) {
      if (local && a.delayMs) return { review: false }
      if (local) return DISRUPTIVE_OPS.includes(a.op) ? { review: true, countdownMs: POWER_COUNTDOWN_MS } : { review: false }
      return { review: true, reason: 'Save your work first. Anything unsaved can be lost.' }
    }
    // Pasting into a terminal or pressing Enter there can run anything.
    if (a.op === 'press' && ['enter', 'paste'].includes(a.press) && [front].flat().some(isTerminalApp)) return { review: true, reason: 'This program can run commands.' }
    if (a.op === 'press') return { review: policy === 'always' }
    if (local) return { review: false }
    return { review: policy === 'always' || a.op === 'lock' }
  }
  if (a.name === 'openUrl') {
    const { hostname, search } = new URL(a.url)
    // Long queries could carry text from the screen to a site the person never named.
    const known = SAFE_HOSTS.has(hostname) && search.length <= 600
    if (policy !== 'always' && (known || namedInGoal(hostname, goal) || (trust && search.length <= 300))) return { review: false }
    return { review: true, reason: a.url.slice(0, 160) }
  }
  if (isTerminalApp(a.app) || isHighRiskText(a.app)) return { review: true, reason: 'This program can run commands.' }
  return { review: policy === 'always' }
}
