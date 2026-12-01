import fs from 'node:fs'
import path from 'node:path'
import { findDshSessionFiles } from './paths.js'
import { decodeSessionFile } from './zstd-frames.js'

const TEXT_TYPES = new Set(['text', 'output_text', 'input_text', 'plain', 'reasoning_text'])
const MAX_TEXT = 20000

function flattenBlocks(input, out = []) {
  if (input == null) return out
  if (typeof input === 'string') {
    out.push({ text: input, kind: 'text' })
    return out
  }
  if (Array.isArray(input)) {
    for (const item of input) flattenBlocks(item, out)
    return out
  }
  if (typeof input !== 'object') return out

  const type = String(input.type || '')
  if (type === 'reasoning' || type === 'thinking') {
    const text = input.text ?? input.reasoning ?? ''
    if (text) out.push({ text: String(text), kind: 'reasoning' })
  } else if (TEXT_TYPES.has(type)) {
    const text = input.text ?? input.value ?? ''
    if (text) out.push({ text: String(text), kind: 'text' })
  } else if (type === 'image' || type === 'input_image' || type === 'attachment') {
    const a = input.attachment || input.image || {}
    const name = a.name || input.name || a.attachmentId || input.attachmentId || '图片'
    out.push({ text: `[图片: ${name}]`, kind: 'attachment' })
  } else if (type === 'tool-call' || type === 'tool_call') {
    const name = input.name || input.toolName || 'tool'
    out.push({ text: `[工具调用: ${name}]`, kind: 'tool' })
  } else if (type === 'tool_result' || type === 'tool-result') {
    flattenBlocks(input.content, out)
  } else if (typeof input.text === 'string' && input.text) {
    out.push({ text: input.text, kind: 'text' })
  } else if (input.content != null) {
    flattenBlocks(input.content, out)
  }
  return out
}

function makeMessage(role, blocks, event, extra = {}) {
  const text = blocks.map((b) => b.text).join('\n').trim()
  if (!text) return null
  const id = extra.id || event?.data?.message?.id || event?.data?.id
  const kind = blocks.some((b) => b.kind === 'text') ? 'text' : blocks[0]?.kind || 'text'
  return {
    role,
    kind,
    seq: extra.seq ?? event?.seq ?? 0,
    time: extra.time ?? event?.time ?? 0,
    text: text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…（已截断）` : text,
    ...(id ? { id: String(id) } : {}),
    ...extra.meta,
  }
}

function messageKey(message) {
  if (message.id) return `${message.role}:${message.id}`
  return `${message.role}:${message.seq}:${message.text.slice(0, 80)}`
}

function parseEvents(events) {
  const messages = []
  const chunkMessages = []
  const seen = new Set()
  let title = ''
  let toolCalls = 0
  let eventsWithChunks = 0

  const push = (target, message) => {
    if (!message) return
    const key = messageKey(message)
    if (seen.has(key)) return
    seen.add(key)
    target.push(message)
  }

  for (const event of events) {
    const type = event.type || ''
    const data = event.data || {}

    if (type === 'session/title' && data.title) {
      title = String(data.title)
      continue
    }
    if (type === 'tool/call') {
      toolCalls++
      continue
    }

    if (type.endsWith('-chunks') || type === 'assistant/chunk') {
      const items = data.chunks || data.items || data.deltas || (data.text ? [data] : [])
      let time = Number(data.time0 ?? event.time ?? 0)
      items.forEach((item, index) => {
        const text = typeof item === 'string' ? item : (item.text ?? item.delta ?? item.data?.text ?? '')
        if (!text) return
        time += Number(item?.dt ?? 0)
        push(chunkMessages, makeMessage('assistant', [{ text: String(text), kind: 'text' }], event, {
          seq: Number(data.seq0 ?? event.seq ?? 0) + index,
          time,
          meta: { chunk: true },
        }))
      })
      eventsWithChunks++
      continue
    }

    if (type === 'agent/inbox/spliced') {
      for (const inserted of data.inserted || []) {
        const role = inserted.role === 'assistant' ? 'assistant' : inserted.role === 'system' ? 'system' : 'user'
        push(messages, makeMessage(role, flattenBlocks(inserted.content), event, {
          id: inserted.id,
          seq: event.seq,
          time: event.time,
        }))
      }
      continue
    }

    let role = null
    if (type === 'user/message') role = 'user'
    else if (type === 'assistant/message') role = 'assistant'
    else if (type === 'tool/result') role = 'tool'
    else if (type === 'system/message') role = 'system'
    else if (type === 'developer/message') role = 'developer'
    if (!role) continue

    const message = data.message || data
    push(messages, makeMessage(role, flattenBlocks(message.content ?? data.content), event, {
      id: message.id,
      seq: event.seq,
      time: event.time,
    }))
  }

  // Chunk rows and assistant/message rows describe the same history; prefer
  // the folded messages and only use raw chunks when no folded message exists.
  if (!messages.some((m) => m.role === 'assistant') && chunkMessages.length) {
    messages.push(...chunkMessages)
  }

  messages.sort((a, b) => (a.seq - b.seq) || (a.time - b.time))
  if (!title) {
    const firstUser = messages.find((m) => m.role === 'user')
    title = firstUser ? firstUser.text.split('\n').filter(Boolean).pop()?.slice(0, 60) || '未命名会话' : '未命名会话'
  }

  return { messages, title, toolCalls, eventsWithChunks }
}

function parseSessionFile(filePath) {
  const text = decodeSessionFile(filePath, fs)
  const events = []
  let header = null
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const event = JSON.parse(line)
      if (event.type === 'session' && !header) header = event
      else events.push(event)
    } catch {
      // tolerate a partially flushed tail frame
    }
  }
  if (!header) throw new Error(`missing session header: ${filePath}`)
  return { header, events }
}

export function listDshSessions({ dshHome, withMessages = false, query = '', limit = 100 } = {}) {
  const files = findDshSessionFiles(dshHome)
  const needle = query.trim().toLowerCase()
  const sessions = []

  for (const file of files) {
    let parsed
    try {
      parsed = parseSessionFile(file)
    } catch (error) {
      sessions.push({
        source: 'dsh',
        id: path.basename(path.dirname(file)),
        title: '会话解析失败',
        cwd: '',
        createdAt: 0,
        updatedAt: 0,
        messageCount: 0,
        path: file,
        error: error.message,
        messages: [],
        messageAvailability: 'error',
      })
      continue
    }

    const { header, events } = parsed
    const folded = parseEvents(events)
    const lastTime = events.reduce((max, e) => Math.max(max, Number(e.time) || 0), Number(header.createdAt) || 0)
    const stats = fs.statSync(file)
    const session = {
      source: 'dsh',
      id: String(header.id || path.basename(path.dirname(file))),
      title: folded.title,
      cwd: header.cwd || '',
      createdAt: Number(header.createdAt) || 0,
      updatedAt: lastTime,
      messageCount: folded.messages.length,
      eventCount: events.length,
      toolCalls: folded.toolCalls,
      path: file,
      bytes: stats.size,
      messageAvailability: 'full',
      messages: withMessages ? folded.messages : [],
    }

    if (!needle || `${session.title} ${session.cwd} ${session.id} ${withMessages ? folded.messages.map((m) => m.text).join(' ') : ''}`.toLowerCase().includes(needle)) {
      sessions.push(session)
    }
  }

  sessions.sort((a, b) => b.updatedAt - a.updatedAt)
  return limit > 0 ? sessions.slice(0, limit) : sessions
}

export function getDshSession(id, { dshHome } = {}) {
  const session = listDshSessions({ dshHome, withMessages: true, limit: 0 }).find((s) => s.id === id || s.id.endsWith(id))
  return session || null
}

export function readDshStats({ dshHome } = {}) {
  const sessions = listDshSessions({ dshHome, limit: 0 })
  return {
    sessions: sessions.length,
    messages: sessions.reduce((n, s) => n + s.messageCount, 0),
    toolCalls: sessions.reduce((n, s) => n + (s.toolCalls || 0), 0),
    bytes: sessions.reduce((n, s) => n + (s.bytes || 0), 0),
    errors: sessions.filter((s) => s.error).length,
  }
}
