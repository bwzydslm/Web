---
id: "a4780d40-f0de-433c-874f-6637d746fb24"
title: "Amoyba 个人站 Web 前端 UI 重构：已确认方向与交接要点"
description: "记录 Amoyba 小屋前端 UI 重构的已确认定位、视觉方向、保留范围、待确认问题和 Antigravity 交接草案；当前仅讨论，尚未实施。"
status: "active"
created_at: "2026-12-26T13:36:04.449Z"
updated_at: "2026-12-26T13:36:04.449Z"
content_hash: "d94abdf2bafa43a09ca98ab72d6063154cf05f062e7a66c40330d26d8bfbc6e8"
source_paths:
  - "README.md"
  - "HANDOFF.md"
  - "src/style.css"
  - "src/config.js"
  - "src/components/NowPlaying.vue"
  - "src/views/MusicView.vue"
session_ids:
  - "mnemon-review-v1-7b4643d5-8b2e-4623-8348-de5ca435df7b"
memory_body_ids:
  []
---

# Amoyba 个人站 Web 前端 UI 重构：已确认方向与交接要点

> 状态（2026-12-26）：仅方向讨论，尚未动工。以下区分用户已确认的方向、助手提出的待确认项和交接草案，避免把草案当作用户决定。

## 项目背景

- 项目为个人网站「Amoyba的小屋」，技术栈为 Vite + Vue 3 + Vue Router（SPA）与 Cloudflare Pages Functions + D1 + R2；现有首页、图墙、音乐、上传、设置、留言板页面。参见项目 `README.md`、`src/config.js`、`src/router.js`、`src/style.css`。
- 现有界面为暗色配紫色强调、侧边栏布局，带黑胶唱片等特色；可调整的样式入口包括 `src/style.css` 的 `:root` 与主题变量、`src/components/NowPlaying.vue` 及 `src/views/MusicView.vue`。

## 用户已确认的方向

- **定位**：采用个人展示页与个人作品/内容仓库两项；图墙、音乐、留言等内容是主体。
- **视觉参照**：可借鉴 [chimneys.ai](https://chimneys.ai) 的个人站；米白色背板、半透明玻璃质感 UI，字体使用 MiSans 与 LanTing。
- **保留侧边栏**，保留现有功能与现有架构，不借 UI 重构更换框架或改造后端。
- **动效**目前不考虑，以后再说。
- **协作方式**：后续计划用 TaskBridge 插件与 Gemini 协作，并由用户带到 Antigravity 交接；当前只讨论，尚未授权实施。

## 开工前待确认（助手提问，用户未答）

1. LanTing 具体字族及授权字体文件；未确认前拟用 CSS 变量与系统字体兜底。
2. 深色主题保留还是仅米白浅色；若要保留，是否以同一视觉语言适配。
3. 强调色保留紫色还是改暖色/朱红系。
4. 玻璃质感覆盖整套外壳（侧栏、顶栏、卡片）还是仅卡片/弹层；不支持 `backdrop-filter` 的降级方案。
5. 是否允许新增前端依赖；助手建议继续手写 CSS、不引入 Tailwind/组件库。
6. 移动端侧栏是否改抽屉或底部栏。
7. 性能取舍、旧浏览器兼容、先出多个风格方案还是直接完整实现等未定。

## Antigravity 交接草案（助手输出，供后续确认）

- 范围限前端视觉/UI；先给设计 token（颜色、圆角、阴影、玻璃透明度、字体栈）、组件清单、逐页计划和风险，经用户确认再大改。
- 保留跨页播放的自定义侧栏播放器、本地歌单、网易云在线搜索/播放/歌词、黑胶与歌词切换、图墙灯箱、上传、设置、留言板和搜索。
- 草案提议不改后端目录与数据契约，不回退工作区未提交改动；不擅自 push 或改 git 历史，不写真实凭据。这些是草案保护性约束，实施前宜再确认。
- 草案提示公开 `_headers` 的 CSP 较严格，新增外部字体/CDN/图片域名时需同步处理并验证构建；本地验证包括 `npm.cmd run build` 与各路由、功能、移动端、CSP 回归。具体环境坑以 `HANDOFF.md` 与届时工作区为准。
- 交接目的是减少后续重复澄清；任何未确认的视觉细节不应被下游当作定稿。
