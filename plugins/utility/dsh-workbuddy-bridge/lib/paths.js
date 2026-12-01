import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'

export const HOME = os.homedir()

export function resolveDshHome(env = process.env) {
  const raw = env.DSH_HOME || path.join(HOME, '.dsh')
  return path.resolve(raw)
}

export function resolveWorkbuddyHome(env = process.env) {
  const raw = env.WORKBUDDY_HOME || path.join(HOME, '.workbuddy')
  return path.resolve(raw)
}

export function resolveWorkbuddyUserDir(wbHome) {
  const direct = path.join(wbHome, 'f4c07a33-693c-4ce1-8f77-81423f5afd80')
  if (fs.existsSync(direct)) return direct
  try {
    const hit = fs.readdirSync(wbHome, { withFileTypes: true })
      .filter((e) => e.isDirectory() && /^[0-9a-f-]{30,}$/.test(e.name))
      .map((e) => path.join(wbHome, e.name))
      .find((p) => fs.existsSync(path.join(p, 'sidebar-list-snapshot.json')))
    if (hit) return hit
  } catch {
    // ignore
  }
  return direct
}

export function findWorkbuddyDb(wbHome) {
  const candidates = [
    path.join(wbHome, 'workbuddy.db'),
    path.join(wbHome, 'app', 'workbuddy.db'),
    path.join(wbHome, 'data', 'workbuddy.db'),
  ]
  return candidates.find((p) => fs.existsSync(p)) || null
}

export function findSidebarSnapshot(wbHome) {
  const candidates = [
    path.join(resolveWorkbuddyUserDir(wbHome), 'sidebar-list-snapshot.json'),
    path.join(wbHome, 'sidebar-list-snapshot.json'),
  ]
  return candidates.find((p) => fs.existsSync(p)) || null
}

export function findDshSessionFiles(dshHome) {
  const root = path.join(dshHome, 'sessions')
  if (!fs.existsSync(root)) return []
  const names = new Set([
    'session.jsonl',
    'session.v4.jsonl',
    'session.jsonl.zstd',
    'session.v4.jsonl.zstd',
  ])
  const out = []
  const walk = (dir) => {
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && names.has(entry.name)) out.push(full)
    }
  }
  walk(root)
  return out.sort()
}

export function exportDirs(wbHome, env = process.env) {
  const dirs = [
    env.WORKBUDDY_EXPORT_DIR,
    path.join(wbHome, 'exports', 'bridge'),
    path.join(wbHome, 'dsh-workbuddy-bridge', 'exports'),
  ].filter(Boolean)
  return [...new Set(dirs.map((p) => path.resolve(p)))]
}
