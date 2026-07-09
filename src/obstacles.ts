// obstacles.ts · 随机摆放石头 / 树 / 花 + 碰撞查询 + 每帧动画
// -----------------------------------------------------------------------------
// 职责:
//   1. 随机生成 10~15 个障碍物 —— 分布【50% 树 / 30% 石头 / 20% 花】(照原项目)
//   2. 避开 forbidden 回调返回 true 的格子
//   3. 暴露 wouldCollideAt(col, row):蛇 tick 时查"撞了没"
//   4. 暴露 hasAt(col, row):food 摆位时查"格子占了没"(包括不会撞死的花)
//   5. 暴露 update(elapsedTime):每帧调,目前只用于花的花瓣绕动
//
// 关于花的特殊处理:
//   · canCollide: false —— wouldCollideAt 跳过它(蛇能直接踩过去)
//   · 但仍然出现在 hasAt 里 —— 食物不该和花同格生成(视觉混乱)
//   · 它的 mesh 是 Group 包多个 mesh,dispose 要遍历内部
//
// 还是【朴素数组 + 遍历】。痛点不够真,留给 step-13 重构成 CollisionSpace。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_SIZE } from './grid'
import { createRockMesh } from './rock'
import { createTreeMesh } from './tree'
import { createFlowerMesh } from './flower'
import { gsap, OBSTACLE_BATCH_IN } from './effects'

type ObstacleType = 'rock' | 'tree' | 'flower'

type Obstacle = {
  col: number
  row: number
  type: ObstacleType
  canCollide: boolean
  mesh: THREE.Object3D
  /** 仅花有,每帧花瓣绕动。null 表示不需要 update */
  update: ((elapsedTime: number) => void) | null
}

// 总数随机 10~15
function rollObstacleCount(): number {
  return Math.floor(Math.random() * 6) + 10
}

// 类型分布:50% 树 / 30% 石头 / 20% 花(照原项目)
function rollObstacleType(): ObstacleType {
  const r = Math.random()
  if (r < 0.5) return 'tree'
  if (r < 0.8) return 'rock'
  return 'flower'
}

// 创建对应类型的 mesh,返回统一结构
function createMeshForType(type: ObstacleType, col: number, row: number): {
  mesh: THREE.Object3D
  canCollide: boolean
  update: ((elapsedTime: number) => void) | null
} {
  switch (type) {
    case 'rock':
      return { mesh: createRockMesh(col, row), canCollide: true, update: null }
    case 'tree':
      return { mesh: createTreeMesh(col, row), canCollide: true, update: null }
    case 'flower': {
      const flower = createFlowerMesh(col, row)
      return { mesh: flower.mesh, canCollide: false, update: flower.update }
    }
  }
}

// 释放一个障碍的 GPU 资源
// rock/tree 是单 Mesh,Group 内只有一个;flower 是 Group 包子 mesh,要遍历
function disposeObstacle(mesh: THREE.Object3D) {
  mesh.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh
      // 只 dispose geometry —— material 是模块级共享
      m.geometry?.dispose()
    }
  })
}

export type Obstacles = {
  /** 蛇 tick 时用:这一格会让蛇死吗? */
  wouldCollideAt: (col: number, row: number) => boolean
  /** food 摆位时用:这一格已经有障碍(含花)了吗? */
  hasAt: (col: number, row: number) => boolean
  /** 每帧调:花瓣绕动 */
  update: (elapsedTime: number) => void
  /** 重置:清掉旧的 + 重新随机 */
  regenerate: (forbidden: (col: number, row: number) => boolean) => void
}

export function createObstacles(scene: THREE.Scene): Obstacles {
  const container = new THREE.Group()
  scene.add(container)

  let list: Obstacle[] = []
  // 单独维护"需要 update 的子集",避免每帧遍历所有障碍找有 update 的
  let animatedList: Obstacle[] = []

  function wouldCollideAt(col: number, row: number): boolean {
    return list.some((o) => o.canCollide && o.col === col && o.row === row)
  }

  function hasAt(col: number, row: number): boolean {
    return list.some((o) => o.col === col && o.row === row)
  }

  function update(elapsedTime: number) {
    for (const o of animatedList) {
      o.update!(elapsedTime)
    }
  }

  function regenerate(forbidden: (col: number, row: number) => boolean) {
    // 1. 清掉旧的
    for (const o of list) {
      container.remove(o.mesh)
      disposeObstacle(o.mesh)
    }
    list = []
    animatedList = []

    // 2. 随机摆放
    const taken = new Set<string>()
    const target = rollObstacleCount()
    let attempts = 0
    const maxAttempts = target * 30

    while (list.length < target && attempts < maxAttempts) {
      attempts++
      const col = Math.floor(Math.random() * GRID_SIZE)
      const row = Math.floor(Math.random() * GRID_SIZE)
      const key = `${col},${row}`
      if (taken.has(key)) continue
      if (forbidden(col, row)) continue

      const type = rollObstacleType()
      const { mesh, canCollide, update } = createMeshForType(type, col, row)
      container.add(mesh)
      const obstacle: Obstacle = { col, row, type, canCollide, mesh, update }
      list.push(obstacle)
      if (update !== null) animatedList.push(obstacle)
      taken.add(key)

      // 动效 4:障碍物批量入场 —— scale 0 → 当前值,随机延迟让一片障碍【参差出现】。
      // 不是整齐划一地"砰"全冒出来,看起来更像【自然界本来就在那里】。
      gsap.from(mesh.scale, {
        ...OBSTACLE_BATCH_IN.in,
        delay: Math.random() * OBSTACLE_BATCH_IN.stagger,
      })
    }
  }

  return { wouldCollideAt, hasAt, update, regenerate }
}
