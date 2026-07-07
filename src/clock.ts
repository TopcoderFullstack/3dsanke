// clock.ts · 游戏时钟（rAF + delta 累计版）
// -----------------------------------------------------------------------------
// 这一步从【事件即时驱动】转向【tick 节拍驱动】。这是所有网格类游戏
// （贪吃蛇、俄罗斯方块、Roguelike）共同的骨架：
//
//   渲染循环（rAF）每帧调一次 clock.step(dt)
//   clock 内部累计 dt，到了 tick 间隔就触发 onTick
//
// 为什么不用 setInterval？
//   - 浏览器在【后台标签页】里会节流 setInterval 到 ≥1 秒，且不通知你
//     → 时间漂、tick 丢
//   - setInterval 和 rAF 是两条独立时钟，可能出现"tick 改了状态、但还没到
//     下一帧" → 视觉撕裂
//   - 而 rAF 在后台标签页里【整体暂停】，dt 累计为 0；切回前台后 dt 会很大，
//     一次性"补 tick"恢复状态一致（while 循环负责这件事）
//
// 三个状态：running / paused / stopped
//   - stopped：tick 不触发，step(dt) 直接 return —— 用于"还没开始"或"已死亡"
//   - paused：tick 不触发，但内部 acc 也不累计 —— 恢复后从当前时刻起步
//   - running：tick 正常触发
// -----------------------------------------------------------------------------

import { logEvent } from './input-debug'

export type Clock = {
  /** 每帧调一次，传入这一帧的 delta(秒) */
  step: (dt: number) => void
  /** 从 stopped/paused 进入 running；重置内部累计计时器 */
  start: () => void
  /** 暂停（仅 running 时有效），返回是否变成了 paused */
  pause: () => boolean
  /** 从 paused 恢复到 running */
  resume: () => void
  /** running ↔ paused 切换。如果当前是 stopped，无效。返回切换后的 paused 状态 */
  togglePause: () => boolean
  /** 停止 —— 用于死亡 / 重置,需要 start() 才能再次开始。
   *  reason 是给 debug 日志看的标记(死亡/重置/...),不影响行为。 */
  stop: (reason?: string) => void
  isRunning: () => boolean
  isPaused: () => boolean
  isStopped: () => boolean
  /** 调整 tick 间隔（秒）—— 后面 step-11 吃食物加速会用 */
  setInterval: (sec: number) => void
  /**
   * 重置 tick 节拍 —— 立即让下一个 tick 从【这一刻】起算 interval 秒。
   * 用在"按方向键立即走一格"之后,避免按键立即响应后又紧接着触发普通 tick,
   * 造成两步连走。仅在 running 时有效。
   */
  restartInterval: () => void
  /** debug 用:读当前 acc 和 interval —— main 在 TICK_KEY 日志里要记下"按键时距下次 tick 还差多久" */
  debugSnapshot: () => { acc: number; interval: number }
}

export type ClockOptions = {
  /** tick 间隔(秒)。默认 1/6 ≈ 167ms，6 tick/秒 */
  intervalSec?: number
  /** 每个 tick 触发一次 */
  onTick: () => void
}

type State = 'running' | 'paused' | 'stopped'

export function createClock({ intervalSec = 1 / 6, onTick }: ClockOptions): Clock {
  let interval = intervalSec
  let acc = 0
  let state: State = 'stopped'

  return {
    step(dt) {
      if (state !== 'running') return
      acc += dt
      // while 不是 if：后台切回来时 dt 可能很大，一次性补完积压的 tick
      let runs = 0
      while (acc >= interval) {
        acc -= interval
        runs++
        // 记日志放在 onTick 前 —— 这样若 onTick 抛错(撞墙),日志已经先落盘
        logEvent('TICK_AUTO', { acc: +acc.toFixed(4), dt: +dt.toFixed(4), runs, interval })
        onTick()
        // onTick 可能调用 stop()（撞墙死亡） —— 立刻退出 while，避免死后再补 tick
        if (state !== 'running') break
      }
    },
    start() {
      const from = state
      state = 'running'
      acc = 0 // 重置累计，避免上次残留的 acc 让蛇瞬间走一步
      logEvent('SESSION_START', { from, interval })
    },
    pause() {
      if (state !== 'running') return false
      state = 'paused'
      logEvent('PAUSE', { via: 'pause()' })
      return true
    },
    resume() {
      if (state !== 'paused') return
      state = 'running'
      acc = 0 // 同样重置，避免"暂停期间积累的 dt"扣到下一 tick
      logEvent('RESUME', { via: 'resume()' })
    },
    togglePause() {
      if (state === 'running') {
        state = 'paused'
        logEvent('PAUSE', { via: 'togglePause()' })
        return true
      }
      if (state === 'paused') {
        state = 'running'
        acc = 0
        logEvent('RESUME', { via: 'togglePause()' })
        return false
      }
      return false // stopped 状态下不切
    },
    stop(reason?: string) {
      const from = state
      state = 'stopped'
      acc = 0
      logEvent('SESSION_END', { from, reason: reason ?? 'unspecified' })
    },
    isRunning: () => state === 'running',
    isPaused: () => state === 'paused',
    isStopped: () => state === 'stopped',
    setInterval(sec) {
      interval = sec
    },
    restartInterval() {
      if (state === 'running') {
        logEvent('RESTART', { accBefore: +acc.toFixed(4) })
        acc = 0
      }
    },
    debugSnapshot: () => ({ acc, interval }),
  }
}
