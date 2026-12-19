import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { CommunityAccount, CommunityLogin, CommunitySubmission, RouteContribution } from '@/shared/types'

export function communityError(error: unknown) {
  return String(error).split('Error: ').pop() || 'VexusDB 请求失败，请稍后重试'
}

export const useCommunityStore = defineStore('community', () => {
  const account = ref<CommunityAccount | null>(null)
  const submissions = ref<CommunitySubmission[]>([])
  const pending = ref(false)
  const error = ref('')
  let expiryTimer: number | undefined

  function update(value: CommunityAccount | null) {
    window.clearTimeout(expiryTimer)
    account.value = value
    if (!value) submissions.value = []
    else expiryTimer = window.setTimeout(() => update(null), Math.max(0, value.expiresAt - Date.now()))
  }

  async function sync() {
    try { update(await window.databaseAPI.communityAccount()) }
    catch (cause) { update(null); error.value = communityError(cause) }
  }

  async function run(action: () => Promise<void>) {
    if (pending.value) return
    pending.value = true
    error.value = ''
    try { await action() }
    catch (cause) {
      error.value = communityError(cause)
      await sync()
    } finally { pending.value = false }
  }

  function refresh() {
    return run(async () => {
      update(await window.databaseAPI.communityAccount(true))
      if (account.value) submissions.value = await window.databaseAPI.communitySubmissions()
    })
  }
  function login(input: CommunityLogin) {
    return run(async () => {
      update(await window.databaseAPI.loginCommunity(input))
      submissions.value = await window.databaseAPI.communitySubmissions()
    })
  }
  function logout() {
    return run(async () => {
      await window.databaseAPI.logoutCommunity()
      update(null)
    })
  }
  async function submit(gameId: string, input: RouteContribution) {
    try { return await window.databaseAPI.submitCommunityRoutes(gameId, input) }
    catch (cause) {
      // 服务端拒绝过期会话时，同步设置页和编辑器的登录状态。
      await sync()
      throw cause
    }
  }
  return { account, submissions, pending, error, sync, refresh, login, logout, submit }
})
