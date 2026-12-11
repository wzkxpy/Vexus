// src/main/utils/userAgent.ts
import { app } from 'electron'

const REPOSITORY_URL = 'https://github.com/wzkxpy/Vexus'

// 运行时读取打包版本号，避免各请求客户端硬编码版本字符串。
export function getUserAgent(): string {
  const version = typeof app?.getVersion === 'function' ? app.getVersion() : '0.0.0'
  return `Vexus/${version} (${REPOSITORY_URL})`
}
