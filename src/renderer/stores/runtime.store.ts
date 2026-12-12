import { defineStore } from 'pinia'

export const useRuntimeStore = defineStore('runtime', {
  state: () => ({
    runningGameId: null as string | null,
    startedAtMs: null as number | null
  }),

  getters: {
    isRunning: (state) => state.runningGameId !== null,
    isGameRunning: (state) => {
      return (gameId: string) => state.runningGameId === gameId
    }
  },

  actions: {
    start(gameId: string, startedAtMs: number) {
      this.runningGameId = gameId
      this.startedAtMs = startedAtMs
    },

    stop() {
      this.runningGameId = null
      this.startedAtMs = null
    }
  }
})
