const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  // For future use: communicate with main process
  setIgnoreMouseEvents: (ignore, opts) => {
    ipcRenderer.send('set-ignore-mouse-events', ignore, opts)
  },
  // Window dragging support
  startWindowDrag: () => {
    ipcRenderer.send('start-window-drag')
  },
  // Window movement support
  moveWindow: (deltaX, deltaY) => {
    ipcRenderer.send('move-window', deltaX, deltaY)
  },
  // Get global cursor position
  getCursorPosition: () => {
    return ipcRenderer.invoke('get-cursor-position')
  },
})
