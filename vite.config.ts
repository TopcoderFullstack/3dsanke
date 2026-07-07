// vite.config.ts · 本地 dev 专用的 debug 日志服务
// -----------------------------------------------------------------------------
// 单一插件 debugLogPlugin: 在 dev server 上挂两个路由,管理一组带【时间戳文件
// 名】的滚动日志。每个文件最多 10000 行,超就 rotate 到新文件;目录里最多保留
// 100 份,超就删最早。
//
// 协议:
//   POST /__debug_log           → 把请求体追加写入当前 active 日志文件
//   POST /__debug_log/clear     → 删掉所有历史日志 + 新开一份
//
// 文件命名 / 存放:
//   debug-logs/<ISO timestamp>.log
//   例: debug-logs/2026-05-25T02-30-14.log
//   (Windows 文件名不能含冒号,所以 ISO 里的 ":" 替换成 "-"。同样替掉小数点。)
//
// 滚动语义:
//   · plugin 启动时 = 新建一份文件 (不沿用上次 dev 留下的 "active" 文件)
//   · 每追加一行,计数 +1;到达 ROTATE_LINES 时立即开新文件
//   · 开新文件后扫描目录,超过 MAX_FILES 就删最老的(按文件名 sort —— ISO 时间
//     戳天然是字典序 = 时间序)
//
// 几个一定要踩的坑(都已绕开):
//
//   1. configureServer 默认在 vite 内部 middleware【之后】注册,这意味着
//      vite 的 SPA fallback 会先把未知路由判 404。必须用 configureServer 的
//      【返回函数】形式 —— 那个返回的函数在内部 middleware【之前】执行,
//      我们的路由就能先抢到请求。
//
//   2. server.middlewares.use(path, handler) 是【前缀匹配】 —— /__debug_log
//      会同时匹配到 /__debug_log/clear。所以我们不要用 path 参数,改成
//      不带 path 的全局 middleware,自己在里面判 req.url 精确路由。
//
//   3. req.url 可能带 query string,所以用 split('?')[0] 取干净路径。
// -----------------------------------------------------------------------------

import { defineConfig, type Plugin } from 'vite'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'

/** 单个文件最多多少行,超就 rotate */
const ROTATE_LINES = 10000
/** 目录里最多保留多少份历史 */
const MAX_FILES = 100

function debugLogPlugin(): Plugin {
  const logDir = resolve(process.cwd(), 'debug-logs')

  // === 滚动状态 ============================================================
  // currentFile: 当前正在写的文件完整路径
  // currentLines: 已写入行数,达 ROTATE_LINES 时 rotate
  let currentFile = ''
  let currentLines = 0

  /**
   * 用当前时间生成文件名。ISO 8601 里有 ":" 和 ".",Windows 文件名不允许,
   * 全替成 "-"。秒级精度对调试足够。
   *
   * 注意:plugin 同一秒内连续 rotate 会撞名 —— 罕见(10000 行 / 秒级别速率
   * 才会触发),退化处理:加一个内存自增 suffix 给同秒文件区分开。
   */
  let sameSecondCounter = 0
  let lastSecondStamp = ''
  function newFileName(): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    if (stamp === lastSecondStamp) {
      sameSecondCounter++
      return `${stamp}-${sameSecondCounter}.log`
    }
    lastSecondStamp = stamp
    sameSecondCounter = 0
    return `${stamp}.log`
  }

  function ensureDir() {
    if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true })
  }

  /** 开新文件 + 重置行数。调用前必须 ensureDir。 */
  function openNewFile() {
    currentFile = join(logDir, newFileName())
    currentLines = 0
    // touch 一下,确保文件存在,即使一直没写
    writeFileSync(currentFile, '')
  }

  /** rotate 后清掉超额历史。按文件名(= ISO 时间)字典序 = 时间序排。 */
  function pruneOldFiles() {
    const files = readdirSync(logDir)
      .filter((f) => f.endsWith('.log'))
      .sort() // ISO 时间戳字典序 = 旧 → 新
    while (files.length > MAX_FILES) {
      const oldest = files.shift()!
      try {
        unlinkSync(join(logDir, oldest))
      } catch {
        /* 文件可能被外部删了 / 占用了 —— 不致命,继续 */
      }
    }
  }

  /** 追加一段文本(可能多行)。内部处理 rotate 触发。 */
  function appendLog(body: string) {
    if (currentFile === '') {
      ensureDir()
      openNewFile()
    }
    const text = body.endsWith('\n') ? body : body + '\n'
    // 估算本次写入的行数(以 '\n' 数),用于 currentLines 累计
    const incomingLines = (text.match(/\n/g) || []).length
    appendFileSync(currentFile, text)
    currentLines += incomingLines

    if (currentLines >= ROTATE_LINES) {
      openNewFile()
      pruneOldFiles()
    }
  }

  /** clear 语义:删掉所有历史 + 新开一份 */
  function clearAll() {
    ensureDir()
    for (const f of readdirSync(logDir)) {
      if (f.endsWith('.log')) {
        try { unlinkSync(join(logDir, f)) } catch { /* ignore */ }
      }
    }
    openNewFile()
  }

  // === HTTP 处理 ============================================================
  function handlePost(
    req: IncomingMessage,
    res: ServerResponse,
    onBody: (body: string) => void,
  ) {
    if (req.method !== 'POST') {
      res.statusCode = 405
      res.end('use POST')
      return
    }
    let body = ''
    req.on('data', (chunk: Buffer) => { body += chunk.toString('utf8') })
    req.on('end', () => {
      try {
        onBody(body)
        res.statusCode = 204
        res.end()
      } catch (err) {
        res.statusCode = 500
        res.end(String(err))
      }
    })
  }

  return {
    name: 'debug-log',
    apply: 'serve',

    configureServer(server) {
      // 启动时立刻新开一份 —— 这就是"本轮 dev session 的开始锚点"
      ensureDir()
      openNewFile()
      console.log(`[debug-log] sink ready -> ${currentFile}`)
      console.log(`[debug-log]   rotate=${ROTATE_LINES} lines, keep=${MAX_FILES} files`)

      // 返回函数 = 在 vite 内部 middleware 之前运行(post hook)
      return () => {
        server.middlewares.use((req, res, next) => {
          const url = (req.url ?? '').split('?')[0]

          if (url === '/__debug_log') {
            handlePost(req, res, appendLog)
            return
          }
          if (url === '/__debug_log/clear') {
            handlePost(req, res, clearAll)
            return
          }
          next()
        })
      }
    },
  }
}

export default defineConfig({
  plugins: [debugLogPlugin()],
})
