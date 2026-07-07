// scenery.ts · 棋盘外围的环境装饰
// -----------------------------------------------------------------------------
// 棋盘只有 20×20,但相机能看得见棋盘外的【一大圈空地】。如果空地什么都没有,
// 远处地面就是一望无际的平面 —— 雾再浓也救不了那种空旷感。
//
// 原项目 src/Data.ts 在 rock / tree / flower 的 generateList 里硬编了 50 个
// 位于【棋盘外】的世界坐标,作为外围装饰。这些 mesh【不参与碰撞】,蛇永远撞不到,
// 纯粹是画面元素。
//
// 我们这里的设计:【按原版"区域"分组,在每个区域随机撒】。这样每次刷新外围
// 都不一样,但永远不会出现"一颗树正好戳在棋盘中央"这种破坏游戏的事。
//
// 三个区域(根据原版坐标分布提炼):
//
//                                  ↑ z = -20 ~ -3  (北侧)
//                        ━━━━━━━━━━━━━━━━━━━━━━━━━━━
//          ┃             ┃          棋盘            ┃             ┃
//   西侧 ━━┫ x: -13~-2   ┃ 0~19, 0~19              ┃ x: 24~35   ┣━━ 东侧
//          ┃ z: -15~+16  ┃                          ┃ z: -12~+24 ┃
//                        ━━━━━━━━━━━━━━━━━━━━━━━━━━━
//                                  ↓ z = +21 ~ +25 (南侧)
//
// 三种 mesh 按概率分布:树 70% / 石头 20% / 花 10% —— 原版整体大致如此。
//
// 关键:复用 step-10/11 现成的 createTreeMesh / createRockMesh / createFlowerMesh,
// 但它们的签名是【格子坐标】(col, row)。外围用世界坐标,所以我们【小作弊】:
// 调用工厂传 (col=0, row=0) 让它生成 mesh,然后【强行覆盖】mesh.position。
// 这样不污染工厂签名,只是 scenery.ts 知道这个 trick。
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { createTreeMesh } from './tree'
import { createRockMesh } from './rock'
import { createFlowerMesh, type FlowerInstance } from './flower'

// 三个区域 —— x/z 范围
type Region = { xMin: number; xMax: number; zMin: number; zMax: number }
const REGIONS: { region: Region; count: number; name: string }[] = [
  // 西侧:大区域,内容最多(原版西侧最丰富)
  { name: 'west', region: { xMin: -13, xMax: -2, zMin: -15, zMax: 16 }, count: 22 },
  // 东侧:同样大,东南角原版有连片树
  { name: 'east', region: { xMin: 24, xMax: 35, zMin: -12, zMax: 24 }, count: 18 },
  // 北侧:棋盘上方狭长条
  { name: 'north', region: { xMin: -2, xMax: 24, zMin: -20, zMax: -3 }, count: 8 },
  // 南侧:棋盘下方狭长条
  { name: 'south', region: { xMin: 0, xMax: 22, zMin: 21, zMax: 25 }, count: 6 },
]

// 类型概率 —— 累计阈值
// 原本是 70/20/10(跟棋盘内 obstacles 一致),但外围装饰画面感更需要花的
// 鲜艳点缀,把花比例 ×3 到 30%,从树里挪 20%。
const PROB_TREE = 0.3
const PROB_TREE_AND_ROCK = 0.6 // 树 30% + 石头 30% = 60%, 剩下 30% 是花

function randInRegion(region: Region): { x: number; z: number } {
  return {
    x: region.xMin + Math.random() * (region.xMax - region.xMin),
    z: region.zMin + Math.random() * (region.zMax - region.zMin),
  }
}

/** 用工厂造一个 mesh,然后覆盖它的位置到任意世界坐标 */
function createMeshAt(
  factory: (col: number, row: number) => THREE.Mesh | THREE.Group | { mesh: THREE.Group; update?: any },
  worldX: number,
  worldZ: number,
): { mesh: THREE.Object3D; update: ((t: number) => void) | null } {
  // 工厂接收格子坐标,我们传 (0, 0) —— 反正马上要覆盖 position
  const result = factory(0, 0)
  // factory 返回的可能是 THREE.Mesh / THREE.Group 或 { mesh, update } 对象(花)
  let mesh: THREE.Object3D
  let update: ((t: number) => void) | null = null
  if ((result as any).mesh) {
    const flowerResult = result as FlowerInstance
    mesh = flowerResult.mesh
    update = flowerResult.update
  } else {
    mesh = result as THREE.Mesh | THREE.Group
  }
  // 覆盖位置:y 保持工厂设的高度,只改 x/z
  mesh.position.x = worldX
  mesh.position.z = worldZ
  return { mesh, update }
}

export type Scenery = {
  /** 把所有外围装饰加进 scene */
  addToScene: (scene: THREE.Scene) => void
  /** 每帧调,花瓣绕动 */
  update: (elapsedTime: number) => void
}

export function createScenery(): Scenery {
  const all: THREE.Object3D[] = []
  const updates: ((t: number) => void)[] = []

  for (const { region, count } of REGIONS) {
    for (let i = 0; i < count; i++) {
      const { x, z } = randInRegion(region)
      const roll = Math.random()
      let result: { mesh: THREE.Object3D; update: ((t: number) => void) | null }
      if (roll < PROB_TREE) {
        result = createMeshAt(createTreeMesh, x, z)
      } else if (roll < PROB_TREE_AND_ROCK) {
        result = createMeshAt(createRockMesh, x, z)
      } else {
        result = createMeshAt(createFlowerMesh as any, x, z)
      }
      all.push(result.mesh)
      if (result.update) updates.push(result.update)
    }
  }

  return {
    addToScene(scene) {
      for (const obj of all) scene.add(obj)
    },
    update(elapsedTime) {
      for (const u of updates) u(elapsedTime)
    },
  }
}
