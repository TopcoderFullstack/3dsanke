// game-over-overlay.ts · "游戏结束" 遮罩 + 重置按钮
// -----------------------------------------------------------------------------
// 撞墙后弹出。和 pause-overlay 看起来像，但有两点不同：
//   1. 遮罩更深(0.55 vs 0.25)，强调"事件感"
//   2. 多一个可点击的【重新开始】按钮
//
// 按钮里【需要】捕获鼠标，所以 pointerEvents = 'auto'，整个遮罩可以拦鼠标 ——
// 死亡期间 OrbitControls 不工作正合适，玩家应该先关心"要不要重开"。
//
// 按钮点击 / 键盘 R / 键盘 Space 都会触发重置 —— 三条路径走同一个回调，
// 通过 onReset 由 main.ts 提供。
// -----------------------------------------------------------------------------

export type GameOverOverlay = {
  show: () => void
  hide: () => void
}

export function createGameOverOverlay(onReset: () => void): GameOverOverlay {
  const overlay = document.createElement('div')
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '24px',
    background: 'rgba(0, 0, 0, 0.55)',
    color: '#fff',
    zIndex: '30',
    userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>)

  const title = document.createElement('div')
  Object.assign(title.style, {
    font: '700 56px system-ui, sans-serif',
    textShadow: '0 2px 8px rgba(0, 0, 0, 0.6)',
  } satisfies Partial<CSSStyleDeclaration>)
  title.textContent = '游戏结束'

  const hint = document.createElement('div')
  Object.assign(hint.style, {
    font: '400 16px system-ui, sans-serif',
    opacity: '0.85',
  } satisfies Partial<CSSStyleDeclaration>)
  hint.textContent = '撞到了边界。按 R 或空格，或点击按钮重新开始。'

  const button = document.createElement('button')
  Object.assign(button.style, {
    padding: '12px 28px',
    font: '600 18px system-ui, sans-serif',
    color: '#fff',
    background: 'rgba(255, 255, 255, 0.15)',
    border: '2px solid rgba(255, 255, 255, 0.8)',
    borderRadius: '999px',
    cursor: 'pointer',
    transition: 'background 0.2s',
  } satisfies Partial<CSSStyleDeclaration>)
  button.textContent = '重新开始'
  button.addEventListener('mouseenter', () => { button.style.background = 'rgba(255,255,255,0.3)' })
  button.addEventListener('mouseleave', () => { button.style.background = 'rgba(255,255,255,0.15)' })
  button.addEventListener('click', onReset)

  overlay.appendChild(title)
  overlay.appendChild(hint)
  overlay.appendChild(button)
  document.body.appendChild(overlay)

  return {
    show() {
      overlay.style.display = 'flex'
    },
    hide() {
      overlay.style.display = 'none'
    },
  }
}
