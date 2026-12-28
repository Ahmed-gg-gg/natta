const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('natta', {
  call: (op, value) => ipcRenderer.invoke('natta:call', op, value),
  sound: (samples) => ipcRenderer.send('natta:sound', samples),
  on: (callback) => {
    const handler = (_event, op, value) => callback(op, value)
    ipcRenderer.on('natta:event', handler)
    return () => ipcRenderer.removeListener('natta:event', handler)
  },
})
