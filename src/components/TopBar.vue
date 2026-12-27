<script setup>
/* 顶栏。标题/副标题取自当前路由的 meta，结构与原 renderTopbar() 一致。 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import config from '../config'
import AppIcon from './AppIcon.vue'
import { Store } from '../lib/store'
import { activeTheme, toggleTheme } from '../lib/theme'
import { drawerOpen, isMobile, toggleDrawer } from '../lib/drawer'

const route = useRoute()
const router = useRouter()
const keyword = ref('')

const title = computed(() => route.meta.title || config.brand.name)

function toggleSidebar() {
  if (isMobile.value) {
    toggleDrawer()
    return
  }
  const next = !document.documentElement.classList.contains('sidebar-collapsed')
  document.documentElement.classList.toggle('sidebar-collapsed', next)
  Store.set('ui.sidebarCollapsed', next)
}

function onSearch() {
  const q = keyword.value.trim()
  if (!q) return
  router.push({ path: '/wall', query: { q } })
  /* 手机端搜索框是聚焦时浮层展开的，回车后主动失焦让它收起 */
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
}
</script>

<template>
  <header class="topbar" id="topbar">
    <button
      class="icon-btn topbar__burger"
      type="button"
      title="菜单"
      aria-label="菜单"
      aria-controls="sidebar"
      :aria-expanded="drawerOpen ? 'true' : 'false'"
      @click="toggleSidebar"
    >
      <AppIcon name="menu" :size="18" />
    </button>

    <div class="topbar__title">
      <h1 class="page-title">{{ title }}</h1>
    </div>

    <div class="topbar__right">
      <label v-if="config.showSearch" class="search">
        <AppIcon name="search" :size="16" />
        <input
          v-model="keyword"
          type="search"
          :placeholder="config.searchPlaceholder"
          @keydown.enter="onSearch"
        >
      </label>

      <button
        class="icon-btn topbar__theme"
        type="button"
        :title="activeTheme === 'eyecare' ? '当前护眼，点击切换到浅色' : '当前浅色，点击切换到护眼'"
        :aria-label="activeTheme === 'eyecare' ? '当前护眼，点击切换到浅色' : '当前浅色，点击切换到护眼'"
        @click="toggleTheme"
      >
        <AppIcon :name="activeTheme === 'eyecare' ? 'sun' : 'moon'" :size="15" />
        <span>{{ activeTheme === 'eyecare' ? '护眼' : '浅色' }}</span>
      </button>

      <template v-for="a in config.topbarActions" :key="a.label">
        <a
          v-if="a.href"
          class="icon-btn"
          :href="a.href"
          target="_blank"
          rel="noopener"
          :title="a.label"
        >
          <AppIcon :name="a.icon" :size="17" />
        </a>
        <button v-else class="icon-btn" type="button" :title="a.label">
          <AppIcon :name="a.icon" :size="17" />
        </button>
      </template>
    </div>
  </header>
</template>

<style scoped>
.topbar__theme {
  width: auto;
  padding: 0 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  white-space: nowrap;
}

@media (max-width: 760px) {
  .topbar__theme {
    width: 42px;
    padding: 0;
  }
  .topbar__theme span {
    display: none;
  }
}
</style>
