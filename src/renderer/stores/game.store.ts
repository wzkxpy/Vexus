// src/renderer/stores/game.store.ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { CharacterDraft, Game, GamePatch, NewGame, GameSortType, GameMediaType } from '@/shared/types'

// 编辑表单以打开时的值为基准，避免把期间已被其他操作修改的字段写回。
// 补丁只有一层分区，数组整体替换。复制时移除 Vue 代理并保留显式清空的 undefined。
function prepareGamePatch(patch: GamePatch, original?: Game): GamePatch {
  const draft: GamePatch = {}
  for (const key of Object.keys(patch) as (keyof GamePatch)[]) {
    const value = patch[key]
    const previous = original?.[key]
    if (Array.isArray(value)) {
      if (!Array.isArray(previous) || value.length !== previous.length || value.some((v, i) => v !== previous[i])) {
        Object.assign(draft, { [key]: [...value] })
      }
    } else if (value && typeof value === 'object') {
      const before = previous as Record<string, unknown> | undefined
      const fields = Object.entries(value).filter(([name, v]) => !before || (before[name] ?? undefined) !== (v ?? undefined))
      if (fields.length) Object.assign(draft, { [key]: Object.fromEntries(fields) })
    } else if (!original || (previous ?? undefined) !== (value ?? undefined)) {
      Object.assign(draft, { [key]: value })
    }
  }
  return draft
}

export const useGameStore = defineStore('game', () => {
  // state
  const games = ref<Game[]>([])
  const gameMap = computed(() => {
    return new Map(games.value.map(g => [g.id, g]))
  })
  const loaded = ref(false)
  const sortType = ref<GameSortType>('addedAt')
  const sortOrder = ref<'asc' | 'desc'>('desc')

  // actions
  const initSortSettings = async () => {
    const [currentSortType, currentSortOrder] = await Promise.all([
      window.settingsAPI.getSetting('gameSortType'),
      window.settingsAPI.getSetting('gameSortOrder')
    ])
    sortType.value = currentSortType
    sortOrder.value = currentSortOrder
  }

  // 同一游戏按请求顺序提交和刷新。初始化、系列批量修改跨游戏，需等待所有先前操作。
  const pending = new Map<string | null, Promise<void>>()
  async function enqueue<T>(id: string | null, work: () => Promise<T>): Promise<T> {
    const before = id === null ? Promise.all(pending.values()) : pending.get(id) ?? pending.get(null)
    const task = Promise.resolve(before).then(work)
    // 失败只传给当前调用者，不能阻塞后续请求。
    const done = task.then(() => {}, () => {})
    if (id === null) pending.clear()
    pending.set(id, done)
    try {
      return await task
    } finally {
      if (pending.get(id) === done) pending.delete(id)
    }
  }

  const initGames = () => enqueue(null, async () => {
    if (loaded.value) return
    await initSortSettings()
    games.value = await window.databaseAPI.getAllGames()
    sortGames()
    loaded.value = true
  })

  const getGameById = (id: string) => gameMap.value.get(id) ?? null

  // 只应用主进程确认的结果。查无此游戏时同步移除缓存。
  function syncGame(id: string, saved: Game | null) {
    const index = games.value.findIndex(game => game.id === id)
    if (!saved) {
      if (index !== -1) games.value.splice(index, 1)
      return
    }
    if (index === -1) games.value.push(saved)
    else games.value[index] = saved
    sortGames()
  }

  const refreshGame = (id: string) => enqueue(id, async () => {
    syncGame(id, await window.databaseAPI.getGame(id))
  })

  const addGame = (game: NewGame) => enqueue(game.id, async () => {
    if (game.externalIds.bgmId && bangumiIds.value.has(game.externalIds.bgmId)) {
      throw new Error('这款 Bangumi 游戏已在游戏库中。')
    }
    const id = await window.databaseAPI.addGame(game)
    syncGame(id, await window.databaseAPI.getGame(id))
    return id
  })

  const deleteGame = (id: string) => enqueue(id, async () => {
    const ok = await window.databaseAPI.deleteGame(id)
    if (ok) syncGame(id, null)
    return ok
  })

  const renameSeries = (oldName: string, newName: string) => enqueue(null, async () => {
    await window.databaseAPI.renameSeries(oldName, newName)
    for (const game of games.value) {
      if (game.series === oldName.trim()) game.series = newName.trim()
    }
  })

  const deleteSeries = (name: string) => enqueue(null, async () => {
    await window.databaseAPI.deleteSeries(name)
    for (const game of games.value) {
      if (game.series === name.trim()) game.series = undefined
    }
  })

  const updateGame = async (id: string, patch: GamePatch, original?: Game) => {
    const draft = prepareGamePatch(patch, original)
    if (!Object.keys(draft).length) return
    await enqueue(id, async () => {
      if (!getGameById(id)) throw new Error('游戏不存在')
      syncGame(id, await window.databaseAPI.updateGame(id, draft))
    })
  }

  const updateCharacters = async (id: string, characters: CharacterDraft[]) => {
    const draft = JSON.parse(JSON.stringify(characters))
    return enqueue(id, async () => {
      const saved = await window.databaseAPI.updateCharacters(id, draft)
      syncGame(id, saved)
      return saved
    })
  }

  const updateMedia = (id: string, type: GameMediaType, sourcePath: string | null) =>
    enqueue(id, async () => {
      const savedPath = await window.databaseAPI.updateMedia(id, type, sourcePath)
      const game = getGameById(id)
      if (game) game.media[`${type}Path`] = savedPath ?? undefined
    })

  // Bangumi 条目按 ID 判重；同一 VNDB 条目可以对应多个本地版本。
  const bangumiIds = computed(() => new Set(games.value.flatMap(game =>
    game.externalIds.bgmId ? [game.externalIds.bgmId] : []
  )))

  // 修改排序方式，并保存到全局设置
  const setSortType = async (type: GameSortType) => {
    await window.settingsAPI.setSetting('gameSortType', type)
    sortType.value = type
    sortGames()
  }
  const setSortOrder = async () => {
    const nextOrder = sortOrder.value === 'asc' ? 'desc' : 'asc'
    await window.settingsAPI.setSetting('gameSortOrder', nextOrder)
    sortOrder.value = nextOrder
    sortGames()
  }

  // 排序游戏列表，基于全局设置的排序方式
  const sortGames = () => {
    games.value.sort((a, b) => {
      let result = 0
      switch (sortType.value) {
        case 'addedAt':
          result =
            new Date(a.record.addedAt).getTime() -
            new Date(b.record.addedAt).getTime()
          break
        case 'title':
          result = (
            a.localizedTitle || a.originalTitle
          ).localeCompare(
            b.localizedTitle || b.originalTitle,
            'zh-Hans-CN',
            {
              numeric: true,
              sensitivity: 'base'
            }
          )
          break
        case 'playtime':
          result =
            (a.record.sessionPlaytime + a.record.extraPlaytime) -
            (b.record.sessionPlaytime + b.record.extraPlaytime)
          break
        case 'score':
          result =
            (a.record.personalScore ?? -1) -
            (b.record.personalScore ?? -1)
          break
        case 'releaseDate':
          result =
            new Date(a.basicInfo.releaseDate ?? '1900-01-01').getTime() -
            new Date(b.basicInfo.releaseDate ?? '1900-01-01').getTime()
          break
        case 'lastRunAt':
          result =
            new Date(a.record.lastRunAt ?? '1900-01-01').getTime() -
            new Date(b.record.lastRunAt ?? '1900-01-01').getTime()
          break
        case 'custom':
          result = (a.sortNum ?? 0) - (b.sortNum ?? 0)
          break
      }
      return sortOrder.value === 'asc' ? result : -result
    })
  }

  return {
    games,
    bangumiIds,
    updateMedia,
    sortType,
    sortOrder,

    setSortType,
    setSortOrder,

    getGameById,
    initGames,
    refreshGame,
    addGame,
    deleteGame,
    renameSeries,
    deleteSeries,
    updateGame,
    updateCharacters
  }
})
