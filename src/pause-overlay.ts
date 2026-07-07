// pause-overlay.ts · "已暂停" 半透明遮罩
// -----------------------------------------------------------------------------
// 暂停时画面冻结，但用户不知道是"故意暂停"还是"卡死了"。加这个遮罩
// 强调"当前是有意停了"。
//
// 和 helpers-toggle 一样：DOM 用 JS 创建并注入 body，不改 HTML 文件。
// pointerEvents: 'none' 不拦截鼠标，OrbitControls 仍能转视角。
// -----------------------------------------------------------------------------

export function createPauseOverlay() {
  const overlay = document.createElement('div')
  Object.assign(overlay.style, {
    position: 'fixed',
    inset: '0',
    display: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none',
    color: '#fff',
    font: '600 48px system-ui, sans-serif',
    textShadow: '0 2px 8px rgba(0, 0, 0, 0.6)',
    background: 'rgba(0, 0, 0, 0.25)',
    zIndex: '20',
    userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>)
  overlay.textContent = '已暂停（空格继续）'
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
