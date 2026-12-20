<template>
  <span v-if="route" class="route-name" :title="route.name"
    :style="{ '--route-color': getRouteColor(route) }">{{ route.name }}</span>
</template>

<script setup lang="ts">
import { getRouteColor } from '@/shared/routeColors'
import type { Route } from '@/shared/types'

defineProps<{ route?: Pick<Route, 'name' | 'color'> }>()
</script>

<style scoped>
.route-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--theme-text-secondary); }
.route-name::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 5px;
  border-radius: 50%; background: var(--route-color); vertical-align: 1px; }
</style>
