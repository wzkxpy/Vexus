import { createApp } from 'vue'
import PlayDock from './PlayDock.vue'
import './index.css'

// 小窗单独挂载，避免初始化游戏库、路由和主窗口事件。
async function mount() {
  const api = window.playDock!
  const snapshot = await api.snapshot()
  document.documentElement.dataset.theme = snapshot.theme
  createApp(PlayDock, { snapshot }).mount('#app')
  requestAnimationFrame(() => requestAnimationFrame(() => void api.act('ready').catch(() => window.close())))
}

void mount().catch(() => window.close())
