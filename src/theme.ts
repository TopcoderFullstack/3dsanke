// theme.ts · 颜色主题：三套配色 + localStorage 持久化 + 切换事件
// -----------------------------------------------------------------------------
// 这一步把项目里所有【需要颜色】的地方都接到一个集中的主题表。
//
// 设计直接照搬本仓库根目录原项目的 src/Data.ts：
//   1. 颜色按【角色】组织(snakeColor / groundColor / fogColor …)，而不是
//      按【语义】(primary / secondary)。这样后续 step-08 长身子、step-10
//      加食物时，每个角色用哪一种颜色不会和别的角色"撞色"。
//   2. 主题存在 localStorage，刷新页面也保留上次的选择。
//   3. 切换主题时【不刷新页面】，而是触发一个 'theme-change' 事件 ——
//      各模块订阅这个事件、自己更新自己的颜色。
//
// 为什么不刷新页面就能改色：所有需要响应主题的【材质】都要通过
// material-factory.ts 创建。那个工厂在 'theme-change' 事件里会重新
// 调用 paramsFactory()，从而拿到最新颜色。
//
// 事件总线用浏览器原生 EventTarget，零依赖。
// -----------------------------------------------------------------------------

// === 颜色表（与原项目 src/Data.ts 完全一致） =================================
// 9 个字段中，step-06 本身只用到了 groundColor / fogColor / snakeColor /
// mouthColor / directionColor。其余 4 个先占位，等后面 step-08+ 用到时
// 主题文件不需要再改 —— 数据结构一次定下来。
export type ThemeColors = {
  groundColor: number
  fogColor: number
  rockColor: number
  treeColor: number
  candyColor: number
  snakeColor: number
  mouthColor: number
  directionColor: number
  flowerColor: number
}

export const THEMES: Record<string, ThemeColors> = {
  green: {
    groundColor: 0x45d143,
    fogColor: 0x39c09f,
    rockColor: 0xa0ebeb,
    treeColor: 0x639541,
    candyColor: 0x1d5846,
    snakeColor: 0x1d5846,
    mouthColor: 0x39c09f,
    directionColor: 0x39c09f,
    flowerColor: 0x33cccc,
  },
  orange: {
    groundColor: 0xd68a4c,
    fogColor: 0xffac38,
    rockColor: 0xfcac6c,
    treeColor: 0xa2d109,
    candyColor: 0x614bdd,
    snakeColor: 0xff470a,
    mouthColor: 0xffac38,
    directionColor: 0xffac38,
    flowerColor: 0x33ff99,
  },
  lilac: {
    groundColor: 0xb375d4,
    fogColor: 0xb04ce6,
    rockColor: 0xb035e0,
    treeColor: 0x53d0c1,
    candyColor: 0x9900ff,
    snakeColor: 0xff2ed2,
    mouthColor: 0xb04ce6,
    directionColor: 0xb04ce6,
    flowerColor: 0x7d5ba6,
  },
}

export type ThemeKey = keyof typeof THEMES

// === 当前主题 ===============================================================
const STORAGE_KEY = 'colorKey'
const DEFAULT_THEME: ThemeKey = 'lilac' // 和原项目一致

function readSavedKey(): ThemeKey {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved && saved in THEMES) return saved as ThemeKey
  return DEFAULT_THEME
}

let currentKey: ThemeKey = readSavedKey()

// 取当前主题的颜色表
export function colors(): ThemeColors {
  return THEMES[currentKey]
}

// 取当前主题名字（按钮 UI 用来高亮"当前选中"）
export function currentThemeKey(): ThemeKey {
  return currentKey
}

// === 事件总线（用原生 EventTarget） ==========================================
// 切主题时所有"用了颜色的东西"都要收到通知重读颜色。
// 用一个全局 EventTarget 解耦：发布者只 emit，订阅者各自 on。
const bus = new EventTarget()
const EVENT = 'theme-change'

export function onThemeChange(handler: () => void) {
  bus.addEventListener(EVENT, handler)
  // 返回反订阅函数，方便组件卸载时清理
  return () => bus.removeEventListener(EVENT, handler)
}

export function setTheme(key: ThemeKey) {
  if (!(key in THEMES) || key === currentKey) return
  currentKey = key
  localStorage.setItem(STORAGE_KEY, key)
  bus.dispatchEvent(new Event(EVENT))
}
