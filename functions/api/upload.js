/**
 * POST /api/upload
 * ---------------------------------------------------------------------------
 * 真正接收文件的地方：multipart/form-data
 *
 *   kind         image（默认）| audio —— 决定往 images 还是 tracks 表写
 *
 * 图片（kind 缺省）：
 *   files / name / tags / album / description / visibility / dims
 *
 * 音频（kind=audio）：
 *   files / name / artist / album / lyrics / duration / visibility
 *
 * 流程：写 R2 → 写 D1 → 返回记录。D1 写失败会把 R2 对象删掉，避免孤儿文件。
 * ---------------------------------------------------------------------------
 */

import { ensureImageThumbColumn } from '../_lib/schema.js';

const MAX_IMAGE = 25 * 1024 * 1024; // 单张图 25MB
const MAX_THUMB = 2 * 1024 * 1024;  // 单张缩略图上限 2MB
const MAX_AUDIO = 50 * 1024 * 1024; // 单个音频 50MB（Workers 请求体上限 100MB）

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const str = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);

/** 把文件名清理成安全的扩展名，例如 "我的 图.JPG" → .jpg */
function extOf(name, mime) {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name || '');
  if (m) return '.' + m[1].toLowerCase();
  const map = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/avif': '.avif',
    'image/svg+xml': '.svg',
    'audio/mpeg': '.mp3',
    'audio/mp3': '.mp3',
    'audio/mp4': '.m4a',
    'audio/x-m4a': '.m4a',
    'audio/aac': '.aac',
    'audio/ogg': '.ogg',
    'audio/wav': '.wav',
    'audio/x-wav': '.wav',
    'audio/flac': '.flac',
    'audio/x-flac': '.flac',
    'audio/webm': '.webm',
  };
  return map[mime] || '.bin';
}

/* ---------------------------------------------------------------- 音频分支 */
async function handleAudio({ form, files, env, visibility, now }) {
  const name = str(form.get('name'), 200);
  const artist = str(form.get('artist'), 120);
  const album = str(form.get('album'), 50) || '未分类';
  const lyrics = str(form.get('lyrics'), 20000);

  let duration = parseFloat(form.get('duration'));
  if (!Number.isFinite(duration) || duration < 0) duration = 0;

  const d = new Date(now);
  const scope = visibility === 'private' ? 'prv' : 'pub';
  const prefix =
    scope + '/audio/' + d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0');

  const created = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];

    const id = crypto.randomUUID();
    const mime = file.type || 'application/octet-stream';
    const key = prefix + '/' + id + extOf(file.name, mime);
    const buf = await file.arrayBuffer();

    await env.BUCKET.put(key, buf, {
      httpMetadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' },
    });

    const fallback = String(file.name || '').replace(/\.[^.]+$/, '');
    const title = files.length > 1 && name ? name + ' ' + (i + 1) : name || fallback || '未命名';

    try {
      await env.DB.prepare(
        `INSERT INTO tracks (id, r2_key, name, artist, album, duration, size, mime, lyrics, visibility, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(id, key, title, artist, album, duration, file.size, mime, lyrics, visibility, now, now)
        .run();
    } catch (e) {
      try {
        await env.BUCKET.delete(key);
      } catch (_) {}
      return json(
        {
          ok: false,
          error: 'db_insert_failed',
          message: e && e.message ? e.message : String(e),
          hint: '如果是 no such table: tracks，去 D1 控制台重新执行一次 schema.sql',
        },
        500
      );
    }

    created.push({ id, key, name: title, artist, album, duration, size: file.size, mime, visibility });
  }

  return json({ ok: true, count: created.length, items: created });
}

/* ------------------------------------------------------------------ 入口 */
export async function onRequestPost({ request, env }) {
  if (!env.DB || !env.BUCKET) {
    return json(
      {
        ok: false,
        error: 'bindings_missing',
        message: 'D1(DB) 或 R2(BUCKET) 绑定没有配置，去 Pages → Settings → Bindings 添加后重新部署',
        bindings: { DB: !!env.DB, BUCKET: !!env.BUCKET },
      },
      500
    );
  }

  let form;
  try {
    form = await request.formData();
  } catch (e) {
    return json({ ok: false, error: 'bad_form', message: '解析表单失败：' + (e.message || e) }, 400);
  }

  const files = form.getAll('files').filter((f) => f && typeof f === 'object' && 'arrayBuffer' in f);
  if (!files.length) return json({ ok: false, error: 'no_files', message: '没有收到文件' }, 400);

  const visibility = form.get('visibility') === 'private' ? 'private' : 'public';
  const now = Date.now();
  const kind = form.get('kind') === 'audio' ? 'audio' : 'image';

  /* ★ 先全量预校验，再动 R2 / D1：
     原来是逐个文件边写边查，一次传 5 个、第 3 个超限时，前 2 个已经入库，
     接口却返回 413 —— 前端一重试就重复入库。现在超限直接整体拒绝。 */
  const max = kind === 'audio' ? MAX_AUDIO : MAX_IMAGE;
  const oversized = files.find((f) => f.size > max);
  if (oversized) {
    return json(
      {
        ok: false,
        error: 'file_too_large',
        message: oversized.name + ' 超过 ' + max / 1024 / 1024 + 'MB 上限（已全部拒绝，本次没有写入任何文件）',
      },
      413
    );
  }

  if (kind === 'audio') {
    return handleAudio({ form, files, env, visibility, now });
  }

  /* -------------------------------------------------------------- 图片分支 */
  await ensureImageThumbColumn(env.DB);

  const name = str(form.get('name'), 200);
  const tags = str(form.get('tags'), 300);
  const album = str(form.get('album'), 50) || '未分类';
  const description = str(form.get('description'), 2000);
  const thumbs = form.getAll('thumbs');

  let dims = [];
  try {
    dims = JSON.parse(form.get('dims') || '[]');
  } catch (e) {
    dims = [];
  }

  const d = new Date(now);
  /* ★ 路径里带上可见性前缀 pub/ 或 prv/：
     这样读取时不用查 D1 就知道要不要口令，公开文件也才能安全地进边缘缓存 */
  const scope = visibility === 'private' ? 'prv' : 'pub';
  const prefix = scope + '/' + d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0');
  const created = [];

  for (let i = 0; i < files.length; i++) {
    const file = files[i];

    const id = crypto.randomUUID();
    const mime = file.type || 'application/octet-stream';
    const key = prefix + '/' + id + extOf(file.name, mime);
    const buf = await file.arrayBuffer();

    await env.BUCKET.put(key, buf, {
      httpMetadata: { contentType: mime, cacheControl: 'public, max-age=31536000, immutable' },
    });

    /* 可选 480px 缩略图：同可见性前缀写入 R2，读图零查库且私密隔离 */
    let thumbKey = '';
    const thumbFile = thumbs[i];
    if (
      thumbFile &&
      typeof thumbFile === 'object' &&
      'arrayBuffer' in thumbFile &&
      thumbFile.size > 0 &&
      thumbFile.size <= MAX_THUMB
    ) {
      const thumbMime = thumbFile.type || 'image/webp';
      thumbKey = prefix + '/thumb/' + id + extOf(thumbFile.name, thumbMime);
      try {
        const thumbBuf = await thumbFile.arrayBuffer();
        await env.BUCKET.put(thumbKey, thumbBuf, {
          httpMetadata: { contentType: thumbMime, cacheControl: 'public, max-age=31536000, immutable' },
        });
      } catch {
        /* 缩略图写入失败不阻塞主图入库 */
        thumbKey = '';
      }
    }

    const title = files.length > 1 && name ? name + ' ' + (i + 1) : name || file.name || '';
    const dim = dims[i] || {};

    try {
      await env.DB.prepare(
        `INSERT INTO images (id, r2_key, thumb_key, name, description, tags, album, mime, size, width, height, visibility, fav, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
        .bind(
          id, key, thumbKey, title, description, tags, album, mime, file.size,
          parseInt(dim.w, 10) || 0, parseInt(dim.h, 10) || 0,
          visibility, now, now
        )
        .run();
    } catch (e) {
      /* 数据库失败就把刚存进去的主图和缩略图一起删掉，别留孤儿 */
      try {
        await env.BUCKET.delete(key);
        if (thumbKey) await env.BUCKET.delete(thumbKey);
      } catch (_) {}
      return json(
        { ok: false, error: 'db_insert_failed', message: e && e.message ? e.message : String(e) },
        500
      );
    }

    created.push({ id, key, thumbKey, name: title, size: file.size, mime, visibility });
  }

  return json({ ok: true, count: created.length, items: created });
}
