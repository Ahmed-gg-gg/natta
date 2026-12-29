// What the person chose in the app. Plain preferences only, never a key.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'natta.json'
export const DEFAULTS = Object.freeze({
  mic: true, // the microphone stays open from the first start
  device: '', // microphone id, or the best one
  needName: true, // only sentences with "نطة" count
  cloud: true, // a connected model listens again to sentences meant for her
  policy: 'turbo', // turbo: asks only before risky steps; smart: asks more; always: asks every time
  open: true, // the services that answer without a key may be asked
  watchAgreed: false, // knows that other assistants do not want to be operated by a program
  openPages: true, // after a comparison the pages of the best choices open in the browser
  atLogin: true,
  hideInFullscreen: true,
  welcomed: false,
  colour: 'blue', // the light of the island and of the app
})
export const COLOURS = Object.freeze(['blue', 'purple', 'green', 'red', 'gold', 'pink', 'orange', 'silver'])
const CHOICES = { policy: ['turbo', 'smart', 'always'], colour: COLOURS }

export function cleanSettings(input, base = DEFAULTS) {
  const out = { ...base }
  for (const [name, fallback] of Object.entries(DEFAULTS)) {
    const value = input?.[name]
    if (typeof value !== typeof fallback) continue
    if (CHOICES[name] && !CHOICES[name].includes(value)) continue
    out[name] = typeof value === 'string' ? value.slice(0, 300) : value
  }
  return out
}

export function createSettings(directory) {
  const file = join(directory, FILE)
  let settings = { ...DEFAULTS }
  let first = true
  try {
    settings = cleanSettings(JSON.parse(readFileSync(file, 'utf8')))
    first = false
  } catch {}
  return {
    /** True on the very first start of this version. */
    first,
    get: () => ({ ...settings }),
    set(patch) {
      settings = cleanSettings(patch, settings)
      try {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        writeFileSync(file + '.tmp', JSON.stringify(settings, null, 2), { mode: 0o600 })
        renameSync(file + '.tmp', file)
      } catch {}
      return { ...settings }
    },
  }
}
