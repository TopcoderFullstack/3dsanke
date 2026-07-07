// input-controller.ts · 键盘输入集中处理
// -----------------------------------------------------------------------------
// 把【所有键盘相关的事】集中到这里,让 main 只关心"用户想做什么",而不是
// "用户按了哪个键、按键怎么翻译方向"。
//
// 职责边界:
//   · 监听 keydown
//   · 把"画面上下左右键"按当前【相机视角】翻译成棋盘方向
//   · 通过回调通知 main 三类意图:换方向、切暂停、重置游戏
//
// 不知道的事:
//   · 蛇在哪、有没有 tick、撞墙没
//   · clock 处于什么状态
//   · 是否处于暂停 / 死亡状态
//
// 即使死亡时玩家按 ArrowUp,onDirection 仍然会被触发 —— main 自己看着
// dead 状态决定要不要响应。低耦合,代价是 main 多写一行 if(dead) return。
// 这种"input 永远说,接收方自己挑"的设计在 UI 框架里很常见(React/Vue 都是)。
//
// 将来要加方向键缓冲、按键防抖、长按重复等"手感"细节,都在这个模块里加,
// 接口对外保持不变,main 完全不用动。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { screenDirectionsToGrid, type GridDirection } from './camera-direction'
import { logEvent } from './input-debug'

export type InputHandlers = {
  /**
   * 玩家按下方向键。dir 已经按【当前相机视角】翻译成棋盘方向。
   * main 自己决定:做不做 180° 反转保护、要不要立即 tick、要不要 restartInterval。
   */
  onDirection: (dir: GridDirection) => void
  /**
   * 玩家按下空格。语义【依赖 main 的状态】:
   *   · alive 状态 → 切暂停
   *   · dead  状态 → 重置游戏
   * input-controller 不区分这些,统一发出空格事件,main 自己看着办。
   */
  onSpace: () => void
  /** 玩家按下 R —— 通常用于死亡后重置,但 input-controller 不假设 */
  onR: () => void
}

export type InputController = {
  /** 卸载键盘监听 —— 测试或热更新时用 */
  destroy: () => void
}

export function createInputController(
  camera: THREE.PerspectiveCamera,
  handlers: InputHandlers,
): InputController {
  function handleKeyDown(e: KeyboardEvent) {
    // 方向键:翻译成棋盘方向后透传给 main
    let dir: GridDirection | null = null
    const screenDirs = screenDirectionsToGrid(camera)
    switch (e.code) {
      case 'ArrowUp':    case 'KeyW': dir = screenDirs.up;    break
      case 'ArrowDown':  case 'KeyS': dir = screenDirs.down;  break
      case 'ArrowLeft':  case 'KeyA': dir = screenDirs.left;  break
      case 'ArrowRight': case 'KeyD': dir = screenDirs.right; break
    }
    if (dir !== null) {
      // 记 KEY 事件 —— 包含 e.repeat 用于判断是否是浏览器按住重发
      logEvent('KEY', { code: e.code, repeat: e.repeat, dir })
      handlers.onDirection(dir)
      return
    }

    // 空格:preventDefault 避免页面滚动。语义由 main 决定(暂停/重置)。
    if (e.code === 'Space') {
      e.preventDefault()
      handlers.onSpace()
      return
    }

    // R:语义由 main 决定(通常用于死亡后重置)
    if (e.code === 'KeyR') {
      handlers.onR()
      return
    }
  }

  window.addEventListener('keydown', handleKeyDown)

  return {
    destroy() {
      window.removeEventListener('keydown', handleKeyDown)
    },
  }
}
