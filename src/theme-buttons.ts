// theme-buttons.ts · 屏幕左侧的三个主题切换色块
// -----------------------------------------------------------------------------
// 完全照搬原项目 src/Button.ts 的视觉设计：
//
//   - 位置：屏幕左侧、垂直居中、纵向排列
//   - 形状：三个圆形色块，每个用对应主题的 fogColor 当背景色
//   - 状态：未选中半透明、hover 完全不透明、当前选中 80% 不透明
//   - 点击：切换主题，触发 'theme-change' 事件
//
// 原项目用了 Tailwind CSS 来写样式。教学项目不引入 Tailwind 只为这一个组件，
// 所以这里直接写内联 style + class，效果完全等价。
// -----------------------------------------------------------------------------

import { THEMES, setTheme, currentThemeKey, onThemeChange, type ThemeKey } from './theme'

function toHexColor(num: number): string {
  return '#' + num.toString(16).padStart(6, '0')
}

export function createThemeButtons() {
  // 容器：屏幕左侧、垂直居中、纵向排列
  const group = document.createElement('div')
  Object.assign(group.style, {
    position: 'fixed',
    left: '16px',
    top: '50%',
    transform: 'translateY(-50%)',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    zIndex: '10',
  } satisfies Partial<CSSStyleDeclaration>)

  const buttons: { key: ThemeKey; el: HTMLDivElement }[] = []

  for (const key of Object.keys(THEMES) as ThemeKey[]) {
    const btn = document.createElement('div')
    Object.assign(btn.style, {
      width: '48px',
      height: '48px',
      borderRadius: '50%',
      border: '2px solid #fff',
      boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
      cursor: 'pointer',
      background: toHexColor(THEMES[key].fogColor),
      transition: 'opacity 0.3s',
      // opacity 由下面 applyState 设置
    } satisfies Partial<CSSStyleDeclaration>)

    // hover 时完全不透明 —— 非选中也能瞥一眼真实色
    btn.addEventListener('mouseenter', () => { btn.style.opacity = '1' })
    btn.addEventListener('mouseleave', () => { applyState() })
    btn.addEventListener('click', () => setTheme(key))

    group.appendChild(btn)
    buttons.push({ key, el: btn })
  }

  // 根据当前主题更新每个按钮的透明度
  function applyState() {
    const active = currentThemeKey()
    for (const { key, el } of buttons) {
      el.style.opacity = key === active ? '0.8' : '0.5'
    }
  }
  applyState()

  // 切主题事件后重算高亮 —— 别处通过 setTheme 触发的也会同步
  onThemeChange(applyState)

  document.body.appendChild(group)
}
