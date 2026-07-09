// weather-buttons.ts · 屏幕右侧的天气手动控制面板
// -----------------------------------------------------------------------------
// 跟左侧 theme-buttons 视觉对称的位置(右侧、垂直居中)。两组按钮纵向排列:
//
//   组 1: ☀ 白天 / ☾ 夜晚         (sky.forcePhase)
//   组 2: ☁ 晴天 / 🌧 雨天          (weather.forceStartRain / forceEndRain)
//
// 注意:
//   - 这是【手动覆盖】,不停止自动循环 —— 玩家强制切到夜晚后,这一夜走完了
//     仍然会自动切回白天(因为 sky 内部 elapsed 还在走)
//   - 按钮高亮反映【当前实际状态】,自动循环切到对面时也会自动刷新高亮
//   - 视觉风格【完全复用】theme-buttons:圆形 + 半透明 + hover + 选中高亮,
//     图标用 SVG 自制(跟相机按钮一样的语言),不用 emoji 免 OS 风格差异
// -----------------------------------------------------------------------------

import type { Sky } from './sky'
import type { Weather } from './weather'

// ============================================================================
// SVG 图标 —— 跟 camera-mode-buttons 一致的语言:24 viewBox / currentColor /
// stroke 1.8 / 圆角端点 + 强调实心点
// ============================================================================

const SVG_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ' +
  'fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
const SVG_CLOSE = '</svg>'

/** 太阳 —— 中心实心圆 + 8 条短射线(等分轮廓) */
const SVG_SUN = (() => {
  let rays = ''
  const cx = 12, cy = 12, rInner = 4.2, rOuter = 8.5
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2
    const x1 = cx + Math.cos(a) * rInner
    const y1 = cy + Math.sin(a) * rInner
    const x2 = cx + Math.cos(a) * rOuter
    const y2 = cy + Math.sin(a) * rOuter
    rays += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`
  }
  return (
    SVG_OPEN +
    `<circle cx="${cx}" cy="${cy}" r="3.2" fill="currentColor" stroke="none"/>` +
    rays +
    SVG_CLOSE
  )
})()

/** 月亮 —— 月牙。
 *  用 <mask>:画一个白色大圆当月亮本体,再用黑色小圆做 mask 把右侧"咬掉"一块 ——
 *  剩下的部分就是月牙。比单条 path 拼两段弧更可靠(SVG 弧参数容易出错)。
 *  这里需要 svg 根 fill 显式设 currentColor,因为 mask 后的图形会用 fill 渲染。
 */
const SVG_MOON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ' +
  'fill="currentColor" stroke="none" aria-hidden="true">' +
  '<defs>' +
  '<mask id="moon-mask">' +
  // mask 默认黑底(=隐藏);先画白圆 = 月亮本体;再画黑圆覆盖右上,挖掉一块
  '<rect x="0" y="0" width="24" height="24" fill="black"/>' +
  '<circle cx="12" cy="12" r="8" fill="white"/>' +
  '<circle cx="16" cy="9" r="7" fill="black"/>' +
  '</mask>' +
  '</defs>' +
  // 一个跟 viewBox 一样大的矩形,被 mask 裁出月牙形
  '<rect x="0" y="0" width="24" height="24" mask="url(#moon-mask)"/>' +
  '</svg>'

/** 晴天 —— 类似太阳但没光芒,只一个实心圆(简化的"晴天"标志) */
const SVG_CLEAR =
  SVG_OPEN +
  // 中心实心圆,周围一圈虚线(暗示阳光普照)
  '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>' +
  '<circle cx="12" cy="12" r="8" stroke-dasharray="2 2"/>' +
  SVG_CLOSE

/** 雨天 —— 云朵下面三滴雨 */
const SVG_RAINY =
  SVG_OPEN +
  // 云朵:三个圆弧拼出云的轮廓
  '<path d="M 6 12 A 3 3 0 0 1 9 9 A 3 3 0 0 1 14 8 A 3 3 0 0 1 18 12 L 6 12 Z" fill="currentColor" stroke="none"/>' +
  '<path d="M 6 12 L 18 12"/>' +
  // 三滴雨:斜线
  '<line x1="9" y1="15" x2="8" y2="18"/>' +
  '<line x1="12" y1="15" x2="11" y2="18"/>' +
  '<line x1="15" y1="15" x2="14" y2="18"/>' +
  SVG_CLOSE

// ============================================================================
// 按钮工厂
// ============================================================================

type ButtonSpec = {
  svg: string
  title: string
  /** 选中态判断:current 是当前状态值,看跟自己绑的值是否相等 */
  isActive: () => boolean
  /** 点击 */
  onClick: () => void
}

function createButton(spec: ButtonSpec): HTMLDivElement {
  const btn = document.createElement('div')
  Object.assign(btn.style, {
    width: '48px',
    height: '48px',
    borderRadius: '50%',
    border: '2px solid #fff',
    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
    cursor: 'pointer',
    background: 'rgba(0, 0, 0, 0.45)',
    color: '#fff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    userSelect: 'none',
    transition: 'opacity 0.3s',
  } satisfies Partial<CSSStyleDeclaration>)
  btn.innerHTML = spec.svg
  btn.title = spec.title
  btn.addEventListener('click', spec.onClick)
  btn.addEventListener('mouseenter', () => { btn.style.opacity = '1' })
  // mouseleave 由 applyAll 重置 —— 在外面统一处理
  return btn
}

// ============================================================================
// 主入口
// ============================================================================

export function createWeatherButtons(sky: Sky, weather: Weather) {
  // 容器:屏幕右侧、垂直居中、纵向排列(跟左侧 theme-buttons 镜像)
  const group = document.createElement('div')
  Object.assign(group.style, {
    position: 'fixed',
    right: '16px',
    top: '50%',
    transform: 'translateY(-50%)',
    display: 'flex',
    flexDirection: 'column',
    gap: '16px',
    zIndex: '10',
  } satisfies Partial<CSSStyleDeclaration>)

  // 注意:sky.forcePhase 故意【不】触发 onPhaseBegin —— 避免手动切换误触
  // weather 的 25% roll 雨。所以这里 onClick 后必须自己调 refreshHighlights
  // 让按钮高亮跟上(否则要等到下一次自动循环 phase 切换才会刷新)。
  // refreshHighlights 在下面定义 applyAll 之后再赋值;声明一个 closure 持有它。
  let refreshHighlights = () => {}

  // 组 1: 太阳 / 月亮
  const sunBtn = createButton({
    svg: SVG_SUN,
    title: '强制白天',
    isActive: () => sky.getPhase() === 'day',
    onClick: () => { sky.forcePhase('day'); refreshHighlights() },
  })
  const moonBtn = createButton({
    svg: SVG_MOON,
    title: '强制夜晚',
    isActive: () => sky.getPhase() === 'night',
    onClick: () => { sky.forcePhase('night'); refreshHighlights() },
  })

  // 组 2: 晴天 / 雨天 —— weather.onChange 会自动触发,不必手动刷新,但加上更显式
  const clearBtn = createButton({
    svg: SVG_CLEAR,
    title: '强制晴天',
    isActive: () => !weather.isRaining(),
    onClick: () => { weather.forceEndRain(); refreshHighlights() },
  })
  const rainyBtn = createButton({
    svg: SVG_RAINY,
    title: '强制雨天',
    isActive: () => weather.isRaining(),
    onClick: () => { weather.forceStartRain(); refreshHighlights() },
  })

  // 两组按钮之间加一个小分隔(用一个透明 div 撑开多 1 个 gap)
  const phaseGroup = document.createElement('div')
  Object.assign(phaseGroup.style, {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  } satisfies Partial<CSSStyleDeclaration>)
  phaseGroup.append(sunBtn, moonBtn)

  const weatherGroup = document.createElement('div')
  Object.assign(weatherGroup.style, {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  } satisfies Partial<CSSStyleDeclaration>)
  weatherGroup.append(clearBtn, rainyBtn)

  group.append(phaseGroup, weatherGroup)

  // 所有按钮 + 它们的状态判断,统一刷新高亮
  const all: Array<{ el: HTMLDivElement; spec: ButtonSpec }> = [
    { el: sunBtn, spec: { svg: SVG_SUN, title: '', isActive: () => sky.getPhase() === 'day', onClick: () => {} } },
    { el: moonBtn, spec: { svg: SVG_MOON, title: '', isActive: () => sky.getPhase() === 'night', onClick: () => {} } },
    { el: clearBtn, spec: { svg: SVG_CLEAR, title: '', isActive: () => !weather.isRaining(), onClick: () => {} } },
    { el: rainyBtn, spec: { svg: SVG_RAINY, title: '', isActive: () => weather.isRaining(), onClick: () => {} } },
  ]

  function applyAll() {
    for (const { el, spec } of all) {
      el.style.opacity = spec.isActive() ? '0.9' : '0.45'
    }
  }
  // 把上面的 closure 指过来,onClick 触发时能调到
  refreshHighlights = applyAll

  // 每个按钮 mouseleave 时刷新自己(否则鼠标走开后停留在 hover 透明度)
  for (const { el } of all) {
    el.addEventListener('mouseleave', applyAll)
  }

  applyAll()

  // 订阅【自动循环】的 phase 切换 + 雨天变化,自动同步高亮。
  // 手动按按钮的刷新由 onClick 里的 refreshHighlights() 处理(因为 forcePhase
  // 不会触发 onPhaseBegin 了)。
  sky.onPhaseBegin(applyAll)
  weather.onChange(applyAll)

  document.body.appendChild(group)
}
