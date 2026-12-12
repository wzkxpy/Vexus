<!-- src/renderer/App.vue -->
<template>
  <AppLayout />
  <SessionRecoveryModal />
  <MessageDialog v-if="dialog" :key="dialog.id" :title="dialog.title" :message="dialog.message"
    :confirm-label="dialog.confirmLabel" @answer="uiStore.answerDialog" />
</template>

<script setup lang="ts">
import SessionRecoveryModal from './components/SessionRecoveryModal.vue'
import MessageDialog from './components/MessageDialog.vue'
import AppLayout from './layout/AppLayout.vue'
import { useRoute } from 'vue-router'
import { computed, watch } from 'vue'
import { useUIStore } from './stores/ui.store'

const route = useRoute()
const uiStore = useUIStore()
const dialog = computed(() => uiStore.dialogs[0])

watch(
  () => route.path,
  (path) => {
    if (path === '/library') uiStore.currentPage = 'library'
    else if (path.startsWith('/game/')) uiStore.currentPage = 'game'
    else if (path === '/dashboard') uiStore.currentPage = 'dashboard'
    else if (path === '/settings') uiStore.currentPage = 'settings'
  },
  { immediate: true }
)
</script>
