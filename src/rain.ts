// rain.ts · 雨效果
// -----------------------------------------------------------------------------
// LineSegments 渲染 1000 条雨丝,每条 = 一个【上端点 + 下端点】构成的短线段。
// 每帧把所有线段的两个端点 y 都减少(雨往下落) —— 落到地面就 wrap 回顶部
// 重新落,无限循环。
//
// 设计要点:
//   - 用 LineSegments 而不是 Points —— 一根"雨丝"应该有【方向感】,Points 只
//     能画圆点。LineSegments 渲染开销跟 Points 相近,视觉效果好得多
//   - 雨丝的【上下端点共享 y 速度】,从而保持线段长度恒定 —— 雨丝不会拉长
//   - 雨丝覆盖范围 = 棋盘 + 一圈外围(GRID_SIZE × 2 见方),保证镜头转角度
//     也能看到雨在四周下
//   - 不在 setup 时就显示 —— mesh.visible = false 默认,start() 调了才开始
//   - 速度有一点随机扰动,看起来不像"齐刷刷一根一根落",而是【密集且乱】
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_CENTER, GRID_SIZE } from './grid'

/** 雨丝总数 —— 1000 条够密集,但不会卡。每条 2 个顶点 = 2000 顶点 */
const RAIN_DROP_COUNT = 1000

/** 雨丝长度(世界单位) —— 上下两个端点的 y 差。0.6 看起来既不长也不短 */
const RAIN_LENGTH = 0.6

/** 雨丝活动范围 —— 比棋盘大一圈,镜头随便转都能看到雨 */
const RAIN_HALF_EXTENT = GRID_SIZE

/** 雨丝高度范围 —— 出生在天顶附近,落到地面就 wrap */
const RAIN_Y_TOP = 14
const RAIN_Y_BOTTOM = 0

/** 雨的下落速度 (世界单位 / 秒)。雨该快 —— 不像云慢慢飘 */
const RAIN_FALL_SPEED = 18

/** 每条雨丝速度的【随机扰动】 —— [-RAND, +RAND] 在 base 速度上,看起来不齐刷刷 */
const RAIN_SPEED_RAND = 4

export type Rain = {
  /** LineSegments mesh,main.ts 加到 scene */
  mesh: THREE.LineSegments
  /** 每帧推进雨往下落 */
  update: (dt: number) => void
  /** 开始下雨:mesh.visible = true */
  start: () => void
  /** 停止下雨:mesh.visible = false */
  stop: () => void
  /** 当前是否在下 */
  isRaining: () => boolean
}

export function createRain(): Rain {
  // === 几何 ===============================================================
  // RAIN_DROP_COUNT 条雨丝,每条 2 个顶点。LineSegments 渲染每【对】2 顶点为
  // 一条独立线段(顶点 0-1 一条、2-3 一条、...),所以 positions 长度 = 总顶点 × 3。
  const positions = new Float32Array(RAIN_DROP_COUNT * 2 * 3)
  // 每条雨丝的 y 下落速度,在 base ± RAND 之间。存数组里每帧用,避免每帧 Math.random
  const speeds = new Float32Array(RAIN_DROP_COUNT)

  for (let i = 0; i < RAIN_DROP_COUNT; i++) {
    // 随机一个 (x, z),雨丝竖直 → 上下端点 x z 相同,只 y 差 RAIN_LENGTH
    const x = GRID_CENTER + (Math.random() - 0.5) * 2 * RAIN_HALF_EXTENT
    const z = GRID_CENTER + (Math.random() - 0.5) * 2 * RAIN_HALF_EXTENT
    // y 从 BOTTOM 到 TOP 之间随机 —— 这样初始就【已经在下雨】,不是从天顶突然冒出
    const yTop = RAIN_Y_BOTTOM + Math.random() * (RAIN_Y_TOP - RAIN_Y_BOTTOM)
    const yBot = yTop - RAIN_LENGTH

    const i6 = i * 6
    positions[i6 + 0] = x
    positions[i6 + 1] = yTop
    positions[i6 + 2] = z
    positions[i6 + 3] = x
    positions[i6 + 4] = yBot
    positions[i6 + 5] = z

    speeds[i] = RAIN_FALL_SPEED + (Math.random() - 0.5) * 2 * RAIN_SPEED_RAND
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))

  // 雨丝:半透明亮蓝白,additive 让密集时更亮(像光照下的雨)
  const material = new THREE.LineBasicMaterial({
    color: 0xaad4ff,
    transparent: true,
    opacity: 0.6,
  })

  const mesh = new THREE.LineSegments(geometry, material)
  mesh.visible = false // 默认不下,start() 才显示
  mesh.frustumCulled = false // 雨丝覆盖大区域,bbox 计算成本不值得,关掉 frustum cull

  let running = false

  function update(dt: number) {
    if (!running) return

    const pos = geometry.attributes.position.array as Float32Array

    for (let i = 0; i < RAIN_DROP_COUNT; i++) {
      const i6 = i * 6
      const drop = speeds[i]! * dt

      // 上下端点同步下落
      pos[i6 + 1] -= drop
      pos[i6 + 4] -= drop

      // wrap:上端点跌到 BOTTOM 以下,把整条雨丝拉回顶部 + 重新随机 x z(也可以
      // 不动 x z,但偶尔搬位置看起来更"乱"一些,符合雨的密集感)
      if (pos[i6 + 1]! < RAIN_Y_BOTTOM) {
        const newX = GRID_CENTER + (Math.random() - 0.5) * 2 * RAIN_HALF_EXTENT
        const newZ = GRID_CENTER + (Math.random() - 0.5) * 2 * RAIN_HALF_EXTENT
        pos[i6 + 0] = newX
        pos[i6 + 1] = RAIN_Y_TOP
        pos[i6 + 2] = newZ
        pos[i6 + 3] = newX
        pos[i6 + 4] = RAIN_Y_TOP - RAIN_LENGTH
        pos[i6 + 5] = newZ
      }
    }

    geometry.attributes.position.needsUpdate = true
  }

  function start() {
    running = true
    mesh.visible = true
  }

  function stop() {
    running = false
    mesh.visible = false
  }

  return {
    mesh,
    update,
    start,
    stop,
    isRaining: () => running,
  }
}
