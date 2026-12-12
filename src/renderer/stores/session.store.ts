import { defineStore } from 'pinia'
import { Session } from '@/shared/types'
import { useRouteStore } from './route.store'


export const useSessionStore = defineStore('session', {
  state: () => ({
    statsRevision: 0,
    sessionsByGame: {} as Record<string, Session[]>,
    loadedGames: new Set<string>()
  }),

  getters: {
    getGameSessions: (state) => {
      return (gameId: string) => state.sessionsByGame[gameId] || []
    }
  },

  actions: {
    async loadGameSessions(gameId: string) {
      if (this.loadedGames.has(gameId)) return
      const sessions = await window.databaseAPI.getGameSessions(gameId)
      this.sessionsByGame[gameId] = sessions
      this.loadedGames.add(gameId)
    },

    async refreshGameSessions(gameId: string) {
      // 游戏结束或恢复记录后，即使没打开过该游戏的明细，统计也需要重新查询。
      this.statsRevision++
      if (!this.loadedGames.has(gameId)) return
      const sessions = await window.databaseAPI.getGameSessions(gameId)
      this.sessionsByGame[gameId] = sessions
    },

    async addSession(session: Session) {
      const result = await window.databaseAPI.addSession(session)
      if (!result.success) return result
      if (!this.sessionsByGame[session.gameId]) {
        this.sessionsByGame[session.gameId] = []
      }
      // 寻找插入位置
      const list = this.sessionsByGame[session.gameId]
      const index = list.findIndex(s => compareSession(session, s) < 0)
      if (index === -1) {
        list.push(session)
      } else {
        list.splice(index, 0, session)
      }
      await useRouteStore().refreshGameRoutes(session.gameId)
      return result
    },

    async deleteSession(id: string, gameId: string) {
      await window.databaseAPI.deleteSession(id)
      if (!this.sessionsByGame[gameId]) return
      this.sessionsByGame[gameId] =
        this.sessionsByGame[gameId].filter(s => s.id !== id)
      await useRouteStore().refreshGameRoutes(gameId)
    },

    async updateSession(session: Session) {
      const result = await window.databaseAPI.updateSession(session)
      if (!result.success) return result
      const list = this.sessionsByGame[session.gameId]
      if (!list) return result
      const index = list.findIndex(s => s.id === session.id)
      if (index !== -1) {
        list[index] = session
      }
      await useRouteStore().refreshGameRoutes(session.gameId)
      return result
    },

    // 将同一标签下的待绑定记录批量关联到线路
    async assignTagToRoute(gameId: string, tag: string, routeId: string) {
      await window.databaseAPI.assignTagToRoute(gameId, tag, routeId)
      const sessions = await window.databaseAPI.getGameSessions(gameId)
      this.sessionsByGame[gameId] = sessions
      this.loadedGames.add(gameId)
      await useRouteStore().refreshGameRoutes(gameId)
    },

    // 单个游戏覆盖导入 session
    async importSessions(gameId: string, text: string) {
      const result = await window.databaseAPI.importSessions(gameId, text)
      if (!result.success) return result
      const sessions = await window.databaseAPI.getGameSessions(gameId)
      this.sessionsByGame[gameId] = sessions
      this.loadedGames.add(gameId)
      await useRouteStore().refreshGameRoutes(gameId)
      return result
    },

  }
})

function compareSession(a: Session, b: Session): number {
  if (a.playDate !== b.playDate) {
    return a.playDate.localeCompare(b.playDate)
  }
  if (a.startedAt && b.startedAt) {
    return Date.parse(a.startedAt) - Date.parse(b.startedAt)
  }
  if (a.startedAt) return -1
  if (b.startedAt) return 1
  return b.duration - a.duration
}

// getTotalPlaytime: (state) => (gameId: string) => {
//   const sessions = state.sessionsByGame[gameId] || []

//   return sessions.reduce((sum, s) => sum + s.duration, 0)
// }
