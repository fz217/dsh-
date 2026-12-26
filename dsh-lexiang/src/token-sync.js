/**
 * Automatic Lexiang token sync from the local WorkBuddy desktop connector store.
 *
 * WorkBuddy keeps `connector-states.json` under `~/.workbuddy/connectors/<userId>/`.
 * `headerOverrides.lexiang.Authorization` is AES-256-GCM encrypted with a key
 * derived via HKDF-SHA256(masterKey + userId, salt, 'workbuddy-oauth-credentials-v1').
 * Lexiang's `lx_at_` access token expires (~6h); when it lapses, DSH's stored
 * LEXIANG_TOKEN returns 401. This module recovers WorkBuddy's current token,
 * verifies it live with a fresh client before adopting, and persists it via
 * `credentialStore.set('LEXIANG_TOKEN', token)`. Plain tokens are never logged.
 */

import fs from 'node:fs/promises'
import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import { LexiangMcpClient } from './mcp-client.js'

const HKDF_INFO = 'workbuddy-oauth-credentials-v1'
const AAD_SCOPE = 'connector-states:headerOverrides:lexiang'
const HKDF_SALT_LEN = 16

function decryptField(userId, saltBuf, aesKey, envelope) {
  const iv = Buffer.from(String(envelope?.iv || ''), 'base64')
  const tag = Buffer.from(String(envelope?.tag || ''), 'base64')
  const ct = Buffer.from(String(envelope?.ct || ''), 'base64')
  if (iv.length !== 12 || tag.length !== 16 || !ct.length) throw new Error('Bad encrypted field envelope')
  const aad = Buffer.from(`${userId}|${AAD_SCOPE}|Authorization`, 'utf8')
  const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8')
}

function extractTokenFromDoc(doc, userId, masterKey) {
  const saltB64 = doc?.encryption?.salt
  const envelope = doc?.headerOverrides?.lexiang?.Authorization
  if (!saltB64 || !envelope) return null
  const saltBuf = Buffer.from(String(saltB64), 'base64')
  // Node hkdfSync accepts raw salt buffer directly.
  const ikm = Buffer.concat([masterKey, Buffer.from(String(userId), 'utf8')])
  const key = Buffer.from(crypto.hkdfSync('sha256', ikm, saltBuf, HKDF_INFO, 32))
  void HKDF_SALT_LEN
  const raw = decryptField(userId, saltBuf, key, envelope)
  const token = raw.replace(/^Bearer\s+/i, '').trim()
  return /^lx_(?:at|rt)_[A-Za-z0-9_-]{20,}$/.test(token) && token.startsWith('lx_at_') ? token : null
}

export function createTokenSyncer({ credentialStore, getCurrentConfig, logger = console, workbuddyHome, clientFactory } = {}) {
  const home = workbuddyHome || process.env.WORKBUDDY_HOME || path.join(os.homedir(), '.workbuddy')
  const makeClient = clientFactory || ((config) => new LexiangMcpClient(config, logger))
  const fileCache = new Map() // filePath -> { mtimeMs, size, token, fileMtime }
  const masterKeyCache = new Map()
  let inFlight = null
  let lastOutcome = { at: 0, ok: null, source: 'none', message: '尚未触发同步' }

  async function readMasterKey(keyPath) {
    if (masterKeyCache.has(keyPath)) return masterKeyCache.get(keyPath)
    const buf = await fs.readFile(keyPath)
    if (buf.length !== 32) throw new Error(`WorkBuddy 主密钥长度异常：${keyPath}`)
    masterKeyCache.set(keyPath, buf)
    return buf
  }

  async function candidateEntries() {
    const root = path.join(home, 'connectors')
    let userDirs = []
    try { userDirs = await fs.readdir(root) } catch { return [] }
    const found = []
    for (const uid of userDirs) {
      if (!uid || uid === '.' || uid === '..') continue
      let masterKey
      try {
        masterKey = await readMasterKey(path.join(root, uid, '.master.key'))
      } catch { continue }
      for (const filename of ['connector-states.json', 'connector-states.v3.json']) {
        const full = path.join(root, uid, filename)
        try {
          const st = await fs.stat(full)
          const cached = fileCache.get(full)
          let token
          if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
            token = cached.token
          } else {
            const doc = JSON.parse(await fs.readFile(full, 'utf8'))
            token = extractTokenFromDoc(doc, uid, masterKey)
            fileCache.set(full, { mtimeMs: st.mtimeMs, size: st.size, token })
          }
          if (token) found.push({ token, mtimeMs: st.mtimeMs, source: `${uid}/${filename}` })
        } catch { /* unreadable or decrypt mismatch — skip silently */ }
      }
    }
    // Newest WorkBuddy file first; dedupe token strings keeping newest mtime.
    found.sort((a, b) => b.mtimeMs - a.mtimeMs)
    const seen = new Set()
    const out = []
    for (const item of found) {
      if (seen.has(item.token)) continue
      seen.add(item.token)
      out.push(item)
    }
    return out
  }

  async function verifyToken(token, baseConfig) {
    const probe = makeClient({ ...baseConfig, token, timeoutMs: Math.min(baseConfig.timeoutMs || 30000, 15000) })
    const res = await probe.callTool('whoami', {})
    if (!res || (res.code != null && Number(res.code) !== 0)) {
      const msg = res?.message || '令牌验证未通过'
      const err = new Error(String(msg))
      err.code = res?.code
      throw err
    }
    const data = res.data || res
    return {
      org: data?.company?.name || data?.organization?.name || '',
      user: data?.user?.name || data?.name || '',
      rootEntryId: data?.personal_space?.root_entry_id || '',
    }
  }

  function maskToken(t) {
    return t ? `${t.slice(0, 6)}***${t.slice(-4)}` : ''
  }

  async function doSync({ force = false, excludeCurrentToken = false } = {}) {
    const baseConfig = await getCurrentConfig()
    const currentToken = (baseConfig?.token || '').trim()
    const candidates = await candidateEntries()
    if (!candidates.length) {
      lastOutcome = { at: Date.now(), ok: false, source: 'workbuddy', message: 'WorkBuddy 本地未找到已绑定的乐享连接器 token' }
      return { ...lastOutcome, token_masked: maskToken(currentToken) }
    }

    // Order: non-current candidates first (freshest WorkBuddy mtime first).
    let pool = candidates.filter(c => c.token !== currentToken)
    if (pool.length === 0 && !excludeCurrentToken) pool = candidates

    if (!force) {
      // Periodic background tick: nothing new in WorkBuddy beyond current token.
      if (pool.length === 0 || (pool.length === 1 && pool[0].token === currentToken)) {
        return { ok: true, changed: false, source: 'none', message: 'WorkBuddy 与 DSH 令牌一致', token_masked: maskToken(currentToken) }
      }
    }

    const errors = []
    for (const item of pool) {
      try {
        const info = await verifyToken(item.token, baseConfig)
        let persisted = true
        if (item.token !== currentToken) {
          if (typeof credentialStore?.set === 'function') {
            try {
              await credentialStore.set('LEXIANG_TOKEN', item.token)
            } catch (setErr) {
              persisted = false
              logger.warn?.('[dsh-lexiang] credentialStore.set failed:', setErr?.message || setErr)
            }
          } else {
            persisted = false
          }
        }
        lastOutcome = {
          at: Date.now(), ok: true, source: 'workbuddy',
          message: item.token !== currentToken ? `已从 WorkBuddy 自动同步新令牌（${info.org || '乐享'}）` : '当前令牌在线验证有效',
          org: info.org,
          persisted,
        }
        return {
          ...lastOutcome,
          changed: item.token !== currentToken,
          token_masked: maskToken(item.token),
          // Returned to caller so in-memory client can also adopt immediately if persistence failed.
          _token: item.token,
        }
      } catch (err) {
        errors.push(`${item.source}: ${err?.code || ''} ${String(err?.message || err).slice(0, 80)}`.trim())
        if (!force) break // In background tick, only consider the newest WorkBuddy token.
      }
    }

    lastOutcome = {
      at: Date.now(), ok: false, source: 'workbuddy',
      message: `WorkBuddy 候选令牌均验证失败：${errors.join('；') || '无可用候选'}`,
    }
    return { ...lastOutcome, token_masked: maskToken(currentToken) }
  }

  function sync(options = {}) {
    if (inFlight) return inFlight
    inFlight = doSync(options)
      .catch(err => {
        lastOutcome = { at: Date.now(), ok: false, source: 'workbuddy', message: `同步异常：${err?.message || err}` }
        return { ...lastOutcome }
      })
      .finally(() => { inFlight = null })
    return inFlight
  }

  function getLastOutcome() {
    return { ...lastOutcome }
  }

  return { sync, verifyToken, getLastOutcome, candidateEntries }
}
