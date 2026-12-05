<!-- src/renderer/layout/PageNavigator.vue -->

<template>
  <transition name="nav-fade">
    <div
      v-if="showNavigator"
      class="navigator"
    >
      <button
        v-for="item in pages"
        :key="item.path"
        class="nav-item"
        :class="{ active: route.path === item.path }"
        :title="item.label"
        :aria-label="item.label"
        @click="router.push(item.path)"
      >
        <component :is="item.icon" :size="17" :stroke-width="1.9" />
      </button>
    </div>
  </transition>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { LibraryBig, ChartColumn, Settings } from '@lucide/vue'
import { useUIStore } from '../stores/ui.store'

const route = useRoute()
const router = useRouter()
const uiStore = useUIStore()

const pages = [
  {
    path: '/library',
    icon: LibraryBig,
    label: '游戏库'
  },
  {
    path: '/dashboard',
    icon: ChartColumn,
    label: '统计'
  },
  {
    path: '/settings',
    icon: Settings,
    label: '设置'
  }
]

const showNavigator = computed(() => {
  return ['library', 'dashboard', 'settings'].includes(uiStore.currentPage)
})
</script>

<style scoped> 
.navigator {
  position: fixed;
  left: 24px;
  bottom: 24px;
  /* width: 56px; */
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-radius: 999px;
  background: var(--theme-surface-glass);
  backdrop-filter: blur(20px);
  z-index: 500;
  box-shadow: 0 4px 16px var(--theme-shadow);
  user-select: none;
}

.nav-item {
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--theme-text-secondary);
  background: transparent;
  transition: all .25s ease;
}
.nav-item:hover {
  background: var(--theme-surface-muted);
}
.nav-item.active {
  color: var(--theme-accent);
  background: var(--theme-accent-soft);
  transform: scale(1.08);
}

/* 导航器淡入淡出效果 */
.nav-fade-enter-active,
.nav-fade-leave-active {
  transition: all .3s ease;
}
.nav-fade-enter-from,
.nav-fade-leave-to {
  opacity: 0;
  transform: translateY(80px);
}
</style>