<script setup>
/* ============================================================================
 *  GuestbookView.vue —— 访客留言板
 *
 *  全站唯一允许匿名写入的地方。防刷在后端（30 秒冷却 + 每小时 10 条 + 蜜罐），
 *  前端只做字数限制和即时反馈。
 * ==========================================================================*/

import { computed, onMounted, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import Api from '../lib/api'
import { toast } from '../lib/toast'

const PAGE = 20
const MAX_NAME = 24
const MAX_CONTENT = 500

const items = ref([])
const total = ref(0)
const loading = ref(false)
const sending = ref(false)
const error = ref('')

const name = ref('')
const content = ref('')
const contact = ref('')
/** 蜜罐：正常用户看不见也填不到 */
const website = ref('')

/* 博主回信内联编辑 */
const replyingId = ref('')
const replyDraft = ref('')
const savingReply = ref(false)

const canManage = computed(() => Api.isConfigured())
const hasMore = computed(() => items.value.length < total.value)
const left = computed(() => MAX_CONTENT - content.value.length)

async function load(more = false) {
  loading.value = true
  error.value = ''
  try {
    const res = await Api.messages({
      limit: PAGE,
      offset: more ? items.value.length : 0,
    })
    if (res && res.ok) {
      items.value = more ? items.value.concat(res.items || []) : res.items || []
      total.value = res.total || 0
    }
  } catch (e) {
    error.value = e.message || '加载失败'
  } finally {
    loading.value = false
  }
}

async function submit() {
  if (sending.value) return
  if (!content.value.trim()) {
    toast('写点什么再发吧', 'error')
    return
  }

  sending.value = true
  try {
    const res = await Api.postMessage({
      name: name.value.trim(),
      content: content.value.trim(),
      contact: contact.value.trim(),
      website: website.value,
    })

    if (res && res.ok) {
      content.value = ''
      contact.value = ''
      toast('留言已发布', 'success')
      await load()
    }
  } catch (e) {
    toast(e.message || '发送失败', 'error')
  } finally {
    sending.value = false
  }
}

async function remove(item) {
  if (!confirm('删除这条留言？')) return
  try {
    await Api.removeMessage(item.id)
    toast('已删除', 'success')
    await load()
  } catch (e) {
    toast('删除失败：' + e.message, 'error')
  }
}

function startReply(item) {
  replyingId.value = item.id
  replyDraft.value = item.reply || ''
}

function cancelReply() {
  replyingId.value = ''
  replyDraft.value = ''
}

async function saveReply(item, clear = false) {
  if (savingReply.value) return
  const text = clear ? '' : replyDraft.value.trim()
  savingReply.value = true
  try {
    const res = await Api.replyMessage(item.id, text)
    if (res && res.ok && res.item) {
      item.reply = res.item.reply
      item.replyAt = res.item.replyAt
    } else {
      item.reply = text
      item.replyAt = text ? Date.now() : 0
    }
    replyingId.value = ''
    replyDraft.value = ''
    toast(text ? '回信已保存' : '已清除回信', 'success')
  } catch (e) {
    toast('保存回信失败：' + (e.message || '未知错误'), 'error')
  } finally {
    savingReply.value = false
  }
}

function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = Date.now()
  const diff = now - ts
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前'
  if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前'
  return (
    d.getFullYear() + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' +
    String(d.getDate()).padStart(2, '0')
  )
}

onMounted(() => {
  Api.refreshAuth()
  load()
})
</script>

<template>
  <div class="gb">
    <header class="page-head">
      <div class="page-head__main">
        <div class="page-head__crumb">
          <span class="page-head__badge"><AppIcon name="message" :size="13" /></span>
          <span>/guestbook</span>
        </div>
        <h2 class="page-head__title">留言板</h2>
      </div>
      <span class="page-head__en">Guestbook</span>
    </header>

    <!-- 发布 -->
    <section class="card">
      <div class="card__head">
        <span class="card__title">写留言</span>
      </div>
      <div class="card__body stack">
        <div class="gb-row">
          <input
            v-model="name"
            class="input"
            type="text"
            :maxlength="MAX_NAME"
            placeholder="昵称（留空匿名）"
          >
          <input
            v-model="contact"
            class="input"
            type="text"
            placeholder="联系方式（选填，不公开）"
          >
        </div>

        <textarea
          v-model="content"
          class="textarea"
          rows="4"
          :maxlength="MAX_CONTENT"
          placeholder="说点什么…"
        />

        <!-- 蜜罐：靠 CSS 移出视口，正常用户看不到 -->
        <input
          v-model="website"
          class="gb-hp"
          type="text"
          tabindex="-1"
          autocomplete="off"
          aria-hidden="true"
        >

        <div class="gb-actions">
          <button class="btn btn--primary" type="button" :disabled="sending" @click="submit">
            {{ sending ? '发送中…' : '发布留言' }}
          </button>
          <span class="gb-count" :class="{ 'is-warn': left < 40 }">{{ left }}</span>
        </div>
      </div>
    </section>

    <!-- 列表 -->
    <section class="card">
      <div class="card__head">
        <span class="card__title">全部留言</span>
      </div>
      <div class="card__body card__body--flush">
        <div v-if="error" class="gb-empty">{{ error }}</div>

        <div v-else-if="!items.length" class="gb-empty">
          {{ loading ? '正在加载…' : '暂无留言' }}
        </div>

        <TransitionGroup v-else name="gb-list" tag="div">
          <article
            v-for="(m, idx) in items"
            :key="m.id"
            class="gb-item reveal"
            :style="{ '--d': Math.min(idx, 8) * 32 + 'ms' }"
          >
            <div class="gb-item__head">
              <span class="gb-item__name">{{ m.name || '匿名访客' }}</span>
              <span class="gb-item__time">{{ fmtTime(m.ts) }}</span>
              <div v-if="canManage" class="gb-item__tools">
                <button
                  class="gb-act"
                  type="button"
                  @click="replyingId === m.id ? cancelReply() : startReply(m)"
                >
                  <AppIcon name="reply" :size="12" />
                  <span>{{ m.reply ? '编辑回信' : '回信' }}</span>
                </button>
                <button
                  class="icon-btn icon-btn--sm gb-item__del"
                  type="button"
                  title="删除"
                  @click="remove(m)"
                >
                  <AppIcon name="close" :size="13" />
                </button>
              </div>
            </div>
            <p class="gb-item__text">{{ m.content }}</p>

            <!-- 博主回信展示 -->
            <div v-if="m.reply && replyingId !== m.id" class="gb-reply">
              <div class="gb-reply__head">
                <span class="gb-reply__label">博主回信</span>
                <span v-if="m.replyAt" class="gb-reply__time">{{ fmtTime(m.replyAt) }}</span>
              </div>
              <p class="gb-reply__text">{{ m.reply }}</p>
            </div>

            <!-- 博主回信编辑器 -->
            <div v-if="canManage && replyingId === m.id" class="gb-reply-editor">
              <textarea
                v-model="replyDraft"
                class="textarea gb-reply-editor__input"
                rows="3"
                :maxlength="MAX_CONTENT"
                placeholder="写下给访客的回信…（Ctrl + Enter 保存）"
                @keydown.ctrl.enter.prevent="saveReply(m)"
                @keydown.meta.enter.prevent="saveReply(m)"
              />
              <div class="gb-reply-editor__actions">
                <button
                  class="btn btn--primary btn--sm"
                  type="button"
                  :disabled="savingReply"
                  @click="saveReply(m)"
                >
                  {{ savingReply ? '保存中…' : '保存回信' }}
                </button>
                <button
                  v-if="m.reply"
                  class="btn btn--ghost btn--sm"
                  type="button"
                  :disabled="savingReply"
                  @click="saveReply(m, true)"
                >
                  清除回信
                </button>
                <button class="btn btn--ghost btn--sm" type="button" @click="cancelReply">
                  取消
                </button>
              </div>
            </div>
          </article>
        </TransitionGroup>
      </div>
    </section>

    <div v-if="hasMore" class="gb-more">
      <button class="btn btn--block" type="button" :disabled="loading" @click="load(true)">
        {{ loading ? '加载中…' : '加载更多' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.gb {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.gb-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
@media (max-width: 720px) {
  .gb-row {
    grid-template-columns: 1fr;
  }
}

.gb-hp {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.gb-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.gb-count {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.gb-count.is-warn {
  color: var(--danger);
}

.gb-empty {
  padding: 48px 18px;
  text-align: center;
  font-size: 13px;
  color: var(--muted);
}

.gb-item {
  padding: 16px 22px;
  border-bottom: 1px solid var(--line-soft);
}
.gb-item:last-child {
  border-bottom: none;
}
.gb-item__head {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}
.gb-item__name {
  font-size: 13px;
  font-weight: 650;
  color: var(--text);
}
.gb-item__time {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.03em;
  color: var(--muted);
}
.gb-item__tools {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 8px;
}
.gb-act {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid transparent;
  background: transparent;
  padding: 2px 8px;
  border-radius: 999px;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--muted);
  cursor: pointer;
  transition: color 0.16s var(--ease), border-color 0.16s var(--ease), background-color 0.16s var(--ease);
}
.gb-act:hover {
  color: var(--accent);
  border-color: var(--line);
  background: var(--bg);
}
.gb-item__del {
  opacity: 0.55;
  transition: opacity 0.15s ease;
}
.gb-item:hover .gb-item__del,
.gb-item__del:focus-visible {
  opacity: 1;
}
.gb-item__text {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.85;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 博主回信便签 */
.gb-reply {
  margin-top: 12px;
  padding: 10px 14px;
  background: var(--bg);
  border: 1px solid var(--line-soft);
  border-left: 2.5px solid var(--accent);
  border-radius: 0 8px 8px 0;
}
.gb-reply__head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.gb-reply__label {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: var(--accent);
  font-weight: 600;
}
.gb-reply__time {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--muted);
}
.gb-reply__text {
  margin: 0;
  font-size: 13px;
  line-height: 1.8;
  color: var(--text);
  white-space: pre-wrap;
  word-break: break-word;
}

.gb-reply-editor {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.gb-reply-editor__input {
  min-height: 76px;
}
.gb-reply-editor__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.gb-more {
  display: flex;
}

.gb-list-enter-active,
.gb-list-leave-active {
  transition: opacity 0.26s var(--ease-out), transform 0.28s var(--ease-out);
}
.gb-list-enter-from {
  opacity: 0;
  transform: translateY(8px);
}
.gb-list-leave-to {
  opacity: 0;
  transform: translateX(-8px);
}
</style>
