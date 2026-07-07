// camera-direction.ts · 把屏幕方向键映射到棋盘格子方向
// -----------------------------------------------------------------------------
// 这一步暴露了一个严重的视角型 bug：相机用 OrbitControls 转过之后，
// 玩家按 ↑ 想要的是"画面里向上"，但代码里写死 ↑ = row 减小(世界 -z) ——
// 视角一转，方向就完全错了。
//
// 修法：每次按方向键时，根据【当前相机朝向】实时计算"画面上 / 下 / 左 / 右"
// 各自对应哪个棋盘轴向：
//
//   1. 取相机的 worldDirection(它在 XZ 平面上的投影 = "画面深处")
//      和 right(相机的 +x 在世界坐标里的方向)
//   2. 把这两个向量投到 XZ 平面，归一化
//   3. 按 |dx| > |dz| 把它们【吸附】到 ±x / ±z 四个棋盘轴之一
//
// 结果：无论玩家把相机转到哪个角度，按 ↑ 永远是"画面里向上"那一格。
//
// 这是几乎所有【自由视角的网格游戏】（Roguelike / 塔防 / RTS）的标准做法。
// -----------------------------------------------------------------------------

import * as THREE from 'three'

export type GridDirection = { dCol: number; dRow: number }

export type ScreenDirections = {
  up: GridDirection
  down: GridDirection
  left: GridDirection
  right: GridDirection
}

// 临时复用对象，避免每次按键都 new
const _forward = new THREE.Vector3()
const _right = new THREE.Vector3()

// 把一个 XZ 平面上的任意向量吸附到 ±x / ±z 四个棋盘轴之一。
// 棋盘约定：col = x，row = z。
function snapToGrid(v: THREE.Vector3): GridDirection {
  if (Math.abs(v.x) >= Math.abs(v.z)) {
    return { dCol: v.x >= 0 ? +1 : -1, dRow: 0 }
  } else {
    return { dCol: 0, dRow: v.z >= 0 ? +1 : -1 }
  }
}

export function screenDirectionsToGrid(
  camera: THREE.PerspectiveCamera,
): ScreenDirections {
  // 相机朝前(从镜头看出去那条线)在世界坐标系里的方向
  camera.getWorldDirection(_forward)
  _forward.y = 0
  if (_forward.lengthSq() < 1e-6) {
    // 极端情况：相机正对地面，朝前的水平分量为 0。
    // 这时退化用相机的 -z 轴作为朝前(默认相机朝 -z 看)。
    _forward.set(0, 0, -1)
  }
  _forward.normalize()

  // 相机的 +x 轴在世界坐标里的方向。注意：相机【局部】+x 在转动后会指向各种方向。
  // 这里直接从相机的 matrix 拿世界 +x 单位向量。
  _right.setFromMatrixColumn(camera.matrixWorld, 0)
  _right.y = 0
  _right.normalize()

  // forward 对应"画面里向上"(画面深处) —— 按 ↑ 玩家想朝画面里走
  const up = snapToGrid(_forward)
  // 相机的 +x = 画面里的【右】，所以 right 就是 right
  const right = snapToGrid(_right)

  return {
    up,
    down: { dCol: -up.dCol, dRow: -up.dRow },
    left: { dCol: -right.dCol, dRow: -right.dRow },
    right,
  }
}
