// Every program the Start menu of Windows shows, store apps such as WhatsApp and the Calculator
// included, and how to open one of them. Folders with shortcuts only know half of the programs.
import { execFile as execFileCallback, spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import { normalizeAppName } from '../src/fast.mjs'
import { resolvePowerShellCommand } from './tts.mjs'

/** The folder Windows keeps all of them in. A path below it is this name and the ID of the program. */
export const START = 'shell:AppsFolder'
// The folder itself, not the Get-StartApps command: that one is a script, and Windows does not run
// scripts until somebody allows them.
const SCRIPT = "$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=New-Object Text.UTF8Encoding $false;" +
  "$folder=(New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder');ConvertTo-Json -Compress @($folder.Items()|ForEach-Object{@{Name=$_.Name;AppID=$_.Path}})"
// Entries beside a program that do not open the program. Nobody asks for them by voice, and an
// uninstaller must never be a near match for the program it removes.
const BESIDE = /\b(?:un-?install(?:er)?|remove|read ?me|release notes|what'?s new|change ?log|licen[cs]e|manual|user'?s? guide|getting started|documentation|help|faq|web ?site|home ?page|support|report (?:a )?problem|safe mode|reset (?:settings|preferences))\b|إلغاء (?:ال)?تثبيت|إزالة/iu
const PAPER = /^(?:https?|mailto):|\.(?:url|txt|html?|pdf|chm|hlp|rtf|log|ini|bat|cmd|ps1)$/i
// "Spotify - Shortcut.lnk", as Windows calls what it puts on the desktop.
const COPY = /\s+-\s+(?:shortcut|اختصار)(?:\s*\(\d+\))?$/iu
// The ID of a game that belongs to a launcher: steam://rungameid/730. Not a drive: C:\.
const LINK = /^[a-z][a-z\d+.-]+:(?!\\)/i
const FRESH_MS = 10 * 60_000
const RETRY_MS = 60_000
const ICONS_MS = 20_000

export const isBeside = (name) => BESIDE.test(name)

/** @returns {{name: string, id: string}[]} one entry per name, without the clutter. */
export function parseStartApps(text) {
  let data
  try {
    data = JSON.parse(String(text).replace(/^\ufeff/, ''))
  } catch {
    return []
  }
  const found = new Map()
  for (const item of (Array.isArray(data) ? data : [data]).slice(0, 3000)) {
    const name = typeof item?.Name === 'string' ? item.Name.replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim() : ''
    const id = typeof item?.AppID === 'string' ? item.AppID.trim() : ''
    if (!name || !id || name.length > 120 || id.length > 500 || /[\u0000-\u001f"]/.test(name + id) || id.includes('..') || BESIDE.test(name) || PAPER.test(id)) continue
    const key = normalizeAppName(name)
    // Two profiles of one browser share its name. The shorter ID is the program itself.
    if (!found.has(key) || id.length < found.get(key).id.length) found.set(key, { name, id })
  }
  return [...found.values()]
}

/** The icons on the desktop itself. Many games and portable programs are nowhere else. */
export function desktopIcons(folders, readDir = readdirSync) {
  const found = []
  for (const folder of folders) {
    let files
    try {
      files = readDir(folder, { withFileTypes: true })
    } catch {
      continue
    }
    for (const file of files.slice(0, 1000)) {
      const [, base, kind] = /^([^"\u0000-\u001f]{1,120})\.(lnk|url|exe)$/i.exec(file.name) ?? []
      if (!kind || !file.isFile()) continue
      const name = base.replace(COPY, '').trim()
      const loose = kind.toLowerCase() === 'exe'
      if (!name || BESIDE.test(name) || (loose && /setup|install|update/i.test(name))) continue
      const path = win32.join(folder, file.name)
      // A bare program file is opened for the person who asks for it, never because a model wants to.
      found.push(Object.freeze({ name, path, appId: 'icon:' + path.toLowerCase(), platform: 'win32', aliases: Object.freeze([]), ...(loose && { loose }) }))
    }
  }
  return found
}

/** Linux: opening a .desktop file shows its text in an editor. Launching it starts the program. */
export async function launchEntry(path, { execFile = promisify(execFileCallback) } = {}) {
  for (const [command, ...args] of [['gio', 'launch', path], ['gtk-launch', posix.basename(path)]]) {
    try {
      await execFile(command, args, { timeout: 10_000 })
      return ''
    } catch {}
  }
  return 'launch'
}

export function createStartApps({ platform = process.platform, env = process.env, execFile = promisify(execFileCallback), start = spawn, now = () => Date.now(), onChange = () => {}, load = () => null, save = () => {}, desktops = [], readDir = readdirSync } = {}) {
  const entry = ({ name, id }) => Object.freeze({ name, id, path: START + '\\' + id, appId: 'aumid:' + id, aumid: id, platform: 'win32', aliases: Object.freeze([]) })
  // The list of the last start, checked like a fresh one. Right after signing in Windows is slow to answer.
  let entries = platform === 'win32' ? parseStartApps(JSON.stringify(load() ?? [])).map(entry) : []
  let roots = null
  let loadedAt = 0
  let triedAt = 0
  let loading = null
  let icons = { at: -Infinity, key: '', list: [] }
  let last = { links: null, entries: null, icons: null, merged: null }

  function onDesktop() {
    if (now() - icons.at < ICONS_MS) return icons.list
    const list = desktopIcons(desktops, readDir)
    const key = list.map(({ path }) => path).join('\n')
    icons = { at: now(), key, list: key === icons.key ? icons.list : list }
    return icons.list
  }

  /** Asks Windows again. Quick answers come from the last list meanwhile. */
  function refresh({ force = false } = {}) {
    if (platform !== 'win32') return Promise.resolve(false)
    if (force) icons.at = -Infinity
    if (loading) return loading
    if (now() - triedAt < (force ? 1000 : loadedAt ? FRESH_MS : RETRY_MS)) return Promise.resolve(false)
    triedAt = now()
    loading = execFile(resolvePowerShellCommand({ env }), ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true, timeout: 25_000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' })
      .then(({ stdout }) => {
        const list = parseStartApps(stdout)
        if (!list.length) return false
        loadedAt = now()
        if (JSON.stringify(list) === JSON.stringify(entries.map(({ name, id }) => ({ name, id })))) return false
        entries = list.map(entry)
        save(list.map(({ name, id }) => ({ Name: name, AppID: id })))
        onChange()
        return true
      })
      .catch(() => false)
      .finally(() => (loading = null))
    return loading
  }

  /** The shortcuts found in the folders and on the desktop, completed with everything else Windows shows. Same object until something changes. */
  function merge(snapshot) {
    if (platform !== 'win32' || !snapshot) return snapshot
    const shown = onDesktop()
    if (last.links === snapshot.apps && last.entries === entries && last.icons === shown) return last.merged
    const names = new Set(entries.map(({ name }) => normalizeAppName(name)))
    const links = []
    for (const app of [...snapshot.apps, ...shown]) {
      const key = normalizeAppName(app.name)
      // The same shortcut for everybody and for this person is one program.
      if (names.has(key) || BESIDE.test(app.name)) continue
      names.add(key)
      links.push(app)
    }
    roots = Object.freeze([...snapshot.roots, START, ...desktops])
    last = { links: snapshot.apps, entries, icons: shown, merged: Object.freeze({ ...snapshot, roots, apps: Object.freeze([...entries, ...links]) }) }
    return last.merged
  }

  /** Opens an entry of the Start menu the way a click on it does. Resolves with '' or a reason. */
  function open(path) {
    const id = path.slice(START.length + 1)
    return new Promise((done) => {
      const child = start(win32.join(env.SystemRoot || env.SYSTEMROOT || env.windir || 'C:\\Windows', 'explorer.exe'), [LINK.test(id) ? id : path], { detached: true, stdio: 'ignore', windowsHide: false })
      child.once('error', (error) => done(error.message || 'explorer'))
      child.once('spawn', () => {
        child.unref()
        done('')
      })
    })
  }

  return { refresh, merge, open, isStartPath: (path) => String(path).startsWith(START + '\\'), get size() {
    return entries.length
  } }
}
