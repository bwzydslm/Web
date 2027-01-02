/* ============================================================================
 *  api.js —— 前端访问后端的唯一出口
 *
 *  鉴权机制：
 *    · 浏览器端使用服务端签发的 HttpOnly + SameSite=Strict 会话 Cookie
 *    · 不在 localStorage / sessionStorage 存储明文口令（启动时自动清理旧缓存）
 *    · 仅保留可选的 API base 配置（留空 = 同源）
 *    · 20 秒超时，错误统一成 err.status / err.data
 *    · 上传走 XHR（要 upload.onprogress 报进度，支持超时与 AbortSignal）
 * ==========================================================================*/

import { ref } from 'vue'
import { Store } from './store'

const CONF_KEY = 'server'
const TIMEOUT = 20000

/** 当前浏览器是否持有有效的 HttpOnly 会话 Cookie（由 /api/auth/me 与 login/logout 维护） */
export const authState = ref(false)

/* 迁移清理：彻底抹掉旧版本留在 localStorage 里的明文口令与旧 sessionStorage 假锁 */
;(function scrubLegacyToken() {
  try {
    const c = Store.get(CONF_KEY, null)
    if (c && typeof c === 'object' && 'token' in c) {
      const next = Object.assign({}, c)
      delete next.token
      if (next.base) Store.set(CONF_KEY, next)
      else Store.remove(CONF_KEY)
    }
    sessionStorage.removeItem('izakaya.unlocked')
  } catch { /* ignore */ }
})()

export function conf() {
  const c = Store.get(CONF_KEY, {}) || {}
  return {
    base: String(c.base || '').replace(/\/+$/, ''),
  }
}

export function saveConf(patch) {
  const next = { base: String((patch && patch.base) || '').trim().replace(/\/+$/, '') }
  if (next.base) Store.set(CONF_KEY, next)
  else Store.remove(CONF_KEY)
  return next
}

export function isConfigured() {
  return authState.value
}

function url(path) {
  return conf().base + path
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`请求超时（${ms / 1000} 秒），可能是网络或 API 地址不对`))
    }, ms)
    promise.then(
      (v) => { clearTimeout(timer); resolve(v) },
      (e) => { clearTimeout(timer); reject(e) },
    )
  })
}

async function req(path, opts = {}) {
  const c = conf()
  const headers = {}

  let payload
  if (opts.form) {
    payload = opts.form
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(opts.body)
  }

  const run = fetch(url(path), {
    method: opts.method || 'GET',
    headers,
    body: payload,
    credentials: c.base ? 'include' : 'same-origin',
  })

  const res = await withTimeout(run, opts.timeout || TIMEOUT)
  const text = await res.text()

  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }

  if (!res.ok) {
    if (res.status === 401 && !opts.skipAuthReset) {
      authState.value = false
    }
    const err = new Error((data && (data.message || data.error)) || 'HTTP ' + res.status)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

export async function refreshAuth() {
  try {
    const d = await req('/api/auth/me', { timeout: 10000, skipAuthReset: true })
    authState.value = !!(d && d.authenticated)
  } catch {
    /* 网络离线时不强行改动当前状态 */
  }
  return authState.value
}

export async function login(token) {
  const d = await req('/api/auth/login', {
    method: 'POST',
    body: { token },
    timeout: 15000,
    skipAuthReset: true,
  })
  authState.value = !!(d && d.ok)
  return d
}

export async function logout() {
  try {
    await req('/api/auth/logout', { method: 'POST', timeout: 10000, skipAuthReset: true })
  } finally {
    authState.value = false
  }
}

export function upload(files, meta, onProgress, opts = {}) {
  return new Promise((resolve, reject) => {
    const signal = opts.signal || null
    const timeout = opts.timeout != null ? opts.timeout : 60000

    const makeAbortErr = () => {
      const err = new Error('已取消上传')
      err.aborted = true
      return err
    }

    if (signal && signal.aborted) {
      reject(makeAbortErr())
      return
    }

    const fd = new FormData()
    Array.from(files).forEach((f) => fd.append('files', f))
    if (opts.thumbs && opts.thumbs.length) {
      Array.from(opts.thumbs).forEach((t) => {
        if (t) fd.append('thumbs', t)
      })
    }
    Object.keys(meta || {}).forEach((k) => {
      const v = meta[k]
      if (v !== undefined && v !== null && v !== '') fd.append(k, v)
    })

    const xhr = new XMLHttpRequest()
    xhr.open('POST', url('/api/upload'))
    xhr.timeout = timeout
    if (conf().base) xhr.withCredentials = true

    const onAbortSignal = () => xhr.abort()
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbortSignal)
    }
    if (signal) signal.addEventListener('abort', onAbortSignal, { once: true })

    if (xhr.upload && onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100))
      }
    }

    xhr.onload = () => {
      cleanup()
      let data = null
      try { data = JSON.parse(xhr.responseText || 'null') } catch { data = null }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data)
      } else {
        if (xhr.status === 401) authState.value = false
        const err = new Error((data && (data.message || data.error)) || 'HTTP ' + xhr.status)
        err.status = xhr.status
        err.data = data
        reject(err)
      }
    }
    xhr.onerror = () => {
      cleanup()
      reject(new Error('网络错误，上传中断'))
    }
    xhr.ontimeout = () => {
      cleanup()
      reject(new Error(`上传超时（${Math.round(timeout / 1000)} 秒）`))
    }
    xhr.onabort = () => {
      cleanup()
      reject(makeAbortErr())
    }
    xhr.send(fd)
  })
}

export function fileUrl(key) {
  return url('/api/file/' + String(key || '').split('/').map(encodeURIComponent).join('/'))
}

export const Api = {
  conf,
  save: saveConf,
  url,
  authState,
  isConfigured,
  refreshAuth,
  login,
  logout,

  fileUrl,
  health: () => req('/api/health', { timeout: 15000 }),
  check: () => req('/api/auth/check', { method: 'POST' }),

  list: (params) => {
    const qs = new URLSearchParams(params || {}).toString()
    return req('/api/images' + (qs ? '?' + qs : ''))
  },
  create: (body) => req('/api/images', { method: 'POST', body }),
  update: (id, patch) => req('/api/images/' + encodeURIComponent(id), { method: 'PATCH', body: patch }),
  remove: (id) => req('/api/images/' + encodeURIComponent(id), { method: 'DELETE' }),
  upload,

  home: () => req('/api/home'),

  note: (key) => req('/api/notes/' + encodeURIComponent(key)),
  saveNote: (key, data) => req('/api/notes/' + encodeURIComponent(key), { method: 'PUT', body: data }),
  removeNote: (key) => req('/api/notes/' + encodeURIComponent(key), { method: 'DELETE' }),

  /* 音频：列表与删除（上传走同一个 /api/upload，带 kind: 'audio'） */
  tracks: (params) => {
    const qs = new URLSearchParams(params || {}).toString()
    return req('/api/tracks' + (qs ? '?' + qs : ''))
  },
  removeTrack: (id) => req('/api/tracks/' + encodeURIComponent(id), { method: 'DELETE' }),

  /* 留言板：GET 与 POST 公开，PATCH(回信) 与 DELETE 需要口令 */
  messages: (params) => {
    const qs = new URLSearchParams(params || {}).toString()
    return req('/api/messages' + (qs ? '?' + qs : ''))
  },
  postMessage: (body) => req('/api/messages', { method: 'POST', body }),
  replyMessage: (id, reply) =>
    req('/api/messages/' + encodeURIComponent(id), { method: 'PATCH', body: { reply } }),
  removeMessage: (id) => req('/api/messages/' + encodeURIComponent(id), { method: 'DELETE' }),

  /* 碎碎念：GET 与轻表情回应公开，POST / PATCH / DELETE 需要登录态 */
  moments: (params) => {
    const qs = new URLSearchParams(params || {}).toString()
    return req('/api/moments' + (qs ? '?' + qs : ''))
  },
  postMoment: (body) => req('/api/moments', { method: 'POST', body }),
  updateMoment: (id, patch) => req('/api/moments/' + encodeURIComponent(id), { method: 'PATCH', body: patch }),
  removeMoment: (id) => req('/api/moments/' + encodeURIComponent(id), { method: 'DELETE' }),
  reactMoment: (id, emoji) =>
    req('/api/moments/' + encodeURIComponent(id) + '/react', { method: 'POST', body: { emoji } }),
}

export default Api
