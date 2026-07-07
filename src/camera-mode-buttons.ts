// camera-mode-buttons.ts · 屏幕顶部的镜头模式切换按钮组
// -----------------------------------------------------------------------------
// 三个圆形按钮横排在屏幕顶部水平居中,每个内嵌一个【自制 SVG 图标】 ——
// 不用 emoji,因为不同操作系统的 emoji 风格差异巨大(Win 的 🐍 跟 Mac 的 🐍
// 长得完全不像),而且 emoji 没法跟项目的"圆角 + 扁平 + 主题色"视觉语言对齐。
//
// 图标设计思路:都画【这个镜头模式在做什么】,而不是【镜头本身】或【画面看到啥】 ——
//
//   free   :一个【轨道环 + 中心点】 —— OrbitControls 的字面意思,玩家手动绕中心转
//   top    :一个【3×3 网格 + 中心点】 —— 棋盘正上方俯瞰
//   follow :【三节蛇身 + 后方相机框】 —— 第三人称跟在蛇屁股后面
//
// 统一视觉规则(让三张图看起来"是一组的"):
//   · viewBox 24×24,显示 26×26
//   · 所有线:stroke=currentColor / width=1.8 / linecap=linejoin=round / fill=none
//     —— 颜色继承按钮 color,所以激活/未激活直接复用现有的 opacity 切换
//   · 强调点:fill=currentColor 的实心圆,直径约 3 —— 跟线条形成"主体 vs 容器"对比
//
// 视觉风格【完全复用】theme-buttons.ts 的模板:圆形 + 半透明 + hover 完全不
// 透明 + 选中 80% 不透明。区别只是位置(顶部)和内容(SVG 而非色块)。
//
// 点击调 camera.setMode(key) —— camera-controller 内部记录新模式 +
// 启动缓动过渡 + 触发 onModeChange,所以这个按钮组只管【发命令】不管【过渡】。
// 选中态由我们订阅 onModeChange 自己刷新。
// -----------------------------------------------------------------------------

import type { CameraController, CameraMode } from './camera'

// ============================================================================
// SVG 图标 —— 每个返回一个完整的 <svg> 字符串。
// 用字符串 + innerHTML 而不是 createElementNS 一通,因为这些是【静态资源】 ——
// 不参与运行时逻辑,字面图形比 DOM API 直观一万倍。
// 共用一段头:viewBox 24,width=height=24(在 48 按钮里自然居中)。
// ============================================================================

const SVG_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ' +
  'fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
const SVG_CLOSE = '</svg>'

/**
 * free —— 椭圆轨道环 + 中心实心点。
 *
 *   · 椭圆水平放置(rx > ry),暗示"绕中心物体在水平面上转一圈" —— 跟
 *     OrbitControls 默认的"绕 target 转动" 完全对应
 *   · 中心点 fill=currentColor 实心,直径 ~3 —— 表示"被绕的物体"
 *   · 椭圆轨道用 stroke-dasharray 加两段虚线,暗示运动感而不至于花哨
 */
const SVG_FREE =
  SVG_OPEN +
  // 椭圆轨道 —— rx=9, ry=4.5,微微倾斜的视觉效果(stroke-dasharray 让它"在动")
  '<ellipse cx="12" cy="12" rx="9" ry="4.5" stroke-dasharray="2.4 1.8"/>' +
  // 中心实心点
  '<circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/>' +
  SVG_CLOSE

/**
 * top —— 3×3 网格 + 中心格的实心点。
 *
 *   · 外框 + 两条横 + 两条竖 = 9 个等分格子,直接画出"棋盘正俯视"的样子
 *   · 中心格里一个实心圆点 —— 表示"相机正下方就是中心格" / "蛇头在中心格"
 *   · 外框微微圆角(rx=1.5),跟蛇身的 RoundedBox 视觉呼应
 */
const SVG_TOP =
  SVG_OPEN +
  // 外框 9×9,左上 (3.5, 3.5),圆角
  '<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/>' +
  // 两条竖分隔线 —— 三等分外框宽度
  '<line x1="9.17" y1="3.5" x2="9.17" y2="20.5"/>' +
  '<line x1="14.83" y1="3.5" x2="14.83" y2="20.5"/>' +
  // 两条横分隔线
  '<line x1="3.5" y1="9.17" x2="20.5" y2="9.17"/>' +
  '<line x1="3.5" y1="14.83" x2="20.5" y2="14.83"/>' +
  // 中心格实心圆点 —— 半径 1.5 跟 free 一致
  '<circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>' +
  SVG_CLOSE

/**
 * follow —— 三节蛇身向左走 + 右边一个相机框。
 *
 *   · 左侧三个圆角小方块横排 = 蛇身(头在最左,尾在最右)
 *   · 右侧一个稍大点的方块带前置"镜头筒" = 跟随相机,正对蛇尾
 *   · 相机 → 蛇尾之间留一格空隙暗示"跟随距离"
 *
 * 注:蛇头朝左,所以"跟随相机"在右侧。如果蛇头朝右,镜头会在左侧 ——
 * 但图标只是表达【动作语义】,固定一个方向就好,玩家不会因为"图标蛇头朝向
 * 跟游戏里蛇朝向不一致"困惑(主题图也没有"跟着主题色变向")。
 */
const SVG_FOLLOW =
  SVG_OPEN +
  // 蛇身三节 —— 从左到右(头,身,尾),每节 3×3,圆角
  // 头:实心 fill 突出主体
  '<rect x="2.5" y="10.5" width="3" height="3" rx="0.8" fill="currentColor" stroke="none"/>' +
  '<rect x="6.5" y="10.5" width="3" height="3" rx="0.8"/>' +
  '<rect x="10.5" y="10.5" width="3" height="3" rx="0.8"/>' +
  // 相机主体 —— 5×5 方框,右侧贴近图标边缘
  '<rect x="15.5" y="9.5" width="5" height="5" rx="0.8"/>' +
  // 相机镜头筒 —— 朝左指向蛇尾,2 宽的小凸起
  '<path d="M15.5 11 L14 11.5 L14 12.5 L15.5 13"/>' +
  SVG_CLOSE

// ============================================================================
// 按钮规格
// ============================================================================

type Spec = { key: CameraMode; svg: string; title: string }

const SPECS: Spec[] = [
  { key: 'free', svg: SVG_FREE, title: '自由视角' },
  { key: 'top', svg: SVG_TOP, title: '俯视' },
  { key: 'follow', svg: SVG_FOLLOW, title: '跟随蛇头' },
]

export function createCameraModeButtons(camera: CameraController) {
  const group = document.createElement('div')
  Object.assign(group.style, {
    position: 'fixed',
    top: '16px',
    left: '50%',
    transform: 'translateX(-50%)',
    display: 'flex',
    flexDirection: 'row',
    gap: '12px',
    zIndex: '10',
  } satisfies Partial<CSSStyleDeclaration>)

  const buttons: { key: CameraMode; el: HTMLDivElement }[] = []

  for (const spec of SPECS) {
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
      // flex 居中比 lineHeight 居中更可靠 —— SVG 跟 emoji 不一样,
      // 它不受 line-height 影响,只能靠容器布局对齐。
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      userSelect: 'none',
      transition: 'opacity 0.3s',
    } satisfies Partial<CSSStyleDeclaration>)
    btn.innerHTML = spec.svg
    btn.title = spec.title

    btn.addEventListener('mouseenter', () => { btn.style.opacity = '1' })
    btn.addEventListener('mouseleave', () => { applyState() })
    btn.addEventListener('click', () => camera.setMode(spec.key))

    group.appendChild(btn)
    buttons.push({ key: spec.key, el: btn })
  }

  function applyState() {
    const active = camera.getMode()
    for (const { key, el } of buttons) {
      el.style.opacity = key === active ? '0.85' : '0.45'
    }
  }
  applyState()

  // 切镜头时(任何来源 —— 点击 / 未来可能的快捷键)同步高亮
  camera.onModeChange(applyState)

  document.body.appendChild(group)
}
