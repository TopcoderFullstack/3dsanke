// speed.ts · 15 档速度状态机
// -----------------------------------------------------------------------------
// 完全照搬 theme.ts 的模板:常量表 + 当前档位 + EventTarget 事件总线 +
// localStorage 持久化。
//
// 档位约定:1-indexed(玩家直觉上没有"第 0 档"),内部数组用 0-indexed,
// 在 getter 里做一次 -1 转换。
//
// 与 clock 的契约:speed 不直接调 clock —— 它只在档位变化时派发事件,main
// 监听事件后自己去调 clock.setInterval()。这样 speed 模块不依赖 clock,
// 也能独立测试。
// -----------------------------------------------------------------------------

/**
 * 15 档间隔(单位:毫秒)。等差数列,从 200ms 起每档减 10ms,最快 60ms。
 *
 *   档 1: 200ms (5.0 步/秒)   ← 默认,新手友好
 *   档 8: 130ms (7.7 步/秒)
 *   档 15: 60ms (16.7 步/秒)  ← 顶档,手指要跟得上
 */
export const SPEED_INTERVALS_MS = [
  200, 190, 180, 170, 160, 150, 140, 130, 120, 110, 100, 90, 80, 70, 60,
] as const

export const SPEED_TIER_COUNT = SPEED_INTERVALS_MS.length // = 15

// === 当前档位 ===============================================================
const STORAGE_KEY = 'speedTier'
const DEFAULT_TIER = 1

function readSavedTier(): number {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === null) return DEFAULT_TIER
  const n = parseInt(saved, 10)
  if (Number.isInteger(n) && n >= 1 && n <= SPEED_TIER_COUNT) return n
  return DEFAULT_TIER
}

let currentTier: number = readSavedTier()

/** 当前档位(1-indexed,1..15) */
export function currentSpeedTier(): number {
  return currentTier
}

/** 当前档位对应的 tick 间隔(秒) —— 给 clock.setInterval 用 */
export function currentIntervalSec(): number {
  return SPEED_INTERVALS_MS[currentTier - 1]! / 1000
}

// === 事件总线 ==============================================================
const bus = new EventTarget()
const EVENT = 'speed-change'

export function onSpeedChange(handler: () => void): () => void {
  bus.addEventListener(EVENT, handler)
  return () => bus.removeEventListener(EVENT, handler)
}

/**
 * 切到指定档位(1..15)。越界 / 跟当前相同时静默忽略。
 * 触发 'speed-change' 事件,main 在监听器里调 clock.setInterval。
 */
export function setSpeedTier(tier: number): void {
  if (!Number.isInteger(tier) || tier < 1 || tier > SPEED_TIER_COUNT) return
  if (tier === currentTier) return
  currentTier = tier
  localStorage.setItem(STORAGE_KEY, String(tier))
  bus.dispatchEvent(new Event(EVENT))
}
