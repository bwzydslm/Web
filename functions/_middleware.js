/**
 * functions/_middleware.js
 * ---------------------------------------------------------------------------
 * 根级中间件（仅服务于 /api/*）：
 *   1) 写操作（POST / PATCH / PUT / DELETE）强制同源 CSRF 检查 + 身份校验
 *      - 白名单：POST /api/messages（访客留言，端点内自带蜜罐与限流）
 *               POST /api/auth/login（端点内自带口令校验与防爆破限流）
 *               POST /api/auth/logout（清会话 Cookie）
 *   2) 默认给所有 API 响应加上 Cache-Control: no-store
 * ---------------------------------------------------------------------------
 */

import { isAuthorized, isSameOriginWrite, expectedToken } from './_lib/auth.js';

const json = (data, status) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function onRequest(context) {
  const { request, env, next } = context;
  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  const path = url.pathname.replace(/\/+$/, '');

  const isAuthEndpoint = method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/logout');
  const isPublicWrite = method === 'POST' && path === '/api/messages';
  const isPublicReaction = method === 'POST' && /^\/api\/moments\/[^/]+\/react$/.test(path);

  if (isWrite && !isPublicWrite) {
    /* 同源检查：防跨站伪造写请求（CSRF） */
    if (!isSameOriginWrite(request, url)) {
      return json({ ok: false, error: 'csrf_blocked', message: '跨站写请求已被拒绝' }, 403);
    }

    if (!isAuthEndpoint && !isPublicReaction) {
      const authed = await isAuthorized(request, env);
      if (!authed) {
        const configured = expectedToken(env).length > 0;
        const message = configured
          ? '未登录或会话已过期，请先到「设置 → 站点权限」登录。'
          : '云端尚未配置 SITE_TOKEN，写操作已关闭。';
        return json({ ok: false, error: 'unauthorized', message }, 401);
      }
    }
  }

  const res = await next();

  /* 默认给 API 响应关掉缓存；但公开图片路由自己设了长缓存，别覆盖它 */
  const headers = new Headers(res.headers);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}
