/**
 * /api/moments
 * ---------------------------------------------------------------------------
 * 碎碎念轻量时间线：
 *   GET  ?tag=&limit=30&offset=0   公开读取（含全部标签列表 allTags）
 *   POST { content, tags }         发布新碎碎念（由 _middleware.js 校验登录态）
 * ---------------------------------------------------------------------------
 */

import { isAuthorized, errorBody } from '../../_lib/auth.js';

const MAX_CONTENT = 2000;
const MAX_LIMIT = 50;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const str = (v, max) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, max);

/** 归一化标签：支持数组或逗号/空格分隔字符串，去前导 # 并去重 */
function parseTags(raw, content = '') {
  const list = Array.isArray(raw)
    ? raw
    : String(raw == null ? '' : raw).split(/[,，]/);

  const set = new Set();
  for (const s of list) {
    const t = String(s || '').trim().replace(/^#+/, '').slice(0, 24);
    if (t) set.add(t);
  }

  /* 若正文里写了 #标签（空格或行首后跟 #词），顺手提取进去 */
  const matches = String(content || '').match(/(?:^|\s)#([^\s#,，。！？；：!?]{1,24})/g) || [];
  for (const m of matches) {
    const t = m.trim().replace(/^#+/, '').slice(0, 24);
    if (t) set.add(t);
  }

  return Array.from(set).slice(0, 10);
}

function toItem(row) {
  return {
    id: row.id,
    content: row.content,
    tags: row.tags ? row.tags.split(',').filter(Boolean) : [],
    pinned: !!row.pinned,
    ts: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function onRequestGet({ request, env }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound', message: 'D1 绑定 DB 没有配置' }, 500);

  const p = new URL(request.url).searchParams;
  const tag = str(p.get('tag'), 30).replace(/^#+/, '');
  const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(p.get('limit'), 10) || 30));
  const offset = Math.max(0, parseInt(p.get('offset'), 10) || 0);

  const whereSql = tag ? " WHERE (',' || tags || ',') LIKE ?" : '';
  const binds = tag ? ['%,' + tag + ',%'] : [];

  try {
    const [listRes, cntRes, tagRes] = await env.DB.batch([
      env.DB.prepare(
        'SELECT * FROM moments' + whereSql + ' ORDER BY pinned DESC, created_at DESC LIMIT ? OFFSET ?'
      ).bind(...binds, limit, offset),
      env.DB.prepare('SELECT COUNT(*) AS total FROM moments' + whereSql).bind(...binds),
      env.DB.prepare("SELECT tags FROM moments WHERE tags != '' ORDER BY created_at DESC LIMIT 200"),
    ]);

    const items = ((listRes && listRes.results) || []).map(toItem);
    const total = (cntRes && cntRes.results && cntRes.results[0] && cntRes.results[0].total) || 0;

    const tagSet = new Set();
    for (const r of (tagRes && tagRes.results) || []) {
      for (const t of String(r.tags || '').split(',')) {
        const clean = t.trim();
        if (clean) tagSet.add(clean);
      }
    }

    return json({ ok: true, items, total, allTags: Array.from(tagSet), limit, offset });
  } catch (e) {
    const authed = await isAuthorized(request, env);
    return json(
      errorBody(authed, 'query_failed', e, '如果提示 no such table: moments，去 D1 控制台执行一次 schema.sql 里的 moments 建表语句'),
      500
    );
  }
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, error: 'db_not_bound', message: 'D1 绑定 DB 没有配置' }, 500);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'bad_json', message: '请求体不是合法 JSON' }, 400);
  }

  const content = str(body.content, MAX_CONTENT);
  if (!content) {
    return json({ ok: false, error: 'empty', message: '内容不能为空' }, 400);
  }

  const tags = parseTags(body.tags, content);
  const pinned = body.pinned ? 1 : 0;
  const now = Date.now();
  const id = crypto.randomUUID();

  try {
    await env.DB.prepare(
      'INSERT INTO moments (id, content, tags, pinned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(id, content, tags.join(','), pinned, now, now)
      .run();

    return json({
      ok: true,
      item: { id, content, tags, pinned: !!pinned, ts: now, updatedAt: now },
    });
  } catch (e) {
    return json(
      { ok: false, error: 'insert_failed', message: e && e.message ? e.message : String(e) },
      500
    );
  }
}
