/**
 * /api/messages/:id
 * ---------------------------------------------------------------------------
 * PATCH  → 博主回信 / 编辑或清空回信（口令由 _middleware.js 校验）
 * DELETE → 管理员删留言（口令由 _middleware.js 校验）
 * ---------------------------------------------------------------------------
 */

import { ensureMessageReplyColumns } from '../../_lib/schema.js';

const MAX_REPLY = 500;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const str = (v, max) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);

export async function onRequestPatch({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound' }, 500);

  const id = params.id;
  if (!id) return json({ ok: false, error: 'missing_id' }, 400);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_json', message: '请求体不是合法 JSON' }, 400);
  }

  try {
    await ensureMessageReplyColumns(env.DB);
    const row = await env.DB.prepare('SELECT id FROM messages WHERE id = ?').bind(id).first();
    if (!row) return json({ ok: false, error: 'not_found', message: '留言不存在' }, 404);

    const reply = str(body.reply, MAX_REPLY);
    const replyAt = reply ? Date.now() : 0;

    await env.DB.prepare('UPDATE messages SET reply = ?, reply_at = ? WHERE id = ?')
      .bind(reply, replyAt, id)
      .run();

    return json({ ok: true, item: { id, reply, replyAt } });
  } catch (e) {
    return json(
      { ok: false, error: 'reply_failed', message: e && e.message ? e.message : String(e) },
      500
    );
  }
}

export async function onRequestDelete({ env, params }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound' }, 500);

  const id = params.id;
  if (!id) return json({ ok: false, error: 'missing_id' }, 400);

  try {
    const row = await env.DB.prepare('SELECT id FROM messages WHERE id = ?').bind(id).first();
    if (!row) return json({ ok: false, error: 'not_found' }, 404);

    await env.DB.prepare('DELETE FROM messages WHERE id = ?').bind(id).run();
    return json({ ok: true, id });
  } catch (e) {
    return json(
      { ok: false, error: 'delete_failed', message: e && e.message ? e.message : String(e) },
      500
    );
  }
}
