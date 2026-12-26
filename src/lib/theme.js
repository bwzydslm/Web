/* ============================================================================
 *  theme.js —— 主题（浅色 / 护眼）与石墨灰黑强调色
 *
 *  ⚠ 和 src/boot-theme.js 里的判定逻辑必须保持一致，
 *    否则会出现首帧与挂载后主题不一致的闪烁。
 *    仅接受 'light' 与 'eyecare'；旧缓存里的其他值一律归为 'light'。
 * ==========================================================================*/

import { ref } from 'vue'
import { Store } from './store'
import config from '../config'

const root = document.documentElement
const DEFAULT_ACCENT = String(config.theme.accent).toLowerCase()
const DEFAULT_ACCENT_2 = String(config.theme.accent2).toLowerCase()

/** 仅接受 'light' | 'eyecare'，其余任何旧值都归一化为 'light' */
export function normalizeMode(mode) {
  return mode === 'eyecare' ? 'eyecare' : 'light'
}

/** 石墨灰黑强调色预设（与 boot-theme.js 的 ACCENT_PAIRS 保持一致） */
export const GRAPHITE_PRESETS = [
  { id: 'ink', label: '墨黑', accent: '#22211e', accent2: '#46443e' },
  { id: 'charcoal', label: '炭灰', accent: '#34332e', accent2: '#5a574f' },
  { id: 'ash', label: '烟灰', accent: '#4f4c45', accent2: '#6d685f' },
]

/** 非默认预设的规范配色；默认墨黑不写内联变量，交给两档主题的 CSS token */
const ACCENT_PAIRS = Object.freeze({
  '#34332e': '#5a574f',
  '#4f4c45': '#6d685f',
})
const ACCENT_VARS = ['--accent', '--accent-2', '--accent-soft', '--accent-line']

/** 只认石墨色系；旧的紫色或其他自定义强调色都回落到默认墨黑 */
export function normalizeAccent(value) {
  const hex = String(value || '').trim().toLowerCase()
  return hex === DEFAULT_ACCENT || Object.prototype.hasOwnProperty.call(ACCENT_PAIRS, hex)
    ? hex
    : DEFAULT_ACCENT
}

export function hexToRgba(hex, a) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim())
  if (!m) return `rgba(34,33,30,${a})`
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`
}

/* 读缓存时立即归一化；旧值写回，避免刷新后再次出现 */
const rawMode = Store.get('theme.mode', config.theme.defaultMode)
export const themePref = ref(normalizeMode(rawMode))
/** 实际生效的 'light' | 'eyecare' */
export const activeTheme = ref(normalizeMode(root.dataset.theme || themePref.value))
if (rawMode !== themePref.value) Store.set('theme.mode', themePref.value)

export function applyAccent() {
  const raw = Store.get('theme.accent', config.theme.accent)
  const accent = String(raw || '').trim().toLowerCase()
  const s = root.style

  if (accent === DEFAULT_ACCENT) {
    ACCENT_VARS.forEach((name) => s.removeProperty(name))
    Store.set('theme.accent', DEFAULT_ACCENT)
    Store.set('theme.accent2', DEFAULT_ACCENT_2)
    return DEFAULT_ACCENT
  }

  if (Object.prototype.hasOwnProperty.call(ACCENT_PAIRS, accent)) {
    const accent2 = ACCENT_PAIRS[accent]
    s.setProperty('--accent', accent)
    s.setProperty('--accent-2', accent2)
    s.setProperty('--accent-soft', hexToRgba(accent, 0.08))
    s.setProperty('--accent-line', hexToRgba(accent, 0.26))
    Store.set('theme.accent', accent)
    Store.set('theme.accent2', accent2)
    return accent
  }

  /* 旧版紫色或任意非石墨色：清掉缓存，回落到主题自带灰黑 */
  ACCENT_VARS.forEach((name) => s.removeProperty(name))
  Store.remove('theme.accent')
  Store.remove('theme.accent2')
  return DEFAULT_ACCENT
}

export function applyMode(pref) {
  const mode = normalizeMode(pref || themePref.value)
  root.dataset.theme = mode
  activeTheme.value = mode
  return mode
}

export function setThemePref(next) {
  const mode = normalizeMode(next)
  themePref.value = mode
  Store.set('theme.mode', mode)
  applyMode(mode)
}

/** 仅在浅色 / 护眼两档之间切换 */
export function toggleTheme() {
  setThemePref(activeTheme.value === 'eyecare' ? 'light' : 'eyecare')
}

export default {
  themePref,
  activeTheme,
  applyAccent,
  applyMode,
  setThemePref,
  toggleTheme,
  hexToRgba,
  normalizeMode,
  normalizeAccent,
}
