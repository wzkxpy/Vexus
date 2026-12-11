// src/main/utils/file.ts
import * as fs from 'fs';
import { fetch, Dispatcher } from 'undici'
import { isTransientNetworkError, withRequestTimeout } from './network'
import { getUserAgent } from './userAgent'
import { logger } from '../logger'

const DOWNLOAD_RETRIES = 1
const RETRY_DELAY_MS = 400
const DOWNLOAD_TIMEOUT_MS = 20_000

// 下载文件；瞬时网络错误重试一次，HTTP 状态错误和超时直接失败。
export async function downloadFile(fileUrl: string, savePath: string, agent?: Dispatcher) {
  for (let attempt = 0; attempt <= DOWNLOAD_RETRIES; attempt++) {
    try {
      const buffer = await withRequestTimeout(
        DOWNLOAD_TIMEOUT_MS,
        async (signal) => {
          const res = await fetch(fileUrl, {
            dispatcher: agent,
            signal,
            headers: {
              'User-Agent': getUserAgent()
            }
          })
          if (!res.ok) throw new Error(`Download failed: ${res.status}`)
          return Buffer.from(await res.arrayBuffer())
        },
        '下载图片超时，请检查网络或代理设置'
      )
      await fs.promises.writeFile(savePath, buffer)
      return savePath
    } catch (error) {
      if (attempt >= DOWNLOAD_RETRIES || !isTransientNetworkError(error)) {
        throw error
      }
      await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS))
    }
  }

  throw new Error('Download failed')
}

// 删除文件
export function deleteFile(filePath: string): boolean {
  try {
    fs.unlinkSync(filePath)
    return true
  } catch (err: any) {
    logger.error('file', 'failed to delete file', { filePath, error: err })
    return false
  }
}