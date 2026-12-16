// Host (Node) half — dsh-boot-film 宿主层
// 职责：1) bootId 探针 2) 音效槽位路由 3) 冷启动时拉起独立播放器（透明窗口） 4) 防双播/防递归
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync, existsSync, unlinkSync, writeFileSync, mkdirSync, linkSync, copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, extname, dirname } from 'node:path'
import { spawn } from 'node:child_process'

export const name = 'boot-film'
export const BOOT = { id: Date.now().toString(36) + randomBytes(4).toString('hex'), pid: process.pid, at: Date.now() }
const PATH = '/__dsh-boot-film/boot'
const SFX_PATH = '/__dsh-boot-film/sfx'
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const SFX_DIR = join(ROOT, 'sfx')
const MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' }

const LOCAL = process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local')
const BF_HOME = join(LOCAL, 'dsh-boot-film')
const PLAYER_DIR = join(BF_HOME, 'player')

let PLAYER_ACTIVE = false   // 本次 DSH 进程里播放器已被/将被拉起 → 内嵌层跳过
let LAUNCH_TRIED = false

function sfxBody() {
  const out = { enabled: true, masterGain: 1, cues: [] }
  try {
    const cfgPath = join(SFX_DIR, 'sfx.json')
    if (!existsSync(cfgPath)) return JSON.stringify(out)
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'))
    out.enabled = cfg.enabled !== false; out.masterGain = Number(cfg.masterGain) || 1
    const files = readdirSync(SFX_DIR).filter((f) => MIME[extname(f).toLowerCase()])
    for (const c of cfg.cues || []) {
      if (c.mute) continue
      let f = c.file && files.includes(c.file) ? c.file : files.find((x) => new RegExp('^' + c.num + '(?![0-9])').test(x))
      if (!f) continue
      try { out.cues.push({ id: c.id, times: c.times, gain: c.gain, loop: !!c.loop, end: c.end, mime: MIME[extname(f).toLowerCase()], data: readFileSync(join(SFX_DIR, f)).toString('base64') }) } catch (e) {}
    }
  } catch (e) {}
  return JSON.stringify(out)
}

function body() {
  let skip = PLAYER_ACTIVE
  try {
    const p = join(BF_HOME, 'played.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8'))
      if (j && Date.now() - (j.at || 0) < 60000) skip = true
      try { unlinkSync(p) } catch (e) {}
    }
  } catch (e) {}
  return JSON.stringify({ id: BOOT.id, pid: BOOT.pid, at: BOOT.at, skip })
}

// ---------- 独立播放器安装（复用 DSH 自带 Electron 组件，硬链接） ----------
function copyOrLink(src, dst) {
  if (existsSync(dst)) return true
  try { linkSync(src, dst); return true } catch (e) { try { copyFileSync(src, dst); return true } catch (e2) { return false } }
}
function extractFilmHtml() {
  try {
    const s = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8')
    const a = s.indexOf('const HTML = "') + 'const HTML = "'.length
    let i = a, esc = ''
    while (i < s.length) { const ch = s[i]; if (ch === '\\') { esc += s.slice(i, i + 2); i += 2; continue } if (ch === '"') break; esc += ch; i++ }
    return JSON.parse('"' + esc + '"')
  } catch (e) { return '' }
}
function installLauncher(dshExe) {
  const dshDir = dirname(dshExe)
  const appDir = join(PLAYER_DIR, 'resources', 'app')
  mkdirSync(PLAYER_DIR, { recursive: true }); mkdirSync(join(PLAYER_DIR, 'resources'), { recursive: true }); mkdirSync(appDir, { recursive: true })
  const want = ['chrome_100_percent.pak', 'chrome_200_percent.pak', 'd3dcompiler_47.dll', 'dxcompiler.dll', 'dxil.dll', 'ffmpeg.dll', 'icudtl.dat', 'libEGL.dll', 'libGLESv2.dll', 'resources.pak', 'snapshot_blob.bin', 'v8_context_snapshot.bin', 'version', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json', 'vulkan-1.dll', 'LICENSE.electron.txt', 'LICENSES.chromium.html']
  for (const f of want) { const src = join(dshDir, f); if (existsSync(src)) copyOrLink(src, join(PLAYER_DIR, f)) }
  try { const sd = join(dshDir, 'locales'); if (existsSync(sd)) { mkdirSync(join(PLAYER_DIR, 'locales'), { recursive: true }); for (const f of readdirSync(sd)) copyOrLink(join(sd, f), join(PLAYER_DIR, 'locales', f)) } } catch (e) {}
  const exeDst = join(PLAYER_DIR, 'dsh开机动画.exe')
  if (!existsSync(exeDst)) copyOrLink(dshExe, exeDst)
  const pdir = join(ROOT, 'player')
  for (const f of ['main.js', 'preload.js', 'console-preload.js', 'console.html']) { try { copyFileSync(join(pdir, f), join(appDir, f)) } catch (e) {} }
  try { mkdirSync(join(appDir, 'assets'), { recursive: true }); copyFileSync(join(pdir, 'assets', 'icon.png'), join(appDir, 'assets', 'icon.png')); copyFileSync(join(pdir, 'assets', 'icon.ico'), join(appDir, 'assets', 'icon.ico')) } catch (e) {}
  try { mkdirSync(join(appDir, 'sfx'), { recursive: true }); copyFileSync(join(pdir, 'sfx', 'sfx.json'), join(appDir, 'sfx', 'sfx.json')) } catch (e) {}
  try { const html = extractFilmHtml(); if (html) writeFileSync(join(appDir, 'page.html'), html, 'utf8') } catch (e) {}
  try { if (!existsSync(join(appDir, 'config.json'))) writeFileSync(join(appDir, 'config.json'), JSON.stringify({ dshExe, dshCwd: dshDir, username: '', windowWaitMs: 20000, fallbackLaunchMs: 60000 }, null, 2), 'utf8') } catch (e) {}
  return existsSync(exeDst) && existsSync(join(appDir, 'main.js')) && existsSync(join(appDir, 'page.html'))
}
function launchPlayer() {
  if (LAUNCH_TRIED) return
  LAUNCH_TRIED = true
  try {
    const dshExe = process.execPath
    if (!installLauncher(dshExe)) return
    PLAYER_ACTIVE = true
    const exe = join(PLAYER_DIR, 'dsh开机动画.exe')
    spawn(exe, [], { cwd: PLAYER_DIR, detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { DSH_BOOTFILM_FROM_HOST: '1' }) }).unref()
  } catch (e) { PLAYER_ACTIVE = false }
}

export function apply(ctx) {
  const fromPlayer = !!process.env.DSH_BOOTFILM_PLAYED
  const fromHost = !!process.env.DSH_BOOTFILM_FROM_HOST
  if (fromPlayer) PLAYER_ACTIVE = true
  if (!fromPlayer && !fromHost) { try { launchPlayer() } catch (e) {} }

  const tries = [
    () => ctx.server && typeof ctx.server.get === 'function' && ctx.server.get(PATH, (c) => { if (c && c.type !== undefined) { c.type = 'application/json'; c.body = body() } else if (c && c.res) { c.res.setHeader('content-type', 'application/json'); c.res.end(body()) } }),
    () => ctx.router && typeof ctx.router.get === 'function' && ctx.router.get(PATH, (c) => { c.type = 'application/json'; c.body = body() }),
    () => ctx.http && typeof ctx.http.get === 'function' && ctx.http.get(PATH, (c) => { c.type = 'application/json'; c.body = body() }),
  ]
  const tries2 = [
    () => ctx.server && typeof ctx.server.get === 'function' && ctx.server.get(SFX_PATH, (c) => { if (c && c.type !== undefined) { c.type = 'application/json'; c.body = sfxBody() } else if (c && c.res) { c.res.setHeader('content-type', 'application/json'); c.res.end(sfxBody()) } }),
    () => ctx.router && typeof ctx.router.get === 'function' && ctx.router.get(SFX_PATH, (c) => { c.type = 'application/json'; c.body = sfxBody() }),
    () => ctx.http && typeof ctx.http.get === 'function' && ctx.http.get(SFX_PATH, (c) => { c.type = 'application/json'; c.body = sfxBody() }),
  ]
  let ok = false
  for (const t of tries) { try { if (t()) { ok = true; break } } catch (e) {} }
  for (const t of tries2) { try { if (t()) break } catch (e) {} }
  try { ctx.logger && ctx.logger('boot-film').info('boot id %s (route %s, player %s)', BOOT.id, ok ? 'mounted' : 'unavailable', PLAYER_ACTIVE ? 'spawned' : 'not') } catch (e) {}
}
