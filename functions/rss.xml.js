/**
 * GET /rss.xml
 * ---------------------------------------------------------------------------
 * 碎碎念 RSS 2.0 订阅源（公开只读，输出最新 30 条碎碎念）。
 * 依赖 public/_routes.json 中包含 "/rss.xml"。
 * ---------------------------------------------------------------------------
 */

const SITE_TITLE = 'Amoyba的小屋 · 碎碎念';
const SITE_DESC = 'Amoyba的小屋的轻量时间线与日常碎碎念。';
const FEED_LIMIT = 30;

function escXml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function titleFromContent(content) {
  const firstLine = String(content || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean) || '碎碎念';
  return firstLine.length > 36 ? firstLine.slice(0, 35) + '…' : firstLine;
}

function htmlFromContent(content) {
  const paragraphs = String(content || '')
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paragraphs.length) return '';
  return paragraphs
    .map((p) => '<p>' + escXml(p).replace(/\n/g, '<br/>') + '</p>')
    .join('');
}

function xmlResponse(xml, status = 200, isHead = false) {
  return new Response(isHead ? null : xml, {
    status,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=600, stale-while-revalidate=1800',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const origin = url.origin;
  const selfUrl = origin + '/rss.xml';
  const momentsUrl = origin + '/moments';
  const isHead = request.method.toUpperCase() === 'HEAD';

  let rows = [];
  if (env.DB) {
    try {
      const res = await env.DB.prepare(
        'SELECT id, content, tags, created_at FROM moments ORDER BY created_at DESC LIMIT ?'
      )
        .bind(FEED_LIMIT)
        .all();
      rows = (res && res.results) || [];
    } catch {
      rows = [];
    }
  }

  const lastBuild = rows.length && rows[0].created_at
    ? new Date(rows[0].created_at).toUTCString()
    : new Date().toUTCString();

  const itemsXml = rows
    .map((row) => {
      const title = escXml(titleFromContent(row.content));
      const link = escXml(momentsUrl + '#' + encodeURIComponent(row.id));
      const guid = escXml('amoyba-moment-' + row.id);
      const pubDate = new Date(row.created_at || Date.now()).toUTCString();
      const desc = escXml(htmlFromContent(row.content));
      const cats = String(row.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => `      <category>${escXml(t)}</category>`)
        .join('\n');

      return [
        '    <item>',
        `      <title>${title}</title>`,
        `      <link>${link}</link>`,
        `      <guid isPermaLink="false">${guid}</guid>`,
        `      <pubDate>${pubDate}</pubDate>`,
        cats,
        `      <description>${desc}</description>`,
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escXml(SITE_TITLE)}</title>`,
    `    <link>${escXml(momentsUrl)}</link>`,
    `    <description>${escXml(SITE_DESC)}</description>`,
    '    <language>zh-CN</language>',
    `    <lastBuildDate>${lastBuild}</lastBuildDate>`,
    `    <atom:link href="${escXml(selfUrl)}" rel="self" type="application/rss+xml"/>`,
    itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');

  return xmlResponse(xml, 200, isHead);
}

export const onRequestHead = onRequestGet;
