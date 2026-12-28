// "شغلي إذاعة القرآن الكريم": plays a station in a window nobody sees. Because it plays inside Natta, the
// microphone knows this sound and leaves it out, and she still hears her name.
const PATIENCE_MS = 9000

export function createRadio({ electron, onState = () => {} }) {
  const { BrowserWindow } = electron
  let win = null
  let playing = null

  function stop() {
    const was = playing
    playing = null
    if (win && !win.isDestroyed()) win.destroy()
    win = null
    if (was) onState(null)
    return Boolean(was)
  }
  /** Plays the first of these stations that answers. @returns {Promise<string|null>} its name */
  async function play(stations, { signal } = {}) {
    stop()
    const mine = (win = new BrowserWindow({
      show: false, width: 200, height: 100, skipTaskbar: true, focusable: false, title: 'Natta radio',
      webPreferences: { partition: 'natta-radio', sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    }))
    mine.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    mine.webContents.on('will-navigate', (event) => event.preventDefault())
    await mine.loadURL('data:text/html,<title>Natta radio</title>')
    for (const { name, url } of stations.slice(0, 4)) {
      signal?.throwIfAborted()
      if (win !== mine) return null
      const works = await mine.webContents.executeJavaScript(`new Promise((done) => {
        window.radio?.pause()
        const it = window.radio = new Audio(${JSON.stringify(url)})
        it.volume = 0.85
        it.onplaying = () => done(true)
        it.onerror = () => done(false)
        setTimeout(() => done(false), ${PATIENCE_MS})
        it.play().catch(() => done(false))
      })`).catch(() => false)
      if (win !== mine) return null
      if (works) {
        playing = name
        onState(name)
        return name
      }
    }
    stop()
    return null
  }
  return { play, stop, name: () => playing }
}
