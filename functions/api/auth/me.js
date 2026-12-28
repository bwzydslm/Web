/**
 * GET /api/auth/me
 * ---------------------------------------------------------------------------
 * 查询当前浏览器是否持有有效会话 Cookie（前端挂载时同步登录态）。
 * ---------------------------------------------------------------------------
 */

import { expectedToken, isAuthorized } from '../../_lib/auth.js';

export async function onRequestGet({ request, env }) {
  const authenticated = await isAuthorized(request, env);
  return new Response(
    JSON.stringify({
      ok: true,
      authenticated,
      configured: expectedToken(env).length > 0,
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    }
  );
}
