/**
 * POST /api/auth/login
 * ---------------------------------------------------------------------------
 * 校验一次 SITE_TOKEN，成功后签发 7 天 HttpOnly + SameSite=Strict 会话 Cookie。
 * 失败按 IP 哈希计数限流（15 分钟错 5 次冷却 15 分钟）。
 * ---------------------------------------------------------------------------
 */

import {
  AUTH_MAX_FAILS,
  SESSION_TTL_SEC,
  checkAuthRateLimit,
  clearAuthFailures,
  createSessionToken,
  expectedToken,
  recordAuthFailure,
  safeEqual,
  sessionCookieHeader,
  tokenFrom,
} from '../../_lib/auth.js';

const json = (data, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      extraHeaders
    ),
  });

export async function onRequestPost({ request, env }) {
  const expected = expectedToken(env);
  if (!expected) {
    return json({ ok: false, error: 'token_not_configured', message: '云端尚未配置站点口令' }, 503);
  }

  const limit = await checkAuthRateLimit(request, env);
  if (limit.blocked) {
    const mins = Math.max(1, Math.ceil(limit.retryAfterSec / 60));
    return json(
      {
        ok: false,
        error: 'rate_limited',
        retryAfter: limit.retryAfterSec,
        message: `尝试次数过多，请 ${mins} 分钟后再试`,
      },
      429,
      { 'Retry-After': String(limit.retryAfterSec) }
    );
  }

  let submitted = tokenFrom(request);
  if (!submitted) {
    try {
      const body = await request.json();
      submitted = String((body && body.token) || '').trim().replace(/^bearer\s+/i, '').trim();
    } catch {
      submitted = '';
    }
  }

  if (!submitted || !safeEqual(submitted, expected)) {
    const rec = await recordAuthFailure(request, env);
    if (rec.locked) {
      const mins = Math.max(1, Math.ceil(rec.retryAfterSec / 60));
      return json(
        {
          ok: false,
          error: 'rate_limited',
          retryAfter: rec.retryAfterSec,
          message: `连续错误次数过多，已锁定 ${mins} 分钟`,
        },
        429,
        { 'Retry-After': String(rec.retryAfterSec) }
      );
    }
    const left = rec.fails > 0 ? Math.max(0, AUTH_MAX_FAILS - rec.fails) : null;
    const msg = left !== null ? `口令不正确（剩余 ${left} 次机会）` : '口令不正确';
    return json({ ok: false, error: 'invalid_token', message: msg }, 401);
  }

  await clearAuthFailures(request, env);
  const sessionToken = await createSessionToken(env, SESSION_TTL_SEC);

  return json(
    {
      ok: true,
      authenticated: true,
      expiresIn: SESSION_TTL_SEC,
      bindings: { DB: !!env.DB, BUCKET: !!env.BUCKET },
    },
    200,
    { 'Set-Cookie': sessionCookieHeader(sessionToken, request, SESSION_TTL_SEC) }
  );
}
