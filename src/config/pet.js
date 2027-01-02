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

  /* 纸质小气泡台词（设置页可一键关闭） */
  speech: {
    enabled: true,
    duration: 3200,
    cooldown: 1600,
    lines: {
      greetingLateNight: [
        '这么晚还在逛呀，早点休息喔 (つд⊂)',
        '夜深啦，记得护眼别熬太晚~',
      ],
      greetingMorning: [
        '早安！今天也要开心呀 ( •̀ ω •́ )y',
        '新的一天，来小屋坐坐吗~',
      ],
      greetingAfternoon: [
        '下午好呀，慢慢逛~ (╹ڡ╹ )',
        '午后有点暖洋洋的，适合听首歌 ♪',
      ],
      greetingEvening: [
        '晚上好呀，辛苦一天啦~',
        '天黑啦，可以在设置里切护眼模式喔',
      ],
      poke: [
        '干嘛戳我 (・ω・)',
        '痒痒的~',
        '咕噜咕噜…',
        '在的在的！',
        '戳我也没有薯条喔 🍟',
      ],
      hearts: [
        '嘿嘿，贴贴~ (´▽`ʃ♡ƪ)',
        '好耶，给你比心！',
        '喜欢你来串门~',
      ],
      drag: [
        '诶诶别拎我！',
        '要去哪儿呀~',
        '悬空了悬空了！',
      ],
      throwHit: [
        '呜哇撞墙啦 (×_×)',
        '轻点甩嘛…头晕晕',
        '起飞咯——砰！',
        '别摇啦要吐泡泡了 o(>< )o',
      ],
      music: [
        '♪ 正在听《{song}》',
        '戴好耳机啦 · {song}',
        '这首《{song}》真好听~',
      ],
      musicGeneric: [
        '戴好耳机，跟着晃呀晃 ♪',
        '音乐响起来啦~',
      ],
      sleep: [
        'zzZ… 先眯一会儿',
        '困困，摸会鱼…',
      ],
      wake: [
        '唔… 醒了醒了！',
        '是谁吵醒本鲸 (･ω･` )',
        '伸个懒腰，继续陪你~',
      ],
      celebrate: [
        '干得漂亮！( •̀ ω •́ )y',
        '给你点个赞~',
        '好耶 ✨',
      ],
      idle: [
        '咕噜，想吃薯条了 🍟',
        '去图墙翻翻照片吗？',
        '留言板可以留句话喔~',
        '今天天气怎么样呀',
      ],
    },
  },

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
    speech:       useSetting('pet.speech', petConfig.speech.enabled),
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
  prefs.speech.value = petConfig.speech.enabled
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
