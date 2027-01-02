/**
 * POST /api/moments/:id/react
 * ---------------------------------------------------------------------------
 * 碎碎念轻表情回应（公开同源可写，由 _middleware.js 校验同源 CSRF）。
 *
 *   POST { emoji: 'heart' | 'fries' | 'spark' | 'whale' }
 *   · 基于加盐 IP 哈希做幂等 toggle（点亮 +1 / 再点取消 -1）
 *   · 返回更新后的本条 reactions 与当前访客的 myReactions
 * ---------------------------------------------------------------------------
 */

import { ensureMomentReactionsTables } from '../../../_lib/schema.js';

const ALLOWED_EMOJIS = new Set(['heart', 'fries', 'spark', 'whale']);

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

async function hashVisitorIp(request, env) {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    '';
  const raw = ip ? ip.split(',')[0].trim() : 'anon:' + (request.headers.get('user-agent') || '').slice(0, 64);
  const salt = env.SITE_TOKEN || 'moments-react';
  const data = new TextEncoder().encode(raw + '|react|' + salt);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export async function onRequestPost({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound', message: 'D1 绑定 DB 没有配置' }, 500);

  const id = params.id;
  if (!id) return json({ ok: false, error: 'missing_id' }, 400);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_json', message: '请求体不是合法 JSON' }, 400);
  }

  const emoji = String((body && body.emoji) || '').trim();
  if (!ALLOWED_EMOJIS.has(emoji)) {
    return json({ ok: false, error: 'invalid_emoji', message: '不支持的表情类型' }, 400);
  }

  try {
    await ensureMomentReactionsTables(env.DB);

    const exists = await env.DB.prepare('SELECT id FROM moments WHERE id = ?').bind(id).first();
    if (!exists) return json({ ok: false, error: 'not_found', message: '碎碎念不存在' }, 404);

    const ipHash = await hashVisitorIp(request, env);
    const existing = await env.DB.prepare(
      'SELECT 1 AS hit FROM moment_reaction_ips WHERE moment_id = ? AND emoji = ? AND ip_hash = ?'
    )
      .bind(id, emoji, ipHash)
      .first();

    let active = false;
    if (existing) {
      await env.DB.batch([
        env.DB.prepare(
          'DELETE FROM moment_reaction_ips WHERE moment_id = ? AND emoji = ? AND ip_hash = ?'
        ).bind(id, emoji, ipHash),
        env.DB.prepare(
          'UPDATE moment_reactions SET count = MAX(0, count - 1) WHERE moment_id = ? AND emoji = ?'
        ).bind(id, emoji),
      ]);
      active = false;
    } else {
      await env.DB.batch([
        env.DB.prepare(
          'INSERT OR IGNORE INTO moment_reaction_ips (moment_id, emoji, ip_hash, created_at) VALUES (?, ?, ?, ?)'
        ).bind(id, emoji, ipHash, Date.now()),
        env.DB.prepare(
          `INSERT INTO moment_reactions (moment_id, emoji, count) VALUES (?, ?, 1)
           ON CONFLICT(moment_id, emoji) DO UPDATE SET count = count + 1`
        ).bind(id, emoji),
      ]);
      active = true;
    }

    const [cntRes, mineRes] = await env.DB.batch([
      env.DB.prepare('SELECT emoji, count FROM moment_reactions WHERE moment_id = ? AND count > 0').bind(id),
      env.DB.prepare('SELECT emoji FROM moment_reaction_ips WHERE moment_id = ? AND ip_hash = ?').bind(id, ipHash),
    ]);

    const reactions = {};
    for (const r of (cntRes && cntRes.results) || []) {
      reactions[r.emoji] = r.count;
    }
    const myReactions = ((mineRes && mineRes.results) || []).map((r) => r.emoji);

    return json({ ok: true, id, emoji, active, reactions, myReactions });
  } catch (e) {
    return json({ ok: false, error: 'react_failed', message: '操作失败，请稍后再试' }, 500);
  }
}
