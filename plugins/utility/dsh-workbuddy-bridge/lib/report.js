import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { listSessions, stats, resolveHomes } from './model.js'
import { findDshSessionFiles, findWorkbuddyDb, resolveWorkbuddyUserDir } from './paths.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const UI_DIR = path.join(ROOT, 'ui')

export function buildReportData({ dshHome, wbHome, env = process.env, limit = 0, query = '' } = {}) {
  const homes = resolveHomes(env)
  const dsh = dshHome || homes.dshHome
  const wb = wbHome || homes.wbHome
  const skillDir = path.join(wb, 'skills', 'dsh-workbuddy-bridge')
  const pluginDir = path.join(dsh, 'profiles', 'web', 'node_modules', 'dsh-workbuddy-bridge')

  return {
    generatedAt: Date.now(),
    config: {
      dshHome: dsh,
      wbHome: wb,
      dshSessionsDir: path.join(dsh, 'sessions'),
      workbuddyDb: findWorkbuddyDb(wb),
      workbuddyUserDir: resolveWorkbuddyUserDir(wb),
      installed: {
        workbuddySkill: fs.existsSync(path.join(skillDir, 'SKILL.md')),
        dshPlugin: fs.existsSync(path.join(pluginDir, 'package.json')),
      },
      help: {
        mode: '本地直读：数据已内嵌到本 HTML，全程无 HTTP、无 fetch、无端口监听。',
        workbuddy: 'WorkBuddy 正文不在本地数据库；放入 JSONL 导出文件后重新运行 dshwb ui 即可显示。',
      },
    },
    stats: stats({ dshHome: dsh, wbHome: wb, env }),
    dshSessionFiles: findDshSessionFiles(dsh).length,
    sessions: listSessions({ source: 'all', query, limit, withMessages: true, dshHome: dsh, wbHome: wb, env }),
  }
}

/** Inline every asset so the report is a single file that needs no server. */
export function renderReportHtml(data) {
  let html = fs.readFileSync(path.join(UI_DIR, 'index.html'), 'utf8')
  const css = fs.readFileSync(path.join(UI_DIR, 'style.css'), 'utf8')
  const js = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8')

  const payload = JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')

  html = html.replace(/<link rel="stylesheet" href="\/style\.css"\s*\/>/, `<style>\n${css}\n</style>`)
  html = html.replace(
    /<script src="\/app\.js"><\/script>/,
    `<script>window.__BRIDGE_DATA__=${payload};\n${js}\n</script>`,
  )

  if (html.includes('src="/app.js"') || html.includes('href="/style.css"')) {
    throw new Error('离线 HTML 注入失败：占位符未替换')
  }
  // Check the UI code itself. Session text may legitimately contain words
  // like "fetch(" as code examples, so do not scan the embedded payload.
  if (/(?:\bfetch|XMLHttpRequest|WebSocket)\s*\(|\/api\//.test(js)) {
    throw new Error('界面代码包含网络调用，拒绝生成')
  }
  if (/<script[^>]+src=|<link[^>]+href=|https?:\/\//i.test(html.replace(payload, ''))) {
    throw new Error('离线 HTML 包含外部资源引用，拒绝生成')
  }
  return html
}

export function defaultReportPath() {
  const desktop = path.join(os.homedir(), 'Desktop')
  const base = fs.existsSync(desktop) ? desktop : process.cwd()
  return path.join(base, 'dsh-workbuddy-bridge.html')
}

export function writeOfflineReport({
  out,
  open = false,
  env = process.env,
  dshHome,
  wbHome,
  limit = 0,
  query = '',
} = {}) {
  const target = path.resolve(out || defaultReportPath())
  const data = buildReportData({ dshHome, wbHome, env, limit, query })
  const html = renderReportHtml(data)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, html, 'utf8')

  if (open) openLocalFile(target)
  return { file: target, bytes: fs.statSync(target).size, sessions: data.sessions.length }
}

export function openLocalFile(file) {
  const url = pathToFileURL(path.resolve(file)).href
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore' })
    else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore' })
    else spawn('xdg-open', [url], { stdio: 'ignore' })
  } catch {
    // opening a browser is best-effort; the file path is still reported
  }
  return url
}
