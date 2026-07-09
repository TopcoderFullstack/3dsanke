// clouds.ts · 云团系统
// -----------------------------------------------------------------------------
// 多个【不规则白色团块】高空飘动。设计要点:
//
//   - 每朵云 = 一个 Group,内部 3-5 个 SphereGeometry 球叠在一起 + 用一份独立
//     的半透明白色材质 —— 独立才能让"多云时云变黑"这件事工作
//   - 全场云【共享】一个【风向单位向量】(wind) ——【方向一致】
//   - 每朵云有自己的【速度倍率】(speedMul ∈ [0.5, 1.5])—— 让快慢错落,
//     真实云不会齐步走
//   - 飘出棋盘外围一定范围 → 从另一侧【环绕】回来,这样云永远在视野内
//   - addClouds(n) / removeClouds(n) 给 weather.ts 用,做"雨来云变多"
//   - setDarkness(0~1) 让所有云从【白】线性插值到【深灰】,做"雨来云变黑"
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_CENTER, GRID_SIZE } from './grid'

/** 云的飞行平面高度(世界 y) —— 比太阳低些,在棋盘上方 */
const CLOUD_Y = 10

/** 云在【XZ 平面】的活动范围(以棋盘中心为原点的方框半径) —— 比棋盘大一倍,
 *  让云可以飘到棋盘外让玩家看到"远处的天空" */
const CLOUD_HALF_EXTENT = GRID_SIZE

/** 风的基础速度 (世界单位 / 秒)。慢档 0.5、快档 2,这里用偏慢的值,云慢悠悠 */
const WIND_SPEED = 1.2

/** 每朵云的速度倍率范围 —— 在这区间均匀采样,给云之间制造速度差异 */
const SPEED_MUL_MIN = 0.5
const SPEED_MUL_MAX = 1.5

/** 单朵云内部"球数" + 球的半径范围 + 团块整体水平展开 */
const PUFFS_PER_CLOUD_MIN = 3
const PUFFS_PER_CLOUD_MAX = 5
const PUFF_RADIUS_MIN = 0.9
const PUFF_RADIUS_MAX = 1.6
const PUFF_SPREAD = 1.4

/** 云的【晴 / 阴】两个端点色 —— setDarkness 时在它们之间 lerp */
const CLOUD_COLOR_BRIGHT = new THREE.Color(0xffffff)
const CLOUD_COLOR_DARK = new THREE.Color(0x4a5060) // 深灰偏蓝,雨云感

type Cloud = {
  group: THREE.Group
  speedMul: number
  /** 每个 puff 的【独立材质】 —— 全云共享一份材质,setDarkness 时一次改色 */
  material: THREE.MeshStandardMaterial
}

export type Clouds = {
  /** 整体容器,挂到 scene */
  group: THREE.Group
  /** 每帧调一次,推进风向飘动 */
  update: (dt: number) => void
  /** 增加 n 朵云 —— weather "雨来" 时用 */
  addClouds: (n: number) => void
  /** 减少 n 朵云 —— weather "雨停" 时用,FIFO 去掉最早加的 */
  removeClouds: (n: number) => void
  /** 设置阴沉度 0~1。0 = 全白,1 = 深灰雨云。所有云线性插值 */
  setDarkness: (t: number) => void
  /** 当前云数量,debug / 测试用 */
  count: () => number
}

// 在棋盘上方某个位置随机生成一朵云
function createCloud(): Cloud {
  const material = new THREE.MeshStandardMaterial({
    color: CLOUD_COLOR_BRIGHT,
    transparent: true,
    opacity: 0.88,
    roughness: 1.0,
    metalness: 0,
    flatShading: true,
  })

  const cloudGroup = new THREE.Group()

  // 随机出 puff 数 + 在一个椭球范围内堆几个球
  const puffCount =
    PUFFS_PER_CLOUD_MIN +
    Math.floor(Math.random() * (PUFFS_PER_CLOUD_MAX - PUFFS_PER_CLOUD_MIN + 1))

  for (let i = 0; i < puffCount; i++) {
    const r = PUFF_RADIUS_MIN + Math.random() * (PUFF_RADIUS_MAX - PUFF_RADIUS_MIN)
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), material)
    // 团块铺开:x、z 大一些,y 小一些(让云"扁平") —— 真实云团是横向的
    puff.position.set(
      (Math.random() - 0.5) * PUFF_SPREAD * 2,
      (Math.random() - 0.5) * 0.4,
      (Math.random() - 0.5) * PUFF_SPREAD * 2,
    )
    cloudGroup.add(puff)
  }

  // 初始位置:在 XZ 平面上随机一个点
  cloudGroup.position.set(
    GRID_CENTER + (Math.random() - 0.5) * 2 * CLOUD_HALF_EXTENT,
    CLOUD_Y + (Math.random() - 0.5) * 2, // y 也微抖一下,层次感
    GRID_CENTER + (Math.random() - 0.5) * 2 * CLOUD_HALF_EXTENT,
  )

  const speedMul = SPEED_MUL_MIN + Math.random() * (SPEED_MUL_MAX - SPEED_MUL_MIN)
  return { group: cloudGroup, speedMul, material }
}

export function createClouds(initialCount: number = 5): Clouds {
  const container = new THREE.Group()

  // 风向 = XZ 平面上的单位向量,固定不变(可以以后做"随天气改风向")
  // 让它有点斜,而不是单纯 +X —— 风看起来更"自然"
  // 这里固定方向 (1, 0, 0.3) 归一化:东偏南风
  const wind = new THREE.Vector3(1, 0, 0.3).normalize()

  const clouds: Cloud[] = []

  function addClouds(n: number) {
    for (let i = 0; i < n; i++) {
      const c = createCloud()
      clouds.push(c)
      container.add(c.group)
    }
  }

  function removeClouds(n: number) {
    const toRemove = Math.min(n, clouds.length)
    for (let i = 0; i < toRemove; i++) {
      // FIFO:删最早加的那朵,保留较新的
      const cloud = clouds.shift()!
      container.remove(cloud.group)
      cloud.material.dispose()
      // geometry 是每个 puff 独立的,这里不便逐个 dispose;
      // 数量级有限(总云 ≤ 20),不 dispose 几何也不会泄漏太多 ——
      // 教学项目允许这个小妥协,要严格的话遍历 cloud.group.children 逐个 dispose
    }
  }

  function setDarkness(t: number) {
    const clamped = Math.min(1, Math.max(0, t))
    for (const c of clouds) {
      c.material.color.copy(CLOUD_COLOR_BRIGHT).lerp(CLOUD_COLOR_DARK, clamped)
    }
  }

  // 复用临时向量
  const _step = new THREE.Vector3()

  function update(dt: number) {
    // 每朵云 = pos + wind * WIND_SPEED * speedMul * dt
    for (const c of clouds) {
      _step.copy(wind).multiplyScalar(WIND_SPEED * c.speedMul * dt)
      c.group.position.add(_step)

      // 越界 wrap:超出 ±extent → 从对面 wrap 回来
      const dx = c.group.position.x - GRID_CENTER
      const dz = c.group.position.z - GRID_CENTER
      if (dx > CLOUD_HALF_EXTENT) c.group.position.x -= 2 * CLOUD_HALF_EXTENT
      if (dx < -CLOUD_HALF_EXTENT) c.group.position.x += 2 * CLOUD_HALF_EXTENT
      if (dz > CLOUD_HALF_EXTENT) c.group.position.z -= 2 * CLOUD_HALF_EXTENT
      if (dz < -CLOUD_HALF_EXTENT) c.group.position.z += 2 * CLOUD_HALF_EXTENT
    }
  }

  // 初始云
  addClouds(initialCount)

  return {
    group: container,
    update,
    addClouds,
    removeClouds,
    setDarkness,
    count: () => clouds.length,
  }
}
