---
id: "6acd08df-b04e-4d4f-8bf1-283150d0c9d6"
title: "Amoyba 前端 UI 重构：最终确认方向与交接（2026-12-26）"
description: "Amoyba 小屋 UI 重构的最终用户决定：米白实色、灰黑强调、浅色/护眼黄滤镜、MiSans+小米兰亭，保留功能架构；含 HANDOFF §12 交接入口、未决项与约束。纠正早先含玻璃质感的草案记录 a4780d40。"
status: "active"
created_at: "2026-12-26T13:57:12.326Z"
updated_at: "2026-12-26T13:57:12.326Z"
content_hash: "fa2a52f3b8f18220550f5a04f118e55668bad0c505f9ff2e82680b4af4eb016b"
source_paths:
  - "HANDOFF.md"
  - "README.md"
  - "src/style.css"
  - "src/components/NowPlaying.vue"
  - "ne-relay/functions/_lib/ratelimit.js"
session_ids:
  - "mnemon-review-v1-731b45fb-371a-4af9-87d8-f07ba30ed582"
memory_body_ids:
  []
---

# Amoyba 前端 UI 重构：最终确认方向与交接（2026-12-26）

> 状态：仅方向探讨与文档交接，**尚未开始改代码**。本记录更新并纠正早先文档 `a4780d40-f0de-433c-874f-6637d746fb24` 中已过时的“半透明玻璃质感”“LanTing 待确认”等草案表述；以下才是用户最终决定。

## 最终确认的用户方向

- **定位**：同时采用「个人展示页」与「个人作品/内容仓库」，图墙、音乐、留言等内容是主体。
- **视觉**：借鉴 [chimneys.ai](https://chimneys.ai) 的排版气质与色彩，走暖米白/米白背板、细线边框、克制留白、小号等宽元信息、少量手写/衬线标题点缀。
- **明确不做玻璃质感**：不要毛玻璃、半透明模糊面板、`backdrop-filter`；表面用米白实色、细线、极浅阴影分层。早先“半透明玻璃 UI”的决定已被用户撤回。
- **主题**：浅色为默认；去掉原深色主题，改为**护眼模式**——在米白浅色上叠加暖黄纸感滤镜（CSS filter 或全屏暖黄遮罩）。设置页主题文案与图标同步更新。
- **强调色**：统一灰黑/石墨色（如 `#1f1f1f` / `#4a4a4a` 系），用于按钮、链接、选中态、焦点环、播放控件、进度条、标签等；消除紫色、紫色渐变/光晕/网格，可用灰黑深浅与透明度做层级。
- **字体**：正文 MiSans；标题、引文、签名感文字用**小米兰亭（MiLanPro）**；沿用现有按需加载，不引入未授权字体。
- **布局与动效**：保留侧边栏（可重设计为米白实色面板）；本轮不做新动效，仅保留必要过渡，不引入重动画库。
- **架构与功能不砍**：保留 Vue 3 + Vite + 手写 CSS 及现有路由/状态组织（`src/lib/api.js`、`music.js`、`prefs.js`、`store.js`、`theme.js` 等），不改后端 API 契约。保留跨页侧栏播放器、本地歌单、网易云在线搜索/播放/歌词、黑胶/歌词二选一切换、图墙灯箱、上传、设置、留言板、搜索。

## 仍在等待确认的细节（不是既定要求）

1. 护眼滤镜强度是否做成可调滑杆；图片与封面是否也统一变黄。
2. 设置页的“强调色”选项保留（默认灰黑）还是移除并固定灰黑。
3. 移动端侧栏是否允许改成抽屉或底部栏。

## 已形成的交接材料与约束

- 用户计划之后用 **TaskBridge 插件 + Gemini** 协作，再到 Antigravity 交接。TaskBridge 使用时不能有活跃会话，因此用户将归档原会话并另开工作区监视本目录。
- 用户已要求“最后更新一遍 Handoff”。工作区 `D:\DSH work\11\HANDOFF.md` 已更新为 2026-12-26；该文件被 `.gitignore` 忽略，不入库。其 **§12「下一步：前端 UI 重构」**载有可直接粘贴给 Antigravity 的最终提示词（已写死米白实色、灰黑强调、浅色/护眼黄滤镜、MiSans+小米兰亭及验收项），§13 是新会话开场白。
- UI 工作范围建议且已写入交接：先提交设计 token 提案（米白/纸色、灰黑阶、边框、阴影、圆角、字体栈、护眼滤镜实现与强度）、组件清单、逐页计划和风险，用户确认后再动代码；改动应可拆分、可回滚并说明验证方式。
- 参考入口：`src/style.css`（`:root`、主题与组件样式）、`src/lib/theme.js`、`src/config.js`、`src/App.vue`、`src/components/*`、`src/views/*`；音乐页重点看 `src/views/MusicView.vue`、`src/components/NowPlaying.vue`；发布相关看 `public/_headers`、`vite.config.js`、`README.md`。
- 不动的目录/文件：`functions/`、`ne-relay/`、`server/`、`言叶/`、`HANDOFF.md`、`.mnemon/`；站点部署与 `git push` 由用户本人做，不擅自改 git 历史、不写真实 token/密码/邮箱。
- 当前工作区有未提交改动，不得回退：`src/components/NowPlaying.vue`（唱片/歌词互斥显示改造，已完成并本地验证）与 `.gitignore`（新增忽略 `言叶/`）。`.mnemon/` 未跟踪，提交时不要 `git add -A`。当前 `HEAD 797accd` 与 `origin/main` 一致。
- `public/_headers` 的 CSP 很严格，内联首帧主题脚本由构建期 sha256 放行；新增外部字体/CDN/图片域名须同步调整 CSP 并验证 `vite.config.js` 的 `inlineBootTheme` 构建检查。验收应覆盖六个 SPA 路由、既有功能、浅色/护眼切换、无紫色残留、移动端与 CSP。
- 常用本地入口：`npm.cmd run dev` 或 `preview.bat`（本地中转 8787 + Vite 5173）；`npm.cmd run build`；PowerShell 环境坑及命令以 `HANDOFF.md` 第 5、11 节为准。

## 附：同期代码审查的安全基线（供后续 UI 工作参考）

- 主站（Cloudflare Pages `amoyba`）未见专用防扫描、IP 黑名单或全站请求限流；未知路径由 Pages 返回 404，仅显式 SPA 路由在 `_redirects` 重写。写操作要求 `SITE_TOKEN`（未配置时拒绝）；留言板有蜜罐字段、同 IP 30 秒冷却/每小时 10 条、长度与链接数限制，IP 仅存加盐哈希截断值。代码中未见 Turnstile 或 WAF 配置，Cloudflare 面板层是否开启需登录面板确认。
- 副站中转 `ne-relay/` 对 `search/lyric/url/stream` 使用固定窗口限流（搜索 2 分钟 60 次，其余 2 分钟 120 次），实现见 `ne-relay/functions/_lib/ratelimit.js`；仅在 Pages 项目绑定变量名 `RL` 的 KV 时生效，未绑定或 KV 报错会放行，因此只是近似限流。是否已绑定需看 Cloudflare 面板。本轮 UI 重构不改这些后端实现。
