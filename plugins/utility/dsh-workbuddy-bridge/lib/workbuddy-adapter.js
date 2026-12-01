import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { findSidebarSnapshot, findWorkbuddyDb, exportDirs } from './paths.js'

const MAX_TEXT = 20000

function readTitleMap(wbHome) {
  const file = findSidebarSnapshot(wbHome)
  const map = new Map()
  if (!file) return map
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const item of json.items || []) {
      if (item.id && item.title) map.set(String(item.id), String(item.title))
    }
  } catch {
    // ignore a torn snapshot
  }
  return map
}

function parseContent(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value.map((block) => {
      if (typeof block === 'string') return block
      if (block?.text) return String(block.text)
      if (block?.content) return parseContent(block.content)
      return ''
    }).filter(Boolean).join('\n')
  }
  if (value && typeof value === 'object') {
    if (value.text) return String(value.text)
    if (value.content) return parseContent(value.content)
  }
  return ''
}

function normalizeExportRecord(record, index) {
  if (!record || typeof record !== 'object') return null
  const sessionId = record.sessionId || record.conversationId || record.session_id || record.conversation_id
  const roleRaw = String(record.role || record.type || 'assistant').toLowerCase()
  const role = ['user', 'human'].includes(roleRaw) ? 'user'
    : ['tool', 'function'].includes(roleRaw) ? 'tool'
      : ['system', 'developer'].includes(roleRaw) ? 'system'
        : 'assistant'
  const text = parseContent(record.content ?? record.text ?? record.message ?? record.body)
  if (!sessionId || !text.trim()) return null
  const time = Number(record.time ?? record.timestamp ?? record.createdAt ?? record.created_at ?? 0)
  return {
    sessionId: String(sessionId),
    role,
    kind: 'text',
    seq: Number(record.seq ?? index),
    time,
    text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…（已截断）` : text,
  }
}

export function readWorkbuddyExports(wbHome, env = process.env) {
  const bySession = new Map()
  for (const dir of exportDirs(wbHome, env)) {
    if (!fs.existsSync(dir)) continue
    let files = []
    try {
      files = fs.readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.(jsonl|json)$/i.test(e.name))
        .map((e) => path.join(dir, e.name))
    } catch {
      continue
    }
    for (const file of files) {
      const raw = fs.readFileSync(file, 'utf8').trim()
      if (!raw) continue
      let records = []
      if (raw.startsWith('[')) {
        try {
          const parsed = JSON.parse(raw)
          records = Array.isArray(parsed) ? parsed : (parsed.messages || [])
        } catch {
          continue
        }
      } else {
        for (const line of raw.split('\n')) {
          if (!line.trim()) continue
          try {
            records.push(JSON.parse(line))
          } catch {
            // keep going
          }
        }
      }
      records.forEach((record, index) => {
        const message = normalizeExportRecord(record, index)
        if (!message) return
        if (!bySession.has(message.sessionId)) bySession.set(message.sessionId, [])
        bySession.get(message.sessionId).push(message)
      })
    }
  }
  for (const list of bySession.values()) {
    list.sort((a, b) => (a.time - b.time) || (a.seq - b.seq))
  }
  return bySession
}

export function listWorkbuddySessions({ wbHome, withMessages = false, query = '', limit = 100, env = process.env } = {}) {
  const dbPath = findWorkbuddyDb(wbHome)
  if (!dbPath) return []
  const titleMap = readTitleMap(wbHome)
  const exports = readWorkbuddyExports(wbHome, env)
  const needle = query.trim().toLowerCase()
  const sessions = []

  let db
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const rows = db.prepare(`
      SELECT id, cwd, title, custom_title, status, created_at, updated_at,
             last_activity_at, model, expert_id, source_mode, is_playground
      FROM sessions
      WHERE deleted_at IS NULL
      ORDER BY COALESCE(updated_at, created_at) DESC
    `).all()

    for (const row of rows) {
      const messages = exports.get(String(row.id)) || []
      const title = row.custom_title || titleMap.get(String(row.id)) || row.title || '未命名会话'
      const session = {
        source: 'workbuddy',
        id: String(row.id),
        title,
        cwd: row.cwd || '',
        createdAt: Number(row.created_at) || 0,
        updatedAt: Number(row.updated_at) || Number(row.created_at) || 0,
        status: row.status || '',
        model: row.model || '',
        expertId: row.expert_id || '',
        messageCount: messages.length,
        eventCount: null,
        path: dbPath,
        bytes: fs.statSync(dbPath).size,
        messageAvailability: messages.length ? 'exported' : 'metadata-only',
        messages: withMessages ? messages : [],
      }
      if (!needle || `${session.title} ${session.cwd} ${session.id} ${session.model}`.toLowerCase().includes(needle)) {
        sessions.push(session)
      }
    }
  } finally {
    db?.close()
  }

  return limit > 0 ? sessions.slice(0, limit) : sessions
}

export function getWorkbuddySession(id, { wbHome, env = process.env } = {}) {
  return listWorkbuddySessions({ wbHome, withMessages: true, limit: 0, env })
    .find((s) => s.id === id || s.id.startsWith(id)) || null
}

export function readWorkbuddyStats({ wbHome, env = process.env } = {}) {
  const sessions = listWorkbuddySessions({ wbHome, limit: 0, env })
  return {
    sessions: sessions.length,
    messages: sessions.reduce((n, s) => n + s.messageCount, 0),
    metadataOnly: sessions.filter((s) => s.messageAvailability === 'metadata-only').length,
    dbPath: findWorkbuddyDb(wbHome),
  }
}
