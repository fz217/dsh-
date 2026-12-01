import assert from 'node:assert/strict'
import os from 'node:os'
import { decodeZstdFrames } from '../lib/zstd-frames.js'
import { listDshSessions } from '../lib/dsh-adapter.js'
import { listWorkbuddySessions } from '../lib/workbuddy-adapter.js'
import { listSessions, stats, exportSessions } from '../lib/model.js'
import { writeOfflineReport, renderReportHtml, buildReportData } from '../lib/report.js'
import fs from 'node:fs'
import path from 'node:path'

const home = os.homedir()
const dshHome = `${home}/.dsh`
const wbHome = `${home}/.workbuddy`

const dshSessions = listDshSessions({ dshHome, withMessages: true, limit: 0 })
assert.ok(dshSessions.length > 0, '应能发现 dsh 会话')
const withMessages = dshSessions.find((s) => s.messageCount > 0)
assert.ok(withMessages, '应能解析出至少一条 dsh 消息')
const roles = new Set(withMessages.messages.map((m) => m.role))
assert.ok(roles.has('user'), '应包含用户消息')
assert.ok(roles.has('assistant'), '应包含助手消息')
console.log(`✅ dsh 会话 ${dshSessions.length} 个，样例「${withMessages.title}」消息 ${withMessages.messageCount} 条`)

const firstFile = withMessages.path
const text = decodeZstdFrames(fs.readFileSync(firstFile))
assert.ok(text.includes('"type":"session"'), 'zstd 多帧应解出 session header')
console.log(`✅ zstd 多帧解码：${text.length} 字符`)

const wbSessions = listWorkbuddySessions({ wbHome, limit: 0 })
assert.ok(wbSessions.length > 0, '应能读取 WorkBuddy 会话元数据')
assert.ok(wbSessions[0].title, 'WorkBuddy 会话应有标题')
console.log(`✅ WorkBuddy 会话 ${wbSessions.length} 个`)

const merged = listSessions({ source: 'all', limit: 10 })
assert.ok(merged.some((s) => s.source === 'dsh') && merged.some((s) => s.source === 'workbuddy'), '应合并两端会话')
const counts = stats()
assert.ok(counts.dsh.sessions > 0 && counts.workbuddy.sessions > 0)
console.log('✅ 统一检索与统计通过')

const md = exportSessions([withMessages], 'md')
assert.ok(md.includes(`# ${withMessages.title}`))
const json = exportSessions([withMessages], 'json')
assert.ok(JSON.parse(json).length === 1)
console.log('✅ Markdown / JSON 导出通过')

const data = buildReportData({ dshHome, wbHome, limit: 20 })
assert.ok(data.sessions.length > 0 && data.config.dshHome === dshHome)
const html = renderReportHtml(data)
assert.ok(html.includes('window.__BRIDGE_DATA__'), '数据应内嵌')
assert.ok(html.includes('<style>'), '样式应内嵌')
assert.ok(!html.includes('src="/app.js"'), '不应引用外部脚本')
assert.ok(!html.includes('href="/style.css"'), '不应引用外部样式')
const uiJs = fs.readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8')
assert.ok(!/\bfetch\s*\(|new\s+WebSocket|XMLHttpRequest|\/api\//.test(uiJs), '界面代码不应包含网络调用')
assert.ok(!html.includes('<script src=') && !html.includes('<link rel="stylesheet" href='), '不应引用外部资源')
console.log(`✅ 离线自包含 HTML 生成：${html.length} 字符，0 网络调用`)

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dshwb-'))
const out = path.join(tmpDir, 'report.html')
const result = writeOfflineReport({ out, dshHome, wbHome, limit: 20, open: false })
assert.ok(fs.existsSync(result.file) && fs.statSync(result.file).size > 0)
assert.ok(result.sessions > 0)
console.log(`✅ 离线报告落盘：${result.file}`)
