// src/renderer/composables/useGameActions
import type { Game, TitleSplit } from '@/shared/types'
import { useGameStore } from '@/renderer/stores/game.store'
import { useRuntimeStore } from '@/renderer/stores/runtime.store'
import { useUIStore } from '@/renderer/stores/ui.store'
import router from '../router'


export function useGameActions() {
  const { showError, confirmDeletion } = useUIStore()
  const gameStore = useGameStore()
  const runtimeStore = useRuntimeStore()

  // 启动游戏
  const launchGame = async (game: Game): Promise<boolean> => {
    if (!game.exePath) {
      showError('无法启动游戏', '该游戏尚未配置启动程序')
      return false
    }
    if (runtimeStore.isRunning) {
      showError('无法启动游戏', '已有游戏在运行中')
      return false
    }
    try {
      const result = await window.launchAPI.launchGame(game.id, game.exePath)
      if (!result.success) {
        showError('无法启动游戏', '找不到游戏启动程序，文件可能已移动或删除。')
        return false
      }
      runtimeStore.start(game.id) // 记录运行状态
      return true
    } catch (err: any) {
      showError('无法启动游戏', err.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '启动失败')
      return false
    }
  }

  // 停止游戏
  const stopGame = async (game: Game) => {
    console.log('stop game:', game)
    if (!game.exePath) {
      showError('无法停止游戏', '该游戏尚未配置启动程序')
      return
    }
    try {
      await window.launchAPI.stopGame(game.id, game.exePath)
    } catch (err: any) {
      showError('无法停止游戏', err.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '请稍后重试。')
    } finally {
      runtimeStore.stop() // 记录运行状态
    }
  }

  // 删除游戏
  const removeGame = async (game: Game) => {
    // 删除入口在运行中已禁用；这里再兜底，不打断用户。
    if (runtimeStore.isGameRunning(game.id)) return

    const ok = await confirmDeletion(
      '删除游戏',
      `确定删除游戏「${game.originalTitle}」吗？\n\n` +
      '封面、角色头像和线路树会一并删除，游戏本体和存档不会删除。'
    )
    if (!ok || runtimeStore.isGameRunning(game.id)) return

    try {
      const deleted = await gameStore.deleteGame(game.id)
      if (!deleted) return
    } catch (err: unknown) {
      const message = err instanceof Error
        ? err.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
        : ''
      showError('无法删除游戏', message || '删除失败')
      return
    }

    if (window.history.length > 1) {
      router.back()
    } else {
      router.push('/library')
    }
  }

  // 打开游戏所在文件夹
  const browseFolder = async (game: Game) => {
    if (!game.exePath) return showError('无法打开游戏文件夹', '尚未配置游戏路径')
    try {
        await window.fileAPI.openFolder(game.exePath)
    } catch (err: any) {
        showError('无法打开游戏文件夹', err.message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') || '请稍后重试。')
    }
  }

  // 修改 split index
  const updateTitleSplit = async (gameId: string, titleSplit: TitleSplit) => {
    await gameStore.updateGame(gameId, {
      titleSplit: titleSplit
    })
  }

  // 切换游玩状态
  const updatePlayStatus = async (game: Game, status: Game['record']['playStatus']) => {
    await gameStore.updateGame(game.id, {
      record: {
        ...game.record,
        playStatus: status
      }
    })
  }

  // 切换 NSFW
  const toggleNSFW = async (game: Game) => {
    const newValue = !game.settings.nsfw
    await gameStore.updateGame(game.id, {
      settings: {
        ...game.settings,
        nsfw: newValue
      }
    })
  }

  // 开关 Magpie
  const toggleMagpie = async (game: Game) => {
    const newValue = !game.settings.magpie
    await gameStore.updateGame(game.id, {
      settings: {
        ...game.settings,
        magpie: newValue
      }
    })
  }

  // 切换 FD 标记
  const toggleFanDisc = async (game: Game) => {
    await gameStore.updateGame(game.id, { isFanDisc: !game.isFanDisc })
  }

  return {
    launchGame,
    stopGame,
    removeGame,
    browseFolder,
    updateTitleSplit,
    updatePlayStatus,
    toggleNSFW,
    toggleMagpie,
    toggleFanDisc
  }
}
