import { listSessions, getSession, stats, exportSessions } from './model.js'

export const name = 'dsh-workbuddy-bridge'

/**
 * Host-side dsh (Cordis) plugin. Keeping this entry side-effect-light makes it
 * loadable both as a dsh plugin and as a plain Node module from WorkBuddy.
 */
export function apply(ctx) {
  const api = {
    name,
    listSessions,
    getSession,
    stats,
    exportSessions,
  }

  try {
    ctx.set?.('dshWorkbuddyBridge', api)
  } catch {
    // older Cordis versions may not expose set()
  }
  try {
    ctx.dshWorkbuddyBridge = api
  } catch {
    // frozen context
  }

  if (typeof ctx.command === 'function') {
    try {
      ctx.command('dshwb', '打开 dsh ↔ WorkBuddy 会话桥接界面')
        .action(async () => {
          const text = '在终端运行 `dshwb ui`，会生成自包含 HTML 并用 file:// 离线打开'
          ctx.logger?.info?.(text)
          return text
        })
    } catch {
      // command registration is optional
    }
  }

  return api
}

export default { name, apply }
