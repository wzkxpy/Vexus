/// <reference types="vite/client" />
import type { MainWindowAPI } from '@/shared/ipc'
import type { PlayDockAPI } from '@/shared/types/playDock'

declare global {
  interface Window extends MainWindowAPI {
    /** 仅贴边窗口注入。 */
    playDock?: PlayDockAPI
  }
}
