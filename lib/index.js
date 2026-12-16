// Host (Node) half — dsh-boot-film 宿主层
// 职责：1) bootId 探针 2) 音效槽位路由 3) 冷启动时拉起独立播放器（透明窗口） 4) 防双播/防递归
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync, existsSync, unlinkSync, writeFileSync, mkdirSync, linkSync, copyFileSync, appendFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, extname, dirname, basename } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'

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
const HOST_LOG = join(BF_HOME, 'host.log')

let PLAYER_ACTIVE = false   // 本次 DSH 进程里播放器已被/将被拉起 → 内嵌层跳过
let LAUNCH_TRIED = false

function log(m) {
  try { mkdirSync(BF_HOME, { recursive: true }); appendFileSync(HOST_LOG, `[${new Date().toISOString()}] ${m}\r\n`, 'utf8') } catch (e) {}
}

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

// ---------- 找 DSH 的 Electron 可执行文件 ----------
function findDshExe() {
  const isDsh = (p) => !!p && /deepseek\s*harness\.exe$/i.test(String(p))
  // 1) 自己就是 Electron 主进程
  try { if (isDsh(process.execPath) && existsSync(process.execPath)) return process.execPath } catch (e) {}
  for (const a of [process.argv0, ...process.argv]) { try { if (isDsh(a) && existsSync(a)) return a } catch (e) {} }
  // 2) 环境变量
  for (const k of ['DSH_EXE', 'DSH_APP_EXE', 'DSH_APP_PATH', 'HARNESS_EXE', 'DSH_DESKTOP_EXE']) {
    try { const v = process.env[k]; if (isDsh(v) && existsSync(v)) return v } catch (e) {}
  }
  // 3) 常见安装位置
  const pf = process.env.PROGRAMFILES || 'C:\\Program Files'
  const pf86 = process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)'
  const cands = [
    join(LOCAL, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    join(LOCAL, 'Programs', 'deepseek-harness', 'DeepSeek Harness.exe'),
    join(LOCAL, 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    join(pf, 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    join(pf86, 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    'D:\\deepseekharness\\DeepSeek Harness.exe'
  ]
  for (const c of cands) { try { if (existsSync(c)) return c } catch (e) {} }
  // 4) 从 execPath / cwd 向上找
  const dirs = []
  try { let d = dirname(process.execPath); for (let i = 0; i < 4; i++) { dirs.push(d); d = dirname(d) } } catch (e) {}
  try { dirs.push(process.cwd()) } catch (e) {}
  try { if (process.resourcesPath) { dirs.push(dirname(process.resourcesPath)); dirs.push(process.resourcesPath) } } catch (e) {}
  for (const d of dirs) { for (const c of [join(d, 'DeepSeek Harness.exe'), join(d, '..', 'DeepSeek Harness.exe')]) { try { if (existsSync(c)) return c } catch (e) {} } }
  // 5) 桌面 / 开始菜单快捷方式（PowerShell）
  try {
    const ps = "$s=New-Object -ComObject WScript.Shell; $out=@(); @([Environment]::GetFolderPath('Desktop')+'\\DeepSeek Harness.lnk',[Environment]::GetFolderPath('Programs')+'\\DeepSeek Harness.lnk',[Environment]::GetFolderPath('CommonPrograms')+'\\DeepSeek Harness.lnk') | ForEach-Object { if(Test-Path $_){ $t=$s.CreateShortcut($_).TargetPath; if(Test-Path $t){ Write-Output $t } } }"
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
    for (const line of String(r.stdout || '').split(/\r?\n/)) { const t = line.trim(); if (isDsh(t) && existsSync(t)) return t }
  } catch (e) {}
  // 6) 注册表卸载项里带 DisplayIcon / InstallLocation
  try {
    const ps = "$p=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'DeepSeek|Harness' }; $p | ForEach-Object { $_.InstallLocation; $_.DisplayIcon } | Where-Object { $_ }"
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
    for (const line of String(r.stdout || '').split(/\r?\n/)) {
      const t = line.trim().replace(/^"|"$/g, '')
      const c = join(t, 'DeepSeek Harness.exe')
      if (isDsh(t) && existsSync(t)) return t
      if (existsSync(c)) return c
    }
  } catch (e) {}
  return ''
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
  try { writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: 'dsh-boot-animation-player', productName: 'dsh开机动画', version: '1.0.4', main: 'main.js' }, null, 2), 'utf8') } catch (e) {}
  try { const html = extractFilmHtml(); if (html) writeFileSync(join(appDir, 'page.html'), html, 'utf8') } catch (e) {}
  try { writeFileSync(join(appDir, 'config.json'), JSON.stringify({ dshExe, dshCwd: dshDir, username: '', windowWaitMs: 20000, fallbackLaunchMs: 60000 }, null, 2), 'utf8') } catch (e) {}
  const ok = existsSync(exeDst) && existsSync(join(appDir, 'main.js')) && existsSync(join(appDir, 'page.html'))
  log('installLauncher dsh=' + dshExe + ' ok=' + ok + ' exe=' + exeDst)
  return ok
}
function launchPlayer() {
  if (LAUNCH_TRIED) return
  LAUNCH_TRIED = true
  try {
    const dshExe = findDshExe()
    log('findDshExe -> ' + dshExe + ' | execPath=' + process.execPath + ' | argv=' + JSON.stringify(process.argv.slice(0, 4)))
    if (!dshExe) { log('no dsh exe found -> skip player'); return }
    if (!installLauncher(dshExe)) { log('installLauncher failed'); return }
    PLAYER_ACTIVE = true
    const exe = join(PLAYER_DIR, 'dsh开机动画.exe')
    const env2 = Object.assign({}, process.env, { DSH_BOOTFILM_FROM_HOST: '1' }); delete env2.ELECTRON_RUN_AS_NODE
    const c = spawn(exe, [], { cwd: PLAYER_DIR, detached: true, stdio: 'ignore', env: env2 })
    log('spawn player pid=' + c.pid)
    c.unref()
  } catch (e) { PLAYER_ACTIVE = false; log('launchPlayer error: ' + (e && e.message)) }
}

export { findDshExe }
export function apply(ctx) {
  const fromPlayer = !!process.env.DSH_BOOTFILM_PLAYED
  const fromHost = !!process.env.DSH_BOOTFILM_FROM_HOST
  let upSec = 99; try { upSec = process.uptime() } catch (e) {}
  log('apply fromPlayer=' + fromPlayer + ' fromHost=' + fromHost + ' uptime=' + upSec.toFixed(1))
  if (fromPlayer) PLAYER_ACTIVE = true
  let recent = false
  try {
    const pj = join(BF_HOME, 'played.json')
    if (existsSync(pj)) { const j = JSON.parse(readFileSync(pj, 'utf8')); if (j && Date.now() - (j.at || 0) < 15000) recent = true; }
  } catch (e) {}
  if (fromPlayer || recent) PLAYER_ACTIVE = true
  const hotLoad = upSec > 15   // 装插件时的热加载（DSH 已经开着很久）→ 不播
  if (hotLoad) log('hot-load install -> skip launch')
  if (!fromPlayer && !fromHost && !recent && !hotLoad) { try { launchPlayer() } catch (e) { log('launch err ' + e.message) } }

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
