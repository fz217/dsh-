#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { listSessions, getSession, stats, exportSessions, resolveHomes } from '../lib/model.js'
import { writeOfflineReport } from '../lib/report.js'
import { installAll, installWorkbuddySkill, installDshPlugin, installStatus } from '../lib/install.js'
import { findDshSessionFiles, findWorkbuddyDb } from '../lib/paths.js'

const argv = process.argv.slice(2)
const command = argv[0] || 'help'
const flags = {}
const positional = []

for (let i = 1; i < argv.length; i++) {
  const arg = argv[i]
  if (arg.startsWith('--')) {
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next && !next.startsWith('--')) {
      flags[key] = next
      i++
    } else flags[key] = true
  } else if (arg.startsWith('-')) {
    const key = arg.slice(1)
    const next = argv[i + 1]
    if (next && !next.startsWith('-')) {
      flags[key] = next
      i++
    } else flags[key] = true
  } else positional.push(arg)
}

const source = flags.s || flags.source || 'all'
const limit = Number(flags.n || flags.limit || 50)
const query = flags.q || flags.query || ''

function shortSession(session) {
  return [
    `[${session.source}] ${session.id.slice(0, 12)}`,
    session.title,
    `消息 ${session.messageCount}`,
    session.updatedAt ? new Date(session.updatedAt).toLocaleString('zh-CN') : '',
  ].join(' | ')
}

async function main() {
  if (command === 'help' || command === '-h' || command === '--help') {
    console.log(`dsh-workbuddy-bridge — dsh ↔ WorkBuddy 会话/历史互通

用法:
  dshwb status                          检查数据源与安装状态
  dshwb list [-s dsh|workbuddy] [-q 关键词] [-n 20] [--json]
  dshwb show <会话ID> [-s 来源] [--md]
  dshwb export --out <文件> [--format md|json] [-s 来源] [-q 关键词] [--id 会话ID]
  dshwb ui [--out <文件>] [--no-open]    生成自包含离线 HTML 并用 file:// 打开
                                        （默认桌面 dsh-workbuddy-bridge.html）
  dshwb install [--target both|dsh|workbuddy] [--profile web]

说明：全程本地文件直读，不启动 HTTP 服务、不监听端口、不发起任何网络请求。

环境变量:
  DSH_HOME          默认 ~/.dsh
  WORKBUDDY_HOME    默认 ~/.workbuddy
  WORKBUDDY_EXPORT_DIR  追加的 WorkBuddy 消息导出目录
`)
    return
  }

  if (command === 'status' || command === 'doctor') {
    const homes = resolveHomes()
    const counts = stats()
    const installed = installStatus()
    console.log(JSON.stringify({ homes, counts, installed }, null, 2))
    console.log(`\ndsh 会话文件: ${findDshSessionFiles(homes.dshHome).length}`)
    console.log(`WorkBuddy 数据库: ${findWorkbuddyDb(homes.wbHome) || '未找到'}`)
    return
  }

  if (command === 'list') {
    const sessions = listSessions({ source, query, limit, withMessages: false })
    if (flags.json) console.log(JSON.stringify(sessions, null, 2))
    else {
      console.log(`共 ${sessions.length} 个会话：`)
      sessions.forEach((s) => console.log(shortSession(s)))
      if (!sessions.some((s) => s.messageAvailability === 'full')) {
        console.log('\n提示：WorkBuddy 正文不在本地数据库，可用 JSONL 导出补全。')
      }
    }
    return
  }

  if (command === 'show') {
    const id = positional[0]
    if (!id) throw new Error('用法: dshwb show <会话ID> [-s dsh|workbuddy]')
    const session = getSession(source === 'all' ? 'dsh' : source, id)
    if (!session) throw new Error(`未找到会话 ${id}`)
    console.log(flags.md ? exportSessions([session], 'md') : JSON.stringify(session, null, 2))
    return
  }

  if (command === 'export') {
    const out = flags.out
    if (!out || typeof out !== 'string') throw new Error('用法: dshwb export --out <文件> [--format md|json]')
    const format = flags.format || 'json'
    let sessions
    if (flags.id) {
      const session = getSession(source === 'all' ? 'dsh' : source, String(flags.id))
      sessions = session ? [session] : []
    } else {
      sessions = listSessions({ source, query, limit: flags.id ? 0 : limit, withMessages: true })
    }
    const text = exportSessions(sessions, format)
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
    fs.writeFileSync(out, text, 'utf8')
    console.log(`已导出 ${sessions.length} 个会话 → ${path.resolve(out)}`)
    return
  }

  if (command === 'ui') {
    const result = writeOfflineReport({
      out: typeof flags.out === 'string' ? flags.out : undefined,
      open: !flags['no-open'] && !flags.open ? true : Boolean(flags.open),
    })
    console.log(`离线界面已生成：${result.file}`)
    console.log(`包含 ${result.sessions} 个会话，${(result.bytes / 1024 / 1024).toFixed(2)} MB，纯 file:// 打开，无网络传输。`)
    return
  }

  if (command === 'install') {
    const target = flags.target || 'both'
    let result
    if (target === 'dsh') result = { dsh: installDshPlugin({ profile: flags.profile || 'web' }) }
    else if (target === 'workbuddy') result = { workbuddy: installWorkbuddySkill() }
    else result = installAll({ profile: flags.profile || 'web' })
    console.log(JSON.stringify(result, null, 2))
    return
  }

  throw new Error(`未知命令: ${command}（运行 dshwb help 查看用法）`)
}

main().catch((error) => {
  console.error(`错误: ${error?.message || error}`)
  process.exitCode = 1
})
