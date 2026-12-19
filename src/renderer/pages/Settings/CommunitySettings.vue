<template>
  <section class="community-settings">
    <h2>VexusDB 账号</h2>
    <div v-if="community.account" class="card identity">
      <CircleUserRound :size="32" />
      <div>
        <strong>{{ community.account.name }}</strong>
        <p>{{ community.account.persistent ? '已登录' : '仅本次启动有效' }} · {{ date(community.account.expiresAt) }} 到期</p>
      </div>
      <button :disabled="community.pending" @click="community.logout">退出登录</button>
    </div>
    <form v-else class="card" @submit.prevent="login">
      <p>登录后可以贡献线路并查看审核进度。获取在线线路无需登录。</p>
      <div class="login">
        <label>邮箱<input v-model.trim="email" type="email" required autocomplete="username" maxlength="254" placeholder="VexusDB 登录邮箱" /></label>
        <label>密码<input v-model="password" required autocomplete="current-password" type="password" maxlength="128" placeholder="请输入密码" /></label>
        <button class="primary" :disabled="community.pending || !email || !password">登录</button>
      </div>
      <p>请在 VexusDB 网页注册或修改昵称与密码。客户端不保存密码。</p>
    </form>
    <p v-if="community.error" role="alert">{{ community.error }}</p>
    <p v-if="community.pending" role="status">正在连接 VexusDB…</p>
    <template v-if="community.account">
      <header><h2>我的投稿</h2><button :disabled="community.pending" @click="community.refresh"><RefreshCw :size="14" />刷新</button></header>
      <div class="card list">
        <p v-if="!community.submissions.length">{{ community.pending ? '正在读取投稿…' : community.error ? '未能加载投稿' : '暂无投稿' }}</p>
        <article v-for="row in community.submissions" :key="row.id">
          <header><strong>{{ row.title }}</strong><span :class="row.status">{{ labels[row.status] }}</span></header>
          <p>#{{ row.id }} · {{ date(row.created) }}</p>
          <div>{{ row.note }}</div>
          <p v-if="row.reason" class="rejected">审核意见 · {{ row.reason }}</p>
        </article>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { CircleUserRound, RefreshCw } from '@lucide/vue'
import { useCommunityStore } from '@/renderer/stores/community.store'

const community = useCommunityStore()
const email = ref('')
const password = ref('')
const labels = { pending: '待审核', approved: '已通过', rejected: '已驳回' }
const date = (value: string | number) => new Date(value).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })
onMounted(() => community.refresh())
function login() {
  const input = { email: email.value, password: password.value }
  password.value = ''
  void community.login(input)
}
</script>

<style scoped>
.community-settings { display: grid; gap: 12px; min-width: 0; overflow-wrap: anywhere; }
.card { border: 1px solid var(--theme-border); border-radius: 16px; background: var(--theme-surface); padding: 20px; box-shadow: 0 12px 30px var(--theme-shadow); }
h2, p { margin: 0; }
h2 { font-size: 14px; }
p { color: var(--theme-text-muted); font-size: 13px; line-height: 1.6; }
.login { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; margin: 16px 0; }
label { flex: 1 1 160px; min-width: 0; display: grid; gap: 6px; }
button, input { border-radius: 9px; background: var(--theme-field); padding: 9px 12px; border: 1px solid var(--theme-border); color: inherit; font: inherit; box-sizing: border-box; min-width: 0; }
button { display: inline-flex; gap: 6px; align-items: center; cursor: pointer; }
button:hover { border-color: var(--theme-focus); }
button.primary { color: var(--theme-on-action); background: var(--theme-action); padding-inline: 24px; }
button:disabled { cursor: default; opacity: .55; }
header, .identity { display: flex; gap: 12px; align-items: center; }
header { justify-content: space-between; }
.identity { flex-wrap: wrap; }
.identity div { flex: 1; min-width: 120px; }
.identity + header { margin-top: 14px; }
article { display: grid; gap: 6px; }
article + article { border-top: 1px solid var(--theme-divider); margin-top: 14px; padding-top: 14px; }
article span { flex: none; font-size: 12px; color: var(--theme-text-secondary); }
.approved { color: var(--theme-success); }
.rejected, [role=alert] { color: var(--theme-danger); }
</style>
