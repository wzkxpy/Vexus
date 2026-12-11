// src/main/providers/bangumi/client.ts
import { BangumiSubject, BangumiCharacter } from "./types"
import { fetch, Dispatcher } from 'undici'
import { logger } from '../../logger'
import { withRequestTimeout } from '../../utils/network'
import { getUserAgent } from '../../utils/userAgent'

const REQUEST_TIMEOUT_MS = 15_000

export class BangumiApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export class BangumiClient {
  private static readonly BASE_URL = 'https://api.bgm.tv'
  private accessToken?: string
  private agent?: Dispatcher

  // 构造函数
  constructor(token?: string, agent?: Dispatcher) {
    this.accessToken = token
    this.agent = agent
  }

  // 设置 headers
  private get headers() {
    return {
      'User-Agent': getUserAgent(),
      ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {})
    }
  }

  private async requestJson<T>(
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string },
    errorPrefix: string
  ): Promise<T> {
    return withRequestTimeout(
      REQUEST_TIMEOUT_MS,
      async (signal) => {
        const res = await fetch(`${BangumiClient.BASE_URL}${path}`, {
          ...init,
          headers: {
            ...this.headers,
            ...init.headers
          },
          dispatcher: this.agent,
          signal
        })
        if (!res.ok) {
          const text = await res.text()
          throw new BangumiApiError(res.status, `${errorPrefix} ${res.status}: ${text}`)
        }
        return await res.json() as T
      },
      '请求 Bangumi 超时，请检查网络或代理设置'
    )
  }

  // 构建 GET request
  private async getRequest<T>(path: string): Promise<T> {
    return this.requestJson<T>(path, {}, 'Bangumi API 错误')
  }

  // 构建 POST request
  private async postRequest<T>(path: string, body: unknown): Promise<T> {
    const json = await this.requestJson<{ data: T }>(
      path,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body)
      },
      'Bangumi Search API 错误'
    )
    return json.data
  }

  // get 获取条目信息
  async getSubject(subject_id: string): Promise<BangumiSubject> {
    logger.debug('bangumi', 'fetch subject', { subjectId: subject_id });
    return this.getRequest<BangumiSubject>(`/v0/subjects/${subject_id}`)
  }

  // get 获取角色信息
  async getCharacters(subject_id: string): Promise<BangumiCharacter[]> {
    logger.debug('bangumi', 'fetch characters', { subjectId: subject_id });
    return this.getRequest<BangumiCharacter[]>(`/v0/subjects/${subject_id}/characters`)
  }

  // post 根据游戏名搜索
  async searchGame(keyword: string): Promise<BangumiSubject[]> {
    logger.debug('bangumi', 'search', { keyword });
    return this.postRequest<BangumiSubject[]>(
      '/v0/search/subjects',
      {
        keyword,
        sort: 'rank',
        filter: {
          type: [4],
          tags: ['Galgame'],
          rating_count: ['>=1']
        }
      }
    )
  }
}
