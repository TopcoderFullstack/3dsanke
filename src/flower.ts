// flower.ts · 地上的装饰花
// -----------------------------------------------------------------------------
// 一朵花 = FlowerGroup(花瓣 + 花蕊 + 细圆柱花茎)。仅此而已。
//
// 与 tree / rock 的关键差异:
//   · canCollide: false —— 蛇能直接踩过去,不撞死
//   · 仍然【占格子】 —— obstacles 摆放时算它一个,避免食物 / 蛇 / 障碍重叠
//   · 每帧需要 update(花瓣绕动)
//
// -----------------------------------------------------------------------------

import * as THREE from 'three'
import { cellToWorldX, cellToWorldZ } from './grid'
import { createFlowerGroup } from './flower-group'

export type FlowerInstance = {
  mesh: THREE.Group
  /** 每帧调一次,花瓣绕动 */
  update: (elapsedTime: number) => void
}

// ---------------------------------------------------------------------------
// 花的组装策略:【在自己的局部坐标系里把花拼好,组件原点 = 茎尖 = 地面】。
//
// 这样对外只暴露一个 container,你只需要改 container.position.y 一个数字就能
// 让整朵花上下移动 —— 不用再做嵌套 scale 的代数推算。
//
// 三层结构:
//   container (外层)  —— position 控制【世界位置】。y 就是花在场景里的高度
//     └─ inner       —— scale 控制【整体大小】。整朵花作为一团等比缩放
//          └─ flowerGroup  —— 花瓣 + 花蕊 + 细圆柱花茎,茎尖对齐到局部 y=0
//
// 关键不变量:【inner 局部 y = 0 就是地面】。
// 所以 container.position.y = 0 时,茎尖踩地;改成 0.2 就整体浮起 0.2。
// ---------------------------------------------------------------------------

export function createFlowerMesh(col: number, row: number): FlowerInstance {
  // --- 1. FlowerGroup:让茎底端【正好】落在 inner 局部 y = 0 ---
  // FlowerGroup 内部:花蕊球在 y=0,花茎中心在 y=-1.0,茎底端在 y=-1.75。
  // 经 flowerGroup.mesh.scale = 0.5 缩放,茎底端在局部 y=-0.875。
  // 抬高 0.875 → 茎底端落到 0,花蕊球抬到 0.875。
  //
  // 关键:此后无论外层 inner.scale 多少(0.5~0.9 随机),茎底端在 inner 局部
  // 永远是 y=0,世界里就是 container.position.y。所以"贴地"由 container 决定,
  // "花高度"由 inner.scale 决定,两者解耦,不会再有"有的悬空"。
  const flowerGroup = createFlowerGroup()
  flowerGroup.mesh.scale.setScalar(0.5)
  flowerGroup.mesh.position.y = 0.875

  // --- 2. inner:整体缩放 + 朝向放这一层 ---
  // 把 scale 放在 inner 而不是直接放在 flowerGroup.mesh 上,是为了把
  // "组装"和"缩放"两件事分开,后续要换组装结构(比如加一片叶子)时
  // 不用动 scale 数值。
  const inner = new THREE.Group()
  inner.add(flowerGroup.mesh)

  // 整体大小 0.33~0.6(原本是 0.5~0.9,缩到 2/3)。
  // 历史:0.1~0.4(去掉多面体后太小)→ 0.5~0.9(补回视觉重量)→ 现在缩 1/3
  // 让花小一些更精致。原项目是 0.6~1.2,所以我们其实比原项目还小。
  const s = 0.33 + Math.random() * 0.27
  inner.scale.setScalar(s)
  inner.rotation.y = Math.random() * Math.PI * 2

  // --- 3. container:对外暴露的整体。位置就是花在世界里的位置 ---
  // ★ 想让花整体抬高/降低,改下面这个 y 即可(目前 0 = 茎尖贴地)
  const container = new THREE.Group()
  container.add(inner)
  // y=0 → 茎底端贴地。想让花整体浮起或下沉,改这里。
  container.position.set(cellToWorldX(col), 0, cellToWorldZ(row))

  return {
    mesh: container,
    update: flowerGroup.update,
  }
}
