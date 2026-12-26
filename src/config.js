/* ============================================================================
 *  config.js —— 全站配置（原 site.config.js 的对象部分）
 *
 *  改站名 / 导航 / 页脚 / 主题，基本只动这个文件。
 *  ⚠ 首帧初始化（防闪烁）不在这里，在 src/boot-theme.js（构建时内联）。
 *    如果你把 theme.defaultMode 改成固定值，记得同步改那边。
 * ==========================================================================*/

export default {
  /* ---------- 品牌 / 标题 ---------- */
  brand: {
    name: 'Amoyba的小屋',
    subtitle: '(╹ڡ╹ )',
    logo: '🍟',
    logoImage: '',
    homeUrl: '/',
  },

  /* ---------- 功能开关 ----------
   * false = 该页进入「开发中」：导航显示标记，进入后内容锁定且脚本不初始化。
   */
  features: {
    wall: true,
    upload: true,
  },

  /* ---------- 左侧导航 ---------- */
  nav: [
    { id: 'home',      label: '首页',   en: 'HOME',      icon: 'home',     to: '/' },
    { id: 'wall',      label: '图墙',   en: 'GALLERY',   icon: 'image',    to: '/wall' },
    { id: 'music',     label: '音乐',   en: 'MUSIC',     icon: 'music',    to: '/music' },
    { id: 'guestbook', label: '留言板', en: 'GUESTBOOK', icon: 'message',  to: '/guestbook' },
    { id: 'upload',    label: '上传',   en: 'UPLOAD',    icon: 'upload',   to: '/upload' },
    { id: 'settings',  label: '设置',   en: 'SETTINGS',  icon: 'settings', to: '/settings' },
  ],

  /* ---------- 顶栏右侧按钮 ----------
   * 只放「确定能打开」的链接。这里曾经有两个占位：
   *   · 邮箱是 mailto:you@example.com，点开是发给 example.com 的死信
   *   · GitHub 指向 github.com 首页，不是仓库
   * 两者都会随构建上线，属于访客直接能点到的坏链接，已删除/改正。
   *
   * ⚠ 别把真实邮箱写死在这：config.js 原样进构建产物，等于公开挂在网上。
   *   真要放联系方式，用一个一次性别名，或者直接引导到 /guestbook。
   */
  topbarActions: [
    { label: 'GitHub', icon: 'github', href: 'https://github.com/bwzydslm/Web' },
  ],
  showSearch: true,
  searchPlaceholder: '搜索图墙 / 标签 / 描述…',

  /* ---------- 页脚 ----------
   * 同上，只保留真实存在的链接。Instagram 原本是 href: '#'（点了没反应），已移除；
   * 以后补回来记得写完整地址。
   */
  footer: {
    text: ' Amoyba的小屋',
    note: 'D老师独家赞助',
    /* 《MiSans 字体知识产权许可协议》要求：使用方须在软件中特别注明使用了 MiSans 字体。
       这行是履行该条款，不是装饰 —— 除非换成自有的字体，否则别删。 */
    credit: '字体 MiSans · 小米',
    social: [
      { label: 'GitHub',   icon: 'github',   href: 'https://github.com/bwzydslm' },
      { label: 'Bilibili', icon: 'bilibili', href: 'https://space.bilibili.com/1155182580' },
    ],
  },

  /* ---------- 主题 ---------- */
  theme: {
    accent: '#22211e',        // 石墨墨黑（默认）
    accent2: '#46443e',
    defaultMode: 'light',     // 仅 'light' | 'eyecare'
    defaultCollapsed: false,
  },

  /* ---------- 首页文案 ---------- */
  home: {
    heroTitle: 'o((>ω< ))o',
    heroText:
      '泥嚎 ( •̀ ω •́ )y 祝你今天生活愉快',
    stats: [
      { label: '图片总数', value: '0', unit: '张' },
      { label: '占用空间', value: '0', unit: 'MB' },
      { label: '最近更新', value: '—', unit: '' },
    ],
    quickLinks: [
      { label: '去看图墙', href: '/wall', icon: 'image' },
      { label: '上传新图片', href: '/upload', icon: 'upload' },
      { label: '调整设置', href: '/settings', icon: 'settings' },
    ],
    editable: true,       // true | 'owner' | false
    notice: {
      title: '随手记',
      lines: [
        '欢迎来串门，随便看看。',
        '图片和歌都在这里，慢慢逛。',
      ],
      tags: ['日常', '音乐', '照片'],
    },
  },
}
