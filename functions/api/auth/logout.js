/**
 * POST /api/auth/logout
 * ---------------------------------------------------------------------------
 * 清除 HttpOnly 会话 Cookie，立即撤销当前浏览器的写权限与私密内容访问权限。
 * ---------------------------------------------------------------------------
 */

import { clearSessionCookieHeader } from '../../_lib/auth.js';

export async function onRequestPost({ request }) {
  return new Response(JSON.stringify({ ok: true, authenticated: false }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Set-Cookie': clearSessionCookieHeader(request),
    },
  });
}
