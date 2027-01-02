<script setup>
/* ============================================================================
 *  UploadView.vue —— 上传页（从 page-upload.js 迁移）
 *
 *  两种模式自动切换：
 *    A. 后端已配口令 → 真上传：文件进 R2，元数据进 D1
 *    B. 没配口令     → 本地预览：只记在浏览器里，不发请求
 *
 *  上传前会在浏览器端压缩（最长边 1600、转 WebP），手机照片通常能小 5~10 倍。
 * ==========================================================================*/

import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import AudioUpload from '../components/AudioUpload.vue'
import Api from '../lib/api'
import { Store } from '../lib/store'
import { useSetting } from '../lib/prefs'
import { toast } from '../lib/toast'

/* ---------------- 常量 ---------------- */
const MAX_EDGE = 1600
const THUMB_EDGE = 480
const THUMB_QUALITY = 0.78
const MAX_IMAGE_BYTES = 25 * 1024 * 1024 // 与后端 MAX_IMAGE 一致
const UPLOAD_TIMEOUT_MS = 60000

const USE_WEBP = (() => {
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    return c.toDataURL('image/webp').indexOf('data:image/webp') === 0
  } catch {
    return false
  }
})()

/* ---------------- 状态 ---------------- */
/** 队列项：{ file, url, origSize, sent, sentSize, width, height, status, progress, error, keepBlob } */
const queue = ref([])
const uploading = ref(false)
/** image | audio */
const mode = ref('image')
const uploadState = ref('')
let abortCtrl = null

const quality = useSetting('upload.quality', 82)
const album = useSetting('upload.album', '未分类')

const metaTitle = ref('')
const metaTags = ref('')
const metaDesc = ref('')
const showPublic = ref(true)

const fileInput = ref(null)
const dropzone = ref(null)
const overZone = ref(false)

const ALBUMS = ['未分类', '日常', '风景', '截图', '其他']

const configured = computed(() => Api.isConfigured())
const pendingCount = computed(() => queue.value.filter((it) => it.status !== 'done').length)
const failedCount = computed(() => queue.value.filter((it) => it.status === 'error').length)

/* ---------------- 文件选择 ---------------- */
function pickFiles() {
  fileInput.value?.click()
}

function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(2) + ' MB'
}

function addFiles(files) {
  Array.from(files || []).forEach((f) => {
    if (!/^image\//.test(f.type)) {
      toast(f.name + ' 不是图片，已跳过', 'error')
      return
    }
    if (f.size > MAX_IMAGE_BYTES) {
      toast(f.name + ' 超过 25MB 上限，已跳过', 'error')
      return
    }
    const item = reactive({
      file: f,
      url: URL.createObjectURL(f),
      origSize: f.size,
      sent: null,
      thumb: null,
      sentSize: 0,
      width: 0,
      height: 0,
      status: 'ready',
      progress: 0,
      error: '',
      keepBlob: false,
    })
    queue.value.push(item)

    /* 顺便量尺寸，上传时一起写进数据库 */
    const probe = new Image()
    probe.onload = () => {
      item.width = probe.naturalWidth
      item.height = probe.naturalHeight
    }
    probe.src = item.url
  })
}

function onFileChange(e) {
  addFiles(e.target.files)
  e.target.value = ''
}

function onDrop(e) {
  overZone.value = false
  addFiles(e.dataTransfer?.files)
}

/* ---------------- 浏览器端压缩 ---------------- */
function loadBitmap(file) {
  if (window.createImageBitmap) return createImageBitmap(file)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

async function compressImage(file, q) {
  if (/gif|svg/.test(file.type)) return null // 动图/矢量不压

  let bmp
  try {
    bmp = await loadBitmap(file)
  } catch {
    return null // 解不出来就传原图
  }

  try {
    const w0 = bmp.width || bmp.naturalWidth
    const h0 = bmp.height || bmp.naturalHeight
    if (!w0 || !h0) return null

    const scale = Math.min(1, MAX_EDGE / Math.max(w0, h0))

    /* 尺寸本来就小、体积也不大 → 不必重编码（重编码可能反而变大） */
    if (scale === 1 && file.size <= 500 * 1024) return null

    const w = Math.round(w0 * scale)
    const h = Math.round(h0 * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)

    const type = USE_WEBP ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise((r) => canvas.toBlob(r, type, q))
    if (!blob || blob.size >= file.size) return null

    const ext = type === 'image/webp' ? '.webp' : '.jpg'
    const name = file.name.replace(/\.[^.]+$/, '') + ext

    return { blob, file: new File([blob], name, { type }), width: w, height: h }
  } finally {
    if (bmp && typeof bmp.close === 'function') bmp.close()
  }
}

/** 生成最长边 480px 的轻量 WebP 缩略图供图墙快速加载（矢量图或本就小于 480px 时跳过） */
async function makeThumbnail(file, mainSize) {
  if (/svg/.test(file.type)) return null

  let bmp
  try {
    bmp = await loadBitmap(file)
  } catch {
    return null
  }

  try {
    const w0 = bmp.width || bmp.naturalWidth
    const h0 = bmp.height || bmp.naturalHeight
    if (!w0 || !h0) return null
    if (Math.max(w0, h0) <= THUMB_EDGE) return null

    const scale = THUMB_EDGE / Math.max(w0, h0)
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bmp, 0, 0, w, h)

    const type = USE_WEBP ? 'image/webp' : 'image/jpeg'
    const blob = await new Promise((r) => canvas.toBlob(r, type, THUMB_QUALITY))
    if (!blob || (mainSize && blob.size >= mainSize)) return null

    const ext = type === 'image/webp' ? '.webp' : '.jpg'
    const name = file.name.replace(/\.[^.]+$/, '') + '-thumb' + ext
    return new File([blob], name, { type })
  } finally {
    if (bmp && typeof bmp.close === 'function') bmp.close()
  }
}

/* ---------------- 队列操作 ---------------- */
function removeAt(i) {
  if (uploading.value) return
  const it = queue.value[i]
  if (it && !it.keepBlob) URL.revokeObjectURL(it.url)
  queue.value.splice(i, 1)
}

function clearQueue() {
  if (uploading.value) return
  queue.value.forEach((it) => {
    if (!it.keepBlob) URL.revokeObjectURL(it.url)
  })
  queue.value = []
  uploadState.value = ''
}

function statusLabel(it) {
  if (it.status === 'done') return '已完成'
  if (it.status === 'error') return '失败'
  if (it.status === 'compressing') return '压缩中…'
  if (it.status === 'uploading') return '上传中 ' + it.progress + '%'
  return '待上传'
}

function sizeText(it) {
  if (it.sentSize && it.sentSize < it.origSize) {
    return fmtSize(it.origSize) + ' → ' + fmtSize(it.sentSize)
  }
  return fmtSize(it.file.size)
}

function dimText(it) {
  return it.width ? it.width + '×' + it.height + ' · ' : ''
}

/* ---------------- 上传 ---------------- */
function buildItemMeta(it, batchIndex, batchTotal) {
  const baseName = metaTitle.value.trim()
  const name = baseName
    ? batchTotal > 1 ? baseName + ' ' + (batchIndex + 1) : baseName
    : ''
  return {
    name,
    tags: metaTags.value.trim(),
    description: metaDesc.value.trim(),
    album: album.value,
    visibility: showPublic.value ? 'public' : 'private',
    dims: JSON.stringify([{ w: it.width || 0, h: it.height || 0 }]),
  }
}

async function uploadOne(it, idx, total, q, signal) {
  it.error = ''
  it.progress = 0

  /* 仅首次上传时压缩；重试时复用已压好的文件 */
  if (!it.sent) {
    it.status = 'compressing'
    uploadState.value = total > 1
      ? `正在压缩 ${idx + 1} / ${total}…`
      : '正在压缩…'

    let out = null
    try {
      out = await compressImage(it.file, q)
    } catch {
      out = null
    }
    if (signal && signal.aborted) {
      it.status = 'ready'
      return 'aborted'
    }
    if (out) {
      it.sent = out.file
      it.sentSize = out.blob.size
      it.width = out.width
      it.height = out.height
    } else {
      it.sent = it.file
      it.sentSize = it.file.size
    }

    /* 顺手压一张 480px WebP 缩略图，图墙加载速度大幅提升 */
    try {
      it.thumb = await makeThumbnail(it.sent || it.file, it.sentSize)
    } catch {
      it.thumb = null
    }
    if (signal && signal.aborted) {
      it.status = 'ready'
      return 'aborted'
    }
  }

  it.status = 'uploading'
  const meta = buildItemMeta(it, idx, total)

  try {
    await Api.upload(
      [it.sent || it.file],
      meta,
      (pct) => {
        it.progress = Math.min(100, Math.round(pct))
        uploadState.value = total > 1
          ? `上传中 ${idx + 1} / ${total}（${it.progress}%）`
          : `上传中… ${it.progress}%`
      },
      {
        signal,
        timeout: UPLOAD_TIMEOUT_MS,
        thumbs: it.thumb ? [it.thumb] : [],
      },
    )
    it.status = 'done'
    it.progress = 100
    it.error = ''
    return 'done'
  } catch (e) {
    if (e && e.aborted) {
      it.status = 'ready'
      it.progress = 0
      it.error = '已取消'
      return 'aborted'
    }
    it.status = 'error'
    it.error = (e && e.message) || '上传失败'
    return 'error'
  }
}

function cancelUpload() {
  if (!uploading.value || !abortCtrl) return
  abortCtrl.abort()
  uploadState.value = '正在取消…'
}

async function runBatch(targets) {
  if (uploading.value || !targets.length) return

  if (!configured.value) {
    toast('未填写口令，先做本地预览', 'info')
    localOnly(targets)
    return
  }

  uploading.value = true
  abortCtrl = new AbortController()
  const signal = abortCtrl.signal
  const q = (parseInt(quality.value, 10) || 82) / 100

  let okCount = 0
  let failCount = 0
  let aborted = false

  try {
    for (let i = 0; i < targets.length; i++) {
      if (signal.aborted) {
        aborted = true
        break
      }
      const res = await uploadOne(targets[i], i, targets.length, q, signal)
      if (res === 'done') okCount++
      else if (res === 'error') failCount++
      else if (res === 'aborted') {
        aborted = true
        break
      }
    }

    if (aborted) {
      uploadState.value = okCount
        ? `已取消（此前已入库 ${okCount} 张）`
        : '已取消上传'
      toast(uploadState.value, 'info')
    } else if (failCount === 0) {
      uploadState.value = `完成：${okCount} 张已入库`
      toast(`上传成功，共 ${okCount} 张`, 'success')
      metaTitle.value = ''
      metaTags.value = ''
      metaDesc.value = ''
    } else {
      uploadState.value = `已入库 ${okCount} 张，失败 ${failCount} 张`
      toast(`完成 ${okCount} 张，失败 ${failCount} 张，可单独重试`, 'error')
    }
  } finally {
    uploading.value = false
    abortCtrl = null
  }
}

async function startUpload() {
  if (uploading.value) return
  if (!queue.value.length) {
    toast('先选择要上传的图片吧', 'error')
    return
  }
  const targets = queue.value.filter((it) => it.status !== 'done')
  if (!targets.length) {
    toast('队列中的图片已全部上传', 'info')
    return
  }
  await runBatch(targets)
}

async function retryItem(i) {
  if (uploading.value) return
  const it = queue.value[i]
  if (!it || it.status === 'done') return
  await runBatch([it])
}

/** 没配后端时的本地模式：存进 localStorage，保留本次会话内 blob 地址不提前销毁 */
function localOnly(targets) {
  const list = targets && targets.length ? targets : queue.value.filter((it) => it.status !== 'done')
  if (!list.length) return
  const items = Store.get('wall.items', [])
  const rawTags = metaTags.value.trim()
  const tags = rawTags
    ? rawTags.split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    : []
  const baseName = metaTitle.value.trim()

  list.forEach((it, i) => {
    it.status = 'done'
    it.progress = 100
    it.keepBlob = true
    items.push({
      name: baseName
        ? list.length > 1 ? baseName + ' ' + (i + 1) : baseName
        : it.file.name,
      src: it.url,
      tags,
      desc: metaDesc.value.trim(),
      album: album.value,
      size: it.file.size,
      ts: Date.now(),
    })
  })
  Store.set('wall.items', items)
  uploadState.value = '本地预览：已记录 ' + list.length + ' 张（未上传）'
  toast('已记录到本地预览（刷新页面后失效）', 'info')
}

/* ---------------- 清理 ---------------- */
onBeforeUnmount(() => {
  if (abortCtrl) abortCtrl.abort()
  queue.value.forEach((it) => {
    if (!it.keepBlob) URL.revokeObjectURL(it.url)
  })
})
</script>

<template>
  <div>
    <header class="page-head">
      <div class="page-head__main">
        <div class="page-head__crumb">
          <span class="page-head__badge"><AppIcon name="upload" :size="13" /></span>
          <span>/upload</span>
        </div>
        <h2 class="page-head__title">上传</h2>
      </div>
      <span class="page-head__en">Upload</span>
    </header>

    <!-- 模式提示 -->
    <div v-if="!configured" class="notice notice--warn">
      尚未登录，当前仅本地预览。到「设置 → 站点权限」登录后即可上传。
    </div>

    <!-- 图片 / 音频 切换 -->
    <div class="seg" style="margin-bottom:14px">
      <button type="button" :class="{ 'is-active': mode === 'image' }" @click="mode = 'image'">图片</button>
      <button type="button" :class="{ 'is-active': mode === 'audio' }" @click="mode = 'audio'">音频</button>
    </div>

    <AudioUpload v-if="mode === 'audio'" />

    <div v-if="mode === 'image'" class="upload-layout">
      <!-- ============ 左栏：选图 + 队列 ============ -->
      <div>
        <section class="card">
          <div class="card__head">
            <span class="card__title">选择图片</span>
            <span class="card__hint">PNG / JPG / WebP / GIF · 单张 ≤ 25MB</span>
          </div>
          <div class="card__body">
            <div
              ref="dropzone"
              class="dropzone"
              :class="{ 'is-over': overZone }"
              @click="pickFiles"
              @dragenter.prevent="overZone = true"
              @dragover.prevent="overZone = true"
              @dragleave.prevent="overZone = false"
              @drop.prevent="onDrop"
            >
              <div class="dropzone__ico">⬆</div>
              <div class="dropzone__title">点击或拖拽图片到这里</div>
              <div class="dropzone__hint">支持多选，上传前自动压缩</div>
              <input
                ref="fileInput"
                type="file"
                accept="image/*"
                multiple
                hidden
                @change="onFileChange"
              >
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card__head">
            <div class="queue-head__title">
              <span class="card__title">上传队列</span>
              <span v-if="queue.length" class="card__hint">{{ queue.length }} 项</span>
            </div>
            <div class="queue-head__actions">
              <button class="btn btn--sm" type="button" :disabled="uploading" @click="pickFiles">
                添加
              </button>
              <button
                v-if="queue.length"
                class="btn btn--sm btn--ghost"
                type="button"
                :disabled="uploading"
                @click="clearQueue"
              >
                清空
              </button>
            </div>
          </div>
          <div class="card__body card__body--flush">
            <div class="filelist">
              <div v-if="!queue.length" class="fileitem">
                <div class="fileitem__thumb" />
                <div class="fileitem__main">
                  <div class="fileitem__name muted">未选择文件</div>
                </div>
              </div>

              <div v-for="(it, i) in queue" :key="it.url" class="fileitem">
                <img class="fileitem__thumb" :src="it.url" alt="">
                <div class="fileitem__main">
                  <div class="fileitem__name">{{ it.file.name }}</div>
                  <div class="fileitem__sub">
                    {{ dimText(it) }}{{ sizeText(it) }}
                    <span v-if="it.error" style="color:var(--danger)"> · {{ it.error }}</span>
                  </div>
                  <div
                    v-if="it.status === 'uploading' || it.status === 'done'"
                    class="progress"
                  >
                    <div class="progress__bar" :style="{ width: it.progress + '%' }" />
                  </div>
                </div>

                <span class="tag" :class="{ 'tag--accent': it.status === 'done' }">
                  {{ statusLabel(it) }}
                </span>

                <button
                  v-if="it.status === 'error'"
                  class="icon-btn icon-btn--sm"
                  type="button"
                  title="重试"
                  :disabled="uploading"
                  @click="retryItem(i)"
                >
                  <AppIcon name="refresh" :size="14" />
                </button>

                <button
                  class="icon-btn icon-btn--sm"
                  type="button"
                  title="移除"
                  :disabled="uploading"
                  @click="removeAt(i)"
                >
                  <AppIcon name="close" :size="15" />
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      <!-- ============ 右栏：信息 + 发布与提交 ============ -->
      <div>
        <section class="card">
          <div class="card__head"><span class="card__title">图片信息</span></div>
          <div class="card__body stack">
            <label class="field">
              <span class="field__label">标题</span>
              <input v-model="metaTitle" class="input" type="text" placeholder="留空则使用文件名">
            </label>

            <label class="field">
              <span class="field__label">标签（逗号分隔）</span>
              <input v-model="metaTags" class="input" type="text" placeholder="日常, 风景, 2026">
            </label>

            <label class="field">
              <span class="field__label">描述</span>
              <textarea v-model="metaDesc" class="textarea" placeholder="拍摄地点、心情或备注……" />
            </label>

            <label class="field">
              <span class="field__label">相册 / 分类</span>
              <select v-model="album" class="select">
                <option v-for="a in ALBUMS" :key="a" :value="a">{{ a }}</option>
              </select>
            </label>
          </div>
        </section>

        <section class="card">
          <div class="card__head"><span class="card__title">发布选项</span></div>

          <div class="row">
            <div class="row__main">
              <div class="row__label">公开可见</div>
            </div>
            <div class="row__ctrl">
              <label class="switch">
                <input v-model="showPublic" type="checkbox">
                <span class="switch__track" />
              </label>
            </div>
          </div>

          <div class="row">
            <div class="row__main">
              <div class="row__label">压缩质量</div>
            </div>
            <div class="row__ctrl quality-ctrl">
              <input v-model.number="quality" class="quality-range" type="range" min="1" max="100">
              <span class="quality-val">{{ quality }}</span>
            </div>
          </div>

          <div class="upload-submit">
            <div class="upload-submit__btns">
              <button
                class="btn btn--primary btn--block"
                type="button"
                :disabled="uploading || !pendingCount"
                @click="startUpload"
              >
                {{
                  uploading
                    ? '处理中…'
                    : failedCount && pendingCount === failedCount
                      ? `重试失败项（${failedCount}）`
                      : pendingCount
                        ? `开始上传（${pendingCount}）`
                        : '开始上传'
                }}
              </button>
              <button v-if="uploading" class="btn btn--ghost" type="button" @click="cancelUpload">
                取消
              </button>
            </div>
            <div v-if="uploadState" class="upload-submit__state">{{ uploadState }}</div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
.queue-head__title {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.queue-head__actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.quality-ctrl {
  flex: 0 1 190px;
  min-width: 0;
}

.quality-range {
  flex: 1 1 110px;
  min-width: 72px;
  max-width: 140px;
}

.quality-val {
  font-family: var(--mono);
  font-size: 12px;
  color: var(--muted);
  min-width: 26px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.upload-submit {
  padding: 16px 20px 18px;
  border-top: 1px solid var(--line-soft);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.upload-submit__btns {
  display: flex;
  align-items: center;
  gap: 8px;
}

.upload-submit__state {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--muted);
}
</style>
