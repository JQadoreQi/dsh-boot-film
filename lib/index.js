// Host (Node) half — 冷启动探针。
// 每个 DSH 后台进程生命周期内只有一个 bootId；浏览器端靠它判断“这是不是一次新的启动”。
// 用户关掉窗口但后台进程还在 → bootId 不变 → 不播；后台进程被结束后重新点开 → bootId 变了 → 播放。
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync, existsSync, unlinkSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, extname } from 'node:path'

export const name = 'boot-film'
export const BOOT = { id: Date.now().toString(36) + randomBytes(4).toString('hex'), pid: process.pid, at: Date.now() }
const PATH = '/__dsh-boot-film/boot'
const SFX_PATH = '/__dsh-boot-film/sfx'
const SFX_DIR = join(fileURLToPath(new URL('..', import.meta.url)), 'sfx')
const MIME = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' }
// 自定义音效：读取 sfx/sfx.json 的槽位表，再按「文件名以槽位编号开头」自动匹配音频文件；每次请求都重读，改完重新播放即可生效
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
  let skip = false
  try {
    const p = join(process.env.LOCALAPPDATA || '', 'dsh-boot-film', 'played.json')
    if (existsSync(p)) {
      const j = JSON.parse(readFileSync(p, 'utf8'))
      if (j && Date.now() - (j.at || 0) < 60000) skip = true
      try { unlinkSync(p) } catch (e) {}
    }
  } catch (e) {}
  return JSON.stringify({ id: BOOT.id, pid: BOOT.pid, at: BOOT.at, skip })
}

export function apply(ctx) {
  // 1) 通过 DSH 的 HTTP 服务挂一个只读探针路由（尽力而为：不同版本的服务 API 可能不同，全部 try 包裹）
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
  try { ctx.logger && ctx.logger('boot-film').info('boot id %s (route %s)', BOOT.id, ok ? 'mounted' : 'unavailable, client falls back to heartbeat') } catch (e) {}
}
