/**
 * functions/_lib/auth.js
 * ---------------------------------------------------------------------------
 * 全站共用的身份校验、HttpOnly 签名会话 Cookie、同源 CSRF 校验与登录防爆破。
 *
 * 两种凭证通道：
 *   1) 浏览器端：HttpOnly; SameSite=Strict 签名会话 Cookie（amoyba_session）
 *      - 7 天有效期，Web Crypto HMAC-SHA256 签名，密钥派生自 SITE_TOKEN
 *      - 更换 SITE_TOKEN 后所有旧会话立即全局失效
 *      - JS 无法读取，彻底杜绝 localStorage 明文存储与 XSS 窃取
 *   2) 脚本/命令行：Authorization: Bearer <token> 或 X-Site-Token
 *      - 不再支持 ?token= 查询参数（避免口令泄露进 URL / 历史 / Referrer）
 * ---------------------------------------------------------------------------
 */

export const SESSION_COOKIE = 'amoyba_session';
export const SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 天
export const AUTH_WINDOW_MS = 15 * 60 * 1000;    // 15 分钟窗口
export const AUTH_MAX_FAILS = 5;                 // 窗口内最多错 5 次

const enc = new TextEncoder();
const dec = new TextDecoder();

/** 从请求头取口令：仅支持 Authorization: Bearer 与 X-Site-Token（禁用 ?token=） */
export function tokenFrom(request) {
  const auth = request.headers.get('authorization') || '';
  const raw = auth.toLowerCase().startsWith('bearer ')
    ? auth.slice(7)
    : request.headers.get('x-site-token') || '';
  return String(raw).trim().replace(/^bearer\s+/i, '');
}

/** 云端 Secret 的归一化：只去首尾空白 */
export function expectedToken(env) {
  return String(env.SITE_TOKEN == null ? '' : env.SITE_TOKEN).trim();
}

/** 定长比较，避免通过响应时间猜口令 */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------------- Base64URL & HMAC-SHA256 ---------------- */
function toBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importHmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    enc.encode('amoyba-session-key:' + secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

/** 签发带过期时间的会话令牌：<base64url(payload)>.<base64url(sig)> */
export async function createSessionToken(env, ttlSec = SESSION_TTL_SEC) {
  const secret = expectedToken(env);
  if (!secret) return '';
  const now = Math.floor(Date.now() / 1000);
  const payload = toBase64Url(enc.encode(JSON.stringify({ v: 1, iat: now, exp: now + ttlSec })));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode('v1.' + payload));
  return payload + '.' + toBase64Url(new Uint8Array(sigBuf));
}

/** 校验会话令牌签名与过期时间 */
export async function verifySessionToken(token, env) {
  const secret = expectedToken(env);
  if (!secret || !token || typeof token !== 'string') return false;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return false;

  const payload = token.slice(0, dot);
  const sigStr = token.slice(dot + 1);
  if (!payload || !sigStr) return false;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(sigStr);
    const ok = await crypto.subtle.verify('HMAC', key, sigBytes, enc.encode('v1.' + payload));
    if (!ok) return false;

    const data = JSON.parse(dec.decode(fromBase64Url(payload)));
    const now = Math.floor(Date.now() / 1000);
    return !!(data && data.v === 1 && typeof data.exp === 'number' && data.exp > now);
  } catch {
    return false;
  }
}

/* ---------------- Cookie 读写 ---------------- */
export function cookieFrom(request, name = SESSION_COOKIE) {
  const raw = request.headers.get('cookie') || '';
  if (!raw) return '';
  const parts = raw.split(';');
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i].trim();
    const eq = seg.indexOf('=');
    if (eq > 0 && seg.slice(0, eq).trim() === name) {
      return seg.slice(eq + 1).trim();
    }
  }
  return '';
}

function isHttpsRequest(request) {
  try {
    const proto = request.headers.get('x-forwarded-proto') || new URL(request.url).protocol;
    return String(proto).toLowerCase().startsWith('https');
  } catch {
    return true;
  }
}

export function sessionCookieHeader(token, request, maxAge = SESSION_TTL_SEC) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAge}`,
  ];
  if (isHttpsRequest(request)) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookieHeader(request) {
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (isHttpsRequest(request)) parts.push('Secure');
  return parts.join('; ');
}

/* ---------------- 同源 CSRF 校验 ---------------- */
/**
 * 写操作同源检查：
 *   · 只要带了 Origin 或 Referer，必须与当前站点同源
 *   · 若仅靠 Cookie 鉴权（没有显式 Bearer / X-Site-Token 头），必须携带同源 Origin/Referer
 *   · 显式带 Bearer / X-Site-Token 的命令行脚本（无 Origin/Referer）放行
 */
export function isSameOriginWrite(request, url) {
  const expectedOrigin = (url || new URL(request.url)).origin;
  const origin = request.headers.get('origin');
  if (origin) {
    return origin === expectedOrigin;
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).origin === expectedOrigin;
    } catch {
      return false;
    }
  }

  /* 既没有 Origin 也没有 Referer：只有显式带头口令的脚本才放行，纯 Cookie 写请求拒绝 */
  return tokenFrom(request).length > 0;
}

/* ---------------- 统一鉴权入口 ---------------- */
/**
 * ★ SITE_TOKEN 没配置时一律返回 false（fail closed）。
 * 优先校验显式请求头（Bearer / X-Site-Token），其次校验 HttpOnly 会话 Cookie。
 */
export async function isAuthorized(request, env) {
  const expected = expectedToken(env);
  if (!expected) return false;

  const headerToken = tokenFrom(request);
  if (headerToken) {
    return safeEqual(headerToken, expected);
  }

  const session = cookieFrom(request, SESSION_COOKIE);
  if (!session) return false;
  return verifySessionToken(session, env);
}

/* ---------------- 登录防爆破（D1 auth_attempts，优雅降级） ---------------- */
async function clientIpHash(request, env) {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    '';
  if (!ip) return '';
  const salt = expectedToken(env) || 'auth-ratelimit';
  const buf = await crypto.subtle.digest(
    'SHA-256',
    enc.encode(ip.split(',')[0].trim() + '|auth|' + salt)
  );
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export async function checkAuthRateLimit(request, env) {
  if (!env.DB) return { blocked: false, retryAfterSec: 0 };
  const ipHash = await clientIpHash(request, env);
  if (!ipHash) return { blocked: false, retryAfterSec: 0 };

  try {
    const row = await env.DB.prepare(
      'SELECT fails, first_at, locked_until FROM auth_attempts WHERE ip_hash = ?'
    )
      .bind(ipHash)
      .first();
    const now = Date.now();
    if (row && row.locked_until > now) {
      return {
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((row.locked_until - now) / 1000)),
      };
    }
  } catch {
    /* 表尚未创建时优雅降级，不阻塞正常登录 */
  }
  return { blocked: false, retryAfterSec: 0 };
}

export async function recordAuthFailure(request, env) {
  if (!env.DB) return { fails: 0, locked: false, retryAfterSec: 0 };
  const ipHash = await clientIpHash(request, env);
  if (!ipHash) return { fails: 0, locked: false, retryAfterSec: 0 };

  const now = Date.now();
  try {
    const row = await env.DB.prepare(
      'SELECT fails, first_at, locked_until FROM auth_attempts WHERE ip_hash = ?'
    )
      .bind(ipHash)
      .first();

    let fails = 1;
    let firstAt = now;
    if (row && now - row.first_at <= AUTH_WINDOW_MS) {
      fails = (row.fails || 0) + 1;
      firstAt = row.first_at;
    }

    const lockedUntil = fails >= AUTH_MAX_FAILS ? now + AUTH_WINDOW_MS : 0;
    await env.DB.prepare(
      `INSERT INTO auth_attempts (ip_hash, fails, first_at, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT(ip_hash) DO UPDATE SET
         fails = excluded.fails,
         first_at = excluded.first_at,
         locked_until = excluded.locked_until`
    )
      .bind(ipHash, fails, firstAt, lockedUntil)
      .run();

    return {
      fails,
      locked: lockedUntil > now,
      retryAfterSec: lockedUntil > now ? Math.ceil(AUTH_WINDOW_MS / 1000) : 0,
    };
  } catch {
    return { fails: 0, locked: false, retryAfterSec: 0 };
  }
}

export async function clearAuthFailures(request, env) {
  if (!env.DB) return;
  const ipHash = await clientIpHash(request, env);
  if (!ipHash) return;
  try {
    await env.DB.prepare('DELETE FROM auth_attempts WHERE ip_hash = ?').bind(ipHash).run();
  } catch {
    /* ignore */
  }
}

/** 组装 500 类错误的响应体：匿名不暴露内部 SQL/表名细节 */
export function errorBody(authed, error, e, hint) {
  if (authed) {
    const body = { ok: false, error, message: e && e.message ? e.message : String(e) };
    if (hint) body.hint = hint;
    return body;
  }
  return { ok: false, error, message: '服务器开小差了，请稍后再试。' };
}
