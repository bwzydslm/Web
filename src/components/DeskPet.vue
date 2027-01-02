<script setup>
/* ============================================================================
 *  DeskPet.vue —— 可交互、可自由游动、可拖拽、带重力 & 窗口惯性 / 手机体感的桌面精灵
 *
 *  驱动来源：src/config/pet.js（动作库 + 共享响应式偏好）
 *  物理与感应：
 *    · 2D 重力引擎：松手自由落体、甩手抛投、四壁与地面弹性碰撞、沿接触面摩擦停稳
 *    · PC 窗口惯性：轮询 screenX/screenY 差分计算窗口加速度，拖动/急停/缩放窗口产生真实惯性碰撞
 *    · 移动端体感：DeviceMotion 读取重力方向（倾斜手机改重力方向）+ 晃动加速度冲量弹飞
 *    · 自由游动 / 左右戳戳 / 连戳冒爱心 / 听歌戴耳机 / 静置打盹与吵醒 / 站内成功 toast 点赞
 *  安全边界：
 *    · data-gesture-ignore + touch-action:none，不与手机端右滑开抽屉冲突
 *    · z-index: 45，低于灯箱(9000)与护眼遮罩(9999)
 * ==========================================================================*/

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import petConfig, { usePetPrefs } from '../config/pet'
import { currentTrack, music } from '../lib/music'

const POS_KEY = 'amoyba.pet.pos'
const GREET_KEY = 'amoyba.pet.greeted'
const prefs = usePetPrefs()

const action = ref('idle')
const displayedSrc = ref(petConfig.basePath + petConfig.actions.idle.file)
const x = ref(0)
const y = ref(0)
const flipped = ref(false)
const dragging = ref(false)
const airborne = ref(false)
const bubbleText = ref('')
const bubbleVisible = ref(false)
const vw = ref(typeof window !== 'undefined' ? window.innerWidth : 1200)

/* 强引用图片缓存 + 切换令牌：保证解码完成再切换 src，彻底杜绝瞬时白屏/缺失 */
const imgCache = new Map()
let swapToken = 0
let preloadCancelled = false

const sizePx = ref(petConfig.size.desktop)
let lastInteractAt = Date.now()
let oneShotTimer = null
let roamTimer = null
let emoteTimer = null
let sleepCheckTimer = null
let winMotionTimer = null
let bubbleTimer = null
let greetTimer = null
let lastBubbleAt = 0
let lastHitSpeechAt = 0
const lastPickedLine = new Map()
let swimRaf = 0
let physRaf = 0

/* 2D 物理引擎共享状态（速度与归一化重力方向） */
let physVx = 0
let physVy = 0
let gravDirX = 0
let gravDirY = 1
let physLastT = 0
let physShowDrag = false

/* 拖拽与抛投速度追踪 */
let pointerDown = false
let dragMoved = false
let startClientX = 0
let startClientY = 0
let startX = 0
let startY = 0
let lastMoveX = 0
let lastMoveY = 0
let lastMoveT = 0
let throwVx = 0
let throwVy = 0
let pokeHits = 0
let pokeResetTimer = null

/* PC 窗口位置 & 尺寸追踪 */
let prevScreenX = 0
let prevScreenY = 0
let prevWinVx = 0
let prevWinVy = 0
let prevWinT = 0
let prevInnerW = 0
let prevInnerH = 0

/* 移动端传感器状态 */
let motionAttached = false
let lastShakeAt = 0
const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent)

const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

function urlFor(actionName) {
  const def = petConfig.actions[actionName] || petConfig.actions.idle
  return petConfig.basePath + def.file
}

/** 加载并解码指定 GIF，强引用缓存防止浏览器回收解码帧 */
function loadAndDecode(url) {
  let entry = imgCache.get(url)
  if (!entry) {
    const img = new Image()
    img.decoding = 'async'
    const ready = new Promise((resolve) => {
      const done = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => resolve(true), () => resolve(img.naturalWidth > 0))
        } else {
          resolve(img.naturalWidth > 0)
        }
      }
      img.onload = done
      img.onerror = () => resolve(false)
      img.src = url
      if (img.complete && img.naturalWidth > 0) done()
    })
    entry = { img, ready, loaded: false }
    ready.then((ok) => { entry.loaded = ok })
    imgCache.set(url, entry)
  }
  return entry
}

watch(
  action,
  (nextAction) => {
    const nextUrl = urlFor(nextAction)
    if (nextUrl === displayedSrc.value) return
    const entry = loadAndDecode(nextUrl)
    /* 已解码在内存里 → 零延迟同步切换 */
    if (entry.loaded) {
      displayedSrc.value = nextUrl
      return
    }
    /* 尚未就绪 → 保持上一帧显示，等新图解码完成再无缝替换 */
    const token = ++swapToken
    entry.ready.then((ok) => {
      if (ok && token === swapToken && urlFor(action.value) === nextUrl) {
        displayedSrc.value = nextUrl
      }
    })
  },
)

const petStyle = computed(() => ({
  width: sizePx.value + 'px',
  height: sizePx.value + 'px',
  transform: `translate3d(${Math.round(x.value)}px, ${Math.round(y.value)}px, 0)`,
}))

/* 气泡防裁切定位：贴顶翻到底下，贴左/右自动收齐，绝不跑出视口 */
const bubbleClass = computed(() => ({
  'is-below': y.value < 130,
  'is-left': x.value < 96,
  'is-right': vw.value - (x.value + sizePx.value) < 96,
}))

function hideBubble() {
  clearTimeout(bubbleTimer)
  bubbleTimer = null
  bubbleVisible.value = false
}

function say(text, opts = {}) {
  if (!prefs.speech.value) return
  const msg = String(text || '').trim()
  if (!msg) return
  const now = Date.now()
  const cooldown = (petConfig.speech && petConfig.speech.cooldown) || 1600
  if (!opts.force && now - lastBubbleAt < cooldown) return

  lastBubbleAt = now
  bubbleText.value = msg
  bubbleVisible.value = true
  clearTimeout(bubbleTimer)
  const dur = opts.duration || (petConfig.speech && petConfig.speech.duration) || 3200
  bubbleTimer = setTimeout(() => {
    bubbleVisible.value = false
    bubbleTimer = null
  }, dur)
}

function sayFrom(category, vars = null, opts = {}) {
  const lines = petConfig.speech && petConfig.speech.lines && petConfig.speech.lines[category]
  if (!lines || !lines.length) return
  let idx = Math.floor(Math.random() * lines.length)
  if (lines.length > 1 && lastPickedLine.get(category) === idx) {
    idx = (idx + 1) % lines.length
  }
  lastPickedLine.set(category, idx)
  let text = lines[idx]
  if (vars) {
    for (const k of Object.keys(vars)) {
      text = text.replaceAll('{' + k + '}', vars[k])
    }
  }
  say(text, opts)
}

function greetingCategory() {
  const h = new Date().getHours()
  if (h < 5 || h >= 23) return 'greetingLateNight'
  if (h < 12) return 'greetingMorning'
  if (h < 18) return 'greetingAfternoon'
  return 'greetingEvening'
}

function speakTrack(track) {
  if (!track || !track.name) {
    sayFrom('musicGeneric')
    return
  }
  const raw = String(track.name).trim()
  const song = raw.length > 14 ? raw.slice(0, 13) + '…' : raw
  sayFrom('music', { song }, { force: true, duration: 3600 })
}

function updateSize() {
  const base = window.innerWidth <= 720 ? petConfig.size.mobile : petConfig.size.desktop
  const k = parseFloat(prefs.scale.value) || 1
  sizePx.value = Math.round(base * k)
}

function bounds() {
  const m = petConfig.margin != null ? petConfig.margin : 12
  const topSafe = 74 // 避开顶栏
  const bm = petConfig.bottomMargin || { desktop: 2, mobile: 6 }
  const bottomSafe = window.innerWidth <= 720 ? bm.mobile : bm.desktop
  const maxX = Math.max(m, window.innerWidth - sizePx.value - m)
  const maxY = Math.max(topSafe, window.innerHeight - sizePx.value - bottomSafe)
  return { minX: m, maxX, minY: topSafe, maxY }
}

function clampPos(nx, ny) {
  const b = bounds()
  return {
    x: Math.max(b.minX, Math.min(b.maxX, nx)),
    y: Math.max(b.minY, Math.min(b.maxY, ny)),
  }
}

function savePos() {
  try {
    sessionStorage.setItem(POS_KEY, JSON.stringify({ x: Math.round(x.value), y: Math.round(y.value) }))
  } catch { /* ignore */ }
}

function defaultPos() {
  const b = bounds()
  return clampPos(b.maxX - 60, b.maxY)
}

function initPos() {
  updateSize()
  let pos = defaultPos()
  try {
    const saved = JSON.parse(sessionStorage.getItem(POS_KEY) || 'null')
    if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') {
      pos = clampPos(saved.x, saved.y)
    }
  } catch { /* ignore */ }
  x.value = pos.x
  y.value = pos.y
}

function baseAction() {
  if (music.playing && petConfig.actions.music) return 'music'
  return 'idle'
}

function stopSwim() {
  if (swimRaf) {
    cancelAnimationFrame(swimRaf)
    swimRaf = 0
  }
}

function stopPhysics() {
  if (physRaf) {
    cancelAnimationFrame(physRaf)
    physRaf = 0
  }
  physVx = 0
  physVy = 0
  airborne.value = false
  physShowDrag = false
}

function clearOneShot() {
  if (oneShotTimer) {
    clearTimeout(oneShotTimer)
    oneShotTimer = null
  }
}

function setBaseState() {
  clearOneShot()
  stopSwim()
  flipped.value = false
  action.value = baseAction()
}

/** 播放一次性的短动作，播完自动回到基础态（听歌或待机） */
function playOneShot(name, afterFn) {
  const def = petConfig.actions[name]
  if (!def) return
  clearOneShot()
  stopSwim()
  flipped.value = false
  action.value = name
  oneShotTimer = setTimeout(() => {
    oneShotTimer = null
    if (dragging.value || airborne.value) return
    if (afterFn) afterFn()
    else action.value = baseAction()
  }, def.duration || 1800)
}

function randBetween(min, max) {
  return min + Math.random() * Math.max(0, max - min)
}

/* ---------------- 2D 重力与弹性碰撞引擎 ---------------- */
function isRestingAgainstGravity(b) {
  const nearLeft = x.value <= b.minX + 0.6
  const nearRight = x.value >= b.maxX - 0.6
  const nearTop = y.value <= b.minY + 0.6
  const nearBottom = y.value >= b.maxY - 0.6

  const blockedX = Math.abs(gravDirX) < 0.12 || (gravDirX < 0 && nearLeft) || (gravDirX > 0 && nearRight)
  const blockedY = Math.abs(gravDirY) < 0.12 || (gravDirY < 0 && nearTop) || (gravDirY > 0 && nearBottom)
  return blockedX && blockedY
}

function ensurePhysicsRunning(showDragInAir = false) {
  if (!prefs.gravity.value || dragging.value || reducedMotion()) return
  stopSwim()
  if (showDragInAir) {
    clearOneShot()
    physShowDrag = true
    flipped.value = false
    action.value = 'drag'
  }
  if (physRaf) return

  airborne.value = true
  physLastT = performance.now()

  const tick = (now) => {
    if (dragging.value || !prefs.gravity.value) {
      physRaf = 0
      airborne.value = false
      physShowDrag = false
      return
    }

    const dt = Math.min(0.032, Math.max(0.001, (now - physLastT) / 1000))
    physLastT = now

    const g = Math.max(200, Number(prefs.gravityAccel.value) || 1400)
    const bounce = Math.max(0, Math.min(0.88, Number(prefs.bounce.value) || 0))
    const maxV = (petConfig.physics && petConfig.physics.maxThrow) || 1400
    const b = bounds()

    physVx = Math.max(-maxV, Math.min(maxV, physVx + g * gravDirX * dt))
    physVy = Math.max(-maxV, Math.min(maxV, physVy + g * gravDirY * dt))

    let nx = x.value + physVx * dt
    let ny = y.value + physVy * dt
    let hitWall = false
    let impactSpeed = 0

    /* 左 / 右墙碰撞 */
    if (nx <= b.minX) {
      nx = b.minX
      if (physVx < -85 && bounce > 0.02) {
        impactSpeed = Math.max(impactSpeed, Math.abs(physVx))
        physVx = -physVx * bounce
        physVy *= 0.85
        hitWall = true
      } else {
        physVx = Math.max(0, physVx)
        if (gravDirX < -0.15) physVy *= Math.pow(0.08, dt)
      }
    } else if (nx >= b.maxX) {
      nx = b.maxX
      if (physVx > 85 && bounce > 0.02) {
        impactSpeed = Math.max(impactSpeed, Math.abs(physVx))
        physVx = -physVx * bounce
        physVy *= 0.85
        hitWall = true
      } else {
        physVx = Math.min(0, physVx)
        if (gravDirX > 0.15) physVy *= Math.pow(0.08, dt)
      }
    }

    /* 顶 / 底墙碰撞 */
    if (ny <= b.minY) {
      ny = b.minY
      if (physVy < -85 && bounce > 0.02) {
        impactSpeed = Math.max(impactSpeed, Math.abs(physVy))
        physVy = -physVy * bounce
        physVx *= 0.82
        hitWall = true
      } else {
        physVy = Math.max(0, physVy)
        if (gravDirY < -0.15) physVx *= Math.pow(0.06, dt)
      }
    } else if (ny >= b.maxY) {
      ny = b.maxY
      if (physVy > 85 && bounce > 0.02) {
        impactSpeed = Math.max(impactSpeed, Math.abs(physVy))
        physVy = -physVy * bounce
        physVx *= 0.82
        hitWall = true
      } else {
        physVy = Math.min(0, physVy)
        if (gravDirY > 0.15) physVx *= Math.pow(0.06, dt)
      }
    }

    x.value = nx
    y.value = ny

    /* 强撞击时冒一句晕乎乎的台词（3 秒冷却防连续弹跳刷屏） */
    if (impactSpeed > 280) {
      const tNow = Date.now()
      if (tNow - lastHitSpeechAt > 3000) {
        lastHitSpeechAt = tNow
        sayFrom('throwHit', null, { force: true, duration: 2600 })
      }
    }

    /* 第一次撞墙/落地后从失重 drag 表情切回正常待机 */
    if (physShowDrag && (hitWall || isRestingAgainstGravity(b))) {
      physShowDrag = false
      if (!oneShotTimer) action.value = baseAction()
    }

    const speed = Math.hypot(physVx, physVy)
    if (isRestingAgainstGravity(b) && speed < 18) {
      physVx = 0
      physVy = 0
      physRaf = 0
      airborne.value = false
      physShowDrag = false
      savePos()
      if (!oneShotTimer) action.value = baseAction()
      return
    }

    physRaf = requestAnimationFrame(tick)
  }

  physRaf = requestAnimationFrame(tick)
}

function startPhysics(vx0 = 0, vy0 = 0) {
  if (!prefs.gravity.value || reducedMotion()) {
    const c = clampPos(x.value, y.value)
    x.value = c.x
    y.value = c.y
    savePos()
    setBaseState()
    return
  }

  const maxV = (petConfig.physics && petConfig.physics.maxThrow) || 1400
  physVx = Math.max(-maxV, Math.min(maxV, vx0))
  physVy = Math.max(-maxV, Math.min(maxV, vy0))

  const b = bounds()
  if (isRestingAgainstGravity(b) && Math.hypot(physVx, physVy) < 20) {
    physVx = 0
    physVy = 0
    savePos()
    setBaseState()
    return
  }

  ensurePhysicsRunning(true)
}

/** 外部冲量注入（PC 窗口晃动/缩放推挤、手机摇一摇） */
function applyImpulse(dvx, dvy, showDrag = true) {
  if (!prefs.gravity.value || !prefs.motion.value || dragging.value || reducedMotion()) return
  const maxV = (petConfig.physics && petConfig.physics.maxThrow) || 1400
  physVx = Math.max(-maxV, Math.min(maxV, physVx + dvx))
  physVy = Math.max(-maxV, Math.min(maxV, physVy + dvy))
  lastInteractAt = Date.now()

  /* 睡着被摇醒 */
  if (action.value === 'sleeping') {
    action.value = baseAction()
  }
  ensurePhysicsRunning(showDrag && Math.hypot(physVx, physVy) > 220)
}

/* ---------------- PC 端：检测窗口移动与缩放惯性 ---------------- */
function syncWindowBaseline() {
  prevScreenX = window.screenX
  prevScreenY = window.screenY
  prevWinVx = 0
  prevWinVy = 0
  prevWinT = performance.now()
  prevInnerW = window.innerWidth
  prevInnerH = window.innerHeight
}

function pollWindowMotion() {
  if (!prefs.gravity.value || !prefs.motion.value || reducedMotion()) return
  if (document.visibilityState === 'hidden' || dragging.value) {
    syncWindowBaseline()
    return
  }

  const now = performance.now()
  const dt = (now - prevWinT) / 1000
  if (dt < 0.012) return

  const sx = window.screenX
  const sy = window.screenY
  const dx = sx - prevScreenX
  const dy = sy - prevScreenY

  /* 窗口速度与加速度（仅在窗口真移动或刚急停时计算，静止零开销） */
  const winVx = dt < 0.35 ? dx / dt : 0
  const winVy = dt < 0.35 ? dy / dt : 0
  const ax = winVx - prevWinVx
  const ay = winVy - prevWinVy

  prevScreenX = sx
  prevScreenY = sy
  prevWinVx = winVx
  prevWinVy = winVy
  prevWinT = now

  /* 惯性力 = -窗口加速度变化；设死区与限幅，避免系统微抖引起晃动 */
  const accelMag = Math.hypot(ax, ay)
  if (accelMag > 160) {
    const gain = 0.62
    const cap = 920
    const dvx = Math.max(-cap, Math.min(cap, -ax * gain))
    const dvy = Math.max(-cap, Math.min(cap, -ay * gain))
    applyImpulse(dvx, dvy, accelMag > 420)
  }
}

function startWindowMotionWatcher() {
  stopWindowMotionWatcher()
  if (!prefs.gravity.value || !prefs.motion.value || reducedMotion()) return
  syncWindowBaseline()
  winMotionTimer = setInterval(pollWindowMotion, 40)
}

function stopWindowMotionWatcher() {
  if (winMotionTimer) {
    clearInterval(winMotionTimer)
    winMotionTimer = null
  }
}

/* ---------------- 移动端：DeviceMotion 倾斜重力 + 晃动冲量 ---------------- */
function screenAngle() {
  if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') {
    return window.screen.orientation.angle
  }
  return typeof window.orientation === 'number' ? window.orientation : 0
}

function mapToScreen(rawX, rawY) {
  /* W3C(Android) 竖屏正拿时 ag.y ≈ +9.8、右倾 ag.x ≈ -9.8 → 屏幕重力方向 (-rawX, +rawY)
     iOS Safari 历史上符号相反，取反归一化 */
  const sign = isIOS ? -1 : 1
  const sx = -rawX * sign
  const sy = rawY * sign
  const ang = ((screenAngle() % 360) + 360) % 360
  if (ang === 90) return { x: -sy, y: sx }
  if (ang === 270) return { x: sy, y: -sx }
  if (ang === 180) return { x: -sx, y: -sy }
  return { x: sx, y: sy }
}

function onDeviceMotion(e) {
  if (!prefs.gravity.value || !prefs.motion.value || dragging.value || reducedMotion()) return
  if (document.visibilityState === 'hidden') return

  /* 1) 倾斜改变 2D 重力方向 */
  const ag = e.accelerationIncludingGravity
  if (ag && typeof ag.x === 'number' && typeof ag.y === 'number') {
    const mapped = mapToScreen(ag.x, ag.y)
    const planeMag = Math.hypot(mapped.x, mapped.y)
    if (planeMag > 1.2) {
      /* 把屏幕平面分量归一化到 0..1 区间，平放桌面时回落柔和 */
      const strength = Math.min(1, planeMag / 9.8)
      const tx = (mapped.x / planeMag) * strength
      const ty = (mapped.y / planeMag) * strength
      gravDirX = gravDirX * 0.8 + tx * 0.2
      gravDirY = gravDirY * 0.8 + ty * 0.2

      /* 只要倾角足以产生滑动且当前没被对应墙挡住，立刻唤醒物理引擎 */
      const b = bounds()
      if (!physRaf && !isRestingAgainstGravity(b)) {
        ensurePhysicsRunning(false)
      }
    }
  }

  /* 2) 晃动 / 摇一摇检测（使用去重力的线性加速度） */
  const acc = e.acceleration
  if (acc && typeof acc.x === 'number' && typeof acc.y === 'number') {
    const mag = Math.hypot(acc.x, acc.y, acc.z || 0)
    const now = performance.now()
    if (mag > 4.6 && now - lastShakeAt > 180) {
      lastShakeAt = now
      const dir = mapToScreen(acc.x, acc.y)
      applyImpulse(dir.x * 65, dir.y * 65, mag > 7)
    }
  }
}

function attachDeviceMotion() {
  if (motionAttached || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) return
  if (!prefs.gravity.value || !prefs.motion.value || reducedMotion()) return
  /* iOS 13+ 未经用户点击授权时静默挂监听也不会触发事件，开启开关时会走 requestPermission */
  window.addEventListener('devicemotion', onDeviceMotion, { passive: true })
  motionAttached = true
}

function detachDeviceMotion() {
  if (!motionAttached) return
  window.removeEventListener('devicemotion', onDeviceMotion)
  motionAttached = false
  gravDirX = 0
  gravDirY = 1
}

function refreshMotionSensors() {
  if (prefs.gravity.value && prefs.motion.value && !reducedMotion()) {
    startWindowMotionWatcher()
    attachDeviceMotion()
  } else {
    stopWindowMotionWatcher()
    detachDeviceMotion()
    gravDirX = 0
    gravDirY = 1
  }
}

/* ---------------- 自由巡游 ---------------- */
function scheduleRoam() {
  clearTimeout(roamTimer)
  if (!prefs.roam.value || reducedMotion()) return
  roamTimer = setTimeout(tryRoam, randBetween(petConfig.roam.intervalMin, petConfig.roam.intervalMax))
}

function tryRoam() {
  scheduleRoam()
  if (!prefs.roam.value || document.visibilityState === 'hidden') return
  if (dragging.value || airborne.value || oneShotTimer) return
  if (action.value !== 'idle') return // 听歌/睡觉/互动时不乱跑
  /* 手机大幅倾斜时暂停自主巡游，让重力自然接管 */
  if (prefs.gravity.value && (Math.abs(gravDirX) > 0.35 || gravDirY < 0.65)) return

  const b = bounds()
  const spanX = Math.min(280, (b.maxX - b.minX) * 0.65)
  const rawTx = x.value + (Math.random() * 2 - 1) * spanX

  /* 开启重力时仅在地面水平游走；关闭重力时可全屏自由漂浮 */
  const rawTy = prefs.gravity.value
    ? b.maxY
    : y.value + (Math.random() * 2 - 1) * Math.min(160, (b.maxY - b.minY) * 0.45)

  const target = clampPos(rawTx, rawTy)
  const dx = target.x - x.value
  const dy = target.y - y.value
  const dist = Math.hypot(dx, dy)
  if (dist < 48) return

  const speed = Math.max(20, Number(prefs.speed.value) || petConfig.roam.speed || 68)
  const duration = Math.max(850, Math.min(5000, (dist / speed) * 1000))
  const fromX = x.value
  const fromY = y.value
  const t0 = performance.now()

  /* 根据游动方向与镜像配置决定是否翻转 */
  const movingRight = dx > 0
  const baseFacingLeft = petConfig.roam.swimFacing === 'left'
  const shouldFlip = baseFacingLeft ? movingRight : !movingRight
  flipped.value = prefs.flipSwim.value ? !shouldFlip : shouldFlip
  action.value = 'swim'

  const step = (now) => {
    if (dragging.value || airborne.value || action.value !== 'swim') {
      swimRaf = 0
      return
    }
    const p = Math.min(1, (now - t0) / duration)
    const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
    x.value = fromX + dx * ease
    y.value = fromY + dy * ease

    if (p < 1) {
      swimRaf = requestAnimationFrame(step)
    } else {
      swimRaf = 0
      flipped.value = false
      action.value = baseAction()
      savePos()
    }
  }
  swimRaf = requestAnimationFrame(step)
}

/* ---------------- 待机偶发小动作 ---------------- */
function scheduleEmote() {
  clearTimeout(emoteTimer)
  emoteTimer = setTimeout(() => {
    scheduleEmote()
    if (document.visibilityState === 'hidden') return
    if (dragging.value || airborne.value || oneShotTimer || action.value !== 'idle') return
    const list = petConfig.idleEmotes || []
    if (!list.length) return
    const pick = list[Math.floor(Math.random() * list.length)]
    playOneShot(pick)
    if (Math.random() < 0.32) sayFrom('idle')
  }, randBetween(petConfig.idleEmoteMin || 8000, petConfig.idleEmoteMax || 15000))
}

/* ---------------- 指针拖拽 & 抛投 & 点击戳戳 ---------------- */
function onPointerDown(e) {
  if (e.button !== undefined && e.button !== 0) return
  lastInteractAt = Date.now()
  pointerDown = true
  dragMoved = false
  startClientX = e.clientX
  startClientY = e.clientY
  startX = x.value
  startY = y.value
  lastMoveX = e.clientX
  lastMoveY = e.clientY
  lastMoveT = performance.now()
  throwVx = 0
  throwVy = 0
  try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
}

function onPointerMove(e) {
  if (!pointerDown) return
  const dx = e.clientX - startClientX
  const dy = e.clientY - startClientY

  if (!dragMoved && Math.hypot(dx, dy) > 6) {
    dragMoved = true
    dragging.value = true
    clearOneShot()
    stopSwim()
    stopPhysics()
    flipped.value = false
    action.value = 'drag'
    sayFrom('drag')
  }

  if (dragMoved) {
    const now = performance.now()
    const dt = (now - lastMoveT) / 1000
    if (dt > 0.004) {
      const instVx = (e.clientX - lastMoveX) / dt
      const instVy = (e.clientY - lastMoveY) / dt
      throwVx = throwVx * 0.45 + instVx * 0.55
      throwVy = throwVy * 0.45 + instVy * 0.55
      lastMoveX = e.clientX
      lastMoveY = e.clientY
      lastMoveT = now
    }
    const c = clampPos(startX + dx, startY + dy)
    x.value = c.x
    y.value = c.y
  }
}

function onPointerUp(e) {
  if (!pointerDown) return
  pointerDown = false
  try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* ignore */ }

  if (dragMoved) {
    dragging.value = false
    dragMoved = false
    lastInteractAt = Date.now()

    const idleBeforeRelease = performance.now() - lastMoveT
    const vx = idleBeforeRelease > 120 ? 0 : throwVx
    const vy = idleBeforeRelease > 120 ? 0 : throwVy

    if (prefs.gravity.value) {
      startPhysics(vx, vy)
    } else {
      savePos()
      setBaseState()
    }
    return
  }

  handlePoke(e)
}

function onPointerCancel() {
  if (!pointerDown) return
  pointerDown = false
  if (dragMoved) {
    dragging.value = false
    dragMoved = false
    if (prefs.gravity.value) startPhysics(0, 0)
    else setBaseState()
  }
}

function handlePoke(e) {
  lastInteractAt = Date.now()

  if (action.value === 'sleeping') {
    playOneShot('waking')
    sayFrom('wake', null, { force: true })
    return
  }

  pokeHits++
  clearTimeout(pokeResetTimer)
  pokeResetTimer = setTimeout(() => { pokeHits = 0 }, 1600)

  if (pokeHits >= 3) {
    pokeHits = 0
    playOneShot('smile-hearts')
    sayFrom('hearts', null, { force: true })
    return
  }

  const rect = e.currentTarget.getBoundingClientRect()
  const isLeft = (e.clientX - rect.left) < rect.width / 2
  playOneShot(isLeft ? 'poke-left' : 'poke-right')
  sayFrom('poke')
}

function onDblClick() {
  lastInteractAt = Date.now()
  pokeHits = 0
  playOneShot('smile-hearts')
  sayFrom('hearts', null, { force: true })
}

/* ---------------- 外部联动与设置实时响应 ---------------- */
function onCelebrate(e) {
  if (dragging.value || airborne.value) return
  lastInteractAt = Date.now()
  playOneShot('thumbs-up')
  const custom = e && e.detail && e.detail.text
  if (custom) say(custom, { force: true, duration: 3000 })
  else sayFrom('celebrate')
}

function onResetPos() {
  stopSwim()
  stopPhysics()
  const d = defaultPos()
  x.value = d.x
  if (prefs.gravity.value && !reducedMotion()) {
    y.value = Math.max(bounds().minY, d.y - 120)
    startPhysics(0, 0)
  } else {
    y.value = d.y
    savePos()
    setBaseState()
  }
}

function onResize() {
  const newW = window.innerWidth
  const newH = window.innerHeight
  vw.value = newW
  const shrinkW = prevInnerW ? prevInnerW - newW : 0
  const shrinkH = prevInnerH ? prevInnerH - newH : 0
  prevInnerW = newW
  prevInnerH = newH

  updateSize()
  const b = bounds()
  const wasPushedRight = shrinkW > 4 && x.value >= b.maxX - 8
  const wasPushedBottom = shrinkH > 4 && y.value >= b.maxY - 8

  const c = clampPos(x.value, y.value)
  x.value = c.x
  y.value = c.y

  if (prefs.gravity.value && !dragging.value) {
    if (prefs.motion.value && (wasPushedRight || wasPushedBottom)) {
      const pushX = wasPushedRight ? -Math.min(580, shrinkW * 16) : 0
      const pushY = wasPushedBottom ? -Math.min(520, shrinkH * 16) : (wasPushedRight ? -90 : 0)
      applyImpulse(pushX, pushY, true)
    } else if (!airborne.value && !isRestingAgainstGravity(b)) {
      ensurePhysicsRunning(false)
    }
  }
}

watch(
  () => music.playing,
  (playing) => {
    if (dragging.value || airborne.value) return
    if (playing) {
      lastInteractAt = Date.now()
      clearOneShot()
      stopSwim()
      flipped.value = false
      action.value = 'music'
      speakTrack(currentTrack.value)
    } else if (action.value === 'music') {
      action.value = 'idle'
    }
  },
)

watch(
  () => currentTrack.value && (currentTrack.value.id || currentTrack.value.name),
  (nextKey, prevKey) => {
    if (!nextKey || nextKey === prevKey) return
    if (music.playing && !dragging.value && !airborne.value) {
      speakTrack(currentTrack.value)
    }
  },
)

watch(prefs.speech, (on) => {
  if (!on) hideBubble()
})

watch([prefs.gravity, prefs.motion], () => {
  refreshMotionSensors()
  if (prefs.gravity.value && !dragging.value) {
    if (!isRestingAgainstGravity(bounds())) ensurePhysicsRunning(false)
  } else if (!prefs.gravity.value) {
    stopPhysics()
    if (!dragging.value && !oneShotTimer) action.value = baseAction()
  }
})

watch(prefs.roam, (on) => {
  if (on) {
    scheduleRoam()
  } else {
    clearTimeout(roamTimer)
    if (action.value === 'swim') {
      stopSwim()
      setBaseState()
    }
  }
})

watch(prefs.scale, () => {
  onResize()
})

/** 空闲时按优先级逐张串行预热剩余动作 GIF，避免并发抢带宽且让所有切换零闪烁 */
function preloadAllActions() {
  preloadCancelled = false
  loadAndDecode(urlFor('idle'))

  const ordered = Array.from(
    new Set([...(petConfig.preload || []), ...Object.keys(petConfig.actions || {})]),
  ).filter((k) => k !== 'idle' && petConfig.actions[k])

  const start = async () => {
    for (const key of ordered) {
      if (preloadCancelled) return
      await loadAndDecode(urlFor(key)).ready
    }
  }

  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(start, { timeout: 3000 })
  } else {
    setTimeout(start, 1200)
  }
}

onMounted(() => {
  initPos()
  syncWindowBaseline()
  if (music.playing) action.value = 'music'

  refreshMotionSensors()

  if (prefs.gravity.value && !isRestingAgainstGravity(bounds())) {
    startPhysics(0, 0)
  }

  scheduleRoam()
  scheduleEmote()
  preloadAllActions()

  sleepCheckTimer = setInterval(() => {
    if (document.visibilityState === 'hidden') return
    if (dragging.value || airborne.value || oneShotTimer || action.value !== 'idle') return
    if (music.playing) return
    const ms = Number(prefs.sleepAfterMs.value)
    if (!ms || ms <= 0) return
    if (Date.now() - lastInteractAt >= ms) {
      action.value = 'sleeping'
      sayFrom('sleep')
    }
  }, 8000)

  /* 同会话首次进入时给一句安静的时段问候 */
  try {
    if (!sessionStorage.getItem(GREET_KEY)) {
      sessionStorage.setItem(GREET_KEY, '1')
      greetTimer = setTimeout(() => {
        if (document.visibilityState === 'visible' && !dragging.value && !music.playing) {
          sayFrom(greetingCategory(), null, { duration: 4000 })
        }
      }, 1300)
    }
  } catch { /* ignore */ }

  window.addEventListener('resize', onResize, { passive: true })
  window.addEventListener('pet:celebrate', onCelebrate)
  window.addEventListener('pet:reset-pos', onResetPos)
})

onBeforeUnmount(() => {
  preloadCancelled = true
  stopSwim()
  stopPhysics()
  stopWindowMotionWatcher()
  detachDeviceMotion()
  clearOneShot()
  hideBubble()
  clearTimeout(greetTimer)
  clearTimeout(roamTimer)
  clearTimeout(emoteTimer)
  clearTimeout(pokeResetTimer)
  clearInterval(sleepCheckTimer)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('pet:celebrate', onCelebrate)
  window.removeEventListener('pet:reset-pos', onResetPos)
})
</script>

<template>
  <div
    class="desk-pet"
    :class="{ 'is-dragging': dragging }"
    :style="petStyle"
    data-gesture-ignore
    role="button"
    tabindex="0"
    :title="petConfig.name + '（点我戳戳 · 双击冒爱心 · 可拖曳抛投）'"
    :aria-label="petConfig.name"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @dblclick.prevent="onDblClick"
    @keydown.enter.prevent="playOneShot('smile-hearts')"
    @keydown.space.prevent="playOneShot('poke-left')"
  >
    <Transition name="pet-bubble">
      <div
        v-if="bubbleVisible && bubbleText"
        class="desk-pet__bubble"
        :class="bubbleClass"
        role="status"
        aria-live="polite"
      >
        {{ bubbleText }}
      </div>
    </Transition>

    <img
      class="desk-pet__img"
      :class="{ 'is-flipped': flipped }"
      :src="displayedSrc"
      :alt="petConfig.name"
      draggable="false"
      decoding="sync"
    >
  </div>
</template>

<style scoped>
.desk-pet {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 45;
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  touch-action: none;
  will-change: transform;
  outline: none;
}

.desk-pet.is-dragging {
  cursor: grabbing;
}

.desk-pet:focus-visible {
  outline: 1.5px dashed var(--accent-line);
  outline-offset: 4px;
  border-radius: 12px;
}

.desk-pet__img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  pointer-events: none;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  transition: transform 0.14s ease;
}

.desk-pet__img.is-flipped {
  transform: scaleX(-1);
}

/* 纸质小气泡：暖米白细线卡片，绝不遮挡点击与拖拽 */
.desk-pet__bubble {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  width: max-content;
  max-width: min(210px, calc(100vw - 32px));
  padding: 6px 11px;
  border-radius: 10px;
  border: 1px solid var(--line, #dedad0);
  background: var(--card, #fcfbf8);
  color: var(--text, #1c1b18);
  font-size: 12px;
  line-height: 1.45;
  letter-spacing: 0.01em;
  text-align: center;
  white-space: normal;
  word-break: break-word;
  box-shadow: 0 4px 14px rgba(28, 27, 24, 0.08);
  pointer-events: none;
}

.desk-pet__bubble::before,
.desk-pet__bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  width: 0;
  height: 0;
  border-style: solid;
}

.desk-pet__bubble::before {
  bottom: -6px;
  border-width: 6px 6px 0 6px;
  border-color: var(--line, #dedad0) transparent transparent transparent;
}

.desk-pet__bubble::after {
  bottom: -5px;
  border-width: 5px 5px 0 5px;
  border-color: var(--card, #fcfbf8) transparent transparent transparent;
}

/* 贴近顶部时翻到精灵下方 */
.desk-pet__bubble.is-below {
  bottom: auto;
  top: calc(100% + 8px);
}
.desk-pet__bubble.is-below::before {
  bottom: auto;
  top: -6px;
  border-width: 0 6px 6px 6px;
  border-color: transparent transparent var(--line, #dedad0) transparent;
}
.desk-pet__bubble.is-below::after {
  bottom: auto;
  top: -5px;
  border-width: 0 5px 5px 5px;
  border-color: transparent transparent var(--card, #fcfbf8) transparent;
}

/* 靠左 / 靠右时自动对齐，防溢出视口 */
.desk-pet__bubble.is-left {
  left: 0;
  transform: none;
  text-align: left;
}
.desk-pet__bubble.is-left::before,
.desk-pet__bubble.is-left::after {
  left: 24px;
  transform: none;
}

.desk-pet__bubble.is-right {
  left: auto;
  right: 0;
  transform: none;
  text-align: left;
}
.desk-pet__bubble.is-right::before,
.desk-pet__bubble.is-right::after {
  left: auto;
  right: 24px;
  transform: none;
}

.pet-bubble-enter-active,
.pet-bubble-leave-active {
  transition: opacity 0.2s var(--ease-out, ease), transform 0.22s var(--ease-spring, ease);
}
.pet-bubble-enter-from,
.pet-bubble-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(4px) scale(0.96);
}
.desk-pet__bubble.is-left.pet-bubble-enter-from,
.desk-pet__bubble.is-left.pet-bubble-leave-to,
.desk-pet__bubble.is-right.pet-bubble-enter-from,
.desk-pet__bubble.is-right.pet-bubble-leave-to {
  transform: translateY(4px) scale(0.96);
}

@media (prefers-reduced-motion: reduce) {
  .pet-bubble-enter-active,
  .pet-bubble-leave-active {
    transition: opacity 0.12s linear;
  }
  .pet-bubble-enter-from,
  .pet-bubble-leave-to {
    transform: translateX(-50%);
  }
  .desk-pet__bubble.is-left.pet-bubble-enter-from,
  .desk-pet__bubble.is-left.pet-bubble-leave-to,
  .desk-pet__bubble.is-right.pet-bubble-enter-from,
  .desk-pet__bubble.is-right.pet-bubble-leave-to {
    transform: none;
  }
}
</style>
