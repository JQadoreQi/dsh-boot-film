// dsh开机动画 — 独立启动播放器 + 控制台
const { app, BrowserWindow, ipcMain, screen, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const { spawn, spawnSync } = require('node:child_process')

const APP = __dirname
const SFX_DIR = path.join(APP, 'sfx')
const SFX_JSON = path.join(SFX_DIR, 'sfx.json')
const CFG_PATH = path.join(APP, 'config.json')
const LOG = path.join(APP, 'player.log')
const IS_CONSOLE = process.argv.includes('--console') || process.env.BOOTFILM_CONSOLE === '1'
const PAGE = process.env.BOOTFILM_PAGE || 'page.html'

function log(m) { try { fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${m}\r\n`) } catch (e) {} }

// ---------------- 配置 ----------------
let CFG = { dshExe: '', dshCwd: '', username: '', windowWaitMs: 20000, fallbackLaunchMs: 60000 }
try { if (fs.existsSync(CFG_PATH)) Object.assign(CFG, JSON.parse(fs.readFileSync(CFG_PATH, 'utf8'))) } catch (e) {}
function saveCfg() { try { fs.writeFileSync(CFG_PATH, JSON.stringify(CFG, null, 2), 'utf8') } catch (e) {} }
function detectDsh() {
  const cands = [
    CFG.dshExe, process.env.DSH_EXE,
    'D:\\deepseekharness\\DeepSeek Harness.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'DeepSeek Harness', 'DeepSeek Harness.exe'),
    'C:\\Program Files\\DeepSeek Harness\\DeepSeek Harness.exe'
  ].filter(Boolean)
  for (const c of cands) { try { if (fs.existsSync(c)) return c } catch (e) {} }
  try {
    const ps = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\\DeepSeek Harness.lnk'); if(Test-Path $s.TargetPath){$s.TargetPath}`
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
    const p = String(r.stdout || '').trim()
    if (p && fs.existsSync(p)) return p
  } catch (e) {}
  return ''
}
if (!CFG.dshExe) { const d = detectDsh(); if (d) { CFG.dshExe = d; saveCfg() } }
if (CFG.dshExe && !CFG.dshCwd) { try { CFG.dshCwd = path.dirname(CFG.dshExe) } catch (e) {} }

// ---------------- 音效槽位 ----------------
function readSfx() {
  try { return JSON.parse(fs.readFileSync(SFX_JSON, 'utf8')) } catch (e) { return { enabled: true, masterGain: 1, cues: [] } }
}
function writeSfx(j) { try { fs.writeFileSync(SFX_JSON, JSON.stringify(j, null, 1), 'utf8') } catch (e) {} }
const EXT = ['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']
function cueFile(c) {
  try {
    const files = fs.readdirSync(SFX_DIR)
    if (c.file && files.includes(c.file)) return path.join(SFX_DIR, c.file)
    const f = files.find(x => x.startsWith(c.num) && EXT.includes(path.extname(x).toLowerCase()))
    return f ? path.join(SFX_DIR, f) : ''
  } catch (e) { return '' }
}
function mimeOf(p) {
  const e = path.extname(p).toLowerCase()
  return ({ '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' })[e] || 'audio/mpeg'
}
function sfxListView() {
  const j = readSfx()
  return {
    enabled: j.enabled !== false, masterGain: j.masterGain ?? 1,
    cues: (j.cues || []).map(c => {
      const f = cueFile(c)
      return { num: c.num, name: c.name, times: c.times || [0], gain: c.gain ?? 1, loop: !!c.loop, end: c.end || 0,
        mute: !!c.mute, note: c.note || '', file: c.file || '', fileName: f ? path.basename(f) : '', size: f ? fs.statSync(f).size : 0 }
    })
  }
}
function sfxPayload() {
  const j = readSfx()
  const cues = []
  for (const c of (j.cues || [])) {
    if (c.mute) continue
    const f = cueFile(c); if (!f) continue
    try {
      const buf = fs.readFileSync(f)
      if (buf.length > 24 * 1024 * 1024) continue
      cues.push({ num: c.num, name: c.name, times: c.times || [0], gain: c.gain ?? 1, loop: !!c.loop, end: c.end || 0,
        data: buf.toString('base64'), mime: mimeOf(f) })
    } catch (e) {}
  }
  return { enabled: j.enabled !== false, masterGain: j.masterGain ?? 1, cues }
}
function importFile(num, srcPath) {
  const j = readSfx()
  const c = (j.cues || []).find(x => x.num === num)
  if (!c) return { ok: false, error: 'no such slot ' + num }
  if (!srcPath || !fs.existsSync(srcPath)) return { ok: false, error: 'file not found' }
  const ext = path.extname(srcPath).toLowerCase()
  if (!EXT.includes(ext)) return { ok: false, error: '不支持的格式: ' + ext }
  if (fs.statSync(srcPath).size > 24 * 1024 * 1024) return { ok: false, error: '文件超过 24MB' }
  const old = cueFile(c)
  if (old) { try { const bk = path.join(SFX_DIR, '_backup'); fs.mkdirSync(bk, { recursive: true }); fs.copyFileSync(old, path.join(bk, path.basename(old))) } catch (e) {} }
  const base = num + '_' + path.basename(srcPath, ext).replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 40) + ext
  const dst = path.join(SFX_DIR, base)
  try { fs.copyFileSync(srcPath, dst) } catch (e) { return { ok: false, error: e.message } }
  if (old && old !== dst) { try { fs.rmSync(old) } catch (e) {} }
  c.file = base
  writeSfx(j)
  return { ok: true, fileName: base }
}
function clearSlot(num) {
  const j = readSfx(); const c = (j.cues || []).find(x => x.num === num); if (!c) return false
  const f = cueFile(c)
  if (f) { try { const bk = path.join(SFX_DIR, '_backup'); fs.mkdirSync(bk, { recursive: true }); fs.copyFileSync(f, path.join(bk, path.basename(f))); fs.rmSync(f) } catch (e) {} }
  c.file = ''; writeSfx(j); return true
}
function updateSlot(num, patch) {
  const j = readSfx(); const c = (j.cues || []).find(x => x.num === num); if (!c) return false
  if (patch.gain !== undefined) c.gain = Math.max(0, Math.min(3, +patch.gain || 1))
  if (patch.mute !== undefined) c.mute = !!patch.mute
  if (patch.times !== undefined) c.times = String(patch.times).split(',').map(Number).filter(x => !isNaN(x))
  if (patch.shift !== undefined) c.times = (c.times || [0]).map(t => Math.max(0, +(t + +patch.shift).toFixed(3)))
  writeSfx(j); return true
}

// ---------------- DSH 进程 ----------------
let win = null
let spawned = false
let handedOver = false
let keepTop = null

function dshWindowOpen() {
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "@(Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Count"
    ], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
    return Number(String(r.stdout || '0').trim()) > 0
  } catch (e) { return false }
}
function markPlayed() {
  try {
    const dir = path.join(process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local'), 'dsh-boot-film')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'played.json'), JSON.stringify({ at: Date.now() }), 'utf8')
    log('marker written')
  } catch (e) { log('marker fail: ' + e.message) }
}
function spawnDSH() {
  if (spawned) return
  spawned = true
  markPlayed()
  log('spawn DSH: ' + CFG.dshExe)
  try {
    const c = spawn(CFG.dshExe, [], { cwd: CFG.dshCwd || path.dirname(CFG.dshExe), detached: true, stdio: 'ignore', env: Object.assign({}, process.env, { DSH_BOOTFILM_PLAYED: '1' }) })
    c.unref()
  } catch (e) { log('spawn error: ' + e.message) }
}
function waitForDshWindow() {
  return new Promise((resolve) => {
    const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
      'while (-not (Get-Process "DeepSeek Harness" -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })) { Start-Sleep -Milliseconds 250 }'
    ], { stdio: 'ignore', windowsHide: true })
    const t = setTimeout(() => { try { ps.kill() } catch (e) {} ; resolve(false) }, CFG.windowWaitMs)
    ps.on('exit', () => { clearTimeout(t); resolve(true) })
    ps.on('error', () => { clearTimeout(t); resolve(false) })
  })
}
function startKeepTop() {
  if (keepTop) return
  keepTop = setInterval(() => {
    try { if (win && !win.isDestroyed()) { win.setAlwaysOnTop(true, 'screen-saver'); win.moveTop() } } catch (e) {}
  }, 400)
}
function stopKeepTop() { if (keepTop) { clearInterval(keepTop); keepTop = null } }
function dshWindowAction(code) {
  const ps = `
$p = Get-Process 'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) {
  Add-Type -Namespace DshW -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);'
  [void][DshW.U]::ShowWindow($p.MainWindowHandle, ${code})
  'ok'
} else { 'none' }`
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 8000 })
  const out = String(r.stdout || '').trim(); log('dsh window action ' + code + ': ' + out); return out
}

// ---------------- 启动影片窗口 ----------------
function createWindow() {
  const b = screen.getPrimaryDisplay().bounds
  log('display bounds ' + [b.x, b.y, b.width, b.height].join(','))
  win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    show: false, frame: false, transparent: true, hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true,
    opacity: 0, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(APP, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  })
  win.webContents.on('did-finish-load', async () => {
    try {
      await win.webContents.executeJavaScript('window.__BF_USERNAME=' + JSON.stringify(String(CFG.username || '')))
      const payload = sfxPayload()
      if (payload.cues.length) {
        await win.webContents.executeJavaScript('(function(){ try{ AUD.setSfx(' + JSON.stringify(payload) + '); }catch(e){} })()')
      }
    } catch (e) { log('inject failed: ' + e.message) }
    try {
      const info = await win.webContents.executeJavaScript(`(function(){
        const cv=document.getElementById('c'); const r=cv?cv.getBoundingClientRect():null;
        return { inner: innerWidth+'x'+innerHeight, dpr: devicePixelRatio,
          canvasCss: r ? Math.round(r.left)+','+Math.round(r.top)+' '+Math.round(r.width)+'x'+Math.round(r.height) : 'none',
          canvasPx: cv ? cv.width+'x'+cv.height : 'none' };
      })()`)
      log('page metrics ' + JSON.stringify(info) + ' winBounds ' + JSON.stringify(win.getBounds()))
    } catch (e) { log('metrics failed: ' + e.message) }
  })
  win.loadFile(path.join(APP, PAGE))
  win.webContents.on('did-fail-load', (e, code, desc) => {
    log('page load failed: ' + code + ' ' + desc); spawnDSH(); setTimeout(() => app.quit(), 500)
  })
  const testSec = Number(process.env.BOOTFILM_TEST || 0)
  if (testSec > 0) {
    setTimeout(async () => {
      try {
        try { win.setOpacity(1) } catch (e) {}
        const img = await win.webContents.capturePage()
        fs.writeFileSync(path.join(APP, 'capture.png'), img.toPNG())
        log('captured at ' + testSec + 's')
      } catch (e) { log('capture failed: ' + e.message) }
      app.quit()
    }, testSec * 1000)
  }
}

// ---------------- 控制台窗口 ----------------
let consoleWin = null
function createConsole() {
  if (consoleWin && !consoleWin.isDestroyed()) { consoleWin.focus(); return }
  consoleWin = new BrowserWindow({
    width: 1380, height: 940, minWidth: 1080, minHeight: 760,
    backgroundColor: '#0b0f1c', show: false, autoHideMenuBar: true,
    title: 'dsh开机动画 · 控制台',
    icon: path.join(APP, 'assets', 'icon.png'),
    webPreferences: { preload: path.join(APP, 'console-preload.js'), contextIsolation: true, nodeIntegration: false }
  })
  consoleWin.loadFile(path.join(APP, 'console.html'))
  consoleWin.once('ready-to-show', () => consoleWin.show())
  consoleWin.on('closed', () => { consoleWin = null })
}

// ---------------- IPC ----------------
ipcMain.handle('console:init', () => ({
  dshExe: CFG.dshExe, username: CFG.username || '',
  sfx: sfxListView(), version: app.getVersion(), dshOk: !!CFG.dshExe && fs.existsSync(CFG.dshExe)
}))
ipcMain.handle('console:setCfg', (e, p) => {
  if (p && typeof p === 'object') {
    if (p.username !== undefined) CFG.username = String(p.username).slice(0, 24)
    if (p.dshExe !== undefined) { CFG.dshExe = String(p.dshExe); CFG.dshCwd = path.dirname(CFG.dshExe) }
  }
  saveCfg(); return { dshExe: CFG.dshExe, username: CFG.username || '', dshOk: !!CFG.dshExe && fs.existsSync(CFG.dshExe) }
})
ipcMain.handle('console:list', () => sfxListView())
ipcMain.handle('console:payload', () => sfxPayload())
ipcMain.handle('console:import', (e, { num, srcPath }) => importFile(String(num), srcPath))
ipcMain.handle('console:importData', (e, { num, name, b64 }) => {
  try {
    const ext = path.extname(name || '').toLowerCase()
    const tmp = path.join(app.getPath('temp'), 'bf_' + Date.now() + ext)
    fs.writeFileSync(tmp, Buffer.from(String(b64).split(',').pop(), 'base64'))
    const r = importFile(String(num), tmp)
    try { fs.rmSync(tmp, { force: true }) } catch (e) {}
    return r
  } catch (e) { return { ok: false, error: e.message } }
})
ipcMain.handle('console:clear', (e, num) => clearSlot(String(num)))
ipcMain.handle('console:update', (e, { num, patch }) => updateSlot(String(num), patch || {}))
ipcMain.handle('console:pickFile', async (e, num) => {
  const r = await dialog.showOpenDialog(consoleWin, { title: '选择音效文件（槽位 ' + num + '）', filter: [{ name: '音频', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'] }], properties: ['openFile'] })
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true }
  const res = importFile(String(num), r.filePaths[0])
  return Object.assign({ path: r.filePaths[0] }, res)
})
ipcMain.handle('console:pickDsh', async () => {
  const r = await dialog.showOpenDialog(consoleWin, { title: '选择 DeepSeek Harness.exe', filter: [{ name: '程序', extensions: ['exe'] }], properties: ['openFile'] })
  if (r.canceled || !r.filePaths[0]) return null
  CFG.dshExe = r.filePaths[0]; CFG.dshCwd = path.dirname(CFG.dshExe); saveCfg()
  return CFG.dshExe
})
ipcMain.handle('console:openSfx', () => { shell.openPath(SFX_DIR); return true })
ipcMain.handle('console:shortcut', (e, takeOver) => {
  const os = require('node:os')
  const desk = path.join(os.homedir(), 'Desktop')
  const exe = process.execPath
  const arg = (app.isPackaged ? '' : `"${APP}"`)
  const mk = (name, extra) => {
    const lnk = path.join(desk, name + '.lnk')
    const ps = `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${JSON.stringify(lnk)}); $s.TargetPath=${JSON.stringify(exe)}; $s.Arguments=${JSON.stringify((arg + ' ' + (extra || '')).trim())}; $s.WorkingDirectory=${JSON.stringify(path.dirname(exe))}; $s.IconLocation=${JSON.stringify(path.join(APP, 'assets', 'icon.ico'))}; $s.Save()`
    return spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout: 10000 })
  }
  mk('DeepSeek Harness')
  mk('dsh开机动画 控制台', '--console')
  if (takeOver) {
    try {
      const og = path.join(desk, 'DeepSeek Harness.lnk')
      if (fs.existsSync(og)) fs.copyFileSync(og, path.join(desk, 'DeepSeek Harness.lnk.bak'))
      mk('DeepSeek Harness')
    } catch (e) {}
  }
  return { ok: true, dir: desk }
})
ipcMain.handle('win:close', () => { try { consoleWin.close() } catch (e) {} })

// ---------------- 生命周期 ----------------
app.whenReady().then(() => {
  try {
    const reBounds = () => { try { if (win && !win.isDestroyed()) win.setBounds(screen.getPrimaryDisplay().bounds) } catch (e) {} }
    screen.on('display-metrics-changed', reBounds)
    screen.on('display-added', reBounds)
    screen.on('display-removed', reBounds)
  } catch (e) {}

  if (IS_CONSOLE) { createConsole(); return }

  log('=== player start ===')
function minimizeDshRetry() {
  let n = 0
  const tryOnce = () => {
    n++
    let r = ''
    try { r = dshWindowAction(6) || '' } catch (e) {}
    if (r === 'ok' || n >= 15) clearInterval(t)
  }
  const t = setInterval(tryOnce, 700)
}
  ipcMain.on('film-ready', () => {
    log('film ready -> show with a slow fade-in')
    dshWindowAction(6)
    minimizeDshRetry()
    startKeepTop()
    if (win && !win.isVisible()) {
      win.showInactive()
      try { win.setBounds(screen.getPrimaryDisplay().bounds) } catch (e) {}
      win.setAlwaysOnTop(true, 'screen-saver')
      let step = 0
      const timer = setInterval(() => {
        step++; const t = step / 14
        try { win.setOpacity(Math.min(1, t * t * -1 + 2 * t)) } catch (e) {}
        if (step >= 14) clearInterval(timer)
      }, 40)
    }
    win.setAlwaysOnTop(true, 'screen-saver')
  })
  ipcMain.on('film-started', () => {
    log('film started')
    setTimeout(() => { if (!spawned) { log('fallback: film never finished'); spawnDSH(); setTimeout(() => app.quit(), 500) } }, CFG.fallbackLaunchMs)
  })
  ipcMain.on('film-prep', () => { log('film prep -> start DSH behind the film'); spawnDSH() })
  ipcMain.on('film-done', () => {
    if (handedOver) return
    handedOver = true
    log('film done -> hand over')
    stopKeepTop(); spawnDSH()
    waitForDshWindow().then((ok) => {
      log('dsh window: ' + ok)
      dshWindowAction(9)
      if (!win || win.isDestroyed()) { setTimeout(() => app.quit(), 200); return }
      setTimeout(() => { try { win.hide() } catch (e) {} ; setTimeout(() => app.quit(), 120) }, 150)
    })
  })
  if (!process.env.BOOTFILM_TEST && process.env.BOOTFILM_SKIP_IF_RUNNING === '1' && dshWindowOpen()) {
    spawnDSH(); setTimeout(() => app.quit(), 500); return
  }
  if (!CFG.dshExe) { log('DSH exe not found -> open console'); createConsole(); return }
  createWindow()
})
app.on('window-all-closed', () => app.quit())
