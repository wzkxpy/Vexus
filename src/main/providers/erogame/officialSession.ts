import { BrowserWindow, Menu, session } from 'electron'
import type { Settings } from '@/shared/types'
import { gamePageUrl, parseGameMedian } from './client'

let activeProxy: string | undefined
let lastRequestAt = 0
const MIN_REQUEST_INTERVAL_MS = 2500
const BACKGROUND_TIMEOUT_MS = 30000
const DETAIL_TIMEOUT_MS = 30000

// 只在本次运行中保留官网会话。游戏详情窗口与评分请求共用它，不读取浏览器或主窗口的 Cookie。
async function officialSession(proxy: Settings['proxy']) {
  const site = session.fromPartition('erogamescape')
  const rules = proxy.enabled && proxy.host.trim() ? `${proxy.protocol}://${proxy.host}:${proxy.port}` : ''
  if (rules !== activeProxy) {
    await site.setProxy(rules ? { mode: 'fixed_servers', proxyRules: rules } : { mode: 'direct' })
    await site.closeAllConnections()
    activeProxy = rules
  }
  return site
}

export async function importGameMedian(
  parent: BrowserWindow, id: string, proxy: Settings['proxy'], mode: 'background' | 'manual'
) {
  const target = new URL(gamePageUrl(id))
  if (mode === 'background') {
    const wait = lastRequestAt + MIN_REQUEST_INTERVAL_MS - Date.now()
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
    lastRequestAt = Date.now()
  }
  const site = await officialSession(proxy)
  if (parent.isDestroyed()) return null
  site.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  site.setPermissionCheckHandler(() => false)
  const win = new BrowserWindow({
    parent, modal: true, show: mode === 'manual', width: 960, height: 720, autoHideMenuBar: true,
    title: '批评空间 · 自动读取「中央値」，也可选中分数后右键导入',
    webPreferences: { session: site, sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  const contents = win.webContents
  contents.setAudioMuted(true)
  win.on('page-title-updated', event => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const allowed = (url: string) => URL.canParse(url) && new URL(url).origin === target.origin
  contents.on('will-navigate', (event, url) => {
    if (!allowed(url)) event.preventDefault()
  })
  contents.on('will-redirect', (event, url, _inPlace, mainFrame) => {
    if (mainFrame && !allowed(url)) event.preventDefault()
  })
  function isGamePage() {
    if (contents.isDestroyed() || !allowed(contents.getURL())) return false
    const url = new URL(contents.getURL())
    return url.pathname === target.pathname && url.searchParams.get('game') === id
  }

  return new Promise<number | null>((resolve, reject) => {
    let background = mode === 'background'
    let poll: ReturnType<typeof setTimeout> | undefined
    let navigation = 0
    let checking = false
    let timeout = background ? setTimeout(() => fail(checking
      ? '官网安全检查尚未完成，可打开官网查看。'
      : '官网详情页加载超时，请稍后重试。'), BACKGROUND_TIMEOUT_MS) : undefined
    win.once('closed', () => {
      clearTimeout(timeout)
      clearTimeout(poll)
      resolve(null)
    })
    function fail(message: string) {
      if (win.isDestroyed()) return
      reject(new Error(message))
      win.destroy()
    }
    function finish(score: number) {
      if (!isGamePage()) return
      resolve(score)
      win.destroy()
    }
    // 验证可能触发整页跳转。旧页面的异步结果不能影响新页面。
    contents.on('did-start-navigation', ({ isSameDocument, isMainFrame }) => {
      if (!isMainFrame || isSameDocument) return
      checking = false
      navigation++
      clearTimeout(poll)
    })
    // 安全检查结束后，给实际详情页单独的加载时间，避免跳转时刚好超时。
    let detailStarted = false
    contents.on('did-navigate', (_event, _url, status) => {
      if (!background || detailStarted || status !== 200 || !isGamePage()) return
      detailStarted = true
      clearTimeout(timeout)
      timeout = setTimeout(() => fail('官网详情页读取超时，请稍后重试。'), DETAIL_TIMEOUT_MS)
    })
    contents.on('dom-ready', () => {
      void inspectPage(navigation, Date.now())
    })
    async function inspectPage(version: number, started: number) {
      if (win.isDestroyed() || version !== navigation) return
      try {
        const { rows, verification, loaded, pending } = await contents.executeJavaScriptInIsolatedWorld(1001, [{ code: `(() => {
          const text = document.body?.innerText.slice(0, 1000) || ''
          return {
            loaded: document.readyState === 'complete',
            pending: !!document.querySelector('#challenge-stage, #challenge-running')
              || /正在进行安全验证|正在验证您是否|performing security verification|verifying you are human|セキュリティ確認中/i.test(text),
            rows: Array.from(document.querySelectorAll('tr'), row =>
              Array.from(row.cells, cell => cell.offsetWidth ? cell.innerText.trim().slice(0, 64) : '')
            ).filter((cells, i, rows) => [cells, rows[i-1]].some(row =>
              row?.some(cell => cell.includes('中央値')))),
            verification: Array.from(document.querySelectorAll('iframe[src^="https://challenges.cloudflare.com/"], #turnstile-wrapper, #challenge-stage input[type="checkbox"]'))
              .some(el => el.offsetWidth > 0 && el.offsetHeight > 0 && getComputedStyle(el).visibility === 'visible')
              || /verify (that )?you are human|请验证您是真人|请确认您是真人|请验证您不是|人間であることを確認してください/i.test(text)
          }
        })()` }])
        if (win.isDestroyed() || version !== navigation) return
        checking = pending
        const score = isGamePage() ? parseGameMedian(rows) : undefined
        if (score !== undefined) return finish(score)
        // 给网站自动加载留出时间。只显示原窗口，由用户自行完成交互。
        if (background && verification && Date.now() - started >= 2000) {
          background = false
          clearTimeout(timeout)
          win.show()
        }
        if (loaded && !checking && !verification && Date.now() - started >= 5000) {
          if (background) fail('未能读取官网评分，可打开详情页选中分数后右键导入。')
          return
        }
      } catch {
        if (win.isDestroyed() || version !== navigation) return
      }
      poll = setTimeout(() => void inspectPage(version, started), background ? 500 : 1000)
    }
    contents.on('context-menu', (_event, params) => {
      const text = params.selectionText.trim()
      if (!isGamePage() || !/^\d{1,3}(?:\.\d+)?$/.test(text) || Number(text) > 100) return
      Menu.buildFromTemplate([{ label: '导入评分 ' + text, click: () => finish(Number(text)) }]).popup({ window: win })
    })
    void win.loadURL(target.href).catch((error) => {
      if (win.isDestroyed() || error.code === 'ERR_ABORTED') return
      fail('无法加载批评空间游戏详情页，请检查网络或代理设置')
    })
  })
}
