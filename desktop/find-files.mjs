// "افتحي ملف السيرة الذاتية", "هاتي آخر ملف نزلته": looks through the person's own folders by name. Names
// are compared the way they are said, so "السيره الذاتيه" finds "السيرة الذاتية - نهائي.docx".
import { readdir, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { normalizeArabic } from '../src/arabic.mjs'

const KINDS = {
  document: ['.doc', '.docx', '.odt', '.rtf', '.txt', '.pdf', '.xls', '.xlsx', '.csv', '.ods', '.ppt', '.pptx', '.odp', '.md', '.epub'],
  pdf: ['.pdf'],
  image: ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.heic', '.bmp', '.tif', '.tiff', '.svg', '.psd'],
  video: ['.mp4', '.mkv', '.avi', '.mov', '.wmv', '.webm', '.m4v', '.3gp', '.ts'],
  audio: ['.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wma'],
}
// Opening one of these runs it. A name is not a reason to run something.
const RUNS = new Set(['.exe', '.msi', '.msix', '.msixbundle', '.appx', '.appxbundle', '.bat', '.cmd', '.com', '.scr', '.pif', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.jar', '.reg', '.lnk', '.url', '.cpl', '.msc', '.inf', '.gadget', '.application', '.sh', '.run', '.desktop', '.appimage', '.deb', '.rpm', '.py', '.pyw', '.iso', '.img', '.vhd', '.vhdx', '.chm', '.settingcontent-ms', '.library-ms', '.search-ms'])
export const runsSomething = (path) => RUNS.has(extname(path).toLowerCase())

const SKIP = /^(?:\.|\$|~\$)|^(?:node_modules|AppData|Application Data|Local Settings|Windows|Program Files.*|venv|__pycache__|desktop\.ini|thumbs\.db)$|\.(?:crdownload|part|partial|tmp|download|opdownload)$/i
const words = (text) => normalizeArabic(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(' ').map((word) => word.replace(/^(?:وال|بال|ال)(?=.{3})/, '')).filter((word) => word.length > 1 && !/^(?:ملف|فايل|فولدر|مجلد|بتاعي|بتاعتي|بتاع|اسمه|اسمها|file|folder|my|the)$/.test(word))

/** How well a file name fits what was said, from 0 to 1. */
export function fits(name, asked) {
  const wanted = words(asked)
  if (!wanted.length) return 0
  const have = words(name.replace(/\.[^.]{1,8}$/, ''))
  const joined = have.join('')
  const found = wanted.filter((word) => have.some((other) => other === word || (word.length > 2 && other.startsWith(word))) || (word.length > 3 && joined.includes(word))).length
  const share = found / wanted.length
  return share < 0.6 ? 0 : share * 0.8 + 0.2 * Math.min(1, wanted.length / Math.max(1, have.length))
}

export function createFileFinder({ folders, downloads, now = Date.now, most = 60_000, limitMs = 3000 }) {
  async function walk(roots, visit, { signal, deep = 8, dirs = false } = {}) {
    const until = now() + limitMs
    let seen = 0
    let level = roots.map((path) => ({ path, depth: 0 }))
    const known = new Set(roots)
    while (level.length && now() < until && seen < most) {
      signal?.throwIfAborted()
      const next = []
      for (let i = 0; i < level.length && now() < until; i += 24) {
        await Promise.all(level.slice(i, i + 24).map(async ({ path, depth }) => {
          const entries = await readdir(path, { withFileTypes: true }).catch(() => [])
          for (const entry of entries) {
            if (SKIP.test(entry.name) || ++seen > most) continue
            const full = join(path, entry.name)
            if (entry.isDirectory()) {
              if (dirs) visit(full, true)
              if (depth < deep && !known.has(full)) next.push({ path: full, depth: depth + 1 })
              known.add(full)
            } else if (entry.isFile()) visit(full, false)
          }
        }))
      }
      level = next
    }
  }

  /** @returns {Promise<{path: string, name: string, at: number}[]>} the best first */
  return async function find({ name = '', also = [], kind = 'any', newest = false }, { signal } = {}) {
    const wantsFolder = kind === 'folder'
    const ends = KINDS[kind]
    const asked = [name, ...also].filter((one) => words(one).length)
    const found = []
    // "آخر ملف نزلته" is a download. The last picture can just as well be in the pictures.
    const latest = newest && !asked.length
    const roots = latest && !['image', 'video', 'audio'].includes(kind) ? downloads() : folders()
    await walk([...new Set(roots)], (path, isFolder) => {
      if (isFolder !== wantsFolder || (ends && !ends.includes(extname(path).toLowerCase()))) return
      const score = asked.length ? Math.max(...asked.map((one, i) => fits(basename(path), one) - i * 0.02)) : 1
      if (score > 0) found.push({ path, name: basename(path), score })
    }, { signal, dirs: wantsFolder, deep: latest ? 2 : 8 })
    const best = asked.length ? found.sort((a, b) => b.score - a.score).slice(0, 60) : found.slice(0, 5000)
    const dated = (await Promise.all(best.map(async (item) => {
      const info = await stat(item.path).catch(() => null)
      // A downloaded file can carry the date it was made years ago. It appeared here at its birth.
      return info && { ...item, at: Math.max(info.mtimeMs, latest ? info.birthtimeMs || 0 : 0) }
    }))).filter(Boolean)
    // Of several that fit equally well the one that was used last is meant.
    const step = (score) => Math.round(score * 5)
    dated.sort((a, b) => (newest ? 0 : step(b.score) - step(a.score)) || b.at - a.at)
    return dated.slice(0, 6).map(({ path, name, at }) => ({ path, name, at }))
  }
}
