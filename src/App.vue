<script setup>
/* ============================================================================
 *  App.vue —— 应用外壳
 *
 *  布局与原来的 HTML 一致：aside.sidebar + .main（topbar + router-view + footer）。
 *  SPA 的关键收益就体现在这里：切页只换 router-view，侧栏/顶栏不重建。
 * ==========================================================================*/

import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import SidebarNav from './components/SidebarNav.vue'
import TopBar from './components/TopBar.vue'
import SiteFooter from './components/SiteFooter.vue'
import DevLock from './components/DevLock.vue'
import DeskPet from './components/DeskPet.vue'
import config from './config'
import petConfig from './config/pet'
import { applyAccent, applyMode, themePref } from './lib/theme'
import { useSetting } from './lib/prefs'
import { loadPlaylist } from './lib/music'
import Api from './lib/api'
import { navigating } from './router'
import { closeDrawer, drawerOpen, installDrawerGesture } from './lib/drawer'

const route = useRoute()

/* 页脚显隐、卡片柔和阴影与桌面精灵由设置页控制，这里消费同一份共享 ref */
const showFooter = useSetting('ui.showFooter', true)
const showPet = useSetting('ui.pet', petConfig.defaultEnabled)
const cardShadow = useSetting('ui.glow', true)
watch(cardShadow, (v) => document.documentElement.classList.toggle('no-glow', !v), { immediate: true })

/** 当前路由对应的功能是否被 features 关掉 */
const locked = computed(() => {
  const id = route.meta.nav
  const f = config.features || {}
  return !!id && Object.prototype.hasOwnProperty.call(f, id) && f[id] === false
})

const lockedLabel = computed(() => {
  const item = (config.nav || []).find((n) => n.id === route.meta.nav)
  return item ? item.label : '这个功能'
})

function onKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
    e.preventDefault()
    document.documentElement.classList.toggle('sidebar-collapsed')
  }
  if (e.key === 'Escape') closeDrawer()
}

const showFab = ref(false)

function onScroll() {
  showFab.value = window.scrollY > 240
}

function backToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

let uninstallDrawerGesture = null

onMounted(() => {
  applyAccent()
  applyMode(themePref.value)

  /* 同步 HttpOnly 会话登录态 & 侧栏歌单 */
  Api.refreshAuth()
  loadPlaylist()

  onScroll()
  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('keydown', onKeydown)
  uninstallDrawerGesture = installDrawerGesture()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  document.removeEventListener('keydown', onKeydown)
  if (uninstallDrawerGesture) uninstallDrawerGesture()
})

/* 主题偏好变了立即应用 */
watch(themePref, (v) => applyMode(v))

/* 手机端抽屉：点了导航项（路由变化）后自动收起，不用再点一次遮罩 */
watch(
  () => route.fullPath,
  () => {
    if (drawerOpen.value) closeDrawer()
  },
)
</script>

<template>
  <!-- 切页时的顶部进度条：懒加载 chunk 慢的时候给个反馈 -->
  <div v-if="navigating" class="nav-bar" />

  <div class="layout">
    <SidebarNav />
    <div class="sidebar-backdrop" id="sidebarBackdrop" @click="closeDrawer" />

    <div class="main">
      <TopBar />
      <main class="content">
        <RouterView v-slot="{ Component }">
          <Transition name="page-fade" mode="out-in">
            <component :is="Component" v-if="!locked" :key="route.path" />
            <DevLock v-else :key="'lock-' + route.path" :label="lockedLabel" />
          </Transition>
        </RouterView>
      </main>
      <SiteFooter v-if="showFooter" />
    </div>
  </div>

  <DeskPet v-if="showPet" />
  <button
    class="fab"
    :class="{ 'is-visible': showFab }"
    type="button"
    title="回到顶部"
    aria-label="回到顶部"
    @click="backToTop"
  >↑</button>
</template>

<style scoped>
.nav-bar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 2px;
  z-index: 9999;
  background: var(--accent);
  transform-origin: left center;
  animation: navbar 1.1s ease-in-out infinite;
  pointer-events: none;
}

@keyframes navbar {
  0%   { transform: scaleX(0);    opacity: 0.9; }
  55%  { transform: scaleX(0.65); opacity: 1; }
  100% { transform: scaleX(1);    opacity: 0.3; }
}
</style>
