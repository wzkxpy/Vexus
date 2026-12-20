import { BrowserWindow } from 'electron';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

export function createWindow(options: { show?: boolean } = {}) {
  const win = new BrowserWindow({
    width: 1160,
    height: 730,
    show: options.show ?? true,

    autoHideMenuBar: true,   // 隐藏菜单栏
    frame: false,            // 隐藏标题栏
    titleBarStyle: 'hidden', // MacOS 隐藏标题栏

    webPreferences: {
      preload: join(__dirname, '../../dist/preload/index.js'),  // 预加载脚本路径
      contextIsolation: true, // 启用上下文隔离
      nodeIntegration: false, // 禁用 Node.js 集成
      sandbox: true,          // 启用沙箱模式
    },
  });

  // 根据环境变量判断是加载开发服务器还是本地文件
  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    // 生产环境加载 dist 目录下的文件
    win.loadFile(join(__dirname, '../renderer/index.html'));
  }
  return win;
}

export function createDockWindow() {
  // Windows 普通无边框窗口仍有最小宽度。透明窗口可把真实命中区域收窄到把手。
  const win = new BrowserWindow({
    show: false, width: 12, height: 64, frame: false, thickFrame: false,
    transparent: true, hasShadow: false, resizable: false, maximizable: false,
    fullscreenable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true,
    webPreferences: {
      preload: join(__dirname, '../../dist/preload/index.js'),
      additionalArguments: ['--vexus-play-dock'],
      sandbox: true, contextIsolation: true, nodeIntegration: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  return win
}

export function loadDockWindow(win: BrowserWindow) {
  return process.env.VITE_DEV_SERVER_URL
    ? win.loadURL(new URL('dock.html', process.env.VITE_DEV_SERVER_URL).href)
    : win.loadFile(join(__dirname, '../renderer/dock.html'))
}
