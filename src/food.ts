// food.ts · 蛇的食物
// -----------------------------------------------------------------------------
// 棋盘上永远【只有一个】食物。蛇头走到食物格 → 蛇变长 + 食物随机移动到新位置。
//
// 视觉照搬本仓库根目录原项目 src/Food.ts:
//
//   · 球本体     SphereGeometry(0.4, 16, 8),flatShading,roughness/metalness 0.5
//   · 颜色      每帧在主题的【6 个角色色】之间循环渐变(candy/fog/ground/
//               rock/snake/tree),配合 smoothstep 插值 —— 永远在变化的彩球
//   · y 浮动    Math.sin(elapsedTime) * 0.3 —— 上下漂浮
//   · 粒子球壳  200 个白色点,排布在半径 0.7 的球面上(Fibonacci spiral 分布,
//               让点分布均匀)。每帧绕 X/Y/Z 三轴轻微旋转 —— 看起来像能量场
//
// 数据模型:
//   · gridCol/gridRow  当前所在格子(整数)
//   · 蛇 tick 时查 wouldEatAt(col, row) —— 撞上 = 吃了
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_SIZE, cellToWorldX, cellToWorldZ } from './grid'
import { colors } from './theme'
import { gsap, FOOD_RELOCATE } from './effects'

// === 食物主体球 =============================================================
const FOOD_RADIUS = 0.4
// 中心高度:基线 0.7,sin() 摆 ±0.3 → 最低 y=0.4(球底刚好贴地板 y=0),
// 最高 y=1.0。地板【没有】像原项目那样下沉到 -0.5,所以基线要抬高自补一个
// 球半径才不会陷地 —— 我们的约定:【物体自己负责贴地】。
const FOOD_BASE_Y = FOOD_RADIUS + 0.3
const FOOD_GEO = new THREE.SphereGeometry(FOOD_RADIUS, 16, 8)
// 材质不接 theme(颜色每帧手动渐变),roughness/metalness 让球面有金属光泽
const FOOD_MATERIAL = new THREE.MeshStandardMaterial({
  roughness: 0.5,
  metalness: 0.5,
  flatShading: true,
})

// === 粒子球壳 ==============================================================
const PARTICLE_COUNT = 200
const PARTICLE_RADIUS = 0.7 // 比食物球大一圈

// 在球面上生成均匀分布的点 —— Fibonacci spiral
// 比 Math.random() 球面采样更均匀,看起来像能量场而不是噪声云
function fibonacciSphere(count: number, radius: number): Float32Array {
  const positions = new Float32Array(count * 3)
  const offset = 2 / count
  const increment = Math.PI * (3 - Math.sqrt(5)) // 黄金角

  for (let i = 0; i < count; i++) {
    const y = i * offset - 1 + offset / 2
    const r = Math.sqrt(1 - y * y)
    const phi = ((i + 1) % count) * increment
    const x = Math.cos(phi) * r
    const z = Math.sin(phi) * r
    positions[i * 3] = x * radius
    positions[i * 3 + 1] = y * radius
    positions[i * 3 + 2] = z * radius
  }
  return positions
}

// 注意:几何体【不能共享】给多个 Food 实例 —— update() 会写入 position 属性。
// 共享会让粒子被旋转多次,云层瞬间散架。所以每个 Food 创建时都生成自己的
// BufferGeometry。当前 step-11 只有一个 Food,但这个约定保留。
function makeParticleGeo() {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(fibonacciSphere(PARTICLE_COUNT, PARTICLE_RADIUS), 3),
  )
  return geo
}

const PARTICLE_MATERIAL = new THREE.PointsMaterial({
  color: 0xffffff,
  size: 0.1,
  transparent: true,
  opacity: 0.8,
})

// === 主导出 ================================================================
export type Food = {
  /** 主 Group,包含食物球 + 粒子球壳。把它加到 scene */
  mesh: THREE.Group
  /** 当前格子坐标 */
  getPosition: () => { col: number; row: number }
  /** 蛇头到这格 = 吃到 */
  wouldEatAt: (col: number, row: number) => boolean
  /** 吃了之后:随机搬到新位置。forbidden 是"不能搬到这格"的回调 */
  randomMove: (forbidden: (col: number, row: number) => boolean) => void
  /** 重置游戏时:回到一个新位置 */
  reset: (forbidden: (col: number, row: number) => boolean) => void
  /** 每帧调:颜色渐变 + y 浮动 + 粒子旋转 */
  update: (elapsedTime: number) => void
}

// smoothstep 插值,让颜色渐变更自然
function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

export function createFood(): Food {
  const group = new THREE.Group()

  // 食物球
  const ball = new THREE.Mesh(FOOD_GEO, FOOD_MATERIAL)
  ball.castShadow = true
  group.add(ball)

  // 粒子球壳:作为食物球的【子物体】,随食物一起移动。
  // 几何体是这个 Food 实例【独有】的,update() 会逐顶点旋转它。
  const particleGeo = makeParticleGeo()
  const particles = new THREE.Points(particleGeo, PARTICLE_MATERIAL)
  ball.add(particles)

  // 当前格子位置 —— 由 randomMove / reset 设置
  let col = 0
  let row = 0

  function placeAt(c: number, r: number) {
    col = c
    row = r
    group.position.set(cellToWorldX(c), 0, cellToWorldZ(r))
    // ball.position.y 在 update 里加 sin() 浮动,基底就是 FOOD_BASE_Y
    ball.position.y = FOOD_BASE_Y
  }

  // 仅放位置,不带动效 —— 给 reset (开局 / 重置) 用。
  function pickRandomPosition(forbidden: (col: number, row: number) => boolean) {
    // 尝试上限 —— 棋盘太满时不死循环
    for (let attempt = 0; attempt < 400; attempt++) {
      const c = Math.floor(Math.random() * GRID_SIZE)
      const r = Math.floor(Math.random() * GRID_SIZE)
      if (!forbidden(c, r)) {
        placeAt(c, r)
        return
      }
    }
    // 极端情况:实在找不到合法位置,接受随机一个
    placeAt(Math.floor(Math.random() * GRID_SIZE), Math.floor(Math.random() * GRID_SIZE))
  }

  // 动效 5:换位 = shrink → 切位置 → pop。给 randomMove (蛇吃到食物) 用。
  // 用 gsap.timeline 把两段串起来,中间 onComplete 立即 placeAt 切位置 ——
  // 玩家看到的是【老位置的食物收缩消失,新位置的食物弹出】。
  function relocateWithAnimation(forbidden: (col: number, row: number) => boolean) {
    const tl = gsap.timeline({ overwrite: 'auto' })
    tl.to(group.scale, {
      x: FOOD_RELOCATE.shrink.scale,
      y: FOOD_RELOCATE.shrink.scale,
      z: FOOD_RELOCATE.shrink.scale,
      duration: FOOD_RELOCATE.shrink.duration,
      ease: FOOD_RELOCATE.shrink.ease,
    })
    // 切位置:scale 已经 ≈ 0,玩家看不到,所以瞬间换格不显眼
    tl.call(() => pickRandomPosition(forbidden))
    tl.to(group.scale, {
      x: FOOD_RELOCATE.pop.scale,
      y: FOOD_RELOCATE.pop.scale,
      z: FOOD_RELOCATE.pop.scale,
      duration: FOOD_RELOCATE.pop.duration,
      ease: FOOD_RELOCATE.pop.ease,
    })
  }

  function update(elapsedTime: number) {
    // 1. y 浮动 —— 让食物"漂浮"
    ball.position.y = FOOD_BASE_Y + Math.sin(elapsedTime) * 0.3

    // 2. 颜色循环渐变:在主题的 6 个角色色之间循环
    const palette = [
      colors().candyColor,
      colors().fogColor,
      colors().groundColor,
      colors().rockColor,
      colors().snakeColor,
      colors().treeColor,
    ]
    const phase = (elapsedTime * palette.length) / 5 // 5 秒走完一轮
    const idx = Math.floor(phase) % palette.length
    const nextIdx = (idx + 1) % palette.length
    const t = smoothstep(phase % 1)
    const curr = new THREE.Color(palette[idx])
    const next = new THREE.Color(palette[nextIdx])
    curr.lerp(next, t)
    FOOD_MATERIAL.color.copy(curr)
    PARTICLE_MATERIAL.color.copy(curr)

    // 3. 粒子球壳旋转:【逐顶点】绕 X / Y / Z 三轴做小角度旋转矩阵变换。
    //    为什么不能简单地写 particles.rotation.x += ...?
    //      —— 那是把整团粒子作为刚体一起转,视觉是单调的"自转"。
    //    逐顶点旋转 + 每帧三轴的旋转量都不同(sin/cos 各自相位、频率)
    //    →  云层会"翻滚"、扭曲、有内部流动感 —— 看起来像能量场,而不是固体。
    //
    //    系数 0.02 直接照搬原项目,这是手感问题:大了眩晕,小了死板。
    const positions = particleGeo.attributes.position.array as Float32Array
    const rotX = Math.sin(elapsedTime * 0.5) * 0.02
    const rotY = Math.cos(elapsedTime * 0.3) * 0.02
    const rotZ = Math.sin(elapsedTime * 0.7) * 0.02
    const cosX = Math.cos(rotX), sinX = Math.sin(rotX)
    const cosY = Math.cos(rotY), sinY = Math.sin(rotY)
    const cosZ = Math.cos(rotZ), sinZ = Math.sin(rotZ)

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const i3 = i * 3
      // 绕 X 轴:(y, z) → (y·cos - z·sin, y·sin + z·cos)
      const y0 = positions[i3 + 1], z0 = positions[i3 + 2]
      positions[i3 + 1] = y0 * cosX - z0 * sinX
      positions[i3 + 2] = y0 * sinX + z0 * cosX

      // 绕 Y 轴:(x, z) → (x·cos + z·sin, -x·sin + z·cos)
      const x1 = positions[i3], z1 = positions[i3 + 2]
      positions[i3]     = x1 * cosY + z1 * sinY
      positions[i3 + 2] = -x1 * sinY + z1 * cosY

      // 绕 Z 轴:(x, y) → (x·cos - y·sin, x·sin + y·cos)
      const x2 = positions[i3], y2 = positions[i3 + 1]
      positions[i3]     = x2 * cosZ - y2 * sinZ
      positions[i3 + 1] = x2 * sinZ + y2 * cosZ
    }
    // 关键:告诉 Three.js 这帧的顶点变了,需要重传给 GPU。
    particleGeo.attributes.position.needsUpdate = true
  }

  return {
    mesh: group,
    getPosition: () => ({ col, row }),
    wouldEatAt: (c, r) => c === col && r === row,
    randomMove: relocateWithAnimation, // 蛇吃食物时 -> 带动效
    reset: pickRandomPosition,         // 重置 -> 不带动效,立即就位
    update,
  }
}
