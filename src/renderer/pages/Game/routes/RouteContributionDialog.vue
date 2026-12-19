<template>
  <dialog ref="dialog" aria-labelledby="contribute-title" @cancel.prevent="close">
    <form @submit.prevent="submit">
      <h3 id="contribute-title">贡献线路</h3>
      <div class="summary">
        <strong>{{ title }}</strong>
        <p>{{ routes.length }} 条线路 · {{ routes.filter(route => route.lockCondition).length }} 个剧情锁</p>
      </div>
      <div>投稿账号　{{ community.account?.name || '登录已失效' }}</div>
      <label>投稿说明
        <textarea v-model="note" required maxlength="500" rows="4" placeholder="介绍线路内容或本次改动" autofocus></textarea>
      </label>
      <p>提交当前草稿，包括游戏原名、外部 ID、线路名称、描述、颜色、剧情锁和布局。不会保存本地修改，也不上传进度、游玩记录或路径。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <footer>
        <button type="button" :disabled="sending" @click="close">取消</button>
        <button class="primary" :disabled="sending || !community.account || !note.trim()">{{ sending ? '提交中…' : '提交审核' }}</button>
      </footer>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import type { Route, RouteTree } from '@/shared/types'
import { communityError, useCommunityStore } from '@/renderer/stores/community.store'
import { cloneTree } from './routeEditorModel'

const props = defineProps<{ title: string; gameId: string; routes: Route[]; tree: RouteTree }>()
const emit = defineEmits<{ close: []; submitted: [id: number] }>()
const dialog = ref<HTMLDialogElement>()
const note = ref('')
const sending = ref(false)
const error = ref('')
const community = useCommunityStore()
onMounted(() => dialog.value?.showModal())
function close() {
  if (!sending.value) emit('close')
}
async function submit() {
  if (sending.value || !community.account || !note.value.trim()) return
  sending.value = true
  error.value = ''
  try {
    const id = await community.submit(props.gameId, {
      routes: props.routes, tree: cloneTree(props.tree), note: note.value.trim()
    })
    emit('submitted', id)
  } catch (cause) {
    error.value = communityError(cause)
  } finally {
    sending.value = false
  }
}
</script>

<style scoped>
dialog { margin: auto; width: min(420px, 90vw); max-height: 90vh; overflow: auto; box-sizing: border-box; border-radius: 16px; padding: 22px; background: var(--theme-surface); color: var(--theme-text); border: 1px solid var(--theme-border); }
dialog::backdrop { background: var(--theme-scrim); }
form, label { display: grid; gap: 14px; font-size: 14px; overflow-wrap: anywhere; }
label { gap: 7px; }
h3, p { margin: 0; }
p { color: var(--theme-text-muted); line-height: 1.6; font-size: 13px; }
.summary { padding: 12px; border-radius: 10px; background: var(--theme-field); }
textarea { width: 100%; resize: vertical; padding: 10px; box-sizing: border-box; color: inherit; background: var(--theme-field); border-radius: 8px; border: 1px solid var(--theme-border); font: inherit; }
footer { display: flex; gap: 8px; justify-content: end; }
button { background: transparent; color: inherit; padding: 8px 16px; font: inherit; border: none; border-radius: 8px; cursor: pointer; }
.primary { background: var(--theme-action); color: var(--theme-on-action); }
button:disabled { opacity: .5; cursor: default; }
[role=alert] { color: var(--theme-danger); }
</style>
