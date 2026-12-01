/* Offline-only UI. All data comes from the embedded snapshot below. */
const SNAPSHOT = window.__BRIDGE_DATA__ || { sessions: [], stats: {}, config: {} }

for (const session of SNAPSHOT.sessions || []) {
  session._search = [
    session.title, session.cwd, session.id, session.model,
    ...(session.messages || []).map((m) => m.text),
  ].join(' ').toLowerCase()
}

const state = {
  source: 'all',
  query: '',
  limit: 100,
  sessions: [],
  current: null,
}

const $ = (id) => document.getElementById(id)

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text != null) node.textContent = String(text)
  return node
}

function fmtTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('zh-CN', { hour12: false })
}

function renderStats() {
  const d = SNAPSHOT.stats?.dsh || {}
  const w = SNAPSHOT.stats?.workbuddy || {}
  const cards = [
    ['dsh 会话', d.sessions ?? 0, `消息 ${d.messages ?? 0} · 工具调用 ${d.toolCalls ?? 0}`],
    ['dsh 体积', `${((d.bytes ?? 0) / 1024 / 1024).toFixed(1)} MB`, `解析失败 ${d.errors ?? 0}`],
    ['WorkBuddy 会话', w.sessions ?? 0, `已导出消息 ${w.messages ?? 0}`],
    ['仅元数据', w.metadataOnly ?? 0, '正文需要 JSONL 导出'],
  ]
  $('stats').replaceChildren(...cards.map(([label, value, sub]) => {
    const card = el('div', 'stat-card')
    card.append(el('div', 'label', label), el('div', 'value', value), el('div', 'sub', sub))
    return card
  }))
}

function loadSessions() {
  const q = state.query.trim().toLowerCase()
  let list = (SNAPSHOT.sessions || []).filter((session) => {
    if (state.source !== 'all' && session.source !== state.source) return false
    return !q || session._search.includes(q)
  })
  if (state.limit > 0) list = list.slice(0, state.limit)
  state.sessions = list
  $('list-count').textContent = `${list.length} 个会话`
  renderList()
}

function renderList() {
  const nodes = state.sessions.map((session) => {
    const active = state.current && state.current.id === session.id && state.current.source === session.source
    const item = el('div', `session-item${active ? ' active' : ''}`)
    const top = el('div', 'session-top')
    top.append(
      el('span', `badge ${session.source}`, session.source === 'dsh' ? 'dsh' : 'WB'),
      el('span', 'session-title', session.title),
    )
    const meta = el('div', 'session-meta')
    meta.append(
      el('span', '', `消息 ${session.messageCount}`),
      el('span', '', fmtTime(session.updatedAt)),
      session.messageAvailability === 'metadata-only' ? el('span', '', '仅元数据') : null,
    )
    item.append(top, meta, el('div', 'session-path', session.cwd || session.id))
    item.addEventListener('click', () => selectSession(session))
    return item
  })
  if (!nodes.length) nodes.push(el('div', 'empty', '没有匹配的会话'))
  $('session-list').replaceChildren(...nodes)
}

function selectSession(session) {
  state.current = session
  renderList()
  renderDetail(session)
}

function renderDetail(session) {
  $('detail-empty').hidden = true
  $('detail').hidden = false
  $('detail-badge').textContent = session.source === 'dsh' ? 'dsh' : 'WorkBuddy'
  $('detail-badge').className = `badge ${session.source}`
  $('detail-title').textContent = session.title
  $('detail-meta').textContent = `ID ${session.id} · 工作目录 ${session.cwd || '—'} · 更新 ${fmtTime(session.updatedAt)} · 消息 ${session.messageCount}`

  const note = $('detail-note')
  if (session.messageAvailability === 'metadata-only') {
    note.hidden = false
    note.textContent = 'WorkBuddy 会话正文未保存在本地数据库；这里只显示元数据。把导出的 JSONL 放进 ~/.workbuddy/exports/bridge/ 后重新运行 dshwb ui 即可补全历史。'
  } else {
    note.hidden = true
  }

  const roleNames = { user: '用户', assistant: '助手', tool: '工具', system: '系统', developer: '开发' }
  const nodes = []
  for (const message of session.messages || []) {
    const cls = ['message', message.role, message.kind === 'reasoning' ? 'reasoning' : ''].filter(Boolean).join(' ')
    const node = el('div', cls)
    const head = el('div', 'message-head')
    head.append(
      el('span', '', `${roleNames[message.role] || message.role}${message.kind === 'reasoning' ? ' · 思考' : ''}`),
      el('span', '', fmtTime(message.time)),
    )
    node.append(head, el('div', 'message-text', message.text))
    nodes.push(node)
  }
  if (!nodes.length) nodes.push(el('div', 'empty', '没有可显示的消息正文'))
  $('messages').replaceChildren(...nodes)
  $('messages').scrollTop = 0
}

function sessionToMarkdown(session) {
  const lines = [
    `# ${session.title}`, '',
    `- 来源：${session.source}`,
    `- 会话 ID：${session.id}`,
    `- 工作目录：${session.cwd || '—'}`,
    `- 更新时间：${fmtTime(session.updatedAt)}`,
    `- 消息数：${session.messageCount}`, '',
  ]
  if (session.messageAvailability === 'metadata-only') {
    lines.push('> WorkBuddy 会话正文未保存在本地数据库，此处仅含元数据。', '')
  }
  const roleNames = { user: '用户', assistant: '助手', tool: '工具', system: '系统', developer: '开发' }
  for (const message of session.messages || []) {
    lines.push(`## ${roleNames[message.role] || message.role} · ${fmtTime(message.time)}`, '', message.text, '')
  }
  return lines.join('\n')
}

function downloadText(text, filename, mime) {
  const blob = new Blob([text], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function safeFilename(title) {
  return String(title).replace(/[\\/:*?"<>|]/g, '_').slice(0, 40) || 'session'
}

function exportCurrent(format) {
  if (!state.current) return
  const session = state.current
  if (format === 'json') {
    downloadText(JSON.stringify(session, null, 2), `${safeFilename(session.title)}.json`, 'application/json;charset=utf-8')
  } else {
    downloadText(sessionToMarkdown(session), `${safeFilename(session.title)}.md`, 'text/markdown;charset=utf-8')
  }
}

function copyText(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const area = document.createElement('textarea')
  area.value = text
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  document.execCommand('copy')
  area.remove()
  return Promise.resolve()
}

function showConfig() {
  $('config-body').textContent = JSON.stringify({
    config: SNAPSHOT.config || {},
    generatedAt: SNAPSHOT.generatedAt ? fmtTime(SNAPSHOT.generatedAt) : '—',
    embeddedSessions: (SNAPSHOT.sessions || []).length,
  }, null, 2)
  $('config-modal').hidden = false
}

let timer
$('search').addEventListener('input', (event) => {
  state.query = event.target.value
  clearTimeout(timer)
  timer = setTimeout(loadSessions, 160)
})
$('limit').addEventListener('change', (event) => {
  state.limit = Number(event.target.value)
  loadSessions()
})
$('source-filter').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-source]')
  if (!button) return
  state.source = button.dataset.source
  Array.from($('source-filter').children).forEach((b) => b.classList.toggle('active', b === button))
  loadSessions()
})
$('btn-refresh').addEventListener('click', loadSessions)
$('btn-copy').addEventListener('click', async () => {
  if (!state.current) return
  const text = (state.current.messages || []).map((m) => `${m.role}: ${m.text}`).join('\n\n')
  try {
    await copyText(text)
    $('btn-copy').textContent = '已复制'
    setTimeout(() => { $('btn-copy').textContent = '复制上下文' }, 1500)
  } catch (error) {
    alert(`复制失败：${error.message}`)
  }
})
$('btn-export-md').addEventListener('click', () => exportCurrent('md'))
$('btn-export-json').addEventListener('click', () => exportCurrent('json'))
$('btn-config').addEventListener('click', showConfig)
$('btn-close-config').addEventListener('click', () => { $('config-modal').hidden = true })
$('config-modal').addEventListener('click', (e) => {
  if (e.target === $('config-modal')) $('config-modal').hidden = true
})

$('health').textContent = '离线直读 · 无网络'
$('health').className = 'pill ok'
renderStats()
loadSessions()
