import { resolveDshHome, resolveWorkbuddyHome } from './paths.js'
import { listDshSessions, getDshSession, readDshStats } from './dsh-adapter.js'
import { listWorkbuddySessions, getWorkbuddySession, readWorkbuddyStats } from './workbuddy-adapter.js'

export function resolveHomes(env = process.env) {
  return {
    dshHome: resolveDshHome(env),
    wbHome: resolveWorkbuddyHome(env),
  }
}

export function listSessions({
  source = 'all',
  query = '',
  limit = 100,
  withMessages = false,
  dshHome,
  wbHome,
  env = process.env,
} = {}) {
  const homes = resolveHomes(env)
  const dsh = dshHome || homes.dshHome
  const wb = wbHome || homes.wbHome
  const out = []

  if (source === 'all' || source === 'dsh') {
    out.push(...listDshSessions({ dshHome: dsh, query, limit: 0, withMessages }))
  }
  if (source === 'all' || source === 'workbuddy') {
    out.push(...listWorkbuddySessions({ wbHome: wb, query, limit: 0, withMessages, env }))
  }

  out.sort((a, b) => b.updatedAt - a.updatedAt)
  return limit > 0 ? out.slice(0, limit) : out
}

export function getSession(source, id, { dshHome, wbHome, env = process.env } = {}) {
  const homes = resolveHomes(env)
  if (source === 'dsh') return getDshSession(id, { dshHome: dshHome || homes.dshHome })
  if (source === 'workbuddy') return getWorkbuddySession(id, { wbHome: wbHome || homes.wbHome, env })
  return null
}

export function stats({ dshHome, wbHome, env = process.env } = {}) {
  const homes = resolveHomes(env)
  return {
    dsh: readDshStats({ dshHome: dshHome || homes.dshHome }),
    workbuddy: readWorkbuddyStats({ wbHome: wbHome || homes.wbHome, env }),
  }
}

export function toMarkdown(session) {
  if (!session) return ''
  const lines = [
    `# ${session.title}`,
    '',
    `- 来源：${session.source}`,
    `- 会话 ID：${session.id}`,
    `- 工作目录：${session.cwd || '—'}`,
    `- 更新时间：${session.updatedAt ? new Date(session.updatedAt).toLocaleString('zh-CN') : '—'}`,
    `- 消息数：${session.messageCount}`,
    '',
  ]
  if (session.messageAvailability === 'metadata-only') {
    lines.push('> WorkBuddy 会话正文未保存在本地数据库，此处仅含元数据。可用 `dshwb export` 导入导出的 JSONL 后补全。', '')
  }
  for (const message of session.messages || []) {
    const label = ({ user: '用户', assistant: '助手', tool: '工具', system: '系统', developer: '开发' })[message.role] || message.role
    lines.push(`## ${label}${message.kind === 'reasoning' ? '（思考）' : ''} · ${message.time ? new Date(message.time).toLocaleString('zh-CN') : ''}`)
    lines.push('', message.text, '')
  }
  return lines.join('\n')
}

export function exportSessions(sessions, format = 'json') {
  if (format === 'md' || format === 'markdown') {
    return sessions.map(toMarkdown).join('\n\n---\n\n')
  }
  return JSON.stringify(sessions, null, 2)
}
