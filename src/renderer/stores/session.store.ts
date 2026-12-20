import { defineStore } from 'pinia'
import type { Session } from '@/shared/types'
import { useGameStore } from './game.store'
import { useUIStore } from './ui.store'
import { useRouteStore } from './route.store'

export const useSessionStore = defineStore('session', {
  state: () => ({
    statsRevision: 0,
    sessionsByGame: {} as Record<string, Session[]>,
    loadedGames: new Set<string>(),
    loadRevision: {} as Record<string, number>
  }),

  getters: {
    getGameSessions: (state) => {
      return (gameId: string) => state.sessionsByGame[gameId] || []
    }
  },

  actions: {
    async loadGameSessions(gameId: string, force = false) {
      if (!force && this.loadedGames.has(gameId)) return
      // 初次加载可能与游戏退出、导入重叠，只接受最后发起的读取。
      const revision = (this.loadRevision[gameId] ?? 0) + 1
      this.loadRevision[gameId] = revision
      try {
        const sessions = await window.databaseAPI.getGameSessions(gameId)
        if (revision !== this.loadRevision[gameId]) return
        this.sessionsByGame[gameId] = sessions
        this.loadedGames.add(gameId)
      } catch (error) {
        if (revision !== this.loadRevision[gameId]) return
        this.loadedGames.delete(gameId)
        throw error
      }
    },

    async refreshGameSessions(gameId: string) {
      this.statsRevision++
      if (this.loadRevision[gameId]) await this.loadGameSessions(gameId, true)
    },

    // 游戏时长由数据库触发器维护。手动编辑、导入、恢复和游戏退出共用同一刷新入口。
    async syncAfterSessionChange(gameId: string) {
      try {
        await Promise.all([
          this.refreshGameSessions(gameId),
          useGameStore().refreshGame(gameId),
          useRouteStore().refreshGameRoutes(gameId)
        ])
      } catch {
        // 已提交的记录不能当作写入失败，否则重试可能重复添加。
        useUIStore().showError('游玩记录已更新', '界面刷新失败，请重新打开应用查看。')
      }
    },

    async addSession(session: Session) {
      const result = await window.databaseAPI.addSession(session)
      if (result.success) await this.syncAfterSessionChange(session.gameId)
      return result
    },

    async deleteSession(id: string, gameId: string) {
      await window.databaseAPI.deleteSession(id)
      await this.syncAfterSessionChange(gameId)
    },

    async updateSession(session: Session) {
      const result = await window.databaseAPI.updateSession(session)
      if (result.success) await this.syncAfterSessionChange(session.gameId)
      return result
    },

    // 将同一标签下的待绑定记录批量关联到线路
    async assignTagToRoute(gameId: string, tag: string, routeId: string) {
      await window.databaseAPI.assignTagToRoute(gameId, tag, routeId)
      await this.loadGameSessions(gameId, true)
      await useRouteStore().refreshGameRoutes(gameId)
    },

    // 单个游戏覆盖导入 session
    async importSessions(gameId: string, text: string) {
      const result = await window.databaseAPI.importSessions(gameId, text)
      if (result.success) await this.syncAfterSessionChange(gameId)
      return result
    }
  }
})
