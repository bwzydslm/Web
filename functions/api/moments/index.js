/**
 * /api/moments
 * ---------------------------------------------------------------------------
 * 碎碎念轻量时间线：
 *   GET  ?tag=&limit=30&offset=0   公开读取（含全部标签列表 allTags）
 *   POST { content, tags }         发布新碎碎念（由 _middleware.js 校验登录态）
 * ---------------------------------------------------------------------------
 */

import { isAuthorized, errorBody } from '../../_lib/auth.js';
import { ensureMomentReactionsTables } from '../../_lib/schema.js';

const MAX_CONTENT = 2000;
const MAX_LIMIT = 50;

async function hashVisitorIp(request, env) {
  const ip =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for') ||
    request.headers.get('x-real-ip') ||
    '';
  if (!ip) return '';
  const salt = env.SITE_TOKEN || 'moments-react';
  const data = new TextEncoder().encode(ip.split(',')[0].trim() + '|react|' + salt);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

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

function toItem(row, reactions, myReactions) {
  return {
    id: row.id,
    content: row.content,
    tags: row.tags ? row.tags.split(',').filter(Boolean) : [],
    pinned: !!row.pinned,
    reactions: reactions || {},
    myReactions: myReactions || [],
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

    const rows = (listRes && listRes.results) || [];
    const total = (cntRes && cntRes.results && cntRes.results[0] && cntRes.results[0].total) || 0;

    /* 批量查询本页碎碎念的表情计数与当前访客的点亮状态 */
    const reactMap = new Map();
    const mineMap = new Map();
    if (rows.length) {
      try {
        await ensureMomentReactionsTables(env.DB);
        const ids = rows.map((r) => r.id);
        const placeholders = ids.map(() => '?').join(',');
        const ipHash = await hashVisitorIp(request, env);

        const queries = [
          env.DB.prepare(
            `SELECT moment_id, emoji, count FROM moment_reactions WHERE moment_id IN (${placeholders}) AND count > 0`
          ).bind(...ids),
        ];
        if (ipHash) {
          queries.push(
            env.DB.prepare(
              `SELECT moment_id, emoji FROM moment_reaction_ips WHERE ip_hash = ? AND moment_id IN (${placeholders})`
            ).bind(ipHash, ...ids)
          );
        }

        const results = await env.DB.batch(queries);
        for (const r of (results[0] && results[0].results) || []) {
          let obj = reactMap.get(r.moment_id);
          if (!obj) {
            obj = {};
            reactMap.set(r.moment_id, obj);
          }
          obj[r.emoji] = r.count;
        }
        if (results[1]) {
          for (const r of results[1].results || []) {
            let list = mineMap.get(r.moment_id);
            if (!list) {
              list = [];
              mineMap.set(r.moment_id, list);
            }
            list.push(r.emoji);
          }
        }
      } catch {
        /* 表未建或查询异常时优雅降级，不影响碎碎念列表正常展示 */
      }
    }

    const items = rows.map((r) => toItem(r, reactMap.get(r.id), mineMap.get(r.id)));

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
