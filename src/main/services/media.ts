import * as path from 'path'
import * as fs from 'fs'
import { randomUUID } from 'crypto'
import { GAME_MEDIA_TYPES, type Character, type CharacterDraft, type Game, type GameMediaType, type NewGame } from '@/shared/types'
import { downloadFile } from '../utils/file'
import { mapWithConcurrency } from '../utils/async'
import { app } from 'electron'
import sharp from 'sharp'
import type { Dispatcher } from 'undici'
import { logger } from '../logger'
import { UserError } from '../utils/errors'

const MEDIA_DOWNLOAD_CONCURRENCY = 3
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}'
const avatarName = new RegExp(`^${UUID}_avatar\\.webp$`, 'i')

// 只接受应用管理的直接子目录，拒绝 Windows 设备名、目录联接及符号链接。
export function gameMediaDir(root: string, gameId: string) {
  if (typeof gameId !== 'string' || !/^[a-z0-9_-]+$/.test(gameId) ||
      /^(con|prn|aux|nul|com\d|lpt\d)$/.test(gameId)) {
    throw new UserError('Invalid game id')
  }
  const dir = path.join(root, gameId)
  for (const item of [root, dir]) {
    if (fs.lstatSync(item, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new UserError('媒体目录不能是链接')
    }
  }
  return dir
}

interface PreparedMedia {
  media: Game['media']
  characters: Character[]
  createdPaths: string[]
  createdDir?: string
}

export class MediaService {
  private mediaBaseDir = path.join(app.getPath('userData'), 'media')

  constructor(private getAgent: () => Dispatcher | undefined) {}

  // 临时目录与目标位于同一卷，完整编码后才发布文件。只回滚本次创建的资源。
  private async prepare(gameId: string, work: (
    save: (type: GameMediaType | 'avatar', source: string, remote: boolean) => Promise<string>,
    result: PreparedMedia
  ) => Promise<void>) {
    const dir = gameMediaDir(this.mediaBaseDir, gameId)
    const result: PreparedMedia = { media: {}, characters: [], createdPaths: [] }
    let temp: string | undefined
    try {
      if (fs.mkdirSync(dir, { recursive: true })) result.createdDir = dir
      const staging = fs.mkdtempSync(path.join(dir, '.media-'))
      temp = staging
      await work(async (type, source, remote) => {
        const id = randomUUID()
        const name = type === 'avatar' ? `${id}_avatar.webp` : `${type}_${id}.webp`
        const input = remote
          ? await downloadFile(source, path.join(staging, id), this.getAgent())
          : source
        const output = path.join(staging, name)
        // Windows 下 libvips 的文件缓存可能持有源文件句柄，阻止后续删除。
        const data = await fs.promises.readFile(input)
        await sharp(data).webp({ quality: 90 }).toFile(output)
        const target = path.join(gameMediaDir(this.mediaBaseDir, gameId), name)
        fs.renameSync(output, target)
        result.createdPaths.push(target)
        return `vexus-media://${gameId}/${name}`
      }, result)
      return result
    } catch (error) {
      for (const file of result.createdPaths) this.tryRemove(file)
      result.createdPaths.length = 0
      logger.error('media', 'prepare failed', { gameId, error })
      if (error instanceof UserError) throw error
      throw new UserError('图片处理失败，请检查图片格式、文件路径、网络或磁盘空间')
    } finally {
      if (temp) {
        try {
          fs.rmSync(temp, { recursive: true, force: true })
        } catch (error) {
          logger.warn('media', 'temporary cleanup failed', { gameId, error })
        }
      }
      if (result.createdDir && !result.createdPaths.length) this.removeEmptyDir(result.createdDir)
    }
  }

  prepareDownloads(gameId: string, media: NewGame['media'], characters: CharacterDraft[]) {
    return this.prepare(gameId, async (save, result) => {
      const tasks: Array<() => Promise<void>> = []
      for (const type of GAME_MEDIA_TYPES) {
        const url = media[`${type}Url`]
        if (!url) continue
        tasks.push(async () => {
          result.media[`${type}Path`] = await save(type, url, true)
        })
      }
      result.characters = characters.map(({ name, voiceActor, avatarPath, avatarUrl }) => {
        const character: Character = { name, voiceActor, avatarPath }
        if (!avatarPath && avatarUrl) {
          this.assertAvatarUrl(avatarUrl)
          tasks.push(async () => {
            character.avatarPath = await save('avatar', avatarUrl, true)
          })
        }
        return character
      })
      // 失败时等待所有在途转换结束，再统一回滚。
      await mapWithConcurrency(tasks, MEDIA_DOWNLOAD_CONCURRENCY, task => task())
    })
  }

  prepareLocal(gameId: string, type: GameMediaType, source: string) {
    if (typeof source !== 'string' || !path.isAbsolute(source) || !fs.statSync(source, { throwIfNoEntry: false })?.isFile()) {
      throw new UserError('请选择有效的本地图片文件')
    }
    return this.prepare(gameId, async (save, result) => {
      result.media[`${type}Path`] = await save(type, source, false)
    })
  }

  discardPreparedMedia(result: PreparedMedia) {
    for (const file of result.createdPaths) this.tryRemove(file)
    if (result.createdDir) this.removeEmptyDir(result.createdDir)
  }

  private removeEmptyDir(dir: string) {
    try {
      fs.rmdirSync(dir)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOTEMPTY' && code !== 'ENOENT') logger.warn('media', 'directory cleanup failed', error)
    }
  }

  private tryRemove(file: string) {
    try {
      fs.rmSync(file, { force: true })
    } catch (error) {
      logger.warn('media', 'file cleanup failed', { file, error })
    }
  }

  // 兼容首张 cover.webp 和历史递增编号，只删除本游戏、本类型的受管文件。
  removePrevious(gameId: string, type: GameMediaType | 'avatar', url: string) {
    const prefix = `vexus-media://${gameId}/`
    if (!url.startsWith(prefix)) return
    const name = url.slice(prefix.length)
    const pattern = type === 'avatar' ? avatarName : new RegExp(`^${type}(?:_(?:[0-9]+|${UUID}))?\\.webp$`)
    if (!pattern.test(name)) return
    try {
      this.tryRemove(path.join(gameMediaDir(this.mediaBaseDir, gameId), name))
    } catch (error) {
      logger.warn('media', 'unsafe cleanup path', { gameId, error })
    }
  }

  deleteGameMedia(gameId: string) {
    fs.rmSync(gameMediaDir(this.mediaBaseDir, gameId), { recursive: true, force: true })
  }

  private assertAvatarUrl(value: string) {
    let url: URL
    try {
      url = new URL(value)
    } catch {
      throw new UserError('无效的角色头像地址')
    }
    const allowedHost =
      url.hostname === 'bgm.tv' ||
      url.hostname.endsWith('.bgm.tv') ||
      url.hostname === 't.vndb.org'
    if (url.protocol !== 'https:' || !allowedHost) {
      throw new UserError('无效的角色头像地址')
    }
  }
}
