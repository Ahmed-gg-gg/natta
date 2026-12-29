// "لما التحميل يخلص اقفلي الجهاز", "لما الفيلم يخلص نيمي الجهاز": waits until something on this computer is over.
// What it looks at (half finished files, the speed of the network, whether there is sound, which windows are
// open) stays here and is never kept.
import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { belongsTo } from './window-control.mjs'
import { inMeeting } from './meeting.mjs'

/** What browsers and download programs call a file until all of it is there. */
const PART = /\.(?:crdownload|part|partial|opdownload|download|downloading|!ut|!qb|bc!|td|aria2|fdmdownload|dtapart)$/i
const FRESH_MS = 3 * 60_000
// Bytes a second. A page that is open somewhere needs less, a download that is slower than this is no fun.
const FAST = 100_000
const QUIET = 0.002
// How many looks in a row have to be calm. Films have silent moments, and a finished game is still unpacked.
const CALM = { part: 2, download: 9, sound: 18, meeting: 2, program: 2 }

/** Bytes this computer received since it was started. */
export async function receivedBytes(platform = process.platform) {
  if (platform === 'linux') {
    const lines = (await readFile('/proc/net/dev', 'utf8')).split('\n').slice(2)
    return lines.map((line) => /^\s*(?!lo:)[^:]+:\s*(\d+)/.exec(line)).reduce((sum, found) => sum + Number(found?.[1] ?? 0), 0)
  }
  if (platform !== 'win32') return NaN
  // The first two numbers are the bytes, in every language of Windows.
  const text = await new Promise((done) => execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'netstat.exe'), ['-e'], { windowsHide: true, timeout: 5000 }, (error, out) => done(error ? '' : String(out))))
  return Number(/(\d+)\s+\d+/.exec(text)?.[1] ?? NaN)
}

/**
 * @param {object} tools `folders()` where downloads arrive, `windows()`, `ear` (`open()` and `level()`, how loud the
 * computer was since the last time), `awake()` keeps the computer from sleeping and returns how to end that
 */
export function createAfter({ folders, windows, ear, awake = () => () => {}, received = receivedBytes, now = Date.now, everyMs = 10_000 }) {
  const wait = (ms, signal) => new Promise((done, failed) => {
    signal?.throwIfAborted()
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', () => (clearTimeout(timer), failed(signal.reason)), { once: true })
  })
  async function parts() {
    for (const folder of folders()) {
      for (const name of await readdir(folder).catch(() => [])) {
        if (!PART.test(name)) continue
        // Something that broke off last week is not under way.
        const at = await stat(join(folder, name)).then(({ mtimeMs }) => mtimeMs, () => 0)
        if (now() - at < FRESH_MS) return true
      }
    }
    return false
  }
  let last = null
  async function speed() {
    const [bytes, at] = [await received(), now()]
    const before = last
    last = { bytes, at }
    if (!before || !Number.isFinite(bytes) || !Number.isFinite(before.bytes) || at <= before.at) return 0
    // Windows counts to 4 GB and begins again.
    const more = bytes - before.bytes
    return ((more < 0 ? more + 2 ** 32 : more) / (at - before.at)) * 1000
  }

  const isOpen = (what, name) => windows().some((window) => (what === 'meeting' ? inMeeting(window) || /^meet [-–—] |google meet|(?:meeting|اجتماع).*(?:teams|webex)/i.test(window.title ?? '') : belongsTo(name, window)))
  return {
    /**
     * Looks whether it goes on right now.
     * @returns {Promise<{over: (signal?: AbortSignal) => Promise<void>}|null>} null: nothing like that is going on
     */
    async begin(what, name = '', signal) {
      let kind = what
      let goesOn = async () => isOpen(what, name)
      let close = () => {}
      if (what === 'download') {
        kind = (await parts()) ? 'part' : 'download'
        goesOn = kind === 'part' ? parts : async () => (await speed()) > FAST || parts()
        last = null
        if (kind === 'download') await speed()
      } else if (what === 'sound') {
        if (!(await ear.open())) return null
        close = ear.close
        goesOn = async () => (await ear.level()) > QUIET
      }
      let found = false
      try {
        // A download breathes, and people pause between two sentences.
        for (let i = 0; i < 4 && !found; i++) {
          if (kind === 'download' || kind === 'sound') await wait(everyMs * 0.4, signal)
          found = await goesOn()
          if (kind !== 'download' && kind !== 'sound') break
        }
      } finally {
        if (!found) close()
      }
      if (!found) return null
      return {
        async over(signal) {
          const sleepy = awake()
          try {
            for (let calm = 0; calm < CALM[kind]; ) {
              await wait(everyMs, signal)
              calm = (await goesOn().catch(() => true)) ? 0 : calm + 1
            }
          } finally {
            sleepy()
            close()
          }
        },
      }
    },
  }
}
