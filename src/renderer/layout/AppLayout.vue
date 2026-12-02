<!-- /src/renderer/layout/AppLayout.vue -->
<template>
  <div class="app">
    <router-view v-slot="{ Component, route }">
      <!-- 游戏库与统计页保活：返回时复用已有 DOM 与滚动容器，保留页面内状态。 -->
      <KeepAlive :include="['LibraryPage', 'DashboardPage']">
        <component
          :is="Component"
          :key="route.path"
          class="page-view"
        />
      </KeepAlive>
    </router-view>
    <PageNavigator />
  </div>

  <AppHeader />
</template>

<script setup lang="ts">
import AppHeader from './AppHeader.vue'
import PageNavigator from './PageNavigator.vue'
</script>


<style scoped>
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.page-view {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
</style>
