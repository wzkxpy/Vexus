// src/main/settings.ts
import Store from 'electron-store'
import { DEFAULT_THEME, isAppTheme, type Settings } from '@/shared/types'
import { ProxyAgent } from 'undici'

export type { Settings } from '@/shared/types'


const store = new Store<Settings>({
  defaults: {
    autoLaunch: false,
    autoDockOnLaunch: false,
    theme: DEFAULT_THEME,
    gameTitle: 'Local',
    playtimeFormat: 'detail',
    bangumiToken: '',
    magpiePath: '',
    screenshotHotkey: 'Ctrl+Alt+S',
    magpieHotkey: '',
    subTitle: true,
    proxy: {
      enabled: false,
      protocol: 'http',
      host: '',
      port: 7890
    },
    gameSortType: 'addedAt',
    gameSortOrder: 'asc',
    ignoreShortSessionSeconds: 0
  }
})

// 将旧版浅色、跟随系统及未知值统一迁移为默认主题，保留已选深色。
if (!isAppTheme(store.get('theme'))) store.set('theme', DEFAULT_THEME)

export function getSettings(): Settings {
  return store.store
}

export function getSetting<K extends keyof Settings>(
  key: K
): Settings[K] {
  return store.get(key)
}

export function setSetting<K extends keyof Settings>(
  key: K,
  value: Settings[K]
) {
  store.set(key, value)
}

let cachedProxyAgent: ProxyAgent | undefined
let cachedProxyUrl: string | undefined

function closeCachedProxyAgent() {
  if (!cachedProxyAgent) return
  void cachedProxyAgent.close().catch(() => {})
  cachedProxyAgent = undefined
  cachedProxyUrl = undefined
}

// 复用同一个 ProxyAgent，避免每个请求都新建连接池。
export function getProxyAgent() {
  const proxy = getSetting('proxy')
  if (!proxy.enabled || !proxy.host.trim()) {
    closeCachedProxyAgent()
    return undefined
  }

  const url = `${proxy.protocol}://${proxy.host}:${proxy.port}`
  if (cachedProxyAgent && cachedProxyUrl === url) {
    return cachedProxyAgent
  }

  closeCachedProxyAgent()
  cachedProxyAgent = new ProxyAgent(url)
  cachedProxyUrl = url
  return cachedProxyAgent
}
