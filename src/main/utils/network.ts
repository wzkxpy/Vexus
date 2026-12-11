// 仅用于判断可安全重试的瞬时网络错误；HTTP 状态错误与超时不在此列。

export function isTransientNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const causeCode = (error as { cause?: { code?: unknown } }).cause?.code
  const text = `${error.message} ${typeof causeCode === 'string' ? causeCode : ''}`
  return /(fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|UND_ERR_)/i.test(text)
}

export function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
}

// 超时作用域覆盖请求与响应体读取全过程，避免建连后读流阶段永久挂起。
export async function withRequestTimeout<T>(
  timeoutMs: number,
  request: (signal: AbortSignal) => Promise<T>,
  timeoutMessage: string
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await request(controller.signal)
  } catch (error) {
    if (controller.signal.aborted || isTimeoutError(error)) {
      const timeoutError = new Error(timeoutMessage) as Error & { cause?: unknown }
      timeoutError.cause = error
      throw timeoutError
    }
    throw error
  } finally {
    clearTimeout(timer)
  }
}