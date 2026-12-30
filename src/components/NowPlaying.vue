<script setup>
/* ============================================================================
 *  NowPlaying.vue —— 「正在播放」主面板（极简纸面歌词舞台）
 *
 *  去掉黑胶唱片与封面大图加载，主舞台纯粹呈现滚动歌词（无歌词时显示极简居中占位），
 *  兼顾编辑排版感与移动端首屏速度。
 *
 *  控制条三段式：
 *    左  播放模式（列表循环 / 单曲循环 / 随机播放）
 *    中  上一首 · 播放暂停 · 下一首
 *    右  音量（喇叭键静音 + 可拖细条 + 滚轮微调）
 * ==========================================================================*/

import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import PlayerSlider from './PlayerSlider.vue'
import LyricScroller from './LyricScroller.vue'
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

const modeMeta = computed(() => MODE_META[music.mode] || MODE_META.list)

/** 静音时滑条显示 0，取消静音后回到原音量 */
const volPct = computed(() => Math.round((music.muted ? 0 : music.volume) * 100))
const volDisabled = computed(() => !hasTrack.value)

function onSeek(sec) {
  seek(sec)
}

function onVolume(v) {
  setVolume(v / 100)
}

/** 在音量区滚轮也能调音量 */
function onWheel(e) {
  if (volDisabled.value) return
  const d = e.deltaY > 0 ? -5 : 5
  setVolume(Math.max(0, Math.min(100, volPct.value + d)) / 100)
}
</script>

<template>
  <section class="np">
    <!-- ================= 曲目信息 ================= -->
    <Transition name="np-head-fade" mode="out-in">
      <header :key="hasTrack ? currentTrack.id : 'empty'" class="np__head">
        <div class="np__eyebrow">
          <span>{{ hasTrack ? (music.playing ? 'PLAYING' : 'PAUSED') : 'STANDBY' }}</span>
          <span v-if="music.resolving" class="np__badge">获取播放地址…</span>
          <span v-else-if="hasTrack && currentTrack.online" class="np__badge">网易云</span>
          <span v-if="hasTrack && !music.lyrics.length && !music.resolving" class="np__badge">纯音乐</span>
        </div>

        <h2 class="np__name" :title="hasTrack ? currentTrack.name : ''">
          {{ hasTrack ? currentTrack.name : '未在播放' }}
        </h2>

        <p class="np__meta">
          <template v-if="hasTrack">
            <span class="np__artist">{{ currentTrack.artist || '未知歌手' }}</span>
            <span v-if="currentTrack.album" class="np__album">
              <span class="np__dot">·</span>{{ currentTrack.album }}
            </span>
          </template>
          <span v-else class="np__artist">从播放列表或搜索选一首歌开始</span>
        </p>
      </header>
    </Transition>

    <!-- ================= 歌词主舞台 ================= -->
    <div class="np__lyric">
      <LyricScroller @seek="onSeek" />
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
  gap: 8px;
}

/* ---------------- 曲目头部 ---------------- */
.np__head {
  text-align: center;
  padding: 6px 8px 4px;
}

.np-head-fade-enter-active,
.np-head-fade-leave-active {
  transition: opacity 0.22s var(--ease-out), transform 0.24s var(--ease-out);
}
.np-head-fade-enter-from {
  opacity: 0;
  transform: translateY(5px);
}
.np-head-fade-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}

.np__eyebrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: var(--muted);
  margin-bottom: 10px;
}

.np__badge {
  letter-spacing: 0.04em;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--bg);
  color: var(--text-2);
}

.np__name {
  margin: 0;
  font-family: var(--font-serif);
  font-size: clamp(22px, 2.8vw, 28px);
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: 0.02em;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.np__meta {
  margin: 6px 0 0;
  font-size: 13px;
  color: var(--muted);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  line-height: 1.5;
}

.np__artist {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.np__album {
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.np__dot {
  margin-right: 6px;
  opacity: 0.5;
}

/* ---------------- 歌词主舞台 ---------------- */
.np__lyric {
  height: 268px;
  margin-top: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--line-soft);
  border-bottom: 1px solid var(--line-soft);
  box-sizing: border-box;
}

/* ---------------- 进度条 ---------------- */
.np__progress {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}

.np__time {
  flex: 0 0 auto;
  min-width: 40px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.02em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  text-align: center;
}

/* ---------------- 三段式控制条 ---------------- */
.np__bar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
}

.np__bar-cell {
  display: flex;
  align-items: center;
}

.np__bar-cell--main {
  justify-content: center;
  gap: 14px;
}

.np__bar-cell--right {
  justify-content: flex-end;
}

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
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.np__mode:hover {
  color: var(--accent);
  border-color: var(--accent);
}

.np__mode:active {
  color: var(--accent);
  background: var(--accent-soft);
  border-color: var(--accent);
}

.np__mode-label {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.np__icon {
  width: 36px;
  height: 36px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--text-2);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, transform 0.15s var(--ease, ease);
}

.np__icon:hover {
  color: var(--accent);
  border-color: var(--accent);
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
}

.np__icon--vol {
  width: 28px;
  height: 28px;
}

.np__play {
  width: 48px;
  height: 48px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: 999px;
  border: 1px solid var(--accent);
  background: var(--bg);
  color: var(--accent);
  cursor: pointer;
  transition: color 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, transform 0.15s var(--ease, ease);
}

.np__play:hover {
  background: var(--accent);
  color: var(--bg);
  transform: scale(1.03);
}

.np__play:active {
  background: var(--accent-2);
  border-color: var(--accent-2);
  color: var(--bg);
  transform: scale(0.96);
}

.np__play:disabled {
  opacity: 0.4;
  cursor: not-allowed;
  transform: none;
}

/* 音量常驻细条 */
.np__vol {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 132px;
  padding: 4px 10px 4px 6px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--bg);
}

.np__vol.is-off {
  opacity: 0.45;
}

.np__error {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--danger);
  text-align: center;
}

/* ---------------- 移动端：收紧主舞台，让下方播放列表直接露出一截 ---------------- */
@media (max-width: 900px) {
  .np {
    gap: 6px;
  }
  .np__head {
    padding: 2px 4px 0;
  }
  .np__eyebrow {
    margin-bottom: 6px;
  }
  .np__lyric {
    height: 152px;
    margin-top: 4px;
    padding: 4px 0;
  }
  .np__icon { width: 38px; height: 38px; }
  .np__icon--nav { width: 44px; height: 44px; }
  .np__icon--vol { width: 34px; height: 34px; }
  .np__play { width: 52px; height: 52px; }
  .np__mode { min-height: 38px; }
}

@media (max-width: 640px) {
  .np__lyric {
    height: 136px;
  }
  .np__mode-label {
    display: none;
  }
  .np__vol {
    width: auto;
    padding: 0;
    border: none;
    background: transparent;
  }
  .np__vol :deep(.ps) {
    display: none;
  }
}

@media (max-width: 400px) {
  .np__bar { gap: 6px; }
  .np__bar-cell--main { gap: 8px; }
  .np__icon--nav { width: 42px; height: 42px; }
  .np__play { width: 50px; height: 50px; }
  .np__icon--vol { width: 32px; height: 32px; }
  .np__mode { padding: 6px 9px; min-height: 32px; }
}
</style>
