const { app, BrowserWindow, screen, ipcMain } = require('electron')
const path = require('path')

// macOS transparent window requires this
app.commandLine.appendSwitch('disable-gpu-sandbox')
app.commandLine.appendSwitch('enable-transparent-visuals')

const isDev = !app.isPackaged
const VITE_PORT = 3215

let mainWindow

function createWindow() {
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize

  mainWindow = new BrowserWindow({
    width: 400,
    height: 600,
    x: screenWidth - 420,
    y: screenHeight - 620,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    vibrancy: undefined,
    visualEffectState: undefined,
    roundedCorners: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  // Click-through on transparent areas
  mainWindow.setIgnoreMouseEvents(true, { forward: true })

  if (isDev) {
    mainWindow.loadURL(`http://localhost:${VITE_PORT}`)
    // Uncomment to debug:
    mainWindow.webContents.openDevTools({ mode: 'detach' })
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // Handle mouse events forwarding from renderer
  ipcMain.on('set-ignore-mouse-events', (event, ignore, opts) => {
    mainWindow?.setIgnoreMouseEvents(ignore, opts)
  })

  // Handle window dragging from renderer
  ipcMain.on('start-window-drag', (event) => {
    if (mainWindow) {
      // Use startDrag if available (Electron 28+)
      if (mainWindow.startDrag) {
        mainWindow.startDrag()
      } else {
        // Fallback: move window manually
        const [x, y] = mainWindow.getPosition()
        mainWindow.setPosition(x, y)
      }
    }
  })

  // Handle window movement from renderer
  ipcMain.on('move-window', (event, deltaX, deltaY) => {
    if (mainWindow) {
      const [x, y] = mainWindow.getPosition()
      mainWindow.setPosition(x + deltaX, y + deltaY)
    }
  })

  // Get global cursor position
  ipcMain.handle('get-cursor-position', () => {
    if (!mainWindow) return { x: 0, y: 0 }
    const { screen } = require('electron')
    const cursor = screen.getCursorScreenPoint()
    const [winX, winY] = mainWindow.getPosition()
    return {
      x: cursor.x - winX,
      y: cursor.y - winY,
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(createWindow)

app.on('window-all-closed', () => {
  app.quit()
})

app.on('activate', () => {
  if (mainWindow === null) createWindow()
})
