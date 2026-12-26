/* ============================================================================
 *  boot-theme.js —— 首帧初始化（防闪烁）
 *
 *  在 <head> 里同步执行，赶在浏览器画第一帧之前决定三件事：
 *    · 主题档位   → light（暖米白纸感）/ eyecare（护眼暖纸 + 暖黄滤光）
 *    · 侧栏收起态 → 否则每次进入都会「先展开、再收起」
 *    · 强调色     → 仅接受石墨灰黑预设，旧缓存里的其他颜色一律回落到默认
 *
 *  ⚠ 这个文件不会被单独发布：构建时由 vite.config.js 的 inlineBootTheme
 *    插件整段内联进 index.html 的 <head>。
 *    原因：外链会让首屏多一个跨境往返（服务器在 LAX），而它必须同步跑完
 *    才能画第一帧，是最不该排队的一环。
 *    内联后 CSP 依然严格：script-src 里写的是本文件的 sha256（构建期生成）。
 *  ⚠ 这段逻辑必须和 src/lib/theme.js 完全一致：
 *    仅 light / eyecare，其他任何旧值（深色、跟随时间、损坏数据）都归为 light。
 *    默认值与 src/config.js 保持一致：
 *    theme.defaultMode ↔ DEFAULT_MODE，theme.defaultCollapsed ↔ DEFAULT_COLLAPSED
 * ==========================================================================*/
(function () {
  'use strict'

  var DEFAULT_MODE = 'light'
  var DEFAULT_COLLAPSED = false
  var DEFAULT_ACCENT = '#22211e'
  var DEFAULT_ACCENT_2 = '#46443e'

  /* 石墨灰黑强调色预设：仅这两个非默认档允许写内联变量，
     默认墨黑由两档主题的 CSS token 自己决定（护眼档是更暖的 #2c271e）。 */
  var ACCENT_PAIRS = {
    '#34332e': '#5a574f',   // 炭灰
    '#4f4c45': '#6d685f',   // 烟灰
  }
  var ACCENT_VARS = ['--accent', '--accent-2', '--accent-soft', '--accent-line']

  var root = document.documentElement

  function normalizeMode(value) {
    return value === 'eyecare' ? 'eyecare' : 'light'
  }

  function hexToRgba(hex, a) {
    var m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim())
    if (!m) return 'rgba(34,33,30,' + a + ')'
    return 'rgba(' + parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16) + ',' + a + ')'
  }

  function clearAccentVars(style) {
    ACCENT_VARS.forEach(function (name) { style.removeProperty(name) })
  }

  /* ---------------- 1. 主题档位 ---------------- */
  try {
    var saved = JSON.parse(localStorage.getItem('izakaya.theme.mode') || 'null')
    var mode = normalizeMode(saved || DEFAULT_MODE)
    root.dataset.theme = mode
    /* 旧版本存下的其他档位就地归一化，之后刷新也不会再回到旧主题 */
    if (saved !== mode) localStorage.setItem('izakaya.theme.mode', JSON.stringify(mode))
  } catch (e) {
    root.dataset.theme = DEFAULT_MODE
    try { localStorage.setItem('izakaya.theme.mode', JSON.stringify(DEFAULT_MODE)) } catch (e2) {}
  }

  /* ---------------- 2. 侧栏收起态 ---------------- */
  try {
    var c = JSON.parse(localStorage.getItem('izakaya.ui.sidebarCollapsed') || 'null')
    if ((c === null ? DEFAULT_COLLAPSED : c) === true) {
      root.classList.add('sidebar-collapsed')
    }
  } catch (e) {}

  /* ---------------- 3. 强调色（石墨灰黑预设） ----------------
   * 逻辑必须和 src/lib/theme.js 的 applyAccent() 完全一致：
   *   · 默认 #22211e → 不写内联变量，让两档主题自己的 token 生效
   *   · 炭灰 / 烟灰   → 写内联变量（含 --accent-soft / --accent-line）
   *   · 其余旧值      → 删除缓存，回落到主题自带灰黑（避免旧紫色残留）
   * ------------------------------------------------------------------ */
  try {
    var accent = JSON.parse(localStorage.getItem('izakaya.theme.accent') || 'null')
    var hex = typeof accent === 'string' ? accent.trim().toLowerCase() : ''
    var s = root.style
    if (hex === DEFAULT_ACCENT) {
      clearAccentVars(s)
      localStorage.setItem('izakaya.theme.accent', JSON.stringify(DEFAULT_ACCENT))
      localStorage.setItem('izakaya.theme.accent2', JSON.stringify(DEFAULT_ACCENT_2))
    } else if (hex && Object.prototype.hasOwnProperty.call(ACCENT_PAIRS, hex)) {
      var accent2 = ACCENT_PAIRS[hex]
      s.setProperty('--accent', hex)
      s.setProperty('--accent-2', accent2)
      s.setProperty('--accent-soft', hexToRgba(hex, 0.08))
      s.setProperty('--accent-line', hexToRgba(hex, 0.26))
      localStorage.setItem('izakaya.theme.accent', JSON.stringify(hex))
      localStorage.setItem('izakaya.theme.accent2', JSON.stringify(accent2))
    } else if (accent !== null) {
      clearAccentVars(s)
      localStorage.removeItem('izakaya.theme.accent')
      localStorage.removeItem('izakaya.theme.accent2')
    }
  } catch (e) {}
})()
