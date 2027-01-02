/**
 * functions/_lib/schema.js
 * ---------------------------------------------------------------------------
 * D1 轻量级幂等结构补齐（每个 Worker 实例仅运行一次）。
 *
 * 作用：当线上老库尚未手动跑 ALTER TABLE / 新表 DDL 时，首次请求自动补齐，
 * 避免新版本上线后立刻 500；若已存在则静默跳过，零额外开销。
 * ---------------------------------------------------------------------------
 */

let messageReplyReady = false;
let momentReactionsReady = false;
let imageThumbReady = false;

async function safeAlter(db, sql) {
  try {
    await db.prepare(sql).run();
  } catch (e) {
    const msg = String((e && e.message) || e || '').toLowerCase();
    if (!msg.includes('duplicate column')) {
      throw e;
    }
  }
}

export async function ensureMessageReplyColumns(db) {
  if (messageReplyReady || !db) return;
  try {
    await safeAlter(db, "ALTER TABLE messages ADD COLUMN reply TEXT NOT NULL DEFAULT ''");
    await safeAlter(db, 'ALTER TABLE messages ADD COLUMN reply_at INTEGER NOT NULL DEFAULT 0');
    messageReplyReady = true;
  } catch {
    /* 若 messages 表本身不存在，交给端点自身报错提示 */
  }
}

export async function ensureMomentReactionsTables(db) {
  if (momentReactionsReady || !db) return;
  try {
    await db.batch([
      db.prepare(`CREATE TABLE IF NOT EXISTS moment_reactions (
        moment_id TEXT NOT NULL,
        emoji     TEXT NOT NULL,
        count     INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (moment_id, emoji)
      )`),
      db.prepare(`CREATE TABLE IF NOT EXISTS moment_reaction_ips (
        moment_id  TEXT NOT NULL,
        emoji      TEXT NOT NULL,
        ip_hash    TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (moment_id, emoji, ip_hash)
      )`),
    ]);
    momentReactionsReady = true;
  } catch {
    /* 优雅降级 */
  }
}

export async function ensureImageThumbColumn(db) {
  if (imageThumbReady || !db) return;
  try {
    await safeAlter(db, "ALTER TABLE images ADD COLUMN thumb_key TEXT NOT NULL DEFAULT ''");
    imageThumbReady = true;
  } catch {
    /* 若 images 表本身不存在，交给端点自身报错提示 */
  }
}
