// Small things that stay on this computer: own commands, what she was told to remember, lists.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * One JSON file. What cannot be read is as if it had never been there, and a crash while writing loses nothing.
 * @param {(input: any) => any} clean turns whatever stood in the file into something that can be used
 */
export function createKeep(directory, name, clean) {
  const file = join(directory, name + '.json')
  let value
  try {
    value = clean(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    value = clean(undefined)
  }
  return {
    get: () => value,
    set(next) {
      value = clean(next)
      try {
        mkdirSync(directory, { recursive: true, mode: 0o700 })
        writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
        renameSync(file + '.tmp', file)
      } catch {}
      return value
    },
  }
}
export const words = (value, most) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, most) : '')
