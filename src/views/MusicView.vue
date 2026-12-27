<script setup>
/* ============================================================================
 *  MusicView.vue —— 音乐页
 *
 *  版面（网易云式的「主面板 + 侧栏」）：
 *    ┌───────────────────────────────┬──────────────┐
 *    │ 正在播放细则                    │ 播放列表      │
 *    │  歌单条（名称/简介/播放全部）    │  搜索        │
 *    │  封面 + 曲目信息 │ 滚动歌词      │  歌曲行 ×N   │
 *    │  进度条                        │              │
 *    │  模式 / 上一首 播放 下一首 / 音量  │              │
 *    └───────────────────────────────┴──────────────┘
 *
 *  播放细则全在 NowPlaying.vue，列表与搜索留在本页；两边共用 lib/music.js
 *  的同一份状态，所以和侧栏播放器永远同步。
 * ==========================================================================*/

import { computed, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import NowPlaying from '../components/NowPlaying.vue'
import {
  insertAndPlay,
  loadPlaylist,
  music,
  playAt,
  fmtTime,
  setMode,
} from '../lib/music'
import { ensureRelay, searchOnline, toTrack } from '../lib/online'

const keyword = ref('')
const results = ref([])
/** 在线搜索状态：'idle' | 'loading' | 'off' */
const onlineState = ref('idle')
/** 中转到底在不在跑（决定搜索走在线还是本地过滤） */
const relayOn = ref(false)

const tracks = computed(() => (music.playlist && music.playlist.tracks) || [])
const isEmpty = computed(() => !music.queue.length)
/** 有搜索词就一直显示搜索结果，清空就回到完整列表 */
const showing = computed(() => (keyword.value.trim() ? results.value : music.queue))
const isSearching = computed(() => !!keyword.value.trim())

onMounted(async () => {
  if (!music.ready) loadPlaylist()
  relayOn.value = await ensureRelay()
  onlineState.value = relayOn.value ? 'idle' : 'off'
})

function playAll() {
  if (!music.queue.length) return
  playAt(0)
}

/** 随便听听：切到随机模式并随机起一首 */
function shufflePlay() {
  if (!music.queue.length) return
  setMode('shuffle')
  playAt(Math.floor(Math.random() * music.queue.length))
}

/* ---------------- 搜索 ---------------- */

let searchToken = 0
let searchTimer = 0

/** 本地过滤：中转不可用时的兜底（数据量小，不做防抖也够快） */
function localSearch(q) {
  const low = q.toLowerCase()
  return tracks.value.filter((t) => {
    const hay = (t.name + ' ' + t.artist + ' ' + t.album).toLowerCase()
    return hay.indexOf(low) !== -1
  })
}

function doSearch() {
  const q = keyword.value.trim()
  clearTimeout(searchTimer)
  if (!q) {
    results.value = []
    return
  }

  if (!relayOn.value) {
    results.value = localSearch(q)
    return
  }

  /* 在线搜索要打网络，防抖 350ms，别每敲一个字就发一次 */
  onlineState.value = 'loading'
  searchTimer = setTimeout(() => runOnlineSearch(q), 350)
}

async function runOnlineSearch(q) {
  const token = ++searchToken
  const res = await searchOnline(q, 30, 0)
  if (token !== searchToken) return

  if (!res) {
    /* 中转中途挂了：降级成本地过滤，别让用户对着空列表 */
    relayOn.value = false
    onlineState.value = 'off'
    results.value = localSearch(q)
    return
  }

  onlineState.value = 'idle'
  results.value = res.items.map(toTrack)
}

function clearSearch() {
  keyword.value = ''
  results.value = []
  searchToken++
}

/** 搜索结果里点一首：插入队列并立刻播 */
function pick(track) {
  const i = insertAndPlay(track, true)
  clearSearch()
  return i
}

/** 列表里的一行：搜索结果走插入逻辑，播放队列里走 playAt */
function onRow(i) {
  if (isSearching.value) pick(showing.value[i])
  else playAt(i)
}

/** 判断这一行是不是当前在播（搜索结果也要能高亮） */
function isCurrent(t, i) {
  if (isSearching.value) return music.index >= 0 && music.queue[music.index] && music.queue[music.index].id === t.id
  return i === music.index
}
</script>

<template>
  <div class="music-page">
    <!-- ================= 页头 ================= -->
    <header class="page-head">
      <div class="page-head__main">
        <div class="page-head__crumb">
          <span class="page-head__badge"><AppIcon name="music" :size="13" /></span>
          <span>/music</span>
        </div>
        <h2 class="page-head__title">音乐</h2>
      </div>
      <span class="page-head__en">Music</span>
    </header>

    <div class="mp-stage">
      <!-- ================= 主面板：播放细则 ================= -->
      <section class="card mp-now">
        <div class="card__head">
          <span class="card__title">
            <AppIcon name="music" :size="14" />
            正在播放
          </span>
        </div>

        <div class="card__body mp-now__body">
          <!-- 歌单条：原来独立成卡的歌单信息，压成一条横带嵌进主板 -->
          <div class="mp-strip">
            <div class="mp-strip__cover">
              <img v-if="music.playlist && music.playlist.cover" :src="music.playlist.cover" alt="">
              <AppIcon v-else name="music" :size="15" />
            </div>
            <div class="mp-strip__info">
              <div class="mp-strip__name">
                {{ music.playlist ? music.playlist.name : '正在载入歌单…' }}
              </div>
              <div class="mp-strip__sub">
                {{ (music.playlist && music.playlist.desc) || '共 ' + tracks.length + ' 首曲目' }}
              </div>
            </div>
            <div class="mp-strip__actions">
              <button class="btn btn--sm btn--primary" type="button" :disabled="isEmpty" @click="playAll">
                播放全部
              </button>
              <button class="btn btn--sm" type="button" :disabled="isEmpty" @click="shufflePlay">
                随便听听
              </button>
            </div>
          </div>

          <NowPlaying />
        </div>
      </section>

      <!-- ================= 侧栏：播放列表 ================= -->
      <aside class="card mp-side">
        <div class="card__head">
          <span class="card__title">{{ isSearching ? '搜索结果' : '播放列表' }}</span>
          <span class="card__hint">
            <template v-if="onlineState === 'loading'">搜索中…</template>
            <template v-else>{{ showing.length }} 首{{ isSearching && relayOn ? ' · 网易云' : '' }}</template>
          </span>
        </div>

        <div class="mp-side__search">
          <div class="mp-search">
            <AppIcon name="search" :size="13" class="mp-search__icon" />
            <input
              v-model="keyword"
              class="input mp-search__input"
              type="search"
              placeholder="搜歌名、歌手、专辑"
              @input="doSearch"
            >
            <button
              v-if="keyword"
              class="mp-search__clear"
              type="button"
              title="清除"
              @click="clearSearch"
            >×</button>
          </div>
        </div>

        <div class="card__body card__body--flush mp-side__list">
          <div v-if="isEmpty && !isSearching" class="mp-empty mp-empty--tall">
            <div class="mp-empty__title">播放列表为空</div>
          </div>
          <div v-else-if="onlineState === 'loading' && !showing.length" class="mp-empty">
            搜索中…
          </div>
          <div v-else-if="isSearching && !showing.length" class="mp-empty">
            没有匹配的歌曲
          </div>

          <template v-else>
            <button
              v-for="(t, i) in showing"
              :key="t.id + '-' + i"
              class="mp-row"
              :class="{ 'is-current': isCurrent(t, i) }"
              type="button"
              @click="onRow(i)"
            >
              <span class="mp-row__idx">
                <!-- 正在播的那行，序号换成跳动的音柱 -->
                <span v-if="isCurrent(t, i) && music.playing" class="mp-bars">
                  <i /><i /><i />
                </span>
                <template v-else>{{ String(i + 1).padStart(2, '0') }}</template>
              </span>
              <span v-if="t.cover" class="mp-row__cover">
                <img :src="t.cover" alt="" loading="lazy">
              </span>
              <span class="mp-row__main">
                <span class="mp-row__name">{{ t.name }}</span>
                <span class="mp-row__artist">{{ t.artist || '未知歌手' }}</span>
              </span>
              <span class="mp-row__dur">{{ fmtTime(t.duration) }}</span>
            </button>
          </template>
        </div>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.music-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

/* ---------- 主面板 + 侧栏 ---------- */
.mp-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 328px;
  gap: var(--gap);
  align-items: start;
}

.mp-now .card__title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.mp-now__body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* ---------- 歌单条 ---------- */
.mp-strip {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 13px;
  border-radius: var(--radius);
  background: var(--card-2);
  border: 1px solid var(--line-soft);
}
.mp-strip__cover {
  width: 36px;
  height: 36px;
  flex: 0 0 auto;
  border-radius: var(--radius-sm);
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--bg);
  border: 1px solid var(--line);
  color: var(--accent);
}
.mp-strip__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mp-strip__info {
  min-width: 0;
  flex: 1 1 auto;
}
.mp-strip__name {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mp-strip__sub {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.02em;
  line-height: 1.6;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mp-strip__actions {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
}

/* ---------- 侧栏列表 ---------- */
.mp-side {
  position: sticky;
  top: calc(var(--topbar-h) + 16px);
  display: flex;
  flex-direction: column;
  max-height: calc(100vh - var(--topbar-h) - 32px);
}
.mp-side__search {
  padding: 12px 14px;
  border-bottom: 1px solid var(--line-soft);
}
.mp-side__list {
  flex: 1 1 auto;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: thin;
  scrollbar-color: var(--line) transparent;
  min-height: 160px;
}
.mp-side__list::-webkit-scrollbar {
  width: 6px;
}
.mp-side__list::-webkit-scrollbar-thumb {
  background: var(--line);
  border-radius: 999px;
}

/* 搜索框 */
.mp-search {
  position: relative;
  display: flex;
  align-items: center;
}
.mp-search__icon {
  position: absolute;
  left: 11px;
  color: var(--muted);
  pointer-events: none;
}
.mp-search__input {
  width: 100%;
  padding-left: 32px;
  padding-right: 32px;
  height: 36px;
  font-size: 12px;
  border-radius: 999px;
  background: var(--bg);
  padding-top: 0;
  padding-bottom: 0;
}
/* 去掉 type=search 自带的那个叉，用自己的 */
.mp-search__input::-webkit-search-cancel-button {
  display: none;
}
.mp-search__clear {
  position: absolute;
  right: 8px;
  width: 20px;
  height: 20px;
  padding: 0;
  display: grid;
  place-items: center;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg);
  color: var(--text-2);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition: color 0.16s ease, border-color 0.16s ease, background-color 0.16s ease;
}
.mp-search__clear:hover {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--bg);
}
.mp-search__clear:active {
  color: var(--accent);
  border-color: var(--accent);
  background: var(--accent-soft);
}

/* ---------- 列表行 ---------- */
.mp-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 15px;
  border: none;
  border-bottom: 1px solid var(--line-soft);
  background: transparent;
  color: var(--text-2);
  font: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}
.mp-row:last-child {
  border-bottom: none;
}
.mp-row:hover {
  background: var(--accent-soft);
  color: var(--text);
}
.mp-row.is-current {
  background: var(--accent-soft);
  box-shadow: inset 2px 0 0 var(--accent);
}
.mp-row.is-current .mp-row__name {
  color: var(--accent);
  font-weight: 650;
}
.mp-row__idx {
  width: 20px;
  flex: 0 0 auto;
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.02em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
  display: flex;
  align-items: center;
}
.mp-row.is-current .mp-row__idx {
  color: var(--accent);
}
.mp-row__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.mp-row__cover {
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid var(--line-soft);
  background: var(--card-2);
}
.mp-row__cover img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.mp-row__name {
  color: var(--text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mp-row__artist {
  font-size: 10.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mp-row__dur {
  flex: 0 0 auto;
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.02em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}

/* 播放中的音柱：三根轮流伸缩 */
.mp-bars {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 11px;
}
.mp-bars i {
  width: 2px;
  border-radius: 1px;
  background: var(--accent);
  animation: mp-bounce 0.9s ease-in-out infinite;
}
.mp-bars i:nth-child(1) { height: 60%; animation-delay: -0.2s; }
.mp-bars i:nth-child(2) { height: 100%; animation-delay: -0.5s; }
.mp-bars i:nth-child(3) { height: 40%; animation-delay: 0s; }

@keyframes mp-bounce {
  0%, 100% { transform: scaleY(0.45); }
  50% { transform: scaleY(1); }
}
@media (prefers-reduced-motion: reduce) {
  .mp-bars i { animation: none; }
}

/* ---------- 空状态 ---------- */
.mp-empty {
  padding: 24px 18px;
  font-size: 12.5px;
  line-height: 1.8;
  color: var(--muted);
}
.mp-empty--tall {
  padding: 44px 16px;
}
.mp-empty__title {
  font-family: var(--font-serif);
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--text);
  margin-bottom: 6px;
}

/* ---------- 窄屏：侧栏落到下面 ---------- */
@media (max-width: 1000px) {
  .mp-stage {
    grid-template-columns: minmax(0, 1fr);
  }
  .mp-side {
    position: static;
    max-height: none;
  }
  .mp-side__list {
    max-height: 420px;
  }
}

@media (max-width: 700px) {
  .mp-strip {
    flex-wrap: wrap;
  }
  .mp-strip__actions {
    width: 100%;
  }
}

/* 触控热区：手机端搜索框/清除键加大（输入框 16px 防 iOS 自动放大见 style.css） */
@media (max-width: 900px) {
  .mp-search__input { height: 42px; }
  .mp-search__clear { width: 28px; height: 28px; right: 7px; font-size: 14px; }
}
</style>
