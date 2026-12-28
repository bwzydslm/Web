<script setup>
/* ============================================================================
 *  SettingsView.vue —— 设置页（从 page-settings.js 迁移）
 *
 *  三类内容：
 *    1. 外观 / 图片墙 / 上传 / 其他 —— 纯本地偏好，改完立即生效并持久化
 *    2. 「？？？」口令门 —— 走真后端校验（POST /api/auth/check）
 *    3. 服务端/API + 数据管理 —— 验证通过后才显示
 * ==========================================================================*/

import { computed, onMounted, ref, watch } from 'vue'
import AppIcon from '../components/AppIcon.vue'
import config from '../config'
import Api from '../lib/api'
import { Store } from '../lib/store'
import { useSetting } from '../lib/prefs'
import {
  GRAPHITE_PRESETS,
  applyAccent,
  normalizeAccent,
  setThemePref,
  themePref,
} from '../lib/theme'
import { toast } from '../lib/toast'

/* ---------------- 外观 ---------------- */
const accent = useSetting('theme.accent', config.theme.accent)
const accent2 = useSetting('theme.accent2', config.theme.accent2)
const collapsed = useSetting('ui.sidebarCollapsed', false)
const cardShadow = useSetting('ui.glow', true)

watch([accent, accent2], () => applyAccent())
watch(
  collapsed,
  (v) => document.documentElement.classList.toggle('sidebar-collapsed', !!v),
  { immediate: true },
)

const activePreset = computed(() => normalizeAccent(accent.value))

function pickPreset(preset) {
  accent.value = preset.accent
  accent2.value = preset.accent2
  applyAccent()
  toast('强调色已更新', 'success')
}

const themeMode = computed({
  get: () => themePref.value,
  set: (v) => setThemePref(v),
})

/* ---------------- 图片墙 ---------------- */
const columns = useSetting('wall.columns', '4')
const showMeta = useSetting('wall.showMeta', true)
const wallLightbox = useSetting('wall.lightbox', true)
const wallSort = useSetting('wall.sort', 'new')

const COLUMN_OPTIONS = ['2', '3', '4', '5']

/* ---------------- 上传 ---------------- */
const uploadAlbum = useSetting('upload.album', '未分类')

const ALBUMS = ['未分类', '日常', '风景', '截图', '其他']

/* ---------------- 其他 ---------------- */
const rememberScroll = useSetting('ui.rememberScroll', false)
const showFooter = useSetting('ui.showFooter', true)

/* ---------------- 服务端 / API ---------------- */
const apiBase = ref('')
const apiToken = ref('')
const apiStatus = ref('')

/* 粘贴口令时的隐形陷阱，这两个肉眼几乎看不出来：
   · 从别处复制常把 "Bearer " 前缀一起带进来 → 发出去成了 "Bearer Bearer xxx"
   · 密码管理器/面板可能带首尾空格或换行
   统一在这里清掉，服务端那边也做了同样的兜底。 */
function normalizeToken(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^bearer\s+/i, '').trim()
}

/* 仍然可能有问题的输入：全角字符（中文输入法打的）、中间夹空格 */
const tokenWarning = computed(() => {
  const v = String(apiToken.value || '')
  if (!v) return ''
  if (/[\u3000-\u303f\uff01-\uff60]/.test(v)) return '⚠ 口令里有全角字符，可能是中文输入法打出来的'
  if (/\s/.test(v.trim())) return '⚠ 口令中间有空格'
  return ''
})

function paintApiStatus() {
  const c = Api.conf()
  apiBase.value = c.base
  apiToken.value = c.token
  apiStatus.value = c.token ? '尚未验证' : '未填写口令'
}

const testing = ref(false)

async function testConnection() {
  Api.save({ base: apiBase.value.trim(), token: normalizeToken(apiToken.value) })
  testing.value = true
  apiStatus.value = '正在检测…'
  try {
    const health = await Api.health()
    const check = await Api.check()
    const issues = []
    if (health.db !== 'ok') issues.push('数据库异常')
    if (health.bucket !== 'ok') issues.push('存储未配置')
    if (!check.ok) issues.push('口令未通过验证')
    apiStatus.value = issues.length ? issues.join(' · ') : '连接正常'
    toast('连接成功', 'success')
  } catch (e) {
    apiStatus.value = '连接失败：' + e.message
    toast('连接失败：' + e.message, 'error')
  } finally {
    testing.value = false
  }
}

function saveApi() {
  const token = normalizeToken(apiToken.value)
  Api.save({ base: apiBase.value.trim(), token })
  apiToken.value = token
  toast('已保存服务端配置', 'success')
  paintApiStatus()
}

/* ---------------- 口令门 ---------------- */
const UNLOCK_KEY = 'izakaya.unlocked'
const unlocked = ref(false)
const gateInput = ref('')
const gateStatus = ref('')
const verifying = ref(false)
const hasSavedToken = ref(false)

function isUnlocked() {
  try { return sessionStorage.getItem(UNLOCK_KEY) === '1' } catch { return false }
}

function setUnlocked(on) {
  try {
    if (on) sessionStorage.setItem(UNLOCK_KEY, '1')
    else sessionStorage.removeItem(UNLOCK_KEY)
  } catch { /* ignore */ }
}

async function verifyToken(rawToken) {
  const value = normalizeToken(rawToken)
  if (!value) { gateStatus.value = '请输入口令'; return }

  verifying.value = true
  gateStatus.value = '验证中…'
  try {
    const res = await fetch(Api.url('/api/auth/check'), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + value },
    })

    if (res.ok) {
      Api.save({ token: value })
      setUnlocked(true)
      unlocked.value = true
      hasSavedToken.value = true
      gateInput.value = ''
      gateStatus.value = ''
      paintApiStatus()
      toast('已验证', 'success')
    } else if (res.status === 401) {
      gateStatus.value = '口令不正确'
    } else {
      gateStatus.value = '验证失败（HTTP ' + res.status + '）'
    }
  } catch (e) {
    gateStatus.value = '网络错误：' + e.message
  } finally {
    verifying.value = false
  }
}

function tryUnlock() {
  return verifyToken(gateInput.value)
}

function tryUnlockSaved() {
  const saved = Api.conf().token
  if (!saved) { gateStatus.value = '本机尚未保存口令'; return }
  return verifyToken(saved)
}

function lock() {
  setUnlocked(false)
  unlocked.value = false
  hasSavedToken.value = Api.isConfigured()
  toast('已锁定', 'info')
}

/* ---------------- 数据管理 ---------------- */
/** 导出/展示前把口令打码 —— 明文不该出现在文件里 */
function safeStoreAll() {
  const data = Store.all()
  if (data.server && typeof data.server === 'object') {
    data.server = Object.assign({}, data.server, {
      token: data.server.token ? '***' : '',
    })
  }
  return data
}

function viewData() {
  const data = safeStoreAll()
  const keys = Object.keys(data)
  if (!keys.length) { toast('本地还没有任何设置', 'info'); return }
  const lines = keys.map((k) => k + ' = ' + JSON.stringify(data[k])).join('\n')
  alert('已保存的设置（' + keys.length + ' 项）：\n\n' + lines)
}

function resetAll() {
  if (!confirm('确定恢复默认设置吗？图片记录不会被删除。')) return
  Store.clear()
  toast('已恢复默认，正在刷新…', 'success')
  setTimeout(() => location.reload(), 600)
}

function exportSettings() {
  const blob = new Blob([JSON.stringify(safeStoreAll(), null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'site-settings.json'
  a.click()
  URL.revokeObjectURL(a.href)
  toast('设置已导出', 'success')
}

const importInput = ref(null)

function pickImport() {
  importInput.value?.click()
}

function onImportChange(e) {
  const file = e.target.files && e.target.files[0]
  if (!file) return
  const reader = new FileReader()
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result)
      Object.keys(data).forEach((k) => Store.set(k, data[k]))
      toast('导入成功，正在刷新…', 'success')
      setTimeout(() => location.reload(), 600)
    } catch {
      toast('文件不是合法 JSON', 'error')
    }
  }
  reader.readAsText(file)
  e.target.value = ''
}

/* ---------------- 生命周期 ---------------- */
onMounted(() => {
  unlocked.value = isUnlocked()
  hasSavedToken.value = Api.isConfigured()
  paintApiStatus()
})
</script>

<template>
  <div>
    <header class="page-head">
      <div class="page-head__main">
        <div class="page-head__crumb">
          <span class="page-head__badge"><AppIcon name="settings" :size="13" /></span>
          <span>/settings</span>
        </div>
        <h2 class="page-head__title">设置</h2>
      </div>
      <span class="page-head__en">Settings</span>
    </header>

    <!-- ================= 外观 ================= -->
    <section class="card">
      <div class="card__head"><span class="card__title">外观</span></div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">主题</div>
        </div>
        <div class="row__ctrl">
          <div class="seg" role="group" aria-label="主题">
            <button
              type="button"
              :class="{ 'is-active': themeMode === 'light' }"
              :aria-pressed="themeMode === 'light'"
              @click="themeMode = 'light'"
            >
              <AppIcon name="sun" :size="13" />浅色
            </button>
            <button
              type="button"
              :class="{ 'is-active': themeMode === 'eyecare' }"
              :aria-pressed="themeMode === 'eyecare'"
              @click="themeMode = 'eyecare'"
            >
              <AppIcon name="moon" :size="13" />护眼
            </button>
          </div>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">强调色</div>
        </div>
        <div class="row__ctrl">
          <div class="accent-picker" role="group" aria-label="强调色预设">
            <button
              v-for="p in GRAPHITE_PRESETS"
              :key="p.accent"
              class="btn btn--sm accent-preset"
              :class="{ 'is-active': activePreset === p.accent }"
              type="button"
              :title="p.label + ' ' + p.accent"
              :aria-pressed="activePreset === p.accent"
              @click="pickPreset(p)"
            >
              <span class="accent-swatch" :style="{ background: p.accent }" />{{ p.label }}
            </button>
          </div>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">默认收起侧边栏</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="collapsed" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">卡片柔和阴影</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="cardShadow" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>
    </section>

    <!-- ================= 图片墙 ================= -->
    <section class="card">
      <div class="card__head"><span class="card__title">图片墙</span></div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">每行列数</div>
        </div>
        <div class="row__ctrl">
          <div class="seg">
            <button
              v-for="n in COLUMN_OPTIONS"
              :key="n"
              type="button"
              :class="{ 'is-active': String(columns) === n }"
              @click="columns = n"
            >{{ n }}</button>
          </div>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">显示图片说明</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="showMeta" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">点击打开灯箱</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="wallLightbox" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">图片排序</div>
        </div>
        <div class="row__ctrl">
          <select v-model="wallSort" class="select" style="width:auto">
            <option value="new">最新上传</option>
            <option value="old">最早上传</option>
            <option value="name">按名称</option>
          </select>
        </div>
      </div>
    </section>

    <!-- ================= 上传 ================= -->
    <section class="card">
      <div class="card__head"><span class="card__title">上传</span></div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">默认相册</div>
        </div>
        <div class="row__ctrl">
          <select v-model="uploadAlbum" class="select" style="width:auto">
            <option v-for="a in ALBUMS" :key="a" :value="a">{{ a }}</option>
          </select>
        </div>
      </div>
    </section>

    <!-- ================= 其他 ================= -->
    <section class="card">
      <div class="card__head"><span class="card__title">其他</span></div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">记住滚动位置</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="rememberScroll" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">显示页脚</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="showFooter" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">数据统计</div>
          <div class="row__desc">查看本地保存的设置</div>
        </div>
        <div class="row__ctrl">
          <button class="btn" type="button" @click="viewData">查看统计</button>
        </div>
      </div>
    </section>

    <!-- ================= 站点权限（口令门） ================= -->
    <section v-if="!unlocked" class="card">
      <div class="card__head">
        <span class="card__title">站点权限</span>
        <span class="card__hint">已锁定</span>
      </div>

      <div class="row row--stack-sm">
        <div class="row__main">
          <div class="row__label">口令验证</div>
          <div v-if="gateStatus" class="row__desc gate-status">{{ gateStatus }}</div>
          <div v-else-if="hasSavedToken" class="row__desc">本机已保存口令，验证后展开管理项</div>
        </div>
        <div class="row__ctrl gate-ctrl">
          <input
            v-model="gateInput"
            class="input gate-input"
            type="password"
            autocomplete="off"
            placeholder="输入站点口令"
            @keydown.enter="tryUnlock"
          >
          <button class="btn btn--primary" type="button" :disabled="verifying" @click="tryUnlock">
            {{ verifying ? '验证中…' : '验证' }}
          </button>
          <button
            v-if="hasSavedToken && !gateInput"
            class="btn"
            type="button"
            :disabled="verifying"
            @click="tryUnlockSaved"
          >
            使用已存口令
          </button>
        </div>
      </div>
    </section>

    <!-- ================= 验证通过后 ================= -->
    <template v-if="unlocked">
      <section class="card">
        <div class="card__head">
          <span class="card__title">服务端 / API</span>
          <button class="btn btn--sm btn--ghost" type="button" @click="lock">锁定</button>
        </div>

        <div class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">API 地址</div>
            <div class="row__desc">留空使用本站地址</div>
          </div>
          <div class="row__ctrl row__ctrl--field">
            <input v-model="apiBase" class="input" type="text" placeholder="留空使用本站地址">
          </div>
        </div>

        <div class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">站点口令</div>
            <div class="row__desc">只保存在本机浏览器</div>
          </div>
          <div class="row__ctrl row__ctrl--field">
            <input v-model="apiToken" class="input" type="password" placeholder="输入站点口令">
            <div v-if="tokenWarning" class="field-warn">{{ tokenWarning }}</div>
          </div>
        </div>

        <div class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">连接状态</div>
            <div class="row__desc">{{ apiStatus }}</div>
          </div>
          <div class="row__ctrl">
            <button class="btn" type="button" :disabled="testing" @click="testConnection">
              {{ testing ? '检测中…' : '测试连接' }}
            </button>
            <button class="btn btn--primary" type="button" @click="saveApi">保存</button>
          </div>
        </div>

        <div class="row">
          <div class="row__main">
            <div class="row__label">后端体检</div>
          </div>
          <div class="row__ctrl">
            <a class="btn" href="/api/health" target="_blank" rel="noopener">打开 /api/health</a>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card__head"><span class="card__title">数据管理</span></div>

        <div class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">配置备份</div>
            <div class="row__desc">导出或导入 JSON 配置（口令自动打码）</div>
          </div>
          <div class="row__ctrl">
            <button class="btn" type="button" @click="exportSettings">导出设置</button>
            <button class="btn" type="button" @click="pickImport">导入设置</button>
            <input ref="importInput" type="file" accept="application/json" hidden @change="onImportChange">
          </div>
        </div>

        <div class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">恢复默认</div>
            <div class="row__desc">重置本机偏好，不会删除云端图片</div>
          </div>
          <div class="row__ctrl">
            <button class="btn btn--ghost" type="button" @click="resetAll">
              <AppIcon name="refresh" :size="15" /> 恢复默认设置
            </button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.accent-picker {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.accent-preset {
  gap: 6px;
  padding: 0 12px;
}

.accent-swatch {
  width: 12px;
  height: 12px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--accent-line);
}

.accent-preset.is-active,
.accent-preset.is-active:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}

.gate-ctrl {
  flex: 1 1 260px;
  max-width: 440px;
  justify-content: flex-end;
  flex-wrap: wrap;
}

.gate-input {
  flex: 1 1 180px;
  min-width: 0;
}

.gate-status {
  color: var(--text-2);
}

.row__ctrl--field {
  flex: 1 1 240px;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
}

.field-warn {
  font-size: 12px;
  line-height: 1.5;
  color: var(--danger);
}

@media (max-width: 720px) {
  .row--stack-sm {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .row--stack-sm .row__ctrl,
  .gate-ctrl,
  .row__ctrl--field {
    flex: none;
    max-width: none;
    width: 100%;
    justify-content: flex-start;
  }
}
</style>
