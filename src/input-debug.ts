// input-debug.ts · 按键 / tick 节拍诊断日志
// -----------------------------------------------------------------------------
// 目的:精确定位时序类 bug —— 按键密度、tick 节拍、暂停时机、死亡边界。
//
// 设计:每个事件【实时】POST 到 vite dev server 的 /__debug_log endpoint,
// vite-plugin 那边按时间戳轮转写到 debug-logs/<ISO>.log。文件追加,进程崩了 /
// 页面刷新 / 标签页关掉,日志都不丢。bug 复现后直接打开 debug-logs/ 目录里
// 最新那份 .log 看精确时序。
//
// 配套 vite.config.ts 里的 debugLogPlugin —— 它管理:
//   · 单文件 ≤ 10000 行 (超就 rotate 新文件)
//   · 目录 ≤ 100 份历史 (超就删最老)
//   · 启动新 dev = 自动开新文件
//   · POST /__debug_log/clear = 删所有历史 + 新开一份
//
// 性能:每次 fetch 都有 RTT,但都是 localhost 上的 dev 中间件,实测 < 1ms 不
// 阻塞。keepalive: true 让页面快速操作 / 关闭时请求不丢。
//
// 事件类型:
//   生命周期(无 since-prev-tick,纯锚点):
//     · SESSION_START:clock.start() —— 一局开始(从 stopped 到 running)
//     · SESSION_END  :clock.stop()  —— 一局结束,detail 含死因
//     · PAUSE        :togglePause 切到 paused
//     · RESUME       :togglePause 切回 running
//
//   节拍 / 按键:
//     · KEY      :input-controller 捕获到方向键 keydown
//     · TICK_KEY :main 按键路径主动调 snake.tick()
//     · TICK_AUTO:clock 累计到 interval,自动调 onTick
//     · RESTART  :clock.restartInterval() —— acc 清零
//
// 用法:
//   import { logEvent, clearLog, installDebugKeys } from './input-debug'
//   installDebugKeys()                            // F2 = 清空
//   logEvent('SESSION_START', { from: 'stopped' })
//   logEvent('KEY', { code, repeat, dir })
//   logEvent('TICK_KEY', { acc, interval, dir })
//
// 日志格式(每行):
//   t=  12.3ms + 156.2ms [TICK_KEY ] since-prev-tick=156.2ms  {"acc":0.01}
//
// 怎么读:
//   · SESSION_START / SESSION_END 之间是【一局】 —— 不用后期推断死亡边界
//   · 两条连续 TICK_* 间的 since-prev-tick 应接近 interval (200ms ↔ 60ms 之间,
//     当前档位决定)
//   · PAUSE → RESUME 之间没有 tick 是正常,有就是 bug
// -----------------------------------------------------------------------------

type EventType =
  | 'SESSION_START'
  | 'SESSION_END'
  | 'PAUSE'
  | 'RESUME'
  | 'KEY'
  | 'TICK_KEY'
  | 'TICK_AUTO'
  | 'RESTART'

// 记录上一个事件的时间 + 上一次 tick 的时间,用来算 "+Xms" 和
// "since-prev-tick=Xms"。第一次调 logEvent 时初始化。
let firstT: number | null = null
let prevT: number | null = null
let prevTickT: number | null = null

/**
 * 实时记录一条事件并 POST 到 dev server。失败静默(可能 dev server 没起或
 * 已经停),不打断游戏流程。
 */
export function logEvent(type: EventType, detail: Record<string, unknown>) {
  // /__debug_log 是 vite dev server 的中间件,线上没有 —— 生产环境直接短路,
  // 否则每个事件都 POST 出一条 404
  if (!import.meta.env.DEV) return

  const now = performance.now()
  if (firstT === null) firstT = now

  const rel = (now - firstT).toFixed(1).padStart(8)
  const dt = prevT === null ? '   0.0' : (now - prevT).toFixed(1).padStart(6)

  // since-prev-tick 只对节拍类事件有意义。生命周期 / KEY / RESTART 不打印它,
  // 避免误读 —— 比如 "PAUSE since-prev-tick=" 看起来像 PAUSE 本身违反了节拍。
  const isTick = type === 'TICK_KEY' || type === 'TICK_AUTO'
  const sinceTick =
    isTick && prevTickT !== null
      ? `since-prev-tick=${(now - prevTickT).toFixed(1).padStart(6)}ms `
      : ''

  // EventType 最长是 'SESSION_START' = 13 字符。padEnd(13) 让所有事件名对齐。
  const line =
    `t=${rel}ms +${dt}ms [${type.padEnd(13)}] ${sinceTick} ${JSON.stringify(detail)}`

  prevT = now
  if (isTick) prevTickT = now

  // keepalive: 页面 unload 时正在飞的请求不丢
  // text/plain: 简单,不用 JSON 解析,日志读起来就是这一行
  fetch('/__debug_log', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: line,
    keepalive: true,
  }).catch(() => {
    /* dev server 不在?忽略 —— 日志只是辅助,不该让游戏报错 */
  })
}

/** 清空当前日志目录(删所有历史 + 新开一份) —— 给 F2 按键用 */
export function clearLog() {
  if (!import.meta.env.DEV) return
  firstT = null
  prevT = null
  prevTickT = null
  fetch('/__debug_log/clear', { method: 'POST' }).catch(() => {})
}

/**
 * 注册 F2 = 清空 log。返回销毁函数。
 *
 * 不绑 F3/F4 之类"导出"键 —— 文件已经在磁盘上,要看直接打开 debug-logs/。
 */
export function installDebugKeys(): () => void {
  function handler(e: KeyboardEvent) {
    if (e.code === 'F2') {
      e.preventDefault()
      clearLog()
      console.log('[input-debug] cleared')
    }
  }
  window.addEventListener('keydown', handler)
  console.log('[input-debug] installed — press F2 to clear debug.log')
  return () => window.removeEventListener('keydown', handler)
}
