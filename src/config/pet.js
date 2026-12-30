/* ============================================================================
 *  pet.js —— 桌面交互精灵配置文件（配置文件 + GIF 库 + 响应式设置桥接）
 *
 *  更换整套精灵皮肤：
 *    1) 把新的 GIF 放进 public/assets/pet/（或新建目录并修改 basePath）
 *    2) 同步更新下方 actions 映射表即可，组件与设置页无需大改
 * ==========================================================================*/

import { useSetting } from '../lib/prefs'

const petConfig = {
  name: '小鲸鱼',
  basePath: '/assets/pet/',
  defaultEnabled: true,

  /* 显示尺寸（px）与贴边留白（bottom 调小可让精灵更贴近底部边框） */
  size: {
    desktop: 84,
    mobile: 66,
  },
  margin: 12,
  bottomMargin: {
    desktop: 2,
    mobile: 6,
  },

  /* 重力与物理碰撞参数 */
  physics: {
    gravity: true,    // 默认开启重力模拟
    motion: true,     // 窗口惯性（PC）/ 手机倾斜重力与晃动（移动端）
    accel: 1400,      // 重力加速度（px/s²）
    bounce: 0.48,     // 触底/撞墙弹性系数（0 = 不弹，0.85 = 高弹）
    maxThrow: 1400,   // 松手抛投最大初速度（px/s）
  },

  /* 自由游动参数 */
  roam: {
    enabled: true,
    intervalMin: 10000, // 两次巡游最小间隔（ms）
    intervalMax: 20000, // 两次巡游最大间隔（ms）
    speed: 68,          // 游动速度（px/s）
    /* swim.gif 默认朝向：'left' 或 'right'，往反方向游时自动水平镜像 */
    swimFacing: 'left',
  },

  /* 静置入睡与待机偶发小动作（0 = 永不入睡） */
  sleepAfterMs: 60000,
  idleEmoteMin: 8000,
  idleEmoteMax: 15000,
  idleEmotes: ['idle-look', 'idle-spout'],

  /* 浏览器空闲时按优先级逐个预热全部动作（首屏只加载 idle，不阻塞首屏速度） */
  preload: [
    'drag',
    'swim',
    'poke-left',
    'poke-right',
    'music',
    'idle-look',
    'idle-spout',
    'smile-hearts',
    'thumbs-up',
    'sleeping',
    'waking',
  ],

  /* 12 个精选动作表：loop=true 常驻循环，否则播 duration ms 后回到基础态 */
  actions: {
    idle:           { file: 'idle.gif',         loop: true },
    'idle-look':    { file: 'idle-look.gif',    duration: 2400 },
    'idle-spout':   { file: 'idle-spout.gif',   duration: 2200 },
    swim:           { file: 'swim.gif',         loop: true },
    drag:           { file: 'drag.gif',         loop: true },
    'poke-left':    { file: 'poke-left.gif',    duration: 1500 },
    'poke-right':   { file: 'poke-right.gif',   duration: 1500 },
    music:          { file: 'music.gif',        loop: true },
    sleeping:       { file: 'sleeping.gif',     loop: true },
    waking:         { file: 'waking.gif',       duration: 1600 },
    'smile-hearts': { file: 'smile-hearts.gif', duration: 2400 },
    'thumbs-up':    { file: 'thumbs-up.gif',    duration: 2200 },
  },
}

/**
 * 供 DeskPet.vue 与 SettingsView.vue 共享的响应式精灵偏好
 * 在设置页拖动滑块/切换开关时，页面上的小鲸鱼会实时响应。
 */
export function usePetPrefs() {
  return {
    enabled:      useSetting('ui.pet', petConfig.defaultEnabled),
    gravity:      useSetting('pet.gravity', petConfig.physics.gravity),
    motion:       useSetting('pet.motion', petConfig.physics.motion),
    gravityAccel: useSetting('pet.gravityAccel', petConfig.physics.accel),
    bounce:       useSetting('pet.bounce', petConfig.physics.bounce),
    roam:         useSetting('pet.roam', petConfig.roam.enabled),
    speed:        useSetting('pet.speed', petConfig.roam.speed),
    scale:        useSetting('pet.scale', '1'),
    sleepAfterMs: useSetting('pet.sleepAfterMs', String(petConfig.sleepAfterMs)),
    flipSwim:     useSetting('pet.flipSwim', false),
  }
}

export function resetPetPrefs(prefs = usePetPrefs()) {
  prefs.enabled.value = petConfig.defaultEnabled
  prefs.gravity.value = petConfig.physics.gravity
  prefs.motion.value = petConfig.physics.motion
  prefs.gravityAccel.value = petConfig.physics.accel
  prefs.bounce.value = petConfig.physics.bounce
  prefs.roam.value = petConfig.roam.enabled
  prefs.speed.value = petConfig.roam.speed
  prefs.scale.value = '1'
  prefs.sleepAfterMs.value = String(petConfig.sleepAfterMs)
  prefs.flipSwim.value = false
}

/** iOS Safari 13+ 需要用户点击事件内显式请求 DeviceMotion 权限；PC/Android 直接放行 */
export async function requestMotionPermission() {
  if (
    typeof window !== 'undefined' &&
    typeof window.DeviceMotionEvent !== 'undefined' &&
    typeof window.DeviceMotionEvent.requestPermission === 'function'
  ) {
    try {
      const state = await window.DeviceMotionEvent.requestPermission()
      return state === 'granted'
    } catch {
      return false
    }
  }
  return true
}

export default petConfig
