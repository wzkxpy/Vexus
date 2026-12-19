<template>
  <div class="comparison">
    <div class="tools">
      <strong>{{ title }}</strong>
      <div class="zoom">
        <button title="缩小两侧画布" :disabled="scale <= 0.25" @click="manual = scale - 0.125">−</button>
        <button title="自动适配两侧画布" @click="manual = null">{{ Math.round(scale * 100) }}%</button>
        <button title="放大两侧画布" :disabled="scale >= 2" @click="manual = scale + 0.125">+</button>
      </div>
    </div>
    <div class="panes" ref="panes">
      <template v-for="(side, index) in sides" :key="index">
        <ArrowRight v-if="index" class="arrow" :size="26" aria-label="替换为" />
        <section>
          <header>
            <strong>{{ index ? '在线版本' : '当前版本' }}</strong>
            <b v-if="index">v{{ online.revision }}</b>
            <small>{{ side.routes.length }} 条线路 · {{ side.routes.filter(r => r.lockCondition).length }} 个剧情锁</small>
          </header>
          <RouteTree v-if="side.routes.length" preview :routes="side.routes" :tree="side.tree" :zoom="scale" />
          <p v-else>当前还没有线路</p>
        </section>
      </template>
    </div>
    <footer>
      <span v-if="running">游戏运行中，退出游戏后可替换。</span>
      <span v-else>仅替换编辑草稿，可撤销。{{ hasLocal ? '保存后会重置线路进度并解除旧关联，游玩记录仍保留。' : '保存后生效。' }}</span>
      <button @click="emit('cancel')">返回编辑</button>
      <button class="apply" :disabled="running" @click="emit('apply')">确认替换</button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ArrowRight } from '@lucide/vue'
import type { CommunityUpdate, Route, RouteTree as Tree } from '@/shared/types'
import RouteTree from './RouteTree.vue'

const props = defineProps<{
  title: string; routes: Route[]; tree: Tree; online: CommunityUpdate; running: boolean; hasLocal: boolean
}>()
const emit = defineEmits<{ cancel: []; apply: [] }>()
const sides = computed(() => [{ routes: props.routes, tree: props.tree }, props.online])
const manual = ref<number | null>(null)
const fit = ref(1)
const scale = computed(() => manual.value ?? fit.value)
const panes = ref<HTMLElement>()
function resize() {
  // 两侧使用相同比例，超大方案仍允许独立滚动，避免节点缩小到无法辨认。
  if (!panes.value) return
  let next = 1
  for (const canvas of Array.from(panes.value.querySelectorAll<HTMLElement>('.tree-canvas'))) {
    const viewport = canvas.parentElement!
    const ratio = Math.min((viewport.offsetWidth - 4) / canvas.offsetWidth, (viewport.offsetHeight - 16) / canvas.offsetHeight)
    next = Math.min(next, Math.max(0.75, Math.floor(ratio * 8) / 8))
  }
  fit.value = next
}
const observer = new ResizeObserver(resize)
onMounted(() => {
  resize()
  observer.observe(panes.value!)
})
onBeforeUnmount(() => observer.disconnect())
</script>

<style scoped>
.comparison { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 12px; }
.tools, header, footer, .zoom { display: flex; align-items: center; gap: 8px; }
.tools strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.zoom { margin-left: auto; background: var(--theme-field); gap: 0; border-radius: 8px; }
button { border: 0; background: transparent; color: inherit; font: inherit; white-space: nowrap; padding: 8px 12px; border-radius: 8px; cursor: pointer; }
button:hover { background: var(--theme-accent-soft); }
button:disabled { opacity: .5; cursor: default; }
.panes { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); gap: clamp(4px,1vw,14px); min-height: 0; flex: 1; }
.arrow { align-self: center; color: var(--theme-accent); }
section { display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--theme-border); border-radius: 12px; overflow: hidden; }
header { padding: 12px 14px; border-bottom: 1px solid var(--theme-divider); flex-wrap: wrap; }
b { padding: 2px 7px; font-size: 12px; background: var(--theme-accent-soft); color: var(--theme-accent); border-radius: 6px; }
small { margin-left: auto; font-size: 12px; color: var(--theme-text-muted); }
.route-tree, p { flex: 1; min-height: 0; margin: 0; background: radial-gradient(var(--theme-border) 1px, transparent 1px) 0 0 / 20px 20px var(--theme-field); }
p { display: grid; place-items: center; color: var(--theme-text-muted); }
.route-tree :deep(.tree-scroll) { display: flex; height: 100%; box-sizing: border-box; }
.route-tree :deep(.tree-canvas) { flex: none; min-width: 0; margin: auto; }
footer span { flex: 1; line-height: 1.5; color: var(--theme-text-secondary); }
.apply { background: var(--theme-action); color: var(--theme-on-action); }
.apply:hover { background: var(--theme-action-hover); }
@media (max-width: 800px) {
  header { gap: 4px; padding: 8px; }
  small { flex-basis: 100%; }
  .arrow { width: 18px; }
  footer { font-size: 12px; }
}
</style>
