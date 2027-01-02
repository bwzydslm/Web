<script setup>
/* ============================================================================
 *  MomentsView.vue —— 碎碎念（轻量时间线）
 *
 *  公开可读；登录态下可直接在顶部发布，并支持单条内联编辑与删除。
 *  支持按 #标签 筛选与分页加载。
 * ==========================================================================*/

import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import Api, { isConfigured } from '../lib/api'
import { toast } from '../lib/toast'

const PAGE_SIZE = 30

const REACTIONS = [
  { key: 'heart', icon: '❤️', label: '喜欢', petText: '收到一颗小心心~ (´▽`ʃ♡ƪ)' },
  { key: 'fries', icon: '🍟', label: '投喂薯条', petText: '哇！有人投喂薯条 🍟' },
  { key: 'spark', icon: '✨', label: '闪闪发光', petText: '闪闪发光 ✨' },
  { key: 'whale', icon: '🐳', label: '小鲸鱼路过', petText: '呼叫成功，本鲸在这儿！🐳' },
]

const items = ref([])
const total = ref(0)
const allTags = ref([])
const activeTag = ref('')
const loading = ref(true)
const loadingMore = ref(false)
const errMsg = ref('')
const reactingKeys = ref({})

/* 发布草稿 */
const content = ref('')
const tagsInput = ref('')
const posting = ref(false)

/* 内联编辑 */
const editingId = ref('')
const editDraft = ref({ content: '', tags: '' })
const savingEdit = ref(false)

const canWrite = computed(() => isConfigured())
const hasMore = computed(() => items.value.length < total.value)

function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${y}/${m}/${day} ${hh}:${mm}`
}

async function load(append = false) {
  if (append) loadingMore.value = true
  else {
    loading.value = true
    errMsg.value = ''
  }

  try {
    const params = {
      limit: PAGE_SIZE,
      offset: append ? items.value.length : 0,
    }
    if (activeTag.value) params.tag = activeTag.value

    const d = await Api.moments(params)
    const list = (d && d.items) || []
    items.value = append ? items.value.concat(list) : list
    total.value = (d && d.total) || items.value.length
    if (d && Array.isArray(d.allTags)) allTags.value = d.allTags
  } catch (e) {
    errMsg.value = (e && e.message) || '加载失败'
  } finally {
    loading.value = false
    loadingMore.value = false
  }
}

function selectTag(tag) {
  activeTag.value = activeTag.value === tag ? '' : tag
  load(false)
}

async function submit() {
  if (posting.value) return
  const text = content.value.trim()
  if (!text) {
    toast('写点什么再发布吧', 'info')
    return
  }

  posting.value = true
  try {
    await Api.postMoment({ content: text, tags: tagsInput.value })
    content.value = ''
    tagsInput.value = ''
    toast('已发布', 'success')
    await load(false)
  } catch (e) {
    toast((e && e.message) || '发布失败', 'error')
  } finally {
    posting.value = false
  }
}

function startEdit(it) {
  editingId.value = it.id
  editDraft.value = {
    content: it.content,
    tags: (it.tags || []).join(', '),
  }
}

function cancelEdit() {
  editingId.value = ''
}

async function saveEdit(id) {
  if (savingEdit.value) return
  const text = editDraft.value.content.trim()
  if (!text) {
    toast('内容不能为空', 'error')
    return
  }
  savingEdit.value = true
  try {
    const res = await Api.updateMoment(id, {
      content: text,
      tags: editDraft.value.tags,
    })
    if (res && res.item) {
      const idx = items.value.findIndex((x) => x.id === id)
      if (idx !== -1) items.value[idx] = res.item
    }
    editingId.value = ''
    toast('已保存', 'success')
    load(false)
  } catch (e) {
    toast((e && e.message) || '保存失败', 'error')
  } finally {
    savingEdit.value = false
  }
}

async function removeItem(id) {
  if (!confirm('确定删除这条碎碎念吗？')) return
  try {
    await Api.removeMoment(id)
    items.value = items.value.filter((x) => x.id !== id)
    total.value = Math.max(0, total.value - 1)
    toast('已删除', 'success')
  } catch (e) {
    toast((e && e.message) || '删除失败', 'error')
  }
}

function reactionCount(it, key) {
  return (it && it.reactions && it.reactions[key]) || 0
}

function hasReacted(it, key) {
  return Array.isArray(it && it.myReactions) && it.myReactions.includes(key)
}

async function toggleReaction(it, def) {
  const lockKey = it.id + ':' + def.key
  if (reactingKeys.value[lockKey]) return
  reactingKeys.value[lockKey] = true

  const prevReactions = Object.assign({}, it.reactions || {})
  const prevMine = Array.isArray(it.myReactions) ? it.myReactions.slice() : []
  const wasActive = prevMine.includes(def.key)

  /* 乐观更新：先给即时反馈 */
  const nextReactions = Object.assign({}, prevReactions)
  let nextMine
  if (wasActive) {
    nextReactions[def.key] = Math.max(0, (nextReactions[def.key] || 0) - 1)
    if (!nextReactions[def.key]) delete nextReactions[def.key]
    nextMine = prevMine.filter((k) => k !== def.key)
  } else {
    nextReactions[def.key] = (nextReactions[def.key] || 0) + 1
    nextMine = prevMine.concat(def.key)
  }
  it.reactions = nextReactions
  it.myReactions = nextMine

  if (!wasActive && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pet:celebrate', { detail: { text: def.petText } }))
  }

  try {
    const res = await Api.reactMoment(it.id, def.key)
    if (res && res.ok) {
      it.reactions = res.reactions || {}
      it.myReactions = Array.isArray(res.myReactions) ? res.myReactions : []
    }
  } catch (e) {
    /* 失败回滚 */
    it.reactions = prevReactions
    it.myReactions = prevMine
    toast((e && e.message) || '操作失败', 'error')
  } finally {
    delete reactingKeys.value[lockKey]
  }
}

onMounted(() => {
  Api.refreshAuth()
  load(false)
})
</script>

<template>
  <div class="moments-wrap">
    <header class="page-head">
      <div class="page-head__main">
        <div class="page-head__crumb">
          <span class="page-head__badge"><AppIcon name="feather" :size="13" /></span>
          <span>/moments</span>
        </div>
        <h2 class="page-head__title">碎碎念</h2>
      </div>
      <div class="page-head__right">
        <a
          class="btn btn--sm rss-link"
          href="/rss.xml"
          target="_blank"
          rel="noopener"
          title="通过 RSS 订阅碎碎念"
        >
          <AppIcon name="rss" :size="13" />
          <span>RSS</span>
        </a>
        <RouterLink v-if="!canWrite" class="btn btn--sm" to="/settings">登录后发布</RouterLink>
        <span class="page-head__en">Moments</span>
      </div>
    </header>

    <!-- 登录态顶部发布框 -->
    <section v-if="canWrite" class="card composer">
      <div class="card__body">
        <textarea
          v-model="content"
          class="textarea composer__text"
          rows="3"
          maxlength="2000"
          placeholder="记录此刻的想法…（支持 #标签，Ctrl + Enter 发布）"
          @keydown.ctrl.enter.prevent="submit"
          @keydown.meta.enter.prevent="submit"
        />
        <div class="composer__foot">
          <input
            v-model="tagsInput"
            class="input composer__tags"
            type="text"
            placeholder="标签，逗号分隔（可选）"
          >
          <button
            class="btn btn--primary"
            type="button"
            :disabled="posting || !content.trim()"
            @click="submit"
          >
            {{ posting ? '发布中…' : '发布' }}
          </button>
        </div>
      </div>
    </section>

    <!-- 标签筛选 -->
    <div v-if="allTags.length" class="tag-bar" role="group" aria-label="按标签筛选">
      <button
        class="btn btn--sm tag-pill"
        :class="{ 'is-on': !activeTag }"
        type="button"
        @click="selectTag('')"
      >
        全部
      </button>
      <button
        v-for="t in allTags"
        :key="t"
        class="btn btn--sm tag-pill"
        :class="{ 'is-on': activeTag === t }"
        type="button"
        @click="selectTag(t)"
      >
        #{{ t }}
      </button>
    </div>

    <!-- 状态提示 -->
    <div v-if="errMsg" class="notice notice--warn">{{ errMsg }}</div>

    <!-- 时间线 -->
    <div v-if="loading" class="moments-empty">加载中…</div>
    <div v-else-if="!items.length" class="moments-empty">
      {{ activeTag ? `没有「#${activeTag}」相关的碎碎念` : '还没有碎碎念' }}
    </div>

    <TransitionGroup v-else name="tl-list" tag="ol" class="timeline">
      <li
        v-for="(it, idx) in items"
        :id="it.id"
        :key="it.id"
        class="tl-item reveal"
        :style="{ '--d': Math.min(idx, 8) * 35 + 'ms' }"
      >
        <span class="tl-dot" aria-hidden="true" />
        <article class="card tl-card">
          <div class="tl-head">
            <time class="tl-time">{{ fmtTime(it.ts) }}</time>
            <div v-if="canWrite && editingId !== it.id" class="tl-actions">
              <button class="tl-act" type="button" @click="startEdit(it)">编辑</button>
              <button class="tl-act tl-act--danger" type="button" @click="removeItem(it.id)">删除</button>
            </div>
          </div>

          <template v-if="editingId !== it.id">
            <p class="tl-body">{{ it.content }}</p>
            <div class="tl-foot">
              <div v-if="it.tags && it.tags.length" class="tl-tags">
                <button
                  v-for="t in it.tags"
                  :key="t"
                  class="tl-tag"
                  type="button"
                  @click="selectTag(t)"
                >
                  #{{ t }}
                </button>
              </div>

              <div class="tl-reacts" role="group" aria-label="轻表情回应">
                <button
                  v-for="r in REACTIONS"
                  :key="r.key"
                  class="tl-react"
                  :class="{
                    'is-on': hasReacted(it, r.key),
                    'has-count': reactionCount(it, r.key) > 0,
                  }"
                  type="button"
                  :title="r.label"
                  :aria-pressed="hasReacted(it, r.key)"
                  @click="toggleReaction(it, r)"
                >
                  <span class="tl-react__ico" aria-hidden="true">{{ r.icon }}</span>
                  <span v-if="reactionCount(it, r.key) > 0" class="tl-react__num">
                    {{ reactionCount(it, r.key) }}
                  </span>
                </button>
              </div>
            </div>
          </template>

          <div v-else class="tl-editor">
            <textarea v-model="editDraft.content" class="textarea" rows="4" maxlength="2000" />
            <input v-model="editDraft.tags" class="input" type="text" placeholder="标签，逗号分隔">
            <div class="tl-editor__btns">
              <button
                class="btn btn--primary btn--sm"
                type="button"
                :disabled="savingEdit"
                @click="saveEdit(it.id)"
              >
                {{ savingEdit ? '保存中…' : '保存' }}
              </button>
              <button class="btn btn--ghost btn--sm" type="button" @click="cancelEdit">取消</button>
            </div>
          </div>
        </article>
      </li>
    </TransitionGroup>

    <div v-if="hasMore" class="moments-more">
      <button class="btn" type="button" :disabled="loadingMore" @click="load(true)">
        {{ loadingMore ? '加载中…' : '加载更多' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.moments-wrap {
  max-width: 780px;
  margin: 0 auto;
}

.page-head__right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.rss-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.04em;
}

.composer {
  margin-bottom: 18px;
}

.composer__text {
  min-height: 88px;
  resize: vertical;
}

.composer__foot {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
}

.composer__tags {
  flex: 1 1 200px;
  min-width: 0;
}

.tag-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 18px;
}

.tag-pill {
  font-family: var(--mono);
  font-size: 11px;
  padding: 0 12px;
}

.tag-pill.is-on,
.tag-pill.is-on:hover {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
}

.moments-empty {
  padding: 48px 16px;
  text-align: center;
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
}

/* ---------------- 时间线 ---------------- */
.timeline {
  list-style: none;
  margin: 0;
  padding: 0 0 0 18px;
  border-left: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.tl-item {
  position: relative;
}

.tl-dot {
  position: absolute;
  left: -23px;
  top: 20px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--bg);
  border: 1.5px solid var(--accent-line);
}

.tl-item:first-child .tl-dot {
  background: var(--accent);
  border-color: var(--accent);
}

.tl-card {
  padding: 16px 20px 18px;
}

.tl-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.tl-time {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--muted);
}

.tl-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}

.tl-act {
  border: 0;
  background: transparent;
  padding: 2px 4px;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
  cursor: pointer;
  transition: color 0.16s var(--ease);
}

.tl-act:hover {
  color: var(--accent);
}

.tl-act--danger:hover {
  color: var(--danger);
}

.tl-body {
  font-size: 14.5px;
  line-height: 1.85;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
}

.tl-foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}

.tl-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tl-reacts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.tl-react {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 25px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--bg);
  color: var(--muted);
  font-family: var(--mono);
  font-size: 11px;
  cursor: pointer;
  opacity: 0.72;
  transition:
    opacity 0.16s var(--ease),
    border-color 0.16s var(--ease),
    background-color 0.16s var(--ease),
    color 0.16s var(--ease),
    transform 0.18s var(--ease-spring);
}

.tl-react:hover {
  opacity: 1;
  border-color: var(--line);
  transform: translateY(-1px);
}

.tl-react:active {
  transform: scale(0.94);
}

.tl-react.has-count {
  opacity: 0.94;
  color: var(--text-2);
}

.tl-react.is-on {
  opacity: 1;
  border-color: var(--accent);
  background: var(--card-2);
  color: var(--text);
}

.tl-react__ico {
  font-size: 12px;
  line-height: 1;
}

.tl-react__num {
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
}

.tl-tag {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.03em;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--bg);
  color: var(--muted);
  cursor: pointer;
  transition: border-color 0.16s var(--ease), color 0.16s var(--ease);
}

.tl-tag:hover {
  border-color: var(--accent-line);
  color: var(--accent);
}

.tl-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.tl-editor__btns {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}

.moments-more {
  display: flex;
  justify-content: center;
  margin-top: 20px;
}

.tl-list-enter-active,
.tl-list-leave-active {
  transition: opacity 0.28s var(--ease-out), transform 0.3s var(--ease-out);
}
.tl-list-enter-from {
  opacity: 0;
  transform: translateY(10px);
}
.tl-list-leave-to {
  opacity: 0;
  transform: translateX(-8px);
}
.tl-list-move {
  transition: transform 0.3s var(--ease-out);
}

@media (max-width: 600px) {
  .composer__foot {
    flex-wrap: wrap;
  }

  .timeline {
    padding-left: 14px;
  }

  .tl-dot {
    left: -19px;
  }

  .tl-card {
    padding: 14px 16px 16px;
  }
}
</style>
