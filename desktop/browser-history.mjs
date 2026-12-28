// "افتحي إيدج على آخر حاجة في الهيستوري": the last pages out of the history of a browser.
// It is read here, on this computer, and is not given to any model or service.
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const chromium = (name, arabic, windows, linux, exe) => ({ name, arabic, windows, linux, exe, file: 'History', query: `
  SELECT urls.url AS url, urls.title AS title, visits.visit_time / 1000000 - 11644473600 AS at
  FROM visits JOIN urls ON urls.id = visits.url WHERE urls.hidden = 0 ORDER BY visits.visit_time DESC LIMIT 600` })
const PROGRAMS = ['ProgramFiles(x86)', 'ProgramFiles', 'LOCALAPPDATA']
export const BROWSERS = Object.freeze({
  edge: chromium('Microsoft Edge', 'إيدج', ['LOCALAPPDATA', 'Microsoft', 'Edge', 'User Data'], ['.config', 'microsoft-edge'], ['Microsoft', 'Edge', 'Application', 'msedge.exe']),
  chrome: chromium('Google Chrome', 'كروم', ['LOCALAPPDATA', 'Google', 'Chrome', 'User Data'], ['.config', 'google-chrome'], ['Google', 'Chrome', 'Application', 'chrome.exe']),
  brave: chromium('Brave', 'بريف', ['LOCALAPPDATA', 'BraveSoftware', 'Brave-Browser', 'User Data'], ['.config', 'BraveSoftware', 'Brave-Browser'], ['BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe']),
  firefox: {
    name: 'Firefox', arabic: 'فايرفوكس', windows: ['APPDATA', 'Mozilla', 'Firefox', 'Profiles'], linux: ['.mozilla', 'firefox'], exe: ['Mozilla Firefox', 'firefox.exe'], file: 'places.sqlite',
    query: `SELECT moz_places.url AS url, moz_places.title AS title, moz_historyvisits.visit_date / 1000000 AS at
      FROM moz_historyvisits JOIN moz_places ON moz_places.id = moz_historyvisits.place_id WHERE moz_places.hidden = 0 ORDER BY moz_historyvisits.visit_date DESC LIMIT 600`,
  },
})
/** "مايكروسوفت ايدج", "Chrome": which one is meant. */
export const browserNamed = (name) => (/ايدج|إيدج|ادج|edge/i.test(name) ? 'edge' : /كروم|chrome/i.test(name) ? 'chrome' : /بريف|brave/i.test(name) ? 'brave' : /فاير ?فوكس|firefox/i.test(name) ? 'firefox' : '')

const DOCUMENT = /\.(?:pdf|docx?|pptx?|xlsx?|csv|txt|epub|html?|svg|png|jpe?g|webp|mp4|mp3)$/i
const VIDEO = /^https:\/\/(?:(?:www|m)\.)?(?:youtube\.com\/(?:watch|shorts|live)|youtu\.be\/|netflix\.com\/watch|vimeo\.com\/\d|facebook\.com\/(?:watch|reel)|tiktok\.com\/@[^/]+\/video)/i
// Pages a browser opens by itself.
const NOTHING = /^https:\/\/(?:ntp\.msn\.com|www\.msn\.com\/[^/]+\/(?:feed|play)?\?|login\.|accounts\.google\.)/i

/** What a page is: a file from the disk or a document on the web, a video, a page. */
export function kindOf(url) {
  if (url.protocol === 'file:') return 'file'
  if (VIDEO.test(url.href)) return 'video'
  return DOCUMENT.test(url.pathname) && !/\.html?$/i.test(url.pathname) ? 'file' : 'page'
}
const titleOf = (title, url) => {
  const name = String(title ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (name && name !== url.href) return name.slice(0, 120)
  try {
    return decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '').slice(0, 120) || url.hostname
  } catch {
    return url.hostname || 'ملف'
  }
}

/** The rows of a history as pages: the newest first, every page once, nothing that no longer exists. */
export function pagesOf(rows, { exists = existsSync, platform = process.platform } = {}) {
  const pages = []
  const seen = new Set()
  for (const { url: address, title, at, profile } of rows) {
    const url = URL.parse(String(address))
    if (!url || !['http:', 'https:', 'file:'].includes(url.protocol) || url.username || url.password || url.href.length > 4000 || NOTHING.test(url.href)) continue
    const key = url.href.replace(/#.*$/, '')
    if (seen.has(key)) continue
    seen.add(key)
    if (url.protocol === 'file:') {
      try {
        // Another computer in the network is not asked for a file.
        if (url.host || !exists(fileURLToPath(url, { windows: platform === 'win32' }))) continue
      } catch {
        continue
      }
    }
    pages.push({ url: url.href, title: titleOf(title, url), at: Number(at), kind: kindOf(url), ...(profile && { profile }) })
  }
  return pages
}
const plain = (text) => text.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
/** The page that is meant: the last one, the last file, the last one about something. */
export function choose(pages, { what = 'page', query = '' } = {}) {
  const words = plain(query).split(/\s+/).filter((it) => it.length > 1)
  const about = words.length ? pages.filter(({ title, url }) => words.every((it) => plain(title + ' ' + url).includes(it))) : pages
  if (what === 'video') return about.find(({ kind }) => kind === 'video') ?? null
  // People call a page a file as well. An old document is not what they have in mind.
  const newest = about[0]
  if (what === 'file') return about.find(({ kind, at }) => kind === 'file' && newest.at - at < 3 * 86_400) ?? newest ?? null
  return newest ?? null
}

export function createBrowserHistory({ platform = process.platform, env = process.env, home = env.HOME ?? '', temp = tmpdir(), database = async (path) => new (await import('node:sqlite')).DatabaseSync(path, { readOnly: true }), exists = existsSync } = {}) {
  const base = ({ windows, linux }) => (platform === 'win32' ? (env[windows[0]] ? join(env[windows[0]], ...windows.slice(1)) : '') : home ? join(home, ...linux) : '')

  /** The last pages of one browser out of all its profiles. */
  async function read(name) {
    const it = BROWSERS[name]
    const folder = base(it)
    if (!folder || !exists(folder)) return []
    const profiles = (await readdir(folder, { withFileTypes: true }).catch(() => [])).filter((entry) => entry.isDirectory()).map((entry) => join(folder, entry.name)).filter((path) => exists(join(path, it.file))).slice(0, 12)
    const rows = []
    for (const profile of profiles) {
      // The browser keeps its own file locked while it runs. The copy is gone again a moment later.
      const copy = await mkdtemp(join(temp, 'natta-'))
      let db = null
      try {
        for (const end of ['', '-wal']) await copyFile(join(profile, it.file + end), join(copy, 'pages' + end)).catch((error) => {
          if (!end) throw error
        })
        db = await database(join(copy, 'pages'))
        for (const row of db.prepare(it.query).all()) rows.push({ ...row, profile: profile.split(/[\\/]/).at(-1) })
      } catch {
        // A profile that cannot be read is no reason to give up on the others.
      } finally {
        try {
          db?.close()
        } catch {}
        await rm(copy, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
      }
    }
    return pagesOf(rows.sort((a, b) => b.at - a.at), { exists, platform }).map((page) => ({ ...page, browser: name }))
  }
  return {
    /** `browser` "" is the one that was used last. */
    async pages(browser = '') {
      const all = await Promise.all((BROWSERS[browser] ? [browser] : Object.keys(BROWSERS)).map(read))
      return all.flat().sort((a, b) => b.at - a.at)
    },
    /** Where the program of a browser is. "" when it is not installed. */
    program(browser) {
      if (platform !== 'win32') return ''
      return PROGRAMS.filter((name) => env[name]).map((name) => join(env[name], ...BROWSERS[browser].exe)).find((path) => exists(path)) ?? ''
    },
  }
}
