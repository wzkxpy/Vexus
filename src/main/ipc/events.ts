import type { WebContents } from 'electron'
import type { IpcEvents } from '@/shared/ipc'

export function sendEvent<K extends keyof IpcEvents>(
  target: WebContents, channel: K, ...args: Parameters<IpcEvents[K]>
) {
  target.send(channel, ...args)
}
