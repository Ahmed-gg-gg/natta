// Remembers how the person last started desktop control, so Natta can come back as the
// island by itself. Holds settings only: no key, no command, no screen content.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE = 'island.json'
const FLAGS = ['fastDecision', 'incremental', 'continuous', 'prelocate', 'moveTakeover', 'localOcr', 'localAx', 'axTree', 'verifyGoal', 'reviseGoal', 'backgroundBrowser']

function clean(settings) {
  const input = settings && typeof settings === 'object' ? settings : {}
  const kept = { mode: input.mode === 'local' ? 'local' : 'vision', brain: input.brain === 'dual' ? 'dual' : 'single' }
  for (const name of FLAGS) if (typeof input[name] === 'boolean') kept[name] = input[name]
  if (['normal', 'fast'].includes(input.speed)) kept.speed = input.speed
  if (typeof input.instructions === 'string') kept.instructions = input.instructions.slice(0, 2000)
  if (typeof input.modelSlot === 'string') kept.modelSlot = input.modelSlot.slice(0, 40)
  if (['string', 'number'].includes(typeof input.displayId)) kept.displayId = input.displayId
  // Turbo is a choice for one session. It never comes back by itself.
  kept.askPolicy = input.askPolicy === 'always' ? 'always' : 'smart'
  return kept
}

export function createIslandStart(directory) {
  const file = join(directory, FILE)
  let state = null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (raw?.version === 1) state = { enabled: raw.enabled !== false, settings: clean(raw.settings) }
  } catch {}
  const save = () => {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(file + '.tmp', JSON.stringify({ version: 1, ...state }, null, 2), { mode: 0o600 })
    renameSync(file + '.tmp', file)
  }
  return {
    status: () => ({ remembered: state !== null, enabled: state?.enabled === true }),
    settings: () => (state?.enabled ? { ...state.settings } : null),
    /** @returns {boolean} true the first time. */
    remember(settings) {
      const first = state === null
      state = { enabled: state?.enabled ?? true, settings: clean(settings) }
      save()
      return first
    },
    setEnabled(enabled) {
      if (!state) return
      state = { ...state, enabled: enabled === true }
      save()
    },
  }
}
