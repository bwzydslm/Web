/**
 * /api/moments/:id
 * ---------------------------------------------------------------------------
 * PATCH  → 编辑碎碎念（由 _middleware.js 校验登录态）
 * DELETE → 删除碎碎念（由 _middleware.js 校验登录态）
 * ---------------------------------------------------------------------------
 */

const MAX_CONTENT = 2000;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const str = (v, max) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);

function parseTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw == null ? '' : raw).split(/[,，]/);
  const set = new Set();
  for (const s of list) {
    const t = String(s || '').trim().replace(/^#+/, '').slice(0, 24);
    if (t) set.add(t);
  }
  return Array.from(set).slice(0, 10);
}

export async function onRequestPatch({ request, env, params }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound' }, 500);

  const row = await env.DB.prepare('SELECT * FROM moments WHERE id = ?').bind(params.id).first();
  if (!row) return json({ ok: false, error: 'not_found', message: '记录不存在' }, 404);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_json', message: '请求体不是合法 JSON' }, 400);
  }

  const content = body.content === undefined ? row.content : str(body.content, MAX_CONTENT);
  if (!content) return json({ ok: false, error: 'empty', message: '内容不能为空' }, 400);

  const tags = body.tags === undefined
    ? (row.tags ? row.tags.split(',').filter(Boolean) : [])
    : parseTags(body.tags);
  const pinned = body.pinned === undefined ? row.pinned : (body.pinned ? 1 : 0);
  const now = Date.now();

  try {
    await env.DB.prepare(
      'UPDATE moments SET content = ?, tags = ?, pinned = ?, updated_at = ? WHERE id = ?'
    )
      .bind(content, tags.join(','), pinned, now, params.id)
      .run();

    return json({
      ok: true,
      item: {
        id: params.id,
        content,
        tags,
        pinned: !!pinned,
        ts: row.created_at,
        updatedAt: now,
      },
    });
  } catch (e) {
    return json({ ok: false, error: 'update_failed', message: e && e.message ? e.message : String(e) }, 500);
  }
}

export async function onRequestDelete({ env, params }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound' }, 500);
  try {
    await env.DB.prepare('DELETE FROM moments WHERE id = ?').bind(params.id).run();
    try {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM moment_reactions WHERE moment_id = ?').bind(params.id),
        env.DB.prepare('DELETE FROM moment_reaction_ips WHERE moment_id = ?').bind(params.id),
      ]);
    } catch {
      /* 忽略旧库无表情况 */
    }
    return json({ ok: true, id: params.id });
  } catch (e) {
    return json({ ok: false, error: 'delete_failed', message: e && e.message ? e.message : String(e) }, 500);
  }
}
