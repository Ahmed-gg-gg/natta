// What the person told her to remember, the names their friends have in chat programs, and their lists.
// All of it stays in files on this computer. Only the facts go along with a request, because a model needs them
// to understand it. Passwords and numbers of cards are never kept.
import { normalizeArabic } from '../src/arabic.mjs'
import { createKeep, words } from './keep.mjs'

const MOST_FACTS = 60
const MOST_ITEMS = 200
const SECRET = /باسوورد|باسورد|كلم[ةه] (?:ال)?(?:سر|مرور)|الرقم السري|رقم (?:ال)?(?:فيزا|كارت|بطاق[ةه] (?:ال)?(?:بنك|ائتمان))|password|passcode|\bpin\b|\bcvv\b/i
export const isSecret = (text) => SECRET.test(text) || /(?:\d[ -]?){12,}/.test(text)
const key = (text) => normalizeArabic(String(text ?? '')).toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/(^| )ال(?=\p{L}{3})/gu, '$1').replace(/\s+/g, ' ').trim()

export function createMemory({ directory, now = Date.now }) {
  const facts = createKeep(directory, 'memory', (input) => (Array.isArray(input) ? input : []).map((it) => ({ text: words(it?.text, 160), at: Number(it?.at) || 0 })).filter(({ text }) => text && !isSecret(text)).slice(-MOST_FACTS))
  const names = createKeep(directory, 'names', (input) => Object.fromEntries(Object.entries(input && typeof input === 'object' ? input : {}).map(([name, written]) => [words(name, 90), words(written, 80)]).filter(([name, written]) => name && written).slice(-300)))
  const lists = createKeep(directory, 'lists', (input) => (Array.isArray(input) ? input : []).map((it) => ({ name: words(it?.name, 40), items: [it?.items].flat().map((item) => words(item, 80)).filter(Boolean).slice(0, MOST_ITEMS) })).filter(({ name }) => name).slice(0, 30))
  const listOf = (name) => lists.get().find((it) => key(it.name) === key(name)) ?? (name ? null : lists.get()[0] ?? null)

  return {
    /** @returns {boolean} false when it is nothing to keep */
    remember(text) {
      const fact = words(text, 160)
      if (!fact || isSecret(fact)) return false
      facts.set([...facts.get().filter((it) => key(it.text) !== key(fact)), { text: fact, at: now() }])
      return true
    },
    facts: () => facts.get().map(({ text }) => text),
    /** "انسي اسم مديري", or everything. */
    forget(about = '') {
      const before = facts.get()
      const asked = key(about).split(' ').filter((word) => word.length > 2)
      const left = asked.length ? before.filter(({ text }) => !asked.every((word) => key(text).includes(word))) : []
      facts.set(left)
      return before.length - left.length
    },
    /** How "ماما" is written in a chat program, found out the first time a message went to her. */
    nameOf: (app, name) => names.get()[`${app}:${key(name)}`] ?? '',
    nameIs(app, name, written) {
      if (key(name) !== key(written)) names.set({ ...names.get(), [`${app}:${key(name)}`]: written })
    },
    lists: () => lists.get().map(({ name, items }) => ({ name, items: [...items] })),
    list: (name = '') => {
      const found = listOf(name)
      return found && { name: found.name, items: [...found.items] }
    },
    addTo(name, items) {
      const add = [items].flat().map((item) => words(item, 80)).filter((item, i, all) => item && all.findIndex((it) => key(it) === key(item)) === i)
      const list = listOf(name) ?? { name: words(name, 40) || 'الطلبات', items: [] }
      const fresh = add.filter((item) => !list.items.some((it) => key(it) === key(item)))
      const next = { name: list.name, items: [...list.items, ...fresh] }
      lists.set([next, ...lists.get().filter((it) => it.name !== list.name)])
      return next
    },
    takeFrom(name, items) {
      const list = listOf(name)
      if (!list) return null
      const gone = [items].flat().map(key).filter(Boolean)
      const taken = list.items.filter((item) => gone.some((it) => key(item) === it || key(item).split(' ').includes(it)))
      const next = { name: list.name, items: list.items.filter((item) => !taken.includes(item)) }
      lists.set([next, ...lists.get().filter((it) => it.name !== list.name)])
      return { ...next, taken }
    },
    dropList(name) {
      const list = listOf(name)
      if (list) lists.set(lists.get().filter((it) => it.name !== list.name))
      return list
    },
  }
}
