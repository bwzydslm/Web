<script setup>
/* ============================================================================
 *  HomeView.vue —— 极简书页 / 个人名片风首页
 *
 *  数据来自 /api/home：最新图片（用于右侧封面兜底）+ 随手记。
 *  接口不可用时退回 config.home 的默认文案，不会白屏。
 * ==========================================================================*/

import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import config from '../config'
import AppIcon from '../components/AppIcon.vue'
import Api, { isConfigured } from '../lib/api'
import { toast } from '../lib/toast'

const brand = config.brand
const home = config.home
const socials = config.footer.social || []

const recent = ref([])
const moments = ref([])
const notice = ref(null)
const loading = ref(true)
const offline = ref(false)

const editing = ref(false)
const draft = ref({ title: '', body: '', tags: '' })
const saving = ref(false)

/* 右侧单图：优先 config.home.coverImage，留空则取图墙最新 1 张 */
const cover = computed(() => {
  const fixed = String(home.coverImage || '').trim()
  if (fixed) {
    return {
      src: fixed,
      alt: home.coverCaption || brand.name,
      caption: home.coverCaption || '',
    }
  }
  const first = recent.value[0]
  if (first && first.key) {
    return {
      src: Api.fileUrl(first.key),
      alt: first.name || '最新照片',
      caption: first.name || '',
    }
  }
  return null
})

/* 随手记：云端优先 → 配置文件默认文案 */
const noticeView = computed(() => {
  if (notice.value) {
    return {
      title: notice.value.title || home.notice.title,
      lines: String(notice.value.body || '').split('\n').filter(Boolean),
      tags: notice.value.tags || [],
    }
  }
  return {
    title: home.notice.title,
    lines: home.notice.lines || [],
    tags: home.notice.tags || [],
  }
})

const canEdit = computed(() => {
  if (home.editable === false) return false
  if (home.editable === 'owner') return isConfigured()
  return true
})

function fmtMomentDate(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`
}

async function load() {
  loading.value = true
  try {
    const d = await Api.home()
    if (d && d.ok) {
      recent.value = d.recent || []
      moments.value = d.moments || []
      notice.value = d.notice || null
      offline.value = false
    }
  } catch (e) {
    offline.value = true
    console.warn('[home] 接口不可用，已退回默认文案：', e && e.message)
  } finally {
    loading.value = false
  }
}

function startEdit() {
  draft.value = {
    title: noticeView.value.title,
    body: (notice.value && notice.value.body) || noticeView.value.lines.join('\n'),
    tags: ((notice.value && notice.value.tags) || noticeView.value.tags).join(','),
  }
  editing.value = true
}

async function saveEdit() {
  if (saving.value) return
  saving.value = true
  try {
    await Api.saveNote('notice', {
      title: draft.value.title,
      body: draft.value.body,
      tags: draft.value.tags.split(',').map((s) => s.trim()).filter(Boolean),
    })
    toast('已保存到云端', 'success')
    editing.value = false
    await load()
  } catch (e) {
    toast(e.message || '保存失败，检查设置页的应用口令', 'error')
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="home-sheet">
    <!-- ================= 左文右图：个人名片 ================= -->
    <section class="home-card reveal">
      <div class="home-bio">
        <div class="home-bio__eyebrow">
          <span>{{ brand.name }}</span>
          <span v-if="brand.subtitle" class="home-bio__dot" aria-hidden="true">·</span>
          <span v-if="brand.subtitle">{{ brand.subtitle }}</span>
        </div>

        <h2 class="home-bio__title">{{ home.heroTitle }}</h2>
        <p class="home-bio__text">{{ home.heroText }}</p>

        <div v-if="home.tags && home.tags.length" class="home-tags">
          <span v-for="t in home.tags" :key="t" class="home-tag">{{ t }}</span>
        </div>

        <div class="home-links">
          <a
            v-for="s in socials"
            :key="s.label"
            class="btn btn--sm"
            :href="s.href"
            target="_blank"
            rel="noopener noreferrer"
          >
            <AppIcon :name="s.icon" :size="14" />
            <span>{{ s.label }}</span>
          </a>
          <RouterLink class="btn btn--sm" to="/guestbook">
            <AppIcon name="message" :size="14" />
            <span>留言</span>
          </RouterLink>
        </div>
      </div>

      <figure class="home-figure">
        <RouterLink class="home-frame" to="/wall" aria-label="浏览图墙">
          <img
            v-if="cover"
            :src="cover.src"
            :alt="cover.alt"
            decoding="async"
          >
          <div v-else class="home-frame__empty">
            <span>{{ loading ? '加载中…' : '暂无封面' }}</span>
          </div>
        </RouterLink>
        <figcaption class="home-figure__cap">
          <span class="home-figure__name">{{ (cover && cover.caption) || '图墙' }}</span>
          <RouterLink class="home-figure__more" to="/wall">图墙 →</RouterLink>
        </figcaption>
      </figure>
    </section>

    <!-- ================= 碎碎念 / 随手记 ================= -->
    <article v-if="moments.length" class="home-note reveal" style="--d:.08s">
      <div class="home-note__head">
        <div class="home-note__title-wrap">
          <h3 class="home-note__title">碎碎念</h3>
        </div>
        <RouterLink class="home-figure__more" to="/moments">全部 →</RouterLink>
      </div>

      <div class="home-moments">
        <div v-for="m in moments" :key="m.id" class="home-moment">
          <time class="home-moment__time">{{ fmtMomentDate(m.ts) }}</time>
          <p class="home-moment__text">{{ m.content }}</p>
          <div v-if="m.tags && m.tags.length" class="notice-tags">
            <span v-for="t in m.tags" :key="t" class="notice-tag">#{{ t }}</span>
          </div>
        </div>
      </div>
    </article>

    <article v-else class="home-note reveal" style="--d:.08s">
      <div class="home-note__head">
        <div class="home-note__title-wrap">
          <h3 class="home-note__title">{{ noticeView.title }}</h3>
          <span v-if="offline" class="home-note__offline">离线</span>
        </div>
        <div class="home-note__head-acts">
          <RouterLink class="home-figure__more" to="/moments">碎碎念 →</RouterLink>
          <button
            v-if="canEdit && !editing"
            class="btn btn--sm"
            type="button"
            @click="startEdit"
          >
            编辑
          </button>
        </div>
      </div>

      <div class="home-note__body">
        <template v-if="!editing">
          <p v-for="(line, i) in noticeView.lines" :key="i" class="home-note__line">{{ line }}</p>
          <div v-if="noticeView.tags.length" class="notice-tags">
            <span v-for="t in noticeView.tags" :key="t" class="notice-tag">{{ t }}</span>
          </div>
        </template>

        <div v-else class="notice-editor">
          <input v-model="draft.title" class="notice-input" placeholder="标题">
          <textarea v-model="draft.body" class="notice-input" rows="5" placeholder="正文，一行一段" />
          <input v-model="draft.tags" class="notice-input" placeholder="标签，逗号分隔">
          <div class="notice-editor__actions">
            <button class="btn btn--primary btn--sm" type="button" :disabled="saving" @click="saveEdit">
              {{ saving ? '保存中…' : '保存' }}
            </button>
            <button class="btn btn--ghost btn--sm" type="button" @click="editing = false">取消</button>
          </div>
        </div>
      </div>
    </article>
  </div>
</template>

<style scoped>
.home-sheet {
  max-width: 960px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

/* ---------------- 左文右图名片 ---------------- */
.home-card {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(260px, 0.85fr);
  gap: 36px;
  align-items: center;
  padding: 36px 40px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow);
}

.home-bio {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.home-bio__eyebrow {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--muted);
  margin-bottom: 14px;
}
.home-bio__dot {
  opacity: 0.5;
}

.home-bio__title {
  font-family: var(--font-serif);
  font-size: clamp(28px, 3.6vw, 40px);
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: 0.01em;
  color: var(--text);
}

.home-bio__text {
  margin-top: 14px;
  font-size: 15px;
  line-height: 1.85;
  color: var(--text-2);
  max-width: 40ch;
}

.home-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 20px;
}
.home-tag {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.04em;
  padding: 3px 11px;
  border-radius: 999px;
  border: 1px solid var(--line-soft);
  background: var(--bg);
  color: var(--muted);
}

.home-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 24px;
}

/* ---------------- 右侧封面相框 ---------------- */
.home-figure {
  margin: 0;
  min-width: 0;
}

.home-frame {
  display: block;
  width: 100%;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  border-radius: var(--radius-sm);
  border: 1px solid var(--line);
  background: var(--card-2);
  transition: border-color 0.2s var(--ease);
}
.home-frame:hover {
  border-color: var(--accent-line);
}
.home-frame img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
.home-frame__empty {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.08em;
  color: var(--muted);
}

.home-figure__cap {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 8px;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.03em;
  color: var(--muted);
}
.home-figure__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.home-figure__more {
  flex: none;
  color: var(--text-2);
  transition: color 0.16s var(--ease);
}
.home-figure__more:hover {
  color: var(--accent);
}

/* ---------------- 随手记 ---------------- */
.home-note {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow);
  padding: 24px 32px 26px;
}

.home-note__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--line-soft);
}
.home-note__title-wrap {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.home-note__title {
  font-family: var(--font-serif);
  font-size: 17px;
  font-weight: 600;
  color: var(--text);
}
.home-note__offline {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--muted);
}
.home-note__head-acts {
  display: flex;
  align-items: center;
  gap: 12px;
}

.home-moments {
  display: flex;
  flex-direction: column;
}
.home-moment {
  padding-top: 16px;
}
.home-moment + .home-moment {
  margin-top: 16px;
  border-top: 1px solid var(--line-soft);
}
.home-moment__time {
  display: block;
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.04em;
  color: var(--muted);
  margin-bottom: 6px;
}
.home-moment__text {
  font-size: 14px;
  line-height: 1.85;
  color: var(--text-2);
  white-space: pre-wrap;
  word-break: break-word;
}

.home-note__body {
  padding-top: 16px;
}
.home-note__line {
  font-size: 14px;
  line-height: 1.9;
  color: var(--text-2);
}
.home-note__line + .home-note__line {
  margin-top: 8px;
}

.notice-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 16px;
}
.notice-tag {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.04em;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--line);
  background: var(--bg);
  color: var(--text-2);
}

.notice-editor {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.notice-input {
  width: 100%;
  font: inherit;
  font-size: 13.5px;
  line-height: 1.7;
  padding: 9px 11px;
  border-radius: var(--radius);
  border: 1px solid var(--line);
  background: var(--bg-soft);
  color: var(--text);
  outline: 0;
  resize: vertical;
  transition: border-color 0.16s var(--ease), box-shadow 0.16s var(--ease);
}
.notice-input::placeholder {
  color: var(--muted);
}
.notice-input:focus {
  border-color: var(--accent-line);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.notice-editor__actions {
  display: flex;
  gap: 8px;
  margin-top: 4px;
}

:global(html.no-glow) .home-card,
:global(html.no-glow) .home-note {
  box-shadow: none;
}

/* ---------------- 响应式 ---------------- */
@media (max-width: 900px) {
  .home-card {
    grid-template-columns: 1fr;
    gap: 24px;
    padding: 26px 22px;
  }
  .home-note {
    padding: 20px 22px 22px;
  }
}

@media (max-width: 600px) {
  .home-sheet {
    gap: 16px;
  }
  .home-card {
    padding: 22px 18px;
    gap: 20px;
  }
  .home-bio__title {
    font-size: 26px;
  }
  .home-note {
    padding: 18px 18px 20px;
  }
}
</style>
