<script setup>
/* ============================================================================
 *  NowPlaying.vue —— 「正在播放」面板
 *
 *  版面参考了常见音乐客户端的信息层级，但只保留本站真有的能力：
 *  没有 MV / 评论 / 收藏 / 相似推荐，就一个都不放。
 *
 *  上半区（舞台）在「黑胶」和「歌词」之间二选一，不并存：
 *    · 黑胶 —— 唱片居中旋转 + 唱臂落针，纯视觉
 *    · 歌词 —— 占满整行的滚动歌词
 *  切换入口就是歌名下面那排标签里的分段按钮；不点它就按「有没有歌词」自动选
 *  （有歌词看歌词、纯音乐看唱片），点过之后记住你的选择。
 *
 *  控制条三段式：
 *    左  播放模式（列表循环 / 单曲循环 / 随机播放）
 *    中  上一首 · 播放暂停 · 下一首
 *    右  音量（喇叭键静音 + 可拖细条 + 滚轮微调）
 *
 *  音量为什么是「常驻细条」而不是悬浮气泡：
 *  外层 .card 带 overflow:hidden，任何伸出卡片边界的浮层都会被裁掉。
 *  把滑条直接摆进控制条、宽度留够，就不存在被挡的问题。
 * ==========================================================================*/

import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import PlayerSlider from './PlayerSlider.vue'
import LyricScroller from './LyricScroller.vue'
import { useSetting } from '../lib/prefs'
import {
  currentTrack,
  fmtTime,
  hasTrack,
  music,
  next,
  prev,
  seek,
  setMode,
  setVolume,
  toggle,
  toggleMute,
  MODE_META,
} from '../lib/music'

const cover = computed(() => {
  const t = currentTrack.value
  if (t && t.cover) return t.cover
  const p = music.playlist
  return (p && p.cover) || ''
})

const modeMeta = computed(() => MODE_META[music.mode] || MODE_META.list)

/* ---------------- 黑胶 / 歌词：二选一 ---------------- */
/** 'auto' 表示没手动选过，按当前曲目有没有歌词自动决定 */
const stagePref = useSetting('music.stage', 'auto')

const stage = computed(() => {
  const p = stagePref.value
  if (p === 'disc' || p === 'lyric') return p
  return music.lyrics.length ? 'lyric' : 'disc'
})
const isLyric = computed(() => stage.value === 'lyric')

function setStage(v) {
  stagePref.value = v
}

/** 静音时滑条显示 0，取消静音后回到原音量 */
const volPct = computed(() => Math.round((music.muted ? 0 : music.volume) * 100))
const volDisabled = computed(() => !hasTrack.value)

function onSeek(sec) {
  seek(sec)
}

function onVolume(v) {
  setVolume(v / 100)
}

/** 在音量区滚轮也能调音量（很常见的操作习惯） */
function onWheel(e) {
  if (volDisabled.value) return
  const d = e.deltaY > 0 ? -5 : 5
  setVolume(Math.max(0, Math.min(100, volPct.value + d)) / 100)
}
</script>

<template>
  <section class="np">
    <!-- ================= 上半：曲目信息 + 舞台（黑胶 / 歌词 二选一） ================= -->
    <div class="np__hero">
      <header class="np__head">
        <h2 class="np__name" :title="hasTrack ? currentTrack.name : ''">
          {{ hasTrack ? currentTrack.name : '未在播放' }}
        </h2>

        <p v-if="hasTrack" class="np__meta">
          <span class="np__artist">{{ currentTrack.artist || '未知歌手' }}</span>
          <span v-if="currentTrack.album" class="np__album">
            <span class="np__dot">·</span>{{ currentTrack.album }}
          </span>
        </p>

        <div class="np__tags">
          <span v-if="music.resolving" class="tag">获取播放地址…</span>
          <span v-if="hasTrack && currentTrack.online" class="tag">网易云</span>
          <span v-if="hasTrack && !music.lyrics.length && !music.resolving" class="tag">纯音乐</span>

          <!-- 原来的「歌词」标签换成真正的切换按钮 -->
          <div class="np__seg" role="group" aria-label="显示黑胶唱片或歌词">
            <button
              class="np__seg-btn"
              :class="{ 'is-on': !isLyric }"
              type="button"
              :aria-pressed="!isLyric"
              title="只看黑胶唱片"
              @click="setStage('disc')"
            >
              <AppIcon name="music" :size="12" />
              <span>唱片</span>
            </button>
            <button
              class="np__seg-btn"
              :class="{ 'is-on': isLyric }"
              type="button"
              :aria-pressed="isLyric"
              title="只看歌词"
              @click="setStage('lyric')"
            >
              <AppIcon name="lyric" :size="12" />
              <span>歌词</span>
            </button>
          </div>
        </div>
      </header>

      <div class="np__stage">
        <Transition name="np-swap" mode="out-in">
          <!-- 黑胶 -->
          <div v-if="!isLyric" key="disc" class="np__art">
            <div class="np__disc" :class="{ 'is-spinning': music.playing }">
              <div class="np__disc-art">
                <img v-if="cover" :src="cover" alt="">
                <AppIcon v-else name="music" :size="32" />
              </div>
              <span class="np__disc-hole" />
            </div>
            <span class="np__arm" :class="{ 'is-on': music.playing }" aria-hidden="true" />
          </div>

          <!-- 歌词 -->
          <div v-else key="lyric" class="np__lyric">
            <LyricScroller @seek="onSeek" />
          </div>
        </Transition>
      </div>
    </div>

    <!-- ================= 进度 ================= -->
    <div class="np__progress">
      <span class="np__time">{{ fmtTime(music.currentTime) }}</span>
      <PlayerSlider
        :model-value="music.currentTime"
        :max="music.duration"
        :buffered="music.buffered"
        :disabled="!hasTrack || !music.duration"
        :format="fmtTime"
        :step="5"
        label="播放进度"
        @seek="onSeek"
      />
      <span class="np__time">{{ fmtTime(music.duration) }}</span>
    </div>

    <!-- ================= 控制条 ================= -->
    <div class="np__bar">
      <!-- 左：播放模式 -->
      <div class="np__bar-cell">
        <button
          class="np__mode"
          type="button"
          :title="modeMeta.label"
          :aria-label="'播放模式：' + modeMeta.label"
          @click="setMode('cycle')"
        >
          <AppIcon :name="modeMeta.icon" :size="15" />
          <span class="np__mode-label">{{ modeMeta.label }}</span>
        </button>
      </div>

      <!-- 中：上一首 / 播放 / 下一首 -->
      <div class="np__bar-cell np__bar-cell--main">
        <button class="np__icon np__icon--nav" type="button" title="上一首" aria-label="上一首" @click="prev">
          <AppIcon name="prev" :size="18" />
        </button>
        <button
          class="np__play"
          type="button"
          :title="music.playing ? '暂停' : '播放'"
          :aria-label="music.playing ? '暂停' : '播放'"
          :disabled="!hasTrack"
          @click="toggle"
        >
          <AppIcon :name="music.playing ? 'pause' : 'play'" :size="21" />
        </button>
        <button class="np__icon np__icon--nav" type="button" title="下一首" aria-label="下一首" @click="next">
          <AppIcon name="next" :size="18" />
        </button>
      </div>

      <!-- 右：音量 -->
      <div class="np__bar-cell np__bar-cell--right">
        <div class="np__vol" :class="{ 'is-off': volDisabled }" @wheel.prevent="onWheel">
          <button
            class="np__icon np__icon--vol"
            type="button"
            :title="music.muted ? '取消静音' : '静音'"
            :aria-label="music.muted ? '取消静音' : '静音'"
            @click="toggleMute"
          >
            <AppIcon
              :name="music.muted || music.volume === 0 ? 'volume-mute' : 'volume'"
              :size="17"
            />
          </button>
          <PlayerSlider
            compact
            :model-value="volPct"
            :max="100"
            :format="(v) => Math.round(v) + '%'"
            :disabled="volDisabled"
            :step="5"
            label="音量"
            @seek="onVolume"
          />
        </div>
      </div>
    </div>

    <p v-if="music.error" class="np__error">{{ music.error }}</p>
  </section>
</template>

<style scoped>
.np {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

/* ---------------- 上半区 ---------------- */
.np__hero {
  display: flex;
  flex-direction: column;
  min-height: 292px;
}

.np__head {
  flex: 0 0 auto;
  padding-top: 4px;
}

.np__name {
  margin: 0 0 7px;
  font-family: var(--font-serif);
  font-size: 24px;
  font-weight: 650;
  line-height: 1.3;
  letter-spacing: 0.02em;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.np__meta {
  margin: 0;
  font-size: 12.5px;
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  line-height: 1.6;
}
.np__artist {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 60%;
}
.np__album {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.np__dot {
  margin-right: 6px;
  opacity: 0.5;
}

.np__tags {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 10px;
  min-height: 20px;
}

/* 唱片 / 歌词 切换 */
.np__seg {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg);
}
.np__seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 11px;
  border-radius: 999px;
  border: none;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 11px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.16s ease, background 0.16s ease;
}
.np__seg-btn:hover {
  color: var(--accent);
}
.np__seg-btn.is-on {
  color: var(--bg);
  background: var(--accent);
  font-weight: 600;
}
.np__seg-btn.is-on:hover {
  color: var(--bg);
  background: var(--accent-2);
}
.np__seg-btn:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

/* ---------------- 舞台：黑胶 / 歌词 二选一 ---------------- */
.np__stage {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 208px;
  margin-top: 6px;
}

/* 切换时淡入淡出，避免整块硬跳 */
.np-swap-enter-active,
.np-swap-leave-active {
  transition: opacity 0.16s ease, transform 0.16s ease;
}
.np-swap-enter-from {
  opacity: 0;
  transform: scale(0.98);
}
.np-swap-leave-to {
  opacity: 0;
}

/* ---------------- 黑胶 ---------------- */
.np__art {
  position: relative;
  width: 208px;
  height: 208px;
}

.np__disc {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background:
    repeating-radial-gradient(circle at 50% 50%, rgba(255, 255, 255, 0.05) 0 1px, transparent 1px 5px),
    radial-gradient(circle at 50% 50%, #2b2924 0 62%, #14130f 62% 72%, #22201b 72% 100%);
  box-shadow:
    0 16px 34px rgba(28, 27, 24, 0.24),
    inset 0 0 0 1px rgba(255, 255, 255, 0.08);
  animation: np-spin 22s linear infinite;
  animation-play-state: paused;
}
.np__disc.is-spinning {
  animation-play-state: running;
}

.np__disc-art {
  width: 60%;
  height: 60%;
  border-radius: 50%;
  overflow: hidden;
  display: grid;
  place-items: center;
  background: var(--card-2);
  color: var(--accent);
  box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.12);
}
.np__disc-art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.np__disc-hole {
  position: absolute;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #14130f;
  box-shadow: 0 0 0 2px rgba(255, 255, 255, 0.16);
}

/* 唱臂：装饰件，播放时落针 */
.np__arm {
  position: absolute;
  top: 2px;
  left: 4px;
  width: 108px;
  height: 4px;
  border-radius: 999px;
  background: linear-gradient(90deg, #ebe5d7, #9b9588);
  transform-origin: 3px 50%;
  transform: rotate(26deg);
  transition: transform 0.6s cubic-bezier(0.34, 1.2, 0.64, 1);
  pointer-events: none;
  box-shadow: 0 2px 6px rgba(28, 27, 24, 0.28);
}
.np__arm::before,
.np__arm::after {
  content: '';
  position: absolute;
  border-radius: 50%;
  background: #e6dfd0;
}
.np__arm::before {
  left: -5px;
  top: -4px;
  width: 12px;
  height: 12px;
  box-shadow: 0 0 0 2px rgba(28, 27, 24, 0.2);
}
.np__arm::after {
  right: -3px;
  top: -2px;
  width: 8px;
  height: 8px;
}
.np__arm.is-on {
  transform: rotate(50deg);
}

@keyframes np-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .np__disc { animation: none; }
  .np__arm { transition: none; }
  .np-swap-enter-active,
  .np-swap-leave-active { transition: none; }
}

/* ---------------- 歌词舞台：占满整行 ---------------- */
.np__lyric {
  width: 100%;
  align-self: stretch;
  height: 208px;
  padding-top: 10px;
  border-top: 1px solid var(--line-soft);
  box-sizing: border-box;
}

/* ---------------- 进度 ---------------- */
.np__progress {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 2px 0;
}
.np__time {
  flex: 0 0 auto;
  min-width: 42px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

/* ---------------- 控制条 ---------------- */
.np__bar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 12px;
  padding: 2px 0;
  margin-top: 2px;
}
.np__bar-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.np__bar-cell--main {
  justify-content: center;
  gap: 18px;
}
.np__bar-cell--right {
  justify-content: flex-end;
  gap: 10px;
}

/* 模式键 */
.np__mode {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--text-2);
  font: inherit;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease, border-color 0.15s ease;
}
.np__mode:hover {
  color: var(--accent);
  background: var(--bg);
  border-color: var(--accent);
}
.np__mode:active {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
}
.np__mode-label {
  font-family: var(--mono);
  font-size: 11.5px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.np__icon {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--text-2);
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease, transform 0.15s var(--ease, ease);
}
.np__icon:hover {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--bg);
}
.np__icon:active {
  transform: scale(0.96);
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-soft);
}
.np__icon--nav {
  width: 38px;
  height: 38px;
  color: var(--text-2);
}
.np__icon--vol {
  width: 28px;
  height: 28px;
}

/* 主播放键 */
.np__play {
  width: 50px;
  height: 50px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--accent);
  background: var(--bg);
  color: var(--accent);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease,
    transform 0.15s var(--ease, ease);
}
.np__play:hover {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  transform: scale(1.03);
}
.np__play:active {
  transform: scale(0.98);
  background: var(--accent-2);
  border-color: var(--accent-2);
  color: var(--bg);
}
.np__play[disabled] {
  opacity: 0.4;
  cursor: not-allowed;
  border-color: var(--line);
  color: var(--muted);
  background: var(--bg);
}
.np__play[disabled]:hover {
  transform: none;
  background: var(--bg);
  border-color: var(--line);
  color: var(--muted);
}

/* 音量：常驻细条，摆在控制条里，天然不会被卡片裁掉 */
.np__vol {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  width: 118px;
}
.np__vol :deep(.ps) {
  flex: 1 1 auto;
}
.np__vol.is-off {
  opacity: 0.45;
}

.np__error {
  margin: 6px 0 0;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-soft);
  border: 1px solid rgba(162, 74, 61, 0.28);
  color: var(--danger);
  font-size: 12px;
  line-height: 1.6;
}

/* ---------------- 窄屏 ---------------- */
@media (max-width: 900px) {
  /* 触控热区：手机端把控制键放大，桌面端尺寸不变 */
  .np__icon { width: 38px; height: 38px; }
  .np__icon--nav { width: 44px; height: 44px; }
  .np__icon--vol { width: 34px; height: 34px; }
  .np__play { width: 52px; height: 52px; }
  .np__mode { min-height: 38px; }
  .np__seg-btn { min-height: 30px; padding: 6px 12px; font-size: 12px; }

  .np__hero {
    min-height: 0;
  }
  .np__head {
    text-align: center;
  }
  .np__meta {
    justify-content: center;
  }
  .np__tags {
    justify-content: center;
  }
  .np__seg {
    margin-left: 0;
  }
  .np__art {
    width: 160px;
    height: 160px;
  }
  .np__lyric {
    height: 200px;
  }
  .np__mode-label {
    display: none;
  }
}

@media (max-width: 640px) {
  /* 窄屏没横向空间放滑条，只留喇叭键（点它静音） */
  .np__vol {
    width: auto;
  }
  .np__vol :deep(.ps) {
    display: none;
  }
  .np__bar-cell--main {
    gap: 12px;
  }
}

/* 小屏（≤400px）：控制条再收一点间距，放大后的按键仍不挤爆一行 */
@media (max-width: 400px) {
  .np__bar { gap: 6px; }
  .np__bar-cell--main { gap: 8px; }
  .np__icon--nav { width: 42px; height: 42px; }
  .np__play { width: 50px; height: 50px; }
  .np__icon--vol { width: 32px; height: 32px; }
  .np__mode { min-width: 32px; padding: 6px 8px; justify-content: center; }
}
</style>
