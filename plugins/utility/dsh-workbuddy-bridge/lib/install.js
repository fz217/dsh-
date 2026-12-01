import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDshHome, resolveWorkbuddyHome } from './paths.js'

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PATCH_ENTRY = `\n# dsh-workbuddy-bridge: session/history interoperability with WorkBuddy\n- insert:\n    - id: dsh-workbuddy-bridge\n      name: dsh-workbuddy-bridge\n`

function backupIfExists(target) {
  if (!fs.existsSync(target)) return null
  try {
    if (fs.statSync(target).isDirectory() && fs.readdirSync(target).length === 0) return null
  } catch {
    // fall through to backup
  }
  const backup = `${target}.bak-${Date.now()}`
  fs.renameSync(target, backup)
  return backup
}

function copyPackage(target) {
  fs.mkdirSync(target, { recursive: true })
  fs.cpSync(PACKAGE_ROOT, target, {
    recursive: true,
    filter: (source) => {
      const rel = path.relative(PACKAGE_ROOT, source)
      if (rel === '') return true
      const base = path.basename(source)
      if (base.endsWith('.tgz') || base === '会话桥-离线.html') return false
      return !rel.startsWith('node_modules') && !rel.startsWith('.git')
    },
  })
}

function patchDshProfile(profileDir, dshHome) {
  const patchFile = path.join(profileDir, 'cordis.patch.yml')
  fs.mkdirSync(profileDir, { recursive: true })
  let patchText = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '# dsh-workbuddy-bridge patch layer\n[]\n'
  if (!patchText.includes('dsh-workbuddy-bridge')) {
    let trimmed = patchText.trimEnd()
    // A profile patch starts as a commented-out empty array. Remove that
    // terminator before appending our top-level sequence item.
    trimmed = trimmed.replace(/\n?\[\]\s*$/, '')
    patchText = trimmed ? `${trimmed}\n${PATCH_ENTRY}` : `${PATCH_ENTRY.trimStart()}\n`
    backupIfExists(patchFile)
    fs.writeFileSync(patchFile, patchText, 'utf8')
  }

  const pkgFile = path.join(profileDir, 'package.json')
  let pkg = {}
  if (fs.existsSync(pkgFile)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'))
    } catch {
      backupIfExists(pkgFile)
      pkg = {}
    }
  }
  pkg.dependencies = pkg.dependencies || {}
  if (!pkg.dependencies['dsh-workbuddy-bridge']) {
    pkg.dependencies['dsh-workbuddy-bridge'] = `file:${path.resolve(path.join(dshHome, 'bundles', 'dsh-workbuddy-bridge')).replace(/\\/g, '/')}`
    backupIfExists(pkgFile)
    fs.writeFileSync(pkgFile, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
  }
  return { patchFile, pkgFile }
}

export function installWorkbuddySkill({ wbHome = resolveWorkbuddyHome(), env = process.env } = {}) {
  const home = wbHome || resolveWorkbuddyHome(env)
  const target = path.join(home, 'skills', 'dsh-workbuddy-bridge')
  const backup = backupIfExists(target)
  copyPackage(target)
  return { target, backup, ok: fs.existsSync(path.join(target, 'SKILL.md')) }
}

export function installDshPlugin({ dshHome = resolveDshHome(), profile = 'web', env = process.env } = {}) {
  const home = dshHome || resolveDshHome(env)
  const bundleDir = path.join(home, 'bundles', 'dsh-workbuddy-bridge')
  copyPackage(bundleDir)
  const profileDir = path.join(home, 'profiles', profile)
  const patched = patchDshProfile(profileDir, home)
  const runtimeDir = path.join(profileDir, 'node_modules', 'dsh-workbuddy-bridge')
  fs.mkdirSync(path.dirname(runtimeDir), { recursive: true })
  backupIfExists(runtimeDir)
  fs.cpSync(bundleDir, runtimeDir, { recursive: true })
  return { bundleDir, runtimeDir, ...patched, ok: fs.existsSync(path.join(runtimeDir, 'package.json')) }
}

export function installAll({ env = process.env, profile = 'web' } = {}) {
  return {
    workbuddy: installWorkbuddySkill({ env }),
    dsh: installDshPlugin({ env, profile }),
  }
}

export function installStatus({ env = process.env } = {}) {
  const wbHome = resolveWorkbuddyHome(env)
  const dshHome = resolveDshHome(env)
  return {
    workbuddySkill: path.join(wbHome, 'skills', 'dsh-workbuddy-bridge', 'SKILL.md'),
    workbuddyInstalled: fs.existsSync(path.join(wbHome, 'skills', 'dsh-workbuddy-bridge', 'SKILL.md')),
    dshBundle: path.join(dshHome, 'bundles', 'dsh-workbuddy-bridge', 'package.json'),
    dshRuntime: path.join(dshHome, 'profiles', 'web', 'node_modules', 'dsh-workbuddy-bridge', 'package.json'),
    dshInstalled: fs.existsSync(path.join(dshHome, 'profiles', 'web', 'node_modules', 'dsh-workbuddy-bridge', 'package.json')),
  }
}
