// helpers-toggle.ts · 灯光辅助线的开关
// -----------------------------------------------------------------------------
// 沿用 step-03 的实现，逻辑完全一致。
// 详细说明见 step-03 的同名文件。
// -----------------------------------------------------------------------------

export type Toggleable = { visible: boolean }

export function createHelpersToggle(helpers: Toggleable[], initiallyVisible = true) {
  for (const h of helpers) h.visible = initiallyVisible

  const panel = document.createElement('label')
  Object.assign(panel.style, {
    position: 'fixed',
    top: '12px',
    right: '12px',
    padding: '8px 12px',
    background: 'rgba(0, 0, 0, 0.5)',
    color: '#fff',
    font: '13px system-ui, sans-serif',
    borderRadius: '6px',
    cursor: 'pointer',
    userSelect: 'none',
    zIndex: '10',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  } satisfies Partial<CSSStyleDeclaration>)

  const checkbox = document.createElement('input')
  checkbox.type = 'checkbox'
  checkbox.checked = initiallyVisible
  checkbox.style.cursor = 'pointer'

  const label = document.createElement('span')
  label.textContent = '显示辅助线'

  panel.appendChild(checkbox)
  panel.appendChild(label)
  document.body.appendChild(panel)

  checkbox.addEventListener('change', () => {
    for (const h of helpers) h.visible = checkbox.checked
  })
}
