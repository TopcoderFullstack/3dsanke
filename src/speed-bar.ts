// speed-bar.ts · 屏幕底部的 15 档速度条 UI
// -----------------------------------------------------------------------------
// 15 个小竖条横排在屏幕底部水平居中。视觉像【音量条】:
//   · 未到达档位(> 当前档位):30% 不透明,看着"暗"
//   · 已到达档位(< 当前档位):65% 不透明,看着"亮"
//   · 当前选中那一档:100% 不透明 + 白色高亮边
//
// 这样玩家一眼能看到"我在第几档,前面已经亮了几格,后面还有几格暗着"。
//
// 点击调 setSpeedTier(i) —— speed 模块内部派发 'speed-change',main 在监听器
// 里调 clock.setInterval。speed-bar 自己也订阅事件,刷新视觉状态(让其他来源
// 比如未来的快捷键 / API 调用也能正确高亮)。
//
// 视觉规则跟 theme-buttons / camera-mode-buttons 保持一致:
//   · 半透明黑底白边
//   · transition: opacity 0.2s 让 hover / 切换更平滑
//   · zIndex: 10 跟其他 HUD 同层
// -----------------------------------------------------------------------------

import {
  SPEED_TIER_COUNT,
  SPEED_INTERVALS_MS,
  currentSpeedTier,
  setSpeedTier,
  onSpeedChange,
} from './speed'

export function createSpeedBar() {
  const group = document.createElement('div')
  Object.assign(group.style, {
    position: 'fixed',
    bottom: '16px',
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'flex-end', // 竖条底对齐,跟"音量条"的视觉一致
    gap: '4px',
    zIndex: '10',
    padding: '6px 8px',
    background: 'rgba(0, 0, 0, 0.35)',
    borderRadius: '6px',
  } satisfies Partial<CSSStyleDeclaration>)

  const bars: HTMLDivElement[] = []

  for (let i = 1; i <= SPEED_TIER_COUNT; i++) {
    const bar = document.createElement('div')
    // 高度可以跟档位渐变,让"音量条"形状更明显:第 1 档矮,第 15 档高
    // 不过为了 15 档差异不至于压得太矮,基线 14 + (i-1) * 0.8 ≈ 14~25px
    const height = 14 + (i - 1) * 0.8
    Object.assign(bar.style, {
      width: '8px',
      height: `${height}px`,
      borderRadius: '2px',
      background: '#fff',
      cursor: 'pointer',
      transition: 'opacity 0.2s, box-shadow 0.2s',
      // 选中态用 box-shadow 描白边,不改 width/height 避免布局抖
    } satisfies Partial<CSSStyleDeclaration>)

    // hover 时整条亮起来 —— 提示"我能点"
    bar.addEventListener('mouseenter', () => { bar.style.opacity = '1' })
    bar.addEventListener('mouseleave', () => { applyState() })
    bar.addEventListener('click', () => setSpeedTier(i))
    bar.title = `档 ${i} · ${SPEED_INTERVALS_MS[i - 1]}ms/步`

    group.appendChild(bar)
    bars.push(bar)
  }

  function applyState() {
    const active = currentSpeedTier()
    for (let i = 1; i <= SPEED_TIER_COUNT; i++) {
      const bar = bars[i - 1]!
      if (i === active) {
        bar.style.opacity = '1'
        bar.style.boxShadow = '0 0 0 2px rgba(255, 255, 255, 0.9)'
      } else if (i < active) {
        // 已到达:中等亮度,提示"前面这些档位是已经走过的"
        bar.style.opacity = '0.65'
        bar.style.boxShadow = 'none'
      } else {
        // 未到达:暗
        bar.style.opacity = '0.3'
        bar.style.boxShadow = 'none'
      }
    }
  }
  applyState()

  // 切档时同步高亮(任何来源:点击 / 快捷键 / 未来 API)
  onSpeedChange(applyState)

  document.body.appendChild(group)
}
