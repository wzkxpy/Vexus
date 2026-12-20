import type { Memory } from './memory'
import type { Route } from './index'
import type { AppTheme } from './settings'

export interface DockSnapshot {
  title: string
  startedAtMs: number
  theme: AppTheme
  side: 'left' | 'right'
}

export type DockAction = 'preview' | 'editor' | 'panel' | 'ready' | 'expand' | 'collapse' | 'restore' | 'dragStart' | 'dragMove' | 'dragEnd' | 'dragCancel'

export interface DockCapture extends Memory {
  route?: Pick<Route, 'name' | 'color'>
}

export interface PlayDockAPI {
  snapshot(): Promise<DockSnapshot>
  capture(): Promise<void>
  resizeNote(height: number): Promise<void>
  onCaptured(callback: (item: DockCapture) => void): () => void
  writeNote(id: string, original: string, text: string): Promise<void>
  stopGame(): Promise<void>
  act(action: DockAction): Promise<DockSnapshot['side']>
}
