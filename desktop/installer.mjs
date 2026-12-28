// "نزّليلي VLC": programs come from winget, the package manager of Windows, which downloads them from their
// makers and checks what it downloaded. Nothing from a search result or a web page is ever run.
import { execFile } from 'node:child_process'

const ID = /^[A-Za-z0-9][\w+-]*(?:\.[\w+-]+){1,5}$/
// Asked for so often that nobody should have to search.
const KNOWN = {
  vlc: 'VideoLAN.VLC', 'vlc media player': 'VideoLAN.VLC', 'في ال سي': 'VideoLAN.VLC', chrome: 'Google.Chrome', 'google chrome': 'Google.Chrome', كروم: 'Google.Chrome', firefox: 'Mozilla.Firefox', فايرفوكس: 'Mozilla.Firefox',
  brave: 'Brave.Brave', opera: 'Opera.Opera', winrar: 'RARLab.WinRAR', 'وين رار': 'RARLab.WinRAR', '7zip': '7zip.7zip', '7-zip': '7zip.7zip', telegram: 'Telegram.TelegramDesktop', تليجرام: 'Telegram.TelegramDesktop',
  discord: 'Discord.Discord', ديسكورد: 'Discord.Discord', zoom: 'Zoom.Zoom', زوم: 'Zoom.Zoom', spotify: 'Spotify.Spotify', سبوتيفاي: 'Spotify.Spotify', steam: 'Valve.Steam', ستيم: 'Valve.Steam', 'epic games': 'EpicGames.EpicGamesLauncher',
  'visual studio code': 'Microsoft.VisualStudioCode', 'vs code': 'Microsoft.VisualStudioCode', python: 'Python.Python.3.13', git: 'Git.Git', nodejs: 'OpenJS.NodeJS.LTS', 'node.js': 'OpenJS.NodeJS.LTS', obs: 'OBSProject.OBSStudio', 'obs studio': 'OBSProject.OBSStudio',
  'notepad++': 'Notepad++.Notepad++', anydesk: 'AnyDesk.AnyDesk', teamviewer: 'TeamViewer.TeamViewer', gimp: 'GIMP.GIMP', blender: 'BlenderFoundation.Blender', audacity: 'Audacity.Audacity', libreoffice: 'TheDocumentFoundation.LibreOffice', 'k-lite': 'CodecGuide.K-LiteCodecPack.Standard',
  qbittorrent: 'qBittorrent.qBittorrent', 'internet download manager': 'Tonec.InternetDownloadManager', idm: 'Tonec.InternetDownloadManager', whatsapp: '9NKSQGP7F2NH', واتساب: '9NKSQGP7F2NH', 'acrobat reader': 'Adobe.Acrobat.Reader.64-bit', 'adobe reader': 'Adobe.Acrobat.Reader.64-bit',
}
const QUIET = ['--accept-source-agreements', '--disable-interactivity']

/** Names and ids out of the table `winget search` prints, in any language of Windows. */
export function readSearch(output) {
  const lines = String(output).split(/\r?\n/).map((line) => line.slice(line.lastIndexOf('\r') + 1))
  const rule = lines.findIndex((line) => /^-{10,}\s*$/.test(line.trim()))
  if (rule < 1) return []
  return lines.slice(rule + 1).map((line) => {
    const cells = line.trim().split(/\s{2,}|(?<=\S)\s(?=\S*\.\S+\s)/)
    const at = cells.findIndex((cell, i) => i > 0 && ID.test(cell))
    return at > 0 ? { name: cells.slice(0, at).join(' ').trim(), id: cells[at] } : null
  }).filter(Boolean)
}

export function createInstaller({ platform = process.platform, run = execFile } = {}) {
  const winget = (args, { signal, timeout = 25_000 } = {}) => new Promise((done) => {
    run('winget', args, { signal, timeout, windowsHide: true, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (error, stdout = '') => done({ code: error ? error.code ?? 1 : 0, out: String(stdout), error }))
  })
  return {
    async available() {
      return platform === 'win32' && (await winget(['--version'], { timeout: 8000 })).code === 0
    },
    /** The package this name means, or null. */
    async find(name, { id = '', signal } = {}) {
      const known = KNOWN[String(name).toLowerCase().trim()] ?? (ID.test(id) ? id : '')
      if (known) {
        const { code, out } = await winget(['show', '--id', known, '--exact', ...QUIET], { signal })
        // "Found VLC media player [VideoLAN.VLC]", in the language of the computer.
        const title = new RegExp(`^\\s*(?:\\S+ )?(.+?) \\[${known.replace(/[.+-]/g, '\\$&')}\\]`, 'mi').exec(out)?.[1]
        if (code === 0) return { id: known, name: title ?? name }
      }
      const { out } = await winget(['search', name, '--source', 'winget', '--count', '12', ...QUIET], { signal })
      const list = readSearch(out)
      const word = String(name).toLowerCase()
      return list.find((it) => it.name.toLowerCase() === word) ?? list.find((it) => it.name.toLowerCase().startsWith(word)) ?? list.find((it) => it.id.toLowerCase().includes(word.replace(/\s+/g, ''))) ?? null
    },
    async install({ id }, { signal } = {}) {
      const { code, out } = await winget(['install', '--id', id, '--exact', '--silent', '--accept-package-agreements', ...QUIET], { signal, timeout: 15 * 60_000 })
      if (code === 0) return { ok: true }
      // Installed already and nothing newer: that is what was wanted.
      if (/0x8A15002B|0x8A150061|-1978335189|-1978335135/i.test(out + ' ' + code) || [-1978335189, -1978335135, 2316632107, 2316632161].includes(Number(code))) return { ok: true, already: true }
      return { ok: false, reason: /0x8A150109|cancel|1602|1223/i.test(out) ? 'cancelled' : 'failed' }
    },
  }
}
