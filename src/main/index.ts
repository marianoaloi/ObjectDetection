import { join } from 'node:path'
import { electronApp, is } from '@electron-toolkit/utils'
import { app, BrowserWindow, dialog, ipcMain, session } from 'electron'
import icon from '../../build/icon.png?asset'
import { IPC_CHANNELS } from '../shared/ipc'
import { registerIpc } from './ipc/register'
import { registerImageProtocol, registerImageScheme } from './protocol/register'
import { PathApprovals } from './services/approvals'
import { DatabaseCreator } from './services/createDatabase'
import { pickFile, pickFolder } from './services/dialogs'
import { Workspace } from './services/workspace'

const WINDOW_BACKGROUND = '#121212'
let mainWindow: BrowserWindow | null = null

registerImageScheme()

function reportFatal(message: string, error: unknown): void {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error)
  console.error(`[main] ${message}`, error)
  dialog.showErrorBox('ObjectDetection', `${message}\n\n${detail}`)
  app.exit(1)
}

function devServerUrl(): string | null {
  const url = process.env['ELECTRON_RENDERER_URL']
  return is.dev && url ? url : null
}

function lockDownNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event, url) => {
    const dev = devServerUrl()
    const allowed = dev !== null && URL.canParse(url) && new URL(url).origin === new URL(dev).origin
    if (!allowed) event.preventDefault()
  })
}

function denyAllPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1500,
    height: 950,
    show: false,
    backgroundColor: WINDOW_BACKGROUND,
    title: 'ObjectDetection',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true
    }
  })
  win.removeMenu()
  win.once('ready-to-show', () => win.show())
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })
  lockDownNavigation(win)
  const dev = devServerUrl()
  const loading = dev ? win.loadURL(dev) : win.loadFile(join(__dirname, '../renderer/index.html'))
  loading.catch((error: unknown) => reportFatal('Failed to load the user interface.', error))
  return win
}

/** The app's own page: the dev server origin, or the bundled renderer index.html. */
function isAppFrame(url: string): boolean {
  if (!URL.canParse(url)) return false
  const dev = devServerUrl()
  if (dev !== null) return new URL(url).origin === new URL(dev).origin
  return url.startsWith('file://') && decodeURIComponent(url).replace(/\\/g, '/').toLowerCase().includes('/renderer/index.html')
}

async function onReady(): Promise<void> {
  electronApp.setAppUserModelId('br.com.aloi.objectdetection')
  denyAllPermissions()
  const userDataDir = app.getPath('userData')
  const approvals = await PathApprovals.load(join(userDataDir, 'approvals.json'))
  const workspace = new Workspace(approvals)
  const creator = new DatabaseCreator({
    approvals,
    exclusive: (task) => workspace.exclusive(task),
    onProgress: (progress) => {
      if (mainWindow !== null && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send(IPC_CHANNELS.onCreateProgress, progress)
      }
    }
  })
  registerImageProtocol(() => workspace.root)
  registerIpc({
    ipc: ipcMain,
    isTrusted: (event) =>
      mainWindow !== null && event.sender === mainWindow.webContents && isAppFrame(event.senderFrame?.url ?? ''),
    workspace,
    creator,
    approvals,
    userDataDir,
    pickFolder: (title) => pickFolder(mainWindow, title),
    pickFile: (title, filters) => pickFile(mainWindow, title, filters)
  })
  mainWindow = createMainWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow()
  })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore()
    mainWindow?.focus()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.whenReady().then(onReady).catch((error: unknown) => reportFatal('Startup failed.', error))
}
