// world.ts · 棋盘地板 + 网格线
// -----------------------------------------------------------------------------
// 这一步把【地板】和【网格】明确分成两件事，与本仓库根目录原项目一致：
//
//   · createGround() —— 一张【超大的实心地板】(200×200)，远远超出棋盘
//                       范围。它的两个职责是：
//                       1. 视觉地面：玩家从任何角度看，画面里都是"无边的地面"
//                       2. 遮挡：树/石头陷地的部分被它挡住
//
//   · createGrid()   —— GridHelper，棋盘大小(20×20)。半透明白线，只是为了
//                       让玩家看清"格子"在哪。
//
// 为什么地板要这么大？因为 PlaneGeometry 是【无厚度的薄片】，玩家在低俯
// 角度时(几乎平视)会从侧面"穿透"它，看到下面的物体。把地板拉到 200×200
// 后，无论怎么低视角看，地板边缘都在远到看不见的地方 —— 自然遮挡。
//
// 原项目的 Plane 拉到 50× 棋盘(1000×1000)，我们的 10× = 200×200 已经足够。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { GRID_SIZE, GRID_CENTER } from './grid'
import { createThemedMaterial } from './material-factory'
import { colors } from './theme'

// 地板大小：远远超出棋盘范围，从任何低角度看都覆盖整个视野
const GROUND_PLANE_SIZE = GRID_SIZE * 10  // = 200

export function createGround() {
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_PLANE_SIZE, GROUND_PLANE_SIZE),
    createThemedMaterial(THREE.MeshStandardMaterial, () => ({
      color: colors().groundColor,
    })),
  )
  ground.rotation.x = -Math.PI / 2
  // 中心仍然对准棋盘中心 —— 棋盘在地板的正中央，余下的 90× 范围是"外野"
  ground.position.set(GRID_CENTER, 0, GRID_CENTER)
  ground.receiveShadow = true
  return ground
}

export function createGrid() {
  const grid = new THREE.GridHelper(GRID_SIZE, GRID_SIZE, 0xffffff, 0xffffff)
  // y = 0.01：略高于地板，避免和地板 z-fight 闪烁
  grid.position.set(GRID_CENTER, 0.01, GRID_CENTER)
  ;(grid.material as THREE.Material).opacity = 0.3
  ;(grid.material as THREE.Material).transparent = true
  return grid
}
