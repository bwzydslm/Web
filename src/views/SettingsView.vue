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
import petConfig, { requestMotionPermission, resetPetPrefs, usePetPrefs } from '../config/pet'
import Api, { authState } from '../lib/api'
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

/* ---------------- 桌面精灵 ---------------- */
const pet = usePetPrefs()
const PET_SCALES = [
  { label: '小', value: '0.8' },
  { label: '标准', value: '1' },
  { label: '大', value: '1.25' },
]

function resetPetPos() {
  window.dispatchEvent(new CustomEvent('pet:reset-pos'))
  toast('已召唤回默认位置', 'info')
}

function restorePetDefaults() {
  resetPetPrefs(pet)
  window.dispatchEvent(new CustomEvent('pet:reset-pos'))
  toast('桌面精灵参数已恢复默认', 'success')
}

async function onMotionToggle(e) {
  const checked = !!(e.target && e.target.checked)
  if (!checked) {
    pet.motion.value = false
    return
  }
  const ok = await requestMotionPermission()
  if (!ok) {
    pet.motion.value = false
    toast('未获得设备运动权限', 'error')
    return
  }
  pet.motion.value = true
}

/* ---------------- 其他 ---------------- */
const rememberScroll = useSetting('ui.rememberScroll', false)
const showFooter = useSetting('ui.showFooter', true)

/* ---------------- 服务端 / API ---------------- */
const apiBase = ref('')
const apiStatus = ref('')

/* 粘贴口令时的隐形陷阱：多余 Bearer 前缀、首尾空格/换行 */
function normalizeToken(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^bearer\s+/i, '').trim()
}

/* 仍然可能有问题的输入：全角字符（中文输入法打的）、中间夹空格 */
const tokenWarning = computed(() => {
  const v = String(gateInput.value || '')
  if (!v) return ''
  if (/[\u3000-\u303f\uff01-\uff60]/.test(v)) return '⚠ 口令里有全角字符，可能是中文输入法打出来的'
  if (/\s/.test(v.trim())) return '⚠ 口令中间有空格'
  return ''
})

function paintApiStatus() {
  const c = Api.conf()
  apiBase.value = c.base
  apiStatus.value = authState.value ? '已通过安全会话登录' : '未登录'
}

const testing = ref(false)

async function testConnection() {
  Api.save({ base: apiBase.value.trim() })
  testing.value = true
  apiStatus.value = '正在检测…'
  try {
    const health = await Api.health()
    const check = await Api.check()
    const issues = []
    if (health.db !== 'ok') issues.push('数据库异常')
    if (health.bucket !== 'ok') issues.push('存储未配置')
    if (!check.ok) issues.push('会话未通过验证')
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
  Api.save({ base: apiBase.value.trim() })
  toast('已保存 API 地址', 'success')
  paintApiStatus()
}

/* ---------------- 站点权限（HttpOnly 会话登录 / 退出） ---------------- */
const unlocked = authState
const gateInput = ref('')
const gateStatus = ref('')
const verifying = ref(false)

async function tryUnlock() {
  const value = normalizeToken(gateInput.value)
  if (!value) { gateStatus.value = '请输入口令'; return }

  verifying.value = true
  gateStatus.value = '验证中…'
  try {
    await Api.login(value)
    gateInput.value = ''
    gateStatus.value = ''
    paintApiStatus()
    toast('登录成功（7 天有效）', 'success')
  } catch (e) {
    gateStatus.value = (e && e.message) || '登录失败'
  } finally {
    verifying.value = false
  }
}

async function lock() {
  await Api.logout()
  paintApiStatus()
  toast('已退出登录', 'info')
}

/* ---------------- 数据管理 ---------------- */
function safeStoreAll() {
  return Store.all()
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
onMounted(async () => {
  await Api.refreshAuth()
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

    <!-- ================= 桌面精灵 ================= -->
    <section class="card">
      <div class="card__head">
        <span class="card__title">桌面精灵 · {{ petConfig.name }}</span>
        <div v-if="pet.enabled.value" class="pet-head-acts">
          <button class="btn btn--sm btn--ghost" type="button" @click="resetPetPos">归位</button>
          <button class="btn btn--sm btn--ghost" type="button" @click="restorePetDefaults">恢复默认</button>
        </div>
      </div>

      <div class="row">
        <div class="row__main">
          <div class="row__label">启用桌面精灵</div>
          <div class="row__desc">可拖拽抛投、戳戳互动、自动联动音乐播放</div>
        </div>
        <div class="row__ctrl">
          <label class="switch">
            <input v-model="pet.enabled.value" type="checkbox">
            <span class="switch__track" />
          </label>
        </div>
      </div>

      <template v-if="pet.enabled.value">
        <div class="row">
          <div class="row__main">
            <div class="row__label">精灵尺寸</div>
          </div>
          <div class="row__ctrl">
            <div class="seg" role="group" aria-label="精灵尺寸">
              <button
                v-for="s in PET_SCALES"
                :key="s.value"
                type="button"
                :class="{ 'is-active': String(pet.scale.value) === s.value }"
                @click="pet.scale.value = s.value"
              >{{ s.label }}</button>
            </div>
          </div>
        </div>

        <div class="row">
          <div class="row__main">
            <div class="row__label">气泡台词</div>
            <div class="row__desc">互动、听歌、入睡或撞墙时冒出小气泡</div>
          </div>
          <div class="row__ctrl">
            <label class="switch">
              <input v-model="pet.speech.value" type="checkbox">
              <span class="switch__track" />
            </label>
          </div>
        </div>

        <div class="row">
          <div class="row__main">
            <div class="row__label">重力模拟</div>
            <div class="row__desc">松手自由落体、支持甩手抛投和触底弹跳</div>
          </div>
          <div class="row__ctrl">
            <label class="switch">
              <input v-model="pet.gravity.value" type="checkbox">
              <span class="switch__track" />
            </label>
          </div>
        </div>

        <template v-if="pet.gravity.value">
          <div class="row">
            <div class="row__main">
              <div class="row__label">窗口惯性 / 手机体感</div>
              <div class="row__desc">PC 拖动或缩放窗口产生惯性碰撞；手机倾斜改重力、晃动弹飞</div>
            </div>
            <div class="row__ctrl">
              <label class="switch">
                <input :checked="pet.motion.value" type="checkbox" @change="onMotionToggle">
                <span class="switch__track" />
              </label>
            </div>
          </div>

          <div class="row row--stack-sm">
            <div class="row__main">
              <div class="row__label">重力加速度</div>
            </div>
            <div class="row__ctrl pet-range-ctrl">
              <input v-model.number="pet.gravityAccel.value" class="pet-range" type="range" min="400" max="2600" step="50">
              <span class="pet-range-val">{{ pet.gravityAccel.value }}</span>
            </div>
          </div>

          <div class="row row--stack-sm">
            <div class="row__main">
              <div class="row__label">触底弹跳</div>
            </div>
            <div class="row__ctrl pet-range-ctrl">
              <input v-model.number="pet.bounce.value" class="pet-range" type="range" min="0" max="0.85" step="0.05">
              <span class="pet-range-val">{{ Math.round(Number(pet.bounce.value) * 100) }}%</span>
            </div>
          </div>
        </template>

        <div class="row">
          <div class="row__main">
            <div class="row__label">自由巡游</div>
            <div class="row__desc">{{ pet.gravity.value ? '空闲时贴着屏幕底部左右游走' : '空闲时在屏幕内自由漂浮' }}</div>
          </div>
          <div class="row__ctrl">
            <label class="switch">
              <input v-model="pet.roam.value" type="checkbox">
              <span class="switch__track" />
            </label>
          </div>
        </div>

        <div v-if="pet.roam.value" class="row row--stack-sm">
          <div class="row__main">
            <div class="row__label">游动速度</div>
          </div>
          <div class="row__ctrl pet-range-ctrl">
            <input v-model.number="pet.speed.value" class="pet-range" type="range" min="30" max="150" step="5">
            <span class="pet-range-val">{{ pet.speed.value }}</span>
          </div>
        </div>

        <div class="row">
          <div class="row__main">
            <div class="row__label">静置入睡</div>
          </div>
          <div class="row__ctrl">
            <select v-model="pet.sleepAfterMs.value" class="select" style="width:auto">
              <option value="30000">30 秒</option>
              <option value="60000">1 分钟</option>
              <option value="180000">3 分钟</option>
              <option value="0">永不入睡</option>
            </select>
          </div>
        </div>

        <div class="row">
          <div class="row__main">
            <div class="row__label">反转游动朝向</div>
            <div class="row__desc">更换其他方向的精灵图包时可快速镜像</div>
          </div>
          <div class="row__ctrl">
            <label class="switch">
              <input v-model="pet.flipSwim.value" type="checkbox">
              <span class="switch__track" />
            </label>
          </div>
        </div>
      </template>

      <div class="pet-credit">
        素材来源：lhh010 · BSD 3-Clause License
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

    <!-- ================= 站点权限（HttpOnly 会话登录） ================= -->
    <section v-if="!unlocked" class="card">
      <div class="card__head">
        <span class="card__title">站点权限</span>
        <span class="card__hint">未登录</span>
      </div>

      <div class="row row--stack-sm">
        <div class="row__main">
          <div class="row__label">管理员登录</div>
          <div v-if="gateStatus" class="row__desc gate-status">{{ gateStatus }}</div>
          <div v-else class="row__desc">口令仅用于签发 HttpOnly 会话，不会存入本地存储</div>
        </div>
        <div class="row__ctrl row__ctrl--field">
          <div class="gate-ctrl">
            <input
              v-model="gateInput"
              class="input gate-input"
              type="password"
              autocomplete="current-password"
              placeholder="输入站点口令"
              @keydown.enter="tryUnlock"
            >
            <button class="btn btn--primary" type="button" :disabled="verifying" @click="tryUnlock">
              {{ verifying ? '验证中…' : '登录' }}
            </button>
          </div>
          <div v-if="tokenWarning" class="field-warn">{{ tokenWarning }}</div>
        </div>
      </div>
    </section>

    <!-- ================= 登录后 ================= -->
    <template v-if="unlocked">
      <section class="card">
        <div class="card__head">
          <span class="card__title">服务端 / API</span>
          <button class="btn btn--sm btn--ghost" type="button" @click="lock">退出登录</button>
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
            <div class="row__label">会话状态</div>
            <div class="row__desc">{{ apiStatus }}</div>
          </div>
          <div class="row__ctrl">
            <button class="btn" type="button" :disabled="testing" @click="testConnection">
              {{ testing ? '检测中…' : '测试连接' }}
            </button>
            <button class="btn btn--primary" type="button" @click="saveApi">保存地址</button>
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
            <div class="row__desc">导出或导入 JSON 偏好配置</div>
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
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}

.gate-input {
  flex: 1 1 160px;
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

.pet-head-acts {
  display: flex;
  align-items: center;
  gap: 6px;
}

.pet-range-ctrl {
  flex: 0 1 230px;
  min-width: 0;
}

.pet-range {
  flex: 1 1 130px;
  min-width: 90px;
  max-width: 170px;
}

.pet-range-val {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--muted);
  min-width: 40px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.pet-credit {
  padding: 10px 20px 12px;
  border-top: 1px solid var(--line-soft);
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.03em;
  color: var(--muted);
}

@media (max-width: 720px) {
  .row--stack-sm {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .row--stack-sm .row__ctrl,
  .gate-ctrl,
  .row__ctrl--field,
  .pet-range-ctrl {
    flex: none;
    max-width: none;
    width: 100%;
    justify-content: flex-start;
  }

  .pet-range {
    max-width: none;
  }
}
</style>
