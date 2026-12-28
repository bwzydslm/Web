/* ============================================================================
 *  drawer.js —— 手机端侧栏抽屉状态 + 跟手滑动手势（方案 A2）
 *
 *  只有 ≤900px 才使用抽屉：
 *    · 右滑打开：从左缘 32px 热区起手，或页面内容区任意位置向右拖动
 *     （内容区起手要避开按钮/链接/滑条/输入框——系统返回手势会吃掉屏幕最左缘，
 *       所以不能只依赖边缘热区；小米/Android 手势导航下从内容区右滑更可靠）
 *    · 左滑：抽屉打开后，在抽屉或遮罩上向左拖动收起
 *    · 松手：拖过 35% 或甩动速度够快 → 吸附到对应状态；否则弹回
 *
 *  状态只有一份：body.drawer-open（完全展开）+ body 上的 --drawer-p（0~1 进度）。
 *  拖动期间加 body.drawer-dragging，CSS 据此关掉 transition，改由 --drawer-p 驱动。
 *  手势不 preventDefault 纵向滚动：判定为纵向时立刻放弃，交给浏览器滚页面。
 *  排除：.ps（进度/音量条）、表单控件、灯箱打开时、多点触控。
 *  ⚠ 断点 900px 与 style.css 的 @media (max-width: 900px) 保持一致。
 * ==========================================================================*/

import { ref } from 'vue'

const QUERY = '(max-width: 900px)'
const EDGE_ZONE = 32        // 左缘热区宽度（px）：这里起手允许落在按钮/链接上
const SLOP = 6              // 起手位移（px）超过它才判方向
const HORIZONTAL_BIAS = 1.3 // |dx| 必须大于 |dy| * 1.3 才算横向（容忍拇指斜滑）
const VERTICAL_GIVE_UP = 12 // 纵向位移超过它且纵向占优 → 认为在滚页面，放弃手势
const SNAP_DISTANCE = 0.35  // 拖过 35% 就吸附
const SNAP_VELOCITY = 0.35  // 甩动速度（px/ms）
const HARD_IGNORE = 'input, textarea, select, [contenteditable="true"], .ps, [data-gesture-ignore]'
const TAPPABLE = 'a, button, label, summary, .switch, [role="button"], [role="slider"], [role="link"]'

const mql = typeof window !== 'undefined' ? window.matchMedia(QUERY) : null

/** 是否处于手机抽屉断点（与 style.css 的 @media (max-width: 900px) 保持一致） */
export const isMobile = ref(mql ? mql.matches : false)
/** 抽屉是否处于打开状态（响应式，模板可直接用） */
export const drawerOpen = ref(false)

export function isMobileDrawer() {
  return isMobile.value
}

/** 展开抽屉（只对手机端生效） */
export function openDrawer() {
  if (!isMobile.value) return
  const body = document.body
  body.classList.remove('drawer-dragging')
  body.style.removeProperty('--drawer-p')
  body.classList.add('drawer-open')
  drawerOpen.value = true
}

/** 关闭抽屉 */
export function closeDrawer() {
  const body = document.body
  body.classList.remove('drawer-open', 'drawer-dragging')
  body.style.removeProperty('--drawer-p')
  drawerOpen.value = false
}

export function toggleDrawer() {
  if (drawerOpen.value) closeDrawer()
  else openDrawer()
}

if (mql) {
  mql.addEventListener?.('change', (e) => {
    isMobile.value = e.matches
    if (!e.matches) closeDrawer()
  })
}

/**
 * 安装全局触摸手势，返回卸载函数。在 App.vue 的 onMounted 调用一次即可。
 */
export function installDrawerGesture() {
  if (typeof window === 'undefined') return () => {}

  let tracking = false
  let engaged = false
  let opening = false
  let startX = 0
  let startY = 0
  let startTime = 0
  let progress = 0
  let travel = 252
  let pad = 0
  let clickGuard = null

  function clearClickGuard() {
    if (!clickGuard) return
    document.removeEventListener('click', clickGuard, true)
    clickGuard = null
  }

  /** 滑动结束后浏览器可能再补发一次 click（点在按钮/链接上）：吞掉它 */
  function suppressNextClick() {
    clearClickGuard()
    clickGuard = (e) => {
      e.preventDefault()
      e.stopPropagation()
      clearClickGuard()
    }
    document.addEventListener('click', clickGuard, true)
    setTimeout(clearClickGuard, 350)
  }

  function setProgress(p) {
    progress = Math.max(0, Math.min(1, p))
    document.body.style.setProperty('--drawer-p', progress.toFixed(4))
  }

  function abandon() {
    tracking = false
    engaged = false
  }

  /** 结束/取消：按进度与速度吸附到开或关 */
  function settle(canceled, endX, endTime) {
    if (!tracking) return
    const wasEngaged = engaged
    const wasOpening = opening
    tracking = false
    engaged = false
    if (!wasEngaged) return

    let open
    if (wasOpening) open = progress >= SNAP_DISTANCE
    else open = progress > 1 - SNAP_DISTANCE

    if (!canceled && typeof endX === 'number') {
      const dt = Math.max(1, (endTime || performance.now()) - startTime)
      const vx = (endX - startX) / dt
      if (wasOpening && vx >= SNAP_VELOCITY) open = true
      if (!wasOpening && vx <= -SNAP_VELOCITY) open = false
    }
    if (canceled) open = !wasOpening

    if (open) openDrawer()
    else closeDrawer()
    if (!canceled && wasEngaged) suppressNextClick()
  }

  function onStart(e) {
    if (!isMobile.value || e.touches.length !== 1) {
      if (engaged) settle(true)
      else abandon()
      return
    }
    if (document.querySelector('.lightbox.is-open, .pswp--open')) return
    const target = e.target
    const closest = (sel) => target && typeof target.closest === 'function' && target.closest(sel)
    if (closest(HARD_IGNORE)) return

    const t = e.touches[0]
    opening = !drawerOpen.value
    /* 关闭手势：任意位置起手（除排除区）。
       打开手势：左缘热区内任意元素都可以起手；内容区里只接受非可点控件起手，
       免得和按钮/链接点击、滑条拖拽打架。 */
    if (opening && t.clientX > EDGE_ZONE && closest(TAPPABLE)) return

    const sidebar = document.querySelector('.sidebar')
    const width = sidebar ? sidebar.offsetWidth : 252
    travel = Math.max(1, width * 1.02)
    pad = width * 0.02

    tracking = true
    engaged = false
    startX = t.clientX
    startY = t.clientY
    startTime = performance.now()
    progress = opening ? 0 : 1
  }

  function onMove(e) {
    if (!tracking) return
    if (e.touches.length !== 1) {
      settle(true)
      return
    }
    const t = e.touches[0]
    const dx = t.clientX - startX
    const dy = t.clientY - startY

    if (!engaged) {
      /* 起手阶段别一见纵向分量就放弃：真手指斜着滑很常见。
         等横向明显占优才算手势；一旦纵向明确占优（在滚页面）或方向明显相反，立刻退出。 */
      if (Math.abs(dy) > VERTICAL_GIVE_UP && Math.abs(dy) > Math.abs(dx)) {
        abandon() // 纵向滚动：交还给浏览器
        return
      }
      if (opening && dx < -VERTICAL_GIVE_UP) { abandon(); return }
      if (!opening && dx > VERTICAL_GIVE_UP) { abandon(); return }
      if (Math.hypot(dx, dy) < SLOP) return
      const horizontal = Math.abs(dx) > Math.abs(dy) * HORIZONTAL_BIAS
      const forward = opening ? dx > 0 : dx < 0
      if (!horizontal || !forward) return
      engaged = true
      document.body.classList.add('drawer-dragging')
    }

    /* 抽屉宽 w、收起态 translateX(-102%)：按 1.02w 的行程换算，手指位移 ≈ 抽屉位移 */
    if (opening) setProgress((dx + pad) / travel)
    else setProgress(1 + dx / travel)
  }

  function onEnd(e) {
    if (!tracking) return
    const t = e.changedTouches && e.changedTouches[0]
    settle(false, t ? t.clientX : undefined, performance.now())
  }

  function onCancel() {
    if (!tracking) return
    settle(true)
  }

  const opts = { passive: true }
  document.addEventListener('touchstart', onStart, opts)
  document.addEventListener('touchmove', onMove, opts)
  document.addEventListener('touchend', onEnd, opts)
  document.addEventListener('touchcancel', onCancel, opts)

  return () => {
    document.removeEventListener('touchstart', onStart, opts)
    document.removeEventListener('touchmove', onMove, opts)
    document.removeEventListener('touchend', onEnd, opts)
    document.removeEventListener('touchcancel', onCancel, opts)
    clearClickGuard()
    abandon()
  }
}
