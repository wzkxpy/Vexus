import type { Memory } from '@/shared/types/memory'
import { EventEmitter } from 'node:events'

// 游玩服务只发布领域事件，主窗口的显示与通知由应用入口统一负责。
export const gameEvents = new EventEmitter<{
  started: [gameId: string, startedAtMs: number]
  stopped: [gameId: string]
  captured: [gameId: string, memory?: Memory]
  checkpointError: [message: string]
}>()
