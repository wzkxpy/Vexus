<!-- src/renderer/components/OptionsMenu.vue -->
<template>
  <div class="dropdown-wrapper" ref="dropdownRef">
    <div @click="toggleMenu">
      <slot name="button" :expanded="showMenu">
        <button
          class="default-btn"
          type="button"
          :aria-expanded="showMenu"
          aria-haspopup="menu"
          aria-label="Open options menu"
        >
          <span class="dot" />
          <span class="dot" />
          <span class="dot" />
        </button>
      </slot>
    </div>

    <Transition name="menu-pop">
      <div v-if="showMenu" class="dropdown-menu" role="menu">
        <button
          v-for="item in items"
          :key="item.label"
          class="menu-item"
          :class="{
            danger: item.danger,
            divided: item.dividerBefore,
            selected: item.value != null && selected != null && item.value === selected,
            checked: item.checked === true
          }"
          type="button"
          role="menuitem"
          :disabled="item.disabled"
          :title="item.title"
          @click="handleClick(item)"
        >
          <span class="indicator" />
          <span class="menu-label">{{ item.label }}</span>
          <ArrowUpRight v-if="item.external" class="external-icon" :size="15" aria-hidden="true" />
        </button>
      </div>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { ArrowUpRight } from '@lucide/vue'

interface MenuItem<T = any> {
  label: string // 菜单项文本
  value?: string // 菜单项标识 (单选菜单用)
  checked?: boolean  // 多选状态用, 是否选中
  action: (context?: T) => void | Promise<void>
  danger?: boolean
  disabled?: boolean
  title?: string
  external?: boolean
  dividerBefore?: boolean
}

const props = defineProps<{
  items: MenuItem[]
  context?: any // 传递给菜单项操作的上下文数据
  selected?: string // 当前选中项的值
}>()

const showMenu = ref(false)
const dropdownRef = ref<HTMLElement | null>(null)

const toggleMenu = () => (showMenu.value = !showMenu.value)
const closeMenu = () => (showMenu.value = false)

const handleClick = async (item: MenuItem) => {
  if (item.disabled) return
  await item.action(props.context)
  closeMenu()
}

const handleClickOutside = (e: MouseEvent) => {
  const target = e.target as HTMLElement
  if (dropdownRef.value && !dropdownRef.value.contains(target)) {
    closeMenu()
  }
}

const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Escape') {
    closeMenu()
  }
}

onMounted(() => {
  document.addEventListener('mousedown', handleClickOutside)
  document.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('mousedown', handleClickOutside)
  document.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped>
.dropdown-wrapper {
  position: relative;
  display: inline-block;
  color: var(--theme-text);
}

.default-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 38px;
  height: 38px;
  padding: 0;
  color: var(--theme-text-secondary);
  background: linear-gradient(180deg, var(--theme-surface) 0%, var(--theme-field) 100%);
  border: 1px solid var(--theme-border);
  border-radius: 12px;
  box-shadow:
    0 1px 2px var(--theme-shadow),
    inset 0 1px 0 var(--theme-highlight);
  cursor: pointer;
  transition:
    color 160ms ease,
    border-color 160ms ease,
    background 160ms ease,
    box-shadow 160ms ease,
    transform 160ms ease;
}

.default-btn:hover {
  color: var(--theme-text);
  border-color: var(--theme-accent-border);
  background: var(--theme-surface);
  box-shadow:
    0 10px 24px var(--theme-shadow),
    inset 0 1px 0 var(--theme-highlight);
  transform: translateY(-1px);
}

.default-btn:active {
  transform: translateY(0);
}

.default-btn:focus-visible {
  outline: 3px solid var(--theme-accent-border);
  outline-offset: 2px;
}

.dot {
  width: 4px;
  height: 4px;
  background: currentColor;
  border-radius: 999px;
}

.dropdown-menu {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 50;
  min-width: 168px;
  padding: 6px;
  background: var(--theme-surface-glass);
  border: 1px solid var(--theme-border);
  border-radius: 12px;
  box-shadow:
    0 18px 45px var(--theme-shadow-strong),
    0 1px 0 var(--theme-highlight) inset;
  backdrop-filter: blur(14px);
}

.external-icon { margin-left: auto; opacity: .7; }
.menu-item.divided { position: relative; margin-top: 9px; }
.menu-item.divided::before {
  content: '';
  position: absolute;
  inset: -5px 6px auto;
  height: 1px;
  background: var(--theme-divider);
}

.menu-item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 36px;
  padding: 8px 10px;
  color: var(--theme-text);
  font: inherit;
  font-size: 14px;
  line-height: 1.35;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: 8px;
  cursor: pointer;
  transition:
    color 140ms ease,
    background-color 140ms ease,
    transform 140ms ease;
}

.indicator {
  width: 6px;
  height: 6px;
  margin-right: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  opacity: 0;
}
.menu-item.selected .indicator,
.menu-item.checked .indicator {
  opacity: 1;
  background: var(--theme-action);
}

.menu-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.menu-item:not(:disabled):hover,
.menu-item:not(:disabled):focus-visible {
  color: var(--theme-text);
  background: var(--theme-surface-muted);
  outline: none;
  transform: translateX(2px);
}

.menu-item.danger {
  color: var(--theme-danger);
}

.menu-item.danger:not(:disabled):hover,
.menu-item.danger:not(:disabled):focus-visible {
  color: var(--theme-danger);
  background: var(--theme-danger-soft);
}

.menu-item:disabled {
  color: var(--theme-text-muted);
  background: transparent;
  cursor: default;
}

.menu-pop-enter-active,
.menu-pop-leave-active {
  transition:
    opacity 150ms ease,
    transform 150ms ease;
  transform-origin: top left;
}

.menu-pop-enter-from,
.menu-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

</style>
